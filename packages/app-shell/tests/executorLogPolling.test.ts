import { afterEach, describe, expect, it, vi } from 'vitest';

import { filterExecutorLog, pollExecutorLog } from '../src/frameworks/solid/components/executorLogPolling';

afterEach(() => vi.useRealTimers());
describe('open log panel polling', () => {
  it('starts on mount, pauses hidden, resumes visible, and stops on disposal', async () => {
    vi.useFakeTimers();
    const source = new EventTarget();
    let state: DocumentVisibilityState = 'visible';
    const visibility = {
      get visibilityState() {
        return state;
      },
      addEventListener: source.addEventListener.bind(source),
      removeEventListener: source.removeEventListener.bind(source),
    };
    const refresh = vi.fn(async () => {});
    const dispose = pollExecutorLog(refresh, visibility);
    await vi.advanceTimersByTimeAsync(4000);
    expect(refresh).toHaveBeenCalledTimes(3);
    state = 'hidden';
    source.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(4000);
    expect(refresh).toHaveBeenCalledTimes(3);
    state = 'visible';
    source.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(refresh).toHaveBeenCalledTimes(5);
    dispose();
    await vi.advanceTimersByTimeAsync(4000);
    source.dispatchEvent(new Event('visibilitychange'));
    expect(refresh).toHaveBeenCalledTimes(5);
  });
  it('does not overlap a slow request', async () => {
    vi.useFakeTimers();
    const visibility = { visibilityState: 'visible' as const, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    let release!: () => void;
    const refresh = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const dispose = pollExecutorLog(refresh, visibility);
    await vi.advanceTimersByTimeAsync(6000);
    expect(refresh).toHaveBeenCalledTimes(1);
    release();
    dispose();
    await vi.advanceTimersByTimeAsync(6000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('filters records by text and level, including continuations', () => {
    expect(filterExecutorLog('INFO started\nWARN network\n details\nERROR stopped', 'network', 'WARN')).toBe(
      'WARN network\n details',
    );
  });
});
