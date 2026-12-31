/**
 * sessionStore: the boot state machine over a backend's agent session — which screen a boot lands
 * on, what signing in and creating an account report when they fail, and the run from a first run's
 * `finishing` to the app.
 *
 * Plain store tests, run once under each engine (Solid, the test port, Vue).
 */
import type {
  AgentCredentials,
  AgentSessionPort,
  AgentSessionStatus,
  CreditAccountReading,
  CreditsPort,
} from '@we/backend-shared';
import {
  createLivePool,
  CredentialsRefusedError,
  isCredentialsRefused,
  NO_IDENTITY_CAPABILITIES,
  SessionTimeoutError,
} from '@we/backend-shared';
import { createLiveView } from '@we/query';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCredential, type Credential } from '../src/shared/credential';
import { createFirstScreen } from '../src/shared/firstScreen';
import { createTestPlatform } from '../src/shared/platform/testPlatform';
import { createSessionStore, type SessionStore } from '../src/shared/stores/SessionStore';
import { reactivityPorts } from './support/engines';

const DID = 'did:key:z6MkSession';
const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

/** An agent session whose state the test sets, recording what it was asked. */
function agentSession(initial: AgentSessionStatus) {
  const state = { ...initial, refuse: null as Error | null, signedOutByPort: true };
  const asked: string[] = [];
  const port: AgentSessionPort = {
    status: async () => ({ hasAgent: state.hasAgent, unlocked: state.unlocked }),
    async signUp(credentials: AgentCredentials) {
      asked.push(`signUp:${credentials.password}`);
      if (state.refuse) throw state.refuse;
      state.hasAgent = true;
      state.unlocked = true;
    },
    async signIn(credentials: AgentCredentials) {
      asked.push(`signIn:${credentials.password}`);
      if (state.refuse) throw state.refuse;
      state.unlocked = true;
    },
    async signOut() {
      asked.push('signOut');
      state.unlocked = false;
      return state.signedOutByPort;
    },
    me: async () => ({ id: DID, did: DID }) as never,
  };
  return { port, state, asked };
}

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  let credential: Credential;
  const disposers: (() => void)[] = [];

  function mount(
    session: AgentSessionPort,
    options: {
      /** What the boot does after unlock; false stops it, as `startBoot` does for a session that ended. */
      onUnlock?: (store: SessionStore) => Promise<boolean | void>;
      identity?: Record<string, unknown>;
      /** What the backend answers its start with, beside the ports: the client, `hosted`. */
      init?: Record<string, unknown>;
      /** The backend's credits port, for a host that charges. */
      credits?: CreditsPort;
    } = {},
  ) {
    let store!: SessionStore;
    const firstScreen = createFirstScreen({ signal: reactivity.signal });
    const platform = { ...createTestPlatform(), isDesktop: false, isDevelopment: true };
    const ports = {
      agentSession: session,
      lifecycle: {},
      identity: { capabilities: async () => ({ ...NO_IDENTITY_CAPABILITIES, keyLog: true }), ...options.identity },
      ephemeral: () => null,
      ...(options.credits ? { credits: options.credits } : {}),
      livePool: createLivePool({
        releaseGraceMs: 0,
        datasetKey: (handle) => handle as object,
        timers: platform.timers,
      }),
    };
    disposers.push(
      reactivity.root(() => {
        store = createSessionStore({
          reactivity,
          platform: platform as never,
          backend: { initialize: () => Promise.resolve({ client: {}, ports, ...options.init }) } as never,
          credential,
          firstScreen,
          accountStore: { switchingTo: () => null, creating: () => false },
        });
        // As the boot controller does: the load after unlocking, which reports back with markReady.
        store.onSessionUnlocked(async () => {
          await store.refreshMe();
          if ((await options.onUnlock?.(store)) === false) return;
          store.markReady();
        });
      }),
    );
    return { store, firstScreen, platform };
  }

  beforeEach(() => {
    reactivity = makePort();
    credential = createCredential(reactivity);
  });
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  it('lands on the create screen when the backend has no agent, and holds the first screen meanwhile', async () => {
    const { store, firstScreen } = mount(agentSession({ hasAgent: false, unlocked: false }).port);
    await flush();
    expect(store.bootState()).toBe('createAgent');
    expect(store.signInStep()).toBe('create');
    expect(firstScreen.open()).toBe(false);
  });

  it('lands on the sign-in screen when the agent is locked', async () => {
    const { store } = mount(agentSession({ hasAgent: true, unlocked: false }).port);
    await flush();
    expect(store.bootState()).toBe('login');
    expect(store.backendPorts()).not.toBeNull();
  });

  it('runs the post-unlock load at once when the agent is already unlocked, and reads who it is', async () => {
    const { store } = mount(agentSession({ hasAgent: true, unlocked: true }).port);
    await flush();
    expect(store.bootState()).toBe('ready');
    expect(store.me()?.did).toBe(DID);
    expect(store.identityCapabilities().keyLog).toBe(true);
  });

  it('answers "is this me" with this device alone, without a key log', async () => {
    const { store } = mount(agentSession({ hasAgent: true, unlocked: true }).port);
    await flush();
    expect(store.ownDids()).toEqual([DID]);
  });

  it('answers "is this me" with every device of the person and the person, this device first', async () => {
    const PERSON = 'did:example:person';
    const OTHER = 'did:example:other-device';
    const identity = {
      status: async () => ({ did: PERSON }),
      devices: async () => [
        { keyId: 'k1', author: DID, thisDevice: true },
        { keyId: 'k2', author: OTHER, thisDevice: false },
      ],
    };
    const { store } = mount(agentSession({ hasAgent: true, unlocked: true }).port, { identity });
    await flush();
    expect(store.ownDids()).toEqual([DID, OTHER, PERSON]);
    // Read again with nothing new, the list is the same one.
    const before = store.ownDids();
    await store.refreshMe();
    await flush();
    expect(store.ownDids()).toBe(before);
  });

  it('signs in with what was typed into the host field, then forgets it', async () => {
    const session = agentSession({ hasAgent: true, unlocked: false });
    const { store } = mount(session.port);
    await flush();
    await store.unlock();
    expect(session.asked).toEqual([]);
    credential.set('hunter2');
    expect(store.credentialEntered()).toBe(true);
    await store.unlock();
    await flush();
    expect(session.asked).toEqual(['signIn:hunter2']);
    expect(store.bootState()).toBe('ready');
    expect(credential.read()).toBe('');
    expect(store.credentialEntered()).toBe(false);
  });

  describe('answering a step (session.submitSignIn)', () => {
    it('refuses an action the current step does not offer', async () => {
      const { store } = mount(agentSession({ hasAgent: true, unlocked: false }).port);
      await flush();
      expect(store.signIn().actions.map((a) => a.id)).toEqual(['unlock']);
      expect(await store.submitSignIn('create', { name: 'Ada' })).toMatchObject({
        status: 'refused',
        why: 'no-step',
      });
    });

    it('unlocks with the host field, and says an empty field or a wrong password is invalid', async () => {
      const session = agentSession({ hasAgent: true, unlocked: false });
      const { store } = mount(session.port);
      await flush();
      expect(await store.submitSignIn('unlock')).toMatchObject({ status: 'refused', why: 'invalid' });
      expect(session.asked).toEqual([]);

      session.state.refuse = new CredentialsRefusedError();
      credential.set('nope');
      expect(await store.submitSignIn('unlock')).toMatchObject({ status: 'refused', why: 'invalid' });
      expect(store.signIn().error).not.toBe('');

      session.state.refuse = null;
      credential.set('hunter2');
      expect(await store.submitSignIn('unlock', { password: 'ignored' })).toMatchObject({ status: 'done' });
      await flush();
      // The password came from the host field, never from the values.
      expect(session.asked).toEqual(['signIn:nope', 'signIn:hunter2']);
      expect(store.bootState()).toBe('ready');
    });

    it('says a sign-in that timed out failed, in the words the screen shows', async () => {
      const session = agentSession({ hasAgent: true, unlocked: false });
      const { store } = mount(session.port);
      await flush();
      session.state.refuse = new SessionTimeoutError();
      credential.set('right');
      const outcome = await store.submitSignIn('unlock');
      expect(outcome).toMatchObject({ status: 'refused', why: 'failed' });
      expect(JSON.stringify(outcome)).toContain('taking longer than usual');
    });

    it('creates an account through the lent steps, picture first, and refuses a missing name', async () => {
      const { store } = mount(agentSession({ hasAgent: false, unlocked: false }).port);
      await flush();
      const calls: string[] = [];
      expect(await store.submitSignIn('create', { name: 'Ada' })).toMatchObject({ why: 'failed' });
      store.provideSignInSteps({
        completeAccountSetup: async (name) => void calls.push(`setup:${name}`),
        choosePicture: async (picked) => void calls.push(`picture:${String(picked)}`),
        skipAiSetup: () => void calls.push('skip'),
      });
      expect(await store.submitSignIn('create', { name: '  ' })).toMatchObject({ why: 'invalid' });
      expect(calls).toEqual([]);
      expect(await store.submitSignIn('create', { name: ' Ada ', picture: 'file:1' })).toMatchObject({
        status: 'done',
      });
      expect(calls).toEqual(['picture:file:1', 'setup:Ada']);
    });

    it('reports a setup that throws as failed, with its message', async () => {
      const { store } = mount(agentSession({ hasAgent: false, unlocked: false }).port);
      await flush();
      store.provideSignInSteps({
        completeAccountSetup: () => Promise.reject(new Error('Disk full')),
        choosePicture: async () => {},
        skipAiSetup: () => {},
      });
      expect(await store.submitSignIn('create', { name: 'Ada' })).toMatchObject({
        status: 'refused',
        why: 'failed',
      });
    });

    it('skips the AI step through the lent steps', async () => {
      const session = agentSession({ hasAgent: false, unlocked: false });
      const { store } = mount(session.port);
      await flush();
      const calls: string[] = [];
      store.provideSignInSteps({
        completeAccountSetup: async () => {},
        choosePicture: async () => {},
        skipAiSetup: () => void calls.push('skip'),
      });
      await store.createAgent('pw');
      store.holdForAiSetup();
      expect(store.signIn().part).toBe('host.signIn.form');
      expect(await store.submitSignIn('skip')).toMatchObject({ status: 'done' });
      expect(calls).toEqual(['skip']);
    });
  });

  it('says a refused password is wrong, and stops saying so once the field is edited', async () => {
    const session = agentSession({ hasAgent: true, unlocked: false });
    const { store } = mount(session.port);
    await flush();
    session.state.refuse = new CredentialsRefusedError();
    await expect(store.login('nope')).rejects.toSatisfy(isCredentialsRefused);
    expect(store.passwordError()).toBe(true);
    expect(store.loginError()).toBe('');
    expect(store.loginLoading()).toBe(false);
    store.clearPasswordError();
    expect(store.passwordError()).toBe(false);
  });

  it.each([
    ['a dropped connection', 'RPC error 503: WebSocket connection closed'],
    ['an internal error', 'RPC error 500: Agent service unavailable'],
  ])('says %s with its reason, and never as a wrong password', async (_what, reason) => {
    const session = agentSession({ hasAgent: true, unlocked: false });
    const { store } = mount(session.port);
    await flush();
    session.state.refuse = new Error(reason);
    credential.set('right');
    const outcome = await store.submitSignIn('unlock');
    expect(outcome).toMatchObject({ status: 'refused', why: 'failed' });
    expect(store.passwordError()).toBe(false);
    expect(store.loginError()).toContain(reason);
    expect(store.signIn().error).toBe(store.loginError());
    expect(store.signIn().error).not.toContain('Incorrect password');

    // The next attempt starts clean.
    session.state.refuse = null;
    await store.login('right');
    expect(store.loginError()).toBe('');
  });

  it('says a sign-in that timed out is the backend being slow, not the password', async () => {
    const session = agentSession({ hasAgent: true, unlocked: false });
    const { store } = mount(session.port);
    await flush();
    session.state.refuse = new SessionTimeoutError();
    await expect(store.login('right')).rejects.toThrow();
    expect(store.passwordError()).toBe(false);
    expect(store.loginError()).toContain('taking longer than usual');
  });

  it('ends a first run on finishing, holds it on the AI step when asked, and finishes to the app', async () => {
    const session = agentSession({ hasAgent: false, unlocked: false });
    const { store } = mount(session.port);
    await flush();
    await store.createAgent('new-password');
    expect(store.bootState()).toBe('finishing');
    store.holdForAiSetup();
    expect(store.signInStep()).toBe('setUpAi');
    store.finishSetup();
    expect(store.bootState()).toBe('ready');
  });

  it('leaves a refused account creation on the create screen with the reason', async () => {
    const session = agentSession({ hasAgent: false, unlocked: false });
    const { store } = mount(session.port);
    await flush();
    session.state.refuse = new Error('Disk full');
    await expect(store.createAgent('pw')).rejects.toThrow('Disk full');
    expect(store.bootState()).toBe('createAgent');
    expect(store.createAgentError()).toBe('Disk full');
    expect(store.createAgentLoading()).toBe(false);
  });

  it('a load that fails after the account was made is a boot failure, with a screen', async () => {
    const session = agentSession({ hasAgent: false, unlocked: false });
    const { store } = mount(session.port, {
      onUnlock: () => Promise.reject(new Error('The root would not load')),
    });
    await flush();
    await expect(store.createAgent('pw')).rejects.toThrow('The root would not load');
    expect(store.bootState()).toBe('error');
    expect(store.bootError()).toBe('The root would not load');
  });

  it('signs out through the port and returns to the sign-in screen with nobody signed in', async () => {
    const session = agentSession({ hasAgent: true, unlocked: true });
    const { store } = mount(session.port);
    await flush();
    const pool = store.backendPorts()!.livePool;
    pool.query({ query: () => createLiveView(() => undefined).live } as never, ['Task'], {}, {});
    expect(pool.size()).toBe(1);
    await store.logout();
    expect(session.asked).toContain('signOut');
    // Nothing of this session's reads is left for the next sign-in to join.
    expect(pool.size()).toBe(0);
    expect(store.bootState()).toBe('login');
    expect(store.me()).toBeUndefined();
    expect(store.identityCapabilities()).toEqual(NO_IDENTITY_CAPABILITIES);
  });

  describe('the credit gate', () => {
    /** A credits port whose account the test sets; `onRefused` is there to be listened to. */
    function hostedClient(balance: string, freeAccess = false) {
      let reading: CreditAccountReading = {
        account: { id: 'did:key:a', email: 'a@example.org', balance, walletAddress: null, freeAccess },
        settled: true,
      };
      const listeners = new Set<(next: CreditAccountReading) => void>();
      const port: CreditsPort & { credit(next: string): void } = {
        unit: 'HF',
        currency: 'HoloFuel',
        /** The host's account changes: everybody following it is told. */
        credit(next: string) {
          reading = { account: { ...reading.account!, balance: next }, settled: true };
          for (const listener of [...listeners]) listener(reading);
        },
        watchAccount(listener) {
          listeners.add(listener);
          listener(reading);
          return () => listeners.delete(listener);
        },
        onRefused: () => () => {},
        isRefusal: () => false,
        setWalletAddress: async () => true,
        requestCredits: async (amount) => ({ success: true, amount }),
      };
      return port;
    }

    it('is up for a hosted session with no credits, and never for the operator of a local executor', async () => {
      const hosted = mount(agentSession({ hasAgent: true, unlocked: true }).port, {
        credits: hostedClient('0'),
        init: { hosted: true },
      });
      await flush();
      expect(hosted.store.creditGate()).toMatchObject({ balance: '0 HF', status: 'idle' });

      for (const init of [{}, { hosted: false }]) {
        const local = mount(agentSession({ hasAgent: true, unlocked: true }).port, {
          init,
          credits: hostedClient('0'),
        });
        await flush();
        expect(local.store.creditGate()).toBeNull();
      }
    });

    it('is down for a host that gives free access, and for a balance above zero', async () => {
      for (const client of [hostedClient('0', true), hostedClient('3')]) {
        const { store } = mount(agentSession({ hasAgent: true, unlocked: true }).port, {
          credits: client,
          init: { hosted: true },
        });
        await flush();
        expect(store.creditGate()).toBeNull();
      }
    });

    it('holds the load after unlock until credits arrive', async () => {
      const client = hostedClient('0');
      // As composeStores starts the load: it waits on the gate before anything is asked of the host.
      const { store } = mount(agentSession({ hasAgent: true, unlocked: true }).port, {
        credits: client,
        init: { hosted: true },
        onUnlock: (s) => s.whenCreditsAllow(),
      });
      await flush();
      expect(store.creditGate()).not.toBeNull();
      expect(store.bootState()).not.toBe('ready');

      client.credit('5');
      await flush();
      expect(store.creditGate()).toBeNull();
      expect(store.bootState()).toBe('ready');
    });

    it('shows the balance of any hosted session at any time, and opens the same screen to add credits', async () => {
      const client = hostedClient('7');
      const { store } = mount(agentSession({ hasAgent: true, unlocked: true }).port, {
        credits: client,
        init: { hosted: true },
      });
      await flush();
      expect(store.hosted()).toBe(true);
      expect(store.creditGate()).toBeNull();
      expect(store.billing()).toEqual({ free: false, balance: '7 HF' });

      store.addCredits();
      expect(store.creditGate()).toMatchObject({ balance: '7 HF', required: false });
      store.dismissCreditGate();
      expect(store.creditGate()).toBeNull();

      client.credit('2');
      await flush();
      expect(store.billing()).toEqual({ free: false, balance: '2 HF' });
    });

    it('is no billing on a session that is not a host customer', async () => {
      const { store } = mount(agentSession({ hasAgent: true, unlocked: true }).port, {
        credits: hostedClient('7'),
        init: { hosted: false },
      });
      await flush();
      expect(store.hosted()).toBe(false);
      expect(store.billing()).toBeNull();
      store.addCredits();
      expect(store.creditGate()).toBeNull();
    });

    it('does not turn ready when Sign out on the credit screen ends the session the boot waits on', async () => {
      const { store } = mount(agentSession({ hasAgent: true, unlocked: true }).port, {
        credits: hostedClient('0'),
        init: { hosted: true },
        onUnlock: (s) => s.whenCreditsAllow(),
      });
      await flush();
      expect(store.creditGate()).not.toBeNull();

      await store.logout();
      await flush();

      expect(store.bootState()).toBe('login');
    });

    it('is down again once the session is signed out', async () => {
      const { store } = mount(agentSession({ hasAgent: true, unlocked: true }).port, {
        credits: hostedClient('0'),
        init: { hosted: true },
      });
      await flush();
      expect(store.creditGate()).not.toBeNull();
      await store.logout();
      expect(store.creditGate()).toBeNull();
    });
  });

  describe('changing host', () => {
    it('ends a session that is the connection, forgets the remembered host and reloads', async () => {
      const disconnect = vi.fn(async () => {});
      const session = agentSession({ hasAgent: true, unlocked: true });
      // A browser's or a phone's session: the port has nothing to end, the connection is the session.
      session.state.signedOutByPort = false;
      const { store, platform } = mount(session.port, { init: { client: {}, disconnect } });
      await flush();
      platform.storage.setItem('we.base.connection', 'host:https://h.example');
      platform.storage.setItem('we.hosted.other', 'kept');

      await store.changeHost();

      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(platform.storage.getItem('we.base.connection')).toBeNull();
      expect(platform.storage.getItem('we.hosted.other')).toBe('kept');
      expect(platform.reloads()).toBeGreaterThan(0);
    });

    it('reloads without signing out where the session is not the connection', async () => {
      const session = agentSession({ hasAgent: true, unlocked: true });
      const { store, platform } = mount(session.port, { init: { client: {} } });
      await flush();
      platform.storage.setItem('we.base.connection', 'server:abc');

      await store.changeHost();

      expect(session.asked).not.toContain('signOut');
      expect(platform.storage.getItem('we.base.connection')).toBeNull();
      expect(platform.reloads()).toBe(1);
    });
  });

  describe('starting again from a failed boot (changeHost)', () => {
    it('forgets the remembered connection and the pick and reloads when the sign-out throws', async () => {
      const disconnect = vi.fn(async () => {});
      const session = agentSession({ hasAgent: true, unlocked: true });
      session.state.signedOutByPort = false;
      session.port.signOut = async () => {
        throw new Error('no session to end');
      };
      const { store, platform } = mount(session.port, { init: { client: {}, disconnect } });
      await flush();
      platform.storage.setItem('we.base.connection', 'connect');
      platform.storage.setItem('we.base.connection.pick', 'connect');
      platform.storage.setItem('we.identity.kept', 'keys stay');

      await store.changeHost();

      expect(platform.storage.getItem('we.base.connection')).toBeNull();
      expect(platform.storage.getItem('we.base.connection.pick')).toBeNull();
      expect(platform.storage.getItem('we.identity.kept')).toBe('keys stay');
      expect(platform.reloads()).toBe(1);
    });

    it('forgets the connection and pick of a boot that failed with no session, keeps other keys, and reloads', async () => {
      let store!: SessionStore;
      const platform = { ...createTestPlatform(), isDesktop: false, isDevelopment: true };
      platform.storage.setItem('we.base.connection', 'connect');
      platform.storage.setItem('we.base.connection.pick', 'connect');
      platform.storage.setItem('we.identity.kept', 'keys stay');
      disposers.push(
        reactivity.root(() => {
          store = createSessionStore({
            reactivity,
            platform: platform as never,
            backend: { initialize: () => Promise.reject(new Error('Refused')) } as never,
            credential,
            firstScreen: createFirstScreen({ signal: reactivity.signal }),
            accountStore: { switchingTo: () => null, creating: () => false },
          });
        }),
      );
      await flush();
      expect(store.signInStep()).toBe('failed');
      expect(store.bootError()).toBe('Refused');

      await store.changeHost();

      expect(platform.storage.getItem('we.base.connection')).toBeNull();
      expect(platform.storage.getItem('we.base.connection.pick')).toBeNull();
      expect(platform.storage.getItem('we.identity.kept')).toBe('keys stay');
      expect(platform.reloads()).toBe(1);
    });

    it('still reloads when ending the connection fails', async () => {
      const disconnect = vi.fn(async () => {
        throw new Error('gone');
      });
      const session = agentSession({ hasAgent: true, unlocked: true });
      // Without this the port counts as already signed out and `disconnect` is never reached.
      session.state.signedOutByPort = false;
      const { store, platform } = mount(session.port, { init: { client: {}, disconnect } });
      await flush();
      await store.changeHost();
      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(platform.reloads()).toBe(1);
    });
  });

  describe('a connector waiting on the person in another window', () => {
    /** A store whose connector says it waits, and settles when the test lets it. */
    function mountWaiting() {
      let store!: SessionStore;
      let finish!: (failure?: Error) => void;
      const platform = { ...createTestPlatform(), isDesktop: false, isDevelopment: true };
      platform.storage.setItem('we.base.connection', 'connect');
      // What a connector that signed in hands over: a backend with no agent yet.
      const workingPorts = {
        agentSession: agentSession({ hasAgent: false, unlocked: false }).port,
        lifecycle: {},
        identity: { capabilities: async () => ({ ...NO_IDENTITY_CAPABILITIES, keyLog: true }) },
        ephemeral: () => null,
      };
      disposers.push(
        reactivity.root(() => {
          store = createSessionStore({
            reactivity,
            platform: platform as never,
            backend: {
              initialize: (ctx: { waitingOnPerson?: (window: string | null) => void }) =>
                new Promise((resolve, reject) => {
                  ctx.waitingOnPerson?.('Coasys ID');
                  finish = (failure) => (failure ? reject(failure) : resolve({ client: {}, ports: workingPorts }));
                }),
            } as never,
            credential,
            firstScreen: createFirstScreen({ signal: reactivity.signal }),
            accountStore: { switchingTo: () => null, creating: () => false },
          });
        }),
      );
      return { store, platform, finish: (failure?: Error) => finish(failure) };
    }

    it('is its own step, described with Start again, while the connector waits', async () => {
      const { store } = mountWaiting();
      await flush();
      expect(store.signInStep()).toBe('waitingOnPerson');
      expect(store.signIn()).toMatchObject({
        step: 'waitingOnPerson',
        title: 'Finish in the Coasys ID window',
        busy: false,
        actions: [{ id: 'startAgain', label: 'Start again', primary: false }],
      });
    });

    it('is the ordinary starting step when the connector says nothing', async () => {
      let store!: SessionStore;
      disposers.push(
        reactivity.root(() => {
          store = createSessionStore({
            reactivity,
            platform: { ...createTestPlatform(), isDesktop: false, isDevelopment: true } as never,
            backend: { initialize: () => new Promise(() => {}) } as never,
            credential,
            firstScreen: createFirstScreen({ signal: reactivity.signal }),
            accountStore: { switchingTo: () => null, creating: () => false },
          });
        }),
      );
      await flush();
      expect(store.signInStep()).toBe('starting');
      expect(store.signIn().actions).toEqual([]);
    });

    it('Start again forgets the connection and reloads', async () => {
      const { store, platform } = mountWaiting();
      await flush();
      const outcome = await store.submitSignIn('startAgain');
      expect(outcome).toMatchObject({ status: 'done' });
      expect(platform.storage.getItem('we.base.connection')).toBeNull();
      expect(platform.reloads()).toBe(1);
    });

    it('goes when the connector settles, whether it signed in or failed', async () => {
      const failing = mountWaiting();
      await flush();
      failing.finish(new Error('The Connect window was closed'));
      await flush();
      expect(failing.store.signInStep()).toBe('failed');
      expect(failing.store.signIn().actions.map((a) => a.id)).not.toContain('startAgain');

      const working = mountWaiting();
      await flush();
      working.finish();
      await flush();
      expect(working.store.signInStep()).toBe('create');
    });
  });

  it('a backend that cannot connect is kept as a boot error', async () => {
    let store!: SessionStore;
    disposers.push(
      reactivity.root(() => {
        store = createSessionStore({
          reactivity,
          platform: { ...createTestPlatform(), isDesktop: false, isDevelopment: true } as never,
          backend: { initialize: () => Promise.reject(new Error('No backend here')) } as never,
          credential,
          firstScreen: createFirstScreen({ signal: reactivity.signal }),
          accountStore: { switchingTo: () => null, creating: () => false },
        });
      }),
    );
    await flush();
    expect(store.bootState()).toBe('error');
    expect(store.bootError()).toBe('No backend here');
  });

  it('connects once, however often what it read on the way changes', async () => {
    let connects = 0;
    const [selfSeen, setSelfSeen] = reactivity.signal(0);
    disposers.push(
      reactivity.root(() => {
        createSessionStore({
          reactivity,
          platform: { ...createTestPlatform(), isDesktop: false, isDevelopment: true } as never,
          backend: {
            initialize: () => {
              connects++;
              selfSeen();
              return new Promise(() => {});
            },
          } as never,
          credential,
          firstScreen: createFirstScreen({ signal: reactivity.signal }),
          accountStore: { switchingTo: () => null, creating: () => false },
        });
      }),
    );
    await flush();
    setSelfSeen(1);
    await flush();
    expect(connects).toBe(1);
  });
});
