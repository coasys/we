/**
 * Layout tests.
 *
 * The properties worth pinning are the ones the protocol asks for and a layout can quietly not do:
 * warm start (an expansion must not move everything that was already placed), pinning (a node the user
 * dropped stays dropped), and — for the canvas case — that positions come from the data rather than
 * from arithmetic.
 */
import type { GraphEdge, GraphNode, LayoutInput } from '@we/graph-protocol';
import { describe, expect, it } from 'vitest';

import { gridLayout, manualLayout, radialLayout, treeLayout } from './deterministic';
import { forceLayout } from './force';

function node(id: string, data?: Record<string, string | number>): GraphNode {
  return { id, kind: 'entity', type: 'Thing', label: id, ...(data ? { data } : {}) };
}

function edge(source: string, target: string): GraphEdge {
  return { id: `${source}->${target}`, source, target, type: 'rel' };
}

const viewport = { width: 800, height: 600 };

function input(nodes: GraphNode[], edges: GraphEdge[] = [], rest: Partial<LayoutInput> = {}): LayoutInput {
  return { nodes, edges, viewport, ...rest };
}

describe('force layout', () => {
  it('places every node and reports itself as still settling', () => {
    const result = forceLayout().init(input([node('a'), node('b')], [edge('a', 'b')]));

    expect(result.positions.size).toBe(2);
    expect(result.running).toBe(true);
    for (const position of result.positions.values()) {
      expect(Number.isFinite(position.x)).toBe(true);
      expect(Number.isFinite(position.y)).toBe(true);
    }
  });

  it('warm-starts an existing node near where it was', () => {
    // The property that stops the whole map jumping every time an expansion adds a node.
    const previous = new Map([['a', { x: 100, y: 100 }]]);
    const result = forceLayout().init(input([node('a'), node('b')], [edge('a', 'b')], { previous }));

    const a = result.positions.get('a')!;
    expect(Math.hypot(a.x - 100, a.y - 100)).toBeLessThan(60);
  });

  it('drops a new node beside the neighbour that introduced it', () => {
    // Otherwise an expansion erupts from the centre of the canvas rather than out of the node clicked.
    const previous = new Map([['a', { x: 400, y: 400 }]]);
    const result = forceLayout().init(input([node('a'), node('b')], [edge('a', 'b')], { previous }));

    const b = result.positions.get('b')!;
    expect(Math.hypot(b.x - 400, b.y - 400)).toBeLessThan(220);
  });

  it('honours a pin', () => {
    const layout = forceLayout();
    layout.init(input([node('a'), node('b')], [edge('a', 'b')]));
    layout.fix?.('a', { x: 250, y: 250 });

    const ticked = layout.tick?.();
    expect(ticked?.positions.get('a')).toMatchObject({ x: 250, y: 250, fixed: true });
  });

  it('stops reporting as running once it has settled', () => {
    const layout = forceLayout({ iterations: 3 });
    layout.init(input([node('a'), node('b')], [edge('a', 'b')]));
    expect(layout.tick?.()?.running).toBe(false);
  });
});

describe('tree layout', () => {
  it('puts each node on the level its shortest path reaches', () => {
    const result = treeLayout({ levelGap: 100 }).init(
      input([node('root'), node('a'), node('b')], [edge('root', 'a'), edge('a', 'b')]),
    );

    const y = (id: string) => result.positions.get(id)!.y;
    expect(y('root')).toBe(0);
    expect(y('a')).toBe(100);
    expect(y('b')).toBe(200);
  });

  it('uses the shallower level for a node reachable two ways', () => {
    // Breadth-first, so traversal order cannot decide the drawing.
    const result = treeLayout({ levelGap: 100 }).init(
      input(
        [node('root'), node('mid'), node('leaf')],
        [edge('root', 'mid'), edge('mid', 'leaf'), edge('root', 'leaf')],
      ),
    );
    expect(result.positions.get('leaf')!.y).toBe(100);
  });

  it('still places a node unreachable from any root', () => {
    const result = treeLayout().init(input([node('a'), node('orphan')], []));
    expect(result.positions.size).toBe(2);
  });

  it('lays out rightward when asked', () => {
    const result = treeLayout({ direction: 'right', levelGap: 50 }).init(
      input([node('root'), node('a')], [edge('root', 'a')]),
    );
    expect(result.positions.get('a')!.x).toBe(50);
    expect(result.positions.get('root')!.x).toBe(0);
  });
});

