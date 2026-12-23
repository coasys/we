/**
 * The bands layout: one band under another, lines kept straight against the anchor band, wrapped past
 * the width and captioned with a count.
 */
import type { GraphEdge, GraphNode, LayoutInput } from '@we/graph-protocol';
import { describe, expect, it } from 'vitest';

import { bandsLayout } from './bands';

const node = (id: string, band: string, extra: Record<string, unknown> = {}): GraphNode => ({
  id,
  kind: 'cluster',
  type: 'thing',
  label: id,
  data: { band, width: 100, height: 50, ...extra },
});
const edge = (source: string, target: string): GraphEdge => ({
  id: `${source}>${target}`,
  source,
  target,
  type: 'line',
});
const input = (nodes: GraphNode[], edges: GraphEdge[] = [], previous?: LayoutInput['previous']): LayoutInput => ({
  nodes,
  edges,
  viewport: { width: 800, height: 600 },
  ...(previous ? { previous } : {}),
});

const OPTIONS = {
  bands: [
    { id: 'top', label: 'Flows' },
    { id: 'middle', label: 'Models' },
  ],
  anchor: 'middle',
};

describe('the bands layout', () => {
  it('stacks the bands in the order listed, each named and counted without its add card', () => {
    const { positions, regions } = bandsLayout(OPTIONS).init(
      input([node('m', 'middle'), node('add', 'middle', { placeholder: true }), node('f', 'top')]),
    );
    expect(positions.get('f')!.y).toBeLessThan(positions.get('m')!.y);
    expect(regions!.map((r) => r.label)).toEqual(['Flows 1', 'Models 1']);
    expect(regions![1].bounds.minY).toBe(regions![0].bounds.maxY + 80);
  });

  it('draws first an anchor node with a line to a band above, and last one with a line below', () => {
    const { positions } = bandsLayout({
      ...OPTIONS,
      bands: [...OPTIONS.bands, { id: 'bottom' }],
    }).init(
      input(
        [
          node('below', 'middle'),
          node('plain', 'middle'),
          node('above', 'middle'),
          node('f', 'top'),
          node('t', 'bottom'),
        ],
        [edge('f', 'above'), edge('t', 'below')],
      ),
    );
    const x = (id: string) => positions.get(id)!.x;
    expect(x('above')).toBeLessThan(x('plain'));
    expect(x('plain')).toBeLessThan(x('below'));
  });

  it('keeps the anchor band in order and sorts the others by what they connect to, add cards last', () => {
    const { positions } = bandsLayout(OPTIONS).init(
      input(
        [
          node('add', 'top', { placeholder: true }),
          node('alone', 'top'),
          node('to-b', 'top'),
          node('to-a', 'top'),
          node('a', 'middle'),
          node('b', 'middle'),
        ],
        [edge('to-b', 'b'), edge('to-a', 'a')],
      ),
    );
    const x = (id: string) => positions.get(id)!.x;
    expect(x('a')).toBeLessThan(x('b'));
    expect(['to-a', 'to-b', 'alone', 'add'].map(x)).toEqual(
      ['to-a', 'to-b', 'alone', 'add'].map(x).sort((p, q) => p - q),
    );
  });

  it('wraps a band past its width, with the tops of a row level', () => {
    const { positions } = bandsLayout({ ...OPTIONS, maxWidth: 260 }).init(
      input([node('a', 'middle'), node('b', 'middle', { height: 90 }), node('c', 'middle')]),
    );
    const top = (id: string, height: number) => positions.get(id)!.y - height / 2;
    expect(top('a', 50)).toBe(top('b', 90));
    // Below the tallest of the first row.
    expect(top('c', 50)).toBe(top('a', 50) + 90 + 60);
  });

  it('routes a line round the cards of its band, and leaves neighbours to be joined directly', () => {
    // Rows: a b c / d. Card boxes are 100 × 50, so the first row ends at y 74.
    const { positions, routes } = bandsLayout({ ...OPTIONS, maxWidth: 380 }).init(
      input(
        [node('a', 'middle'), node('b', 'middle'), node('c', 'middle'), node('d', 'middle')],
        [edge('a', 'b'), edge('c', 'a'), edge('d', 'b')],
      ),
    );
    const x = (id: string) => positions.get(id)!.x;
    expect(routes!.has('a>b')).toBe(false);
    // Under the row, between it and the next.
    expect(routes!.get('c>a')).toEqual({
      source: 's',
      target: 's',
      shift: { source: 0, target: 0 },
      through: [
        { x: x('c'), y: 86 },
        { x: x('a'), y: 86 },
      ],
    });
    // From the row below, along a lane of its own.
    expect(routes!.get('d>b')).toEqual({
      source: 'n',
      target: 's',
      shift: { source: 0, target: 0 },
      through: [
        { x: x('d'), y: 114 },
        { x: x('b'), y: 114 },
      ],
    });
  });

  it('gives lines that share a face points of their own, in the order of where they go', () => {
    // Rows: a b c d / e. Three lines meet a's lower face.
    const { positions, routes } = bandsLayout({ ...OPTIONS, maxWidth: 520 }).init(
      input(
        ['a', 'b', 'c', 'd', 'e'].map((id) => node(id, 'middle')),
        [edge('d', 'a'), edge('a', 'c'), edge('e', 'a')],
      ),
    );
    const x = (id: string) => positions.get(id)!.x;
    // e is under the left of the row, so its line takes the left point; c comes next, then d.
    expect(routes!.get('e>a')!.shift!.target).toBe(-80 / 3);
    expect(routes!.get('a>c')!.shift!.source).toBe(0);
    expect(routes!.get('d>a')!.shift!.target).toBe(80 / 3);
    // The leg off the face runs straight from its point.
    expect(routes!.get('d>a')!.through![1].x).toBe(x('a') + 80 / 3);
    expect(routes!.get('d>a')!.shift!.source).toBe(0);
  });

  it('takes a line between bands through a gap in a wrapped row in its way, either way round', () => {
    // Flows wrap to a b / c; the line from a to the model has c's row in the way.
    const nodes = [node('a', 'top'), node('b', 'top'), node('c', 'top'), node('m', 'middle')];
    const run = (...edges: GraphEdge[]) => bandsLayout({ ...OPTIONS, maxWidth: 240 }).init(input(nodes, edges));
    const { positions, routes } = run(edge('a', 'm'));
    const x = (id: string) => positions.get(id)!.x;
    // c covers -50..50 and m sits under it, so the line passes just left of c.
    const gap = -70;
    const through = routes!.get('a>m')!.through!;
    expect(through.map((point) => point.y)).toEqual([94, 114, 204, expect.any(Number)]);
    expect(through.map((point) => point.x)).toEqual([x('a'), gap, gap, x('m')]);
    expect(run(edge('m', 'a')).routes!.get('m>a')!.through).toEqual([...through].reverse());
    // From the row next to the other band there is nothing to get past. (Every flow linked, so the
    // order they came in holds and c stays on the lower row.)
    const all = run(edge('a', 'm'), edge('b', 'm'), edge('c', 'm'));
    expect(all.routes!.get('c>m')).toEqual({ source: 's', target: 'n' });
  });

  it('joins bands top to bottom, and frames itself no smaller than its cards read at', () => {
    const { routes, frame, regions } = bandsLayout(OPTIONS).init(
      input([node('f', 'top'), node('m', 'middle')], [edge('f', 'm'), edge('m', 'f')]),
    );
    expect(routes!.get('f>m')).toEqual({ source: 's', target: 'n' });
    expect(routes!.get('m>f')).toEqual({ source: 'n', target: 's' });
    expect(frame!.minZoom).toBeGreaterThanOrEqual(11 / 12);
    // The caption above the first band is part of what is framed.
    expect(frame!.bounds.minY).toBeLessThan(regions![0].bounds.minY);
    expect(frame!.bounds.maxY).toBe(regions![1].bounds.maxY);
  });

  it('draws a band nothing declared, and leaves a node somebody placed where it is', () => {
    const placed = { x: 999, y: 999, fixed: true };
    const { positions, regions } = bandsLayout(OPTIONS).init(
      input([node('a', 'middle'), node('odd', 'elsewhere')], [], new Map([['a', placed]])),
    );
    expect(positions.get('a')).toEqual(placed);
    expect(positions.has('odd')).toBe(true);
    expect(regions!.map((r) => [r.id, r.label])).toEqual([
      ['middle', 'Models 1'],
      ['elsewhere', undefined],
    ]);
  });

  describe('as columns', () => {
    const COLUMNS = {
      bands: [
        { id: 'flows', label: 'Flows' },
        { id: 'shapes', label: 'Shapes' },
        { id: 'templates', label: 'Templates' },
      ],
      anchor: 'shapes',
      direction: 'columns',
    };
    const nodes = [node('f1', 'flows'), node('s1', 'shapes'), node('s2', 'shapes'), node('t1', 'templates')];
    const edges = [edge('f1', 's1'), edge('s2', 't1')];

    it('stands the bands side by side, left to right in the order listed, a band reading down', () => {
      const { positions, regions } = bandsLayout(COLUMNS).init(input(nodes, edges));
      const at = (id: string) => positions.get(id)!;
      expect(at('f1').x).toBeLessThan(at('s1').x);
      expect(at('s1').x).toBe(at('s2').x);
      expect(at('s2').x).toBeLessThan(at('t1').x);
      expect(at('s1').y).toBeLessThan(at('s2').y);
      // Each region is a column: taller than it is wide here, and in order across.
      const [flows, shapes, templates] = regions!;
      expect(flows.label).toBe('Flows 1');
      expect(shapes.label).toBe('Shapes 2');
      expect(flows.bounds.maxX).toBeLessThan(shapes.bounds.minX);
      expect(shapes.bounds.maxX).toBeLessThan(templates.bounds.minX);
      // All three share one top, under the room kept for their captions.
      expect(flows.bounds.minY).toBe(shapes.bounds.minY);
    });

    it('keeps a card the size it is, laying it out on its side and turning it back', () => {
      const wide = [node('s1', 'shapes', { width: 180, height: 40 }), node('s2', 'shapes', { width: 180, height: 40 })];
      const { positions } = bandsLayout(COLUMNS).init(input(wide));
      // Stacked down the column, a card's height plus the gap apart, not its width.
      expect(positions.get('s2')!.y - positions.get('s1')!.y).toBeLessThan(180);
    });

    it('starts a short column at the top, level with the first card of a long one', () => {
      const { positions } = bandsLayout(COLUMNS).init(input(nodes, edges));
      expect(positions.get('f1')!.y).toBe(positions.get('s1')!.y);
      expect(positions.get('t1')!.y).toBe(positions.get('s1')!.y);
    });

    it('runs a line between columns off the facing sides of the two cards', () => {
      const { routes } = bandsLayout(COLUMNS).init(input(nodes, edges));
      const route = routes!.get('f1>s1')!;
      expect(route.source).toBe('e');
      expect(route.target).toBe('w');
    });

    it('frames the captions over the columns, not beside them', () => {
      const { frame, regions } = bandsLayout(COLUMNS).init(input(nodes, edges));
      expect(frame!.bounds.minY).toBeLessThan(regions![0].bounds.minY);
      expect(frame!.bounds.minX).toBe(regions![0].bounds.minX);
    });
  });

  it('gives every node the one box when told to, rows or columns, and keeps the gap it is given', () => {
    const big = [node('a', 'top', { width: 300, height: 200 }), node('b', 'top', { width: 300, height: 200 })];
    const rows = bandsLayout({ ...OPTIONS, nodeSize: { width: 60, height: 40 } }).init(input(big));
    expect(rows.positions.get('b')!.x - rows.positions.get('a')!.x).toBe(60 + 40);
    const columns = bandsLayout({ ...OPTIONS, direction: 'columns', nodeSize: { width: 60, height: 40 } }).init(
      input(big),
    );
    // Down a column, a node's height plus the gap.
    expect(columns.positions.get('b')!.y - columns.positions.get('a')!.y).toBe(40 + 40);
    const framed = bandsLayout({ ...OPTIONS, minZoom: 0.5 }).init(input(big));
    expect(framed.frame!.minZoom).toBe(0.5);
  });
});

