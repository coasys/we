/**
 * Getting a panel out of the way, and back into sight — driven through the real shell store.
 *
 * The pure geometry is covered in `dockLayoutHelpers.test.ts`. What only the store can show is the
 * sequencing: which panel a drop raises, that a fold reaches every tab in a seat, that a lane put
 * away is one strip with a tab per panel, and that bringing a hidden panel forward says so.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { COLLAPSED_PX, STRIP_PX } from '../src/shared/kernels/dockLayout';
import { createTestPlatform, type TestPlatform } from '../src/shared/platform/testPlatform';
import { dockRegistry, registerHostDockStore } from '../src/shared/registries/dockRegistry';
import type { LayoutStore } from '../src/shared/stores/LayoutStore';
import { reactivityPorts } from './support/engines';
import { buildShell } from './support/shellPorts';

// What each case registered as a host dock store, taken away when it ends.
const hostStoreReleases: (() => void)[] = [];

/** A host store rather than a module, so nothing gates the panels on a space. */
const STORE = 'docktest';
const A = `${STORE}:a`;
const B = `${STORE}:b`;

function openBoth(edge: 'left' | 'top') {
  hostStoreReleases.push(registerHostDockStore(STORE, { edge: () => edge, float: () => false }));
  for (const id of [A, B])
    dockRegistry.register({ id, moduleId: STORE, edge: 'edge', float: 'float', node: { type: 'div' } });
}

/** Stack B into A's seat, on whichever edge they opened. */
function stack(shell: Pick<LayoutStore, 'insertDock'>, edge: 'left' | 'top') {
  shell.insertDock(B, edge, 0, 'tab', 0);
}

let platform: TestPlatform;
/** The two frames a fade waits for something painted to start from. */
const twoFrames = () => {
  platform.flushFrames();
  platform.flushFrames();
};
beforeEach(() => {
  // Anywhere but '/', which opens the landing page — and panels are away while any overlay is up.
  platform = createTestPlatform({ url: '/space/test' });
});

