/**
 * Write each cartridge as a bundle file, under `bundles/` at the repository root.
 *
 *   pnpm --filter @we/template-cartridges build
 *
 * This is the package's `build`, so `pnpm build` writes the files, and `@we/app-shell` depends on
 * this package so its registry step finds them. They are not checked in (see `.gitignore`): they are
 * what a deployment names in its seed (`bundles`) and what somebody installs from a file to try the
 * install flow, and a change is made to the cartridge, not to the file.
 *
 * The examples' pictures, recordings and faces are written beside them as files, under
 * `bundles/assets/<sha256>.<ext>`, and referred to by hash (see `assetFiles.ts`). That folder holds
 * only what this writes: a file no example refers to any more is removed.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { assetFileName } from '@we/schema-shared';
import { format, resolveConfig } from 'prettier';

import type { AssetFile } from '../src/assetFiles.ts';
import { bundleFileName, cartridgeBundles } from '../src/bundles.ts';
import { exampleFileName, examples, toExampleFile } from '../src/examples/index.ts';

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) void main();

async function main(): Promise<void> {
  const dir = resolve(import.meta.dirname, '../../../../bundles');
  mkdirSync(resolve(dir, 'examples'), { recursive: true });
  const assets = new Map<string, AssetFile>();
  const files = [
    ...cartridgeBundles().map((bundle) => ({ file: resolve(dir, bundleFileName(bundle.id)), data: bundle })),
    // The examples: a catalog the app reads on demand, beside the bundles a seed builds in.
    ...examples
      .map((example) => toExampleFile(example, assets))
      .map((entry) => ({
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
  writeAssets(resolve(dir, 'assets'), assets);
}

/** The files the examples refer to, each once; and nothing else in their folder. */
function writeAssets(dir: string, assets: Map<string, AssetFile>): void {
  mkdirSync(dir, { recursive: true });
  const wanted = new Set<string>();
  for (const [hash, { type, bytes }] of assets) {
    const name = assetFileName(hash, type);
    wanted.add(name);
    // Named by what is in it, so one already there is this one.
    if (existsSync(resolve(dir, name))) continue;
    writeFileSync(resolve(dir, name), bytes);
    console.log(`wrote assets/${name}`);
  }
  for (const name of readdirSync(dir)) {
    if (wanted.has(name)) continue;
    rmSync(resolve(dir, name));
    console.log(`removed assets/${name}`);
  }
}
