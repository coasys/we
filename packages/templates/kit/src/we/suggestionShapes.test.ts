/**
 * The shape filter's rule: which cards a canvas leaves off for a choice of shapes. The rule is
 * evaluated by the expression engine the renderer uses and applied with the graph's own `matches`, so
 * what is checked is what the canvas does, not the shape of the schema.
 */
import { matches } from '@we/graph-core';
import { evaluateExpression, listFunctions, parseExpression } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { hideSuggestedShapes, SHAPES_PARAM, suggestionShapeFilter } from './suggestionShapes.ts';

const run = (prop: unknown, roots: Record<string, unknown>) =>
  evaluateExpression(parseExpression((prop as { $: string }).$), {
    root: (name) => ({ bound: name in roots, value: roots[name] }),
    call: (name, args) =>
      listFunctions()
        .find((f) => f.name === name)
        ?.impl(args, { context: {}, stores: {} }),
  });

type Card = Parameters<typeof matches>[0];
const card = (id: string, type: string, data: Record<string, unknown> = {}): Card =>
  ({ id, kind: 'entity', type, data }) as Card;

const cards = [
  card('goal-suggested', 'StateOfAffair', { pending: true }),
  card('goal-accepted', 'StateOfAffair'),
  card('question-suggested', 'Question', { pending: true }),
  card('question-accepted', 'Question'),
  card('work-suggested', 'WorkItem', { pending: true }),
  // An agreed record with a change suggested is not a suggestion of the record.
  card('work-changed', 'WorkItem', { changed: true }),
  card('call', 'CollectionBlock', { kind: 'call' }),
];

const places = [{ type: 'CollectionBlock', 'data.kind': 'call' }];

/** The ids a canvas left off when the address says `hideShapes=<hide>`. */
const leftOff = (hide: string | undefined, always = places) => {
  const clauses = run(hideSuggestedShapes(always), {
    navigation: { params: hide === undefined ? {} : { [SHAPES_PARAM]: hide } },
  }) as Parameters<typeof matches>[1][];
  return cards.filter((c) => clauses.some((clause) => matches(c, clause!))).map((c) => c.id);
};

describe('hideSuggestedShapes', () => {
  it('leaves off only the places while no shape is switched off', () => {
    expect(leftOff(undefined)).toEqual(['call']);
    expect(leftOff('')).toEqual(['call']);
  });

  it('leaves off nothing at all when there are no places either', () => {
    expect(leftOff(undefined, [])).toEqual([]);
  });

  it('puts away the unaccepted finds of a shape that is switched off', () => {
    expect(leftOff('Question')).toEqual(['question-suggested', 'call']);
  });

  it('never puts away an accepted record, or an agreed one with a change suggested', () => {
    const off = leftOff('StateOfAffair,Question,WorkItem');
    expect(off).not.toContain('goal-accepted');
    expect(off).not.toContain('question-accepted');
    expect(off).not.toContain('work-changed');
    expect(off).toEqual(['goal-suggested', 'question-suggested', 'work-suggested', 'call']);
  });

  it('keeps the suggestions of shapes that are not named', () => {
    expect(leftOff('Question,WorkItem')).toEqual(['question-suggested', 'work-suggested', 'call']);
  });

  it('takes a clause with an operator, so a canvas can leave off what is unplaced', () => {
    const unplacedFinds = { 'data.origin': { exists: true }, 'data.x': { exists: false } };
    const finds = [
      // Placed at the origin: a zero is a position.
      card('placed-find', 'TaskBlock', { origin: 'call-1', x: 0, y: 0 }),
      card('loose-find', 'TaskBlock', { origin: 'call-1' }),
      card('note', 'TaskBlock'),
    ];
    const clauses = run(hideSuggestedShapes([unplacedFinds]), { navigation: { params: {} } }) as Parameters<
      typeof matches
    >[1][];
    expect(finds.filter((c) => clauses.some((clause) => matches(c, clause!))).map((c) => c.id)).toEqual(['loose-find']);
  });
});

describe('suggestionShapeFilter', () => {
  const rows = [
    { id: 'a', kind: 'create', entity: 'StateOfAffair' },
    { id: 'b', kind: 'create', entity: 'Question' },
    { id: 'c', kind: 'create', entity: 'Question' },
    { id: 'd', kind: 'update', entity: 'WorkItem' },
  ];
  const filter = suggestionShapeFilter({ proposals: 'modules.transcribe.pendingProposals' });
  const shown = (hide: string | undefined, suggested = rows) =>
    run((filter.props as { condition: unknown }).condition, {
      navigation: { params: hide === undefined ? {} : { [SHAPES_PARAM]: hide } },
      modules: { transcribe: { pendingProposals: suggested } },
    });

  it('is there while suggestions wait, and absent on a canvas with none', () => {
    expect(shown(undefined)).toBe(true);
    expect(shown(undefined, [])).toBe(false);
  });

  it('stays while a shape is switched off, even with nothing waiting, so it can be switched back on', () => {
    expect(shown('Question', [])).toBe(true);
  });
});
