/**
 * Builds the guardian-screens preview as the identity window's own bundle is built, so it wears the
 * seed's theme (`WE_SEED=seeds/coasys.seed.json` for Coasys Glow). The output is not tracked.
 * NOT CONNECTED: see `main.ts`.
 */
import { resolve } from 'node:path';

import { defineConfig } from 'vite';

import { seedBase } from '../../../scripts/seed-vite.mjs';
import { identityWindowConfig } from '../vite.js';

export default defineConfig(
  identityWindowConfig({
    root: import.meta.dirname,
    outDir: resolve(import.meta.dirname, process.env.WE_PREVIEW_OUT ?? '../../../.screenshots/identity-preview'),
    ...seedBase(),
  }),
);
