import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // A test without an assertion fails, and a spy ends with its test.
    expect: { requireAssertions: true },
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      include: ['contract/**/*.ts', 'server/**/*.ts', 'ui/**/*.ts'],
      exclude: ['**/*.test.ts'],
      thresholds: { 100: true, perFile: true },
    },
  },
});
