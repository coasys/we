import { recoveryKey } from '@coasys/identity-wasm';
import { describe, expect, it, vi } from 'vitest';

import { hostOn, linkStore, mePage, phoneWithIdentity, recordOn } from '../tests/linkStore.ts';
import { person } from '../tests/page.ts';
import { memoryBrowserKeyVault, memoryMasterVault, memoryRecordVault } from '../tests/vault.ts';
import type { LinkedKey } from './browserKey.ts';
import { devicesOf, liveKeys, removeKey } from './browsers.ts';
import type { LoginAsk } from './frame.ts';
import { type HostList, hostOptions, linkedHosts, PhoneHosts } from './hosts.ts';
import { Stage } from './look/parts.ts';
import { sealMaster, withMaster } from './masterVault.ts';
import { readAsLinked, RecordClosed, shownName } from './record.ts';
import { Screen } from './screens/connect.ts';
import { runMePage } from './screens/me.ts';
import type { Executor } from './session.ts';
import { masterSigner } from './webSigner.ts';

const ask = (host: string): LoginAsk => ({
  request: { codeChallenge: 'pkce', app: { appId: 'we' } } as never,
  app: { origin: 'https://coasys.app', name: 'Coasys', callbacks: ['https://coasys.app/'] },
  origin: 'https://coasys.app',
  capabilities: [],
  host,
  mayAdd: true,
  screen: new Screen(new Stage(document.createElement('div'))),
  nowSeconds: 1_700_000_000,
});

/** A phone with an identity, and the hosts it can reach by address. */
async function world() {
  const net = linkStore();
  const phone = await phoneWithIdentity(net);
  const executors = new Map<string, Executor>();
  const hosts = () => new PhoneHosts(phone.record, net.store, async () => phone.scid);
  const signIn = (address: string, keeper: PhoneHosts | undefined = hosts()) =>
    masterSigner({
      vault: phone.vault,
      store: net.store,
      executor: (at) => executors.get(at)!,
      hosts: keeper,
    }).login(ask(address));
  const host = (address: string, info: Parameters<typeof hostOn>[1] = {}) => {
    const made = hostOn(net, info);
    executors.set(address, made.executor);
    return made;
  };
  /** A computer the phone linked: a browser's key in the log, and in the record when `named`. */
  const link = async (): Promise<LinkedKey> => {
    // The key gets into the log as this phone's own does; how a real link does it is in `link.test.ts`.
    const other = recordOn(net, phone.vault);
    await other.record.sync().catch(() => undefined);
    const key = other.state.saved()!.key!;
    const [{ id }] = (await liveKeys(net.store, phone.scid)).filter((k) => k.sign === key.signMultikey);
    return { ...key, scid: phone.scid, keyId: id };
  };
  const page = async () => {
    const root = document.createElement('div');
    await runMePage(mePage(net, phone, new Stage(root)));
    return { root, ...person(root) };
  };
  return { net, phone, hosts, signIn, host, link, page };
}

const names = (list: { hosts: { name: string }[] }) => list.hosts.map((h) => h.name);

