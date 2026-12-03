/**
 * Engine tests, against a fake expander and no DOM.
 *
 * The point of a framework-neutral core is that its hardest behaviour — budgets, auto-expansion,
 * collapse round-tripping — is testable without mounting anything. If any of this needed a browser to
 * verify, the layering would have failed.
 */
import type { Expander, ExpanderContext, GraphValue, SeedSource } from '@we/graph-protocol';
import { describe, expect, it, vi } from 'vitest';

import { GraphEngine } from './engine';
import { defaultMetrics } from './metrics';
import { PluginRegistry } from './registry';

const context: ExpanderContext = {
  query: async () => [],
  defaultDataset: () => 'ds',
  models: () => [],
  warn: () => undefined,
};

function seedOf(count: number): SeedSource {
  return {
    id: 'test',
    async seed() {
      return {
        nodes: Array.from({ length: count }, (_, i) => ({
          id: `seed-${i}`,
          kind: 'entity' as const,
          type: 'Thing',
          label: `seed ${i}`,
        })),
        edges: [],
      };
    },
  };
}

/** Each expansion mints `fanout` fresh children — the shape that finds budget and cascade bugs. */
function fanoutExpander(fanout: number, total?: number): Expander {
  return {
    id: 'fanout',
    kinds: ['entity'],
    async expand(request) {
      const children = Array.from({ length: fanout }, (_, i) => ({
        id: `${request.id}/c${i}`,
        kind: 'entity' as const,
        type: 'Thing',
        label: `${request.id}/c${i}`,
      }));
      return {
        nodes: children,
        edges: children.map((child) => ({
          id: `${request.id}->${child.id}`,
          source: request.id,
          target: child.id,
          type: 'rel',
        })),
        total,
      };
    },
  };
}

function engineWith(spec: Parameters<typeof GraphEngine.prototype.setSpec>[0], plugins: PluginRegistry) {
  return new GraphEngine({ spec, registry: plugins, context });
}

const layouts = {
  /*
    A trivial deterministic layout: the engine's behaviour under test is expansion, not positioning.

    It honours `previous` for anything it has already placed, which is not decoration — every real
    layout warm-starts, and a fake that re-derived every position from scratch would let the engine
    lose placements no shipped layout would lose, so a test written against it would pass while the
    app moved every node on every update.
  */
  grid: () => ({
    id: 'grid',
    init(input: { nodes: { id: string }[]; previous?: ReadonlyMap<string, { x: number; y: number }> }) {
      return {
        positions: new Map(
          input.nodes.map((node, index) => [node.id, input.previous?.get(node.id) ?? { x: index * 10, y: 0 }]),
        ),
      };
    },
  }),
};

describe('GraphEngine', () => {
  it('loads seeds and leaves them unexpanded at depth 0', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(3)], expanders: [fanoutExpander(2)], layouts });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { defaultDepth: 0 } },
      registry,
    );

    await engine.start();

    expect(engine.store.nodeCount).toBe(3);
    expect(engine.getPositions().size).toBe(3);
  });

  it('offers nothing to open on a node known to hold nothing, whatever claims it', async () => {
    // An empty category on a map of a space's words had a caret that opened nothing.
    const leafSeed: SeedSource = {
      id: 'leaf',
      async seed() {
        return {
          nodes: [{ id: 'empty', kind: 'entity' as const, type: 'Thing', label: 'empty', leaf: true }],
          edges: [],
        };
      },
    };
    const registry = new PluginRegistry({ seeds: [leafSeed], expanders: [fanoutExpander(2)], layouts });
    const engine = engineWith({ seeds: { source: 'leaf' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    expect(engine.canExpand('empty')).toBe(false);
  });

  it('says a node can be opened only where an allowed expander claims it and it has more to give', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(1)], expanders: [fanoutExpander(2)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    expect(engine.canExpand('seed-0')).toBe(true);
    expect(engine.canExpand('not-on-the-graph')).toBe(false);

    await engine.expand('seed-0');
    // Open, and the expander said nothing about more: a caret has nothing to open.
    expect(engine.canExpand('seed-0')).toBe(false);

    const narrowed = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { expanders: ['property'] } },
      registry,
    );
    await narrowed.start();
    // The only expander that claims it is one the spec does not allow.
    expect(narrowed.canExpand('seed-0')).toBe(false);
  });

  it('auto-expands to the requested depth', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(1)], expanders: [fanoutExpander(2)], layouts });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { defaultDepth: 2 } },
      registry,
    );

    await engine.start();

    // 1 seed + 2 children + 4 grandchildren.
    expect(engine.store.nodeCount).toBe(7);
  });

  it('stops at the node budget and reports it rather than truncating silently', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(1)], expanders: [fanoutExpander(50)], layouts });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { defaultDepth: 3, maxNodes: 20 } },
      registry,
    );

    await engine.start();

    expect(engine.store.nodeCount).toBeLessThanOrEqual(20);
    expect(engine.getStatus().budgetReached).toBe(true);
  });

  it('restores the graph after collapsing and re-expanding', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(1)], expanders: [fanoutExpander(3)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);

    await engine.start();
    await engine.expand('seed-0');
    expect(engine.store.nodeCount).toBe(4);

    engine.collapse('seed-0');
    expect(engine.store.nodeCount).toBe(1);

    await engine.expand('seed-0');
    expect(engine.store.nodeCount).toBe(4);
  });

  it('clears the budget flag once collapsing brings the graph back under the ceiling', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(1)], expanders: [fanoutExpander(30)], layouts });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { maxNodes: 20 } },
      registry,
    );

    await engine.start();
    await engine.expand('seed-0');
    expect(engine.getStatus().budgetReached).toBe(true);

    engine.collapse('seed-0');
    expect(engine.getStatus().budgetReached).toBe(false);
  });

  it('does not re-expand a node that has nothing more to give', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(1)], expanders: [fanoutExpander(2)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);

    await engine.start();
    await engine.expand('seed-0');
    const afterFirst = engine.store.nodeCount;
    await engine.expand('seed-0');

    expect(engine.store.nodeCount).toBe(afterFirst);
  });

  it('warns rather than throwing when a seed source is not registered', async () => {
    const engine = engineWith({ seeds: { source: 'nope' }, layout: { type: 'grid' } }, new PluginRegistry({ layouts }));

    await engine.start();

    expect(engine.store.nodeCount).toBe(0);
    expect(engine.getStatus().warnings.join(' ')).toContain('nope');
  });

  it('warns rather than throwing when an expander fails', async () => {
    const failing: Expander = {
      id: 'failing',
      kinds: ['entity'],
      async expand() {
        throw new Error('backend unavailable');
      },
    };
    const registry = new PluginRegistry({ seeds: [seedOf(1)], expanders: [failing], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);

    await engine.start();
    await engine.expand('seed-0');

    expect(engine.getStatus().warnings.join(' ')).toContain('backend unavailable');
    expect(engine.store.nodeCount).toBe(1);
  });

  it('exposes selection through the behaviour context', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(2)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();

    const ctx = engine.behaviourContext();
    ctx.select(['seed-0']);
    expect(ctx.selection()).toEqual(['seed-0']);

    ctx.select(['seed-1'], 'add');
    expect(ctx.selection().sort()).toEqual(['seed-0', 'seed-1']);

    ctx.select(['seed-0'], 'toggle');
    expect(ctx.selection()).toEqual(['seed-1']);
  });
});

/**
 * A seed source whose rows can change between runs — what a live query looks like from the engine's
 * side, and the only way to test that a refresh reconciles rather than restarts.
 */
function mutableSeed(initial: string[]): SeedSource & { rows: string[] } {
  const source = {
    id: 'test',
    rows: [...initial],
    async seed() {
      return {
        nodes: source.rows.map((id) => ({ id, kind: 'entity' as const, type: 'Thing', label: id })),
        edges: [],
      };
    },
  };
  return source;
}

describe('an open node whose expander answers from what the seed read', () => {
  it('is asked again on a refresh, so what it shows keeps up', async () => {
    const seed = mutableSeed(['seed-0']);
    let held = [{ id: 'a', state: 'suggested' }];
    const registry = new PluginRegistry({
      seeds: [seed],
      expanders: [
        {
          id: 'held',
          kinds: ['entity'],
          rereads: true,
          async expand(request) {
            return {
              nodes: held.map((item) => ({
                id: item.id,
                kind: 'entity' as const,
                type: 'Thing',
                label: item.id,
                data: { state: item.state },
              })),
              edges: held.map((item) => ({
                id: `${request.id}->${item.id}`,
                source: request.id,
                target: item.id,
                type: 'contains',
              })),
            };
          },
        },
      ],
      layouts,
    });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    await engine.expand('seed-0');

    held = [
      { id: 'a', state: 'kept' },
      { id: 'b', state: 'suggested' },
    ];
    await engine.refresh();

    expect(engine.store.node('a')?.data?.state).toBe('kept');
    expect(engine.store.hasNode('b')).toBe(true);

    held = [{ id: 'b', state: 'suggested' }];
    await engine.refresh();

    expect(engine.store.hasNode('a')).toBe(false);
    expect(engine.expansion.isExpanded('seed-0')).toBe(true);
  });
});

/** What an expander answers: these items inside the node it was asked about. */
function inside(parent: string, items: string[]) {
  return {
    nodes: items.map((id) => ({ id, kind: 'entity' as const, type: 'Thing', label: id })),
    edges: items.map((id) => ({ id: `${parent}->${id}`, source: parent, target: id, type: 'contains' })),
  };
}

