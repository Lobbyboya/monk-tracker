import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['web/src/**/*.test.ts', 'tools/*.test.ts', 'supabase/tests/**/*.test.ts'],
    globalSetup: ['supabase/tests/postgres.ts'],
    testTimeout: 20_000
  }
});
