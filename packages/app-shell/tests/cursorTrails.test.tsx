/*
 * A cursor leaves a small network behind it — nodes where it has just been, linking and fading — that
 * follows where the cursor is drawn rather than where it is going, goes when the cursor stops, and
 * goes with the person when they leave.
 *
 * The behaviour is the model's (`trailNetwork.ts`), asked directly: jsdom has no canvas to look at.
 */
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CursorTrails, type TrailMark } from '../src/frameworks/solid/components/CursorTrails';
import * as network from '../src/frameworks/solid/components/trailNetwork';
import {
  advance,
  aim,
  createTrail,
  drawnAt,
  gradientAt,
  LINK_PX,
  linksOf,
  NODE_LIFE_MS,
  nodesAt,
} from '../src/frameworks/solid/components/trailNetwork';

// The real model, watched: which points the layer aims a trail at.
vi.mock('../src/frameworks/solid/components/trailNetwork', async (actual) => {
  const real = await actual<typeof network>();
  return { ...real, aim: vi.fn(real.aim) };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(network.aim).mockClear();
});

describe('the trail behind a cursor', () => {
  it('follows the cursor where it is drawn, part-way along its glide, not where it is going', () => {
    const trail = createTrail('did:peer', 100);
    aim(trail, 0, 0, 0);
    aim(trail, 100, 0, 1000);
    expect(drawnAt(trail, 1000)).toEqual({ x: 0, y: 0 });
    expect(drawnAt(trail, 1050)).toEqual({ x: 50, y: 0 });
    expect(drawnAt(trail, 1200)).toEqual({ x: 100, y: 0 });
  });

  it('leaves nodes along the way it has come, about one every nine pixels, even moving slowly', () => {
    const trail = createTrail('me', 0);
    // Three pixels a frame: no single frame goes far enough for a node, the distance adds up.
    for (let i = 0; i <= 30; i++) {
      aim(trail, i * 3, 0, i * 16);
      advance(trail, i * 16);
    }
    expect(trail.nodes.length).toBeGreaterThanOrEqual(9);
    expect(trail.nodes.length).toBeLessThanOrEqual(11);
    // Scattered either side of the path, never far from it.
    for (const node of trail.nodes) expect(Math.abs(node.y)).toBeLessThanOrEqual(11);
  });

  it('links nodes that are close, and nothing further apart', () => {
    const trail = createTrail('me', 0);
    for (let i = 0; i <= 20; i++) {
      aim(trail, i * 6, 0, i * 16);
      advance(trail, i * 16);
    }
    const links = linksOf(nodesAt(trail, 20 * 16));
    expect(links.length).toBeGreaterThan(0);
    for (const [, , d] of links) expect(d).toBeLessThanOrEqual(LINK_PX);
  });

  it('fades out once the cursor holds still, and says so', () => {
    const trail = createTrail('me', 0);
    aim(trail, 0, 0, 0);
    advance(trail, 0);
    aim(trail, 90, 0, 16);
    expect(advance(trail, 16)).toBe(true);
    expect(nodesAt(trail, 16).every((node) => node.fresh > 0.9)).toBe(true);
    expect(advance(trail, 16 + NODE_LIFE_MS + 1)).toBe(false);
    expect(trail.nodes).toEqual([]);
  });

  it('reaches the far end of the gradient while it is still bright, not only as it disappears', () => {
    expect(gradientAt(1)).toBe(1);
    expect(gradientAt(0)).toBe(0);
    // Halfway through its life, a part is most of the way to the far end.
    expect(gradientAt(0.5)).toBeLessThan(0.2);
  });
});

describe('the trails layer', () => {
  it('mounts one canvas, and takes trails away with the people who leave', () => {
    const [marks, setMarks] = createSignal<TrailMark[]>([]);
    const { getAllByTestId } = render(() => <CursorTrails marks={marks} />);
    expect(getAllByTestId('live-cursor-trails')).toHaveLength(1);
    // jsdom has no 2D context: driving it must still not throw, with marks arriving and leaving.
    setMarks([{ id: 'a', left: '10%', top: '10%', easeMs: 0, person: 'a' }]);
    setMarks([{ id: 'a', left: '40%', top: '10%', easeMs: 0, person: 'a' }]);
    setMarks([{ id: 'pin', left: '120px', top: '40px', easeMs: 0 }]);
    setMarks([]);
  });

  /*
    The layer is mounted with its first cursor — the pointer coming into the space — so its first
    point has to be in the layer's own pixels already, not at the top left of a layer not yet measured.
  */
  it('starts a trail where the pointer comes in, not at the top left', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: 1000,
      height: 500,
    } as DOMRect);
    render(() => <CursorTrails marks={() => [{ id: 'me', left: '40%', top: '60%', easeMs: 0 }]} />);
    expect(vi.mocked(network.aim).mock.calls.map(([, x, y]) => [x, y])).toEqual([[400, 300]]);
  });
});
