/**
 * The policy evaluator and its checks: an allow-list read top to bottom, `except` taking people out,
 * `when` narrowing, wildcards covering what is not named, and a policy that cannot lock itself by
 * accident.
 */
import { describe, expect, it } from 'vitest';

import {
  actionOf,
  type ActorFacts,
  BUNDLE_INSTALL,
  classOfName,
  evaluate,
  flowActionOf,
  isAction,
  isGovernanceAction,
  isGovernanceClass,
  isPolicyRefusal,
  needsRecord,
  type Policy,
  POLICY_EDIT,
  POLICY_FORMAT,
  PolicyRefusal,
  policyWarnings,
  readPolicy,
  validatePolicy,
  WIRING_EDIT,
} from './policy';

const ADMIN_EDITS = { action: 'Policy.edit', by: [{ role: 'admin' }] };

const POLICY: Policy = {
  format: POLICY_FORMAT,
  permissions: [
    { action: '*.create', by: ['member'], except: [{ role: 'muted' }] },
    { action: '*.edit', by: ['author', { role: 'admin' }] },
    { action: '*.delete', by: ['author', { role: 'moderator' }] },
    { action: 'TaskBlock.edit', by: ['member'], when: { change: { only: ['status'] } } },
    { action: 'Space.edit', by: [{ role: 'admin' }] },
    { action: 'CollectionBlock.delete', by: [{ role: 'moderator' }], when: { record: { kind: 'post' } } },
    ADMIN_EDITS,
  ],
};

const ann: ActorFacts = { person: 'did:ann', member: true, roles: [] };
const bob: ActorFacts = { person: 'did:bob', member: true, roles: [] };
const mod: ActorFacts = { person: 'did:mod', member: true, roles: ['moderator'] };
const admin: ActorFacts = { person: 'did:admin', member: true, roles: ['admin'] };
const stranger: ActorFacts = { person: 'did:who', member: false, roles: [] };

