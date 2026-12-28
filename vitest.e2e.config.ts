import { defineConfig } from 'vitest/config';

// End-to-end tests: they load the built extension (npm run build) in
// Chromium and Firefox. Browsers start slowly on CI runners, especially on
// Windows, and run one file at a time.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/e2e/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // Screens change after the extension reads and writes its storage.
    expect: { poll: { timeout: 10_000 } },
  },
});
