import { CORE_MANIFEST } from '@we/entities/manifest';
import type { EvaluationEnv } from '@we/schema-shared';
import { evaluateExpression, parseExpression } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { CANVAS_RECORD_CARD, canvasCard, flowScopeChildren } from '../src/shared/shapes/canvasCard';
import { displayFor } from '../src/shared/shapes/recordDisplay';

const task = displayFor({
  entity: 'TaskBlock',
  label: 'Task',
  icon: 'check-square',
  schema: CORE_MANIFEST.entities.TaskBlock,
  authorable: false,
});

const states = [
  { slug: 'todo', name: 'To do', fill: '#705ec9' },
  { slug: 'in-review', name: 'In review', fill: '#f8cd51' },
];

describe('canvasCard', () => {
  it('heads a card with its kind and name, and lists what the record holds', () => {
    const card = canvasCard({
      type: 'TaskBlock',
      label: 'Ship the docs',
      data: {
        title: 'Ship the docs',
        description: 'Before Friday',
        status: 'in-review',
        priority: 'high',
        dueDate: '2026-09-14',
        assignee: '',
      },
      display: task,
      states,
      locale: 'en-GB',
    });

    expect(card.icon).toBe('check-square');
    expect(card.kind).toBe('Task');
    expect(card.title).toBe('Ship the docs');
    // The title is the heading, not a line; an empty assignee is left to the inspector.
    expect(card.lines.map((line) => line.name)).toEqual(['status', 'priority', 'dueDate']);
    expect(card.prose).toEqual([
      { name: 'description', label: '', text: 'Before Friday', swatch: '', swatchRadius: '' },
    ]);
  });

  it('shows a state by what the community calls it, in its colour', () => {
    const card = canvasCard({
      type: 'TaskBlock',
      label: 'x',
      data: { status: 'in-review' },
      display: task,
      states,
    });
    expect(card.lines[0]).toMatchObject({ label: 'Status', text: 'In review', swatch: '#f8cd51', swatchRadius: '50%' });
  });

  it('shows a slug nothing defines as itself, with no colour', () => {
    const card = canvasCard({ type: 'TaskBlock', label: 'x', data: { status: 'parked' }, display: task, states });
    expect(card.lines[0]).toMatchObject({ text: 'parked', swatch: '' });
  });

  it('reads a calendar day in UTC, so it is the same day everywhere', () => {
    const card = canvasCard({
      type: 'TaskBlock',
      label: 'x',
      data: { dueDate: '2026-09-14' },
      display: task,
      states,
      locale: 'en-GB',
    });
    expect(card.lines[0].text).toBe('14 Sept 2026');
  });

  it('keeps a value that will not parse as a date as it was stored', () => {
    const card = canvasCard({ type: 'TaskBlock', label: 'x', data: { dueDate: 'soon' }, display: task, states });
    expect(card.lines[0].text).toBe('soon');
  });

  it('leaves out false and nothing, and keeps 0', () => {
    const sighting = displayFor({
      entity: 'Sighting',
      authorable: true,
      schema: {
        properties: {
          species: { type: 'string', required: true },
          confirmed: { type: 'boolean' },
          flagged: { type: 'boolean' },
          count: { type: 'number' },
          place: { type: 'string' },
        },
        relations: {},
      },
    });
    const card = canvasCard({
      type: 'Sighting',
      label: 'heron',
      data: { species: 'heron', confirmed: true, flagged: false, count: 0, place: '' },
      display: sighting,
      states,
    });
    expect(card.lines.map((line) => [line.name, line.text])).toEqual([
      ['confirmed', 'Yes'],
      ['count', '0'],
    ]);
  });

  it('carries the counts the seed read, and nothing for a card nobody has touched', () => {
    const touched = canvasCard({
      type: 'TaskBlock',
      label: 'x',
      data: { signalsCount: 3, responsesCount: 2 },
      display: task,
      states,
    });
    expect(touched).toMatchObject({ signals: 3, responses: 2 });
    // The seed leaves a zero out entirely, so the card has to read an absent field as nothing —
    // and a count is never a *line*, which would caption the card "Signals count: 3".
    const untouched = canvasCard({ type: 'TaskBlock', label: 'x', data: {}, display: task, states });
    expect(untouched).toMatchObject({ signals: 0, responses: 0 });
    expect(touched.lines.map((line) => line.name)).toEqual([]);
  });

  it('draws no heading for a record with no name, since the header already says what it is', () => {
    const card = canvasCard({ type: 'TaskBlock', label: 'TaskBlock', data: {}, display: task, states });
    expect(card.title).toBe('');
  });

  it('still says what a record is when its model is unknown', () => {
    const card = canvasCard({
      type: 'SightingBlock',
      label: 'A heron',
      data: { species: 'heron' },
      display: undefined,
      states,
    });
    expect(card).toMatchObject({ icon: 'cube', kind: 'Sighting', title: 'A heron', lines: [], prose: [] });
  });
});

