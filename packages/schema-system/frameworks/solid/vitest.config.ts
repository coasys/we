import { fileURLToPath } from 'node:url';

import solidPlugin from 'vite-plugin-solid';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [solidPlugin()],
  resolve: {
    // Test the checked-in source, not a built dist: without the aliases, @we/schema-shared and the
    // expression language it imports resolve to dist/index.js and an edit to either src would not
    // be what these tests run.
    alias: {
      '@we/expressions': fileURLToPath(new URL('../../expressions/src/index.ts', import.meta.url)),
      '@we/schema-shared': fileURLToPath(new URL('../../shared/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'happy-dom',
    // Applying a whole theme writes several hundred variables one setProperty at a time, and the
    // simulated DOM re-serialises the inline style on each, so a test that applies a few themes runs
    // for a second here and passes 5s on a busy CI runner. A real browser does not pay this.
    testTimeout: 20_000,
  },
});
