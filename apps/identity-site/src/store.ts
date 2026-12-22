import { KelChain, type KelHandle } from '@coasys/identity-wasm';

import { ready } from './wasm';

/** The field of the append request that carries the vouching token with event #0. */
export const VOUCH_FIELD = 'vouch';

/** The most events a log page carries; a shorter page is the last. */
const LOG_PAGE_EVENTS = 256;

/** One path segment, encoded: a value with `/` or `?` in it stays one segment and cannot change the route. */
const seg = encodeURIComponent;

async function json<T>(response: Response): Promise<T | undefined> {
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`store answered ${response.status}`);
  return (await response.json()) as T;
}

/**
 * The identity store's HTTP routes this site uses: reading a key log and appending events to it.
 * `base` is one config value. The site holds no device key, so it makes no signed request for a
 * device: every event it appends is signed by the master key.
 */
export class StoreClient {
  constructor(
    readonly base: string,
    /** The store's head key, a `did:key`: deployment data, trusted for what the store signs. */
    readonly storeKey: string,
    private readonly http: typeof fetch = (...args) => fetch(...args),
  ) {}

  /**
   * The identity's key log, replayed from event 0. A log that does not replay throws. The store lets
   * a browser keep the head page for 10 s; every read here revalidates it, so a key the holder just
   * added or revoked counts at once.
   */
  async log(scid: string): Promise<KelHandle> {
    await ready();
    const events: unknown[] = [];
    for (;;) {
      const page = await json<{ events: unknown[] }>(
        await this.http(`${this.base}/v1/logs/${seg(scid)}?from=${events.length}`, { cache: 'no-cache' }),
      );
      if (!page) throw new Error('the store has no log for this identity');
      events.push(...page.events);
      if (page.events.length < LOG_PAGE_EVENTS) break;
    }
    return KelChain.fold(events);
  }

  /**
   * Appends signed events to a key log. A new log's event #0 goes with the one-use token of the email
   * check (`vouchToken`, from the vouching service); the store redeems it and admits the log. The events
   * are built and signed by `@coasys/identity-wasm`; this only carries them.
   */
  async appendEvents(scid: string, events: unknown[], vouchToken?: string): Promise<void> {
    const response = await this.http(`${this.base}/v1/logs/${seg(scid)}/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(vouchToken === undefined ? { events } : { events, [VOUCH_FIELD]: vouchToken }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: unknown };
      throw new Error(
        `the store refused the log (${response.status}${typeof body.error === 'string' ? ` ${body.error}` : ''})`,
      );
    }
  }
}
