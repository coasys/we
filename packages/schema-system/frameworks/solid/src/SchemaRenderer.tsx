import type { EntityClass, RendererStores } from '@we/backend-shared';
import type { QueryAdapter } from '@we/query';
import { combineDatasetRows, combineEntityRows, entityNamesOf, routeQuery } from '@we/query';
import { solidReactivity } from '@we/reactivity-solid';
import type {
  LeaveGuardsBinding,
  LocalFieldMeta,
  QueryDescriptor,
  RouteParamsBinding,
  ThemeOverrides,
  ValidationRule,
} from '@we/schema-shared';
import {
  applyThemeVars,
  clearThemeVars,
  deepUnwrap,
  expandDefinitions,
  forEachChild,
  hasToken,
  isRelativePath,
  isSchemaChild,
  isTemplateElement,
  isUndefinedWeElement,
  LOADING,
  localPersistKey,
  localPersistScope,
  localSyncSpec,
  localWriteMirror,
  markReactive,
  newGestureOwner,
  nodePropsOf,
  noMemo,
  pruneUnresolvedWhere,
  REACTIVE_ACCESSOR,
  type ReadStatus,
  READY,
  REF_TYPE,
  type RefProps,
  refusedProp,
  registerGestureOwner,
  RENDERED_POSITIONS,
  resolveHref,
  resolveLocalInitial,
  resolveProp,
  resolveQueryProp,
  runAsOwner,
  scopeIsAnchored,
  statusName,
  unresolvedRef,
  validateField,
} from '@we/schema-shared';
import {
  batch,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  For,
  getOwner,
  JSX,
  onCleanup,
  runWithOwner,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { createStore, produce, reconcile } from 'solid-js/store';
import { Dynamic } from 'solid-js/web';

import { AnimateRenderer } from './AnimateRenderer';
import { ConditionalRenderer } from './ConditionalRenderer';
import { copyPlain, keepRows } from './keptRows';
import { READING_LINE_EVENTS, watchesReadingLine, watchReadingLine } from './readingLine';
import { SurfaceRenderer } from './SurfaceRenderer';
import type { RendererOutput, RenderProps, SchemaNode } from './types';
import { useVisualEditor } from './VisualEditorContext';

/** A lowercase type: a native element rather than a component or a custom element. */
function isNativeType(type: string): boolean {
  return /^[a-z][a-z0-9]*$/.test(type);
}

/**
 * The value of `data-we-boxless` for an inline style: `''` where the element draws no box of its own.
 * The design system's stylesheets look through elements carrying it (`BOXLESS_ATTR` in @we/design-utils).
 */
function boxless(style: unknown): '' | undefined {
  const none =
    typeof style === 'string'
      ? /(?:^|;)\s*display:\s*contents/.test(style)
      : (style as { display?: unknown } | undefined)?.display === 'contents';
  return none ? '' : undefined;
}

/** What has already been reported as refused, so a list of a hundred rows says so once. */
const refusedReported = new Set<string>();
function warnRefusedOnce(what: string, why: string): void {
  if (refusedReported.has(what)) return;
  refusedReported.add(what);
  console.warn(`[template] ${what} was not rendered: ${why}. See templateElements.ts in @we/schema-shared.`);
}

/**
 * A prop's value, or `undefined` when it may not reach the element — a `javascript:` URL, an inline
 * document, an inline handler. Checked after resolution, so an expression building one is caught too.
 */
function permitted(key: string, value: unknown, native: boolean): unknown {
  const why = refusedProp(key, value, native);
  if (!why) return value;
  warnRefusedOnce(`"${key}"`, why);
  return undefined;
}

/**
 * Give a web component one prop: as an attribute when it is a `data-` or `aria-` one, as a property
 * otherwise.
 *
 * Every prop on a custom element is set as a property, which is right for the element's own API — an
 * object, a list, a number — and wrong for these two families, which mean something only as
 * attributes: `aria-label` as a property names nothing to a screen reader, and `data-*` as a property
 * is invisible to a selector. Both used to be set that way, silently.
 */
/** The name a scope node binds its value under — its `as`, which is a name only when it is text. */
function scopeName(as: unknown, fallback: string): string {
  return typeof as === 'string' ? as : fallback;
}

/** The value an expression answers now: read through, where it resolved to a reactive accessor. */
function readResolved(resolved: unknown): unknown {
  return typeof resolved === 'function' && REACTIVE_ACCESSOR in resolved
    ? (resolved as unknown as () => unknown)()
    : resolved;
}

/**
 * The theme a node draws its subtree in: `theme` written out, or an expression answering one — a
 * card drawn in the theme of the record it shows. Read inside a computation, so it follows the
 * expression. Anything that is not a theme's parameter object is no theme, and the subtree is drawn
 * in the one around it.
 */
function themeAccessor(
  raw: unknown,
  stores: RendererStores,
  context: Record<string, unknown>,
): () => ThemeOverrides | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return () => undefined;
  if (!('$' in raw)) return () => raw;
  const resolved = resolveProp(raw, stores, context, solidReactivity.memo);
  return () => {
    const value = themeParameters(deepUnwrap(readResolved(resolved)));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
  };
}

/**
 * A theme's parameters as a node is handed them: the object, or the same written as JSON text.
 *
 * Text because that is how a theme's record keeps them, and so how every theme list a template reads
 * carries them (`appearance.builtInThemes`, `spaceThemes`, `installedThemes`: `ThemeData.overrides`).
 * A template has no way to parse JSON, so without this `theme: { $: 'theme.overrides' }` over one of
 * those lists answered text and drew nothing in the row's theme. Parsed once per value here, the one
 * place every themed node passes through, rather than by each list's many writers.
 */
const parsedThemeText = new Map<string, unknown>();
function themeParameters(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  if (!parsedThemeText.has(value)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      parsed = undefined;
    }
    if (parsedThemeText.size > 200) parsedThemeText.clear();
    parsedThemeText.set(value, parsed);
  }
  return parsedThemeText.get(value);
}

/** Apply a node's theme to the element carrying it, or take an earlier one off when it has none now. */
function applyNodeTheme(el: HTMLElement, theme: ThemeOverrides | undefined): void {
  if (theme) applyThemeVars(el, theme);
  else clearThemeVars(el);
}

function assignToHost(host: HTMLElement & Record<string, unknown>, key: string, value: unknown): void {
  if (!/^(data|aria)-/.test(key)) {
    host[key] = value;
    return;
  }
  if (value === undefined || value === null || value === false) host.removeAttribute(key);
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- an attribute is text, and any other value is printed as the DOM's own setAttribute would print it.
  else host.setAttribute(key, String(value));
}

/** Check if a prop key is an event handler name (e.g. onClick, onInput, onKeyDown) */
function isEventProp(key: string): boolean {
  return key.length > 2 && key.startsWith('on') && key[2] === key[2].toUpperCase();
}

/**
 * Deep-walk query params and evaluate any expression tokens to their current values.
 * Scoped to descriptor.params only — never touches the broader schema tree.
 * Must be called inside a Solid createEffect so that signal reads register as
 * reactive dependencies automatically, triggering re-runs when store values change.
 */
function deepResolveTokens(
  params: unknown,
  stores: Record<string, unknown>,
  context: Record<string, unknown>,
): unknown {
  if (params === null || params === undefined || typeof params !== 'object') return params;
  if (Array.isArray(params)) return params.map((item) => deepResolveTokens(item, stores, context));

  const obj = params as Record<string, unknown>;
  const hasTokenKey = Object.keys(obj).some((k) => k.startsWith('$'));
  if (hasTokenKey) {
    const resolved = resolveProp(obj, stores, context);
    // Unwrap reactive accessors — calling them here registers deps in the enclosing createEffect.
    // Deep, because a handler token resolved here may embed accessors below its top level.
    return deepUnwrap(resolved);
  }

  // Plain object — recurse into values
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    result[k] = deepResolveTokens(v, stores, context);
  }
  return result;
}

/**
 * The entity a query names, resolving an expression against the stores and the row's bindings.
 *
 * A plain name is the overwhelming case and goes through untouched. An expression is what lets a
 * template list records of a type it was not written for — a feed inside `$each` over a store's
 * list of model names, where `entity: { $: 'target' }` reads the row it is on. That is the same
 * arrangement `where` and `order` have always had; `entity` was the one part of a query a template
 * had to know before it ran.
 *
 * A **list** of names is a query over all of them — see `entityNamesOf` in `@we/backend-shared` for
 * what counts as one, and `runQuery` for how it is asked. An empty list has answered: "no kinds" is
 * a result.
 *
 * Answers `undefined` for anything that does not resolve to a name or a list, which callers must
 * treat as **not yet** rather than as an error: a store read is empty for the first frames after a
 * mount and permanently on a host that does not carry it, exactly as with an unresolved `where`
 * operand.
 *
 * Call it inside the effect, so the read is tracked and the query re-runs when the name changes.
 */
function resolveEntityNames(
  entity: unknown,
  stores: RendererStores,
  context: Record<string, unknown>,
): { names: string[]; union: boolean } | undefined {
  return entityNamesOf(typeof entity === 'string' ? entity : deepResolveTokens(entity, stores, context));
}

/**
 * Compose an array of handler values into a single sequential handler.
 * Non-function entries (e.g. undefined from $if without else) are skipped.
 */
function composeHandlers(handlers: unknown[]): (...args: unknown[]) => void {
  return (...args: unknown[]) => {
    for (const fn of handlers) {
      if (typeof fn === 'function') (fn as (...a: unknown[]) => unknown)(...args);
    }
  };
}

/**
 * Create a reactive signal that subscribes to a $query and updates with results.
 * Must be called within a Solid reactive owner (component or createRoot).
 */
/** Diagnostics already reported, keyed `entity:diagnostic` — a reactive re-run must not respam. */
const warnedDiagnostics = new Set<string>();

/**
 * Report a query failure through the host's `$onError` (a toast, in the AD4M app), falling back to
 * `console.error` when no reporter is injected.
 *
 * Every backend call must terminate in this, including the subscribe path: a rejection left
 * uncaught — or rethrown from inside a `catch` — becomes an unhandled promise rejection, which
 * makes "does the user learn the query failed?" depend on global handlers rather than on this
 * layer. Reporting the same failure on each re-run is fine; the toast service collapses repeats.
 */
function reportQueryError(stores: RendererStores, entity: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  const onError = stores.$onError;
  const text = `Query on "${entity}" failed: ${message}`;
  if (onError) onError(text);
  else console.error('[query]', text, err);
}

/** True for the abort we cause ourselves when an effect re-runs — expected, never reported. */
function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

/**
 * Compile, plan and lower one query for the connected backend, and say what that found.
 *
 * The deciding is {@link routeQuery}'s, in `@we/backend-shared`, where it is neutral and tested. What
 * is left here is the reporting policy, which is the renderer's because only it knows where a message
 * goes: a refusal is user-facing and raises a toast; a diagnostic is for whoever wrote the template,
 * so it warns to the console, once per `entity:diagnostic`, and only in development — a query re-runs
 * on every reactive change, and a warning per frame is a warning nobody reads.
 *
 * Returns `null` when the query cannot run, and the caller renders nothing. There is deliberately no
 * third answer where the raw descriptor goes to the backend unrouted: that only ever worked because
 * AD4M is both the dialect and the backend, so it hid real capability gaps instead of surfacing them.
 *
 * A host with no `$queryAdapter` at all is the same refusal with a different sentence. The binding is
 * required by `RendererDataBindings`, so its absence is an unimplemented contract rather than a
 * query anyone can fix — and saying which is missing beats every query on the screen reporting a
 * compile error about a backend that was never wired up.
 */
