/**
 * WE's examples, as this deployment offers them: the summaries every card needs, at hand, and the
 * examples whole, imported once, the first time anything asks for them.
 *
 * One loader for the library browser and the assistants alike, so opening the Examples shelf and
 * an assistant's `find_building_blocks` read the same module once between them.
 */
import type { ExampleEntry, ExampleSummary } from '@we/schema-shared';

import { loadSeedExamples, seedExamples } from './seedExamples.generated';

export const exampleSummaries: readonly ExampleSummary[] = seedExamples;

let loading: Promise<ExampleEntry[]> | undefined;

/** Every example whole. A failed import is tried again next time rather than remembered. */
export function loadExamples(): Promise<ExampleEntry[]> {
  loading ??= loadSeedExamples().catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}
