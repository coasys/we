/**
 * The phone's host: its identity read from the device key plugin, the three doors it opens, and the
 * places it offers — the hosts the person added, and nothing else: never AD4M Connect.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { BackendConnector, BaseHostList } from '@we/app-shell/shared';
import { describe, expect, it, vi } from 'vitest';

import type { DeviceKeyPlugin, PhoneIdentityView } from './deviceKey';
import type { DeviceKeyConnectorDeps } from './deviceKeyConnector';
import { KeyLoginRefused, KeyLoginUnreachable } from './deviceKeyConnector';
import { addHostAddress, HOSTS_KEY, KEY_HOST_KEY, parseHostAddress, readHosts, removeHostAddress } from './keyHost';
import { hostEntry, keyHostConnection, phoneBaseHost, phoneIdentitySource } from './phoneBaseHost';
import type { PageNav } from './phoneCustody';

const DID = 'did:scid:coasys:1:QmTestIdentity';
const KEY_HOST = 'https://executor.example:12000';

const status = (over: Partial<PhoneIdentityView> = {}): PhoneIdentityView => ({
  did: DID,
  keyId: 'p1',
  fingerprint: 'AbCd 1234',
  revoked: null,
  masterIndex: null,
  protection: 'tee',
  store: 'https://store.example',
  head: 3,
  biometrics: true,
  ...over,
});

const refusal = (code: string) => Object.assign(new Error(code), { code });

function plugin(answer: PhoneIdentityView | Error = status()): DeviceKeyPlugin {
  return {
    identityStatus: vi.fn(async () => {
      if (answer instanceof Error) throw answer;
      return answer;
    }),
    devices: vi.fn(async () => ({ devices: [] })),
    requests: vi.fn(async () => ({ requests: [] })),
    masterWaiting: vi.fn(async () => ({ waiting: false, owed: false })),
    pendingIdentity: vi.fn(async () => ({ did: null })),
  } as unknown as DeviceKeyPlugin;
}

function nav(here = '/~/home'): PageNav & { went: string[] } {
  const went: string[] = [];
  return { went, here: () => here, assign: (url) => went.push(url) };
}

describe('the phone identity source', () => {
  it('reads an identity the phone has joined', async () => {
    const source = phoneIdentitySource(plugin(), nav(), () => false);
    const view = await source.state();
    expect(view.did).toBe(DID);
    expect(view.thisDevice).toEqual({ keyId: 'p1', kind: 'phone-app', form: 'phone' });
  });

  /*
    Lal's P2 on #438: a store it cannot read came back as `did: null`, which the base app takes for
    "no identity", so a linked phone was offered the first run. It is a read that failed: the base
    app says so and reads again, as it does for a computer's custody service that does not answer.
  */
  it('reads no identity as none, and a store it cannot reach as a read that failed', async () => {
    expect((await phoneIdentitySource(plugin(refusal('NoKeys')), nav()).state()).did).toBeNull();
    expect((await phoneIdentitySource(plugin(refusal('NoIdentity')), nav()).state()).did).toBeNull();
    await expect(phoneIdentitySource(plugin(refusal('StoreDown')), nav()).state()).rejects.toThrow(
      'Can’t load your devices. Try again later. (StoreDown)',
    );
  });

  it('opens all three doors: make, link and the 12 words', () => {
    const { doors } = phoneIdentitySource(plugin(), nav());
    expect(doors).toEqual({
      make: { step: { kind: 'create' } },
      link: { step: { kind: 'join' } },
      words: { step: { kind: 'restore' } },
    });
  });

  it("makes and restores on the phone's identity page, as the change it was given", async () => {
    for (const kind of ['create', 'restore'] as const) {
      const pages = nav('/');
      void phoneIdentitySource(plugin(), pages).open({ kind });
      await new Promise((r) => setTimeout(r, 0));
      const url = new URL(pages.went[0], 'https://phone.invalid');
      expect(url.pathname).toBe('/mobile/identity.html');
      expect(JSON.parse(url.searchParams.get('change')!)).toEqual({ kind });
      expect(url.searchParams.get('back')).toBe('/');
    }
  });

  it("joins on the phone's identity page, coming back to where the app was, and never settles here", async () => {
    const pages = nav('/~/space?x=1');
    const opened = phoneIdentitySource(plugin(), pages).open({ kind: 'join' });
    const settled = vi.fn();
    void opened.then(settled);
    await new Promise((r) => setTimeout(r, 10));
    expect(pages.went).toHaveLength(1);
    const url = new URL(pages.went[0], 'https://phone.invalid');
    expect(url.pathname).toBe('/mobile/identity.html');
    expect(url.searchParams.has('join')).toBe(true);
    expect(url.searchParams.get('back')).toBe('/~/space?x=1');
    expect(settled).not.toHaveBeenCalled();
  });

  it('takes "Not now" on the join page as having skipped the first run', () => {
    expect(phoneIdentitySource(plugin(), nav(), () => true).skipped?.()).toBe(true);
    expect(phoneIdentitySource(plugin(), nav(), () => false).skipped?.()).toBe(false);
  });
});