describe('evaluate', () => {
  it('allows what a permission allows, and nothing else', () => {
    expect(evaluate(POLICY, { action: 'TextBlock.create', author: 'did:ann' }, ann)).toBeNull();
    expect(evaluate(POLICY, { action: 'TextBlock.create', author: 'did:who' }, stranger)).toEqual({
      reason: 'not-permitted',
      action: 'TextBlock.create',
    });
  });

  it('takes the people `except` names out, even when `by` reaches them', () => {
    const muted = { ...ann, roles: ['muted'] };
    expect(evaluate(POLICY, { action: 'TextBlock.create', author: 'did:ann' }, muted)?.reason).toBe('not-permitted');
  });

  it('lets an author edit their own record and nobody else’s', () => {
    expect(evaluate(POLICY, { action: 'TextBlock.edit', author: 'did:ann' }, ann)).toBeNull();
    expect(evaluate(POLICY, { action: 'TextBlock.edit', author: 'did:ann' }, bob)?.reason).toBe('not-permitted');
    expect(evaluate(POLICY, { action: 'TextBlock.edit', author: 'did:ann' }, admin)).toBeNull();
  });

  it('governs an action named exactly by its own permissions alone', () => {
    // `*.edit` would let Ann edit her own space; `Space.edit` names it, so only admins may.
    expect(evaluate(POLICY, { action: 'Space.edit', author: 'did:ann' }, ann)?.reason).toBe('not-permitted');
    expect(evaluate(POLICY, { action: 'Space.edit', author: 'did:ann' }, admin)).toBeNull();
    // `*.delete` would let an author delete their own post; `CollectionBlock.delete` names it.
    const post = { kind: 'post' };
    expect(evaluate(POLICY, { action: 'CollectionBlock.delete', author: 'did:ann', before: post }, ann)?.reason).toBe(
      'not-permitted',
    );
  });

  it('applies `when` to the record, and says when that is what failed', () => {
    const reply = { kind: 'reply' };
    expect(
      evaluate(POLICY, { action: 'CollectionBlock.delete', author: 'did:ann', before: { kind: 'post' } }, mod),
    ).toBeNull();
    expect(evaluate(POLICY, { action: 'CollectionBlock.delete', author: 'did:ann', before: reply }, mod)).toEqual({
      reason: 'condition',
      action: 'CollectionBlock.delete',
      permission: 5,
    });
  });

  it('holds `when.record` before and after an edit, so an edit cannot escape it', () => {
    const policy: Policy = {
      format: 1,
      permissions: [
        { action: 'CollectionBlock.edit', by: ['member'], when: { record: { kind: 'note' } } },
        ADMIN_EDITS,
      ],
    };
    const request = { action: 'CollectionBlock.edit', before: { kind: 'note' }, after: { kind: 'post' } };
    expect(evaluate(policy, request, ann)?.reason).toBe('condition');
  });

  it('limits which fields an edit touches', () => {
    const move = { action: 'TaskBlock.edit', author: 'did:ann', changed: ['status'] };
    expect(evaluate(POLICY, move, bob)).toBeNull();
    expect(evaluate(POLICY, { ...move, changed: ['status', 'title'] }, bob)?.reason).toBe('condition');
  });

  it('never lets a wildcard reach the governance actions', () => {
    const open: Policy = { format: 1, permissions: [{ action: '*', by: ['member'] }, ADMIN_EDITS] };
    expect(evaluate(open, { action: 'Post.edit' }, ann)).toBeNull();
    for (const action of ['Policy.edit', 'RoleGrant.create', 'Role.delete', 'RoleGrant.role.add']) {
      expect(evaluate(open, { action }, ann)?.reason).toBe('not-permitted');
    }
    expect(evaluate(open, { action: 'Policy.edit' }, admin)).toBeNull();
  });

  it('knows a governance write by the class written, not by its name', () => {
    const open: Policy = { format: 1, permissions: [{ action: '*', by: ['member'] }, ADMIN_EDITS] };
    // WE's own, said or read from a bare name: no wildcard reaches them.
    for (const name of ['Role', 'RoleGrant', 'RoleRevocation', 'Wiring', 'Policy']) {
      expect(isGovernanceClass(classOfName(name))).toBe(true);
      expect(isGovernanceAction(`${name}.create`)).toBe(true);
      expect(isGovernanceAction(`${name}.create`, `we://${name}`)).toBe(true);
    }
    expect(evaluate(open, { action: 'Role.create', classIri: 'we://Role' }, ann)?.reason).toBe('not-permitted');
    // An app's own type called Role, under its own namespace, is an ordinary type the wildcards reach.
    const theirs = 'https://example.org/guild#Role';
    expect(isGovernanceAction('Role.create', theirs)).toBe(false);
    expect(evaluate(open, { action: 'Role.create', classIri: theirs }, ann)).toBeNull();
    expect(evaluate(open, { action: 'Role.members.add', classIri: theirs }, ann)).toBeNull();
    // Every write to WE's Wiring is the one governance action; another app's Wiring has its own three.
    expect(actionOf('Wiring', 'create')).toBe(WIRING_EDIT);
    expect(actionOf('Wiring', 'delete', undefined, 'we://Wiring')).toBe(WIRING_EDIT);
    expect(actionOf('Wiring', 'create', undefined, 'https://example.org/electrics#Wiring')).toBe('Wiring.create');
    expect(actionOf('Policy', 'create', undefined, 'https://example.org/insurance#Policy')).toBe('Policy.create');
    expect(evaluate(open, { action: WIRING_EDIT }, ann)?.reason).toBe('not-permitted');
  });

  it('covers a relation with the relation wildcards only', () => {
    const policy: Policy = { format: 1, permissions: [{ action: '*.*.add', by: ['member'] }, ADMIN_EDITS] };
    expect(evaluate(policy, { action: 'CollectionBlock.children.add' }, ann)).toBeNull();
    expect(evaluate(policy, { action: 'CollectionBlock.children.remove' }, ann)?.reason).toBe('not-permitted');
    expect(evaluate(policy, { action: 'CollectionBlock.create' }, ann)?.reason).toBe('not-permitted');
  });

  it('refuses every edit to a frozen policy, and every write under a newer format', () => {
    const frozen: Policy = { format: 1, frozen: true, permissions: [{ action: '*', by: ['anyone'] }] };
    expect(evaluate(frozen, { action: 'Policy.edit' }, admin)?.reason).toBe('frozen');
    const newer: Policy = { ...POLICY, format: POLICY_FORMAT + 1 };
    expect(evaluate(newer, { action: 'TextBlock.create' }, admin)?.reason).toBe('newer-format');
  });
});

