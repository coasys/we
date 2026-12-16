/**
 * The arranging transforms and the marks that lean on them: binning, quantiles, a waffle's cells,
 * a treemap's tiles, the beeswarm's dodge, stack offsets, log scales, curves and the label options.
 */
import { describe, expect, it } from 'vitest';

import { binEdges, dodge, largestRemainder, quantileSorted, treemapRows, waffleRows } from './arrange';
import { layout } from './layout';
import { curvePath } from './paths';
import { logTicks, transformedScale } from './scales';
import { applyTransforms, readField, toNumber } from './transform';
import type { Datum, SceneMark, VisSpec } from './types';

const data = (marks: SceneMark[], layer: string) => marks.filter((m) => m.layer === layer && m.role === 'data');

describe('bin', () => {
  it('cuts the extent into equal steps and labels each row with its bin', () => {
    const rows = applyTransforms(
      [1, 2.5, 3.9, 4, 39, 41, 55].map((v) => ({ v })),
      [{ bin: { step: 2, extent: [0, 40], clamp: true }, field: 'v', as: ['b0', 'b1'] }],
    );
    expect(rows.map((r) => [r.b0, r.b1])).toEqual([
      [0, 2],
      [2, 4],
      [2, 4],
      [4, 6],
      [38, 40],
      [38, 40],
      [38, 40],
    ]);
  });
  it('drops values past the extent unless clamped, and picks a 1-2-5 step otherwise', () => {
    const rows = applyTransforms([{ v: 5 }, { v: 50 }], [{ bin: { extent: [0, 10], step: 5 }, field: 'v', as: 'b' }]);
    expect(rows).toEqual([{ v: 5, b: 5, b_end: 10 }]);
    expect(binEdges([0, 97], { maxbins: 10 })).toEqual({ start: 0, step: 10, count: 10 });
  });
});

