/**
 * Letterboxes in memory: one shared network, any number of people on it.
 *
 * Several in-memory backends built over the same network reach each other, which is how two people's
 * messages are tested in one process. A backend built without one gets a network of its own, where
 * only letters a test or a preview hands in with {@link InMemoryLetterNetwork.deliver} arrive.
 */
import type { Letter, LetterboxPort } from '@we/backend-shared';

export interface InMemoryLetterNetwork {
  /** The letterbox of whoever `self()` names when each call is made. */
  port(self: () => string | undefined): LetterboxPort;
  /** Hand a letter in as `from` sent it: for a seeded peer, who has no backend of their own. */
  deliver(from: string, to: string, letter: { kind: string; body: unknown; at?: string }): Letter;
}

/** The largest letter carried, in bytes of its JSON: as small as a real letterbox's is likely to be. */
const MAX_BYTES = 64 * 1024;

export function createInMemoryLetterNetwork(): InMemoryLetterNetwork {
  const held = new Map<string, Letter[]>();
  const listeners = new Map<string, Set<(letter: Letter) => void>>();
  let next = 0;

  function deliver(from: string, to: string, letter: { kind: string; body: unknown; at?: string }): Letter {
    // Copied through JSON, as a real one would carry it: nothing the sender holds is shared.
    const arrived: Letter = {
      id: `letter-${++next}`,
      from,
      at: letter.at ?? new Date().toISOString(),
      kind: letter.kind,
      body: JSON.parse(JSON.stringify(letter.body ?? null)) as unknown,
    };
    held.set(to, [...(held.get(to) ?? []), arrived]);
    for (const listener of listeners.get(to) ?? []) listener(arrived);
    return arrived;
  }

  function port(self: () => string | undefined): LetterboxPort {
    const me = () => {
      const did = self();
      if (!did) throw new Error('No one is signed in to read or send letters');
      return did;
    };
    /** The work as a promise, so a refusal is a rejection rather than a throw at the call. */
    const settle = <T>(work: () => T): Promise<T> => new Promise((resolve) => resolve(work()));
    return {
      capabilities: { storeAndForward: { maxAgeDays: 30 }, sealed: true, maxBytes: MAX_BYTES },
      send: (to, letter) =>
        settle(() => {
          const size = JSON.stringify(letter.body ?? null).length;
          if (size > MAX_BYTES)
            throw new Error(`A letter of ${size} bytes is over the ${MAX_BYTES / 1024} KiB a letter can be`);
          return { id: deliver(me(), to, letter).id };
        }),
      list: () => settle(() => [...(held.get(me()) ?? [])]),
      ack: (id) =>
        settle(() => {
          const did = me();
          held.set(
            did,
            (held.get(did) ?? []).filter((letter) => letter.id !== id),
          );
        }),
      subscribe: (onLetter) => {
        const did = me();
        const set = listeners.get(did) ?? new Set();
        listeners.set(did, set);
        set.add(onLetter);
        return () => void set.delete(onLetter);
      },
    };
  }

  return { port, deliver };
}