describe('flow actions', () => {
  const FLOWS: Policy = {
    format: 1,
    permissions: [
      { action: '*.start', by: ['member'] },
      { action: '*.*.propose', by: ['member'] },
      { action: '*.*.vote', by: ['member'] },
      { action: 'review.done.propose', by: [{ role: 'moderator' }] },
      { action: 'grants.*', by: [{ role: 'admin' }] },
      ADMIN_EDITS,
    ],
  };

  it('names a workflow’s actions by the workflow and the state a move asks for', () => {
    expect(flowActionOf('review', 'start')).toBe('review.start');
    expect(flowActionOf('review', 'propose', 'in-review')).toBe('review.in-review.propose');
    expect(flowActionOf('review', 'vote', 'done')).toBe('review.done.vote');
    expect(flowActionOf('review', 'complete')).toBe('review.complete');
    for (const action of ['review.start', 'review.in-review.vote', 'review.complete', 'review.*', '*.*.propose'])
      expect(isAction(action)).toBe(true);
    for (const action of ['review.done', 'review._x.vote', 'review.done.approve', 'review-1.start'])
      expect(isAction(action)).toBe(false);
  });

  it('covers flow actions with the flow wildcards and `*`, and nothing else', () => {
    expect(evaluate(FLOWS, { action: 'review.start' }, ann)).toBeNull();
    expect(evaluate(FLOWS, { action: 'review.doing.propose' }, ann)).toBeNull();
    expect(evaluate(FLOWS, { action: 'review.done.vote' }, ann)).toBeNull();
    // No permission names completing, and no wildcard here covers it.
    expect(evaluate(FLOWS, { action: 'review.complete' }, ann)?.reason).toBe('not-permitted');
    const entityOnly: Policy = { format: 1, permissions: [{ action: '*.create', by: ['member'] }, ADMIN_EDITS] };
    expect(evaluate(entityOnly, { action: 'review.start' }, ann)?.reason).toBe('not-permitted');
    const open: Policy = { format: 1, permissions: [{ action: '*', by: ['member'] }, ADMIN_EDITS] };
    expect(evaluate(open, { action: 'review.done.vote' }, ann)).toBeNull();
  });

  it('governs a move named exactly by its own permissions alone', () => {
    // `*.*.propose` lets members ask; `review.done.propose` names asking for done, so only moderators may.
    expect(evaluate(FLOWS, { action: 'review.done.propose' }, ann)?.reason).toBe('not-permitted');
    expect(evaluate(FLOWS, { action: 'review.done.propose' }, mod)).toBeNull();
    // Agreeing with somebody else's ask is its own action, still covered by `*.*.vote`.
    expect(evaluate(FLOWS, { action: 'review.done.vote' }, ann)).toBeNull();
  });

  it('covers every action of one workflow with `F.*`, beside the other wildcards that cover it', () => {
    expect(evaluate(FLOWS, { action: 'grants.complete' }, admin)).toBeNull();
    expect(evaluate(FLOWS, { action: 'grants.complete' }, ann)?.reason).toBe('not-permitted');
    // `grants.*` is a wildcard like any other: `*.start` still reaches members.
    expect(evaluate(FLOWS, { action: 'grants.start' }, ann)).toBeNull();
  });

  it('keeps setting a space up for an app out of every wildcard', () => {
    const open: Policy = { format: 1, permissions: [{ action: '*', by: ['member'] }, ADMIN_EDITS] };
    expect(evaluate(open, { action: BUNDLE_INSTALL }, ann)?.reason).toBe('not-permitted');
    expect(evaluate(open, { action: 'Bundle.uninstall' }, admin)?.reason).toBe('not-permitted');
    const named: Policy = {
      ...open,
      permissions: [...open.permissions, { action: BUNDLE_INSTALL, by: [{ role: 'admin' }] }],
    };
    expect(evaluate(named, { action: BUNDLE_INSTALL }, admin)).toBeNull();
  });

  it('checks workflows and their states against a catalogue that has them', () => {
    const catalogue = { entities: { Post: [] }, workflows: { review: ['doing', 'done'] } };
    const policy: Policy = {
      format: 1,
      permissions: [
        { action: 'review.done.propose', by: ['member'] },
        { action: 'review.*', by: ['member'] },
        { action: 'reveiw.start', by: ['member'] },
        { action: 'review.dnoe.vote', by: ['member'] },
        { action: BUNDLE_INSTALL, by: ['member'] },
        ADMIN_EDITS,
      ],
    };
    expect(validatePolicy(policy, catalogue)).toEqual([
      expect.stringContaining('the workflow reveiw'),
      expect.stringContaining('review.dnoe'),
    ]);
    // Without its workflows, a catalogue says nothing about them.
    expect(validatePolicy(policy, { entities: catalogue.entities })).toEqual([]);
  });

  it('refuses a condition on a record for setting a space up, which is not taken on one', () => {
    const policy: Policy = {
      format: 1,
      permissions: [{ action: BUNDLE_INSTALL, by: ['member'], when: { record: { kind: 'x' } } }, ADMIN_EDITS],
    };
    expect(validatePolicy(policy)).toEqual([expect.stringContaining('not taken on one')]);
  });
});

