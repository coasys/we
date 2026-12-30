/**
 * Panels move between boxes rather than jumping to them — between places, and within a lane.
 *
 * A frame over the window eases between the boxes the geometry gives it with a CSS transition on its
 * own `top`/`left`/`width`/`height`. A frame in a lane cannot: the lane lays it out, so nothing about
 * its box is a property that changes — and a panel moving between places is a *new* frame element
 * where it lands, with no previous box at all. So this remembers where every panel's frame was drawn
 * and, when the arrangement changes, plays each frame from its old box to its new one (FLIP: first,
 * last, invert, play) with a transform — a card dropped into a lane, a section broken out of the page,
 * lane-mates making room for a newcomer.
 *
 * Not for a panel joining or leaving a seat (`settling`), which lands where it is dropped as a tab
 * always has. Not while a drag or a resize is live (the frame must follow the hand, and the one being dragged is
 * remembered all the way so its landing starts from where it was let go), not for a lane easing into
 * or out of its strip (the lane eases its own thickness), not across a change of the
 * window's size (everything moves at once, and easing that is a lurch), not for a frame floating over
 * the window whose own transition already eases it, not for a change the page is making as one move
 * (a panel taking the window and giving it back, `PlatformDocument.morph`), and not at all for a
 * reader who asked for less motion.
 */
import { DOCK_FRAME_ATTR } from '@shared/registries/dockRegistry';
import { createEffect, onCleanup } from 'solid-js';

import { useStore } from '../stores/useStore';
import { takeDepartedContent } from './PanelHost';

/** As long as a frame's own transition (`300`) at the default animation speed. */
const MOTION_MS = 300;
/** A box that moved less than this did not move. */
const STILL_PX = 1;

interface Seen {
  el: Element;
  rect: DOMRect;
  /** Easing into or out of its lane's strip — which the lane animates itself, by its thickness. */
  stowing: boolean;
  /** The window edge its lane is against, if it is in one — the way it leaves when it closes. */
  edge?: string;
  /** Where its edge's lanes are drawn — what a closing frame's ghost is drawn beside, in the same theme. */
  scope?: Element | null;
}

/**
 * The lane a frame is laid out in, which clips it (`overflow: hidden`, for a lane easing into or out
 * of its strip). A frame playing from its old box is outside its lane's new one for most of the
 * move, so the lane lets it show until it lands — see `unclip`.
 */
const LANE_ATTR = 'data-we-lane';

/** Playing, or held at its start until its first frame — either way, not where it rests. */
const inFlight = (animation: Animation | undefined) =>
  animation?.playState === 'running' || animation?.playState === 'paused';

/**
 * Start a move once the frame it was made in has been drawn. The frame a panel opens in is the one
 * that draws its content, which can take a sixth of a second; an animation started on the clock
 * there had played most of its length by the time anything showed, and jumped. Held at its start
 * until then, so the whole move is seen.
 */
function playNextFrame(animation: Animation): Animation {
  animation.pause();
  requestAnimationFrame(() => {
    if (animation.playState === 'paused') animation.play();
  });
  return animation;
}

/**
 * How far off its edge a frame starts or ends: its own thickness, the way a drawer comes out of the
 * side it is against. A frame not against a window edge has nowhere to slide to.
 */
function offEdge(edge: string | undefined, rect: DOMRect): { x: number; y: number } | null {
  switch (edge) {
    case 'right':
      return { x: rect.width, y: 0 };
    case 'left':
      return { x: -rect.width, y: 0 };
    case 'bottom':
      return { x: 0, y: rect.height };
    case 'top':
      return { x: 0, y: -rect.height };
    default:
      return null;
  }
}

