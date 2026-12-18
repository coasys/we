import { describe, expect, it, vi } from 'vitest';

import {
  HostingIndexClient,
  HostingIndexError,
  isEmailUnverifiedError,
  NO_HOSTING_INDEX,
  validateIndexUrl,
} from '../src/shared/hosting/indexClient';

/** The index these tests talk to. */
const INDEX = 'https://index.example';

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function client(...answers: Response[]) {
  const fetch = vi.fn(async (_u: string, _i?: RequestInit) => answers.shift()!);
  return { c: new HostingIndexClient({ baseUrl: INDEX, fetch }), fetch };
}
const s = { hostId: 'h1', authToken: 'tok' };
const call = (f: ReturnType<typeof client>['fetch'], n = 0) => ({
  url: f.mock.calls[n][0],
  init: f.mock.calls[n][1] as RequestInit,
});

describe('HostingIndexClient', () => {
  it('does not classify an invalid verification code by its operation prefix', async () => {
    const { c } = client(json(400, { error: 'Invalid verification code' }));
    const error = await c.verify(s, 'wrong').catch((error: unknown) => error);
    expect(error).toBeInstanceOf(HostingIndexError);
    expect(isEmailUnverifiedError(error)).toBe(false);
    expect((error as Error).message).toContain('Invalid verification code');
  });

  const at = (https: string, reach: 'public' | 'private' = 'public') => ({ https, reach });

  it("publishes only the endpoint's HTTPS origin, using authenticated multipart", async () => {
    const { c, fetch } = client(json(200, { url: 'https://host.example' }));
    await c.updateUrl(s, at('https://host.example'));
    const { url, init } = call(fetch);
    expect(url).toBe(`${INDEX}/hosts/h1`);
    expect(init.method).toBe('PUT');
    expect(init.headers).toEqual({ Accept: 'application/json', Authorization: 'Bearer tok' });
    expect(Array.from((init.body as FormData).entries())).toEqual([['url', 'https://host.example']]);
    expect(init.credentials).toBe('omit');
  });

  it('publishes public metadata without inventing directory rates or models', async () => {
    const { c, fetch } = client(json(200, {}));
    await c.updateUrl(s, at('https://host.example'), {
      name: ' My host ',
      description: ' Compute ',
      location: ' Germany ',
    });
    const body = call(fetch).init.body as FormData;
    expect(body.get('name')).toBe('My host');
    expect(body.get('description')).toBe('Compute');
    expect(body.get('location')).toBe('Germany');
    expect(body.has('rates')).toBe(false);
    expect(body.has('aiModels')).toBe(false);
  });
  it('refuses to publish an address the node reads as private', async () => {
    const { c, fetch } = client(json(200, {}));
    await expect(c.updateUrl(s, at('https://host.lan:12001', 'private'))).rejects.toThrow('private network');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects a blank profile name without publishing', async () => {
    const { c, fetch } = client();
    await expect(
      c.updateUrl(s, at('https://host.example'), { name: ' ', description: '', location: '' }),
    ).rejects.toThrow('public host name');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('starts without an index when the app names none, and says so only when it is used', async () => {
    const fetch = vi.fn();
    const none = new HostingIndexClient({ fetch });
    expect(none.baseUrl).toBe('');
    await expect(none.terms()).rejects.toThrow(NO_HOSTING_INDEX);
    await expect(none.updateUrl(s, at('https://host.example'))).rejects.toThrow(NO_HOSTING_INDEX);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('validates URLs', () => {
    expect(validateIndexUrl('https://example.com/')).toBe('https://example.com');
    expect(validateIndexUrl('https://example.com')).toBe('https://example.com');
    expect(() => validateIndexUrl('http://localhost:8080/')).toThrow();
    expect(() => validateIndexUrl('http://example.com')).toThrow();
    expect(() => validateIndexUrl('https://example.com/api')).toThrow();
    expect(() => validateIndexUrl('https://example.com/#x')).toThrow();
    expect(() => validateIndexUrl('https://u:p@example.com')).toThrow();
    expect(() => validateIndexUrl('https://example.com/?a=1')).toThrow();
  });

  it('terms: returns version/text and fails closed on empty', async () => {
    const { c, fetch } = client(json(200, { version: 'v1', text: 'T' }), json(200, { version: '', text: 'x' }));
    expect(await c.terms()).toEqual({ version: 'v1', text: 'T' });
    expect(call(fetch).url).toBe(`${INDEX}/terms`);
    await expect(c.terms()).rejects.toThrow('empty beta terms');
  });

  it('signup posts accepted terms version and returns session', async () => {
    const { c, fetch } = client(json(201, { hostId: 'h1', authToken: 'tok' }));
    const r = await c.signup('a@b.c', 'pw', { version: 'v1', text: 'T' });
    expect(r).toEqual({ index: INDEX, hostId: 'h1', authToken: 'tok', email: 'a@b.c' });
    const { url, init } = call(fetch);
    expect(url).toBe(`${INDEX}/hosts/register`);
    expect(JSON.parse(init.body as string)).toEqual({
      email: 'a@b.c',
      password: 'pw',
      acceptTerms: true,
      termsVersion: 'v1',
    });
    expect(init.credentials).toBe('omit');
  });

  it('signup 409 surfaces status', async () => {
    const { c } = client(json(409, { error: 'Email already registered' }));
    const e = await c.signup('a@b.c', 'pw', { version: 'v1', text: 'T' }).catch((x) => x);
    expect(e).toBeInstanceOf(HostingIndexError);
    expect(e.status).toBe(409);
    expect(e.message).toContain('Email already registered');
  });

  it('login rejects answers without token', async () => {
    const { c } = client(json(200, { hostId: 'h1' }));
    await expect(c.login('a', 'b')).rejects.toThrow('no authToken');
  });

  it('verify/resend/status send bearer', async () => {
    const { c, fetch } = client(json(200, {}), json(200, {}), json(200, { emailVerified: true }));
    await c.verify(s, ' 123 ');
    await c.resend(s);
    expect(await c.status(s)).toEqual({ emailVerified: true });
    expect(JSON.parse(call(fetch, 0).init.body as string)).toEqual({ token: '123' });
    expect(call(fetch, 1).url).toBe(`${INDEX}/hosts/resend-verification`);
    expect(call(fetch, 2).url).toBe(`${INDEX}/hosts/me`);
    for (const n of [0, 1, 2])
      expect((call(fetch, n).init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('requestProof requires roles.alliance.membrane_proof', async () => {
    const ok = { roles: { alliance: { membrane_proof: 'p' } } };
    const { c, fetch } = client(json(200, ok), json(200, { membrane_proofs: {} }));
    expect(await c.requestProof(s, 'uhCAk')).toEqual(ok);
    expect(call(fetch).url).toBe(`${INDEX}/hosts/h1/request-membrane-proof`);
    expect(JSON.parse(call(fetch).init.body as string)).toEqual({ agent_key: 'uhCAk' });
    await expect(c.requestProof(s, 'k')).rejects.toThrow('roles-shape');
  });

  it('delete accepts 204 and reports errors', async () => {
    const { c, fetch } = client(new Response(null, { status: 204 }), json(404, { error: 'Host not found' }));
    await c.delete(s);
    expect(call(fetch).init.method).toBe('DELETE');
    await expect(c.delete(s)).rejects.toThrow('Host not found');
  });

  it('HTML error pages are summarised, not echoed', async () => {
    const { c } = client(new Response('<html>bad gateway</html>', { status: 502 }));
    await expect(c.terms()).rejects.toThrow('HTML error page');
  });
  it('status fails closed: only a literal true is verified', async () => {
    for (const v of ['true', 1, null, undefined]) {
      const { c } = client(json(200, v === undefined ? {} : { emailVerified: v }));
      expect((await c.status(s)).emailVerified).toBe(false);
    }
    const { c } = client(json(200, { emailVerified: true, email: 'a@b.c' }));
    expect(await c.status(s)).toEqual({ emailVerified: true, email: 'a@b.c' });
    const bad = client(json(200, [true]));
    await expect(bad.c.status(s)).rejects.toThrow('without an account status');
    const empty = client(new Response('', { status: 200 }));
    await expect(empty.c.status(s)).rejects.toThrow('without an account status');
  });
  it('recognises the unverified-email proof refusal', async () => {
    const { c } = client(json(400, { error: 'Email must be verified' }));
    const e = await c.requestProof(s, 'k').catch((x: unknown) => x);
    expect(isEmailUnverifiedError(e)).toBe(true);
    expect(isEmailUnverifiedError(new HostingIndexError('Verification expired', 400, 'reverify_required'))).toBe(true);
    expect(isEmailUnverifiedError(new HostingIndexError('bad key', 400))).toBe(false);
    expect(isEmailUnverifiedError(new Error('Email must be verified'))).toBe(false);
  });
});
