/**
 * The space store's content part: content made on the space's own canvas lives in the space's
 * collection, and a file is stored and named by its URL. A post is the composer's to write — see
 * `postComposer.test.ts`.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { registerCoreBlocks } from '@we/block-shared';
import { CollectionBlock, Space, TextBlock } from '@we/entities';
import type { Setter } from '@we/reactivity';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createSpaceContent, type SpaceContent } from '../src/shared/stores/space/content';
import type { TaskStateView } from '../src/shared/stores/space/types';
import { reactivityPorts } from './support/engines';
import { flush, ME, type SpaceHarness, spaceHarness } from './support/spaceParts';

const ids = (value: unknown) =>
  (Array.isArray(value) ? value : []).map((v) => (typeof v === 'string' ? v : (v as { id: string }).id));

beforeAll(() => registerCoreBlocks());

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  interface Built {
    h: SpaceHarness;
    content: SpaceContent;
    setRoot: Setter<string>;
    setOffered: Setter<TaskStateView[]>;
  }

  async function build(): Promise<Built> {
    const h = await spaceHarness(makePort(), [{ id: 'ds-a', name: 'Allotment' }]);
    const { reactivity } = h;
    let content!: SpaceContent;
    let setRoot!: Setter<string>;
    let setOffered!: Setter<TaskStateView[]>;
    disposers.push(
      reactivity.root(() => {
        const [root, writeRoot] = reactivity.signal('');
        setRoot = writeRoot;
        const [offered, writeOffered] = reactivity.signal<TaskStateView[]>([]);
        setOffered = writeOffered;
        content = createSpaceContent({
          ...h.ctx,
          navigation: { members: { root, landmarks: () => ({ canvas: 'canvas-of-the-space' }) as never } },
          taskStates: { offeredTaskStates: offered },
        });
      }),
    );
    h.datasets.show('ds-a');
    await flush();
    return { h, content, setRoot, setOffered };
  }

  it('tells the record layer that what is made on the space’s canvas lives in its collection', async () => {
    const { setRoot, content } = await build();
    const homes = content.contentHomes;
    expect(homes.forCanvas('canvas-of-the-space')).toBe('canvas-of-the-space');
    setRoot('the-space-collection');
    expect(homes.forCanvas('canvas-of-the-space')).toBe('the-space-collection');
    expect(homes.forCanvas('another-canvas')).toBe('another-canvas');
    expect(homes.root()).toBe('the-space-collection');
  });

  it('stores a file and names it by its URL', async () => {
    const { h, content } = await build();
    const url = await content.members.uploadFile(new File(['hello'], 'hello.txt', { type: 'text/plain' }));
    expect(typeof url).toBe('string');
    expect(url).not.toBe('');
    expect(h.toasts.said).toEqual([]);
  });

  const state = (slug: string, name: string) => ({ slug, name, id: slug, semantic: 'open' }) as TaskStateView;
  const read = async (h: SpaceHarness, id: string) =>
    CollectionBlock.findOne((await h.datasets.get('ds-a')).handle, { where: { id } });
  const columnsOf = async (h: SpaceHarness, boardId: string) =>
    Promise.all(ids((await read(h, boardId))?.children).map(async (id) => [(await read(h, id))?.slug, id] as const));

  it('keeps the space’s board’s columns with the vocabulary', async () => {
    const { h, setOffered } = await build();
    const handle = (await h.datasets.get('ds-a')).handle;
    const root = await CollectionBlock.create(handle, { kind: 'space' });
    const space = await Space.create(handle, { uuid: 'ds-a', name: 'The Allotment', root: root.id });
    setOffered([state('todo', 'To do'), state('done', 'Done')]);
    // As a template opens it.
    const board = (await h.ctx.runCore('makeSpaceBoard', {
      space: space.id,
      root: root.id,
      states: ['todo', 'done'],
    })) as string;

    // Naming a state is what gives the space's board its column: the operation's own, for every caller.
    await h.ctx.runCore('createTaskState', { space: space.id, name: 'Blocked' });
    expect((await columnsOf(h, board)).map(([slug]) => slug)).toEqual(['todo', 'done', 'blocked']);
    expect(h.toasts.said).toEqual([]);
  });

  it('gives a collection with no task no board, and lends the modules that hook', async () => {
    const { h, content } = await build();
    const handle = (await h.datasets.get('ds-a')).handle;
    const call = await CollectionBlock.create(handle, { kind: 'call' });
    expect(await content.members.ensureBoardFor(call.id)).toBe('');
    expect(content.moduleHostServices.ensureBoardFor).toBe(content.members.ensureBoardFor);
  });
  it('reads a post’s blocks for core.deletePost when its caller names none, so taking it back leaves none behind', async () => {
    const { h, content } = await build();
    const handle = (await h.datasets.get('ds-a')).handle;
    const post = await CollectionBlock.create(handle, { kind: 'post', mode: 'document' });
    const line = await TextBlock.create(handle, { text: 'mine' }, {
      parent: { id: post.id, relation: 'children', entity: 'CollectionBlock' },
    } as never);
    const releases = Object.entries(content.hostSteps).map(([name, steps]) => h.ctx.operations.hostSteps(name, steps));
    disposers.push(() => releases.forEach((release) => release()));

    // As the thread, the list of calls and a node's detail ask: the post, and nothing about its blocks.
    await h.ctx.operations.invoke('core.deletePost', { post: post.id }, { dataset: handle, invoker: ME });

    expect(await CollectionBlock.findOne(handle, { where: { id: post.id } })).toBeFalsy();
    expect(await TextBlock.findOne(handle, { where: { id: line.id } })).toBeFalsy();
  });

  it('takes back a collection inside a post, and what it holds, even where the caller names the post’s own blocks', async () => {
    const { h, content } = await build();
    const handle = (await h.datasets.get('ds-a')).handle;
    const under = (parent: string) =>
      ({ parent: { id: parent, relation: 'children', entity: 'CollectionBlock' } }) as never;
    const post = await CollectionBlock.create(handle, { kind: 'post', mode: 'document' });
    const inner = await CollectionBlock.create(handle, { kind: 'post', mode: 'document' }, under(post.id));
    const deep = await TextBlock.create(handle, { text: 'two down' }, under(inner.id));
    const releases = Object.entries(content.hostSteps).map(([name, steps]) => h.ctx.operations.hostSteps(name, steps));
    disposers.push(() => releases.forEach((release) => release()));

    // As a feed asks: the post's own children, as the row it drew holds them.
    await h.ctx.operations.invoke(
      'core.deletePost',
      { post: post.id, parts: [{ entity: 'CollectionBlock', id: inner.id }] },
      { dataset: handle, invoker: ME },
    );

    expect(await CollectionBlock.findAll(handle)).toEqual([]);
    expect(await TextBlock.findOne(handle, { where: { id: deep.id } })).toBeFalsy();
  });
});