describe('what an open node holds when it is asked again', () => {
  /** An expander answering from a list the test changes; `'down'` makes it fail. */
  function listed(id: string, rereads: boolean, items: string[]) {
    const expander = {
      id,
      kinds: ['entity'],
      rereads,
      items: items as string[] | 'down',
      async expand(request: { id: string }) {
        if (expander.items === 'down') throw new Error(`${id} is down`);
        return inside(request.id, expander.items);
      },
    };
    return expander;
  }

  async function openedWith(...expanders: Expander[]) {
    const registry = new PluginRegistry({ seeds: [seedOf(1)], expanders, layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    await engine.expand('seed-0');
    return engine;
  }

  const shown = (engine: GraphEngine) =>
    [...engine.store.nodes()]
      .map((node) => node.id)
      .filter((id) => id !== 'seed-0')
      .sort();

  it('keeps what each of two rereading expanders holds', async () => {
    const x = listed('x', true, ['x1', 'both']);
    const y = listed('y', true, ['y1', 'both']);
    const engine = await openedWith(x, y);

    await engine.refresh();
    expect(shown(engine)).toEqual(['both', 'x1', 'y1']);

    x.items = ['x2'];
    await engine.refresh();
    expect(shown(engine)).toEqual(['both', 'x2', 'y1']);
  });

  it('keeps what an expander that is not asked again holds', async () => {
    const x = listed('x', true, ['x1']);
    const y = listed('y', false, ['y1', 'x1']);
    const engine = await openedWith(x, y);

    x.items = ['x2'];
    y.items = ['y2'];
    await engine.refresh();

    expect(shown(engine)).toEqual(['x1', 'x2', 'y1']);
    expect(engine.store.edge('seed-0->y1')).toBeDefined();
  });

  it('leaves what a failed expander held, and still asks the others', async () => {
    const x = listed('x', true, ['x1']);
    const y = listed('y', true, ['y1']);
    const engine = await openedWith(x, y);

    x.items = 'down';
    y.items = ['y2'];
    await engine.refresh();

    expect(shown(engine)).toEqual(['x1', 'y2']);
    expect(engine.getStatus().warnings.join(' ')).toContain('x is down');
  });

  /** An engine with one open node, whose expander answers only when the test says. */
  async function slow() {
    const asks: ((items: string[]) => void)[] = [];
    const seed = mutableSeed(['seed-0']);
    const gate = { seed: Promise.resolve() };
    const registry = new PluginRegistry({
      seeds: [{ id: seed.id, seed: (...args) => gate.seed.then(() => seed.seed(...args)) }],
      expanders: [
        {
          id: 'slow',
          kinds: ['entity'],
          rereads: true,
          expand: (request) => new Promise((resolve) => asks.push((items) => resolve(inside(request.id, items)))),
        },
      ],
      layouts,
    });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    const opening = engine.expand('seed-0');
    asks[0]!(['first']);
    await opening;
    const asked = (count: number) => vi.waitFor(() => expect(asks).toHaveLength(count));
    return { engine, asks, asked, gate, seed };
  }

  it('drops a slow answer that finishes while a restart is still reading', async () => {
    const { engine, asks, asked, gate } = await slow();
    const older = engine.refresh();
    await asked(2);
    let read = () => {};
    gate.seed = new Promise((resolve) => (read = resolve));
    const newer = engine.start();

    asks[1]!(['stale']);
    await older;
    expect(shown(engine)).toEqual(['first']);

    read();
    await asked(3);
    asks[2]!(['newer']);
    await newer;
    expect(shown(engine)).toEqual(['newer']);
  });

  it.each([
    ['a restart', (engine: GraphEngine) => engine.start()],
    ['a rederive', (engine: GraphEngine) => engine.rederive()],
  ])('drops a slow answer that finishes after %s', async (_name, again) => {
    const { engine, asks, asked } = await slow();
    const older = engine.refresh();
    await asked(2);
    const newer = again(engine);
    await asked(3);
    asks[2]!(['newer']);
    await newer;

    asks[1]!(['stale']);
    await older;

    expect(shown(engine)).toEqual(['newer']);
  });

  it('drops a slow answer for a node closed and opened again meanwhile', async () => {
    const { engine, asks, asked } = await slow();
    const refreshing = engine.refresh();
    await asked(2);
    engine.collapse('seed-0');
    const reopening = engine.expand('seed-0');
    asks[2]!(['reopened']);
    await reopening;

    asks[1]!(['stale']);
    await refreshing;

    expect(shown(engine)).toContain('reopened');
    expect(shown(engine)).not.toContain('stale');
  });

  it('does not let a refresh a new graph replaced take that graph off', async () => {
    const { engine, asks, asked, seed } = await slow();
    const older = engine.refresh();
    await asked(2);
    seed.rows = ['elsewhere'];
    await engine.start();

    asks[1]!(['stale']);
    await older;

    expect([...engine.store.nodes()].map((node) => node.id)).toEqual(['elsewhere']);
  });

  it('does not let a rederive made while a new graph was loading take that graph off', async () => {
    const { engine, asks, asked, gate, seed } = await slow();
    let read = () => {};
    gate.seed = new Promise((resolve) => (read = resolve));
    seed.rows = ['elsewhere'];
    const newer = engine.start();
    const older = engine.rederive();
    await asked(2);
    read();
    await newer;

    asks[1]!(['stale']);
    await older;

    expect([...engine.store.nodes()].map((node) => node.id)).toEqual(['elsewhere']);
  });

  it('holds on to a card on its way into an open node when a restart lands first', async () => {
    const { engine, asks, asked, gate, seed } = await slow();
    seed.rows = ['seed-0', 'card'];
    const arrived = engine.refresh();
    await asked(2);
    asks[1]!(['first']);
    await arrived;
    engine.pin('card', { x: 123, y: 456 });

    seed.rows = ['seed-0'];
    const older = engine.refresh();
    await asked(3);
    let read = () => {};
    gate.seed = new Promise((resolve) => (read = resolve));
    const newer = engine.start();
    asks[2]!(['first', 'card']);
    await older;
    read();
    await asked(4);
    asks[3]!(['first', 'card']);
    await newer;

    expect(engine.isPinned('card')).toBe(true);
    expect(engine.behaviourContext().positionOf('card')).toMatchObject({ x: 123, y: 456 });
  });
});

describe('a card that moves in one refresh keeps what is local to it', () => {
  /** Cards on the seed and inside open nodes, as the test lists them. */
  async function board(seeded: string[], held: Record<string, string[]>) {
    const seed = mutableSeed(seeded);
    const registry = new PluginRegistry({
      seeds: [seed],
      expanders: [
        {
          id: 'held',
          kinds: ['entity'],
          rereads: true,
          expand: async (request) => inside(request.id, held[request.id] ?? []),
        },
      ],
      layouts,
    });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    for (const id of Object.keys(held)) await engine.expand(id);
    engine.pin('card', { x: 123, y: 456 });
    engine.behaviourContext().select(['card']);
    return { engine, seed };
  }

  function expectKept(engine: GraphEngine) {
    const context = engine.behaviourContext();
    expect(context.selection()).toEqual(['card']);
    expect(engine.isPinned('card')).toBe(true);
    expect(context.positionOf('card')).toMatchObject({ x: 123, y: 456 });
  }

  it('from the seed into an open node', async () => {
    const held: Record<string, string[]> = { call: [] };
    const { engine, seed } = await board(['call', 'card'], held);

    seed.rows = ['call'];
    held.call = ['card'];
    await engine.refresh();

    expectKept(engine);
  });

  it('from one open node into another', async () => {
    const held: Record<string, string[]> = { first: ['card'], second: [] };
    const { engine } = await board(['first', 'second'], held);

    held.first = [];
    held.second = ['card'];
    await engine.refresh();

    expectKept(engine);
  });
});

describe('refreshing keeps the graph the user is looking at', () => {
  it('adds a new row without disturbing what is already placed', async () => {
    const seed = mutableSeed(['seed-0', 'seed-1']);
    const registry = new PluginRegistry({ seeds: [seed], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    engine.resize(800, 600);
    engine.pin('seed-0', { x: 123, y: 456 });

    seed.rows.push('seed-2');
    await engine.refresh();

    expect(engine.store.nodeCount).toBe(3);
    expect(engine.store.hasNode('seed-2')).toBe(true);
    // The whole reason `refresh` exists rather than a second `start`: a position somebody chose has
    // to survive somebody else's write.
    expect(engine.getPositions().get('seed-0')).toMatchObject({ x: 123, y: 456 });
    expect(engine.isPinned('seed-0')).toBe(true);
  });

  it('drops a row the seeds no longer return, with its position and selection', async () => {
    const seed = mutableSeed(['seed-0', 'seed-1']);
    const registry = new PluginRegistry({ seeds: [seed], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    engine.select(['seed-1']);

    seed.rows = ['seed-0'];
    await engine.refresh();

    expect(engine.store.hasNode('seed-1')).toBe(false);
    expect(engine.getPositions().has('seed-1')).toBe(false);
    expect(engine.getSelection()).toEqual([]);
  });

  it('keeps a vanished seed row that an expansion is still holding open', async () => {
    // Two openers on one node is the ordinary case, and the reason release is reference-counted
    // rather than a set difference: the seed query no longer returns it, but the user opened the
    // node it hangs off, and deleting it would take a node off screen that they put there.
    const seed = mutableSeed(['seed-0']);
    const registry = new PluginRegistry({
      seeds: [seed],
      expanders: [
        {
          id: 'to-shared',
          kinds: ['entity'],
          async expand(request) {
            return {
              nodes: [{ id: 'shared', kind: 'entity' as const, type: 'Thing', label: 'shared' }],
              edges: [{ id: `${request.id}->shared`, source: request.id, target: 'shared', type: 'rel' }],
            };
          },
        },
      ],
      layouts,
    });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    await engine.expand('seed-0');
    seed.rows = ['seed-0', 'shared'];
    await engine.refresh();

    seed.rows = ['seed-0'];
    await engine.refresh();

    expect(engine.store.hasNode('shared')).toBe(true);
  });

  it('does not re-open a node the user collapsed', async () => {
    // Auto-expansion over the whole store on every refresh would make a collapsed node spring back
    // the next time anything changed, which reads as the graph refusing to be closed.
    const seed = mutableSeed(['seed-0']);
    const registry = new PluginRegistry({ seeds: [seed], expanders: [fanoutExpander(2)], layouts });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { defaultDepth: 1 } },
      registry,
    );
    await engine.start();
    expect(engine.store.nodeCount).toBe(3);

    engine.collapse('seed-0');
    expect(engine.store.nodeCount).toBe(1);

    await engine.refresh();

    expect(engine.store.nodeCount).toBe(1);
  });

  it('auto-expands rows that arrive, so a new node opens like the ones loaded with it', async () => {
    const seed = mutableSeed(['seed-0']);
    const registry = new PluginRegistry({ seeds: [seed], expanders: [fanoutExpander(2)], layouts });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { defaultDepth: 1 } },
      registry,
    );
    await engine.start();

    seed.rows.push('seed-1');
    await engine.refresh();

    // 2 seeds, each with 2 children.
    expect(engine.store.nodeCount).toBe(6);
  });

  it('collapses concurrent refreshes into one more pass rather than racing', async () => {
    const seed = mutableSeed(['seed-0']);
    let runs = 0;
    const counted: SeedSource = {
      id: 'test',
      // Forwards what it was handed rather than calling bare: `SeedSource.seed` takes options and a
      // context, and a counting wrapper that drops them is only accidentally equivalent to the thing
      // it wraps — today, because `mutableSeed` reads neither.
      async seed(options, context, signal) {
        runs += 1;
        return seed.seed(options, context, signal);
      },
    };
    const registry = new PluginRegistry({ seeds: [counted], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    runs = 0;

    await Promise.all([engine.refresh(), engine.refresh(), engine.refresh()]);

    // One in flight plus one pass for everything that arrived while it ran — not three.
    expect(runs).toBe(2);
  });

  it('keeps every node on a refresh past half the budget', async () => {
    // The nodes a refresh hands back are mostly the ones already held, and those cost no room.
    const rows = Array.from({ length: 15 }, (_, i) => `seed-${i}`);
    const seed = mutableSeed(rows);
    const registry = new PluginRegistry({ seeds: [seed], layouts });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { maxNodes: 20 } },
      registry,
    );
    await engine.start();
    expect(engine.store.nodeCount).toBe(15);

    await engine.refresh();
    expect(engine.store.nodeCount).toBe(15);
    expect(engine.getStatus().budgetReached).toBe(false);

    await engine.refresh();
    expect(engine.store.nodeCount).toBe(15);
  });

  it('spends what is left of the budget on new rows, and says so when it runs out', async () => {
    const seed = mutableSeed(Array.from({ length: 15 }, (_, i) => `seed-${i}`));
    const registry = new PluginRegistry({ seeds: [seed], layouts });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { maxNodes: 20 } },
      registry,
    );
    await engine.start();

    seed.rows = Array.from({ length: 30 }, (_, i) => `seed-${i}`);
    await engine.refresh();

    expect(engine.store.nodeCount).toBe(20);
    // The ones held before are still there; the cut fell on the newcomers.
    for (let i = 0; i < 15; i += 1) expect(engine.store.hasNode(`seed-${i}`)).toBe(true);
    expect(engine.getStatus().budgetReached).toBe(true);
  });
});

/**
 * A host that can report changes, and a seed that reads through the context so the engine can see
 * what it read. The engine derives its watches from the reads themselves, so a seed that fabricates
 * nodes without querying — every other seed in this file — is correctly watched for nothing.
 */
