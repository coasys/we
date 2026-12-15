/**
 * A record's state, read from its run: the renderer's data bindings with every record a workflow
 * governs carrying the state its run has it in.
 *
 * **The read rule.** Where a workflow governs a record — the record has a run in the space's task
 * workflow — its state is the run's, and nobody writes it to the record. Where none does, the record's
 * state field is a plain field, written as any other. So a record's state is its run's when it has one,
 * otherwise its field's ({@link recordState}), and this is the one place every template read gets it:
 * the state field of a governed record is filled from its run in every row a read answers, the way a
 * pending write is drawn into every row (`predictedBindings.ts`), before the template sees it.
 *
 * A record that has never moved since its space's states began to ask for agreement has no run, and
 * keeps the state its field says until its next move puts it into the workflow there. So turning
 * agreement on needs nothing done to the records already in the space.
 *
 * **A read filtering on the state field.** The backend filters on what the record holds, which for a
 * governed record is not its state. So where a read's `where` names the state field at its top level
 * and the dataset has governed records, the backend is asked without that condition (and without a
 * `limit` or `offset`, which would cut before the filter), and the condition is applied here, to the
 * rows with their states filled, and the limit after it. A condition on the state field inside `AND`,
 * `OR` or `NOT`, or inside a relation's condition, is left to the backend, which reads the field.
 *
 * **What it does not reach.** Rows a read includes under another (a column's cards included in the
 * column) are filled when they carry a governed record's id, by the state fields the governed kinds
 * declare. A count or a grouping by state counts the field. Reads a store makes through `@we/entities`
 * rather than through the bindings read the field, and name the run themselves where they need the
 * state (the board, the task's move).
 */
import type { RendererDataBindings } from '@we/backend-shared';
import { type LivePage, type LiveQuery, matchesWhere } from '@we/query';

/** What the host knows of the runs of the datasets it watches. */
export interface RunStateSource {
  /** The field holding a record's state, for an entity: the one its declaration ties to the task states. */
  fieldOf(entity: string): string | null;
  /** The state fields of every kind a workflow governs, for rows a read includes under another. */
  fields(): readonly string[];
  /** The state a record's run has it in, or `undefined` where it has no run here (or none is known). */
  stateOf(dataset: unknown, record: string): string | undefined;
  /** Whether any record of the dataset has a run: the cheap test a read makes first. */
  governs(dataset: unknown): boolean;
  /** Be told when any run's state changes. Returns a remover. */
  onChange(listener: () => void): () => void;
}

/** A record's state, by the read rule: its run's where it has one, otherwise its field's. */
export function recordState(run: string | null | undefined, field: unknown): string | undefined {
  if (typeof run === 'string' && run) return run;
  return typeof field === 'string' && field ? field : undefined;
}

type Row = Record<string, unknown>;

const isRow = (value: unknown): value is Row =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && typeof (value as Row).id === 'string';

/** A copy of a row that keeps its class, so a row read through this still has its methods. */
const copyOf = (row: Row, changes: Row): Row =>
  Object.assign(Object.create(Object.getPrototypeOf(row) as object | null) as Row, row, changes);

/**
 * Rows with each governed record's state filled from its run: `field` on the rows themselves, and the
 * governed kinds' fields on rows included under them. Unchanged rows come back as the same objects.
 */
export function fillStates(
  rows: readonly unknown[],
  source: RunStateSource,
  dataset: unknown,
  field: string | null,
): unknown[] {
  const nested = source.fields();
  const fill = (row: unknown, fieldsHere: readonly string[], depth: number): unknown => {
    if (!isRow(row)) return row;
    let changes: Row | undefined;
    const state = source.stateOf(dataset, row.id as string);
    if (state !== undefined) {
      for (const name of fieldsHere) {
        if ((name === field || name in row) && row[name] !== state) (changes ??= {})[name] = state;
      }
    }
    if (depth < 2) {
      for (const [key, value] of Object.entries(row)) {
        if (Array.isArray(value)) {
          const next = value.map((member) => fill(member, nested, depth + 1));
          if (next.some((member, i) => member !== value[i])) (changes ??= {})[key] = next;
        } else if (isRow(value)) {
          const next = fill(value, nested, depth + 1);
          if (next !== value) (changes ??= {})[key] = next;
        }
      }
    }
    return changes ? copyOf(row, changes) : row;
  };
  const top = field ? [field] : nested;
  const out = rows.map((row) => fill(row, top, 0));
  return out.some((row, i) => row !== rows[i]) ? out : (rows as unknown[]);
}

/** What a read asks the backend for, and what is applied here after: the state condition, the limit. */
interface Split {
  query: unknown;
  condition?: Row;
  limit?: number;
  offset?: number;
}

/** A read whose top-level `where` names the state field, split so the condition is judged on the filled rows. */
export function splitRead(query: unknown, field: string | null): Split {
  const q = query as Row | undefined;
  const where = q?.where as Row | undefined;
  if (!field || !q || !where || typeof where !== 'object' || !(field in where)) return { query };
  const { [field]: condition, ...rest } = where;
  const { limit, offset, where: _where, ...others } = q;
  return {
    query: { ...others, ...(Object.keys(rest).length ? { where: rest } : {}) },
    condition: { [field]: condition },
    ...(typeof limit === 'number' ? { limit } : {}),
    ...(typeof offset === 'number' ? { offset } : {}),
  };
}

/** The filled rows a split read answers: the state condition applied, then the offset and limit. */
function finish(rows: unknown[], split: Split): unknown[] {
  if (!split.condition) return rows;
  const kept = rows.filter((row) => matchesWhere(row, split.condition!));
  const from = split.offset ?? 0;
  return split.limit === undefined ? kept.slice(from) : kept.slice(from, from + split.limit);
}

