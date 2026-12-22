/**
 * The browser's host and the choice between it and the phone's.
 */
import type { BackendConnector } from '@we/app-shell/shared';
import { createHostSessions, type HostedPort, type PlatformStorage } from '@we/app-shell/shared';
import { describe, expect, it, vi } from 'vitest';

import { chooseHost } from './chooseBaseHost';
import type { DeviceKeyPlugin } from './deviceKey';
import { HostedUnreachable, SessionEnded } from './hostedConnector';
import { CONNECT_CONNECTION, ConnectStopped, hostConnectionId, webBaseHost } from './webBaseHost';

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
    // A cancelled sign-in is a refusal with a reason, even while the browser is offline.
    expect(
      make({ online: () => false }).host.isUnreachable?.(new ConnectStopped(new Error('Sign-in was cancelled'))),
    ).toBe(false);
  });

  it('sends a session the host turned down back to the choice', () => {
    const { host } = make();
    expect(host.isRefused?.(new SessionEnded('https://h.example'))).toBe(true);
    // A sign-in through this browser's key that the person cancelled or that could not finish.
    expect(host.isRefused?.(new ConnectStopped(new Error('Sign-in was cancelled')))).toBe(true);
    expect(host.isRefused?.(new Error('x'))).toBe(false);
  });
});

describe('the browser host with Connect', () => {
  const connect = { initialize: async () => ({}) } as unknown as BackendConnector;
  const withConnect = () =>
    webBaseHost({
      store: createHostSessions(memory()),
      port,
      connector,
      connect,
      directory: { fetch: vi.fn() as unknown as typeof fetch, timers: { setTimeout, clearTimeout } },
    });

  it('offers this browser, signed in with its own key, first among the connections', async () => {
    const host = withConnect();
    await host.hosted!.addByAddress('host.example');
    const rows = await host.connections();
    expect(rows[0]).toEqual(CONNECT_CONNECTION);
    expect(CONNECT_CONNECTION.kind).toBe('connect');
    expect(rows).toHaveLength(2);
  });

  it('needs no email sign-in for it, and hands off Connect’s connector', async () => {
    const host = withConnect();
    expect(host.hosted!.needsSignIn!(CONNECT_CONNECTION)).toBe(false);
    expect(await host.connector(CONNECT_CONNECTION)).toBe(connect);
  });

  it('offers nothing of the kind where Connect is not set up', async () => {
    const { host } = make();
    expect(await host.connections()).toEqual([]);
  });
});

describe('chooseHost', () => {
  it("is the phone's where the device key plugin answers", async () => {
    expect((await chooseHost({ plugin: {} as DeviceKeyPlugin })).kind).toBe('phone');
  });
});
