/**
 * baseStore: the app before a session, over a host of fakes — the order it asks things in (the
 * device's own backend, the identity, the first run, the connection), what it remembers, and how a
 * place that cannot be reached comes back as the offline state.
 */
import type { IdentityChangeOutcome, IdentityCustodyView } from '@we/backend-shared';
import { solidReactivity } from '@we/reactivity-solid';
import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

function make(h: BaseHost, options: Partial<BaseStoreOptions> & { platform?: TestPlatform } = {}) {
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

  it('goes to this computer to sign in, without counting that as "Continue as guest"', async () => {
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

  /*
    The product owner's report: cancelling "Restore with recovery phrase" let him into the app with his
    device key and no identity. A person enters a session with no identity only after choosing to continue
    as a guest; a cancelled or failed step goes back to the first run with nothing chosen for them.
  */
  describe('a cancelled identity step', () => {
    const restoring = (identity: ReturnType<typeof fakeIdentity>): BaseIdentitySource => ({
      ...identity.source,
      doors: { ...identity.source.doors, words: { step: { kind: 'restore' } } },
    });

    it('returns to the first run, and hands off to the remembered connection never', async () => {
      const platform = platformWith({ [BASE_CONNECTION_KEY]: SERVER.id });
      const identity = fakeIdentity(view(), () => 'cancelled');
      const { store, handedOff } = make(host({ identity: restoring(identity) }), { platform });
      await until(() => store.stage() === 'first-run');
      await expect(store.useWords()).resolves.toBe('cancelled');
      await flush();
      expect(identity.opened).toEqual([{ kind: 'restore' }]);
      expect(store.stage()).toBe('first-run');
      expect(handedOff).toEqual([]);
    });

    it("hands off while the identity cannot be read, and leaves the decision to the session's own first run", async () => {
      const platform = platformWith({ [BASE_CONNECTION_KEY]: SERVER.id });
      const identity = fakeIdentity(view(), () => 'cancelled');
      const state = identity.source.state as ReturnType<typeof vi.fn>;
      const { store, handedOff } = make(host({ identity: restoring(identity) }), { platform, identityAttempts: 1 });
      await until(() => store.stage() === 'first-run');
      // The service is still closing the window it was cancelled in.
      state.mockRejectedValue(new Error('The identity service is busy.'));
      await store.useWords();
      await until(() => handedOff.length > 0);
      // Not known to be due, so the base app does not stop it: a person with an identity whose custody
      // service does not start is not locked out. The session reads `me` and asks, if there is none.
      expect(handedOff).toEqual([SERVER]);
    });

    it('lets a row picked from the list through while the identity cannot be read', async () => {
      const identity = fakeIdentity(view());
      (identity.source.state as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('The identity service is busy.'));
      const { store, handedOff } = make(host({ identity: identity.source }), {
        platform: platformWith({}),
        identityAttempts: 1,
        autoHandOff: false,
      });
      await until(() => store.stage() === 'connect');
      await store.choose(SERVER.id);
      expect(handedOff).toEqual([SERVER]);
    });

    it('is not let in by a connection picked while the first run is due', async () => {
      const { store, handedOff } = make(host({ identity: fakeIdentity(view()).source }));
      await until(() => store.stage() === 'first-run');
      await store.choose(SERVER.id);
      expect(handedOff).toEqual([]);
      expect(store.stage()).toBe('first-run');
    });

    it('enters a session with no identity only after "Continue as guest"', async () => {
      const { store, handedOff } = make(host({ identity: fakeIdentity(view()).source }));
      await until(() => store.stage() === 'first-run');
      await store.startNow();
      expect(store.stage()).toBe('connect');
      await store.choose(SERVER.id);
      expect(handedOff).toEqual([SERVER]);
    });

    it('lets a guest in while the identity cannot be read: the guest chose to have none here', async () => {
      const platform = platformWith({ [BASE_CONNECTION_KEY]: SERVER.id, [START_NOW_HERE_KEY]: '1' });
      const identity = fakeIdentity(view());
      (identity.source.state as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('The identity service is busy.'));
      const { handedOff } = make(host({ identity: identity.source }), { platform, identityAttempts: 1 });
      await until(() => handedOff.length > 0);
      expect(handedOff).toEqual([SERVER]);
    });
  });

  it('remembers "Continue as guest" for the whole device, and asks no first run after it', async () => {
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
    is told so.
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
    kind: 'server',
    label: 'host.example',
    detail: 'Added by address',
    address: ADDRESS,
  };

  /** A hosted capability: the addresses added, and the one row they make. */
  function hostedHost() {
    const added: string[] = [];
    const hosted: BaseHosted = {
      addByAddress: async (address) => {
        if (address.startsWith('http://')) throw new Error('Use an address that starts with https://.');
        added.push(address);
        return ROW;
      },
    };
    const h = host({
      kind: 'browser',
      hosted,
      connections: async () => (added.length ? [ROW] : []),
    });
    return { h, added };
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

  it('adds a host typed by its address and hands off to it', async () => {
    const { h, added } = hostedHost();
    const { store, handedOff } = make(h);
    await until(() => store.stage() === 'connect');
    store.setByAddress(ADDRESS);
    await store.useAddress();
    expect(added).toEqual([ADDRESS]);
    expect(handedOff.map((c) => c.id)).toEqual([ROW.id]);
    expect(store.hostByAddress().value).toBe('');
  });

  it('offers no sign-in by email and password: the store has none of its members', async () => {
    const { store } = make(host());
    await until(() => store.stage() === 'connect');
    for (const name of ['hostedSignIn', 'setSignInEmail', 'submitEmail', 'submitPassword', 'signInBack']) {
      expect(name in store).toBe(false);
    }
    expect(store.canAddByAddress()).toBe(false);
    await store.useAddress();
    expect(store.hostByAddress().error).toBe('');
  });
});

describe('baseStore, start again', () => {
  const PICK_KEY = 'we.base.connection.pick';

  it('forgets the remembered place and the pick, and reloads once', async () => {
    const platform = platformWith({ [BASE_CONNECTION_KEY]: 'server:a', [PICK_KEY]: 'server:a', other: 'kept' });
    const failing = vi.fn(async () => {
      throw new Error('Refused.');
    });
    const { store } = make(host(), { platform, onHandOff: failing });
    await until(() => store.stage() === 'connect' && store.error() === 'Refused.');
    expect(platform.reloads()).toBe(0);

    await store.startAgain();

    expect(platform.storage.getItem(BASE_CONNECTION_KEY)).toBeNull();
    expect(platform.storage.getItem(PICK_KEY)).toBeNull();
    expect(platform.storage.getItem('other')).toBe('kept');
    expect(platform.reloads()).toBe(1);
  });

  it('forgets a place that was offline, and reloads without taking it again', async () => {
    const platform = platformWith({ [BASE_CONNECTION_KEY]: 'server:a' });
    const { store, handedOff } = make(host({ isUnreachable: () => true }), {
      platform,
      onHandOff: async () => {
        throw new Error('down');
      },
    });
    await until(() => store.stage() === 'offline');

    await store.startAgain();

    expect(handedOff).toEqual([]);
    expect(platform.storage.getItem(BASE_CONNECTION_KEY)).toBeNull();
    expect(platform.reloads()).toBe(1);
  });

  it('keeps the identity and the choice to skip: only the connection goes', async () => {
    const platform = platformWith({ [BASE_CONNECTION_KEY]: 'this-device', [START_NOW_HERE_KEY]: '1' });
    const identity = fakeIdentity(view({ did: DID, holdsMaster: true }));
    const { store } = make(host({ identity: identity.source }), { platform });
    await until(() => store.stage() === 'session');

    await store.startAgain();

    expect(store.did()).toBe(DID);
    expect(platform.storage.getItem(START_NOW_HERE_KEY)).toBe('1');
    expect(identity.opened).toEqual([]);
    expect(platform.storage.getItem(BASE_CONNECTION_KEY)).toBeNull();
    expect(platform.reloads()).toBe(1);
  });

  it('shows the choice once on the fresh page, even where the first place is taken', async () => {
    const platform = platformWith();
    const first = make(host(), { platform, takeFirst: true });
    await until(() => first.store.stage() === 'session');
    await first.store.startAgain();
    dispose?.();

    const fresh = make(host(), { platform, takeFirst: true });
    await until(() => fresh.store.stage() === 'connect');
    expect(fresh.handedOff).toEqual([]);
    dispose?.();

    // Only once: the start after that takes the first place again.
    const later = make(host(), { platform, takeFirst: true });
    await until(() => later.store.stage() === 'session');
    expect(later.handedOff).toEqual([HERE]);
  });

  it('remembers nothing from a request that settles after it, before the reload replaces the page', async () => {
    const ROW: BaseConnection = { id: 'server:new', kind: 'server', label: 'New', detail: 'Added by address' };
    let settle!: () => void;
    const hosted: BaseHosted = {
      addByAddress: () => new Promise((resolve) => (settle = () => resolve(ROW))),
    };
    const platform = platformWith();
    const { store, handedOff } = make(host({ kind: 'browser', hosted, connections: async () => [ROW] }), {
      platform,
      autoHandOff: false,
    });
    await until(() => store.stage() === 'connect');
    store.setByAddress('https://host.example');
    const adding = store.useAddress();

    await store.startAgain();
    settle();
    await adding;

    expect(handedOff).toEqual([]);
    expect(platform.storage.getItem(BASE_CONNECTION_KEY)).toBeNull();
    expect(platform.storage.getItem(PICK_KEY)).toBeNull();
  });
});
