/**
 * The inbox across spaces: what it finds, when it looks again, and that an app which has none reads
 * nothing at all.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { CollectionBlock, getEntity, Involvement, ReadMarker } from '@we/entities';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { inboxMarkerNode } from '../src/shared/inboxMatches';
import {
  createInboxStore,
  inboxOffered,
  type InboxStore,
  LONGEST_WAIT_MS,
  LULL_MS,
} from '../src/shared/stores/InboxStore';
import { reactivityPorts } from './support/engines';
import { testPredictions } from './support/operations';
import { flush, ME, type SpaceHarness, spaceHarness } from './support/spaceParts';

const ROSA = 'did:key:z6MkRosa';
const GUS = 'did:key:z6MkGus';

type Statics = Record<'findAll' | 'query', (handle: unknown, query: unknown) => unknown>;
/** The registered class itself, which is what a read of the entity reaches. */
const statics = (name: string) => getEntity(name) as unknown as Statics;

/** Timers run by hand, so a lull is however long the test says. */
function handTimers() {
  let now = 0;
  let next = 1;
  const due = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimeout: (fn: () => void, ms: number) => {
      due.set(next, { at: now + ms, fn });
      return next++;
    },
    clearTimeout: (id: unknown) => void due.delete(id as number),
    pass: async (ms: number) => {
      now += ms;
      for (const [id, timer] of [...due]) {
        if (timer.at > now) continue;
        due.delete(id);
        timer.fn();
      }
      await flush();
    },
  };
}

