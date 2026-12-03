/**
 * A `$panels` outlet — a lane in the template's own flow, holding the sections whose placement says
 * they are home here.
 *
 * ## Picture-in-picture, for any region of a page
 *
 * A section declared `home: 'sidebar'` renders here inline, with no frame, indistinguishable from
 * the layout around it — until somebody hovers it, when a grip appears in its corner. Press and
 * drag the grip and the section breaks out into a panel under the pointer, already being dragged;
 * click it and the section breaks out to the snap its declaration named. Either way it is now an
 * ordinary panel: it can be snapped, docked, folded, stacked and named in a layout, and its position
 * menu offers the way back. While it is away, this outlet shows a placeholder in its place with the
 * same offer.
 *
 * ## One frame, wherever the section is
 *
 * A section here is drawn in the frame every panel has (`frameBox`), in the page's flow rather than
 * over it, framed as its declaration says or else as this lane's `frame` does (flush by default).
 * Its content is drawn once and moves with it (`PanelHost`), so breaking a section out and putting it
 * back keeps a feed's place. The frame is drawn again where the section lands, and a drag that began
 * on its grip here is carried on by the window once the grip has gone (see `carryPastTheGrip`).
 *
 * ## The grip is the host's, not the section's
 *
 * It is part of the frame, never inside the section's own node, so the template's tree stays clean
 * of host chrome. A section leaves the page once its grip has been dragged a few pixels, under the
 * pointer; pressing a flush section's grip sends it to the snap its declaration names.
 *
 * ## A lane as a sidebar
 *
 * A lane can be the left column of a page — a space's tree beside its view — and a sidebar wants two
 * things a plain lane did not have. `resize: 'end'` (or `'start'`) puts a handle on that edge alone,
 * and the width somebody drags it to is kept per agent and per template (`shellStore.laneWidth`),
 * from the template's `minWidth` up to as wide as the row allows: what is beside it always keeps
 * `LANE_LEAVES_PX`. A `maxWidth` caps it lower, for a lane that should not grow at all. And a lane can be folded away
 * (`layout.toggleLane`): its sections stay mounted and hidden, so a feed keeps its place.
 *
 * Folding slides. The lane's own width goes to nothing while what is in it keeps its width, held to
 * the lane's inner edge and cut off at the outer one, so the column moves out past the edge rather
 * than being squeezed — and the view beside it takes the room as it goes. Folded, the lane is inert
 * and hidden once the slide ends, so nothing in it can be tabbed to.
 *
 * A template can fold one itself (`collapsed`) — an inspector's lane while nothing is selected —
 * which overrides the reader's fold without writing it.
 *
 * Below `NARROW_VIEWPORT_PX` a kept width means nothing — a phone has no room for a 280px column
 * beside anything — so the lane takes the width its parent gives it and the handle goes. How the page
 * stacks there is the template's, through its own layout (`mdUpProps`). On a phone
 * (`shellStore.narrowWindow`) a `foldEmpty` lane covers its row while it is open, rather than
 * sharing it with the lane beside it.
 *
 * The grips are quiet by default, so a page made of sections reads as a page. Hovering or focusing a
 * section shows its own; `shellStore.customisingLayout` shows them all.
 */
import { NARROW_VIEWPORT_PX } from '@shared/dockGeometry';
import { type LaneSection } from '@shared/dockGeometry';
import { HOME_SECTION_ATTR, registerHomeLane } from '@shared/registries/homeLanes';
import { Row } from '@we/components/solid';
import { parseBorder, tokenVar } from '@we/design-utils';
import type { PanelFrame } from '@we/schema-shared';
import { type Accessor, createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';

import { declareLaneFrame } from '../stores/hostState';
import { useStore } from '../stores/useStore';
import { LaneDivider } from './LaneDivider';
import { PanelGroup, panelTitle, sectionKey } from './PanelGroup';

/** A CSS length the lane can do arithmetic on: a number of pixels, or `'240px'`. Anything else is not a bound. */
function pixels(value: string | number | undefined): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  const match = /^\s*(\d+(?:\.\d+)?)px\s*$/.exec(value ?? '');
  return match ? Number(match[1]) : undefined;
}

