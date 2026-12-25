/* eslint-disable @typescript-eslint/no-explicit-any */
import { render } from '@solidjs/testing-library';
import { type RendererStores } from '@we/backend-shared';
import {
  type AdapterCapabilities,
  createLiveView,
  irToFlatQuery,
  planQuery,
  type QueryAdapter,
  type QueryIR,
} from '@we/query';
import type { SchemaNode } from '@we/schema-shared';
import { createRoot, createSignal } from 'solid-js';
import { render as webRender } from 'solid-js/web';
import { describe, expect, it, vi } from 'vitest';

import { RenderSchema } from '../src/SchemaRenderer';
import type { ComponentRegistry } from '../src/types';

/**
 * A backend that can do everything, so a test can be about the token rather than about capabilities.
 *
 * Every query the renderer issues is compiled to the IR and lowered by the host's own adapter — there
 * is no path around it — so a store bag without one is not a host with fewer features, it is a host
 * whose queries all refuse. That is what {@link asStores} supplies below, and what these tests would
 * otherwise all be asserting instead of what they are about.
 */
const passthroughAdapter: QueryAdapter = (() => {
  const capabilities: AdapterCapabilities = {
    operators: ['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'in', 'nin', 'contains', 'startsWith', 'endsWith', 'exists'],
    booleanCombinators: true,
    relationFilters: true,
    scope: true,
    include: { supported: true },
    aggregate: ['count'],
    sort: { multiKey: true, byRelationPath: true, byAggregate: true },
    pagination: ['offset'],
    live: 'push',
  };
  return {
    capabilities,
    plan: (ir: QueryIR) => planQuery(ir, capabilities),
    lower: (ir: QueryIR) => {
      const { scope, ...rest } = ir;
      const { entity: _entity, ...opts } = irToFlatQuery(rest as QueryIR);
      void _entity;
      return scope ? { ...opts, scope } : opts;
    },
  };
})();

/**
 * Mocks are deliberately loose (vitest stubs don't structurally match `EntityClass`). The
 * `RendererStores` contract exists to type-check real hosts at the boundary, not test doubles.
 *
 * A bag that names its own `$queryAdapter` keeps it — including as `undefined`, for a test about a
 * host that supplies none.
 *
 * Copied by *descriptor* rather than spread. A bag may declare a binding as a getter so the renderer
 * re-reads it reactively — `get $getEntity()` is how the "backend connects after mount" case is
 * written — and a spread would call that getter once and freeze whatever it answered at copy time.
 */
const asStores = (s: object): RendererStores => {
  const bag = Object.defineProperties({}, Object.getOwnPropertyDescriptors(s)) as Record<string, unknown>;
  if (!('$queryAdapter' in bag)) bag.$queryAdapter = passthroughAdapter;
  return bag as unknown as RendererStores;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Minimal component that renders the resolved `data` prop as JSON text */
const DataDisplay = (props: any) => {
  const value = () => (typeof props.data === 'function' ? props.data() : props.data);
  return <span data-testid="data">{JSON.stringify(value())}</span>;
};

const registry: ComponentRegistry = { DataDisplay };

/** Flush pending micro-tasks (Promise.resolve / queueMicrotask) */
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

// ---------------------------------------------------------------------------
// Mock builder factory
// ---------------------------------------------------------------------------

interface MockBuilder {
  first: Promise<unknown>;
  subscribe: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
  /** Simulate the backend pushing new results to the subscriber */
  push: (results: unknown[]) => void;
}

/** A live query that opens on an empty page; `push` is a change after that. */
function createMockBuilder(): MockBuilder {
  type Snap = { status: 'ready'; data: { results: unknown[] }; initial: boolean };
  const listeners = new Set<(snapshot: Snap) => void>();
  let current: Snap = { status: 'ready', data: { results: [] }, initial: true };
  const builder: MockBuilder = {
    first: Promise.resolve({ results: [] }),
    subscribe: vi.fn((fn: (snapshot: Snap) => void) => {
      listeners.add(fn);
      fn(current);
      return () => void listeners.delete(fn);
    }),
    dispose: vi.fn(),
    push(results: unknown[]) {
      current = { status: 'ready', data: { results }, initial: false };
      for (const fn of [...listeners]) fn(current);
    },
  };
  return builder;
}

/** A live query that stays loading until `push` is first called; that first push is the opening result. */
function createLateBuilder() {
  type Snap = { status: 'ready'; data: { results: unknown[] }; initial: boolean };
  const listeners = new Set<(snapshot: Snap) => void>();
  let current: Snap | null = null;
  let open!: (page: { results: unknown[] }) => void;
  const first = new Promise<{ results: unknown[] }>((resolve) => (open = resolve));
  return {
    first,
    subscribe: vi.fn((fn: (snapshot: Snap) => void) => {
      listeners.add(fn);
      if (current) fn(current);
      return () => void listeners.delete(fn);
    }),
    dispose: vi.fn(),
    push(results: unknown[]) {
      const opening = current === null;
      current = { status: 'ready', data: { results }, initial: opening };
      if (opening) open(current.data);
      for (const fn of [...listeners]) fn(current);
    },
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('$query token', () => {
  // ---- A model the host has not read yet ----

  it('waits for a model that is still being read, then queries it, and reports one that never arrives', async () => {
    const builder = createMockBuilder();
    const MockEntity = { query: vi.fn(() => builder), findAll: vi.fn() };
    const [pending, setPending] = createSignal(true);
    const [known, setKnown] = createSignal(false);
    const onError = vi.fn();
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: (name: string) => {
        if (name === 'Sighting' && known()) return MockEntity;
        throw new Error(`no model ${name}`);
      },
      $modelsPending: () => pending(),
      $onError: onError,
    };
    const node = (entity: string): SchemaNode => ({
      type: 'DataDisplay',
      props: { data: { $query: { entity, subscribe: true } } },
    });

    render(() => (
      <>
        <RenderSchema node={node('Sighting')} stores={asStores(stores)} registry={registry} />
        <RenderSchema node={node('Typo')} stores={asStores(stores)} registry={registry} />
      </>
    ));
    await tick();
    // Nothing is said while the space's models are still being read.
    expect(onError).not.toHaveBeenCalled();
    expect(MockEntity.query).not.toHaveBeenCalled();

    // They have been: the one that arrived is queried, the one that did not is reported.
    setKnown(true);
    setPending(false);
    await tick();
    expect(MockEntity.query).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0][0]).toContain('"Typo"');
  });

  // ---- Basic subscription lifecycle ----

  it('subscribes and renders initial empty array', async () => {
    const builder = createMockBuilder();
    const MockEntity = { query: vi.fn(() => builder), findAll: vi.fn() };
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: () => MockEntity,
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: true } } },
    };

    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);

    await tick();

    // Should have called query with the dataset and subscribe
    expect(MockEntity.query).toHaveBeenCalledOnce();
    expect(builder.subscribe).toHaveBeenCalledOnce();

    // Initially empty
    const el = container.querySelector('[data-testid="data"]');
    expect(el?.textContent).toBe('[]');
  });

  it("draws a view's rows when it answers after failing to open", async () => {
    // A backend's pooled view: its question failed to open, and is opened again until it answers.
    const view = createLiveView<{ results: unknown[] }>(() => undefined);
    const MockEntity = { query: vi.fn(() => view.live), findAll: vi.fn() };
    const onError = vi.fn();
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: () => MockEntity,
      $onError: onError,
    };
    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: true } } },
    };
    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    view.fail(new Error('the dataset is still loading'));
    await tick();
    expect(onError).toHaveBeenCalledOnce();

    view.offer({ results: [{ id: 'p1', title: 'Back' }] });
    await tick();
    expect(container.querySelector('[data-testid="data"]')?.textContent).toBe('[{"id":"p1","title":"Back"}]');
  });

  it('updates when subscription pushes new results', async () => {
    const builder = createMockBuilder();
    const MockEntity = { query: vi.fn(() => builder), findAll: vi.fn() };
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: () => MockEntity,
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: true } } },
    };

    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    // Push data from "backend"
    builder.push([
      { id: 1, title: 'Hello' },
      { id: 2, title: 'World' },
    ]);
    await tick();

    const el = container.querySelector('[data-testid="data"]');
    expect(JSON.parse(el?.textContent ?? '[]')).toEqual([
      { id: 1, title: 'Hello' },
      { id: 2, title: 'World' },
    ]);
  });

  it('disposes builder on cleanup', async () => {
    const builder = createMockBuilder();
    const MockEntity = { query: vi.fn(() => builder), findAll: vi.fn() };
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: () => MockEntity,
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: true } } },
    };

    const container = document.createElement('div');
    const dispose = webRender(
      () => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />,
      container,
    );
    await tick();

    expect(builder.subscribe).toHaveBeenCalledOnce();
    expect(builder.dispose).not.toHaveBeenCalled();

    // Trigger cleanup. Released a microtask later, so a node re-running the same question keeps it.
    dispose();
    await tick();
    expect(builder.dispose).toHaveBeenCalledOnce();
  });

  // ---- Dataset reactivity ----

  it('re-subscribes when dataset changes', async () => {
    const builder1 = createMockBuilder();
    const builder2 = createMockBuilder();
    let callCount = 0;
    const MockEntity = {
      query: vi.fn(() => (callCount++ === 0 ? builder1 : builder2)),
      findAll: vi.fn(),
    };

    const [dataset, setDataset] = createSignal<unknown>({ uuid: 'dataset-1' });
    const stores = {
      $currentDataset: dataset,
      $getEntity: () => MockEntity,
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: true } } },
    };

    let dispose: () => void;
    createRoot((d) => {
      dispose = d;
      const container = document.createElement('div');
      webRender(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />, container);
    });
    await tick();

    expect(builder1.subscribe).toHaveBeenCalledOnce();

    // Switch dataset — should dispose old builder and subscribe new one
    setDataset({ uuid: 'dataset-2' });
    await tick();

    expect(builder1.dispose).toHaveBeenCalledOnce();
    expect(builder2.subscribe).toHaveBeenCalledOnce();

    dispose!();
  });

  it('returns empty array when dataset is null', async () => {
    const MockEntity = { query: vi.fn(), findAll: vi.fn() };
    const stores = {
      $currentDataset: () => null,
      $getEntity: () => MockEntity,
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: true } } },
    };

    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    // Should NOT have called query — no dataset
    expect(MockEntity.query).not.toHaveBeenCalled();

    const el = container.querySelector('[data-testid="data"]');
    expect(el?.textContent).toBe('[]');
  });

  // ---- Non-subscribe (one-shot) mode ----

  it('uses findAll instead of subscribe when subscribe is false', async () => {
    const MockEntity = {
      query: vi.fn(),
      findAll: vi.fn(() => Promise.resolve([{ id: 1 }])),
    };
    const stores = {
      $currentDataset: () => ({ uuid: 'p1' }),
      $getEntity: () => MockEntity,
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: false } } },
    };

    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    expect(MockEntity.findAll).toHaveBeenCalledOnce();
    expect(MockEntity.query).not.toHaveBeenCalled();

    const el = container.querySelector('[data-testid="data"]');
    expect(JSON.parse(el?.textContent ?? '[]')).toEqual([{ id: 1 }]);
  });

  // ---- subscribe as an expression ----

  /**
   * A surface that follows its subject only while the subject is still changing.
   *
   * The case this exists for is a call's transcript: live it must follow every utterance, and once
   * the call is over the record is settled, so holding a subscription open over it costs the node a
   * re-query per change for an answer that cannot change. Reading a finished transcript is the
   * commonest thing anybody does to a long one.
   */
  // ---- a bound that has not resolved ----

  /**
   * The one place an unresolved operand must NOT widen.
   *
   * A pruned `where` and a dropped `scope` both answer a broader question than asked, which is the
   * right failure for a filter: more rows of the right kind, visibly broader. An absent `limit`
   * answers with unbounded work, invisibly — nothing on screen looks wrong and the backend is asked
   * for everything there is.
   *
   * This was not hypothetical. The transcript's own perf scenario forgot to seed the window's store
   * members, so its `limit` resolved to nothing, the query ran unbounded, and the rig reported the
   * windowed fix as having changed nothing at all.
   */
  it('does not ask at all while a limit has not resolved', async () => {
    const builder = createMockBuilder();
    const MockEntity = { query: vi.fn(() => builder), findAll: vi.fn(() => Promise.resolve([])) };
    const stores = {
      $currentDataset: () => ({ uuid: 'p1' }),
      $getEntity: () => MockEntity,
      windowStore: {},
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', limit: { $: 'windowStore.shown' } } } },
    };

    render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    expect(MockEntity.query).not.toHaveBeenCalled();
    expect(MockEntity.findAll).not.toHaveBeenCalled();
  });

  it('asks once the limit arrives, and asks for the bound', async () => {
    const builder = createMockBuilder();
    const MockEntity = { query: vi.fn(() => builder), findAll: vi.fn() };
    const [shown, setShown] = createSignal<number | undefined>(undefined);
    const stores = {
      $currentDataset: () => ({ uuid: 'p1' }),
      $getEntity: () => MockEntity,
      get windowStore() {
        return { shown: shown() };
      },
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', limit: { $: 'windowStore.shown' } } } },
    };

    render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    expect(MockEntity.query).not.toHaveBeenCalled();

    setShown(200);
    await tick();

    expect(MockEntity.query).toHaveBeenCalledOnce();
    // The bound actually reached the backend — a query asked without it is the whole failure.
    expect((MockEntity.query.mock.calls[0] as unknown[])[1]).toMatchObject({ limit: 200 });
  });

  /** A query with no bound written is unbounded on purpose, and stays that way. */
  it('leaves a query that never named a limit alone', async () => {
    const builder = createMockBuilder();
    const MockEntity = { query: vi.fn(() => builder), findAll: vi.fn() };
    const stores = { $currentDataset: () => ({ uuid: 'p1' }), $getEntity: () => MockEntity };

    const node: SchemaNode = { type: 'DataDisplay', props: { data: { $query: { entity: 'Post' } } } };

    render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    expect(MockEntity.query).toHaveBeenCalledOnce();
  });

  it('fetches once when subscribe resolves falsy', async () => {
    const MockEntity = { query: vi.fn(), findAll: vi.fn(() => Promise.resolve([{ id: 1 }])) };
    const stores = {
      $currentDataset: () => ({ uuid: 'p1' }),
      $getEntity: () => MockEntity,
      callStore: { live: false },
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: { $: 'callStore.live' } } } },
    };

    render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    expect(MockEntity.findAll).toHaveBeenCalledOnce();
    expect(MockEntity.query).not.toHaveBeenCalled();
  });

  it('subscribes when subscribe resolves truthy', async () => {
    const builder = createMockBuilder();
    const MockEntity = { query: vi.fn(() => builder), findAll: vi.fn() };
    const stores = {
      $currentDataset: () => ({ uuid: 'p1' }),
      $getEntity: () => MockEntity,
      callStore: { live: true },
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: { $: 'callStore.live' } } } },
    };

    render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    expect(MockEntity.query).toHaveBeenCalledOnce();
    expect(MockEntity.findAll).not.toHaveBeenCalled();
  });

  /**
   * The half that makes it worth having: a call ending must actually RELEASE the subscription, not
   * merely stop caring about it. A live-to-static flip that left the old one registered would keep
   * the node re-running the query for the whole time somebody reads the transcript afterwards —
   * which is the cost this is here to remove.
   */
  it('disposes the live subscription when subscribe turns falsy', async () => {
    const builder = createMockBuilder();
    const MockEntity = { query: vi.fn(() => builder), findAll: vi.fn(() => Promise.resolve([])) };
    const [live, setLive] = createSignal(true);
    const stores = {
      $currentDataset: () => ({ uuid: 'p1' }),
      $getEntity: () => MockEntity,
      get callStore() {
        return { live: live() };
      },
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: { $: 'callStore.live' } } } },
    };

    render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    expect(MockEntity.query).toHaveBeenCalledOnce();
    expect(builder.dispose).not.toHaveBeenCalled();

    setLive(false);
    await tick();

    expect(builder.dispose).toHaveBeenCalled();
    expect(MockEntity.findAll).toHaveBeenCalled();
  });

  // ---- AbortSignal threading + cleanup ----

  it('passes an AbortSignal to findAll and aborts it on unmount', async () => {
    let capturedSignal: AbortSignal | undefined;
    const MockEntity = {
      query: vi.fn(),
      findAll: vi.fn((_p: unknown, _q: unknown, opts: { signal?: AbortSignal } = {}) => {
        capturedSignal = opts.signal;
        return Promise.resolve([]);
      }),
    };
    const stores = {
      $currentDataset: () => ({ uuid: 'p1' }),
      $getEntity: () => MockEntity,
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: false } } },
    };

    const { unmount } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    expect(MockEntity.findAll).toHaveBeenCalledOnce();
    expect(capturedSignal).toBeInstanceOf(AbortSignal);
    expect(capturedSignal!.aborted).toBe(false);

    // Unmount should trigger onCleanup, which aborts the controller.
    unmount();
    expect(capturedSignal!.aborted).toBe(true);
  });

  it('aborts a stale findAll when the effect re-runs', async () => {
    const signals: AbortSignal[] = [];
    const MockEntity = {
      query: vi.fn(),
      findAll: vi.fn((_p: unknown, _q: unknown, opts: { signal?: AbortSignal } = {}) => {
        if (opts.signal) signals.push(opts.signal);
        return new Promise<unknown[]>(() => {
          // Never resolve — simulate slow query
        });
      }),
    };
    const [dataset, setDataset] = createSignal<{ uuid: string } | null>({ uuid: 'p1' });
    const stores = {
      $currentDataset: dataset,
      $getEntity: () => MockEntity,
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: false } } },
    };

    render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    expect(signals.length).toBe(1);
    expect(signals[0].aborted).toBe(false);

    // Trigger effect re-run by changing the reactive dataset dep.
    setDataset({ uuid: 'p2' });
    await tick();

    // Old run's controller aborted; new run got its own fresh signal.
    expect(signals[0].aborted).toBe(true);
    expect(signals.length).toBe(2);
    expect(signals[1].aborted).toBe(false);
  });

  it('swallows AbortError from findAll without surfacing it', async () => {
    const MockEntity = {
      query: vi.fn(),
      findAll: vi.fn(() => Promise.reject(new DOMException('Aborted', 'AbortError'))),
    };
    const stores = {
      $currentDataset: () => ({ uuid: 'p1' }),
      $getEntity: () => MockEntity,
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: false } } },
    };

    // If the catch arm doesn't swallow AbortError, the unhandled rejection
    // would surface as a test failure.
    render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    expect(MockEntity.findAll).toHaveBeenCalledOnce();
  });

  // ---- Query params forwarding ----

  it('forwards where/order/limit params to query builder', async () => {
    const builder = createMockBuilder();
    const MockEntity = { query: vi.fn(() => builder), findAll: vi.fn() };
    const stores = {
      $currentDataset: () => ({ uuid: 'p1' }),
      $getEntity: () => MockEntity,
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: {
        data: {
          $query: {
            entity: 'Post',
            where: { status: 'published' },
            order: { createdAt: 'desc' },
            limit: 10,
            subscribe: true,
          },
        },
      },
    };

    render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    expect(MockEntity.query).toHaveBeenCalledWith(
      { uuid: 'p1' },
      { where: { status: 'published' }, order: { createdAt: 'desc' }, limit: 10 },
    );
  });

  it('drops an OR branch whose operand has no value before the query is compiled, so it widens nothing', async () => {
    // The compiler reads an empty branch as one every record satisfies. An absent value must never
    // reach it as that: the branches that did resolve are still the question.
    const builder = createMockBuilder();
    const MockEntity = { query: vi.fn(() => builder), findAll: vi.fn() };
    const stores = {
      $currentDataset: () => ({ uuid: 'p1' }),
      $getEntity: () => MockEntity,
      navigation: { params: {} },
    };
    const absent = { $: 'navigation.params.owner' };
    const query = (where: Record<string, unknown>) =>
      ({ type: 'DataDisplay', props: { data: { $query: { entity: 'Post', where } } } }) as SchemaNode;

    for (const where of [
      { OR: [{ owner: absent }, { status: 'open' }] },
      { OR: [{ owner: { not: absent } }, { status: 'open' }] },
      { OR: [{ NOT: { owner: absent } }, { status: 'open' }] },
      { OR: [absent, { status: 'open' }] },
    ]) {
      MockEntity.query.mockClear();
      render(() => <RenderSchema node={query(where)} stores={asStores(stores)} registry={registry} />);
      await tick();
      expect(MockEntity.query).toHaveBeenCalledWith({ uuid: 'p1' }, { where: { OR: [{ status: 'open' }] } });
    }
  });

  // ---- Missing $getEntity ----

  it('is quietly empty without $getEntity, then goes live when the binding arrives', async () => {
    // The reload case: the template mounts before the backend's data bindings
    // land. The binding is read reactively inside the query effect, so the
    // subscription must start on its own when $getEntity appears — previously
    // the query was stranded empty until a route change remounted the tree.
    const [getEntitySignal, setGetEntitySignal] = createSignal<((name: string) => unknown) | undefined>(undefined);
    const stores = {
      $currentDataset: () => ({ uuid: 'p1' }),
      get $getEntity() {
        return getEntitySignal();
      },
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: 'Post', subscribe: true } } },
    };

    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    const el = container.querySelector('[data-testid="data"]');
    expect(el?.textContent).toBe('[]');

    // Backend connects: the binding appears, the query starts unprompted.
    const builder = createMockBuilder();
    const MockEntity = { query: vi.fn(() => builder), findAll: vi.fn() };
    setGetEntitySignal(() => () => MockEntity);
    await tick();
    expect(builder.subscribe).toHaveBeenCalledOnce();

    builder.push([{ id: 'p-1', title: 'Arrived' }]);
    await tick();
    expect(el?.textContent).toContain('Arrived');
  });
});

