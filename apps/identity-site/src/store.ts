import { KelChain, type KelHandle, newR, preInboxAddress, preInboxBytes, preInboxHeader } from '@coasys/identity-wasm';

import { ready } from './wasm';

/** The field of the append request that carries the vouching token with event #0. */
export const VOUCH_FIELD = 'vouch';

/** The most events a log page carries; a shorter page is the last. */
const LOG_PAGE_EVENTS = 256;
/** How long a signed inbox call stays good. */
const INBOX_AUTH_SECONDS = 60;
/** How long a read may take: a page may wait for one with the 12 words in memory. */
const READ_TIMEOUT_MS = 15_000;
/** A record call holds the lock of every tab, so it ends. */
const RECORD_TIMEOUT_MS = 15_000;
/** Every other call. An append can wait for the email check's services, and one runs inside that lock too. */
const CALL_TIMEOUT_MS = 30_000;
/** A call that the store holds for `seconds` until something changes. */
const held = (seconds: number): AbortSignal => AbortSignal.timeout(seconds * 1000 + READ_TIMEOUT_MS);

/** One path segment, encoded: a value with `/` or `?` in it stays one segment and cannot change the route. */
const seg = encodeURIComponent;

/** The store took a call and refused it. `error` is its short reason, such as `vouch` or `forked`. */
export class StoreRefused extends Error {
  constructor(
    what: string,
    readonly status: number,
    readonly error = '',
  ) {
    super(`the store refused ${what} (${status}${error ? ` ${error}` : ''})`);
    this.name = 'StoreRefused';
  }
}

/** A page of a key log, as the store answered it: its events, when it took them, and its signed head. */
export interface LogPage {
  events: unknown[];
  appendedAt?: number[];
  head?: { seq: number };
}

async function json<T>(response: Response): Promise<T | undefined> {
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`store answered ${response.status}`);
  return (await response.json()) as T;
}

/**
 * The identity store's HTTP routes this site uses: reading a key log and appending events to it.
 * `base` is one config value. Every event it appends is signed by the master key. A browser that is
 * being linked reads its own inbox and claims its offer with its own key.
 */
export class StoreClient {
  private readonly http: typeof fetch;

  constructor(
    readonly base: string,
    /** The store's head key, a `did:key`: deployment data, trusted for what the store signs. */
    readonly storeKey: string,
    http: typeof fetch = (...args) => fetch(...args),
  ) {
    // No call waits for ever: a server that takes a request and never answers looks like a page that hangs.
    this.http = async (input, init) => {
      try {
        return await http(input, { signal: AbortSignal.timeout(CALL_TIMEOUT_MS), ...init });
      } catch (failure) {
        if ((failure as Error | undefined)?.name !== 'TimeoutError') throw failure;
        throw new Error('The identity store did not answer in time.', { cause: failure });
      }
    };
  }

  /**
   * The identity's key log as events, from event 0, or `undefined` when the store has none. The store
   * lets a browser keep the head page for 10 s; no read here takes a kept one, so a key the holder just
   * added or revoked counts at once.
   */
  async events(scid: string): Promise<unknown[] | undefined> {
    return (await this.pages(scid))?.flatMap((page) => page.events);
  }

  /** The key log with the unix second at which the store took each event (the store's word, not in the log). */
  async datedEvents(scid: string): Promise<{ events: unknown[]; appendedAt: number[]; pages: LogPage[] }> {
    const pages = await this.pages(scid);
    if (!pages) throw new Error('the store has no log for this identity');
    return {
      pages,
      events: pages.flatMap((page) => page.events),
      appendedAt: pages.flatMap((page) => page.appendedAt ?? []),
    };
  }

  /** The store's answers for the whole log, unchanged: a saved key log is made of these. */
  private async pages(scid: string): Promise<LogPage[] | undefined> {
    const pages: LogPage[] = [];
    for (let from = 0; ;) {
      const page = await json<LogPage>(
        await this.http(`${this.base}/v1/logs/${seg(scid)}?from=${from}`, {
          cache: 'no-store',
          signal: AbortSignal.timeout(READ_TIMEOUT_MS),
        }),
      );
      if (!page) return pages.length ? pages : undefined;
      pages.push(page);
      from += page.events.length;
      if (page.events.length < LOG_PAGE_EVENTS) return pages;
    }
  }

