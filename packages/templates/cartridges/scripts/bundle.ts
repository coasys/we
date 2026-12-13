/**
 * Write each cartridge as a bundle file, under `bundles/` at the repository root.
 *
 *   pnpm --filter @we/template-cartridges bundle
 *
 * The files are checked in: they are what a deployment names in its seed (`bundles`) and what
 * somebody installs from a file to try the install flow. `cartridges.test.ts` fails when one has
 * drifted from its cartridge, so a change here is made by running this, not by hand.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { format, resolveConfig } from 'prettier';

import { bundleFileName, cartridgeBundles } from '../src/bundles.ts';
import { exampleFileName, examples, toExampleEntry } from '../src/examples/index.ts';

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) void main();

async function main(): Promise<void> {
  const dir = resolve(import.meta.dirname, '../../../../bundles');
  mkdirSync(resolve(dir, 'examples'), { recursive: true });
  const files = [
    ...cartridgeBundles().map((bundle) => ({ file: resolve(dir, bundleFileName(bundle.id)), data: bundle })),
    // The examples: a catalog the app reads on demand, beside the bundles a seed builds in.
    ...examples.map(toExampleEntry).map((entry) => ({
      file: resolve(dir, 'examples', exampleFileName(entry.id)),
      data: entry,
    })),
  ];
  for (const { file, data } of files) {
    // In the repository's own style, so the format check passes on what this writes.
    const options = (await resolveConfig(file)) ?? {};
    const formatted = await format(JSON.stringify(data), { ...options, filepath: file });
    // Only when it changed: a dev server watches these files, and a rewrite of the same bytes still
    // reaches it as a change (see `rebuildBundlesOnChange` in scripts/seed-vite.mjs).
    if (existsSync(file) && readFileSync(file, 'utf8') === formatted) {
      console.log(`unchanged ${file}`);
      continue;
    }
    writeFileSync(file, formatted);
    console.log(`wrote ${file}`);
  }
}