function watchableFixture(entity: string, read: Record<string, unknown> = {}) {
  const fired: (() => void)[] = [];
  const watched: Record<string, unknown>[] = [];
  let stopped = 0;

  const context: ExpanderContext = {
    query: async () => [{ id: 'row-1' }],
    defaultDataset: () => 'ds',
    models: () => [],
    warn: () => undefined,
    watch(request, onChange) {
      watched.push(request);
      fired.push(onChange);
      return () => {
        stopped += 1;
      };
    },
  };

  const seed: SeedSource = {
    id: 'test',
    async seed(_options, ctx) {
      const rows = await ctx.query({ entity, dataset: 'ds', ...read });
      return {
        nodes: rows.map((row) => ({
          id: String((row as { id: string }).id),
          kind: 'entity' as const,
          type: entity,
        })),
        edges: [],
      };
    },
  };

  return { context, seed, watched, fired, stopped: () => stopped };
}

describe('following the data', () => {
  it('watches exactly the types the seeds read', async () => {
    const fixture = watchableFixture('Post');
    const registry = new PluginRegistry({ seeds: [fixture.seed], layouts });
    const engine = new GraphEngine({
      spec: { seeds: { source: 'test' }, layout: { type: 'grid' } },
      registry,
      context: fixture.context,
    });

    await engine.start();

    expect(fixture.watched).toEqual([{ entity: 'Post', dataset: 'ds' }]);
  });

  it('hands over the whole read, not only the type it was of', async () => {
    /*
      A host subscribes to what it is given, and a backend that reports "this query's answer
      changed" can say nothing about a query nobody asked. WE's does exactly that, so the coarse
      form — entity and dataset — became a one-row probe over the type, silent for every change
      that left that row alone: a canvas's second extracted record never appeared while the panel
      beside it, subscribed to its own narrower question, updated.
    */
    const fixture = watchableFixture('TaskBlock', {
      scope: { anchor: 'CollectionBlock', via: 'children', anchorId: 'call-1' },
      limit: 200,
    });
    const registry = new PluginRegistry({ seeds: [fixture.seed], layouts });
    const engine = new GraphEngine({
      spec: { seeds: { source: 'test' }, layout: { type: 'grid' } },
      registry,
      context: fixture.context,
    });

    await engine.start();

    expect(fixture.watched).toEqual([
      {
        entity: 'TaskBlock',
        dataset: 'ds',
        scope: { anchor: 'CollectionBlock', via: 'children', anchorId: 'call-1' },
        limit: 200,
      },
    ]);
    // The signal belongs to the load that made the read; a standing watch holding a spent one would
    // be subscribed on behalf of a fetch that is over.
    expect(fixture.watched[0]).not.toHaveProperty('signal');
  });

  it('re-reads when a watch fires, and coalesces a burst into one pass', async () => {
    vi.useFakeTimers();
    try {
      const fixture = watchableFixture('Post');
      const registry = new PluginRegistry({ seeds: [fixture.seed], layouts });
      const engine = new GraphEngine({
        spec: { seeds: { source: 'test' }, layout: { type: 'grid' } },
        registry,
        context: fixture.context,
      });
      await engine.start();

      const refresh = vi.spyOn(engine, 'refresh');
      // One user action is many writes. Three notifications must not be three rounds of queries.
      fixture.fired[0]();
      fixture.fired[0]();
      fixture.fired[0]();
      await vi.advanceTimersByTimeAsync(500);

      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  describe('answering from what a watch delivered', () => {
    /**
     * Two reads, `Post` and `Note`, each watched. `answers` is what the backend holds; `asked` counts
     * the reads that reached it; `deliver` is a watch firing, with or without the new rows.
     */
    function twoReads() {
      const answers: Record<string, Record<string, unknown>[]> = {
        Post: [{ id: 'p1' }],
        Note: [{ id: 'n1' }],
      };
      const asked: string[] = [];
      const watches = new Map<string, (rows?: readonly Record<string, unknown>[]) => void>();
      let delay = 0;
      const context: ExpanderContext = {
        query: async (request) => {
          const entity = request.entity as string;
          asked.push(entity);
          const rows = [...answers[entity]];
          if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
          return rows;
        },
        defaultDataset: () => 'ds',
        models: () => [],
        warn: () => undefined,
        watch(request, onChange) {
          watches.set(request.entity as string, onChange);
          return () => watches.delete(request.entity as string);
        },
      };
      const seed: SeedSource = {
        id: 'test',
        async seed(_options, ctx) {
          const rows = [
            ...(await ctx.query({ entity: 'Post', dataset: 'ds' })),
            ...(await ctx.query({ entity: 'Note', dataset: 'ds' })),
          ];
          return {
            nodes: rows.map((row) => ({ id: String(row.id), type: 'record', kind: 'entity' as const })),
            edges: [],
          };
        },
      };
      const engine = new GraphEngine({
        spec: { seeds: { source: 'test' }, layout: { type: 'grid' } },
        registry: new PluginRegistry({ seeds: [seed], layouts }),
        context,
      });
      const ids = () => [...engine.store.nodes()].map((node) => node.id).sort();
      return {
        engine,
        answers,
        asked,
        ids,
        deliver: (entity: string, rows?: Record<string, unknown>[]) => watches.get(entity)!(rows),
        slow: (ms: number) => {
          delay = ms;
        },
      };
    }

    it('draws the rows a watch brought, asking the backend nothing', async () => {
      vi.useFakeTimers();
      try {
        const graph = twoReads();
        await graph.engine.start();
        graph.asked.length = 0;

        graph.deliver('Post', [{ id: 'p1' }, { id: 'p2' }]);
        await vi.advanceTimersByTimeAsync(500);

        // The changed read came with its answer and the other is unchanged since it was fetched.
        expect(graph.asked).toEqual([]);
        expect(graph.ids()).toEqual(['n1', 'p1', 'p2']);
      } finally {
        vi.useRealTimers();
      }
    });

    it('asks again for a read whose watch brought no rows', async () => {
      vi.useFakeTimers();
      try {
        const graph = twoReads();
        await graph.engine.start();
        graph.asked.length = 0;

        graph.answers.Post = [{ id: 'p1' }, { id: 'p3' }];
        graph.deliver('Post');
        await vi.advanceTimersByTimeAsync(500);

        expect(graph.asked).toEqual(['Post']);
        expect(graph.ids()).toEqual(['n1', 'p1', 'p3']);
      } finally {
        vi.useRealTimers();
      }
    });

    it('asks everything again on a refresh nobody’s watch set off', async () => {
      const graph = twoReads();
      await graph.engine.start();
      graph.asked.length = 0;

      // A host's revision bump says "look again": a watch's rows cannot stand in for that.
      await graph.engine.refresh();

      expect(graph.asked).toEqual(['Post', 'Note']);
    });

    it('keeps a newer delivery over a slower read that started before it', async () => {
      vi.useFakeTimers();
      try {
        const graph = twoReads();
        await graph.engine.start();

        // A reload asks Post again, slowly; while it is out, the watch delivers a newer answer.
        graph.slow(1000);
        const reload = graph.engine.refresh();
        await vi.advanceTimersByTimeAsync(10);
        graph.deliver('Post', [{ id: 'p1' }, { id: 'p9' }]);
        await vi.advanceTimersByTimeAsync(5000);
        await reload;
        graph.slow(0);
        graph.asked.length = 0;

        // The read that was out came back with the older answer. The next refresh a watch sets off
        // must not draw that.
        graph.deliver('Note', [{ id: 'n1' }]);
        await vi.advanceTimersByTimeAsync(500);
        expect(graph.ids()).toContain('p9');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('reading through a watch', () => {
    /**
     * Two reads, `Post` and `Note`, with a host that has `watchRead`. `log` records which call each
     * read reached the host through; `stopped` the watches ended; `deliver` a watch reporting.
     */
    function readsThroughWatches(options: { live?: boolean; delay?: number } = {}) {
      const answers: Record<string, Record<string, unknown>[]> = { Post: [{ id: 'p1' }], Note: [{ id: 'n1' }] };
      const log: string[] = [];
      const stopped: string[] = [];
      const listeners = new Map<string, (rows?: readonly Record<string, unknown>[]) => void>();
      let delay = options.delay ?? 0;
      const answer = async (entity: string) => {
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
        return [...answers[entity]];
      };
      const context: ExpanderContext = {
        query: async (request) => {
          log.push(`query ${request.entity as string}`);
          return answer(request.entity as string);
        },
        watch(request, onChange) {
          const entity = request.entity as string;
          log.push(`watch ${entity}`);
          listeners.set(entity, onChange);
          return () => stopped.push(entity);
        },
        watchRead(request, onChange) {
          const entity = request.entity as string;
          log.push(`watchRead ${entity}`);
          listeners.set(entity, onChange);
          return { rows: answer(entity), stop: () => stopped.push(entity) };
        },
        defaultDataset: () => 'ds',
        models: () => [],
        warn: () => undefined,
      };
      const seed: SeedSource = {
        id: 'test',
        async seed(_options, ctx) {
          const rows = [
            ...(await ctx.query({ entity: 'Post', dataset: 'ds' })),
            ...(await ctx.query({ entity: 'Note', dataset: 'ds' })),
          ];
          return {
            nodes: rows.map((row) => ({ id: String(row.id), type: 'record', kind: 'entity' as const })),
            edges: [],
          };
        },
      };
      const engine = new GraphEngine({
        spec: { seeds: { source: 'test' }, layout: { type: 'grid' }, live: options.live },
        registry: new PluginRegistry({ seeds: [seed], layouts }),
        context,
      });
      return {
        engine,
        answers,
        log,
        stopped,
        ids: () => [...engine.store.nodes()].map((node) => node.id).sort(),
        deliver: (entity: string, rows?: Record<string, unknown>[]) => listeners.get(entity)!(rows),
        quick: () => {
          delay = 0;
        },
      };
    }

    it('asks each read once on opening, and keeps that as its watch', async () => {
      const graph = readsThroughWatches();
      await graph.engine.start();

      // Before, every read reached the host twice: `query`, then `watch` running the same read again.
      expect(graph.log).toEqual(['watchRead Post', 'watchRead Note']);
      expect(graph.ids()).toEqual(['n1', 'p1']);
      expect(graph.stopped).toEqual([]);
    });

    it('opens no watch for a graph that does not follow its data', async () => {
      const graph = readsThroughWatches({ live: false });
      await graph.engine.start();

      expect(graph.log).toEqual(['query Post', 'query Note']);
    });

    it('stops the watches a load opened when that load is replaced', async () => {
      vi.useFakeTimers();
      try {
        const graph = readsThroughWatches({ delay: 1000 });
        const first = graph.engine.start();
        await vi.advanceTimersByTimeAsync(10);
        // A second load replaces the first while its Post read is still out.
        graph.quick();
        const second = graph.engine.refresh();
        await vi.advanceTimersByTimeAsync(5000);
        await Promise.all([first, second]);

        // The replaced load's watch is stopped; the current load's watches are held.
        expect(graph.stopped).toEqual(['Post']);
        expect(graph.log.filter((entry) => entry.startsWith('watchRead'))).toEqual([
          'watchRead Post',
          'watchRead Post',
          'watchRead Note',
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    /*
      Leaving a canvas while it loads disposes the engine with a read still out. That load used to
      finish afterwards and hand its watches to a graph nobody was looking at, which `dispose` had
      already emptied: on a large canvas, live reads held over a gigabyte for the rest of the session.
    */
    it('leaves nothing open when it is disposed while a load is still reading', async () => {
      vi.useFakeTimers();
      try {
        const graph = readsThroughWatches({ delay: 1000 });
        const loading = graph.engine.start();
        await vi.advanceTimersByTimeAsync(10);
        graph.engine.dispose();
        await vi.advanceTimersByTimeAsync(5000);
        await loading;

        // The watch the load had opened is stopped, and the read it asked after `dispose` opened none.
        expect(graph.log).toEqual(['watchRead Post', 'query Note']);
        expect(graph.stopped).toEqual(['Post']);
      } finally {
        vi.useRealTimers();
      }
    });

    it('opens nothing more on a refresh, whose reads are watched already', async () => {
      const graph = readsThroughWatches();
      await graph.engine.start();
      graph.log.length = 0;

      await graph.engine.refresh();

      expect(graph.log).toEqual(['query Post', 'query Note']);
      expect(graph.stopped).toEqual([]);
    });

    it('follows a change on a watch it opened by reading', async () => {
      vi.useFakeTimers();
      try {
        const graph = readsThroughWatches();
        await graph.engine.start();
        graph.log.length = 0;

        graph.deliver('Post', [{ id: 'p1' }, { id: 'p2' }]);
        await vi.advanceTimersByTimeAsync(500);

        expect(graph.ids()).toEqual(['n1', 'p1', 'p2']);
        expect(graph.log).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('watches nothing when the template asked for a graph that holds still', async () => {
    const fixture = watchableFixture('Post');
    const registry = new PluginRegistry({ seeds: [fixture.seed], layouts });
    const engine = new GraphEngine({
      spec: { seeds: { source: 'test' }, layout: { type: 'grid' }, live: false },
      registry,
      context: fixture.context,
    });

    await engine.start();

    expect(fixture.watched).toEqual([]);
  });

  it('starts and stops watching as live is toggled, without re-running the queries', async () => {
    const fixture = watchableFixture('Post');
    const registry = new PluginRegistry({ seeds: [fixture.seed], layouts });
    const engine = new GraphEngine({
      spec: { seeds: { source: 'test' }, layout: { type: 'grid' }, live: false },
      registry,
      context: fixture.context,
    });
    await engine.start();

    engine.setLive(true);
    expect(fixture.watched).toHaveLength(1);

    engine.setLive(false);
    expect(fixture.stopped()).toBe(1);
  });

  it('releases its watches when disposed', async () => {
    // A leaked watch keeps the whole engine reachable from a backend subscription — the shape of
    // leak that only ever shows up as an app that gets slower the longer it runs.
    const fixture = watchableFixture('Post');
    const registry = new PluginRegistry({ seeds: [fixture.seed], layouts });
    const engine = new GraphEngine({
      spec: { seeds: { source: 'test' }, layout: { type: 'grid' } },
      registry,
      context: fixture.context,
    });
    await engine.start();

    engine.dispose();

    expect(fixture.stopped()).toBe(1);
  });
});

describe('warnings', () => {
  /** A layout that complains on demand, so the engine's handling of what it says is under test. */
  function complaining(message: () => string | null) {
    return {
      grid: () => ({
        id: 'grid',
        init(inputNodes: { nodes: { id: string }[] }) {
          const said = message();
          return {
            positions: new Map(inputNodes.nodes.map((n, i) => [n.id, { x: i * 10, y: 0 }])),
            ...(said ? { warnings: [said] } : {}),
          };
        },
      }),
    };
  }

  it('retires a layout warning once a later arrangement no longer makes it', async () => {
    // The bug this pins: a complaint true of an empty canvas stayed on screen after the first drag
    // made it false. A layout warning describes the arrangement *as it is now*, so a later
    // arrangement supersedes it — otherwise a reader cannot tell a live warning from a spent one.
    let say: string | null = 'nothing carries a position';
    const registry = new PluginRegistry({ seeds: [seedOf(2)], layouts: complaining(() => say) });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);

    await engine.start();
    expect(engine.getStatus().warnings).toContain('nothing carries a position');

    say = null;
    engine.relayout();

    expect(engine.getStatus().warnings).toEqual([]);
  });

  it('keeps an expander warning across a re-layout, because an event does not un-happen', async () => {
    // The other half of the rule. A query that failed stays failed; only the layout's description of
    // the current arrangement is superseded by a new one.
    const registry = new PluginRegistry({
      seeds: [seedOf(1)],
      expanders: [
        {
          id: 'broken',
          kinds: ['entity'],
          async expand() {
            throw new Error('backend unavailable');
          },
        },
      ],
      layouts: complaining(() => null),
    });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    await engine.expand('seed-0');

    engine.relayout();

    expect(engine.getStatus().warnings.join(' ')).toContain('backend unavailable');
  });
});

describe('how much of the graph a load covers', () => {
  /** Every status the engine published while `run` was in flight, in order. */
  async function statusesDuring(engine: GraphEngine, run: () => Promise<void>) {
    const seen: { loading: boolean; reloading: boolean }[] = [];
    const stop = engine.subscribe((reason) => {
      if (reason !== 'status') return;
      const { loading, reloading } = engine.getStatus();
      seen.push({ loading, reloading });
    });
    await run();
    stop();
    return seen;
  }

  it('reports a start as a reload, and clears both flags when it settles', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(1)], expanders: [fanoutExpander(2)], layouts });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { defaultDepth: 1 } },
      registry,
    );

    const seen = await statusesDuring(engine, () => engine.start());

    expect(seen.some((s) => s.reloading)).toBe(true);
    expect(engine.getStatus()).toMatchObject({ loading: false, reloading: false });
  });

  it('holds the reload flag across the whole start, not just the seed load', async () => {
    // The gap this pins: seeds and auto-expansion are two loads, and the count released between them
    // published a settled frame in the middle of a start. A renderer reading that puts its "nothing
    // to show" state up over a graph that is still arriving.
    const registry = new PluginRegistry({ seeds: [seedOf(1)], expanders: [fanoutExpander(2)], layouts });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { defaultDepth: 2 } },
      registry,
    );

    const seen = await statusesDuring(engine, () => engine.start());

    // Settling happens once, at the end — nowhere in the middle.
    expect(seen.filter((s) => !s.loading)).toHaveLength(1);
    expect(seen.at(-1)).toEqual({ loading: false, reloading: false });
  });

  it('reports an expansion as loading but not as a reload', async () => {
    // An expansion lands beside a graph that stays on screen and stays usable, which is the whole
    // distinction: nothing already drawn is being replaced, so it must not read as a reload.
    const registry = new PluginRegistry({ seeds: [seedOf(1)], expanders: [fanoutExpander(2)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();

    const seen = await statusesDuring(engine, () => engine.expand('seed-0'));

    expect(seen.some((s) => s.loading)).toBe(true);
    expect(seen.some((s) => s.reloading)).toBe(false);
  });

  it('reports a refresh as loading but not as a reload', async () => {
    // Same reasoning, and it matters more here: a refresh can arrive from a subscription while
    // somebody is reading, and treating that as a reload would dim the graph under them.
    const registry = new PluginRegistry({ seeds: [seedOf(2)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();

    const seen = await statusesDuring(engine, () => engine.refresh());

    expect(seen.some((s) => s.loading)).toBe(true);
    expect(seen.some((s) => s.reloading)).toBe(false);
  });
});

describe('the scene stays consistent with what is drawn', () => {
  it('re-indexes after a pin, so a dragged node is hittable where it was dropped', async () => {
    // The bug this pins down: `pin` moved the node visually and left the spatial index holding its
    // old position, so hover and a second drag both missed it. Invisible under force layout, which
    // re-indexes on the next tick; permanent under a layout that computes once.
    const registry = new PluginRegistry({ seeds: [seedOf(2)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    engine.resize(800, 600);

    engine.pin('seed-0', { x: 400, y: 400 });

    expect(engine.index.hitTest({ x: 400, y: 400 })).toContain('seed-0');
    expect(engine.index.hitTest({ x: 0, y: 0 })).not.toContain('seed-0');
  });

  it('re-indexes when a pin is released', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(1)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    engine.resize(800, 600);

    engine.pin('seed-0', { x: 250, y: 250 });
    engine.pin('seed-0', null);

    expect(engine.index.hitTest({ x: 250, y: 250 })).toContain('seed-0');
  });

  it('sizes the hit area from the node style rather than a fixed radius', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(1)], layouts });
    const engine = engineWith(
      {
        seeds: { source: 'test' },
        layout: { type: 'grid' },
        nodeStyle: [{ style: { size: 40 } }],
      },
      registry,
    );
    await engine.start();
    engine.resize(800, 600);
    engine.pin('seed-0', { x: 0, y: 0 });

    // Inside a 40px node, outside the 18px radius this used to hardcode.
    expect(engine.index.hitTest({ x: 30, y: 0 })).toContain('seed-0');
    expect(engine.index.hitTest({ x: 80, y: 0 })).not.toContain('seed-0');
  });
});

describe('framing', () => {
  it('applies a fit that was asked for before the surface had been measured', async () => {
    // The bug: `start()` requests a fit, but a renderer has not measured itself yet, and
    // `Viewport.fit` cannot frame into a zero-sized box. The request was dropped, the camera stayed
    // at the origin, and every deterministic layout ended up in the top-left corner.
    const registry = new PluginRegistry({ seeds: [seedOf(6)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);

    await engine.start();
    expect(engine.viewport.get()).toMatchObject({ x: 0, y: 0, zoom: 1 });

    engine.resize(800, 600);

    const camera = engine.viewport.get();
    expect(camera.x === 0 && camera.y === 0).toBe(false);
  });

  it('centres the content it framed', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(6)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    engine.resize(800, 600);

    const positions = [...engine.getPositions().values()];
    const midX = (Math.min(...positions.map((p) => p.x)) + Math.max(...positions.map((p) => p.x))) / 2;
    const midY = (Math.min(...positions.map((p) => p.y)) + Math.max(...positions.map((p) => p.y))) / 2;
    const onScreen = engine.viewport.toScreen({ x: midX, y: midY });

    expect(onScreen.x).toBeCloseTo(400, 0);
    expect(onScreen.y).toBeCloseTo(300, 0);
  });

  it('does not re-frame on an ordinary resize, which would yank the camera mid-exploration', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(4)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    engine.resize(800, 600);

    engine.behaviourContext().pan(120, 90);
    const panned = { ...engine.viewport.get() };
    engine.resize(820, 610);

    expect(engine.viewport.get().x).toBe(panned.x);
    expect(engine.viewport.get().y).toBe(panned.y);
  });

  it('frames on demand', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(4)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    engine.resize(800, 600);
    engine.behaviourContext().pan(500, 500);

    engine.fit();

    expect(engine.viewport.get().x).not.toBe(500);
  });
});

describe('hit areas follow what is drawn', () => {
  it('picks a card across its whole box, not a dot in the middle', async () => {
    // The bug: hit size was read off the raw style rules, and a card sets `width`, never `size` — so
    // it fell through to the default and gave a 170px card an 18px grab spot in its centre.
    const registry = new PluginRegistry({ seeds: [seedOf(1)], layouts });
    const engine = engineWith(
      {
        seeds: { source: 'test' },
        layout: { type: 'grid' },
        nodeStyle: [{ style: { shape: 'card', width: 170, height: 120 } }],
      },
      registry,
    );
    await engine.start();
    engine.resize(800, 600);
    engine.pin('seed-0', { x: 0, y: 0 });

    // Anywhere inside the box.
    expect(engine.index.hitTest({ x: 80, y: 55 })).toContain('seed-0');
    expect(engine.index.hitTest({ x: -80, y: -55 })).toContain('seed-0');
    // And nowhere outside it — a circle of the same reach would have claimed this.
    expect(engine.index.hitTest({ x: 0, y: 75 })).not.toContain('seed-0');
  });

  it('keeps a circular hit area for ordinary marks', async () => {
    const registry = new PluginRegistry({ seeds: [seedOf(1)], layouts });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, nodeStyle: [{ style: { size: 20 } }] },
      registry,
    );
    await engine.start();
    engine.resize(800, 600);
    engine.pin('seed-0', { x: 0, y: 0 });

    expect(engine.index.hitTest({ x: 18, y: 0 })).toContain('seed-0');
    expect(engine.index.hitTest({ x: 40, y: 0 })).not.toContain('seed-0');
  });

  it('does not let a wide card swallow the node beside it', async () => {
    // On a canvas cards sit close together, and a click landing on the wrong one is worse than a click
    // landing on nothing.
    const registry = new PluginRegistry({ seeds: [seedOf(2)], layouts });
    const engine = engineWith(
      {
        seeds: { source: 'test' },
        layout: { type: 'grid' },
        nodeStyle: [{ style: { shape: 'card', width: 100, height: 60 } }],
      },
      registry,
    );
    await engine.start();
    engine.resize(800, 600);
    engine.pin('seed-0', { x: 0, y: 0 });
    engine.pin('seed-1', { x: 200, y: 0 });

    expect(engine.index.hitTest({ x: 120, y: 0 })).toEqual([]);
  });
});

describe('edge picking', () => {
  /** A layout that puts two nodes at known places, so an edge's route is predictable. */
  const placed = {
    grid: () => ({
      id: 'grid',
      init(input: { nodes: { id: string }[] }) {
        return {
          positions: new Map(input.nodes.map((node, index) => [node.id, { x: index * 300, y: 0 }])),
        };
      },
    }),
  };

  function linkedSeed(): SeedSource {
    return {
      id: 'linked',
      async seed() {
        return {
          nodes: [
            { id: 'a', kind: 'entity' as const, type: 'Thing', label: 'a' },
            { id: 'b', kind: 'entity' as const, type: 'Thing', label: 'b' },
          ],
          edges: [{ id: 'a-b', source: 'a', target: 'b', type: 'rel' }],
        };
      },
    };
  }

  it('finds an edge by geometry, not by the DOM', async () => {
    // Edges used to be picked by `pointer-events: stroke` on an SVG path, which meant the DOM owned
    // hit-testing for the one thing nodes did not — and a canvas renderer could never have supported
    // clicking one.
    const registry = new PluginRegistry({ seeds: [linkedSeed()], layouts: placed });
    const engine = engineWith(
      { seeds: { source: 'linked' }, layout: { type: 'grid' }, edgeStyle: [{ style: { curve: 'straight' } }] },
      registry,
    );
    await engine.start();
    engine.resize(800, 600);

    expect(engine.hitTestEdge({ x: 150, y: 0 })).toBe('a-b');
    expect(engine.hitTestEdge({ x: 150, y: 200 })).toBeNull();
  });

  it('measures against the curve a bowed edge actually follows', async () => {
    const registry = new PluginRegistry({ seeds: [linkedSeed()], layouts: placed });
    const engine = engineWith(
      { seeds: { source: 'linked' }, layout: { type: 'grid' }, edgeStyle: [{ style: { curve: 'arc' } }] },
      registry,
    );
    await engine.start();
    engine.resize(800, 600);

    const route = engine.getEdgeGeometry().get('a-b');
    expect(route?.control).toBeDefined();
    // On the curve, at its own midpoint.
    expect(engine.hitTestEdge(route!.mid)).toBe('a-b');
  });

  it('re-routes when nodes move, so picking follows the drawing', async () => {
    const registry = new PluginRegistry({ seeds: [linkedSeed()], layouts: placed });
    const engine = engineWith({ seeds: { source: 'linked' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    engine.resize(800, 600);
    const before = engine.getEdgeGeometry().get('a-b')!.to;

    engine.pin('b', { x: 0, y: 400 });

    expect(engine.getEdgeGeometry().get('a-b')!.to).not.toEqual(before);
  });

  it('stops short of the target so an arrowhead lands on the node, not under it', async () => {
    const registry = new PluginRegistry({ seeds: [linkedSeed()], layouts: placed });
    const engine = engineWith(
      { seeds: { source: 'linked' }, layout: { type: 'grid' }, nodeStyle: [{ style: { size: 30 } }] },
      registry,
    );
    await engine.start();
    engine.resize(800, 600);

    // Target sits at x=300; the route must end before it.
    expect(engine.getEdgeGeometry().get('a-b')!.to.x).toBeLessThan(300 - 30);
  });

  /*
    Dragging one end of a connection onto another card.

    The overlay is how that gesture is *seen*: the write goes round a peer-to-peer data layer and
    comes back through a re-seed, so without this the endpoint stays pinned to the card it came from
    for the whole drag and the gesture looks like it only ever offered that card's own four sides —
    which is exactly how it was reported.
  */
  function threeSeed(): SeedSource {
    return {
      id: 'linked',
      async seed() {
        return {
          nodes: ['a', 'b', 'c'].map((id) => ({ id, kind: 'entity' as const, type: 'Thing', label: id })),
          edges: [{ id: 'a-b', source: 'a', target: 'b', type: 'rel' }],
        };
      },
    };
  }

  async function threeNodeEngine() {
    const registry = new PluginRegistry({ seeds: [threeSeed()], layouts: placed });
    const engine = engineWith(
      { seeds: { source: 'linked' }, layout: { type: 'grid' }, edgeStyle: [{ style: { curve: 'straight' } }] },
      registry,
    );
    await engine.start();
    engine.resize(800, 600);
    return engine;
  }

  it('routes to the endpoint an overlay names, so a re-attachment can be previewed', async () => {
    const engine = await threeNodeEngine();
    // b sits at x=300, c at x=600.
    const before = engine.getEdgeGeometry().get('a-b')!.to.x;

    engine.setEdgeOverlay(new Map([['a-b', { target: 'c' }]]));

    expect(engine.getEdgeGeometry().get('a-b')!.to.x).toBeGreaterThan(before);
    // The claim itself is untouched — a released drag whose write fails leaves nothing to undo.
    expect(engine.store.edge('a-b')?.target).toBe('b');
  });

  it('keeps the stored endpoint when the overlay names an empty one', async () => {
    // How the anchor half of the same gesture says "not over another card": the field is present and
    // empty rather than absent, so merging one patch into the next cannot resurrect a stale landing.
    const engine = await threeNodeEngine();
    const before = engine.getEdgeGeometry().get('a-b')!.to;

    engine.setEdgeOverlay(new Map([['a-b', { target: '', targetAnchor: '' }]]));

    expect(engine.getEdgeGeometry().get('a-b')!.to).toEqual(before);
  });

  it('draws an end to a loose point, so dragging one is smooth rather than stepped', async () => {
    // A card has four sides and a canvas has however many cards, so an end that can only ever be on
    // one of those moves in jumps however finely the pointer does. The point IS the end here — no
    // clearance, or the line would trail the cursor by a gap that reads as lag.
    const engine = await threeNodeEngine();

    engine.setEdgeOverlay(new Map([['a-b', { targetX: 137, targetY: 42 }]]));

    expect(engine.getEdgeGeometry().get('a-b')!.to).toEqual({ x: 137, y: 42 });
  });

  it('ignores a pinned side at a loose end', async () => {
    // The fields still say `targetAnchor` while the drag is under way; honouring it would send the
    // line off north from wherever the cursor happens to be.
    const engine = await threeNodeEngine();

    engine.setEdgeOverlay(new Map([['a-b', { targetAnchor: 'n', targetX: 137, targetY: 42 }]]));

    expect(engine.getEdgeGeometry().get('a-b')!.to).toEqual({ x: 137, y: 42 });
  });

  it('needs both halves of a point before it treats an end as loose', async () => {
    const engine = await threeNodeEngine();
    const before = engine.getEdgeGeometry().get('a-b')!.to;

    engine.setEdgeOverlay(new Map([['a-b', { targetX: 137 }]]));

    expect(engine.getEdgeGeometry().get('a-b')!.to).toEqual(before);
  });

  it('honours an overlaid source as well as a target', async () => {
    const engine = await threeNodeEngine();
    const before = engine.getEdgeGeometry().get('a-b')!.from.x;

    engine.setEdgeOverlay(new Map([['a-b', { source: 'c' }]]));

    expect(engine.getEdgeGeometry().get('a-b')!.from.x).toBeGreaterThan(before);
  });
});

describe('re-tuning a layout', () => {
  /*
    A layout is constructed with its options and holds them, so reusing a live instance whenever the
    type happened to match meant a spec that re-tuned a layout was ignored. Everything downstream
    looked right — the spec updated, `relayout` ran, positions were reapplied — and nothing moved.

    It presented as a layout picker that worked from every layout except the one already in use, and
    it would have silently swallowed any template changing `levelGap` or `columns` on its own.
  */
  const spaced = {
    spaced: (options?: { gap?: number }) => ({
      id: 'spaced',
      init(input: { nodes: { id: string }[] }) {
        const gap = options?.gap ?? 10;
        return { positions: new Map(input.nodes.map((node, index) => [node.id, { x: index * gap, y: 0 }])) };
      },
    }),
  };

  it('rebuilds the layout when only its options change', async () => {
    const plugins = new PluginRegistry({ seeds: [seedOf(3)], layouts: spaced });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'spaced', options: { gap: 10 } } }, plugins);
    await engine.start();
    expect(engine.getPositions().get('seed-2')?.x).toBe(20);

    engine.setSpec({ seeds: { source: 'test' }, layout: { type: 'spaced', options: { gap: 50 } } });
    engine.relayout();
    expect(engine.getPositions().get('seed-2')?.x).toBe(100);
  });

  it('keeps the live layout when nothing about it changed', async () => {
    let built = 0;
    const counted = {
      counted: () => {
        built += 1;
        return {
          id: 'counted',
          init: (input: { nodes: { id: string }[] }) => ({
            positions: new Map(input.nodes.map((node, index) => [node.id, { x: index, y: 0 }])),
          }),
        };
      },
    };
    const plugins = new PluginRegistry({ seeds: [seedOf(3)], layouts: counted });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'counted' } }, plugins);
    await engine.start();
    const afterStart = built;

    engine.relayout();
    // A warm layout is the whole reason expansion does not make the map jump; rebuilding on every
    // call would throw that away.
    expect(built).toBe(afterStart);
  });
});

describe('a layout that is still settling', () => {
  /**
   * Starts compact and spreads a long way over its next few ticks — a force simulation in miniature,
   * and the shape that tells a camera which follows from one that frames once and stops.
   */
  function drifting() {
    return {
      drift: () => {
        let tick = 0;
        let nodes: { id: string }[] = [];
        const place = () => new Map(nodes.map((node, index) => [node.id, { x: index * 400 * tick, y: 0 }]));
        return {
          id: 'drift',
          init(input: { nodes: { id: string }[] }) {
            nodes = input.nodes;
            tick = 0;
            return { positions: place(), running: true };
          },
          tick() {
            tick += 1;
            return { positions: place(), running: tick < 4 };
          },
        };
      },
    };
  }

  /*
    Fitting once at `init` frames where a simulation *starts*, and it then spends a second or two
    spreading out from under the camera. That reads as the graph wandering off into a corner, which is
    a fair description of what has happened: the camera stopped following it.
  */
  it('still has the graph on screen once the layout settles', async () => {
    const plugins = new PluginRegistry({ seeds: [seedOf(4)], layouts: drifting() });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'drift' } }, plugins);
    engine.resize(800, 600);
    await engine.start();
    await new Promise((resolve) => setTimeout(resolve, 150));

    const view = engine.viewport.visibleBounds();
    for (const [id, at] of engine.getPositions()) {
      expect(at.x, `${id} is off screen`).toBeGreaterThanOrEqual(view.minX);
      expect(at.x, `${id} is off screen`).toBeLessThanOrEqual(view.maxX);
    }
  });

  it('reports what a layout could not do, rather than leaving it to look like nothing happened', async () => {
    const plugins = new PluginRegistry({
      seeds: [seedOf(2)],
      layouts: {
        picky: () => ({
          id: 'picky',
          init: (input: { nodes: { id: string }[] }) => ({
            positions: new Map(input.nodes.map((node) => [node.id, { x: 0, y: 0 }])),
            warnings: ['nothing to read'],
          }),
        }),
      },
    });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'picky' } }, plugins);
    await engine.start();

    expect(engine.getStatus().warnings).toContain('nothing to read');
  });
});

describe('whether being pinned is worth showing', () => {
  /*
    A held node is worth marking because the layout would otherwise move it. Under a layout that reads
    positions from the data there is nothing to be held against — every node is placed by definition —
    so the same mark lands on all of them and says nothing, which reads as every card being in some
    special state rather than as none of them being.
  */
  const layouts = {
    derived: () => ({
      id: 'derived',
      init: (input: { nodes: { id: string }[] }) => ({
        positions: new Map(input.nodes.map((node, index) => [node.id, { x: index, y: 0 }])),
      }),
    }),
    fromData: () => ({
      id: 'fromData',
      derivesPositions: false,
      init: (input: { nodes: { id: string }[] }) => ({
        positions: new Map(input.nodes.map((node, index) => [node.id, { x: index, y: 0, fixed: true }])),
      }),
    }),
  };

  it('is worth showing under a layout that works out where things go', async () => {
    const plugins = new PluginRegistry({ seeds: [seedOf(2)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'derived' } }, plugins);
    await engine.start();
    expect(engine.pinningIsMeaningful()).toBe(true);
  });

  it('is not, under a layout that reads them from the data', async () => {
    const plugins = new PluginRegistry({ seeds: [seedOf(2)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'fromData' } }, plugins);
    await engine.start();
    expect(engine.pinningIsMeaningful()).toBe(false);
  });
});

describe('a settled layout that is given a reason to move', () => {
  /*
    A force simulation re-energises itself when a node is held or released — that is what makes the
    rest of a graph flow around the one being dragged. The engine stops polling once a layout reports
    itself settled, so without resuming it the reheat went nowhere: the dragged node moved and nothing
    else responded, which makes a force layout look deterministic and makes pinning look inert.
  */
  function reheating() {
    return {
      reheat: () => {
        // `energy` settles and can be topped up; `moved` only ever counts up, so "it started moving
        // again" is distinguishable from "it moved the same amount a second time".
        let energy = 3;
        let moved = 0;
        let nodes: { id: string }[] = [];
        const place = () => new Map(nodes.map((node) => [node.id, { x: moved * 10, y: 0 }]));
        return {
          id: 'reheat',
          init(input: { nodes: { id: string }[] }) {
            nodes = input.nodes;
            return { positions: place(), running: false };
          },
          tick() {
            energy += 1;
            moved += 1;
            return { positions: place(), running: energy < 3 };
          },
          fix() {
            energy = 0;
          },
        };
      },
    };
  }

  it('starts moving again when a node is pinned', async () => {
    const plugins = new PluginRegistry({ seeds: [seedOf(2)], layouts: reheating() });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'reheat' } }, plugins);
    await engine.start();
    expect(engine.getPositions().get('seed-0')?.x).toBe(0);

    engine.pin('seed-0', { x: 500, y: 500 });
    await new Promise((resolve) => setTimeout(resolve, 100));

    // The layout kept being polled after the pin, rather than the reheat going nowhere.
    expect(engine.getPositions().get('seed-1')?.x).toBeGreaterThan(0);
  });

  it('starts moving again when one is released', async () => {
    const plugins = new PluginRegistry({ seeds: [seedOf(2)], layouts: reheating() });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'reheat' } }, plugins);
    await engine.start();

    engine.setPinned(['seed-0'], true);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const held = engine.getPositions().get('seed-1')?.x ?? 0;

    engine.setPinned(['seed-0'], false);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(engine.getPositions().get('seed-1')?.x).toBeGreaterThan(held);
  });
});

