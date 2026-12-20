/**
 * The `LetterboxPort` over the executor's direct messages: `runtime.sendFriendMessage`, `runtime.inbox`
 * and the `direct-message` event.
 *
 * A letter travels as a perspective of one link, `ad4m://self —we://letter→ literal`, whose literal is
 * the letter's `{ kind, body }`. The executor seals it to the recipient and signs it as the sender, so
 * who a letter is from is the message's author, as the executor checked it, never anything the letter
 * says. A message in the inbox that is not one of these (somebody else's app using the same inbox) is
 * left alone.
 *
 * The inbox answers each message once: a message read is gone from it. So every letter any read finds
 * is held here until it is acknowledged, and `list` answers with those as well as what it reads, so a
 * letter is never lost to the read that found it. `ack` tells the executor nothing; it only lets this
 * session forget the letter. What is told from what is the message's signature, which is the same
 * however it arrived.
 *
 * The `direct-message` event comes only while the recipient is online and the sender's node reached
 * it; the message lands in the inbox either way. So while somebody listens, the inbox is also read
 * every `INBOX_EVERY_MS`, and a letter the event never brought still arrives.
 *
 * Whether the executor can carry letters at all is a question for the executor: one started from a seed
 * with no direct-message language refuses every call, and an older one has no such calls. `available`
 * asks once, by reading the inbox, and says no to either.
 *
 * Except for the executors released so far, which answer the inbox with an empty list and refuse only
 * the send: asked, they say yes, and the first letter fails. So the port is offered only where
 * `directMessagesSwitchedOn` says so, until those executors are behind us.
 */
import {
  ExpressionProof,
  Link,
  LinkExpressionInput,
  Literal,
  Perspective,
  type PerspectiveExpression,
} from '@coasys/ad4m';
import type { Letter, LetterboxPort } from '@we/backend-shared';

/** The predicate a letter's one link carries: what tells WE's letters from anything else in the inbox. */
export const LETTER_PREDICATE = 'we://letter';
/** The largest letter sent, in bytes of its JSON: small enough for any node to hold. */
const MAX_BYTES = 64 * 1024;
/** How often the inbox is read while somebody listens, for letters the event did not bring. */
export const INBOX_EVERY_MS = 10_000;

/** The browser storage key that switches direct messages on: `localStorage.setItem(key, 'on')`. */
export const DIRECT_MESSAGES_KEY = 'we:direct-messages';

/**
 * Whether this session offers direct messages at all.
 *
 * Workaround for coasys/ad4m#DM_RUNTIME_PR: an executor without it answers `runtime.inbox` with an
 * empty list rather than refusing it, so `available` cannot tell it from one that carries letters.
 * Off unless switched on here, for a node known to carry them. Delete this, and offer the port
 * everywhere, once the executors WE connects to answer honestly.
 */
export function directMessagesSwitchedOn(): boolean {
  try {
    return globalThis.localStorage?.getItem(DIRECT_MESSAGES_KEY) === 'on';
  } catch {
    // Storage refused (a sandboxed frame): nothing switched it on.
    return false;
  }
}

/** The slice of the SDK client this port uses, so a test can stand one in. */
export interface LetterboxClientLike {
  runtime: {
    friendSendMessage(did: string, message: Perspective): Promise<boolean>;
    messageInbox(): Promise<PerspectiveExpression[]>;
  };
  /** The client's event listener; `direct-message` is the one this port hears. */
  on?(type: string, handler: (event: unknown) => void): () => void;
}

/** One message as a letter, or null where it is not one of WE's. */
export function letterOf(message: PerspectiveExpression): Letter | null {
  const link = message?.data?.links?.[0]?.data;
  if (!link || link.predicate !== LETTER_PREDICATE || typeof link.target !== 'string') return null;
  let said: unknown;
  try {
    said = Literal.fromUrl(link.target).get();
  } catch {
    return null;
  }
  const { kind, body } = (said ?? {}) as { kind?: unknown; body?: unknown };
  const id = message.proof?.signature;
  if (typeof kind !== 'string' || typeof id !== 'string' || !id || typeof message.author !== 'string') return null;
  return { id, from: message.author, at: message.timestamp, kind, body: body ?? null };
}

export function createAd4mLetterboxPort(client: LetterboxClientLike, selfId: () => string | undefined): LetterboxPort {
  /** Letters this session has finished with (acknowledged), by id. */
  const done = new Set<string>();
  /** Letters read or heard and not yet acknowledged, by id: the inbox will not give them again. */
  const held = new Map<string, Letter>();
  /** Letters already handed to a listener, by id, so the event and a read never both hand one on. */
  const announced = new Set<string>();
  let asked: Promise<boolean> | undefined;

  /** Holds `letter` unless it is not one or is finished with; says whether it is new to this session. */
  function hold(letter: Letter | null): letter is Letter {
    if (!letter || done.has(letter.id) || held.has(letter.id)) return false;
    held.set(letter.id, letter);
    return true;
  }

  /** Reads the inbox, holding what it finds. */
  async function read(): Promise<void> {
    for (const message of await client.runtime.messageInbox()) hold(letterOf(message));
  }

  return {
    capabilities: {
      // Held in the recipient's inbox until they read it, with no time after which it is let go.
      storeAndForward: { maxAgeDays: Number.POSITIVE_INFINITY },
      sealed: true,
      maxBytes: MAX_BYTES,
    },
    available() {
      return (asked ??= read().then(
        () => true,
        () => false,
      ));
    },
    async send(to, letter) {
      const size = JSON.stringify(letter.body ?? null).length;
      if (size > MAX_BYTES)
        throw new Error(`A letter of ${size} bytes is over the ${MAX_BYTES / 1024} KiB a letter can be`);
      // The executor signs the message as the sender: what the link says of its own author and proof is
      // not read by anybody.
      const link = new LinkExpressionInput();
      link.author = '';
      link.timestamp = new Date().toISOString();
      link.data = new Link({
        source: 'ad4m://self',
        predicate: LETTER_PREDICATE,
        target: Literal.from({ kind: letter.kind, body: letter.body ?? null }).toUrl(),
      });
      link.proof = new ExpressionProof('', '');
      const perspective = new Perspective([link]);
      const taken = await client.runtime.friendSendMessage(to, perspective);
      if (!taken) throw new Error('The node did not take the letter');
      return { id: globalThis.crypto.randomUUID() };
    },
    async list() {
      await read();
      const letters = [...held.values()];
      for (const letter of letters) announced.add(letter.id);
      return letters;
    },
    ack(id) {
      done.add(id);
      held.delete(id);
      return Promise.resolve();
    },
    subscribe(onLetter) {
      const announce = () => {
        for (const letter of held.values()) {
          if (announced.has(letter.id)) continue;
          announced.add(letter.id);
          onLetter(letter);
        }
      };
      const off = client.on?.('direct-message', (event) => {
        const { recipient, message } = (event ?? {}) as { recipient?: unknown; message?: PerspectiveExpression };
        if (recipient !== selfId() || !message) return;
        hold(letterOf(message));
        announce();
      });
      const timer = setInterval(() => {
        read().then(announce, (e: unknown) => console.warn('letterbox: reading the inbox failed', e));
      }, INBOX_EVERY_MS);
      return () => {
        clearInterval(timer);
        off?.();
      };
    },
  };
}
