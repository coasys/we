/**
 * The shell overlay's router binding: `ShellRouterRoot` filling the overlay's route store from a real
 * `MemoryRouter`. The store's own behaviour, under both reactivity ports, is `shellRouteStore.test.ts`.
 *
 * `ShellRouteStore` implements the same `RouteStore` contract the main router does, but over a
 * `MemoryRouter` — the overlay's URL is deliberately not the browser's, so profile and settings
 * never push history entries at the app behind them. That difference is exactly what made the
 * store's `params`/`setParam` easy to forget when the routing work added them: nothing in the type
 * system objected, because app-shell has no typecheck script (audit P3-1), and every
 * `{ $: 'navigation.params.x' }` inside a shell surface silently read `undefined`.
 *
 * These assert against the memory location rather than `window.location`, which is the whole
 * point: a shell param that leaked into the browser URL would be a different bug of equal size.
 */
import { createMemoryHistory, MemoryRouter, Route } from '@solidjs/router';
import { render, waitFor } from '@solidjs/testing-library';
import { solidReactivity } from '@we/reactivity-solid';
import { createSignal } from 'solid-js';
import { beforeEach, describe, expect, it } from 'vitest';

import { ShellRouterRoot } from '../src/frameworks/solid/layouts/ShellRouterRoot';
import { StoreRegistryContext } from '../src/frameworks/solid/stores/useStore';
import { createLeaveGuards } from '../src/shared/leaveGuards';
import type { RouteStore } from '../src/shared/stores/RouteStore';
import { createShellRouteStore } from '../src/shared/stores/ShellRouteStore';
import type { StoreRegistry } from '../src/shared/stores/storeRegistry';

/** A stand-in for the store above the overlay, mutable so a test can steer it. */
const shellMock = {
  pending: null as string | null,
  remembered: [] as string[],
  acknowledged: [] as string[],
  leaveAnswer: false,
};

/** An openView's count, as the store's `openRequests` exposes it — a test bumps it as openView does. */
let asks: () => number;
let setAsks: (n: number) => void;

const stores = {
  shellStore: {
    takePendingPath: () => {
      const path = shellMock.pending;
      shellMock.pending = null;
      return path;
    },
    peekPendingPath: () => shellMock.pending,
    openRequests: () => asks(),
    acknowledgeOpenPath: (path: string) => {
      shellMock.acknowledged.push(path);
      if (shellMock.pending === path) shellMock.pending = null;
    },
    rememberShellPath: (path: string) => {
      shellMock.remembered.push(path);
      if (shellMock.pending === path) shellMock.pending = null;
    },
    requestLeave: () => Promise.resolve(shellMock.leaveAnswer),
  },
} as unknown as Partial<StoreRegistry>;

beforeEach(() => {
  shellMock.pending = null;
  shellMock.remembered = [];
  shellMock.acknowledged = [];
  [asks, setAsks] = createSignal(0);
  readAtSetup = undefined;
});

/** What a page under the overlay read of its address as it was set up, as `syncParam` state reads it. */
let readAtSetup: Record<string, string> | undefined;

async function mountStore(initial = '/settings'): Promise<RouteStore> {
  let store!: RouteStore;

  // A memory history seeded before mount — the overlay's location, entirely separate from the
  // browser's. There is no `initialEntries` on this router; the history *is* the seam.
  const history = createMemoryHistory();
  history.set({ value: initial });

  render(() => {
    // Made where the overlay is built, as `TemplateLayout` makes it, and handed to its router root.
    const shellRoute = createShellRouteStore({ reactivity: solidReactivity });
    store = shellRoute;
    return (
      <StoreRegistryContext.Provider value={stores}>
        <MemoryRouter
          root={(props) => (
            <ShellRouterRoot store={shellRoute} leaveGuards={createLeaveGuards()}>
              {props.children}
            </ShellRouterRoot>
          )}
          history={history}
        >
          <Route
            path="*"
            component={() => {
              readAtSetup ??= { ...store.params() };
              return null;
            }}
          />
        </MemoryRouter>
      </StoreRegistryContext.Provider>
    );
  });

  // The store's signals start empty; ShellRouterRoot fills them from inside the router context.
  await waitFor(() => expect(store?.currentPath()).toBe(initial.split('?')[0]));
  return store;
}

