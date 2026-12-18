/**
 * baseStore: the app before a session, over a host of fakes — the order it asks things in (the
 * device's own backend, the identity, the first run, the connection), what it remembers, and how a
 * place that cannot be reached comes back as the offline state.
 */
import type { IdentityChangeOutcome, IdentityCustodyView } from '@we/backend-shared';
import { solidReactivity } from '@we/reactivity-solid';
import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createHostedSignIn, createHostSessions, type HostedPort } from '../src/shared/connect';
import { createCredential, type Credential } from '../src/shared/credential';
import type {
  BaseConnection,
  BaseExecutorState,
  BaseHandOff,
  BaseHost,
  BaseIdentitySource,
  BaseIdentityStep,
} from '../src/shared/platform/baseHost';
import type { BaseHosted } from '../src/shared/platform/baseHost';
import { createTestPlatform, type TestPlatform } from '../src/shared/platform/testPlatform';
import {
  BASE_CONNECTION_KEY,
  type BaseStore,
  type BaseStoreOptions,
  createBaseStore,
} from '../src/shared/stores/BaseStore';
import { START_NOW_HERE_KEY } from '../src/shared/stores/IdentityStore';

const DID = 'did:scid:coasys:1:QmTestIdentity';
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};
async function until(check: () => boolean, ms = 2_000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 5))) if (check()) return;
  throw new Error('timed out waiting');
}

const view = (over: Partial<IdentityCustodyView> = {}): IdentityCustodyView => ({
  did: null,
  holdsMaster: false,
  unlock: null,
  blocked: null,
  devices: [],
  endedHolders: [],
  requests: [],
  masterWaiting: false,
  recordOwed: false,
  encMismatch: false,
  anotherCopy: false,
  pending: null,
  unsent: false,
  masterLeft: false,
  ...over,
});

const HERE: BaseConnection = { id: 'this-device', kind: 'this-device', label: 'This computer', detail: 'Here' };
const SERVER: BaseConnection = { id: 'server:a', kind: 'server', label: 'Test server', detail: 'https://a.test' };

/** A platform that already remembers `seed`. */
function platformWith(seed: Record<string, string> = {}): TestPlatform {
  const platform = createTestPlatform();
  for (const [key, value] of Object.entries(seed)) platform.storage.setItem(key, value);
  return platform;
}

/** An identity source whose state the test sets, and whose steps it answers. */
function fakeIdentity(
  initial: IdentityCustodyView,
  answer: (step: BaseIdentityStep) => IdentityChangeOutcome = () => 'done',
) {
  let state = initial;
  const opened: BaseIdentityStep[] = [];
  const source: BaseIdentitySource = {
    state: vi.fn(async () => state),
    doors: {
      make: { step: { kind: 'create' } },
      link: { step: { kind: 'show-code' } },
      words: { step: null, note: 'No words here.' },
    },
    open: async (step) => {
      opened.push(step);
      return answer(step);
    },
  };
  return { source, opened, set: (next: IdentityCustodyView) => (state = next) };
}

/** A backend this device runs, whose state the test moves. */
function fakeExecutor(initial: BaseExecutorState) {
  let state = initial;
  const listeners = new Set<(s: BaseExecutorState) => void>();
  const starts: number[] = [];
  return {
    executor: {
      state: () => state,
      subscribe: (l: (s: BaseExecutorState) => void) => (listeners.add(l), () => listeners.delete(l)),
      start: async () => void starts.push(Date.now()),
    },
    starts,
    move(next: BaseExecutorState) {
      state = next;
      for (const l of listeners) l(next);
    },
  };
}

function host(over: Partial<BaseHost> = {}): BaseHost {
  return {
    kind: 'computer',
    connections: async () => [HERE, SERVER],
    connector: async () => {
      throw new Error('not used: the test hands off through onHandOff');
    },
    ...over,
  };
}

let dispose: (() => void) | null = null;
afterEach(() => {
  dispose?.();
  dispose = null;
});

function make(
  h: BaseHost,
  options: Partial<BaseStoreOptions> & { platform?: TestPlatform; credential?: Credential } = {},
) {
  const handedOff: BaseConnection[] = [];
  const hows: BaseHandOff[] = [];
  const platform = options.platform ?? createTestPlatform();
  let store!: BaseStore;
  createRoot((d) => {
    dispose = d;
    store = createBaseStore(h, {
      reactivity: solidReactivity,
      brand: { name: 'Test', mark: '' },
      onHandOff: async (c, how) => {
        handedOff.push(c);
        hows.push(how);
      },
      identityRetryMs: 1,
      ...options,
      platform,
    });
  });
  return { store, handedOff, hows, platform };
}

