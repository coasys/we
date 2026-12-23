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

  describe('placedBy', () => {
    it('pins a card that carries a placement and lets the others float', () => {
      const placed = node('a', { x: 500, y: 40 });
      const result = forceLayout({ placedBy: {}, seed: 1, settle: true }).init(
        input([placed, node('b'), node('c')], [edge('a', 'b'), edge('b', 'c')]),
      );

      expect(result.positions.get('a')).toMatchObject({ x: 500, y: 40, fixed: true });
      const b = result.positions.get('b')!;
      expect(b.fixed).toBeUndefined();
      // Pulled toward its placed neighbour by the line, not left at the middle of the viewport.
      expect(Math.hypot(b.x - 500, b.y - 40)).toBeLessThan(Math.hypot(b.x - 400, b.y - 300) + 400);
    });

    it('reads the fields it is told to, and puts a placement before where the layout last left a card', () => {
      const previous = new Map([['a', { x: 10, y: 10 }]]);
      const result = forceLayout({ placedBy: { x: 'canvasX', y: 'canvasY' }, seed: 1, settle: true }).init(
        input([node('a', { canvasX: 300, canvasY: 200 }), node('b', { x: 1, y: 1 })], [edge('a', 'b')], { previous }),
      );

      expect(result.positions.get('a')).toMatchObject({ x: 300, y: 200, fixed: true });
      // `x`/`y` are not the fields asked for, so `b` has no placement.
      expect(result.positions.get('b')?.fixed).toBeUndefined();
    });

    it('leaves a placed card where it was put when two groups’ hulls overlap', () => {
      const options = { placedBy: {}, groupBy: 'data.group', hulls: true, seed: 1, settle: true } as const;
      // Two groups whose placed cards sit side by side: the hulls overlap, and only a placed card could move.
      const both = forceLayout(options).init(
        input([node('a', { x: 400, y: 300, group: 'one' }), node('b', { x: 410, y: 300, group: 'two' })]),
      );
      expect(both.positions.get('a')).toMatchObject({ x: 400, y: 300, fixed: true });
      expect(both.positions.get('b')).toMatchObject({ x: 410, y: 300, fixed: true });

      // One group free: it makes the room, so the placed one stays and the overlap is still resolved.
      const one = forceLayout(options).init(
        input([node('a', { x: 400, y: 300, group: 'one' }), node('b', { group: 'two' })]),
      );
      expect(one.positions.get('a')).toMatchObject({ x: 400, y: 300, fixed: true });
    });

    it('gathers the cards nobody placed round the ones somebody did, not round the viewport', () => {
      const result = forceLayout({ placedBy: {}, seed: 1, settle: true }).init(
        input(
          [node('a', { x: 5000, y: 4000 }), node('b', { x: 5400, y: 4000 }), node('c'), node('d')],
          [edge('c', 'd')],
        ),
      );

      // `c` and `d` are joined to each other only: nothing placed draws them, so where they settle is
      // the layout's own middle, which is where the placed cards are.
      for (const id of ['c', 'd']) {
        const at = result.positions.get(id)!;
        expect(Math.hypot(at.x - 5200, at.y - 4000)).toBeLessThan(800);
      }
    });

    it('treats a half placement as none', () => {
      const result = forceLayout({ placedBy: {} }).init(input([node('a', { x: 100 })]));
      expect(result.positions.get('a')?.fixed).toBeUndefined();
    });

    it('leaves every card to the forces without the option', () => {
      const result = forceLayout().init(input([node('a', { x: 500, y: 40 })]));
      expect(result.positions.get('a')?.fixed).toBeUndefined();
    });
  });

  it('stops reporting as running once it has settled', () => {
    const layout = forceLayout({ iterations: 3 });
    layout.init(input([node('a'), node('b')], [edge('a', 'b')]));
    expect(layout.tick?.()?.running).toBe(false);
  });
});

