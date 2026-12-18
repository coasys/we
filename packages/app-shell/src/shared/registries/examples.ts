/**
 * WE's examples, as this deployment offers them: the summaries every card needs, at hand, and the
 * examples whole, imported once, the first time anything asks for them.
 *
 * One loader for the library browser and the assistants alike, so opening the Examples shelf and
 * an assistant's `find_building_blocks` read the same module once between them.
 */
import { type ExampleEntry, type ExampleSummary, withSampleDates } from '@we/schema-shared';

import { servedAssets } from '../bundles/assets';
import { loadSeedExamples, seedExamples } from './seedExamples.generated';

export const exampleSummaries: readonly ExampleSummary[] = seedExamples;

let loading: Promise<ExampleEntry[]> | undefined;

/**
 * An example as it is drawn here: each file it refers to (`asset:sha256-…`) as the URL this
 * deployment serves it at, fetched when something draws it. Its tables stay, so whatever keeps a
 * piece of it can still put the bytes in (see `inlineAssets`). Its sample's dates are worked out from
 * today, so what is "coming up" in a sample always is.
 */
export function servedExample(entry: ExampleEntry): ExampleEntry {
  const all = { ...entry.bundle.assets, ...entry.assets };
  return {
    ...entry,
    parts: withSampleDates(servedAssets(entry.parts, all)),
    bundle: servedAssets(entry.bundle, all),
    sample: withSampleDates(servedAssets(entry.sample, all)),
    ...(entry.screens ? { screens: servedAssets(entry.screens, all) } : {}),
  };
}

/** Every example whole. A failed import is tried again next time rather than remembered. */
export function loadExamples(): Promise<ExampleEntry[]> {
  loading ??= loadSeedExamples()
    .then((entries) => entries.map(servedExample))
    .catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
  return loading;
}