  /** The identity whose log has the key `multikey`, or `undefined`: the store's word, which the log then proves. */
  async keyOwner(multikey: string): Promise<{ did: string } | undefined> {
    return json<{ did: string }>(
      await this.http(`${this.base}/v1/keys/${seg(multikey)}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      }),
    );
  }

  /** The identity's key log, replayed from event 0. A log that does not replay throws. */
  async log(scid: string): Promise<KelHandle> {
    await ready();
    const events = await this.events(scid);
    if (!events) throw new Error('the store has no log for this identity');
    return KelChain.fold(events);
  }

  /**
   * Appends signed events to a key log. A new log's event #0 goes with the one-use token of the email
   * check (`vouchToken`, from the vouching service); the store redeems it and admits the log. Every
   * later append carries the master key's `X-Coasys-Request` header (`requestHeader`, made by
   * `signStoreRequest` over this exact body: `appendBody` builds it). The events are built and signed
   * by `@coasys/identity-wasm`; this only carries them.
   */
  async appendEvents(scid: string, events: unknown[], vouchToken?: string, requestHeader?: string): Promise<void> {
    const response = await this.http(`${this.base}/v1/logs/${seg(scid)}/events`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(requestHeader === undefined ? {} : { [REQUEST_HEADER]: requestHeader }),
      },
      body: appendBody(events, vouchToken),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: unknown };
      throw new StoreRefused('the log', response.status, typeof body.error === 'string' ? body.error : undefined);
    }
  }

  /** Lists the identity's offers (`open` and `claimed`) with their states, as the master key asks (`requestHeader`). */
  async offers(scid: string, requestHeader: string, waitSeconds = 0): Promise<StoreOffer[]> {
    const response = await this.http(`${this.base}${offersPath(scid)}${waitSeconds ? `?wait=${waitSeconds}` : ''}`, {
      headers: { [REQUEST_HEADER]: requestHeader },
      cache: 'no-store',
      signal: held(waitSeconds),
    });
    if (!response.ok) throw new Error(`the store refused the offer list (${response.status})`);
    return (await response.json()) as StoreOffer[];
  }

  /** Puts a signed offer (from `openNodeOffer` or `BrowserLink`) in the store. Its signature is the proof; no header goes with it. */
  async openOffer(scid: string, signedOffer: unknown): Promise<void> {
    const response = await this.http(`${this.base}${offersPath(scid)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(signedOffer),
    });
    if (!response.ok) throw new Error(`the store refused the offer (${response.status})`);
  }

  /** Deletes an open or claimed offer, as the master key asks. One that is over already is fine. */
  async cancelOffer(scid: string, offerId: string, requestHeader: string): Promise<void> {
    const response = await this.http(`${this.base}${offerPath(scid, offerId)}`, {
      method: 'DELETE',
      headers: { [REQUEST_HEADER]: requestHeader },
    });
    if (!response.ok && response.status !== 404) throw new Error(`the store refused to cancel (${response.status})`);
  }

  /** Puts a message that the core sealed in another device's inbox: these exact bytes. */
  async putMessage(path: string, body: string, requestHeader: string): Promise<void> {
    const response = await this.http(`${this.base}${path}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', [REQUEST_HEADER]: requestHeader },
      body,
    });
    if (!response.ok) throw new Error(`the store refused the message (${response.status})`);
  }

  /** The person's private record with the store's receipt, or `undefined` when there is none. */
  async getRecord(path: string, requestHeader: string): Promise<unknown> {
    return json<unknown>(
      await this.http(`${this.base}${path}`, {
        headers: { [REQUEST_HEADER]: requestHeader },
        cache: 'no-store',
        signal: AbortSignal.timeout(RECORD_TIMEOUT_MS),
      }),
    );
  }

  /** Puts a record write of `SiteRecord.write` in the store: these exact bytes. The caller judges the answer. */
  async putRecord(path: string, body: string, requestHeader: string): Promise<{ status: number; body: unknown }> {
    const response = await this.http(`${this.base}${path}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', [REQUEST_HEADER]: requestHeader },
      body,
      signal: AbortSignal.timeout(RECORD_TIMEOUT_MS),
    });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  }

