import { describe, it, expect, vi, afterEach } from 'vitest';
import { prismaMock } from '../helpers/prisma-mock.js';

import {
    getOrdersByUserService,
    getOrderDetailByUserService,
    cancelOrderService,
    getAllOrdersAdminService,
    getOrderDetailAdminService,
} from '../../src/services/order/order.service.js';
import { AppointmentStatus, PaymentStatus } from '../../src/config/constant.js';

describe('order.service', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    describe('getOrdersByUserService', () => {
        it('tự động xóa mềm đơn quá hạn 15 phút và trả về danh sách có is_expired chính xác', async () => {
            vi.useFakeTimers();
            const now = new Date('2026-06-01T10:30:00.000Z');
            vi.setSystemTime(now);

            const expiredCreatedAt = new Date('2026-06-01T10:00:00.000Z'); // quá 30 phút
            const paidCreatedAt = new Date('2026-06-01T09:00:00.000Z'); // đã thanh toán

            prismaMock.order.updateMany.mockResolvedValue({ count: 1 } as any);
            prismaMock.order.count.mockResolvedValue(2);
            prismaMock.order.findMany.mockResolvedValue([
                {
                    id: 1,
                    order_code: 'ORD1',
                    total_price: 300000,
                    payment_method: 'VNPAY',
                    payment_status: PaymentStatus.FAILED,
                    created_at: expiredCreatedAt,
                    deleted_at: now,
                },
                {
                    id: 2,
                    order_code: 'ORD2',
                    total_price: 500000,
                    payment_method: 'VNPAY',
                    payment_status: PaymentStatus.PAID,
                    created_at: paidCreatedAt,
                    deleted_at: null,
                },
            ] as any);

            const result = await getOrdersByUserService(7, { page: 1, pageSize: 10 });

            expect(prismaMock.order.updateMany).toHaveBeenCalledWith({
                where: {
                    user_id: 7,
                    payment_status: { in: [PaymentStatus.UNPAID, PaymentStatus.FAILED] },
                    deleted_at: null,
                    created_at: { lt: new Date('2026-06-01T10:15:00.000Z') },
                },
                data: {
                    deleted_at: now,
                    payment_status: PaymentStatus.FAILED,
                },
            });

            expect(result.orders[0].is_expired).toBe(true);
            expect(result.orders[1].is_expired).toBe(false);
            expect(result.pagination).toEqual({
                total: 2,
                page: 1,
                pageSize: 10,
                totalPages: 1,
            });
        });
    });

    describe('getOrderDetailByUserService', () => {
        it('ném lỗi khi không tìm thấy đơn hàng', async () => {
            prismaMock.order.findFirst.mockResolvedValue(null);

            await expect(getOrderDetailByUserService(7, 'ORD_NONE')).rejects.toThrow(
                'Không tìm thấy đơn hàng hoặc đơn hàng không thuộc về bạn'
            );
        });

        it('tính đúng used_quantity, remaining_quantity (bỏ qua lịch CANCELLED) và tự xóa mềm nếu quá hạn', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-01T10:30:00.000Z'));

            prismaMock.order.findFirst.mockResolvedValue({
                id: 5,
                order_code: 'ORD5',
                total_price: 600000,
                payment_method: 'VNPAY',
                payment_status: PaymentStatus.UNPAID,
                created_at: new Date('2026-06-01T10:00:00.000Z'), // quá 15 phút
                deleted_at: null,
                order_details: [
                    {
                        id: 1,
                        order_id: 5,
                        package_id: 10,
                        quantity: 3,
                        price: 200000,
                        package: {
                            id: 10,
                            name: 'Gói tổng quát',
                            thumbnail_url: null,
                            price: 250000,
                            discount_price: 200000,
                            description: 'Mô tả',
                        },
                    },
                ],
                appointments: [
                    {
                        id: 100,
                        package_id: 10,
                        status: AppointmentStatus.CONFIRMED,
                        doctor_id: 1,
                        doctor: { id: 1, user: { full_name: 'BS A', avatar: null } },
                    },
                    {
                        id: 101,
                        package_id: 10,
                        status: AppointmentStatus.CANCELLED,
                        doctor_id: 1,
                        doctor: { id: 1, user: { full_name: 'BS A', avatar: null } },
                    },
                ],
            } as any);

            const result = await getOrderDetailByUserService(7, 5);

            expect(prismaMock.order.update).toHaveBeenCalledWith({
                where: { id: 5 },
                data: {
                    payment_status: PaymentStatus.FAILED,
                    deleted_at: expect.any(Date),
                },
            });
            expect(result.payment_status).toBe(PaymentStatus.FAILED);
            expect(result.order_details[0].used_quantity).toBe(1);
            expect(result.order_details[0].remaining_quantity).toBe(2);
        });
    });

    describe('cancelOrderService', () => {
        it('ném lỗi nếu đơn hàng đã thanh toán PAID', async () => {
            prismaMock.order.findFirst.mockResolvedValue({
                id: 1,
                deleted_at: null,
                payment_status: PaymentStatus.PAID,
            } as any);

            await expect(cancelOrderService(7, 1)).rejects.toThrow(
                'Không thể hủy đơn hàng đã thanh toán thành công'
            );
        });

        it('ném lỗi nếu đơn hàng đã bị hủy trước đó', async () => {
            prismaMock.order.findFirst.mockResolvedValue({
                id: 1,
                deleted_at: new Date(),
                payment_status: PaymentStatus.FAILED,
            } as any);

            await expect(cancelOrderService(7, 'ORD1')).rejects.toThrow(
                'Đơn hàng này đã được hủy trước đó.'
            );
        });

        it('xóa mềm và chuyển trạng thái FAILED khi hủy đơn UNPAID hợp lệ', async () => {
            const now = new Date();
            prismaMock.order.findFirst.mockResolvedValue({
                id: 8,
                order_code: 'ORD8',
                deleted_at: null,
                payment_status: PaymentStatus.UNPAID,
            } as any);
            prismaMock.order.update.mockResolvedValue({
                id: 8,
                order_code: 'ORD8',
                deleted_at: now,
                payment_status: PaymentStatus.FAILED,
            } as any);

            const result = await cancelOrderService(7, 'ORD8');

            expect(result.payment_status).toBe(PaymentStatus.FAILED);
            expect(result.message).toBe('Hủy đơn hàng thành công');
        });
    });

    describe('getAllOrdersAdminService', () => {
        it('lọc trạng thái CANCELLED theo deleted_at != null và tìm kiếm theo từ khóa', async () => {
            prismaMock.order.updateMany.mockResolvedValue({ count: 0 } as any);
            prismaMock.order.count.mockResolvedValue(0);
            prismaMock.order.findMany.mockResolvedValue([]);

            await getAllOrdersAdminService({
                search: 'ORD123',
                status: 'cancelled',
                from_date: '2026-06-01',
                to_date: '2026-06-30',
            });

            expect(prismaMock.order.count).toHaveBeenCalledWith({
                where: expect.objectContaining({
                    deleted_at: { not: null },
                    OR: expect.any(Array),
                    created_at: {
                        gte: expect.any(Date),
                        lte: expect.any(Date),
                    },
                }),
            });
        });
    });

    describe('getOrderDetailAdminService', () => {
        it('ném lỗi nếu không tìm thấy đơn hàng trên hệ thống', async () => {
            prismaMock.order.findFirst.mockResolvedValue(null);

            await expect(getOrderDetailAdminService(999)).rejects.toThrow(
                'Không tìm thấy đơn hàng trên hệ thống'
            );
        });
    });
});
