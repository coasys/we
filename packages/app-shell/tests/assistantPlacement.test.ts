/*
 * Where the space's assistant is drawn.
 *
 * Over a new space it covers the space's area, not the window: it was once an app-wide overlay, a
 * fixed layer over everything, and settings opened underneath it. The app's top level is what
 * floats over the window, so the assistant must not be in it; the space's area draws the cover
 * anchor, between the template and the app's own pages.
 *
 * Moved aside, it is a panel that brings its own top, so the host frames it with nothing.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { dockRegistry } from '../src/shared/registries/dockRegistry';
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

  it('carries the top of the space into both places it is drawn', () => {
    const [cover] = slotRegistry.nodesFor(SPACE_COVER_ANCHOR);
    const centredPanel = cover.children?.[0] as { type: string; children?: unknown[] };
    const docked = dockRegistry.get(ASSISTANT_DOCK_ID)!.node;
    expect(centredPanel.type).toBe('AssistantPanel');
    expect(docked.type).toBe('AssistantPanel');
    expect(centredPanel.children).toEqual(docked.children);
    expect(docked.children).toHaveLength(1);
  });

  it('is an unframed panel once it moves aside', () => {
    expect(dockRegistry.get(ASSISTANT_DOCK_ID)!.frame).toBe('none');
  });
});