const memory = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
};

describe('keyHostConnection', () => {
  it('names the executor by its host, and its id is the address', () => {
    expect(keyHostConnection(hostEntry(KEY_HOST))).toMatchObject({
      id: KEY_HOST,
      kind: 'key-host',
      label: 'executor.example:12000',
    });
  });

  it('keeps the whole address as the name when it is not a URL', () => {
    expect(hostEntry('not a url').name).toBe('not a url');
  });

  it('names two hosts behind one server apart, by their paths', () => {
    expect(hostEntry('https://host.example/team-a').name).toBe('host.example/team-a');
    expect(hostEntry('https://host.example/team-b').name).toBe('host.example/team-b');
    expect(hostEntry('https://host.example').name).toBe('host.example');
  });
});

describe('the hosts a phone keeps', () => {
  it('lists what was added, and the host the join page remembered', () => {
    const storage = memory({
      [HOSTS_KEY]: JSON.stringify(['https://a.example']),
      [KEY_HOST_KEY]: 'https://b.example/',
    });
    expect(readHosts(storage)).toEqual(['https://a.example', 'https://b.example']);
    expect(readHosts(memory())).toEqual([]);
    expect(readHosts(memory({ [HOSTS_KEY]: 'not json' }))).toEqual([]);
  });

  it('adds an https address once, keeping its path but not its query or trailing slash', () => {
    const storage = memory();
    expect(addHostAddress(' https://a.example:12000/some/path/?x=1#y ', storage)).toBe(
      'https://a.example:12000/some/path',
    );
    addHostAddress('https://a.example:12000/some/path', storage);
    expect(readHosts(storage)).toEqual(['https://a.example:12000/some/path']);
  });

  it('lists the join page’s host and the same host added in Settings once, and removes both', () => {
    const storage = memory({
      [HOSTS_KEY]: JSON.stringify(['https://a.example:12000/proxy']),
      [KEY_HOST_KEY]: 'https://a.example:12000/proxy/',
    });
    expect(readHosts(storage)).toEqual(['https://a.example:12000/proxy']);
    removeHostAddress('https://a.example:12000/proxy', storage);
    expect(readHosts(storage)).toEqual([]);
    expect(storage.getItem(KEY_HOST_KEY)).toBeNull();
  });

  it('takes https only, even for a host on this device', () => {
    expect(parseHostAddress('https://127.0.0.1:12000')).toBe('https://127.0.0.1:12000');
    expect(() => parseHostAddress('http://127.0.0.1:12000')).toThrow('Use an https:// address');
    expect(() => parseHostAddress('http://localhost:12000')).toThrow('Use an https:// address');
    expect(() => parseHostAddress('http://host.example')).toThrow('Use an https:// address');
  });

  it('says in words why an address is not taken', () => {
    expect(() => parseHostAddress('host.example')).toThrow('That isn’t an address');
    expect(() => parseHostAddress('ftp://host.example')).toThrow('Use an https:// address');
    expect(readHosts(memory())).toEqual([]);
  });

  it('forgets a host, including the one the join page remembered', () => {
    const storage = memory({ [HOSTS_KEY]: JSON.stringify(['https://a.example']), [KEY_HOST_KEY]: 'https://b.example' });
    removeHostAddress('https://b.example', storage);
    expect(readHosts(storage)).toEqual(['https://a.example']);
    removeHostAddress('https://a.example', storage);
    expect(readHosts(storage)).toEqual([]);
  });

  it('says in words when the host cannot be removed', () => {
    const storage = memory({ [HOSTS_KEY]: JSON.stringify(['https://a.example']) });
    storage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    expect(() => removeHostAddress('https://a.example', storage)).toThrow(
      'This device couldn’t remove the host. Check its storage and try again.',
    );
  });
});

