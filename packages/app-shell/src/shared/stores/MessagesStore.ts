/**
 * MessagesStore — conversations with other people, outside any space.
 *
 * ## Each person keeps their own copy
 *
 * A conversation is not a shared dataset. Each person keeps their copy of it in their own personal
 * space — a {@link Conversation} and its {@link DirectMessage}s — and every line, edit, deletion and
 * reaction travels to the others as a letter through the backend's letterbox (`LetterboxPort`), which
 * each side applies to its own copy. Nothing is set up before the first line and nothing is synced
 * per conversation; a person's copy reads the same on every one of their devices because their
 * personal space does.
 *
 * What a letter says is checked against what is already kept, not trusted: a letter from somebody not
 * in the conversation it names is dropped, an edit or deletion is applied only to a line its sender
 * sent, and a line already kept is not written twice. Letters from somebody muted are dropped unread.
 *
 * ## Requests
 *
 * Anybody may write first. A first letter from somebody this person shares no space with starts the
 * conversation as a request, listed apart until it is accepted, and nothing about it is unread.
 * Declining leaves it, and what else arrives in it is dropped; blocking also mutes whoever wrote it, everywhere.
 *
 * ## Only where the app asks for it, and the backend can
 *
 * An app says `meta.offersMessages`. A backend with no letterbox has no messages either, and `supported`
 * says so, so the app can say messages are not available on this node rather than show none.
 */
import type { Letter, LetterboxPort } from '@we/backend-shared';
import { Conversation, DirectMessage, ReadMarker } from '@we/entities';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { followLive } from '../followLive';
import { isoOf } from '../interpretation/callExport';
import { oneAtATime } from '../oneAtATime';

/** The most lines of one conversation read at once: its newest. */
const LINES_READ = 300;

/** The kinds of letter this store sends and reads. */
export const MESSAGE_LETTERS = {
  line: 'message.line',
  edit: 'message.edit',
  remove: 'message.delete',
  react: 'message.react',
} as const;

/** What every letter says about the conversation it is in, so a first letter can start it. */
interface ConversationHead {
  key: string;
  members: string[];
  title: string;
}

/** One conversation in the list, ready to draw. */
export interface ConversationRow {
  key: string;
  /** A group's name; '' for a direct conversation, which is drawn as the other person. */
  title: string;
  members: string[];
  /** Everybody in it but this person, by DID: the first is who a direct conversation is with. */
  others: string[];
  state: 'joined' | 'request' | 'left';
  lastAt: string;
  lastText: string;
  /** Whether this person sent its last line. */
  lastFromMe: boolean;
  /** Whether a line has come since this person last read it. */
  unread: boolean;
}

/** One line of the open conversation, ready to draw. */
export interface LineRow {
  key: string;
  from: string;
  mine: boolean;
  text: string;
  sentAt: string;
  edited: boolean;
  deleted: boolean;
  /** Whether sending it to somebody failed. */
  failed: boolean;
  /** Its reactions, one entry per emoji, in the order first given. */
  reactions: { emoji: string; count: number; mine: boolean }[];
}

export interface MessagesStore {
  /** Whether the app in use has messages, whether or not the backend can carry them. */
  offered: Accessor<boolean>;
  /** Whether the app in use has messages and the backend can carry them. */
  available: Accessor<boolean>;
  /** Whether the backend can carry them at all, whatever the app says. */
  supported: Accessor<boolean>;
  /** Whether the conversations have been read once. */
  loaded: Accessor<boolean>;
  /** The conversations this person is in, newest first. */
  conversations: Accessor<ConversationRow[]>;
  /** Conversations somebody new started, waiting for an answer, newest first. */
  requests: Accessor<ConversationRow[]>;
  /** How many conversations have a line this person has not read. */
  unread: Accessor<number>;
  /** People this person can start a conversation with: everybody in a space with them. */
  people: Accessor<string[]>;
  /** The key of the conversation open, or ''. */
  current: Accessor<string>;
  /** The open conversation, or null. */
  currentConversation: Accessor<ConversationRow | null>;
  /** The open conversation's lines, oldest first. */
  lines: Accessor<LineRow[]>;
  open: (key: string) => void;
  close: () => void;
  /** Open the one direct conversation with `did`, starting it if there is none. Resolves to its key. */
  startDirect: (did: string) => Promise<string>;
  /** Say something in the open conversation. */
  send: (text: string) => Promise<void>;
  /** Change a line this person sent. */
  edit: (key: string, text: string) => Promise<void>;
  /** Take back a line this person sent. */
  remove: (key: string) => Promise<void>;
  /** Give this person's reaction to a line, or take it back if they had given it. */
  react: (key: string, emoji: string) => Promise<void>;
  /** Answer a request yes: it becomes a conversation like any other. */
  accept: (key: string) => Promise<void>;
  /** Answer a request no, or leave a conversation: what else arrives in it is dropped. */
  decline: (key: string) => Promise<void>;
  /** Decline, and mute everywhere the person it is with (in a group, whoever wrote last). */
  block: (key: string) => Promise<void>;
  /** Look again at who this person can start a conversation with. */
  refreshPeople: () => Promise<void>;
}

