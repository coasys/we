/**
 * BaseBoot: the hand-off from the app before a session to WE's app in the same page, and back.
 *
 * WE's `App` and the platform provider are stood in for: what is under test is which connector the
 * app is mounted with, that it is mounted only once a connection is chosen, and that a place that
 * could not be reached takes the page back to the base app's offline state. The base template is the
 * real one (`baseFallback`), drawn by the real renderer.
 */
import type { BackendConnector } from '@shared/backend/types';
import type { BundlePieces } from '@shared/bundles/bundlePieces';
import type { BaseConnection, BaseExecutorState, BaseHost } from '@shared/platform/baseHost';
import { createBrowserPlatform } from '@shared/platform/browser';
import { desktopBaseHost } from '@shared/platform/desktopBaseHost';
import type { PlatformAdapter } from '@shared/platform/types';
import { type BaseStore, createBaseStore } from '@shared/stores/BaseStore';
import { render, screen } from '@solidjs/testing-library';
import type { AgentSessionStatus, IdentityCustodyView } from '@we/backend-shared';
import { solidReactivity } from '@we/reactivity-solid';
import { baseFallback } from '@we/template-shell';
import { createRoot, type JSX } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mounted = vi.hoisted(() => ({ backends: [] as BackendConnector[], apps: 0 }));

vi.mock('../src/frameworks/solid/App', () => ({
  default: () => {
    mounted.apps += 1;
    return <div data-testid="we-app">WE's app</div>;
  },
}));

vi.mock('../src/frameworks/solid/providers/PlatformProvider', () => ({
  PlatformProvider: (props: { backend: BackendConnector; children: JSX.Element }) => {
    mounted.backends.push(props.backend);
    return <>{props.children}</>;
  },
}));

import { baseBag, BaseBoot, deploymentBase, handBackOnFailure } from '../src/frameworks/solid/base/BaseApp';
import { BASE_TIER, PRE_SIGN_IN_TIER, TEMPLATE_SURFACE } from '../src/shared/registries/templateSurface';
import type { WeSeedFile } from '../src/types/seed';

const HERE: BaseConnection = { id: 'this-device', kind: 'this-device', label: 'This computer', detail: 'Here' };
const SEED = { host: { ui: {} } } as unknown as WeSeedFile;
const PLATFORM = createBrowserPlatform() as PlatformAdapter;

async function until(check: () => boolean, ms = 2_000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 5))) if (check()) return;
  throw new Error('timed out waiting');
}

type Node = { id?: string; type?: string; props?: Record<string, unknown>; children?: unknown[] };

/** The first node of a template, at any depth and in any `$if` branch, that `match` accepts. */
function findNode(node: unknown, match: (n: Node) => boolean): Node | undefined {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findNode(item, match);
      if (found) return found;
    }
    return undefined;
  }
  const n = node as Node;
  if (typeof n.type === 'string' && match(n)) return n;
  for (const value of Object.values(n)) {
    const found = findNode(value, match);
    if (found) return found;
  }
  return undefined;
}

const connector = (initialize: BackendConnector['initialize']): BackendConnector =>
  ({ initialize }) as BackendConnector;
const unreachable = (e: unknown) => (e as Error)?.message === 'Failed to fetch';

afterEach(() => {
  mounted.backends = [];
  mounted.apps = 0;
  localStorage.clear();
});

