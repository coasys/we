import type { BehaviourContext, PointerInput } from '@we/graph-protocol';
import { describe, expect, it, vi } from 'vitest';

import {
  arrangeNodesBehaviour,
  canvasDoubleClickBehaviour,
  connectNodesBehaviour,
  dispatchPointer,
  dragNodeBehaviour,
  marqueeSelectBehaviour,
  nodeDoubleClickBehaviour,
  panZoomBehaviour,
  selectBehaviour,
} from './behaviours';

/** A behaviour context whose world is one node ('n1') at (100, 100) with radius 20. */
function fakeContext(overrides: Partial<BehaviourContext> = {}): BehaviourContext {
  const positions = new Map([
    ['n1', { x: 100, y: 100 }],
    ['n2', { x: 300, y: 100 }],
  ]);
  // Annotated and merged rather than cast. Spreading a `Partial` into the literal makes every
  // property possibly-undefined, which is what the `as unknown as` here used to paper over — and
  // that cast also destroyed the contextual typing, so every callback parameter below was an
  // implicit `any` and the fake was free to drift from the interface it stands in for.
  const base: BehaviourContext = {
    hitTest: (at) => {
      for (const [id, p] of positions) {
        if (Math.hypot(p.x - at.x, p.y - at.y) <= 20) return [id];
      }
      return [];
    },
    hitTestEdge: () => null,
    toWorld: (p) => p, // identity camera keeps the arithmetic readable
    positionOf: (id) => positions.get(id) ?? null,
    pan: vi.fn(),
    zoomAt: vi.fn(),
    pin: vi.fn(),
    select: vi.fn(),
    expand: vi.fn(),
    emit: vi.fn(),
    locked: () => false,
    // Three the fake had simply never implemented. Nothing complained, because the cast said the
    // object was a `BehaviourContext` and TypeScript believed it; a behaviour reaching for any of
    // them in a test would have thrown at the call rather than failed to compile.
    selection: () => [],
    collapse: vi.fn(),
    toScreen: (p) => p,
    drawConnection: vi.fn(),
    drawMarquee: vi.fn(),
    // No hierarchy by default, which is a layout with no parents — the rearranging gesture's fallback.
    hierarchy: () => null,
    boundsOf: (id) => {
      const p = positions.get(id);
      return p ? { minX: p.x - 20, minY: p.y - 20, maxX: p.x + 20, maxY: p.y + 20 } : null;
    },
    edgeOf: () => null,
    placesOf: (_id, places) => places.map(() => null),
    arrange: vi.fn(),
    // The nodes are marks of radius 20, so "overlaps the rectangle" is the box around each centre.
    within: (bounds) =>
      [...positions]
        .filter(
          ([, p]) =>
            p.x + 20 >= bounds.minX && p.x - 20 <= bounds.maxX && p.y + 20 >= bounds.minY && p.y - 20 <= bounds.maxY,
        )
        .map(([id]) => id),
    selectEdge: vi.fn(),
    // No named zones in the fake's world. `arrange-nodes` asks first, since a drop into one means
    // something quite different from a drop in open space — the tests that care override it.
    regionAt: () => null,
  };
  return Object.assign(base, overrides);
}

function input(x: number, y: number, extra: Partial<PointerInput> = {}): PointerInput {
  // `metaKey` was missing, which the cast hid: the fake did not satisfy the interface it claimed.
  const base: PointerInput = { at: { x, y }, buttons: 1, shiftKey: false, ctrlKey: false, metaKey: false };
  return Object.assign(base, extra);
}

describe('panZoomBehaviour', () => {
  it('claims background presses and pans by the pointer delta', () => {
    const ctx = fakeContext();
    const behaviour = panZoomBehaviour();

    expect(behaviour.onPointerDown!(input(0, 0), ctx)).toBe(true);
    behaviour.onPointerMove!(input(30, 10), ctx);
    expect(ctx.pan).toHaveBeenCalledWith(30, 10);
  });

  it('refuses presses on a node', () => {
    const ctx = fakeContext();
    const behaviour = panZoomBehaviour();
    expect(behaviour.onPointerDown!(input(100, 100), ctx)).toBeUndefined();
    behaviour.onPointerMove!(input(130, 110), ctx);
    expect(ctx.pan).not.toHaveBeenCalled();
  });

  it('leaves the secondary button alone, so a right-click for a menu starts no pan', () => {
    const ctx = fakeContext();
    const behaviour = panZoomBehaviour();
    expect(behaviour.onPointerDown!(input(0, 0, { buttons: 2 }), ctx)).toBeUndefined();
    behaviour.onPointerMove!(input(30, 10, { buttons: 0 }), ctx);
    expect(ctx.pan).not.toHaveBeenCalled();
  });

  it('ends a pan whose release it never heard, once no button is held', () => {
    // The release went to a context menu or another window: the next move with nothing held must
    // not carry the canvas along with it.
    const ctx = fakeContext();
    const behaviour = panZoomBehaviour();
    behaviour.onPointerDown!(input(0, 0), ctx);
    behaviour.onPointerMove!(input(30, 10, { buttons: 0 }), ctx);
    behaviour.onPointerMove!(input(60, 20, { buttons: 1 }), ctx);
    expect(ctx.pan).not.toHaveBeenCalled();
  });

  it('zooms exponentially about the cursor', () => {
    const ctx = fakeContext();
    panZoomBehaviour({ zoomSpeed: 0.001 }).onWheel!(input(50, 50, { delta: -100 }), ctx);
    expect(ctx.zoomAt).toHaveBeenCalledWith({ x: 50, y: 50 }, Math.exp(0.1));
  });
});