describe('whether an app has an inbox', () => {
  it('is only where the app says so', () => {
    expect(inboxOffered({ offersInbox: true })).toBe(true);
    expect(inboxOffered({ offersInbox: false })).toBe(false);
    expect(inboxOffered({})).toBe(false);
    expect(inboxOffered(undefined)).toBe(false);
  });
});

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    vi.restoreAllMocks();
    testPredictions.clear();
  });

  async function build(offeredAtFirst = true) {
    const h: SpaceHarness = await spaceHarness(makePort(), [
      { id: 'ds-root', name: 'we-root' },
      { id: 'ds-a', name: 'Allotment' },
      { id: 'ds-b', name: 'Bakery' },
    ]);
    h.datasets.setRoot('ds-root');
    const a = (await h.datasets.get('ds-a')).handle;
    const b = (await h.datasets.get('ds-b')).handle;
    const root = (await h.datasets.get('ds-root')).handle;
    const spaces = [
      { id: 'ds-a', name: 'Allotment', root: 'root-a', handle: a },
      { id: 'ds-b', name: 'Bakery', root: 'root-b', handle: b },
    ];
    const reads = {
      find: ['CollectionBlock', 'Involvement'].map((name) => vi.spyOn(statics(name), 'findAll')),
      watch: ['CollectionBlock', 'Involvement', 'ReadMarker'].map((name) => vi.spyOn(statics(name), 'query')),
    };
    const count = (spies: { mock: { calls: unknown[] } }[]) => spies.reduce((n, spy) => n + spy.mock.calls.length, 0);
    const timers = handTimers();
    const opened: string[] = [];
    const [offered, setOffered] = h.reactivity.signal(offeredAtFirst);
    const [muted, setMuted] = h.reactivity.signal<string[]>([]);
    let inbox!: InboxStore;
    const start = async () => {
      disposers.push(
        h.reactivity.root(() => {
          inbox = createInboxStore({
            reactivity: h.reactivity,
            offered,
            whenOpen: () => Promise.resolve(),
            timers,
            spaces: () => spaces,
            ownDataset: () => root,
            ownDids: () => [ME],
            mutedDids: muted,
            markRead: (node, space) => h.ctx.runCore('markRead', { node, space }, root),
            openRecord: (space, record, kind) => {
              opened.push(`${space} ${kind} ${record}`);
              return Promise.resolve();
            },
          });
        }),
      );
      await flush();
      return inbox;
    };
    return {
      h,
      a,
      b,
      root,
      timers,
      opened,
      setOffered,
      setMuted,
      start,
      found: () => count(reads.find),
      watched: () => count(reads.watch),
    };
  }

  const reply = (h: SpaceHarness, who: string, handle: unknown, to: string, textContent: string) =>
    h.as(who, () =>
      CollectionBlock.create(handle, { kind: 'reply', textContent }, { parent: { id: to, relation: 'responses' } }),
    );

  it('reads and watches nothing under an app with no inbox', async () => {
    const t = await build(false);
    const post = await CollectionBlock.create(t.a, { kind: 'post', textContent: 'Who has a ladder?' });
    await reply(t.h, ROSA, t.a, post.id, 'I do');
    const inbox = await t.start();
    await t.timers.pass(LONGEST_WAIT_MS * 10);
    expect(inbox.available()).toBe(false);
    expect(inbox.items()).toEqual([]);
    expect(inbox.unread()).toBe(0);
    expect([t.found(), t.watched()]).toEqual([0, 0]);
  });

  it('stops when the person changes to an app with no inbox, and starts again when they come back', async () => {
    const t = await build();
    const post = await CollectionBlock.create(t.a, { kind: 'post', textContent: 'Who has a ladder?' });
    await reply(t.h, ROSA, t.a, post.id, 'I do');
    const inbox = await t.start();
    expect(inbox.unread()).toBe(1);
    t.setOffered(false);
    await flush();
    expect(inbox.items()).toEqual([]);
    const [found, watched] = [t.found(), t.watched()];
    await reply(t.h, ROSA, t.a, post.id, 'Two, in fact');
    await t.timers.pass(LONGEST_WAIT_MS);
    expect([t.found(), t.watched()]).toEqual([found, watched]);
    t.setOffered(true);
    await flush();
    expect(inbox.unread()).toBe(2);
  });

  it('gathers answers, mentions and who is coming from every space, newest first', async () => {
    const t = await build();
    const tick = () => new Promise((resolve) => setTimeout(resolve, 3));
    const post = await CollectionBlock.create(t.a, { kind: 'post', textContent: 'Who has a ladder?' });
    const event = await CollectionBlock.create(t.b, { kind: 'event', title: 'Work party' });
    const theirs = await t.h.as(GUS, () => CollectionBlock.create(t.b, { kind: 'event', title: 'Not mine' }));
    await tick();
    const answer = await reply(t.h, ROSA, t.a, post.id, 'I do');
    await tick();
    const named = await t.h.as(GUS, () =>
      CollectionBlock.create(t.b, { kind: 'message', textContent: 'Ask them', mentions: [ME] }),
    );
    await tick();
    const coming = await t.h.as(ROSA, () => Involvement.create(t.b, { agent: ROSA, kind: 'going', node: event.id }));
    // None of these is news to this person: their own answer, an answer to somebody else, another's event.
    await CollectionBlock.create(
      t.a,
      { kind: 'reply', textContent: 'Thanks' },
      { parent: { id: post.id, relation: 'responses' } },
    );
    await reply(t.h, GUS, t.b, theirs.id, 'See you there');
    await t.h.as(GUS, () => Involvement.create(t.b, { agent: GUS, kind: 'going', node: theirs.id }));
    const inbox = await t.start();
    expect(inbox.loaded()).toBe(true);
    expect(inbox.items().map((i) => [i.id, i.kind, i.author, i.spaceName, i.about, i.opens])).toEqual([
      [coming.id, 'going', ROSA, 'Bakery', 'Work party', event.id],
      [named.id, 'mention', GUS, 'Bakery', '', named.id],
      [answer.id, 'reply', ROSA, 'Allotment', 'Who has a ladder?', post.id],
    ]);
    t.setMuted([GUS]);
    await flush();
    expect(inbox.items().map((i) => i.id)).toEqual([coming.id, answer.id]);
    await inbox.openItem(answer.id);
    expect(t.opened).toEqual([`ds-a post ${post.id}`]);
  });

  it('opens the conversation an answer is in, whoever began it', async () => {
    const t = await build();
    const event = await t.h.as(GUS, () => CollectionBlock.create(t.a, { kind: 'event', title: 'Seed swap' }));
    const mine = await CollectionBlock.create(t.a, { kind: 'reply', textContent: 'I have beans', inThread: event.id });
    const answer = await t.h.as(ROSA, () =>
      CollectionBlock.create(t.a, {
        kind: 'reply',
        textContent: 'Save me some',
        respondsTo: mine.id,
        inThread: event.id,
      }),
    );
    const inbox = await t.start();
    await inbox.openItem(answer.id);
    expect(t.opened).toEqual([`ds-a event ${event.id}`]);
  });

  it('looks again only in the space that changed, once it has gone quiet', async () => {
    const t = await build();
    const post = await CollectionBlock.create(t.a, { kind: 'post', textContent: 'Who has a ladder?' });
    const inbox = await t.start();
    const before = t.found();
    for (const words of ['I do', 'So do I', 'Me too']) {
      await reply(t.h, ROSA, t.a, post.id, words);
      await t.timers.pass(LULL_MS - 1);
    }
    expect(t.found()).toBe(before);
    await t.timers.pass(LULL_MS);
    // Two reads: the newest, and the person's own. Nobody's answers to an event they do not have.
    expect(t.found()).toBe(before + 2);
    expect(inbox.unread()).toBe(3);
    await t.timers.pass(LONGEST_WAIT_MS * 10);
    expect(t.found()).toBe(before + 2);
  });

  it('does not wait for ever in a space that never goes quiet', async () => {
    const t = await build();
    const post = await CollectionBlock.create(t.a, { kind: 'post', textContent: 'Who has a ladder?' });
    const inbox = await t.start();
    for (let waited = 0; waited < LONGEST_WAIT_MS; waited += LULL_MS - 1) {
      await reply(t.h, ROSA, t.a, post.id, 'Still talking');
      await t.timers.pass(LULL_MS - 1);
    }
    expect(inbox.unread()).toBeGreaterThan(0);
  });

  it('counts what has come since it was opened, and keeps what was new marked while it is read', async () => {
    const t = await build();
    const post = await CollectionBlock.create(t.a, { kind: 'post', textContent: 'Who has a ladder?' });
    await reply(t.h, ROSA, t.a, post.id, 'I do');
    const inbox = await t.start();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await inbox.markSeen();
    await flush();
    expect(inbox.unread()).toBe(0);
    expect(inbox.items().map((i) => i.isNew)).toEqual([true]);
    expect((await ReadMarker.findAll(t.root)).map((m) => [m.nodeId, m.spaceUuid])).toEqual([
      [inboxMarkerNode('root-a'), 'ds-a'],
    ]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await reply(t.h, ROSA, t.a, post.id, 'It is a tall one');
    await t.timers.pass(LULL_MS);
    expect(inbox.unread()).toBe(1);
    await inbox.markSeen();
    await flush();
    // Opened again: only what came since the last time is new.
    expect(inbox.items().map((i) => i.isNew)).toEqual([true, false]);
  });

  it('leaves out a space it cannot read, and still says the rest', async () => {
    const t = await build();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const post = await CollectionBlock.create(t.b, { kind: 'post', textContent: 'Flour?' });
    await reply(t.h, ROSA, t.b, post.id, 'Plenty');
    // The spaces are looked through in turn, so the first read is the first space's.
    vi.spyOn(statics('CollectionBlock'), 'findAll').mockRejectedValueOnce(new Error('no such class'));
    const inbox = await t.start();
    expect(inbox.loaded()).toBe(true);
    expect(inbox.items().map((i) => i.text)).toEqual(['Plenty']);
  });
});
