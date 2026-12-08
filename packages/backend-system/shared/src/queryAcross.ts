/**
 * One read across several datasets, each dataset answering for itself.
 *
 * A host listing something it holds in many datasets — a record per dataset, read from each — asks
 * every dataset separately, and wants the list to show what has come back so far rather than wait
 * for the slowest. So the read opens at once on an empty result, each part fills in as it lands, and
 * a part that cannot be read says why and answers with no rows, leaving the others as they were.
 *
 * ## Parts are data
 *
 * Each part is a plain description ({@link AcrossPartSpec}): which dataset, which records of which
 * entity, and whether to follow them. How a part is asked is the host's (`open`): a live part is a
 * live query on the dataset, and a part read once is a live query that reads again only when the
 * host says the rows may have changed. The parts can change while the read is held
 * ({@link AcrossRead.setParts}); a part whose description is unchanged keeps its handle and is never
 * asked again, a part whose description changed — it starts or stops being followed, or asks
 * something else — gets a new handle whose first page replaces its rows, and a part taken out is let
 * go of. No change to one part touches another.
 *
 * ## The native seam
 *
 * Because the parts are data, a backend able to answer "these datasets' records of this entity,
 * each with its own `where`" in one call could answer the whole set itself, in place of `open` per
 * part. No such binding exists yet: every part is asked through `open`, and a backend gains one by
 * adding it here, without changing what the read answers.
 *
 * The rows of every part are combined the way a union over entities combines its parts
 * (`unionByFanOut`), except that a part need not have answered for the whole to open, and a part that
 * fails does not fail the whole.
 */
import { canonicalJson, createLiveView, type LivePage, type LiveQuery, type QueryOptions } from '@we/query';

import type { DatasetHandle } from './dataSource';

/** One dataset's part, as data: which records of which dataset, and whether to follow them. */
export interface AcrossPartSpec {
  /** The host's name for the dataset; one part per key. */
  key: string;
  dataset: DatasetHandle;
  entity: string;
  /** The read the part is sent: `where`, `include`, `properties`. */
  options: QueryOptions;
  /** Follow the part's records, or read them once and again only when the host says so. */
  live: boolean;
}

/** What a read across datasets holds: each part's rows, and how each part stands. */
export interface AcrossResult<T> {
  /** Each part's rows, as it last answered; `[]` for a part that has not, or could not. */
  rows: Readonly<Record<string, readonly T[]>>;
  /** Whether the rows a part shows are an answer it gave, rather than the `[]` it starts on. */
  listed: Readonly<Record<string, boolean>>;
  /** Why a part could not be read; only failing parts have an entry. Its rows are `[]` meanwhile. */
  failed: Readonly<Record<string, string>>;
}

export interface AcrossRead<T> extends LiveQuery<AcrossResult<T>> {
  /**
   * The parts now. Compared with the last by key, `live` and the
   * canonical entity and options: a part whose three are unchanged is kept as it is and never read
   * again; one whose `live` or question changed is asked afresh, and keeps its rows until the new
   * answer replaces them; one no longer named is let go of.
   */
  setParts(parts: readonly AcrossPartSpec[]): void;
}

/** One part as the read holds it. */
interface Held<T> {
  spec: AcrossPartSpec;
  /** The canonical text of its question, or undefined when its options cannot be written. */
  question: string | undefined;
  handle: LiveQuery<LivePage<T>> | null;
  stop: (() => void) | null;
  rows: readonly T[];
  listed: boolean;
  failed: string | undefined;
}

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Whether a part asks what it asked before: one subscription answers both. */
const sameQuestion = <T>(held: Held<T>, spec: AcrossPartSpec, question: string | undefined): boolean =>
  held.spec.live === spec.live &&
  held.spec.entity === spec.entity &&
  // Options that cannot be written as text are the same question only as the same object.
  (question === undefined ? held.spec.options === spec.options : held.question === question);