describe('baseStore, the order of things', () => {
  it('asks nothing until the device backend is up, and says why it failed', async () => {
    const own = fakeExecutor({ phase: 'starting' });
    const identity = fakeIdentity(view());
    const { store } = make(host({ executor: own.executor, identity: identity.source }));
    await flush();
    expect(store.stage()).toBe('starting');
    expect(identity.source.state).not.toHaveBeenCalled();

    own.move({ phase: 'failed', reason: 'The executor refused its settings.' });
    await flush();
    expect(store.stage()).toBe('failed');
    expect(store.executorReason()).toBe('The executor refused its settings.');

    await store.retry();
    expect(own.starts).toHaveLength(1);
    expect(store.stage()).toBe('starting');

    own.move({ phase: 'ready' });
    await until(() => store.stage() === 'first-run');
    expect(identity.source.state).toHaveBeenCalled();
  });

  it('asks the first run on a device that keeps no identity, and never on one that does', async () => {
    const none = make(host({ identity: fakeIdentity(view()).source }));
    await until(() => none.store.stage() === 'first-run');
    dispose?.();

    const some = make(host({ identity: fakeIdentity(view({ did: DID, holdsMaster: true, unlock: 'os' })).source }));
    await until(() => some.store.stage() === 'connect');
    expect(some.store.did()).toBe(DID);
    expect(some.store.keepsLine()).toBe('On this computer, protected by your device login');
  });

  it('asks no first run where the device keeps no identity source (a browser)', async () => {
    const { store } = make(host({ kind: 'browser' }));
    await until(() => store.stage() === 'connect');
    expect(store.doors().make.open).toBe(false);
    expect(store.doors().make.note).toBe('Not available on this browser.');
  });

  it('reads an identity source that is still starting again, then says it could not', async () => {
    let calls = 0;
    const source: BaseIdentitySource = {
      ...fakeIdentity(view()).source,
      state: async () => {
        calls += 1;
        if (calls < 3) throw new Error('not up yet');
        return view({ did: DID });
      },
    };
    const ok = make(host({ identity: source }), { identityAttempts: 5 });
    await until(() => ok.store.stage() === 'connect');
    expect(calls).toBe(3);
    dispose?.();

    const never: BaseIdentitySource = { ...source, state: async () => Promise.reject(new Error('custody is down')) };
    const failed = make(host({ identity: never }), { identityAttempts: 2 });
    await until(() => failed.store.error() !== '');
    expect(failed.store.error()).toBe("Couldn't read your identity: custody is down");
  });
});

describe('baseStore, a host that must be signed in to first', () => {
  it('reads it again after the backend restarts, which locks it', async () => {
    const own = fakeExecutor({ phase: 'ready' });
    let needs: 'sign-in' | null = null;
    const source: BaseIdentitySource = { ...fakeIdentity(view()).source, signInFirst: async () => needs };
    const { store } = make(host({ executor: own.executor, identity: source }));
    await until(() => store.stage() === 'first-run');
    expect(store.signInFirst()).toBe('');
    expect(store.doors().make.open).toBe(true);

    needs = 'sign-in';
    own.move({ phase: 'failed', reason: 'It was stopped outside the app.', stopped: true });
    own.move({ phase: 'ready' });
    await until(() => store.signInFirst() === 'sign-in');
    expect(store.stage()).toBe('first-run');
    expect(store.doors().make).toEqual({ open: false, note: 'Sign in first.' });
  });

  it('goes to this computer to sign in, without counting that as "Skip for now"', async () => {
    const source: BaseIdentitySource = { ...fakeIdentity(view()).source, signInFirst: async () => 'create-account' };
    const { store, handedOff, platform } = make(host({ identity: source }));
    await until(() => store.stage() === 'first-run');
    await store.signIn();
    expect(handedOff).toEqual([HERE]);
    expect(store.stage()).toBe('session');
    expect(platform.storage.getItem(START_NOW_HERE_KEY)).toBeNull();
  });
});

