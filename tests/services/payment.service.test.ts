import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { prismaMock } from '../helpers/prisma-mock.js';

const vnpayMock = vi.hoisted(() => ({
    buildPaymentUrl: vi.fn(),
    verifyReturnUrl: vi.fn(),
    getBankList: vi.fn(),
}));

vi.mock('../../src/config/vnpay.js', () => ({
    vnpay: vnpayMock,
}));

import {
    checkoutCartPaymentService,
    verifyPaymentReturnService,
    getBankListService,
    repayOrderPaymentService,
} from '../../src/services/payment/payment.service.js';
import { PaymentStatus } from '../../src/config/constant.js';

describe('payment.service', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe('checkoutCartPaymentService', () => {
        it('ném lỗi nếu giỏ hàng trống hoặc không tồn tại', async () => {
            prismaMock.cart.findUnique.mockResolvedValue(null);

            await expect(checkoutCartPaymentService({ user_id: 1 })).rejects.toThrow(
                'Giỏ hàng trống. Không thể thanh toán.'
            );
        });

        it('tính đúng tổng tiền, tạo Order UNPAID và sinh URL VNPay với thời hạn 15 phút', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-01T03:00:00.000Z')); // 10:00:00 UTC+7

            prismaMock.cart.findUnique.mockResolvedValue({
                id: 1,
                user_id: 7,
                cart_details: [
                    { package_id: 1, price: 200000, quantity: 2 },
                    { package_id: 2, price: 150000, quantity: 1 },
                ],
            } as any);

            prismaMock.order.create.mockImplementation((async (args: any) => ({
                id: 50,
                order_code: args.data.order_code,
                total_price: args.data.total_price,
            })) as any);

            vnpayMock.buildPaymentUrl.mockReturnValue('https://sandbox.vnpayment.vn/pay?mock=1');

            const result = await checkoutCartPaymentService({
                user_id: 7,
                client_ip: '192.168.1.1',
            });

            expect(result.total_price).toBe(550000);
            expect(result.payment_url).toBe('https://sandbox.vnpayment.vn/pay?mock=1');
            expect(result.order_code).toMatch(/^ORD\d+$/);

            expect(vnpayMock.buildPaymentUrl).toHaveBeenCalledWith(
                expect.objectContaining({
                    vnp_Amount: 550000,
                    vnp_IpAddr: '192.168.1.1',
                    vnp_CreateDate: 20260601100000,
                    vnp_ExpireDate: 20260601101500,
                })
            );
        });
    });

    describe('verifyPaymentReturnService', () => {
        it('ném lỗi nếu thiếu vnp_TxnRef', async () => {
            vnpayMock.verifyReturnUrl.mockReturnValue({ isVerified: false, isSuccess: false });

            await expect(verifyPaymentReturnService({})).rejects.toThrow('Mã giao dịch không hợp lệ');
        });

        it('tách order_code gốc khi vnp_TxnRef có hậu tố _timestamp và trả về ngay nếu đơn đã PAID', async () => {
            vnpayMock.verifyReturnUrl.mockReturnValue({ isVerified: true, isSuccess: true });
            prismaMock.order.findUnique.mockResolvedValue({
                id: 1,
                order_code: 'ORD123',
                payment_status: PaymentStatus.PAID,
            } as any);

            const result = await verifyPaymentReturnService({ vnp_TxnRef: 'ORD123_1700000000' });

            expect(prismaMock.order.findUnique).toHaveBeenCalledWith({
                where: { order_code: 'ORD123' },
            });
            expect(result.isSuccess).toBe(true);
            expect(result.message).toContain('đã được thanh toán thành công trước đó');
        });

        it('cập nhật Order sang PAID và xóa giỏ hàng khi VNPay xác thực thành công', async () => {
            vnpayMock.verifyReturnUrl.mockReturnValue({ isVerified: true, isSuccess: true });
            prismaMock.order.findUnique.mockResolvedValue({
                id: 10,
                user_id: 7,
                order_code: 'ORD999',
                payment_status: PaymentStatus.UNPAID,
            } as any);
            prismaMock.cart.findUnique.mockResolvedValue({ id: 3, user_id: 7 } as any);

            const result = await verifyPaymentReturnService({
                vnp_TxnRef: 'ORD999',
                vnp_ResponseCode: '00',
            });

            expect(result.isSuccess).toBe(true);
            expect(prismaMock.order.update).toHaveBeenCalledWith({
                where: { id: 10 },
                data: { payment_status: PaymentStatus.PAID },
            });
            expect(prismaMock.cartDetail.deleteMany).toHaveBeenCalledWith({ where: { cart_id: 3 } });
            expect(prismaMock.cart.delete).toHaveBeenCalledWith({ where: { id: 3 } });
        });

        it('đánh dấu FAILED nhưng KHÔNG xóa mềm khi khách hủy giao dịch (mã khác 11)', async () => {
            vnpayMock.verifyReturnUrl.mockReturnValue({ isVerified: true, isSuccess: false });
            prismaMock.order.findUnique.mockResolvedValue({
                id: 10,
                user_id: 7,
                order_code: 'ORD999',
                payment_status: PaymentStatus.UNPAID,
            } as any);

            const result = await verifyPaymentReturnService({
                vnp_TxnRef: 'ORD999',
                vnp_ResponseCode: '24',
            });

            expect(result.isSuccess).toBe(false);
            expect(prismaMock.order.update).toHaveBeenCalledWith({
                where: { id: 10 },
                data: { payment_status: PaymentStatus.FAILED },
            });
        });

        it('đánh dấu FAILED và xóa mềm (deleted_at) khi hết hạn thanh toán (vnp_ResponseCode = 11)', async () => {
            vnpayMock.verifyReturnUrl.mockReturnValue({ isVerified: true, isSuccess: false });
            prismaMock.order.findUnique.mockResolvedValue({
                id: 10,
                user_id: 7,
                order_code: 'ORD999',
                payment_status: PaymentStatus.UNPAID,
            } as any);

            const result = await verifyPaymentReturnService({
                vnp_TxnRef: 'ORD999',
                vnp_ResponseCode: '11',
            });

            expect(result.isSuccess).toBe(false);
            expect(result.message).toContain('hết thời gian thanh toán');
            expect(prismaMock.order.update).toHaveBeenCalledWith({
                where: { id: 10 },
                data: {
                    payment_status: PaymentStatus.FAILED,
                    deleted_at: expect.any(Date),
                },
            });
        });
    });

    describe('repayOrderPaymentService', () => {
        it('ném lỗi nếu đơn hàng đã bị hủy mềm', async () => {
            prismaMock.order.findFirst.mockResolvedValue({
                id: 1,
                order_code: 'ORD1',
                deleted_at: new Date(),
                payment_status: PaymentStatus.FAILED,
            } as any);

            await expect(repayOrderPaymentService(7, 'ORD1')).rejects.toThrow(
                'Đơn hàng này đã bị hủy, không thể thanh toán lại'
            );
        });

        it('ném lỗi nếu đơn hàng đã thanh toán PAID', async () => {
            prismaMock.order.findFirst.mockResolvedValue({
                id: 1,
                order_code: 'ORD1',
                deleted_at: null,
                payment_status: PaymentStatus.PAID,
            } as any);

            await expect(repayOrderPaymentService(7, 1)).rejects.toThrow(
                'Đơn hàng này đã được thanh toán thành công'
            );
        });

        it('reset created_at + UNPAID và gắn hậu tố timestamp cho vnp_TxnRef khi thanh toán lại', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-01T04:00:00.000Z'));

            prismaMock.order.findFirst.mockResolvedValue({
                id: 12,
                order_code: 'ORD555',
                total_price: 400000,
                deleted_at: null,
                payment_status: PaymentStatus.FAILED,
            } as any);
            vnpayMock.buildPaymentUrl.mockReturnValue('https://sandbox.vnpayment.vn/repay');

            const result = await repayOrderPaymentService(7, 'ORD555', '10.0.0.1');

            expect(prismaMock.order.update).toHaveBeenCalledWith({
                where: { id: 12 },
                data: {
                    created_at: new Date('2026-06-01T04:00:00.000Z'),
                    payment_status: PaymentStatus.UNPAID,
                },
            });
            expect(vnpayMock.buildPaymentUrl).toHaveBeenCalledWith(
                expect.objectContaining({
                    vnp_TxnRef: `ORD555_${new Date('2026-06-01T04:00:00.000Z').getTime()}`,
                    vnp_Amount: 400000,
                })
            );
            expect(result.payment_url).toBe('https://sandbox.vnpayment.vn/repay');
        });
    });

    describe('getBankListService', () => {
        it('gọi vnpay.getBankList và trả về danh sách ngân hàng', async () => {
            const banks = [{ bank_code: 'NCB' }];
            vnpayMock.getBankList.mockResolvedValue(banks);

            await expect(getBankListService()).resolves.toEqual(banks);
        });
    });
});