describe('quantile', () => {
  it('interpolates between neighbours, as spreadsheets do', () => {
    expect(quantileSorted([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantileSorted([1, 2, 3, 4, 5], 0.9)).toBeCloseTo(4.6);
    const rows = applyTransforms(
      [3, 1, 2, 4].map((v) => ({ v })),
      [{ quantile: 'v', probs: [0.5], as: ['p', 'q'] }],
    );
    expect(rows).toEqual([{ p: 0.5, q: 2.5 }]);
  });
});

describe('waffle', () => {
  it('shares cells by largest remainder, summing to exactly the whole', () => {
    const counts = largestRemainder([104, 67, 42, 36, 27], 100);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(100);
    expect(counts).toEqual([38, 24, 15, 13, 10]);
  });
  it('fills columns from the bottom so each group is one block', () => {
    const cells = waffleRows(
      [
        { k: 'a', n: 3 },
        { k: 'b', n: 1 },
      ],
      { waffle: 'n', cells: 4, columns: 2 },
      readField,
      toNumber,
    );
    expect(cells.map((c) => [c.k, c.col, c.row])).toEqual([
      ['a', 0, 0],
      ['a', 0, 1],
      ['a', 1, 0],
      ['b', 1, 1],
    ]);
  });
});

describe('treemap', () => {
  const rows: Datum[] = [
    { area: 'P', tag: 'garden', n: 412 },
    { area: 'P', tag: 'tools', n: 236 },
    { area: 'E', tag: 'fairs', n: 288 },
    { area: 'E', tag: 'meets', n: 171 },
    { area: 'H', tag: 'asks', n: 157 },
  ];
  const tiles = treemapRows(rows, { treemap: 'n', groupby: ['area'] }, [600, 400], readField, toNumber);
  const leaves = tiles.filter((t) => t.leaf);
  const area = (t: Datum) => ((t.x1 as number) - (t.x0 as number)) * ((t.y1 as number) - (t.y0 as number));

  it('gives each leaf an area in proportion to its value, filling the box', () => {
    const total = leaves.reduce((a, t) => a + area(t), 0);
    expect(total).toBeCloseTo(600 * 400, 0);
    for (const t of leaves) expect(area(t) / total).toBeCloseTo((t.n as number) / 1264, 2);
  });
  it('emits the groups too, with their depth, and keeps tiles inside the box without overlap', () => {
    expect(tiles.filter((t) => t.depth === 1).map((t) => t.area)).toEqual(['P', 'E', 'H']);
    for (const t of tiles) {
      expect(t.x0).toBeGreaterThanOrEqual(-1e-6);
      expect(t.x1).toBeLessThanOrEqual(600 + 1e-6);
    }
    for (const a of leaves)
      for (const b of leaves) {
        if (a === b) continue;
        const ix = Math.min(a.x1 as number, b.x1 as number) - Math.max(a.x0 as number, b.x0 as number);
        const iy = Math.min(a.y1 as number, b.y1 as number) - Math.max(a.y0 as number, b.y0 as number);
        expect(ix <= 1e-6 || iy <= 1e-6).toBe(true);
      }
  });
  it('leaves room for a group header and a gap between siblings', () => {
    const padded = treemapRows(
      rows,
      { treemap: 'n', groupby: ['area'], paddingTop: [0, 20], paddingInner: [8, 2] },
      [600, 400],
      readField,
      toNumber,
    );
    const p = padded.find((t) => t.depth === 1 && t.area === 'P') as Datum;
    const kids = padded.filter((t) => t.leaf && t.area === 'P');
    for (const k of kids) expect(k.y0 as number).toBeGreaterThanOrEqual((p.y0 as number) + 20 - 1e-6);
  });
});

describe('dodge', () => {
  it('moves circles off the line the least it can, and never lets two overlap', () => {
    const xs = [10, 12, 14, 30, 11];
    const rs = xs.map(() => 4);
    const ys = dodge(xs, rs, 1);
    expect(ys[3]).toBe(0);
    for (let a = 0; a < xs.length; a++)
      for (let b = a + 1; b < xs.length; b++)
        expect(Math.hypot(xs[a] - xs[b], ys[a] - ys[b])).toBeGreaterThanOrEqual(9 - 1e-6);
  });
  it('is the same every time', () => {
    const xs = Array.from({ length: 40 }, (_, i) => (i * 37) % 50);
    expect(
      dodge(
        xs,
        xs.map(() => 3),
      ),
    ).toEqual(
      dodge(
        xs,
        xs.map(() => 3),
      ),
    );
  });
});

describe('stack offsets', () => {
  const rows = ['a', 'b'].flatMap((k, s) => [0, 1, 2].map((x) => ({ x, k, v: s ? 2 : 4 + x })));
  const spec = (stack: string, extra: Record<string, unknown> = {}): VisSpec => ({
    width: 300,
    height: 200,
    padding: 0,
    data: { values: rows },
    mark: 'area',
    encoding: {
      x: { field: 'x', type: 'ordinal' },
      y: { field: 'v', type: 'quantitative', stack: stack as 'center', axis: null, ...extra },
      color: { field: 'k' },
    },
  });
  it('centres each stack on the axis', () => {
    const scene = layout(spec('center'));
    const y = scene.scales.find((s) => s.channel === 'y');
    const [lo, hi] = y?.domain as number[];
    expect(lo).toBeLessThan(0);
    expect(Math.abs(lo + hi)).toBeLessThan(1);
  });
  it('wiggles the baseline and draws every layer', () => {
    const scene = layout(spec('wiggle', { stackOrder: 'insideOut' }));
    expect(data(scene.marks, 'layer-0').filter((m) => m.kind === 'path')).toHaveLength(2);
  });
});

describe('log and sqrt scales', () => {
  it('ticks at 1, 2 and 5 a decade, and places by the log', () => {
    expect(logTicks(4, 260)).toEqual([5, 10, 20, 50, 100, 200]);
    const s = transformedScale('log', [1, 100], [0, 200]);
    expect(s(10)).toBeCloseTo(100);
    expect(s.invert(100)).toBeCloseTo(10);
  });
  it('a log x axis in a chart', () => {
    const scene = layout({
      width: 300,
      height: 100,
      data: { values: [{ v: 5 }, { v: 200 }] },
      mark: 'point',
      encoding: { x: { field: 'v', type: 'quantitative', scale: { type: 'log' } } },
    });
    const labels = scene.marks.filter((m) => m.role === 'axis' && m.kind === 'text').map((m) => m.text);
    expect(labels).toContain('10');
    expect(labels).toContain('100');
  });
});

describe('curves', () => {
  it('a monotone curve never overshoots a flat run', () => {
    const d = curvePath(
      [
        [0, 10],
        [10, 0],
        [20, 0],
        [30, 10],
      ],
      'monotone',
    );
    const ys = [...d.matchAll(/[ ,](-?[\d.]+)(?=[ C]|$)/g)].map((m) => Number(m[1]));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(-1e-6);
    expect(d.startsWith('M0,10C')).toBe(true);
  });
  it('a basis curve starts and ends on the data', () => {
    const d = curvePath(
      [
        [0, 0],
        [10, 10],
        [20, 0],
      ],
      'basis',
    );
    expect(d.startsWith('M0,0')).toBe(true);
    expect(d.endsWith('L20,0')).toBe(true);
  });
});

describe('mark options', () => {
  const weekly = ['w1', 'w2'].flatMap((w) => ['a', 'b'].map((k) => ({ w, k, n: k === 'a' ? 30 : 10 })));
  it('rounds only the top of a stack, and cuts the gap from the segment below', () => {
    const scene = layout({
      width: 200,
      height: 200,
      data: { values: weekly },
      mark: { type: 'bar', cornerRadiusEnd: 4, gap: 2 },
      encoding: { x: { field: 'w', type: 'nominal' }, y: { field: 'n', type: 'quantitative' }, color: { field: 'k' } },
    });
    const bars = data(scene.marks, 'layer-0');
    expect(bars.filter((m) => m.kind === 'path')).toHaveLength(2);
    expect(bars.filter((m) => m.kind === 'rect')).toHaveLength(2);
  });
  it('steps colours by threshold', () => {
    const scene = layout({
      data: { values: [{ v: 0 }, { v: 2 }, { v: 20 }] },
      mark: 'rect',
      encoding: {
        x: { field: 'v', type: 'nominal' },
        color: {
          field: 'v',
          type: 'quantitative',
          scale: { type: 'threshold', domain: [1, 10], range: ['a', 'b', 'c'] },
        },
      },
    });
    expect(data(scene.marks, 'layer-0').map((m) => m.fill)).toEqual(['a', 'b', 'c']);
  });
  it('pushes crowded labels apart and hides one that does not fit its box', () => {
    const scene = layout({
      width: 200,
      height: 200,
      padding: 0,
      data: {
        values: [
          { y: 10, t: 'one' },
          { y: 10.5, t: 'two' },
          { y: 50, t: 'a very long label' },
        ],
      },
      mark: { type: 'text', avoid: { gap: 14 }, halo: true },
      encoding: { y: { field: 'y', type: 'quantitative', axis: null }, text: { field: 't' } },
    });
    const [a, b] = data(scene.marks, 'layer-0');
    expect(Math.abs((a.y as number) - (b.y as number))).toBeGreaterThanOrEqual(14 - 1e-6);
    expect(a.halo).toBe('surface');
    const tiles = layout({
      width: 200,
      height: 200,
      padding: 0,
      data: { values: [{ x0: 0, x1: 30, y0: 0, y1: 40, t: 'Socials' }] },
      mark: { type: 'text', fit: true, align: 'left' },
      encoding: {
        x: { field: 'x0', scale: { type: 'identity' } },
        x2: { field: 'x1' },
        y: { field: 'y0', scale: { type: 'identity' } },
        y2: { field: 'y1' },
        text: { field: 't' },
      },
    });
    expect(data(tiles.marks, 'layer-0')).toHaveLength(0);
  });
  it('dodges points in a row into a swarm', () => {
    const scene = layout({
      width: 300,
      height: 100,
      data: { values: Array.from({ length: 12 }, () => ({ v: 10, row: 'r' })) },
      mark: { type: 'point', size: 50, dodge: true },
      encoding: { x: { field: 'v', type: 'quantitative' }, y: { field: 'row', type: 'nominal' } },
    });
    const ys = new Set(data(scene.marks, 'layer-0').map((m) => Math.round(m.cy as number)));
    expect(ys.size).toBeGreaterThan(5);
  });
  it('a treemap fills the plot through an identity scale', () => {
    const scene = layout({
      width: 300,
      height: 200,
      padding: 0,
      data: {
        values: [
          { g: 'a', n: 1 },
          { g: 'b', n: 3 },
        ],
      },
      transform: [{ treemap: 'n', groupby: [] }],
      mark: 'rect',
      encoding: {
        x: { field: 'x0', scale: { type: 'identity' } },
        x2: { field: 'x1' },
        y: { field: 'y0', scale: { type: 'identity' } },
        y2: { field: 'y1' },
      },
    });
    const rects = data(scene.marks, 'layer-0');
    const total = rects.reduce((a, m) => a + (m.width as number) * (m.height as number), 0);
    expect(total).toBeCloseTo(300 * 200, 0);
  });
});

describe('fold, count and detail', () => {
  it('folds fields into rows and lets an expression find the last row', () => {
    const rows = applyTransforms(
      [{ t: 'a', before: 1, after: 2 }],
      [{ fold: ['before', 'after'], as: ['when', 'v'] }, { filter: 'index == count - 1' }],
    );
    expect(rows).toEqual([{ t: 'a', before: 1, after: 2, when: 'after', v: 2 }]);
  });
  it('draws a line per detail value', () => {
    const scene = layout({
      width: 200,
      height: 200,
      data: {
        values: [
          { k: 'a', p: 'x', v: 1 },
          { k: 'a', p: 'y', v: 2 },
          { k: 'b', p: 'x', v: 3 },
          { k: 'b', p: 'y', v: 1 },
        ],
      },
      mark: 'line',
      encoding: { x: { field: 'p', type: 'ordinal' }, y: { field: 'v', type: 'quantitative' }, detail: { field: 'k' } },
    });
    expect(scene.marks.filter((m) => m.layer === 'layer-0' && m.kind === 'path')).toHaveLength(2);
  });
  it('draws a rule upright across a band of y', () => {
    const scene = layout({
      width: 200,
      height: 200,
      data: {
        values: [
          { k: 'a', v: 1 },
          { k: 'b', v: 3 },
        ],
      },
      mark: { type: 'rule', thickness: 20 },
      encoding: { x: { field: 'v', type: 'quantitative' }, y: { field: 'k', type: 'nominal' } },
    });
    const rule = scene.marks.find((m) => m.layer === 'layer-0' && m.kind === 'line') as SceneMark;
    expect(rule.x1).toBe(rule.x2);
    expect(Math.abs((rule.y2 as number) - (rule.y1 as number))).toBeCloseTo(20, 0);
  });
});

describe('treeRows', () => {
  const rows = [
    { id: 'space', parent: null, own: 0 },
    { id: 'garden', parent: 'space', own: 5 },
    { id: 'plans', parent: 'garden', own: 12 },
    { id: 'compost', parent: 'garden', own: 8 },
    { id: 'rota', parent: 'compost', own: 14 },
    { id: 'cafe', parent: 'space', own: 10 },
  ];
  const out = applyTransforms(rows, [{ tree: 'own', rowHeight: 20, indent: 16 }]);

  it('lists the hierarchy depth first, each node before its children', () => {
    expect(out.map((r) => r.id)).toEqual(['space', 'garden', 'plans', 'compost', 'rota', 'cafe']);
    expect(out.map((r) => r.depth)).toEqual([0, 1, 2, 2, 3, 1]);
  });

  it('places rows and their rails in pixels', () => {
    expect(out[4]).toMatchObject({ x: 48, y: 90, parentX: 32, parentY: 70, row: 4 });
    expect(out[0]).toMatchObject({ parentX: null, parentY: null });
  });

  it('sums each subtree, shares against the largest top-level branch and keys the branch', () => {
    expect(out.map((r) => r.total)).toEqual([49, 39, 12, 22, 14, 10]);
    expect(out[5]!.share).toBeCloseTo(10 / 39);
    expect(out.map((r) => r.branch)).toEqual(['space', 'garden', 'garden', 'garden', 'garden', 'cafe']);
    expect(out.map((r) => r.children)).toEqual([2, 2, 0, 1, 0, 0]);
  });
});
