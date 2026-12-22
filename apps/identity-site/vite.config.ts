import path from 'node:path';

import { defineConfig } from 'vite';

import { endpoints } from './config/endpoints.mjs';
import { sharedParts, siteOutputs } from './site-build.ts';

const site = endpoints();

export default defineConfig({
  base: '/',
  plugins: [sharedParts(), siteOutputs(site)],
  // The link to the font's licence points at a file of the build.
  html: {
    additionalAssetSources: {
      a: {
        srcAttributes: ['href'],
        filter: ({ attributes }) => 'data-file' in attributes,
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
      captchaPage: site.captchaPage,
      apps: site.apps,
      nativeApp: { name: site.nativeApp.name },
    }),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // One script and one stylesheet, no inline preload helper, no inlined assets.
    modulePreload: false,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        index: path.resolve('index.html'),
        // Without it Pages answers any address with the home page, and no rule gives that one a policy.
        notFound: path.resolve('404.html'),
        how: path.resolve('how-it-works/index.html'),
        connect: path.resolve('connect/index.html'),
        create: path.resolve('create/index.html'),
        restore: path.resolve('restore/index.html'),
        email: path.resolve('email/index.html'),
        emailDone: path.resolve('email/done/index.html'),
        link: path.resolve('link/index.html'),
        d: path.resolve('d/index.html'),
        me: path.resolve('me/index.html'),
        o: path.resolve('o/index.html'),
      },
    },
  },
});
