/**
 * The composer's save, as the host lends it what it needs (`createComposerWrites`): a new post written
 * through `core.createPost` with the block ids the composer planned, an edit through `core.updatePost`
 * that leaves out what the person may not edit and says so, says when the post changed meanwhile, and
 * asks for a task's state through the workflow rather than writing it.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import {
  CHANGED_MEANWHILE,
  type ContentBlock,
  type ContentDocument,
  decodeEditorState,
  postLoaded,
  registerCoreBlocks,
  saveComposition,
  withheldMessage,
} from '@we/block-shared';
import { CollectionBlock, postBlockId, TaskBlock, TextBlock } from '@we/entities';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createComposerWrites } from '../src/shared/composerWrites';
import type { SpacePolicyView } from '../src/shared/spacePolicy';
import type { TaskStateView } from '../src/shared/stores/space/types';
import { reactivityPorts } from './support/engines';
import { flush, ME, type SpaceHarness, spaceHarness } from './support/spaceParts';

const paragraph = (text: string, key?: string): ContentBlock => ({
  _type: 'block',
  text,
  ...(key ? { _key: key } : {}),
});
const doc = (blocks: ContentBlock[], base: string[] = []): ContentDocument => ({ _type: 'document', blocks, base });
const ids = (value: unknown) =>
  (Array.isArray(value) ? value : []).map((v) => (typeof v === 'string' ? v : (v as { id: string }).id));

/** Members may edit only what they wrote: the community preset's rule for blocks. */
const COMMUNITY: SpacePolicyView = {
  loaded: true,
  preset: null,
  format: 1,
  frozen: true,
  permissions: [
    { action: '*.create', by: ['anyone'] },
    { action: '*.edit', by: ['author'] },
    { action: '*.delete', by: ['author'] },
    { action: '*.relation.add', by: ['anyone'] },
    { action: '*.relation.remove', by: ['anyone'] },
  ],
  me: ME,
  roles: [],
  sentences: [],
};

