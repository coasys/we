import { describe, expect, it, vi } from 'vitest';

import { VouchClient, VouchError, vouchMessage } from './vouch.ts';

const reply = (status: number, body: unknown) => async () =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const failure = async (client: VouchClient) => {
  try {
    await client.verify('a@b.test', 'did:scid:coasys:1:x', '123456');
  } catch (e) {
    return (e as VouchError).failure;
  }
  return undefined;
};

describe('the email check', () => {
  it('asks for a code with the address and the DID, on the site’s own host', async () => {
    const http = vi.fn((_url: string, _init?: RequestInit) => reply(202, {})());
    await new VouchClient('/api/vouch', http as typeof fetch).start('a@b.test', 'did:scid:coasys:1:x');
    expect(http).toHaveBeenCalledWith(
      '/api/vouch/email/start',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: 'a@b.test', did: 'did:scid:coasys:1:x' }),
      }),
    );
  });

  it('returns the token for a good code', async () => {
    const http = vi.fn((_url: string, _init?: RequestInit) => reply(200, { token: 'tok' })());
    const client = new VouchClient('/api/vouch', http as typeof fetch);
    expect(await client.verify('a@b.test', 'did:scid:coasys:1:x', '123456')).toBe('tok');
    expect(JSON.parse(http.mock.calls[0][1]!.body as string)).toEqual({
      email: 'a@b.test',
      did: 'did:scid:coasys:1:x',
      code: '123456',
    });
  });

  it.each([
    [400, { error: 'code', triesLeft: 2 }, { kind: 'code', triesLeft: 2 }],
    [429, { error: 'tries' }, { kind: 'tries' }],
    [410, { error: 'expired' }, { kind: 'expired' }],
    [409, { error: 'already-vouched' }, { kind: 'already-vouched' }],
    [500, { error: 'boom' }, { kind: 'unavailable' }],
    [200, {}, { kind: 'unavailable' }],
  ])('names the answer %i as one failure', async (status, body, expected) => {
    expect(await failure(new VouchClient('/api/vouch', reply(status, body) as typeof fetch))).toEqual(expected);
  });

  it('reports an unreachable service and a start that is not 202 as unavailable', async () => {
    const down = new VouchClient('/api/vouch', (async () => {
      throw new TypeError('network');
    }) as typeof fetch);
    expect(await failure(down)).toEqual({ kind: 'unavailable' });
    await expect(
      new VouchClient('/api/vouch', reply(500, {}) as typeof fetch).start('a@b.test', 'd'),
    ).rejects.toBeInstanceOf(VouchError);
  });

  it.each([
    [400, { error: 'captcha-required' }, { kind: 'captcha-required' }],
    [403, { error: 'captcha-invalid' }, { kind: 'captcha-invalid' }],
    [503, { error: 'captcha-unavailable' }, { kind: 'captcha-unavailable' }],
    [503, { error: 'vouch-unavailable' }, { kind: 'unavailable' }],
    [400, { error: { code: 'VALIDATION' } }, { kind: 'unavailable' }],
  ])('names why no code was sent: %i %o', async (status, body, expected) => {
    const http = vi.fn((_url: string, _init?: RequestInit) => reply(status, body)());
    const captcha = { token: 't', nonce: 'n' };
    const refused = await new VouchClient('/api/vouch', http as typeof fetch)
      .start('a@b.test', 'd', captcha)
      .catch((e) => e);
    expect((refused as VouchError).failure).toEqual(expected);
    expect(JSON.parse(http.mock.calls[0][1]!.body as string)).toMatchObject({ captcha });
  });

  it('says how long to wait after too many requests', async () => {
    const http = async () => new Response('{}', { status: 429, headers: { 'retry-after': '17' } });
    const refused = await new VouchClient('/api/vouch', http as typeof fetch).start('a@b.test', 'd').catch((e) => e);
    expect(vouchMessage((refused as VouchError).failure)).toBe('Too many tries. Wait 17 seconds.');
  });

  it('tells the person what to do for each failure', () => {
    expect(vouchMessage({ kind: 'code', triesLeft: 1 })).toContain('1 try left');
    expect(vouchMessage({ kind: 'code', triesLeft: 3 })).toContain('3 tries left');
    expect(vouchMessage({ kind: 'tries' })).toContain('new code');
    expect(vouchMessage({ kind: 'expired' })).toContain('new code');
    expect(vouchMessage({ kind: 'already-vouched' })).toContain('another ID');
  });
});