/**
 * An optimistic edit has to reach everything a node's data decides, not only the drawing.
 *
 * A card is drawn from its style, *picked* by the spatial index, and its edges are routed to its
 * border — all three resolved from the same rules. Overlay only the drawing and a resized card is
 * clicked at its old size and has arrows pointing at where it used to end, until something else
 * forces a re-read. That is what this pins.
 */
describe('the pending connection', () => {
  async function connecting(spec?: { edgeStyle?: unknown }) {
    const registry = new PluginRegistry({ seeds: [seedOf(1)], expanders: [fanoutExpander(0)], layouts });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { defaultDepth: 0 }, ...spec } as Parameters<
        typeof GraphEngine.prototype.setSpec
      >[0],
      registry,
    );
    await engine.start();
    return engine;
  }

  /**
   * Two seeds, so there is something to land on, and far enough apart to mean it.
   *
   * The shared `grid` stub spaces nodes ten apart, which is inside their own clearance — every
   * attachment then lands behind the node it belongs to, and an assertion that the endpoint moved
   * off the centre passes on nonsense. Its own layout rather than a wider shared one, so no other
   * test's positions move.
   */
  async function connectingTwo() {
    const spread = {
      grid: () => ({
        id: 'grid',
        init(input: { nodes: { id: string }[] }) {
          return { positions: new Map(input.nodes.map((node, index) => [node.id, { x: index * 400, y: 0 }])) };
        },
      }),
    };
    const registry = new PluginRegistry({ seeds: [seedOf(2)], expanders: [fanoutExpander(0)], layouts: spread });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { defaultDepth: 0 } },
      registry,
    );
    await engine.start();
    return engine;
  }

  it('is nothing at all until a gesture is running', async () => {
    const engine = await connecting();

    expect(engine.getPendingConnection()).toBeNull();
  });

  it('starts on the source rather than under it', async () => {
    // The reported symptom: the line came out of the middle of the card it was dragged from, because
    // the source's own clearance was never applied. `seed-0` is at the origin under the grid layout.
    const engine = await connecting();
    engine.behaviourContext().drawConnection('seed-0', { x: 400, y: 0 });

    const route = engine.getPendingConnection()!;

    expect(route.from.x).toBeGreaterThan(0);
    expect(route.from.x).toBeLessThan(400);
  });

  it('ends exactly at the pointer over empty canvas, which is not a node', async () => {
    // The asymmetry that is deliberate: there is no shape at the far end to stop short of, so a
    // target clearance there would leave the arrowhead hanging a node's width from the cursor.
    const engine = await connecting();
    engine.behaviourContext().drawConnection('seed-0', { x: 400, y: 120 });

    expect(engine.getPendingConnection()!.to).toEqual({ x: 400, y: 120 });
  });

  it('ends on a card it is over, not at the point inside it', async () => {
    /*
      The far end stops being the pointer once the drag is over something it could connect to, and
      becomes the target's own edge — exactly what a real edge does, so what is drawn and what lands
      are the same. Without it the arrowhead sat wherever the cursor was, which for anyone aiming at
      a card is somewhere in its middle.

      `seed-0` sits at the origin and `seed-1` well to its right, so the pointer is put on the second
      one's centre — the worst case, and the one somebody aiming at a card actually produces.
    */
    const engine = await connectingTwo();
    const landing = engine.getPositions().get('seed-1')!;
    engine.behaviourContext().drawConnection('seed-0', { x: landing.x, y: landing.y });

    const route = engine.getPendingConnection()!;

    // Short of the centre it was given, and still beyond the source: on the near side of the card,
    // which is where the arrowhead belongs. Approaching horizontally, it keeps the target's own y.
    expect(route.to.x).toBeLessThan(landing.x);
    expect(route.to.x).toBeGreaterThan(route.from.x);
    expect(route.to.y).toBe(landing.y);
  });

  it('follows the pointer again over the card it came from', async () => {
    // Dragging out of an edge and back is how the gesture is cancelled by hand, so there is nothing
    // to snap to — `connectionTarget` refuses the source, and the same refusal decides the drop.
    const engine = await connectingTwo();
    const source = engine.getPositions().get('seed-0')!;

    engine.behaviourContext().drawConnection('seed-0', { x: source.x, y: source.y });

    expect(engine.getPendingConnection()!.to).toEqual({ x: source.x, y: source.y });
  });

  it('is drawn with the shape the graph draws its edges with', async () => {
    // What stops it changing shape on the drop. A rule with no `when` applies to the placeholder the
    // style is resolved against, which is the right answer: what an edge with nothing said about it
    // yet would look like.
    const engine = await connecting({ edgeStyle: [{ style: { curve: 'step' } }] });
    engine.behaviourContext().drawConnection('seed-0', { x: 400, y: 120 });

    const route = engine.getPendingConnection()!;

    expect(route.curve).toBe('step');
    expect(route.elbows).toBeDefined();
  });

  it('goes away when the gesture does', async () => {
    const engine = await connecting();
    engine.behaviourContext().drawConnection('seed-0', { x: 400, y: 0 });

    engine.behaviourContext().drawConnection(null);

    expect(engine.getPendingConnection()).toBeNull();
  });
});