/*
  The overlay has its own address, and a relative path in a shell schema is from it. It used to be
  resolved against the browser's address, the page behind the overlay, so a Settings link written
  relative would have gone under whatever space was open.
*/
describe('shellRouteStore relative paths', () => {
  it('resolves against the overlay’s address, not the page behind it', async () => {
    window.history.replaceState(null, '', '/space/abc/board');
    const store = await mountStore('/settings/ai');

    store.navigate('../modules', { base: { depth: 2 } });
    await waitFor(() => expect(store.currentPath()).toBe('/settings/modules'));

    store.navigate('~/profile');
    await waitFor(() => expect(store.currentPath()).toBe('/profile'));
    expect(window.location.pathname).toBe('/space/abc/board');
  });
});

describe('shellRouteStore params', () => {
  it('exposes the RouteStore param members at all', async () => {
    // The regression itself: these were simply absent from the object literal.
    const store = await mountStore();
    expect(typeof store.params).toBe('function');
    expect(typeof store.setParam).toBe('function');
  });

  it('reads params from the memory location', async () => {
    const store = await mountStore('/settings?tab=modules');
    expect(store.params()).toEqual({ tab: 'modules' });
  });

  it('setParam writes the reactive record, and null removes', async () => {
    const store = await mountStore();
    expect(store.params()).toEqual({});

    store.setParam('tab', 'modules');
    await waitFor(() => expect(store.params()).toEqual({ tab: 'modules' }));

    store.setParam('tab', null);
    await waitFor(() => expect(store.params()).toEqual({}));
  });

  it('keeps the overlay out of the browser URL', async () => {
    const before = window.location.href;
    const store = await mountStore();

    store.setParam('tab', 'modules');
    await waitFor(() => expect(store.params()).toEqual({ tab: 'modules' }));

    // A shell param reaching window.location would mean the overlay had stopped being isolated.
    expect(window.location.href).toBe(before);
  });

  it('leaves the path alone when only a param changes', async () => {
    const store = await mountStore();

    store.setParam('tab', 'modules');
    await waitFor(() => expect(store.params()).toEqual({ tab: 'modules' }));
    expect(store.currentPath()).toBe('/settings');
    expect(store.segments()).toEqual(['settings']);
  });
});

/**
 * Surviving a remount.
 *
 * The overlay's `MemoryRouter` is mounted inside `TemplateLayout`, which is the main Router's root
 * — so anything that rebuilds the main route table takes the overlay down with it, and a fresh
 * `MemoryRouter` starts at `/`. Removing a section from a space did exactly that: you were on that
 * space's settings page and landed on the account page, having asked for neither.
 *
 * The memory has to live in `ShellStore`, above the Router, because that is the only thing in the
 * chain that outlives the overlay. These assert the overlay's half of that contract: it reports
 * where it is, and it asks on the way back up.
 */
