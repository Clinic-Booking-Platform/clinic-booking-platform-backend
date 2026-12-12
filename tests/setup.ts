import { beforeEach, vi } from 'vitest';
import { prismaMock, resetPrismaMock } from './helpers/prisma-mock.js';

vi.mock('../src/config/client.js', () => ({
    prisma: prismaMock,
}));

beforeEach(() => {
    resetPrismaMock();
});