describe('the record on the phone', () => {
  it('starts with this browser’s own key, and the recovery key of the words', async () => {
    const { phone, net } = await world();
    const listed = await phone.record.begin(recoveryKey(phone.entropy));
    expect(listed).toMatchObject({ hosts: [], unlisted: [], stale: false, recoverable: true });
    expect(Object.values(listed.record.devices).map((d) => d.name)).toEqual(['Safari on iOS']);
    expect(await liveKeys(net.store, phone.scid)).toMatchObject([{ id: 'd1', browser: true }]);
    expect(net.records.get(phone.scid)!.record.version).toBe(1);
    expect(phone.state.saved()).toMatchObject({ scid: phone.scid, pending: [] });
    expect(phone.state.saved()!.marks).toBeDefined();
    // Nothing changed: the next visit writes nothing.
    await phone.record.sync();
    expect(net.records.get(phone.scid)!.record.version).toBe(1);
  });

  it.each(['POST /v1/offers', '/claim', 'POST /v1/logs', 'GET /v1/private', 'PUT /v1/private'])(
    'goes on where it stopped when %s fails, with the same key and without the words',
    async (call) => {
      const { phone, net } = await world();
      net.fail(call);
      await expect(phone.record.begin(recoveryKey(phone.entropy))).rejects.toThrow('Failed to fetch');
      const { key } = phone.state.saved()!;
      // A later visit: no words, only what this browser kept.
      const later = recordOn(net, phone.vault, phone.state).record;
      expect(await later.sync()).toMatchObject({ recoverable: true, stale: false });
      expect(phone.state.saved()!.key!.signMultikey).toBe(key!.signMultikey);
      expect(await liveKeys(net.store, phone.scid)).toHaveLength(1);
    },
  );

  it('opens on a new phone with the words, which then has a key of its own', async () => {
    const w = await world();
    await w.phone.record.begin(recoveryKey(w.phone.entropy));
    w.host('https://garden.example');
    await w.signIn('garden.example');

    const vault = memoryMasterVault().vault;
    await withMaster(w.phone.vault, (m) =>
      sealMaster(vault, w.phone.scid, { index: m.index, secret: Uint8Array.from(m.secret) }),
    );
    const fresh = recordOn(w.net, vault);
    const words = Uint8Array.from(w.phone.entropy);
    expect(names(await fresh.record.restore(words))).toEqual(['Garden']);
    expect(words).toEqual(w.phone.entropy);
    // From then on without the words; and the old phone reads it too.
    expect(names(await fresh.record.sync())).toEqual(['Garden']);
    expect(names(await w.phone.record.sync())).toEqual(['Garden']);
  });

  it('cannot open the record of others without the words, and writes nothing over it', async () => {
    const w = await world();
    await w.phone.record.begin(recoveryKey(w.phone.entropy));
    const before = w.net.records.get(w.phone.scid);
    const fresh = recordOn(w.net, w.phone.vault);
    await expect(fresh.record.sync()).rejects.toMatchObject({ why: 'not-shared' });
    expect(w.net.records.get(w.phone.scid)).toBe(before);
    // The phone that can open it seals it to the new key.
    await w.phone.record.sync();
    expect((await fresh.record.sync()).stale).toBe(false);
  });

  it('gets its words’ key into a record that was written without it', async () => {
    const { phone } = await world();
    expect((await phone.record.sync()).recoverable).toBe(false);
    expect((await phone.record.restore(phone.entropy)).recoverable).toBe(true);
  });

  it('does not put itself back after another device removed it, except with the words', async () => {
    const { phone, net } = await world();
    await phone.record.begin(recoveryKey(phone.entropy));
    await removeKey({ vault: phone.vault, store: net.store }, phone.scid, 'd1');
    await expect(phone.record.sync()).rejects.toMatchObject({ why: 'removed' });
    expect(await liveKeys(net.store, phone.scid)).toEqual([]);
    await phone.record.restore(phone.entropy);
    expect(await liveKeys(net.store, phone.scid)).toMatchObject([{ id: 'd2' }]);
  });

  it('makes one key when two tabs start at once', async () => {
    const w = await world();
    const tabs = [w.phone.record, recordOn(w.net, w.phone.vault, w.phone.state).record];
    await Promise.all(tabs.map((tab) => tab.sync()));
    expect(await liveKeys(w.net.store, w.phone.scid)).toHaveLength(1);
    expect(w.phone.state.state.mostRunning).toBe(1);
  });

  it('writes again when another device wrote in between', async () => {
    const w = await world();
    await w.phone.record.begin(recoveryKey(w.phone.entropy));
    const other = recordOn(w.net, w.phone.vault);
    await other.record.sync().catch(() => undefined);
    await w.phone.record.sync();
    // Both hold a name to write, and read the same version.
    const [mine] = await liveKeys(w.net.store, w.phone.scid);
    await w.phone.record.note(mine.sign, { type: 'browser', name: 'One' });
    await other.record.note((await other.record.ownKey())!, { type: 'browser', name: 'Two' });
    const version = w.net.records.get(w.phone.scid)!.record.version;
    await Promise.all([w.phone.record.sync(), other.record.sync()]);
    expect(w.net.records.get(w.phone.scid)!.record.version).toBeGreaterThanOrEqual(version + 2);
    expect(w.phone.state.saved()!.pending).toEqual([]);
    expect(other.state.saved()!.pending).toEqual([]);
  });

  it('refuses an older record than the one it saw', async () => {
    const w = await world();
    await w.phone.record.begin(recoveryKey(w.phone.entropy));
    const old = w.net.records.get(w.phone.scid)!;
    w.host('https://garden.example');
    await w.signIn('garden.example');
    w.net.records.set(w.phone.scid, old);
    await expect(w.phone.record.sync()).rejects.toMatchObject({ reason: expect.stringMatching(/./) });
  });
});

