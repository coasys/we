import { defineConfig } from 'vitest/config';

/*
  The editing session's tests run it under each reactivity engine, Solid's among them — so the browser
  build of solid-js, inlined so Node's own resolution does not hand back the server build, whose
  effects never run again.
*/
const SESSION_TESTS = ['tests/session/**/*.test.ts'];

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'editor',
          globals: true,
          // `src/**` as well as `tests/**`: a test written beside the module it covers is the repo's
          // usual placement, and one added here was silently never run — which is the worst outcome
          // available, since it reports as a passing suite.
          include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
          exclude: ['**/node_modules/**', ...SESSION_TESTS],
        },
      },
      {
        resolve: { conditions: ['development', 'browser'] },
        ssr: { resolve: { conditions: ['development', 'browser'], externalConditions: ['development', 'browser'] } },
        test: {
          name: 'session',
          globals: true,
          environment: 'node',
          include: SESSION_TESTS,
          setupFiles: ['./tests/session/reactivitySeed.ts'],
          server: { deps: { inline: [/solid-js/] } },
        },
      },
    ],
  },
});