function routeForBackend(
  entity: string,
  options: Record<string, unknown>,
  adapter: QueryAdapter | undefined,
  stores: RendererStores,
): { options: Record<string, unknown> } | { refused: string } {
  if (!adapter) {
    return reportRoutingRefusal(
      stores,
      `Query on "${entity}" cannot run: this host injected no $queryAdapter, so there is nothing to ` +
        'plan or lower the query for. Every backend supplies one (see RendererDataBindings).',
    );
  }

  const routed = routeQuery({ entity, ...options }, adapter);

  if ((import.meta as { env?: { DEV?: boolean } }).env?.DEV) {
    for (const diagnostic of routed.diagnostics) {
      const key = `${entity}:${diagnostic.key}`;
      if (warnedDiagnostics.has(key)) continue;
      warnedDiagnostics.add(key);
      console.warn('[query]', diagnostic.message);
    }
  }

  if (routed.ok) return { options: routed.options };

  return reportRoutingRefusal(stores, routed.error);
}

/**
 * A refused query is user-facing: a toast where the host offers one, the console where it does not.
 * Answers the refusal, so whoever asked can say why it has no rows.
 */
function reportRoutingRefusal(stores: RendererStores, message: string): { refused: string } {
  const onError = stores.$onError;
  if (onError) onError(message);
  else console.error('[query-ir]', message);
  return { refused: message };
}

/**
 * Ask the backend one query, over one entity or several, and hand back rows each time they change.
 *
 * Shared by the list path and `$single`, which differ only in what they do with the rows. Must be
 * called inside the effect: it registers its own cleanup, so a re-run disposes the subscriptions or
 * cancels the reads it started.
 *
 * ## One entity
 *
 * Exactly the path there has always been: route, then a live `query(...)` handle or `findAll`. A failure is
 * the caller's `onError`, and a model the dataset lacks or a refused route means nothing runs.
 *
 * ## Several
 *
 * Backends answer one entity at a time, so each is asked separately and the answers are combined by
 * `combineEntityRows` — tagged with the class each came from, de-duplicated, then ordered and
 * limited as a whole. Nothing is emitted until every entity has answered once: a list that filled in
 * kind by kind would flash as incomplete, and its status would read `ready` over a partial answer.
 *
 * One entity that cannot be read is reported and counts as having no rows, rather than taking the
 * others down with it — the same choice the graph's seeds make, where a canvas that cannot read one
 * of its types keeps the rest.
 *
 * `offset` is refused. Paging a union correctly means fetching `offset + limit` from every entity to
 * find one page, which is a cost to design for when something needs it, not one to pay silently.
 *
 * Answers whether it was asked (`QueryStart`). A refusal has already been reported; the caller clears
 * its rows and says what it is waiting for or why there are none.
 */
/**
 * Whether this query should follow its answer — resolving an expression if that is what was written.
 *
 * Must be called **inside** the querying effect, like every other resolved part of a query: that is
 * what makes a surface stop subscribing the moment its subject settles, rather than at whatever the
 * condition happened to be when the node mounted.
 *
 * An unresolved expression reads as **not live** rather than live. That is the safe direction: the
 * worst case is a surface that fetches once and re-asks a moment later when the condition resolves,
 * where the other way round opens a subscription nobody asked for — which is the cost this exists to
 * avoid, and the more expensive mistake of the two.
 */
/**
 * A bound the author wrote that has not resolved — the one place widening is never right.
 *
 * Everywhere else an unresolved operand WIDENS, deliberately: a `where` condition is pruned, an
 * unanchored `scope` is dropped, and both leave a query that asks a broader question than intended.
 * That is the right failure for a filter. A view reads its anchor from a URL parameter that is
 * usually absent, and "the whole space" is what it should show.
 *
 * A bound is the opposite, and the difference is in the KIND of failure rather than its size:
 *
 * - An unfiltered `where` answers with more rows of the right kind — a superset, still correct
 *   data, and visibly broader than asked for.
 * - An absent `limit` answers with **unbounded work**, invisibly. Nothing on screen looks wrong;
 *   the query simply costs the backend everything there is, and the more there is the worse it is.
 *
 * There is also no "optional limit" idiom the way there is an optional filter. Nobody writes a
 * bound they do not mean, so an unresolved one is always a frame of "not ready yet" rather than an
 * instruction to fetch the lot.
 *
 * So it is treated as a falsy `when`: the query is not asked, the result stays empty, and
 * `<name>Status` reads `loading` until the bound resolves. The cost of being wrong that way is one
 * empty frame; the cost of the other way is every row in the space, which is what
 * `perf:transcript` measured when its scenario forgot to seed a window.
 *
 * `offset` for the same reason one step along — an unresolved one silently pages from the start,
 * so a reader on page three is shown page one and nothing says so.
 */
function unresolvedBound(authored: Record<string, unknown>, resolved: Record<string, unknown>): string | undefined {
  for (const key of ['limit', 'offset']) {
    if (authored[key] !== undefined && resolved[key] === undefined) return key;
  }
  return undefined;
}

function resolveSubscribe(
  authored: unknown,
  stores: Record<string, unknown>,
  context: Record<string, unknown>,
): boolean {
  if (authored === undefined) return true;
  if (typeof authored === 'boolean') return authored;
  return Boolean(deepResolveTokens(authored, stores, context));
}

/**
 * What became of asking: `started`, and the callbacks will answer; `waiting`, for something that is
 * still on its way, and the caller's effect runs again when it lands; or `refused`, with why, and
 * nothing will ever answer it as it stands.
 */
type QueryStart = 'started' | 'waiting' | { refused: string };

function runQuery(request: {
  names: string[];
  union: boolean;
  dataset: unknown;
  options: Record<string, unknown>;
  subscribe: boolean | undefined;
  stores: RendererStores;
  onRows: (rows: Record<string, unknown>[]) => void;
  onError: (entity: string, err: unknown) => void;
}): QueryStart {
  const { names, union, dataset, options, stores } = request;
  const getEntity = stores.$getEntity;
  const getEntityForDataset = stores.$getEntityForDataset;
  if (!getEntity) return 'waiting';

  if (union && options.offset != null) {
    return reportRoutingRefusal(
      stores,
      `Query on ${names.map((name) => `"${name}"`).join(', ')} cannot take an offset: a query over several ` +
        'entities is ordered and limited as a whole, and paging one is not supported yet.',
    );
  }

  const plans: { entity: string; Model: EntityClass; queryOptions: Record<string, unknown> }[] = [];
  // Why the last entity of a union was refused: the answer when every one of them was.
  let refusal: { refused: string } | null = null;
  for (const entity of names) {
    // Dataset-scoped model lookup: prefer a dataset-specific dynamic model, fall back to the global
    // registry. The dataset stays opaque here: the host derives whatever key its per-dataset model
    // registry needs, since only it knows the concrete handle type.
    const dynamicCls = getEntityForDataset ? getEntityForDataset(entity, dataset) : undefined;
    let Model: EntityClass;
    try {
      Model = dynamicCls ?? getEntity(entity);
    } catch {
      // Not known *yet*: the space's own models are still being read. Read inside the caller's
      // effect, so the query is asked again when they have been — see `$modelsPending`.
      if (stores.$modelsPending?.(dataset)) return 'waiting';
      const missing = `Model "${entity}" is not available in this dataset`;
      stores.$onError?.(missing);
      refusal = { refused: missing };
      if (union) continue;
      return refusal;
    }
    // Every query goes through the neutral IR and the backend's own adapter. Fail loud: a gap renders
    // nothing and reports, rather than handing the backend a dialect its adapter never agreed to read.
    const routed = routeForBackend(entity, options, stores.$queryAdapter, stores);
    if ('refused' in routed) {
      refusal = routed;
      if (union) continue;
      return refusal;
    }
    plans.push({ entity, Model, queryOptions: routed.options });
  }

  // AD4M model instances expose `id` as a prototype getter, not an own enumerable
  // property, so Solid's reconcile({ key: 'id' }) cannot find it for keyed diffing.
  // Without normalisation, every subscription update destroys and recreates all
  // <For> entries (reconcile treats them as new), causing visible DOM flashes.
  const normalise = (results: readonly unknown[]): Record<string, unknown>[] =>
    results.map((r) => {
      const rec = r as Record<string, unknown>;
      return { id: rec.id, ...rec };
    });

  /*
    Whether this run has been superseded — the effect re-ran, or the node unmounted.

    A subscription answers twice over: once through the callback, and once more when `subscribe()`
    resolves with the initial rows. Neither is withdrawn by `dispose()`. So a query torn down before its
    first answer arrived — a selection let go of a moment after it was made, a `when` turning falsy —
    had that answer land afterwards and write the rows its successor had just cleared: the inspector
    went on showing a card nobody had selected any more, until something else re-ran it. Every answer
    is checked against this rather than trusting the backend to stop calling.
  */
  let stale = false;
  onCleanup(() => {
    stale = true;
  });

  const answered = new Map<string, readonly unknown[]>();
  const take = (entity: string, results: readonly unknown[]) => {
    if (stale) return;
    answered.set(entity, results);
    if (answered.size < plans.length) return;
    request.onRows(
      union
        ? combineEntityRows(
            plans.map((plan) => ({ entity: plan.entity, rows: answered.get(plan.entity) ?? [] })),
            { order: options.order as Record<string, unknown> | undefined, limit: options.limit },
          )
        : normalise(results),
    );
  };
  const fail = (entity: string, err: unknown) => {
    if (stale) return;
    if (!union) return request.onError(entity, err);
    reportQueryError(stores, entity, err);
    take(entity, []);
  };

  // Several entities of which none could be asked are refused, as one is. A list that named none has
  // answered: there is nothing in it.
  if (plans.length === 0) {
    if (refusal) return refusal;
    request.onRows([]);
    return 'started';
  }

  if (request.subscribe) {
    for (const { entity, Model, queryOptions } of plans) {
      /*
        A view of the backend's one subscription to this question, shared with every other reader
        asking it — another node, a store — through the backend's pool. A view that could not open
        may answer later, when the backend opens the question again, so an error is not the end of
        it: the rows that arrive after one are drawn like any others.
      */
      const live = Model.query(dataset, queryOptions);
      live.subscribe((snapshot) => {
        if (snapshot.status === 'ready' && snapshot.data) take(entity, snapshot.data.results);
        else if (snapshot.status === 'error') fail(entity, snapshot.error);
      });
      onCleanup(() => live.dispose());
    }
  } else {
    // The effect re-runs when any reactive dep changes — dataset swap,
    // resolved params, etc.  When that happens (or the component unmounts)
    // the previous findAll may still be in flight against a slow query.
    // An AbortController scoped to this iteration tells the executor to
    // drop the JSON reply for the stale query instead of paying its
    // serialise + WebSocket + deserialise cost.
    //
    // ad4m's `Ad4mModel.findAll` accepts `options?: { signal?: AbortSignal }`
    // as the 3rd argument and forwards it through `dataset.modelQuery`
    // to the executor's `request.cancel` machinery.
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    for (const { entity, Model, queryOptions } of plans) {
      Model.findAll(dataset, queryOptions, { signal: controller.signal })
        .then((results) => {
          if (controller.signal.aborted) return;
          take(entity, results);
        })
        .catch((err: unknown) => {
          // AbortError = a newer effect run or unmount cancelled this query.
          // Silently drop — no UI state to update, the new run handles it.
          if (isAbort(err)) return;
          fail(entity, err);
        });
    }
  }
  return 'started';
}

