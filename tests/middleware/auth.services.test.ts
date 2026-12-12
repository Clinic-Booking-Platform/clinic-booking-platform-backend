import { describe, it, expect, vi, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import { prismaMock } from '../helpers/prisma-mock.js';

import {
    AuthService,
    loginService,
    authMiddlewareClients,
    authMiddlewareADMIN,
    authMiddlewareDOCTOR,
} from '../../src/middleware/auth.services.js';

const createMockRes = () => {
    const res: any = {};
    res.status = vi.fn().mockReturnValue(res);
    res.json = vi.fn().mockReturnValue(res);
    return res;
};

describe('auth.services (AuthService, loginService & JWT middlewares)', () => {
    beforeEach(() => {
        process.env.JWT_SECRET = 'test_secret_key';
        process.env.JWT_EXPIRES_IN = '1d';
    });

    describe('AuthService', () => {
        it('hashPassword và comparePassword hoạt động đúng với mật khẩu thật', async () => {
            const hash = await AuthService.hashPassword('MatKhau123!');
            expect(hash).not.toBe('MatKhau123!');
            expect(await AuthService.comparePassword('MatKhau123!', hash)).toBe(true);
            expect(await AuthService.comparePassword('SaiMatKhau', hash)).toBe(false);
        });
    });

    describe('loginService', () => {
        it('trả về access_token và payload user khi đăng nhập đúng', async () => {
            const hashedPassword = await bcrypt.hash('password123', 4);
            prismaMock.user.findFirst.mockResolvedValue({
                id: 1,
                email: 'user@clinic.vn',
                password: hashedPassword,
                full_name: 'Nguyễn Văn A',
                phone_number: '0901234567',
                avatar: null,
                roleId: 2,
                role: { id: 2, name: 'USER' },
            } as any);

            const result = await loginService('user@clinic.vn', 'password123');

            expect(result.user).toEqual({
                id: 1,
                email: 'user@clinic.vn',
                full_name: 'Nguyễn Văn A',
                phone_number: '0901234567',
                avatar: null,
                roleId: 2,
                role: 'USER',
            });
            const decoded = jwt.verify(result.access_token, 'test_secret_key') as any;
            expect(decoded.id).toBe(1);
            expect(decoded.role).toBe('USER');
        });

        it('ném lỗi khi không tìm thấy user', async () => {
            prismaMock.user.findFirst.mockResolvedValue(null);

            await expect(loginService('notfound@clinic.vn', '123456')).rejects.toThrow(
                'Email hoặc mật khẩu không đúng.'
            );
        });

        it('ném lỗi khi mật khẩu sai', async () => {
            const hashedPassword = await bcrypt.hash('correct_pass', 4);
            prismaMock.user.findFirst.mockResolvedValue({
                id: 1,
                email: 'user@clinic.vn',
                password: hashedPassword,
                role: { name: 'USER' },
            } as any);

            await expect(loginService('user@clinic.vn', 'wrong_pass')).rejects.toThrow(
                'Email hoặc mật khẩu không đúng.'
            );
        });
    });

    describe('authMiddlewareClients', () => {
        it('trả về 401 nếu thiếu Authorization header', async () => {
            const req: any = { headers: {} };
            const res = createMockRes();
            const next = vi.fn();

            await authMiddlewareClients(req, res, next);

            expect(res.status).toHaveBeenCalledWith(401);
            expect(next).not.toHaveBeenCalled();
        });

        it('trả về 403 nếu token không hợp lệ', async () => {
            const req: any = { headers: { authorization: 'Bearer invalid.token.here' } };
            const res = createMockRes();
            const next = vi.fn();

            await authMiddlewareClients(req, res, next);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(next).not.toHaveBeenCalled();
        });

        it('gán req.user và gọi next() khi token hợp lệ', async () => {
            const token = jwt.sign({ id: 5, role: 'USER' }, 'test_secret_key');
            const req: any = { headers: { authorization: `Bearer ${token}` } };
            const res = createMockRes();
            const next = vi.fn();

            await authMiddlewareClients(req, res, next);

            expect(req.user.id).toBe(5);
            expect(next).toHaveBeenCalledOnce();
        });
    });

    describe('authMiddlewareADMIN', () => {
        it('trả về 403 nếu role không phải ADMIN', async () => {
            const token = jwt.sign({ id: 2, role: 'USER' }, 'test_secret_key');
            const req: any = { headers: { authorization: `Bearer ${token}` } };
            const res = createMockRes();
            const next = vi.fn();

            await authMiddlewareADMIN(req, res, next);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith({
                data: null,
                message: 'Không có quyền truy cập (yêu cầu ADMIN)',
            });
            expect(next).not.toHaveBeenCalled();
        });

        it('gọi next() khi role là ADMIN', async () => {
            const token = jwt.sign({ id: 1, role: 'ADMIN' }, 'test_secret_key');
            const req: any = { headers: { authorization: `Bearer ${token}` } };
            const res = createMockRes();
            const next = vi.fn();

            await authMiddlewareADMIN(req, res, next);

            expect(next).toHaveBeenCalledOnce();
        });
    });

    describe('authMiddlewareDOCTOR', () => {
        it('trả về 403 nếu role là USER', async () => {
            const token = jwt.sign({ id: 3, role: 'USER' }, 'test_secret_key');
            const req: any = { headers: { authorization: `Bearer ${token}` } };
            const res = createMockRes();
            const next = vi.fn();

            await authMiddlewareDOCTOR(req, res, next);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(next).not.toHaveBeenCalled();
        });

        it('cho phép cả DOCTOR và ADMIN đi qua', async () => {
            for (const role of ['DOCTOR', 'ADMIN']) {
                const token = jwt.sign({ id: 10, role }, 'test_secret_key');
                const req: any = { headers: { authorization: `Bearer ${token}` } };
                const res = createMockRes();
                const next = vi.fn();

                await authMiddlewareDOCTOR(req, res, next);

                expect(next).toHaveBeenCalledOnce();
            }
        });
    });
});