/** Whether an app has messages: only one that says so. */
export function messagesOffered(app: { offersMessages?: boolean } | undefined): boolean {
  return app?.offersMessages === true;
}

/** The key both sides of a direct conversation arrive at without asking. */
export function directKey(a: string, b: string): string {
  return `direct:${[a, b].sort().join(' ')}`;
}

/** What a read marker for a conversation is kept under. */
export const conversationMarkerNode = (key: string): string => `conversation:${key}`;

export interface MessagesStoreDeps {
  reactivity: ReactivityPort;
  /** Whether the app in use offers messages, read live. */
  offered: () => boolean;
  /** The backend's letterbox, if it has one. */
  letterbox: () => LetterboxPort | undefined;
  /** The person's own space, where their copies are kept, and its id. */
  personal: () => { id: string; handle: unknown } | null;
  /** The person's own dataset, where read markers are kept. */
  ownDataset: () => unknown;
  /** The DID this person sends as, first; any others they go by after. */
  ownDids: () => readonly string[];
  mutedDids: () => readonly string[];
  setAgentMuted: (did: string, muted: boolean) => Promise<void>;
  /** The ids of the spaces this person is in: who they share one with is looked up again as it changes. */
  spaces: () => readonly string[];
  /** Everybody in those spaces, by DID. */
  peopleInMySpaces: (spaces: readonly string[]) => Promise<string[]>;
  markRead: (node: string, space: string) => Promise<unknown>;
  /** The time now, ISO-8601 UTC. */
  now: () => string;
  /** A new key no other line or conversation has. */
  newKey: () => string;
}

const asList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
const said = (value: unknown): string => (typeof value === 'string' ? value : '');

