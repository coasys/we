/**
 * A module store is built before the host stores publish their slices — and what that used to cost.
 *
 * `createModuleStoreDeps` hands out closures that forward to a mutable `services` object. At
 * construction most of that object is empty, so `() => services.dataset?.() ?? null` reads **nothing
 * reactive**, and a module doing the obvious thing:
 *
 * ```ts
 * effect(() => attach(deps.dataset?.() ?? null));
 * ```
 *
 * gets an effect whose first run tracks zero dependencies. A reactive framework never runs that effect
 * again, so the module is handed `null` once and for ever. Nothing throws and nothing warns.
 *
 * It is not hypothetical: the live module shipped with no controls at all because its availability was
 * derived from a transport that had never been opened. The fix is a revision every forwarding closure
 * reads, so an effect over a service always has at least one dependency however early it runs.
 *
 * Tested with a real Solid effect rather than a stub, because the whole failure is about what a
 * framework does with an effect that tracked nothing — which a fake `effect` cannot reproduce. Solid
 * queues effects rather than running them inline, so every assertion here waits a microtask; asserting
 * synchronously reads the frame before the queue is flushed and fails whether or not the fix works.
 */
import { allMarks, liveView, notifyLiveViewChanged, reportPointer } from '@shared/liveView';
import {
  createModuleStoreDeps,
  provideModuleHostServices,
  resetModuleHostServices,
} from '@shared/registries/moduleHostServices';
import { liveSurfaceMarks } from '@solid/components/LiveView';
import { solidReactivity } from '@we/reactivity-solid';
import { createEffect, createMemo, createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(() => {
  resetModuleHostServices();
  // The registry is a module-level singleton, so a test that registers something has to take it back
  // out or the next one inherits it.
  liveView.marks.clear();
  liveView.pointerListeners.clear();
  liveView.pointerBySource.clear();
});

/** The deps a module gets, wired to Solid exactly as the host wires them. */
const solidDeps = () => createModuleStoreDeps(solidReactivity);

/** Let Solid's effect queue drain. */
const settled = () => Promise.resolve();

describe('a service published after the store was built', () => {
  it('re-runs an effect that read it before it existed', async () => {
    const dispose = createRoot((disposer) => {
      const deps = solidDeps();
      const seen: (string | null)[] = [];
      // The shape every module writes, and the one that used to be born dead.
      createEffect(() => void seen.push(deps.datasetUri?.() ?? null));
      return { disposer, seen, deps };
    });
    await settled();
    expect(dispose.seen).toEqual([null]);

    const [uri, setUri] = createSignal<string | null>('neighbourhood://one');
    provideModuleHostServices({ datasetUri: () => uri() });
    await settled();
    // The effect ran again, which is the whole point: before the revision it had no dependency to be
    // woken by, so this stayed `[null]` for the life of the app.
    expect(dispose.seen).toEqual([null, 'neighbourhood://one']);

    // And once bound it tracks the store's own signal, so a space switch still reaches the module.
    setUri('neighbourhood://two');
    await settled();
    expect(dispose.seen).toEqual([null, 'neighbourhood://one', 'neighbourhood://two']);
    dispose.disposer();
  });

  it('passes the share progress of the space through, and wakes a reader when it settles', async () => {
    const [sharing, setSharing] = createSignal<'' | 'sharing' | 'failed'>('sharing');
    const held = createRoot((disposer) => {
      const deps = solidDeps();
      const seen: string[] = [];
      createEffect(() => void seen.push(deps.datasetSharing?.() ?? '?'));
      return { disposer, seen };
    });
    await settled();
    expect(held.seen).toEqual(['']);

    provideModuleHostServices({ datasetSharing: () => sharing() });
    await settled();
    expect(held.seen).toEqual(['', 'sharing']);

    setSharing('');
    await settled();
    expect(held.seen).toEqual(['', 'sharing', '']);
    held.disposer();
  });

  it('wakes an effect for every late-bound accessor a module might read', async () => {
    const held = createRoot((disposer) => {
      const deps = solidDeps();
      const runs = { dataset: 0, selfId: 0, callOnScreen: 0, datasetRefKey: 0 };
      createEffect(() => {
        deps.dataset?.();
        runs.dataset += 1;
      });
      createEffect(() => {
        deps.selfId?.();
        runs.selfId += 1;
      });
      createEffect(() => {
        deps.callOnScreen?.();
        runs.callOnScreen += 1;
      });
      createEffect(() => {
        deps.datasetRefKey?.();
        runs.datasetRefKey += 1;
      });
      return { disposer, runs };
    });
    await settled();
    expect(Object.values(held.runs).every((count) => count === 1)).toBe(true);

    provideModuleHostServices({ selfId: () => 'did:test:me' });
    await settled();
    // Every one of them, not only the slice that arrived: a module cannot know which publish carries
    // the service it is waiting for, and a revision that woke only the named one would be a rule
    // nobody could see they had broken.
    expect(Object.values(held.runs).every((count) => count === 2)).toBe(true);
    held.disposer();
  });

  it('bumps after the assignment, so a woken effect sees the new slice', async () => {
    const held = createRoot((disposer) => {
      const deps = solidDeps();
      const seen: (string | null)[] = [];
      createEffect(() => void seen.push(deps.selfId?.() ?? null));
      return { disposer, seen };
    });
    await settled();

    provideModuleHostServices({ selfId: () => 'did:test:me' });
    await settled();
    // Bumping before the assignment would re-run the effect against the frame before the slice — one
    // read too early, which reads as the publish not having happened.
    expect(held.seen.at(-1)).toBe('did:test:me');
    held.disposer();
  });

  it('forwards every id that is me beside this device’s, so a module can tell the two apart', async () => {
    const held = createRoot((disposer) => {
      const deps = solidDeps();
      const seen: { self: string | null; selves: string[] }[] = [];
      createEffect(() => void seen.push({ self: deps.selfId?.() ?? null, selves: deps.selfIds() }));
      return { disposer, seen };
    });
    await settled();
    // Before login: nobody, and an empty list rather than an absent one.
    expect(held.seen.at(-1)).toEqual({ self: null, selves: [] });

    provideModuleHostServices({
      selfId: () => 'did:key:phone',
      selfIds: () => ['did:key:phone', 'did:key:laptop', 'did:scid:me'],
    });
    await settled();
    expect(held.seen.at(-1)).toEqual({
      self: 'did:key:phone',
      selves: ['did:key:phone', 'did:key:laptop', 'did:scid:me'],
    });
    held.disposer();
  });

  it('gives this device as the whole list when the host knows only this device', async () => {
    // A poll reads my vote through `selfIds`: an empty list here would make every press a new vote.
    const held = createRoot((disposer) => {
      const deps = solidDeps();
      const seen: string[][] = [];
      createEffect(() => void seen.push(deps.selfIds()));
      return { disposer, seen };
    });
    provideModuleHostServices({ selfId: () => 'did:key:phone' });
    await settled();
    expect(held.seen.at(-1)).toEqual(['did:key:phone']);
    held.disposer();
  });
});

describe('asking the host to show a part', () => {
  it('answers no before the space publishes, so the module shows the part its own way', () => {
    const deps = createModuleStoreDeps({ signal: (v) => [() => v, () => {}], effect: (fn) => fn() });
    expect(deps.showPart?.('feed.feedView')).toBe(false);
  });

  it('reaches the space published after the store was built', () => {
    const deps = createModuleStoreDeps({ signal: (v) => [() => v, () => {}], effect: (fn) => fn() });
    const asked: string[] = [];
    provideModuleHostServices({ showPart: (part) => (asked.push(part), true) });
    expect(deps.showPart?.('feed.feedView')).toBe(true);
    expect(asked).toEqual(['feed.feedView']);
  });
});

describe('a module registering before any component exists', () => {
  /**
   * The failure this is here for: no cursors at all, of any kind, ever.
   *
   * `PlatformProvider` builds every module store *before* `App` renders, so a module registering a
   * decoration accessor or a pointer listener does so before `LiveViewHost` has mounted. Forwarded
   * through that component's binding, those calls were `undefined?.decorate(…)` — answering with a
   * no-op unsubscribe, for ever. Nothing a module asked to draw was drawn and this agent's pointer was
   * never reported, and because both forwarders returned a plausible unsubscribe, nothing threw.
   *
   * Registration therefore lands in the shared registry, where there is nothing to be early for. These
   * assertions go through the kernel a module is actually handed, not the registry, so they fail if the
   * wiring goes back to forwarding.
   */
  it('registers a decoration accessor with no view binding published', () => {
    const deps = createModuleStoreDeps({ signal: (v) => [() => v, () => {}], effect: (fn) => fn() });
    const mark = {
      id: 'did:test:ana',
      at: { surface: 'route:/x', kind: 'viewport' as const, x: 0.5, y: 0.5 },
      node: { type: 'we-live-cursor' },
    };

    const stop = deps.kernels.view!.decorate(() => [mark]);
    expect(allMarks(liveView)).toEqual([mark]);
    // And the unsubscribe is real rather than a placeholder that silently kept it registered.
    stop();
    expect(allMarks(liveView)).toEqual([]);
  });

  it('registers a pointer listener with no view binding published', () => {
    const deps = createModuleStoreDeps({ signal: (v) => [() => v, () => {}], effect: (fn) => fn() });
    const seen: unknown[] = [];

    const stop = deps.kernels.view!.onPointer((at) => void seen.push(at));
    reportPointer(liveView, 'document', { surface: 'route:/x', kind: 'viewport', x: 0.25, y: 0.5 });
    expect(seen).toHaveLength(1);
    stop();
    reportPointer(liveView, 'document', null);
    expect(seen).toHaveLength(1);
  });

  it('degrades the two halves that genuinely need the app, rather than pretending', () => {
    const deps = createModuleStoreDeps({ signal: (v) => [() => v, () => {}], effect: (fn) => fn() });
    // `frame` and `apply` need the router, the DOM and the shell's insets. With no component they answer
    // honestly and do nothing — which a module must survive, since it is the boot window every time.
    expect(deps.kernels.view!.frame()).toEqual({ path: '' });
    expect(() => deps.kernels.view!.apply({ path: '/somewhere' })).not.toThrow();
  });
});

describe('registering from inside a computation', () => {
  /**
   * The failure that froze the tab: `markDownstream` recursion until the stack went.
   *
   * The registry's version signal was bumped by reading it and writing the sum. Called from inside a
   * computation — a canvas registering itself as the graph first read its decorations — that scope then
   * depended on a signal it had just written, so it re-ran, wrote again, and recursed. The only visible
   * symptom was a hung page and a stack of one repeated frame, and it bit hardest on a space change,
   * where the canvas id changes and the cycle restarts.
   *
   * Driven through a real Solid memo, because the bug is entirely about what the framework does with a
   * write that lands inside a tracking scope.
   */
  it('does not re-enter a computation that reads what it writes', async () => {
    const held = createRoot((disposer) => {
      let runs = 0;
      const marks = createMemo(() => {
        runs += 1;
        if (runs > 50) return 0;
        /*
          Both halves of the hazard in one computation, on every run: read through `liveSurfaceMarks`,
          which reads the registry's version signal, and notify the registry, which bumps it. That is
          exactly what `GraphHost` did — `registerLiveCanvas` mutated the surface map and notified on
          each computation of the memo that the graph's decorations were read through.
        */
        const seen = liveSurfaceMarks('canvas:test').length;
        notifyLiveViewChanged();
        return seen;
      });
      marks();
      return { disposer, runs: () => runs };
    });

    await Promise.resolve();
    // A handful at most — the point is that it terminates. Before the fix this never returned.
    expect(held.runs()).toBeLessThan(10);
    held.disposer();
  });
});