describe('dragNodeBehaviour', () => {
  it('preserves the grab offset so the node moves with the hand', () => {
    const ctx = fakeContext();
    const behaviour = dragNodeBehaviour();

    // Grab the node near its edge (115,100) — 15 to the right of centre.
    expect(behaviour.onPointerDown!(input(115, 100), ctx)).toBe(true);
    behaviour.onPointerMove!(input(215, 150), ctx);
    // The node's centre keeps the same offset from the pointer: (215-15, 150-0).
    expect(ctx.pin).toHaveBeenCalledWith('n1', { x: 200, y: 150 });
  });

  it('releases the pin on drop unless pin: true, and emits where the node ended up', () => {
    const ctx = fakeContext();
    const behaviour = dragNodeBehaviour();
    behaviour.onPointerDown!(input(100, 100), ctx);
    behaviour.onPointerMove!(input(150, 100), ctx);
    behaviour.onPointerUp!(input(150, 100), ctx);

    expect(ctx.pin).toHaveBeenLastCalledWith('n1', null);
    expect(ctx.emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'nodeDragEnd', position: { x: 150, y: 100 } }),
    );

    const pinned = fakeContext();
    const canvas = dragNodeBehaviour({ pin: true });
    canvas.onPointerDown!(input(100, 100), pinned);
    canvas.onPointerMove!(input(150, 100), pinned);
    canvas.onPointerUp!(input(150, 100), pinned);
    expect(pinned.pin).not.toHaveBeenCalledWith('n1', null);
  });

  it('a click without movement emits nothing', () => {
    const ctx = fakeContext();
    const behaviour = dragNodeBehaviour();
    behaviour.onPointerDown!(input(100, 100), ctx);
    behaviour.onPointerUp!(input(100, 100), ctx);
    expect(ctx.emit).not.toHaveBeenCalled();
  });

  it('drops the drag when no button is held (pointer left the window)', () => {
    const ctx = fakeContext();
    const behaviour = dragNodeBehaviour();
    behaviour.onPointerDown!(input(100, 100), ctx);
    behaviour.onPointerMove!(input(150, 100, { buttons: 0 }), ctx);
    expect(ctx.pin).not.toHaveBeenCalled();
  });

  it('refuses to start while the engine is locked', () => {
    const ctx = fakeContext({ locked: () => true });
    expect(dragNodeBehaviour().onPointerDown!(input(100, 100), ctx)).toBeUndefined();
  });

  it('carries the rest of the selection, each holding its offset', () => {
    // n1 at (100,100) and n2 at (300,100): n2 is 200 to the right and must stay 200 to the right.
    const ctx = fakeContext({ selection: () => ['n1', 'n2'] });
    const behaviour = dragNodeBehaviour({ pin: true });

    behaviour.onPointerDown!(input(100, 100), ctx);
    behaviour.onPointerMove!(input(100, 400), ctx);

    expect(ctx.pin).toHaveBeenCalledWith('n1', { x: 100, y: 400 });
    expect(ctx.pin).toHaveBeenCalledWith('n2', { x: 300, y: 400 });
  });

  it('reports everything that travelled on the drop', () => {
    const ctx = fakeContext({ selection: () => ['n1', 'n2'] });
    const behaviour = dragNodeBehaviour({ pin: true });

    behaviour.onPointerDown!(input(100, 100), ctx);
    behaviour.onPointerMove!(input(100, 400), ctx);
    behaviour.onPointerUp!(input(100, 400), ctx);

    expect(ctx.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'nodeDragEnd',
        position: { x: 100, y: 400 },
        moved: [{ id: 'n2', position: { x: 300, y: 400 } }],
      }),
    );
  });

  it('drags one card when the press lands outside the selection', () => {
    const ctx = fakeContext({ selection: () => ['n2'] });
    const behaviour = dragNodeBehaviour({ pin: true });

    behaviour.onPointerDown!(input(100, 100), ctx);
    behaviour.onPointerMove!(input(100, 400), ctx);

    expect(ctx.pin).toHaveBeenCalledTimes(1);
    expect(ctx.pin).toHaveBeenCalledWith('n1', { x: 100, y: 400 });
  });

  it('says nothing about companions for an ordinary single-card drag', () => {
    const ctx = fakeContext({ selection: () => ['n1'] });
    const behaviour = dragNodeBehaviour({ pin: true });

    behaviour.onPointerDown!(input(100, 100), ctx);
    behaviour.onPointerMove!(input(150, 100), ctx);
    behaviour.onPointerUp!(input(150, 100), ctx);

    expect(ctx.emit).toHaveBeenCalledWith(expect.not.objectContaining({ moved: expect.anything() }));
  });

  it('leaves out a selected node that has nowhere to be moved from', () => {
    // Folded away, or not laid out yet: it has no position, and dragging it to the origin because
    // of that would be worse than leaving it where it is.
    const ctx = fakeContext({
      selection: () => ['n1', 'ghost'],
      positionOf: (id) => (id === 'n1' ? { x: 100, y: 100 } : null),
    });
    const behaviour = dragNodeBehaviour({ pin: true });

    behaviour.onPointerDown!(input(100, 100), ctx);
    behaviour.onPointerMove!(input(100, 400), ctx);

    expect(ctx.pin).toHaveBeenCalledTimes(1);
  });

  it('releases every carried node when the layout stays in charge', () => {
    const ctx = fakeContext({ selection: () => ['n1', 'n2'] });
    const behaviour = dragNodeBehaviour();

    behaviour.onPointerDown!(input(100, 100), ctx);
    behaviour.onPointerMove!(input(100, 400), ctx);
    behaviour.onPointerUp!(input(100, 400), ctx);

    expect(ctx.pin).toHaveBeenCalledWith('n1', null);
    expect(ctx.pin).toHaveBeenCalledWith('n2', null);
  });
});

