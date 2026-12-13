import type { SchemaNode } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { cardFace, DIN_RATIO, perforatedOutline, stampFrame } from './cardFace.ts';

const text = (s: string): SchemaNode => ({ type: 'we-text', children: [s] });
const walk = (node: SchemaNode): SchemaNode[] => [
  node,
  ...(node.children ?? [])
    .filter((c): c is SchemaNode => typeof c === 'object' && c !== null && 'type' in c)
    .flatMap(walk),
  ...Object.values(node.props ?? {})
    .filter((v): v is SchemaNode => typeof v === 'object' && v !== null && 'type' in v)
    .flatMap(walk),
];

describe('cardFace', () => {
  it('is a DIN card that container units measure', () => {
    const card = cardFace({ face: text('x') });
    expect(card.props).toMatchObject({ aspectRatio: DIN_RATIO, containerUnits: true, position: 'relative' });
  });

  it('leaves the face out, not hidden, when the card lies face down', () => {
    const card = cardFace({ face: text('secret'), faceDown: true, back: text('back') });
    const texts = walk(card).flatMap((n) => n.children ?? []);
    expect(texts).toContain('back');
    expect(texts).not.toContain('secret');
  });

  it('chooses face or back by an expression', () => {
    const card = cardFace({ face: text('front'), faceDown: { $: 'zome.locked' }, back: text('back') });
    const choice = walk(card).find((n) => n.type === '$if');
    expect(choice?.props?.condition).toEqual({ $: 'zome.locked' });
  });

  it('drops the top corners below the header rule', () => {
    const card = cardFace({ face: text('x'), topLeft: text('tl'), unread: true });
    const square = walk(card).find((n) => n.type === 'Row');
    expect(square?.children).toContainEqual(text('tl'));
    expect(square?.props).toMatchObject({ top: '5px', left: '0' });
  });

  it('keeps a mini card to its face and bottom corners', () => {
    const card = cardFace({ face: text('x'), topLeft: text('tl'), unread: true, mini: true, bottomLeft: text('bl') });
    expect(walk(card).some((n) => n.type === 'Row')).toBe(false);
    expect(walk(card).flatMap((n) => n.children ?? [])).toContain('bl');
  });

  it('fades by a share of its colour', () => {
    expect(cardFace({ face: text('x'), saturation: 0.4 }).props?.filter).toBe('saturate(0.4)');
    expect(cardFace({ face: text('x'), saturation: { $: 'z.colour' } }).props?.filter).toEqual({
      $: "'saturate(' + (z.colour) + ')'",
    });
  });
});

describe('perforatedOutline', () => {
  it('is one closed path of commands and numbers', () => {
    const d = perforatedOutline(250, 347, 16, 3);
    expect(d).toMatch(/^M[\d.]+ 0 .* Z$/);
    expect(d).toMatch(/^[MLAZ0-9.\s-]+$/);
  });

  it('notches every edge, with a hole on each corner', () => {
    const d = perforatedOutline(100, 50, 10, 2);
    // 10 along each long edge and 5 along each short one, corners counted once: 2 × (10 + 5) = 30.
    expect(d.match(/A/g)).toHaveLength(30);
  });
});

describe('stampFrame', () => {
  it('draws its edge behind what it holds', () => {
    const stamp = stampFrame(text('card'));
    expect(stamp.children?.[0]).toMatchObject({ type: 'we-shape', props: { fit: 'stretch' } });
    expect((stamp.children?.[1] as SchemaNode).children).toContainEqual(text('card'));
  });
});