describe('actionOf', () => {
  it('names the built-in actions, and every policy write as Policy.edit', () => {
    expect(actionOf('Post', 'create')).toBe('Post.create');
    expect(actionOf('CollectionBlock', 'add', 'children')).toBe('CollectionBlock.children.add');
    expect(actionOf('Policy', 'create')).toBe('Policy.edit');
    expect(actionOf('Policy', 'delete')).toBe('Policy.edit');
  });
});

describe('needsRecord', () => {
  it('says when judging an action reads the record', () => {
    expect(needsRecord(POLICY, 'TextBlock.create')).toBe(false);
    expect(needsRecord(POLICY, 'TextBlock.edit')).toBe(true);
    expect(needsRecord(POLICY, 'CollectionBlock.delete')).toBe(true);
    expect(needsRecord(POLICY, 'Space.edit')).toBe(false);
  });
});

describe('validatePolicy', () => {
  it('accepts a sound policy', () => {
    expect(validatePolicy(POLICY)).toEqual([]);
  });

  it('refuses a policy nobody could edit again, unless it says it is frozen', () => {
    const locked: Policy = { format: 1, permissions: [{ action: '*', by: ['member'] }] };
    expect(validatePolicy(locked)).toEqual([expect.stringContaining('Nobody could ever change this policy again')]);
    expect(validatePolicy({ ...locked, frozen: true })).toEqual([]);
    expect(validatePolicy({ ...POLICY, frozen: true })).toEqual([expect.stringContaining('frozen and also')]);
  });

  it('refuses a frozen that is not true or false, which reads as a policy somebody may change', () => {
    const misread = { format: 1, frozen: 'true', permissions: [{ action: '*', by: ['member'] }] };
    expect(readPolicy(misread)?.frozen).toBeUndefined();
    expect(validatePolicy(misread as never)).toEqual([expect.stringContaining('"frozen" that is not true or false')]);
  });

  it('refuses malformed permissions', () => {
    const bad: Policy = {
      format: 1,
      permissions: [
        { action: 'delete everything', by: ['member'] },
        { action: 'Post.create', by: [] },
        { action: 'Post.create', by: [{ role: '' }] },
        { action: 'Post.delete', by: ['member'], when: { change: { only: ['title'] } } },
        ADMIN_EDITS,
      ],
    };
    expect(validatePolicy(bad)).toHaveLength(4);
  });

  it('refuses a newer format, and with a catalogue, names the space does not have', () => {
    expect(validatePolicy({ ...POLICY, format: POLICY_FORMAT + 1 })).toHaveLength(1);
    const catalogue = { entities: { Post: ['responses'] } };
    const policy: Policy = {
      format: 1,
      permissions: [
        { action: 'Psot.create', by: ['member'] },
        { action: 'Post.repsonses.add', by: ['member'] },
        { action: 'Post.responses.add', by: ['member'] },
        ADMIN_EDITS,
      ],
    };
    expect(validatePolicy(policy, catalogue)).toHaveLength(2);
  });
});

describe('policyWarnings', () => {
  it('warns when more people may hand out roles than may change the rules', () => {
    const policy: Policy = {
      format: 1,
      permissions: [ADMIN_EDITS, { action: 'RoleGrant.create', by: ['member'] }],
    };
    expect(policyWarnings(policy)).toHaveLength(1);
    expect(
      policyWarnings({ ...policy, permissions: [ADMIN_EDITS, { ...ADMIN_EDITS, action: 'RoleGrant.create' }] }),
    ).toEqual([]);
  });
});

