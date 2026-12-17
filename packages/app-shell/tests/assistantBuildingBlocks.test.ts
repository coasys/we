/**
 * What the assistant's building blocks write and put back: a kind of record with links, as a draft
 * the wizard's own save takes; a rule set the way People sets one; and the rules and flows a reply
 * changed, back as they were on Undo.
 */
import type { Policy, WorkflowDefinition } from '@we/backend-shared';
import { validatePolicy } from '@we/backend-shared';
import { describe, expect, it, vi } from 'vitest';

import { undoChanges } from '../src/shared/assistant/undo';
import { draftFromDefinition } from '../src/shared/shapes/shapeDraft';
import { describePolicy, POLICY_PRESETS, withRule } from '../src/shared/spacePolicy';

describe('a kind of record the assistant defines', () => {
  it('keeps dates, choices and links to a place, pictures and itself', () => {
    const draft = draftFromDefinition({
      name: 'tool item',
      properties: [
        { name: 'lent until', type: 'date' },
        { name: 'condition', type: 'select', options: ['Good', 'Worn'] },
        { name: 'notes', type: 'string' },
      ],
      links: [
        { name: 'location', to: 'LocationBlock' },
        { name: 'photos', to: 'ImageBlock', many: true },
      ],
    });
    expect(draft.name).toBe('ToolItem');
    expect(draft.members.map((m) => [m.kind, m.name, m.kind === 'property' ? m.type : m.target])).toEqual([
      ['property', 'lentUntil', 'date'],
      ['property', 'condition', 'select'],
      ['property', 'notes', 'text'],
      ['relationship', 'location', 'LocationBlock'],
      ['relationship', 'photos', 'ImageBlock'],
    ]);
    expect(draft.members[1].options).toBe('Good, Worn');
    expect(draft.members[4].many).toBe(true);
  });
});

describe('a rule set in People', () => {
  const community = POLICY_PRESETS.community.policy;

  it('replaces who may take that action, rather than adding beside them', () => {
    const next = withRule(POLICY_PRESETS.open.policy, { what: '*', verb: 'delete', who: 'admin' });
    const deletes = next.permissions.filter((p) => p.action === '*.delete');
    expect(deletes).toEqual([{ action: '*.delete', by: [{ role: 'admin' }] }]);
    expect(validatePolicy(next)).toEqual([]);
  });

  it('adds a rule for an action the rules did not name, in words People shows', () => {
    const next = withRule(community, { what: 'TaskBlock', verb: 'create', who: 'member' });
    expect(next.permissions.length).toBe(community.permissions.length + 1);
    expect(describePolicy(next).at(-1)).toMatch(/^Members may /);
  });
});

describe('undoing the rules and flows a reply changed', () => {
  const base = { space: {} as never, library: null, invoker: 'did:me', operations: { invoke: vi.fn() } };
  const before: Policy = POLICY_PRESETS.open.policy;
  const flow: WorkflowDefinition = { name: 'Review', entities: [], states: [{ name: 'Todo' }], transitions: [] };

  it('puts the rules back as a new version, and a changed flow back as it was', async () => {
    const setPolicy = vi.fn(() => Promise.resolve());
    const save = vi.fn(() => Promise.resolve());
    const remove = vi.fn(() => Promise.resolve());
    const result = await undoChanges([{ policy: before }, { flow: 'Review', before: flow }], {
      ...base,
      setPolicy,
      flows: { save, remove },
    });
    expect(result).toEqual({ undone: 2, kept: [] });
    expect(setPolicy).toHaveBeenCalledWith(before);
    expect(save).toHaveBeenCalledWith(flow);
    expect(remove).not.toHaveBeenCalled();
  });

  it('takes away a flow the reply made, and says what it could not put back', async () => {
    const remove = vi.fn(() => Promise.resolve());
    const made = await undoChanges([{ flow: 'Review', before: null }], {
      ...base,
      flows: { save: () => Promise.resolve(), remove },
    });
    expect(made.undone).toBe(1);
    expect(remove).toHaveBeenCalledWith('Review');
    const kept = await undoChanges([{ policy: before }], base);
    expect(kept.kept).toEqual(['The space’s rules could not be set back.']);
  });
});