describe('radial layout', () => {
  it('puts a lone root at the centre and its children on a ring', () => {
    const result = radialLayout({ ringGap: 100 }).init(
      input([node('root'), node('a'), node('b')], [edge('root', 'a'), edge('root', 'b')]),
    );

    expect(result.positions.get('root')).toMatchObject({ x: 0, y: 0 });
    for (const id of ['a', 'b']) {
      const at = result.positions.get(id)!;
      expect(Math.hypot(at.x, at.y)).toBeCloseTo(100, 5);
    }
  });
});

describe('grid layout', () => {
  it('fills rows at the requested width', () => {
    const result = gridLayout({ columns: 2, gap: 10 }).init(input([node('a'), node('b'), node('c')]));

    expect(result.positions.get('a')).toMatchObject({ x: 0, y: 0 });
    expect(result.positions.get('b')).toMatchObject({ x: 10, y: 0 });
    expect(result.positions.get('c')).toMatchObject({ x: 0, y: 10 });
  });

  it('orders by a node data field when asked', () => {
    const result = gridLayout({ columns: 3, gap: 10, sortBy: 'name' }).init(
      input([node('a', { name: 'zebra' }), node('b', { name: 'apple' })]),
    );
    expect(result.positions.get('b')!.x).toBe(0);
    expect(result.positions.get('a')!.x).toBe(10);
  });
});

