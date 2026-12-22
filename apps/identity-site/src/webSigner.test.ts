import { createLog } from '@coasys/identity-wasm';
import { describe, expect, it, vi } from 'vitest';

import { memoryMasterVault } from '../tests/vault.ts';
import { HostIsNew, type LoginAsk, NeedsLink } from './frame.ts';
import { addHostedDevice, HostJoinError, type JoinOps } from './hostJoin.ts';
import { hostUrl } from './hostUrl.ts';
import { Stage } from './look/parts.ts';
import { sealMaster } from './masterVault.ts';
import { Screen } from './screens/connect.ts';
import type { Executor } from './session.ts';
import { offersPath, StoreClient } from './store.ts';
import { isNotKnown, masterSigner } from './webSigner.ts';

describe('hostUrl', () => {
  it('makes an https origin of what the person typed', () => {
    expect(hostUrl('host.example')).toBe('https://host.example');
    expect(hostUrl(' https://host.example:12000/graphql ')).toBe('https://host.example:12000');
    expect(hostUrl('wss://host.example/x')).toBe('https://host.example');
  });

  it('allows plain http and ws on this machine only', () => {
    expect(hostUrl('http://127.0.0.1:4003')).toBe('http://127.0.0.1:4003');
    expect(hostUrl('ws://localhost:4003')).toBe('http://localhost:4003');
    expect(() => hostUrl('http://host.example')).toThrow('secure');
    expect(() => hostUrl('ws://10.0.0.5:4003')).toThrow('secure');
  });

  it('refuses nothing and anything that is not an address', () => {
    expect(() => hostUrl('  ')).toThrow('Enter the address');
    expect(() => hostUrl('ftp://x.example')).toThrow('secure');
  });
});

it('reads the executor’s not-known refusal and no other', () => {
  expect(isNotKnown(new Error('login refused: not-known'))).toBe(true);
  expect(isNotKnown(new Error('login refused: signature'))).toBe(false);
  expect(isNotKnown(undefined)).toBe(false);
});

const SCID = createLog(new Uint8Array(16).fill(3)) as {
  scid: string;
  events: unknown[];
  master: { index: number; secret: Uint8Array };
};

/** The executor the signer dials: what it refuses, and what it was asked. */
function fakeExecutor(refusals: string[] = []) {
  const calls: string[] = [];
  const executor: Executor = {
    sessionChallenge: vi.fn(async () => ({ challenge: 'ch', executor: 'did:key:zExec', expiresAt: 0 }) as never),
    loginWithKeyForWeb: vi.fn(async () => {
      calls.push('login');
      const refusal = refusals.shift();
      if (refusal) throw new Error(refusal);
      return { code: 'code-1' };
    }),
    hostInfo: vi.fn(async () => ({ multiUser: true, signup: true, name: 'h', runByCoasys: false, full: false })),
    hostJoin: vi.fn(async () => {
      calls.push('join');
      return { joinHandle: 'j1', tenantId: 't', deviceDid: 'd', rejoin: false };
    }),
    hostJoinStatus: vi.fn(async () => ({ state: 'active' as const, reason: '' })),
    close: vi.fn(),
  } as unknown as Executor;
  return { executor, calls };
}

const ask = (mayAdd = false): LoginAsk => ({
  request: { codeChallenge: 'pkce', app: { appId: 'notes' } } as never,
  app: { origin: 'https://notes.example', name: 'Notes', callbacks: ['https://notes.example/'] },
  origin: 'https://notes.example',
  capabilities: [],
  host: 'https://host.example',
  mayAdd,
  screen: new Screen(new Stage(document.createElement('div'))),
  nowSeconds: 1_700_000_000,
});

async function sealedWithLog() {
  const kept = memoryMasterVault();
  await sealMaster(kept.vault, SCID.scid, { index: SCID.master.index, secret: Uint8Array.from(SCID.master.secret) });
  const store = new StoreClient('https://store.test', 'did:key:zStore', (async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return new Response('{}', { status: 201 });
    return String(url).includes('/v1/logs/')
      ? new Response(JSON.stringify({ events: SCID.events }))
      : new Response('{}', { status: 404 });
  }) as typeof fetch);
  return { kept, store };
}

