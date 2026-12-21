import { rewriteKnockoutGlobalEval } from '@we/csp/vite';
import { globeLayerAssets } from '@we/globe-layers/vite';
import { cesiumAssets } from '@we/globe-widget/vite';
import { resolve } from 'path';
import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';

import { weSeed } from '../../scripts/seed-vite.mjs';

export default defineConfig({
  // The policy itself is a header main.js sets, from the file the prebuild writes — so no meta tag
  // here. The rewrite is what lets the globe load under a policy without 'unsafe-eval'.
  plugins: [weSeed(), solid(), rewriteKnockoutGlobalEval(), cesiumAssets(), globeLayerAssets()],
  assetsInclude: ['**/*.glb'],
  // Absolute, because the packaged app is served over HTTP from the root of the launcher server and
  // routes are client-side. A relative base resolves `./assets/…` against the current URL, so a
  // reload at `/space/<id>/about` asked for `/space/<id>/assets/…`, got index.html back from the
  // SPA fallback, and refused it as a module script.
  base: '/',
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, 'src'),
      // Resolve @we/app-shell internal aliases
      '@shared': resolve(import.meta.dirname, '../../packages/app-shell/src/shared'),
      '@solid': resolve(import.meta.dirname, '../../packages/app-shell/src/frameworks/solid'),
    },
  },
  server: { port: 3002 },
  build: {
    target: 'esnext',
    outDir: 'dist',
    // Above the 500 kB default because the chunks that crossed it are the on-demand Cesium and
    // three.js bundles. See apps/we-web/vite.config.ts for the full reasoning and what it costs.
    chunkSizeWarningLimit: 3500,
  },
  // Never pre-bundle local file: deps — hard links break on rebuild, causing
  // Vite's dep optimizer cache to serve stale content after restart.
  //
  // The scan starts from index.html only. By default it takes every .html in the folder, and
  // identity/index.html imports virtual modules that only vite.identity.config.ts provides. That
  // failed the whole scan, so nothing was pre-bundled up front and the window reloaded each time
  // the optimizer met a new dependency (three, cesium…) while the app ran.
  optimizeDeps: { entries: ['index.html'], exclude: ['@coasys/ad4m'] },
});