describe('manual layout', () => {
  it('reads positions from the node data — the canvas case', () => {
    const result = manualLayout().init(input([node('a', { x: 42, y: 84 })]));
    expect(result.positions.get('a')).toMatchObject({ x: 42, y: 84, fixed: true });
  });

  it('parks a node that has never been placed rather than stacking it at the origin', () => {
    const result = manualLayout({ gap: 100 }).init(input([node('a'), node('b')]));
    expect(result.positions.get('a')).not.toEqual(result.positions.get('b'));
  });

  it('puts a field opened out of a card to its left, one under the next, rather than in the tray', () => {
    const contains = (target: string): GraphEdge => ({
      id: `card->${target}`,
      source: 'card',
      target,
      type: 'property',
    });
    const result = manualLayout({ gap: 100 }).init(
      input([node('card', { x: 500, y: 500 }), node('f1'), node('f2')], [contains('f1'), contains('f2')]),
    );
    const f1 = result.positions.get('f1')!;
    const f2 = result.positions.get('f2')!;
    expect(f1.x).toBeLessThan(500 - 50);
    expect(f2.x).toBe(f1.x);
    expect(f2.y).toBeGreaterThan(f1.y);
  });

  it('moves down the column past what is in the way rather than covering it', () => {
    const contains: GraphEdge = { id: 'card->f', source: 'card', target: 'f', type: 'property' };
    const result = manualLayout({ gap: 100 }).init(
      input([node('card', { x: 500, y: 500 }), node('neighbour', { x: 380, y: 500 }), node('f')], [contains]),
    );
    const f = result.positions.get('f')!;
    expect(Math.abs(f.x - 380) < 100 && Math.abs(f.y - 500) < 100).toBe(false);
    // Still beside the card, a slot further down — not across the view in the tray.
    expect(f.x).toBeGreaterThan(500 - 300);
    expect(f.y).toBeGreaterThan(500);
  });

  it('gives a field the room a field takes, so a column of them stays beside its card', () => {
    // A field given a card's room ran down into the next card, and each that would cover it went to the tray.
    const field = (id: string): GraphNode => ({ id, kind: 'property', type: 'Thing', label: id });
    const opened = (target: string): GraphEdge => ({ id: `card->${target}`, source: 'card', target, type: 'property' });
    const result = manualLayout({
      size: { width: 180, height: 135 },
      kindSizes: { property: { width: 170, height: 44 } },
    }).init(input([node('card', { x: 0, y: 0 }), field('f1'), field('f2')], [opened('f1'), opened('f2')]));
    const f1 = result.positions.get('f1')!;
    const f2 = result.positions.get('f2')!;
    expect(f2.y - f1.y).toBe(44 + 12);
  });

  // Sharing a side, a note's blocks and its properties grew into each other.
  it('puts what a card contains in a column to its right, and its properties to its left', () => {
    const edge = (target: string, type: string): GraphEdge => ({ id: `note->${target}`, source: 'note', target, type });
    const result = manualLayout({ gap: 100 }).init(
      input(
        [node('note', { x: 500, y: 500 }), node('b1'), node('b2'), node('p1')],
        [edge('b1', 'contains'), edge('b2', 'contains'), edge('p1', 'property')],
      ),
    );
    const b1 = result.positions.get('b1')!;
    const b2 = result.positions.get('b2')!;
    const p1 = result.positions.get('p1')!;
    expect(b1.x).toBeGreaterThan(500 + 50);
    expect(b2.x).toBe(b1.x);
    expect(b2.y).toBeGreaterThan(b1.y);
    expect(p1.x).toBeLessThan(500 - 50);
  });

  it('keeps a dragged position over the stored one until it is written back', () => {
    // A drag is immediate; persisting it is the template's decision, so the layout has to hold the
    // new position in the meantime or the node snaps back on the next re-layout.
    const layout = manualLayout();
    layout.fix?.('a', { x: 5, y: 5 });
    const result = layout.init(input([node('a', { x: 42, y: 84 })]));
    expect(result.positions.get('a')).toMatchObject({ x: 5, y: 5 });
  });

  it('keeps holding the drop while re-reads still carry the old coordinate', () => {
    // A refresh for some unrelated write can land before this drop's own write does.
    const layout = manualLayout();
    layout.init(input([node('a', { x: 42, y: 84 })]));
    layout.fix?.('a', { x: 5, y: 5 });

    layout.init(input([node('a', { x: 42, y: 84 })]));
    const result = layout.init(input([node('a', { x: 42, y: 84 })]));

    expect(result.positions.get('a')).toMatchObject({ x: 5, y: 5 });
  });

  it('lets a peer move a card this agent has already dragged', () => {
    /*
      The regression. The hold used to outlive its write for the life of the page, so once
      somebody had dragged a card their canvas drew their drop point whatever the data said next —
      and two people who had both touched it each saw their own arrangement until a reload.
    */
    const layout = manualLayout();
    layout.init(input([node('a', { x: 42, y: 84 })]));
    layout.fix?.('a', { x: 5, y: 5 });
    // This agent's write lands…
    layout.init(input([node('a', { x: 5, y: 5 })]));
    // …and then a peer moves the same card.
    const result = layout.init(input([node('a', { x: 300, y: 400 })]));

    expect(result.positions.get('a')).toMatchObject({ x: 300, y: 400 });
  });

  it('gives way to a peer write that lands before its own', () => {
    // Both dragged at once: whatever the data settles on is what both canvases show.
    const layout = manualLayout();
    layout.init(input([node('a', { x: 42, y: 84 })]));
    layout.fix?.('a', { x: 5, y: 5 });

    const result = layout.init(input([node('a', { x: 300, y: 400 })]));

    expect(result.positions.get('a')).toMatchObject({ x: 300, y: 400 });
  });

  it('gives way once a card dragged out of the tray has a placement', () => {
    const layout = manualLayout();
    layout.init(input([node('a')]));
    layout.fix?.('a', { x: 5, y: 5 });
    expect(layout.init(input([node('a')])).positions.get('a')).toMatchObject({ x: 5, y: 5 });

    const result = layout.init(input([node('a', { x: 6, y: 7 })]));

    expect(result.positions.get('a')).toMatchObject({ x: 6, y: 7 });
  });

  it('parks an unplaced node where the reader is looking, not at the origin', () => {
    // The origin is the one place guaranteed to be wrong: it is wherever the camera is not, so a
    // card created while panned elsewhere appeared to vanish.
    const visible = { x: 4000, y: 2000, width: 800, height: 600 };
    const result = manualLayout({ gap: 100 }).init(input([node('a')], [], { visible }));
    const at = result.positions.get('a')!;

    expect(at.x).toBeGreaterThanOrEqual(visible.x);
    expect(at.x).toBeLessThan(visible.x + visible.width);
    expect(at.y).toBeGreaterThanOrEqual(visible.y);
    expect(at.y).toBeLessThan(visible.y + visible.height);
  });

  it('groups unplaced nodes in a row, so "not put anywhere yet" reads as a state', () => {
    const visible = { x: 0, y: 0, width: 800, height: 600 };
    const result = manualLayout({ gap: 100 }).init(input([node('a'), node('b'), node('c')], [], { visible }));

    // Same row, evenly spaced — a tray rather than a scatter.
    expect(result.positions.get('a')!.y).toBe(result.positions.get('b')!.y);
    expect(result.positions.get('b')!.x - result.positions.get('a')!.x).toBe(100);
  });

  it('spaces parked cards by their size, so neighbours never overlap', () => {
    // The default slot was 160 and a canvas card 180 wide, so every pair of new cards overlapped.
    const visible = { x: 0, y: 0, width: 2000, height: 1000 };
    const result = manualLayout({ size: { width: 180, height: 135 }, margin: 20 }).init(
      input([node('a'), node('b')], [], { visible }),
    );

    expect(result.positions.get('b')!.x - result.positions.get('a')!.x).toBe(200);
  });

  it('skips a slot a placed card already covers', () => {
    const visible = { x: 0, y: 0, width: 2000, height: 1000 };
    const layout = manualLayout({ size: { width: 180, height: 135 }, margin: 20 });
    // A placed card sitting over the first slot of the tray.
    const result = layout.init(input([node('placed', { x: 100, y: 80 }), node('new')], [], { visible }));

    expect(result.positions.get('new')!.x).toBe(300);
  });

  it('parks a second batch beside the first rather than on top of it', () => {
    const visible = { x: 0, y: 0, width: 2000, height: 1000 };
    const layout = manualLayout({ size: { width: 180, height: 135 }, margin: 20 });
    const first = layout.init(input([node('a')], [], { visible }));
    const second = layout.init(input([node('a'), node('b')], [], { visible, previous: first.positions }));

    expect(second.positions.get('a')).toEqual(first.positions.get('a'));
    expect(second.positions.get('b')!.x).not.toBe(second.positions.get('a')!.x);
  });

  it('never stacks parked cards, even when the view has room for only a few', () => {
    // Zoomed in close there were two slots in view, and every card after the second landed on them.
    const visible = { x: 0, y: 0, width: 450, height: 300 };
    const nodes = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => node(id));
    const result = manualLayout({ size: { width: 180, height: 135 }, margin: 20 }).init(input(nodes, [], { visible }));
    const boxes = nodes.map((n) => result.positions.get(n.id)!);

    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const apart = Math.abs(boxes[i].x - boxes[j].x) >= 180 || Math.abs(boxes[i].y - boxes[j].y) >= 135;
        expect(apart, `${nodes[i].id} and ${nodes[j].id} overlap`).toBe(true);
      }
    }
    // It still starts where the reader is looking.
    expect(boxes[0].x).toBeLessThan(visible.width);
    expect(boxes[0].y).toBeLessThan(visible.height);
  });

  it('parks a card afresh when it comes back, in the view the reader has now', () => {
    // Hiding suggestions and showing them again, zoomed out, is how a reader moves a batch that
    // landed on their work — so a card that left the graph is not held to where it was parked.
    const layout = manualLayout({ size: { width: 180, height: 135 } });
    layout.init(input([node('a')], [], { visible: { x: 0, y: 0, width: 800, height: 600 } }));
    layout.init(input([], [], { visible: { x: 0, y: 0, width: 800, height: 600 } }));
    const back = layout.init(input([node('a')], [], { visible: { x: 5000, y: 5000, width: 800, height: 600 } }));

    expect(back.positions.get('a')!.x).toBeGreaterThanOrEqual(5000);
  });

  it('falls back to the origin before a surface has been measured', () => {
    // The one moment there is no better answer: no camera, no size, nothing to be relative to.
    const result = manualLayout({ gap: 100 }).init(input([node('a')]));
    expect(result.positions.get('a')).toMatchObject({ x: 50, y: 50 });
  });

  it('says nothing about a fresh canvas, where carrying no positions is the normal state', () => {
    // The regression: this warned whenever no node carried x/y, which is every canvas before anybody
    // has dragged a card. It fired as a matter of course and then stayed on screen after the first
    // drag made it untrue — a permanent warning about a state that had passed.
    const result = manualLayout().init(input([node('a'), node('b')]));

    expect(result.warnings ?? []).toEqual([]);
  });

  it('says nothing when some nodes are placed and others are new', () => {
    const result = manualLayout().init(input([node('a', { x: 10, y: 10 }), node('b')]));

    expect(result.warnings ?? []).toEqual([]);
  });

  it('says nothing on the second run over a canvas whose cards it parked itself', () => {
    /*
      The regression this actually shipped with. The first run parks a card that carries no
      coordinate; on the second, that parked position arrives as `previous` and counts as reused —
      nothing read from data, nothing newly parked, something reused, which is the exact shape of
      "this layout did nothing". So a canvas of freshly interpreted cards, laid out perfectly well,
      raised a warning telling its reader to choose a different layout.

      One layout instance across both runs, because that is what the engine keeps and what makes the
      memory of its own work available at all.
    */
    const layout = manualLayout();
    const first = layout.init(input([node('a'), node('b')]));

    const result = layout.init(input([node('a'), node('b')], [], { previous: first.positions }));

    expect(result.warnings ?? []).toEqual([]);
  });

  it('warns again once a parked node has been given a position of its own', () => {
    // Forgetting is what keeps the memory from excusing a genuine no-op forever: a node somebody
    // dragged is no longer where it is because this layout put it there.
    const layout = manualLayout();
    layout.init(input([node('a')]));
    layout.init(input([node('a', { x: 10, y: 10 })]));

    const result = layout.init(input([node('a')], [], { previous: new Map([['a', { x: 10, y: 10 }]]) }));

    expect(result.warnings?.length).toBe(1);
  });

  it('warns when it was chosen for a graph that stores nothing, and so did nothing at all', () => {
    // The failure actually worth reporting: switching a knowledge map to `manual` leaves every node
    // exactly where the previous layout left it, which on screen is indistinguishable from a layout
    // that ran and decided nothing needed moving.
    const previous = new Map([
      ['a', { x: 3, y: 4 }],
      ['b', { x: 5, y: 6 }],
    ]);
    const result = manualLayout().init(input([node('a'), node('b')], [], { previous }));

    expect(result.warnings?.join(' ')).toContain('left exactly where it already was');
  });
});

