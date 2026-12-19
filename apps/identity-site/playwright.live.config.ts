import { defineConfig, devices } from '@playwright/test';

// The live Connect suite starts its own stack (real executors, store, both sites) in a `beforeAll`.
// One worker and chromium only: the processes use fixed local ports, and a removed device takes
// more than a minute to reach the host.
export default defineConfig({
  testDir: 'e2e-live',
  workers: 1,
  timeout: 5 * 60_000,
  reporter: 'list',
  // A step that waits for ever fails in seconds, not at the end of the test's five minutes.
  use: { actionTimeout: 20_000, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
