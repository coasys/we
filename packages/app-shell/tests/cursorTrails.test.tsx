/*
 * A peer's cursor leaves a short trail of where it has just been — held back by the cursor's own
 * ease, so the trail meets the cursor where it is drawn rather than running ahead — and the trail
 * goes when the cursor stops moving, or when the peer leaves.
 */
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CursorTrails, type TrailMark } from '../src/frameworks/solid/components/CursorTrails';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const lines = (container: HTMLElement) => container.querySelectorAll('line').length;

describe('cursor trails', () => {
  it('draws where a cursor has been once its ease has passed, and lets it fade', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    const [marks, setMarks] = createSignal<TrailMark[]>([]);
    const at = (x: number) => setMarks([{ id: 'did:peer', left: `${x}%`, top: '50%', easeMs: 100 }]);
    const { container } = render(() => <CursorTrails marks={marks} />);

    at(10);
    vi.advanceTimersByTime(50);
    at(20);
    vi.advanceTimersByTime(50);
    at(30);
    // Nothing yet: the first move is still easing.
    expect(lines(container)).toBe(0);

    vi.advanceTimersByTime(120);
    expect(lines(container)).toBeGreaterThan(0);

    // Still for long enough, and the trail has gone.
    vi.advanceTimersByTime(1000);
    expect(lines(container)).toBe(0);
  });

  it('takes a peer’s trail away with them, and draws none for a pin with no percentages', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    const [marks, setMarks] = createSignal<TrailMark[]>([]);
    const { container } = render(() => <CursorTrails marks={marks} />);
    setMarks([{ id: 'a', left: '10%', top: '10%', easeMs: 0 }]);
    vi.advanceTimersByTime(20);
    setMarks([{ id: 'a', left: '40%', top: '10%', easeMs: 0 }]);
    vi.advanceTimersByTime(20);
    expect(lines(container)).toBeGreaterThan(0);
    setMarks([]);
    vi.advanceTimersByTime(20);
    expect(lines(container)).toBe(0);

    setMarks([{ id: 'pin', left: '120px', top: '40px', easeMs: 0 }]);
    vi.advanceTimersByTime(20);
    setMarks([{ id: 'pin', left: '140px', top: '40px', easeMs: 0 }]);
    vi.advanceTimersByTime(20);
    expect(lines(container)).toBe(0);
  });
});