describe('baseStore, the first run', () => {
  it('opens a door on the host and reads the identity again however the step ended', async () => {
    const identity = fakeIdentity(view());
    const { store } = make(host({ identity: identity.source }));
    await until(() => store.stage() === 'first-run');
    identity.set(view({ did: DID, holdsMaster: true, unlock: 'os' }));
    expect(await store.makeIdentity()).toBe('done');
    expect(identity.opened).toEqual([{ kind: 'create' }]);
    await until(() => store.stage() === 'connect');
    expect(store.lastOutcome()).toBe('done');
  });

  it('stays on the first run when a step was cancelled', async () => {
    const identity = fakeIdentity(view(), () => 'cancelled');
    const { store } = make(host({ identity: identity.source }));
    await until(() => store.stage() === 'first-run');
    expect(await store.linkIdentity()).toBe('cancelled');
    expect(identity.opened).toEqual([{ kind: 'show-code' }]);
    expect(store.stage()).toBe('first-run');
    expect(store.busy()).toBe(false);
  });

  it('opens nothing for a door the host keeps closed, and says why', async () => {
    const identity = fakeIdentity(view());
    const { store } = make(host({ identity: identity.source }));
    await until(() => store.stage() === 'first-run');
    expect(store.doors().words).toEqual({ open: false, note: 'No words here.' });
    expect(await store.useWords()).toBe('failed');
    expect(identity.opened).toEqual([]);
    expect(store.error()).toBe('No words here.');
  });

  it('names an identity a failed step made and could not publish, and forgets it once published', async () => {
    let publishes = false;
    const identity = fakeIdentity(view(), () => {
      // The custody service kept the identity it made, then the publish failed; the next one gets out.
      identity.set(publishes ? view({ did: DID, holdsMaster: true }) : view({ pending: DID }));
      return publishes ? 'done' : 'failed';
    });
    const { store } = make(host({ identity: identity.source }));
    await until(() => store.stage() === 'first-run');
    expect(store.unpublished()).toBe('');
    expect(await store.makeIdentity()).toBe('failed');
    // Still the first run (no identity speaks for this device yet), but not "nothing changed".
    expect(store.stage()).toBe('first-run');
    expect(store.lastOutcome()).toBe('failed');
    expect(store.unpublished()).toBe(DID);

    // The next step publishes it, and the identity is read again.
    publishes = true;
    await store.linkIdentity();
    expect(store.unpublished()).toBe('');
  });

  it('closes making one where custody says no change can be made, and leaves the others', async () => {
    const identity = fakeIdentity(view({ blocked: 'The custody service is locked.' }));
    const { store } = make(host({ identity: identity.source }));
    await until(() => store.stage() === 'first-run');
    expect(store.doors().make).toEqual({ open: false, note: 'The custody service is locked.' });
    expect(store.doors().link.open).toBe(true);
  });

  /*
    Lal's P2 on #438: an identity that could not be read is not "no identity". The first run is not
    offered for it; the reason is shown and "Try again" reads it again.
  */
  it('offers no first run for an identity it could not read, and reads it again on "Try again"', async () => {
    const identity = fakeIdentity(view({ did: DID }));
    const state = identity.source.state as ReturnType<typeof vi.fn>;
    state.mockRejectedValueOnce(new Error('This phone cannot reach your identity store: StoreDown'));
    const { store } = make(host({ kind: 'phone', identity: identity.source }), { identityAttempts: 1 });
    await until(() => store.stage() === 'connect');
    expect(store.error()).toBe("Couldn't read your identity: This phone cannot reach your identity store: StoreDown");
    await store.retry();
    await until(() => store.error() === '');
    expect(store.stage()).toBe('connect');
    expect(state).toHaveBeenCalledTimes(2);
  });

  it('remembers "Skip for now" for the whole device, and asks no first run after it', async () => {
    const platform = createTestPlatform();
    const first = make(host({ identity: fakeIdentity(view()).source }), { platform });
    await until(() => first.store.stage() === 'first-run');
    await first.store.startNow();
    expect(platform.storage.getItem(START_NOW_HERE_KEY)).toBe('1');
    expect(first.store.stage()).toBe('connect');
    dispose?.();

    const again = make(host({ identity: fakeIdentity(view()).source }), { platform });
    await until(() => again.store.stage() === 'connect');
  });

  it('asks no first run where the host says it was put off (the phone join page\'s "Not now")', async () => {
    const source = { ...fakeIdentity(view()).source, skipped: () => true };
    const { store } = make(host({ identity: source }));
    await until(() => store.stage() === 'connect');
  });

  it('ignores a stored skip where hosts are added: a phone with no identity always lands on the first run', async () => {
    const platform = createTestPlatform();
    platform.storage.setItem(START_NOW_HERE_KEY, '1');
    const hosts = fakeHosts(['https://a.example']);
    const source = { ...fakeIdentity(view()).source, skipped: () => true };
    const { store } = make(
      host({ kind: 'phone', identity: source, hosts: hosts.list, connections: hosts.connections }),
      { platform },
    );
    await until(() => store.stage() === 'first-run');
    expect(store.canAddHosts()).toBe(true);
    // Settings stays reachable from the first run.
    store.openPage('settings');
    expect(store.page()).toBe('settings');
  });

  it('sends "Choose a host to connect to" back to the first run while the identity is not set up', async () => {
    const hosts = fakeHosts(['https://a.example']);
    const { store } = make(
      host({ kind: 'phone', identity: fakeIdentity(view()).source, hosts: hosts.list, connections: hosts.connections }),
    );
    await until(() => store.stage() === 'first-run');
    store.openPage('settings');
    store.openPage('devices');
    await store.showConnections();
    expect(store.page()).toBe('');
    expect(store.stage()).toBe('first-run');
  });
});