/**
 * How much of its row a lane leaves for everything else: however wide somebody drags a sidebar, the
 * view beside it keeps room to be used, and its handle somewhere to be grabbed back from.
 */
export const LANE_LEAVES_PX = 360;

/** Marks a lane's own box (`data-we-panel-lane` on it), so a lane can find the other lanes in its row. */
const LANE_ATTR = 'data-we-panel-lane';

/** Moves whenever a lane mounts or unmounts, so every lane watches the ones that came after it. */
const [lanesVersion, setLanesVersion] = createSignal(0);

/** The element a node is laid out in: its parent, past any `display: contents` wrappers. */
function layoutParent(node: Element): HTMLElement | null {
  let parent = node.parentElement;
  while (parent && getComputedStyle(parent).display === 'contents') parent = parent.parentElement;
  return parent;
}

/*
  Below `NARROW_VIEWPORT_PX` an open lane fills its row (`narrow` gives every lane the row's whole
  width), so a sibling that is not a lane — a space's view — is squeezed to nothing: still in the
  DOM, and without this still in the tab order and the accessibility tree, a composer's keystrokes
  landing off screen. Held inert while a lane fills, as the folded lane itself is.

  Kept by row rather than by lane, because two lanes can fill one row — a space's tree and the
  settings opened over it — and the sibling is inert while either fills, not just this one. `lanes`
  is which of the row's lanes are filling now; `held` is what was made inert for them, handed back
  when they stop.
*/
interface FillingRow {
  lanes: Set<HTMLElement>;
  held: Set<HTMLElement>;
  observer: MutationObserver;
}
const filling = new WeakMap<Element, FillingRow>();

/** `row`'s children that are not lanes and hold none — what a filling lane squeezes to nothing. */
function fillables(row: Element): HTMLElement[] {
  return [...row.children].filter(
    (sib): sib is HTMLElement =>
      sib instanceof HTMLElement && !sib.hasAttribute(LANE_ATTR) && !sib.querySelector(`[${LANE_ATTR}]`),
  );
}

/** Inert what a filling lane squeezes out, while one fills — and hand it back once none does. */
function syncFilling(row: Element): void {
  const state = filling.get(row);
  if (!state) return;
  if (!state.lanes.size) {
    for (const sib of state.held) sib.inert = false;
    state.held.clear();
    return;
  }
  // A row squeezes its children only when they sit side by side: a column stacks them instead.
  const style = getComputedStyle(row);
  if (!(style.display.includes('flex') && !style.flexDirection.startsWith('column'))) return;
  for (const sib of fillables(row)) {
    if (sib.inert) continue;
    sib.inert = true;
    state.held.add(sib);
  }
}

/** A row's record, made on the first lane to fill in it — and the watcher for siblings that arrive later. */
function fillingRow(row: Element): FillingRow {
  let state = filling.get(row);
  if (!state) {
    state = { lanes: new Set(), held: new Set(), observer: new MutationObserver(() => syncFilling(row)) };
    filling.set(row, state);
    state.observer.observe(row, { childList: true });
  }
  return state;
}

/** Whether the window is narrower than a lane can keep a column's width in. */
function createNarrow(): Accessor<boolean> {
  if (typeof window === 'undefined' || !window.matchMedia) return () => false;
  const query = window.matchMedia(`(max-width: ${NARROW_VIEWPORT_PX - 0.02}px)`);
  const [narrow, setNarrow] = createSignal(query.matches);
  const onChange = (event: MediaQueryListEvent) => setNarrow(event.matches);
  query.addEventListener('change', onChange);
  onCleanup(() => query.removeEventListener('change', onChange));
  return narrow;
}

