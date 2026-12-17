/**
 * The browser's host and the choice between it and the phone's.
 */
import type { BackendConnector } from '@we/app-shell/shared';
import { createHostSessions, type HostedPort, type PlatformStorage } from '@we/app-shell/shared';
import { describe, expect, it, vi } from 'vitest';

import { chooseHost } from './chooseBaseHost';
import type { DeviceKeyPlugin, LinkedDeviceKey } from './deviceKey';
import { HostedUnreachable, SessionEnded } from './hostedConnector';
import { hostConnectionId, webBaseHost } from './webBaseHost';

const connector = { initialize: async () => ({}) } as unknown as BackendConnector;

function memory(): PlatformStorage {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const port: HostedPort = {
  check: async () => ({ emailSignIn: true }),
  login: async () => 'token',
  create: async () => {},
  logout: async () => {},
};

function make(options: { online?: () => boolean; fetch?: typeof fetch } = {}) {
  const store = createHostSessions(memory());
  const fetcher =
    options.fetch ?? (vi.fn(async () => new Response(JSON.stringify([]), { status: 200 })) as unknown as typeof fetch);
  const host = webBaseHost({
    store,
    port,
    connector,
    directory: { fetch: fetcher, timers: { setTimeout, clearTimeout } },
    index: 'https://index.test',
    online: options.online,
  });
  return { host, store, fetcher };
}

describe('the browser host', () => {
  it('keeps no identity and runs no executor, and has no hosts of its own at first', async () => {
    const { host } = make();
    expect(host.kind).toBe('browser');
    expect(host.identity).toBeUndefined();
    expect(host.executor).toBeUndefined();
    expect(await host.connections()).toEqual([]);
  });

  it('lists a host added by its address once, with the sign-in it needs', async () => {
    const { host } = make();
    const row = await host.hosted!.addByAddress('Host.Example');
    expect(row).toMatchObject({ id: hostConnectionId('https://host.example'), kind: 'hosted', label: 'host.example' });
    await host.hosted!.addByAddress('host.example');
    expect(await host.connections()).toHaveLength(1);
    expect(host.hosted!.needsSignIn!(row)).toBe(true);
  });

  it('turns down an address without TLS in words a person reads', async () => {
    const { host } = make();
    await expect(host.hosted!.addByAddress('http://host.example')).rejects.toThrow(
      'Use an address that starts with https://.',
    );
    await expect(host.hosted!.addByAddress('')).rejects.toThrow('Enter a host address.');
    expect(await host.connections()).toEqual([]);
  });

  it('takes a loopback address over plain http', async () => {
    const { host } = make();
    const row = await host.hosted!.addByAddress('http://127.0.0.1:12700');
    expect(row.address).toBe('http://127.0.0.1:12700');
  });

  it('counts a browser holding a session as signed in there, and none otherwise', async () => {
    const { host, store } = make();
    expect(host.signedInTo?.()).toBeNull();
    store.save({ address: 'https://host.example', token: 't', email: 'a@b.co' });
    expect(host.signedInTo?.()).toBe(hostConnectionId('https://host.example'));
    const [row] = await host.connections();
    expect(row?.detail).toBe('Signed in as a@b.co');
    expect(host.hosted!.needsSignIn!(row!)).toBe(false);
    store.clearSession();
    expect(host.signedInTo?.()).toBeNull();
  });

  it("does not count a guest link's session as a host the person chose", async () => {
    const { host, store } = make();
    store.save({ address: 'https://host.example', token: 't', email: 'g@flux.demo', guest: true });
    expect(host.signedInTo?.()).toBeNull();
    expect(await host.connections()).toEqual([]);
  });

  it('needs a sign-in for a host other than the one the session is on', async () => {
    const { host, store } = make();
    store.save({ address: 'https://one.example', token: 't', email: 'a@b.co' });
    const other = await host.hosted!.addByAddress('two.example');
    expect(host.hosted!.needsSignIn!(other)).toBe(true);
  });

  it('rechecks the selected host at initialization after another tab switches sessions', async () => {
    const { host, store } = make();
    const chosen = await host.hosted!.addByAddress('one.example');
    store.save({ address: 'https://one.example', token: 'one', email: 'a@b.co' });
    const selected = await host.connector(chosen);
    store.save({ address: 'https://two.example', token: 'two', email: 'a@b.co' });
    await expect(selected.initialize({} as Parameters<BackendConnector['initialize']>[0])).rejects.toBeInstanceOf(
      SessionEnded,
    );
  });

  it('reads the hosting index through the fetch it was given, and says offline when it does not answer', async () => {
    const answered = make();
    expect(await answered.host.hosted!.directory()).toEqual({ state: 'listed', hosts: [] });
    expect(answered.fetcher).toHaveBeenCalledWith('https://index.test/hosts', expect.anything());
    const silent = make({
      fetch: (async () => {
        throw new TypeError('Failed to fetch');
      }) as unknown as typeof fetch,
    });
    expect(await silent.host.hosted!.directory()).toEqual({ state: 'offline' });
  });

  it('tells a place it could not reach from one that refused', () => {
    const { host } = make({ online: () => true });
    expect(host.isUnreachable?.(new HostedUnreachable('https://h.example', new Error('x')))).toBe(true);
    expect(host.isUnreachable?.(new TypeError('Failed to fetch'))).toBe(true);
    expect(host.isUnreachable?.(new Error('The token was refused'))).toBe(false);
    expect(make({ online: () => false }).host.isUnreachable?.(new Error('x'))).toBe(true);
  });

  it('sends a session the host turned down back to the choice', () => {
    const { host } = make();
    expect(host.isRefused?.(new SessionEnded('https://h.example'))).toBe(true);
    expect(host.isRefused?.(new Error('x'))).toBe(false);
  });
});

describe('chooseHost', () => {
  const browserKey = (status: () => Promise<unknown>) =>
    ({ identityStatus: status, devices: async () => ({ devices: [] }) }) as unknown as LinkedDeviceKey;

  it("is the phone's where the phone's device key plugin answers", async () => {
    expect((await chooseHost({ plugin: { takeMaster: () => {} } as unknown as DeviceKeyPlugin })).kind).toBe('phone');
  });

  it('signs a linked browser in with its key, and offers no email sign-in', async () => {
    const host = await chooseHost({
      plugin: browserKey(async () => ({ did: 'did:scid:coasys:1:Qm', keyId: 'k', revoked: null })),
    });
    expect(host.kind).toBe('browser');
    expect(host.hosts).toBeDefined();
    expect(host.hosted?.signIn).toBeUndefined();
  });

  it('keeps the email sign-in, and the way to link, for a browser that is not linked', async () => {
    const host = await chooseHost({
      plugin: browserKey(() => Promise.reject(Object.assign(new Error('none'), { code: 'NoIdentity' }))),
    });
    expect(host.kind).toBe('browser');
    expect(host.hosts).toBeUndefined();
    expect(host.hosted?.signIn).toBeDefined();
    expect(host.identity).toBeDefined();
  });

  it('treats a browser whose link was removed as not linked', async () => {
    const host = await chooseHost({
      plugin: browserKey(async () => ({ did: 'did:scid:coasys:1:Qm', keyId: 'k', revoked: 3 })),
    });
    expect(host.hosted?.signIn).toBeDefined();
  });

  it('is the email browser where there is no device key at all', async () => {
    const host = await chooseHost({ plugin: null });
    expect(host.hosted?.signIn).toBeDefined();
    const state = await host.identity!.state();
    expect(state.did).toBeNull();
    expect(host.identity!.doors.link.step).toBeNull();
  });
});
