import { defineConfig, devices } from '@playwright/test';

// The live Connect suite starts its own stack (identity services, identity store, identity site, two
// executors, the desktop's custody service and the web app under Vite) in a `beforeAll`: the site and
// the app are built for ports and keys that are new at every start, so Playwright's `webServer` cannot
// start them. One worker and Chromium only. `WE_CHROME` names a Chrome to drive instead of
// Playwright's own Chromium.
export default defineConfig({
  testDir: 'e2e-live',
  // Not `*.spec.ts`: this app's `pnpm test` is vitest, which would load a Playwright file.
  testMatch: '*.live.ts',
  workers: 1,
  timeout: 10 * 60_000,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'e2e-live/report' }]],
  // A step that waits for ever fails in seconds, not at the end of the test's ten minutes.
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
