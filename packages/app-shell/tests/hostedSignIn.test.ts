/** Signing in to a host by address: the steps, the plain-word problems, resume and sign out; and the session store. */
import { describe, expect, it, vi } from 'vitest';

import { createHostedSignIn, type HostedPort, hostWords } from '../src/shared/connect/hostedSignIn';
import { createSessionStore, SESSION_KEY } from '../src/shared/connect/sessionStore';

function memory() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

function setup(port: Partial<HostedPort> = {}) {
  const storage = memory();
  const store = createSessionStore(storage);
  const full: HostedPort = {
    check: async () => ({ emailSignIn: true }),
    login: async () => 'token-1',
    create: async () => {},
    logout: async () => {},
    ...port,
  };
  return { storage, store, flow: createHostedSignIn(full, store) };
}

describe('hostedSignIn', () => {
  it('goes address, email, password and keeps the session', async () => {
    const { flow, store } = setup();
    await flow.start('host.example');
    expect(flow.view().step).toBe('email');
    flow.submitEmail('me@test.com');
    expect(flow.view().step).toBe('password');
    const session = await flow.signIn('secret-pass');
    expect(session).toEqual({ address: 'https://host.example', token: 'token-1', email: 'me@test.com' });
    expect(flow.view().step).toBe('signed-in');
    expect(store.read().session?.token).toBe('token-1');
    expect(store.read().hosts).toEqual(['https://host.example']);
  });

  it('says the password is wrong and stays on the password step', async () => {
    const { flow } = setup({ login: async () => Promise.reject(Object.assign(new Error('x'), { status: 401 })) });
    await flow.start('host.example');
    flow.submitEmail('me@test.com');
    expect(await flow.signIn('nope-nope')).toBeNull();
    expect(flow.view()).toMatchObject({ step: 'password', problem: 'wrong-password' });
  });

  it("gives the host's own words for a refusal, without the transport's prefix", async () => {
    const locked = 'RPC error 500: Executor is locked: its admin has not unlocked the agent yet.';
    const { flow } = setup({ login: async () => Promise.reject(new Error(locked)) });
    await flow.start('host.example');
    flow.submitEmail('me@test.com');
    expect(await flow.signIn('secret-pass')).toBeNull();
    expect(flow.view()).toMatchObject({
      step: 'password',
      problem: 'refused',
      detail: 'Executor is locked: its admin has not unlocked the agent yet.',
    });
    expect(hostWords(new Error('plain'))).toBe('plain');
  });

  it('says a host that does not answer cannot be reached', async () => {
    const { flow } = setup({ check: async () => Promise.reject(new TypeError('Failed to fetch')) });
    await flow.start('host.example');
    expect(flow.view()).toMatchObject({ step: 'address', problem: 'unreachable' });
  });

  it('refuses an address with no TLS before asking the network', async () => {
    const check = vi.fn();
    const { flow } = setup({ check });
    await flow.start('http://host.example');
    expect(flow.view()).toMatchObject({ step: 'address', problem: 'no-tls' });
    expect(check).not.toHaveBeenCalled();
  });

  it('says a host without email sign-in cannot take it', async () => {
    const { flow } = setup({ check: async () => ({ emailSignIn: false }) });
    await flow.start('host.example');
    expect(flow.view().problem).toBe('no-email-sign-in');
  });

  it('creates an account, then signs in to it', async () => {
    const calls: string[] = [];
    const { flow } = setup({
      create: async () => void calls.push('create'),
      login: async () => (calls.push('login'), 't'),
    });
    await flow.start('host.example');
    flow.submitEmail('new@test.com', true);
    expect(flow.view().step).toBe('create');
    expect(await flow.createAccount('short')).toBeNull();
    expect(flow.view().problem).toBe('short-password');
    expect(await flow.createAccount('long-enough')).not.toBeNull();
    expect(calls).toEqual(['create', 'login']);
  });

  it('resumes a stored session the host takes, and ends one it turns down', async () => {
    const { flow, store } = setup({ accepts: async (_a, token) => token === 'good' });
    store.save({ address: 'https://host.example', token: 'good', email: 'me@test.com' });
    expect((await flow.resume())?.token).toBe('good');
    store.save({ address: 'https://host.example', token: 'stale', email: 'me@test.com' });
    expect(await flow.resume()).toBeNull();
    expect(store.read().session).toBeNull();
    expect(store.read().hosts).toEqual(['https://host.example']);
  });

  it('keeps the session when the host does not answer while resuming', async () => {
    const { flow, store } = setup({ accepts: async () => Promise.reject(new TypeError('Failed to fetch')) });
    store.save({ address: 'https://host.example', token: 't', email: 'me@test.com' });
    await expect(flow.resume()).rejects.toThrow(/Can't reach/);
    expect(store.read().session?.token).toBe('t');
  });

  it('signs out here even when the host cannot be told', async () => {
    const logout = vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')));
    const { flow, store } = setup({ logout });
    store.save({ address: 'https://host.example', token: 't', email: 'me@test.com' });
    await flow.signOut();
    expect(logout).toHaveBeenCalledWith('https://host.example', 't');
    expect(store.read().session).toBeNull();
    expect(flow.view().step).toBe('address');
  });
});

describe('sessionStore', () => {
  it('keeps everything under one key', () => {
    const { storage, store } = setup();
    store.save({ address: 'https://a.example', token: 't', email: 'e@x.co' });
    store.remember('https://b.example');
    expect([...storage.map.keys()]).toEqual([SESSION_KEY]);
    expect(store.read().hosts).toEqual(['https://b.example', 'https://a.example']);
  });
  it('reads corrupt or foreign storage as empty', () => {
    const { storage, store } = setup();
    storage.map.set(SESSION_KEY, '{nope');
    expect(store.read()).toEqual({ session: null, hosts: [] });
    storage.map.set(SESSION_KEY, JSON.stringify({ v: 9 }));
    expect(store.read()).toEqual({ session: null, hosts: [] });
  });
  it('does not list a guest host as used, and forgets a host with its session', () => {
    const { store } = setup();
    store.save({ address: 'https://g.example', token: 't', email: 'g@x.co', guest: true });
    expect(store.read().hosts).toEqual([]);
    store.save({ address: 'https://a.example', token: 't', email: 'e@x.co' });
    store.forget('https://a.example');
    expect(store.read()).toMatchObject({ session: null, hosts: [] });
  });
});
