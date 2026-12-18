/**
 * The desktop's host: the custody service as the identity, this computer and the account's servers
 * as places, and the shell's executor as the base app reads it.
 */
import { type Ad4mCustodyHost, readCustody } from '@we/backend-ad4m';
import { describe, expect, it, vi } from 'vitest';

import type { BackendConnector } from '../src/shared/backend';
import type { BaseExecutorState } from '../src/shared/platform/baseHost';
import {
  bridgedExecutor,
  custodyIdentitySource,
  desktopBaseHost,
  type DesktopServers,
  type ExecutorBridge,
  serverUnreachable,
  shellRefusal,
  THIS_COMPUTER_CONNECTION,
  WORDS_HERE_OFF,
} from '../src/shared/platform/desktopBaseHost';

const DID = 'did:scid:coasys:1:QmTestIdentity';
const local = { initialize: async () => ({}) } as unknown as BackendConnector;

function custody(over: Partial<Ad4mCustodyHost> = {}): Ad4mCustodyHost {
  return {
    open: vi.fn(async () => 'done' as const),
    publicState: async () => ({
      did: DID,
      holdsMaster: { index: 0 },
      unlock: 'os',
      devices: [{ keyId: 'k1', name: 'Test computer', kind: 'desktop-app', holdsMaster: true }],
    }),
    ...over,
  } as Ad4mCustodyHost;
}

function servers(list: { address: string; name: string }[]): DesktopServers & { chosen: (string | null)[] } {
  const chosen: (string | null)[] = [];
  return {
    chosen,
    list: async () => ({ servers: list, serving: null }),
    add: async (server) => void list.push(server),
    choose: async (address) => void chosen.push(address),
  };
}