describe('manual layout — a node that says what it holds', () => {
  const size = { width: 200, height: 140 };
  const visible = { x: 0, y: 0, width: 1000, height: 600 };
  const layout = () => manualLayout({ size, margin: 48 });
  const holder = (id: string, holds: number): GraphNode => ({ ...node(id, { holds }), kind: 'cluster' });
  const contains = (source: string, target: string): GraphEdge => ({
    id: `${source}->${target}`,
    source,
    target,
    type: 'contains',
  });
  const apart = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.abs(a.x - b.x) >= size.width || Math.abs(a.y - b.y) >= size.height;
  const idsOf = (of: string, count: number) => Array.from({ length: count }, (_, i) => `${of}${i}`);

  /** Two holders parked, then both opened — the order a canvas meets them in. */
  function opened(first: number, second: number, others: GraphNode[] = []) {
    const run = layout();
    const closed = [holder('a', first), holder('b', second), ...others];
    const before = run.init(input(closed, [], { visible }));
    const inside = [...idsOf('a', first), ...idsOf('b', second)];
    const after = run.init(
      input(
        [...closed, ...inside.map((id) => node(id))],
        inside.map((id) => contains(id[0]!, id)),
        { previous: before.positions, visible },
      ),
    );
    return (id: string) => after.positions.get(id)!;
  }

  it('lists what it holds in one column directly below it', () => {
    const at = opened(3, 2);

    for (const id of idsOf('a', 3)) expect(at(id).x).toBe(at('a').x);
    expect(at('a0').y).toBe(at('a').y + 140 + 24);
    expect(at('a1').y).toBe(at('a0').y + 140 + 24);
    for (const id of idsOf('b', 2)) expect(at(id).x).toBe(at('b').x);
    expect(at('b').x).not.toBe(at('a').x);
  });

  it('reads no column into a record that merely has a field of that name', () => {
    const record = node('a', { holds: 2 });
    const at = layout().init(
      input([record, node('a0'), node('a1')], [contains('a', 'a0'), contains('a', 'a1')], { visible }),
    ).positions;

    expect(at.get('a0')!.x).not.toBe(at.get('a1')!.x);
  });

  it('keeps the tray out of the room its column will take', () => {
    // Enough loose cards to fill the rows under both holders.
    const loose = idsOf('loose', 12);
    const at = opened(
      3,
      3,
      loose.map((id) => node(id)),
    );

    for (const id of idsOf('a', 3)) expect(at(id).x).toBe(at('a').x);
    for (const other of loose) {
      for (const id of [...idsOf('a', 3), ...idsOf('b', 3)]) expect(apart(at(other), at(id))).toBe(true);
    }
  });

  it('is parked where its column is clear of a card somebody placed', () => {
    const free = layout()
      .init(input([holder('a', 2)], [], { visible }))
      .positions.get('a')!;
    // Two rows under where it would have gone: clear of the node, in the way of what it holds.
    const placed = node('placed', { x: free.x, y: free.y + 2 * 164 });
    const moved = layout()
      .init(input([placed, holder('a', 2)], [], { visible }))
      .positions.get('a')!;

    expect(moved.x).not.toBe(free.x);
  });

  it('looks as far down the tray as it takes to get clear of a large card', () => {
    // One card over the whole width of the view and many rows of it.
    const wide: GraphNode = node('wide', { x: 500, y: 1500, w: 4000, h: 3000 });
    const run = manualLayout({ size, margin: 48, widthField: 'w', heightField: 'h' });
    const at = run.init(input([wide, holder('a', 2)], [], { visible })).positions.get('a')!;

    expect(at.y - size.height / 2).toBeGreaterThanOrEqual(3000);
  });

  it('lists more than a column of fields would try', () => {
    const at = opened(15, 1);

    for (const id of idsOf('a', 15)) expect(at(id).x).toBe(at('a').x);
    expect(at('a14').y).toBe(at('a').y + 15 * 164);
  });

  /** One layout over several runs, each given where the last one left things. */
  function running(view = visible) {
    const run = layout();
    let previous: LayoutInput['previous'];
    return (nodes: GraphNode[], inside: string[] = []) => {
      previous = run.init(
        input(
          [...nodes, ...inside.map((id) => node(id))],
          inside.map((id) => contains(id[0]!, id)),
          { previous, visible: view },
        ),
      ).positions;
      return previous;
    };
  }

  /** Every item is in the column under its holder, and no two nodes cover each other. */
  function expectColumns(positions: NonNullable<LayoutInput['previous']>, holds: Record<string, number>) {
    for (const [of, count] of Object.entries(holds)) {
      const at = positions.get(of)!;
      idsOf(of, count).forEach((id, i) =>
        expect(positions.get(id), id).toMatchObject({ x: at.x, y: at.y + (i + 1) * 164 }),
      );
    }
    const all = [...positions];
    all.forEach(([id, at], i) => {
      for (const [other, there] of all.slice(i + 1)) expect(apart(at, there), `${id} / ${other}`).toBe(true);
    });
  }

  it('parks again a node that grew into another column, after the first layout', () => {
    const run = running({ x: 0, y: 0, width: 800, height: 600 });
    const calls = (a: number) => ['a', 'b', 'c', 'd', 'e'].map((id) => holder(id, id === 'a' ? a : 1));
    const first = run(calls(1));
    expect(first.get('d')).toMatchObject({ x: 124, y: 470 });

    const holds = { a: 5, b: 1, c: 1, d: 1, e: 1 };
    const grown = run(
      calls(5),
      Object.entries(holds).flatMap(([of, count]) => idsOf(of, count)),
    );

    for (const id of ['b', 'c', 'd', 'e']) expect(grown.get(id)).toEqual(first.get(id));
    expectColumns(grown, holds);
  });

  it('takes what is already open with a node it parks again', () => {
    const run = running();
    const holders = (a: number) => [holder('a', a), ...['b', 'c', 'd'].map((id) => holder(id, 1)), holder('e', 1)];
    run(holders(1));
    const before = run(holders(1), ['a0']);

    const grown = run(holders(5), idsOf('a', 5));

    expect(grown.get('a')).not.toEqual(before.get('a'));
    expectColumns(grown, { a: 5 });
  });

  it('leaves a node that grew where it is while its column is still clear', () => {
    const run = running();
    const first = run([holder('a', 1)]);
    run([holder('a', 1)], ['a0']);

    const grown = run([holder('a', 3)], idsOf('a', 3));

    expect(grown.get('a')).toEqual(first.get('a'));
    expectColumns(grown, { a: 3 });
  });

  it('never parks again a node somebody placed, however much it grows', () => {
    const run = running();
    const placed: GraphNode = { ...holder('a', 1), data: { holds: 1, x: 100, y: 100 } };
    const other: GraphNode = { ...holder('b', 1), data: { holds: 1, x: 100, y: 500 } };
    run([placed, other]);

    const grown = run([{ ...placed, data: { ...placed.data, holds: 5 } }, other]);

    expect(grown.get('a')).toMatchObject({ x: 100, y: 100 });
    expect(grown.get('b')).toMatchObject({ x: 100, y: 500 });
  });

  it('keeps an opened item out of the room another column will take', () => {
    // `b` is closed, so nothing of its column is drawn yet: the room is all there is to go by.
    const above: GraphNode = { ...holder('a', 3), data: { holds: 3, x: 100, y: 100 } };
    const under: GraphNode = { ...holder('b', 1), data: { holds: 1, x: 100, y: 428 } };
    const run = running();
    run([above, under]);

    const at = run([above, under], idsOf('a', 3));

    // b's room runs from its top edge to the foot of its one item.
    const room = { top: 428 - 70, bottom: 428 + 70 + 164 };
    for (const id of idsOf('a', 3)) {
      const { y } = at.get(id)!;
      expect(y + 70 <= room.top || y - 70 >= room.bottom, id).toBe(true);
    }
  });
});

describe('pinning across deterministic layouts', () => {
  it('leaves a user-pinned node where it was put', () => {
    const previous = new Map([['a', { x: 999, y: 999, fixed: true }]]);
    const result = gridLayout({ columns: 1 }).init(input([node('a'), node('b')], [], { previous }));
    expect(result.positions.get('a')).toMatchObject({ x: 999, y: 999 });
  });
});