describe('readPolicy', () => {
  const LEADS_DELETE = { action: 'Task.delete', by: [{ role: 'lead' }] };
  const reading = (...permissions: unknown[]) => readPolicy({ format: 1, permissions })!;
  const deleteTask = { action: 'Task.delete', author: ann.person, before: { title: 'a' } };

  it('closes the permissions that are not well formed, in place, and keeps the rest', () => {
    const stored = {
      format: 1,
      permissions: [{ action: 'Post.create', by: ['everybody'] }, ADMIN_EDITS, { action: 'Post.edit' }, null],
    };
    expect(readPolicy(stored)).toEqual({
      format: 1,
      permissions: [
        { action: 'Post.create', by: [] },
        ADMIN_EDITS,
        { action: 'Post.edit', by: [] },
        { action: '', by: [] },
      ],
    });
    expect(readPolicy(JSON.stringify(stored))).toBeNull();
    expect(readPolicy({ permissions: [] })).toBeNull();
  });

  it('never lets a wildcard reach an action whose permission could not be read', () => {
    const everything = { action: '*', by: ['member'] };
    const bad = { action: 'Task.delete', by: [{ role: 'lead' }, { team: 'ops' }] };
    const policy = reading(everything, bad, ADMIN_EDITS);
    expect(evaluate(policy, deleteTask, ann)?.reason).toBe('not-permitted');
    expect(evaluate(policy, { ...deleteTask, action: 'Task.create' }, ann)).toBeNull();
    // Another permission on the action still governs it.
    const lead: ActorFacts = { person: 'did:test:lead', member: true, roles: ['lead'] };
    expect(evaluate(reading(everything, bad, LEADS_DELETE, ADMIN_EDITS), deleteTask, lead)).toBeNull();
    // Written back and read again, it stays closed.
    expect(readPolicy(JSON.parse(JSON.stringify(policy)))).toEqual(policy);
  });

  it('lets no wildcard allow anything beside a permission whose action cannot be read', () => {
    const policy = reading({ action: '*', by: ['member'] }, { ...LEADS_DELETE, action: 'Task delete' }, ADMIN_EDITS);
    expect(evaluate(policy, deleteTask, ann)?.reason).toBe('not-permitted');
    expect(evaluate(policy, { action: POLICY_EDIT }, admin)).toBeNull();
  });

  const MALFORMED: [string, object][] = [
    ['a misspelt condition', { when: { records: { status: 'open' } } }],
    ['a misspelt key', { wen: { record: { status: 'open' } } }],
    ['a misspelt limit', { when: { change: { onlyy: ['status'] } } }],
    ['a "when" that is a list', { when: [] }],
    ['a "when" that is null', { when: null }],
    ['a record that is not fields', { when: { record: ['status'] } }],
    ['a record value that is not a scalar', { when: { record: { status: { not: 'done' } } } }],
    ['one field as text', { when: { change: { only: 'status' } } }],
    ['a "not" with a number in it', { when: { change: { not: ['status', 1] } } }],
    ['an "except" that is not a list', { except: 'muted' }],
    ['an "except" that is one actor', { except: { role: 'muted' } }],
    ['an actor with a key it does not have', { by: [{ role: 'lead', team: 'ops' }] }],
  ];
  it.each(MALFORMED)('refuses %s, when saved and when read', (_name, part) => {
    const permission = { action: 'Task.edit', by: ['member'], ...part };
    expect(validatePolicy({ format: 1, permissions: [permission, ADMIN_EDITS] } as Policy)).toEqual([
      expect.stringMatching(/^Permission 1 \(Task\.edit\) /),
    ]);
    const edit = { action: 'Task.edit', author: ann.person, before: {}, after: {}, changed: ['s'] };
    expect(evaluate(reading(permission, ADMIN_EDITS), edit, ann)?.reason).toBe('not-permitted');
  });

  it('closes a permission limiting a change on an action that has none', () => {
    const policy = reading(
      { action: 'Task.delete', by: ['member'], when: { change: { only: ['title'] } } },
      ADMIN_EDITS,
    );
    expect(evaluate(policy, deleteTask, ann)?.reason).toBe('not-permitted');
  });

  it('leaves the rules to the admins when closing leaves nobody to repair them, unless they are frozen', () => {
    const broken = { ...ADMIN_EDITS, when: { recrod: {} } };
    expect(evaluate(reading(broken), { action: POLICY_EDIT }, admin)).toBeNull();
    expect(evaluate(reading(broken), { action: POLICY_EDIT }, ann)?.reason).toBe('not-permitted');
    const frozen = readPolicy({ format: 1, frozen: true, permissions: [broken] })!;
    expect(evaluate(frozen, { action: POLICY_EDIT }, admin)?.reason).toBe('frozen');
  });

  it('answers problems, never throws, for a document that is not a policy', () => {
    expect(validatePolicy({ format: 1 } as Policy)).toEqual(['The policy has no list of permissions.']);
    expect(validatePolicy({ format: 1, permissions: [null, 'x', { action: 'Task.edit' }] } as never)).toHaveLength(3);
  });
});

describe('PolicyRefusal', () => {
  it('carries the refusal and reads as one after crossing a boundary', () => {
    const error = new PolicyRefusal({ reason: 'not-permitted', action: 'Post.delete' });
    expect(error.message).toContain('Post.delete');
    expect(isPolicyRefusal(error)).toBe(true);
    expect(isPolicyRefusal({ name: 'PolicyRefusal', message: '' })).toBe(true);
    expect(isPolicyRefusal(new Error('no'))).toBe(false);
  });
});
