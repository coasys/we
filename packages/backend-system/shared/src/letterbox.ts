/**
 * A letterbox: small messages for a person, held until they come online.
 *
 * The one network primitive direct messages need. A letter is addressed to a DID and read only by
 * whoever holds it; the backend says who sent it, never the letter. What a letter means is the
 * reader's business, so the port carries a `kind` and a JSON `body` and nothing else: WE's messages
 * put a conversation's lines, edits and reactions in letters, and keep each person's copy of the
 * conversation in their own space (see `MessagesStore` in the app shell).
 *
 * Optional on `BackendPorts`. A backend without one has no direct messages, and says so.
 */
/** What a backend's letterbox can do, said rather than inferred. */
export interface LetterboxCapabilities {
  /**
   * Whether a letter waits for a recipient who is offline, and for how long; `false` when both must
   * be online at once.
   */
  storeAndForward: false | { maxAgeDays: number };
  /** Whether only the recipient can open a letter: sealed to their key on the way. */
  sealed: boolean;
  /** The largest letter it carries, in bytes of its JSON. */
  maxBytes: number;
}

/** One letter, as its recipient reads it. */
export interface Letter {
  /** The backend's id for it, which `ack` takes. */
  id: string;
  /** Who sent it, as the backend vouches: never read from the body. */
  from: string;
  /** When it was sent, ISO-8601 UTC. */
  at: string;
  /** What it is, in the reader's own words: `'message.line'`, `'message.react'`… */
  kind: string;
  /** What it says: plain JSON, as it was sent. */
  body: unknown;
}

export interface LetterboxPort {
  capabilities: LetterboxCapabilities;
  /**
   * Whether letters can be carried here now. Absent: always. A backend that can only tell by asking
   * the node it talks to (one node has the language that carries letters, another does not) answers
   * here, and nothing is sent or read while it says no.
   */
  available?(): Promise<boolean>;
  /** Send one letter to `to`. Resolves when the backend has taken it, not when it has arrived. */
  send(to: string, letter: { kind: string; body: unknown }): Promise<{ id: string }>;
  /** The letters waiting for this person, oldest first: everything not yet acknowledged. */
  list(): Promise<Letter[]>;
  /** Done with a letter: the backend may forget it. */
  ack(id: string): Promise<void>;
  /** Hear each letter as it arrives. Returns the way to stop. */
  subscribe(onLetter: (letter: Letter) => void): () => void;
}