describe('$queries reading each other', () => {
  /*
    A query's where or scope may read a sibling declared before it. The board reads its pool's anchor
    off the board record — `first(local.board).gathers` — and before this the sibling was undeclared
    at the moment the pool was created, so the anchor resolved to nothing, the scope was dropped, and
    the board drew the whole space. Not reactive either: an undeclared name is not a signal read.
  */
  it('re-runs a later query when the earlier one it reads answers', async () => {
    const boards = createMockBuilder();
    const tasks = createMockBuilder();
    const Board = { query: vi.fn(() => boards), findAll: vi.fn() };
    const Task = { query: vi.fn(() => tasks), findAll: vi.fn() };
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: (name: string) => (name === 'Board' ? Board : Task),
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      $queries: {
        board: { entity: 'Board', limit: 1 },
        pool: { entity: 'Task', where: { parent: { $: 'first(local.board).gathers' } } },
      },
      props: { data: { $: 'local.pool' } },
    };

    render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    // Before the board answers, the operand is unresolved and the condition is pruned rather than
    // sent with a hole in it.
    expect(Task.query).toHaveBeenCalledTimes(1);
    expect((Task.query.mock.calls[0] as unknown[])[1]).not.toHaveProperty('where');

    boards.push([{ id: 'b1', gathers: 'call-1' }]);
    await tick();

    // The pool re-ran with the anchor the board carries.
    expect(Task.query).toHaveBeenCalledTimes(2);
    expect((Task.query.mock.calls[1] as unknown[])[1]).toMatchObject({ where: { parent: 'call-1' } });
  });

  it('works whichever of the two is declared first', async () => {
    const boards = createMockBuilder();
    const tasks = createMockBuilder();
    const Board = { query: vi.fn(() => boards), findAll: vi.fn() };
    const Task = { query: vi.fn(() => tasks), findAll: vi.fn() };
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: (name: string) => (name === 'Board' ? Board : Task),
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      $queries: {
        pool: { entity: 'Task', where: { parent: { $: 'first(local.board).gathers' } } },
        board: { entity: 'Board', limit: 1 },
      },
      props: { data: { $: 'local.pool' } },
    };

    render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    boards.push([{ id: 'b1', gathers: 'call-1' }]);
    await tick();

    // Every accessor exists before any query's effect first runs, so the order the entries were
    // written in is not a rule an author has to know.
    expect(Task.query).toHaveBeenCalledTimes(2);
    expect((Task.query.mock.calls[1] as unknown[])[1]).toMatchObject({ where: { parent: 'call-1' } });
  });
});

