/**
 * Building the shell and layout stores under a reactivity port, for the tests that run them under
 * each one.
 *
 * The layout store makes the state it reads and publishes — the app's frame, lane frames, the panel
 * instances on screen, the outlets — over the same port, so nothing in the stores' graph is Solid's
 * when the test port is the one under test. The stores are built inside a root, as a composition root
 * builds them, and the shell registered as the dock store its own panel reads, as the composition
 * registers it (`wireHost`).
 */
import type { ReactivityPort } from '@we/reactivity';

import { createTestPlatform, type TestPlatform } from '../../src/shared/platform/testPlatform';
import { createAppFrame } from '../../src/shared/registries/appFrame';
import { registerHostDockStore } from '../../src/shared/registries/dockRegistry';
import { createLaneFrames } from '../../src/shared/registries/homeLanes';
import { createHomeLanes } from '../../src/shared/registries/homeLanes';
import { createPanelInstances } from '../../src/shared/registries/panelInstances';
import { SHELL_DOCK_STORE_ID } from '../../src/shared/registries/shellDocks';
import { createLayoutArrangement } from '../../src/shared/stores/layout/arrangement';
import { createLayoutDockDrag } from '../../src/shared/stores/layout/dockDrag';
import { createLayoutDocks } from '../../src/shared/stores/layout/docks';
import { createLayoutTemplatePanels } from '../../src/shared/stores/layout/templatePanels';
import {
  createLayoutStore,
  type LayoutFrames,
  type LayoutStore,
  type LayoutStoreDeps,
} from '../../src/shared/stores/LayoutStore';
import { createHostPrompts } from '../../src/shared/stores/prompts';
import { createShellPrompts } from '../../src/shared/stores/shell/prompts';
import { createShellViews } from '../../src/shared/stores/shell/views';
import { createShellStore, type ShellStore, type ShellStoreDeps } from '../../src/shared/stores/ShellStore';

/**
 * A key press as the window delivers one, for a test platform to send: what a store's key handler
 * reads, and `preventDefault` remembered as `defaultPrevented`.
 */
export function keydown(init: Partial<Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>>) {
  let prevented = false;
  return {
    key: '',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    target: null,
    ...init,
    get defaultPrevented() {
      return prevented;
    },
    preventDefault: () => {
      prevented = true;
    },
    stopPropagation: () => {},
  } as unknown as KeyboardEvent;
}

export interface BuiltShell {
  /** Both stores' members on one object: the shell's views and prompts, and the layout's furniture. */
  store: ShellStore & LayoutStore;
  shell: ShellStore;
  layout: LayoutStore;
  /** The window the stores were built in: a test platform, unless the test gave its own. */
  platform: ShellStoreDeps['platform'] & LayoutStoreDeps['platform'];
  /** The layout store's own frames, declared as the app's components declare them. */
  host: Pick<
    LayoutStore,
    'appFrame' | 'declareAppFrame' | 'appEdgeFrames' | 'declareAppEdges' | 'declareLaneFrame' | 'panelInstancesById'
  >;
  dispose: () => void;
}

export function buildShell(
  reactivity: ReactivityPort,
  deps: Partial<Omit<ShellStoreDeps, 'reactivity' | 'platform'>> & { platform?: BuiltShell['platform'] } = {},
): BuiltShell {
  let shell!: ShellStore;
  let layout!: LayoutStore;
  const platform = deps.platform ?? createTestPlatform();
  const prompts = deps.prompts ?? createHostPrompts(reactivity);
  const dispose = reactivity.root(() => {
    shell = createShellStore({ reactivity, platform, prompts });
    layout = createLayoutStore({ reactivity, platform, shellStore: shell, host: NO_COVER });
    reactivity.onCleanup(registerHostDockStore(SHELL_DOCK_STORE_ID, shell as unknown as Record<string, unknown>));
  });
  return { store: { ...shell, ...layout }, shell, layout, platform, host: layout, dispose };
}

/** No cover in a test's window unless the test says so. */
const NO_COVER = { chromeCovered: () => false };

/** Each part built on its own, in the order the store composes them — for the parts' own tests. */
export function buildParts(
  reactivity: ReactivityPort,
  platform: TestPlatform & Pick<ShellStoreDeps['platform'], 'screenSources'> = createTestPlatform(),
) {
  const frames = {
    ...createAppFrame(reactivity),
    ...createLaneFrames(reactivity),
    ...createPanelInstances(reactivity),
    ...createHomeLanes(),
  };
  const host: LayoutFrames & typeof frames = frames;
  let parts!: {
    views: ReturnType<typeof createShellViews>;
    prompts: ReturnType<typeof createShellPrompts>;
    arrangement: ReturnType<typeof createLayoutArrangement>;
    docks: ReturnType<typeof createLayoutDocks>;
    drag: ReturnType<typeof createLayoutDockDrag>;
    templatePanels: ReturnType<typeof createLayoutTemplatePanels>;
  };
  const dispose = reactivity.root(() => {
    const views = createShellViews({ reactivity, platform });
    const prompts = createShellPrompts({ reactivity, platform, prompts: createHostPrompts(reactivity) });
    const arrangement = createLayoutArrangement({ reactivity, platform, host });
    const shell = { activeView: views.activeView, closeView: views.members.closeView };
    const docks = createLayoutDocks({ reactivity, platform, host, views: shell, arrangement });
    const drag = createLayoutDockDrag({ reactivity, platform, arrangement, host, docks });
    const templatePanels = createLayoutTemplatePanels({
      reactivity,
      platform,
      views: shell,
      arrangement,
      docks,
      drag,
    });
    parts = { views, prompts, arrangement, docks, drag, templatePanels };
  });
  return { ...parts, platform, host, dispose };
}

/**
 * The shell and layout stores built where the caller is — inside a component's render, say — with
 * both stores' members on one object, which a test hands as either store (`shellStore`, `layoutStore`).
 */
export function shellAndLayout(
  reactivity: ReactivityPort,
  deps: Omit<ShellStoreDeps, 'reactivity' | 'platform'> & { platform: BuiltShell['platform'] },
): ShellStore & LayoutStore {
  const shell = createShellStore({ reactivity, platform: deps.platform, prompts: deps.prompts });
  const layout = createLayoutStore({ reactivity, platform: deps.platform, shellStore: shell, host: NO_COVER });
  return { ...shell, ...layout };
}
