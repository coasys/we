/*
 * Where the space's assistant is drawn.
 *
 * Over a new space it covers the space's area, not the window: it was once an app-wide overlay, a
 * fixed layer over everything, and settings opened underneath it. The app's top level is what
 * floats over the window, so the assistant must not be in it; the space's area draws the cover
 * anchor, between the template and the app's own pages.
 *
 * Moved aside, it is a panel that brings its own top, so the host frames it with nothing, and it
 * holds the right edge: every other panel opens inboard of it.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { edgeGroups, type FloatPlacement } from '../src/shared/kernels/dockLayout';
import { dockRegistry } from '../src/shared/registries/dockRegistry';
import { registerEditorDocks } from '../src/shared/registries/editorDocks';
import { ASSISTANT_DOCK_ID } from '../src/shared/registries/shellDocks';
import { registerCoreSlots, slotRegistry, SPACE_COVER_ANCHOR } from '../src/shared/registries/slotRegistry';

beforeEach(() => {
  slotRegistry.clear();
  registerCoreSlots();
});

describe('the space assistant', () => {
  it('covers the space, not the window: drawn by the space area, and nowhere in the app top level', () => {
    expect(slotRegistry.ordered().map((entry) => entry.id)).not.toContain('core:assistantCentred');
    const cover = slotRegistry.nodesFor(SPACE_COVER_ANCHOR);
    expect(cover.map((node) => node.type)).toEqual(['AssistantCentred']);
  });

  it('carries the top of the space over a new space, and its own top in the panel', () => {
    const [cover] = slotRegistry.nodesFor(SPACE_COVER_ANCHOR);
    const centredPanel = cover.children?.[0] as { type: string; children?: unknown[] };
    const docked = dockRegistry.get(ASSISTANT_DOCK_ID)!.node;
    expect(centredPanel.type).toBe('AssistantPanel');
    expect(centredPanel.children).toHaveLength(1);
    expect(docked.type).toBe('AssistantPanel');
    expect(docked.children ?? []).toHaveLength(0);
  });

  it('holds the right edge: the editor’s panels open inboard of it', () => {
    registerEditorDocks();
    const ordered = dockRegistry.ordered().map((entry) => entry.id);
    expect(ordered[0]).toBe(ASSISTANT_DOCK_ID);
    // Two panels on the right, in the registry's order: the first is the outermost lane.
    const placement: FloatPlacement = { snap: 'right', displace: true, x: 0, y: 0, w: 360, h: 800 };
    const desktop = { width: 1600, height: 1000 };
    const groups = edgeGroups(
      ordered.filter((id) => id === ASSISTANT_DOCK_ID || id === 'editor:inspector').map((id) => ({ id, placement })),
      'right',
      desktop as never,
    );
    expect(groups.map((group) => group.members.map((m) => m.id))).toEqual([[ASSISTANT_DOCK_ID], ['editor:inspector']]);
  });

  it('is an unframed panel once it moves aside', () => {
    expect(dockRegistry.get(ASSISTANT_DOCK_ID)!.frame).toBe('none');
  });
});