describe('selectBehaviour', () => {
  it('click selects, shift-click toggles, background clears', () => {
    const ctx = fakeContext();
    const behaviour = selectBehaviour();

    behaviour.onPointerDown!(input(100, 100), ctx);
    behaviour.onPointerUp!(input(100, 100), ctx);
    expect(ctx.select).toHaveBeenCalledWith(['n1'], 'replace');
    expect(ctx.emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'nodeClick' }));

    behaviour.onPointerDown!(input(100, 100, { shiftKey: true }), ctx);
    behaviour.onPointerUp!(input(100, 100, { shiftKey: true }), ctx);
    expect(ctx.select).toHaveBeenLastCalledWith(['n1'], 'toggle');

    behaviour.onPointerDown!(input(0, 0), ctx);
    behaviour.onPointerUp!(input(0, 0), ctx);
    expect(ctx.select).toHaveBeenLastCalledWith([]);
  });

  it('a drag that ends on a node is not a click on it', () => {
    const ctx = fakeContext();
    const behaviour = selectBehaviour();
    behaviour.onPointerDown!(input(100, 100), ctx);
    behaviour.onPointerUp!(input(160, 100), ctx); // travelled 60px
    expect(ctx.select).not.toHaveBeenCalled();
  });
});

describe('connectNodesBehaviour', () => {
  it('emits both ends when a drag lands on another node', () => {
    const ctx = fakeContext();
    const behaviour = connectNodesBehaviour();

    behaviour.onPointerDown?.(input(100, 100), ctx);
    behaviour.onPointerMove?.(input(200, 100), ctx);
    behaviour.onPointerUp?.(input(300, 100), ctx);

    expect(ctx.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'edgeCreate',
        source: expect.objectContaining({ id: 'n1' }),
        target: expect.objectContaining({ id: 'n2' }),
      }),
    );
  });

  it('follows the pointer while dragging, and takes the line down at the end', () => {
    // A drag with nothing following the pointer is the difference between a gesture and a guess.
    const ctx = fakeContext();
    const behaviour = connectNodesBehaviour();

    behaviour.onPointerDown?.(input(100, 100), ctx);
    behaviour.onPointerMove?.(input(220, 140), ctx);
    expect(ctx.drawConnection).toHaveBeenCalledWith('n1', { x: 220, y: 140 });

    behaviour.onPointerUp?.(input(300, 100), ctx);
    expect(ctx.drawConnection).toHaveBeenLastCalledWith(null);
  });

  it('asks for a new node where a drag ends on empty canvas', () => {
    const ctx = fakeContext();
    const behaviour = connectNodesBehaviour();

    behaviour.onPointerDown?.(input(100, 100), ctx);
    behaviour.onPointerMove?.(input(400, 400), ctx);
    behaviour.onPointerUp?.(input(700, 700), ctx);

    expect(ctx.emit).toHaveBeenCalledWith({
      type: 'edgeDrop',
      source: expect.objectContaining({ id: 'n1' }),
      at: { x: 700, y: 700 },
    });
    expect(ctx.drawConnection).toHaveBeenLastCalledWith(null);
  });

  it('says nothing for a press on a node that never travels', () => {
    const ctx = fakeContext();
    const behaviour = connectNodesBehaviour();

    behaviour.onPointerDown?.(input(100, 100), ctx);
    behaviour.onPointerUp?.(input(700, 700), ctx);

    expect(ctx.emit).not.toHaveBeenCalled();
  });

  it('refuses to connect a node to itself', () => {
    const ctx = fakeContext();
    const behaviour = connectNodesBehaviour();

    behaviour.onPointerDown?.(input(100, 100), ctx);
    behaviour.onPointerUp?.(input(105, 105), ctx);

    expect(ctx.emit).not.toHaveBeenCalled();
  });

  it('connects on a right-drag in its quick form, armed or not, and leaves the left button alone', () => {
    const ctx = fakeContext();
    const quick = connectNodesBehaviour({ button: 'secondary', armed: false });

    // The left button is for moving cards: not this gesture's.
    expect(quick.onPointerDown?.(input(100, 100), ctx)).toBeUndefined();

    expect(quick.onPointerDown?.(input(100, 100, { buttons: 2 }), ctx)).toBe(true);
    quick.onPointerMove?.(input(200, 100, { buttons: 2 }), ctx);
    quick.onPointerUp?.(input(300, 100, { buttons: 0 }), ctx);
    expect(ctx.emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'edgeCreate', source: expect.objectContaining({ id: 'n1' }) }),
    );
  });

  it('leaves the right button to the quick form, so an armed tool does not claim it too', () => {
    const ctx = fakeContext();
    expect(connectNodesBehaviour().onPointerDown?.(input(100, 100, { buttons: 2 }), ctx)).toBeUndefined();
  });

  it('draws nothing and says nothing for a right-click that does not travel', () => {
    const ctx = fakeContext();
    const quick = connectNodesBehaviour({ button: 'secondary' });

    quick.onPointerDown?.(input(100, 100, { buttons: 2 }), ctx);
    quick.onPointerMove?.(input(102, 101, { buttons: 2 }), ctx);
    expect(ctx.drawConnection).not.toHaveBeenCalledWith('n1', expect.anything());
    quick.onPointerUp?.(input(102, 101, { buttons: 0 }), ctx);
    expect(ctx.emit).not.toHaveBeenCalled();
  });

  it('claims nothing when disarmed, so the press reaches drag-node', () => {
    const ctx = fakeContext();
    const behaviour = connectNodesBehaviour({ armed: false });

    expect(behaviour.onPointerDown?.(input(100, 100), ctx)).toBeUndefined();
  });

  it('drops the gesture when no button is held', () => {
    // A dropped pointer-up otherwise leaves a line following the cursor around the canvas.
    const ctx = fakeContext();
    const behaviour = connectNodesBehaviour();

    behaviour.onPointerDown?.(input(100, 100), ctx);
    behaviour.onPointerMove?.(input(200, 100, { buttons: 0 }), ctx);
    behaviour.onPointerUp?.(input(300, 100), ctx);

    expect(ctx.emit).not.toHaveBeenCalled();
  });

  it('takes the press before drag-node, so an armed graph connects rather than moves', () => {
    // Ordering is the whole of arming: listed after drag-node the toggle would do nothing at all.
    const ctx = fakeContext();
    const connect = connectNodesBehaviour();
    const drag = dragNodeBehaviour();

    dispatchPointer([connect, drag], 'onPointerDown', input(100, 100), ctx);
    dispatchPointer([connect, drag], 'onPointerMove', input(200, 100), ctx);

    expect(ctx.drawConnection).toHaveBeenCalled();
    expect(ctx.pin).not.toHaveBeenCalled();
  });
});

