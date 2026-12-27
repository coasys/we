/**
 * Rules about a feed of extraction passes that are worth deciding once and testing without a store.
 *
 * Small on purpose: everything here is a sentence about rows, and every way of getting one wrong
 * produces a quiet wrong answer that nobody reports as a bug.
 */

/**
 * The `ModelRun.outcome` for a pass that ended, given the executor's word on how.
 *
 * `noAnswer` and `doesNotFit` are the two endings a person can act on — the model answered nothing,
 * or a line was too long to read — so they are kept apart from `done`. Every other value, and none
 * (an executor from before the field), is `done`: the lines were read and the count says the rest.
 * Only a finished pass is refined; a failure or a skip says what it says.
 */
export function settledOutcome(outcome: string, executorOutcome?: string | null): string {
  if (outcome !== 'done') return outcome;
  return executorOutcome === 'noAnswer' || executorOutcome === 'doesNotFit' ? executorOutcome : 'done';
}

/**
 * What a settled automatic pass is logged as, or nothing.
 *
 * A pass somebody pressed for is written down by the run that returned — it has the turns, the
 * target list and the outcome in hand when it resolves. A watched pass runs inside the executor on
 * every batch and only ever reports, so it gets a log line (the `interpretation` trace scope), not a
 * record in the space.
 *
 * Four refusals, and each removes a row that should not become a line:
 *
 * - **not `auto`** — a one-shot is already written down by its own run.
 * - **not `mine`** — every peer receives the same events, so a line per peer would log who was
 *   watching rather than what was read.
 * - **no `collection`** — a pass this client neither started nor watches.
 * - **not settled** — a pass in flight has no outcome yet.
 *
 * Takes the **merged** row rather than the event that settled it. The exchange arrives on
 * `llmRequestSent` and `llmResponseReceived`, both of them several steps before the `processed`
 * that carries the ids and the outcome — so reading the settling event alone stored every watched
 * pass with an empty prompt and response, which is the one thing this was added to keep.
 */
export function watchPassRecord(row: {
  /** What the executor said about a finished pass — see {@link settledOutcome}. */
  outcome?: string;
  trigger?: 'manual' | 'auto';
  mine: boolean;
  collection?: string;
  phase: string;
  settled: boolean;
  ids?: readonly string[];
  detail?: string;
  llm?: { prompt?: string; response?: string };
}): {
  collection: string;
  outcome: string;
  recordCount: number;
  error?: string;
  prompt?: string;
  response?: string;
} | null {
  if (row.trigger !== 'auto' || !row.mine || !row.collection || !row.settled) return null;
  return {
    collection: row.collection,
    // The feed's three settled phases are the record's three outcomes, in the same words.
    outcome: settledOutcome(row.phase, row.outcome),
    recordCount: row.ids?.length ?? 0,
    error: row.phase === 'failed' ? row.detail : undefined,
    prompt: row.llm?.prompt,
    response: row.llm?.response,
  };
}
