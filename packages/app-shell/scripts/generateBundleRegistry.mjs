/**
 * Writes the bundles a deployment builds in, from the seed's `bundles` list.
 *
 * Each id names a file under `bundles/` at the repository root (`<id>.bundle.json`). Its contents are
 * written into the generated module as data rather than imported, so the bundler and TypeScript need
 * nothing special to read a JSON file from outside the package — and an unlisted bundle never reaches
 * the build, as an unlisted template does not.
 *
 * Only the envelope is checked here — that the file is a bundle of the format this build reads, and
 * that its id is the one the seed named. Whether its templates draw and its record types validate is
 * `bundles.test.ts`'s, and the app's, to say.
 *
 * The seed's `examples` go the same way, into two files: the summaries every library card needs, read
 * at start, and the examples whole, imported only when someone opens the Examples shelf.
 *
 * Run: `pnpm --filter @we/app-shell generate-bundles`
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { format, resolveConfig } from 'prettier';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
// Which seed this build is for — `WE_SEED`, or WE's own. See `scripts/seed.cjs`.
const seedFile = createRequire(import.meta.url)('../../../scripts/seed.cjs');
const outPath = seedFile.generatedPath(
  resolve(here, '../src/shared/registries/seedBundles.generated.ts'),
  resolve(here, '..'),
);

const seed = seedFile.readSeed();
const ids = seed.bundles ?? [];

const bundles = [];
for (const id of ids) {
  const file = resolve(repoRoot, 'bundles', `${id}.bundle.json`);
  let bundle;
  try {
    bundle = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    console.error(`${seedFile.seedLabel()} names the bundle "${id}", and ${file} could not be read: ${error.message}`);
    process.exit(1);
  }
  // The formats this build reads: 2 is 1 plus declared operations. See `BUNDLE_FORMAT_VERSIONS`.
  if (bundle.format !== 'we-bundle' || ![1, 2].includes(bundle.formatVersion)) {
    console.error(`bundles/${id}.bundle.json is not a bundle of format we-bundle 1 or 2`);
    process.exit(1);
  }
  if (bundle.id !== id) {
    console.error(`bundles/${id}.bundle.json says its id is "${bundle.id}"; the file name and the id must agree`);
    process.exit(1);
  }
  bundles.push(bundle);
}

const output = `/**
 * The bundles this deployment builds in.
 *
 * GENERATED FILE — do not edit. Rewritten by \`pnpm --filter @we/app-shell generate-bundles\` from
 * \`we-seed.json\`'s \`bundles\` list and the files under \`bundles/\`. Change those and regenerate.
 */
import type { Bundle } from '@we/schema-shared';

export const seedBundles: Bundle[] = ${JSON.stringify(bundles)} as unknown as Bundle[];
`;

const exampleIds = seed.examples ?? [];
const examples = [];
for (const id of exampleIds) {
  const file = resolve(repoRoot, 'bundles', 'examples', `${id}.example.json`);
  let example;
  try {
    example = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    console.error(`${seedFile.seedLabel()} names the example "${id}", and ${file} could not be read: ${error.message}`);
    process.exit(1);
  }
  if (example.format !== 'we-example' || example.id !== id) {
    console.error(`bundles/examples/${id}.example.json is not the example "${id}"`);
    process.exit(1);
  }
  examples.push({ ...example, screens: await screensOf(id) });
}

/**
 * An example's pictures: `bundles/examples/<id>/screens.json` lists them — route, page, device,
 * theme, width, height and the file beside it — and each file goes in as a data URL. None is fine:
 * a card without a picture draws the example's first theme instead.
 */
async function screensOf(id) {
  const dir = resolve(repoRoot, 'bundles', 'examples', id);
  let listed;
  try {
    listed = JSON.parse(await readFile(resolve(dir, 'screens.json'), 'utf8'));
  } catch {
    return [];
  }
  const screens = [];
  for (const { file, ...screen } of listed) {
    const bytes = await readFile(resolve(dir, file));
    const type = file.endsWith('.png') ? 'image/png' : file.endsWith('.jpg') ? 'image/jpeg' : 'image/webp';
    screens.push({ ...screen, src: `data:${type};base64,${bytes.toString('base64')}` });
  }
  return screens;
}
const summaries = examples.map(({ id, name, description, icon, labels, contents }) => ({
  id,
  name,
  description,
  icon,
  labels,
  contents,
}));

const examplesOutput = `/**
 * The examples this deployment offers, as their cards need them; each whole is in
 * \`seedExampleData.generated.ts\`, imported when the Examples shelf first opens.
 *
 * GENERATED FILE — do not edit. Rewritten by \`pnpm --filter @we/app-shell generate-bundles\` from
 * \`we-seed.json\`'s \`examples\` list and the files under \`bundles/examples/\`.
 */
import type { ExampleEntry, ExampleSummary } from '@we/schema-shared';

export const seedExamples: ExampleSummary[] = ${JSON.stringify(summaries)} as unknown as ExampleSummary[];

/** Every example whole. A separate module, so the app's first load carries none of them. */
export const loadSeedExamples = (): Promise<ExampleEntry[]> =>
  import('./seedExampleData.generated').then((module) => module.seedExampleData);
`;
const exampleDataOutput = `/**
 * The examples this deployment offers, whole. Imported only by \`seedExamples.generated.ts\`.
 *
 * GENERATED FILE — do not edit. Rewritten by \`pnpm --filter @we/app-shell generate-bundles\`.
 */
import type { ExampleEntry } from '@we/schema-shared';

export const seedExampleData: ExampleEntry[] = ${JSON.stringify(examples)} as unknown as ExampleEntry[];
`;

const registries = resolve(here, '../src/shared/registries');
const prettierConfig = await resolveConfig(outPath);
await writeIfChanged(outPath, output);
await writeIfChanged(
  seedFile.generatedPath(resolve(registries, 'seedExamples.generated.ts'), resolve(here, '..')),
  examplesOutput,
);
await writeIfChanged(
  seedFile.generatedPath(resolve(registries, 'seedExampleData.generated.ts'), resolve(here, '..')),
  exampleDataOutput,
  // Not formatted: megabytes of data, and not checked in.
  false,
);

async function writeIfChanged(path, text, pretty = true) {
  const formatted = pretty ? await format(text, { ...prettierConfig, filepath: path }) : text;
  /*
  Only when it changed. A dev server regenerates this as it starts, and a write is a change to Vite
  whatever it holds: the stores importing it were hot-swapped while the app was still booting, and the
  new TemplateStore looked for a ThemeStore context the old provider never made.
*/
  const current = await readFile(path, 'utf8').catch(() => '');
  if (current !== formatted) await writeFile(path, formatted, 'utf8');
}
console.log(`seedBundles.generated.ts — ${bundles.length} bundle(s)${bundles.length ? `: ${ids.join(', ')}` : ''}`);
console.log(
  `seedExamples.generated.ts — ${examples.length} example(s)${examples.length ? `: ${exampleIds.join(', ')}` : ''}`,
);