describe('CANVAS_RECORD_CARD', () => {
  const expressions: string[] = [];
  const types: string[] = [];
  (function walk(value: unknown): void {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    if (typeof record.$ === 'string') expressions.push(record.$);
    if (typeof record.type === 'string') types.push(record.type);
    Object.values(record).forEach(walk);
  })(CANVAS_RECORD_CARD);

  const evaluate = (source: string, scope: Record<string, unknown>) => {
    const env: EvaluationEnv = {
      root: (name) => ({ bound: name in scope, value: scope[name] }),
      call: () => undefined,
    };
    return evaluateExpression(parseExpression(source), env);
  };

  it('parses', () => {
    expect(expressions.length).toBeGreaterThan(0);
    for (const source of expressions) expect(() => parseExpression(source)).not.toThrow();
  });

  /*
    The fragment has to wrap to a shaped card, which a flex box cannot, and has to keep pointer events
    off, which `$if`'s wrapper does not. See the fragment's own docblock.
  */
  it('uses no flex layout component and no conditional wrapper', () => {
    expect(types.filter((type) => ['Row', 'Column', 'Grid', '$if', '$animate'].includes(type))).toEqual([]);
  });

  it('hides a caption and a swatch that have nothing to show', () => {
    const caption = expressions.find((source) => source.startsWith('line.label ?')) ?? '';
    const swatch = expressions.find((source) => source.startsWith('line.swatch ?')) ?? '';
    expect(evaluate(caption, { line: { label: '' } })).toBe('display: none;');
    expect(evaluate(caption, { line: { label: 'Status' } })).toContain('opacity');
    expect(evaluate(swatch, { line: { swatch: '' } })).toBe('display: none;');
    expect(evaluate(swatch, { line: { swatch: '#f8cd51', swatchRadius: '50%' } })).toContain(
      'border-radius: 50%; background: #f8cd51;',
    );
  });

  it('draws the reaction and reply counts only where there are any', () => {
    // A canvas of untouched cards must gain no furniture at all — the rule the board and calendar
    // summaries follow, expressed here as `display: none` because the fragment cannot use `$if`.
    const line = expressions.find((source) => source.startsWith('card.signals || card.responses ?')) ?? '';
    const reactions = expressions.find((source) => source.startsWith('card.signals ?')) ?? '';
    const replies = expressions.find((source) => source.startsWith('card.responses ?')) ?? '';
    expect(evaluate(line, { card: { signals: 0, responses: 0 } })).toBe('display: none;');
    expect(evaluate(line, { card: { signals: 0, responses: 2 } })).toContain('font-size');
    expect(evaluate(reactions, { card: { signals: 0 } })).toBe('display: none;');
    expect(evaluate(replies, { card: { responses: 0 } })).toBe('display: none;');
  });

  it('says "suggested" on a draft, floated clear of the shape, and nothing on an agreed card', () => {
    // A draft on a board and in the calendar carries the badge; the canvas said it by fade alone.
    const badge = expressions.find((source) => source.startsWith('card.pending ?')) ?? '';
    expect(evaluate(badge, { card: { pending: true } })).toContain('float: right');
    expect(evaluate(badge, { card: { pending: false } })).toBe('display: none;');
    expect(evaluate(badge, { card: { pending: true } })).toContain('var(--we-role-warning)');
    expect(canvasCard({ type: 'TaskBlock', label: 'x', data: { pending: true }, display: task, states }).pending).toBe(
      true,
    );
    expect(canvasCard({ type: 'TaskBlock', label: 'x', data: {}, display: task, states }).pending).toBe(false);
  });

  it('says "by AI" on a card a model made, and nothing on one a person made', () => {
    // The board's sparkle, in words: a canvas card takes no pointer, so it cannot hover.
    const mark = expressions.find((source) => source.startsWith('card.generated ?')) ?? '';
    expect(evaluate(mark, { card: { generated: true } })).toContain('inline-flex');
    expect(evaluate(mark, { card: { generated: false } })).toBe('display: none;');
    const card = (data: Record<string, unknown>) =>
      canvasCard({ type: 'TaskBlock', label: 'x', data, display: task, states });
    expect(card({ madeBy: 'run-1' }).generated).toBe(true);
    expect(card({ origin: 'call-1' }).generated).toBe(true);
    expect(card({}).generated).toBe(false);
  });
});

