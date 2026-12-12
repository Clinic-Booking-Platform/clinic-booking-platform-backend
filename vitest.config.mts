import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        globals: true,
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        setupFiles: ['./tests/setup.ts'],
        clearMocks: true,
        restoreMocks: true,
        coverage: {
            provider: 'v8',
            reporter: ['text', 'html'],
            include: [
                'src/middleware/auth.services.ts',
                'src/services/auth/**/*.ts',
                'src/services/payment/**/*.ts',
                'src/services/order/**/*.ts',
                'src/services/cart/**/*.ts',
                'src/services/schedule/**/*.ts',
                'src/services/appointment/**/*.ts',
                'src/services/medical-record/**/*.ts',
                'src/services/prescription/**/*.ts',
            ],
        },
    },
});