describe('nodeDoubleClickBehaviour', () => {
  it('emits the node that was double-clicked', () => {
    // The gap this closes: `nodeDoubleClick` was declared in the protocol and routed by the adapter
    // and emitted by nothing, so a template binding `onNodeDoubleClick` got silence. Everything
    // typechecked and the gesture simply did nothing.
    const ctx = fakeContext();

    nodeDoubleClickBehaviour().onDoubleClick?.(input(100, 100), ctx);

    expect(ctx.emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'nodeDoubleClick', node: expect.objectContaining({ id: 'n1' }) }),
    );
  });

  it('says nothing on empty canvas, leaving it to whatever creates there', () => {
    const ctx = fakeContext();

    nodeDoubleClickBehaviour().onDoubleClick?.(input(640, 480), ctx);

    expect(ctx.emit).not.toHaveBeenCalled();
  });

  it('pairs with canvas-double-click so exactly one of them fires', () => {
    // They divide the gesture by where it landed rather than competing for it, which is why a
    // template can list both and why neither needs to know the other exists.
    const onNode = fakeContext();
    dispatchPointer(
      [nodeDoubleClickBehaviour(), canvasDoubleClickBehaviour()],
      'onDoubleClick',
      input(100, 100),
      onNode,
    );
    expect(onNode.emit).toHaveBeenCalledTimes(1);

    const onCanvas = fakeContext();
    dispatchPointer(
      [nodeDoubleClickBehaviour(), canvasDoubleClickBehaviour()],
      'onDoubleClick',
      input(640, 480),
      onCanvas,
    );
    expect(onCanvas.emit).toHaveBeenCalledTimes(1);
  });
});