describe('baseStore, the connection', () => {
  it('hands off the one chosen and remembers it', async () => {
    const { store, handedOff, platform } = make(host());
    await until(() => store.stage() === 'connect');
    expect(store.connections().map((c) => [c.id, c.icon])).toEqual([
      ['this-device', 'laptop'],
      ['server:a', 'hard-drives'],
    ]);
    await store.choose('server:a');
    expect(handedOff).toEqual([SERVER]);
    expect(store.stage()).toBe('session');
    expect(platform.storage.getItem(BASE_CONNECTION_KEY)).toBe('server:a');
  });

  it('goes straight to a remembered connection, unless the person asks to see the choice', async () => {
    const platform = platformWith({ [BASE_CONNECTION_KEY]: 'this-device' });
    const { store, handedOff } = make(host(), { platform });
    await until(() => store.stage() === 'session');
    expect(handedOff).toEqual([HERE]);
    expect(store.connections().find((c) => c.id === 'this-device')?.chosen).toBe(true);
  });

  /*
    A browser already signed in before the app asked anything before a session: it has chosen, though
    nothing is remembered here. Without this, every such browser (and WE's live end-to-end suites,
    which sign a browser in as the Coasys Connect page leaves it) would be asked where to connect.
  */
  it('goes straight to the place the device is already signed in to, when none was chosen here', async () => {
    const { store, handedOff, platform } = make(host({ signedInTo: () => 'server:a' }));
    await until(() => store.stage() === 'session');
    expect(handedOff).toEqual([SERVER]);
    expect(platform.storage.getItem(BASE_CONNECTION_KEY)).toBe('server:a');
  });

  it('keeps the place chosen here over one the device is signed in to', async () => {
    const platform = platformWith({ [BASE_CONNECTION_KEY]: 'this-device' });
    const { store, handedOff } = make(host({ signedInTo: () => 'server:a' }), { platform });
    await until(() => store.stage() === 'session');
    expect(handedOff).toEqual([HERE]);
  });

  it('asks where to connect when the device is signed in nowhere it is offered', async () => {
    for (const signedInTo of [() => null, () => 'elsewhere']) {
      const { store, handedOff } = make(host({ signedInTo }));
      await until(() => store.stage() === 'connect');
      expect(handedOff).toEqual([]);
      dispose?.();
    }
  });

  it('takes the first place offered where the deployment draws no choice', async () => {
    const { store, handedOff } = make(host(), { takeFirst: true });
    await until(() => store.stage() === 'session');
    expect(handedOff).toEqual([HERE]);
  });

  it('shows the offline state for a remote place with no network, but connects here', async () => {
    const { store, handedOff } = make(host({ online: () => false }));
    await until(() => store.stage() === 'connect');
    await store.choose('server:a');
    expect(store.stage()).toBe('offline');
    expect(store.offlineReason()).toBe('This computer is offline.');
    expect(handedOff).toEqual([]);
    await store.choose('this-device');
    expect(handedOff).toEqual([HERE]);
  });

  it('comes back offline when the host says the place could not be reached, else as an error', async () => {
    const unreachable = Object.assign(new Error('Failed to fetch'), { unreachable: true });
    const failures: unknown[] = [unreachable, new Error('Refused: wrong token')];
    const { store } = make(host({ isUnreachable: (e) => (e as { unreachable?: boolean }).unreachable === true }), {
      onHandOff: async () => {
        throw failures.shift();
      },
    });
    await until(() => store.stage() === 'connect');
    await store.choose('server:a');
    expect(store.stage()).toBe('offline');
    expect(store.offlineReason()).toBe("Can't reach Test server.");

    // "Try again" reaches the same place again.
    await store.retry();
    expect(store.stage()).toBe('connect');
    expect(store.error()).toBe('Refused: wrong token');
  });

  /*
    Lal's P2 on #438: the host asks a remembered place first, so that a relaunch whose place is gone
    lands on the offline state. A person choosing a place from the list is not resuming, and the host
    is told so (the browser then opens its sign-in for that host).
  */
  it('tells the host a place was chosen by the person, and not when it resumes or tries again', async () => {
    const calls: [string, boolean][] = [];
    const unreachable = Object.assign(new Error('Failed to fetch'), { unreachable: true });
    const { store } = make(host({ isUnreachable: (e) => (e as { unreachable?: boolean }).unreachable === true }), {
      platform: platformWith({ [BASE_CONNECTION_KEY]: 'server:a' }),
      onHandOff: async (c, how) => {
        calls.push([c.id, how?.chosen === true]);
        if (!how?.chosen) throw unreachable;
      },
    });
    await until(() => store.stage() === 'offline');
    await store.retry();
    expect(store.stage()).toBe('offline');
    await store.showConnections();
    await store.choose('server:a');
    expect(store.stage()).toBe('session');
    expect(calls).toEqual([
      ['server:a', false],
      ['server:a', false],
      ['server:a', true],
    ]);
  });

  it('tries the chosen place again as the device comes back online, and stops listening with its owner', async () => {
    let online = false;
    const platform = createTestPlatform();
    const { store, handedOff } = make(host({ online: () => online }), { platform });
    await until(() => store.stage() === 'connect');
    await store.choose('server:a');
    expect(store.stage()).toBe('offline');

    online = true;
    platform.emit('online', new Event('online'));
    await until(() => store.stage() === 'session');
    expect(handedOff).toEqual([SERVER]);

    expect(platform.listeners('online')).toBe(1);
    dispose?.();
    expect(platform.listeners('online')).toBe(0);
  });

  /*
    A pick made with no network is handed off later, by coming back online or by "Try again". That
    hand-off still carries the person's choice: without it the desktop records nothing, and the session
    opens on whichever server was recorded before.
  */
  for (const [later, go] of [
    ['coming back online', (_: BaseStore, platform: TestPlatform) => platform.emit('online', new Event('online'))],
    ['"Try again"', (store: BaseStore) => void store.retry()],
  ] as const) {
    it(`hands off a place picked offline as chosen, on ${later}, and only once`, async () => {
      let online = false;
      const { store, handedOff, hows, platform } = make(host({ online: () => online }));
      await until(() => store.stage() === 'connect');
      await store.choose('server:a');
      expect(store.stage()).toBe('offline');
      expect(handedOff).toEqual([]);

      online = true;
      go(store, platform);
      await until(() => store.stage() === 'session');
      expect(handedOff).toEqual([SERVER]);
      expect(hows).toEqual([{ chosen: true }]);

      // The pick has been handed off: reaching the same place again is not choosing it again.
      store.handBack("Can't reach Test server.");
      await store.retry();
      expect(hows).toEqual([{ chosen: true }, {}]);
    });
  }

  it('resumes a place after a reload without calling it chosen', async () => {
    const first = make(host());
    await until(() => first.store.stage() === 'connect');
    await first.store.choose('server:a');
    expect(first.hows).toEqual([{ chosen: true }]);
    dispose?.();

    const again = make(host(), { platform: first.platform });
    await until(() => again.store.stage() === 'session');
    expect(again.handedOff).toEqual([SERVER]);
    expect(again.hows).toEqual([{}]);
  });

  it('keeps a pick made offline through a reload, until it is handed off', async () => {
    const first = make(host({ online: () => false }));
    await until(() => first.store.stage() === 'connect');
    await first.store.choose('server:a');
    dispose?.();

    // Reopened still offline: nothing is handed off, and the pick is not used up.
    const still = make(host({ online: () => false }), { platform: first.platform });
    await until(() => still.store.stage() === 'offline');
    expect(still.handedOff).toEqual([]);
    dispose?.();

    const back = make(host(), { platform: first.platform });
    await until(() => back.store.stage() === 'session');
    expect(back.handedOff).toEqual([SERVER]);
    expect(back.hows).toEqual([{ chosen: true }]);
    dispose?.();

    const after = make(host(), { platform: first.platform });
    await until(() => after.store.stage() === 'session');
    expect(after.hows).toEqual([{}]);
  });

  it('keeps a pick whose hand-off failed for "Try again"', async () => {
    const hows: BaseHandOff[] = [];
    const { store } = make(host({ isUnreachable: () => true }), {
      onHandOff: async (_, how) => {
        hows.push(how);
        if (hows.length === 1) throw new Error('Failed to fetch');
      },
    });
    await until(() => store.stage() === 'connect');
    await store.choose('server:a');
    expect(store.stage()).toBe('offline');
    await store.retry();
    expect(store.stage()).toBe('session');
    expect(hows).toEqual([{ chosen: true }, { chosen: true }]);
  });

  it('drops a pick whose place is gone, rather than calling another one chosen', async () => {
    const first = make(host({ online: () => false }));
    await until(() => first.store.stage() === 'connect');
    await first.store.choose('server:a');
    dispose?.();

    const without = make(host({ connections: async () => [HERE] }), { platform: first.platform, takeFirst: true });
    await until(() => without.store.stage() === 'session');
    expect(without.handedOff).toEqual([HERE]);
    expect(without.hows).toEqual([{}]);
  });

  it('says so for a place no longer offered', async () => {
    const { store } = make(host());
    await until(() => store.stage() === 'connect');
    await store.choose('server:gone');
    expect(store.error()).toBe("That option isn't available anymore.");
  });

  it('says so when the places cannot be read, and still draws the choice', async () => {
    const { store } = make(host({ connections: async () => Promise.reject(new Error('servers file unreadable')) }));
    await until(() => store.stage() === 'connect');
    expect(store.error()).toBe("Couldn't load the list: servers file unreadable");
  });

  it('takes the offline state back from a session the host lost', async () => {
    const { store } = make(host(), { takeFirst: true });
    await until(() => store.stage() === 'session');
    store.handBack("WE isn't responding.");
    expect(store.stage()).toBe('offline');
    expect(store.offlineReason()).toBe("WE isn't responding.");
    expect(store.busy()).toBe(false);
  });

  it('takes the connection choice back, with the reason, from a session the place refused', async () => {
    const { store } = make(host(), { takeFirst: true });
    await until(() => store.stage() === 'session');
    store.handBack('The executor at node.example does not know this phone’s key', 'connect');
    expect(store.stage()).toBe('connect');
    expect(store.error()).toBe('The executor at node.example does not know this phone’s key');
    expect(store.busy()).toBe(false);
    // The choice stays up: the place that refused is not taken again by itself.
    await new Promise((r) => setTimeout(r, 20));
    expect(store.stage()).toBe('connect');
  });

  // The executor stopped under a session (outside the app, from the tray): the base takes the window
  // back to say so, and its button starts it again through the host.
  it('takes the window back from a session whose executor stopped, and starts it again', async () => {
    const own = fakeExecutor({ phase: 'ready' });
    const { store } = make(host({ executor: own.executor }), { takeFirst: true });
    await until(() => store.stage() === 'session');
    expect(store.executorStopped()).toBe(false);

    // A restart under a session is the session's own business.
    own.move({ phase: 'starting' });
    await flush();
    expect(store.stage()).toBe('session');

    own.move({ phase: 'failed', reason: 'It was stopped outside the app.', stopped: true });
    await flush();
    expect(store.stage()).toBe('failed');
    expect(store.executorStopped()).toBe(true);
    expect(store.executorReason()).toBe('It was stopped outside the app.');

    await store.retry();
    expect(own.starts).toHaveLength(1);
    expect(store.stage()).toBe('starting');
    own.move({ phase: 'ready' });
    await until(() => store.stage() === 'session');
    expect(store.executorStopped()).toBe(false);
  });

  it('says a start that failed did not stop: executorStopped is for one that ran', async () => {
    const own = fakeExecutor({ phase: 'failed', reason: 'The executor refused its settings.' });
    const { store } = make(host({ executor: own.executor }));
    await until(() => store.stage() === 'failed');
    expect(store.executorStopped()).toBe(false);
  });

  it('opens Devices and Security over the stage, read-only, and closes them on a choice', async () => {
    const identity = fakeIdentity(
      view({
        did: DID,
        holdsMaster: true,
        unlock: 'passphrase',
        devices: [
          { keyId: 'd1', name: 'Test laptop', kind: 'desktop-app', holdsMaster: 'yes' },
          { keyId: 'd2', name: '', kind: 'phone-app', holdsMaster: 'offered' },
        ],
      }),
    );
    const { store } = make(host({ identity: identity.source }));
    await until(() => store.stage() === 'connect');
    store.openPage('devices');
    expect(store.page()).toBe('devices');
    expect(store.devices()).toEqual([
      expect.objectContaining({
        keyId: 'd1',
        label: 'Test laptop',
        subtitle: 'Computer',
        master: 'Has master key',
      }),
      expect.objectContaining({
        keyId: 'd2',
        label: 'Unnamed device',
        subtitle: 'Phone',
        master: 'Master key pending',
      }),
    ]);
    expect(store.keepsLine()).toBe('On this computer, protected by your passphrase');
    store.openPage('nonsense' as never);
    expect(store.page()).toBe('');
    store.openPage('security');
    await store.choose('this-device');
    expect(store.page()).toBe('');
  });
});