export function PanelLane(props: {
  lane?: string;
  direction?: 'column' | 'row';
  accepts?: string;
  /** The lane's width before anybody resizes it — a CSS length. Absent, it takes its parent's. */
  width?: string;
  minWidth?: string;
  maxWidth?: string;
  /** The flex shorthand for the lane as an item of its parent row. */
  flex?: string;
  /** Which edge the reader can drag to resize it: `end` for a column on the left, `start` for one on the right. */
  resize?: 'start' | 'end';
  /**
   * Folded while nothing in it is open — a lane that has nothing to show until something is chosen,
   * such as an inspector's, or settings opened from a gear. It folds as the reader's fold does, and
   * unfolds to the reader's own state; without it an empty lane keeps its width, which is how a
   * template holds room for one.
   */
  foldEmpty?: boolean;
  /** How its sections are framed, where a section's declaration does not say — see `PanelFrame`. Default flush. */
  frame?: PanelFrame;
  /**
   * What the lane is painted, behind its sections — a colour role (`chrome`) — and the line along
   * its inner edge. The lane's rather than each section's, because a lane holds panels its template
   * does not draw (a module's, the space's settings), and a flush frame paints nothing of its own:
   * a sidebar painted by its first section looked bare the moment anything else opened in it.
   * Painted on what slides when the lane folds, so they leave with its content.
   */
  bg?: string;
  borderLeft?: string;
  borderRight?: string;
}) {
  const shellStore = useStore('shellStore');
  const lane = () => props.lane ?? '';
  const direction = () => props.direction ?? 'column';
  const narrow = createNarrow();
  // How its sections are framed where theirs do not say — read by every frame through `panelFrames`.
  createEffect(() => onCleanup(declareLaneFrame(lane(), props.frame ?? 'flush')));
  /*
    By id, and only when what the lane holds changes. The shell's list is worked out again whenever
    any panel moves — every frame of a drag, of a resize — and hands back new entries each time; drawn
    from those, every section was unmounted and drawn again on every frame, the tree and the inspector
    included, which is what made dragging a call window in a Coasys space judder where a template
    without lanes did not. Ids are strings, which a list keeps by value.
  */
  const sections = createMemo(() => shellStore.laneSections()[lane()] ?? [], undefined, { equals: sameSections });
  const here = createMemo(() => sections().filter((section) => section.open && !section.away), undefined, {
    equals: sameSections,
  });
  const away = createMemo(
    () =>
      sections()
        .filter((section) => section.away)
        .map((section) => section.id),
    undefined,
    {
      equals: sameIds,
    },
  );
  const collapsed = () =>
    shellStore.collapsedLanes().includes(lane()) || (!!props.foldEmpty && !here().length && !away().length);
  /*
    On a phone (`shellStore.narrowWindow`, the `sm` rule the app's rail and Settings follow) a lane
    that opens for something chosen — an inspector, settings from a gear — takes the whole row while
    it is open. Below `NARROW_VIEWPORT_PX` every lane asks for the row's width and gives way, so the
    space's tree and its settings shared a 390px window half each and neither could be read. This one
    does not give way, so the lanes beside it give way to nothing and it covers them until it closes;
    its section's close is the way back. Nothing here reaches a window wider than `sm`.
  */
  const covers = () => shellStore.narrowWindow() && !!props.foldEmpty && !collapsed();

  /*
    The width while a drag is under way, held here and written once at the end: a write per pointer
    move would serialise the whole lane map to storage at the frame rate.
  */
  const [dragWidth, setDragWidth] = createSignal<number | undefined>(undefined);
  /*
    The widest the lane may be: its row less what it leaves for the rest (`LANE_LEAVES_PX`) and less
    the other lanes in the row as they are drawn. Measured, and measured again whenever the row or
    another lane changes size — a window made narrower, the inspector sliding in beside the tree — so
    a kept width that no longer fits gives way rather than squeezing the view. Unbounded until the
    lane is in the page.
  */
  const [room, setRoom] = createSignal(Number.POSITIVE_INFINITY);
  const measureRoom = () => {
    const self = el;
    const row = self && layoutParent(self);
    if (!self || !row) return;
    const others = [...row.querySelectorAll(`[${LANE_ATTR}]`)]
      .filter((other) => other !== self && !self.contains(other) && !other.contains(self))
      .reduce((sum, other) => sum + other.getBoundingClientRect().width, 0);
    setRoom(Math.max(0, row.getBoundingClientRect().width - others - LANE_LEAVES_PX));
  };
  const clamp = (width: number) => {
    const min = pixels(props.minWidth) ?? 120;
    const max = Math.min(pixels(props.maxWidth) ?? Number.POSITIVE_INFINITY, room());
    // The minimum wins over the room: a lane too wide for a small window is the narrow layout's job.
    return Math.max(min, Math.min(width, max));
  };
  const width = () => {
    if (narrow()) return '100%';
    const held = dragWidth() ?? shellStore.laneWidth(lane());
    return held !== undefined ? `${clamp(held)}px` : (props.width ?? '100%');
  };

  /*
    Sections sharing a seat, as tabs: consecutive ones with the same explicit `order` — the rule an
    edge's seats follow. Anything that said no `order` is a seat of its own.
  */
  const seats = createMemo(
    () => {
      const out: LaneSection[][] = [];
      for (const section of here()) {
        const last = out[out.length - 1];
        if (last && section.order !== undefined && last[0].order === section.order) last.push(section);
        else out.push([section]);
      }
      // Each seat by the ids in it, joined — a string, so the list keeps a seat that has not changed.
      return out.map((seat) => seat.map((section) => section.id).join('\n'));
    },
    undefined,
    { equals: sameIds },
  );

  /*
    Dragging the boundary between two sections that grow: each takes the share of the lane it is on
    screen as the drag begins, and the boundary moves within their two lengths — held here while the
    drag lasts and written once at its end, as the lane's width is.
  */
  const frontOf = (seat: string) => shellStore.seatFront(seat.split('\n')) ?? seat.split('\n')[0];
  const grows = (seat: string | undefined) =>
    !!seat &&
    !!(
      seat.includes('\n') ||
      (shellStore.dockPlacement()[frontOf(seat)]?.grow ?? shellStore.panelDeclaration(frontOf(seat))?.grow)
    );
  const [dragGrow, setDragGrow] = createSignal<Record<string, number> | null>(null);
  /** The smallest a section may be dragged to — enough to keep its header and a line of it. */
  const SECTION_FLOOR_PX = 48;
  let share: { before: string; after: string; a: number; b: number } | null = null;
  const lengthOf = (seat: string) => {
    const box = el?.querySelector(`[${HOME_SECTION_ATTR}="${sectionKey(frontOf(seat))}"]`)?.getBoundingClientRect();
    return box ? (direction() === 'column' ? box.height : box.width) : 0;
  };
  const startShare = (before: string, after: string) => {
    share = { before, after, a: lengthOf(before), b: lengthOf(after) };
  };
  const moveShare = (delta: number) => {
    if (!share) return;
    const room = share.a + share.b;
    const a = Math.min(
      Math.max(share.a + delta, SECTION_FLOOR_PX),
      Math.max(SECTION_FLOOR_PX, room - SECTION_FLOOR_PX),
    );
    setDragGrow({ [share.before]: a, [share.after]: room - a });
  };
  const endShare = () => {
    const held = dragGrow();
    share = null;
    setDragGrow(null);
    if (!held) return;
    // Each seat's share, written on every panel in it, so whichever is in front keeps it.
    const grows: Record<string, number> = {};
    for (const [seat, length] of Object.entries(held)) for (const id of seat.split('\n')) grows[id] = length;
    shellStore.setSectionGrow(grows);
  };

  let el: HTMLDivElement | undefined;
  const register = () => {
    if (!el) return;
    const accepts = (props.accepts ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    onCleanup(registerHomeLane({ lane: lane(), el, direction: direction(), accepts }));
  };

  let handle: HTMLElement | undefined;
  let startWidth = 0;
  onMount(() => {
    setLanesVersion((v) => v + 1);
    onCleanup(() => setLanesVersion((v) => v + 1));
  });
  createEffect(() => {
    lanesVersion();
    const row = el && layoutParent(el);
    if (!row || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measureRoom);
    observer.observe(row);
    for (const other of row.querySelectorAll(`[${LANE_ATTR}]`)) if (other !== el) observer.observe(other);
    onCleanup(() => observer.disconnect());
  });
  /*
    Whether this lane fills its row — the `narrow` rule above — told to the row itself, so what the
    lane squeezes to nothing goes inert while it does (`syncFilling`). Re-derived as the lane moves,
    folds or the window widens; the observer watches for siblings the row gains meanwhile.
  */
  let seat: { row: Element; state: FillingRow } | undefined;
  createEffect(() => {
    lanesVersion();
    const self = el;
    const row = self && layoutParent(self);
    if (!self || !row) return;
    // Moved to another row: leave the old one's count first, or what it held is never handed back.
    if (seat && seat.row !== row) {
      seat.state.lanes.delete(self);
      syncFilling(seat.row);
      seat = undefined;
    }
    const state = fillingRow(row);
    seat = { row, state };
    if (narrow() && !collapsed()) state.lanes.add(self);
    else state.lanes.delete(self);
    syncFilling(row);
  });
  /*
    Gone rather than re-derived — this lane unmounted — so it is struck off its row's count here,
    not in the effect above: a cleanup inside the effect would run on every re-derivation as well,
    striking and restoring the record on each and losing what it held in between.
  */
  onCleanup(() => {
    const self = el;
    if (!seat || !self) return;
    seat.state.lanes.delete(self);
    syncFilling(seat.row);
    if (!seat.state.lanes.size && !seat.state.held.size) {
      seat.state.observer.disconnect();
      filling.delete(seat.row);
    }
    seat = undefined;
  });
  onMount(() => {
    if (!handle) return;
    // Direct listeners: the handle's gesture events are its own — see the section grip below.
    handle.addEventListener('resizestart', () => {
      measureRoom();
      startWidth = el?.getBoundingClientRect().width ?? 0;
    });
    handle.addEventListener('resize', (event) => {
      const { delta } = (event as unknown as CustomEvent<{ delta: number }>).detail;
      setDragWidth(clamp(startWidth + (props.resize === 'start' ? -delta : delta)));
    });
    handle.addEventListener('resizeend', () => {
      const width = dragWidth();
      if (width !== undefined) shellStore.setLaneWidth(lane(), width);
      setDragWidth(undefined);
    });
  });

  /*
    How long the fold slides: the medium motion token, which a theme's animationSpeed and a
    reduced-motion setting both move. None while a resize drag is under way, which the lane must
    follow exactly.
  */
  const slide = () => (dragWidth() !== undefined ? 'none' : 'var(--we-transition-300) var(--we-ease-standard)');

  return (
    <div
      ref={(node: HTMLDivElement) => {
        el = node;
        register();
      }}
      inert={collapsed()}
      data-we-panel-lane=""
      style={{
        display: 'flex',
        position: 'relative',
        // Folded away rather than unmounted: its sections keep their state. To nothing, by sliding.
        width: collapsed() ? '0px' : width(),
        'min-width': collapsed() || narrow() ? '0' : (props.minWidth ?? '0'),
        'max-width': narrow() ? 'none' : (props.maxWidth ?? 'none'),
        flex: covers()
          ? '0 0 100%'
          : narrow()
            ? undefined
            : (props.flex ?? (props.width || props.resize ? '0 0 auto' : undefined)),
        'box-sizing': 'border-box',
        /*
          Hidden only once the slide is over, so it is seen leaving; shown at once on the way back,
          so it is seen arriving.
        */
        visibility: collapsed() ? 'hidden' : 'visible',
        transition:
          slide() === 'none'
            ? 'none'
            : `width ${slide()}, min-width ${slide()}, visibility 0s linear ${collapsed() ? 'var(--we-transition-300)' : '0s'}`,
      }}
    >
      {/* Cuts off what has slid past the lane's edge, leaving the handle outside it free to overhang. */}
      <div
        style={{
          display: 'flex',
          'justify-content': props.resize === 'start' ? 'flex-start' : 'flex-end',
          width: '100%',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            'flex-direction': direction(),
            gap: 'var(--we-space-400)',
            // The lane's own width, held while the lane narrows, so its content moves rather than squeezes.
            width: narrow() ? '100%' : width(),
            'min-width': narrow() ? '0' : (props.minWidth ?? '0'),
            'flex-shrink': '0',
            'box-sizing': 'border-box',
            background: props.bg ? tokenVar('color', props.bg, '') : undefined,
            'border-left': props.borderLeft ? parseBorder(props.borderLeft) : undefined,
            'border-right': props.borderRight ? parseBorder(props.borderRight) : undefined,
          }}
        >
          <For each={seats()}>
            {(seat, index) => (
              <>
                {/* Between two sections that share the lane's length, a boundary to drag. */}
                <Show when={index() > 0 && grows(seats()[index() - 1]) && grows(seat)}>
                  <LaneDivider
                    direction={direction()}
                    size="0px"
                    // The lane's gap is either side of this box; pulled back by one, it sits mid-gap.
                    style={{
                      'margin-top': direction() === 'column' ? 'calc(-1 * var(--we-space-400))' : undefined,
                      'margin-left': direction() === 'row' ? 'calc(-1 * var(--we-space-400))' : undefined,
                    }}
                    onStart={() => startShare(seats()[index() - 1], seat)}
                    onMove={moveShare}
                    onEnd={endShare}
                  />
                </Show>
                <HomeSeat members={seat.split('\n')} direction={direction()} grow={dragGrow()?.[seat]} />
              </>
            )}
          </For>
          <For each={away()}>{(id) => <Placeholder dockId={id} />}</For>
        </div>
      </div>
      {/*
        Hidden while folded rather than left out: its listeners are attached once, on mount, so a
        handle made again when the lane unfolds had none, and a lane folded once could not be resized
        again — nor one that started folded, such as an inspector's, ever.
      */}
      <Show when={props.resize && !narrow()}>
        <we-resize-handle
          ref={handle}
          orientation="vertical"
          style={{
            display: collapsed() ? 'none' : undefined,
            position: 'absolute',
            top: '0',
            bottom: '0',
            [props.resize === 'start' ? 'left' : 'right']: '-4px',
            width: '8px',
            'z-index': '1',
          }}
        />
      </Show>
    </div>
  );
}

/** Two lists of a lane's sections that would draw the same. */
function sameSections(a: readonly LaneSection[], b: readonly LaneSection[]): boolean {
  return (
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i];
      return x.id === y.id && x.open === y.open && x.order === y.order && x.tab === y.tab && x.away === y.away;
    })
  );
}

