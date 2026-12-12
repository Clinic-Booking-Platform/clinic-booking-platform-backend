import { PrismaClient } from '@prisma/client';
import { DeepMockProxy, mockDeep, mockReset } from 'vitest-mock-extended';

/**
 * PrismaClient mock dùng chung cho toàn bộ Unit Test.
 * Hỗ trợ tự động cả 2 kiểu prisma.$transaction:
 *   1. Callback: prisma.$transaction(async (tx) => ...) -> truyền chính prismaMock vào làm tx
 *   2. Array:    prisma.$transaction([op1, op2])       -> Promise.all(ops)
 */
export type PrismaMock = DeepMockProxy<PrismaClient>;

export const prismaMock: PrismaMock = mockDeep<PrismaClient>();

export const setupTransactionMock = (): void => {
    prismaMock.$transaction.mockImplementation((arg: any) => {
        if (typeof arg === 'function') {
            return arg(prismaMock);
        }
        if (Array.isArray(arg)) {
            return Promise.all(arg);
        }
        return Promise.resolve(arg);
    });
};

export const resetPrismaMock = (): void => {
    mockReset(prismaMock);
    setupTransactionMock();
};

setupTransactionMock();