describe('canvasCard flows', () => {
  const review = {
    flow: 'flow-review',
    name: 'Review',
    states: [
      { slug: 'draft', name: 'Draft', fill: '#999999' },
      { slug: 'approved', name: 'Approved', fill: '#3fa34d' },
    ],
  };
  const base = { type: 'TaskBlock', label: 'x', data: {}, display: task, states };

  it('has no flow badges on a record no flow runs on', () => {
    expect(canvasCard(base).flows).toEqual([]);
    expect(canvasCard({ ...base, runs: [], flows: [review] }).flows).toEqual([]);
  });

  it('badges a run with its flow name, state name and the state colour', () => {
    const card = canvasCard({
      ...base,
      flows: [review],
      runs: [{ id: 'r1', flow: 'flow-review', state: 'approved', scope: ['c1', 'c2'] }],
    });
    expect(card.flows).toEqual([
      {
        run: 'r1',
        flow: 'flow-review',
        name: 'Review',
        state: 'Approved',
        swatch: '#3fa34d',
        swatchRadius: '50%',
        scope: ['c1', 'c2'],
      },
    ]);
  });

  it('falls back to the space task states, then to the slug with no colour', () => {
    const card = canvasCard({
      ...base,
      flows: [
        { flow: 'f2', name: 'A tasks', states: [] },
        { flow: 'f3', name: 'B old', states: [] },
      ],
      runs: [
        { id: 'a', flow: 'f2', state: 'in-review' },
        { id: 'b', flow: 'f3', state: 'gone' },
      ],
    });
    expect(card.flows.map((f) => [f.state, f.swatch, f.swatchRadius])).toEqual([
      ['In review', '#f8cd51', '50%'],
      ['gone', '', ''],
    ]);
  });

  it('shows an unplaced run (no state, or the engine entry state) as "not started"', () => {
    const card = canvasCard({
      ...base,
      flows: [review],
      runs: [
        { id: 'a', flow: 'flow-review', state: '' },
        { id: 'b', flow: 'flow-review', state: '_entry' },
      ],
    });
    // Two runs of one flow on one record: the earliest-started, then lowest id, speaks for it.
    expect(card.flows).toHaveLength(1);
    expect(card.flows[0]).toMatchObject({ run: 'a', state: 'not started', swatch: '' });
  });

  it('names a flow it does not know by its id, and orders badges by flow name', () => {
    const card = canvasCard({
      ...base,
      flows: [review],
      runs: [
        { id: 'r2', flow: 'zeta', state: 'x' },
        { id: 'r1', flow: 'flow-review', state: 'draft', startedAt: 5 },
        { id: 'r0', flow: 'flow-review', state: 'approved', startedAt: 9 },
      ],
    });
    expect(card.flows.map((f) => [f.name, f.run])).toEqual([
      ['Review', 'r1'],
      ['zeta', 'r2'],
    ]);
  });

  it('gives the scope of every run as children to expand, without duplicates or the record itself', () => {
    const card = canvasCard({
      ...base,
      flows: [review],
      runs: [
        { id: 'r1', flow: 'flow-review', state: 'draft', scope: ['a', 'b'] },
        { id: 'r2', flow: 'other', state: 'x', scope: ['b', 'c', 'self'] },
      ],
    });
    // Badge order is by flow name: "other" before "Review".
    expect(flowScopeChildren(card, 'self')).toEqual(['b', 'c', 'a']);
    expect(flowScopeChildren(canvasCard(base), 'self')).toEqual([]);
  });

  it('draws one badge per flow, hidden when there is none', () => {
    const walk = (node: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] => {
      if (Array.isArray(node)) node.forEach((n) => walk(n, out));
      else if (node && typeof node === 'object') {
        out.push(node as Record<string, unknown>);
        Object.values(node).forEach((n) => walk(n, out));
      }
      return out;
    };
    const each = walk(CANVAS_RECORD_CARD).find(
      (n) => n.type === '$each' && (n.props as { items?: { $?: string } })?.items?.$ === 'card.flows',
    );
    expect(each).toBeDefined();
  });
});