describe('what a base screen is drawn with', () => {
  const build = () => {
    let store!: BaseStore;
    const dispose = createRoot((d) => {
      store = createBaseStore({ kind: 'computer', connections: async () => [HERE] } as unknown as BaseHost, {
        brand: { name: 'Test', mark: '' },
        onHandOff: async () => {},
        reactivity: solidReactivity,
        platform: PLATFORM,
      });
      return d;
    });
    return { store, dispose };
  };

  it('is the sign-in screen’s three groups, with the identity’s custody and its devices', () => {
    expect([...BASE_TIER]).toEqual(['session', 'appearance', 'navigation', 'keys', 'devices']);
    expect(BASE_TIER.slice(0, PRE_SIGN_IN_TIER.length)).toEqual([...PRE_SIGN_IN_TIER]);
  });

  it('is a bag of weApp.start alone, holding every member a template may name and none of the wiring', () => {
    const { store, dispose } = build();
    try {
      const all = baseBag(store) as unknown as Record<string, Record<string, Record<string, unknown>>>;
      expect(Object.keys(all).filter((key) => key.endsWith('Store'))).toEqual([]);
      const areas = Object.entries(all.weApp).filter(([, members]) => Object.keys(members).length);
      expect(areas.map(([area]) => area)).toEqual(['start']);
      const bag = { baseStore: all.weApp.start };
      const surface = Object.entries(TEMPLATE_SURFACE.baseStore!);
      const named = surface.flatMap(([name, spec]) => (spec === 'wiring' ? [] : [[name, spec] as const]));
      // Nothing of the store is past the tier: a member added outside it would be dropped here.
      for (const [, spec] of named) expect(BASE_TIER).toContain(spec.group);
      expect(Object.keys(bag.baseStore).sort()).toEqual(named.map(([name]) => name).sort());
      expect(bag.baseStore).toHaveProperty('devices');
      expect(bag.baseStore).toHaveProperty('did');
      expect(bag.baseStore).not.toHaveProperty('handBack');
    } finally {
      dispose();
    }
  });
});

describe('handBackOnFailure', () => {
  const host = {
    kind: 'computer',
    isUnreachable: unreachable,
    isRefused: (e: unknown) => (e as Error)?.message === 'Key not known there',
  } as BaseHost;

  it('passes a session through untouched', async () => {
    const session = { client: {}, ports: {} };
    const wrapped = handBackOnFailure(
      connector(async () => session as never),
      host,
      HERE,
      () => {},
    );
    expect(await wrapped.initialize({} as never)).toBe(session);
  });

  it('hands an unreachable place back to the offline state, a refusal to the choice, and leaves every other failure to the session', async () => {
    const back = vi.fn();
    const lost = handBackOnFailure(
      connector(async () => Promise.reject(new Error('Failed to fetch'))),
      host,
      HERE,
      back,
    );
    void lost.initialize({} as never);
    await until(() => back.mock.calls.length === 1);
    expect(back).toHaveBeenCalledWith("WE isn't responding.", 'offline');

    const refused = handBackOnFailure(
      connector(async () => Promise.reject(new Error('Key not known there'))),
      host,
      HERE,
      back,
    );
    void refused.initialize({} as never);
    await until(() => back.mock.calls.length === 2);
    expect(back).toHaveBeenLastCalledWith('Key not known there', 'connect');

    const failed = handBackOnFailure(
      connector(async () => Promise.reject(new Error('Wrong token'))),
      host,
      HERE,
      back,
    );
    await expect(failed.initialize({} as never)).rejects.toThrow('Wrong token');
    expect(back).toHaveBeenCalledTimes(2);
  });
});

describe('deploymentBase', () => {
  const pieces = (over: Partial<BundlePieces>): BundlePieces => ({
    bundleId: 'b',
    version: '1',
    name: 'Test app',
    description: '',
    icon: '',
    spaceTemplates: [],
    views: [],
    pages: [],
    themes: [],
    recordTypes: [],
    requiredRecordTypes: {},
    workflows: [],
    slots: [],
    starters: [],
    operations: {},
    ...over,
  });
  const app = { id: 'b--app', type: 'Column', meta: { name: 'App', role: 'app' } } as never;
  const base = { id: 'b--base', type: 'Column', meta: { name: 'Base', role: 'base' } } as never;

  it("is the base of the deployment's app, under its brand and first theme", () => {
    const found = deploymentBase(SEED, [
      pieces({ app, base, themes: [{ id: 'b--dark', name: 'Dark', overrides: {} } as never] }),
    ]);
    expect(found?.template).toBe(base);
    expect(found?.brand.name).toBe('Test app');
    expect(found?.theme?.id).toBe('b--dark');
  });

  it('is none for an app with no base, or a seed naming another app', () => {
    expect(deploymentBase(SEED, [pieces({ app })])).toBeUndefined();
    const other = { host: { ui: { app: 'elsewhere' } } } as unknown as WeSeedFile;
    expect(deploymentBase(other, [pieces({ app, base })])).toBeUndefined();
  });
});