afterEach(() => {
  dockRegistry.remove(A);
  dockRegistry.remove(B);
  for (const release of hostStoreReleases.splice(0).reverse()) release();
});

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => disposers.splice(0).forEach((dispose) => dispose()));
  const mountShellStore = () => {
    const built = buildShell(makePort(), { platform });
    disposers.push(built.dispose);
    return built.store;
  };

  describe('a panel dropped onto another', () => {
    it('lands in front, and its tab flashes', () => {
      openBoth('left');
      const shell = mountShellStore();
      vi.useFakeTimers();
      stack(shell, 'left');

      const geometry = shell.dockGeometry();
      expect(geometry[B].hidden).toBe(false);
      expect(geometry[A].hidden).toBe(true);
      expect(geometry[B].tabs?.find((tab) => tab.id === B)).toMatchObject({ active: true });
      // Not lit on the drop itself, which rebuilt the strip — two frames on, so the fill fades in.
      expect(geometry[B].landedTab).toBe('');
      twoFrames();
      expect(shell.dockGeometry()[B].landedTab).toBe(B);
      // And the same tab objects throughout, which is what lets the fill fade out again.
      expect(shell.dockGeometry()[B].tabs).toBe(geometry[B].tabs);
      vi.useRealTimers();
    });
  });

  describe('bringing a hidden panel into sight', () => {
    it('raises a background tab to the front of its stack and flashes it', () => {
      openBoth('left');
      const shell = mountShellStore();
      stack(shell, 'left');

      vi.useFakeTimers();
      shell.revealDock(A);
      twoFrames();

      const geometry = shell.dockGeometry();
      expect(geometry[A].hidden).toBe(false);
      expect(geometry[A].tabs?.find((tab) => tab.id === A)).toMatchObject({ active: true });
      expect(geometry[A].landedTab).toBe(A);
      vi.useRealTimers();
    });

    it('opens a lane collapsed to its edge, with the panel asked for in front', () => {
      openBoth('left');
      const shell = mountShellStore();
      stack(shell, 'left');
      shell.toggleStowLane(B);

      shell.revealDock(A);

      const geometry = shell.dockGeometry();
      expect(geometry[A].stowed).toBeFalsy();
      expect(geometry[B].stowed).toBeFalsy();
      expect(geometry[A].hidden).toBe(false);
    });
  });

  describe('folding a stack along the top', () => {
    it('folds every tab in the seat, and hands the room back once the lane has folded', () => {
      openBoth('top');
      const shell = mountShellStore();
      stack(shell, 'top');

      expect(shell.dockGeometry()[B].canCollapse).toBe(true);
      shell.toggleCollapseDock(B);

      expect(shell.dockPlacement()[A].collapsed).toBe(true);
      expect(shell.dockPlacement()[B].collapsed).toBe(true);
      expect(shell.contentInset().top).toBe(COLLAPSED_PX);
    });
  });

  describe('a lane collapsed to its edge', () => {
    it('is offered on the lane’s front titlebar, and becomes a strip naming every panel in it', () => {
      openBoth('left');
      const shell = mountShellStore();
      stack(shell, 'left');

      expect(shell.dockGeometry()[B].canStow).toBe(true);
      vi.useFakeTimers();
      shell.toggleStowLane(B);
      // Once the panels have finished shrinking onto the strip.
      vi.runAllTimers();
      vi.useRealTimers();

      const geometry = shell.dockGeometry();
      expect(shell.contentInset().left).toBe(STRIP_PX);
      expect(geometry[A].hidden && geometry[B].hidden).toBe(true);
      // One lane, put away, holding both — the strip its lane draws names each (see `EdgeLanes`).
      const [lane] = shell.edgeLanes().lanes.left;
      expect(lane.stowed).toBe(true);
      expect(lane.thickness).toBe(STRIP_PX);
      expect(lane.seats.flatMap((seat) => seat.ids).sort()).toEqual([A, B].sort());
    });

    it('opens again as a whole, with each seat showing the tab it showed before', () => {
      openBoth('left');
      const shell = mountShellStore();
      stack(shell, 'left');
      shell.toggleStowLane(B);

      // What a press anywhere on the strip calls, on the lane's first member.
      shell.toggleStowLane(A);

      const geometry = shell.dockGeometry();
      expect(geometry[A].stowed || geometry[B].stowed).toBeFalsy();
      // Held at their full size and faded in while the frame eases open — see `laidOutAt`.
      expect(geometry[B].layoutWidth).toBe(geometry[B].width);
      expect(geometry[B].contentsFaded).toBe(true);
      expect(geometry[B].hidden).toBe(false);
      expect(geometry[A].hidden).toBe(true);
      expect(shell.contentInset().left).toBeGreaterThan(STRIP_PX);
    });

    it('keeps each panel where it sits along the edge, so only the thickness moves', () => {
      // Two panels one above the other in one lane, rather than stacked in a seat.
      openBoth('left');
      const shell = mountShellStore();
      shell.insertDock(B, 'left', 1, 'lane', 0);
      const open = shell.dockGeometry();

      shell.toggleStowLane(A);
      const away = shell.dockGeometry();

      expect(away[B].top).toBe(open[B].top);
      expect(away[B].height).toBe(open[B].height);
      expect(away[B].width).toBe(`${STRIP_PX}px`);
    });

    it('stays on screen while it shrinks onto the strip, holding its open size and fading out', () => {
      openBoth('left');
      const shell = mountShellStore();
      stack(shell, 'left');
      const width = shell.dockGeometry()[B].width;

      shell.toggleStowLane(B);

      expect(shell.dockGeometry()[B]).toMatchObject({ hidden: false, contentsFaded: true, layoutWidth: width });
    });

    it('stays anchored to the sides it opens from, so closing eases rather than jumps', () => {
      // A bottom lane is placed from the bottom; a box placed from the top cannot be transitioned to.
      hostStoreReleases.push(registerHostDockStore(STORE, { edge: () => 'bottom', float: () => false }));
      dockRegistry.register({ id: A, moduleId: STORE, edge: 'edge', float: 'float', node: { type: 'div' } });
      const shell = mountShellStore();
      expect(shell.dockGeometry()[A].bottom).toBeDefined();

      shell.toggleStowLane(A);

      const away = shell.dockGeometry()[A];
      expect(away.bottom).toBeDefined();
      expect(away.top).toBeUndefined();
      expect(away.height).toBe(`${STRIP_PX}px`);
    });
  });

  describe('every panel put away at once', () => {
    it('goes while a shell overlay is up, gives the overlay their room, and comes back when it closes', () => {
      openBoth('left');
      const shell = mountShellStore();
      shell.insertDock(B, 'left', 1, 'lane', 0);
      const room = shell.contentInset().left;
      expect(room).toBeGreaterThan(0);

      vi.useFakeTimers();
      shell.openView('settings');
      // The overlay is somewhere else: no room taken, and the panels fade out and are then hidden.
      expect(shell.contentInset().left).toBe(0);
      expect(shell.dockGeometry()[A]).toMatchObject({ awayFaded: true, hidden: false });
      vi.advanceTimersByTime(400);
      expect(shell.dockGeometry()[A].hidden && shell.dockGeometry()[B].hidden).toBe(true);
      // Not a choice anybody made, so the toggle does not light.
      expect(shell.panelsHidden()).toBe(false);

      shell.closeView();
      expect(shell.contentInset().left).toBe(room);
      twoFrames();
      expect(shell.dockGeometry()[A]).toMatchObject({ hidden: false });
      expect(shell.dockGeometry()[A].awayFaded).toBeFalsy();
      vi.useRealTimers();
    });

    it('goes and comes back on the toggle, and does not strand the app’s chrome with a maximised panel', () => {
      openBoth('left');
      const shell = mountShellStore();
      shell.toggleMaximiseDock(A);
      expect(shell.panelMaximised()).toBe(true);

      shell.togglePanelsHidden();
      expect(shell.panelsHidden()).toBe(true);
      expect(shell.panelMaximised()).toBe(false);

      shell.togglePanelsHidden();
      expect(shell.panelsHidden()).toBe(false);
      expect(shell.panelMaximised()).toBe(true);
    });

    it('takes the window and gives it back as one move, held at the side it docks on', () => {
      openBoth('left');
      const shell = mountShellStore();
      shell.toggleMaximiseDock(A);
      expect(shell.panelMaximised()).toBe(true);
      // The write happened inside the move, and the move named the panel's own frame.
      expect(platform.asked.morphed).toEqual([[{ selector: `[data-we-dock-frame="${A}"]`, anchor: 'left' }]]);
      shell.toggleMaximiseDock(A);
      expect(shell.panelMaximised()).toBe(false);
      expect(platform.asked.morphed).toHaveLength(2);
    });

    it('comes back when one panel is asked for, closing the overlay in front of them', () => {
      openBoth('left');
      const shell = mountShellStore();
      shell.togglePanelsHidden();
      shell.openView('settings');

      shell.revealDock(A);

      expect(shell.panelsHidden()).toBe(false);
      expect(shell.activeView()).toBe('');
    });

    it('opens a panel that stays beside the overlay without closing it', () => {
      hostStoreReleases.push(registerHostDockStore(STORE, { edge: () => 'right', float: () => false }));
      const beside = `${STORE}:beside`;
      dockRegistry.register({
        id: beside,
        moduleId: STORE,
        edge: 'edge',
        float: 'float',
        node: { type: 'div' },
        besideOverlays: true,
      });
      try {
        const shell = mountShellStore();
        shell.openView('settings');

        shell.revealDock(beside);

        // Your notes asked for from Home open beside Home; Home stays.
        expect(shell.activeView()).toBe('settings');
        expect(shell.dockGeometry()[beside].hidden).toBeFalsy();
      } finally {
        dockRegistry.remove(beside);
      }
    });
  });
});
