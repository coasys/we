/**
 * The examples this deployment offers, as their cards need them; each whole is in
 * `seedExampleData.generated.ts`, imported when the Examples shelf first opens.
 *
 * GENERATED FILE — do not edit. Rewritten by `pnpm --filter @we/app-shell generate-bundles` from
 * `we-seed.json`'s `examples` list and the files under `bundles/examples/`.
 */
import type { ExampleEntry, ExampleSummary } from '@we/schema-shared';

export const seedExamples: ExampleSummary[] = [] as unknown as ExampleSummary[];

/** Every example whole. A separate module, so the app's first load carries none of them. */
export const loadSeedExamples = (): Promise<ExampleEntry[]> =>
  import('./seedExampleData.generated').then((module) => module.seedExampleData);