describe('canvasDoubleClickBehaviour', () => {
  it('reports the world point of a double-click on empty canvas', () => {
    // The position is the whole message: on a surface where position is the data, "make something"
    // is not a request anybody can act on and "make something here" is.
    const ctx = fakeContext();

    canvasDoubleClickBehaviour().onDoubleClick?.(input(640, 480), ctx);

    expect(ctx.emit).toHaveBeenCalledWith({ type: 'canvasDoubleClick', at: { x: 640, y: 480 } });
  });

  it('says nothing when the double-click landed on a node', () => {
    // So it composes with expand-on-double-click rather than competing: opening a node and creating
    // beside one are the same gesture in two places, and they must never both fire.
    const ctx = fakeContext();

    canvasDoubleClickBehaviour().onDoubleClick?.(input(100, 100), ctx);

    expect(ctx.emit).not.toHaveBeenCalled();
  });
});

describe('dispatchPointer', () => {
  it('the first claimer stops later behaviours — except on gesture-ending phases', () => {
    const calls: string[] = [];
    const claimer = {
      id: 'a',
      onPointerDown: () => {
        calls.push('a-down');
        return true;
      },
      onPointerUp: () => {
        calls.push('a-up');
        return true;
      },
    };
    const watcher = {
      id: 'b',
      onPointerDown: () => {
        calls.push('b-down');
        return undefined;
      },
      onPointerUp: () => {
        calls.push('b-up');
        return undefined;
      },
    };

    const ctx = fakeContext();
    dispatchPointer([claimer, watcher], 'onPointerDown', input(0, 0), ctx);
    // Down is claimed — b never sees it.
    expect(calls).toEqual(['a-down']);

    dispatchPointer([claimer, watcher], 'onPointerUp', input(0, 0), ctx);
    // Up broadcasts even though a claimed it: a behaviour holding gesture state
    // must learn the gesture ended, or (the original bug) a clicked node stays
    // latched to the cursor with no button held.
    expect(calls).toEqual(['a-down', 'a-up', 'b-up']);
  });
});

/**
 * Behaviour order, which is a real part of the contract and reads like a formatting detail.
 *
 * Dispatch stops at the first behaviour that claims a phase, so a list is a priority order rather
 * than a set. `pan-zoom` claims a press on empty canvas — which is why its own description says to
 * list it last, and why every template that listed it first had a background click that silently
 * stopped clearing the selection. Nothing looked broken: the graph panned, the click did nothing,
 * and the missing thing was an event nobody could see was absent.
 */