/**
 * Opening an edge's route for editing, and what that does to the node selection.
 *
 * The two are alternatives rather than layers: a canvas showing a selected card's connect dots *and*
 * a selected line's waypoint grips at once is two sets of handles a few pixels apart, with a press
 * that could plausibly mean either.
 */
describe('selecting an edge', () => {
  async function canvas() {
    const registry = new PluginRegistry({ seeds: [seedOf(2)], expanders: [fanoutExpander(0)], layouts });
    const engine = engineWith(
      { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { defaultDepth: 0 } },
      registry,
    );
    await engine.start();
    return engine;
  }

  it('opens one route and closes it again', async () => {
    const engine = await canvas();

    engine.selectEdge('some-edge');
    expect(engine.getSelectedEdge()).toBe('some-edge');

    engine.selectEdge(null);
    expect(engine.getSelectedEdge()).toBeNull();
  });

  it('closes an open route when a node is selected', async () => {
    const engine = await canvas();
    engine.selectEdge('some-edge');

    engine.select(['seed-0']);

    expect(engine.getSelectedEdge()).toBeNull();
  });

  it('closes it on a background click, which selects nothing', async () => {
    // `select([])` is what a click on empty canvas does, and "nothing is selected" has to include
    // the line — otherwise its grips outlive the click that was meant to put them away.
    const engine = await canvas();
    engine.selectEdge('some-edge');

    engine.select([]);

    expect(engine.getSelectedEdge()).toBeNull();
  });

  it('clears a selected card', async () => {
    const engine = await canvas();
    engine.select(['seed-0']);

    engine.selectEdge('some-edge');

    expect(engine.getSelection()).toEqual([]);
  });

  it('says nothing about nodes when no node was selected', async () => {
    /*
      The bug this exists for. `selectionChange` means "these nodes are selected now", and firing it
      because an *edge* was clicked says something untrue: a host reading an empty list as "nothing
      is selected, clear the panel" is right to, and would be acting on a change that never
      happened. The workshop canvas does exactly that, which is how it was found.
    */
    const events: string[] = [];
    const registry = new PluginRegistry({ seeds: [seedOf(2)], expanders: [fanoutExpander(0)], layouts });
    const engine = new GraphEngine({
      spec: { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { defaultDepth: 0 } },
      registry,
      context,
      onEvent: (event) => events.push(event.type),
    });
    await engine.start();
    events.length = 0;

    engine.selectEdge('some-edge');

    expect(events).not.toContain('selectionChange');
  });

  it('does say so when a card really was deselected by it', async () => {
    const events: { type: string; ids?: string[] }[] = [];
    const registry = new PluginRegistry({ seeds: [seedOf(2)], expanders: [fanoutExpander(0)], layouts });
    const engine = new GraphEngine({
      spec: { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { defaultDepth: 0 } },
      registry,
      context,
      onEvent: (event) => events.push(event as { type: string; ids?: string[] }),
    });
    await engine.start();
    engine.select(['seed-0']);
    events.length = 0;

    engine.selectEdge('some-edge');

    expect(events).toEqual([{ type: 'selectionChange', ids: [] }]);
  });
});

