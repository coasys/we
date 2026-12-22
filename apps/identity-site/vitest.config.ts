import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The unit tests read the development switch with the flag on; `anyDeviceSwitch(false, ...)` covers it off.
  define: { __DEV_SWITCH__: true },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
});
