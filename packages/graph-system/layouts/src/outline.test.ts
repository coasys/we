import type { GraphEdge, GraphNode } from '@we/graph-protocol';
import { describe, expect, it } from 'vitest';

import { outlineOf } from './outline';

const node = (id: string, rank: number): GraphNode => ({
  id,
  kind: 'cluster',
  type: 'Card',
  label: id,
  data: { rank },
});
const led = (source: string, target: string, kind = 'led'): GraphEdge => ({
  id: `${source}-${target}`,
  source,
  target,
  type: 'relation',
  data: { kind },
});

describe('outlineOf', () => {
  const nodes = [node('venue', 1), node('decision', 2), node('book', 3), node('chase', 4), node('access', 5)];
  const edges = [
    led('venue', 'decision'),
    led('decision', 'chase'),
    led('decision', 'book'),
    led('access', 'chase'),
    led('venue', 'access', 'other'),
  ];

  it('nests each card under what led to it, in order, and refers back to one listed above', () => {
    const rows = outlineOf(nodes, edges, { spine: { field: 'data.kind', value: 'led' }, sortBy: 'data.rank' });
    expect(rows.map((row) => [row.id, row.depth, row.ref, row.children])).toEqual([
      ['venue', 0, false, 3],
      ['decision', 1, false, 2],
      ['book', 2, false, 0],
      ['chase', 2, false, 0],
      ['access', 0, false, 1],
      ['chase', 1, true, 0],
    ]);
    // What each row is listed under, so folding a row can hide everything inside it.
    expect(rows.find((row) => row.id === 'book')?.within).toEqual(['venue', 'decision']);
  });

  it('follows every line when no spine is named', () => {
    const rows = outlineOf(nodes, edges, { sortBy: 'data.rank' });
    expect(rows[0]).toMatchObject({ id: 'venue', depth: 0 });
    expect(rows.find((row) => row.id === 'access')).toMatchObject({ depth: 1, ref: false });
  });
});

describe('outlineOf sizes', () => {
  const sized = (id: string, data: Record<string, number | string>): GraphNode => ({
    id,
    kind: 'cluster',
    type: 'Card',
    label: id,
    data,
  });
  const from = { width: 'data.canvasWidth', height: 'data.canvasHeight' };

  it('reports the box a card was given, from the fields it is told to read', () => {
    const rows = outlineOf([sized('a', { canvasWidth: 300, canvasHeight: 600 }), sized('b', {})], [], {
      sizeFrom: from,
    });
    expect(rows.find((row) => row.id === 'a')).toMatchObject({ width: 300, height: 600 });
    // A card nobody sized has none: the reader falls back to its kind's.
    const plain = rows.find((row) => row.id === 'b')!;
    expect('width' in plain || 'height' in plain).toBe(false);
  });

  it('reports no box unless both sides are positive numbers, and none when not asked', () => {
    const odd = sized('a', { canvasWidth: 300, canvasHeight: '600' });
    expect(outlineOf([odd], [], { sizeFrom: from })[0]).not.toHaveProperty('width');
    const whole = sized('a', { canvasWidth: 300, canvasHeight: 600 });
    expect(outlineOf([whole], [])[0]).not.toHaveProperty('width');
  });
});
