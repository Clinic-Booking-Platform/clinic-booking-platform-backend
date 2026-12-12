import { describe, it, expect, vi, beforeEach } from 'vitest';
import { prismaMock } from '../helpers/prisma-mock.js';

vi.mock('../../src/middleware/auth.services.js', () => ({
    AuthService: {
        hashPassword: vi.fn().mockResolvedValue('hashed_password'),
    },
}));

import { isEmail, Register_User, Register_Doctor } from '../../src/services/auth/auth.service.js';
import { AuthService } from '../../src/middleware/auth.services.js';

describe('auth.service', () => {
    beforeEach(() => {
        vi.mocked(AuthService.hashPassword).mockResolvedValue('hashed_password');
    });

    describe('isEmail', () => {
        it('trả về user nếu email đã tồn tại', async () => {
            prismaMock.user.findUnique.mockResolvedValue({ id: 1, email: 'a@b.com' } as any);

            const result = await isEmail('a@b.com');

            expect(result).toEqual({ id: 1, email: 'a@b.com' });
            expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { email: 'a@b.com' } });
        });
    });

    describe('Register_User', () => {
        it('tạo user mới với role USER và mật khẩu đã hash', async () => {
            prismaMock.role.findFirst.mockResolvedValue({ id: 2, name: 'USER' } as any);
            prismaMock.user.create.mockResolvedValue({
                id: 10,
                email: 'new@clinic.vn',
                full_name: 'Bệnh Nhân A',
                roleId: 2,
            } as any);

            const user = await Register_User('new@clinic.vn', '123456', 'Bệnh Nhân A');

            expect(AuthService.hashPassword).toHaveBeenCalledWith('123456');
            expect(prismaMock.user.create).toHaveBeenCalledWith({
                data: {
                    email: 'new@clinic.vn',
                    password: 'hashed_password',
                    full_name: 'Bệnh Nhân A',
                    roleId: 2,
                },
            });
            expect(user.id).toBe(10);
        });

        it('ném lỗi nếu hệ thống chưa có role USER', async () => {
            prismaMock.role.findFirst.mockResolvedValue(null);

            await expect(Register_User('new@clinic.vn', '123456', 'Bệnh Nhân A')).rejects.toThrow(
                'Không tìm thấy vai trò Người dùng (USER) trong hệ thống.'
            );
        });
    });

    describe('Register_Doctor', () => {
        it('tạo đồng thời user DOCTOR và hồ sơ doctor trong transaction', async () => {
            prismaMock.role.findFirst.mockResolvedValue({ id: 3, name: 'DOCTOR' } as any);
            prismaMock.specialty.findFirst.mockResolvedValue({ id: 5, name: 'Tim mạch' } as any);
            prismaMock.user.create.mockResolvedValue({ id: 20 } as any);
            prismaMock.doctor.create.mockResolvedValue({ id: 99, user_id: 20 } as any);

            const result = await Register_Doctor('doc@clinic.vn', '123456', 'BS. Minh', 300000, 5);

            expect(result).toBe(true);
            expect(prismaMock.doctor.create).toHaveBeenCalledWith({
                data: {
                    user_id: 20,
                    specialty_id: 5,
                    price: 300000,
                    description: 'Bác sĩ chuyên khoa Tim mạch',
                },
            });
        });

        it('ném lỗi nếu không tìm thấy role DOCTOR', async () => {
            prismaMock.role.findFirst.mockResolvedValue(null);

            await expect(
                Register_Doctor('doc@clinic.vn', '123456', 'BS. Minh', 300000, 5)
            ).rejects.toThrow('Không tìm thấy vai trò Bác sĩ (DOCTOR) trong hệ thống.');
        });

        it('ném lỗi nếu chuyên khoa không tồn tại', async () => {
            prismaMock.role.findFirst.mockResolvedValue({ id: 3, name: 'DOCTOR' } as any);
            prismaMock.specialty.findFirst.mockResolvedValue(null);

            await expect(
                Register_Doctor('doc@clinic.vn', '123456', 'BS. Minh', 300000, 999)
            ).rejects.toThrow('Chuyên khoa không tồn tại hoặc đã bị xóa.');
        });
    });
});
