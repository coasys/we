/**
 * What one surface is previewing: the writes an operation would make while somebody is still choosing
 * — a colour under the pointer, a card mid-drag — drawn for the surface that asked and nowhere else.
 *
 * A preview is the speculative run of an invocation with no real run after it (`invokeOperation`).
 * Its writes are not a prediction: nothing is on its way to replace them, and drawn where every read
 * draws predictions they would be unwritten state on every surface in the host, put there by whoever
 * asked — a stranger's template included. So each surface that may preview holds a layer of its own,
 * and only its reads lay the layer over what they read: they are the composition's predicted reads
 * (`live.ts`) wrapped once more, with the layer as what they draw from. Chrome, other templates, the
 * entity stand-ins and every other surface read the composition's predictions alone.
 *
 * And no speculative run reads a preview. A speculation reads the rows the host's live reads hold
 * (`held.ts`), and a layer holds nothing (`hold` takes no notice): the read underneath it, which
 * draws only the composition's predictions, is the one that says what it shows. So a commit is
 * speculated from what is real and pending, never from its own preview — a guarded write over a
 * preview of the same value still predicts the write it will make.
 *
 * A preview is drawn as landed, since there is no run to wait for: a read keeps it until its data
 * moves past it, as it does a landed prediction, and a backstop retires it. It ends when:
 *
 * 1. a later preview under the same key replaces it;
 * 2. a real invocation naming the key replaces it (`replace`), in the same change that draws the
 *    invocation's own prediction into the composition's — so the surface is told once, and never
 *    reads the record with neither value on it;
 * 3. the caller ends it (`end`) — a picker closed without choosing;
 * 4. the backstop passes;
 * 5. the surface goes, and its layer with it (`clear`).
 *
 * The key is always the caller's: two unrelated previews never share one by accident.
 */
import { DEFAULT_TTL_MS } from '@we/optimism';

import { datasetKey, type PredictedWrite, type Prediction, type Predictions, type PredictionSource } from './registry';

/** One surface's previews — see the file's note. */
export interface PreviewLayer extends PredictionSource {
  /**
   * Begin a preview under `key`, answering whether it is still the newest asked for there: a later
   * preview, an end or a replacement under the key make an earlier one stale, so a speculation that
   * finishes late does not draw over what came after it.
   */
  claim(key: string): () => boolean;
  /** Draw what a preview would write, under its key, in place of whatever was drawn there. */
  preview(dataset: unknown, key: string, writes: readonly PredictedWrite[], ttlMs?: number): void;
  /** Stop drawing the previews under these keys. */
  end(keys: string | readonly string[]): void;
  /**
   * A real invocation's prediction, drawn into the composition's predictions, with the previews
   * under `withdraw` taken out of this layer in the same change: this surface's reads are told once.
   */
  replace(
    dataset: unknown,
    withdraw: string | readonly string[],
    invocationId: string,
    writes: readonly PredictedWrite[],
  ): void;
  /** Stop drawing every preview — the surface has gone. */
  clear(): void;
}

const NONE: readonly Prediction[] = Object.freeze([]);
const listOf = (keys: string | readonly string[]): readonly string[] => (typeof keys === 'string' ? [keys] : keys);

/** A layer of previews for one surface, over the composition's `predictions`. */
export function createPreviewLayer(predictions: Predictions): PreviewLayer {
  interface Drawn {
    dataset: unknown;
    prediction: Prediction;
    timer: ReturnType<typeof setTimeout>;
  }
  const byKey = new Map<string, Drawn>();
  /** Each dataset's previews, in the order they were drawn — a new list whenever one changes. */
  const byDataset = new Map<unknown, readonly Prediction[]>();
  const turns = new Map<string, number>();
  const listeners = new Set<(dataset: unknown) => void>();
  let drawnCount = 0;

  const changed = (key: unknown) => {
    for (const listener of [...listeners]) {
      try {
        listener(key);
      } catch (error) {
        console.error('A preview listener threw', error);
      }
    }
  };

  const relist = (key: unknown) => {
    const list = [...byKey.values()].filter((drawn) => drawn.dataset === key).map((drawn) => drawn.prediction);
    if (list.length) byDataset.set(key, list);
    else byDataset.delete(key);
  };

  /** Take the preview under `key` away without saying so, answering the dataset it was drawn in. */
  const take = (key: string, touched: Set<unknown>) => {
    const drawn = byKey.get(key);
    if (!drawn) return;
    clearTimeout(drawn.timer);
    byKey.delete(key);
    touched.add(drawn.dataset);
  };

  const bump = (key: string) => {
    const turn = (turns.get(key) ?? 0) + 1;
    turns.set(key, turn);
    return turn;
  };

  function end(keys: string | readonly string[]): void {
    const touched = new Set<unknown>();
    for (const key of listOf(keys)) {
      bump(key);
      take(key, touched);
    }
    for (const key of touched) relist(key);
    for (const key of touched) changed(key);
  }

  return {
    for: (dataset) => byDataset.get(datasetKey(dataset)) ?? NONE,
    any: () => byKey.size > 0,
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    // A preview is never what a speculative run reads: the predicted read beneath says what it shows.
    hold: () => () => undefined,
    claim(key) {
      const turn = bump(key);
      return () => turns.get(key) === turn;
    },
    preview(dataset, key, writes, ttlMs = DEFAULT_TTL_MS) {
      const touched = new Set<unknown>();
      take(key, touched);
      if (writes.length) {
        const at = datasetKey(dataset);
        /*
          A fresh id for every drawing, never the key: a read that has seen the data move past one
          preview stops drawing that id, and a later preview under the same key must not be taken
          for it.
        */
        const prediction: Prediction = { invocationId: `preview ${++drawnCount} ${key}`, writes, landed: true };
        const timer = setTimeout(() => {
          if (byKey.get(key)?.prediction === prediction) end(key);
        }, ttlMs);
        byKey.set(key, { dataset: at, prediction, timer });
        touched.add(at);
      }
      for (const at of touched) relist(at);
      for (const at of touched) changed(at);
    },
    end,
    replace(dataset, withdraw, invocationId, writes) {
      const touched = new Set<unknown>();
      for (const key of listOf(withdraw)) {
        bump(key);
        take(key, touched);
      }
      for (const key of touched) relist(key);
      /*
        Taken out before the prediction goes in, and said by the prediction: this surface's reads are
        the composition's reads wrapped again, so the change to the predictions reaches them and they
        draw both at once. A dataset the predictions say nothing about — the run writes nothing there
        — is said here instead.
      */
      const heard = new Set<unknown>();
      const stop = predictions.onChange((key) => heard.add(key));
      try {
        predictions.predict(dataset, invocationId, writes);
      } finally {
        stop();
      }
      for (const key of touched) if (!heard.has(key)) changed(key);
    },
    clear() {
      const touched = new Set<unknown>();
      for (const key of [...byKey.keys()]) take(key, touched);
      byDataset.clear();
      turns.clear();
      for (const key of touched) changed(key);
    },
  };
}