  /** Waits up to `waitSeconds` for a message in the pre-join inbox of `reader`. */
  async readInbox(reader: InboxReader, waitSeconds: number): Promise<InboxMessage[]> {
    const response = await this.preInbox(reader, 'GET', '', waitSeconds);
    if (response.status === 403) {
      throw new Error('The identity store refused this browser. Check that the clock of this computer is right.');
    }
    return (await json<InboxMessage[]>(response)) ?? [];
  }

  /** Removes a message from the pre-join inbox of `reader`. */
  async ackInbox(reader: InboxReader, id: string): Promise<void> {
    await this.preInbox(reader, 'DELETE', `/${seg(id)}`);
  }

  private async preInbox(
    reader: InboxReader,
    method: 'GET' | 'DELETE',
    rest: string,
    wait?: number,
  ): Promise<Response> {
    await ready();
    const address = preInboxAddress(reader.signMultikey, reader.r);
    const path = `/v1/inbox/pre/${address}${rest}`;
    const auth = {
      address,
      sign: reader.signMultikey,
      store: this.storeKey,
      method,
      path,
      nonce: newR(),
      expires: Math.floor(Date.now() / 1000) + INBOX_AUTH_SECONDS,
    };
    const header = preInboxHeader(auth, await reader.sign(preInboxBytes(auth)));
    return this.http(`${this.base}${path}${wait === undefined ? '' : `?wait=${wait}`}`, {
      method,
      headers: { 'X-Coasys-Inbox': header },
      cache: 'no-store',
      signal: held(wait ?? 0),
    });
  }

  /** Posts a claim (from the WASM's `claim`). Answers the offer's state when the offer is over, else nothing. */
  async claim(scid: string, offerId: string, claim: unknown): Promise<string | undefined> {
    const response = await this.http(`${this.base}${offerPath(scid, offerId)}/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(claim),
    });
    if (response.ok) return undefined;
    if (response.status === 404) return 'gone';
    if (response.status === 410) {
      const body = (await response.json().catch(() => ({}))) as { state?: string };
      return body.state ?? 'gone';
    }
    throw new Error(`the store refused the claim (${response.status})`);
  }

  /** The state of an offer for the key that claimed it, held up to `waitSeconds` for a change. */
  async offerState(scid: string, offerId: string, key: string, waitSeconds: number): Promise<string | undefined> {
    const answer = await json<{ state: string }>(
      await this.http(`${this.base}${offerPath(scid, offerId)}/state?key=${seg(key)}&wait=${waitSeconds}`, {
        cache: 'no-store',
        signal: held(waitSeconds),
      }),
    );
    return answer?.state;
  }
}

/** Who reads a pre-join inbox: a browser that is being linked. `r` is its device string's nonce. */
export interface InboxReader {
  signMultikey: string;
  r: string;
  sign(bytes: Uint8Array): Promise<string>;
}

export interface InboxMessage {
  id: string;
  sealed: string;
}

/** The header that carries a request signed by the master key. */
export const REQUEST_HEADER = 'X-Coasys-Request';

/** The path of a log's append route: what a request signature covers, with the method and the body. */
export const appendPath = (scid: string): string => `/v1/logs/${seg(scid)}/events`;

/** The path of an identity's offers. */
export const offersPath = (scid: string): string => `/v1/offers/${seg(scid)}`;

/** The path of one offer. */
export const offerPath = (scid: string, offerId: string): string => `${offersPath(scid)}/${seg(offerId)}`;

/** The exact body of an append: the bytes a request signature covers are these. */
export const appendBody = (events: unknown[], vouchToken?: string): string =>
  JSON.stringify(vouchToken === undefined ? { events } : { events, [VOUCH_FIELD]: vouchToken });

/** One entry of the offer list: the signed offer and its state; a claimed one carries the claim view. */
export interface StoreOffer {
  offer: { offer: { offerId: string } } & Record<string, unknown>;
  state: { state: string; claim?: unknown } & Record<string, unknown>;
}
