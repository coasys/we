/**
 * Who a device key speaks for, as AD4M's identity module answers it — the `PersonPort` over
 * `identity.resolve`, and `identity.log` for the bot mark of a key the document no longer lists.
 *
 * Every link the executor stores is signed by a device: its `author` is the device's `did:key`. A
 * person who speaks from two computers is two keys listed in one key log, and that log's `did:scid`
 * is the person. Resolving a device `did:key` answers the person's DID document, whose `id` is that
 * `did:scid`; a key no log lists is its own person, as it was before key logs.
 *
 * ## Revocation is not judged here
 *
 * The port answers which person a key belongs to, and takes no moment. Revocation is the executor's
 * per-link judgement, from the trusted log and its receipt and order evidence: the log position a
 * link names, when the executor first received it, and a revoke's `since` (ad4m #1597). A model
 * query counts only links that judgement accepts, and references it cannot confirm carry an
 * `AuthorVerdict` instead. WE holds none of that evidence, so it cannot judge
 * revocation itself. The answer is the person the log lists the key under, and a revoked key still
 * answers that person.
 *
 * ## The bot mark
 *
 * The mark is set by the log event that adds the key and never changes. The person's document repeats
 * it (`coasys:bot`) only for the keys it lists, and it leaves out a key once that key is unlinked,
 * revoked or replaced, though the `did:key` still resolves to the person. So a key the document does
 * not list is looked up in the log itself: its silence in the document says nothing about the mark.
 *
 * ## Caching
 *
 * The person a log lists a key under never changes (`resolver.rs`: "the person stays for good"), so
 * an answer is kept for the session, and so is a bot mark read from the document or the log. A key
 * nothing lists is asked again after {@link MISS_TTL_MS}: it may be a device linked a moment ago, or
 * the store may have been unreachable. A mark that could not be read is not kept as "no": `isBot`
 * rejects, and reads the log again after the same time.
 */
import type { PersonPort } from '@we/backend-shared';

import { recordMissingMethod } from './missingMethods';

/** The slice of the SDK client this port uses, so a test can stand one in. */
export interface PersonClientLike {
  identity: {
    resolve(didUrl: string, options?: { fresh?: boolean }): Promise<unknown>;
    log(did: string): Promise<unknown>;
  };
}

/** How long a key no log listed is taken to be its own person before asking again. */
export const MISS_TTL_MS = 60_000;

/** The person a resolution names: the document's `id` when it is a `did:scid`, else nobody. */
function personIn(result: unknown): string | null {
  const id = (result as { didDocument?: { id?: unknown } | null } | null)?.didDocument?.id;
  return typeof id === 'string' && id.startsWith('did:scid:') ? id : null;
}

/**
 * The bot mark a resolution of a `did:key` carries: the person's document lists the key (the
 * resolution's `coasys:keyId`), with `coasys:bot` or without. `null` when the document does not list
 * it, which is no answer.
 */
function botInDocument(result: unknown): boolean | null {
  const { didDocument, didResolutionMetadata } = (result ?? {}) as {
    didDocument?: { verificationMethod?: { id?: unknown; 'coasys:bot'?: unknown }[] } | null;
    didResolutionMetadata?: { 'coasys:keyId'?: unknown } | null;
  };
  const keyId = didResolutionMetadata?.['coasys:keyId'];
  if (typeof keyId !== 'string' || !Array.isArray(didDocument?.verificationMethod)) return null;
  const listed = didDocument.verificationMethod.find(
    (method) => typeof method.id === 'string' && method.id.endsWith(`#${keyId}`),
  );
  return listed ? Boolean(listed['coasys:bot']) : null;
}

/**
 * The bot mark the key log gives the key of `did`: `kind: "bot"` on the `incept` or `add` that listed
 * it. `null` when the log read does not list the key.
 */
