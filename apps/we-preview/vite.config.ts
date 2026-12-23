import { contentSecurityPolicy, rewriteKnockoutGlobalEval } from '@we/csp/vite';
import { globeLayerAssets } from '@we/globe-layers/vite';
import { cesiumAssets } from '@we/globe-widget/vite';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import solidPlugin from 'vite-plugin-solid';

import { seedPath, weSeed } from '../../scripts/seed-vite.mjs';

/**
 * An example's sample, as a fixture, at `/__example-fixture/<id>.json`: what `?fixture=<example id>`
 * loads. Built here, in node, because a cartridge is build-time code — it reads its fonts and pictures
 * from disk — and is never part of the app the browser runs. Development only.
 */
function exampleFixtures(): Plugin {
  return {
    name: 'we-preview-example-fixtures',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__example-fixture/', (req, res, next) => {
        const id = (req.url ?? '').replace(/^\//, '').replace(/\.json(\?.*)?$/, '');
        void (async () => {
          const { examples } = (await server.ssrLoadModule('@we/template-cartridges/examples')) as {
            examples: { cartridge: { id: string } }[];
          };
          const { toFixture, coasys, coasysNext, coasysCalm } = (await server.ssrLoadModule(
            '@we/template-cartridges',
          )) as {
            toFixture: (cartridge: unknown) => unknown;
            coasys: { id: string };
            coasysNext: { id: string };
            coasysCalm: { id: string };
          };
          // The examples, and the Coasys apps, whose samples are what their designs were drawn from.
          const example = [
            ...examples,
            { cartridge: coasys },
            { cartridge: coasysNext },
            { cartridge: coasysCalm },
          ].find((entry) => entry.cartridge.id === id);
          if (!example) {
            res.statusCode = 404;
            res.end(`no example '${id}'`);
            return;
          }
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(toFixture(example.cartridge)));
        })().catch(next);
      });
    },
  };
}

export default defineConfig({
  assetsInclude: ['**/*.glb'],
  // The web app's policy, so a template that the preview draws and the app refuses cannot pass here.
  plugins: [
    weSeed(),
    exampleFixtures(),
    solidPlugin(),
    contentSecurityPolicy({ host: 'web', seedFile: seedPath() }),
    rewriteKnockoutGlobalEval(),
    cesiumAssets(),
    globeLayerAssets(),
  ],
  server: {
    // 3000 is we-web, 3200 is the portable-slice playground. Distinct so the preview host can run
    // beside a real app — comparing the two is how you find out the preview is lying.
    port: 3100,
    // The root seed lives above this package.
    fs: { allow: ['../..'] },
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
    },
  },
});