describe('pan-zoom and select, in both orders', () => {
  const background = input(10, 10);

  function harness() {
    const selections: string[][] = [];
    const panned: number[][] = [];
    const ctx = fakeContext({
      // Empty canvas: the press lands on nothing, which is the case both behaviours read.
      hitTest: () => [],
      select: (ids) => {
        selections.push(ids);
      },
      pan: (dx, dy) => {
        panned.push([dx, dy]);
      },
    });
    return { ctx, selections, panned };
  }

  it('clears the selection on a background click when select comes first', () => {
    const { ctx, selections } = harness();
    const behaviours = [selectBehaviour(), panZoomBehaviour()];

    dispatchPointer(behaviours, 'onPointerDown', background, ctx);
    dispatchPointer(behaviours, 'onPointerUp', background, ctx);

    expect(selections).toEqual([[]]);
  });

  it('says a click landed on nothing, even when there was no selection to clear', () => {
    const { ctx } = harness();
    const behaviours = [selectBehaviour(), panZoomBehaviour()];

    dispatchPointer(behaviours, 'onPointerDown', background, ctx);
    dispatchPointer(behaviours, 'onPointerUp', background, ctx);

    expect(ctx.emit).toHaveBeenCalledWith({ type: 'canvasClick', at: { x: 10, y: 10 } });
  });

  it('says nothing after a pan that came back to where it began', () => {
    // A pan's release can land where its press did. It is still a pan: the page must not close its
    // inspector as if the background had been clicked.
    const { ctx, selections } = harness();
    const behaviours = [selectBehaviour(), panZoomBehaviour()];

    dispatchPointer(behaviours, 'onPointerDown', background, ctx);
    dispatchPointer(behaviours, 'onPointerMove', { ...background, at: { x: 40, y: 30 } }, ctx);
    dispatchPointer(behaviours, 'onPointerUp', background, ctx);

    expect(selections).toEqual([]);
    expect(ctx.emit).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'canvasClick' }));
  });

  it('clears nothing when pan-zoom comes first', () => {
    // The regression, pinned: pan-zoom claims the press, `select` never records that one began, and
    // its release handler has nothing to compare against.
    const { ctx, selections } = harness();
    const behaviours = [panZoomBehaviour(), selectBehaviour()];

    dispatchPointer(behaviours, 'onPointerDown', background, ctx);
    dispatchPointer(behaviours, 'onPointerUp', background, ctx);

    expect(selections).toEqual([]);
  });

  it('still pans with select in front of it', () => {
    // The order that fixes the click must not cost the drag: `select` claims nothing on the way
    // down, so the press reaches pan-zoom either way.
    const { ctx, panned } = harness();
    const behaviours = [selectBehaviour(), panZoomBehaviour()];

    dispatchPointer(behaviours, 'onPointerDown', background, ctx);
    dispatchPointer(behaviours, 'onPointerMove', input(40, 30), ctx);

    expect(panned).toEqual([[30, 20]]);
  });
});