describe('the phone host', () => {
  const listOf = (...addresses: string[]): BaseHostList => ({
    list: async () => addresses.map(hostEntry),
    add: async (address) => hostEntry(address),
    remove: async () => {},
  });

  it('offers every host the person added, and nothing else: no AD4M Connect', async () => {
    const told = phoneBaseHost({ plugin: plugin(), hosts: listOf(KEY_HOST, 'https://b.example'), nav: nav() });
    const connections = await told.connections();
    expect(connections.map((c) => c.id)).toEqual([KEY_HOST, 'https://b.example']);
    expect(connections.map((c) => c.kind)).toEqual(['key-host', 'key-host']);
    expect(await phoneBaseHost({ plugin: plugin(), hosts: listOf(), nav: nav() }).connections()).toEqual([]);
  });

  it('lets the person add and forget hosts, which is the one way in', () => {
    const host = phoneBaseHost({ plugin: plugin(), hosts: listOf(), nav: nav() });
    expect(host.hosts).toBeDefined();
    expect(host.signedInTo).toBeUndefined();
  });

  it('logs in with the device key on the host that was picked', async () => {
    const made = { initialize: async () => ({}) } as unknown as BackendConnector;
    const keyConnector = vi.fn((_deps: DeviceKeyConnectorDeps) => made);
    const p = plugin();
    const host = phoneBaseHost({ plugin: p, hosts: listOf(KEY_HOST, 'https://b.example'), nav: nav(), keyConnector });
    expect(await host.connector(keyHostConnection(hostEntry('https://b.example')))).toBe(made);
    const deps = keyConnector.mock.calls[0][0];
    expect(deps.plugin?.()).toBe(p);
    expect(deps.keyHost?.()).toBe('https://b.example');
    expect(Object.keys(deps).sort()).toEqual(['keyHost', 'nav', 'plugin']);
  });

  it('stores its hosts in the app, and reads them back as connections', async () => {
    const host = phoneBaseHost({ plugin: plugin(), nav: nav() });
    await host.hosts!.add('https://stored.example');
    expect((await host.connections()).map((c) => c.id)).toContain('https://stored.example');
    await host.hosts!.remove('https://stored.example');
    expect((await host.connections()).map((c) => c.id)).not.toContain('https://stored.example');
    await expect(host.hosts!.add('nope')).rejects.toThrow('That isn’t an address');
  });

  it('adds a host by its address as a host the key logs in to, and says in words why not', async () => {
    const list = listOf();
    const host = phoneBaseHost({ plugin: plugin(), hosts: list, nav: nav() });
    const row = await host.hosted!.addByAddress('Host.Example:12000/team');
    expect(row).toMatchObject({
      id: 'https://host.example:12000/team',
      kind: 'key-host',
      label: 'host.example:12000/team',
    });
    await expect(host.hosted!.addByAddress('http://host.example')).rejects.toThrow(
      'Use an address that starts with https://.',
    );
    await expect(host.hosted!.addByAddress('')).rejects.toThrow('Enter a host address.');
    // The phone signs in with its key: a host by address has nothing but its address and the index.
    expect(Object.keys(host.hosted!).sort()).toEqual(['addByAddress', 'directory']);
  });

  it('reads the hosting index through the fetch it was given', async () => {
    const host = phoneBaseHost({
      plugin: plugin(),
      hosts: listOf(),
      nav: nav(),
      index: 'https://index.test',
      directory: { fetch: (async () => new Response('[]')) as never, timers: { setTimeout, clearTimeout } },
    });
    expect(await host.hosted!.directory()).toEqual({ state: 'listed', hosts: [] });
  });

  it('imports nothing of AD4M Connect', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/platform/phoneBaseHost.ts'), 'utf8');
    expect(source).not.toMatch(/ad4m-connect|ad4mConnector|webBaseHost|CONNECT/);
  });

  it('tells a place it could not reach from one that refused', () => {
    const online = phoneBaseHost({ plugin: plugin(), nav: nav(), online: () => true });
    expect(online.isUnreachable?.(new KeyLoginUnreachable(KEY_HOST, null))).toBe(true);
    expect(online.isUnreachable?.(new TypeError('Failed to fetch'))).toBe(true);
    expect(online.isUnreachable?.(new Error('The key was refused'))).toBe(false);
    // A key login the executor refused goes back to the choice; anything else does not.
    expect(online.isRefused?.(new KeyLoginRefused('b.example doesn’t know this phone. Link it first.'))).toBe(true);
    expect(online.isRefused?.(new KeyLoginUnreachable(KEY_HOST, null))).toBe(false);
    expect(online.isRefused?.(new Error('The key was refused'))).toBe(false);
    const offline = phoneBaseHost({ plugin: plugin(), nav: nav(), online: () => false });
    expect(offline.isUnreachable?.(new Error('The key was refused'))).toBe(true);
    expect(offline.online?.()).toBe(false);
  });
});
