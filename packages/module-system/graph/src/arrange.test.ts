import { describe, expect, it } from 'vitest';

import { arrangeChildren, type ArrangeRow } from './arrange';

const row = (id: string, type: string, within: string[], ref = false): ArrangeRow => ({
  id,
  type,
  within,
  ref,
  recordId: `rec-${id}`,
  recordType: type,
});

const sizes = { Topic: { width: 200, height: 100 }, Question: { width: 200, height: 100 } };

/** A topic with two questions, one of which has an action under it, then a second topic. */
const rows: ArrangeRow[] = [
  row('t1', 'Topic', []),
  row('q1', 'Question', ['t1']),
  row('a1', 'Question', ['t1', 'q1']),
  row('q2', 'Question', ['t1']),
  row('t2', 'Topic', []),
  row('q3', 'Question', ['t2']),
];

const by = (cards: ReturnType<typeof arrangeChildren>) => Object.fromEntries(cards.map((c) => [c.node, c]));

describe('arrangeChildren', () => {
  it('places only the cards below the card, as records', () => {
    const cards = arrangeChildren({ rows, root: 't1', x: 0, y: 0, sizes });
    expect(cards.map((c) => c.node).sort()).toEqual(['rec-a1', 'rec-q1', 'rec-q2']);
    expect(cards.every((c) => c.nodeType === 'Question')).toBe(true);
  });

  it('hangs the tree below the card: children under it, grandchildren under them', () => {
    const at = by(arrangeChildren({ rows, root: 't1', x: 500, y: 300, sizes }));
    expect(at['rec-q1'].y).toBeGreaterThan(300);
    expect(at['rec-q1'].y).toBe(at['rec-q2'].y);
    expect(at['rec-a1'].y).toBeGreaterThan(at['rec-q1'].y);
  });

  it('keeps the card where it stands: the siblings are centred under it', () => {
    const at = by(arrangeChildren({ rows: rows.filter((r) => r.id !== 'a1'), root: 't1', x: 500, y: 300, sizes }));
    expect((at['rec-q1'].x + at['rec-q2'].x) / 2).toBeCloseTo(500, 0);
  });

  it('keeps boxes clear of one another across and down', () => {
    const cards = arrangeChildren({ rows, root: 't1', x: 0, y: 0, sizes });
    for (const a of cards)
      for (const b of cards) {
        if (a === b) continue;
        const apart = Math.abs(a.x - b.x) >= 200 || Math.abs(a.y - b.y) >= 100;
        expect(apart).toBe(true);
      }
  });

  it('gives a card listed under two parents the place of its first listing', () => {
    const shared = [...rows.filter((r) => r.id !== 'a1'), row('q1', 'Question', ['t1', 'q2'], true)];
    const cards = arrangeChildren({ rows: shared, root: 't1', x: 0, y: 0, sizes });
    expect(cards.filter((c) => c.node === 'rec-q1')).toHaveLength(1);
  });

  it('answers nothing for a card with nothing under it, or one that is not listed', () => {
    expect(arrangeChildren({ rows, root: 'q2', x: 0, y: 0, sizes })).toEqual([]);
    expect(arrangeChildren({ rows, root: 'nope', x: 0, y: 0, sizes })).toEqual([]);
  });

  it('keeps clear of a card somebody resized, by the size it has rather than its kind’s', () => {
    const tall = rows.map((r) => (r.id === 't1' ? { ...r, width: 200, height: 600 } : r));
    const plain = by(arrangeChildren({ rows, root: 't1', x: 0, y: 0, sizes }));
    const resized = by(arrangeChildren({ rows: tall, root: 't1', x: 0, y: 0, sizes }));
    // Positions are centres: the child's top edge clears the 600 high card's bottom edge (300 below its centre).
    expect(resized['rec-q1'].y - 50).toBeGreaterThanOrEqual(300);
    expect(plain['rec-q1'].y).toBeLessThan(600);
    // A card's own size is its own: the rows nobody resized still use the kind's.
    expect(resized['rec-a1'].y - resized['rec-q1'].y).toBeLessThan(600);
  });

  it('keeps clear of a card somebody resized below, by half of it and not the level above only', () => {
    const tall = rows.map((r) => (r.id === 'q1' ? { ...r, width: 200, height: 600 } : r));
    const plain = by(arrangeChildren({ rows, root: 't1', x: 0, y: 0, sizes }));
    const resized = by(arrangeChildren({ rows: tall, root: 't1', x: 0, y: 0, sizes }));
    // The 100 high root over the 600 high child: 50 + 64 + 300 between their centres.
    expect(resized['rec-q1'].y).toBe(414);
    expect(plain['rec-q1'].y).toBe(164);
    // The child's own children sit below its whole 600: 300 + 64 + 50.
    expect(resized['rec-a1'].y - resized['rec-q1'].y).toBe(414);
  });

  it('ignores a size that is not a positive box', () => {
    const odd = rows.map((r) => (r.id === 't1' ? { ...r, width: 0, height: Number.NaN } : r));
    expect(arrangeChildren({ rows: odd, root: 't1', x: 0, y: 0, sizes })).toEqual(
      arrangeChildren({ rows, root: 't1', x: 0, y: 0, sizes }),
    );
  });

  it('is the same answer each time', () => {
    const run = () => arrangeChildren({ rows, root: 't1', x: 12, y: 34, sizes });
    expect(run()).toEqual(run());
  });
});
