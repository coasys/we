/**
 * A store's time, timers and ids are its platform's.
 *
 * The test platform reads the runtime's by default, and reads it when it is asked rather than when
 * the platform is made — so a test that installs its runner's fake clock afterwards still drives
 * every store built on it. And a test, or a second composition, can give its own instead: a store
 * stamps what the platform says the time is, and names things with the ids it hands out.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTestPlatform } from '../src/shared/platform/testPlatform';

afterEach(() => {
  vi.useRealTimers();
});

describe('the test platform’s clock and timers', () => {
  it('follow a fake clock installed after the platform was made', () => {
    const platform = createTestPlatform();
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 10, 30, 12));
    expect(platform.now()).toBe(Date.UTC(2026, 10, 30, 12));

    const fired: string[] = [];
    platform.timers.setTimeout(() => fired.push('timeout'), 1000);
    const interval = platform.timers.setInterval(() => fired.push('tick'), 400);
    const cancelled = platform.timers.setTimeout(() => fired.push('cancelled'), 500);
    platform.timers.clearTimeout(cancelled);
    vi.advanceTimersByTime(1000);
    platform.timers.clearInterval(interval);
    vi.advanceTimersByTime(1000);
    expect(fired).toEqual(['tick', 'tick', 'timeout']);
  });

  it('answers with the clock and ids a test gives it', () => {
    let id = 0;
    const platform = createTestPlatform({ now: () => 42, elapsed: () => 7, randomId: () => `id-${++id}` });
    expect(platform.now()).toBe(42);
    expect(platform.elapsed()).toBe(7);
    expect([platform.randomId(), platform.randomId()]).toEqual(['id-1', 'id-2']);
  });

  it('hands out fresh ids of its own otherwise', () => {
    const platform = createTestPlatform();
    expect(platform.randomId()).not.toBe(platform.randomId());
  });
});

describe('what else a test platform stands in for', () => {
  it('has no other windows, is looked at, and keeps what was copied', async () => {
    const platform = createTestPlatform();
    expect(platform.channel('anything')).toBeNull();
    expect(platform.focus.hasFocus()).toBe(true);
    expect(await platform.copyText('a link')).toBe(true);
    expect(platform.copied).toEqual(['a link']);
  });
});
