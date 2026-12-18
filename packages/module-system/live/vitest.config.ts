import { defineConfig } from 'vitest/config';

// The dev tools (`devCursors.ts`) exist only where `import.meta.env.DEV` is true, and Vite derives that
// from NODE_ENV. A shell with NODE_ENV=production made it false, so every dev-cursor test failed with
// "addFakeCursor is not a function". Tests are not a production build.
if (process.env.NODE_ENV === 'production') process.env.NODE_ENV = 'test';

export default defineConfig({
  test: {
    exclude: ['**/node_modules/**', 'dist/**'],
    environment: 'node',
    globals: true,
  },
});