describe('shellRouteStore remount survival', () => {
  it('reports where it is, so something above it can put it back', async () => {
    await mountStore('/spaces/abc');

    await waitFor(() => expect(shellMock.remembered).toContain('/spaces/abc'));
  });

  it('keeps reporting as the overlay moves, not only once on mount', async () => {
    const store = await mountStore('/spaces');
    store.navigate('/spaces/abc');

    await waitFor(() => expect(shellMock.remembered.at(-1)).toBe('/spaces/abc'));
  });

  it('goes where it is sent on mount', async () => {
    // The restore path: nothing pending from a click, so the store above answers with where the
    // overlay was standing before it was torn down.
    shellMock.pending = '/spaces/abc';
    const store = await mountStore('/');

    await waitFor(() => expect(store.currentPath()).toBe('/spaces/abc'));
  });

  it('has the query it is sent to before the pages under it are set up', async () => {
    // Opened at a shelf of the marketplace: the page's `syncParam` state reads `shelf` once, as it mounts.
    shellMock.pending = '/parts?shelf=mine';
    const store = await mountStore('/');

    expect(readAtSetup).toEqual({ shelf: 'mine' });
    await waitFor(() => expect(store.currentPath()).toBe('/parts'));
    expect(store.params()).toEqual({ shelf: 'mine' });
  });

  it('stays put when it is already where it was sent', async () => {
    shellMock.pending = '/spaces/abc';
    const store = await mountStore('/spaces/abc');

    await waitFor(() => expect(store.currentPath()).toBe('/spaces/abc'));
  });

  it('acknowledges an open ask for the page it already stands on rather than leaving it pending', async () => {
    // Stop hosting pressed twice while `/stop` is open: the second ask must not wait in pending for
    // a remount to replay over wherever the person moved on to.
    const store = await mountStore('/stop');
    shellMock.pending = '/stop';
    setAsks(1);

    await waitFor(() => expect(shellMock.acknowledged).toEqual(['/stop']));
    expect(shellMock.pending).toBeNull();
    expect(store.currentPath()).toBe('/stop');
  });

  it('navigates to an open ask for another page, acknowledged by the report of arriving', async () => {
    const store = await mountStore('/stop');
    shellMock.pending = '/users';
    setAsks(1);

    await waitFor(() => expect(store.currentPath()).toBe('/users'));
    await waitFor(() => expect(shellMock.pending).toBeNull());
    expect(shellMock.acknowledged).toEqual([]);
  });

  it('answers an open ask whose move the leave guard’s Stay refused — pending, it would replay', async () => {
    /*
      A guard holds `/stop` (unsaved work); an open asks for `/users`. The router asks, the person
      stays: the open is acknowledged with the destination it was refused, so a remount does not
      replay a move they already declined.
    */
    const guards = createLeaveGuards();
    guards.hold({ active: () => true, message: 'Unsaved work' });
    let store!: RouteStore;
    const history = createMemoryHistory();
    history.set({ value: '/stop' });
    render(() => {
      const shellRoute = createShellRouteStore({ reactivity: solidReactivity });
      store = shellRoute;
      return (
        <StoreRegistryContext.Provider value={stores}>
          <MemoryRouter
            root={(props) => (
              <ShellRouterRoot store={shellRoute} leaveGuards={guards}>
                {props.children}
              </ShellRouterRoot>
            )}
            history={history}
          >
            <Route path="*" component={() => null} />
          </MemoryRouter>
        </StoreRegistryContext.Provider>
      );
    });
    await waitFor(() => expect(store.currentPath()).toBe('/stop'));

    shellMock.leaveAnswer = false; // Stay
    shellMock.pending = '/users';
    setAsks(1);

    await waitFor(() => expect(shellMock.acknowledged).toEqual(['/users']));
    expect(shellMock.pending).toBeNull();
    expect(store.currentPath()).toBe('/stop');
  });
});

/*
  A move inside the overlay with a query: the page it lands on reads the new query as it is set up.
  The query used to be taken in an effect, which runs after the router has drawn the new page, so a
  link to `/examples?mood=calm` set up its page from the query of the page it left.
*/
describe('shellRouteStore moves with a query', () => {
  it('has the new query before the page it lands on is set up', async () => {
    const reads: Record<string, Record<string, string>> = {};
    let store!: RouteStore;
    const history = createMemoryHistory();
    history.set({ value: '/detail?id=one' });
    render(() => {
      const shellRoute = createShellRouteStore({ reactivity: solidReactivity });
      store = shellRoute;
      const page = (name: string) => () => {
        reads[name] = { ...store.params() };
        return null;
      };
      return (
        <StoreRegistryContext.Provider value={stores}>
          <MemoryRouter
            root={(props) => (
              <ShellRouterRoot store={shellRoute} leaveGuards={createLeaveGuards()}>
                {props.children}
              </ShellRouterRoot>
            )}
            history={history}
          >
            <Route path="/detail" component={page('detail')} />
            <Route path="/browse" component={page('browse')} />
          </MemoryRouter>
        </StoreRegistryContext.Provider>
      );
    });
    await waitFor(() => expect(store.currentPath()).toBe('/detail'));

    store.navigate('/browse', { query: { mood: ['calm'] } });
    await waitFor(() => expect(store.currentPath()).toBe('/browse'));
    expect(reads.browse).toEqual({ mood: 'calm' });
  });
});
