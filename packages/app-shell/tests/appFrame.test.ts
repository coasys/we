/**
 * Panels dock against the bands the app's own chrome declares, not against a sidebar assumed to be there.
 *
 * The geometry used to hard-code an 80px sidebar on the left and nothing on top, so an app without a
 * sidebar left an 80px dead band and one with a top bar had it covered by the content and by every
 * top-docked panel. The app template declares its bands (`meta.frame`) and the geometry measures
 * against them, carried on the viewport it is given; the built-in app declares today's furniture,
 * so nothing moves on day one.
 */
import { DEFAULT_APP_FRAME, railBand, snapTargetRects } from '@shared/kernels/dockLayout';
import { createAppFrame } from '@shared/registries/appFrame';
import { createTestReactivity } from '@we/reactivity/testing';
import { afterEach, describe, expect, it } from 'vitest';

const { appFrame, declareAppFrame } = createAppFrame(createTestReactivity());

/** The window as the shell hands it to the geometry: carrying the frame the app declared. */
const viewport = () => ({ width: 1440, height: 900, frame: appFrame() });
const topLeft = () => snapTargetRects(viewport()).find((rect) => rect.id === 'top-left')!;

afterEach(() => declareAppFrame(undefined));

describe('the app frame', () => {
  it('is today’s furniture until an app declares otherwise', () => {
    expect(appFrame()).toEqual(DEFAULT_APP_FRAME);
    expect(DEFAULT_APP_FRAME).toEqual({ left: 72, right: 56, top: 0, bottom: 0 });
  });

  it('moves a panel’s room with the bands the app declares', () => {
    const withSidebar = topLeft();
    declareAppFrame({ top: 48 });
    const withTopBar = topLeft();
    // No sidebar: the left band is gone, so a panel parks further left.
    expect(withTopBar.x).toBeLessThan(withSidebar.x);
    // A top bar: the panel parks below it.
    expect(withTopBar.y).toBeGreaterThanOrEqual(withSidebar.y + 48);
  });

  it('treats a band an app leaves out as empty, and no frame at all as the built-in', () => {
    declareAppFrame({ left: 64 });
    expect(appFrame()).toEqual({ left: 64, right: 0, top: 0, bottom: 0 });
    declareAppFrame(undefined);
    expect(appFrame()).toEqual(DEFAULT_APP_FRAME);
  });

  it('takes the app’s narrow frame below the breakpoint, and the same frame where it declares none', () => {
    const declared = { left: 72, narrow: { top: 56 } };
    declareAppFrame(declared, true);
    // The sidebar is a bar across the top on a phone: no band on the left, one on top.
    expect(appFrame()).toEqual({ left: 0, right: 0, top: 56, bottom: 0 });
    declareAppFrame(declared, false);
    expect(appFrame()).toEqual({ left: 72, right: 0, top: 0, bottom: 0 });
    declareAppFrame({ left: 64 }, true);
    expect(appFrame()).toEqual({ left: 64, right: 0, top: 0, bottom: 0 });
  });

  it('gives a rail pinned open its room on a wide window, and none on a narrow one', () => {
    const frame = { left: 72, open: { left: 240 }, narrow: { top: 56 } };
    declareAppFrame(frame, false, false, true);
    // Merged over the frame: only the band the open rail changes moves.
    expect(appFrame()).toEqual({ left: 240, right: 0, top: 0, bottom: 0 });
    declareAppFrame(frame, false, false, false);
    expect(appFrame().left).toBe(72);
    // Below the breakpoint the rail opens over the page, and the phone's frame holds.
    declareAppFrame(frame, true, false, true);
    expect(appFrame()).toEqual({ left: 0, right: 0, top: 56, bottom: 0 });
    // A frame with no open bands is the same pinned or not.
    declareAppFrame({ left: 64 }, false, false, true);
    expect(appFrame().left).toBe(64);
  });

  it('holds no bands at all while a cover has the whole window, whatever the app declared', () => {
    /*
      `chromeCovered` — a phone's thread marked `data-we-covers-window="window"` — is the third
      argument `TemplateProvider` passes. Then the surface the cover stands in must reach every
      edge, so the app keeps nothing back for chrome it is not drawing.
    */
    const declared = { left: 72, narrow: { top: 56 } };
    declareAppFrame(declared, true, true);
    expect(appFrame()).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
    // The cover letting go gives the narrow frame straight back.
    declareAppFrame(declared, true, false);
    expect(appFrame()).toEqual({ left: 0, right: 0, top: 56, bottom: 0 });
    // And the ask is the cover's, not the width's — a wide window is as covered.
    declareAppFrame(declared, false, true);
    expect(appFrame()).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
  });

  it('keeps the rail’s clearance to the rail the app has', () => {
    const bar = { height: 74, width: 2000 };
    const inset = { left: 0, right: 0, top: 0, bottom: 0 };
    expect(railBand(viewport(), inset, bar)).toBeGreaterThan(0);
    declareAppFrame({ left: 80 });
    // No rail, so nothing to dodge.
    expect(railBand(viewport(), inset, bar)).toBe(0);
  });
});
