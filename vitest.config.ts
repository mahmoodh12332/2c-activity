import { resolve } from 'path';
import { defineConfig } from 'vitest/config';

// Unit tests for the desktop app and the shared helpers.
// Run: npm test
export default defineConfig({
  resolve: {
    alias: [
      { find: /^@shared$/, replacement: resolve(__dirname, 'packages/shared/src/index.ts') },
    ],
  },
  test: {
    include: ['apps/desktop/src/**/*.test.ts', 'packages/shared/src/**/*.test.ts'],
    environment: 'node',
  },
});
