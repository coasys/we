/**
 * Turning a backend's "this space's schemas or workflows changed" into reads: never two at once, one
 * more after a change that landed during a read, nothing once stopped.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { watchChanges, watchSchemas, watchWorkflowDefinitions } from '../src/shared/watchSchemas';

const options = (reload: () => Promise<void>) => ({ store: 'Test', what: 'things', reload });

/** A backend whose announcements the test fires. */
function announcer() {
  let announce: () => void = () => {};
  const stop = vi.fn();
  const open = vi.fn((onChange: () => void) => {
    announce = onChange;
    return Promise.resolve(stop);
  });
  return { open, stop, announce: () => announce() };
}

afterEach(() => vi.restoreAllMocks());

describe('watching for changes', () => {
  it('reads again on each announcement', async () => {
    const a = announcer();
    const reload = vi.fn(() => Promise.resolve());
    watchChanges(a.open, options(reload));
    await Promise.resolve();

    a.announce();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    a.announce();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
  });

  it('never reads twice at once, and reads once more after changes that landed during a read', async () => {
    const a = announcer();
    let active = 0;
    let most = 0;
    const releases: (() => void)[] = [];
    const reload = vi.fn(async () => {
      active += 1;
      most = Math.max(most, active);
      await new Promise<void>((resolve) => releases.push(resolve));
      active -= 1;
    });
    watchChanges(a.open, options(reload));
    await Promise.resolve();

    a.announce();
    a.announce();
    a.announce();
    expect(reload).toHaveBeenCalledTimes(1);

    releases.shift()!();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
    releases.shift()!();
    await new Promise((resolve) => setTimeout(resolve, 10));

    // Three announcements during one read are one read more, not three.
    expect(reload).toHaveBeenCalledTimes(2);
    expect(most).toBe(1);
  });

  it('reads nothing once stopped, and lets the backend go', async () => {
    const a = announcer();
    const reload = vi.fn(() => Promise.resolve());
    const stop = watchChanges(a.open, options(reload));
    // The read the opening itself asks for.
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    reload.mockClear();

    stop();
    a.announce();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(a.stop).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  // A change between the store's first read and the watch opening is not announced: the watch skips its first answer.
  it('reads once when the watch has opened, for a change that landed before it did', async () => {
    const a = announcer();
    const reload = vi.fn(() => Promise.resolve());
    watchChanges(a.open, options(reload));

    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it('does not read for a watch stopped while it was opening', async () => {
    let opened!: (stop: () => void) => void;
    const reload = vi.fn(() => Promise.resolve());
    const stop = watchChanges(() => new Promise<() => void>((resolve) => (opened = resolve)), options(reload));
    stop();
    opened(() => {});
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(reload).not.toHaveBeenCalled();
  });

  it('lets the backend go as soon as it has opened, when stopped while opening', async () => {
    const stopWatching = vi.fn();
    let opened!: (stop: () => void) => void;
    const open = () => new Promise<() => void>((resolve) => (opened = resolve));
    const stop = watchChanges(
      open,
      options(() => Promise.resolve()),
    );

    stop();
    expect(stopWatching).not.toHaveBeenCalled();
    opened(stopWatching);
    await Promise.resolve();

    expect(stopWatching).toHaveBeenCalledTimes(1);
  });

  it('warns when a read fails, and goes on reading', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const a = announcer();
    const reload = vi.fn().mockRejectedValueOnce(new Error('unreachable')).mockResolvedValue(undefined);
    watchChanges(a.open, options(reload));

    // The read the opening asks for is the one that fails.
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    a.announce();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
  });

  it('warns when the backend cannot watch, and does not throw', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const stop = watchChanges(
      () => Promise.reject(new Error('no executor')),
      options(() => Promise.resolve()),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(warn).toHaveBeenCalledTimes(1);
    expect(() => stop()).not.toThrow();
  });

  it('is nothing on a backend with no announcement', () => {
    const reload = vi.fn(() => Promise.resolve());
    expect(() => watchSchemas({}, { id: 'd' }, options(reload))()).not.toThrow();
    expect(() => watchWorkflowDefinitions(null, { id: 'd' }, options(reload))()).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
  });
});
