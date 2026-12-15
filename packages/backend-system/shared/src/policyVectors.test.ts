/**
 * The policy vectors: the judgement in `docs/spec/policy/` as recorded cases, made from this evaluator.
 *
 * Another implementation of the judgement cannot import this one, so the two meet in a file: every
 * policy × request × actor below, with what `evaluate()` answers. This test makes the cases and fails
 * when the recorded file no longer matches (`UPDATE_POLICY_VECTORS=1` rewrites it), so a change to the
 * evaluator shows up as the cases it changed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { type ActionRequest, type ActorFacts, evaluate, type Policy, POLICY_FORMAT, readPolicy } from './policy';

const FILE = join(import.meta.dirname, '../../conformance/vectors/policy/policy.json');

const POLICIES: Record<string, unknown> = {
  community: {
    format: POLICY_FORMAT,
    permissions: [
      { action: '*.create', by: ['member'], except: [{ role: 'muted' }] },
      { action: '*.edit', by: ['author', { role: 'admin' }] },
      { action: '*.delete', by: ['author', { role: 'moderator' }] },
      { action: 'TaskBlock.edit', by: ['member'], when: { change: { only: ['status'] } } },
      { action: 'Space.edit', by: [{ role: 'admin' }] },
      { action: 'CollectionBlock.delete', by: [{ role: 'moderator' }], when: { record: { kind: 'post' } } },
      { action: 'CollectionBlock.children.add', by: ['member'], when: { record: { open: true } } },
      { action: '*.*.remove', by: ['author'] },
      { action: 'Policy.edit', by: [{ role: 'admin' }] },
    ],
  },
  open: {
    format: POLICY_FORMAT,
    permissions: [
      { action: '*', by: ['anyone'] },
      { action: 'Policy.edit', by: ['member'] },
    ],
  },
  frozen: { format: POLICY_FORMAT, frozen: true, permissions: [{ action: '*', by: ['member'], except: ['author'] }] },
  flows: {
    format: POLICY_FORMAT,
    permissions: [
      { action: '*.start', by: ['member'], except: [{ role: 'muted' }] },
      { action: '*.*.propose', by: ['member'] },
      { action: '*.*.vote', by: ['member'] },
      { action: 'review.done.propose', by: [{ role: 'moderator' }] },
      { action: 'review.done.vote', by: ['author'], when: { record: { open: true } } },
      { action: 'grants.*', by: [{ role: 'admin' }] },
      { action: 'Bundle.install', by: [{ role: 'admin' }] },
      { action: 'Policy.edit', by: [{ role: 'admin' }] },
    ],
  },
  newer: { format: POLICY_FORMAT + 1, permissions: [{ action: '*', by: ['anyone'] }] },
  sloppy: {
    format: POLICY_FORMAT,
    permissions: [
      { action: '*.create', by: ['member', { role: '' }] },
      { action: '*.edit', by: ['everyone'] },
      { action: 'Note.edit', by: [{ role: 'editor' }], when: { change: { not: ['author'] }, record: { rank: '5' } } },
      { action: '*.delete', by: ['author'] },
      { action: 'Policy.edit', by: [{ role: 'admin' }] },
    ],
  },
};

const WHO: Record<string, ActorFacts> = {
  ann: { person: 'agent:ann', member: true, roles: [] },
  bob: { person: 'agent:bob', member: true, roles: [] },
  mod: { person: 'agent:mod', member: true, roles: ['moderator'] },
  admin: { person: 'agent:admin', member: true, roles: ['admin'] },
  muted: { person: 'agent:ann', member: true, roles: ['muted'] },
  editor: { person: 'agent:ed', member: true, roles: ['editor'] },
  stranger: { person: 'agent:who', member: false, roles: [] },
  nobody: { person: null, member: false, roles: [] },
};

const REQUESTS: Record<string, ActionRequest> = {
  'create text': { action: 'TextBlock.create', author: 'agent:ann', after: { text: 'hi' } },
  'edit text, own': {
    action: 'TextBlock.edit',
    author: 'agent:ann',
    before: { text: 'a' },
    after: { text: 'b' },
    changed: ['text'],
  },
  'edit task status': {
    action: 'TaskBlock.edit',
    author: 'agent:bob',
    before: { status: 'todo' },
    after: { status: 'done' },
    changed: ['status'],
  },
  'edit task title': {
    action: 'TaskBlock.edit',
    author: 'agent:bob',
    before: { title: 'a' },
    after: { title: 'b' },
    changed: ['title', 'status'],
  },
  'edit space': {
    action: 'Space.edit',
    author: 'agent:admin',
    before: { name: 'a' },
    after: { name: 'b' },
    changed: ['name'],
  },
  'delete post': { action: 'CollectionBlock.delete', author: 'agent:bob', before: { kind: 'post' } },
  'delete channel': { action: 'CollectionBlock.delete', author: 'agent:bob', before: { kind: 'channel' } },
  'delete gone': { action: 'CollectionBlock.delete', author: 'agent:bob', before: null },
  'add child, open': {
    action: 'CollectionBlock.children.add',
    author: 'agent:bob',
    before: { open: true },
    after: { open: true },
  },
  'add child, closed': { action: 'CollectionBlock.children.add', author: 'agent:bob', before: { open: false } },
  'add child, open as text': { action: 'CollectionBlock.children.add', author: 'agent:bob', before: { open: 'true' } },
  'remove child': { action: 'CollectionBlock.children.remove', author: 'agent:ann' },
  'add signal': { action: 'WeNode.signals.add', author: 'agent:ann' },
  'edit policy': { action: 'Policy.edit', author: 'agent:admin' },
  'grant role': { action: 'RoleGrant.create', author: 'agent:admin' },
  'make role': { action: 'Role.create', author: 'agent:ann', classIri: 'we://Role' },
  "make another app's Role": {
    action: 'Role.create',
    author: 'agent:ann',
    after: { name: 'Bard' },
    classIri: 'https://example.org/guild#Role',
  },
  'rewire app': { action: 'Wiring.edit', classIri: 'we://Wiring' },
  'edit note, rank 5': {
    action: 'Note.edit',
    author: 'agent:ann',
    before: { rank: 5 },
    after: { rank: 5 },
    changed: ['body'],
  },
  'edit note, rank 5, author changed': {
    action: 'Note.edit',
    author: 'agent:ann',
    before: { rank: 5 },
    after: { rank: 5 },
    changed: ['author'],
  },
  'edit note, rank 6': { action: 'Note.edit', author: 'agent:ann', before: { rank: 6 }, changed: ['body'] },
  'delete own': { action: 'Note.delete', author: 'agent:ann' },
  'start review': { action: 'review.start', author: 'agent:bob' },
  'ask in-review': { action: 'review.in-review.propose', author: 'agent:bob' },
  'agree in-review': { action: 'review.in-review.vote', author: 'agent:bob' },
  'ask done': { action: 'review.done.propose', author: 'agent:bob' },
  'agree done, own, open': { action: 'review.done.vote', author: 'agent:ann', before: { open: true } },
  'agree done, own, closed': { action: 'review.done.vote', author: 'agent:ann', before: { open: false } },
  'complete review': { action: 'review.complete', author: 'agent:bob' },
  'start grants': { action: 'grants.start', author: 'agent:bob' },
  'complete grants': { action: 'grants.complete', author: 'agent:bob' },
  'install bundle': { action: 'Bundle.install' },
  'uninstall bundle': { action: 'Bundle.uninstall' },
  'no author': { action: 'Note.delete' },
};

/** Every policy × request × actor, by name, with what WE's evaluator answers. */
function vectors() {
  const cases: { policy: string; request: string; who: string; expected: unknown }[] = [];
  for (const [policyName, policy] of Object.entries(POLICIES)) {
    const read = readPolicy(policy) as Policy;
    for (const [requestName, request] of Object.entries(REQUESTS)) {
      for (const [whoName, who] of Object.entries(WHO)) {
        cases.push({
          policy: policyName,
          request: requestName,
          who: whoName,
          expected: evaluate(read, request, who) ?? null,
        });
      }
    }
  }
  return {
    about:
      'The policy judgement as cases: every policy × request × actor, with the refusal (or null) it answers. Made from @we/backend-shared by src/policyVectors.test.ts.',
    policies: POLICIES,
    requests: REQUESTS,
    who: WHO,
    cases,
  };
}

describe('policy vectors', () => {
  it('the recorded vectors are what WE’s evaluator answers', () => {
    const { cases, ...parts } = vectors();
    // One case per line, so a change to the evaluator reads as the cases it changed.
    const head = JSON.stringify(parts, null, 1).replace(/\n}$/, '');
    const made = `${head},\n "cases": [\n${cases.map((c) => `  ${JSON.stringify(c)}`).join(',\n')}\n ]\n}\n`;
    if (process.env.UPDATE_POLICY_VECTORS) writeFileSync(FILE, made);
    // Compared as data: the repository's formatter may lay the file out its own way.
    expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(JSON.parse(made));
  });
});