describe('$query when', () => {
  /*
    A query that waits for another's answer. Pruning an unresolved operand widens the query, which is
    right for an optional filter and wrong for a scope that is about to exist — the board's pool ran
    once over the whole space before the board record said what to narrow to. `when` says do not ask
    yet, and `Loaded` stays false so a loading state can hold.
  */
  it('is not asked until the condition is truthy, and is loaded only once it has been', async () => {
    // A board whose first answer has not come back yet: `createMockBuilder` resolves at once with
    // nothing, which would count as answered.
    const boards = createLateBuilder();
    const tasks = createMockBuilder();
    const Board = { query: vi.fn(() => boards), findAll: vi.fn() };
    const Task = { query: vi.fn(() => tasks), findAll: vi.fn() };
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: (name: string) => (name === 'Board' ? Board : Task),
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      $queries: {
        board: { entity: 'Board', limit: 1 },
        pool: { entity: 'Task', when: { $: 'answered(local.boardStatus)' } },
      },
      props: { data: { $: '[answered(local.poolStatus), local.pool]' } },
    };

    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    // The board has been asked; the pool has not, and says so.
    expect(Board.query).toHaveBeenCalledTimes(1);
    expect(Task.query).not.toHaveBeenCalled();
    const el = () => JSON.parse(container.querySelector('[data-testid="data"]')?.textContent ?? '[]');
    expect(el()).toEqual([false, []]);

    boards.push([{ id: 'b1' }]);
    await tick();
    expect(Task.query).toHaveBeenCalledTimes(1);

    tasks.push([{ id: 't1' }]);
    await tick();
    expect(el()).toEqual([true, [{ id: 't1' }]]);
  });

  /*
    The other direction: a selection let go of. The inspector asks for the record a URL parameter
    names, gated on that parameter; clearing it must empty the list rather than leave the last
    record's rows standing — and must not re-ask with the id pruned, which would answer with any
    record at all.
  */
  it('empties when the condition turns falsy again, and asks nothing further', async () => {
    const builder = createMockBuilder();
    const Task = { query: vi.fn(() => builder), findAll: vi.fn() };
    const [params, setParams] = createSignal<Record<string, string>>({ card: 't1' });
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: () => Task,
      navigation: {
        get params() {
          return params();
        },
      },
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      $queries: {
        card: {
          entity: 'Task',
          where: { id: { $: 'navigation.params.card' } },
          limit: 1,
          when: { $: 'navigation.params.card' },
        },
      },
      props: { data: { $: '[answered(local.cardStatus), local.card]' } },
    };

    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    builder.push([{ id: 't1' }]);
    await tick();
    const el = () => JSON.parse(container.querySelector('[data-testid="data"]')?.textContent ?? '[]');
    expect(el()).toEqual([true, [{ id: 't1' }]]);

    setParams({});
    await tick();
    expect(el()).toEqual([false, []]);
    expect(Task.query).toHaveBeenCalledTimes(1);
    expect(builder.dispose).toHaveBeenCalled();
  });

  /*
    The same, with the answer arriving late — which is the order it happens in against a real backend,
    where a record is a round trip away. Pressing a card and letting go of it before the first answer
    came back left the answer to land on a query that no longer existed, and the inspector showed the
    card anyway.
  */
  it('ignores an answer that arrives after the condition turned falsy', async () => {
    const builder = createLateBuilder();
    const Task = { query: vi.fn(() => builder), findAll: vi.fn() };
    const [params, setParams] = createSignal<Record<string, string>>({ card: 't1' });
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: () => Task,
      navigation: {
        get params() {
          return params();
        },
      },
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      $queries: { card: { entity: 'Task', limit: 1, when: { $: 'navigation.params.card' } } },
      props: { data: { $: 'local.card' } },
    };

    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    expect(Task.query).toHaveBeenCalledTimes(1);

    setParams({});
    await tick();
    builder.push([{ id: 't1' }]);
    builder.push([{ id: 't1', status: 'done' }]);
    await tick();

    expect(container.querySelector('[data-testid="data"]')?.textContent).toBe('[]');
  });
});

