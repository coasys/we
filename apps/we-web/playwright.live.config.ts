import { defineConfig, devices } from '@playwright/test';

// The live sign-in suite starts its own stack (identity store, two executors, the holder and the
// web app under Vite) in a `beforeAll`: the app is built for the store's key, which is new at every
// start, so Playwright's `webServer` cannot start it. One worker and Chromium only. `WE_CHROME`
// names a Chrome to drive instead of Playwright's own Chromium.
export default defineConfig({
  testDir: 'e2e-live',
  // Not `*.spec.ts`: this app's `pnpm test` is vitest, which would load a Playwright file.
  testMatch: '*.live.ts',
  workers: 1,
  timeout: 5 * 60_000,
  reporter: 'list',
  // A step that waits for ever fails in seconds, not at the end of the test's five minutes.
  use: { actionTimeout: 20_000, trace: 'retain-on-failure' },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(process.env.WE_CHROME ? { launchOptions: { executablePath: process.env.WE_CHROME } } : {}),
      },
    },
  ],
});
