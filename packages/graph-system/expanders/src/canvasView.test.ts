import { describe, expect, it } from 'vitest';

import {
  applyView,
  canvasView,
  cardShape,
  childCounts,
  DEFAULT_CANVAS_VIEW as D,
  SIZE_STEPS,
  sizeStep,
  toggleCollapsed,
  type ViewCard,
  visibleCards,
} from './canvasView';

const tree: ViewCard[] = [
  { id: 'a' },
  { id: 'b', parent: 'a' },
  { id: 'c', parent: 'a' },
  { id: 'd', parent: 'b' },
  { id: 'e' },
];

describe('canvas view', () => {
  it('counts direct children', () => {
    expect(Object.fromEntries(childCounts(tree))).toEqual({ a: 2, b: 1 });
  });

  it('draws an empty card as a dot and a heavier card bigger, capped', () => {
    expect(cardShape(0, D).form).toBe('dot');
    const one = cardShape(1, D);
    const many = cardShape(10, D);
    expect(many.width).toBeGreaterThan(one.width);
    expect(cardShape(1e9, D).width).toBe(360);
  });

  it('snaps a card to one of four sizes, and its content scale with it', () => {
    const scales = new Set([1, 2, 3, 5, 8, 20, 100, 1e6].map((w) => cardShape(w, D).scale));
    for (const s of scales) expect(SIZE_STEPS).toContain(s);
    expect(sizeStep(0)).toBe(1);
    expect(sizeStep(1e9)).toBe(2);
    // Monotone: more weight never draws a smaller card.
    let last = 0;
    for (let w = 0; w < 500; w++) {
      expect(sizeStep(w)).toBeGreaterThanOrEqual(last);
      last = sizeStep(w);
    }
    const big = cardShape(1e9, D);
    expect(big).toEqual({ form: 'card', width: 360, height: 270, scale: 2 });
    expect(cardShape(0, D).scale).toBe(1);
  });

  it('honours toggles', () => {
    expect(cardShape(0, { ...D, dots: false }).form).toBe('card');
    expect(cardShape(50, { ...D, sizeByWeight: false })).toEqual({ form: 'card', width: 180, height: 135, scale: 1 });
    expect(cardShape(0, { ...D, signalWeight: 1 }).form).toBe('dot');
  });

  it('signals add weight when weighted', () => {
    const v = canvasView([{ id: 'x', signals: 3 }], new Set(), { ...D, signalWeight: 1 });
    expect(v.get('x')?.form).toBe('card');
  });

  it('collapse hides the whole subtree but keeps the collapsed card', () => {
    expect([...visibleCards(tree, new Set(['a']), D)].sort()).toEqual(['a', 'e']);
    expect(visibleCards(tree, new Set(['a']), { ...D, collapse: false }).size).toBe(5);
  });

  it('reports how many cards a collapsed card hides', () => {
    const v = canvasView(tree, new Set(['a']));
    expect(v.get('a')?.hidden).toBe(3);
    expect(v.has('d')).toBe(false);
  });

  it('toggles and survives cycles', () => {
    expect(toggleCollapsed(toggleCollapsed(new Set(), 'a'), 'a').size).toBe(0);
    const cyc: ViewCard[] = [
      { id: 'p', parent: 'q' },
      { id: 'q', parent: 'p' },
    ];
    expect(visibleCards(cyc, new Set(['p']), D)).toEqual(new Set(['p']));
  });

  it('keeps the smallest card of an all-collapsed parent cycle drawn', () => {
    const cyc: ViewCard[] = [{ id: 'q', parent: 'p' }, { id: 'p', parent: 'q' }, { id: 'z' }];
    expect(visibleCards(cyc, new Set(['p', 'q']), D)).toEqual(new Set(['p', 'z']));
  });

  it('forwards signalsCount so signalWeight counts it', () => {
    const nodes = [{ id: 'we-graph://entity/d/T/a', data: { signalsCount: 3 } }];
    const out = applyView(nodes, [], { config: { dots: true, signalWeight: 1, dotMaxWeight: 0 } });
    expect(out.nodes[0].data).toMatchObject({ viewForm: 'card' });
    const none = applyView(nodes, [], { config: { dots: true, signalWeight: 0, dotMaxWeight: 0 } });
    expect(none.nodes[0].data).toMatchObject({ viewForm: 'dot' });
  });

  it('stands the nearest drawn ancestor in for a focus a collapse hid', () => {
    const nodes: { id: string; data?: Record<string, unknown> }[] = [
      { id: 'we-graph://entity/d/T/a', data: {} },
      { id: 'we-graph://entity/d/T/b', data: { origin: 'a' } },
      { id: 'we-graph://entity/d/T/c', data: { origin: 'b' } },
    ];
    const out = applyView(nodes, [], { collapsed: ['a'], focus: 'c' });
    expect(out.nodes.map((n) => n.data?.inFocus)).toEqual([true]);
  });
});
