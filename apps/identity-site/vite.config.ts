import path from 'node:path';

import { defineConfig } from 'vite';

import { endpoints } from './config/endpoints.mjs';
import { portalPlugins, siteOutputs } from './site-build.ts';

const site = endpoints();

export default defineConfig({
  base: '/',
  plugins: [...portalPlugins(), siteOutputs(site)],
  // A film's link and the font's licence point at files of the build, so they work without a script.
  html: {
    additionalAssetSources: {
      a: {
        srcAttributes: ['href'],
        filter: ({ attributes }) => 'data-film' in attributes || 'data-file' in attributes,
      },
    },
  },
  define: {
    // The development switch (`src/device.ts`) is compiled in only where tests need it: never in production or staging.
    __DEV_SWITCH__: JSON.stringify(site.env === 'development' || site.env === 'e2e'),
    __ENDPOINTS__: JSON.stringify({
      store: site.store,
      storeKey: site.storeKey,
      identityServices: site.identityServices,
      apps: site.apps,
    }),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Same as the portal's window: one script and one stylesheet, no inline preload helper, no inlined assets.
    modulePreload: false,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        index: path.resolve('index.html'),
        how: path.resolve('how-it-works/index.html'),
        connect: path.resolve('connect/index.html'),
        create: path.resolve('create/index.html'),
        restore: path.resolve('restore/index.html'),
        link: path.resolve('link/index.html'),
        d: path.resolve('d/index.html'),
        browsers: path.resolve('browsers/index.html'),
        o: path.resolve('o/index.html'),
      },
    },
  },
});
