import { newR } from '@coasys/identity-wasm';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeKey, sign } from './browserKey.ts';
import {
  appendBody,
  appendPath,
  type InboxReader,
  offersPath,
  REQUEST_HEADER,
  StoreClient,
  VOUCH_FIELD,
} from './store.ts';

const store = (answer: Response) => {
  const http = vi.fn(async (_url: string, _init?: RequestInit) => answer);
  return { http, client: new StoreClient('https://store.test', 'did:key:z', http as typeof fetch) };
};

describe('a store that takes a call and never answers', () => {
  /** Ends only when the call's own signal says so. */
  const asked = vi.fn();
  const silent = ((_url: string, init?: RequestInit) =>
    new Promise((_, reject) => {
      asked();
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason as Error));
    })) as typeof fetch;
  let reader: InboxReader;

  // Real work of the core, before the timers are fake.
  beforeAll(async () => {
    const key = await makeKey();
    reader = { signMultikey: key.signMultikey, r: newR(), sign: (bytes) => sign(key, bytes) };
  });
  beforeEach(() => {
    vi.useFakeTimers();
    // The browser's own timer is not a fake one.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const end = new AbortController();
      setTimeout(() => end.abort(new DOMException('The operation timed out.', 'TimeoutError')), ms);
      return end.signal;
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    asked.mockReset();
  });

  it.each<[string, number, (store: StoreClient) => Promise<unknown>]>([
    ['the log', 15, (s) => s.events('abc')],
    ['the owner of a key', 15, (s) => s.keyOwner('z1')],
    ['an append', 30, (s) => s.appendEvents('abc', [{}])],
    ['the offers', 15, (s) => s.offers('abc', 'h')],
    ['the offers, held for 20 s', 35, (s) => s.offers('abc', 'h', 20)],
    ['a new offer', 30, (s) => s.openOffer('abc', {})],
    ['the end of an offer', 30, (s) => s.cancelOffer('abc', 'o', 'h')],
    ['a message', 30, (s) => s.putMessage('/v1/inbox/x', '{}', 'h')],
    ['the record', 15, (s) => s.getRecord('/v1/private/abc', 'h')],
    ['a write of the record', 15, (s) => s.putRecord('/v1/private/abc', '{}', 'h')],
    ['the inbox, held for 20 s', 35, (s) => s.readInbox(reader, 20)],
    ['a claim', 30, (s) => s.claim('abc', 'o', {})],
    ['the state of an offer, held for 20 s', 35, (s) => s.offerState('abc', 'o', 'z1', 20)],
  ])('ends %s after %i seconds, in words', async (_, seconds, call) => {
    let said: unknown;
    void call(new StoreClient('https://store.test', 'did:key:z', silent)).catch(
      (failure: Error) => (said = failure.message),
    );
    // WebCrypto answers in real time.
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(seconds * 1000 - 100);
    expect(said).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect(said).toBe('The identity store did not answer in time.');
  });
});

describe('appending events', () => {
  it('sends event #0 with the vouching token', async () => {
    const { http, client } = store(new Response('{}', { status: 201 }));
    await client.appendEvents('abc/def', [{ seq: 0 }], 'tok');
    expect(http.mock.calls[0][0]).toBe('https://store.test/v1/logs/abc%2Fdef/events');
    expect(http.mock.calls[0][1]?.method).toBe('POST');
    expect(JSON.parse(http.mock.calls[0][1]?.body as string)).toEqual({ events: [{ seq: 0 }], [VOUCH_FIELD]: 'tok' });
  });

  it('sends later events with no token', async () => {
    const { http, client } = store(new Response('{}', { status: 200 }));
    await client.appendEvents('abc', [{ seq: 1 }]);
    expect(JSON.parse(http.mock.calls[0][1]?.body as string)).toEqual({ events: [{ seq: 1 }] });
  });

  it('names the store’s refusal', async () => {
    const { client } = store(new Response(JSON.stringify({ error: 'vouch' }), { status: 403 }));
    await expect(client.appendEvents('abc', [{}], 'tok')).rejects.toThrow('403 vouch');
  });
});

describe('a signed append', () => {
  it('carries the master key’s request header, over exactly the body the signature covers', async () => {
    const { http, client } = store(new Response('{}', { status: 200 }));
    await client.appendEvents('abc', [{ add: 1 }], undefined, 'hdr-1');
    const [url, init] = http.mock.calls[0];
    expect(url).toBe(`https://store.test${appendPath('abc')}`);
    expect((init?.headers as Record<string, string>)[REQUEST_HEADER]).toBe('hdr-1');
    expect(init?.body).toBe(appendBody([{ add: 1 }]));
  });

  it('sends no request header for event #0', async () => {
    const { http, client } = store(new Response('{}', { status: 201 }));
    await client.appendEvents('abc', [{}], 'tok');
    expect(Object.keys(http.mock.calls[0][1]?.headers as object)).toEqual(['content-type']);
  });
});

describe('reading the log', () => {
  it('reads every page and revalidates the head', async () => {
    const page = (n: number, count: number) =>
      new Response(JSON.stringify({ events: Array.from({ length: count }, (_, i) => ({ n: n + i })) }));
    const pages = [page(0, 256), page(256, 3)];
    const http = vi.fn(async (_url: string, _init?: RequestInit) => pages.shift()!);
    const events = await new StoreClient('https://store.test', 'did:key:z', http as typeof fetch).events('abc');
    expect(events).toHaveLength(259);
    expect(http.mock.calls.map(([url]) => url)).toEqual([
      'https://store.test/v1/logs/abc?from=0',
      'https://store.test/v1/logs/abc?from=256',
    ]);
    expect(http.mock.calls[0][1]?.cache).toBe('no-store');
  });

  it('answers undefined for a log the store does not have', async () => {
    const { client } = store(new Response('{}', { status: 404 }));
    expect(await client.events('abc')).toBeUndefined();
  });
});

describe('offers', () => {
  it('puts a signed offer without a header, and lists them with the master key’s header', async () => {
    const open = store(new Response('{}', { status: 201 }));
    await open.client.openOffer('abc', { offer: { offerId: 'o1' } });
    expect(open.http.mock.calls[0][0]).toBe(`https://store.test${offersPath('abc')}`);
    expect(open.http.mock.calls[0][1]?.method).toBe('POST');
    expect(JSON.parse(open.http.mock.calls[0][1]?.body as string)).toEqual({ offer: { offerId: 'o1' } });
    expect(open.http.mock.calls[0][1]?.headers).toEqual({ 'content-type': 'application/json' });

    const listed = store(new Response('[]'));
    expect(await listed.client.offers('abc', 'hdr', 8)).toEqual([]);
    expect(listed.http.mock.calls[0][0]).toBe(`https://store.test${offersPath('abc')}?wait=8`);
    expect(listed.http.mock.calls[0][1]?.headers).toEqual({ [REQUEST_HEADER]: 'hdr' });
  });

  it('names a refusal', async () => {
    const { client } = store(new Response('{}', { status: 401 }));
    await expect(client.offers('abc', 'h')).rejects.toThrow('401');
    await expect(client.openOffer('abc', {})).rejects.toThrow('401');
  });
});