describe('a selection that did not change', () => {
  /** An engine over two seeded nodes, reporting every event it emits. */
  async function reporting() {
    const events: { type: string; ids?: string[] }[] = [];
    const registry = new PluginRegistry({ seeds: [seedOf(2)], expanders: [fanoutExpander(0)], layouts });
    const engine = new GraphEngine({
      spec: { seeds: { source: 'test' }, layout: { type: 'grid' }, expansion: { defaultDepth: 0 } },
      registry,
      context,
      onEvent: (event) => events.push(event as { type: string; ids?: string[] }),
    });
    await engine.start();
    events.length = 0;
    return { engine, events };
  }

  it('says nothing at all', async () => {
    /*
      A marquee recomputes the selection on every pointer move, so an unguarded `select` turned one
      sweep across empty canvas into a hundred identical `selectionChange` events — and the workshop
      canvas mirrors its selection into the address, so each of those was a `replaceState`.
    */
    const { engine, events } = await reporting();
    engine.select(['seed-0']);
    expect(events).toHaveLength(1);

    engine.select(['seed-0']);
    engine.select(['seed-0']);
    expect(events).toHaveLength(1);
  });

  it('compares by membership rather than by order', async () => {
    const { engine, events } = await reporting();
    engine.select(['seed-0', 'seed-1']);
    events.length = 0;

    engine.select(['seed-1', 'seed-0']);

    expect(events).toEqual([]);
  });

  it('still reports a real change', async () => {
    const { engine, events } = await reporting();
    engine.select(['seed-0']);
    events.length = 0;

    engine.select(['seed-0', 'seed-1']);
    engine.select([]);

    expect(events.map((event) => event.ids)).toEqual([['seed-0', 'seed-1'], []]);
  });

  it('still closes an open route when the node selection is unchanged', async () => {
    // Clicking the card that is already selected has to put a line's grips away, and the early
    // return for "nothing changed" is exactly where that would have been dropped.
    const { engine } = await reporting();
    engine.select(['seed-0']);
    engine.selectEdge('some-edge');
    engine.select(['seed-0']);

    expect(engine.getSelectedEdge()).toBeNull();
    expect(engine.getSelection()).toEqual(['seed-0']);
  });
});

