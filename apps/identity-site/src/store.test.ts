import { describe, expect, it, vi } from 'vitest';

import { StoreClient, VOUCH_FIELD } from './store.ts';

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
