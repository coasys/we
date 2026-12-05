/**
 * The layout state each composition holds of its own: the app's frame and its edges' frames, the
 * template lanes' frames, the panel instances on screen and the outlets a template drew. Two
 * compositions in one process — a reconnect, two tests — must not draw each other's furniture.
 *
 * And the window, read once: a composition registers one listener for its size, which the docks,
 * a chat opening as a sheet and a lane keeping its width all read through the layout store.
 *
 * Composed whole, by `composeStores`, on the test port and the test platform; nothing is booted.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { afterEach, describe, expect, it } from 'vitest';

import { composeStores } from '../src/shared/composeStores';
import { NARROW_VIEWPORT_PX } from '../src/shared/kernels/dockLayout';
import { dockRegistry } from '../src/shared/registries/dockRegistry';
import type { StoreRegistry } from '../src/shared/stores/storeRegistry';
import { neutralContractHost } from './support/contractHost';

const ME = 'did:test:me';

const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
});

/** One composition, as a host makes it, counting the window-size listeners it registers. */
function compose() {
  const ports = createInMemoryBackendPorts({ selfId: () => ME }, { agent: { id: ME, unlocked: true } });
  const env = neutralContractHost.open(['/']);
  const listen = env.platform.listen;
  let resizeListeners = 0;
  env.platform.listen = ((type: string, ...rest: unknown[]) => {
    if (type === 'resize') resizeListeners += 1;
    return (listen as (...args: unknown[]) => () => void)(type, ...rest);
  }) as typeof env.platform.listen;
  const backend = { initialize: () => Promise.resolve({ client: {}, ports }) } as never;
  let registry!: StoreRegistry;
  disposers.push(env.reactivity.root(() => (registry = composeStores({ ...env, backend }))));
  disposers.push(() => env.close());
  return { registry, env, resizeListeners: () => resizeListeners };
}

describe('layout per composition', () => {
  it('keeps one composition’s frames, panel instances and outlets out of another’s', () => {
    const first = compose().registry.layoutStore;
    const second = compose().registry.layoutStore;

    const secondsFrame = second.appFrame();
    first.declareAppFrame({ left: 64, top: 40 });
    expect(first.appFrame()).toMatchObject({ left: 64, top: 40 });
    expect(second.appFrame()).toEqual(secondsFrame);

    first.declareAppEdges({ right: { frame: 'flush' } });
    expect(second.appEdgeFrames()).toEqual({});

    first.declareLaneFrame('side', 'flush');
    expect(first.laneFrames()).toEqual({ side: 'flush' });
    expect(second.laneFrames()).toEqual({});

    // The panel instances and the outlets are each composition's own registries.
    expect(first.panelInstancesById).not.toBe(second.panelInstancesById);
    expect(first.registerHomeLane).not.toBe(second.registerHomeLane);
  });

  it('shares the dock registry on purpose: what a dock is, is the page’s', () => {
    // Not per composition (yet): a module's dock declaration is registered once per page. When it
    // moves into the composition, this expectation flips rather than passing silently.
    const id = 'test:shared-dock';
    dockRegistry.register({ id, moduleId: 'test', edge: 'edge', float: 'float', node: { type: 'div' } });
    try {
      compose();
      compose();
      expect(dockRegistry.get(id)).toBeDefined();
    } finally {
      dockRegistry.remove(id);
    }
  });

  it('reads the window’s size once, and every narrow reader follows it', () => {
    const { registry, env, resizeListeners } = compose();
    expect(resizeListeners()).toBe(1);
    const platform = env.platform as unknown as { resize: (size: { width: number; height: number }) => void };
    platform.resize({ width: NARROW_VIEWPORT_PX - 1, height: 800 });
    expect(registry.layoutStore.narrowViewport()).toBe(true);
    // A chat asked for on a narrow window opens as a sheet: the chat store reads the same answer.
    registry.chatStore.openChat({ prefill: 'hello' });
    expect(registry.chatStore.sheet()).not.toBeNull();
    platform.resize({ width: NARROW_VIEWPORT_PX + 100, height: 800 });
    expect(registry.layoutStore.narrowViewport()).toBe(false);
  });
});
