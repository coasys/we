import { defineConfig, devices } from '@playwright/test';

// One worker: the tests share fixed local ports, and the browsers run one after the other.
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 60_000,
  reporter: 'list',
  // What a failed test saw, step by step: `npx playwright show-trace test-results/<test>/trace.zip`.
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