describe('marqueeSelectBehaviour', () => {
  /** Records what the sweep drew and selected, over the two-node world the fake context holds. */
  function harness(overrides: Partial<BehaviourContext> = {}) {
    const selections: string[][] = [];
    const drawn: (unknown | null)[] = [];
    const ctx = fakeContext({
      hitTest: () => [],
      select: (ids) => {
        selections.push([...ids].sort());
      },
      drawMarquee: (bounds) => {
        drawn.push(bounds);
      },
      ...overrides,
    });
    return { ctx, selections, drawn };
  }

  it('selects what the rectangle touches, and follows it as it shrinks', () => {
    const { ctx, selections } = harness();
    const behaviour = marqueeSelectBehaviour({ armed: true });

    behaviour.onPointerDown!(input(0, 0), ctx);
    // Out past the second node, then pulled back in — the case an additive sweep cannot express.
    behaviour.onPointerMove!(input(400, 200), ctx);
    behaviour.onPointerMove!(input(150, 200), ctx);

    expect(selections).toEqual([['n1', 'n2'], ['n1']]);
  });

  it('normalises a sweep drawn up and to the left', () => {
    // Without `boundsFromPoints` this rectangle has min > max and matches nothing at all, which
    // reads as the gesture working in two directions out of four.
    const { ctx, selections } = harness();
    const behaviour = marqueeSelectBehaviour({ armed: true });

    behaviour.onPointerDown!(input(200, 200), ctx);
    behaviour.onPointerMove!(input(50, 50), ctx);

    expect(selections).toEqual([['n1']]);
  });

  it('adds to the selection when the modifier is held, and replaces when it is not', () => {
    const held = harness({ selection: () => ['n2'] });
    const extending = marqueeSelectBehaviour();
    extending.onPointerDown!(input(0, 0, { shiftKey: true }), held.ctx);
    extending.onPointerMove!(input(150, 150, { shiftKey: true }), held.ctx);
    expect(held.selections).toEqual([['n1', 'n2']]);

    const plain = harness({ selection: () => ['n2'] });
    const replacing = marqueeSelectBehaviour({ armed: true });
    replacing.onPointerDown!(input(0, 0), plain.ctx);
    replacing.onPointerMove!(input(150, 150), plain.ctx);
    expect(plain.selections).toEqual([['n1']]);
  });

  it('ignores a plain background press unless it is armed', () => {
    const { ctx } = harness();
    expect(marqueeSelectBehaviour().onPointerDown!(input(0, 0), ctx)).toBeUndefined();
    expect(marqueeSelectBehaviour({ armed: true }).onPointerDown!(input(0, 0), ctx)).toBe(true);
    expect(marqueeSelectBehaviour().onPointerDown!(input(0, 0, { ctrlKey: true }), ctx)).toBe(true);
  });

  it('leaves a press on a node alone, so an armed canvas can still drag cards', () => {
    const { ctx } = harness({ hitTest: () => ['n1'] });
    expect(marqueeSelectBehaviour({ armed: true }).onPointerDown!(input(100, 100), ctx)).toBeUndefined();
  });

  it('draws nothing and selects nothing below the drag threshold', () => {
    const { ctx, selections, drawn } = harness();
    const behaviour = marqueeSelectBehaviour({ armed: true });

    behaviour.onPointerDown!(input(0, 0), ctx);
    behaviour.onPointerMove!(input(2, 1), ctx);

    expect(drawn).toEqual([]);
    expect(selections).toEqual([]);
  });

  it('clears the selection on an armed press that went nowhere', () => {
    // `select` never sees the press — this behaviour claimed the pointer-down — so the deselect has
    // to come from here or a canvas with the tool armed cannot be deselected at all.
    const { ctx, selections } = harness();
    const behaviour = marqueeSelectBehaviour({ armed: true });

    behaviour.onPointerDown!(input(0, 0), ctx);
    behaviour.onPointerUp!(input(0, 0), ctx);

    expect(selections).toEqual([[]]);
  });

  it('keeps the selection when a modifier press goes nowhere', () => {
    const { ctx, selections } = harness({ selection: () => ['n2'] });
    const behaviour = marqueeSelectBehaviour();

    behaviour.onPointerDown!(input(0, 0, { shiftKey: true }), ctx);
    behaviour.onPointerUp!(input(0, 0, { shiftKey: true }), ctx);

    expect(selections).toEqual([]);
  });

  it('takes the rectangle down on release and on cancel', () => {
    const { ctx, drawn } = harness();
    const behaviour = marqueeSelectBehaviour({ armed: true });

    behaviour.onPointerDown!(input(0, 0), ctx);
    behaviour.onPointerMove!(input(150, 150), ctx);
    behaviour.onPointerUp!(input(150, 150), ctx);
    expect(drawn.at(-1)).toBeNull();

    behaviour.onPointerDown!(input(0, 0), ctx);
    behaviour.onPointerMove!(input(150, 150), ctx);
    behaviour.onPointerCancel!(input(150, 150), ctx);
    expect(drawn.at(-1)).toBeNull();
  });

  it('abandons the sweep when no button is held', () => {
    // The same dropped-pointer-up guard `drag-node` carries: without it a released sweep follows the
    // cursor around the canvas selecting as it goes.
    const { ctx, drawn } = harness();
    const behaviour = marqueeSelectBehaviour({ armed: true });

    behaviour.onPointerDown!(input(0, 0), ctx);
    behaviour.onPointerMove!(input(150, 150, { buttons: 0 }), ctx);
    expect(drawn).toEqual([null]);

    expect(behaviour.onPointerMove!(input(300, 300), ctx)).toBeUndefined();
  });

  it('must be listed before pan-zoom to see the press at all', () => {
    const { ctx, drawn } = harness();
    const marquee = marqueeSelectBehaviour({ armed: true });

    dispatchPointer([panZoomBehaviour(), marquee], 'onPointerDown', input(0, 0), ctx);
    dispatchPointer([panZoomBehaviour(), marquee], 'onPointerMove', input(150, 150), ctx);
    expect(drawn).toEqual([]);

    dispatchPointer([marquee, panZoomBehaviour()], 'onPointerDown', input(0, 0), ctx);
    dispatchPointer([marquee, panZoomBehaviour()], 'onPointerMove', input(150, 150), ctx);
    expect(drawn).toHaveLength(1);
  });
});

/**
 * `arrange-nodes`.
 *
 * The three intents are geometric, so they can be told apart without knowing what a parent means on a
 * given graph. Each of the three has a way of being quietly wrong: a reorder read as a reparent, a drop
 * out of a tree read as a reorder, and a plain click read as a drop that rewrites the structure.
 */