describe('tree layout', () => {
  it('pins a line to the faces only when it runs forward, so none loops round behind a node', () => {
    // a reaches b and c at once, so b and c share a rank and b→c runs within it; c→a runs back.
    const result = treeLayout({ direction: 'right', ports: 'spread' }).init(
      input([node('a'), node('b'), node('c')], [edge('a', 'b'), edge('a', 'c'), edge('b', 'c'), edge('c', 'a')]),
    );
    const route = (id: string) => result.routes?.get(id);
    expect(route('a->b')).toMatchObject({ source: 'e', target: 'w' });
    // Within a rank: left to the engine, which joins the faces the two turn to each other.
    expect(route('b->c')).toBeUndefined();
    // Back to an earlier rank: an arc over the top.
    expect(route('c->a')).toEqual({ source: 'n', target: 'n' });
  });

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

  it('rings round a named centre by steps along any line, each branch in its own slice', () => {
    // The centre is answered by `parent` and answers `child`: lines both ways, one step each.
    const nodes = [node('parent'), node('centre', { recordId: 'r1' }), node('a'), node('a1'), node('a2'), node('b')];
    const edges = [
      edge('parent', 'centre'),
      edge('centre', 'a'),
      edge('a', 'a1'),
      edge('a', 'a2'),
      edge('b', 'centre'),
    ];
    const result = radialLayout({ ringGap: 100, centre: 'r1' }).init(input(nodes, edges));
    const at = (id: string) => result.positions.get(id)!;
    const radius = (id: string) => Math.hypot(at(id).x, at(id).y);
    const angle = (id: string) => Math.atan2(at(id).y, at(id).x);

    expect(at('centre')).toMatchObject({ x: 0, y: 0 });
    for (const id of ['parent', 'a', 'b']) expect(radius(id)).toBeCloseTo(100, 5);
    for (const id of ['a1', 'a2']) expect(radius(id)).toBeCloseTo(200, 5);
    // `a`'s children flank it, rather than landing anywhere on the outer ring.
    const [low, high] = [angle('a1'), angle('a2')].sort((x, y) => x - y);
    expect(angle('a')).toBeGreaterThan(low);
    expect(angle('a')).toBeLessThan(high);
  });

  it('frames the circle round its centre, so the centre stays in the middle of a fit', () => {
    const result = radialLayout({ ringGap: 100, centre: 'c' }).init(input([node('c'), node('a')], [edge('c', 'a')]));
    expect(result.frame?.bounds).toEqual({ minX: -100, minY: -100, maxX: 100, maxY: 100 });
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

  it('frames the world from its origin with `frame: origin`, at actual size', () => {
    const result = manualLayout({ size: { width: 200, height: 100 }, frame: 'origin' }).init(
      input([node('a', { x: 300, y: 150 }), node('b', { x: 600, y: 400 })]),
    );
    expect(result.frame).toEqual({
      bounds: { minX: 0, minY: 0, maxX: 700, maxY: 450 },
      minZoom: 1,
      anchor: 'start',
    });
    expect(manualLayout().init(input([node('a', { x: 1, y: 2 })])).frame).toBeUndefined();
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

describe('manual layout with a box for unplaced cards', () => {
  const card = { width: 180, height: 135 };
  const boxed = (extra: Record<string, unknown> = {}) =>
    manualLayout({ size: card, margin: 20, unplacedLabel: 'Not placed yet', ...extra });

  it('puts unplaced cards in a labelled box to the right of the placed ones, with a count', () => {
    const result = boxed().init(input([node('placed', { x: 0, y: 0 }), node('a'), node('b')]));
    const [region] = result.regions ?? [];

    expect(region).toMatchObject({ id: 'manual:unplaced', label: 'Not placed yet · 2' });
    // Clear of the placed card, which ends at x = 90.
    expect(region.bounds.minX).toBeGreaterThan(90);
    for (const id of ['a', 'b']) {
      const at = result.positions.get(id)!;
      expect(at.x).toBeGreaterThan(region.bounds.minX);
      expect(at.x).toBeLessThan(region.bounds.maxX);
      expect(at.y).toBeGreaterThan(region.bounds.minY);
      expect(at.y).toBeLessThan(region.bounds.maxY);
    }
    // Level with the top of the content.
    expect(region.bounds.minY).toBeLessThanOrEqual(-card.height / 2);
  });

  it('is in the same place wherever the reader is looking', () => {
    // The tray followed the camera, so the same cards sat somewhere different after every pan.
    const nodes = () => [node('placed', { x: 0, y: 0 }), node('a')];
    const here = boxed().init(input(nodes(), [], { visible: { x: 0, y: 0, width: 800, height: 600 } }));
    const there = boxed().init(input(nodes(), [], { visible: { x: 9000, y: 9000, width: 800, height: 600 } }));

    expect(there.positions.get('a')).toEqual(here.positions.get('a'));
  });

  it('parks afresh rather than keeping where another layout drew a card', () => {
    // Switching out of the tree would otherwise leave every unplaced card where the tree put it.
    const previous = new Map([['a', { x: -5000, y: -5000 }]]);
    const result = boxed().init(input([node('placed', { x: 0, y: 0 }), node('a')], [], { previous }));

    expect(result.positions.get('a')!.x).toBeGreaterThan(0);
  });

  it('stays where it is while cards are moved around it', () => {
    // It was worked out from the placed cards on every run, so dragging one moved the box too.
    const layout = boxed();
    const before = layout.init(input([node('placed', { x: 0, y: 0 }), node('a')]));
    const after = layout.init(
      input([node('placed', { x: 0, y: 3000 }), node('far', { x: 4000, y: 3000 }), node('a')], [], {
        previous: before.positions,
      }),
    );

    expect(after.regions?.[0].bounds).toEqual(before.regions?.[0].bounds);
    expect(after.positions.get('a')).toEqual(before.positions.get('a'));
  });

  it('holds a card larger than a slot whole, and moves clear of a card on its overhang', () => {
    const layout = boxed({ widthField: 'width', heightField: 'height' });
    const big = { width: 300, height: 300 };
    const before = layout.init(input([node('placed', { x: 0, y: 0 }), node('a', big)]));
    const bounds = before.regions![0].bounds;
    const a = before.positions.get('a')!;
    expect(bounds.minX).toBeLessThanOrEqual(a.x - 150);
    expect(bounds.minY).toBeLessThanOrEqual(a.y - 150);
    // The placed card's right edge now reaches into the left of `a`, past where a standard slot would end.
    const after = layout.init(
      input([node('placed', { x: a.x - 150 - card.width / 2 + 10, y: a.y }), node('a', big)], [], {
        previous: before.positions,
      }),
    );
    expect(after.positions.get('a')!.x).toBeGreaterThan(a.x);
  });

  it('moves clear when a card is placed on it, so the card does not land in it', () => {
    const layout = boxed();
    const before = layout.init(input([node('placed', { x: 0, y: 0 }), node('a')]));
    const onIt = before.positions.get('a')!;
    const after = layout.init(
      input([node('placed', { x: 0, y: 0 }), node('dropped', { x: onIt.x, y: onIt.y }), node('a')], [], {
        previous: before.positions,
      }),
    );

    expect(after.positions.get('a')!.x).toBeGreaterThan(onIt.x + card.width / 2);
  });

  it('wraps at its column count and never overlaps two cards', () => {
    const nodes = ['a', 'b', 'c', 'd', 'e'].map((id) => node(id));
    const result = boxed({ unplacedColumns: 2 }).init(input(nodes));
    const at = nodes.map((n) => result.positions.get(n.id)!);

    expect(new Set(at.map((p) => p.x)).size).toBe(2);
    for (let i = 0; i < at.length; i++) {
      for (let j = i + 1; j < at.length; j++) {
        const apart = Math.abs(at[i].x - at[j].x) >= card.width || Math.abs(at[i].y - at[j].y) >= card.height;
        expect(apart).toBe(true);
      }
    }
  });

  it('draws no box once every card is placed', () => {
    const result = boxed().init(input([node('a', { x: 1, y: 2 })]));
    expect(result.regions).toBeUndefined();
  });

  it('keeps the tray when no label is given', () => {
    const visible = { x: 4000, y: 2000, width: 800, height: 600 };
    const result = manualLayout({ size: card }).init(input([node('a')], [], { visible }));

    expect(result.regions).toBeUndefined();
    expect(result.positions.get('a')!.x).toBeGreaterThanOrEqual(visible.x);
  });

  describe('unplacedBelow', () => {
    const below = (extra: Record<string, unknown> = {}) =>
      manualLayout({ size: card, margin: 48, unplacedBelow: true, unplacedColumns: 2, ...extra });

    it('lays unplaced cards in rows under the placed ones, with no box and no caption', () => {
      const result = below().init(
        input([node('p1', { x: 0, y: 0 }), node('p2', { x: 400, y: 100 }), node('a'), node('b'), node('c')]),
      );
      const bottom = 100 + card.height / 2;
      const [a, b, c] = ['a', 'b', 'c'].map((id) => result.positions.get(id)!);

      expect(result.regions).toBeUndefined();
      // Level with the placed content's left edge, clear of its bottom edge, two to a row.
      expect(a.x - card.width / 2).toBe(-card.width / 2);
      expect(a.y - card.height / 2).toBeGreaterThan(bottom);
      expect(b.y).toBe(a.y);
      expect(b.x).toBeGreaterThan(a.x);
      expect(c.y).toBeGreaterThan(a.y);
      expect(c.x).toBe(a.x);
    });

    it('is the same spot wherever the reader is looking', () => {
      const nodes = () => [node('placed', { x: 0, y: 0 }), node('a')];
      const here = below().init(input(nodes(), [], { visible: { x: 0, y: 0, width: 800, height: 600 } }));
      const there = below().init(input(nodes(), [], { visible: { x: 9000, y: 9000, width: 800, height: 600 } }));

      expect(there.positions.get('a')).toEqual(here.positions.get('a'));
    });

    it('lets go of a card once it has a coordinate of its own', () => {
      const result = below().init(input([node('placed', { x: 0, y: 0 }), node('a', { x: 900, y: 900 }), node('b')]));

      expect(result.positions.get('a')).toMatchObject({ x: 900, y: 900 });
      // `b` takes the first slot, directly under what is placed (`a` is placed now, so below it).
      expect(result.positions.get('b')!.y).toBeGreaterThan(900);
    });

    it('starts at the origin on a canvas with nothing placed', () => {
      const result = below().init(input([node('a')]));
      expect(result.positions.get('a')).toMatchObject({ x: card.width / 2, y: card.height / 2 });
    });
  });
});

describe('pinning across deterministic layouts', () => {
  it('leaves a user-pinned node where it was put', () => {
    const previous = new Map([['a', { x: 999, y: 999, fixed: true }]]);
    const result = gridLayout({ columns: 1 }).init(input([node('a'), node('b')], [], { previous }));
    expect(result.positions.get('a')).toMatchObject({ x: 999, y: 999 });
  });
});
