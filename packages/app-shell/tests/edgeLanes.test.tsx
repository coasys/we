/**
 * The lanes at the window's edges: a panel pushing the content aside is framed inside its edge's
 * lane, as thick as the room the content gives up — and a drag that takes it out of the lane carries
 * on once the lane's frame, and the grip with it, is gone. Driven through the real shell store and
 * dock registry; where the lanes are on screen is the browser harness's (`dockLanes`).
 */
import { cleanup, render } from '@solidjs/testing-library';
import { solidReactivity } from '@we/reactivity-solid';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EdgeLanes } from '../src/frameworks/solid/components/EdgeLanes';
import { PanelHost } from '../src/frameworks/solid/components/PanelHost';
import { declareAppEdges, shellHost } from '../src/frameworks/solid/stores/hostState';
import { StoreRegistryContext } from '../src/frameworks/solid/stores/useStore';
import { createBrowserPlatform } from '../src/shared/platform/browser';
import { DOCK_FRAME_ATTR, dockFrame, dockRegistry, registerHostDockStore } from '../src/shared/registries/dockRegistry';
import { provideChromeBag } from '../src/shared/registries/templateBag';
import { setTemplatePanels } from '../src/shared/registries/templatePanels';
import { buildTemplateBag, CHROME_TIER } from '../src/shared/registries/templateSurface';
import { createHostPrompts } from '../src/shared/stores/prompts';
import type { ShellStore } from '../src/shared/stores/ShellStore';
import { createShellStore } from '../src/shared/stores/ShellStore';

// What each case registered as a host dock store, taken away when it ends.
const hostStoreReleases: (() => void)[] = [];

const HOST = 'edge-test';
const ID = `${HOST}:panel`;

let release: (() => void)[] = [];

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState({}, '', '/space/test');
  hostStoreReleases.push(registerHostDockStore(HOST, { edge: () => 'right', size: () => 'md', float: () => false }));
  const entry = { id: ID, moduleId: HOST, edge: 'edge', size: 'size', float: 'float', node: { type: 'Column' } };
  dockRegistry.register({ ...entry, node: dockFrame(entry as never, { type: 'span', children: ['Notes'] }) } as never);
  setTemplatePanels(
    [{ id: 'panel', module: HOST, dock: 'panel', snap: 'right', displace: true, box: { width: 320 } }],
    'edge-test',
  );
});

afterEach(() => {
  cleanup();
  setTemplatePanels(undefined);
  dockRegistry.remove(ID);
  for (const release of hostStoreReleases.splice(0).reverse()) release();
  release.forEach((done) => done());
  release = [];
  declareAppEdges(undefined);
});

function mount() {
  let store!: ShellStore;
  render(() => {
    store = createShellStore({
      reactivity: solidReactivity,
      platform: createBrowserPlatform(),
      host: shellHost,
      prompts: createHostPrompts(solidReactivity),
    });
    release.push(provideChromeBag(buildTemplateBag({ shellStore: store } as never, { grants: CHROME_TIER }) as never));
    return (
      <StoreRegistryContext.Provider value={{ shellStore: store }}>
        <EdgeLanes />
        <PanelHost />
      </StoreRegistryContext.Provider>
    );
  });
  return { store, lane: () => document.querySelector<HTMLElement>('[data-we-edge-lanes="right"]') };
}

describe('the lanes at the edges', () => {
  it('frames a panel pushing the content aside inside its edge’s lane, as thick as the room it takes', async () => {
    const { store, lane } = mount();
    expect(store.dockGeometry()[ID]?.inLane).toBe(true);
    expect(lane()?.querySelector(`[${DOCK_FRAME_ATTR}="${ID}"]`)).not.toBeNull();
    // The content slot is a lazily loaded component.
    await vi.waitFor(() => expect(lane()?.textContent).toContain('Notes'));
    expect((lane()?.firstElementChild as HTMLElement).style.width).toBe(`${store.contentInset().right}px`);
  });

  /*
    A drag out of a lane takes the panel out of the lane — and its frame, and the grip being dragged,
    with it. The grip's own events stop there; the window's go on.
  */
  it('carries a drag on from the window once the panel has left its lane', () => {
    const { store, lane } = mount();
    store.beginDockMove(ID, 1000, 10);
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 600, clientY: 200 }));
    expect(store.dockGeometry()[ID]?.inLane).toBeFalsy();
    expect(store.dockGeometry()[ID]?.floating).toBe(true);
    expect(lane()).toBeNull();

    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 500, clientY: 250 }));
    const left = parseFloat(store.dockGeometry()[ID]?.left ?? '');
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 500, clientY: 250 }));
    expect(store.movingDock()).toBeNull();
    // Landed where it was let go, and nothing more follows the pointer.
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 100, clientY: 100 }));
    expect(parseFloat(store.dockGeometry()[ID]?.left ?? '')).toBe(left);
  });

  it('draws the grip on its inner edge, which sets the lane’s thickness', () => {
    const { store, lane } = mount();
    const before = store.contentInset().right;
    // A lane of one seat has no divider: its only grip is its inner edge.
    const edge = lane()?.querySelector<HTMLElement>('we-resize-handle');
    expect(edge).not.toBeNull();

    edge!.dispatchEvent(new CustomEvent('resizestart', { detail: { delta: 0 } }));
    // Leftward, into the content, on a right-hand lane: thicker.
    edge!.dispatchEvent(new CustomEvent('resize', { detail: { delta: -50 } }));
    edge!.dispatchEvent(new CustomEvent('resizeend', { detail: { delta: -50 } }));
    expect(store.contentInset().right).toBe(before + 50);
  });

  it('becomes one strip when put away, naming its panels, which opens the lane on a press', () => {
    const { store, lane } = mount();
    vi.useFakeTimers();
    store.toggleStowLane(ID);
    vi.runAllTimers();
    vi.useRealTimers();

    const buttons = lane()?.querySelectorAll('we-button[label="Open"]') ?? [];
    expect(buttons).toHaveLength(1);
    // No grips on a lane put away: the strip is the whole of it.
    expect(lane()?.querySelectorAll('we-resize-handle')).toHaveLength(0);

    (buttons[0] as HTMLElement).click();
    expect(store.dockGeometry()[ID]?.stowed).toBeFalsy();
  });

  it('frames a panel pushing the content aside as its edge says, unless the panel says otherwise', () => {
    const { store } = mount();
    expect(store.panelFrames()[ID]).toBeUndefined();

    declareAppEdges({ right: { frame: 'flush' } });
    expect(store.panelFrames()[ID]).toBe('flush');

    // Over the content, a card is a window whatever the edge it is snapped to says.
    store.beginDockMove(ID, 1000, 10);
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 600, clientY: 200 }));
    expect(store.panelFrames()[ID]).toBeUndefined();
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 600, clientY: 200 }));
  });
});