describe('a hoisted query’s read status', () => {
  /*
    `local.<name>Status` is the one read status (`ReadStatus`): loading, then ready; stale while it
    is asked again over rows it already holds; error when the first read fails, with why.
  */
  it('reads loading, then ready, then stale while asked again, then ready', async () => {
    let answer!: (rows: unknown[]) => void;
    const Task = {
      query: vi.fn(),
      findAll: vi.fn(() => new Promise<unknown[]>((resolve) => (answer = resolve))),
    };
    const [params, setParams] = createSignal<Record<string, string>>({ status: 'open' });
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: () => Task,
      navigation: {
        get params() {
          return params();
        },
      },
    };
    const node: SchemaNode = {
      type: 'DataDisplay',
      $queries: { tasks: { entity: 'Task', subscribe: false, where: { status: { $: 'navigation.params.status' } } } },
      props: { data: { $: '[local.tasksStatus.state, answered(local.tasksStatus), local.tasks]' } },
    };
    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    const el = () => JSON.parse(container.querySelector('[data-testid="data"]')?.textContent ?? '[]');
    await tick();
    expect(el()).toEqual(['loading', false, []]);

    answer([{ id: 't1' }]);
    await tick();
    expect(el()).toEqual(['ready', true, [{ id: 't1' }]]);

    setParams({ status: 'done' });
    await tick();
    // The open tasks stand until the done ones arrive, and say they are an earlier answer.
    expect(el()).toEqual(['stale', true, [{ id: 't1' }]]);

    answer([{ id: 't2' }]);
    await tick();
    expect(el()).toEqual(['ready', true, [{ id: 't2' }]]);
  });

  it('reads error, with why, when the first read fails, and that counts as answered', async () => {
    const Task = { query: vi.fn(), findAll: vi.fn(() => Promise.reject(new Error('no such dataset'))) };
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: () => Task,
      $onError: vi.fn(),
    };
    const node: SchemaNode = {
      type: 'DataDisplay',
      $queries: { tasks: { entity: 'Task', subscribe: false } },
      props: { data: { $: '[local.tasksStatus, answered(local.tasksStatus)]' } },
    };
    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    await tick();
    expect(JSON.parse(container.querySelector('[data-testid="data"]')?.textContent ?? '[]')).toEqual([
      { state: 'error', why: 'no such dataset' },
      true,
    ]);
  });

  /*
    A refused query is never asked, so nothing would ever move it off `loading`: each way of refusing
    has to answer for itself, or the skeleton drawn while it loads stays for good.
  */
  it.each([
    [
      'the entity is not one this dataset has',
      { entity: 'Nope' },
      {
        $getEntity: () => {
          throw new Error('unknown');
        },
      },
      /Model "Nope" is not available/,
    ],
    ['the backend cannot run it', { entity: 'Task' }, { $queryAdapter: undefined }, /no \$queryAdapter/],
    [
      'none of several entities is one this dataset has',
      { entity: ['Nope'] },
      {
        $getEntity: () => {
          throw new Error('unknown');
        },
      },
      /Model "Nope" is not available/,
    ],
    ['it pages over several entities', { entity: ['Task', 'Event'], offset: 10 }, {}, /cannot take an offset/],
  ])('reads error, with why, when %s', async (_name, query, bindings, why) => {
    const onError = vi.fn();
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: () => ({ query: vi.fn(), findAll: vi.fn() }),
      $onError: onError,
      ...bindings,
    };
    const node = {
      type: 'DataDisplay',
      $queries: { tasks: query },
      props: { data: { $: '[local.tasksStatus, answered(local.tasksStatus), local.tasks]' } },
    } as unknown as SchemaNode;
    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    expect(JSON.parse(container.querySelector('[data-testid="data"]')?.textContent ?? '[]')).toEqual([
      { state: 'error', why: expect.stringMatching(why) as string },
      true,
      [],
    ]);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('reads loading while the dataset’s models are still being read, and error once they lack it', async () => {
    const [pending, setPending] = createSignal(true);
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: () => {
        throw new Error('unknown');
      },
      $modelsPending: () => pending(),
      $onError: vi.fn(),
    };
    const node: SchemaNode = {
      type: 'DataDisplay',
      $queries: { tasks: { entity: 'Sighting' } },
      props: { data: { $: 'local.tasksStatus.state' } },
    };
    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    const state = () => JSON.parse(container.querySelector('[data-testid="data"]')?.textContent ?? 'null');
    await tick();
    expect(state()).toBe('loading');

    setPending(false);
    await tick();
    expect(state()).toBe('error');
  });

  it('reads loading, not the old error, while a refused query is asked of a dataset that has the entity', async () => {
    const [dataset, setDataset] = createSignal('without');
    let answer: (rows: unknown[]) => void = () => {};
    const findAll = () => new Promise((resolve) => (answer = resolve));
    const stores = {
      $currentDataset: () => ({ uuid: dataset() }),
      $getEntity: () => {
        if (dataset() === 'without') throw new Error('unknown');
        return { query: vi.fn(), findAll };
      },
      $onError: vi.fn(),
    };
    const node: SchemaNode = {
      type: 'DataDisplay',
      $queries: { tasks: { entity: 'Sighting', subscribe: false } },
      props: { data: { $: 'local.tasksStatus.state' } },
    };
    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    const state = () => JSON.parse(container.querySelector('[data-testid="data"]')?.textContent ?? 'null');
    await tick();
    expect(state()).toBe('error');

    setDataset('with');
    await tick();
    expect(state()).toBe('loading');

    answer([{ id: 's1' }]);
    await tick();
    expect(state()).toBe('ready');
  });
});

