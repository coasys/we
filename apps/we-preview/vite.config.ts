import { contentSecurityPolicy, rewriteKnockoutGlobalEval } from '@we/csp/vite';
import { globeLayerAssets } from '@we/globe-layers/vite';
import { cesiumAssets } from '@we/globe-widget/vite';
import path from 'path';
import { defineConfig } from 'vite';
import solidPlugin from 'vite-plugin-solid';

import { seedPath, weSeed } from '../../scripts/seed-vite.mjs';

const MOSS_DIR = process.env.AD4M_SPEC_MOSS_DIR ?? '/home/data/code/ad4m-spec-moss';

/**
 * Inside the local ad4m-spec checkout, `@ad4m-spec/*` is that checkout's own source, not WE's pinned
 * copy (the Moss adapter needs a newer adapter-ad4m than WE pins). Everything else is untouched.
 */
const mossOwnPackages = {
  name: 'moss-own-ad4m-spec',
  enforce: 'pre' as const,
  resolveId(id: string, importer?: string) {
    if (!importer?.startsWith(MOSS_DIR)) return null;
    const m = /^@ad4m-spec\/([a-z0-9-]+)$/.exec(id);
    return m ? path.join(MOSS_DIR, 'packages', m[1], 'src/index.ts') : null;
  },
};

// Experiment (REAL-MOSS-DEMO.md): run as a Moss dev tool. Moss frames the page and the bridge evals
// Moss's applet-iframe script, so the frame-ancestors / eval policy is off for that run only.
const WEAVE_ROLE = process.env.VITE_WEAVE_ROLE;
const ROOT = path.resolve(import.meta.dirname, '../..');

export default defineConfig({
  assetsInclude: ['**/*.glb'],
  // The web app's policy, so a template that the preview draws and the app refuses cannot pass here.
  plugins: [
    mossOwnPackages,
    weSeed(),
    solidPlugin(),
    ...(WEAVE_ROLE ? [] : [contentSecurityPolicy({ host: 'web', seedFile: seedPath() })]),
    rewriteKnockoutGlobalEval(),
    cesiumAssets(),
    globeLayerAssets(),
  ],
  server: {
    // 3000 is we-web, 3200 is the portable-slice playground. Distinct so the preview host can run
    // beside a real app — comparing the two is how you find out the preview is lying.
    port: 3100,
    // The root seed lives above this package.
    // …and the local ad4m-spec checkout the Moss experiment imports (`?backend=scope&scope=moss`).
    fs: { allow: ['../..', MOSS_DIR] },
  },
  build: {
    target: 'esnext',
    // This host bundles the same app shell, so it carries the same on-demand Cesium and three.js
    // chunks. See apps/we-web/vite.config.ts for the full reasoning and what it costs.
    chunkSizeWarningLimit: 3500,
  },
  resolve: {
    alias: {
      '@shared': path.resolve(import.meta.dirname, '../../packages/app-shell/src/shared'),
      '@solid': path.resolve(import.meta.dirname, '../../packages/app-shell/src/frameworks/solid'),
      // Experiment (SEMTREE-VIEW.md): the Moss adapter from a local ad4m-spec checkout, not a package.
      '@msgpack/msgpack': path.join(ROOT, 'node_modules/.pnpm/@msgpack+msgpack@2.8.0/node_modules/@msgpack/msgpack'),
      'js-base64': path.join(ROOT, 'node_modules/.pnpm/js-base64@3.9.3/node_modules/js-base64/base64.mjs'),
      '@coasys/ad4m': path.resolve(import.meta.dirname, '../../packages/app-shell/node_modules/@coasys/ad4m'),
      '@ad4m-spec-local/ad4m': path.join(MOSS_DIR, 'packages/adapter-ad4m/src/index.ts'),
      '@ad4m-spec-local/moss': path.join(MOSS_DIR, 'packages/scope-moss-semtree/src/index.ts'),
    },
  },
});
