import { describe, it, expect } from 'vitest';
import { prismaMock } from '../helpers/prisma-mock.js';
import {
    getCartByUserService,
    addToCartService,
    updateCartQuantityService,
    deleteCartItemService,
    clearCartService,
    getAllCartsAdminService,
    getCartDetailAdminService,
} from '../../src/services/cart/cart.service.js';

describe('cart.service', () => {
    describe('getCartByUserService', () => {
        it('trả về giỏ hàng rỗng nếu user chưa có giỏ', async () => {
            prismaMock.cart.findUnique.mockResolvedValue(null);

            const result = await getCartByUserService(7);

            expect(result).toEqual({
                id: null,
                user_id: 7,
                sum: 0,
                cart_details: [],
                total_items: 0,
                total_amount: 0,
            });
        });

        it('tính tổng tiền và tự động đồng bộ lại cột sum nếu bị lệch', async () => {
            prismaMock.cart.findUnique.mockResolvedValue({
                id: 1,
                user_id: 7,
                sum: 99, // lệch so với tổng quantity thực tế = 3
                cart_details: [
                    { id: 10, package_id: 1, quantity: 2, price: 200000 },
                    { id: 11, package_id: 2, quantity: 1, price: 150000 },
                ],
            } as any);

            const result = await getCartByUserService(7);

            expect(prismaMock.cart.update).toHaveBeenCalledWith({
                where: { id: 1 },
                data: { sum: 3 },
            });
            expect(result.total_items).toBe(3);
            expect(result.total_amount).toBe(550000);
        });
    });

    describe('addToCartService', () => {
        it('ném lỗi nếu gói khám không tồn tại hoặc đã bị xóa mềm', async () => {
            prismaMock.package.findUnique.mockResolvedValue({ id: 1, deleted_at: new Date() } as any);

            await expect(addToCartService(7, { package_id: 1 })).rejects.toThrow(
                'Gói khám không tồn tại hoặc đã ngừng cung cấp'
            );
        });

        it('tạo mới giỏ hàng với giá ưu tiên discount_price khi user chưa có giỏ', async () => {
            prismaMock.package.findUnique.mockResolvedValue({
                id: 1,
                price: 500000,
                discount_price: 350000,
                deleted_at: null,
            } as any);
            prismaMock.cart.findUnique.mockResolvedValue(null);

            const res = await addToCartService(7, { package_id: 1 });

            expect(res).toBe(true);
            expect(prismaMock.cart.create).toHaveBeenCalledWith({
                data: {
                    user_id: 7,
                    sum: 1,
                    cart_details: {
                        create: {
                            package_id: 1,
                            quantity: 1,
                            price: 350000,
                        },
                    },
                },
            });
        });

        it('cộng dồn quantity +1 và cập nhật sum nếu gói đã có trong giỏ', async () => {
            prismaMock.package.findUnique.mockResolvedValue({
                id: 1,
                price: 500000,
                discount_price: null,
                deleted_at: null,
            } as any);
            prismaMock.cart.findUnique.mockResolvedValue({ id: 10, user_id: 7 } as any);
            prismaMock.cartDetail.findFirst.mockResolvedValue({
                id: 100,
                cart_id: 10,
                package_id: 1,
                quantity: 2,
            } as any);
            prismaMock.cartDetail.aggregate.mockResolvedValue({ _sum: { quantity: 3 } } as any);

            await addToCartService(7, { package_id: 1 });

            expect(prismaMock.cartDetail.update).toHaveBeenCalledWith({
                where: { id: 100 },
                data: { quantity: 3, price: 500000 },
            });
            expect(prismaMock.cart.update).toHaveBeenCalledWith({
                where: { id: 10 },
                data: { sum: 3 },
            });
        });
    });

    describe('updateCartQuantityService', () => {
        it('ném lỗi nếu gói khám đã ngừng cung cấp', async () => {
            prismaMock.cart.findUnique.mockResolvedValue({ id: 10 } as any);
            prismaMock.cartDetail.findFirst.mockResolvedValue({
                id: 100,
                package: { id: 1, deleted_at: new Date(), price: 100000, discount_price: null },
            } as any);

            await expect(updateCartQuantityService(7, 1, 5)).rejects.toThrow(
                'Gói khám này đã ngừng cung cấp'
            );
        });

        it('cập nhật số lượng và trả về giỏ hàng mới nhất', async () => {
            prismaMock.cart.findUnique
                .mockResolvedValueOnce({ id: 10, user_id: 7 } as any)
                .mockResolvedValueOnce({
                    id: 10,
                    user_id: 7,
                    sum: 5,
                    cart_details: [{ id: 100, package_id: 1, quantity: 5, price: 200000 }],
                } as any);
            prismaMock.cartDetail.findFirst.mockResolvedValue({
                id: 100,
                package: { id: 1, deleted_at: null, price: 250000, discount_price: 200000 },
            } as any);
            prismaMock.cartDetail.aggregate.mockResolvedValue({ _sum: { quantity: 5 } } as any);

            const result = await updateCartQuantityService(7, 1, 5);

            expect(prismaMock.cartDetail.update).toHaveBeenCalledWith({
                where: { id: 100 },
                data: { quantity: 5, price: 200000 },
            });
            expect(result.total_amount).toBe(1000000);
        });
    });

    describe('deleteCartItemService', () => {
        it('xóa luôn bản ghi Cart nếu xóa sản phẩm cuối cùng trong giỏ', async () => {
            prismaMock.cart.findUnique.mockResolvedValue({ id: 10 } as any);
            prismaMock.cartDetail.findFirst.mockResolvedValue({ id: 100 } as any);
            prismaMock.cartDetail.count.mockResolvedValue(0);

            const res = await deleteCartItemService(7, 1);

            expect(prismaMock.cart.delete).toHaveBeenCalledWith({ where: { id: 10 } });
            expect(res.cart_deleted).toBe(true);
        });

        it('chỉ cập nhật sum nếu vẫn còn sản phẩm khác trong giỏ', async () => {
            prismaMock.cart.findUnique.mockResolvedValue({ id: 10 } as any);
            prismaMock.cartDetail.findFirst.mockResolvedValue({ id: 100 } as any);
            prismaMock.cartDetail.count.mockResolvedValue(1);
            prismaMock.cartDetail.aggregate.mockResolvedValue({ _sum: { quantity: 2 } } as any);

            const res = await deleteCartItemService(7, 1);

            expect(prismaMock.cart.delete).not.toHaveBeenCalled();
            expect(prismaMock.cart.update).toHaveBeenCalledWith({
                where: { id: 10 },
                data: { sum: 2 },
            });
            expect(res.cart_deleted).toBe(false);
        });
    });

    describe('clearCartService', () => {
        it('ném lỗi nếu giỏ hàng không tồn tại', async () => {
            prismaMock.cart.findUnique.mockResolvedValue(null);

            await expect(clearCartService(7)).rejects.toThrow('Giỏ hàng không tồn tại');
        });

        it('xóa toàn bộ cartDetail và xóa luôn Cart trong transaction', async () => {
            prismaMock.cart.findUnique.mockResolvedValue({ id: 10 } as any);

            const res = await clearCartService(7);

            expect(prismaMock.cartDetail.deleteMany).toHaveBeenCalledWith({ where: { cart_id: 10 } });
            expect(prismaMock.cart.delete).toHaveBeenCalledWith({ where: { id: 10 } });
            expect(res.cart_deleted).toBe(true);
        });
    });

    describe('getAllCartsAdminService & getCartDetailAdminService', () => {
        it('tính tổng tiền từng giỏ hàng cho Admin', async () => {
            prismaMock.cart.count.mockResolvedValue(1);
            prismaMock.cart.findMany.mockResolvedValue([
                { id: 10, user_id: 7, sum: 3, user: { id: 7, full_name: 'A' } },
            ] as any);
            prismaMock.cartDetail.findMany.mockResolvedValue([
                { cart_id: 10, quantity: 3, price: 100000 },
            ] as any);

            const res = await getAllCartsAdminService({ page: 1, pageSize: 5 });

            expect(res.carts[0].total_amount).toBe(300000);
            expect(res.pagination.total).toBe(1);
        });

        it('ném lỗi nếu Admin tìm giỏ hàng không tồn tại', async () => {
            prismaMock.cart.findFirst.mockResolvedValue(null);

            await expect(getCartDetailAdminService(999)).rejects.toThrow(
                'Không tìm thấy giỏ hàng của người dùng'
            );
        });
    });
});
