import { describe, expect, it, vi } from 'vitest';

import { appendBody, appendPath, offersPath, REQUEST_HEADER, StoreClient, VOUCH_FIELD } from './store.ts';

const store = (answer: Response) => {
  const http = vi.fn(async (_url: string, _init?: RequestInit) => answer);
  return { http, client: new StoreClient('https://store.test', 'did:key:z', http as typeof fetch) };
};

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