const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * A seat of sections, in the page's flow: as long as its content, unless it says `grow` — then that
 * share of what the lane has left, held to it so a tree or a list scrolls inside itself. A seat of
 * several fills the room its place gives it.
 */
function HomeSeat(props: { members: string[]; direction: 'column' | 'row'; grow?: number }) {
  const shellStore = useStore('shellStore');
  const front = () => shellStore.seatFront(props.members) ?? props.members[0];
  // A share being dragged, else the reader's, else the declaration's; a seat of several fills its room.
  const grow = () =>
    props.grow ??
    shellStore.dockPlacement()[front()]?.grow ??
    (props.members.length > 1 ? 1 : shellStore.panelDeclaration(front())?.grow);
  return (
    <PanelGroup
      members={props.members}
      attrs={{ [HOME_SECTION_ATTR]: sectionKey(front()) }}
      style={{
        position: 'relative',
        width: '100%',
        display: 'flex',
        'flex-direction': 'column',
        flex: grow() ? `${grow()} 1 0` : undefined,
        'min-height': grow() && props.direction === 'column' ? '0' : undefined,
        'min-width': grow() && props.direction === 'row' ? '0' : undefined,
      }}
    />
  );
}

/** Where a section was, while it is away: says so, and offers the way back. */
function Placeholder(props: { dockId: string }) {
  const shellStore = useStore('shellStore');
  const title = () => panelTitle(props.dockId, shellStore.panelDeclaration(props.dockId));
  return (
    <Row
      {...{ [HOME_SECTION_ATTR]: sectionKey(props.dockId) }}
      ay="center"
      ax="between"
      gap="300"
      px="300"
      py="200"
      r="surface"
      border="1px dashed border"
      color="text-muted"
    >
      <Row ay="center" gap="200">
        <we-icon name="arrow-square-out" size="sm" />
        <we-text variant="footnote">{title()} is floating</we-text>
      </Row>
      <we-button size="xs" variant="ghost" onClick={() => shellStore.returnHome(props.dockId)}>
        Bring back
      </we-button>
    </Row>
  );
}

export default PanelLane;
