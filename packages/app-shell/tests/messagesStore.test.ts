/**
 * Messages between two people, each with their own copy: a line, an edit, a deletion and a reaction
 * travel as letters on one in-memory network and land in the other person's personal space. A letter
 * that should not do something is dropped, never applied.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { createInMemoryLetterNetwork, type InMemoryLetterNetwork } from '@we/backend-inmemory';
import type { LetterboxPort } from '@we/backend-shared';
import { Conversation, DirectMessage } from '@we/entities';
import { afterEach, describe, expect, it } from 'vitest';

import {
  createMessagesStore,
  directKey,
  MESSAGE_LETTERS,
  messagesOffered,
  type MessagesStore,
} from '../src/shared/stores/MessagesStore';
import { reactivityPorts } from './support/engines';
import { testPredictions } from './support/operations';
import { flush, type SpaceHarness, spaceHarness } from './support/spaceParts';

const ALMA = 'did:key:z6MkAlma';
const BEN = 'did:key:z6MkBen';
const CAL = 'did:key:z6MkCal';

describe('whether an app has Messages', () => {
  it('is only where the app says so', () => {
    expect(messagesOffered({ offersMessages: true })).toBe(true);
    expect(messagesOffered({ offersMessages: false })).toBe(false);
    expect(messagesOffered({})).toBe(false);
    expect(messagesOffered(undefined)).toBe(false);
  });

  it('gives a direct conversation the same key from either side', () => {
    expect(directKey(ALMA, BEN)).toBe(directKey(BEN, ALMA));
  });
});

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    testPredictions.clear();
  });

  interface Person {
    did: string;
    store: MessagesStore;
    personal: unknown;
    muted: () => string[];
    /** Join a space these people are in. */
    joinSpace: (dids: string[]) => void;
  }

  async function build(
    opts: {
      known?: boolean;
      letterbox?: boolean;
      refuses?: boolean;
      before?: (network: InMemoryLetterNetwork) => void;
    } = {},
  ) {
    const h: SpaceHarness = await spaceHarness(makePort(), [
      { id: 'ds-alma-root', name: 'we-root' },
      { id: 'ds-alma', name: 'we-personal' },
      { id: 'ds-ben-root', name: 'we-root' },
      { id: 'ds-ben', name: 'we-personal' },
    ]);
    const network = createInMemoryLetterNetwork();
    opts.before?.(network);
    let next = 0;
    // In the past: a read marker is stamped by the real clock, and has to be later than what it read.
    let clock = Date.parse('2026-01-05T09:00:00Z');

    async function person(did: string, prefix: string, knows: string[]): Promise<Person> {
      const personal = (await h.datasets.get(`ds-${prefix}`)).handle;
      const root = (await h.datasets.get(`ds-${prefix}-root`)).handle;
      const [muted, setMuted] = h.reactivity.signal<string[]>([]);
      const [known, setKnown] = h.reactivity.signal<string[]>(knows);
      const [spaces, setSpaces] = h.reactivity.signal<string[]>(['ds-shared']);
      const joinSpace = (dids: string[]) => {
        setKnown([...known(), ...dids]);
        setSpaces([...spaces(), `ds-${spaces().length}`]);
      };
      const port = network.port(() => did);
      const box: LetterboxPort | undefined =
        opts.letterbox === false
          ? undefined
          : opts.refuses
            ? { ...port, available: () => Promise.resolve(false) }
            : port;
      let store!: MessagesStore;
      disposers.push(
        h.reactivity.root(() => {
          store = createMessagesStore({
            reactivity: h.reactivity,
            offered: () => true,
            letterbox: () => box,
            personal: () => ({ id: `ds-${prefix}`, handle: personal }),
            ownDataset: () => root,
            ownDids: () => [did],
            mutedDids: muted,
            setAgentMuted: (who, on) => {
              setMuted(on ? [...muted(), who] : muted().filter((m) => m !== who));
              return Promise.resolve();
            },
            spaces: () => spaces(),
            membersOf: () => Promise.resolve(known()),
            markRead: (node, space) => h.ctx.runCore('markRead', { node, space }, root),
            now: () => new Date((clock += 1000)).toISOString(),
            newKey: () => `${prefix}-${++next}`,
          });
        }),
      );
      await flush();
      return { did, store, personal, muted, joinSpace };
    }

    const known = opts.known !== false;
    const alma = await person(ALMA, 'alma', known ? [BEN] : []);
    const ben = await person(BEN, 'ben', known ? [ALMA] : []);
    return { h, network, alma, ben };
  }

  /** Ben's copy of everything he was sent, read from his personal space rather than the store. */
  const keptBy = (p: Person) =>
    DirectMessage.findAll(p.personal, {}).then((rows) => rows.map((r) => [r.from, r.text, r.reactsTo]));

  async function say(from: Person, to: string, text: string) {
    const key = await from.store.startDirect(to);
    await from.store.send(text);
    await flush();
    return key;
  }

  it('carries a line into the other person’s own copy, from the person who sent it', async () => {
    const { alma, ben } = await build();
    const key = await say(alma, BEN, 'Are you coming on Saturday?');

    expect(alma.store.lines().map((l) => [l.text, l.mine])).toEqual([['Are you coming on Saturday?', true]]);
    expect(await keptBy(ben)).toEqual([[ALMA, 'Are you coming on Saturday?', '']]);
    expect(ben.store.conversations().map((c) => [c.key, c.others, c.lastText, c.unread])).toEqual([
      [key, [ALMA], 'Are you coming on Saturday?', true],
    ]);
    expect(ben.store.unread()).toBe(1);
    expect(ben.store.requests()).toEqual([]);

    ben.store.open(key);
    await flush();
    expect(ben.store.lines().map((l) => [l.from, l.mine])).toEqual([[ALMA, false]]);
    expect(ben.store.unread()).toBe(0);
  });

  it('answers in the same conversation from either side', async () => {
    const { alma, ben } = await build();
    const key = await say(alma, BEN, 'Saturday?');
    ben.store.open(key);
    await ben.store.send('Yes, at ten');
    await flush();

    expect(alma.store.lines().map((l) => [l.text, l.mine])).toEqual([
      ['Saturday?', true],
      ['Yes, at ten', false],
    ]);
    expect(await Conversation.findAll(alma.personal, {})).toHaveLength(1);
  });

  it('reads letters that waited while the person was away, and says they were read', async () => {
    const { network, ben } = await build({
      before: (network) =>
        network.deliver(ALMA, BEN, {
          kind: MESSAGE_LETTERS.line,
          body: {
            conversation: { key: directKey(ALMA, BEN), members: [ALMA, BEN], title: '' },
            key: 'l1',
            text: 'Left you a note',
          },
        }),
    });
    expect(await keptBy(ben)).toEqual([[ALMA, 'Left you a note', '']]);
    expect(await network.port(() => BEN).list()).toEqual([]);
  });

  it('keeps a line that arrives twice once', async () => {
    const { network, ben } = await build();
    const letter = {
      kind: MESSAGE_LETTERS.line,
      body: { conversation: { key: directKey(ALMA, BEN), members: [ALMA, BEN], title: '' }, key: 'l1', text: 'Hi' },
    };
    network.deliver(ALMA, BEN, letter);
    network.deliver(ALMA, BEN, letter);
    await flush();
    expect(await keptBy(ben)).toEqual([[ALMA, 'Hi', '']]);
  });

  it('counts the lines waiting to be read, and says when the last was sent and by whom', async () => {
    const { alma, ben } = await build();
    const key = await say(alma, BEN, 'One');
    await alma.store.send('Two');
    await alma.store.send('Three');
    await flush();

    const sent = alma.store.lines().at(-1)!.sentAt;
    expect(ben.store.conversations().map((c) => [c.unreadCount, c.lastSentAt, c.lastFrom])).toEqual([[3, sent, ALMA]]);

    ben.store.open(key);
    await flush();
    expect(ben.store.conversations()[0].unreadCount).toBe(0);
  });

  it('marks where a day begins, and where each run of one person’s lines starts and ends', async () => {
    const { alma, ben } = await build();
    await say(alma, BEN, 'a');
    await alma.store.send('b');
    const key = alma.store.current();
    ben.store.open(key);
    await flush();
    await ben.store.send('c');
    await flush();

    expect(alma.store.lines().map((l) => [l.text, l.newDay, l.firstOfRun, l.lastOfRun])).toEqual([
      ['a', true, true, false],
      ['b', false, false, true],
      ['c', false, true, true],
    ]);
  });

  it('says which spaces each person shares with this one', async () => {
    const { alma } = await build();
    expect(alma.store.sharedSpaces()).toEqual({ [BEN]: ['ds-shared'] });
    expect(alma.store.people()).toEqual([BEN]);
  });

  it('starts a group with several people, and the direct conversation with one', async () => {
    const { alma, ben } = await build();
    expect(await alma.store.start([BEN])).toBe(directKey(ALMA, BEN));

    const key = await alma.store.start([BEN, CAL, ALMA], ' Work day ');
    expect(key).not.toBe(directKey(ALMA, BEN));
    await alma.store.send('Who is in?');
    await flush();

    expect(ben.store.conversations().map((c) => [c.key, c.title, c.members])).toEqual([
      [key, 'Work day', [ALMA, BEN, CAL]],
    ]);
  });

  it('changes and takes back a line on both sides, but only for whoever sent it', async () => {
    const { network, alma, ben } = await build();
    const key = await say(alma, BEN, 'See you at 10');
    const line = alma.store.lines()[0].key;

    await alma.store.edit(line, 'See you at 11');
    await flush();
    ben.store.open(key);
    await flush();
    expect(ben.store.lines().map((l) => [l.text, l.edited])).toEqual([['See you at 11', true]]);

    // Ben cannot take back what Alma said, in his copy or hers.
    await ben.store.remove(line);
    network.deliver(BEN, ALMA, {
      kind: MESSAGE_LETTERS.remove,
      body: { conversation: { key, members: [ALMA, BEN], title: '' }, key: line },
    });
    await flush();
    expect(alma.store.lines().map((l) => l.deleted)).toEqual([false]);
    expect(ben.store.lines().map((l) => l.deleted)).toEqual([false]);

    await alma.store.remove(line);
    await flush();
    expect(ben.store.lines().map((l) => [l.text, l.deleted])).toEqual([['', true]]);
  });

  it('shows an edit or a deletion of the newest line in the list on both sides', async () => {
    const { alma, ben } = await build();
    await say(alma, BEN, 'Ten o’clock');
    const line = alma.store.lines()[0].key;

    await alma.store.edit(line, 'Eleven o’clock');
    await flush();
    expect(alma.store.conversations()[0].lastText).toBe('Eleven o’clock');
    expect(ben.store.conversations()[0].lastText).toBe('Eleven o’clock');

    await alma.store.remove(line);
    await flush();
    expect(ben.store.conversations()[0].lastText).toBe('');
  });

  it('drops a letter from somebody not in the conversation it names', async () => {
    const { network, alma, ben } = await build();
    const key = await say(alma, BEN, 'Just us');
    const line = alma.store.lines()[0].key;
    network.deliver(CAL, BEN, {
      kind: MESSAGE_LETTERS.edit,
      body: { conversation: { key, members: [ALMA, BEN], title: '' }, key: line, text: 'Forged' },
    });
    network.deliver(CAL, BEN, {
      kind: MESSAGE_LETTERS.line,
      body: { conversation: { key, members: [ALMA, BEN], title: '' }, key: 'x', text: 'Let me in' },
    });
    await flush();
    expect(await keptBy(ben)).toEqual([[ALMA, 'Just us', '']]);
  });

  it('shows reactions on both sides, and takes one back when given again', async () => {
    const { alma, ben } = await build();
    const key = await say(alma, BEN, 'Cake on Saturday');
    const line = alma.store.lines()[0].key;
    ben.store.open(key);
    await flush();

    await ben.store.react(line, '🎉');
    await flush();
    expect(alma.store.lines()[0].reactions).toEqual([{ emoji: '🎉', count: 1, mine: false }]);
    expect(ben.store.lines()[0].reactions).toEqual([{ emoji: '🎉', count: 1, mine: true }]);
    expect(alma.store.lines()).toHaveLength(1);

    await ben.store.react(line, '🎉');
    await flush();
    expect(alma.store.lines()[0].reactions).toEqual([]);
  });

  it('holds a first letter from a stranger as a request until it is answered', async () => {
    const { alma, ben } = await build({ known: false });
    const key = await say(alma, BEN, 'Hello, we met at the market');

    expect(ben.store.requests().map((c) => [c.key, c.others])).toEqual([[key, [ALMA]]]);
    expect(ben.store.conversations()).toEqual([]);
    expect(ben.store.unread()).toBe(0);

    await ben.store.accept(key);
    await flush();
    expect(ben.store.requests()).toEqual([]);
    expect(ben.store.conversations().map((c) => c.key)).toEqual([key]);
    expect(ben.store.current()).toBe(key);
  });

  it('counts a request as a conversation once its sender shares a space with the person', async () => {
    const { alma, ben } = await build({ known: false });
    const key = await say(alma, BEN, 'Hello from the allotment');
    expect(ben.store.requests().map((c) => c.key)).toEqual([key]);

    ben.joinSpace([ALMA]);
    await flush();
    expect(ben.store.requests()).toEqual([]);
    expect(ben.store.conversations().map((c) => [c.key, c.unread])).toEqual([[key, true]]);
  });

  it('drops what arrives in a declined conversation', async () => {
    const { alma, ben } = await build({ known: false });
    const key = await say(alma, BEN, 'Hello?');
    await ben.store.decline(key);
    await alma.store.send('Hello again?');
    await flush();

    expect(ben.store.requests()).toEqual([]);
    expect(await keptBy(ben)).toEqual([[ALMA, 'Hello?', '']]);
  });

  it('blocks the person a request is from, and only them', async () => {
    const { alma, ben } = await build({ known: false });
    const key = await say(alma, BEN, 'Buy my thing');
    await ben.store.block(key);
    expect(ben.muted()).toEqual([ALMA]);
  });

  it('says messages are not supported where the letterbox says its node cannot carry them', async () => {
    const { network, alma } = await build({
      refuses: true,
      before: (network) =>
        network.deliver(BEN, ALMA, {
          kind: MESSAGE_LETTERS.line,
          body: { conversation: { key: directKey(ALMA, BEN), members: [ALMA, BEN], title: '' }, key: 'l1', text: 'Hi' },
        }),
    });
    expect(alma.store.supported()).toBe(false);
    expect(alma.store.conversations()).toEqual([]);
    expect(await network.port(() => ALMA).list()).toHaveLength(1);
  });

  it('says messages are not supported where the backend has no letterbox, and reads nothing', async () => {
    const { alma } = await build({ letterbox: false });
    expect(alma.store.supported()).toBe(false);
    expect(alma.store.available()).toBe(false);
    expect(alma.store.conversations()).toEqual([]);
    expect(alma.store.loaded()).toBe(true);
  });
});