/** A host list the test holds: each address is one connection, as a phone's are. */
function fakeHosts(initial: string[] = []) {
  const addresses = [...initial];
  const entry = (address: string) => ({ address, name: new URL(address).host });
  return {
    addresses,
    list: {
      list: async () => addresses.map(entry),
      add: async (address: string) => {
        if (!address.startsWith('https://')) throw new Error('Use an https:// address.');
        addresses.push(address);
        return entry(address);
      },
      remove: async (address: string) => void addresses.splice(addresses.indexOf(address), 1),
    },
    connections: async (): Promise<BaseConnection[]> =>
      addresses.map((a) => ({ id: `host:${a}`, kind: 'key-host', label: new URL(a).host, detail: 'Signs in' })),
  };
}

describe('baseStore, the hosts a device lets the person add', () => {
  it('offers Settings only where the host keeps a host list', async () => {
    const none = make(host());
    await until(() => none.store.stage() === 'connect');
    expect(none.store.canAddHosts()).toBe(false);
    none.store.openPage('settings');
    expect(none.store.page()).toBe('');
    dispose?.();

    const hosts = fakeHosts();
    const phone = make(host({ kind: 'phone', hosts: hosts.list, connections: hosts.connections }));
    await until(() => phone.store.stage() === 'connect');
    expect(phone.store.canAddHosts()).toBe(true);
    expect(phone.store.connections()).toEqual([]);
  });

  it('opens Settings with no host, and goes back through the pages it came by', async () => {
    const hosts = fakeHosts();
    const { store } = make(host({ kind: 'phone', hosts: hosts.list, connections: hosts.connections }));
    await until(() => store.stage() === 'connect');
    store.openPage('settings');
    store.openPage('devices');
    expect(store.page()).toBe('devices');
    store.closePage();
    expect(store.page()).toBe('settings');
    store.closePage();
    expect(store.page()).toBe('');
    // The stage is still the one due: Settings never needed a connection.
    expect(store.stage()).toBe('connect');
  });

  it('adds a host, lists it as a place to connect, and clears the input', async () => {
    const hosts = fakeHosts();
    const { store } = make(host({ kind: 'phone', hosts: hosts.list, connections: hosts.connections }));
    await until(() => store.stage() === 'connect');
    store.setHostAddress('https://one.example:12000');
    await store.addHost();
    expect(store.hosts()).toEqual([{ address: 'https://one.example:12000', name: 'one.example:12000' }]);
    expect(store.connections().map((c) => c.id)).toEqual(['host:https://one.example:12000']);
    expect(store.hostAddress()).toBe('');
    expect(store.hostError()).toBe('');
  });

  it('says why a host was not added, and keeps what was typed', async () => {
    const hosts = fakeHosts();
    const { store } = make(host({ kind: 'phone', hosts: hosts.list, connections: hosts.connections }));
    await until(() => store.stage() === 'connect');
    store.setHostAddress('http://one.example');
    await store.addHost();
    expect(store.hostError()).toBe('Use an https:// address.');
    expect(store.hostAddress()).toBe('http://one.example');
    expect(store.hosts()).toEqual([]);
    expect(store.hostBusy()).toBe(false);
  });

  it('forgets a host, and hands off to the one picked', async () => {
    const hosts = fakeHosts(['https://a.example', 'https://b.example']);
    const { store, handedOff } = make(host({ kind: 'phone', hosts: hosts.list, connections: hosts.connections }));
    await until(() => store.stage() === 'connect');
    expect(store.hosts()).toHaveLength(2);
    await store.removeHost('https://a.example');
    expect(store.connections().map((c) => c.id)).toEqual(['host:https://b.example']);
    await store.choose('host:https://b.example');
    expect(handedOff.map((c) => c.id)).toEqual(['host:https://b.example']);
  });

  it('falls back to the connection choice when the host remembered was forgotten', async () => {
    const hosts = fakeHosts(['https://a.example']);
    const platform = platformWith({ [BASE_CONNECTION_KEY]: 'host:https://gone.example' });
    const { store, handedOff } = make(host({ kind: 'phone', hosts: hosts.list, connections: hosts.connections }), {
      platform,
    });
    await until(() => store.stage() === 'connect');
    expect(handedOff).toEqual([]);
  });
});