const unlocked = async () => ({ hasAgent: true, unlocked: true });
const source = (service = custody(), readAgent = unlocked) => custodyIdentitySource(service, readCustody, readAgent);

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('the custody identity source', () => {
  it("reads the custody service's state", async () => {
    const view = await source().state();
    expect(view.did).toBe(DID);
    expect(view.holdsMaster).toBe(true);
    expect(view.devices).toEqual([{ keyId: 'k1', name: 'Test computer', kind: 'desktop-app', holdsMaster: 'yes' }]);
  });

  it("opens each door on the custody service's own step", () => {
    const { doors } = source();
    expect(doors.make).toEqual({ step: { kind: 'create' } });
    expect(doors.link).toEqual({ step: { kind: 'show-code' } });
    expect(doors.words).toEqual({ step: { kind: 'restore' } });
  });

  it('closes the 12 words door where the service takes no words, and says why', () => {
    expect(source(custody({ takesWords: false })).doors.words).toEqual({
      step: null,
      note: WORDS_HERE_OFF,
    });
  });

  it("runs a step in the service's window, and refuses a phone's join", async () => {
    const service = custody();
    const identity = source(service);
    expect(await identity.open({ kind: 'create' })).toBe('done');
    expect(service.open).toHaveBeenCalledWith({ kind: 'create' });
    expect(await identity.open({ kind: 'join' })).toBe('failed');
    expect(service.open).toHaveBeenCalledTimes(1);
  });

  it("says why the service could not be read, without the shell's wrapping", async () => {
    const refused = custody({
      publicState: async () => {
        throw new Error(
          "Error invoking remote method 'identity-public-state': Error: the custody service is not running",
        );
      },
    });
    await expect(source(refused).state()).rejects.toThrow(/^the custody service is not running$/);
  });

  it.each([
    [{ hasAgent: false, unlocked: false }, 'create-account'],
    [{ hasAgent: true, unlocked: false }, 'sign-in'],
    [{ hasAgent: true, unlocked: true }, null],
  ])("asks for what the doors need first of this computer's agent %o", async (agent, needs) => {
    expect(await source(custody(), async () => agent).signInFirst?.()).toBe(needs);
  });

  it('says a computer whose agent cannot be read is not answering, with nothing of why', async () => {
    const identity = source(custody(), async () => Promise.reject(new Error('WebSocket closed (1006)')));
    await expect(identity.signInFirst?.()).rejects.toThrow(/^This computer isn't answering yet\.$/);
  });
});

describe('shellRefusal', () => {
  it("drops Electron's wrapping and keeps any other message as it is", () => {
    expect(shellRefusal(new Error("Error invoking remote method 'executor-start': Error: it stopped"))).toBe(
      'it stopped',
    );
    expect(shellRefusal(new Error("Error invoking remote method 'x': TypeError: bad"))).toBe('TypeError: bad');
    expect(shellRefusal('the identity store is locked')).toBe('the identity store is locked');
  });
});

describe('the desktop host', () => {
  it('has an identity only with a custody service, and an executor only where the shell reports one', () => {
    const bare = desktopBaseHost({ readCustody, readAgent: unlocked, local });
    expect(bare.kind).toBe('computer');
    expect(bare.identity).toBeUndefined();
    expect(bare.executor).toBeUndefined();
    const full = desktopBaseHost({
      readCustody,
      readAgent: unlocked,
      local,
      custody: custody(),
      executor: { state: () => ({ phase: 'ready' }), subscribe: () => () => {}, start: async () => {} },
    });
    expect(full.identity).toBeDefined();
    expect(full.executor?.state()).toEqual({ phase: 'ready' });
  });

  it("offers this computer, then the account's servers by name", async () => {
    expect(await desktopBaseHost({ readCustody, readAgent: unlocked, local }).connections()).toEqual([
      THIS_COMPUTER_CONNECTION,
    ]);
    const host = desktopBaseHost({
      readCustody,
      readAgent: unlocked,
      local,
      servers: servers([
        { address: 'https://one.example', name: 'Test server' },
        { address: 'https://two.example', name: '' },
      ]),
    });
    expect(await host.connections()).toEqual([
      THIS_COMPUTER_CONNECTION,
      {
        id: 'server:https://one.example',
        kind: 'server',
        label: 'Test server',
        detail: 'https://one.example',
        address: 'https://one.example',
      },
      {
        id: 'server:https://two.example',
        kind: 'server',
        label: 'https://two.example',
        detail: 'https://two.example',
        address: 'https://two.example',
      },
    ]);
  });

  it('adds a host by its address to the account as a server, and lists it', async () => {
    const record = servers([]);
    const host = desktopBaseHost({ readCustody, readAgent: unlocked, local, servers: record });
    const row = await host.hosted!.addByAddress('Host.Example');
    expect(row).toEqual({
      id: 'server:https://host.example',
      kind: 'server',
      label: 'host.example',
      detail: 'https://host.example',
      address: 'https://host.example',
    });
    expect((await host.connections()).map((c) => c.id)).toEqual(['this-device', 'server:https://host.example']);
    await expect(host.hosted!.addByAddress('http://host.example')).rejects.toThrow(
      'Use an address that starts with https://.',
    );
  });

  it('adds a host with a path under the origin the desktop server list stores', async () => {
    const host = desktopBaseHost({ readCustody, readAgent: unlocked, local, servers: servers([]) });
    const row = await host.hosted!.addByAddress('https://host.example/team');
    expect(row.id).toBe('server:https://host.example');
    expect((await host.connections()).map((c) => c.id)).toContain(row.id);
  });

  it('offers no address entry where the shell takes no server from the base app', () => {
    expect(desktopBaseHost({ readCustody, readAgent: unlocked, local }).hosted).toBeUndefined();
  });

  it('reads the hosting index through its own fetch', async () => {
    const fetched: string[] = [];
    const host = desktopBaseHost({
      readCustody,
      readAgent: unlocked,
      local,
      servers: servers([]),
      index: 'https://index.test',
      directory: {
        fetch: (async (url: string) => {
          fetched.push(url);
          return new Response('[]');
        }) as never,
        timers: { setTimeout, clearTimeout },
      },
    });
    expect(await host.hosted!.directory()).toEqual({ state: 'listed', hosts: [] });
    expect(fetched).toEqual(['https://index.test/hosts']);
  });

  /*
    The shell's record of who serves the account is what the local connector reads: it brings this
    computer's executor up, then signs in to the chosen server with this computer's device key (see
    `createLocalAd4mConnector`). So both rows are the one connector, and what differs is the record.
  */
  const kept = () => servers([{ address: 'https://one.example', name: 'Test server' }]);
  const hostWith = (record: DesktopServers) =>
    desktopBaseHost({ readCustody, readAgent: unlocked, local, servers: record });

  it('records a picked server, and connects it through the local connector', async () => {
    const record = kept();
    const host = hostWith(record);
    const [, server] = await host.connections();
    expect(await host.connector(server, { chosen: true })).toBe(local);
    expect(record.chosen).toEqual(['https://one.example']);
  });

  it('records a picked This computer as no server', async () => {
    const record = kept();
    const host = hostWith(record);
    const [here] = await host.connections();
    expect(await host.connector(here, { chosen: true })).toBe(local);
    expect(record.chosen).toEqual([null]);
  });

  // Settings → "serve from my host" records the server and reloads: the resume must not undo it.
  it.each([undefined, {}, { chosen: false }])('records nothing on a resume (%o)', async (how) => {
    const record = kept();
    const host = hostWith(record);
    for (const connection of await host.connections()) {
      expect(await host.connector(connection, how)).toBe(local);
    }
    expect(record.chosen).toEqual([]);
  });

  it('connects a picked row where the shell keeps no servers', async () => {
    const host = desktopBaseHost({ readCustody, readAgent: unlocked, local });
    const [here] = await host.connections();
    expect(await host.connector(here, { chosen: true })).toBe(local);
  });
});

describe('serverUnreachable', () => {
  it('is a failure for want of a network', () => {
    expect(serverUnreachable(new TypeError('Failed to fetch'))).toBe(true);
    expect(serverUnreachable({ status: 503 })).toBe(true);
    expect(serverUnreachable(new Error('connect ECONNREFUSED'))).toBe(true);
    expect(serverUnreachable('WebSocket closed')).toBe(true);
  });

  it('is not an answer that refused', () => {
    expect(serverUnreachable(new Error('Invalid token'))).toBe(false);
    expect(serverUnreachable({ status: 401 })).toBe(false);
    expect(serverUnreachable(null)).toBe(false);
  });
});

describe('bridgedExecutor', () => {
  function bridge() {
    let listener: ((s: BaseExecutorState) => void) | null = null;
    let answer!: (s: unknown) => void;
    let refuse!: (e: unknown) => void;
    let started!: (s: unknown) => void;
    const b: ExecutorBridge & {
      push(s: BaseExecutorState): void;
      answer(s: unknown): void;
      refuse(e: unknown): void;
      started(s: unknown): void;
    } = {
      // The shell's answer is untyped on the wire; the bridge reads whatever arrives.
      state: () =>
        new Promise<unknown>((res, rej) => {
          answer = res;
          refuse = rej;
        }) as Promise<BaseExecutorState>,
      onState: (l) => ((listener = l), () => (listener = null)),
      start: vi.fn(() => new Promise((res) => (started = res))),
      push: (s) => listener?.(s),
      answer: (s) => answer(s),
      refuse: (e) => refuse(e),
      started: (s) => started(s),
    };
    return b;
  }

  it("is starting until the shell's first answer, then the answer", async () => {
    const b = bridge();
    const executor = bridgedExecutor(b);
    const seen: BaseExecutorState[] = [];
    executor.subscribe((s) => seen.push(s));
    expect(executor.state()).toEqual({ phase: 'starting' });
    b.answer({ phase: 'failed', reason: "Couldn't read the startup settings." });
    await tick();
    expect(executor.state()).toEqual({ phase: 'failed', reason: "Couldn't read the startup settings." });
    expect(seen).toEqual([executor.state()]);
  });

  it('keeps that a failed executor ran and stopped, and only a true stopped', async () => {
    const b = bridge();
    const executor = bridgedExecutor(b);
    b.push({ phase: 'failed', reason: 'It was stopped outside the app.', stopped: true });
    expect(executor.state()).toEqual({ phase: 'failed', reason: 'It was stopped outside the app.', stopped: true });
    b.push({ phase: 'failed', reason: 'x', stopped: 'yes' } as never);
    expect(executor.state()).toEqual({ phase: 'failed', reason: 'x' });
  });

  it('drops an answer that a change it heard first is newer than', async () => {
    const b = bridge();
    const executor = bridgedExecutor(b);
    b.push({ phase: 'ready' });
    b.answer({ phase: 'starting' });
    await tick();
    expect(executor.state()).toEqual({ phase: 'ready' });
  });

  it('reads an answer it cannot make out, or a bridge that failed, as a failure', async () => {
    const odd = bridge();
    const a = bridgedExecutor(odd);
    odd.answer({ phase: 'sleeping' });
    await tick();
    expect(a.state()).toEqual({ phase: 'failed', reason: 'Something went wrong.' });

    const broken = bridge();
    const b = bridgedExecutor(broken);
    broken.refuse(new Error('No handler for executor-state'));
    await tick();
    expect(b.state()).toEqual({ phase: 'failed', reason: 'No handler for executor-state' });
  });

  it('starts again: starting at once, then what the start answered unless the shell has said since', async () => {
    const b = bridge();
    const executor = bridgedExecutor(b);
    b.answer({ phase: 'failed', reason: 'x' });
    await tick();

    const first = executor.start();
    expect(executor.state()).toEqual({ phase: 'starting' });
    b.started({ phase: 'starting' });
    await first;
    expect(b.start).toHaveBeenCalledTimes(1);
    expect(executor.state()).toEqual({ phase: 'starting' });

    const second = executor.start();
    b.push({ phase: 'ready' });
    b.started({ phase: 'starting' });
    await second;
    expect(executor.state()).toEqual({ phase: 'ready' });
  });

  it('stops telling a listener once it unsubscribes', async () => {
    const b = bridge();
    const executor = bridgedExecutor(b);
    const listener = vi.fn();
    const off = executor.subscribe(listener);
    off();
    b.push({ phase: 'ready' });
    expect(listener).not.toHaveBeenCalled();
  });
});