describe('BaseBoot', () => {
  function boot(over: Partial<BaseHost>) {
    let store!: BaseStore;
    const made: BaseConnection[] = [];
    const host: BaseHost = {
      kind: 'computer',
      connections: async () => [HERE],
      connector: async (c) => (made.push(c), connector(async () => ({ client: {}, ports: {} }) as never)),
      isUnreachable: unreachable,
      ...over,
    };
    render(() => <BaseBoot host={host} platform={PLATFORM} seed={SEED} base={null} onStore={(s) => (store = s)} />);
    return { store: () => store, made };
  }

  it("gives the window the deployment's app name and mark before a session, and keeps the page's icon for an app with none", () => {
    document.title = 'WE';
    const icon = document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'icon' }));
    icon.setAttribute('href', '/favicon.ico');
    const host: BaseHost = {
      kind: 'computer',
      connections: async () => [],
      connector: async () => connector(async () => ({}) as never),
    };
    const draw = (brand: { name: string; mark: string }) =>
      render(() => <BaseBoot host={host} platform={PLATFORM} seed={SEED} base={{ template: baseFallback, brand }} />);
    try {
      draw({ name: 'Coasys', mark: 'data:image/svg+xml,%3Csvg%2F%3E' });
      expect(document.title).toBe('Coasys');
      expect(icon.getAttribute('href')).toBe('data:image/svg+xml,%3Csvg%2F%3E');

      icon.setAttribute('href', '/favicon.ico');
      draw({ name: 'Plain', mark: '' });
      expect(document.title).toBe('Plain');
      expect(icon.getAttribute('href')).toBe('/favicon.ico');
    } finally {
      icon.remove();
    }
  });

  it("mounts WE's app in the same page with the host's connector for the place chosen", async () => {
    const { store, made } = boot({});
    await until(() => mounted.apps === 1);
    expect(made).toEqual([HERE]);
    expect(store().stage()).toBe('session');
    expect(screen.getByTestId('we-app')).toBeTruthy();
    expect(mounted.backends).toHaveLength(1);
  });

  it('draws the executor failing to start, and the app only once it is up', async () => {
    let listener: ((s: { phase: 'ready' }) => void) | null = null;
    const { store } = boot({
      executor: {
        state: () => ({ phase: 'failed', reason: "Couldn't read the startup settings." }),
        subscribe: (l) => ((listener = l as never), () => {}),
        start: async () => {},
      },
    });
    await until(() => screen.queryByText("Couldn't read the startup settings.") !== null);
    expect(screen.getByText('Try again')).toBeTruthy();
    expect(mounted.apps).toBe(0);
    listener!({ phase: 'ready' });
    await until(() => mounted.apps === 1);
    expect(store().stage()).toBe('session');
  });

  it('takes the page back from the app when the executor stops under it, and starts it again', async () => {
    let listener: ((s: BaseExecutorState) => void) | null = null;
    const start = vi.fn(async () => {});
    const { store } = boot({
      executor: {
        state: () => ({ phase: 'ready' }),
        subscribe: (l) => ((listener = l), () => {}),
        start,
      },
    });
    await until(() => mounted.apps === 1);
    listener!({ phase: 'failed', reason: 'It was stopped outside the app.', stopped: true });
    await until(() => screen.queryByTestId('we-app') === null);
    expect(store().stage()).toBe('failed');
    expect(screen.getByText('It was stopped outside the app.')).toBeTruthy();
    // WE's own base, under the deployment's name: no "Electron", no "Try again" for a stop.
    expect(screen.getByText(`Start ${store().brand().name}`)).toBeTruthy();
    expect(screen.queryByText('Try again')).toBeNull();
    // The button's action (a synthetic click is refused by the gesture gate, as it should be).
    await store().retry();
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("says a failed Make made the identity, in the deployment's own base, rather than that nothing changed", async () => {
    const empty: IdentityCustodyView = {
      did: null,
      holdsMaster: false,
      unlock: 'os',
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
    };
    let state = empty;
    let store!: BaseStore;
    const host: BaseHost = {
      kind: 'computer',
      connections: async () => [HERE],
      connector: async () => connector(async () => ({ client: {}, ports: {} }) as never),
      identity: {
        state: async () => state,
        doors: {
          make: { step: { kind: 'create' } },
          link: { step: { kind: 'show-code' } },
          words: { step: { kind: 'restore' } },
        },
        // The custody service made and kept the identity; its publish did not go through.
        open: async () => ((state = { ...empty, pending: 'did:scid:coasys:1:QmTest' }), 'failed'),
      },
    };
    const base = deploymentBase(SEED);
    expect(base?.template.meta?.role).toBe('base');
    render(() => <BaseBoot host={host} platform={PLATFORM} seed={SEED} onStore={(s) => (store = s)} />);
    await until(() => screen.queryByText(/Create new identity/) !== null);
    expect(await store.makeIdentity()).toBe('failed');
    await until(() => screen.queryByText(/Couldn’t publish your identity/) !== null);
    expect(screen.queryByText(/Nothing was changed/)).toBeNull();
    // Nothing publishes it on its own, so the screen names the step that does and promises no other.
    expect(screen.getByText(/To publish it, choose Create new identity/)).toBeTruthy();
    expect(screen.queryByText(/tries again/)).toBeNull();
  });

  /*
    Lal's review of coasys/we#438: nothing but WE's own Create account and Sign in makes or unlocks the
    desktop executor's agent, and the custody service's steps run against it. A door drawn before then
    opens a step that fails.
  */
  const desktop = (agent: AgentSessionStatus) => {
    let store!: BaseStore;
    const host = desktopBaseHost({
      custody: { publicState: async () => ({}), open: async () => 'done' },
      readCustody: () => ({
        did: null,
        holdsMaster: false,
        unlock: 'os',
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
      }),
      readAgent: async () => agent,
      local: connector(async () => ({ client: {}, ports: {} }) as never),
    });
    render(() => <BaseBoot host={host} platform={PLATFORM} seed={SEED} onStore={(s) => (store = s)} />);
    return () => store;
  };
  const DOORS = ['Create new identity', 'Link to another device', 'Restore with recovery phrase'];

  it.each([
    [
      'a fresh desktop',
      { hasAgent: false, unlocked: false },
      'Create account',
      'Create an account first.',
      'First, create an account on this computer.',
    ],
    [
      'a locked desktop',
      { hasAgent: true, unlocked: false },
      'Sign in',
      'Sign in first.',
      'First, sign in to your account on this computer.',
    ],
  ])('draws no identity door on %s, and the way to %s', async (_, agent, action, note, line) => {
    const store = desktop(agent);
    await until(() => screen.queryByText(action) !== null);
    expect(screen.getByText(line)).toBeTruthy();
    for (const door of DOORS) expect(screen.queryByText(door)).toBeNull();
    expect(screen.queryByText(/No email or password/)).toBeNull();
    expect(screen.getByText('Skip for now')).toBeTruthy();
    const { make, link, words } = store().doors();
    for (const door of [make, link, words]) expect(door).toEqual({ open: false, note });
    expect(await store().makeIdentity()).toBe('failed');
    expect(store().error()).toBe(note);
    // The press needs a trusted event: what the drawn row invokes is read from the base and invoked.
    const row = findNode(
      deploymentBase(SEED)!.template,
      (n) => n.type === 'we-button' && JSON.stringify(n.props?.onClick) === '{"$invoke":"weApp.start.signIn"}',
    );
    expect(row).toBeTruthy();
    await store().signIn();
    await until(() => mounted.apps === 1);
  });

  it('draws the identity doors on a desktop whose agent is unlocked', async () => {
    const store = desktop({ hasAgent: true, unlocked: true });
    await until(() => screen.queryByText('Create new identity') !== null);
    for (const door of DOORS) {
      expect(screen.getByText(door).closest('we-button')?.hasAttribute('disabled')).toBe(false);
    }
    expect(screen.queryByText('Sign in')).toBeNull();
    expect(screen.queryByText('Create account')).toBeNull();
    expect(screen.queryByText(/No email or password/)).toBeNull();
    expect(store().signInFirst()).toBe('');
  });

  /*
    Lal's review of coasys/we#438: with the executor down the custody view has no `pending` either,
    so a Make that kept the master key and failed to publish was told "Nothing was changed". Nothing
    tells the base that a failed step changed nothing, so it does not say so.
  */
  it('says a failed step did not finish, and never that nothing was changed', async () => {
    const empty: IdentityCustodyView = {
      did: null,
      holdsMaster: false,
      unlock: 'os',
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
    };
    let store!: BaseStore;
    const host: BaseHost = {
      kind: 'computer',
      connections: async () => [HERE],
      connector: async () => connector(async () => ({ client: {}, ports: {} }) as never),
      identity: {
        state: async () => empty,
        doors: {
          make: { step: { kind: 'create' } },
          link: { step: { kind: 'show-code' } },
          words: { step: { kind: 'restore' } },
        },
        // Failed, with no `pending` to say whether the key was kept (the executor was down).
        open: async () => 'failed',
      },
    };
    render(() => <BaseBoot host={host} platform={PLATFORM} seed={SEED} onStore={(s) => (store = s)} />);
    await until(() => screen.queryByText(/Create new identity/) !== null);
    expect(await store.makeIdentity()).toBe('failed');
    await until(() => screen.queryByText('Something went wrong. Try again.') !== null);
    expect(screen.queryByText(/Nothing was changed/)).toBeNull();
  });

  /*
    Lal's review of coasys/we#438: an identity that could not be read is drawn on the connection
    choice with its reason, and that screen had no "Try again", so the only way to read it again was
    to relaunch. Pressing it here reads the identity again.
  */
  it('offers "Try again" beside a reason on the connection choice, and reads the identity again', async () => {
    let store!: BaseStore;
    let reads = 0;
    const host: BaseHost = {
      kind: 'computer',
      connections: async () => [HERE],
      connector: async () => connector(async () => ({ client: {}, ports: {} }) as never),
      identity: {
        state: async () => {
          reads += 1;
          throw new Error('the custody service did not answer');
        },
        doors: {
          make: { step: { kind: 'create' } },
          link: { step: { kind: 'show-code' } },
          words: { step: { kind: 'restore' } },
        },
        open: async () => 'failed',
      },
    };
    render(() => <BaseBoot host={host} platform={PLATFORM} seed={SEED} onStore={(s) => (store = s)} />);
    await until(() => screen.queryByText(/Couldn't read your identity/) !== null, 15_000);
    expect(store.stage()).toBe('connect');
    expect(screen.getByText('Where to keep your spaces')).toBeTruthy();
    expect(screen.getByText('Try again').closest('we-button')).toBeTruthy();
    // The press itself needs a trusted event (the base app's gesture gate), which jsdom cannot make:
    // what the drawn control invokes is read from the deployment's own base, and invoked as a press would.
    const connect = findNode(deploymentBase(SEED)!.template, (n) => n.id === 'base__connect');
    // The list of hosts has a "Try again" of its own (it asks the index); this is the one that retries the choice.
    const buttons: Node[] = [];
    findNode(connect, (n) => {
      if (n.type === 'we-button' && n.children?.[0] === 'Try again') buttons.push(n);
      return false;
    });
    expect(buttons.map((b) => b.props?.onClick)).toContainEqual({ $invoke: 'weApp.start.retry' });
    const before = reads;
    await store.retry();
    expect(reads).toBeGreaterThan(before);
  }, 40_000);

  /*
    The connection choice WE's own base never asks for: the store lands on it when the first place
    could not be taken. A press needs a trusted event, which jsdom cannot make, so what each drawn
    control invokes is read from the fallback and invoked as a press would.
  */
  const fallbackButton = (label: string) =>
    findNode(
      findNode(baseFallback, (n) => n.id === 'chrome__connect'),
      (n) => n.type === 'we-button' && JSON.stringify(n.children ?? []).includes(label),
    );

  it('says why a connection could not be made, and offers the place again, rather than waiting forever', async () => {
    let refuse = true;
    const { store, made } = boot({
      connector: async (c) => {
        made.push(c);
        if (refuse) throw new Error('This node refused the connection.');
        return connector(async () => ({ client: {}, ports: {} }) as never);
      },
    });
    await until(() => screen.queryByText('This node refused the connection.') !== null);
    expect(store().stage()).toBe('connect');
    expect(screen.getByText('Can’t connect')).toBeTruthy();
    expect(screen.queryByText('Connecting…')).toBeNull();
    expect(screen.getByText('Connect to This computer').closest('we-button')).toBeTruthy();
    expect(fallbackButton('Connect to')?.props?.onClick).toEqual({
      $invoke: 'weApp.start.choose',
      args: [{ $: 'place.id' }],
    });
    refuse = false;
    await store().choose(HERE.id);
    await until(() => mounted.apps === 1);
    expect(made).toHaveLength(2);
  });

  it("reads the host list from the seed's hosting index on a cold launch, before a session has registered the seed", async () => {
    const read: Array<string | null> = [];
    const { defaultHostingIndex } = await import('../src/shared/hosting/indexClient');
    const seed = { host: { ui: {} }, hostingIndex: { development: 'https://hosting.example.org' } } as WeSeedFile;
    const hosted = {
      directory: async () => {
        read.push(defaultHostingIndex());
        return { state: 'listed' as const, hosts: [] };
      },
      addByAddress: async () => HERE,
    };
    const host: BaseHost = {
      kind: 'browser',
      connections: async () => [],
      connector: async () => connector(async () => ({}) as never),
      hosted,
    };
    render(() => <BaseBoot host={host} platform={PLATFORM} seed={seed} base={null} />);
    await until(() => read.length > 0);
    expect(read).toEqual(['https://hosting.example.org']);
  });

  it('shows a browser one title, one line and one Link this browser button, with no host group', async () => {
    const CONNECT_ROW: BaseConnection = {
      id: 'connect',
      kind: 'connect',
      label: 'Link this browser',
      detail: 'Old text',
    };
    let store!: BaseStore;
    const host: BaseHost = {
      kind: 'browser',
      connections: async () => [CONNECT_ROW],
      connector: async () => connector(async () => ({ client: {}, ports: {} }) as never),
    };
    // No `base` prop: the screen is the deployment's own base, the Coasys one.
    render(() => <BaseBoot host={host} platform={PLATFORM} seed={SEED} onStore={(s) => (store = s)} />);
    await until(() => screen.queryByText('Use Coasys in this browser') !== null);
    expect(store.stage()).toBe('connect');
    expect(screen.getByText('Approve this browser on your phone or computer to open your spaces here.')).toBeTruthy();
    expect(screen.getByText('Link this browser').closest('we-button')).toBeTruthy();
    expect(screen.queryByText('My hosts')).toBeNull();
    expect(screen.queryByText('Where to keep your spaces')).toBeNull();
    expect(screen.queryByText('Old text')).toBeNull();
  });

  it('says why the list of places could not be read, and reads it again on "Try again"', async () => {
    let fail = true;
    const { store } = boot({
      connections: async () => {
        if (fail) throw new Error('the shell did not answer');
        return [HERE];
      },
    });
    await until(() => screen.queryByText("Couldn't load the list: the shell did not answer") !== null);
    expect(store().stage()).toBe('connect');
    expect(screen.getByText('Try again').closest('we-button')).toBeTruthy();
    expect(fallbackButton('Try again')?.props?.onClick).toEqual({ $invoke: 'weApp.start.retry' });
    fail = false;
    await store().retry();
    await until(() => mounted.apps === 1);
  });

  it('takes the page back to the offline state when the place cannot be reached', async () => {
    const { store } = boot({
      connector: async () => connector(async () => Promise.reject(new Error('Failed to fetch'))),
    });
    await until(() => mounted.backends.length === 1);
    // The app's boot reaches the backend; here, the test plays that part.
    void mounted.backends[0].initialize({} as never);
    await until(() => store().stage() === 'offline');
    await until(() => screen.queryByText('Can’t connect') !== null);
    expect(screen.queryByTestId('we-app')).toBeNull();
    expect(screen.getByText(`${store().brand().name} isn't responding.`)).toBeTruthy();
  });
});