describe('$single over a query that waits', () => {
  /*
    An operand with no value is pruned, so a `$single` asked before its subject is chosen asks for
    every record and draws whichever comes first. `when` is how the template says not to ask yet.
  */
  it('asks nothing and draws nothing until `when` is truthy, and again once it is not', async () => {
    const [chosen, setChosen] = createSignal<string | null>(null);
    const findAll = vi.fn((_dataset: unknown, _options: unknown) => Promise.resolve([{ id: 't1', title: 'Chosen' }]));
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: () => ({ query: vi.fn(), findAll }),
      navigation: {
        get chosen() {
          return chosen();
        },
      },
    };
    const node = {
      type: '$single',
      props: {
        item: {
          $query: {
            entity: 'Task',
            subscribe: false,
            where: { id: { $: 'navigation.chosen' } },
            when: { $: 'navigation.chosen' },
          },
        },
        as: 'task',
      },
      children: [{ type: 'span', children: [{ $: 'task.title' }] }],
    } as unknown as SchemaNode;
    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    expect(findAll).not.toHaveBeenCalled();
    expect(container.textContent).toBe('');

    setChosen('t1');
    await tick();
    expect(findAll).toHaveBeenCalledTimes(1);
    expect(findAll.mock.calls[0][1]).toMatchObject({ where: { id: 't1' } });
    expect(container.textContent).toBe('Chosen');

    setChosen(null);
    await tick();
    expect(findAll).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe('');
  });
});