function createQuerySignal(
  descriptor: QueryDescriptor,
  stores: RendererStores,
  context: Record<string, unknown> = {},
): (() => unknown[]) & { status: () => ReadStatus } {
  const [items, setItems] = createStore<unknown[]>([]);
  /*
    The query's read status (`ReadStatus`): `loading` until the first result set, `ready` with it,
    `error` when the first read failed. A re-run (filter change, dataset switch) keeps showing the
    old rows until the new ones reconcile, rather than flashing a placeholder, and reads `stale`
    meanwhile.
  */
  const [status, setStatus] = createSignal<ReadStatus>(LOADING, {
    equals: (a, b) => a.state === b.state && a.why === b.why,
  });
  const readItems = () => items;

  createEffect(() => {
    // Read the data bindings INSIDE the effect: the host exposes them as getters
    // over a memo of the backend ports, so these reads are reactive. A query
    // mounted before the backend connects (a reload straight into a data route)
    // re-runs and subscribes when the bindings land — previously it was stranded
    // with an empty result until a route change happened to remount it. `runQuery` reads the rest
    // of them, synchronously, inside this same effect.
    if (!stores.$getEntity) {
      setItems(reconcile([]));
      return;
    }
    let p: unknown = null;
    if (descriptor.dataset) {
      const parts = descriptor.dataset.split('.');
      let target: unknown = stores;
      for (const part of parts) target = (target as Record<string, unknown>)?.[part];
      p = typeof target === 'function' ? (target as () => unknown)() : target;
      // A host store may expose datasets as `DatasetRef`s (described fields + the backend's own
      // handle). Data consumers take the handle; both shapes are contract types, so unwrap here
      // rather than making every template know which one a given store hands back.
      if (p && typeof p === 'object' && 'handle' in p) p = p.handle;
    } else {
      // The host injects the backend-neutral $currentDataset(), whatever handle its backend
      // uses — no backend's store is referenced in the renderer.
      const currentDataset = stores.$currentDataset;
      p = typeof currentDataset === 'function' ? currentDataset() : null;
    }
    if (!p) {
      setItems(reconcile([]));
      return;
    }

    // Read inside the effect, so a name that comes from an expression re-runs the query when it
    // changes — and so a name that is not there yet is a frame to wait through, not a failure.
    const entities = resolveEntityNames(descriptor.entity, stores, context);
    if (!entities) {
      setItems(reconcile([]));
      return;
    }

    // A query that waits — see `QueryToken.when`. Read inside the effect, so the moment the
    // condition turns true the query is asked; until then it has not been, which is what its status
    // reading `loading` says. Different from an unresolved `where` operand, which is pruned and the
    // query asked anyway: pruning widens, and a scope that is about to exist must not be widened.
    if (descriptor.when !== undefined) {
      const ready = deepResolveTokens(descriptor.when, stores, context);
      if (!ready) {
        setItems(reconcile([]));
        setStatus(LOADING);
        return;
      }
    }

    const resolvedParams = deepResolveTokens(descriptor.params, stores, context) as Record<string, unknown>;
    // An unresolved reference in a filter (a $store that hasn't loaded) must drop
    // the condition, not ship an empty one the backend cannot parse.
    if (resolvedParams.where && typeof resolvedParams.where === 'object') {
      const prunedWhere = pruneUnresolvedWhere(resolvedParams.where as Record<string, unknown>);
      if (prunedWhere === undefined) delete resolvedParams.where;
      else resolvedParams.where = prunedWhere;
    }
    // And the same rule for the anchor a scope narrows to: unresolved means "don't narrow", not
    // "narrow to the children of nothing". A view that reads its anchor from a URL parameter carries
    // the scope unconditionally and is unanchored when nobody named one.
    if (resolvedParams.scope !== undefined && !scopeIsAnchored(resolvedParams.scope)) delete resolvedParams.scope;
    // A bound that has not resolved is "not ready", never "fetch everything" — see `unresolvedBound`.
    if (unresolvedBound(descriptor.params, resolvedParams)) {
      setItems(reconcile([]));
      setStatus(LOADING);
      return;
    }
    const resolvedInclude =
      descriptor.include !== undefined
        ? (deepResolveTokens(descriptor.include, stores, context) as Record<string, boolean | Record<string, unknown>>)
        : undefined;
    const rawOptions: Record<string, unknown> = {
      ...resolvedParams,
      ...(resolvedInclude !== undefined && { include: resolvedInclude }),
    };

    // Asked again over an answer it already holds: those rows stand until the new ones arrive.
    // After an error there are none, and what went wrong was about the question asked before.
    const held = untrack(status).state;
    if (held === 'ready') setStatus({ state: 'stale' });
    else if (held === 'error') setStatus(LOADING);
    // Several datasets: each asked the same question, the answers put together — see `datasetsOf`.
    const several = datasetsOf(p);
    if (several) {
      const subscribe = resolveSubscribe(descriptor.subscribe, stores, context);
      if (several.length === 0) {
        setItems(reconcile([]));
        setStatus(READY);
        return;
      }
      /*
        A dataset that does not hold the record type, or has not read its models yet, answers with no
        rows rather than an error: across a person's spaces, most will not have every kind of record.
        Its refusal is not reported for the same reason; one still waiting is asked again when its
        models land, since that is read inside this effect.
      */
      const quiet = Object.create(stores, { $onError: { value: undefined } }) as RendererStores;
      const answered = new Map<string, readonly Record<string, unknown>[]>();
      const settle = (id: string, rows: readonly Record<string, unknown>[]) => {
        answered.set(id, rows);
        if (answered.size < several.length) return;
        const combined = combineDatasetRows(
          several.map(({ id: dataset }) => ({ dataset, rows: answered.get(dataset) ?? [] })),
          { order: rawOptions.order as Record<string, unknown> | undefined, limit: rawOptions.limit },
        );
        setItems(reconcile(combined, { key: 'id', merge: true }));
        setStatus(READY);
      };
      for (const { id, handle } of several) {
        const started = runQuery({
          ...entities,
          dataset: handle,
          options: rawOptions,
          subscribe,
          stores: quiet,
          onRows: (rows) => settle(id, rows),
          onError: (entity, err) => {
            reportQueryError(stores, entity, err);
            settle(id, []);
          },
        });
        if (started !== 'started') settle(id, []);
      }
      return;
    }

    const started = runQuery({
      ...entities,
      dataset: p,
      options: rawOptions,
      // Read inside the effect, so a surface can stop following its subject the moment the subject
      // stops changing — see `QueryToken.subscribe`. A change re-runs this effect, which disposes
      // the old subscription on cleanup, so going live-to-static actually releases it.
      subscribe: resolveSubscribe(descriptor.subscribe, stores, context),
      stores,
      onRows: (rows) => {
        setItems(reconcile(rows, { key: 'id', merge: true }));
        setStatus(READY);
      },
      onError: (entity, err) => {
        setItems(reconcile([]));
        setStatus({ state: 'error', why: err instanceof Error ? err.message : String(err) });
        reportQueryError(stores, entity, err);
      },
    });
    if (started === 'started') return;
    setItems(reconcile([]));
    // A refusal is an answer: reading `loading` would hold a skeleton over a query nothing will ever
    // answer. One still waiting has not been asked yet, whatever it held before.
    setStatus(started === 'waiting' ? LOADING : { state: 'error', why: started.refused });
  });

  /*
    Marked reactive, so a consumer that unwraps accessors gets rows rather than a function.

    The two conventions in the resolvers differ, and the difference is invisible until it bites:
    `$map` calls whatever it is handed (`typeof items === 'function' ? items() : items`), while
    `$count` and `$find` only call it when `REACTIVE_ACCESSOR` is set — a deliberate distinction,
    since a prop may legitimately hold a plain callable that must not be invoked. Unmarked, this
    accessor satisfied the first and not the second, so hoisting a query into a `$count` produced a
    function, `Array.isArray` said no, and the count came back 0 — the same value a genuinely empty
    query returns, which is why it read as "this call has no utterances".
  */
  return markReactive(Object.assign(readItems, { status }));
}

/** Detect values with no schema tokens — can be passed through without reactive tracking. */
function isStaticValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value !== 'object') return true;
  if (Array.isArray(value)) return value.every(isStaticValue);
  return !Object.keys(value).some((k) => k.startsWith('$')) && Object.values(value).every(isStaticValue);
}

/**
 * What the page shows where a node could not be drawn: a dashed box saying what and why.
 *
 * One look for every cause — an unknown component, an element nobody defined, a shape the template
 * names but does not hold — so a reader learns it once, and so nothing that cannot be drawn is ever
 * drawn as a blank. `reason` names the cause for anything reading the page rather than looking at
 * it, and every marker carries one.
 */
type MissingReason = 'unknown-component' | 'unknown-element' | 'missing-definition' | 'cyclic-definition';

function MissingMarker(props: { type: string; message: string; reason: MissingReason }): JSX.Element {
  return (
    <div
      data-we-missing-component={props.type}
      data-we-missing-reason={props.reason}
      style={{
        padding: 'var(--we-space-300, 12px)',
        border: '1px dashed var(--we-color-danger-400, #d66)',
        'border-radius': 'var(--we-radius-300, 6px)',
        color: 'var(--we-color-danger-600, #a33)',
        'font-size': 'var(--we-font-size-100, 12px)',
      }}
    >
      {props.message}
    </div>
  );
}

/**
 * A `we-*` element nobody has defined, drawn as the missing marker until somebody does.
 *
 * Mounted as it was written, such an element is an empty box that never upgrades — a blank where
 * something was meant, which is the one failure the renderer does not allow itself. But the prefix
 * is also open to anything that defines an element under it after the page has mounted, so the
 * marker waits on the document's registry and the node is drawn for real the moment its element
 * exists; a typo simply never gets there.
 */
function UndefinedElement(props: RenderProps & { node: SchemaNode & { type: string } }): RendererOutput {
  // A mounted node keeps its type (see `renderChildren`).
  const type = untrack(() => props.node.type);
  const [defined, setDefined] = createSignal(false);
  if (typeof customElements !== 'undefined') {
    let live = true;
    onCleanup(() => (live = false));
    void customElements.whenDefined(type).then(() => live && setDefined(true));
  }
  console.error(`Unknown element <${type}>: the design system has no such element and nothing has defined one.`);
  return (
    <Show
      when={defined()}
      fallback={
        <MissingMarker
          type={type}
          reason="unknown-element"
          message={`Unknown element "${type}": no element of that name is defined`}
        />
      }
    >
      {untrack(() => RenderNode(props))}
    </Show>
  );
}