describe('baseStore, a host reached by its address', () => {
  const ADDRESS = 'https://host.example';
  const ROW: BaseConnection = {
    id: `host:${ADDRESS}`,
    kind: 'hosted',
    label: 'host.example',
    detail: 'Sign in',
    address: ADDRESS,
  };

  function memory() {
    const data = new Map<string, string>();
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
  }

  /** A hosted capability over a fake port: accounts the test sets, and the rows added. */
  function hostedHost(options: { directory?: BaseHosted['directory']; accounts?: Record<string, string> } = {}) {
    const sessions = createHostSessions(memory());
    const accounts = { ...(options.accounts ?? { 'a@b.co': 'password1' }) };
    const port: HostedPort = {
      check: async () => ({ emailSignIn: true }),
      login: async (_a, email, password) => {
        if (accounts[email] !== password) throw Object.assign(new Error('wrong'), { status: 401 });
        return 'token';
      },
      create: async (_a, email, password) => void (accounts[email] = password),
      logout: async () => {},
    };
    const signIn = createHostedSignIn(port, sessions);
    const added: string[] = [];
    const hosted: BaseHosted = {
      directory: options.directory ?? (async () => ({ state: 'offline' })),
      addByAddress: async (address) => {
        if (address.startsWith('http://')) throw new Error('Use an address that starts with https://.');
        added.push(address);
        return ROW;
      },
      signIn,
      needsSignIn: () => sessions.read().session === null,
    };
    const h = host({
      kind: 'browser',
      hosted,
      connections: async () => (added.length ? [ROW] : []),
    });
    return { h, added, sessions };
  }

  function makeWithCredential(h: BaseHost) {
    let credential!: ReturnType<typeof createCredential>;
    createRoot((d) => {
      credential = createCredential(solidReactivity);
      d();
    });
    return { ...make(h, { credential }), credential };
  }

  it('splits the rows into this computer and my hosts', async () => {
    const { store } = make(host({ connections: async () => [HERE, SERVER] }));
    await until(() => store.stage() === 'connect');
    expect(store.thisComputer().map((c) => c.id)).toEqual(['this-device']);
    expect(store.myHosts().map((c) => c.id)).toEqual(['server:a']);
    expect(store.canAddByAddress()).toBe(false);
  });

  it('asks for an address, and says what is wrong with an empty or plain-http one', async () => {
    const { h, added } = hostedHost();
    const { store } = make(h);
    await until(() => store.stage() === 'connect');
    expect(store.canAddByAddress()).toBe(true);
    await store.useAddress();
    expect(store.hostByAddress().error).toBe('Enter a host address.');
    store.setByAddress('http://host.example');
    expect(store.hostByAddress().error).toBe('');
    await store.useAddress();
    expect(store.hostByAddress().error).toBe('Use an address that starts with https://.');
    expect(added).toEqual([]);
    expect(store.hostByAddress().busy).toBe(false);
  });

  it('reads the index when the choice is up, says offline, and reads again on Try again', async () => {
    let answers = false;
    const { h } = hostedHost({
      directory: async () =>
        answers
          ? {
              state: 'listed',
              hosts: [
                {
                  id: 'alpha',
                  address: ADDRESS,
                  label: 'Alpha',
                  named: true,
                  description: '',
                  location: 'Oslo',
                  price: '2 HF per hour',
                  free: false,
                  privateNetwork: false,
                  featured: false,
                  aiModels: [],
                  rates: [],
                },
              ],
            }
          : { state: 'offline' },
    });
    const { store } = make(h);
    await until(() => store.directory().state === 'offline');
    answers = true;
    await store.findHosts();
    expect(store.directory()).toEqual({
      state: 'listed',
      hosts: [{ address: ADDRESS, label: 'Alpha', detail: 'Oslo · 2 HF per hour', imageUrl: '' }],
    });
  });

  it('signs in to a host picked from the index, then hands off to it', async () => {
    const { h, sessions } = hostedHost();
    const { store, handedOff, credential } = makeWithCredential(h);
    await until(() => store.stage() === 'connect');
    await store.pickListed(ADDRESS);
    expect(store.stage()).toBe('sign-in');
    await until(() => store.hostedSignIn()?.step === 'email');
    expect(store.hostedSignIn()?.host).toBe('host.example');
    store.setSignInEmail('a@b.co');
    store.submitEmail();
    expect(store.hostedSignIn()?.step).toBe('password');
    expect(store.hostedSignIn()?.passwordReady).toBe(false);
    credential.set('password1');
    expect(store.hostedSignIn()?.passwordReady).toBe(true);
    await store.submitPassword();
    expect(sessions.read().session?.email).toBe('a@b.co');
    expect(handedOff.map((c) => c.id)).toEqual([ROW.id]);
    // The password is used once and not kept.
    expect(credential.read()).toBe('');
  });

  it('shows an email cleared after Back as empty, the address it will submit', async () => {
    const { h } = hostedHost();
    const { store } = makeWithCredential(h);
    await until(() => store.stage() === 'connect');
    await store.pickListed(ADDRESS);
    await until(() => store.hostedSignIn()?.step === 'email');
    store.setSignInEmail('a@b.co');
    store.submitEmail();
    expect(store.hostedSignIn()?.step).toBe('password');
    expect(store.hostedSignIn()?.email).toBe('a@b.co');
    store.signInBack();
    expect(store.hostedSignIn()?.step).toBe('email');
    store.setSignInEmail('');
    expect(store.hostedSignIn()?.email).toBe('');
  });

  it('keeps the person on the password step after a wrong one, with words for it', async () => {
    const { h } = hostedHost();
    const { store, handedOff, credential } = makeWithCredential(h);
    await until(() => store.stage() === 'connect');
    store.setByAddress(ADDRESS);
    await store.useAddress();
    await until(() => store.hostedSignIn()?.step === 'email');
    store.setSignInEmail('a@b.co');
    store.submitEmail();
    credential.set('nope-nope');
    await store.submitPassword();
    expect(store.hostedSignIn()?.problem).toBe('Wrong password. Try again.');
    expect(store.stage()).toBe('sign-in');
    expect(handedOff).toEqual([]);
    expect(credential.read()).toBe('');
  });

  it('makes an account only with a matching password of enough length', async () => {
    const { h, sessions } = hostedHost({ accounts: {} });
    const { store, handedOff, credential } = makeWithCredential(h);
    await until(() => store.stage() === 'connect');
    store.setByAddress(ADDRESS);
    await store.useAddress();
    await until(() => store.hostedSignIn()?.step === 'email');
    store.setSignInEmail('new@b.co');
    store.submitEmail(true);
    expect(store.hostedSignIn()?.step).toBe('create');
    credential.set('longenough');
    credential.setConfirmation('different1');
    expect(store.hostedSignIn()?.passwordReady).toBe(false);
    credential.setConfirmation('longenough');
    expect(store.hostedSignIn()?.passwordReady).toBe(true);
    await store.submitPassword();
    expect(sessions.read().session?.email).toBe('new@b.co');
    expect(handedOff).toHaveLength(1);
  });

  it('goes back a step, and from the first step back to the connection choice', async () => {
    const { h } = hostedHost();
    const { store } = makeWithCredential(h);
    await until(() => store.stage() === 'connect');
    store.setByAddress(ADDRESS);
    await store.useAddress();
    await until(() => store.hostedSignIn()?.step === 'email');
    store.setSignInEmail('a@b.co');
    store.submitEmail();
    store.signInBack();
    expect(store.hostedSignIn()?.step).toBe('email');
    store.signInBack();
    await until(() => store.stage() === 'connect');
  });

  it('has no sign-in where there is no hosted capability', async () => {
    const { store } = make(host());
    await until(() => store.stage() === 'connect');
    expect(store.hostedSignIn()).toBeNull();
    expect(store.hostedSignIn()?.passwordReady ?? false).toBe(false);
    await store.useAddress();
    expect(store.hostByAddress().error).toBe('');
  });
});
