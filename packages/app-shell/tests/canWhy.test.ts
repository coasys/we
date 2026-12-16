/**
 * `can` and `why`, the permissions catalog a template reads to choose what to offer. The host
 * judges under the policy of the space on screen (`FunctionHost.policy`), so a template names only
 * the action and the record; one that passes a policy is judged under that instead.
 */
import { describe, expect, it } from 'vitest';

import { can, why } from '../src/shared/sources/can';

const view = (roles: string[], loaded = true) => ({
  loaded,
  preset: 'community',
  format: 1,
  frozen: true,
  permissions: [{ action: 'CollectionBlock.delete', by: ['author', { role: 'admin' }] }],
  me: 'did:test:me',
  roles,
  sentences: [],
});

const host = (roles: string[], loaded = true) => ({
  personOf: (did: string) => did,
  policy: () => view(roles, loaded),
});

const theirs = { action: 'CollectionBlock.delete', record: { author: 'did:test:them' } };

describe('can and why, under the space on screen', () => {
  it('judge under the host’s policy when the template passes none', () => {
    expect(can(theirs, host(['admin']))).toBe(true);
    expect(can(theirs, host([]))).toBe(false);
    expect(why(theirs, host(['admin']))).toBeNull();
    expect(why(theirs, host([]))).toMatchObject({ why: expect.any(String), message: expect.any(String) });
  });

  it('let the author take an action the rule gives authors', () => {
    const mine = { action: 'CollectionBlock.delete', record: { author: 'did:test:me' } };
    expect(can(mine, host([]))).toBe(true);
  });

  it('judge under a policy the template passes, over the host’s', () => {
    expect(can({ ...theirs, policy: view(['admin']) }, host([]))).toBe(true);
    expect(can({ ...theirs, policy: view([]) }, host(['admin']))).toBe(false);
  });

  it('say pending, and offer nothing, before the rules arrive', () => {
    expect(can(theirs, host(['admin'], false))).toBe(false);
    expect(why(theirs, host(['admin'], false))?.why).toBe('pending');
  });

  it('offer nothing with no host policy at all', () => {
    expect(can(theirs)).toBe(false);
    expect(why(theirs)?.why).toBe('pending');
    expect(why({ action: 7 })?.why).toBe('unknown-action');
  });
});