/**
 * What one render pass hands the passes drawn inside it or for it: the lexical scope of its root.
 *
 * A template is drawn in several passes — its root, each route body, each panel body — because a
 * router mounts a route where the root's outlet is and a host docks a panel wherever it likes. Each
 * pass used to start from a context of its own, so a route could not read the root's `$localState`
 * and a `$ref` in a route or a panel met no `$defs` and drew the missing marker. Lexically, a route
 * is a child of the node that lists it and a panel a child of the root, so each sees what its
 * declaring node sees: the locals in scope there, and the template's shapes.
 *
 * Only the lexical part travels. What the host gives a pass of its own — its surface, its place in
 * the address, the panel it is — stays that pass's, and a pass drawn with a different bag (chrome
 * drawn inside a template) inherits nothing, since what is in scope for one author is not for the
 * other.
 */
export interface PassScope {
  /** The bag the scope's locals were made against. */
  readonly stores: unknown;
  /** The template's shapes, for a `$ref` anywhere in the pass. */
  readonly defs?: Record<string, SchemaNode>;
  /** The context keys that hold local state: what a nested pass reads as `local`. */
  readonly values: Record<string, unknown>;
}

/** The context keys local state lives under. Everything else in a context is the pass's own. */
const LEXICAL_KEYS = ['$local', '$localSetters', '$localMeta', '$localScopeFields', '$messages'] as const;

/**
 * A template root's tables for `t()` (`meta.messages`, `meta.language`), as the context carries
 * them: lexical like local state, so a route body or a panel drawn elsewhere reads its template's
 * words, and a pass with another author's bag does not.
 */
function messagesOf(node: SchemaNode | null | undefined): Record<string, unknown> | undefined {
  const meta = (node as { meta?: { messages?: unknown; language?: unknown } } | null | undefined)?.meta;
  if (!meta?.messages || typeof meta.messages !== 'object') return undefined;
  return { messages: meta.messages, language: typeof meta.language === 'string' ? meta.language : undefined };
}

/**
 * The scope the enclosing pass published, found through the render tree: a route body is mounted
 * at its parent's outlet, inside that pass. A holder rather than the scope, since the scope exists
 * only once the enclosing root has made its local state, which is after the holder is provided.
 */
const PassScopeContext = createContext<{ current?: PassScope }>();

/**
 * The bag of the pass a component is drawn in: the stores the template around it renders against.
 *
 * For a host component that draws a node of its own as part of the template it sits in — a record
 * form committing through the template's operations — so what it does runs under that template's
 * grants and no others. Read when called, since a pass's scope exists only once its root has made
 * its local state. Undefined outside any pass.
 */
export function useEnclosingBag(): () => unknown {
  const holder = useContext(PassScopeContext);
  return () => holder?.current?.stores;
}

/** Whether a `$ref` stands anywhere in the tree as drawn — expanding copies the tree, so only then. */
function holdsRef(node: SchemaNode): boolean {
  if (node.type === REF_TYPE) return true;
  let found = false;
  forEachChild(
    node,
    (child) => {
      if (!found && holdsRef(child)) found = true;
    },
    RENDERED_POSITIONS,
  );
  return found;
}

/** A pass's node with every `$ref` put back as its shape, from the node's own `$defs` or the scope's. */
function expandInPass(node: SchemaNode, defs: Record<string, SchemaNode> | undefined): SchemaNode {
  if (node.$defs) return expandDefinitions(node);
  if (!defs || !holdsRef(node)) return node;
  // Wrapped, so a pass whose node is itself a `$ref` is expanded too.
  const wrapped = expandDefinitions({ children: [node], $defs: defs });
  return (wrapped.children as SchemaNode[])[0];
}

/** The context with a template root's tables in place of any it inherited. */
function withMessages(
  context: Record<string, unknown>,
  messages: Record<string, unknown> | undefined,
): Record<string, unknown> {
  return messages ? { ...context, $messages: messages } : context;
}

/** The pass's own context, with the enclosing scope's locals under it. */
function withScope(context: Record<string, unknown>, scope: PassScope | undefined): Record<string, unknown> {
  if (!scope) return context;
  const merged: Record<string, unknown> = { ...context };
  for (const key of LEXICAL_KEYS) {
    const outer = scope.values[key];
    if (outer === undefined) continue;
    const own = context[key];
    merged[key] =
      own === undefined
        ? outer
        : Array.isArray(own) || typeof own !== 'object' || own === null
          ? own
          : { ...(outer as object), ...own };
  }
  return merged;
}

/**
 * Where a render pass begins: a template's root, a route body, a panel body.
 *
 * A template that says a repeated shape once is put back together here, and nowhere else.
 * Expanded at the boundary rather than resolved as a node type, deliberately. A `$ref` the
 * renderer understood would be a node every OTHER consumer also has to understand — the indexer,
 * the scope walker, the inspector, the validator, every audit that walks a composed tree — and
 * each one that forgot would fail by quietly skipping a subtree. One place knows, and everything
 * downstream sees the tree it has always seen.
 *
 * The pass also takes the lexical scope of the pass it is drawn in ({@link PassScope}): from the
 * render tree for a route, or as `scope` for a pass mounted somewhere else (a docked panel). And it
 * publishes its own, for the passes drawn inside it and to `onScope` for a host that mounts the
 * others elsewhere.
 */
export function RenderSchema(
  props: RenderProps & { scope?: PassScope; onScope?: (scope: PassScope) => void },
): RendererOutput {
  // A mounted node never changes under its renderer (see `renderChildren`), so this is decided once.
  return untrack(() => {
    const enclosing = props.scope ?? useContext(PassScopeContext)?.current;
    const scope = enclosing && enclosing.stores === props.stores ? enclosing : undefined;
    // Read once: a host may pass a getter that builds the node (a live copy of the template).
    const given = props.node;
    const defs = given?.$defs ?? scope?.defs;
    const node = given ? expandInPass(given, defs) : null;
    const holder: { current?: PassScope } = {};
    const publish = (effective: Record<string, unknown>) => {
      const values: Record<string, unknown> = {};
      for (const key of LEXICAL_KEYS) if (effective[key] !== undefined) values[key] = effective[key];
      holder.current = { stores: props.stores, defs, values };
      props.onScope?.(holder.current);
    };
    /*
      Untracked again inside: a provider builds its children in a memo of its own, so the `untrack`
      above does not reach them. Tracked there, every signal the root reads while it is set up — the
      address, for a field synced to it — would throw the whole pass away and draw it again when it
      changed.
    */
    return (
      <PassScopeContext.Provider value={holder}>
        {untrack(() => {
          /*
            The pass's children are built once, by the pass, and kept for as long as it lives.

            They are a router's outlet, and the router hands over the same element at every read: it
            belongs to whoever first draws it. Read where the outlet is placed — the page side of a
            shell's `$if` on `?view=canvas` — and that branch owned it, so switching to canvas disposed
            the outlet and switching back drew the dead one, still showing whatever page was open when
            it died, at an address that named another. Still built at the place it is drawn, so the
            routes nested here see this pass's scope; only the owner is the pass's.
          */
          const owner = getOwner();
          let built = false;
          let outlet: JSX.Element;
          return RenderNode({
            node,
            stores: props.stores,
            registry: props.registry,
            context: withMessages(withScope(props.context ?? {}, scope), messagesOf(given)),
            publishScope: publish,
            get children() {
              if (!built) {
                built = true;
                // eslint-disable-next-line solid/reactivity -- built once, under the pass; see above
                outlet = runWithOwner(owner, () => props.children);
              }
              return outlet;
            },
          });
        })}
      </PassScopeContext.Provider>
    );
  });
}

/** A node inside a pass: drawn in the context its parent made, with no pass of its own to begin. */
function RenderInner(props: RenderProps): RendererOutput {
  return untrack(() => RenderNode(props));
}

