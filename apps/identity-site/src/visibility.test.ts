import { describe, expect, it } from 'vitest';

import { pageVisibility } from './visibility.ts';

type Callback = (entries: unknown[]) => void;

/** An IntersectionObserver that reports what the test says, as a v2 one does. */
function fakeWindow(supported = true) {
  const observers: { callback: Callback; options: unknown; disconnected: boolean }[] = [];
  class Observer {
    private readonly seen: (typeof observers)[number];
    constructor(callback: Callback, options: unknown) {
      this.seen = { callback, options, disconnected: false };
      observers.push(this.seen);
    }
    observe() {}
    disconnect() {
      this.seen.disconnected = true;
    }
  }
  const win = {
    IntersectionObserver: Observer,
    IntersectionObserverEntry: supported ? { prototype: { isVisible: true } } : { prototype: {} },
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
  } as never;
  const report = (isIntersecting: boolean, intersectionRatio: number, isVisible: boolean) =>
    observers[observers.length - 1].callback([{ isIntersecting, intersectionRatio, isVisible }]);
  return { win, report, observers };
}

describe('pageVisibility', () => {
  it('puts a probe over the window while it reads, tracking visibility, and takes it away after', async () => {
    const f = fakeWindow();
    const answer = pageVisibility(document, f.win)();
    expect(document.querySelector('.probe')).not.toBeNull();
    expect(f.observers[0].options).toMatchObject({ trackVisibility: true, delay: 100 });
    f.report(true, 1, true);
    expect(await answer).toBe(true);
    expect(document.querySelector('.probe')).toBeNull();
    expect(f.observers[0].disconnected).toBe(true);
  });

  it('is true only while the probe is fully visible', async () => {
    const f = fakeWindow();
    const visible = pageVisibility(document, f.win);
    for (const [intersecting, ratio, isVisible, expected] of [
      [true, 1, true, true],
      [true, 1, false, false], // covered or transparent
      [true, 0.4, true, false], // clipped
      [false, 0, true, false],
    ] as const) {
      const answer = visible();
      f.report(intersecting, ratio, isVisible);
      expect(await answer).toBe(expected);
    }
  });

  it('counts the window as hidden when the browser gives no reading', async () => {
    const f = fakeWindow();
    expect(await pageVisibility(document, f.win)()).toBe(false);
    expect(f.observers[0].disconnected).toBe(true);
    expect(document.querySelector('.probe')).toBeNull();
  });

  it('answers true where the browser has no IntersectionObserver v2', async () => {
    expect(await pageVisibility(document, fakeWindow(false).win)()).toBe(true);
  });
});