/** A live query whose pages carry each governed record's state, read again whenever a run moves. */
function withStatePages<T>(
  live: LiveQuery<LivePage<T>>,
  fill: (results: readonly T[]) => T[],
  source: RunStateSource,
): LiveQuery<LivePage<T>> {
  type Snap = ReturnType<LiveQuery<LivePage<T>>['getSnapshot']>;
  let version = 0;
  let made: { from: Snap; version: number; snapshot: Snap } | undefined;
  const snapshotOf = (from: Snap): Snap => {
    if (from.status !== 'ready' || !from.data) return from;
    if (made && made.from === from && made.version === version) return made.snapshot;
    const results = fill(from.data.results);
    const snapshot = results === from.data.results ? from : { ...from, data: { ...from.data, results } };
    made = { from, version, snapshot };
    return snapshot;
  };
  const listeners = new Set<(snapshot: Snap) => void>();
  let pushed: Snap | undefined;
  let last: Snap | undefined;
  const raw = () => pushed ?? live.getSnapshot();
  const publish = () => {
    const next = snapshotOf(raw());
    if (next === last && next.status === 'ready') return;
    last = next;
    for (const fn of [...listeners]) fn(next);
  };
  let stops: (() => void)[] | undefined;
  const follow = () => {
    stops ??= [
      live.subscribe((snapshot) => {
        pushed = snapshot;
        publish();
      }),
      source.onChange(() => {
        version++;
        publish();
      }),
    ];
  };
  let disposed = false;
  const first = live.first.then((page) => ({ ...page, results: fill(page.results) }));
  first.catch(() => undefined);
  return {
    first,
    getSnapshot: () => snapshotOf(raw()),
    subscribe: (fn) => {
      if (disposed) return () => undefined;
      follow();
      listeners.add(fn);
      const now = snapshotOf(raw());
      last = now;
      if (now.status !== 'loading') fn(now);
      return () => void listeners.delete(fn);
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      listeners.clear();
      for (const stop of stops ?? []) stop();
      live.dispose();
    },
  };
}

const isLiveQuery = (value: unknown): value is LiveQuery<LivePage<unknown>> =>
  !!value &&
  typeof (value as LiveQuery<unknown>).subscribe === 'function' &&
  typeof (value as LiveQuery<unknown>).getSnapshot === 'function' &&
  typeof (value as LiveQuery<unknown>).dispose === 'function' &&
  typeof (value as { first?: { then?: unknown } }).first?.then === 'function';

const READS = new Set(['query', 'findAll', 'findOne']);

/** An entity's reads with its records' states filled from their runs; everything else its own. */
export function withRunStates<C extends object>(source: RunStateSource, cls: C, entities: readonly string[]): C {
  const field = entities.length === 1 ? source.fieldOf(entities[0]) : null;
  const wrapped = new Map<PropertyKey, unknown>();
  return new Proxy(cls, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof value !== 'function' || !READS.has(prop as string)) return value;
      const cached = wrapped.get(prop);
      if (cached) return cached;
      const fn = function (this: unknown, dataset: unknown, query?: unknown, ...rest: unknown[]) {
        const read = Reflect.get(target, prop) as (this: unknown, ...args: unknown[]) => unknown;
        // Nothing governed in this dataset is the usual case, and costs one test.
        if (!source.governs(dataset)) return read.call(this ?? target, dataset, query, ...rest);
        const split = prop === 'findOne' ? { query } : splitRead(query, field);
        const answer = read.call(this ?? target, dataset, split.query, ...rest);
        const fill = <T>(rows: readonly T[]) => finish(fillStates(rows, source, dataset, field), split) as T[];
        if (prop === 'query') return isLiveQuery(answer) ? withStatePages(answer, fill, source) : answer;
        return Promise.resolve(answer).then((found) => {
          if (prop === 'findAll') return fill((found ?? []) as unknown[]);
          return found ? (fill([found])[0] ?? null) : found;
        });
      };
      wrapped.set(prop, fn);
      return fn;
    },
  });
}

type Wrapped = Pick<RendererDataBindings, '$getEntity' | '$getEntityForDataset' | '$getEntitiesForDataset'>;

const wrappers = new WeakMap<RunStateSource, WeakMap<object, Map<string, unknown>>>();

/** `bindings` with the entity lookups' reads carrying states from runs; everything else as it was. */
export function withRunStateReads<B extends Partial<Wrapped> | undefined>(bindings: B, source: RunStateSource): B {
  if (!bindings) return bindings;
  const byClass = wrappers.get(source) ?? new WeakMap<object, Map<string, unknown>>();
  wrappers.set(source, byClass);
  const { $getEntity, $getEntityForDataset, $getEntitiesForDataset } = bindings;
  const wrap = <C>(cls: C, names: readonly string[]): C => {
    if (!cls || (typeof cls !== 'object' && typeof cls !== 'function')) return cls;
    const byNames = byClass.get(cls) ?? new Map<string, unknown>();
    byClass.set(cls, byNames);
    const key = names.join('\u0000');
    if (!byNames.has(key)) byNames.set(key, withRunStates(source, cls as object, names));
    return byNames.get(key) as C;
  };
  return {
    ...bindings,
    ...($getEntity ? { $getEntity: (name: string) => wrap($getEntity(name), [name]) } : {}),
    ...($getEntityForDataset
      ? { $getEntityForDataset: (name: string, dataset?: unknown) => wrap($getEntityForDataset(name, dataset), [name]) }
      : {}),
    ...($getEntitiesForDataset
      ? {
          $getEntitiesForDataset: (names: string[], dataset?: unknown) =>
            wrap($getEntitiesForDataset(names, dataset), names),
        }
      : {}),
  };
}
