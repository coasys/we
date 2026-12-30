/**
 * Lanes read out of a definition and compiled back — the round trip that lets a workflow be edited as a
 * main line and branches while only states and moves are stored.
 */
import { readFileSync } from 'node:fs';

import type { WorkflowDefinition } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import {
  finalStates,
  flowShape,
  toDefinition,
  toLanes,
  walkOf,
  type WorkflowLanes,
} from '../src/shared/kernels/workflowLanes';

const base = { name: 'Workflow', entities: ['TaskBlock'] };
const pairs = (definition: WorkflowDefinition) => definition.transitions.map((t) => `${t.from}>${t.to}`).sort();

const roundTrips = (model: WorkflowLanes) => {
  const definition = toDefinition(base, model, {});
  const read = toLanes(definition);
  expect(read.fits).toBe(true);
  expect(read.model).toEqual(model);
  return definition;
};

describe('lanes', () => {
  it('compiles a main line under `next` and reads it back', () => {
    const definition = roundTrips({ rule: 'next', lanes: [{ states: ['a', 'b', 'c'] }], exceptions: [] });
    expect(pairs(definition)).toEqual(['a>b', 'b>c']);
    expect(finalStates(definition)).toEqual(['c']);
  });

  it('adds the way back under `next-and-back`, but never out of a final state', () => {
    const definition = roundTrips({ rule: 'next-and-back', lanes: [{ states: ['a', 'b', 'c'] }], exceptions: [] });
    expect(pairs(definition)).toEqual(['a>b', 'b>a', 'b>c']);
  });

  it('forks the end of a proposal into two final states', () => {
    const definition = roundTrips({
      rule: 'next',
      lanes: [{ states: ['draft', 'discussion', 'vote', 'adopted'] }, { states: ['rejected'], leaves: 'vote' }],
      exceptions: [],
    });
    expect(pairs(definition)).toEqual(['discussion>vote', 'draft>discussion', 'vote>adopted', 'vote>rejected']);
    expect(finalStates(definition)).toEqual(['adopted', 'rejected']);
  });

  it('reads a detour that comes back as a branch rejoining where it left', () => {
    const definition = roundTrips({
      rule: 'next',
      lanes: [
        { states: ['draft', 'review', 'published'] },
        { states: ['changes'], leaves: 'review', rejoins: 'review' },
      ],
      exceptions: [],
    });
    expect(pairs(definition)).toEqual(['changes>review', 'draft>review', 'review>changes', 'review>published']);
  });

  it('reads the same detour under `next-and-back`, where the way back is the rule’s', () => {
    roundTrips({
      rule: 'next-and-back',
      lanes: [
        { states: ['draft', 'review', 'published'] },
        { states: ['changes'], leaves: 'review', rejoins: 'review' },
      ],
      exceptions: [],
    });
  });

  it('reads a split that rejoins, and one that never does', () => {
    roundTrips({
      rule: 'next',
      lanes: [
        { states: ['triage', 'quick', 'release'] },
        { states: ['design', 'review'], leaves: 'triage', rejoins: 'release' },
        { states: ['wontfix'], leaves: 'triage' },
      ],
      exceptions: [],
    });
  });

  it('keeps a move nothing else covers as an exception', () => {
    const definition = roundTrips({
      rule: 'next',
      lanes: [{ states: ['draft', 'discussion', 'vote', 'adopted'] }, { states: ['rejected'], leaves: 'vote' }],
      exceptions: [{ from: 'discussion', to: 'rejected', name: 'withdraw' }],
    });
    expect(definition.transitions.at(-1)).toEqual({ from: 'discussion', to: 'rejected', name: 'withdraw' });
  });

  it('reads the same lanes, exceptions in step order, whatever order the moves come back in', () => {
    // A backend may answer with a workflow's moves in any order; the editor must not see a different
    // workflow, or a list that reshuffles, because of it.
    const model: WorkflowLanes = {
      rule: 'next',
      lanes: [{ states: ['draft', 'review', 'vote', 'done'] }],
      exceptions: [
        { from: 'draft', to: 'done' },
        { from: 'review', to: 'draft' },
      ],
    };
    const definition = toDefinition(base, model, {});
    const reversed = { ...definition, transitions: [...definition.transitions].reverse() };
    expect(toLanes(reversed).fits).toBe(true);
    expect(toLanes(reversed).model).toEqual(model);
  });

  it('reads a board that allows every move as `any`', () => {
    const definition = roundTrips({ rule: 'any', lanes: [{ states: ['todo', 'doing', 'done'] }], exceptions: [] });
    expect(definition.transitions).toHaveLength(6);
  });

  it('carries what each state requires through, without lanes having a say', () => {
    const definition = toDefinition(
      base,
      { rule: 'next', lanes: [{ states: ['a', 'b'] }], exceptions: [] },
      {
        b: { requires: [{ kind: 'approvals', count: 2 }], hint: 'Agreed.' },
      },
    );
    expect(definition.states).toEqual([
      { name: 'a' },
      { name: 'b', requires: [{ kind: 'approvals', count: 2 }], hint: 'Agreed.' },
    ]);
  });

  it('says a definition whose order lanes would change does not fit', () => {
    // A branch state placed before the main line it leaves from: lanes would reorder it.
    const foreign: WorkflowDefinition = {
      ...base,
      states: [{ name: 'side' }, { name: 'a' }, { name: 'b' }],
      transitions: [
        { from: 'a', to: 'b' },
        { from: 'a', to: 'side' },
      ],
    };
    expect(toLanes(foreign).fits).toBe(false);
  });
});

