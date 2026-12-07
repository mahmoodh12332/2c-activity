import { resolve } from 'path';
import { defineConfig } from 'vitest/config';

// Unit tests for the tracking logic, shared helpers and Cloud Function helpers.
// Run: npm test
export default defineConfig({
  resolve: {
    alias: [
      { find: /^@shared$/, replacement: resolve(__dirname, 'packages/shared/src/index.ts') },
    ],
  },
  test: {
    include: ['apps/desktop/src/**/*.test.ts', 'packages/shared/src/**/*.test.ts', 'functions/src/**/*.test.ts'],
    environment: 'node',
  },
});