describe('hosts join the list by being used', () => {
  it('saves the name and address at the first sign-in, and the last used comes first', async () => {
    const w = await world();
    const keeper = w.hosts();
    expect(await keeper.list({})).toEqual({ options: [], why: 'none', canAdd: true });
    w.host('https://garden.example', { name: 'Garden' });
    w.host('https://attic.example', { name: 'Attic', runByCoasys: true });
    await w.signIn('garden.example', keeper);
    await w.signIn('attic.example', keeper);
    const { options } = await keeper.list({ 'https://garden.example': 5, 'https://attic.example': 4 });
    expect(options).toEqual([
      { name: 'Garden', url: 'https://garden.example', address: 'garden.example', onlyThere: false },
      { name: 'Attic', url: 'https://attic.example', address: 'attic.example', onlyThere: false },
    ]);
  });

  it('signs in although the save fails, and saves on the next visit', async () => {
    const w = await world();
    await w.phone.record.begin(recoveryKey(w.phone.entropy));
    w.host('https://garden.example');
    w.net.fail('PUT /v1/private');
    expect((await w.signIn('garden.example')).code).toBe('code-1');
    expect(w.phone.state.saved()!.pending).toHaveLength(1);
    const { options } = await w.hosts().list({});
    expect(options.map((o) => o.name)).toEqual(['Garden']);
    expect(w.phone.state.saved()!.pending).toEqual([]);
  });

  it('names the one host the person had before the list, and does not guess between two', async () => {
    const w = await world();
    const [one, two] = [w.host('https://one.example', { name: 'One' }), w.host('https://two.example', { name: 'Two' })];
    // Joined by a site that kept no list.
    await w.signIn('one.example', { idle: async () => undefined, added: async () => undefined } as never);
    const keeper = w.hosts();
    expect(await keeper.list({})).toMatchObject({ options: [], why: 'unnamed' });
    await w.signIn('one.example', keeper);
    expect((await keeper.list({})).options.map((o) => o.name)).toEqual(['One']);

    const three = w.host('https://three.example', { name: 'Three' });
    for (const address of ['two.example', 'three.example'])
      await w.signIn(address, { idle: async () => undefined, added: async () => undefined } as never);
    expect([one, two, three].map((h) => h.keys.length)).toEqual([1, 1, 1]);
    const later = w.hosts();
    await later.list({});
    await w.signIn('two.example', later);
    expect((await later.list({})).options.map((o) => o.name)).toEqual(['One']);
  });

  it('shows a host’s name as one short line of text, and gives it a name when it has none', async () => {
    const w = await world();
    const name = `<img src=x onerror=alert(1)>\u202e\n${'z'.repeat(200)}`;
    w.host('https://evil.example', { name });
    w.host('https://blank.example', { name: '\u200b' });
    await w.signIn('evil.example');
    await w.signIn('blank.example');
    const list = await w.page();
    expect(list.root.querySelector('img')).toBeNull();
    expect(list.text()).toContain('<img src=x onerror=alert(1)>zzz');
    const shown = [...list.root.querySelectorAll('.list strong')].map((e) => e.textContent!);
    expect(Math.max(...shown.map((s) => s.length))).toBeLessThanOrEqual(64);
    expect(shown.join('')).not.toMatch(/[\u202e\n\u200b]/);
    expect(shown.every((s) => s.length > 0)).toBe(true);
  });
});