describe('walkOf', () => {
  const model: WorkflowLanes = {
    rule: 'next',
    lanes: [{ states: ['draft', 'discussion', 'vote', 'adopted'] }, { states: ['rejected'], leaves: 'vote' }],
    exceptions: [],
  };
  const definition = toDefinition(base, model, {});

  it('marks the walk so far done, where it stands current, and the rest ahead', () => {
    expect(walkOf(definition, model, 'discussion')).toEqual({
      steps: [
        { name: 'draft', at: 'done' },
        { name: 'discussion', at: 'current' },
        { name: 'vote', at: 'ahead' },
        { name: 'adopted', at: 'ahead' },
      ],
      next: ['vote'],
    });
  });

  it('offers both ends at the fork', () => {
    expect(walkOf(definition, model, 'vote').next).toEqual(['adopted', 'rejected']);
  });

  it('walks the main line up to where a branch leaves, then the branch', () => {
    expect(walkOf(definition, model, 'rejected').steps.map((s) => `${s.name}:${s.at}`)).toEqual([
      'draft:done',
      'discussion:done',
      'vote:done',
      'rejected:current',
    ]);
  });

  it('draws a record with no known state as all ahead, able to enter the first', () => {
    const walk = walkOf(definition, model, null);
    expect(walk.steps.every((s) => s.at === 'ahead')).toBe(true);
    expect(walk.next).toEqual(['draft']);
  });
});

describe('the recorded vectors', () => {
  type Vector = { name: string; fn: string; input: Record<string, never>; output: unknown };
  const vectors = JSON.parse(
    readFileSync(new URL('../src/shared/kernels/vectors/workflowLanes.json', import.meta.url), 'utf8'),
  ) as Vector[];
  const answer = (vector: Vector): unknown => {
    const { input } = vector;
    if (vector.fn === 'toDefinition') return toDefinition(input.base, input.model, input.states);
    if (vector.fn === 'toLanes') return toLanes(input.definition);
    if (vector.fn === 'finalStates') return finalStates(input.definition);
    if (vector.fn === 'walkOf') return walkOf(input.definition, input.model, input.state);
    if (vector.fn === 'flowShape') return flowShape(input.definition);
    throw new Error(`no entry point ${vector.fn}`);
  };

  it('asks every entry point, and has no two cases of the same name', () => {
    expect([...new Set(vectors.map((v) => v.fn))].sort()).toEqual([
      'finalStates',
      'flowShape',
      'toDefinition',
      'toLanes',
      'walkOf',
    ]);
    const names = vectors.map((v) => v.name);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });

  it.each(vectors.map((v) => [v.name, v] as const))('%s', (_name, vector) => {
    expect(JSON.parse(JSON.stringify(answer(vector)))).toEqual(vector.output);
  });
});

describe('flowShape', () => {
  const def = (states: string[], moves: [string, string, string?][]): WorkflowDefinition => ({
    ...base,
    states: states.map((name) => ({ name })),
    transitions: moves.map(([from, to, name]) => ({ from, to, ...(name ? { name } : {}) })),
  });

  it('draws repairs as a main path, two forks off Quoted, and Blocked from any step', () => {
    const shape = flowShape(
      def(
        ['Reported', 'Quoted', 'Approved', 'Fixed', 'Declined', 'Blocked'],
        [
          ['Reported', 'Quoted'],
          ['Quoted', 'Approved', '2 quotes'],
          ['Approved', 'Fixed'],
          ['Quoted', 'Declined', 'turned down'],
          ['Quoted', 'Reported', 'needs another quote'],
          ['Reported', 'Blocked'],
          ['Quoted', 'Blocked'],
          ['Approved', 'Blocked'],
        ],
      ),
    );
    expect(shape.main).toEqual(['Reported', 'Quoted', 'Approved', 'Fixed']);
    expect(shape.side).toEqual(['Blocked']);
    expect(shape.forks).toEqual({
      Quoted: [
        { to: 'Declined', name: 'turned down' },
        { to: 'Reported', name: 'needs another quote' },
      ],
    });
  });

  it('keeps a single way out of one step as a fork, not a side state', () => {
    const shape = flowShape(
      def(
        ['Proposal', 'Advice', 'Decided', 'Withdrawn'],
        [
          ['Proposal', 'Advice'],
          ['Advice', 'Decided'],
          ['Advice', 'Withdrawn'],
        ],
      ),
    );
    expect(shape.side).toEqual([]);
    expect(shape.forks).toEqual({ Advice: [{ to: 'Withdrawn' }] });
  });

  it("does not count a rule's way back as a fork", () => {
    const shape = flowShape(
      def(
        ['a', 'b', 'c'],
        [
          ['a', 'b'],
          ['b', 'a'],
          ['b', 'c'],
        ],
      ),
    );
    expect(shape.rule).toBe('next-and-back');
    expect(shape.forks).toEqual({});
  });

  it('has no forks or side states where every step reaches every other', () => {
    const shape = flowShape(
      def(
        ['To do', 'Doing', 'Done'],
        [
          ['To do', 'Doing'],
          ['To do', 'Done'],
          ['Doing', 'To do'],
          ['Doing', 'Done'],
          ['Done', 'To do'],
          ['Done', 'Doing'],
        ],
      ),
    );
    expect(shape).toEqual({ rule: 'any', main: ['To do', 'Doing', 'Done'], forks: {}, side: [] });
  });
});
