/**
 * The Vite config of the app's error page (`src/error/`), with the app's name written into it.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '../../src/error');

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** `appName` is the seed's (`mobileOf` in `scripts/seed.cjs`). */
export function errorPageConfig({ outDir, appName }) {
  return {
    configFile: false,
    root,
    base: '/mobile/',
    logLevel: 'warn',
    plugins: [
      {
        name: 'we-app-name',
        transformIndexHtml: (html) => html.replace('%APP_NAME%', () => escapeHtml(appName)),
      },
    ],
    build: {
      outDir,
      emptyOutDir: false,
      // This page is what tells someone whose WebView is too old for WE what to do, so it is built
      // for the oldest one the app installs on: Android 11 (minSdk 30) ships WebView 83. iOS 15 is
      // the oldest Capacitor 8 supports.
      target: ['chrome83', 'safari15'],
      // One file: the page must not depend on anything else loading.
      assetsInlineLimit: Number.MAX_SAFE_INTEGER,
      cssCodeSplit: false,
      modulePreload: false,
      rollupOptions: { input: resolve(root, 'error.html') },
    },
  };
}