describe('$query over several entities', () => {
  /*
    `entity: ['TaskBlock', 'EventBlock']` — one question over records of more than one kind. Backends
    answer an entity at a time, so the renderer asks each and puts the answers together; these pin
    the parts a template relies on: every row says what it is, nothing shows until every kind has
    answered, the list is ordered and limited as a whole, and "no kinds" is an answer.
  */
  it('combines each entity’s answer, tagged, once every one has answered', async () => {
    const tasks = createLateBuilder();
    const events = createMockBuilder();
    const Task = { query: vi.fn(() => tasks), findAll: vi.fn() };
    const Event = { query: vi.fn(() => events), findAll: vi.fn() };
    const stores = {
      $currentDataset: () => ({ uuid: 'test-dataset' }),
      $getEntity: (name: string) => (name === 'TaskBlock' ? Task : Event),
    };

    const node: SchemaNode = {
      type: 'DataDisplay',
      $queries: {
        found: { entity: ['TaskBlock', 'EventBlock'], order: { at: 'asc' }, limit: 2, subscribe: true },
      },
      props: { data: { $: '[answered(local.foundStatus), local.found.map(r, [r.id, r.__subjectClass])]' } },
    };

    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    const el = () => JSON.parse(container.querySelector('[data-testid="data"]')?.textContent ?? '[]');

    // Each entity was asked with the query's own options; the events have answered and the tasks
    // have not, so nothing is shown and nothing claims to be loaded.
    expect(Task.query).toHaveBeenCalledOnce();
    expect((Event.query.mock.calls[0] as unknown[])[1]).toMatchObject({ order: { at: 'asc' }, limit: 2 });
    events.push([{ id: 'e1', at: 2 }]);
    await tick();
    expect(el()).toEqual([false, []]);

    tasks.push([
      { id: 't1', at: 3 },
      { id: 't2', at: 1 },
    ]);
    await tick();
    expect(el()).toEqual([
      true,
      [
        ['t2', 'TaskBlock'],
        ['e1', 'EventBlock'],
      ],
    ]);

    // A later push from one entity re-combines with the other's last answer.
    events.push([{ id: 'e0', at: 0 }]);
    await tick();
    expect(el()).toEqual([
      true,
      [
        ['e0', 'EventBlock'],
        ['t2', 'TaskBlock'],
      ],
    ]);
  });

  it('answers an empty list as loaded and empty, asking nothing', async () => {
    const getEntity = vi.fn();
    const stores = { $currentDataset: () => ({ uuid: 'p1' }), $getEntity: getEntity };
    const node: SchemaNode = {
      type: 'DataDisplay',
      $localState: { kinds: { type: 'array', initial: [] } },
      $queries: { found: { entity: { $: 'local.kinds' } } },
      props: { data: { $: '[answered(local.foundStatus), local.found]' } },
    };

    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    expect(getEntity).not.toHaveBeenCalled();
    expect(JSON.parse(container.querySelector('[data-testid="data"]')?.textContent ?? '[]')).toEqual([true, []]);
  });

  it('keeps the entities it can read when one fails', async () => {
    const onError = vi.fn();
    const Task = { query: vi.fn(), findAll: vi.fn(() => Promise.resolve([{ id: 't1' }])) };
    const Event = { query: vi.fn(), findAll: vi.fn(() => Promise.reject(new Error('no such shape'))) };
    const stores = {
      $currentDataset: () => ({ uuid: 'p1' }),
      $getEntity: (name: string) => (name === 'TaskBlock' ? Task : Event),
      $onError: onError,
    };
    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: ['TaskBlock', 'EventBlock'], subscribe: false } } },
    };

    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    expect(JSON.parse(container.querySelector('[data-testid="data"]')?.textContent ?? '[]')).toEqual([
      { id: 't1', __subjectClass: 'TaskBlock' },
    ]);
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('"EventBlock" failed: no such shape'));
  });

  it('refuses an offset, rather than paging a union wrongly', async () => {
    const onError = vi.fn();
    const Task = { query: vi.fn(), findAll: vi.fn(() => Promise.resolve([])) };
    const stores = { $currentDataset: () => ({ uuid: 'p1' }), $getEntity: () => Task, $onError: onError };
    const node: SchemaNode = {
      type: 'DataDisplay',
      props: { data: { $query: { entity: ['TaskBlock', 'EventBlock'], offset: 20, subscribe: false } } },
    };

    render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();

    expect(Task.findAll).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('cannot take an offset'));
  });
});

