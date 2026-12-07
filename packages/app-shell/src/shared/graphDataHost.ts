/**
 * How the graph engine reads: every read routed to the backend the way a template's `$query` is.
 *
 * A graph seed describes a read as a query in the query language (`ExpanderQuery` is `@we/query`'s
 * `Query`), and this answers it through `resolveRead`: compiled, planned against what the backend can
 * do, lowered into its own names, and read through the handle that answers it. The host translated
 * these reads by hand before, beside the pipeline: a field list never reached the backend under its
 * own name, so a large canvas read every field of every record it held (we#615); an inbound read was
 * a capped scan that ignored the read's own limits; a read from several anchors was asked anchor by
 * anchor; and anything a backend could not do was dropped from the read without a word.
 *
 * A read the backend cannot answer is refused: `query` rejects, and the engine shows it in its status
 * strip, where an expander's failures already go. A watch on one attaches nothing.
 *
 * Plain functions rather than a component's closures, so the same host can be driven without Solid —
 * the query vectors run through it in `graphDataHost.test.ts`.
 */
import { type DatasetHandle, type ReadSources, type ResolvedRead, resolveRead } from '@we/backend-shared';
import type { ExpanderContext, ExpanderQuery, WatchQuery } from '@we/graph-protocol';

import { followRead, idsOf, readKey, readThroughWatch, wholeAnswer } from './graphWatch';

export interface GraphDataDeps {
  /**
   * What a read is resolved against: the backend's adapter and model handles. `dataset` is the one a
   * read names, which chooses the model classes (a foreign model exists only for the dataset it came
   * from); every read still runs on {@link GraphDataDeps.handle}. `undefined` until there is a backend.
   */
  sources(dataset: string | undefined): ReadSources | undefined;
  /**
   * The dataset every graph read runs on: the current one. A read naming another does not reach it —
   * the name comes from a template's seed options, and a template may not read another space or the
   * host's own datasets through a graph.
   */
  handle(): DatasetHandle | null;
  trace?(event: string, detail: Record<string, unknown>): void;
}

export type GraphDataHost = Required<Pick<ExpanderContext, 'query' | 'watch' | 'watchRead'>>;

type Rows = readonly Record<string, unknown>[];

export function createGraphDataHost(deps: GraphDataDeps): GraphDataHost {
  const say = (event: string, detail: Record<string, unknown>) => deps.trace?.(event, detail);

  /**
   * The ids each read last returned, by the question it asked — what a watch on the same question
   * compares its subscription's first answer with. See `followRead`.
   */
  const lastReads = new Map<string, string[]>();

  /** The read as asked, less what belongs to the load that asked it: the key a read and its watch share. */
  function keyOf(request: WatchQuery): string {
    const { entity, dataset, signal: _signal, ...query } = request as ExpanderQuery;
    return readKey(entity, dataset, query);
  }

  function resolve(request: WatchQuery): ResolvedRead {
    const { dataset, signal: _signal, ...query } = request as ExpanderQuery;
    const sources = deps.sources(dataset);
    if (!sources) return { ok: false, error: 'There is no backend to read from yet.', diagnostics: [] };
    const read = resolveRead(query, sources);
    for (const diagnostic of read.diagnostics) say('read:diagnostic', { entity: request.entity, ...diagnostic });
    return read;
  }

  const named = (entity: string | string[]) => (Array.isArray(entity) ? entity.join(', ') : entity);
  const cannotWatch = (request: WatchQuery) => (error: unknown) =>
    console.warn(`[graph] cannot watch ${named(request.entity)}:`, error);

  return {
    async query(request) {
      const handle = deps.handle();
      if (!handle) return [];
      const read = resolve(request);
      if (!read.ok) {
        say('read:refused', { entity: request.entity, error: read.error });
        throw new Error(read.error);
      }
      const rows = await read.Model.findAll(
        handle,
        read.options,
        request.signal ? { signal: request.signal } : undefined,
      );
      lastReads.set(keyOf(request), idsOf(rows));
      say('read', { entity: request.entity, rows: rows.length, where: request.where, limit: request.limit });
      return rows as Record<string, unknown>[];
    },

    /**
     * Tell the graph when the answer to one of its reads changes.
     *
     * The same live query `$query` opens, through the same model handles, so the backend's pool shares
     * one subscription between a watch and a template asking the same question. It asks exactly the
     * read the seed made: a live query re-runs its own question and makes a snapshot only when the
     * answer differs, so a narrower probe would be silent for changes the read cares about. Its first
     * answer is compared with the read's (`followRead`), and its rows are handed over as the read's
     * new answer where the page is the whole of it.
     */
    watch(request, onChange) {
      const handle = deps.handle();
      const read = resolve(request);
      if (!handle || !read.ok) {
        // A watch that never attached is the other silence: the graph then never hears about
        // anything, and looks exactly like a graph whose data has not changed.
        say('watch:not-attached', { entity: request.entity, handle: Boolean(handle), refused: !read.ok });
        return () => undefined;
      }
      const key = keyOf(request);
      say('watch', { entity: request.entity });
      return followRead(read.Model.query(handle, read.options), {
        // The read the seed made just before this watch: a first answer that differs from it is a
        // write that landed between the two, and no callback will ever report it.
        seen: () => lastReads.get(key),
        onChange: (page) => onChange(wholeAnswer(page, request.limit) as Rows | undefined),
        // A read this backend will not subscribe to leaves the graph as loaded rather than taking it
        // down.
        onError: cannotWatch(request),
      });
    },

    /**
     * Read through the watch that will follow the read: one live query, whose first result is the
     * read's answer, rather than a read and then a subscription that runs the same question again —
     * seconds of the backend's time on a large canvas, for an answer the graph already had. A first
     * page that is only part of the answer is completed with `findAll`.
     */
    watchRead(request, onChange) {
      const handle = deps.handle();
      if (!handle) return { rows: Promise.resolve([]), stop: () => undefined };
      const read = resolve(request);
      if (!read.ok) {
        say('read:refused', { entity: request.entity, error: read.error });
        return { rows: Promise.reject(new Error(read.error)), stop: () => undefined };
      }
      const key = keyOf(request);
      // The first answer *is* this read, so there is nothing earlier to compare it with.
      lastReads.delete(key);
      say('watch', { entity: request.entity });
      const { rows, stop } = readThroughWatch(read.Model.query(handle, read.options), {
        limit: request.limit,
        complete: () => read.Model.findAll(handle, read.options),
        onRead: (answer, through) => {
          lastReads.set(key, idsOf(answer));
          say('read', {
            entity: request.entity,
            rows: answer.length,
            where: request.where,
            limit: request.limit,
            through,
          });
        },
        seen: () => lastReads.get(key),
        onChange: (page) => onChange(wholeAnswer(page, request.limit) as Rows | undefined),
        onError: cannotWatch(request),
      });
      return { rows: rows as Promise<Rows>, stop };
    },
  };
}
