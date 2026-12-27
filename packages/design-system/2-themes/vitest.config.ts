import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The sanitiser parses CSS with the browser's own parser, so it needs a DOM. The other suites
    // here are pure functions and do not care.
    environment: 'jsdom',
    // Applying a whole theme writes several hundred variables one setProperty at a time, and the
    // simulated DOM re-serialises the inline style on each, so a test that applies a few themes runs
    // for a second here and passes 5s on a busy CI runner. A real browser does not pay this.
    testTimeout: 20_000,
  },
});