beforeAll(() => registerCoreBlocks());

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const cleanups: (() => void)[] = [];
  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    vi.restoreAllMocks();
  });

  async function build(
    options: {
      policy?: SpacePolicyView;
      states?: TaskStateView[];
      workflow?: boolean;
      persons?: Record<string, string>;
    } = {},
  ) {
    const h: SpaceHarness = await spaceHarness(makePort(), [{ id: 'ds-a', name: 'Allotment' }]);
    h.datasets.show('ds-a');
    await flush();
    const handle = (await h.datasets.get('ds-a')).handle;
    const moves: { workflow: string; record: string; to: string }[] = [];
    const invoked: { name: string; args: Record<string, unknown>; invocationId: string }[] = [];
    const invoke = h.ctx.operations.invoke;
    const writes = createComposerWrites({
      operations: {
        invoke: (name, args, opts) => {
          invoked.push({ name, args: args!, invocationId: opts.invocationId! });
          return invoke(name, args, opts);
        },
      },
      invoker: () => ME,
      policy: () => options.policy,
      personOf: (did) => options.persons?.[did] ?? did,
      taskStates: () => options.states ?? [],
      taskFlow: () => (options.workflow ? 'TaskStates' : undefined),
      move: async (workflow, record, to) => {
        moves.push({ workflow, record, to });
        return 'waiting';
      },
      toasts: h.ctx.toasts,
    });
    return { h, handle, writes, invoked, moves };
  }

  it('writes a new post through core.createPost, its blocks under the ids it planned, in the collection given', async () => {
    const { handle, writes, invoked } = await build();
    const channel = await CollectionBlock.create(handle, { kind: 'channel', mode: 'feed' });

    const outcome = await saveComposition(
      handle,
      doc([paragraph('First'), paragraph('Second')]),
      { kind: 'post', container: channel.id },
      writes,
    );

    expect(invoked.map((call) => call.name)).toEqual(['core.createPost']);
    const { invocationId } = invoked[0];
    const planned = [await postBlockId(invocationId, '0'), await postBlockId(invocationId, '1')];
    if (!('saved' in outcome)) throw new Error(outcome.failed);
    const post = await CollectionBlock.findOne(handle, { where: { id: outcome.saved } });
    expect(ids(post?.children)).toEqual(planned);
    // The stored document names every block by the id it was written with.
    expect((decodeEditorState(post?.editorState) ?? []).map((block) => block._key)).toEqual(planned);
    expect(ids((await CollectionBlock.findOne(handle, { where: { id: channel.id } }))?.children)).toEqual([
      outcome.saved,
    ]);
  });

  it('threads a reply under what it answers', async () => {
    const { handle, writes } = await build();
    const post = await saveComposition(handle, doc([paragraph('A question')]), { container: '' }, writes);
    if (!('saved' in post)) throw new Error(post.failed);
    const reply = await saveComposition(
      handle,
      doc([paragraph('An answer')]),
      { kind: 'reply', respondsTo: post.saved },
      writes,
    );
    if (!('saved' in reply)) throw new Error(reply.failed);
    const subject = await CollectionBlock.findOne(handle, { where: { id: post.saved } });
    expect(ids(subject?.responses)).toEqual([reply.saved]);
    expect(ids(subject?.thread)).toEqual([reply.saved]);
  });

  it('plans again after a run that failed, with a fresh invocation id', async () => {
    const { handle, writes, invoked } = await build();
    const failing = { ...writes, invoke: vi.fn(writes.invoke).mockRejectedValueOnce(new Error('offline')) };
    const document = doc([paragraph('Again')]);
    expect(await saveComposition(handle, document, {}, failing)).toEqual({ failed: 'offline' });
    const second = await saveComposition(handle, doc([paragraph('Again')]), {}, failing);
    expect('saved' in second).toBe(true);
    const [first, retry] = failing.invoke.mock.calls.map((call) => call[2].invocationId);
    expect(retry).not.toBe(first);
    expect(invoked).toHaveLength(1);
  });

  it('saves an edit, and says so only when somebody else changed the post meanwhile', async () => {
    const { h, handle, writes, invoked } = await build();
    const made = await saveComposition(handle, doc([paragraph('First')]), {}, writes);
    if (!('saved' in made)) throw new Error(made.failed);
    const post = made.saved;
    const [first] = ids((await CollectionBlock.findOne(handle, { where: { id: post } }))?.children);

    // Loaded, edited, saved: nobody else wrote in between.
    const loaded = await postLoaded(handle, post);
    const edit = await saveComposition(
      handle,
      doc([paragraph('First, edited', first), paragraph('Added')], [first]),
      { post, loaded },
      writes,
    );
    expect(edit).toEqual({ saved: post });
    expect(invoked.at(-1)?.name).toBe('core.updatePost');
    expect(h.toasts.said).toEqual([]);
    const stored = await CollectionBlock.findOne(handle, { where: { id: post } });
    expect(stored?.textContent).toBe('First, edited Added');
    expect((await TextBlock.findOne(handle, { where: { id: first } }))?.text).toBe('First, edited');

    /*
      Loaded, then something else about the post changes — a reply, a reaction, a field nobody edits
      in the composer — and this save lands: not an edit of the text, so nothing is said.
    */
    const unchanged = await postLoaded(handle, post);
    await h.as('did:key:somebody-else', () => CollectionBlock.update(handle, post, { title: 'theirs' }));
    await saveComposition(handle, doc([paragraph('Again', first)], [first]), { post, loaded: unchanged }, writes);
    expect(h.toasts.said).toEqual([]);

    // Loaded, then somebody else saves the post's text, then this save lands over it: said once.
    const before = await postLoaded(handle, post);
    await h.as('did:key:somebody-else', () => CollectionBlock.update(handle, post, { editorState: '[]' }));
    await saveComposition(handle, doc([paragraph('Mine', first)], [first]), { post, loaded: before }, writes);
    expect(h.toasts.said).toEqual([`warning: ${CHANGED_MEANWHILE}`]);
  });

  it('leaves out an edit to a paragraph somebody else wrote, says so before saving, and saves the rest', async () => {
    const { h, handle, writes, invoked } = await build({ policy: COMMUNITY });
    const made = await saveComposition(handle, doc([paragraph('Mine')]), {}, writes);
    if (!('saved' in made)) throw new Error(made.failed);
    const post = made.saved;
    const [mine] = ids((await CollectionBlock.findOne(handle, { where: { id: post } }))?.children);
    const theirs = await h.as('did:key:co-author', () =>
      TextBlock.create(handle, { text: 'Theirs' }, { parent: { id: post, relation: 'children' } } as never),
    );

    const said: string[] = [];
    const watched = {
      ...writes,
      say: (message: string, tone: 'warning' | 'error') => (said.push(message), writes.say(message, tone)),
    };
    const order: string[] = [];
    const invoke = watched.invoke;
    watched.invoke = (...args) => (order.push('invoke'), invoke(...args));
    const sayFirst = watched.say;
    watched.say = (message, tone) => (order.push('say'), sayFirst(message, tone));

    const outcome = await saveComposition(
      handle,
      doc([paragraph('Mine, edited', mine), paragraph('Theirs, edited by me', theirs.id)], [mine, theirs.id]),
      { post },
      watched,
    );
    expect(outcome).toEqual({ saved: post });
    expect(said).toEqual([withheldMessage(1)]);
    expect(withheldMessage(1)).toBe("Your changes to 1 paragraph written by others can't be saved in this space.");
    expect(order).toEqual(['say', 'invoke']);
    const upserts = (invoked.at(-1)?.args.upserts ?? []) as { id?: string }[];
    expect(upserts.map((upsert) => upsert.id)).toEqual([mine]);
    expect((await TextBlock.findOne(handle, { where: { id: mine } }))?.text).toBe('Mine, edited');
    expect((await TextBlock.findOne(handle, { where: { id: theirs.id } }))?.text).toBe('Theirs');
  });

  it('keeps an edit to a paragraph the viewer wrote on their other device', async () => {
    const laptop = 'did:key:my-laptop';
    const { h, handle, writes, invoked } = await build({ policy: COMMUNITY, persons: { [laptop]: ME } });
    const made = await saveComposition(handle, doc([paragraph('Mine')]), {}, writes);
    if (!('saved' in made)) throw new Error(made.failed);
    const post = made.saved;
    const [mine] = ids((await CollectionBlock.findOne(handle, { where: { id: post } }))?.children);
    const fromLaptop = await h.as(laptop, () =>
      TextBlock.create(handle, { text: 'From my laptop' }, { parent: { id: post, relation: 'children' } } as never),
    );

    const outcome = await saveComposition(
      handle,
      doc([paragraph('Mine', mine), paragraph('From my laptop, edited', fromLaptop.id)], [mine, fromLaptop.id]),
      { post },
      writes,
    );
    expect(outcome).toEqual({ saved: post });
    expect(h.toasts.said).toEqual([]);
    const upserts = (invoked.at(-1)?.args.upserts ?? []) as { id?: string }[];
    expect(upserts.map((upsert) => upsert.id)).toContain(fromLaptop.id);
  });

  it('asks for a task’s state that needs agreement once the save has landed, rather than writing it', async () => {
    const states = [
      { id: 's1', slug: 'todo', name: 'To do' },
      { id: 's2', slug: 'done', name: 'Done', approvals: 2 },
    ] as TaskStateView[];
    const { handle, writes, moves } = await build({ states, workflow: true });
    const outcome = await saveComposition(
      handle,
      doc([{ _type: 'task', title: 'Fix the gate', status: 'done' } as ContentBlock]),
      {},
      writes,
    );
    if (!('saved' in outcome)) throw new Error(outcome.failed);
    const [task] = ids((await CollectionBlock.findOne(handle, { where: { id: outcome.saved } }))?.children);
    // Written where a task may start, and the state asked for through the workflow.
    expect((await TaskBlock.findOne(handle, { where: { id: task } }))?.status).toBe('todo');
    expect(moves).toEqual([{ workflow: 'TaskStates', record: task, to: 'done' }]);
  });
});