function RenderNode(
  props: RenderProps & { publishScope?: (context: Record<string, unknown>) => void },
): RendererOutput {
  // eslint-disable-next-line solid/reactivity -- a mounted node's inputs are decided once (see `renderChildren`)
  const { node, stores, registry, context = {}, publishScope } = props;
  /*
    Read where it is placed, never here: a pass's children are a router's outlet, and reading them
    mounts the route passes, which take this node's scope — complete only once its local state is
    made, below.
  */
  const children = () => props.children;
  if (!node) return null;
  // Decided before anything on the node is set up, so a marker holds no state or subscription of its own.
  // A registry entry under the name is a definition too: a host may draw a primitive its own way.
  if (typeof node.type === 'string' && !registry[node.type] && isUndefinedWeElement(node.type)) {
    return (
      <UndefinedElement
        node={node as SchemaNode & { type: string }}
        stores={stores}
        registry={registry}
        context={context}
        children={children()}
      />
    );
  }
  /*
    A shared shape that could not be put in its place. `RenderSchema` expands every reference a
    template's definitions answer, so one that reaches here names a definition there is none of, or
    one already open above it.
  */
  if (node.type === REF_TYPE) {
    const def = (node.props as RefProps | undefined)?.def ?? '';
    const cycle = unresolvedRef(node) === 'cycle';
    const message = cycle
      ? `Shape "${def}" contains itself: it is drawn once, and not again here`
      : `Missing shape "${def}": the template defines no shape of that name`;
    console.error(`[template] ${message}.`);
    return (
      <MissingMarker type={REF_TYPE} reason={cycle ? 'cyclic-definition' : 'missing-definition'} message={message} />
    );
  }

  const visualEditor = useVisualEditor();

  // Create local state signals when $localState is declared on this node
  let effectiveContext = context;
  if (node.$localState) {
    const accessors: Record<string, () => unknown> = {};
    const setters: Record<string, (v: unknown) => void> = {};
    const metaEntries: Record<string, LocalFieldMeta> = {};
    const scopeFields: string[] = [];

    // Evaluate an `initial` value: if it's a token (`{ $: … }`), resolve it once against the current
    // stores + parent context. Otherwise use it as a literal — a string included, whatever it starts
    // with, as everywhere else. Called both at mount and inside reset() so that reset re-reads the
    // current store value.
    const resolveInitial = (raw: unknown): unknown => {
      const isExpression =
        raw !== null &&
        typeof raw === 'object' &&
        !Array.isArray(raw) &&
        Object.keys(raw).some((k) => k.startsWith('$'));
      if (!isExpression) return raw;

      const resolved = resolveProp(raw, stores, context);
      if (typeof resolved === 'function' && REACTIVE_ACCESSOR in (resolved as object)) {
        return (resolved as () => unknown)();
      }
      return resolved;
    };

    for (const [name, field] of Object.entries(node.$localState)) {
      const rawInitial = field.initial;

      // Device persistence: an explicit key opts the field into localStorage, so
      // settings like a list's content type survive a reload. The stored value
      // wins over `initial` on mount; writes go through the setter; $resetLocal
      // clears the stored copy (see meta.reset below). Files and functions have
      // no JSON form and are ignored.
      // The key is the signed-in agent's own (`we-local:<did>:<key>`): two accounts on one device
      // do not share what a field remembers. Read once at mount, as the stored value is.
      const persistScope = untrack(() => localPersistScope(stores as Record<string, unknown>));
      const persistKey = localPersistKey(field, persistScope);

      // URL mirroring: view state (content type, sort, filters) syncs with a query
      // parameter through the host's $routeParams binding, so a shared link
      // reproduces the view. Serialized as plain text for strings, JSON otherwise.
      const syncSpec = localSyncSpec(field);
      const routeParams = stores.$routeParams as RouteParamsBinding | undefined;

      // Precedence: URL param > persisted value > declared initial.
      const atMount = resolveInitial(rawInitial);
      const initialValue = resolveLocalInitial(field, atMount, {
        routeParams,
        storage: persistKey ? localStorage : undefined,
        scope: persistScope,
      });

      const [get, set] = createSignal<unknown>(initialValue);
      accessors[name] = get;
      // Function-type fields: Solid treats setter(fn) as a functional update (calls fn(prev)).
      // Wrap the setter so that storing a function value works correctly.
      const baseSetter: (v: unknown) => void = field.type === 'function' ? (v) => set(() => v as never) : set;
      const declaredInitial = resolveInitial(rawInitial);
      setters[name] =
        persistKey || (syncSpec && routeParams)
          ? (v) => {
              baseSetter(v);
              const mirror = localWriteMirror(field, v, declaredInitial, persistScope);
              if (mirror.store) {
                try {
                  localStorage.setItem(mirror.store.key, mirror.store.json);
                } catch {
                  // Quota/serialization failure — the in-memory value still applies.
                }
              }
              // Back at the declared initial the param text is null → dropped, keeping URLs clean.
              if (mirror.param && routeParams) {
                routeParams.set(mirror.param.name, mirror.param.text, { push: mirror.param.push });
              }
            }
          : baseSetter;
      scopeFields.push(name);

      // The field follows its parameter when the address changes it — a link, Back or Forward —
      // under the same precedence as at mount, so the address always describes what is on screen.
      // A node that stays mounted across navigation (a template's root) otherwise kept the value it
      // mounted with: the Library's "Mine", a link to `?shelf=mine`, drew the marketplace shelf.
      // Only a change of the parameter's text is followed; a write's own mirror reads back as the
      // value just written.
      if (syncSpec && routeParams) {
        let seen = untrack(() => routeParams.get(syncSpec.name));
        createEffect(() => {
          const text = routeParams.get(syncSpec.name);
          if (text === seen) return;
          seen = text;
          baseSetter(
            resolveLocalInitial(field, declaredInitial, {
              routeParams,
              storage: persistKey ? localStorage : undefined,
              scope: persistScope,
            }),
          );
        });
      }

      const [touched, setTouched] = createSignal(false);
      const rules: ValidationRule[] = field.validate ?? [];

      // Derived memo: evaluate validation rules against current value.
      // For cross-field rules (match), reads other field accessors — Solid tracks these automatically.
      const errors = createMemo(() => {
        const val = get();
        return validateField(val, rules, (otherField: string) => {
          // Look up in merged accessors (parent + current scope)
          const parentLocal = (context.$local as Record<string, () => unknown>) ?? {};
          const accessor = accessors[otherField] ?? parentLocal[otherField];
          return accessor ? accessor() : undefined;
        });
      });

      metaEntries[name] = {
        initial: resolveInitial(rawInitial),
        rules,
        touched,
        setTouched,
        errors,
        reset: () => {
          set(resolveInitial(rawInitial) as never);
          if (persistKey) localStorage.removeItem(persistKey);
          if (syncSpec && routeParams) routeParams.set(syncSpec.name, null);
          setTouched(false);
        },
      };

      // For dynamic initial expressions, keep the signal in sync whenever the
      // underlying store value changes (e.g. switching spaces resets the field
      // to the new space's values rather than keeping the old space's values).
      if (
        rawInitial !== null &&
        typeof rawInitial === 'object' &&
        !Array.isArray(rawInitial) &&
        Object.keys(rawInitial).some((k) => k.startsWith('$'))
      ) {
        const reactiveVal = resolveProp(rawInitial, stores, context, solidReactivity.memo);
        const current = () =>
          typeof reactiveVal === 'function' && REACTIVE_ACCESSOR in (reactiveVal as object)
            ? (reactiveVal as () => unknown)()
            : reactiveVal;
        // A value restored from the URL or the device stands until the initial changes: the first
        // run only subscribes, unless the initial moved while it was waiting to run.
        let restored = initialValue !== atMount;
        const waitingOn = restored ? untrack(current) : undefined;
        createEffect(() => {
          const next = current();
          if (restored) {
            restored = false;
            if (Object.is(next, waitingOn)) return;
          }
          set(next as never);
          setTouched(false);
        });
      }
    }

    effectiveContext = {
      ...context,
      $local: { ...(context.$local ?? {}), ...accessors },
      $localSetters: { ...(context.$localSetters ?? {}), ...setters },
      $localMeta: { ...(context.$localMeta ?? {}), ...metaEntries },
      $localScopeFields: scopeFields,
    };
  }

  // Create reactive query subscriptions when $queries is declared on this node.
  // Each entry runs createQuerySignal at node mount and injects the result array into
  // $local under the given name — read-only, shared across the entire subtree.
  if (node.$queries) {
    // Always created, even before the backend's data bindings land (a reload
    // straight into a data route, or a presentation-only host): the accessor
    // reads $getEntity reactively inside its own effect and starts the real
    // subscription the moment the bindings arrive. Each entry also exposes
    // `<name>Status` — its read status, `loading` until the first result set — so a
    // template can hold a skeleton instead of flashing its empty state.
    const queryAccessors: Record<string, () => unknown> = {};
    /*
      A query may read the results of the queries declared before it.

      Each entry's `where` and `scope` are resolved against the context it is created with, and
      before this the accessors were merged into `$local` only after the whole list had been made —
      so a query whose anchor was `first(local.board).gathers` read `local.board` as undeclared, got
      nothing, dropped its scope, and drew the whole space. Not a frame to wait through: an
      undeclared name is not a reactive read, so nothing re-ran it when the board arrived.

      The names are declared up front as accessors that look the real one up at read time. Every
      accessor exists before any query's effect first runs — effects are deferred past the
      synchronous creation of the whole list — so a read inside one query's effect reaches the
      other's signal whichever was declared first, is tracked by it, and re-runs the reader when it
      answers. Declaration order does not matter, and the test says so.
    */
    const entries = Object.entries(node.$queries);
    const forward: Record<string, () => unknown> = {};
    for (const [name] of entries) {
      forward[name] = () => queryAccessors[name]?.() ?? [];
      forward[statusName(name)] = () => queryAccessors[statusName(name)]?.() ?? LOADING;
    }
    const queryContext = {
      ...effectiveContext,
      $local: { ...((effectiveContext.$local as Record<string, unknown>) ?? {}), ...forward },
    };
    for (const [name, field] of entries) {
      const descriptor = resolveQueryProp({ $query: field });
      const accessor = createQuerySignal(descriptor, stores, queryContext);
      queryAccessors[name] = accessor;
      queryAccessors[statusName(name)] = accessor.status;
    }
    effectiveContext = {
      ...effectiveContext,
      $local: { ...(effectiveContext.$local ?? {}), ...queryAccessors },
    };
  }

  // This node's scope is complete: it is what a pass drawn inside it, or for it, sees.
  publishScope?.(effectiveContext);

  /*
    Asking before leaving, while this node has work to lose.

    `when` is resolved like a prop, in the node's own scope — the usual guard reads the node's own
    draft — and held with the host for as long as the node is mounted. The host asks it at the moment
    somebody navigates, which is why it is handed over as an accessor rather than followed here: a
    navigation reads it once, and nothing between navigations needs to. A host with no binding asks
    nothing, and the guard is inert.
  */
  if (node.leaveGuard) {
    const leaveGuards = stores.$leaveGuards as LeaveGuardsBinding | undefined;
    if (leaveGuards) {
      const when = resolveProp(node.leaveGuard.when, stores, effectiveContext, solidReactivity.memo);
      const active = () =>
        Boolean(typeof when === 'function' && REACTIVE_ACCESSOR in when ? (when as unknown as () => unknown)() : when);
      onCleanup(leaveGuards.hold({ active, message: node.leaveGuard.message }));
    }
  }

  function renderNode(node?: SchemaNode, nodeContext?: Record<string, unknown>) {
    return (
      <RenderInner
        node={node ?? null}
        stores={stores}
        registry={registry}
        context={nodeContext ?? effectiveContext}
        children={children()}
      />
    );
  }

  /**
   * `nodes` is an accessor, so the list is read inside `<For>` rather than by whoever calls this.
   *
   * That is what makes a *change* to the list reconcile instead of rebuild. `For` keys by
   * reference, so an entry whose node object is unchanged keeps its DOM — which several things
   * depend on and one of them says so outright: the slot registry preserves a subtree's identity
   * "so the renderer has no reason to remount it".
   *
   * It had a reason anyway. Read here, the list was a dependency of the memo below, so every
   * change tore down the `<For>` and built a new one — every entry remounted, including the ones
   * that had not changed. Shell chrome is one node with a reactive children list, so entering a
   * space (which registers the interface's panels) destroyed and rebuilt the sidebar, the boot
   * screen and every dock frame. The sidebar is a rail that closes on `mouseleave`, and an element
   * removed under the pointer is never sent one: it stayed open until it was hovered again.
   */
  function renderChildren(
    nodes: () => SchemaNode['children'],
    nodeContext: Record<string, unknown> = effectiveContext,
  ): RendererOutput {
    return (
      <For each={nodes() ?? []} fallback={null}>
        {(child) => {
          // A string child is text.
          if (typeof child === 'string') return child;
          // An expression placed directly in children renders as text. Schema nodes (have `type`
          // or `children`) are not tokens even when they carry $-prefixed keys like $localState.
          if (
            child &&
            typeof child === 'object' &&
            !('type' in child) &&
            !('children' in child) &&
            Object.keys(child).some((k) => k.startsWith('$'))
          ) {
            // Resolved inside the reactive expression so the reads it makes are tracked as
            // fine-grained dependencies. A `$query` cannot be read from here — children render
            // inside a memo, and a subscription is an effect — so a question for the backend is
            // hoisted into `$queries` and read back through `local`.
            const resolved = resolveProp(child, stores, nodeContext, solidReactivity.memo);
            return (
              <>
                {() => {
                  const v =
                    typeof resolved === 'function' && REACTIVE_ACCESSOR in resolved
                      ? (resolved as unknown as () => unknown)()
                      : resolved;
                  // Printed as an expression's template interpolation prints it, so a text child and
                  // `{{ … }}` cannot disagree about how a value reads.
                  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- see above; any value may be printed here.
                  return v != null ? String(v) : '';
                }}
              </>
            );
          }
          // Otherwise render the child node
          return renderNode(child as SchemaNode, nodeContext);
        }}
      </For>
    );
  }

  // If no type is provided, render children in a JSX fragment (with optional theme wrapper)
  if (!node.type) {
    const fragment = <>{renderChildren(() => node.children)}</>;
    if (node.theme) {
      /*
        Applied, not declared.

        Spreading the parameters into `style` writes a theme's inputs and its role defaults and stops
        there. Everything that has to be *measured* — the per-hue chroma ceilings, a fill moved until
        a label fits, the label chosen against where it landed, the corrected foregrounds, which way
        a hover travels — happens at apply time and needs a real element.

        Left out they do not go missing: custom properties inherit, so a themed node quietly rendered
        through the *ambient* theme's measurements. A green theme inside a violet app was drawn with
        the violet's chroma ceilings.

        `display: contents` still generates no box, so this changes nothing about layout — the
        element exists to carry variables and to be something the derivation can measure against.
      */
      const themed = themeAccessor(node.theme, stores, effectiveContext);
      let themeEl: HTMLDivElement | undefined;
      createEffect(() => {
        const theme = themed();
        if (themeEl) applyNodeTheme(themeEl, theme);
      });
      return (
        <div
          ref={(el: HTMLDivElement) => (themeEl = el)}
          style={{ display: 'contents' }}
          data-we-boxless=""
          data-we-theme={themed()?.themeName}
        >
          {fragment}
        </div>
      );
    }
    return fragment;
  }

  // Render routed children at $routes token
  // eslint-disable-next-line solid/reactivity -- read where the outlet is drawn, once; see `children` above
  if (node.type === '$routes') return children() ?? null;

  // Handle conditional rendering
  if (node.type === '$if') {
    return <ConditionalRenderer node={node} stores={stores} context={effectiveContext} renderNode={renderNode} />;
  }

  /*
    A responsive boundary — a box whose size the content inside it can adapt to.

    Placed by the host wherever it mounts a schema tree, and by a template that wants a pane to
    adapt to itself rather than to the page. Nesting is meaningful: the innermost surface wins, for
    the CSS rules `*UpProps` compiles to and for the tier reported here alike.
  */
  if (node.type === '$surface') {
    return <SurfaceRenderer node={node} context={effectiveContext} renderNode={renderNode} />;
  }

  // Handle viewport-driven animations (child always mounted)
  if (node.type === '$animate') {
    return (
      <AnimateRenderer
        node={node}
        stores={stores}
        context={effectiveContext}
        renderBody={() => renderChildren(() => node.children)}
      />
    );
  }

  // Handle each loops
  if (node.type === '$each') {
    // Every child is drawn for every item, in order: a row is as many nodes as the template wrote.
    // Resolve the items used for iteration — $query needs a reactive subscription,
    // everything else goes through the standard resolveProp path.
    let itemsArray: () => unknown[];
    /*
      A store's list is kept by id where its rows allow it — see `keepRows`. A query's rows already
      are: the query branch reconciles them by `id` into a store of its own.
    */
    let kept: ReturnType<typeof keepRows> | undefined;

    const rawItems = node.props?.items;
    if (hasToken(rawItems, '$query', 'object')) {
      const descriptor = resolveQueryProp(rawItems);
      // The accessor reads $getEntity reactively inside its own effect — empty
      // until the backend bindings land, live from then on.
      // eslint-disable-next-line solid/reactivity -- assigned once, on one branch or the other
      itemsArray = createQuerySignal(descriptor, stores, effectiveContext);
    } else {
      // eslint-disable-next-line solid/reactivity -- assigned once, on one branch or the other
      itemsArray = createMemo(() => {
        // Read from store proxy INSIDE the memo so Solid tracks mutations from updateSchema/patching
        const currentItems = (node.props as Record<string, unknown>)?.items;
        const resolvedItems = resolveProp(currentItems, stores, effectiveContext, solidReactivity.memo);
        const items: unknown = typeof resolvedItems === 'function' ? (resolvedItems as () => unknown)() : resolvedItems;
        return Array.isArray(items) ? (items as unknown[]) : [];
      });
      // eslint-disable-next-line solid/reactivity -- handed over as an accessor; keepRows reads it in its own memo
      kept = keepRows(itemsArray);
    }

    const asKey = scopeName(node.props?.as, 'item');

    // Return a list of the rendered items.
    //
    // Alongside the item, each row gets `$index` and `$prev` — its position, and the row before it.
    //
    // `$prev` is what makes *grouping* expressible, and grouping is not a detail: a chat log that
    // repeats the avatar and byline on every line of a four-line message from one person is a
    // different design from one that does not, and the difference is most of the density. Without a
    // view of the neighbour a template can only ask about the row it is on, so the compact form was
    // simply unreachable — no theme or prop could recover it.
    //
    // Plain values rather than accessors, matching how the item itself is passed: a context ref
    // resolves by path lookup, and a function under `prev` would break that. So they are captured
    // when a row is drawn. A store list kept by id draws a row again when either changes (see
    // `keepRows`). A query's rows are kept by id without that, so there `$prev` can go stale if the
    // list is *reordered* without the row's own identity changing.
    const byReference = () => (
      <For each={itemsArray()}>
        {(item, index) => {
          // Captured when the row renders, like `$prev` — see above.
          const i = untrack(index);
          return renderChildren(() => node.children, {
            ...effectiveContext,
            [asKey]: item,
            index: i,
            prev: i > 0 ? itemsArray()[i - 1] : undefined,
          });
        }}
      </For>
    );
    if (!kept) return byReference();
    const { keyed, rows } = kept;
    return (
      <Show when={keyed()} fallback={byReference()}>
        <For each={rows()}>
          {(row) =>
            renderChildren(() => node.children, {
              ...effectiveContext,
              [asKey]: row.item,
              index: row.index,
              prev: row.prev,
            })
          }
        </For>
      </Show>
    );
  }

  // Handle singleton query rendering — like $each but for exactly one item.
  // Uses a dedicated createStore<Record<string,unknown>> for the item so subscription
  // updates mutate the store proxy in-place (fine-grained reactivity) rather than
  // replacing an array element, which avoids DOM destruction and preserves focus.
  // Acts as a scope provider: all children are rendered with the resolved item in scope.
  if (node.type === '$single') {
    const asKey = scopeName(node.props?.as, 'item');
    const [hasItem, setHasItem] = createSignal(false);
    const [item, setItem] = createStore<Record<string, unknown>>({});

    const rawItems = node.props?.item;
    if (hasToken(rawItems, '$query', 'object')) {
      const descriptor = resolveQueryProp(rawItems);
      {
        createEffect(() => {
          // Read inside the effect — reactive, so a mount before the backend
          // connects self-heals when the bindings land (see createQuerySignal).
          if (!stores.$getEntity) {
            setHasItem(false);
            return;
          }
          let p: unknown = null;
          if (descriptor.dataset) {
            const parts = descriptor.dataset.split('.');
            let target: unknown = stores;
            for (const part of parts) target = (target as Record<string, unknown>)?.[part];
            p = typeof target === 'function' ? (target as () => unknown)() : target;
            // See the $each dataset resolution above — a store may hand back a DatasetRef.
            if (p && typeof p === 'object' && 'handle' in p) p = p.handle;
          } else {
            const currentDataset = stores.$currentDataset;
            p = typeof currentDataset === 'function' ? currentDataset() : null;
          }
          if (!p) {
            setHasItem(false);
            return;
          }

          // Same as `createQuerySignal`: read inside the effect so an expression re-runs the query,
          // and treat a name that has not resolved yet as a frame to wait through.
          const entities = resolveEntityNames(descriptor.entity, stores, effectiveContext);
          if (!entities) {
            setHasItem(false);
            return;
          }

          // A query that waits, as in `createQuerySignal`: asked while its operands have no value, the
          // pruned `where` would match every record and the first of them would be drawn.
          if (descriptor.when !== undefined && !deepResolveTokens(descriptor.when, stores, effectiveContext)) {
            setHasItem(false);
            return;
          }

          const resolvedParams = deepResolveTokens(descriptor.params, stores, effectiveContext) as Record<
            string,
            unknown
          >;
          if (resolvedParams.where && typeof resolvedParams.where === 'object') {
            const prunedWhere = pruneUnresolvedWhere(resolvedParams.where as Record<string, unknown>);
            if (prunedWhere === undefined) delete resolvedParams.where;
            else resolvedParams.where = prunedWhere;
          }
          if (resolvedParams.scope !== undefined && !scopeIsAnchored(resolvedParams.scope)) delete resolvedParams.scope;
          // Same rule one node type along — see `unresolvedBound`.
          if (unresolvedBound(descriptor.params, resolvedParams)) {
            setHasItem(false);
            return;
          }
          const resolvedInclude =
            descriptor.include !== undefined
              ? (deepResolveTokens(descriptor.include, stores, effectiveContext) as Record<
                  string,
                  boolean | Record<string, unknown>
                >)
              : undefined;
          const rawOptions: Record<string, unknown> = {
            ...resolvedParams,
            ...(resolvedInclude !== undefined && { include: resolvedInclude }),
          };
          // Routed exactly as the list path is, by the same runner. Handing options straight to the
          // backend would skip capability planning entirely — no fail-loud on a genuine gap, no
          // `degraded` warning, and on a non-AD4M backend it would pass a dialect the adapter never
          // agreed to read. Over several entities it is the first row of the combined, ordered list.
          const started = runQuery({
            ...entities,
            dataset: p,
            options: rawOptions,
            subscribe: resolveSubscribe(descriptor.subscribe, stores, context),
            stores,
            onRows: (rows) => {
              if (rows.length === 0) {
                setHasItem(false);
              } else {
                // Rows arrive with `id` already copied off the prototype, so the store proxy has a
                // stable id for $profile.id action args.
                // Copied first, as everywhere a store is reconciled — see `copyPlain`.
                setItem(reconcile(copyPlain(rows[0]), { merge: true }));
                setHasItem(true);
              }
            },
            onError: (entity, err) => {
              setHasItem(false);
              reportQueryError(stores, entity, err);
            },
          });
          if (started !== 'started') setHasItem(false);
        });
      }
    } else if (rawItems && typeof rawItems === 'object' && !Array.isArray(rawItems) && '$' in rawItems) {
      /*
        One value the page already has, under a name: `find(…)` of a store's list, say. The same
        shape a query's row takes, so its children read it the same way and keep their state while
        it changes; nothing is drawn while it answers nothing, as nothing is while a query finds none.
      */
      const resolved = resolveProp(rawItems, stores, effectiveContext, solidReactivity.memo);
      createEffect(() => {
        const value = readResolved(resolved);
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          /*
            Copied first. `reconcile` writes into the objects the store already holds, and the store
            took the first value's nested objects as they were: moving from one value to the next
            wrote the second into the first's own lists. The Library's featured composition did
            that to the composition it opened on, so the grid below showed the featured one twice.
          */
          setItem(reconcile(copyPlain(value as Record<string, unknown>), { merge: true }));
          setHasItem(true);
        } else {
          setHasItem(false);
        }
      });
    }

    const childContext = { ...effectiveContext, [asKey]: item };
    return (
      <Show when={hasItem()}>
        <For each={node.children as SchemaNode[]}>{(child) => renderNode(child, childContext)}</For>
      </Show>
    );
  }

  // $agent: demand-fetch and inject an AgentProfileSummary into child context.
  // Usage: { type: '$agent', props: { did: '$item.author', as: 'agent' }, children: [...] }
  if (node.type === '$agent') {
    const asKey = scopeName(node.props?.as, 'agent');
    const [hasAgent, setHasAgent] = createSignal(false);
    const [agentStore, setAgentStore] = createStore<Record<string, unknown>>({});

    createEffect(() => {
      const rawDid = node.props?.did;
      // resolveProp handles both '$post.author' strings and token objects like { $local: 'selectedPin.id' }
      const resolved = rawDid ? resolveProp(rawDid, stores, effectiveContext) : undefined;
      const did = typeof resolved === 'string' ? resolved : '';
      const identities = stores.$identities;
      if (!did || !identities) {
        setHasAgent(false);
        return;
      }

      // `get` reads reactively, so this effect re-runs once a `fetch` lands and the profile appears.
      const cached = identities.get(did);
      if (cached) {
        // Copied first: reconciled as it is, moving to another person wrote them into the first
        // person's cached profile. See `copyPlain`.
        setAgentStore(reconcile(copyPlain(cached), { merge: true }));
        setHasAgent(true);
      } else {
        // Nobody is drawn until this person's own profile arrives: the one held is somebody else's.
        setHasAgent(false);
        identities.fetch(did);
      }
    });

    const childContext = { ...effectiveContext, [asKey]: agentStore };
    return (
      <Show when={hasAgent()}>
        <For each={node.children as SchemaNode[]}>{(child) => renderNode(child, childContext)}</For>
      </Show>
    );
  }

  // Resolve component: registry entry > native HTML/custom element > error
  // Convention: PascalCase = registry component, hyphenated = web component, lowercase = HTML element
  const component = createMemo(() => {
    const t = node.type ?? '';
    // $-prefixed types ($routes, $if, $each) are handled by early returns above.
    // During reactive updates (node.type changed via store mutation), guard here
    // so Dynamic never receives an invalid tag name like "$routes".
    if (t.startsWith('$')) return undefined;
    if (registry[t]) return registry[t];
    // A native element only from the allowlist — see `templateElements.ts` in `@we/schema-shared`.
    if (isNativeType(t)) return isTemplateElement(t) ? t : undefined;
    return t.includes('-') ? t : undefined;
  });
  /*
    A native element outside the allowlist is absent, not reported on the page: it is either a
    template trying to run something (`script`, an `iframe` with `srcdoc`) or one that would load a
    document of its own, and the dashed "unknown component" box below would be the wrong answer to
    both — that box is for a module that is not installed.
  */
  if (isNativeType(node.type ?? '') && !registry[node.type ?? ''] && !isTemplateElement(node.type ?? '')) {
    warnRefusedOnce(`<${node.type}>`, 'an element a template may not mount');
    return null;
  }
  // An unrecognised type used to throw, which took down **the whole render** rather than one node —
  // so a template referencing a component from a module that isn't enabled produced a blank page.
  // Fail the way the rest of the system does: loud, but scoped.
  //
  // Dev-time loudness is not lost: `we-validate-schemas` catches unknown types before runtime, which
  // is the right place for a typo. What changes is only the runtime, where one bad node should cost
  // that node and nothing more.
  // Decided once: a mounted node keeps its type (see `renderChildren`).
  if (!untrack(component)) {
    const message = `Unknown component "${node.type}"`;
    console.error(`${message}. It may belong to a feature module that is not enabled, or the type may be misspelt.`);
    return <MissingMarker type={node.type ?? ''} reason="unknown-component" message={message} />;
  }

  // Prepare the slot elements in a reactive store
  const [slotElements, setSlotElements] = createStore<Record<string, JSX.Element>>(
    Object.fromEntries(Object.entries(node.slots ?? {}).map(([key, slot]) => [key, renderNode(slot)])),
  );

  // Watch for added or removed slots via their keys and update the store (otherwise Solid won't track them)
  let previousSlotKeys = Object.keys(node.slots ?? {});
  createEffect(() => {
    if (node.slots) {
      // Track changes to slot keys
      const newSlotKeys = Object.keys(node.slots);

      // Update changed slots in a single batch
      batch(() => {
        setSlotElements(
          produce((draft) => {
            // Remove slots that no longer exist
            for (const oldKey of previousSlotKeys) {
              if (!newSlotKeys.includes(oldKey)) delete draft[oldKey];
            }
            // Add new slots
            for (const newKey of newSlotKeys) {
              if (!previousSlotKeys.includes(newKey)) draft[newKey] = renderNode((node.slots ?? {})[newKey]);
            }
          }),
        );
      });

      // Store the new slot keys for the next comparison
      previousSlotKeys = newSlotKeys;
    }
  });

  /*
    The props this node's type declares as holding a node (`NODE_PROPS`: a FlipCard's faces, a
    graph's empty-state action), each drawn as a node here and handed over drawn, as a slot is.
    Never resolved as a value: every walk counts what is in them as a child, so they are drawn where
    the walks put them — in this node's scope, with ids an editor can address.

    A memo per prop, keyed on the value it holds, so a change inside the node it holds updates that
    node in place, and only a different node in the prop draws afresh.
  */
  const nodePropNames = nodePropsOf(node.type);
  const nodePropElements: Record<string, JSX.Element> = {};
  for (const name of nodePropNames) {
    const held = createMemo(() => (node.props as Record<string, unknown> | undefined)?.[name]);
    const drawn = createMemo(() => {
      const value = held();
      if (isSchemaChild(value)) return untrack(() => renderNode(value));
      return typeof value === 'string' ? value : undefined;
    });
    Object.defineProperty(nodePropElements, name, { get: drawn, enumerable: true });
  }
  const isNodeProp = (key: string) => nodePropNames.includes(key);

  // --- Per-prop resolution (fine-grained reactivity) ---
  // Create per-prop memos — each prop resolves independently,
  // isolating its reactive dependencies. Static props still read from
  // the store reactively so that updateSchema mutations are tracked.
  //
  // MEASURED DEAD END — one memo per prop looks wasteful for a node whose props are all static
  // literals, and consolidating them into a single shared memo per node is the obvious fix. It was
  // tried and measured **slower**: roughly +6% headless, and worse in the browser. The per-read
  // indirection and the object allocation it introduced outweighed every memo it removed. Do not
  // retry without a materially different approach — resolving static props at template-install time
  // (a schema pre-compilation step) is the direction that has not been tried.
  // See docs/architecture/performance.md for how these costs were measured.
  // resolveProp is called INSIDE the memo so that an expression's reads
  // are tracked as the memo's signal dependencies.
  const propMemos: Record<string, () => unknown> = {};
  for (const [key, rawValue] of Object.entries(node.props ?? {})) {
    if (isNodeProp(key)) continue;
    if (isStaticValue(rawValue)) {
      // Read from the store node so Solid tracks changes from updateSchema.
      // If the value transitions from static to token (e.g. via AI patching),
      // resolve it through the full prop pipeline instead of returning the raw token.
      const k = key;
      propMemos[key] = createMemo(() => {
        const current = (node.props as Record<string, unknown>)?.[k];
        if (!isStaticValue(current)) {
          return deepUnwrap(resolveProp(current, stores, effectiveContext, solidReactivity.memo));
        }
        return current;
      });
    } else if (hasToken(rawValue, '$query', 'object')) {
      // $query: set up reactive subscription via createSignal + createEffect
      // instead of createMemo — subscriptions are side effects, not derivations.
      const descriptor = resolveQueryProp(rawValue);
      propMemos[key] = createQuerySignal(descriptor, stores, effectiveContext);
    } else if (isEventProp(key) && Array.isArray(rawValue)) {
      // Event handler arrays: resolve each item lazily at call time so that
      // `$if` conditions and expressions reading `event` resolve against the
      // actual event rather than the render-time context.
      const items = rawValue as unknown[];
      propMemos[key] =
        () =>
        (...args: unknown[]) => {
          const callContext = args.length > 0 ? { ...effectiveContext, event: args[0] } : effectiveContext;
          for (const item of items) {
            /*
              `noMemo`, not `createMemo`: this runs inside the event handler, where there is no
              reactive owner, so a memo here is a computation created outside a root — Solid warns
              and it is never disposed. A handler array is evaluated once per click against the
              event that just happened; there is nothing for a memo to hold on to.
            */
            let fn = resolveProp(item, stores, callContext, noMemo);
            if (typeof fn === 'function' && REACTIVE_ACCESSOR in (fn as object)) fn = (fn as () => unknown)();
            if (typeof fn === 'function') (fn as (...a: unknown[]) => unknown)(...args);
          }
        };
    } else {
      propMemos[key] = createMemo(() => {
        const resolved = resolveProp(rawValue, stores, effectiveContext, solidReactivity.memo);
        return deepUnwrap(resolved);
      });
    }
  }

  /*
    A relative `href` is resolved by the renderer's own rule (`resolveHref`), from the route this node
    is in (`$nav`) or from the template's root for `~/`, so a link a template draws goes where a press
    on it would. Left alone, the browser resolved it against the address bar, a rule no other path in
    a template follows. The address comes from the navigation contract, never from one host's router,
    so any host providing the profile draws the same links — and the memo reads it, so the link
    follows the address.
  */
  const hrefMemo = propMemos.href;
  if (hrefMemo) {
    const navigation = (stores as Record<string, unknown>).navigation as Record<string, unknown> | undefined;
    const depth = (effectiveContext.$nav as { baseDepth?: unknown } | undefined)?.baseDepth;
    const read = (value: unknown) => (typeof value === 'function' ? (value as () => unknown)() : value);
    const strings = (value: unknown) =>
      Array.isArray(value) ? value.filter((s): s is string => typeof s === 'string') : [];
    propMemos.href = createMemo(() => {
      const value = hrefMemo();
      if (typeof value !== 'string' || !isRelativePath(value) || !navigation) return value;
      const currentPath = read(navigation.currentPath);
      if (typeof currentPath !== 'string') return value;
      // Before the host's router has spoken, the host's own address — a binding, not a store read.
      const hostAddress = currentPath
        ? undefined
        : (stores.$routeParams as RouteParamsBinding | undefined)?.address?.();
      return resolveHref(value, {
        currentPath,
        segments: strings(read(navigation.segments)),
        templateSegments: strings(read(navigation.templateSegments)),
        ...(typeof depth === 'number' && { depth }),
        ...(hostAddress && { hostAddress }),
      });
    });
  }

  /**
   * Which of a parent web component's named slots this node goes into.
   *
   * Applied to the **wrapper** below rather than to the element itself, and that is the only
   * placement that can work. Every node is wrapped in a `display: contents` div, so the wrapper —
   * not the component — is the direct child a shadow host sees, and slot assignment considers
   * direct children only. `display: contents` does not change that: slotting is a DOM-tree
   * question, not a layout one.
   *
   * On the inner element the attribute was inert. It matched nothing, the wrapper fell into the
   * default slot regardless, and a node aimed at a named slot rendered as ordinary content beside
   * the trigger while the slot it named stayed empty. `we-tabs` hit this and worked around it from
   * the other side, by finding its tabs with `querySelectorAll` at any depth.
   */
  const slotProp = node.slot ? { slot: node.slot } : {};
  // Compute wrapper div styles. `theme` always uses display:contents so it doesn't affect layout
  // but still scopes CSS custom properties. `styles` is the raw-CSS escape hatch — when present
  // the wrapper participates in layout (no display:contents) so transforms, filters, etc. work.
  const wrapperStyle = createMemo(() => {
    // The theme's variables are *applied* to this element below rather than spread in here — see
    // the effect under `wrapperRef`. Only layout belongs in the style object.
    const ns = node.styles;
    if (ns) return node.theme ? { display: 'contents' as const, ...ns } : ns;
    return { display: 'contents' as const };
  });
  const wrapperBoxless = createMemo(() => boxless(wrapperStyle()));
  const themed = themeAccessor(node.theme, stores, effectiveContext);
  const themeAttr = createMemo(() => themed()?.themeName);
  const isWebComponent = node.type?.includes('-') ?? false;

  // Register this wrapper div in the visual editor node registry.
  // The ref is set synchronously during JSX evaluation, before effects run.
  let wrapperRef: HTMLDivElement | undefined;
  createEffect(() => {
    if (visualEditor.enabled && node.id && wrapperRef) {
      return visualEditor.registerNode(node.id, wrapperRef);
    }
  });

  /*
    Gesture credit: every handler this node hands a component runs as this node.

    A template's write runs only when somebody asked, and "asked" usually means a press still being
    dispatched. Some components answer a press later — after encoding a crop, after a lookup — and by
    then it has finished. A press that passed through this node's wrapper credits it, and a handler
    called afterwards may spend that credit once (see `gesture.ts` in `@we/schema-shared`).

    Done here, around every handler, because this is the one place every handler is built. The
    alternative is each component carrying the press across its own awaits — a convention no foreign
    element bundled from a library could follow.
  */
  const gestureOwner = newGestureOwner();
  if (Object.keys(node.props ?? {}).some(isEventProp)) {
    createEffect(() => {
      if (wrapperRef) registerGestureOwner(wrapperRef, gestureOwner);
    });
  }
  const asThisNode = (handler: unknown): unknown =>
    typeof handler === 'function'
      ? (...args: unknown[]) => runAsOwner(gestureOwner, () => (handler as (...a: unknown[]) => unknown)(...args))
      : handler;

  /*
    A themed node is *applied*, not declared — the same distinction the document root, the scoped
    template wrapper, the theme editor's preview and its role swatches all needed.

    Spreading a theme's parameters into a style object writes its inputs and its role defaults and
    stops there. Everything measured — the per-hue chroma ceilings, a fill moved until a label fits,
    the label chosen against where it landed, the corrected foregrounds, the direction a hover
    travels — happens at apply time and needs a real element to measure against.

    Left out, those variables do not go missing: custom properties inherit, so a themed node rendered
    through the *ambient* theme's measurements. A green theme inside a violet app was drawn with a
    violet's chroma ceilings.
  */
  if (node.theme) {
    createEffect(() => {
      const theme = themed();
      if (wrapperRef) applyNodeTheme(wrapperRef, theme);
    });
  }

  // Arriving on the reading line and leaving it — see `readingLine.ts`. The handlers are this node's
  // own, resolved as its other events are, and called with an event naming which it was.
  if (watchesReadingLine(node.props)) {
    createEffect(() => {
      const target = wrapperRef?.firstElementChild ?? wrapperRef;
      if (!target) return;
      onCleanup(
        watchReadingLine(target, (inView) => {
          const handler = propMemos[inView ? 'onInView' : 'onOutOfView']?.();
          const run = asThisNode(Array.isArray(handler) ? composeHandlers(handler) : handler);
          if (typeof run === 'function')
            untrack(() => (run as (event: Event) => unknown)(new CustomEvent(inView ? 'inview' : 'outofview')));
        }),
      );
    });
  }

  /**
   * Build this node's children ONCE and reuse the result.
   *
   * Both render paths below put children in `<Dynamic>`'s children position, next to
   * `component={component()}` and a `{...reactiveAttrs()}` / `{...eventAttrs()}` spread. Solid's
   * compiler turns a dynamic children expression into a getter, so whenever that spread recomputes
   * — i.e. whenever *any* prop on this node is reactive and changes — `<Dynamic>` re-renders and
   * re-invokes the getter, reconstructing the entire subtree beneath it.
   *
   * That is not just wasted DOM work: rebuilding the subtree re-runs `createQuerySignal` for every
   * `$query` inside it, so each rebuild issues a *duplicate backend query*. Measured case:
   * `gridWrapper`'s `<Grid>` has a reactive `columns` prop (`$if` on `displayMode`), so every card
   * list built its children twice and fired two identical queries.
   *
   * A memo fixes it without costing reactivity: an unrelated prop change now reuses the cached
   * subtree, while the list itself stays live inside `<For>` — see `renderChildren`, which takes an
   * accessor precisely so this memo does not depend on the list's contents.
   *
   * **`hasChildren` is a boolean, and that is the point.** The memo has to know whether there are
   * children at all, because a node with none must pass `undefined` on rather than an empty list: a
   * component asking `props.children ? … : …` would otherwise see a truthy `<For>` and take the
   * wrong branch. Asking it as a boolean means a *changed* list answers the same and stops there,
   * where reading `node.children` here would invalidate this memo on every change and rebuild the
   * whole subtree — which is the fault `renderChildren` describes.
   *
   * Declared after the `$if`/`$each`/`$routes` early returns above, and after the memo-creating prop
   * setup — `createMemo` runs eagerly, so declaring it earlier would build children for nodes that
   * never render them.
   */
  const hasChildren = createMemo(() => !!node.children);
  const childrenEl = createMemo(() => (hasChildren() ? renderChildren(() => node.children) : undefined));

  // Render: web components use per-prop property effects, Solid/HTML use reactive spread
  if (isWebComponent) {
    // All props delivered via per-prop effects (DOM property assignment).
    // Event handlers stay in the JSX spread so Solid's event delegation works correctly.
    let hostRef: (HTMLElement & Record<string, unknown>) | undefined;

    for (const [key, memo] of Object.entries(propMemos)) {
      if (isEventProp(key)) continue;
      createEffect(() => {
        if (hostRef) assignToHost(hostRef, key, permitted(key, memo(), false));
      });
    }

    // Track dynamically added props for web components, and reset them when removed.
    // prevDynamicKeys persists across effect runs to detect keys that have been deleted.
    const prevDynamicKeys = new Set<string>();
    createEffect(() => {
      const currentProps = node.props as Record<string, unknown> | undefined;
      if (!hostRef) return;
      const currentDynamicKeys = new Set<string>();
      if (currentProps) {
        for (const key of Object.keys(currentProps)) {
          if (!(key in propMemos) && !isEventProp(key) && !isNodeProp(key)) {
            const resolved = resolveProp(currentProps[key], stores, effectiveContext, solidReactivity.memo);
            assignToHost(hostRef, key, permitted(key, deepUnwrap(resolved), false));
            currentDynamicKeys.add(key);
          }
        }
      }
      for (const key of prevDynamicKeys) {
        if (!currentDynamicKeys.has(key)) assignToHost(hostRef, key, undefined);
      }
      prevDynamicKeys.clear();
      for (const key of currentDynamicKeys) prevDynamicKeys.add(key);
    });

    const eventAttrs = createMemo(() => {
      const attrs: Record<string, unknown> = {};
      for (const [key, memo] of Object.entries(propMemos)) {
        if (isEventProp(key)) {
          if ((READING_LINE_EVENTS as readonly string[]).includes(key)) continue;
          const val = memo();
          attrs[key] = asThisNode(Array.isArray(val) ? composeHandlers(val) : val);
        }
      }
      return attrs;
    });

    const wcElement = (
      <Dynamic ref={hostRef} component={component()} {...eventAttrs()} {...slotElements} {...nodePropElements}>
        {childrenEl()}
      </Dynamic>
    );

    /*
      Every wrapper carries its node's id, and its `key` where it has one, edited or not: the visual
      editor finds nodes by the id, and so does anything that has to show somebody a part of the
      page without the part's help — the assistant's spotlight (`point_at`).
    */
    return (
      <div
        ref={wrapperRef}
        style={wrapperStyle()}
        {...slotProp}
        data-we-boxless={wrapperBoxless()}
        data-we-theme={themeAttr()}
        data-we-node-id={node.id || undefined}
        data-we-key={node.key || undefined}
      >
        {wcElement}
      </div>
    );
  }

  // Solid components / HTML elements: all props via reactive spread (standard Solid pattern)
  const native = isNativeType(node.type ?? '');
  const reactiveAttrs = createMemo(() => {
    const attrs: Record<string, unknown> = {};
    for (const [key, memo] of Object.entries(propMemos)) {
      if ((READING_LINE_EVENTS as readonly string[]).includes(key)) continue;
      const val = memo();
      if (isEventProp(key)) attrs[key] = asThisNode(Array.isArray(val) ? composeHandlers(val) : val);
      else attrs[key] = permitted(key, val, native);
    }
    // Pick up props added dynamically via updateSchema that had no memo at mount time
    const currentProps = node.props as Record<string, unknown> | undefined;
    if (currentProps) {
      for (const key of Object.keys(currentProps)) {
        if (!(key in propMemos) && !isNodeProp(key)) {
          const resolved = deepUnwrap(resolveProp(currentProps[key], stores, effectiveContext, solidReactivity.memo));
          attrs[key] = isEventProp(key) ? asThisNode(resolved) : permitted(key, resolved, native);
        }
      }
    }
    if (native) attrs['data-we-boxless'] = boxless(attrs.style);
    /*
      A template's native form never submits. Submitting sends every field to a URL — the page's own,
      when the form names none — and that is a way out for whatever the template drew into a field,
      past every check on what it may name. Its own onSubmit still runs: pressing Enter in a field is
      a press like any other.
    */
    if (node.type === 'form') {
      const own = attrs.onSubmit;
      attrs.onSubmit = (event: Event) => {
        event.preventDefault();
        return typeof own === 'function' ? (own as (e: Event) => unknown)(event) : undefined;
      };
    }
    return attrs;
  });

  const solidElement = (
    <Dynamic component={component()} {...reactiveAttrs()} {...slotElements} {...nodePropElements}>
      {childrenEl()}
    </Dynamic>
  );

  return (
    <div
      ref={wrapperRef}
      style={wrapperStyle()}
      {...slotProp}
      data-we-boxless={wrapperBoxless()}
      data-we-theme={themeAttr()}
      data-we-node-id={node.id || undefined}
      data-we-key={node.key || undefined}
    >
      {solidElement}
    </div>
  );
}

/**
 * The datasets a query names when it names several: a list of the host's dataset refs (`{ id, handle }`)
 * or of bare handles, each with the id its rows are tagged with (`$dataset`). `null` for one dataset.
 */
function datasetsOf(value: unknown): { id: string; handle: unknown }[] | null {
  if (!Array.isArray(value)) return null;
  return (value as unknown[]).flatMap((entry, index) => {
    if (!entry) return [];
    if (typeof entry === 'object' && 'handle' in entry) {
      const ref = entry as { id?: unknown; handle: unknown };
      return ref.handle ? [{ id: typeof ref.id === 'string' ? ref.id : String(index), handle: ref.handle }] : [];
    }
    return [{ id: String(index), handle: entry }];
  });
}