export function createMessagesStore(deps: MessagesStoreDeps): MessagesStore {
  const { reactivity } = deps;
  const { signal, memo, effect, untrack, onCleanup } = reactivity;

  /*
    Whether the backend's letterbox can carry letters: there is one, and it does not say otherwise. A
    letterbox that has to ask its node answers once per letterbox; until it has, it is taken at its
    word that it exists, so a node that can carry them is never shown as one that cannot.
  */
  const [refused, setRefused] = signal<LetterboxPort | null>(null);
  effect(() => {
    const box = deps.letterbox();
    if (!box?.available) return;
    let current = true;
    void box
      .available()
      .then((yes) => current && !yes && setRefused(box))
      .catch(() => current && setRefused(box));
    onCleanup(() => (current = false));
  });
  const supported = memo(() => {
    const box = deps.letterbox();
    return !!box && refused() !== box;
  });
  const available = memo(() => supported() && deps.offered());
  const me = memo(() => deps.ownDids()[0] ?? '');
  const mine = (did: string) => untrack(deps.ownDids).includes(did);

  // ── What is kept ──────────────────────────────────────────────────────────────────────────

  const [kept, setKept] = signal<Conversation[]>([]);
  const [loaded, setLoaded] = signal(false);
  effect(() => {
    const personal = available() ? deps.personal() : null;
    if (!personal) {
      setKept([]);
      setLoaded(false);
      return;
    }
    followLive(reactivity, Conversation.query(personal.handle, { order: { lastAt: 'DESC' } }), {
      store: 'MessagesStore',
      what: 'the conversations',
      apply: (rows: Conversation[]) => {
        setKept(rows);
        setLoaded(true);
      },
      stored: { read: () => Conversation.findAll(personal.handle, { order: { lastAt: 'DESC' } }) },
    });
  });

  const [markers, setMarkers] = signal<Record<string, string>>({});
  /** The read markers to ask for, one per conversation kept, as text so only a new list asks again. */
  const markerNodes = memo(() =>
    kept()
      .map((c) => conversationMarkerNode(said(c.key)))
      .sort()
      .join('\n'),
  );
  effect(() => {
    const own = available() ? deps.ownDataset() : null;
    const nodes = markerNodes().split('\n').filter(Boolean);
    if (!own || !nodes.length) {
      setMarkers({});
      return;
    }
    const asked = { where: { nodeId: nodes } };
    followLive(reactivity, ReadMarker.query(own, asked), {
      store: 'MessagesStore',
      what: 'how far each conversation has been read',
      apply: (rows: ReadMarker[]) =>
        setMarkers(Object.fromEntries(rows.map((row) => [row.nodeId, isoOf(row.lastReadAt)]))),
      stored: { read: () => ReadMarker.findAll(own, asked) },
    });
  });

  // ── Who this person shares a space with ──────────────────────────────────────────────────

  const [people, setPeople] = signal<string[]>([]);
  async function refreshPeople(): Promise<void> {
    try {
      const self = untrack(deps.ownDids);
      const found = await deps.peopleInMySpaces(untrack(deps.spaces));
      setPeople([...new Set(found)].filter((did) => !self.includes(did)));
    } catch (error) {
      console.error('MessagesStore: could not list who is in your spaces', error);
    }
  }
  /** The spaces as text, so only a different list looks again. */
  const spacesKey = memo(() => [...deps.spaces()].sort().join('\n'));
  effect(() => {
    spacesKey();
    if (available()) void refreshPeople();
  });

  const rows = memo<ConversationRow[]>(() => {
    const self = deps.ownDids();
    const read = markers();
    const known = new Set(people());
    return kept().map((c) => {
      const members = asList(c.members);
      const others = members.filter((m) => !self.includes(m));
      const lastFromMe = self.includes(said(c.lastFrom));
      const stored = (
        ['joined', 'request', 'left'].includes(said(c.state)) ? c.state : 'joined'
      ) as ConversationRow['state'];
      /*
        A request from somebody who turns out to share a space with this person is a conversation like
        any other: a letter read before their spaces were, or somebody who has joined one since.
      */
      const state = stored === 'request' && others.length > 0 && others.every((o) => known.has(o)) ? 'joined' : stored;
      return {
        key: said(c.key),
        title: said(c.title),
        members,
        others,
        state,
        lastAt: said(c.lastAt),
        lastText: said(c.lastText),
        lastFromMe,
        unread: state === 'joined' && !lastFromMe && said(c.lastAt) > (read[conversationMarkerNode(said(c.key))] ?? ''),
      };
    });
  });
  const muted = memo(() => new Set(deps.mutedDids()));
  const conversations = memo(() =>
    rows().filter(
      (c) => c.state === 'joined' && (c.lastAt || c.key === current()) && !c.others.every((o) => muted().has(o)),
    ),
  );
  const requests = memo(() => rows().filter((c) => c.state === 'request' && !c.others.some((o) => muted().has(o))));

  // ── The open conversation ─────────────────────────────────────────────────────────────────

  const [current, setCurrent] = signal('');
  const [kept_lines, setLines] = signal<DirectMessage[]>([]);
  const [failed, setFailed] = signal<ReadonlySet<string>>(new Set());
  effect(() => {
    const key = current();
    const personal = available() ? deps.personal() : null;
    if (!key || !personal) {
      setLines([]);
      return;
    }
    const asked = { where: { conversation: key }, order: { sentAt: 'DESC' as const }, limit: LINES_READ };
    followLive(reactivity, DirectMessage.query(personal.handle, asked), {
      store: 'MessagesStore',
      what: 'the open conversation',
      apply: (found: DirectMessage[]) => setLines(found),
      stored: { read: () => DirectMessage.findAll(personal.handle, asked) },
    });
  });

  const currentConversation = memo(() => rows().find((c) => c.key === current()) ?? null);

  const lines = memo<LineRow[]>(() => {
    const self = deps.ownDids();
    const all = kept_lines();
    const reactionsOn = new Map<string, { emoji: string; from: Set<string> }[]>();
    for (const r of all) {
      if (!r.reactsTo || !r.text) continue;
      const list = reactionsOn.get(r.reactsTo) ?? [];
      const entry = list.find((e) => e.emoji === r.text) ?? { emoji: r.text, from: new Set<string>() };
      if (!list.includes(entry)) list.push(entry);
      entry.from.add(said(r.from));
      reactionsOn.set(r.reactsTo, list);
    }
    return all
      .filter((m) => !m.reactsTo && !muted().has(said(m.from)))
      .map((m) => ({
        key: said(m.key),
        from: said(m.from),
        mine: self.includes(said(m.from)),
        text: m.deleted ? '' : said(m.text),
        sentAt: said(m.sentAt),
        edited: !!m.editedAt,
        deleted: !!m.deleted,
        failed: failed().has(said(m.key)),
        reactions: (reactionsOn.get(said(m.key)) ?? []).map((e) => ({
          emoji: e.emoji,
          count: e.from.size,
          mine: [...e.from].some((d) => self.includes(d)),
        })),
      }))
      .sort((a, b) => (a.sentAt < b.sentAt ? -1 : a.sentAt > b.sentAt ? 1 : 0));
  });

  // Reading a conversation reads what arrives in it while it is open.
  effect(() => {
    const open = currentConversation();
    if (!open || !open.unread) return;
    const personal = untrack(deps.personal);
    if (personal)
      void deps
        .markRead(conversationMarkerNode(open.key), personal.id)
        .catch((error: unknown) => console.error('MessagesStore: could not say a conversation was read', error));
  });

  // ── Writing a copy ───────────────────────────────────────────────────────────────────────

  const inTurn = oneAtATime();
  const handle = () => {
    const personal = untrack(deps.personal);
    if (!personal) throw new Error('Messages are kept in your own space, which is not open yet');
    return personal.handle;
  };

  async function conversationOf(key: string): Promise<Conversation | null> {
    return (await Conversation.findAll(handle(), { where: { key }, limit: 1 }))[0] ?? null;
  }
  async function lineOf(conversation: string, key: string): Promise<DirectMessage | null> {
    return (await DirectMessage.findAll(handle(), { where: { conversation, key }, limit: 1 }))[0] ?? null;
  }

  /**
   * Keep a line, once, and say it is the conversation's last. `lastAt` is when this copy heard it, by
   * this person's clock, which their read markers are stamped by too: a sender whose clock runs ahead
   * would otherwise leave a conversation unread however often it was read. Lines arrive in the order
   * they were sent, so the last heard is the last said.
   */
  async function keepLine(c: Conversation, line: { key: string; from: string; text: string; sentAt: string }) {
    if (await lineOf(said(c.key), line.key)) return;
    await DirectMessage.create(handle(), { conversation: c.key, ...line });
    await Conversation.update(handle(), c.id, { lastAt: deps.now(), lastFrom: line.from, lastText: line.text });
  }

  /**
   * Change a kept line, and the conversation's last words with it where it is the newest line: an edit
   * or a deletion of what was said last would otherwise go on showing in the list as it was.
   */
  async function changeLine(
    c: Conversation,
    line: DirectMessage,
    change: { text: string; editedAt?: string; deleted?: boolean },
  ): Promise<void> {
    await DirectMessage.update(handle(), line.id, change);
    // Its newest few, reactions among them, which are told from lines by `reactsTo`.
    const recent = await DirectMessage.findAll(handle(), {
      where: { conversation: said(c.key) },
      order: { sentAt: 'DESC' },
      limit: 50,
    });
    const newest = recent.find((m) => !m.reactsTo);
    if (newest && said(newest.key) === said(line.key))
      await Conversation.update(handle(), c.id, { lastText: change.text });
  }

  async function keepReaction(conversation: string, reactsTo: string, from: string, emoji: string, on: boolean) {
    const there = await DirectMessage.findAll(handle(), {
      where: { conversation, reactsTo, from, text: emoji },
    });
    if (on && !there.length)
      await DirectMessage.create(handle(), {
        conversation,
        key: deps.newKey(),
        reactsTo,
        from,
        text: emoji,
        sentAt: deps.now(),
      });
    if (!on) for (const r of there) await DirectMessage.delete(handle(), r.id);
  }

  // ── Letters ──────────────────────────────────────────────────────────────────────────────

  const headOf = (c: Conversation): ConversationHead => ({
    key: said(c.key),
    members: asList(c.members),
    title: said(c.title),
  });

  /** Send one letter to everybody else in a conversation. A failure is reported, never thrown. */
  async function tell(c: Conversation, kind: string, body: Record<string, unknown>, lineKey?: string): Promise<void> {
    const box = untrack(deps.letterbox);
    if (!box) return;
    const others = asList(c.members).filter((m) => !mine(m));
    const results = await Promise.allSettled(
      others.map((to) => box.send(to, { kind, body: { conversation: headOf(c), ...body } })),
    );
    const lost = results.filter((r) => r.status === 'rejected');
    if (!lost.length) return;
    console.error('MessagesStore: a letter did not go', lost[0].reason);
    if (lineKey) setFailed(new Set([...untrack(failed), lineKey]));
  }

  /** Apply one letter to this person's copy. Anything it should not do is dropped, not thrown. */
  async function apply(letter: Letter): Promise<void> {
    if (!Object.values(MESSAGE_LETTERS).includes(letter.kind as never)) return;
    const body = (letter.body ?? {}) as Record<string, unknown>;
    const head = (body.conversation ?? {}) as Partial<ConversationHead>;
    const members = asList(head.members);
    const key = said(head.key);
    // A letter speaks only for its sender, about a conversation they are in, that this person is in.
    if (!key || !members.includes(letter.from) || !members.some(mine)) return;
    if (untrack(deps.mutedDids).includes(letter.from)) return;
    let c = await conversationOf(key);
    if (c && c.state === 'left') return;
    if (!c) {
      if (letter.kind !== MESSAGE_LETTERS.line) return;
      if (!untrack(people).length) await refreshPeople();
      const known = untrack(people).includes(letter.from);
      await Conversation.create(handle(), {
        key,
        members,
        title: said(head.title),
        state: known ? 'joined' : 'request',
      });
      c = await conversationOf(key);
      if (!c) return;
    }
    const lineKey = said(body.key);
    if (letter.kind === MESSAGE_LETTERS.line) {
      await keepLine(c, {
        key: lineKey,
        from: letter.from,
        text: said(body.text),
        sentAt: said(body.sentAt) || letter.at,
      });
      return;
    }
    if (letter.kind === MESSAGE_LETTERS.react) {
      if (await lineOf(key, lineKey))
        await keepReaction(key, lineKey, letter.from, said(body.emoji), body.on !== false);
      return;
    }
    // An edit or a deletion: only of a line its sender sent.
    const line = await lineOf(key, lineKey);
    if (!line || line.from !== letter.from) return;
    if (letter.kind === MESSAGE_LETTERS.edit)
      await changeLine(c, line, { text: said(body.text), editedAt: said(body.editedAt) || letter.at });
    else await changeLine(c, line, { text: '', deleted: true });
  }

  /** Apply a letter in turn, and say it was read whatever came of it: a bad letter is not kept forever. */
  const receive = (letter: Letter) =>
    inTurn('letters', async () => {
      try {
        await apply(letter);
      } catch (error) {
        console.error('MessagesStore: could not keep a letter', error);
        return;
      }
      await untrack(deps.letterbox)
        ?.ack(letter.id)
        .catch((error: unknown) => console.error('MessagesStore: could not say a letter was read', error));
    });

  // Hear letters while messages are on: what waited, then each as it arrives.
  effect(() => {
    const box = available() && deps.personal() ? deps.letterbox() : undefined;
    if (!box) return;
    let current = true;
    void box
      .list()
      .then((waiting) => waiting.forEach((letter) => current && void receive(letter)))
      .catch((error: unknown) => console.error('MessagesStore: could not read waiting letters', error));
    const stop = box.subscribe((letter) => void receive(letter));
    onCleanup(() => {
      current = false;
      stop();
    });
  });

  // ── What a person does ───────────────────────────────────────────────────────────────────

  function open(key: string): void {
    setCurrent(key);
  }
  function close(): void {
    setCurrent('');
  }

  async function startDirect(did: string): Promise<string> {
    const self = untrack(me);
    if (!self || !did || mine(did)) throw new Error('A conversation needs somebody else in it');
    const key = directKey(self, did);
    await inTurn('letters', async () => {
      const c = await conversationOf(key);
      if (!c) await Conversation.create(handle(), { key, members: [self, did], state: 'joined' });
      else if (c.state !== 'joined') await Conversation.update(handle(), c.id, { state: 'joined' });
    });
    setCurrent(key);
    return key;
  }

  async function send(text: string): Promise<void> {
    const body = text.trim();
    const key = untrack(current);
    if (!body || !key) return;
    const self = untrack(me);
    const line = { key: deps.newKey(), from: self, text: body, sentAt: deps.now() };
    const c = await inTurn('letters', async () => {
      const found = await conversationOf(key);
      if (found) await keepLine(found, line);
      return found;
    });
    if (c) await tell(c, MESSAGE_LETTERS.line, { key: line.key, text: line.text, sentAt: line.sentAt }, line.key);
  }

  /** A line this person sent, in the open conversation, with the conversation: or nothing. */
  async function ownLine(key: string): Promise<{ c: Conversation; line: DirectMessage } | null> {
    const c = await conversationOf(untrack(current));
    const line = c ? await lineOf(said(c.key), key) : null;
    return c && line && mine(said(line.from)) ? { c, line } : null;
  }

  async function edit(key: string, text: string): Promise<void> {
    const body = text.trim();
    if (!body) return;
    const found = await ownLine(key);
    if (!found) return;
    const editedAt = deps.now();
    await changeLine(found.c, found.line, { text: body, editedAt });
    await tell(found.c, MESSAGE_LETTERS.edit, { key, text: body, editedAt });
  }

  async function remove(key: string): Promise<void> {
    const found = await ownLine(key);
    if (!found) return;
    await changeLine(found.c, found.line, { text: '', deleted: true });
    await tell(found.c, MESSAGE_LETTERS.remove, { key });
  }

  async function react(key: string, emoji: string): Promise<void> {
    const c = await conversationOf(untrack(current));
    if (!c || !emoji) return;
    const self = untrack(me);
    const there = await DirectMessage.findAll(handle(), {
      where: { conversation: c.key, reactsTo: key, from: self, text: emoji },
    });
    const on = !there.length;
    await keepReaction(said(c.key), key, self, emoji, on);
    await tell(c, MESSAGE_LETTERS.react, { key, emoji, on });
  }

  async function setState(key: string, state: ConversationRow['state']): Promise<Conversation | null> {
    const c = await conversationOf(key);
    if (c) await Conversation.update(handle(), c.id, { state });
    return c;
  }

  async function accept(key: string): Promise<void> {
    await setState(key, 'joined');
    setCurrent(key);
  }

  async function decline(key: string): Promise<void> {
    await setState(key, 'left');
    if (untrack(current) === key) setCurrent('');
  }

  /**
   * Who blocking a conversation mutes: the other person in a direct one; in a group, whoever wrote last
   * (who started it, for a request), never everybody else who happens to be in it.
   */
  function blockedIn(c: Conversation): string[] {
    const others = asList(c.members).filter((m) => !mine(m));
    if (others.length === 1) return others;
    const last = said(c.lastFrom);
    return last && !mine(last) ? [last] : [];
  }

  async function block(key: string): Promise<void> {
    const c = await setState(key, 'left');
    if (untrack(current) === key) setCurrent('');
    for (const did of c ? blockedIn(c) : []) await deps.setAgentMuted(did, true);
  }

  return {
    offered: memo(() => deps.offered()),
    available,
    supported,
    loaded: memo(() => !available() || loaded()),
    conversations,
    requests,
    unread: memo(() => conversations().filter((c) => c.unread).length),
    people,
    current,
    currentConversation,
    lines,
    open,
    close,
    startDirect,
    send,
    edit,
    remove,
    react,
    accept,
    decline,
    block,
    refreshPeople,
  };
}
