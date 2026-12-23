/** The hosts a person can pick from: the index's list, its order, its words, and the addresses typed. */
import { describe, expect, it, vi } from 'vitest';

import { isPrivateAddress, parseHostAddress, priceLine, readHostDirectory } from '../src/shared/connect/hostDirectory';

const timers = {
  setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
  clearTimeout: (id: unknown) => clearTimeout(id as never),
};
const INDEX = 'https://index.example';

const answer = (body: unknown, ok = true): typeof fetch =>
  (async () => ({ ok, json: async () => body }) as Response) as unknown as typeof fetch;

describe('readHostDirectory', () => {
  it('lists named hosts by name, nameless ones after, and drops entries with no address', async () => {
    const out = await readHostDirectory(INDEX, {
      timers,
      fetch: answer([
        { id: '1', name: 'Zed', url: 'wss://zed.example:12001/graphql' },
        { id: '2', name: '', url: 'https://nameless.example' },
        { id: '3', name: 'Alpha', url: 'https://alpha.example' },
        { id: '4', name: 'No address', url: '' },
      ]),
    });
    expect(out.state).toBe('listed');
    if (out.state !== 'listed') return;
    expect(out.hosts.map((h) => h.label)).toEqual(['Alpha', 'Zed', 'nameless.example']);
    expect(out.hosts[1]?.address).toBe('https://zed.example:12001');
    expect(out.hosts[2]?.named).toBe(false);
  });

  it('puts hosts run by Coasys first', async () => {
    const out = await readHostDirectory(INDEX, {
      timers,
      fetch: answer([
        { id: '1', name: 'Alpha', url: 'https://alpha.example' },
        { id: '2', name: 'Zed', url: 'https://zed.example', runByCoasys: true },
      ]),
    });
    expect(out.state === 'listed' && out.hosts[0]?.label).toBe('Zed');
  });

  it('resolves a relative picture against the index and refuses other schemes', async () => {
    const out = await readHostDirectory(INDEX, {
      timers,
      fetch: answer([
        { id: '1', name: 'A', url: 'https://a.example', profilePicUrl: '/uploads/a.jpg' },
        { id: '2', name: 'B', url: 'https://b.example', profilePicUrl: 'javascript:alert(1)' },
      ]),
    });
    if (out.state !== 'listed') throw new Error('not listed');
    expect(out.hosts[0]?.imageUrl).toBe('https://index.example/uploads/a.jpg');
    expect(out.hosts[1]?.imageUrl).toBeUndefined();
  });

  it('marks an address on a private network', async () => {
    const out = await readHostDirectory(INDEX, {
      timers,
      fetch: answer([{ id: '1', name: 'Home', url: 'https://192.168.1.4:12001' }]),
    });
    expect(out.state === 'listed' && out.hosts[0]?.privateNetwork).toBe(true);
  });

  it("prices in the index's unit, or bare when the seed names none", () => {
    expect(priceLine([], 'HF')).toBe('');
    expect(priceLine([{ description: 'a', price: 0 }], 'HF')).toBe('Free');
    const rates = [
      { description: 'a', price: 2 },
      { description: 'b', price: 0.5 },
    ];
    expect(priceLine(rates, 'HF')).toBe('From 0.5 HF');
    expect(priceLine(rates, '')).toBe('From 0.5');
  });

  it('is offline when the index fails, answers an error, or answers nonsense', async () => {
    const down = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await readHostDirectory(INDEX, { timers, fetch: down })).toEqual({ state: 'offline' });
    expect(await readHostDirectory(INDEX, { timers, fetch: answer([], false) })).toEqual({ state: 'offline' });
    expect(await readHostDirectory(INDEX, { timers, fetch: answer({ hosts: [] }) })).toEqual({ state: 'offline' });
  });

  it('lists nobody, without asking anything, for an app that names no index', async () => {
    const fetch = vi.fn() as unknown as typeof globalThis.fetch;
    expect(await readHostDirectory(null, { timers, fetch })).toEqual({ state: 'listed', hosts: [] });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('is offline when the index does not answer in time', async () => {
    const hang = ((_url: string, init?: RequestInit) =>
      new Promise((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      )) as unknown as typeof fetch;
    expect(await readHostDirectory(INDEX, { timers, fetch: hang, timeoutMs: 10 })).toEqual({ state: 'offline' });
  });
});

describe('parseHostAddress', () => {
  it('takes a bare name as https and drops the executor path', () => {
    expect(parseHostAddress('host.example')).toEqual({ address: 'https://host.example' });
    expect(parseHostAddress('wss://host.example:1/graphql')).toEqual({ address: 'https://host.example:1' });
    expect(parseHostAddress('https://host.example/team/')).toEqual({ address: 'https://host.example/team' });
  });
  it('refuses plain http off this computer, and takes it on this computer', () => {
    expect(parseHostAddress('http://host.example')).toEqual({ problem: 'no-tls' });
    expect(parseHostAddress('ws://host.example')).toEqual({ problem: 'no-tls' });
    expect(parseHostAddress('http://127.0.0.1:12700')).toEqual({ address: 'http://127.0.0.1:12700' });
    expect(parseHostAddress('localhost:12700')).toEqual({ address: 'http://localhost:12700' });
  });
  it('refuses empty, credentials and other schemes', () => {
    expect(parseHostAddress('  ')).toEqual({ problem: 'empty' });
    expect(parseHostAddress('https://a:b@host.example')).toEqual({ problem: 'not-an-address' });
    expect(parseHostAddress('ftp://host.example')).toEqual({ problem: 'not-an-address' });
  });
  it('refuses a host name longer than DNS allows (253 characters)', () => {
    const label = 'a'.repeat(60);
    const long = `cloud.hosting.coasys.app.${[label, label, label, label].join('.')}.attacker.example`;
    expect(parseHostAddress(`https://${long}`)).toEqual({ problem: 'not-an-address' });
    const longest = [label, label, label, 'b'.repeat(62)].join('.') + '.example';
    expect(longest.length).toBe(253);
    expect(parseHostAddress(`https://${longest}`)).toEqual({ address: `https://${longest}` });
  });
});

describe('isPrivateAddress', () => {
  it.each([
    'https://10.0.0.2',
    'https://172.20.1.1',
    'https://100.64.0.9',
    'https://nas.local',
    'https://box',
    'http://127.0.0.1',
  ])('%s is private', (a) => expect(isPrivateAddress(a)).toBe(true));
  it.each(['https://host.example', 'https://8.8.8.8', 'https://172.32.0.1'])('%s is public', (a) =>
    expect(isPrivateAddress(a)).toBe(false),
  );
});
