/**
 * Taking back a post from a template: the kit's `deletePost` handler, resolved as the renderer
 * resolves it. Your own goes through `core.deletePost`, which is not destructive, so nobody is asked;
 * one somebody else built on is refused (`othersBuiltOnIt`), and then only somebody the policy lets
 * delete anybody's post goes on to the moderator's delete, `core.deleteRecords`, which the host asks
 * about.
 */
import { effectSummary } from '@we/entities';
import { CORE_OPERATIONS } from '@we/entities/manifest';
import { resolveProp } from '@we/schema-shared';
import { deletePost, MAY_DELETE_ANY_POST, postParts } from '@we/template-kit';
import { describe, expect, it, vi } from 'vitest';

import { operationSurface } from '../src/shared/registries/operationGroups';
import { can } from '../src/shared/sources/can';

type Node = Record<string, unknown>;

const policy = (roles: string[]) => ({
  loaded: true,
  preset: 'community',
  format: 1,
  frozen: true,
  permissions: [{ action: 'CollectionBlock.delete', by: ['author', { role: 'admin' }] }],
  me: 'did:test:me',
  roles,
  sentences: [],
});

const POST = { id: 'post-1', children: [{ id: 'line-1', __subjectClass: 'TextBlock' }, 'not-included'] };

function bag(refusal: { code: string } | null, roles: string[] = []) {
  const core = {
    deletePost: vi.fn(async () => {
      if (refusal) throw Object.assign(new Error('Others have replied to this'), refusal);
      return undefined;
    }),
    deleteRecords: vi.fn(async () => undefined),
  };
  const stores = {
    ops: { core },
    identity: { ownDids: ['did:test:me'] },
    $me: () => ({ did: 'did:test:me' }),
    // As the host binds it: judged under the policy of the space on screen.
    $sources: {
      can: (options: unknown) => can(options as never, { personOf: (did) => did, policy: () => policy(roles) }),
    },
  };
  return { stores, core };
}

/** Resolve a handler as the renderer does, fire it, and let what it settles run. */
async function fire(handler: unknown, stores: Node, ctx: Node) {
  const resolved = resolveProp(handler, stores, ctx) as ((arg?: unknown) => unknown) | ((arg?: unknown) => unknown)[];
  for (const fn of Array.isArray(resolved) ? resolved : [resolved]) fn();
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

const handler = deletePost({ post: 'post.id', parts: postParts('post') });

describe('taking back a post', () => {
  it('runs core.deletePost with the post and the blocks the row holds', async () => {
    const { stores, core } = bag(null);
    await fire(handler, stores, { post: POST });
    expect(core.deletePost).toHaveBeenCalledWith({
      post: 'post-1',
      parts: [{ entity: 'TextBlock', id: 'line-1' }],
    });
    expect(core.deleteRecords).not.toHaveBeenCalled();
  });

  it('is not a write the host asks about, and the moderator’s delete is', () => {
    expect(operationSurface(effectSummary(CORE_OPERATIONS.deletePost)).destructive).toBe(false);
    expect(operationSurface(effectSummary(CORE_OPERATIONS.deleteRecords)).destructive).toBe(true);
  });

  it('refused because somebody replied, offers a moderator the moderator’s delete', async () => {
    const { stores, core } = bag({ code: 'othersBuiltOnIt' }, ['admin']);
    await fire(handler, stores, { post: POST });
    expect(core.deleteRecords).toHaveBeenCalledWith({
      records: [
        { entity: 'CollectionBlock', id: 'post-1' },
        { entity: 'TextBlock', id: 'line-1' },
      ],
    });
  });

  it('refused, goes no further for a member who may delete only their own', async () => {
    const { stores, core } = bag({ code: 'othersBuiltOnIt' });
    await fire(handler, stores, { post: POST });
    expect(core.deletePost).toHaveBeenCalled();
    expect(core.deleteRecords).not.toHaveBeenCalled();
  });

  it('refused for another reason, goes no further even for a moderator', async () => {
    const { stores, core } = bag({ code: 'notOwn' }, ['admin']);
    await fire(handler, stores, { post: POST });
    expect(core.deleteRecords).not.toHaveBeenCalled();
  });
});

/*
  A surface that knows who wrote the post (`author`) can offer the delete on somebody else's too —
  the Cards view does, to whoever the rules let delete anybody's post. Pressed on another person's
  post it goes straight to the moderator's delete: `core.deletePost` would only refuse (`notOwn`)
  and say so before the host asked.
*/
describe('deleting somebody else’s post, where the surface knows who wrote it', () => {
  const byAuthor = deletePost({ post: 'post.id', parts: postParts('post'), author: 'post.author' });
  const theirs = { ...POST, author: 'did:test:them' };
  const mine = { ...POST, author: 'did:test:me' };

  it('takes back your own as before', async () => {
    const { stores, core } = bag(null, ['admin']);
    await fire(byAuthor, stores, { post: mine });
    expect(core.deletePost).toHaveBeenCalled();
    expect(core.deleteRecords).not.toHaveBeenCalled();
  });

  it('goes straight to the moderator’s delete for another person’s', async () => {
    const { stores, core } = bag(null, ['admin']);
    await fire(byAuthor, stores, { post: theirs });
    expect(core.deletePost).not.toHaveBeenCalled();
    expect(core.deleteRecords).toHaveBeenCalledWith({
      records: [
        { entity: 'CollectionBlock', id: 'post-1' },
        { entity: 'TextBlock', id: 'line-1' },
      ],
    });
  });

  // The Cards view's gate on the trash, as it writes it.
  const gate = { $: `post.author in identity.ownDids || ${MAY_DELETE_ANY_POST}` };

  it('is offered on another person’s post to a moderator, and not to a member', () => {
    expect(resolveProp(gate, bag(null, ['admin']).stores, { post: theirs })).toBe(true);
    expect(resolveProp(gate, bag(null).stores, { post: theirs })).toBe(false);
    expect(resolveProp(gate, bag(null).stores, { post: mine })).toBe(true);
  });
});