describe('the master signer', () => {
  it('signs a web login with the sealed master key and returns the executor’s code', async () => {
    const { kept, store } = await sealedWithLog();
    const { executor, calls } = fakeExecutor();
    const signer = masterSigner({ vault: kept.vault, store, executor: () => executor });
    const answer = await signer.login(ask());
    expect(answer).toEqual({ executor: 'https://host.example', code: 'code-1', did: `did:scid:coasys:1:${SCID.scid}` });
    expect(calls).toEqual(['login']);
    const [proof, app] = vi.mocked(executor.loginWithKeyForWeb).mock.calls[0];
    expect((proof as { sig: string }).sig).toEqual(expect.any(String));
    // The host is told this site's name for the app, never one of the app's own.
    expect(app).toMatchObject({ name: 'Notes', origin: 'https://notes.example' });
    expect(executor.close).toHaveBeenCalled();
  });

  it('on not-known adds the host’s device only when the person agreed to a new host, then signs in again', async () => {
    const { kept, store } = await sealedWithLog();
    const refusals = ['login refused: not-known'];
    const { executor, calls } = fakeExecutor(refusals);
    const offer = { offer: { offerId: 'o1' } };
    // The store also serves the one offer, already claimed by the host.
    const claimed = new StoreClient('https://store.test', 'did:key:zStore', (async (
      url: string,
      init?: RequestInit,
    ) => {
      if (String(url).includes('/v1/offers/') && (init?.method ?? 'GET') === 'GET') {
        return new Response(JSON.stringify([{ offer, state: { state: 'claimed', claim: {} } }]));
      }
      return (store as unknown as { http: typeof fetch }).http(url, init);
    }) as typeof fetch);
    const signer = masterSigner({
      vault: kept.vault,
      store: claimed,
      executor: () => executor,
      join: {
        openNodeOffer: (() => ({ signedOffer: offer, offerString: 's' })) as never,
        checkClaim: (() => ({})) as never,
        signAdd: (() => ({ add: true })) as never,
        signStoreRequest: (() => 'hdr') as never,
      },
    });
    // Not without the person's own yes to a new host.
    await expect(signer.login(ask())).rejects.toBeInstanceOf(HostIsNew);
    expect(calls).toEqual(['login']);
    calls.length = 0;
    refusals.push('login refused: not-known');
    const answer = await signer.login(ask(true));
    expect(answer.code).toBe('code-1');
    expect(calls).toEqual(['login', 'join', 'login']);
  });

  it('does not join for any refusal but not-known', async () => {
    const { kept, store } = await sealedWithLog();
    const { executor, calls } = fakeExecutor(['signature']);
    await expect(masterSigner({ vault: kept.vault, store, executor: () => executor }).login(ask())).rejects.toThrow(
      'signature',
    );
    expect(calls).toEqual(['login']);
  });

  it('asks to link this browser when it holds no master key', async () => {
    const signer = masterSigner({
      vault: memoryMasterVault().vault,
      store: new StoreClient('https://s.test', 'did:key:z'),
      executor: () => fakeExecutor().executor,
    });
    await expect(signer.login(ask())).rejects.toBeInstanceOf(NeedsLink);
  });

  it('refuses to sign with a master key the log has rotated away from', async () => {
    const kept = memoryMasterVault();
    await sealMaster(kept.vault, SCID.scid, { index: 4, secret: new Uint8Array(32).fill(1) });
    const store = new StoreClient(
      'https://store.test',
      'did:key:zStore',
      (async () => new Response(JSON.stringify({ events: SCID.events }))) as typeof fetch,
    );
    const { executor } = fakeExecutor();
    await expect(masterSigner({ vault: kept.vault, store, executor: () => executor }).login(ask())).rejects.toThrow(
      'This browser holds an old key',
    );
    expect(executor.sessionChallenge).not.toHaveBeenCalled();
  });
});