describe('arrangeNodesBehaviour', () => {
  const grab = (behaviour: ReturnType<typeof arrangeNodesBehaviour>, ctx: BehaviourContext) => {
    behaviour.onPointerDown!(input(100, 100), ctx);
  };
  const emitted = (ctx: BehaviourContext) => (ctx.emit as unknown as { mock: { calls: unknown[][] } }).mock.calls;

  it('reads a drop onto another card as making it a child, and draws the line while it is in progress', () => {
    const ctx = fakeContext();
    const behaviour = arrangeNodesBehaviour();

    grab(behaviour, ctx);
    behaviour.onPointerMove!(input(300, 100), ctx);
    // A line only for this intent — it is the one the geometry cannot show, and a line is what a
    // relationship looks like everywhere else on the graph.
    expect(ctx.drawConnection).toHaveBeenCalledWith('n2', { x: 300, y: 100 });

    behaviour.onPointerUp!(input(300, 100), ctx);
    expect(emitted(ctx).at(-1)?.[0]).toMatchObject({ type: 'nodeArrange', into: 'child', target: { id: 'n2' } });
  });

  it('reads a drop in the gap beside a card as a reorder, and says which side', () => {
    const ctx = fakeContext();
    const behaviour = arrangeNodesBehaviour({ band: 40 });

    grab(behaviour, ctx);
    // Level with n2 and clear of it: between its neighbours rather than onto it.
    behaviour.onPointerMove!(input(250, 100), ctx);
    behaviour.onPointerUp!(input(250, 100), ctx);

    expect(emitted(ctx).at(-1)?.[0]).toMatchObject({
      type: 'nodeArrange',
      into: 'sibling',
      target: { id: 'n2' },
      before: true,
    });
  });

  it('draws no line for a reorder, so the two intents are told apart before the drop', () => {
    const ctx = fakeContext();
    const behaviour = arrangeNodesBehaviour({ band: 40 });

    grab(behaviour, ctx);
    behaviour.onPointerMove!(input(250, 100), ctx);

    expect(ctx.drawConnection).toHaveBeenCalledWith(null, { x: 250, y: 100 });
  });

  it('reads a drop past every card as loose rather than guessing a sibling', () => {
    // A reorder means "between these two". A pointer a long way down an empty rank is not saying that
    // about a card two screens away — it is saying nothing, and guessing is how a card ends up
    // somewhere the reader did not put it.
    const ctx = fakeContext();
    const behaviour = arrangeNodesBehaviour({ band: 40, reach: 50 });

    grab(behaviour, ctx);
    behaviour.onPointerMove!(input(900, 100), ctx);
    behaviour.onPointerUp!(input(900, 100), ctx);

    expect(emitted(ctx).at(-1)?.[0]).toMatchObject({ type: 'nodeArrange', into: 'loose' });
    expect(emitted(ctx).at(-1)?.[0]).not.toHaveProperty('target');
  });

  it('reads a drop into a named zone as loose, even though the zone is full of cards', () => {
    /*
      The `forest`'s unconnected zone is cards at similar heights, so without asking about regions a
      drop into it reads as a reorder — the exact opposite of what dragging a card out of a tree means.
    */
    const ctx = fakeContext({ regionAt: () => 'forest:unattached' });
    const behaviour = arrangeNodesBehaviour({ band: 40 });

    grab(behaviour, ctx);
    behaviour.onPointerMove!(input(300, 100), ctx);
    behaviour.onPointerUp!(input(300, 100), ctx);

    expect(emitted(ctx).at(-1)?.[0]).toMatchObject({ type: 'nodeArrange', into: 'loose' });
  });

  it('lets a press that went nowhere fall through, so a card can still be selected', () => {
    // `select` is listed after this one and would otherwise never see a press on a card at all.
    const ctx = fakeContext();
    const behaviour = arrangeNodesBehaviour();

    grab(behaviour, ctx);
    expect(behaviour.onPointerUp!(input(100, 100), ctx)).toBeUndefined();
    expect(emitted(ctx)).toHaveLength(0);
  });

  it('hands the card back to the layout on release, whatever the drop meant', () => {
    /*
      Nothing is written here, so the card has to be governed by the arrangement again — and the
      arrangement is about to change under it. Left pinned, a card whose reparent the consumer refuses
      would sit in the gap it was dropped in for the life of the page, looking as though it had worked.
    */
    const ctx = fakeContext();
    const behaviour = arrangeNodesBehaviour();

    grab(behaviour, ctx);
    behaviour.onPointerMove!(input(300, 100), ctx);
    behaviour.onPointerUp!(input(300, 100), ctx);

    expect(ctx.pin).toHaveBeenCalledWith('n1', null);
  });

  it('refuses to start at all on a locked graph', () => {
    const ctx = fakeContext({ locked: () => true });
    const behaviour = arrangeNodesBehaviour();

    expect(behaviour.onPointerDown!(input(100, 100), ctx)).toBeUndefined();
    behaviour.onPointerMove!(input(300, 100), ctx);
    expect(ctx.pin).not.toHaveBeenCalled();
  });

  it('gives up when the button is no longer held', () => {
    // The pointer left the window, or something upstream swallowed the release.
    const ctx = fakeContext();
    const behaviour = arrangeNodesBehaviour();

    grab(behaviour, ctx);
    behaviour.onPointerMove!(input(200, 100, { buttons: 0 }), ctx);
    behaviour.onPointerUp!(input(200, 100), ctx);

    expect(emitted(ctx)).toHaveLength(0);
  });

  it('never makes a card the child of itself', () => {
    const ctx = fakeContext();
    const behaviour = arrangeNodesBehaviour();

    grab(behaviour, ctx);
    // Back where it started, over its own card.
    behaviour.onPointerMove!(input(105, 100), ctx);
    behaviour.onPointerUp!(input(105, 100), ctx);

    const event = emitted(ctx).at(-1)?.[0] as { target?: { id: string } };
    expect(event.target?.id).not.toBe('n1');
  });
});