function botInLog(log: unknown, did: string): boolean | null {
  const events = (log as { events?: unknown } | null)?.events;
  if (!Array.isArray(events)) return null;
  const sign = did.slice('did:key:'.length);
  for (const event of events as ({ add?: unknown } | null)[]) {
    const added = Array.isArray(event?.add) ? (event.add as ({ sign?: unknown; kind?: unknown } | null)[]) : [];
    const key = added.find((one) => one?.sign === sign);
    if (key) return key.kind === 'bot';
  }
  return null;
}

export function createAd4mPersonPort(backendClient: unknown, now: () => number = Date.now): PersonPort {
  const client = backendClient as PersonClientLike;
  const found = new Map<string, string>();
  /** Whether each key is a bot's, for the keys something authoritative has said so of. */
  const marks = new Map<string, boolean>();
  /** When the log last failed to give a key's mark. */
  const unmarked = new Map<string, number>();
  const marking = new Map<string, Promise<boolean>>();
  const missed = new Map<string, number>();
  /** The keys whose last lookup failed, as against being answered with no person. */
  const failed = new Set<string>();
  const inflight = new Map<string, Promise<string>>();
  let unsupported = false;

  async function ask(did: string): Promise<string> {
    if (unsupported) return did;
    try {
      const result = await client.identity.resolve(did);
      failed.delete(did);
      const person = personIn(result);
      if (person) {
        found.set(did, person);
        const mark = botInDocument(result);
        if (mark !== null) marks.set(did, mark);
        missed.delete(did);
        return person;
      }
    } catch (error) {
      // An executor that predates `identity.resolve`: every key is its own person, and the refusal
      // is recorded once rather than asked again for every author on screen.
      if (recordMissingMethod(error)) unsupported = true;
      else {
        failed.add(did);
        console.warn(`ad4m: could not resolve who ${did} speaks for`, error);
      }
    }
    missed.set(did, now());
    return did;
  }

  const noMark = (did: string) => new Error(`ad4m: whether ${did} is a bot's could not be looked up`);

  /** The mark of a listed key its person's document leaves out, from the log. */
  async function readMark(did: string, person: string): Promise<boolean> {
    try {
      const mark = botInLog(await client.identity.log(person), did);
      if (mark !== null) {
        marks.set(did, mark);
        unmarked.delete(did);
        return mark;
      }
      console.warn(`ad4m: the key log of ${person} does not list ${did}`);
    } catch (error) {
      recordMissingMethod(error);
      console.warn(`ad4m: could not read the key log of ${person}`, error);
    }
    unmarked.set(did, now());
    throw noMark(did);
  }

  return {
    async personOf(did: string): Promise<string | null> {
      if (!did) return null;
      // A person is their own person, and anything that is not a device key has no log to look in.
      if (!did.startsWith('did:key:')) return did;
      const known = found.get(did);
      if (known) return known;
      const missedAt = missed.get(did);
      if (missedAt !== undefined && now() - missedAt < MISS_TTL_MS) return did;
      const pending = inflight.get(did);
      if (pending) return pending;
      const answer = ask(did).finally(() => inflight.delete(did));
      inflight.set(did, answer);
      return answer;
    },
    async isBot(did: string): Promise<boolean> {
      await this.personOf(did);
      // A failed lookup is no answer: a bot must not be taken for somebody's own device meanwhile.
      if (failed.has(did)) throw new Error(`ad4m: who ${did} speaks for could not be looked up`);
      const person = found.get(did);
      // No log lists it, so there is no mark anywhere.
      if (!person) return false;
      const mark = marks.get(did);
      if (mark !== undefined) return mark;
      const failedAt = unmarked.get(did);
      if (failedAt !== undefined && now() - failedAt < MISS_TTL_MS) throw noMark(did);
      let pending = marking.get(did);
      if (!pending) marking.set(did, (pending = readMark(did, person).finally(() => marking.delete(did))));
      return pending;
    },
  };
}