/**
 * A read across datasets, opened at once on an empty result and following its parts as they are set.
 *
 * `open` is the host's: how one part is asked. It answers a live query whether the part is live or
 * read once (a part read once is a live query that reads again only when the host fires it). A part
 * whose `open` throws, or whose handle fails before answering, is failed with that reason.
 *
 * Disposing the read disposes every part's handle.
 */
export function readAcross<T>(open: (part: AcrossPartSpec) => LiveQuery<LivePage<T>>): AcrossRead<T> {
  const parts = new Map<string, Held<T>>();
  let disposed = false;

  const close = (held: Held<T>) => {
    const { handle, stop } = held;
    held.handle = null;
    held.stop = null;
    stop?.();
    handle?.dispose();
  };

  const view = createLiveView<AcrossResult<T>>(() => {
    disposed = true;
    for (const held of parts.values()) close(held);
    parts.clear();
  });

  // A new result each time; the view makes no new snapshot when it is the same as the last.
  const publish = () => {
    if (disposed) return;
    const rows: Record<string, readonly T[]> = {};
    const listed: Record<string, boolean> = {};
    const failed: Record<string, string> = {};
    for (const [key, held] of parts) {
      rows[key] = held.rows;
      listed[key] = held.listed;
      if (held.failed !== undefined) failed[key] = held.failed;
    }
    view.offer({ rows, listed, failed });
  };

  const fail = (held: Held<T>, handle: LiveQuery<LivePage<T>> | null, reason: unknown) => {
    // Only the part's own handle now speaks for it; a handle let go of may still reject.
    if (held.handle !== handle) return;
    held.rows = [];
    held.listed = false;
    held.failed = reasonOf(reason);
    publish();
  };

  const ask = (held: Held<T>) => {
    let handle: LiveQuery<LivePage<T>>;
    try {
      handle = open(held.spec);
    } catch (reason) {
      fail(held, null, reason);
      return;
    }
    held.handle = handle;
    held.stop = handle.subscribe((snapshot) => {
      if (held.handle !== handle) return;
      if (snapshot.status === 'ready' && snapshot.data) {
        // Rows held back are a part that could not be read, not an empty one.
        if (snapshot.data.unavailable) return fail(held, handle, snapshot.data.unavailable);
        held.rows = snapshot.data.results;
        held.listed = true;
        held.failed = undefined;
        publish();
      } else if (snapshot.status === 'error') fail(held, handle, snapshot.error);
    });
    // A handle that failed for good before anyone listened calls nobody: its `first` still says so.
    handle.first.catch((reason: unknown) => fail(held, handle, reason));
  };

  const setParts = (specs: readonly AcrossPartSpec[]) => {
    if (disposed) return;
    const next = new Map(specs.map((spec) => [spec.key, spec]));
    let changed = false;
    for (const [key, held] of parts) {
      if (next.has(key)) continue;
      close(held);
      parts.delete(key);
      changed = true;
    }
    const asking: Held<T>[] = [];
    for (const spec of next.values()) {
      const question = canonicalJson([spec.entity, spec.options]);
      const held = parts.get(spec.key);
      // A part whose open threw has no handle to recover through, so it is asked again, not kept.
      const neverOpened = held !== undefined && held.handle === null && held.failed !== undefined;
      if (held && !neverOpened && sameQuestion(held, spec, question)) {
        // The same question; the dataset handle the host holds now is the one asked next time.
        held.spec = spec;
        continue;
      }
      changed = true;
      if (held) {
        // Asked afresh: the rows it showed stay until the new handle's first page replaces them.
        close(held);
        held.spec = spec;
        held.question = question;
        asking.push(held);
      } else {
        const fresh: Held<T> = {
          spec,
          question,
          handle: null,
          stop: null,
          rows: [],
          listed: false,
          failed: undefined,
        };
        parts.set(spec.key, fresh);
        asking.push(fresh);
      }
    }
    // Every part is in place before any is asked, so one answering at once publishes the whole set.
    for (const held of asking) ask(held);
    if (changed) publish();
  };

  publish();
  return Object.assign(view.live, { setParts });
}
