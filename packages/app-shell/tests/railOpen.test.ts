// @vitest-environment jsdom
/**
 * Whether the app's rail is pinned open is remembered on the device, and the key that pins it
 * presses the rail's own control rather than going round it.
 */
import { createRailOpen, RAIL_OPEN_KEY } from '@shared/stores/layout/railOpen';
import { createTestReactivity } from '@we/reactivity/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { isRailToggleKey, listenForRailToggleKey } from '../src/frameworks/solid/railToggleKey';

const memoryStorage = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    items,
  };
};

describe('a rail pinned open', () => {
  it('is shut until somebody opens it, and remembered on the device once they have', () => {
    const storage = memoryStorage();
    const first = createRailOpen(createTestReactivity(), storage);
    expect(first.railOpen()).toBe(false);
    first.setRailOpen(true);
    expect(first.railOpen()).toBe(true);
    expect(createRailOpen(createTestReactivity(), storage).railOpen()).toBe(true);
    // Shut again, nothing is kept: shut is what nothing stored means.
    first.setRailOpen(false);
    expect(storage.items.has(RAIL_OPEN_KEY)).toBe(false);
  });
});

describe('the rail toggle key', () => {
  const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { cancelable: true, ...init });
  let stop: (() => void) | undefined;
  afterEach(() => {
    stop?.();
    document.body.innerHTML = '';
  });

  it('is Ctrl or ⌘ with Shift and the backslash key, and not Ctrl+\\\\ alone', () => {
    expect(isRailToggleKey(key({ code: 'Backslash', key: '|', ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isRailToggleKey(key({ code: 'Backslash', key: '|', metaKey: true, shiftKey: true }))).toBe(true);
    expect(isRailToggleKey(key({ code: 'Backslash', key: '\\\\', ctrlKey: true }))).toBe(false);
    expect(isRailToggleKey(key({ code: 'Backslash', key: '|', shiftKey: true }))).toBe(false);
  });

  it('presses the rail’s own control, and does nothing where the rail has none', () => {
    stop = listenForRailToggleKey(window, document);
    const press = () => window.dispatchEvent(key({ code: 'Backslash', key: '|', ctrlKey: true, shiftKey: true }));
    expect(() => press()).not.toThrow();

    document.body.innerHTML = '<div data-we-rail-toggle><we-button>Open sidebar</we-button></div>';
    const button = document.querySelector('we-button') as HTMLElement;
    // jsdom draws nothing: give the control a box, as a drawn one has.
    button.getBoundingClientRect = () => ({ width: 40, height: 40 }) as DOMRect;
    let pressed = 0;
    button.addEventListener('click', () => pressed++);
    press();
    expect(pressed).toBe(1);
  });
});