describe('adding a host’s device', () => {
  const OFFER = { offer: { offerId: 'o1' } };
  const ops = (over: Partial<JoinOps> = {}): JoinOps => ({
    openNodeOffer: vi.fn(() => ({ signedOffer: OFFER, offerString: 'offer-string' })) as never,
    checkClaim: vi.fn(() => ({ matchCode: '1234' })) as never,
    signAdd: vi.fn(() => ({ add: true })) as never,
    signStoreRequest: vi.fn((_m, _e, _k, method: string) => `hdr-${method}`) as never,
    ...over,
  });

  /** A store that records what is put in it and serves one claimed offer. */
  function claimingStore(state: unknown) {
    const seen: { method: string; url: string; headers: Record<string, string>; body?: string }[] = [];
    const http = (async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      seen.push({
        method,
        url: String(url),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body as string,
      });
      if (String(url).includes('/v1/logs/') && method === 'GET')
        return new Response(JSON.stringify({ events: SCID.events }));
      if (String(url).startsWith(`https://store.test${offersPath(SCID.scid)}`) && method === 'GET') {
        return new Response(JSON.stringify([{ offer: OFFER, state }]));
      }
      return new Response('{}', { status: 201 });
    }) as typeof fetch;
    return { store: new StoreClient('https://store.test', 'did:key:zStore', http), seen };
  }

  const deps = async (store: StoreClient, host: Executor, join: JoinOps) => {
    const { kept } = await sealedWithLog();
    return { vault: kept.vault, store, host, scid: SCID.scid, ops: join, sleep: async () => undefined };
  };

  it('opens an offer, waits for the host’s claim, checks it, adds the device and waits for active', async () => {
    const { store, seen } = claimingStore({ state: 'claimed', claim: { deviceKey: 'k' } });
    const { executor } = fakeExecutor();
    const join = ops();
    await addHostedDevice(await deps(store, executor, join));

    expect(join.checkClaim).toHaveBeenCalledWith(OFFER, { deviceKey: 'k' });
    expect(executor.hostJoin).toHaveBeenCalledWith(`did:scid:coasys:1:${SCID.scid}`, 'offer-string');
    const posts = seen.filter((r) => r.method === 'POST');
    expect(posts.map((r) => r.url)).toEqual([
      `https://store.test${offersPath(SCID.scid)}`,
      `https://store.test/v1/logs/${SCID.scid}/events`,
    ]);
    expect(posts[0].headers['X-Coasys-Request']).toBeUndefined();
    expect(posts[1].headers['X-Coasys-Request']).toBe('hdr-POST');
    expect(JSON.parse(posts[1].body!)).toEqual({ events: [{ add: true }] });
    expect(executor.hostJoinStatus).toHaveBeenCalledWith('j1');
  });

  it('takes a claim that is already there at once, and only then asks the store to wait for a change', async () => {
    const lists = (seen: { method: string; url: string }[]) =>
      seen.filter((r) => r.method === 'GET' && r.url.includes('/v1/offers/')).map((r) => new URL(r.url).search);
    const there = claimingStore({ state: 'claimed', claim: {} });
    await addHostedDevice(await deps(there.store, fakeExecutor().executor, ops()));
    expect(lists(there.seen)).toEqual(['']);

    let t = 0;
    const open = claimingStore({ state: 'open' });
    const late = { ...(await deps(open.store, fakeExecutor().executor, ops())), now: () => (t += 10_000) };
    await expect(addHostedDevice({ ...late, timeoutMs: 60_000 })).rejects.toThrow('did not answer in time');
    expect(lists(open.seen).slice(0, 3)).toEqual(['', '?wait=8', '?wait=8']);
  });

  it('does not give the master key to the host: the join call carries the offer string only', async () => {
    const { store } = claimingStore({ state: 'claimed', claim: {} });
    const { executor } = fakeExecutor();
    await addHostedDevice(await deps(store, executor, ops()));
    expect(vi.mocked(executor.hostJoin).mock.calls[0]).toEqual([`did:scid:coasys:1:${SCID.scid}`, 'offer-string']);
  });

  it('adds nothing when the claim does not check', async () => {
    const { store, seen } = claimingStore({ state: 'claimed', claim: {} });
    const { executor } = fakeExecutor();
    const join = ops({
      checkClaim: vi.fn(() => {
        throw { code: 'BadClaim', reason: 'the claim does not cover the offer' };
      }) as never,
    });
    await expect(addHostedDevice(await deps(store, executor, join))).rejects.toMatchObject({ code: 'BadClaim' });
    expect(join.signAdd).not.toHaveBeenCalled();
    expect(seen.filter((r) => r.url.endsWith('/events'))).toEqual([]);
  });

  it('refuses a host that takes no one, or is full, before touching the store', async () => {
    const { store, seen } = claimingStore({ state: 'open' });
    for (const info of [
      { multiUser: false, signup: false, name: 'h', runByCoasys: false, full: false },
      { multiUser: true, signup: true, name: 'h', runByCoasys: false, full: true },
    ]) {
      const { executor } = fakeExecutor();
      vi.mocked(executor.hostInfo).mockResolvedValue(info as never);
      await expect(addHostedDevice(await deps(store, executor, ops()))).rejects.toBeInstanceOf(HostJoinError);
    }
    expect(seen).toEqual([]);
  });

  it('gives up when the host never claims, and when it reports failed', async () => {
    let t = 0;
    const waiting = claimingStore({ state: 'open' });
    const { executor } = fakeExecutor();
    await expect(
      addHostedDevice({ ...(await deps(waiting.store, executor, ops())), now: () => (t += 40_000), timeoutMs: 60_000 }),
    ).rejects.toThrow('did not answer in time');

    const claimed = claimingStore({ state: 'claimed', claim: {} });
    const failing = fakeExecutor();
    vi.mocked(failing.executor.hostJoinStatus).mockResolvedValue({ state: 'failed', reason: 'disk full' } as never);
    await expect(addHostedDevice(await deps(claimed.store, failing.executor, ops()))).rejects.toThrow('disk full');
  });

  it('zeroes the master key after every unseal', async () => {
    const { store } = claimingStore({ state: 'claimed', claim: {} });
    const { executor } = fakeExecutor();
    const held: Uint8Array[] = [];
    const join = ops({
      openNodeOffer: vi.fn((master: { secret: Uint8Array }) => {
        held.push(master.secret);
        return { signedOffer: OFFER, offerString: 's' };
      }) as never,
      signAdd: vi.fn((master: { secret: Uint8Array }) => {
        held.push(master.secret);
        return { add: true };
      }) as never,
    });
    await addHostedDevice(await deps(store, executor, join));
    expect(held).toHaveLength(2);
    for (const secret of held) expect(secret.every((b) => b === 0)).toBe(true);
  });
});
