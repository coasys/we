/**
 * `layoutStore.narrowWindow` — whether the window is a phone held upright.
 *
 * WE's chrome reads it to stop the sidebar opening under a touch: a tap reports the pointer
 * arriving and nothing reports it leaving, so a rail that opens on hover stayed open over the page.
 * The chrome is outside every surface, so it cannot use `smUpProps`; this is the window's own answer,
 * at the same `sm` breakpoint the surfaces use.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { NARROW_WINDOW_PX } from '../src/shared/kernels/dockLayout';
import { createTestPlatform } from '../src/shared/platform/testPlatform';
import { APP_TIER, TEMPLATE_SURFACE } from '../src/shared/registries/templateSurface';
import { reactivityPorts } from './support/engines';
import { buildParts } from './support/shellPorts';

describe.each(reactivityPorts)('weApp.layout.narrowWindow under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => disposers.splice(0).forEach((dispose) => dispose()));

  it('is the sm breakpoint, the one a surface flips its own layout at', () => {
    expect(NARROW_WINDOW_PX).toBe(640);
  });

  it('is true for a phone held upright and false for a desktop window', () => {
    const platform = createTestPlatform({ viewport: { width: 1280, height: 800 } });
    const parts = buildParts(makePort(), platform);
    disposers.push(parts.dispose);
    const { narrowWindow } = parts.docks.members;
    expect(narrowWindow()).toBe(false);
    platform.resize({ width: 412, height: 900 });
    expect(narrowWindow()).toBe(true);
    platform.resize({ width: NARROW_WINDOW_PX, height: 900 });
    expect(narrowWindow()).toBe(false);
  });

  // The Coasys app's rail is a bar on a phone, and an installed app is not granted `chrome-only`.
  it('is view state: an installed app’s own rail reads it, as the app chrome does', () => {
    expect(TEMPLATE_SURFACE.layoutStore?.narrowWindow).toEqual({ group: 'view-state', kind: 'state' });
    expect(APP_TIER).toContain('view-state');
    expect(APP_TIER).not.toContain('chrome-only');
  });
});