describe('restarting the same graph keeps the arrangement', () => {
  it('keeps positions, pins and the selection when the seeds return the nodes on screen', async () => {
    /*
      A spec change restarts the graph, and a restart reset everything before reading the seeds —
      so a canvas whose pending list moved as a pass settled restarted every few seconds, every
      card snapped back, and a card being dragged fell out of the hand holding it. What decides is
      what the seeds return: the same nodes is the same graph with newer data, which is a refresh.
    */
    const seed = mutableSeed(['seed-0', 'seed-1']);
    const registry = new PluginRegistry({ seeds: [seed], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    engine.resize(800, 600);
    engine.pin('seed-0', { x: 123, y: 456 });
    engine.select(['seed-1']);

    seed.rows.push('seed-2');
    await engine.start();

    expect(engine.store.nodeCount).toBe(3);
    expect(engine.getPositions().get('seed-0')).toMatchObject({ x: 123, y: 456 });
    expect(engine.isPinned('seed-0')).toBe(true);
    expect(engine.getSelection()).toEqual(['seed-1']);
  });

  it('drops a data key the seeds stopped writing', async () => {
    /*
      The canvas seed writes `pending: true` only while a card is a suggestion. Accepting one
      restarted the graph with the key absent, the restart merged into the node on screen, and the
      old `true` survived — the card stayed faded until the graph was remounted.
    */
    let pending = true;
    const seed: SeedSource = {
      id: 'test',
      async seed() {
        return {
          nodes: [
            {
              id: 'card',
              kind: 'entity' as const,
              type: 'Thing',
              label: 'card',
              data: (pending ? { pending: true } : {}) as Record<string, GraphValue>,
            },
          ],
          edges: [],
        };
      },
    };
    const registry = new PluginRegistry({ seeds: [seed], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    expect(engine.store.node('card')?.data).toEqual({ pending: true });

    pending = false;
    await engine.start();
    expect(engine.store.node('card')?.data).toEqual({});

    pending = true;
    await engine.refresh();
    pending = false;
    await engine.refresh();
    expect(engine.store.node('card')?.data?.pending).toBeUndefined();
  });

  it('starts clean when the seeds return a different graph', async () => {
    const seed = mutableSeed(['seed-0', 'seed-1']);
    const registry = new PluginRegistry({ seeds: [seed], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    engine.resize(800, 600);
    engine.pin('seed-0', { x: 123, y: 456 });

    seed.rows = ['other-0', 'other-1'];
    await engine.start();

    expect(engine.store.hasNode('seed-0')).toBe(false);
    expect(engine.store.nodeCount).toBe(2);
    expect(engine.isPinned('seed-0')).toBe(false);
  });
});

/**
 * Folding, at the engine level.
 *
 * The unit tests in `fold.test.ts` decide *what* a fold hides; these decide what the scene does about
 * it — that hidden means unplaced, unrouted and unhittable all at once, that unfolding puts a card
 * back where it was rather than wherever a layout would now put it, and that a live canvas cannot
 * leak a fold's contents back onto the screen the next time its data changes.
 */
describe('GraphEngine folding', () => {
  /** `chain` → `branch` → `leaf`, plus a `loose` card connected to nothing. */
  function chainSeed(): SeedSource {
    const ids = ['chain', 'branch', 'leaf', 'loose'];
    return {
      id: 'test',
      async seed() {
        return {
          nodes: ids.map((id) => ({ id, kind: 'entity' as const, type: 'Thing', label: id })),
          edges: [
            { id: 'chain->branch', source: 'chain', target: 'branch', type: 'rel' },
            { id: 'branch->leaf', source: 'branch', target: 'leaf', type: 'rel' },
          ],
        };
      },
    };
  }

  /** `parent` → `shared` ← `other`, plus `parent` → `own`: one card a fold may take, one it may not. */
  function sharedSeed(): SeedSource {
    const ids = ['parent', 'other', 'shared', 'own'];
    return {
      id: 'test',
      async seed() {
        return {
          nodes: ids.map((id) => ({ id, kind: 'entity' as const, type: 'Thing', label: id })),
          edges: [
            { id: 'parent->shared', source: 'parent', target: 'shared', type: 'rel' },
            { id: 'other->shared', source: 'other', target: 'shared', type: 'rel' },
            { id: 'parent->own', source: 'parent', target: 'own', type: 'rel' },
          ],
        };
      },
    };
  }

  async function folded() {
    const registry = new PluginRegistry({ seeds: [chainSeed()], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    return engine;
  }

  it('takes the position off everything under the fold, and leaves the card itself placed', async () => {
    const engine = await folded();

    // Instantly: an animated fold is tested below, and every other case here is about the state it
    // settles in rather than the travel.
    engine.setFolded(['chain'], 0);

    expect(engine.getPositions().has('chain')).toBe(true);
    expect(engine.getPositions().has('branch')).toBe(false);
    expect(engine.getPositions().has('leaf')).toBe(false);
    expect(engine.getPositions().has('loose')).toBe(true);
  });

  it('leaves the cards in the store, so nothing has to be re-queried to unfold', async () => {
    const engine = await folded();

    engine.setFolded(['chain'], 0);

    expect(engine.store.hasNode('branch')).toBe(true);
  });

  it('drops the lines that reached what it hid', async () => {
    const engine = await folded();
    expect(engine.getEdgeGeometry().has('chain->branch')).toBe(true);

    engine.setFolded(['chain'], 0);

    expect(engine.getEdgeGeometry().has('chain->branch')).toBe(false);
    expect(engine.getEdgeGeometry().has('branch->leaf')).toBe(false);
  });

  it('stops a hidden card being picked', async () => {
    const engine = await folded();
    const at = engine.getPositions().get('branch')!;
    expect(engine.index.hitTest({ x: at.x, y: at.y })).toContain('branch');

    engine.setFolded(['chain'], 0);

    expect(engine.index.hitTest({ x: at.x, y: at.y })).not.toContain('branch');
  });

  it('clears a selection nobody can see any more', async () => {
    const engine = await folded();
    engine.select(['branch']);

    engine.setFolded(['chain'], 0);

    expect(engine.getSelection()).not.toContain('branch');
  });

  it('puts a card back exactly where it was', async () => {
    const engine = await folded();
    const before = engine.getPositions().get('branch')!;

    engine.setFolded(['chain'], 0);
    engine.setFolded([], 0);

    expect(engine.getPositions().get('branch')).toEqual(before);
    expect(engine.getEdgeGeometry().has('chain->branch')).toBe(true);
  });

  it('holds the fold across a refresh', async () => {
    const engine = await folded();
    engine.setFolded(['chain'], 0);

    // The case a live canvas makes constantly: new data arrives and the graph is re-read.
    await engine.refresh();

    expect(engine.getPositions().has('branch')).toBe(false);
    expect(engine.foldedCount('chain')).toBe(2);
  });

  it('counts what it is holding', async () => {
    const engine = await folded();

    engine.setFolded(['chain'], 0);

    expect(engine.foldedCount('chain')).toBe(2);
    expect(engine.isFolded('chain')).toBe(true);
    expect(engine.foldedCount('loose')).toBe(0);
  });

  it('says how much a fold would have to leave behind', async () => {
    /*
      The rule a fold lives by is invisible without this number. A card another card still points at
      is never taken — it would be left with a line running to nothing — so folding something with
      two things under it can take one, and the one that stayed reads as a fold that half worked.
    */
    const registry = new PluginRegistry({ seeds: [sharedSeed()], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();

    expect(engine.foldImpact('parent')).toBe(1);
    expect(engine.foldHeldElsewhere('parent')).toBe(1);
    // And the other parent's side of the same fact: it holds the shared card and nothing else.
    expect(engine.foldImpact('other')).toBe(0);
    expect(engine.foldHeldElsewhere('other')).toBe(1);
  });

  it('counts nothing held where nothing is shared', async () => {
    const engine = await folded();

    expect(engine.foldHeldElsewhere('chain')).toBe(0);
    expect(engine.foldHeldElsewhere('leaf')).toBe(0);
  });

  it('offers a fold where one would do something, and not on a leaf', async () => {
    const engine = await folded();

    expect(engine.canFold('chain')).toBe(true);
    expect(engine.canFold('leaf')).toBe(false);
    expect(engine.canFold('loose')).toBe(false);
  });

  it('keeps offering it on the folded card, which is what unfolds it', async () => {
    const engine = await folded();

    engine.setFolded(['chain'], 0);

    expect(engine.canFold('chain')).toBe(true);
  });

  it('brings the contents back beside the fold, not to where they were before it moved', async () => {
    /*
      The two-jump bug. A canvas reads each card's coordinates from its stored placement, and a fold
      carried across the canvas writes new placements for its contents — which take a round trip and
      a re-read to arrive. Unfolding in that window sent every card back to where it was before the
      fold moved, and then the re-read landed and moved them all again. The offset is what the drag
      wrote and what the placement will say, so it is where the card goes.
    */
    const engine = await folded();
    const chain = engine.getPositions().get('chain')!;
    const branch = engine.getPositions().get('branch')!;
    engine.setFolded(['chain'], 0);
    engine.pin('chain', { x: chain.x + 300, y: chain.y + 120 });

    engine.setFolded([], 0);

    expect(engine.getPositions().get('branch')).toMatchObject({ x: branch.x + 300, y: branch.y + 120 });
  });

  it('travels back to the same place, rather than animating to the wrong one', async () => {
    // The same fix on the animated path, where it decides where the travel *ends*.
    vi.useFakeTimers();
    try {
      const engine = await folded();
      const chain = engine.getPositions().get('chain')!;
      const branch = engine.getPositions().get('branch')!;
      engine.setFolded(['chain'], 200);
      vi.advanceTimersByTime(300);
      engine.pin('chain', { x: chain.x + 300, y: chain.y + 120 });

      engine.setFolded([], 200);
      vi.advanceTimersByTime(300);

      expect(engine.getPositions().get('branch')).toMatchObject({ x: branch.x + 300, y: branch.y + 120 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('carries what it is holding, wherever the fold has got to', async () => {
    const engine = await folded();
    const chain = engine.getPositions().get('chain')!;
    const branch = engine.getPositions().get('branch')!;
    engine.setFolded(['chain'], 0);

    // Where the contents are is answered against where the fold is *now*, so a fold that has not
    // moved reports its contents exactly where they were.
    expect(engine.foldedUnder('chain').find((row) => row.id === 'branch')).toEqual({
      id: 'branch',
      x: branch.x,
      y: branch.y,
    });

    engine.pin('chain', { x: chain.x + 50, y: chain.y - 20 });
    const carried = engine.foldedUnder('chain');

    expect(carried).toHaveLength(2);
    expect(carried.find((row) => row.id === 'branch')).toEqual({
      id: 'branch',
      x: branch.x + 50,
      y: branch.y - 20,
    });
    // Idempotent: asking twice is the same answer, so a drag that reports twice cannot double it.
    expect(engine.foldedUnder('chain')).toEqual(carried);
  });

  it('carries what it is holding after an animated fold, not only an instant one', async () => {
    /*
      The path every real fold takes. A travelling card's position is deleted when the travel ends,
      which does not go through the place the offsets are measured — so measuring only the instant
      case left the ordinary one carrying nothing, silently, and only when somebody dragged a fold
      they had made a moment earlier.
    */
    vi.useFakeTimers();
    try {
      const engine = await folded();
      const chain = engine.getPositions().get('chain')!;
      const branch = engine.getPositions().get('branch')!;

      engine.setFolded(['chain'], 200);
      vi.advanceTimersByTime(300);
      engine.pin('chain', { x: chain.x + 40, y: chain.y });

      expect(engine.foldedUnder('chain').find((row) => row.id === 'branch')).toEqual({
        id: 'branch',
        x: branch.x + 40,
        y: branch.y,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('travels, and is gone once it arrives', async () => {
    vi.useFakeTimers();
    try {
      const engine = await folded();
      const chain = engine.getPositions().get('chain')!;

      engine.setFolded(['chain'], 200);

      // Still drawn, at full size, exactly where it was: the first frame of a fold has to leave
      // everything alone, or the card jumps before it travels.
      expect(engine.getPositions().has('branch')).toBe(true);
      expect(engine.foldScale('branch')).toBe(1);

      vi.advanceTimersByTime(100);
      expect(engine.foldScale('branch')).toBeLessThan(1);
      const midway = engine.getPositions().get('branch')!;
      // Travelling towards the card that swallowed it.
      expect(Math.abs(midway.x - chain.x)).toBeLessThan(Math.abs(engine.getPositions().get('loose')!.x - chain.x));

      vi.advanceTimersByTime(200);
      expect(engine.getPositions().has('branch')).toBe(false);
      expect(engine.foldScale('branch')).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * A load that has been replaced has nothing to say about what is on screen now.
 *
 * `refresh` serialises itself, but nothing serialised a `refresh` against a `start` — so switching
 * canvases while a refresh was in flight left the older load to finish afterwards and reconcile its
 * rows into the graph that had replaced it. Rare, silent, and indistinguishable from the backend
 * having answered about the wrong canvas.
 */
describe('a superseded load', () => {
  /** A seed that answers when told to, so two loads can be held open at once. */
  function gatedSeed(): { source: SeedSource; release: (label: string) => void; waiting: () => number } {
    const gates: { label: string; go: () => void }[] = [];
    let current = 'first';
    return {
      waiting: () => gates.length,
      release: (label: string) => {
        const gate = gates.find((g) => g.label === label);
        gate?.go();
      },
      source: {
        id: 'test',
        async seed() {
          const label = current;
          current = 'second';
          await new Promise<void>((resolve) => gates.push({ label, go: resolve }));
          return {
            nodes: [{ id: `${label}-node`, kind: 'entity' as const, type: 'Thing', label }],
            edges: [],
          };
        },
      },
    };
  }

  it('does not reconcile its rows into the graph that replaced it', async () => {
    const gate = gatedSeed();
    const registry = new PluginRegistry({ seeds: [gate.source], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);

    // Two loads open at once: the first still waiting when the second begins.
    const first = engine.start();
    await Promise.resolve();
    const second = engine.start();
    await Promise.resolve();
    expect(gate.waiting(), 'both loads are in flight').toBe(2);

    // The replacement answers first and lands; the one it replaced answers afterwards.
    gate.release('second');
    await second;
    gate.release('first');
    await first;

    const ids = [...engine.store.nodes()].map((n) => n.id);
    expect(ids, 'the older load overwrote the newer one').toEqual(['second-node']);
  });

  it('hands the seed a signal, so its reads can stop when it is replaced', async () => {
    /*
      Every seed here takes an `AbortSignal` and threads it through each of its reads — the canvas
      seed has done so since it was written — and nothing ever passed one, so the whole of that
      plumbing was dead and a superseded load's queries all ran to completion. On a canvas that is
      eleven reads nobody is waiting for.
    */
    const seen: (AbortSignal | undefined)[] = [];
    const registry = new PluginRegistry({
      seeds: [
        {
          id: 'test',
          async seed(_options, _context, signal) {
            seen.push(signal);
            return { nodes: [], edges: [] };
          },
        },
      ],
      layouts,
    });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);

    await engine.start();
    expect(seen[0], 'the seed was called without a signal').toBeInstanceOf(AbortSignal);
    expect(seen[0]?.aborted, 'the load that is running is not aborted').toBe(false);

    await engine.start();
    expect(seen[0]?.aborted, 'starting again did not abort the load it replaced').toBe(true);
  });

  /*
    Dropping a replaced load also drops the framing it owed, and nothing else was going to do it.

    `start` is the only caller that asks for a fit, and it gives up before asking when its load has
    been replaced. `resize` re-frames on a first measurement, which on a cold boot happens seconds
    before any row arrives and so finds no positions to frame. So a refresh landing while the first
    load was in flight left a whole canvas at the origin — which reads as cards missing rather than
    as a camera that was never moved.
  */
  it('frames the graph the load it replaced was going to frame', async () => {
    const gate = gatedSeed();
    const registry = new PluginRegistry({ seeds: [gate.source], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);

    // The renderer measures itself on mount, before the seeds have answered.
    engine.resize(800, 600);
    expect(engine.viewport.get(), 'nothing to frame yet').toMatchObject({ x: 0, y: 0, zoom: 1 });

    // A marker arriving from elsewhere refreshes while the first load is still out.
    const start = engine.start();
    await Promise.resolve();
    const refresh = engine.refresh();
    await Promise.resolve();
    expect(gate.waiting(), 'both loads are in flight').toBe(2);

    gate.release('second');
    await refresh;
    gate.release('first');
    await start;

    const camera = engine.viewport.get();
    expect(camera.x === 0 && camera.y === 0, 'the graph was left at the origin').toBe(false);
  });

  it('still leaves the camera alone when it merges into a graph already on screen', async () => {
    // The other half of the rule, and the reason it is written as "the screen was empty" rather
    // than "this is a refresh": a viewport that jumped whenever a peer wrote something would make
    // a shared graph unusable.
    const registry = new PluginRegistry({ seeds: [seedOf(4)], layouts });
    const engine = engineWith({ seeds: { source: 'test' }, layout: { type: 'grid' } }, registry);
    await engine.start();
    engine.resize(800, 600);
    engine.behaviourContext().pan(120, 90);
    const panned = { ...engine.viewport.get() };

    await engine.refresh();

    expect(engine.viewport.get().x).toBe(panned.x);
    expect(engine.viewport.get().y).toBe(panned.y);
  });
});

describe('a heat rule', () => {
  /** Three cards carrying a weight and one carrying none. */
  const weighed: SeedSource = {
    id: 'weighed',
    async seed() {
      const weights: Record<string, number | undefined> = { low: 1, middle: 5, high: 9, none: undefined };
      return {
        nodes: Object.entries(weights).map(([id, weight]) => ({
          id,
          kind: 'entity' as const,
          type: 'Thing',
          label: id,
          data: (weight === undefined ? {} : { weight, comments: 10 - weight }) as Record<string, GraphValue>,
        })),
        edges: [],
      };
    },
  };

  it('reads the field it names, and two rules reading different fields read their own', async () => {
    // The options never reached `compute`, so `field` did not know what to read and every heat rule
    // fell through to its fallback — the catalogue's own heat-map recipe drew plain cards.
    const engine = new GraphEngine({
      spec: {
        seeds: { source: 'weighed' },
        layout: { type: 'grid' },
        nodeStyle: [
          // What an unscored card is, before the heat rule — which has nothing to say about one.
          { style: { color: 'plain' } },
          {
            style: {
              color: { metric: 'field', options: { from: 'weight' }, scale: 'heat' },
              size: { metric: 'field', options: { from: 'comments' }, range: [10, 20] },
            },
          },
        ] as never,
      },
      registry: new PluginRegistry({ seeds: [weighed], expanders: [], metrics: defaultMetrics() }),
      context,
    });
    await engine.start();
    const visual = (id: string) => engine.visualOf(engine.store.node(id)!);

    expect(visual('low').color).not.toBe(visual('high').color);
    // By comments, which run the other way: the low-weight card is the big one.
    expect(visual('low').size).toBeGreaterThan(visual('high').size);
    // A card with no value falls through to the rule before, rather than claiming the coldest colour —
    // or the built-in default, which is what an unanswered metric used to overwrite it with.
    expect(visual('none').color).toBe('plain');
    expect(visual('low').color).not.toBe('plain');
  });
});

describe('a seed finishing what it read', () => {
  it('re-applies derive to the rows it has, with no read, and announces a summary only when it changes', async () => {
    let reads = 0;
    const seed: SeedSource = {
      id: 'scored',
      async seed() {
        reads += 1;
        return {
          nodes: ['a', 'b'].map((id, i) => ({ id, kind: 'entity' as const, type: 'Thing', data: { raw: i + 1 } })),
          edges: [],
        };
      },
      deriveOptions: ['factor'],
      derive(fragment, options) {
        const factor = Number((options as { factor?: number }).factor ?? 1);
        return {
          nodes: fragment.nodes.map((node) => ({
            ...node,
            data: { ...node.data, score: Number(node.data?.raw) * factor },
          })),
          edges: fragment.edges,
          summary: { factor },
        };
      },
    };
    const summaries: unknown[] = [];
    const spec = { seeds: { source: 'scored', options: { factor: 1 } }, layout: { type: 'grid' } };
    const engine = new GraphEngine({
      spec,
      registry: new PluginRegistry({ seeds: [seed], expanders: [] }),
      context,
      onEvent: (event) => event.type === 'seedSummary' && summaries.push(event.summary),
    });
    await engine.start();
    expect(engine.store.node('b')?.data?.score).toBe(2);

    engine.setSpec({ ...spec, seeds: { source: 'scored', options: { factor: 10 } } });
    await engine.rederive();

    expect(engine.store.node('b')?.data?.score).toBe(20);
    expect(reads).toBe(1);
    expect(summaries).toEqual([{ factor: 1 }, { factor: 10 }]);

    // The same summary again is not news.
    await engine.rederive();
    expect(summaries).toHaveLength(2);
  });
});
