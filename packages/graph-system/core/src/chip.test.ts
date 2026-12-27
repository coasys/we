/**
 * A chip is as wide as its label, sized by the engine, so the box that is painted, picked and kept
 * apart by a layout is one box.
 */
import type { GraphNode } from '@we/graph-protocol';
import { describe, expect, it } from 'vitest';

import { initialsOf, nodeVisual, textWidth } from './index';

const node = (label: string, data: Record<string, unknown> = {}): GraphNode =>
  ({ id: label, kind: 'resource', type: 't', label, data }) as GraphNode;
const NONE = new Map();

describe('a chip', () => {
  it('is as wide as its label, plus its lead', () => {
    const plain = nodeVisual(node('Seed swap recap'), { shape: 'chip' }, NONE);
    const dotted = nodeVisual(node('Seed swap recap'), { shape: 'chip', lead: 'dot' }, NONE);
    const short = nodeVisual(node('Herb bed'), { shape: 'chip' }, NONE);
    expect(plain.height).toBe(22);
    expect(plain.width).toBeGreaterThan(short.width!);
    expect(dotted.width! - plain.width!).toBe(9);
  });

  it('carries initials read off the node or made from the label', () => {
    expect(nodeVisual(node('Maya Okafor'), { shape: 'chip', lead: 'initials' }, NONE).initials).toBe('MO');
    expect(
      nodeVisual(
        node('Maya Okafor', { ini: 'MK' }),
        { shape: 'chip', lead: 'initials', initials: { from: 'data.ini' } },
        NONE,
      ).initials,
    ).toBe('MK');
    expect(initialsOf('aiko tanaka hill')).toBe('AT');
    expect(initialsOf('Mara')).toBe('MA');
  });

  it('grows to fit a longer second line', () => {
    const visual = nodeVisual(node('Plots'), { shape: 'chip', detail: 'Tomás Reyes and two others' }, NONE);
    expect(visual.detail).toBe('Tomás Reyes and two others');
    expect(visual.width).toBeGreaterThan(nodeVisual(node('Plots'), { shape: 'chip' }, NONE).width!);
  });

  it('measures wide letters wider than narrow ones', () => {
    expect(textWidth('MMMM', 11)).toBeGreaterThan(textWidth('iiii', 11));
  });
});

describe('a chip led by an icon', () => {
  it('makes room for the glyph before the label', () => {
    const plain = nodeVisual(node('New flow'), { shape: 'chip' }, NONE);
    const led = nodeVisual(node('New flow'), { shape: 'chip', lead: 'icon', icon: 'plus' }, NONE);
    expect(led.lead).toBe('icon');
    expect(led.icon).toBe('plus');
    expect(led.width).toBeGreaterThan(plain.width!);
  });
});

describe('a chip as a card', () => {
  it('keeps the corners it is given and leaves a larger glyph room beside two lines', () => {
    const card = nodeVisual(
      node('Proposal', { note: 'shape' }),
      { shape: 'chip', lead: 'icon', icon: 'scales', detail: { from: 'data.note' }, radius: 13 },
      NONE,
    );
    const line = nodeVisual(node('Proposal'), { shape: 'chip', lead: 'icon', icon: 'scales' }, NONE);
    expect(card.radius).toBe(13);
    expect(line.radius).toBeUndefined();
    expect(card.width).toBeGreaterThan(line.width!);
  });
});