export function PanelMotion() {
  const layoutStore = useStore('layoutStore');
  const seen = new Map<string, Seen>();
  /*
    The box each frame is heading for while it plays — what it is measured as until it gets there. A
    box read mid-animation includes the transform, so the next recount saw the frame "move" from
    there to where it already was and played it a second time, a second or so after the first.
  */
  const playing = new WeakMap<Element, { animation: Animation; to: DOMRect }>();
  /*
    Panels that joined or left a seat — see `settling`. They land rather than travel, as a tab always
    has: the drag was the animation. Held until the next measurement, because `settling` is true for
    one frame and the recount that clears it can arrive before the measurement does.
  */
  const landing = new Set<string>();

  /*
    A lane clips its frames, and a lane's box moves at once when the arrangement changes — so a frame
    played from where it was is cut off by the box it is heading for, and reads as vanishing and then
    sliding in through its lane's inner edge. That was the "vanish" when one of two docked panels
    closed: the other's lane jumped to the window edge and hid it everywhere but there. Unclipped for
    exactly as long as some frame of it is playing.
  */
  const unclipped = new Map<HTMLElement, number>();
  const unclip = (frameEl: Element, animation: Animation) => {
    const lane = frameEl.parentElement?.closest<HTMLElement>(`[${LANE_ATTR}]`);
    if (!lane) return;
    unclipped.set(lane, (unclipped.get(lane) ?? 0) + 1);
    lane.style.setProperty('overflow', 'visible');
    const release = () => {
      const left = (unclipped.get(lane) ?? 1) - 1;
      if (left > 0) return void unclipped.set(lane, left);
      unclipped.delete(lane);
      lane.style.setProperty('overflow', 'hidden');
    };
    animation.addEventListener('finish', release, { once: true });
    animation.addEventListener('cancel', release, { once: true });
  };

  /*
    A panel closing leaves rather than vanishing. Its frame is gone from the page by the time this
    runs, but the element is intact — the same nodes, no longer updated — so it is put back as a
    ghost where it was drawn and slid off its edge on the clock its neighbours move by, then dropped.
    Beside its edge's lanes, so it is drawn in the same theme.
  */
  const leave = (id: string, known: Seen) => {
    const away = offEdge(known.edge, known.rect);
    const host = known.scope?.isConnected ? known.scope.parentElement : null;
    if (!away || !host || !(known.el instanceof HTMLElement)) return;
    const ghost = document.createElement('div');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    Object.assign(ghost.style, {
      position: 'fixed',
      left: `${known.rect.left}px`,
      top: `${known.rect.top}px`,
      width: `${known.rect.width}px`,
      height: `${known.rect.height}px`,
      display: 'flex',
      pointerEvents: 'none',
      zIndex: getComputedStyle(known.scope as Element).zIndex,
    });
    // Its own entrance must not replay on being put back.
    known.el.style.setProperty('animation', 'none');
    known.el.style.setProperty('flex', '1 1 auto');
    known.el.removeAttribute(DOCK_FRAME_ATTR);
    ghost.append(known.el);
    /*
      Beneath the lanes, on their layer: a panel closing on the inside goes under the ones outboard of
      it on its way to the edge, rather than across them, and one on the outside is followed in by
      its neighbour without the two overlapping.
    */
    host.insertBefore(ghost, known.scope ?? null);
    // Its content was moved out as it closed (`PanelHost`); put back for the length of the exit.
    const content = takeDepartedContent(id);
    const slot = known.el.querySelector(`[data-we-panel-slot="${CSS.escape(id)}"]`);
    if (content && slot) slot.append(content);
    const animation = playNextFrame(
      ghost.animate(
        [{ transform: 'none' }, { transform: `translate(${away.x}px, ${away.y}px)` }],
        // Held off its edge until it is dropped: the frame between finishing and the event saying so
        // would otherwise draw it back where it started.
        { duration: MOTION_MS, easing: 'ease', fill: 'forwards' },
      ),
    );
    const drop = () => {
      ghost.remove();
      content?.remove();
    };
    animation.addEventListener('finish', drop, { once: true });
    animation.addEventListener('cancel', drop, { once: true });
  };
  let viewport = '';
  let frame: number | undefined;
  onCleanup(() => frame !== undefined && cancelAnimationFrame(frame));

  /*
    A frame that changes size by itself — content arriving late, a lane dragged wider — has not moved.
    Remembered as it settles, so the next change to the arrangement starts from where it really is:
    otherwise a panel whose content loaded after it opened played, on the next recount, from the size
    it opened at — vanishing and sliding in again. Not while a measurement is pending, whose whole
    point is the box from *before* the change that scheduled it; and not for a frame mid-animation.
  */
  const resized =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(() => {
          if (frame !== undefined) return;
          for (const el of document.querySelectorAll<HTMLElement>(`[${DOCK_FRAME_ATTR}]`)) {
            const id = el.getAttribute(DOCK_FRAME_ATTR) ?? '';
            const known = seen.get(id);
            if (!known || known.el !== el || inFlight(playing.get(el)?.animation)) continue;
            seen.set(id, { ...known, rect: el.getBoundingClientRect() });
          }
        });
  onCleanup(() => resized?.disconnect());

  /*
    And as a transition settles — a lane sliding open or shut moves its frames without resizing them,
    so a box read mid-slide was remembered as where the panel rested.
  */
  const settled = () => {
    if (frame !== undefined || typeof document === 'undefined') return;
    for (const el of document.querySelectorAll<HTMLElement>(`[${DOCK_FRAME_ATTR}]`)) {
      const id = el.getAttribute(DOCK_FRAME_ATTR) ?? '';
      const known = seen.get(id);
      if (!known || known.el !== el || inFlight(playing.get(el)?.animation)) continue;
      seen.set(id, { ...known, rect: el.getBoundingClientRect() });
    }
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('transitionend', settled);
    onCleanup(() => document.removeEventListener('transitionend', settled));
  }

  /*
    What the arrangement is — which panel is where, in which lane and seat, which tab is in front —
    and nothing that changes without it. Only a change to this plays anything: the shell recounts its
    geometry for many reasons (every few seconds, in the app), and a recount that moved nothing must
    not replay a panel from wherever it was last measured.
  */
  let arrangement = '';
  /*
    A change to it not yet played. Owed until a pass is free to play it: a drop writes where the panel
    lands while the drag is still live, and the recount that ends the drag changes nothing further.
  */
  let owed = false;
  const arrangementOf = (geometry: ReturnType<typeof layoutStore.dockGeometry>) =>
    JSON.stringify([
      Object.entries(geometry).map(([id, box]) => [
        id,
        box.edge,
        box.snap,
        box.home,
        box.inLane,
        box.hidden,
        box.floating,
        box.maximised,
        box.collapsed,
        box.stowed,
        (box.tabs ?? []).map((tab) => tab.id),
      ]),
      layoutStore.laneSections(),
      Object.values(layoutStore.edgeLanes().lanes).map((lanes) =>
        lanes.map((lane) => [lane.key, lane.thickness, lane.seats.map((seat) => [seat.key, seat.base, seat.grow])]),
      ),
    ]);

  // The reader's system setting, or the app's own (`data-we-motion`), as the frame's fade-in honours.
  const reduced = () =>
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true ||
      document.documentElement.dataset.weMotion === 'reduced');

  createEffect(() => {
    // Whatever changes the arrangement: every box, which panel is where, how they are framed.
    const geometry = layoutStore.dockGeometry();
    layoutStore.laneSections();
    layoutStore.edgeLanes();
    const resizing = layoutStore.dockResizing();
    const moving = layoutStore.movingDock();
    if (typeof document === 'undefined') return;
    const now = arrangementOf(geometry);
    if (now !== arrangement) owed = true;
    arrangement = now;
    for (const [id, box] of Object.entries(geometry)) if (box.settling) landing.add(id);

    // After the DOM has the new arrangement laid out — read once, in the frame it is painted.
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = undefined;
      const rearranged = owed && !resizing;
      if (!resizing) owed = false;
      const size = `${window.innerWidth}x${window.innerHeight}`;
      const windowResized = size !== viewport;
      viewport = size;

      for (const el of document.querySelectorAll<HTMLElement>(`[${DOCK_FRAME_ATTR}]`)) {
        const id = el.getAttribute(DOCK_FRAME_ATTR) ?? '';
        resized?.observe(el);
        const going = playing.get(el);
        const rect = inFlight(going?.animation) ? going!.to : el.getBoundingClientRect();
        const before = seen.get(id);
        const box = geometry[id];
        const stowing = Boolean(box?.stowed || box?.layoutWidth || box?.contentsFaded);
        seen.set(id, {
          el,
          rect,
          stowing,
          edge: box?.inLane ? (box.edge ?? undefined) : undefined,
          scope: el.closest('[data-we-edge-lanes]'),
        });
        const landed = landing.delete(id);
        if (
          !rearranged ||
          // The page is making this change as one move already (`PlatformDocument.morph`).
          document.documentElement.hasAttribute('data-we-morphing') ||
          resizing ||
          windowResized ||
          reduced() ||
          id === moving ||
          stowing ||
          before?.stowing
        )
          continue;
        if (rect.width === 0 || rect.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;

        /*
          A panel opening into a lane at a window edge comes out of that edge, as one closing goes
          back into it, while its neighbours make room on the same clock. In place of the fade-in.
        */
        if (!before) {
          const from = landed || id === moving ? null : box?.inLane ? offEdge(box.edge ?? undefined, rect) : null;
          if (!from) continue;
          for (const animation of el.getAnimations())
            if (animation instanceof CSSAnimation && animation.animationName === 'we-dock-in') animation.cancel();
          const animation = playNextFrame(
            el.animate([{ transform: `translate(${from.x}px, ${from.y}px)` }, { transform: 'none' }], {
              duration: MOTION_MS,
              easing: 'ease',
            }),
          );
          playing.set(el, { animation, to: rect });
          unclip(el, animation);
          continue;
        }

        // A frame that stayed over the window eases itself; one that arrived, or is laid out by a lane, does not.
        const arrived = before.el !== el;
        // A panel moving between places is not one opening: no fade-in where it lands (`we-dock-in`).
        if (arrived)
          for (const animation of el.getAnimations())
            if (animation instanceof CSSAnimation && animation.animationName === 'we-dock-in') animation.cancel();
        if (landed) continue;
        if (!arrived && !box?.inLane && !box?.home) continue;

        /*
          A move, never a stretch: the frame travels from its old place at its new size. It used to
          scale from the old size as well, which drew every line of its content squashed or pulled
          for the length of the move. A frame whose size changed is taken from the side it keeps —
          the edge it is against — so the far side is what grows or shrinks, and it does at once.
        */
        const keepsEnd = box?.edge === 'right' || box?.edge === 'bottom';
        const dx = keepsEnd ? before.rect.right - rect.right : before.rect.left - rect.left;
        const dy = keepsEnd ? before.rect.bottom - rect.bottom : before.rect.top - rect.top;
        if (Math.abs(dx) < STILL_PX && Math.abs(dy) < STILL_PX) continue;

        const animation = playNextFrame(
          el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
            duration: MOTION_MS,
            easing: 'ease',
          }),
        );
        playing.set(el, { animation, to: rect });
        unclip(el, animation);
      }
      // Forget what is gone, so a panel opened again later does not fly in from where it closed.
      const present = new Set(
        [...document.querySelectorAll(`[${DOCK_FRAME_ATTR}]`)].map((el) => el.getAttribute(DOCK_FRAME_ATTR)),
      );
      for (const [id, known] of seen) {
        if (present.has(id)) continue;
        seen.delete(id);
        // No frame of it anywhere: closed, or hidden behind another place's. A move between places
        // draws a new frame with the same id, so it never reaches here.
        if (rearranged && !reduced() && !windowResized && !known.stowing) leave(id, known);
      }
    });
  });

  return null;
}

export default PanelMotion;
