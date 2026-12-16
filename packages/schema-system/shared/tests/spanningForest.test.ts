/**
 * The one tree the sidebar's Knowledge shows.
 *
 * Oldest structural link wins; a later link into a card that has a parent is a reference; a link that
 * would close a cycle is a reference; typed links never build the tree; a card with no structural link
 * is not in it.
 */
import { describe, expect, it } from 'vitest';

import { spanningForest } from '../src/spanningForest';

const link = (id: string, source: string, target: string, createdAt: string, relationshipTypeId = '') => ({
  id,
  source,
  target,
  createdAt,
  relationshipTypeId,
});
const at = (n: number) => new Date(Date.UTC(2026, 0, n)).toISOString();
const cards = (...ids: string[]) => ids.map((id) => ({ id }));

describe('spanningForest', () => {
  it('puts a target under its source, and the source at the top, as interpretation writes a link', () => {
    const f = spanningForest(cards('goal', 'a'), [link('l1', 'goal', 'a', at(1))]);
    expect(f.roots).toEqual(['goal']);
    expect(f.children).toEqual({ goal: ['a'] });
    expect(f.references).toEqual({});
  });

  it('keeps the oldest link as the parent, whatever order the links are given in', () => {
    const newer = link('l2', 'other', 'a', at(5));
    const older = link('l1', 'goal', 'a', at(2));
    const f = spanningForest(cards('goal', 'other', 'a'), [newer, older]);
    expect(f.children.goal).toEqual(['a']);
    expect(f.children.other).toBeUndefined();
  });

  it('shows a later second parent as a reference under it', () => {
    const f = spanningForest(cards('goal', 'other', 'a'), [
      link('l1', 'goal', 'a', at(1)),
      link('l2', 'other', 'a', at(2)),
    ]);
    expect(f.children).toEqual({ goal: ['a'] });
    expect(f.references).toEqual({ other: ['a'] });
    expect(f.roots).toEqual(['goal', 'other']);
  });

  it('shows a link that would close a cycle as a reference', () => {
    const f = spanningForest(cards('a', 'b', 'c'), [
      link('l1', 'b', 'a', at(1)),
      link('l2', 'c', 'b', at(2)),
      link('l3', 'a', 'c', at(3)),
    ]);
    // c is the top; b under c; a under b. The link a -> c would make c sit under a.
    expect(f.roots).toEqual(['c']);
    expect(f.children).toEqual({ b: ['a'], c: ['b'] });
    expect(f.references).toEqual({ a: ['c'] });
  });

  it('ignores a typed link, and a link to itself, or to a card that is not placed', () => {
    const f = spanningForest(cards('a', 'b'), [
      link('l1', 'b', 'a', at(1), 'depends-on'),
      link('l2', 'a', 'a', at(2)),
      link('l3', 'ghost', 'a', at(3)),
    ]);
    expect(f.roots).toEqual([]);
    expect(f.children).toEqual({});
    expect(f.references).toEqual({});
  });

  it('leaves out a card with no structural link, and one with only typed links', () => {
    const f = spanningForest(cards('goal', 'a', 'lonely', 'typed'), [
      link('l1', 'goal', 'a', at(1)),
      link('l2', 'goal', 'typed', at(2), 'blocks'),
    ]);
    const shown = [...f.roots, ...Object.values(f.children).flat(), ...Object.values(f.references).flat()];
    expect(shown.sort()).toEqual(['a', 'goal']);
  });

  it('shows a card that only references point at as a top, with the reference under it', () => {
    const f = spanningForest(cards('goal', 'b', 'a'), [link('l1', 'goal', 'a', at(1)), link('l2', 'b', 'a', at(2))]);
    expect(f.roots).toEqual(['goal', 'b']);
    expect(f.children).toEqual({ goal: ['a'] });
    expect(f.references).toEqual({ b: ['a'] });
  });

  it('decides the same way for equal timestamps, by link id', () => {
    const l1 = link('l1', 'x', 'a', at(1));
    const l2 = link('l2', 'y', 'a', at(1));
    const nodes = cards('x', 'y', 'a');
    const one = spanningForest(nodes, [l1, l2]);
    const two = spanningForest(nodes, [l2, l1]);
    expect(two).toEqual(one);
    expect(one.children).toEqual({ x: ['a'] });
    expect(one.references).toEqual({ y: ['a'] });
  });

  it('moves a card to its next-oldest parent when its tree link is deleted', () => {
    const l1 = link('l1', 'goal', 'a', at(1));
    const l2 = link('l2', 'other', 'a', at(2));
    const l3 = link('l3', 'third', 'a', at(3));
    const nodes = cards('goal', 'other', 'third', 'a');
    expect(spanningForest(nodes, [l1, l2, l3]).children).toEqual({ goal: ['a'] });
    const after = spanningForest(nodes, [l2, l3]);
    expect(after.children).toEqual({ other: ['a'] });
    expect(after.references).toEqual({ third: ['a'] });
  });

  it('never moves a placed card when a newer link arrives', () => {
    const before = spanningForest(cards('goal', 'other', 'a'), [link('l1', 'goal', 'a', at(1))]);
    const after = spanningForest(cards('goal', 'other', 'a'), [
      link('l1', 'goal', 'a', at(1)),
      link('l9', 'other', 'a', at(9)),
    ]);
    expect(after.children).toEqual(before.children);
  });

  it('shows the same pair said twice once', () => {
    const f = spanningForest(cards('goal', 'a'), [link('l1', 'goal', 'a', at(1)), link('l2', 'goal', 'a', at(2))]);
    expect(f.children).toEqual({ goal: ['a'] });
    expect(f.references).toEqual({});
  });

  it('lists every card below a card, nearest first, for a tree that is only nested so far', () => {
    const f = spanningForest(cards('r', 'a', 'b', 'c'), [
      link('l1', 'r', 'a', at(1)),
      link('l2', 'a', 'b', at(2)),
      link('l3', 'b', 'c', at(3)),
    ]);
    expect(f.descendants.r).toEqual(['a', 'b', 'c']);
    expect(f.descendants.a).toEqual(['b', 'c']);
    expect(f.descendants.c).toBeUndefined();
  });

  it('keys cards by id, with the entries it was given', () => {
    const goal = { id: 'goal', title: 'Goal' };
    const f = spanningForest([goal, { id: 'a' }], [link('l1', 'goal', 'a', at(1))]);
    expect(f.cards.goal).toBe(goal);
  });

  it('answers an empty forest for input that is not lists', () => {
    expect(spanningForest(undefined, 'x')).toEqual({
      roots: [],
      children: {},
      references: {},
      descendants: {},
      cards: {},
    });
  });

  it('orders links without a creation time after those with one', () => {
    const f = spanningForest(cards('x', 'y', 'a'), [
      { id: 'l0', source: 'x', target: 'a', relationshipTypeId: '' },
      link('l1', 'y', 'a', at(1)),
    ]);
    expect(f.children).toEqual({ y: ['a'] });
    expect(f.references).toEqual({ x: ['a'] });
  });
});