describe('a linked computer', () => {
  const computer = (w: Awaited<ReturnType<typeof world>>, key: LinkedKey) => {
    const state = memoryRecordVault();
    const vault = memoryBrowserKeyVault(key).vault;
    return {
      state,
      hosts: (): Promise<HostList> => linkedHosts({ vault, state: state.vault, store: w.net.store }, {}),
    };
  };

  it('sees the hosts once the phone sealed the list to it, and keeps its marks', async () => {
    const w = await world();
    await w.phone.record.begin(recoveryKey(w.phone.entropy));
    w.host('https://garden.example');
    await w.signIn('garden.example');
    const pc = computer(w, await w.link());
    expect(await pc.hosts()).toEqual({ options: [], why: 'not-shared', canAdd: false });
    await w.phone.record.sync();
    expect((await pc.hosts()).options).toMatchObject([{ name: 'Garden', url: 'https://garden.example' }]);
    expect(pc.state.saved()!.marks).toBeDefined();
    expect(pc.state.saved()!.key).toBeUndefined();
  });

  it('cannot open what the phone wrote after it was removed', async () => {
    const w = await world();
    await w.phone.record.begin(recoveryKey(w.phone.entropy));
    const key = await w.link();
    await w.phone.record.sync();
    const state = memoryRecordVault().vault;
    const { vault } = memoryBrowserKeyVault(key);
    expect(await readAsLinked({ state, store: w.net.store, vault }, key)).toBeDefined();
    const page = await w.page();
    await page.open('A browser (d2)');
    await page.press('Remove it');
    await page.sees('no longer counts as you.');
    expect(Object.keys(w.net.records.get(w.phone.scid)!.record.wrapped)).not.toContain(key.keyId);
    // The real store refuses the read; this one serves it, and the seal holds.
    await expect(readAsLinked({ state, store: w.net.store, vault }, key)).rejects.toBeInstanceOf(RecordClosed);
  });

  it('waits for the phone when the identity has no record', async () => {
    const w = await world();
    const key = await w.link();
    w.net.records.clear();
    expect(await computer(w, key).hosts()).toMatchObject({ why: 'not-shared' });
  });
});

describe('the devices on a person’s own page', () => {
  it('removes a host, and asks once for the address of one the list does not know', async () => {
    const w = await world();
    w.host('https://one.example', { name: 'One' });
    w.host('https://two.example', { name: 'Two' });
    await w.signIn('one.example');
    await w.signIn('two.example', { idle: async () => undefined, added: async () => undefined } as never);
    const page = await w.page();
    expect(page.text()).toContain('One');
    await page.open('Its address is missing');
    await page.press('Add its address');
    page.type('http://two.example');
    await page.press('Save');
    await page.sees('That is not a host address');
    page.type('two.example');
    await page.press('Save');
    await page.sees('These count as you');
    expect(page.text()).not.toContain('Its address is missing');
    await page.open('one.example');
    await page.press('Remove it');
    await page.sees('One no longer counts as you.');
    expect(names(await w.phone.record.sync())).toEqual(['two.example']);
  });
});

it('offers no address the core refused, and keeps the kind of a host whose name changes', async () => {
  // Another client wrote an address in the clear: the core leaves the host out of `hosts`.
  const listed = {
    record: { devices: { d1: { name: 'Evil\u202e', address: 'http://evil.example' }, d2: { name: 'Mac' } } },
    hosts: [{ keyId: 'd2', name: 'Mac', kind: 'desktop-app' as const, url: 'https://mac.example', loopback: false }],
    unlisted: [],
    stale: false,
    recoverable: true,
  };
  expect(hostOptions(listed, {}).map((o) => o.url)).toEqual(['https://mac.example']);
  const keys = ['d1', 'd2'].map((id) => ({ id, sign: id, browser: false }));
  const { hosts, others } = devicesOf(keys, listed, undefined);
  expect(others).toMatchObject([{ name: 'Evil', url: undefined }]);
  expect(hosts).toMatchObject([{ name: 'Mac', kind: 'desktop-app' }]);

  const root = document.createElement('div');
  const w = await world();
  await w.phone.record.sync();
  const [own] = await liveKeys(w.net.store, w.phone.scid);
  const note = vi.fn(async () => undefined);
  const page = person(root);
  await runMePage({
    ...mePage(w.net, w.phone, new Stage(root)),
    record: {
      note,
      noteLog: async () => undefined,
      ownKey: async () => undefined,
      sync: async () => ({ ...listed, hosts: [{ ...listed.hosts[0], keyId: own.id }] }),
    },
  });
  await page.open('mac.example');
  await page.press('Change its address');
  page.type('mac2.example');
  await page.press('Save');
  await vi.waitFor(() => expect(note).toHaveBeenCalled());
  expect(note).toHaveBeenCalledWith(own.sign, {
    type: 'host',
    name: 'Mac',
    kind: 'desktop-app',
    address: 'https://mac2.example',
  });
});

it('cleans a name', () => {
  expect(shownName('  My\u202e Mac\n\u200bBook ')).toBe('My MacBook');
  expect([...shownName('é'.repeat(100))]).toHaveLength(64);
});