describe('$query over several datasets', () => {
  /*
    `dataset: 'weApp.spaces.orderedDatasets'` — one question asked of every space. Each dataset answers
    for itself; the renderer puts the answers together as one list, ordered and limited as a whole,
    every row carrying where it came from. A space without the record type is a space with none of
    them, not a failure.
  */
  it('asks each dataset, and answers with every row tagged with its dataset', async () => {
    const elm = createMockBuilder();
    const workshop = createLateBuilder();
    const Task = {
      query: vi.fn((dataset: { uuid: string }) => (dataset.uuid === 'elm-h' ? elm : workshop)),
      findAll: vi.fn(),
    };
    const stores = {
      $currentDataset: () => ({ uuid: 'current' }),
      $getEntity: () => Task,
      spaces: {
        list: [
          { id: 'elm', handle: { uuid: 'elm-h' } },
          { id: 'workshop', handle: { uuid: 'workshop-h' } },
        ],
      },
    };
    const node: SchemaNode = {
      type: 'DataDisplay',
      $queries: { jobs: { entity: 'TaskBlock', dataset: 'spaces.list', order: { due: 'asc' }, subscribe: true } },
      props: { data: { $: '[answered(local.jobsStatus), local.jobs.map(r, [r.id, r.$dataset])]' } },
    };
    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    const el = () => JSON.parse(container.querySelector('[data-testid="data"]')?.textContent ?? '[]');

    expect(Task.query).toHaveBeenCalledTimes(2);
    elm.push([{ id: 'a', due: 3 }]);
    await tick();
    // Not every space has answered: nothing claims to be loaded.
    expect(el()).toEqual([false, []]);

    workshop.push([{ id: 'b', due: 1 }]);
    await tick();
    expect(el()).toEqual([
      true,
      [
        ['b', 'workshop'],
        ['a', 'elm'],
      ],
    ]);
  });

  it('counts a dataset without the record type as one with no rows, and does not report it', async () => {
    const elm = createMockBuilder();
    const Task = { query: vi.fn(() => elm), findAll: vi.fn() };
    const onError = vi.fn();
    const stores = {
      $currentDataset: () => ({ uuid: 'current' }),
      // Only the space's own models: one space has the record type, the other does not.
      $getEntity: () => {
        throw new Error('unknown');
      },
      $getEntityForDataset: (_entity: string, dataset: { uuid: string }) =>
        dataset.uuid === 'bare-h' ? undefined : Task,
      $onError: onError,
      spaces: {
        list: [
          { id: 'elm', handle: { uuid: 'elm-h' } },
          { id: 'bare', handle: { uuid: 'bare-h' } },
        ],
      },
    };
    const node: SchemaNode = {
      type: 'DataDisplay',
      $queries: { jobs: { entity: 'TaskBlock', dataset: 'spaces.list', subscribe: true } },
      props: { data: { $: '[answered(local.jobsStatus), local.jobs.map(r, r.$dataset)]' } },
    };
    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    elm.push([{ id: 'a' }]);
    await tick();
    expect(JSON.parse(container.querySelector('[data-testid="data"]')?.textContent ?? '[]')).toEqual([true, ['elm']]);
    expect(onError).not.toHaveBeenCalled();
  });

  it('answers no datasets as loaded and empty', async () => {
    const Task = { query: vi.fn(), findAll: vi.fn() };
    const stores = { $currentDataset: () => ({ uuid: 'current' }), $getEntity: () => Task, spaces: { list: [] } };
    const node: SchemaNode = {
      type: 'DataDisplay',
      $queries: { jobs: { entity: 'TaskBlock', dataset: 'spaces.list', subscribe: true } },
      props: { data: { $: '[answered(local.jobsStatus), local.jobs]' } },
    };
    const { container } = render(() => <RenderSchema node={node} stores={asStores(stores)} registry={registry} />);
    await tick();
    expect(JSON.parse(container.querySelector('[data-testid="data"]')?.textContent ?? '[]')).toEqual([true, []]);
    expect(Task.query).not.toHaveBeenCalled();
  });
});