describe('columns named by their heads', () => {
  const COLUMNS = {
    bands: [
      { id: 'top', label: 'Flows' },
      { id: 'middle', label: 'Shapes' },
    ],
    anchor: 'middle',
    direction: 'columns' as const,
  };

  it('names each column alone, uncounted, with no room across it for a box', () => {
    const { regions, positions } = bandsLayout({ ...COLUMNS, captions: 'heads' }).init(
      input([node('f', 'top'), node('a', 'middle'), node('b', 'middle')]),
    );
    expect(regions?.map((region) => [region.label, region.caption])).toEqual([
      ['Flows', 'head'],
      ['Shapes', 'head'],
    ]);
    // The column is as wide as its cards: the box's inset is gone.
    const flows = regions![0].bounds;
    expect(flows.maxX - flows.minX).toBe(100);
    expect(positions.get('f')!.x).toBe(flows.minX + 50);
  });

  it('spaces a column’s cards by the gap it is given', () => {
    const { positions } = bandsLayout({ ...COLUMNS, gap: 10 }).init(input([node('a', 'middle'), node('b', 'middle')]));
    expect(positions.get('b')!.y - positions.get('a')!.y).toBe(60);
  });

  it('sets a node level with what it has lines to, where it follows', () => {
    // A flow moving two shapes: packed, it starts the column; following, it sits between them.
    const nodes = [node('f', 'top'), node('a', 'middle'), node('b', 'middle'), node('c', 'middle')];
    const lines = [edge('f', 'a'), edge('f', 'b')];
    const packed = bandsLayout(COLUMNS).init(input(nodes, lines)).positions;
    const followed = bandsLayout({ ...COLUMNS, follow: true }).init(input(nodes, lines)).positions;
    expect(packed.get('f')!.y).toBe(packed.get('a')!.y);
    expect(followed.get('f')!.y).toBe((followed.get('a')!.y + followed.get('b')!.y) / 2);
  });

  it('gives a card drawn wider than the box its drawn width, so the next column stays clear of it', () => {
    const nodes = [node('f', 'top'), node('a', 'middle')];
    const sizes = new Map([['f', { width: 190, height: 48 }]]);
    const { positions } = bandsLayout({
      ...COLUMNS,
      captions: 'heads',
      nodeSize: { width: 150, height: 48 },
      bandGap: 50,
    }).init({
      ...input(nodes),
      sizes,
    });
    // The flow's column is 190 wide, then the gap, then half the shape's 150.
    expect(positions.get('a')!.x - positions.get('f')!.x).toBe(190 / 2 + 50 + 150 / 2);
  });

  it('nests the lines within a column, each in a lane of its own where they overlap', () => {
    const nodes = ['a', 'b', 'c', 'd', 'e'].map((id) => node(id, 'middle'));
    // a–c and c–e inside a–e; meeting at c, they still take lanes of their own.
    const lines = [edge('a', 'e'), edge('a', 'c'), edge('c', 'e')];
    const { routes } = bandsLayout(COLUMNS).init(input(nodes, lines));
    const laneOf = (id: string) => routes!.get(id)!.through![0].x;
    expect(laneOf('a>e')).toBeGreaterThan(laneOf('a>c'));
    expect(laneOf('a>e')).toBeGreaterThan(laneOf('c>e'));
    expect(laneOf('a>c')).not.toBe(laneOf('c>e'));
  });
});
