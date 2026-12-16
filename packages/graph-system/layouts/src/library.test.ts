/**
 * The layout options the graph library needed, each proved on the smallest graph that shows it.
 */
import type { GraphEdge, GraphNode, LayoutInput } from '@we/graph-protocol';
import { describe, expect, it } from 'vitest';

import { defaultLayouts, forceLayout, matrixLayout, treeLayout } from './index';

const node = (id: string, data: Record<string, unknown> = {}): GraphNode =>
  ({ id, kind: 'resource', type: 't', label: id, data }) as GraphNode;
const edge = (source: string, target: string): GraphEdge =>
  ({ id: `${source}>${target}`, source, target, type: 'e' }) as GraphEdge;
const input = (nodes: GraphNode[], edges: GraphEdge[], sizes?: Record<string, [number, number]>): LayoutInput => ({
  nodes,
  edges,
  viewport: { width: 800, height: 600 },
  ...(sizes ? { sizes: new Map(Object.entries(sizes).map(([id, [width, height]]) => [id, { width, height }])) } : {}),
});

describe('force: seeded, settled, boxed and grouped', () => {
  const nodes = ['a', 'b', 'c', 'd'].map((id, i) => node(id, { group: i < 2 ? 'x' : 'y' }));
  const edges = [edge('a', 'b'), edge('c', 'd'), edge('b', 'c')];
  const sizes = { a: [120, 22], b: [120, 22], c: [60, 22], d: [60, 22] } as Record<string, [number, number]>;
  const options = { seed: 3, settle: true, boxes: { gapX: 10, gapY: 10 }, groupBy: 'data.group', hulls: true };

  it('lays the same graph out the same way every time, and stops', () => {
    const first = forceLayout(options).init(input(nodes, edges, sizes));
    const second = forceLayout(options).init(input(nodes, edges, sizes));
    expect([...first.positions]).toEqual([...second.positions]);
    expect(first.running).toBeFalsy();
  });

  it('leaves no two boxes overlapping', () => {
    const { positions } = forceLayout(options).init(input(nodes, edges, sizes));
    const ids = [...positions.keys()];
    for (const a of ids)
      for (const b of ids) {
        if (a >= b) continue;
        const [pa, pb] = [positions.get(a)!, positions.get(b)!];
        const apartX = Math.abs(pa.x - pb.x) >= (sizes[a]![0] + sizes[b]![0]) / 2 - 0.5;
        const apartY = Math.abs(pa.y - pb.y) >= (sizes[a]![1] + sizes[b]![1]) / 2 - 0.5;
        expect(apartX || apartY).toBe(true);
      }
  });

  it('draws each group as a named hull round its members', () => {
    const { regions } = forceLayout({ ...options, groups: { x: { label: 'Ex', color: 'teal' } } }).init(
      input(nodes, edges, sizes),
    );
    expect(regions?.map((r) => r.id).sort()).toEqual(['group:x', 'group:y']);
    const x = regions!.find((r) => r.id === 'group:x')!;
    expect(x.label).toBe('Ex');
    expect(x.color).toBe('teal');
    expect(x.outline!.length).toBeGreaterThanOrEqual(4);
  });
});

describe('tree: longest ranks and named levels', () => {
  it('puts a node after its slowest predecessor, and names each rank', () => {
    const nodes = ['a', 'b', 'c', 'd'].map((id) => node(id));
    // a → b → c, and a → c directly: c belongs after b, not beside it.
    const edges = [edge('a', 'b'), edge('b', 'c'), edge('a', 'c'), edge('c', 'd')];
    const result = treeLayout({ direction: 'right', rank: 'longest', levelLabel: 'Step {n}' }).init(
      input(nodes, edges),
    );
    const x = (id: string) => result.positions.get(id)!.x;
    expect(x('a') < x('b') && x('b') < x('c') && x('c') < x('d')).toBe(true);
    expect(result.regions?.map((r) => r.label)).toEqual(['Step 1', 'Step 2', 'Step 3', 'Step 4']);
  });
});

describe('forest: grown sideways, to both sides, and stacked', () => {
  const forest = defaultLayouts().forest;

  it('grows to the right when asked, ranks becoming columns', () => {
    const result = forest({ direction: 'right' }).init(
      input([node('r'), node('a'), node('b')], [edge('r', 'a'), edge('r', 'b')]),
    );
    expect(result.positions.get('a')!.x).toBeGreaterThan(result.positions.get('r')!.x);
    expect(result.positions.get('a')!.y).not.toBe(result.positions.get('b')!.y);
  });

  it("splits a mind map between the two sides by each branch's side", () => {
    const nodes = [node('r'), node('a', { side: 'left' }), node('b', { side: 'right' }), node('a1'), node('b1')];
    const edges = [edge('r', 'a'), edge('r', 'b'), edge('a', 'a1'), edge('b', 'b1')];
    const { positions } = forest({ direction: 'sides', align: 'start' }).init(
      input(nodes, edges, { r: [160, 30], a: [60, 22], b: [60, 22], a1: [90, 22], b1: [90, 22] }),
    );
    expect(positions.get('r')).toMatchObject({ x: 0, y: 0 });
    expect(positions.get('a')!.x).toBeLessThan(0);
    expect(positions.get('a1')!.x).toBeLessThan(positions.get('a')!.x);
    expect(positions.get('b')!.x).toBeGreaterThan(0);
    expect(positions.get('b1')!.x).toBeGreaterThan(positions.get('b')!.x);
  });

  it("hangs a parent's leaves in a column beneath it", () => {
    const nodes = [node('r'), node('p'), node('l1'), node('l2')];
    const { positions } = forest({ stack: 'leaves', card: { width: 100, height: 30 } }).init(
      input(nodes, [edge('r', 'p'), edge('p', 'l1'), edge('p', 'l2')]),
    );
    const [p, l1, l2] = ['p', 'l1', 'l2'].map((id) => positions.get(id)!);
    expect(l1!.y).toBeGreaterThan(p!.y);
    expect(l2!.y).toBeGreaterThan(l1!.y);
    expect(Math.abs(l1!.x - l2!.x)).toBeLessThan(1);
  });
});

describe('matrix', () => {
  it('puts each node in the row and column its fields name, with the rows as named bands', () => {
    const nodes = [node('a', { week: 0, day: 0 }), node('b', { week: 1, day: 3 }), node('c', { week: 1, day: 3 })];
    const result = matrixLayout({
      rows: { field: 'data.week', labels: ['W1', 'W2'] },
      columns: { field: 'data.day', labels: ['M', 'T', 'W', 'T'], size: 100 },
      gutter: 50,
    }).init(input(nodes, []));
    const at = (id: string) => result.positions.get(id)!;
    expect(at('b').x).toBe(at('c').x);
    expect(at('b').x - at('a').x).toBe(300);
    expect(at('c').y).toBeGreaterThan(at('b').y);
    expect(at('b').y).toBeGreaterThan(at('a').y);
    expect(result.regions?.filter((r) => r.id.startsWith('row:')).map((r) => r.label)).toEqual(['W1', 'W2']);
  });
});
