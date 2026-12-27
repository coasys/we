/**
 * The Solid adapter — a thin binding over `@we/graph-core`, and nothing else.
 *
 * The engine holds all the state and all the decisions; this file subscribes to it, converts "something
 * changed" into signals, and paints. That is the same seam the schema system uses (neutral semantics,
 * per-framework adapter), and it is why a React host would be a second file of this size rather than a
 * second implementation of the engine.
 *
 * ## What is drawn where
 *
 * Edge *lines* are SVG: a single retained-mode surface with sub-pixel curves, which SVG gives for
 * free. Everything else — nodes, node labels, edge labels — is DOM. Nodes want to be real elements,
 * since that is what lets a node hold a schema fragment, an avatar, eventually an editable block.
 *
 * Text is DOM without exception, and that is a scar rather than a preference: edge labels were SVG
 * `<text>` and jittered for seconds after a zoom, because the browser rasterises SVG text into a
 * cached texture and re-renders it at the new scale on its own schedule. HTML text is re-laid out with
 * the transform, so it simply tracks. One text pipeline, no second thing to keep in agreement.
 *
 * All of it lives inside one transformed layer, so a single camera moves everything together.
 *
 * The engine owns hit-testing rather than the DOM, so behaviours work identically whichever surface a
 * node is drawn on. That is the property that keeps a dense canvas renderer additive later.
 */
import { Column, Row } from '@we/components/solid';
import { colorValueCss } from '@we/design-utils';
import { type DragItem, dragSession } from '@we/drag';
import type { Bounds, EdgeWaypoint } from '@we/graph-core';
import {
  bendPoints,
  connectionTarget,
  DEFAULT_CONTROLS,
  defaultBehaviours,
  defaultControls,
  defaultMetrics,
  dispatchPointer,
  distanceToEdge,
  edgeVisual,
  endOf,
  FOLD_BUNDLE,
  GraphEngine,
  matches,
  PluginRegistry,
  polyline,
  readField,
  resolveStyle,
  routesAlike,
  splineThrough,
  trimCubicEnd,
  waypointFromWorld,
  waypointsOf,
  waypointToWorld,
} from '@we/graph-core';
import { DEFAULT_REIFIED_EDGES, defaultExpanders } from '@we/graph-expanders';
import { defaultLayouts, outlineOf } from '@we/graph-layouts';
import type {
  Behaviour,
  CardShape,
  ControlContext,
  EdgeGeometry,
  EdgeSide,
  GraphNode,
  GraphValue,
  NodeVisual,
  Point,
  PointerInput,
} from '@we/graph-protocol';
import { cardSilhouette, parseAddress } from '@we/graph-protocol';
import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
} from 'solid-js';
import { createStore, reconcile, type SetStoreFunction } from 'solid-js/store';
import { Dynamic } from 'solid-js/web';

import {
  boxMeets,
  CONTENT_CULL_MARGIN,
  CONTENT_FRAME_BUDGET_MS,
  CONTENT_GRANT_CHUNK,
  NODE_CULL_MARGIN,
  routeBox,
  sameSet,
} from './cull';
import { createFocusFollow } from './focusFollow';
import type {
  GraphBackdrop,
  GraphPresence,
  GraphViewProps,
  NodeAction,
  NodeBadge,
  NodeContent,
} from './GraphView.types';
import { isRecordAddress } from './recordAddress';
import { type Grip, HANDLES, resizeBox } from './resize';

/** Matches the engine's own floor, so a drag cannot leave a card the style layer would refuse. */
const MIN_CARD = 40;
/** Most faces a card shows for the people on its record; the rest are a count. */
const PRESENCE_MAX = 3;
/** Only reached by a card whose style names no size — the engine's defaults, kept in step. */
const DEFAULT_CARD_WIDTH = 160;
const DEFAULT_CARD_HEIGHT = 120;

export type * from './GraphView.types';

/**
 * Sensible without being opinionated: look around, select things, open things.
 *
 * `select` before `pan-zoom`, which claims a press on anything that is not a card. Behind it, `select`
 * never saw a press on a line or the background, so `onEdgeClick` could not fire and a background
 * click cleared nothing. `select` claims no press, so the pan still starts. Exported for its test.
 */
export const DEFAULT_BEHAVIOURS = ['select', 'pan-zoom', 'expand-on-double-click'];

/**
 * A route, as an SVG path.
 *
 * The only geometry left in the renderer, and deliberately so: it converts world-space control points
 * into one syntax. A canvas renderer would write the same three cases into `ctx.quadraticCurveTo`
 * without re-deriving anything.
 */
/**
 * How much of the morph the content spends fading on each side of its switch, as a fraction of the morph.
 * A quarter each way puts the whole fade in the fast early part of an eased-out switch.
 */
const CONTENT_FADE = 0.25;

/**
 * How a card's content is laid out, and how visible it is, while the card changes shape.
 *
 * Text cannot be animated between two layouts that wrap differently: reflow is discrete, so a word can only
 * jump between lines. So the content FADES THROUGH the change, which is the convention wherever a container
 * morphs around content that has to re-wrap. It is laid out as the shape the card is leaving for the first
 * half of the morph and as the shape it is becoming for the second, and it is invisible at the moment it
 * switches. Each half is that shape's own resting layout, so nothing jumps at either end either: the morph
 * starts with the content as it was and ends with it as it will stay.
 *
 * Images and embeds follow the same switch rather than easing their margins, since text reflows around them
 * and a moving margin would bring back the jitter by another route.
 */
export function contentLayout(visual: { cardShape?: string; morph?: { from: string; at: number } }): {
  cardShape?: string;
  opacity: number;
} {
  const morph = visual.morph;
  if (!morph) return { cardShape: visual.cardShape, opacity: 1 };
  return {
    cardShape: morph.at < 0.5 ? morph.from : visual.cardShape,
    opacity: Math.min(1, Math.abs(morph.at - 0.5) / CONTENT_FADE),
  };
}

/**
 * A held card's ghost as an SVG path in world units: its own silhouette, centred on where it would land.
 *
 * A rounded box for a note, with the corner the morph outlines use; an ellipse for a round card; the cut
 * shapes' own points; a circle for a card that is not a card at all.
 */
export function ghostOutline(visual: NodeVisual, at: Point): string {
  if (visual.shape !== 'card') {
    const r = visual.size;
    return `M ${at.x - r} ${at.y} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0 Z`;
  }
  const width = visual.width ?? 160;
  const height = visual.height ?? 120;
  const left = at.x - width / 2;
  const top = at.y - height / 2;
  if (visual.cardShape === 'round') {
    const [rx, ry] = [width / 2, height / 2];
    return `M ${left} ${at.y} a ${rx} ${ry} 0 1 0 ${width} 0 a ${rx} ${ry} 0 1 0 ${-width} 0 Z`;
  }
  const cut = cardSilhouette(visual.cardShape);
  if (cut) return `M ${cut.map(([x, y]) => `${left + x * width} ${top + y * height}`).join(' L ')} Z`;
  const r = Math.min(width, height) / 12;
  return (
    `M ${left + r} ${top} H ${left + width - r} Q ${left + width} ${top} ${left + width} ${top + r} ` +
    `V ${top + height - r} Q ${left + width} ${top + height} ${left + width - r} ${top + height} ` +
    `H ${left + r} Q ${left} ${top + height} ${left} ${top + height - r} V ${top + r} Q ${left} ${top} ${left + r} ${top} Z`
  );
}

export function pathFrom(route: EdgeGeometry, endGap = 0): string {
  const { from, control, control2, elbows, segments } = route;
  const to = endGap > 0 ? backOff(route, endGap) : route.to;
  /*
    A curve ending under an arrowhead is CUT short rather than having its end dragged back — see
    `trimCubicEnd`. Dragging reshapes the last piece by an amount that depends on how long it is, so one
    line drawn in two pieces and the same line drawn in one would be stroked into different shapes. A
    straight ending needs no such care: moving along a straight leg is already a cut.
  */
  const cubic = (start: Point, c1: Point, c2: Point, end: Point, last: boolean) => {
    const [, a, b, stop] = last && endGap > 0 ? trimCubicEnd([start, c1, c2, end], endGap) : [start, c1, c2, end];
    return `C ${a.x} ${a.y} ${b.x} ${b.y} ${stop.x} ${stop.y}`;
  };
  /*
    A hand-shaped route: one command per segment, and the last one ends where the arrowhead does.

    First, because a route with segments carries none of the other three fields — they describe one
    span between two nodes and this is several.
  */
  if (segments) {
    let at = from;
    const drawn = segments.map((segment, index) => {
      const start = at;
      at = segment.to;
      const last = index === segments.length - 1;
      return segment.control && segment.control2
        ? cubic(start, segment.control, segment.control2, segment.to, last)
        : `L ${last ? to.x : segment.to.x} ${last ? to.y : segment.to.y}`;
    });
    return `M ${from.x} ${from.y} ` + drawn.join(' ');
  }
  if (elbows) return `M ${from.x} ${from.y} ` + [...elbows, to].map((p) => `L ${p.x} ${p.y}`).join(' ');
  // The second control is what makes it cubic — a renderer needs no other signal to pick its command.
  if (control && control2) return `M ${from.x} ${from.y} ` + cubic(from, control, control2, route.to, true);
  if (control) return `M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`;
  return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
}

/**
 * Stop the stroke short, so an arrowhead sits at the end of the line rather than on top of it.
 *
 * The marker used to be positioned with its tip near the path end (`refX="9"` of a 10-unit viewBox),
 * which ran the line underneath almost the whole arrowhead. That is invisible until you notice the
 * arithmetic: markers scale with stroke width, so the line's half-width is a *constant* 0.83 viewBox
 * units whatever the stroke, while the triangle's half-height where the line stopped was only 0.5.
 * The line was wider than the arrow at the point it ended, so its edges showed either side of the
 * tip — always, with zoom merely magnifying it.
 *
 * With the marker's base at the path end instead, the fix is to end the path an arrowhead earlier.
 * The route itself is untouched: picking still uses the full line, because the part under the
 * arrowhead is still part of the edge as far as clicking on it is concerned.
 *
 * Backing off along the closing tangent rather than re-solving the curve is an approximation, and a
 * deliberate one — over an arrowhead's length the error is far below a pixel, and the alternative is
 * splitting a cubic at an arc length nobody can see.
 *
 * On a route made of *straight* legs the tangent is walked back through them until it has covered the
 * gap, rather than read off the one point before the end. A leg shorter than the arrowhead would
 * otherwise send the direction all the way back to the route's start, which on a line that turns is the
 * chord rather than the approach — so the head would point one way and the line arrive from another.
 * Reachable on a canvas with a `straight` line bent twice near its target.
 */
function backOff(route: EdgeGeometry, gap: number): Point {
  const { to, control, control2, elbows, segments } = route;
  const last = segments?.[segments.length - 1];
  // A chain of straight legs: walk back through them until the gap is covered, so the direction comes
  // from a span long enough to have one.
  if (segments && !last?.control2) {
    const back = [
      ...segments
        .slice(0, -1)
        .map((segment) => segment.to)
        .reverse(),
      route.from,
    ];
    for (const point of back) {
      const length = Math.hypot(to.x - point.x, to.y - point.y);
      if (length > gap) {
        return { x: to.x - ((to.x - point.x) / length) * gap, y: to.y - ((to.y - point.y) / length) * gap };
      }
    }
    return to;
  }
  // The closing tangent of whichever shape this is. For a hand-shaped route that is the last
  // segment's second control.
  const previous = last?.control2 ?? elbows?.[elbows.length - 1] ?? control2 ?? control ?? route.from;
  const dx = to.x - previous.x;
  const dy = to.y - previous.y;
  const length = Math.hypot(dx, dy);
  if (length <= gap || length === 0) return to;
  return { x: to.x - (dx / length) * gap, y: to.y - (dy / length) * gap };
}

/**
 * Arrowhead length, in multiples of the stroke width.
 *
 * `markerUnits` defaults to `strokeWidth`, so this scales with the line and a hairline edge does not
 * get the arrowhead of a thick one. It is also how far the stroke is shortened — one constant, so the
 * head and the gap it needs cannot drift apart.
 */
const ARROW_LENGTH = 6;

/**
 * Stroke width of the connect gesture's preview.
 *
 * Named because it is used twice and the two have to agree: `markerUnits` defaults to `strokeWidth`,
 * so the arrowhead is `ARROW_LENGTH` multiples of it, and the stroke is shortened by exactly that
 * much so the line meets the head instead of running under it. See `backOff`.
 */
const PENDING_WIDTH = 2;

/**
 * The frame round a multi-card selection, as a node id.
 *
 * It is not a node and never reaches the store, the index, a layout or a metric — it exists so the
 * frame can be placed by `anchorStyle`, which takes a `NodeEntry`. Given an id at all so that
 * anything reading one off the chrome layer during a debug session sees a name rather than an empty
 * string it might mistake for a real node's.
 */
const SELECTION_FRAME_ID = 'we-graph://selection';

/**
 * How near a node's centre an anchor drag counts as "no side at all", as a fraction of its half-size.
 *
 * The way back out. An anchor overrules the geometry for as long as it exists, so there has to be a
 * gesture that removes one, and dragging the end back onto the card it belongs to is the one nobody
 * has to be taught. Well inside the rim, so aiming at a side is never accidentally a clear.
 */
const CLEAR_ANCHOR_WITHIN = 0.45;

/** What the fold control says on a graph that offers no fold: nothing, and nothing computed to say it. */
const NO_FOLD_SAYS = { show: false, enabled: false, hides: 0, held: 0 } as const;

/** Radius of an edge's endpoint grip, in screen pixels. Divided by the camera where it is drawn. */
const ANCHOR_HANDLE_R = 5;

/**
 * Radius of the invisible circle that actually takes the press, in screen pixels.
 *
 * The same split the connect dots make, and for the same reason said differently: the dot is a
 * *hint* and the target is what a mouse has to land on. Painted at five pixels they were smaller
 * than the cursor covering them, so aiming at one was guesswork and a miss grabbed the card behind
 * it or panned the canvas — which reads as the handle not working rather than as having been missed.
 *
 * Twelve rather than the connect dots' fifteen: several of these can sit along one line, and a
 * target greedy enough to swallow the presses meant for its neighbours trades one aiming problem
 * for another.
 */
const HANDLE_HIT_R = 12;

/** How far a card's connect dot sits off its edge, in screen pixels — `--reach` in the stylesheet. */
const CONNECT_DOT_REACH = 20;

/**
 * How far outside a card a dragged endpoint still snaps to it, in screen pixels.
 *
 * The sides a drag is aiming at sit *outside* the box — an anchor stands off the rim so an arrowhead
 * lands on the card rather than inside it — so a snap armed only over the card body would arm past
 * the thing it is aiming for. Roughly the standoff plus a thumb's worth of slack.
 */
const ANCHOR_SNAP_REACH = 24;

/**
 * How far above the handle a tooltip is anchored, in screen pixels.
 *
 * Enough for the plate to clear the grip rather than rest on it. Not a fix for the flicker — that
 * was the tooltip taking the pointer, and is answered in the stylesheet — but a plate touching the
 * dot it describes reads as part of it.
 */
const TOOLTIP_LIFT = 6;

/**
 * How near its own route a dragged waypoint has to be dropped to be removed, in screen pixels.
 *
 * Generous, because this is the way back from a bend somebody did not mean to add, and a gesture
 * that has to be aimed is one people stop trusting. Nothing is lost by being wrong in this direction:
 * a point removed by accident is one drag from existing again.
 */
const REMOVE_WAYPOINT_WITHIN = 10;

/** A waypoint's grip, and the hollow one that stands for a gap. Screen pixels; divided by the camera. */
const WAYPOINT_HANDLE_R = 5;
const WAYPOINT_GHOST_R = 4;

/**
 * How long cards take to travel into a fold, and nothing under reduced motion.
 *
 * The travel is the whole reason a fold is not a fade: it says *where* the cards went, which a fade
 * cannot, and the lines retract with them because edge geometry follows positions. Asked of the
 * browser here rather than in the engine, which has no business knowing there is one — it takes the
 * number and interpolates.
 *
 * Zero rather than "shorter" for somebody who has asked for less movement. Cards sliding across a
 * canvas is exactly the kind of motion that setting is about, and there is nothing lost by the
 * instant version: the count on the folded card is what says something is inside it.
 */
const FOLD_TRAVEL_MS = 200;

function foldTravel(): number {
  if (typeof window === 'undefined' || !window.matchMedia) return FOLD_TRAVEL_MS;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : FOLD_TRAVEL_MS;
}

/**
 * How long a switch between arrangements takes — the one number to change for how it feels, or to raise
 * several-fold to watch a switch frame by frame.
 *
 * Longer than a fold, deliberately. A fold is punctuation — one card going away — and the eye only has to
 * catch the direction. A switch moves everything at once, and what the travel is for is letting a reader
 * keep hold of a particular card while the arrangement reorganises around it. It eases out, so most of the
 * distance is covered early and the rest reads as the arrangement settling.
 *
 * Asked here rather than in the engine for the fold's reason: only the renderer can ask the browser
 * whether the reader wants less movement, and then the answer is zero.
 */
const LAYOUT_TRAVEL_MS = 1260;

function layoutTravel(): number {
  if (typeof window === 'undefined' || !window.matchMedia) return LAYOUT_TRAVEL_MS;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : LAYOUT_TRAVEL_MS;
}

/**
 * How much of a value is worth carrying to a panel.
 *
 * Long enough for a sentence, short enough that one field cannot become the whole panel.
 */
const FIELD_MAX = 240;

/**
 * A node's scalars, as a panel can show them.
 *
 * Three things are dropped, and each for its own reason. **Nulls and blanks**, because an absent
 * property is absent and listing it states something the record does not. **File-storage blobs**,
 * which resolve to `data:<mime>;base64,…` — a card's `editorState` is a whole document encoded, and
 * it is not a field, it is the thing the card *is*; shown as one it was tens of thousands of
 * unbreakable characters in a row. **The tail of anything very long**, because a field that fills
 * the panel has stopped being scannable, which is the only reason the panel is a column.
 */
function readableFields(node: GraphNode): { name: string; value: string }[] {
  return Object.entries(node.data ?? {}).flatMap(([name, value]) => {
    if (value === null || value === '') return [];
    const text = String(value);
    if (text.startsWith('data:')) return [];
    return [{ name, value: text.length > FIELD_MAX ? `${text.slice(0, FIELD_MAX - 1)}…` : text }];
  });
}

/**
 * A colour value from a style rule (a role, a scale position, a `color-mix` of either, or CSS) as CSS.
 * Lives in `@we/design-utils` as `colorValueCss`, so the globe resolves the same values the same way.
 */
export const color = colorValueCss;

/**
 * A region's outline as a closed path with its corners rounded — a hull drawn with sharp corners reads
 * as a polygon somebody drew rather than the area a group occupies. Each corner is cut back along both
 * of its edges and joined with a curve through the corner.
 */
export function hullPath(points: readonly { x: number; y: number }[], round = 18): string {
  const n = points.length;
  if (n < 3) return '';
  const parts: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const prev = points[(i - 1 + n) % n];
    const at = points[i];
    const next = points[(i + 1) % n];
    const cut = (to: { x: number; y: number }) => {
      const dx = to.x - at.x;
      const dy = to.y - at.y;
      const length = Math.hypot(dx, dy) || 1;
      const r = Math.min(round, length / 2);
      return { x: at.x + (dx / length) * r, y: at.y + (dy / length) * r };
    };
    const a = cut(prev);
    const b = cut(next);
    parts.push(
      `${i ? 'L' : 'M'} ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${at.x.toFixed(1)} ${at.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`,
    );
  }
  return `${parts.join(' ')} Z`;
}

/**
 * The arrowhead a line in this colour uses — an id per colour rather than per edge, since a marker
 * is shared by every line drawn in it.
 *
 * Sanitised rather than interpolated: a colour is `oklch(90% 0.06 150)` or `#86c2ff`, and an id
 * carrying a bracket, a percent or a hash makes `url(#…)` reference nothing — the arrowhead would
 * simply not be drawn, with no error. The same silent class as a colour that resolves to no
 * variable, one layer along.
 */
/**
 * The edge whose endpoint grip is under a point — the one exception to "nodes win".
 *
 * An endpoint can sit *inside* a node's box: a cut card's outline is inset from the box it is cut
 * out of, so an edge anchored to a triangle's left side ends 45px in from that box's left edge. The
 * grip is drawn there, and grips are only drawn while the edge is hovered — so the pointer crossed
 * into the box, the hover cleared, and the handle it was reaching for vanished before it arrived.
 * The anchor could be set once and never changed again.
 *
 * A grip beating the node under it is the rule the rest of the chrome already follows: the resize
 * handles and the connect dots sit over the card and take their own presses. This is that rule for
 * the one control drawn in the edge layer rather than in the node's.
 *
 * Nearest wins where two ends are within reach of each other, so a short edge between two cards
 * hands the press to the end actually being aimed at.
 */
export function edgeEndAt(
  at: Point,
  edges: readonly { edge: { id: string }; route: { from: Point; to: Point } }[],
  reach: number,
): string | null {
  let nearest: string | null = null;
  let best = reach;
  for (const entry of edges) {
    for (const end of [entry.route.from, entry.route.to]) {
      const distance = Math.hypot(end.x - at.x, end.y - at.y);
      if (distance <= best) {
        best = distance;
        nearest = entry.edge.id;
      }
    }
  }
  return nearest;
}

/**
 * The backdrop as CSS, for a camera at `{ x, y, zoom }`.
 *
 * Painted as the root's own background rather than as an element in the transformed layer: a
 * repeating gradient is one declaration however far the canvas runs, where marks in world space
 * would be a node per mark, or a box that has to grow to the edge of wherever somebody pans. Its
 * size and offset follow the camera, which is all "drawn in canvas coordinates" needs.
 *
 * The fade is on the gap as it appears on screen: from twenty pixels apart down to six the marks
 * thin out, and below that there is nothing, since a mark every few pixels is a grey wash that
 * says nothing about where anything is.
 */
export function backdropStyle(
  backdrop: GraphBackdrop | undefined,
  camera: { x: number; y: number; zoom: number },
): { 'background-image'?: string; 'background-size'?: string; 'background-position'?: string } {
  const pattern = backdrop?.pattern ?? 'dots';
  if (!backdrop || pattern === 'none') return {};
  const step = (backdrop.gap ?? 24) * camera.zoom;
  const presence = Math.min(1, Math.max(0, (step - 6) / 14));
  if (!(presence > 0)) return {};
  const size = backdrop.size ?? 1;
  const ink = `color-mix(in oklab, ${color(backdrop.color, 'border')} ${Math.round(presence * 100)}%, transparent)`;
  const image =
    pattern === 'lines'
      ? `linear-gradient(to right, ${ink} ${size}px, transparent ${size}px), linear-gradient(to bottom, ${ink} ${size}px, transparent ${size}px)`
      : `radial-gradient(circle at ${size}px ${size}px, ${ink} ${size}px, transparent ${size + 0.5}px)`;
  return {
    'background-image': image,
    'background-size': `${step}px ${step}px`,
    'background-position': `${camera.x}px ${camera.y}px`,
  };
}

export function arrowId(stroke?: string): string {
  return stroke ? `we-graph-arrow-${stroke.replace(/[^a-z0-9]+/gi, '-')}` : 'we-graph-arrow';
}

export function GraphView(props: GraphViewProps) {
  let surface: HTMLDivElement | undefined;

  const [version, setVersion] = createSignal(0);
  const [viewportVersion, setViewportVersion] = createSignal(0);
  const [statusVersion, setStatusVersion] = createSignal(0);
  const [connectionVersion, setConnectionVersion] = createSignal(0);
  const [marqueeVersion, setMarqueeVersion] = createSignal(0);
  const [hovered, setHovered] = createSignal<string | null>(null);
  const [hoveredEdge, setHoveredEdge] = createSignal<string | null>(null);
  /**
   * The anchor being dragged, and then the one just written — held until the data says the same.
   *
   * One draft rather than a map: an anchor drag is a pointer gesture, and there is exactly one
   * pointer. It outlives the gesture on purpose — see `setEdgeOverlay` for why letting go at the
   * release would snap the line back for a round trip and then move it again.
   */
  const [anchorDraft, setAnchorDraft] = createSignal<{ id: string; patch: Record<string, GraphValue> } | null>(null);
  /**
   * What the handle under the pointer does, and where it is — for the tooltip that says so.
   *
   * Both gestures a handle carries are invisible: dragging an end onto another card re-attaches the
   * connection, and double-clicking a point removes it. Neither is guessable, and a gesture nobody
   * can find is one that may as well not exist.
   */
  const [handleHint, setHandleHint] = createSignal<{ at: Point; text: string } | null>(null);
  /**
   * The pointer handlers that raise one handle's hint, and withdraw it with the handle.
   *
   * Leaving is not enough to withdraw it. A browser fires no `pointerleave` for an element taken out
   * from under the pointer, and handles are taken out all the time — the hovered line changes, a card
   * is deselected, the canvas switches to a tree that offers no anchors — so a hint raised by a handle
   * that has gone stayed on screen with nothing left to leave, and no way to close it. Withdrawn on the
   * handle's own cleanup instead, and only if it is still that handle's: the pointer may already have
   * raised the next one.
   */
  const hintFor = (hint: () => { at: Point; text: string }) => {
    let raised: { at: Point; text: string } | null = null;
    const withdraw = () => {
      if (raised && handleHint() === raised) setHandleHint(null);
      raised = null;
    };
    onCleanup(withdraw);
    return {
      onPointerEnter: () => setHandleHint((raised = hint())),
      onPointerLeave: withdraw,
    };
  };
  /**
   * The connection a handle gesture is under way on — its edge id, or `connect` for a new line.
   *
   * Two jobs, both of which need the gesture to outlive the pointer's whereabouts. The hint is
   * raised by the pointer entering a handle, and a dragged end now *follows* the pointer — so the
   * handle arrives back under the cursor on every frame and re-raises the plate it was dismissed
   * with, leaving a tooltip parked over the drag for the whole of it; a gesture being performed has
   * nothing left to explain. And the grips are shown while the edge is hovered or has a draft
   * pending, neither of which is reliably true mid-drag: a snap that happens to match what is stored
   * settles the draft on the spot, and the handles would vanish from under the finger holding them.
   */
  const [gesturing, setGesturing] = createSignal<string | null>(null);

  /** The surface was focused by a press rather than by the keyboard — see its `classList`. */
  const [pointerFocused, setPointerFocused] = createSignal(false);

  /**
   * True only while `focus` is selecting something — see the effect that applies it.
   *
   * Declared above the engine because the engine's event handler reads it, and a `let` read before
   * its declaration throws. Emission is synchronous, so a flag set around the call is exact: every
   * event raised while it is up was raised by the selection this graph made on the interface's behalf.
   */
  let applyingFocus = false;

  // Read once: expanders are constructed with their options, so changing `reified` needs a remount —
  // which is what a template does anyway when it swaps one graph for another.
  const registry = new PluginRegistry({
    ...defaultExpanders({ reified: untrack(() => props.reified) ?? DEFAULT_REIFIED_EDGES }),
    layouts: defaultLayouts(),
    behaviours: defaultBehaviours(),
    metrics: defaultMetrics(),
    controls: defaultControls(),
  });

  const engine = new GraphEngine({
    spec: {},
    registry,
    context: {
      // The host binding takes a plain record: it is the seam where the graph's own query shape stops
      // and the deployment's data layer begins, so it is deliberately untyped rather than importing
      // the protocol into `app-shell`.
      query: (request) => props.host?.query({ ...request }) ?? Promise.resolve([]),
      // Present only when the host can actually report changes: the engine tests for the method to
      // decide whether a live graph is possible at all, so passing a no-op stub would tell it yes
      // and leave it waiting for notifications nothing will ever send.
      ...(untrack(() => props.host?.watch) && {
        watch: (request, onChange) => props.host!.watch!(request, onChange),
      }),
      ...(untrack(() => props.host?.watch && props.host?.watchRead) && {
        watchRead: (request, onChange) => props.host!.watchRead!(request, onChange),
      }),
      defaultDataset: () => props.host?.defaultDataset() ?? null,
      models: (dataset) => props.host?.models(dataset) ?? [],
      warn: () => undefined,
      // Spread like `watch`, so an expander asking whether it can trace gets the honest answer
      // rather than a stub that swallows everything.
      ...(untrack(() => props.host?.trace) && { trace: (event, detail) => props.host!.trace!(event, detail) }),
    },
    onEvent: (event) => {
      switch (event.type) {
        case 'seedSummary':
          props.onSeedSummary?.({ ...event.summary, source: event.source });
          break;
        case 'nodeClick': {
          // The behaviour only knows an address; the template wants the node, so it is resolved
          // here where the store is in reach.
          const node = engine.store.node(event.node.id);
          if (!node) break;
          const at = parseAddress(node.id);
          props.onNodeClick?.({
            ...node,
            // `recordType` beside `recordId`, as every other payload here carries them — a template
            // that wants to *do* something with the record needs its class: `$query` cannot ask what
            // type an id is, and neither can `recordTypes.displays`. Double-click and the node
            // actions both carried it already; this was the one that made a caller reach for the
            // double-click handler to answer a single click's question.
            ...(isRecordAddress(at) && { recordId: at.id, recordType: at.type }),
            fields: readableFields(node),
          });
          break;
        }
        case 'nodeDoubleClick': {
          const node = engine.store.node(event.node.id);
          if (!node) break;
          // The record, resolved out of the address, as `nodeClick` does. Opening a node means
          // opening the thing it stands for, and a template has no operator that could take a
          // `we-graph://` address apart to find it.
          const opened = parseAddress(node.id);
          props.onNodeDoubleClick?.({
            ...node,
            ...(isRecordAddress(opened) && { recordId: opened.id, recordType: opened.type }),
          });
          break;
        }
        case 'edgeClick': {
          // The behaviour only knows an id — picking is geometric now, so it never held the edge.
          const edge = engine.store.edge(event.edge.id);
          if (!edge) break;
          // A reified edge is a view of a record, and a consumer that wants to open it needs the
          // record rather than the address. Absent on an ordinary edge, which stands for a declared
          // relation and has no record of its own.
          const behind = edge.reifiedAs ? parseAddress(edge.reifiedAs) : null;
          props.onEdgeClick?.({
            ...edge,
            ...(isRecordAddress(behind) && { recordId: behind.id, recordType: behind.type }),
          });
          break;
        }
        case 'edgeCreate': {
          // Both ends resolved from the store, as `nodeClick` does: the behaviour only ever held
          // addresses, and a template answering this needs each end's type to write the record.
          const source = engine.store.node(event.source.id);
          const target = engine.store.node(event.target.id);
          if (!source || !target) break;
          // Only entity nodes stand for records. A property, a literal or a synthetic cluster has
          // no id to write a connection against, and offering to connect one would raise a dialog
          // whose save could not succeed.
          const from = parseAddress(source.id);
          const to = parseAddress(target.id);
          if (from?.kind !== 'entity' || to?.kind !== 'entity') break;
          props.onEdgeCreate?.({
            source,
            target,
            sourceId: from.id ?? '',
            sourceType: from.type ?? source.type,
            sourceLabel: source.label ?? source.type,
            targetId: to.id ?? '',
            targetType: to.type ?? target.type,
            targetLabel: target.label ?? target.type,
          });
          break;
        }
        case 'edgeDrop': {
          // The same parsing as `edgeCreate`, for its one end: only an entity node stands for a record.
          const source = engine.store.node(event.source.id);
          const from = source ? parseAddress(source.id) : null;
          if (!source || from?.kind !== 'entity') break;
          props.onEdgeDrop?.({
            x: event.at.x,
            y: event.at.y,
            sourceId: from.id ?? '',
            sourceType: from.type ?? source.type,
            sourceLabel: source.label ?? source.type,
          });
          break;
        }
        case 'canvasDoubleClick':
          props.onCanvasDoubleClick?.({ x: event.at.x, y: event.at.y });
          break;
        case 'canvasClick':
          props.onCanvasClick?.({ x: event.at.x, y: event.at.y });
          break;
        case 'selectionChange':
          // Not while `focus` is selecting: the interface asked for this selection, and hearing it
          // back is an echo — a harmful one when a line is chosen, since clearing the node selection
          // reports an empty list and an interface reads that as "close the panel".
          if (applyingFocus) break;
          props.onSelectionChange?.(event.ids);
          break;
        case 'nodeDragEnd': {
          /*
            A drag that ended in somebody else's drop zone is not a move.

            The cards have already been put back where they started (see `endCarry`), so reporting
            this would write the position they were dropped *over* — which is inside a panel, and
            would be the one place on the canvas nobody can see.
          */
          if (carriedAway) {
            carriedAway = false;
            break;
          }
          const at = parseAddress(event.node.id);
          /** One card that moved with the drag, as a record, or nothing when it does not stand for one. */
          const asRecord = (id: string, x: number, y: number) => {
            const address = parseAddress(id);
            if (!isRecordAddress(address) || !address.id) return [];
            return [{ recordId: address.id, recordType: address.type ?? '', x, y }];
          };
          /*
            Everything the gesture moved besides the card under the pointer, in one list.

            Two sources, and they compose rather than competing. The rest of the **selection** moved
            because somebody dragged several cards at once; a fold's **contents** moved because the
            card they are hidden under did. A folded card inside a multi-card drag is both at once,
            which is why the fold is asked about every node that travelled and not only the grabbed
            one — miss that and carrying a selection containing a fold scatters its contents the next
            time anyone opens it.

            Reported rather than written, like every other gesture here: where a position lives is
            the interface's business.
          */
          const carried = [
            ...(event.moved ?? []).flatMap((row) => asRecord(row.id, row.position.x, row.position.y)),
            ...[event.node.id, ...(event.moved ?? []).map((row) => row.id)].flatMap((id) =>
              engine.foldedUnder(id).flatMap((row) => asRecord(row.id, row.x, row.y)),
            ),
          ];
          /*
            Every card the gesture moved, each once — the one under the pointer first and at its own
            position, since a fold's contents can be in the selection too — for a consumer writing
            them all in one go. An opened card's own position is the opening's, so it is left out.
          */
          const grabbed =
            isRecordAddress(at) && at.id && !engine.expansion.heldOnlyByOpening(event.node.id)
              ? [{ recordId: at.id, recordType: at.type ?? '', x: event.position.x, y: event.position.y }]
              : [];
          const seen = new Set<string>();
          const cards = [...grabbed, ...carried].filter(
            (card) => !seen.has(card.recordId) && !!seen.add(card.recordId),
          );
          props.onNodeDragEnd?.({
            id: event.node.id,
            x: event.position.x,
            y: event.position.y,
            ...(isRecordAddress(at) && { recordId: at.id, recordType: at.type }),
            ...(engine.expansion.heldOnlyByOpening(event.node.id) && { opened: true }),
            ...(carried.length ? { carried } : {}),
            cards,
          });
          break;
        }
        case 'nodeArrange': {
          /*
            Resolved to records here, exactly as `nodeDragEnd` is: a node address is the engine's
            business and a store writes against record ids. A card that does not stand for a record has
            nothing to arrange — a property node, a cluster — so the gesture is dropped rather than
            reported with an empty id, which a store would then write against nothing.
          */
          const at = parseAddress(event.node.id);
          if (at?.kind !== 'entity' || !at.id) break;
          const target = event.target ? parseAddress(event.target.id) : undefined;
          // A target that is not a record is the same case one step along: "under that" means nothing
          // if "that" cannot be named. Treated as a loose drop, which is the safe reading.
          const named = target?.kind === 'entity' && target.id ? target : undefined;
          // The order as records, for the same reason; a card in it that is not a record has no rank to write.
          const order = event.order?.flatMap((id) => {
            const card = parseAddress(id);
            return card?.kind === 'entity' && card.id ? [card.id] : [];
          });
          /*
            The event's node is the gesture's stub — an id and nothing else — so the seed's marks are
            read off the stored node, resolved exactly as `nodeClick` resolves it above.
          */
          const node = engine.store.node(event.node.id);
          /*
            The edge the card hangs by, before the drop — read off the hierarchy the layout reported,
            which is the data's rather than the preview's. A drop moves *that* link: a model field for
            an edge a relation drew, a connection for one somebody drew. Without it a consumer would
            have to work out again which of a card's links made it a child, by rules of its own.
          */
          const hungBy = engine.behaviourContext().hierarchy()?.parentEdges.get(event.node.id);
          const edge = hungBy ? engine.store.edge(hungBy) : undefined;
          props.onNodeArrange?.({
            id: event.node.id,
            into: named || event.into === 'loose' ? event.into : 'loose',
            recordId: at.id,
            recordType: at.type ?? '',
            ...(node?.data?.pending === true ? { pending: true } : {}),
            ...(node?.data?.changed === true ? { changed: true } : {}),
            ...(edge
              ? { edge: { id: edge.id, type: edge.type ?? '', ...(edge.data ? { data: edge.data } : {}) } }
              : {}),
            ...(named ? { targetId: named.id, targetType: named.type ?? '' } : {}),
            ...(event.before === undefined ? {} : { before: event.before }),
            ...(order ? { order } : {}),
            x: event.at.x,
            y: event.at.y,
          });
          break;
        }
        default:
          break;
      }
    },
  });

  /** A focus held in the middle while the graph settles around it — see `focusCentre`. */
  const follow = createFocusFollow({
    // From where the card is drawn this frame, so a layout moving it moves the camera with it — see `focusFollow`.
    offset: (id) => {
      const at = engine.getPositions().get(id);
      const clear = engine.viewport.visibleRect();
      if (!at || !clear.width || !clear.height) return undefined;
      const screen = engine.viewport.toScreen({ x: at.x, y: at.y });
      return { dx: clear.x + clear.width / 2 - screen.x, dy: clear.y + clear.height / 2 - screen.y };
    },
    pan: (dx, dy) => engine.behaviourContext().pan(dx, dy),
    // The fold's and the layout's question: somebody who asked for less movement gets the jump.
    reduced: () => foldTravel() === 0,
  });
  // eslint-disable-next-line solid/reactivity -- the engine calls this on each change; props are read then
  engine.subscribe((reason) => {
    batch(() => {
      if (reason === 'viewport') {
        setViewportVersion((n) => n + 1);
        /*
          Reported from the notification rather than from an effect on the version signal, and the
          difference matters: an effect would also fire for the *first* measurement, before there is a
          camera worth describing, and a region of nothing at the origin is worse than no answer.
          `visibleWorldRect` is empty until the surface has a size, and the guard below says so.
        */
        const region = engine.viewport.visibleWorldRect();
        if (region.width > 0 && region.height > 0) props.onViewport?.(region);
      } else if (reason === 'status') setStatusVersion((n) => n + 1);
      else if (reason === 'connection') setConnectionVersion((n) => n + 1);
      // Its own signal, not the general one: a sweep fires on every pointer move and moves one
      // rectangle, where `version` re-derives every node and every edge.
      else if (reason === 'marquee') setMarqueeVersion((n) => n + 1);
      else setVersion((n) => n + 1);
    });
    if (reason === 'positions' || reason === 'graph') follow.moved();
  });

  /*
    The kinds of node on the graph, reported when they change — what a key beside the graph lists. Only
    on a change to what the graph holds, and only when the set differs, so a map that grows by three
    more of the same kinds says nothing.
  */
  let typesShown = '';
  // eslint-disable-next-line solid/reactivity -- the engine calls this on each change; props are read then
  engine.subscribe((reason) => {
    if (reason !== 'graph' || !props.onTypesChange) return;
    const types = [...new Set([...engine.store.nodes()].map((node) => node.type))].sort();
    const key = types.join('\n');
    if (key === typesShown) return;
    typesShown = key;
    props.onTypesChange({ types });
  });

  /*
    The graph as an outline, reported when its rows change — on a change to what the graph holds, or
    to the spine or order it is read by. Only while somebody listens.
  */
  let outlineShown = '';
  const reportOutline = () => {
    if (!props.onOutline) return;
    const rows = outlineOf([...engine.store.nodes()], [...engine.store.edges()], props.outline).map((row) => {
      const at = parseAddress(row.id);
      return { ...row, ...(isRecordAddress(at) && { recordId: at.id, recordType: at.type }) };
    });
    const key = JSON.stringify(rows);
    if (key === outlineShown) return;
    outlineShown = key;
    props.onOutline({ rows });
  };
  // eslint-disable-next-line solid/reactivity -- the engine calls this on each change; props are read then
  engine.subscribe((reason) => {
    if (reason === 'graph') reportOutline();
  });
  createEffect(on(() => JSON.stringify(props.outline ?? null), reportOutline, { defer: true }));

  /**
   * The marks a host wants drawn, split into the two questions the render asks separately.
   *
   * `decorationIds` is what `<For>` iterates, so a row is keyed by id rather than by the object the
   * host happened to build this tick. `decorationsById` is how that row then reads its own position,
   * which is the part that changes. Splitting them is what lets a moving mark be a transform on an
   * element that stays put — see the note at the `<For>` itself.
   */
  const decorations = createMemo(() => props.host?.decorations?.() ?? []);
  const decorationIds = createMemo(() => decorations().map((mark) => mark.id));
  const decorationsById = createMemo(() => new Map(decorations().map((mark) => [mark.id, mark])));

  /**
   * Follow somebody else's view: frame the region they are looking at, once per change.
   *
   * `framed` is what keeps this from fighting the reader. Without it the effect re-runs on every
   * camera notification — `engine.frame` itself notifies — and the camera would be pinned to the
   * region for as long as it was set, so a follower could not pan at all and the graph would fight
   * every gesture. Compared by value rather than by identity, since a host recomputing an equal
   * region on an unrelated update is ordinary and must not re-frame.
   */
  let framed: string | undefined;
  createEffect(() => {
    const region = props.region;
    if (!region) {
      // Following nobody leaves the camera exactly where it is. Cleared so that following the same
      // person again re-frames rather than being taken for a region already applied.
      framed = undefined;
      return;
    }
    const key = `${region.x},${region.y},${region.width},${region.height}`;
    if (key === framed) return;
    framed = key;
    untrack(() => engine.frame(region));
  });

  /**
   * The edge whose route is open for editing.
   *
   * Declared **after** the engine, like every other memo that reads it. `createMemo` runs its body
   * eagerly, so one written up beside the signals it looks like — `hovered`, `hoveredEdge` — reaches
   * a `const` that is not initialised yet and takes the whole app down with a `ReferenceError`
   * before anything renders. The signals can sit there because they read nothing.
   *
   * On the general version rather than a channel of its own: `selection` is one of the reasons that
   * falls through to it, and a fourth signal would be a fourth thing to keep in step for a value
   * that changes on a click.
   */
  const selectedEdge = createMemo(() => {
    version();
    return engine.getSelectedEdge();
  });

  /*
    Rebuilt when the behaviour specs change by value, and never otherwise.

    A behaviour is stateful — `drag-node` holds the card being dragged, `select` the press it is
    waiting to see released — so building a fresh set drops whatever gesture is under way. And a
    re-read of `props.behaviours` is not evidence that anything changed: the schema renderer hands a
    component all its props through one memo, so *any* prop moving re-runs every read of every other.
    On the workshop's canvas that meant a card let go of mid-drag whenever the pending suggestions
    or the lens rules re-resolved — frozen wherever it was, with no `onNodeDragEnd` to save it.

    The key is a string, so its memo stops propagation when nothing changed; the build reads the
    specs untracked, since the key has already said everything about them worth reacting to. An
    armed `connect-nodes` still rebuilds when its `armed` flips, which is the change that matters.
  */
  const behaviourKey = createMemo(() => JSON.stringify(props.behaviours ?? DEFAULT_BEHAVIOURS));
  const behaviours = createMemo<Behaviour[]>(() => {
    behaviourKey();
    const specs = untrack(() => props.behaviours ?? DEFAULT_BEHAVIOURS);
    return specs.flatMap((spec) => {
      const id = typeof spec === 'string' ? spec : spec.type;
      const options = typeof spec === 'string' ? undefined : spec.options;
      const behaviour = registry.behaviour(id, options);
      return behaviour ? [behaviour] : [];
    });
  });

  /**
   * The spec the engine should be holding, rebuilt from props on demand.
   *
   * `nodeStyle` is in here even though the engine never paints: it sizes the *hit area* from the same
   * rules that size the circle, so a 40px node is grabbable across its whole face and a 6px one does
   * not swallow its neighbours. Leaving it out silently reverts picking to a fixed radius.
   */
  const currentSpec = () => ({
    seeds: props.seeds,
    expansion: props.expansion,
    layout: props.layout,
    nodeStyle: props.nodeStyle,
    edgeStyle: props.edgeStyle,
    live: props.live,
    fitMargin: props.fitMargin,
  });

  /**
   * A seed spec split into the part that decides which graph this is and the part that only reads it
   * again — see `refreshOptions` on `SeedSource`.
   *
   * `seeds` is one bag holding both, and tracked whole it restarted the graph for a change that left it
   * the same graph. Only the seed knows which of its own options are which, so it says.
   *
   * A spec naming a source nothing has registered, or a literal one, has nothing to refresh and lands
   * entirely in the structural key, which is the behaviour every seed had before this.
   */
  const splitSeed = (spec: unknown): [structural: unknown, refresh: unknown, derive: unknown] => {
    const source = (spec as { source?: unknown } | null)?.source;
    const options = (spec as { options?: Record<string, unknown> } | null)?.options;
    const seed = typeof source === 'string' ? registry.seed(source) : undefined;
    const refreshing = seed?.refreshOptions ?? [];
    const deriving = seed?.deriveOptions ?? [];
    if ((!refreshing.length && !deriving.length) || !options) return [spec, null, null];

    const structural: Record<string, unknown> = {};
    const refresh: Record<string, unknown> = {};
    const derive: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(options)) {
      if (deriving.includes(key)) derive[key] = value;
      else if (refreshing.includes(key)) refresh[key] = value;
      else structural[key] = value;
    }
    return [{ ...(spec as object), options: structural }, refresh, derive];
  };

  /** The three parts of every seed, as comparable strings. */
  const seedKeys = () => {
    const specs = Array.isArray(props.seeds) ? props.seeds : props.seeds ? [props.seeds] : [];
    const split = specs.map(splitSeed);
    return {
      structural: JSON.stringify([split.map(([s]) => s), props.expansion ?? null]),
      refresh: JSON.stringify(split.map(([, r]) => r)),
      derive: JSON.stringify(split.map(([, , d]) => d)),
    };
  };

  // Reload when what the graph *is* changes — where it starts and how far it opens. Deliberately
  // narrow: recolouring a map must never re-run its queries, and depending on the whole prop bag
  // would do exactly that. `props.layout` is read untracked so a layout swap does not land here.
  createEffect((previous: string | undefined) => {
    /*
      Compared by value, not by identity.

      A host that rebuilds its spec object — because some unrelated control changed — hands over a new
      `seeds` every time, and reading it here re-runs whatever computed it. Tracking that alone meant
      switching the edge shape in a picker restarted the graph and threw away every node position,
      which looks like a layout bug and is really this effect firing on churn. The layout and style
      effects below already compare; this one is the reason to.
    */
    const next = seedKeys().structural;
    if (previous === next) return next;
    untrack(() => {
      engine.setSpec(currentSpec());
      void engine.start();
    });
    return next;
  });

  /*
    The same graph, read again: a marker changing, or more being read about the same cards — see
    `refreshOptions`. Sent down `refresh`, which re-reads and merges rather than clearing — so the
    graph stays on screen, keeps its positions and its arrangement, and `reloading` is never raised.

    That last part is what this is for. `start` raises it, and `reloading` is what drops every layer
    to 40% and puts a spinner over the middle of the canvas. On the workshop's canvas the suggestion
    markers come straight from the transcriber, so with auto-extract on a call the whole screen faded
    under a "Loading graph…" every couple of minutes for two cards changing opacity; and ordering a
    tree by a reaction dimmed and redrew everything for a re-sort.

    `setSpec` first, or `refresh` would re-read the seeds against the options they had last time.

    The first run only records the value: the structural effect above has already loaded, and firing
    here on mount would run every seed query a second time — the reason the revision effect below
    does the same.
  */
  createEffect((previous: string | undefined) => {
    const next = seedKeys().refresh;
    if (previous === undefined || previous === next) return next;
    untrack(() => {
      engine.setSpec(currentSpec());
      void engine.refresh();
    });
    return next;
  });

  /*
    The same rows finished differently: an option the seed applies to what it already fetched — see
    `SeedSource.deriveOptions`. Nothing is read, so a slider re-weighing whose reactions count can move
    the cards on every step of the drag rather than a round trip behind it.

    The first run only records the value, for the reason the refresh effect's does.
  */
  createEffect((previous: string | undefined) => {
    const next = seedKeys().derive;
    if (previous === undefined || previous === next) return next;
    untrack(() => {
      engine.setSpec(currentSpec());
      void engine.rederive();
    });
    return next;
  });

  /*
    A revision bump re-reads the data and merges it in.

    Separate from the seeds effect above because the two mean different things: that one fires when
    the graph *becomes a different graph* and resets, while this one fires when the same graph has
    newer data behind it. Sharing a path would make creating a record throw away the arrangement the
    user was working in, which is exactly the failure that made a canvas impossible to build on.

    The first run only records the value — the seeds effect has already loaded, and refreshing on
    mount would run every seed query twice.
  */
  createEffect((previous: string | undefined) => {
    const next = String(props.revision ?? '');
    if (previous !== undefined && previous !== next) void engine.refresh();
    return next;
  });

  // Following the data is not part of what the graph *is*, so toggling it neither reloads nor
  // re-lays-out — it only starts or stops the listening.
  createEffect(() => engine.setLive(props.live !== false));
  /*
    What the host has floating over the canvas, so "in view" means what a reader can see.

    An effect rather than a construction argument because panels move: dragging one across the
    canvas changes which part of it is clear, and a card parked afterwards should land in the part
    that is clear *now*.
  */
  createEffect(() => engine.viewport.setObscured(props.host?.obscured?.()));

  /**
   * What `focus` names, if the graph holds it yet: the element standing for that record, and the
   * world point to bring into view.
   *
   * A node first, then a line. A record is drawn as one or the other on any given graph, never both —
   * a reified class collapses into an edge precisely so it does not also appear as a dot — so the
   * order only matters if that ever stopped being true, and a card is the less surprising answer.
   *
   * A line's point is the midpoint of its ends. For a route bent round a card that is not on the
   * line itself, but it is between the two things the line joins, which is what bringing a
   * connection into view is for.
   */
  function focusTarget(
    recordId: string,
  ): { kind: 'node' | 'edge'; id: string; at: Point } | { kind: 'folded'; id: string; owner: string } | null {
    const positions = engine.getPositions();
    /*
      A record by its id, or any node by its own id. Failing both, a group by its key — a rule on a
      map of a policy, whose address has its words in it, encoded, which a template cannot build.
      Tried last, so a record whose id happens to equal some group's key is still the record.
    */
    const named = (id: string) => {
      const address = parseAddress(id);
      return id === recordId || (address?.kind === 'entity' && address.id === recordId);
    };
    const keyed = (id: string) => {
      const address = parseAddress(id);
      return address?.kind === 'cluster' && address.id === recordId;
    };
    const nodes = [...engine.store.nodes()];
    const matched = nodes.filter((node) => named(node.id));
    for (const node of matched.length ? matched : nodes.filter((node) => keyed(node.id))) {
      /*
        Asked before the position, not after it — which is the difference between this working and
        working except when it matters. A card is *held by a fold* from the moment the fold is made,
        and it keeps a position for the two-tenths of a second it spends travelling into one: read
        the position first and a focus arriving during that window selects a card on its way out of
        sight, and then never looks again, because a focus is applied once per value.

        Held is also a different answer from "not on this canvas", and wants the opposite response.
        Something beside the graph has asked for this card — an inspector opening one end of a
        connection, a link somebody sent — so clearing the selection would leave a panel describing
        a card nobody can see. The fold is opened instead, exactly as clicking a search result opens
        the sections above it in an outline.
      */
      const owner = engine.foldHiding(node.id);
      if (owner) return { kind: 'folded', id: node.id, owner };
      const at = positions.get(node.id);
      if (at) return { kind: 'node', id: node.id, at: { x: at.x, y: at.y } };
    }
    const geometry = engine.getEdgeGeometry();
    for (const edge of engine.store.edges()) {
      if (!edge.reifiedAs) continue;
      const behind = parseAddress(edge.reifiedAs);
      if (behind?.kind !== 'entity' || behind.id !== recordId) continue;
      const route = geometry.get(edge.id);
      if (route) {
        return {
          kind: 'edge',
          id: edge.id,
          at: { x: (route.from.x + route.to.x) / 2, y: (route.from.y + route.to.y) / 2 },
        };
      }
    }
    return null;
  }

  /** How far inside the clear part of the canvas a point must be to count as already in view. */
  const REVEAL_MARGIN = 48;

  /**
   * Centre a world point in the part of the canvas nobody is covering — unless it is already there.
   *
   * The margin is what "already there" means. A card whose centre is two pixels inside the edge is
   * technically on screen and practically not: most of it is cut off. Nothing moves for anything
   * comfortably inside, which is what makes binding `focus` to a click's own selection a no-op.
   *
   * No surface yet, no move. Before the canvas has been measured the clear rectangle is empty, every
   * point is outside it, and centring against a zero-sized box would throw the camera somewhere
   * arbitrary for the fit that follows to correct.
   */
  function revealPoint(world: Point, centre = false): void {
    const clear = engine.viewport.visibleRect();
    if (!clear.width || !clear.height) return;
    const screen = engine.viewport.toScreen(world);
    if (comfortablyInside(world) && !centre) return;
    const dx = clear.x + clear.width / 2 - screen.x;
    const dy = clear.y + clear.height / 2 - screen.y;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    engine.behaviourContext().pan(dx, dy);
  }

  /** Whether a point is on screen with room around it: what `revealPoint` leaves alone. */
  function comfortablyInside(world: Point): boolean {
    const clear = engine.viewport.visibleRect();
    if (!clear.width || !clear.height) return false;
    const screen = engine.viewport.toScreen(world);
    return (
      screen.x >= clear.x + REVEAL_MARGIN &&
      screen.x <= clear.x + clear.width - REVEAL_MARGIN &&
      screen.y >= clear.y + REVEAL_MARGIN &&
      screen.y <= clear.y + clear.height - REVEAL_MARGIN
    );
  }

  /**
   * The focus, if it is in view now: what a resize has to keep in view, and whether centred.
   *
   * A focus is revealed once, against the size the graph had then. Selecting a card often narrows the
   * graph a moment later (an inspector opens beside it), and a card that was comfortably inside the
   * old width can be outside the new one. Only a focus that *was* in view is brought back, so one the
   * person has panned away from stays where they put it. A centred card is followed already (see
   * `follow`); a centred line is not, so it is centred again here.
   */
  function focusInView(): { at: Point; centre: boolean } | undefined {
    if (!applied) return undefined;
    const target = focusTarget(applied);
    if (!target || target.kind === 'folded') return undefined;
    const centre = !!props.focusCentre;
    if (centre && target.kind === 'node') return undefined;
    return comfortablyInside(target.at) ? { at: target.at, centre } : undefined;
  }

  /**
   * The fold set, translated from records to nodes and handed to the engine.
   *
   * Re-run when the graph moves as well as when the prop does, which is what makes a fold *patient*:
   * a canvas still loading, or one whose folded card arrives a second later from a live query, has no
   * node to fold yet, and the fold is applied the moment there is one. The engine ignores a set it is
   * already holding, so re-running on every redraw costs a comparison.
   *
   * Nothing is animated on the first application. A fold that arrives in a link is how the canvas
   * *opens*, and cards travelling into a fold as the page appears would read as the canvas doing
   * something to itself; a fold somebody presses is a movement they asked for and should see.
   *
   * **Before the focus effect below**, and that is an ordering rather than a coincidence: what the
   * graph *shows* has to be settled before what is selected within it. The other way round, a focus
   * arriving on the same frame as a fold selects a card that is about to be hidden — and a focus is
   * applied once per value, so it never looks again.
   */
  let foldApplied = false;
  createEffect(() => {
    version();
    const wanted = new Set(props.folded ?? []);
    const nodeIds = untrack(() => {
      if (!wanted.size) return [];
      const ids: string[] = [];
      for (const node of engine.store.nodes()) {
        const address = parseAddress(node.id);
        if (address?.kind === 'entity' && address.id && wanted.has(address.id)) ids.push(node.id);
      }
      return ids;
    });
    untrack(() => engine.setFolded(nodeIds, foldApplied ? foldTravel() : 0));
    foldApplied = true;
  });

  /**
   * Apply `focus` — once per value, and as soon as the graph holds what it names.
   *
   * Reads `version()` so it runs again as the graph fills in: a line written a moment ago is not
   * drawn until the canvas re-reads, and a link opened cold names a card the first load has not
   * reached. Each run that finds nothing waits for the next.
   *
   * `applied` is what stops it applying again once it has. Without it every redraw — and a live graph
   * redraws whenever the data changes — would re-centre on the focused card, so somebody panning away
   * from it would be dragged back by the next write anyone made. Set *before* selecting, because
   * selecting bumps `version` and the run that causes would otherwise see an unapplied value.
   *
   * Cleared when `focus` empties, so the same record named again — a background click, then the same
   * card chosen from the panel — is applied again rather than taken for the one already done.
   */
  let applied: string | undefined;
  /**
   * The focus value the selection was last cleared for, while what it names is not on the graph.
   *
   * Clearing once rather than on every run: a card somebody then selects by hand while the named
   * record is still missing must stay selected, not be swept away by the next redraw.
   */
  let clearedFor: string | undefined;
  /** The fold last asked to open for this focus, so an interface that ignores it is asked once. */
  let revealedFor: string | undefined;
  /** The focus value the camera last heard about, so a new one lets go of the card it was following. */
  let focusHeard: string | undefined;
  createEffect(() => {
    version();
    const recordId = props.focus;
    /*
      A new focus lets go of the old card at once, braking rather than stopping — see `release`.
      Waiting for the new card to be there kept the camera on the old one meanwhile, and a card whose
      kind was closing went up into its parent, taking the camera up with it.
    */
    if (recordId !== focusHeard) {
      focusHeard = recordId;
      untrack(() => follow.release());
    }
    if (!recordId) {
      applied = undefined;
      clearedFor = undefined;
      revealedFor = undefined;
      return;
    }
    if (recordId === applied) return;
    const target = untrack(() => focusTarget(recordId));

    /*
      Held by a fold: open the fold and let this run again.

      Reported rather than unfolded here, because the fold set is the interface's — the graph does
      not write it, the same way it does not write a position. One fold per pass, and the pass
      repeats as the graph changes, so a card several folds deep is uncovered a level at a time;
      each step removes an id from the set, so it terminates. Nothing to do where the interface has
      no fold control, in which case this is a record that simply cannot be shown.
    */
    if (target?.kind === 'folded') {
      /*
        Asked once per fold, not once per redraw.

        The interface is free to ignore this — a fold set that does not change leaves the card
        exactly as hidden as it was — and a live graph redraws whenever anybody writes anything, so
        without the guard an ignored request would be re-sent for as long as the focus stood. Keyed
        on the pair, so a card several folds deep still asks about the next one down once the first
        has opened.
      */
      const key = `${recordId}\u0000${target.owner}`;
      if (props.onNodeFold && revealedFor !== key) {
        revealedFor = key;
        const at = parseAddress(target.owner);
        props.onNodeFold({
          id: target.owner,
          folded: false,
          count: engine.foldedCount(target.owner),
          ...(isRecordAddress(at) && { recordId: at.id, recordType: at.type }),
        });
      }
      return;
    }

    applyingFocus = true;
    try {
      if (!target) {
        /*
          Named, and not here — so whatever *is* selected is not what the interface is showing.

          The case is ordinary: an inspector listing a card's connections opens a record that lives on
          another canvas. Left alone, the canvas goes on ringing the card somebody came from while the
          panel beside it describes a different one, and the two read as one statement that is false.
          Nothing selected is the true answer.

          It may also just be early — a line written a moment ago — in which case the selection is
          made as soon as the record arrives, and the gap between is a frame of nothing selected.
        */
        if (clearedFor !== recordId) {
          clearedFor = recordId;
          if (engine.getSelection().length || engine.getSelectedEdge()) engine.select([]);
        }
        return;
      }
      applied = recordId;
      if (target.kind === 'node') {
        /*
          Already selected is enough — it does not have to be the *only* thing selected.

          This used to demand a selection of exactly one, which quietly made multi-select impossible
          on any canvas that binds `focus`. Shift-clicking a second card toggles it in, the click
          writes the record into the address, the address comes back here, and a selection of two
          was replaced by a selection of one — correct for a single frame, then collapsed by the
          interface's own inspector wiring. The workshop does exactly that and the canvas view does
          not, which is why the gesture worked in one and not the other.

          Every case this effect exists for still holds: an inspector opening a record that is *not*
          selected still replaces the selection with it.
        */
        if (!engine.getSelection().includes(target.id)) engine.select([target.id]);
      } else {
        // `selectEdge` returns early for the line already open, so no guard is needed here.
        engine.selectEdge(target.id);
      }
    } finally {
      applyingFocus = false;
    }
    untrack(() => {
      if (props.focusCentre && target.kind === 'node') follow.start(target.id);
      else revealPoint(target.at, !!props.focusCentre);
    });
  });

  /**
   * The graph's own chrome, kept out from under whatever the host has floating over the canvas.
   *
   * The status strip sits at the bottom-left of the graph's box, which on the workshop's canvas is
   * behind the transcript panel: a warning nobody could read, about a canvas that was working. Same
   * inset the layout uses, for the same reason — the box and the visible part of it are different
   * rectangles once a host floats panels over one.
   *
   * Offsets rather than a shrunken container, so the canvas keeps every pixel it had. Only the
   * chrome moves; nothing about what is drawn or where it can be dragged changes.
   */
  const clear = createMemo(() => {
    const inset = props.host?.obscured?.();
    return {
      left: inset?.left ?? 0,
      right: inset?.right ?? 0,
      top: inset?.top ?? 0,
      bottom: inset?.bottom ?? 0,
    };
  });
  /** A space token plus however many pixels are covered on that edge. */
  const past = (edge: 'left' | 'right' | 'top' | 'bottom') => `calc(var(--we-space-300) + ${clear()[edge]}px)`;

  // An expansion asked for from outside a gesture. Compared by value for the same reason `seeds` is:
  // a host that rebuilds its prop object would otherwise re-expand on every unrelated change.
  createEffect((previous: string | undefined) => {
    const request = props.expandRequest;
    const next = JSON.stringify(request ?? null);
    if (previous !== undefined && previous !== next && request?.id) {
      void engine.expand(request.id, request.direction, request.expanders);
    }
    return next;
  });

  /*
    A layout swap rearranges what is already loaded rather than reloading it — the whole point of
    offering several layouts is to see the same graph differently.

    It travels rather than cutting, because the value of seeing the same graph two ways is in
    recognising a card across the change, and an instant swap is a new picture the reader has to find
    their card in again.

    **The camera moves only when the layout does.** Re-tuning a layout — a different sort key, a
    different spine — is the same arrangement answering a different question, and refitting on one
    lurches the view every time a vote lands and re-orders a row. A different layout genuinely needs
    the camera to go and find the graph, which may now occupy a quite different region.

    The one exception is the host's to name: `reframeOn` changing with the arrangement brings the graph
    back into view without zooming in — see its doc. Read in the same effect so the camera travels with
    the cards that are moving, rather than a frame later after they have landed off screen.
  */
  createEffect((previous: string | undefined) => {
    const layout = props.layout ?? {};
    const reframe = props.reframeOn ?? null;
    const next = JSON.stringify({ layout, reframe });
    if (previous !== undefined && previous !== next) {
      const was = JSON.parse(previous) as { layout: { type?: string }; reframe: unknown };
      engine.setSpec(currentSpec());
      const fit = props.layout?.type !== was.layout?.type ? true : reframe !== was.reframe ? 'contain' : false;
      engine.relayout({ fit, travel: layoutTravel() });
    }
    return next;
  });

  /*
    Restyling re-sizes hit areas but must never re-run a query or move a node, so it updates the spec and
    reindexes rather than restarting or re-laying out.

    **Declared after the layout effect above, and that is load-bearing.** A mode that rearranges the
    cards and restyles them together fires both in one flush, and the travel blends the card boxes and
    the line anchors from the styling it is leaving — which `refreshHitAreas` lets go of, since its
    meaning is "the styling changed and nothing is moving". Run first, it would discard what the travel
    was about to blend from. See `GraphEngine.refreshHitAreas`.
  */
  createEffect((previous: string | undefined) => {
    const next = JSON.stringify([props.nodeStyle ?? [], props.edgeStyle ?? []]);
    if (previous !== undefined && previous !== next) {
      engine.setSpec(currentSpec());
      engine.refreshHitAreas();
    }
    return next;
  });

  onMount(() => {
    if (!surface) return;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box) return;
      const kept = focusInView();
      engine.resize(box.width, box.height);
      if (kept) revealPoint(kept.at, kept.centre);
      setViewportVersion((n) => n + 1);
    });
    observer.observe(surface);
    onCleanup(() => observer.disconnect());
  });

  /*
    How long a rearrangement the engine decides on by itself should take — a card released back to a
    layout that computes once, which has to be drawn into place rather than left where the hand let go.
    Stated here because only the renderer can ask the browser whether the reader wants less movement.
  */
  engine.setSelfTravel(layoutTravel());

  onCleanup(() => engine.dispose());

  // ─── Reactive projections ────────────────────────────────────────────────────

  /**
   * Areas of the arrangement the layout named — the `forest`'s zone of unconnected cards, and whatever
   * a later layout wants to caption.
   *
   * Drawn rather than left implicit because a region of cards with nothing said about it reads as a
   * tree whose lines failed to render, which is a much worse thing to conclude than the truth. And
   * drawn from the layout's own answer rather than derived here: only the layout knows which of its
   * cards are in which part of its arrangement.
   */
  const regions = createMemo(() => {
    version();
    return [...engine.getLayoutRegions()];
  });

  /**
   * The world the camera shows, grown by `margin` of its own size on every side — or `null` before
   * the surface has been measured.
   *
   * The whole viewport rather than `visibleWorldRect`, which leaves out what an overlay covers: a card
   * under a panel is still on screen, and culling it would leave a hole the moment the panel moved.
   *
   * `null` is the answer that keeps everything drawn. Before the first measurement there is no view to
   * cull against, and a graph drawn into a surface that never measures — a test's DOM, a hidden tab —
   * draws exactly what it always did.
   */
  function viewBounds(margin: number): Bounds | null {
    const { x, y, zoom: scale, width, height } = engine.viewport.get();
    if (!(width > 0 && height > 0 && scale > 0)) return null;
    const w = width / scale;
    const h = height / scale;
    const minX = -x / scale;
    const minY = -y / scale;
    return {
      minX: minX - w * margin,
      minY: minY - h * margin,
      maxX: minX + w * (1 + margin),
      maxY: minY + h * (1 + margin),
    };
  }

  /**
   * The cards near enough the view to be drawn: what the camera shows plus half a screen each way, so
   * a pan reveals cards that are already there rather than ones mounting under the pointer.
   *
   * Asked of the engine's spatial index, which is what picking uses, so a card is drawn wherever it
   * can be pressed. Kept as the same set while it has not changed — most frames of a pan move no card
   * across the margin, and an unchanged set is what lets everything below skip the frame.
   *
   * `null`, which draws every card, where they are pressable: a card with no DOM is one that Tab and a
   * screen reader cannot find. Its content is still only mounted in view.
   */
  const nodeView = createMemo<ReadonlySet<string> | null>((previous) => {
    viewportVersion();
    version();
    const bounds = props.pressableCards ? null : viewBounds(NODE_CULL_MARGIN);
    if (!bounds) return null;
    const next = new Set(engine.index.within(bounds));
    return previous && sameSet(previous, next) ? previous : next;
  });

  const nodes = createMemo(() => {
    version();
    const placed = engine.getPositions();
    const selected = new Set(engine.getSelection());
    const held = engine.heldCard();
    // Whether letting go of the held card would change anything — see `getArrangePreview`.
    const heldIdle = held ? engine.getArrangePreview()?.change === false : false;
    return [...engine.store.nodes()].flatMap((node) => {
      const at = placed.get(node.id);
      if (!at) return [];
      return [
        {
          node,
          at,
          /*
            Asked of the engine rather than resolved here.

            `nodeVisual` is the one function both the drawing and the picking come from, and a card's box
            and silhouette are mid-change for the length of a rearrangement that restyles them — so the
            blend has to happen where that invariant is kept. See `GraphEngine.visualOf`. It also means
            the renderer is no longer the only thing that knows how to read a style rule.
          */
          visual: engine.visualOf(node),
          selected: selected.has(node.id),
          // In the hand during a rearranging drag — read onto the row like `selected`, so it repaints.
          held: held === node.id,
          heldIdle: held === node.id && heldIdle,
          expanded: engine.expansion.isExpanded(node.id),
          hasMore: engine.expansion.hasMore(node.id),
          /*
            The fold, read onto the row rather than asked for at paint time.

            `folded` and `foldedCount` are what the card wears — a chip saying how much is inside —
            and `foldScale` is where a card in mid-travel has got to. All three go through the row
            store, so a fold repaints the cards it touches and leaves every other card's DOM, and
            whatever a control inside one was doing, alone.
          */
          folded: engine.isFolded(node.id),
          foldedCount: engine.foldedCount(node.id),
          foldedLinks: engine.foldedLinks(node.id),
          foldScale: engine.foldScale(node.id),
        },
      ];
    });
  });

  /*
    One row per node, kept across ticks.

    `nodes()` builds a fresh entry per node every time the engine's version moves — a settle, a
    reload, a drag frame — and `<For>` keys by reference, so every card's DOM was torn down and
    rebuilt on each tick. That cost was invisible until something in a card held state of its own:
    a header control's popup, or the colour picker's, closed by itself a few seconds after opening,
    on the next watch reload.

    So each node gets a row that lives as long as the node does, holding its entry in a store; a
    tick reconciles the store rather than replacing the row. The JSX below reads `entry.x` exactly
    as before and every read is tracked through the proxy, so a changed position or selection still
    repaints only what it touches — and everything else, controls included, stays mounted.

    Reconciled inside the memo rather than in an effect, because the rows have to be current on the
    same pass the list is read, or a frame would draw the new list with the old entries.
  */
  type NodeEntry = ReturnType<typeof nodes>[number];
  const rowsById = new Map<string, { entry: NodeEntry; set: SetStoreFunction<NodeEntry> }>();
  const nodeRows = createMemo(() => {
    const fresh = nodes();
    const seen = new Set<string>();
    /*
      Only the rows that can be seen, or that something else reads, are brought up to date.

      Reconciling is a deep walk of the entry, and on a canvas of thousands it was most of the cost of
      every drag frame — paid for cards with no DOM. A row off screen keeps what it last said and is
      reconciled when it comes back into view. The ones that cannot wait are those read away from the
      cards' own layer: the selection (its chrome and its drag items), the card in the hand, the
      hovered one, a card wearing a fold count, and one in mid-fold.
    */
    const view = nodeView();
    const hover = hovered();
    const rows = fresh.map((entry) => {
      const id = entry.node.id;
      seen.add(id);
      let row = rowsById.get(id);
      if (!row) {
        const [store, set] = createStore(entry);
        row = { entry: store, set };
        rowsById.set(id, row);
      } else if (
        !view ||
        view.has(id) ||
        entry.selected ||
        entry.held ||
        id === hover ||
        entry.foldedCount > 0 ||
        entry.foldScale !== 1 ||
        row.entry.selected ||
        row.entry.foldedCount > 0
      ) {
        row.set(reconcile(entry));
      }
      return row;
    });
    for (const id of rowsById.keys()) if (!seen.has(id)) rowsById.delete(id);
    return rows;
  });

  /**
   * The rows whose chrome is drawn. The same row objects, so a tick that leaves the selection alone
   * leaves the chrome mounted — a picker the bar opened stays open, for the reason the rows exist.
   */
  const selectedRows = createMemo(() => nodeRows().filter((row) => row.entry.selected));

  /**
   * Whether the selection is a *set* rather than a card.
   *
   * The line the whole chrome layer turns on. One card wears its own furniture — eight resize
   * handles, four connect dots and a bar of controls about that record. Twelve cards wearing the
   * same thing is not a busier version of that, it is a different and unusable screen: ninety-six
   * grab targets over the content they exist to reveal, and twelve identical bars none of which is
   * the one you meant. So above one, the per-card chrome goes away entirely and a single frame round
   * the selection takes its place. The frame itself is built further down, where `boxOf` is.
   */
  const multiSelected = createMemo(() => selectedRows().length > 1);

  /**
   * Which selection-wide controls are offered.
   *
   * `when` has to hold for **every** selected node rather than for any of them: "accept" over a
   * selection where two cards are suggestions and nine are settled would be a button that does
   * something to a fifth of what is highlighted, which is the shape of mistake nobody notices until
   * afterwards.
   */
  const selectionActions = createMemo(() => {
    const rows = selectedRows();
    if (rows.length < 2) return [];
    return (props.selectionActions ?? []).filter((action) =>
      rows.every(({ entry }) => matches(entry.node, action.when)),
    );
  });

  /**
   * Every selected node that stands for a record — what a selection-wide action is reported with. A
   * cluster is left out even at a record's address: it stands for what the record holds, and deleting
   * the record would take more than the node a reader selected.
   */
  const selectedRecords = createMemo(() =>
    selectedRows().flatMap(({ entry }) => {
      const at = entry.node.kind === 'cluster' ? null : parseAddress(entry.node.id);
      return isRecordAddress(at) && at.id ? [{ recordId: at.id, recordType: at.type ?? '' }] : [];
    }),
  );

  /**
   * The selection as things the app's drag session can carry.
   *
   * References, never records — `{ entity, id }` — which is what makes a card droppable somewhere
   * the canvas has never heard of. No dataset is named: a receiver stamps that from whichever one
   * was current when the drop happened, and a graph reading a store to answer it would be the graph
   * learning what a dataset is.
   *
   * Everything in `preview` is already on the node, so building this costs a property read per card
   * rather than a query. `editorState` is the composed document a post card draws from, handed over
   * as the string it arrived as, so a ghost can draw the real card rather than a chip with a name on
   * it.
   */
  const itemsFor = (ids: readonly string[]): DragItem[] =>
    ids.flatMap((id) => {
      const entry = nodeRows().find((row) => row.entry.node.id === id)?.entry;
      const at = parseAddress(id);
      if (!entry || at?.kind !== 'entity' || !at.id) return [];
      const editorState = entry.node.data?.editorState;
      const thumbnail = entry.node.data?.src;
      /*
        One preview, assembled — not two spreads both keyed `preview`, where the second silently
        replaces the first. An `ImageBlock` composed into a card has both a document and a `src`, so
        that spelling would have dropped the document on exactly the cards with most to draw.
      */
      const preview = {
        ...(typeof editorState === 'string' && editorState ? { content: editorState } : {}),
        ...(typeof thumbnail === 'string' && thumbnail ? { thumbnail } : {}),
      };
      return [
        {
          ref: { entity: at.type ?? '', id: at.id },
          label: entry.node.label ?? at.id,
          ...(Object.keys(preview).length ? { preview } : {}),
        },
      ];
    });

  /**
   * A card drag that might turn out to be a carry.
   *
   * ## The card is the ghost
   *
   * Dragging a card already means "move it here", and it is the most-used gesture on a canvas.
   * Rather than adding a second grab area meaning "take it away", the same drag carries both
   * readings and the **release** decides: over nothing it was a move and the new position is
   * written; over a drop zone the cards go back where they started and the zone gets them.
   *
   * That works because the session already does the hard half. Zones light up as the pointer
   * crosses them, spring-loading opens a collapsed one, and a release over nothing does nothing at
   * all — so "was this a carry" is exactly what `drop` answers.
   *
   * The ghost is `none`: the card is already under the cursor in the canvas's own space, and a
   * second copy of it beside the first would leave neither being the answer.
   *
   * ## `from` is the graph, which is what stops it eating its own drag
   *
   * The canvas registers itself as a drop zone, so without this a card dropped back on the canvas
   * would land in the graph's own `onDrop` and be brought in a second time. `accepts` refuses a zone
   * the drag began inside, which this is — the same containment rule that stops a sortable dropping
   * a row into itself.
   */
  let carrying: { items: DragItem[]; home: { id: string; at: Point }[]; began: boolean } | null = null;
  /** Set by the release when a zone took the cards, and read by `nodeDragEnd` — see `onPointerUp`. */
  let carriedAway = false;

  /**
   * Which nodes a press is about to move, mirroring `drag-node`'s own rule.
   *
   * A press inside the selection moves the selection; a press outside it moves that card alone and
   * leaves the selection where it is. Asked here as well because the carry has to know what it is
   * carrying *before* the drag starts, and the behaviour keeps that to itself.
   */
  function draggedBy(id: string): string[] {
    const selection = engine.getSelection();
    return selection.length > 1 && selection.includes(id) ? selection : [id];
  }

  /**
   * The rows wearing a fold count — folded cards, less any that is selected.
   *
   * Less the selection because a selected card already has the count in its action bar, and the
   * chip's corner is where a resize grip sits: two things taking presses in one place, one of which
   * paints over the other. The count is never lost, only moved, which is the point of drawing it in
   * both places.
   */
  const foldedRows = createMemo(() =>
    // `foldScale` at full size only: a folded card that is itself travelling into somebody else's
    // fold should not hand out a chip on its way past.
    nodeRows().filter((row) => row.entry.foldedCount > 0 && !row.entry.selected && row.entry.foldScale === 1),
  );

  /*
    The anchor draft, handed to the engine so the line follows it, and dropped once it is redundant.

    The same shape as the node overlay above and settled by the same question — asked of the edge's
    *seeded* data, since the one the renderer draws already carries the draft and would report every
    anchor confirmed the instant it was applied.
  */
  createEffect(() => {
    version();
    const draft = anchorDraft();
    if (!draft) return;
    const raw = engine.store.edge(draft.id);
    /*
      Settled means the stored data already *routes* the same, not that the fields are spelled the
      same — which is why this asks `routesAlike` rather than `isSettled`. Clearing an anchor writes
      `''` and the seed answers by omitting the field altogether, so compared literally a clear could
      never settle and the overlay would outlive the graph.
    */
    /*
      An endpoint the draft has moved is settled when the edge itself says so.

      `routesAlike` asks about the fields one canvas draws with, and a re-attachment is not one of
      them — the claim changed, so the edge comes back from the seed attached somewhere else. Asking
      only the data would call the move settled on the frame it was made, drop the overlay, and snap
      the end back to the card it came from until the write returned.
    */
    const endsArrived = (['source', 'target'] as const).every((end) => {
      const wanted = draft.patch[end];
      return typeof wanted !== 'string' || !wanted || raw?.[end] === wanted;
    });
    /*
      A draft holding a loose end is never settled — the pointer is still down.

      Nothing stored can agree with a point that is wherever the cursor is, and the fields *beside*
      it can: dragging an end back to the side it was already on writes an anchor identical to the
      stored one, which without this reads as "nothing left to preview", drops the overlay, and
      leaves the line frozen for the rest of the gesture.
    */
    const loose = ['sourceX', 'sourceY', 'targetX', 'targetY'].some((key) => key in draft.patch);
    if (raw && !loose && endsArrived && routesAlike(raw.data, { ...raw.data, ...draft.patch })) {
      setAnchorDraft(null);
      engine.setEdgeOverlay(new Map());
      return;
    }
    // Only when it would change something. `setEdgeOverlay` notifies, which re-runs this — so an
    // unconditional call is an infinite loop rather than a redundant one.
    const applied = engine.edgeOverlayFor(draft.id);
    const same =
      applied &&
      Object.entries(draft.patch).every(([field, value]) => applied[field] === value) &&
      Object.keys(applied).length === Object.keys(draft.patch).length;
    if (!same) engine.setEdgeOverlay(new Map([[draft.id, draft.patch]]));
  });

  const edges = createMemo(() => {
    version();
    // Geometry comes from the engine, which routed these when it placed the nodes. Deriving it again
    // here is how the renderer and hit-testing would drift — and edge picking is now geometric, so a
    // second derivation would mean clicking an edge that is not the one under the cursor.
    const geometry = engine.getEdgeGeometry();
    const metrics = engine.getMetrics();
    /*
      The store's lines, plus the ones standing in for what a fold hid — and, through `drawnEdges`,
      less a connection just removed and plus one just drawn, while each is waiting to come back.

      The bundles are not in the store, deliberately — they are derived from the fold and would
      otherwise have to be merged in and taken back out on every fold, refresh and reload, with a
      seed load clearing them from under the reader. So they are drawn from beside it, styled by the
      same rules (`{ when: { type: 'fold-bundle' } }` is how a template tells them apart) and routed
      by the same geometry, which is what makes one fan apart from a real line between the same pair
      instead of lying under it.
    */
    return engine.drawnEdges().flatMap((edge) => {
      const route = geometry.get(edge.id);
      if (!route) return [];
      // Drawn when the card lands, in a tree — see `hidesLinesTo`.
      if (engine.hidesLinesTo(edge.source) || engine.hidesLinesTo(edge.target)) return [];
      const visual = edgeVisual(edge, resolveStyle(edge, props.edgeStyle, metrics), metrics);
      // The gap is the arrowhead's own length, in world units — the marker scales with stroke width,
      // so the stroke has to give up the same amount it takes.
      const gap = visual.arrow === 'none' ? 0 : ARROW_LENGTH * visual.width;
      // Built when drawn rather than here: on a canvas of thousands most lines are culled, and the
      // path — trimming a cubic to its arrowhead — was the dearest part of every drag frame.
      let path: string | undefined;
      return [
        {
          edge,
          route,
          get path() {
            return (path ??= pathFrom(route, gap));
          },
          visual,
        },
      ];
    });
  });

  /*
    The connect gesture's line, tracked on the positions channel.

    Its own channel rather than the one positions use: the line moves with the pointer, and
    re-running the node and edge projections on every pointer move — to draw one straight segment
    while every node stays exactly where it was — would make the gesture the most expensive thing
    on the canvas.
  */
  const pending = createMemo(() => {
    connectionVersion();
    return engine.getPendingConnection();
  });

  /*
    A card held by a rearranging drag: the ghost where the drop would put it, and its line — see
    `getArrangePreview`. On the general channel, since the ghost moves when the tree makes room for it rather
    than with the pointer, and that is a relayout like any other.
  */
  const arranging = createMemo(() => {
    version();
    return engine.getArrangePreview();
  });

  /**
   * The rectangle a selection sweep is drawing, in world units — see `getPendingMarquee`.
   *
   * World units, so it is drawn inside the same transformed group the nodes are and stays anchored
   * to the canvas when the view moves under it. A screen-space rectangle would slide off whatever it
   * had already caught the moment anything panned.
   */
  const marquee = createMemo(() => {
    marqueeVersion();
    return engine.getPendingMarquee();
  });

  /**
   * The colours the arrowheads have to exist in — the distinct ones anybody has asked for.
   *
   * Only edges that carry a colour of their own: an ordinary graph asks for none, emits no extra
   * markers, and keeps the default head it has always had, which is deliberately a shade darker
   * than the line it finishes.
   */
  const arrowColors = createMemo(() => [
    ...new Set(
      edges()
        .map((entry) => entry.visual.color)
        .filter((value): value is string => !!value),
    ),
  ]);

  const transform = createMemo(() => {
    viewportVersion();
    version();
    const { x, y, zoom } = engine.viewport.get();
    return `translate(${x}px, ${y}px) scale(${zoom})`;
  });

  /**
   * The chrome buttons this graph shows.
   *
   * Resolved from the registry by name, so a module can contribute one and a template can name it —
   * the same shape as behaviours, and the reason the engine ships chrome at all rather than leaving
   * every host to rebuild a zoom button.
   */
  const controls = createMemo(() => {
    const ids = props.controls ?? (props.showControls === false ? [] : DEFAULT_CONTROLS);
    return ids.flatMap((id) => {
      const control = registry.control(id);
      if (!control) console.warn(`[graph] no control registered as "${id}"`);
      return control ? [control] : [];
    });
  });

  /** One chrome button: a square of its own, or one of a bar's (see `controlsBar`). */
  const controlButton = (control: ReturnType<typeof controls>[number], bar: boolean) => {
    /*
                Recomputed against the live scene rather than captured once.

                A toggle has to redraw when what it reflects changes, and what it reflects is engine
                state — the selection for `pin`, the lock for `lock`. Reading it through the same
                signals everything else here depends on is what makes the button follow a selection
                made by clicking a node, rather than only by pressing the button itself.
              */
    const state = createMemo(() => {
      version();
      statusVersion();
      const ctx = controlContext();
      return {
        active: control.active?.(ctx) ?? false,
        enabled: control.enabled?.(ctx) ?? true,
      };
    });
    return (
      <we-button
        variant={state().active ? 'solid' : bar ? 'ghost' : 'soft'}
        size={bar ? 'xs' : 'sm'}
        square
        disabled={!state().enabled}
        title={(state().active && control.activeTitle) || control.title}
        onClick={() => control.run(controlContext())}
      >
        <we-icon name={(state().active && control.activeIcon) || control.icon} size={bar ? '450' : 'sm'} />
      </we-button>
    );
  };

  /** What a control is allowed to do — act on the scene, never write to the data. */
  const controlContext = (): ControlContext => ({
    zoomBy: (factor) => {
      const { width, height } = engine.viewport.get();
      engine.behaviourContext().zoomAt({ x: width / 2, y: height / 2 }, factor);
    },
    fit: () => engine.fit(),
    relayout: () => engine.relayout({ fit: true }),
    viewport: () => engine.viewport.get(),
    selection: () => engine.getSelection(),
    isPinned: (id) => engine.isPinned(id),
    setPinned: (ids, pinned) => engine.setPinned(ids, pinned),
    isLocked: () => engine.isLocked(),
    setLocked: (locked) => engine.setLocked(locked),
  });

  const backdrop = createMemo(() => {
    viewportVersion();
    version();
    return backdropStyle(props.backdrop, engine.viewport.get());
  });

  /** The camera scale on its own, for anything that has to divide by it. */
  const zoom = createMemo(() => {
    viewportVersion();
    version();
    return engine.viewport.get().zoom;
  });

  /**
   * The content component for a card, or nothing.
   *
   * Nothing in three cases, each of which falls back to the label: the style named none, the host
   * supplies none by that name, or the camera is below the card's `contentMinZoom`. The last is the
   * one that decides whether rich cards scale — a hundred documents rendered at once is a hundred
   * component trees, and at the zoom where a canvas is a wall of coloured rectangles not one of them
   * can be read.
   */
  /**
   * A card's corners, or a dot's.
   *
   * `round` is 50% on a box, which draws an ellipse rather than a circle — deliberately: the card
   * keeps whatever width and height somebody gave it, and forcing it square would silently undo a
   * resize the moment the shape was changed.
   */
  function radiusOf(shape: string, cardShape?: string): string {
    if (shape === 'circle') return '50%';
    if (shape !== 'card') return 'var(--we-radius-300)';
    // `0px` rather than `0`: identical at rest, and the one form `calc` will add to a length when
    // `nodeRadius` blends it against another shape's radius.
    if (cardShape === 'square') return '0px';
    if (cardShape === 'round') return '50%';
    // The note: rounded enough that choosing it over a square is visible on the card itself, or as the theme rounds a card.
    return 'var(--we-theme-graph-card-radius, var(--we-radius-500))';
  }

  /**
   * The radius, eased across a shape change rather than switched.
   *
   * The polygon takes over the outlining during a morph, and a note's corners squaring on the first
   * frame — while the outline is still exactly the box — is a visible pop at the one moment the
   * transition exists to smooth. `calc` does the blending, which is why these stay CSS strings: a
   * percentage and a token are both lengths there, so `50%` can ease to `0` without either being
   * resolved here.
   */
  function nodeRadius(visual: Shaped): string {
    const to = radiusOf(visual.shape, visual.cardShape);
    const morph = visual.morph;
    if (!morph) return to;
    const from = radiusOf('card', morph.from);
    if (from === to) return to;
    const at = Math.round(morph.at * 1000) / 1000;
    return `calc(${from} * ${1 - at} + ${to} * ${at})`;
  }

  /**
   * The shapes a radius cannot make, as fractions of the card's box, clockwise from the top.
   *
   * One set of points, from which **four** things are derived so they cannot disagree: the clip the
   * card is cut to, the ring drawn behind it when it is hovered or selected, the floats its text
   * wraps to, and — since the table moved to `@we/graph-protocol` — where an edge attaches. The
   * fourth was the reason it moved: routing met the card's *box*, which is the shape a card is cut
   * out of, so a line stopped 45px short of a triangle's side. A round card is not cut — its radius
   * draws it — but it flows, so it gets points of its own below.
   */
  /** Points in the box's own 0..1 space, as the shared table gives them. */
  type Outline = readonly (readonly [number, number])[];
  type Shaped = { shape: string; cardShape?: string; morph?: NodeVisual['morph'] };
  /*
    Mid-change, the blended outline is the shape — it is the whole point of `morph`, and every consumer
    below reads it from here so none of them can disagree about which silhouette a frame is drawing.
    A card whose shape is not changing has none, which is the ordinary case and pays nothing.
  */
  const cutPoints = (visual: Shaped) =>
    visual.morph?.outline ??
    (visual.shape === 'card' ? cardSilhouette(visual.cardShape as CardShape | undefined) : undefined);
  const pct = (value: number) => `${Math.round(value * 10000) / 100}%`;

  /** The polygon a card is cut to. A clip rather than a drawn outline, so the card stays a box. */
  function nodeClip(visual: Shaped): string {
    const points = cutPoints(visual);
    return points ? `polygon(${points.map(([x, y]) => `${pct(x)} ${pct(y)}`).join(', ')})` : 'none';
  }

  /**
   * The outline text wraps to: a cut shape's own points, or an ellipse sampled for a round card. Mid-morph,
   * the resting outline of whichever shape the content is laid out as — see `contentLayout` — and never the
   * moving silhouette, which text reflowed around would hop between lines on every frame.
   */
  function flowPoints(visual: Shaped): Outline | undefined {
    if (visual.shape !== 'card') return undefined;
    const cardShape = contentLayout(visual).cardShape;
    if (cardShape === 'round') {
      const steps = 24;
      return Array.from({ length: steps }, (_, i) => {
        const angle = -Math.PI / 2 + (i / steps) * Math.PI * 2;
        return [0.5 + 0.5 * Math.cos(angle), 0.5 + 0.5 * Math.sin(angle)] as const;
      });
    }
    return cardSilhouette(cardShape as CardShape | undefined);
  }

  /**
   * The exterior of the shape on each side, for the floats — see `.we-graph__card-flow`.
   *
   * Each float is half the card wide and the full content height, and its polygon is the chain of
   * outline points down its side — from the topmost point to the bottommost, taking the rightmost
   * of a flat top for the right float and the leftmost for the left — closed along the box's outer
   * edge, in the float's own coordinates, since that is what `shape-outside` measures in: the
   * card's 25% is the left float's 50%. A point the other side of the middle clamps to the float's
   * edge, so a chain can never claim space it does not border.
   */
  function nodeFlow(visual: Shaped): { left: string; right: string } {
    const points = flowPoints(visual);
    if (!points) return { left: 'none', right: 'none' };
    const n = points.length;
    const pick = (better: (a: readonly [number, number], b: readonly [number, number]) => boolean) =>
      points.reduce((best, p, i) => (better(p, points[best]) ? i : best), 0);
    const topRight = pick((a, b) => a[1] < b[1] || (a[1] === b[1] && a[0] > b[0]));
    const bottomRight = pick((a, b) => a[1] > b[1] || (a[1] === b[1] && a[0] > b[0]));
    const topLeft = pick((a, b) => a[1] < b[1] || (a[1] === b[1] && a[0] < b[0]));
    const bottomLeft = pick((a, b) => a[1] > b[1] || (a[1] === b[1] && a[0] < b[0]));
    // Clockwise from one index to another, inclusive.
    const chain = (from: number, to: number) => {
      const out: (readonly [number, number])[] = [];
      for (let i = from; ; i = (i + 1) % n) {
        out.push(points[i]);
        if (i === to) break;
      }
      return out;
    };
    const right = chain(topRight, bottomRight).map(([x, y]) => `${pct(Math.max(0, (x - 0.5) * 2))} ${pct(y)}`);
    const left = chain(bottomLeft, topLeft)
      .reverse()
      .map(([x, y]) => `${pct(Math.min(1, x * 2))} ${pct(y)}`);
    return {
      left: `polygon(0 0, ${left.join(', ')}, 0 100%)`,
      right: `polygon(100% 0, ${right.join(', ')}, 100% 100%)`,
    };
  }

  /**
   * The ring behind a cut shape: the same outline pushed out by a constant distance.
   *
   * Pushed out, not scaled. A scaled copy moves a flat edge by the whole enlargement and a steep one
   * by a fraction of it, which is why a triangle's base had a ring and its sides barely did. Each
   * edge is shifted along its own outward normal by `ring`, and each corner is where two shifted
   * edges meet — so every edge is the same thickness and every corner is sharp. In pixels of the
   * card's box, plus the pad the pseudo-element is inset by, since that is the box it is clipped in.
   */
  function ringClip(visual: Shaped, width: number, height: number, ring: number, pad: number): string {
    const points = cutPoints(visual);
    if (!points) return 'none';
    const px = points.map(([x, y]) => ({ x: x * width, y: y * height }));
    const n = px.length;
    // Each edge, shifted: a point on it and its direction.
    const edges = px.map((from, i) => {
      const to = px[(i + 1) % n];
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const length = Math.hypot(dx, dy) || 1;
      // Outward for a clockwise polygon in screen coordinates.
      const nx = dy / length;
      const ny = -dx / length;
      return { x: from.x + nx * ring, y: from.y + ny * ring, dx, dy };
    });
    const corners = edges.map((edge, i) => {
      const prev = edges[(i - 1 + n) % n];
      // Where the previous shifted edge meets this one.
      const det = prev.dx * edge.dy - prev.dy * edge.dx;
      if (Math.abs(det) < 1e-9) return { x: edge.x, y: edge.y };
      const t = ((edge.x - prev.x) * edge.dy - (edge.y - prev.y) * edge.dx) / det;
      return { x: prev.x + prev.dx * t, y: prev.y + prev.dy * t };
    });
    const round = (value: number) => Math.round(value * 100) / 100;
    return `polygon(${corners.map((c) => `${round(c.x + pad)}px ${round(c.y + pad)}px`).join(', ')})`;
  }

  /**
   * Width over height for a shape drawn true — what a resize holds to while the key is down.
   *
   * A circle and a square are 1. A regular hexagon with its points left and right, and an
   * equilateral triangle, are both 2/√3 wide for their height; a regular pentagon is a little
   * wider than tall. Held to 1 those came out squashed, which is what a square is to a hexagon.
   */
  function shapeRatio(visual: Shaped): number {
    if (visual.shape !== 'card') return 1;
    switch (visual.cardShape) {
      case 'triangle':
      case 'hexagon':
        return 2 / Math.sqrt(3);
      case 'pentagon':
        return 1.0515;
      default:
        return 1;
    }
  }

  /**
   * How far in from each side a block that cannot flow — an image, an embed — should sit, so it
   * lands in the largest rectangle the shape holds. Text needs none of this: it wraps to the floats
   * the stylesheet lays along the outline.
   */
  function insetOf(cardShape?: string): number {
    switch (cardShape) {
      case 'triangle':
      case 'diamond':
      case 'hexagon':
        return 25;
      case 'pentagon':
        return 18;
      case 'round':
        return 15;
      default:
        return 0;
    }
  }

  function nodeInset(visual: Shaped): string {
    if (visual.shape !== 'card') return '0';
    // Switched with the text rather than eased — see `contentLayout`.
    return `${insetOf(contentLayout(visual).cardShape)}%`;
  }

  /** The badge a card's style names, when the host supplies one — see `NodeStyle.badge`. */
  /** The people on a card's record, or nothing — empty lists are not drawn. */
  const cardPeople = (nodeId: string): GraphPresence[] | undefined => {
    const all = props.presence;
    if (!all) return undefined;
    const at = parseAddress(nodeId);
    const people = isRecordAddress(at) && at.id ? all[at.id] : undefined;
    return people?.length ? people : undefined;
  };
  const cardBadge = (visual: { badge?: string }): NodeBadge | undefined =>
    visual.badge ? props.host?.nodeBadges?.[visual.badge] : undefined;

  const cardContent = (visual: { content?: string; contentMinZoom?: number }): NodeContent | undefined => {
    if (!visual.content) return undefined;
    if (visual.contentMinZoom !== undefined && zoom() < visual.contentMinZoom) return undefined;
    return props.host?.nodeContent?.[visual.content];
  };

  // ─── Culling ─────────────────────────────────────────────────────────────────

  /**
   * The rows actually drawn.
   *
   * A card off screen has no DOM. Mounting all of them was what made a canvas of thousands slow to
   * pan once it was readable: every card's content was a document, and the page held every one.
   *
   * Some cards are drawn wherever they are, because something is happening to them that the reader
   * would see stop: the selection (its chrome is anchored to it), the card in the hand, the hovered
   * one, and a card in mid-fold — which the index leaves out on purpose, since a moving card is not
   * one to pick, and which has to finish its travel rather than vanish halfway.
   */
  /**
   * The neighbourhood `emphasis` lights up — see `GraphSpec.emphasis`. The focus is the hovered node or
   * the selected one; the set is everything within `depth` hops of it, and the lines are the ones with
   * both ends in the set and one end on the way out from the focus. Null while nothing is focused, so
   * an unfocused graph pays one comparison.
   */
  const emphasised = createMemo<{ focus: string; nodes: Set<string>; edges: Set<string> } | null>(() => {
    const spec = props.emphasis;
    if (!spec) return null;
    version();
    const focus = spec.on === 'select' ? (engine.getSelection()[0] ?? null) : hovered();
    if (!focus) return null;
    const depth = Math.max(1, spec.depth ?? 1);
    const nodes = new Set([focus]);
    const edges = new Set<string>();
    let frontier = [focus];
    const all = [...engine.store.edges()];
    for (let hop = 0; hop < depth; hop += 1) {
      const next: string[] = [];
      for (const edge of all) {
        const from = frontier.includes(edge.source) ? edge.target : frontier.includes(edge.target) ? edge.source : null;
        if (from === null) continue;
        edges.add(edge.id);
        if (!nodes.has(from)) {
          nodes.add(from);
          next.push(from);
        }
      }
      frontier = next;
    }
    return { focus, nodes, edges };
  });

  const drawnRows = createMemo(() => {
    const view = nodeView();
    const rows = nodeRows();
    if (!view) return rows;
    const hover = hovered();
    return rows.filter(
      ({ entry }) =>
        view.has(entry.node.id) || entry.selected || entry.held || entry.foldScale !== 1 || entry.node.id === hover,
    );
  });

  /**
   * The lines drawn: those whose route comes near the view, by the box around its points.
   *
   * The box is the route's control points, which a curve never leaves, so a line crossing the screen
   * between two cards that are both off it is still drawn.
   */
  const edgeBoxes = createMemo(() => new Map(edges().map((entry) => [entry, routeBox(entry.route)] as const)));
  const drawnEdges = createMemo(() => {
    const all = edges();
    const view = nodeView();
    const bounds = view && viewBounds(NODE_CULL_MARGIN);
    if (!bounds) return all;
    // Boxes worked out once per layout rather than per pan.
    const boxes = edgeBoxes();
    return all.filter((entry) => boxMeets(boxes.get(entry)!, bounds));
  });

  /**
   * The cards whose content is wanted now: on screen, and at a zoom where their style shows content.
   *
   * Tighter than {@link nodeView}. A card in the margin is drawn so a pan finds it there, but its
   * label stands in until it is actually in view — content is the expensive part, and a card body
   * nobody can see yet is the cost culling exists to avoid. `null` before the view is measured, which
   * means "all of it, at once", as before.
   */
  const contentWanted = createMemo<ReadonlySet<string> | null>((previous) => {
    // Read before the bounds, which can answer `null` on the first run: a memo that returned before
    // reading a signal would never run again.
    viewportVersion();
    version();
    const bounds = viewBounds(CONTENT_CULL_MARGIN);
    if (!bounds) return null;
    const inView = new Set(engine.index.within(bounds));
    const next = new Set<string>();
    for (const { entry } of drawnRows()) {
      if (inView.has(entry.node.id) && cardContent(entry.visual)) next.add(entry.node.id);
    }
    return previous && sameSet(previous, next) ? previous : next;
  });

  /*
    Content mounts a few frames at a time rather than all in one.

    Zooming past a card style's `contentMinZoom` asks for every card on screen at once, and each is a
    component tree — about a millisecond apiece for a record card. Granted in one go, that is a frame
    of a second or more on a full screen, with the zoom frozen under the wheel. So the wanted cards
    are granted in turn, within a budget per frame, and each shows its label until its turn comes.
    Leaving the view takes a card's grant away again, so panning back mounts it afresh rather than
    the page keeping every body it ever drew.
  */
  const [contentGranted, setContentGranted] = createStore<Record<string, boolean | undefined>>({});
  const granted = new Set<string>();
  let grantQueue: string[] = [];
  let grantFrame = 0;
  const grantSome = () => {
    grantFrame = 0;
    const began = performance.now();
    while (grantQueue.length && performance.now() - began < CONTENT_FRAME_BUDGET_MS) {
      const chunk = grantQueue.splice(0, CONTENT_GRANT_CHUNK);
      batch(() => {
        for (const id of chunk) {
          granted.add(id);
          setContentGranted(id, true);
        }
      });
    }
    if (grantQueue.length) grantFrame = requestAnimationFrame(grantSome);
  };
  createEffect(() => {
    const wanted = contentWanted();
    if (!wanted) return;
    batch(() => {
      for (const id of granted) {
        if (wanted.has(id)) continue;
        granted.delete(id);
        setContentGranted(id, undefined);
      }
    });
    grantQueue = [...wanted].filter((id) => !granted.has(id));
    if (grantQueue.length && !grantFrame) grantFrame = requestAnimationFrame(grantSome);
  });
  onCleanup(() => cancelAnimationFrame(grantFrame));

  /** Whether a card may draw its content yet. The selected card never waits its turn. */
  const contentMayMount = (entry: { node: GraphNode; selected: boolean }) =>
    contentWanted() === null || entry.selected || contentGranted[entry.node.id] === true;

  /**
   * Which of the offered controls this node gets.
   *
   * Not memoised per node: the list is a handful of entries and `matches` is a field comparison, so
   * this costs less than the map that would key it — and it is only ever called for the selection,
   * which is one node.
   */
  const offeredTo = (node: GraphNode) => (props.nodeActions ?? []).filter((action) => matches(node, action.when));
  /** Whether an action sits in the card's corner rather than in its bar — see `NodeAction.corner`. */
  const inCorner = (entry: NodeEntry, action: NodeAction) =>
    Boolean(action.corner) && !action.control && entry.visual.shape === 'card';
  const cornerActions = (entry: NodeEntry) => offeredTo(entry.node).filter((action) => inCorner(entry, action));
  const actionsFor = (entry: NodeEntry) => offeredTo(entry.node).filter((action) => !inCorner(entry, action));
  const reportAction = (entry: NodeEntry, action: NodeAction, extra: { value?: unknown; preview?: boolean } = {}) => {
    const at = parseAddress(entry.node.id);
    props.onNodeAction?.({
      action: action.id,
      id: entry.node.id,
      x: entry.at.x,
      y: entry.at.y,
      ...(isRecordAddress(at) && { recordId: at.id, recordType: at.type }),
      ...extra,
    });
  };

  /**
   * What the fold control has to say about itself — how much it would take, and how much it cannot.
   *
   * `version()` first, so every answer is re-asked when the graph moves: a card gains a connection
   * and the control has to appear, loses its last one and it has to go. Not on the row like `folded`
   * and `foldedCount` are, because these answers are exact and exactness costs a recomputation per
   * card — paid here for the one or two whose chrome is drawn rather than for every card on screen.
   *
   * The second number is the whole reason this is not just a count. A fold never takes a card
   * another card still points at, so folding something with four things under it sometimes takes
   * two — and the two that stay read as a fold that half worked. Worse at the limit: where
   * *everything* under a card is shared, the control used to vanish, which reads as "this card
   * cannot fold" rather than as "there is nothing here a fold may take".
   *
   * So the control appears whenever there is anything under the card at all, and says which case it
   * is in.
   *
   * It is asked of EVERY card, not only the selected one: the caret in a card's corner asks
   * `caretSays`, which asks this. Each answer walks the whole graph, so on every version bump the
   * cost was cards × graph — 5 s to dim a 5,000-card canvas, and most of a 12 s mount — on canvases
   * that never offered a fold at all. So a graph with no `onNodeFold` asks nothing, and `hides`, which
   * only a tooltip reads, is worked out when it is read.
   */
  const foldSays = (entry: NodeEntry) => {
    version();
    // A folded card still answers without the handler: it has to be able to say what it is holding.
    if (!props.onNodeFold && !entry.folded) return NO_FOLD_SAYS;
    const id = entry.node.id;
    const held = engine.foldHeldElsewhere(id);
    const enabled = engine.canFold(id);
    // Only the *control* depends on the handler; the counts are true either way.
    return {
      show: !!props.onNodeFold && (enabled || held > 0),
      enabled,
      get hides() {
        return engine.foldImpact(id);
      },
      held,
    };
  };

  /** "1 card" / "3 cards" — the graph says what it is about in its own tooltips. */
  const cards = (count: number) => `${count} ${count === 1 ? 'card' : 'cards'}`;

  /** What the fold control's tooltip reads, in the three states it has. */
  function foldTitle(entry: NodeEntry, says: { enabled: boolean; hides: number; held: number }): string {
    // Named rather than counted, because it is the one state where the button does nothing: every
    // card under this one is also connected to something else, and a fold may not take those.
    if (!says.enabled) return 'Nothing to fold — everything under this card is also connected elsewhere';
    const elsewhere = says.held ? ` · ${cards(says.held)} also connected elsewhere` : '';
    if (entry.folded) return `Unfold ${cards(says.hides)}${elsewhere}`;
    return `Fold ${cards(says.hides)} into this one${says.held ? ` · ${cards(says.held)} stays, connected elsewhere` : ''}`;
  }

  /** What the fold control reports: the state being asked for, and how much it is about. */
  function reportFold(entry: NodeEntry): void {
    const at = parseAddress(entry.node.id);
    props.onNodeFold?.({
      id: entry.node.id,
      folded: !entry.folded,
      count: engine.foldImpact(entry.node.id),
      ...(isRecordAddress(at) && { recordId: at.id, recordType: at.type }),
    });
  }

  /**
   * What the caret on a card does — one control for everything under it, whatever put it there.
   *
   * Two things can be under a card: what is already on the graph and hangs off it (a seed drew it, and
   * a fold hides it), and what the graph fetches when the card is opened (its properties, what it
   * contains). They used to be one answer or the other — whichever came first — so a card that had been
   * opened could no longer fold its connections from the caret. Now:
   *
   * - **close** — something is showing under it: closes what was opened and folds what can fold.
   * - **open** — something is hidden: unfolds it and opens the card.
   *
   * Folding is offered only to an interface listening on `onNodeFold`, and opening only to one on
   * `onNodeOpen` — where each is kept is the interface's, and a caret that forgot on reload would be
   * worse than none.
   */
  const caretSays = (
    entry: NodeEntry,
  ): { mode: 'close' | 'open' | null; folds: boolean; opens: boolean; enabled: boolean } => {
    version();
    const fold = foldSays(entry);
    const opened = !!props.onNodeOpen && engine.expansion.isExpanded(entry.node.id);
    const canOpen = !!props.onNodeOpen && engine.canExpand(entry.node.id);
    const unfolded = fold.show && !entry.folded;
    if (opened || unfolded) {
      return { mode: 'close', folds: unfolded, opens: opened, enabled: opened || fold.enabled };
    }
    if (entry.folded || canOpen) return { mode: 'open', folds: entry.folded, opens: canOpen, enabled: true };
    return { mode: null, folds: false, opens: false, enabled: false };
  };

  /** Press the caret: everything under the card the one way or the other — see {@link caretSays}. */
  function pressCaret(entry: NodeEntry): void {
    const says = caretSays(entry);
    if (says.mode === 'close') {
      if (says.opens) toggleOpen(entry, false);
      if (says.folds && foldSays(entry).enabled) reportFold(entry);
    } else if (says.mode === 'open') {
      if (says.folds) reportFold(entry);
      if (says.opens) toggleOpen(entry, true);
    }
  }

  /** What the caret is called, and says on hover — in the fold's words where only a fold is involved. */
  const caretLabel = (entry: NodeEntry): string => {
    const says = caretSays(entry);
    if (says.mode === 'close') return says.opens ? 'Close' : 'Fold';
    return says.folds && !says.opens ? 'Unfold' : 'Open';
  };
  const caretTitle = (entry: NodeEntry): string => {
    const says = caretSays(entry);
    if (says.folds && !says.opens) return foldTitle(entry, foldSays(entry));
    return says.mode === 'close' ? 'Close what is open under this card' : 'Open what is in this card';
  };

  /**
   * Whether a card's caret sits in its own corner rather than in the bar above it.
   *
   * The bar is for a selected card's actions, and is the right place while there are several. With
   * nothing in it but the caret — a map whose cards only open and close — it was a toolbar floating
   * over each card to hold one disclosure, and only once the card was selected. In the corner the
   * caret is on every card that has something inside, where the eye already is.
   */
  const caretInCorner = (entry: NodeEntry): boolean =>
    // A card has a corner; a dot does not, and keeps its caret in the bar.
    entry.visual.shape === 'card' && caretSays(entry).mode !== null && actionsFor(entry).length === 0 && !props.carry;

  /*
    Which cards' content runs past the bottom of the card — the only ones the fade there is for.

    Measured, because only measuring can say it: a one-line property and a long note can both be drawn
    as content, and a fade on every card with content covered half the line of a short one. One observer
    for the whole graph, watching each card's content box and what is inside it, so a document that
    finishes rendering after the card mounts is measured again when it grows.
  */
  const markOverflow = (scale: Element) =>
    scale.parentElement?.classList.toggle(
      'we-graph__card-content--overflows',
      scale.scrollHeight > scale.clientHeight + 1,
    );
  const overflowWatch =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver((entries) => {
          for (const entry of entries) {
            const scale = entry.target?.closest?.('.we-graph__card-scale');
            if (scale) markOverflow(scale);
          }
        });
  onCleanup(() => overflowWatch?.disconnect());
  function watchOverflow(scale: HTMLElement): void {
    if (!overflowWatch) return;
    const watch = overflowWatch;
    watch.observe(scale);
    // Its content is drawn after this ref runs.
    queueMicrotask(() => {
      for (const child of Array.from(scale.children)) watch.observe(child);
      markOverflow(scale);
    });
    // A card leaves the DOM whenever it scrolls out of view, so the observer lets go of it then rather
    // than holding every card the canvas ever drew.
    onCleanup(() => {
      watch.unobserve(scale);
      for (const child of Array.from(scale.children)) watch.unobserve(child);
    });
  }

  /** Open or close a card from its caret, and tell the interface so it can keep the open set. */
  function toggleOpen(entry: NodeEntry, open: boolean): void {
    const at = parseAddress(entry.node.id);
    if (open) void engine.expand(entry.node.id, 'out');
    else engine.collapse(entry.node.id);
    props.onNodeOpen?.({
      id: entry.node.id,
      open,
      ...(isRecordAddress(at) && { recordId: at.id, recordType: at.type }),
    });
  }

  /*
    The open set, kept in step with the graph.

    An address is opened once it is on the graph and not open yet — so a field opened under a field
    comes back when the first has reopened, and a reload reopens everything that was open. Asked once
    per address per arrival: an expansion that found nothing must not be retried on every redraw. One
    taken out of the list is closed, but only if it was this list that opened it; a double-click's
    expansion is the reader's, not the address's.
  */
  const openedFromProp = new Set<string>();
  /*
    An entry may also be a record's id, as `focus` takes one: an interface that knows the record —
    a definition chosen in a tree — cannot build its node's address, which has the dataset in it,
    encoded. Read as the address of the record's node, once that node is on the graph.
  */
  const nodeFor = (entry: string): string => {
    if (engine.store.node(entry)) return entry;
    for (const node of engine.store.nodes()) {
      const address = parseAddress(node.id);
      if (address?.kind === 'entity' && address.id === entry) return node.id;
    }
    return entry;
  };
  createEffect(() => {
    version();
    // The list followed; the graph read as it stands — `version` above re-runs this as nodes arrive.
    const entries = props.open ?? [];
    const wanted = new Set(untrack(() => entries.map(nodeFor)));
    untrack(() => {
      for (const id of wanted) {
        if (openedFromProp.has(id) || !engine.store.node(id) || engine.expansion.isExpanded(id)) continue;
        openedFromProp.add(id);
        void engine.expand(id, 'out');
      }
      for (const id of [...openedFromProp]) {
        if (wanted.has(id)) continue;
        openedFromProp.delete(id);
        if (engine.expansion.isExpanded(id)) engine.collapse(id);
      }
    });
  });

  const status = createMemo(() => {
    statusVersion();
    return engine.getStatus();
  });

  /**
   * A load with nothing usable underneath it — so it is announced in the middle of the canvas.
   *
   * The engine's `reloading` covers the case that looks least like one: `start` clears the store and
   * only notifies at the end, so the graph on screen during a canvas switch is the *old* graph, and
   * saying so in a corner is how a stale canvas gets read as a live one. `loading` with no nodes is
   * the first load, where the middle of the canvas is empty anyway and a footnote in the corner is
   * the only thing standing between the reader and a blank screen.
   *
   * Everything else — an expansion, a refresh arriving from a subscription — loads *beside* a graph
   * that stays on screen and stays usable, and belongs in the corner strip rather than over the top
   * of the node whose double-click started it.
   */
  const loadingWholeGraph = createMemo(() => status().reloading || (status().loading && !nodes().length));

  /** A load that arrives beside a graph that is still on screen and still usable. The corner case. */
  const backgroundLoading = createMemo(() => status().loading && !loadingWholeGraph());

  // ─── Pointer plumbing ────────────────────────────────────────────────────────

  /**
   * Screen coordinates relative to the surface, never the page.
   *
   * The surface is rarely at the origin — it sits inside a template with sidebars and headers — and
   * page coordinates would put every hit-test out by however much chrome precedes it.
   */
  function toInput(event: PointerEvent | WheelEvent | MouseEvent): PointerInput {
    const box = surface?.getBoundingClientRect();
    return {
      at: { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) },
      buttons: 'buttons' in event ? event.buttons : 0,
      shiftKey: event.shiftKey,
      // The platform's multi-select modifier, folded into one flag: Control everywhere, and Command
      // on a Mac, where Control-click is the context menu. `metaKey` stays separate below for
      // anything that genuinely means that key rather than this intent.
      ctrlKey: event.ctrlKey || event.metaKey,
      metaKey: event.metaKey,
      delta: 'deltaY' in event ? event.deltaY : undefined,
    };
  }

  /*
    A resize in progress, drawn locally.

    Renderer state rather than engine state, and handles rather than a behaviour, because every part
    of the gesture is about the box on screen: the grab areas are the edges and corners of a specific
    card, which a world-space hit test knows nothing about, and the feedback is that card following
    the pointer. The engine hears about it once, on release, as an intent — one write instead of one
    per frame.

    It carries a position as well as a size, because resizing from a corner must hold the *opposite*
    corner still. A card is drawn from its centre, so keeping one edge where it is means moving the
    centre — and a gesture that grew a card in all four directions at once, whichever handle you
    pulled, is the thing that feels wrong about the naive version.
  */
  const [resizing, setResizing] = createSignal<{
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  /**
   * Begin a resize from one handle.
   *
   * `grip` is which way that handle pulls: `-1`, `0` or `1` per axis, so a corner moves both and an
   * edge moves one. Zero on an axis is what makes an edge handle leave the other dimension alone.
   */
  /**
   * The four edges a connection can be drawn from, as the DOM knows them, and the arrow each shows.
   *
   * Midpoints rather than corners, because the corners are the resize grips — an affordance for
   * "make this bigger" and one for "join this to something" sharing a pixel is a coin toss every
   * time somebody reaches for either.
   *
   * A named arrow per edge rather than one glyph turned four ways. It was a CSS chevron — two
   * borders on a rotated square — with a one-pixel nudge per edge to correct for its mass sitting on
   * two sides rather than in the middle. A `translate` after a `rotate` applies in the *rotated*
   * frame, so all four nudges came out as the same 1.4px sideways shove in screen space: right for
   * the east arrow by luck, and visibly off-centre on the other three. An arrow that is centred in
   * its own box needs no correction, and four names cost less than the arithmetic that was wrong.
   */
  const CONNECT_EDGES = [
    { edge: 'n', icon: 'arrow-up' },
    { edge: 'e', icon: 'arrow-right' },
    { edge: 's', icon: 'arrow-down' },
    { edge: 'w', icon: 'arrow-left' },
  ] as const;

  /**
   * Drag a connection out of one edge of a card.
   *
   * A DOM handle rather than the `connect-nodes` behaviour, and the difference is the whole reason
   * this exists. That behaviour claims a press *anywhere on a node*, so it has to be armed — a mode
   * switch somebody turns on to connect and off to go back to moving cards, which is a thing to
   * remember and a thing to forget. A grab area that only exists on the edge of a selected card
   * needs no mode: the gesture is unambiguous because the target is.
   *
   * Everything after the press is the same machinery the behaviour uses, reached through
   * `behaviourContext` exactly as the resize handles reach `pin`: the same preview line, the same
   * world-space hit test, and the same `edgeCreate` event — so a connection drawn this way is
   * indistinguishable downstream from one drawn any other, and a template needs no second handler.
   */
  function beginConnect(event: PointerEvent, entry: { node: GraphNode }) {
    setHandleHint(null);
    setGesturing('connect');
    // Never reaches the canvas dispatcher: the node under the handle is the node being connected
    // *from*, so a press that fell through would also start dragging it across the canvas.
    event.stopPropagation();
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture?.(event.pointerId);
    const ctx = engine.behaviourContext();
    const source = entry.node.id;

    // Surface-relative, like `toInput` — the canvas sits inside a template with panels and headers,
    // and page coordinates would put every hit test out by however much chrome precedes it.
    const at = (moved: PointerEvent) => {
      const box = surface?.getBoundingClientRect();
      return { x: moved.clientX - (box?.left ?? 0), y: moved.clientY - (box?.top ?? 0) };
    };

    const move = (moved: PointerEvent) => {
      // The same guard the behaviour keeps: a dropped pointer-up would otherwise leave a line
      // following the cursor around the canvas with no way to put it down.
      if (moved.buttons === 0) {
        ctx.drawConnection(null);
        setHovered(null);
        return;
      }
      const world = ctx.toWorld(at(moved));
      ctx.drawConnection(source, world);
      /*
        Marking the card under the line, here, because nothing else can while this gesture runs.

        `onPointerMove` is the only writer of `hovered` and it is bound to `.we-graph__surface`,
        which is a *sibling* of the layer holding the cards and these handles. The press sets pointer
        capture on the handle, so every move that follows is retargeted into that subtree and reaches
        the surface's listener never — the highlight froze wherever it was when the drag began, and
        came back only once the gesture was over and the pointer moved again. Which reads as a drag
        that is not working, since the line is the half that never broke.

        Through `connectionTarget`, so what lights up is what a release would actually connect to:
        the source card is refused, and so is empty canvas. A mark that promised a connection the
        drop then declines is worse than no mark.
      */
      setHovered(connectionTarget(ctx.hitTest(world)[0], source));
    };

    const end = (ended: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      setGesturing(null);
      const [hit] = ctx.hitTest(ctx.toWorld(at(ended)));
      ctx.drawConnection(null);
      // The gesture owned the mark; it does not own what happens next. The surface re-establishes it
      // on the next move, and a drop that opens a dialog leaves no card lit behind it.
      setHovered(null);
      // A release on empty canvas, away from the handle, asks for a new card there: `edgeDrop`.
      // A press that never left the handle is a click, and says nothing.
      if (!hit) {
        const drop = at(ended);
        const start = at(event);
        if (Math.hypot(drop.x - start.x, drop.y - start.y) < 4) return;
        ctx.emit({ type: 'edgeDrop', source: { id: source, kind: 'entity', type: '' }, at: ctx.toWorld(drop) });
        return;
      }
      const target = connectionTarget(hit, source);
      if (!target) return;
      ctx.emit({
        type: 'edgeCreate',
        source: { id: source, kind: 'entity', type: '' },
        target: { id: target, kind: 'entity', type: '' },
      });
    };

    /*
      On `window`, not on the handle — and this is what made the drop do nothing.

      A press sets pointer capture, which *usually* routes the rest of the gesture back to the
      element it started on. Usually is not good enough here: the handle is a node in a list the
      renderer rebuilds, it is inside a subtree whose `:hover` sizing changes the moment the pointer
      leaves it, and capture is released outright if the element goes away. Any of those and the
      `pointerup` lands somewhere with no listener, so the line follows the cursor to another card
      and releasing it does nothing at all — which is exactly the failure, and it is invisible,
      because the half of the gesture that draws worked fine.

      The window sees the release wherever it happens. Capture stays because it keeps the events
      coming while the element does exist, and they bubble up to here either way.
    */
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  /**
   * Which side of a box a point is on, by the direction from its centre.
   *
   * The diagonals divide it, so a card is four triangles rather than four bands — which is what makes
   * a corner unambiguous, and what makes the answer change where the pointer visibly crosses. Scaled
   * by the box's own half-extents first, so a wide card's top is reached by going *up* rather than by
   * getting past its length: unscaled, the north triangle of a 400×100 card is a sliver nobody can
   * aim at.
   *
   * Inside a small middle the answer is nothing, which is how an anchor is cleared: drag the end back
   * onto the card and let go. There has to be some way back, and a fifth region beats a fifth control.
   */
  function sideOf(at: Point, centre: Point, halfWidth: number, halfHeight: number): EdgeSide | '' {
    const dx = (at.x - centre.x) / Math.max(halfWidth, 1);
    const dy = (at.y - centre.y) / Math.max(halfHeight, 1);
    if (Math.hypot(dx, dy) < CLEAR_ANCHOR_WITHIN) return '';
    return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'e' : 'w') : dy >= 0 ? 's' : 'n';
  }

  /**
   * Drag one end of a connection around a node's rim, pinning the side it attaches to.
   *
   * A handle on the line's own endpoint rather than something on the card, because the question is
   * about *this* connection: a card with four connections leaving it has four answers, and a control
   * on the card could only ask one of them.
   *
   * Deliberately not set by which of the four connect dots a connection was dragged out of. Today you
   * grab whichever is nearest and the edge still routes sensibly; pinning that silently would hand
   * people connectors leaving the top of a card and looping around, for having picked the closest
   * handle. Anchoring is its own act, and the dots stay hints.
   *
   * Previewed through the engine's edge overlay rather than by drawing something beside the line, so
   * what moves under the pointer is the connection itself — and the same overlay then holds the
   * answer while the write goes round the data layer and comes back. See `setEdgeOverlay`.
   */
  function beginAnchor(event: PointerEvent, edgeId: string, end: 'source' | 'target') {
    // Nothing to explain once the gesture is under way, and a plate over the drag is in the way.
    setHandleHint(null);
    setGesturing(edgeId);
    // Never reaches the canvas dispatcher: a press here would otherwise also be a press on whatever
    // is under it, which for an endpoint is the node this edge attaches to.
    event.stopPropagation();
    event.preventDefault();
    const edge = engine.store.edge(edgeId);
    if (!edge) return;
    const nodeId = end === 'source' ? edge.source : edge.target;
    // The box the renderer is drawing, not one derived again — a card being dragged carries a live
    // position, and asking the engine's settled one would measure the sides against where it was.
    const entry = nodes().find((row) => row.node.id === nodeId);
    if (!entry) return;
    const box = boxOf(entry);
    const centre = { x: box.x, y: box.y };
    const halfWidth = (box.width ?? entry.visual.size * 2) / 2;
    const halfHeight = (box.height ?? entry.visual.size * 2) / 2;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);

    const field = end === 'source' ? 'sourceAnchor' : 'targetAnchor';
    // The end that is staying put: what a re-attachment must not land on, since a connection from a
    // card to itself is not a thing the graph can draw or the data can hold. `connectionTarget`'s rule.
    const opposite = end === 'source' ? edge.target : edge.source;
    const at = (moved: PointerEvent) => {
      const surfaceBox = surface?.getBoundingClientRect();
      return engine.viewport.toWorld({
        x: moved.clientX - (surfaceBox?.left ?? 0),
        y: moved.clientY - (surfaceBox?.top ?? 0),
      });
    };
    let side: EdgeSide | '' = '';
    let landing: string | null = null;
    /** Whether the pointer is somewhere a release would attach to — see the note in `move`. */
    let armed = false;

    /*
      Merge into whatever the draft already holds, and drop the loose point.

      Merged rather than replaced so pinning one end and then the other does not lose the first end's
      preview while its write is still in flight; and the loose point is cleared in the same write,
      because it only ever describes a pointer that is still down. Left behind, it would outrank the
      side that was just chosen and hold the end at the last place the cursor was.
    */
    const draft = (patch: Record<string, GraphValue>) => {
      setAnchorDraft((previous) => {
        const held = previous?.id === edgeId ? { ...previous.patch } : {};
        delete held[`${end}X`];
        delete held[`${end}Y`];
        return { id: edgeId, patch: { ...held, ...patch } };
      });
    };

    const move = (moved: PointerEvent) => {
      if (moved.buttons === 0) return;
      const world = at(moved);
      /*
        Over another card, this stops being an anchor drag and becomes a re-attachment.

        The standard behaviour everywhere connectors exist, and the handle was already tracking the
        pointer — it simply ignored everything outside its own card. Back over its own card, or over
        nothing, it is an anchor drag again.
      */
      const over = connectionTarget(engine.index.hitTest(world)[0], opposite);
      landing = over && over !== nodeId ? over : null;
      // The candidate says so by lighting up — the mark a card already carries for being under the
      // pointer, so there is nothing new to learn and nothing new to draw.
      setHovered(landing);
      side = sideOf(world, centre, halfWidth, halfHeight);
      /*
        Loose between the cards, snapped once it is over one — and that is the whole gesture.

        Free movement is what makes a drag feel like a drag rather than a five-way switch, and it is
        also what leaves somebody guessing: a line ending under the cursor says nothing about where
        it would attach if they let go. So the two are split by where the pointer is. Over open
        canvas the end follows it exactly. Over a card — its own or another — it jumps to where a
        release would actually put it and stays there while the pointer moves around inside, which is
        the answer to "is it safe to drop here", drawn as the thing itself rather than as a marker
        beside it.

        Its own card gets a margin, because the sides are *outside* the box: without one the snap
        would only arm once the cursor was over the card body, past the anchors it is aiming at.
        Another card does not, since being over it is what a re-attachment already means on release —
        one rule, so the preview cannot promise what the drop refuses.
      */
      const margin = ANCHOR_SNAP_REACH / engine.viewport.get().zoom;
      const onOwn =
        Math.abs(world.x - centre.x) <= halfWidth + margin && Math.abs(world.y - centre.y) <= halfHeight + margin;
      armed = Boolean(landing) || onOwn;
      const snapped = landing ? { [end]: landing, [field]: '' } : onOwn ? { [end]: '', [field]: side } : null;
      /*
        Off every card the end is held loose and nothing is pinned yet — including the anchor, which
        is why the previous field is left alone rather than written from `side`. `sideOf` answers for
        any point on the canvas, so writing it here would pin a side from a cursor nowhere near the
        card and undo the snap the moment the pointer left it.
      */
      draft(snapped ?? { [end]: '', [`${end}X`]: world.x, [`${end}Y`]: world.y });
    };

    const finish = () => {
      // On `window` for the reason `beginConnect`'s listeners are: capture is released outright if
      // the element goes away, and this one is inside a list the renderer rebuilds on every reroute —
      // which this gesture causes on every frame of itself.
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      setGesturing(null);
      setHovered(null);
      const behind = edge.reifiedAs ? parseAddress(edge.reifiedAs) : null;
      const connection = isRecordAddress(behind) ? { recordId: behind.id, recordType: behind.type } : {};
      const arrived = landing ? parseAddress(landing) : null;
      /*
        A re-attachment rewrites the *claim*; an anchor rewrites how one canvas draws it.

        Two scopes on one gesture, decided by where it was let go, and worth being explicit about:
        "this connection actually goes there" is an edit to what the relationship asserts, so it
        changes on every canvas and for everyone. Where it *attaches* is this canvas's business alone.
      */
      if (landing && arrived?.kind === 'entity' && arrived.id && props.onEdgeRetarget) {
        // The end settles onto the card it was dropped on, and the preview holds it there until the
        // write comes back round the data layer as an edge attached somewhere else.
        draft({ [end]: landing, [field]: '' });
        props.onEdgeRetarget({
          id: edgeId,
          end,
          ...connection,
          nodeId: arrived.id,
          // Empty rather than absent for an address that named no type — the store needs a type to
          // write beside the endpoint, and a missing one is a refusal it can make for itself.
          nodeType: arrived.type ?? '',
        });
        return;
      }
      /*
        Let go where nothing was offered, and nothing happens.

        The release has to agree with what the drag was showing. Off every card the end was drawn
        loose under the cursor, promising nothing — and `sideOf` answers for any point on the canvas,
        so anchoring anyway would pin a side chosen by a cursor nowhere near the card, which is a
        decision nobody made. So the preview is dropped and the line goes back to what is stored.

        This is also the exit from the gesture: pull the end off into open space and let go.
      */
      if (!armed) {
        setAnchorDraft((previous) => {
          if (previous?.id !== edgeId) return previous;
          const held = { ...previous.patch };
          for (const key of [end, field, `${end}X`, `${end}Y`]) delete held[key];
          return { id: edgeId, patch: held };
        });
        return;
      }
      /*
        Otherwise it was an anchor drag — including a drop on another card that nothing is listening
        for. A canvas that has not wired re-attachment would otherwise swallow the gesture whole,
        leaving the end previewed on a card it never moved to, so the preview is withdrawn here
        rather than left for a write that is not coming.
      */
      draft({ [end]: '', [field]: side });
      props.onEdgeAnchor?.({ id: edgeId, end, side, ...connection });
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }

  /**
   * Drag a point on a connection, adding one where there was none.
   *
   * `index` is where the point sits in the stored list; `insert` says whether the press was on an
   * existing point or on the line between two, which is how a route grows without a separate "add a
   * point" mode. Miro's gesture, and the reason it needs no instruction: the line is the control.
   *
   * Previewed through the same edge overlay the anchors use, so what moves under the pointer is the
   * connection itself and the shape holds while the write goes round the data layer.
   *
   * **Dropped back onto the line it came from, a point is removed.** An added bend has to be
   * removable by the gesture that made it, or the only way back from a mis-click is a menu; and
   * "this point is doing nothing" is a thing the shape already says, which is why the test is
   * geometric rather than a modifier key. Double-clicking one removes it too — see the markup.
   */
  function beginWaypoint(event: PointerEvent, edgeId: string, index: number, insert: boolean) {
    // Nothing to explain once the gesture is under way, and a plate over the drag is in the way.
    setHandleHint(null);
    setGesturing(edgeId);
    event.stopPropagation();
    event.preventDefault();
    const edge = engine.store.edge(edgeId);
    if (!edge) return;
    const patch = engine.edgeOverlayFor(edgeId);
    // The frame a point is stored in, resolved the way the router resolves it — an end whose
    // re-attachment has not come back from the data layer yet is where the overlay says, not where
    // the store does, and reading past that would place the point against the wrong two ends.
    const source = endOf(patch, 'source', edge.source);
    const target = endOf(patch, 'target', edge.target);
    const from = source.loose ?? engine.getPositions().get(source.node);
    const to = target.loose ?? engine.getPositions().get(target.node);
    if (!from || !to) return;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);

    const stored = waypointsOf({ ...edge.data, ...patch });
    const at = (moved: PointerEvent) => {
      const surfaceBox = surface?.getBoundingClientRect();
      return engine.viewport.toWorld({
        x: moved.clientX - (surfaceBox?.left ?? 0),
        y: moved.clientY - (surfaceBox?.top ?? 0),
      });
    };
    let points = stored;
    let removing = false;

    const move = (moved: PointerEvent) => {
      if (moved.buttons === 0) return;
      const world = at(moved);
      const next = [...stored];
      const point = waypointFromWorld(world, { x: from.x, y: from.y }, { x: to.x, y: to.y });
      if (insert) next.splice(index, 0, point);
      else next[index] = point;
      /*
        Back on the line, and it goes.

        Measured against the shape the remaining points make, rather than against the straight chord:
        on a line already bent twice, "on the line" means on the curve its neighbours draw, which is
        nowhere near the chord. With no points left it *is* the chord — an approximation of the
        derived curve, which is close enough for a ten-pixel tolerance and is exact at both ends.

        Only for a point that already existed: an insert that never left the line simply never
        becomes one, so there is nothing to undo.
      */
      removing = !insert && nearRoute(next, index, world, { x: from.x, y: from.y }, { x: to.x, y: to.y });
      points = removing ? next.filter((_, at) => at !== index) : next;
      setAnchorDraft({ id: edgeId, patch: { waypoints: JSON.stringify(points) } });
    };

    const finish = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      setGesturing(null);
      // A press that never moved is not an edit. Without this, clicking a handle to look at it
      // would write the route back unchanged and cost a round trip for nothing.
      if (points === stored) return;
      const behind = edge.reifiedAs ? parseAddress(edge.reifiedAs) : null;
      props.onEdgeReroute?.({
        id: edgeId,
        points,
        ...(isRecordAddress(behind) && { recordId: behind.id, recordType: behind.type }),
      });
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }

  /**
   * The grips on one route: a filled one per waypoint, a hollow one in each gap between them.
   *
   * `index` is where a drag would write into the stored list, which is the same number for both
   * kinds — a point at index *i* is replaced, and a gap at index *i* is inserted before it. That is
   * what lets one gesture serve moving and adding.
   *
   * The gaps are placed on the drawn route rather than half-way between the points, so a hollow grip
   * sits on the line somebody is looking at. `polyline` samples whatever shape this is, so the same
   * arithmetic serves a spline, a polyline and an orthogonal route.
   */
  function waypointHandles(edgeId: string, route: EdgeGeometry): { index: number; at: Point; insert: boolean }[] {
    const edge = engine.store.edge(edgeId);
    if (!edge) return [];
    /*
      Resolved through `endOf`, exactly as the router resolves them.

      A waypoint is stored in the edge's own frame, so placing one means knowing where that frame's
      two ends are — and while an end is being dragged, they are not where the store says. Reading
      the settled positions left the grips frozen at the old endpoints while the line they belong to
      moved with the pointer, which is the whole reason this resolution lives in the core.
    */
    const patch = engine.edgeOverlayFor(edgeId);
    const source = endOf(patch, 'source', edge.source);
    const target = endOf(patch, 'target', edge.target);
    const from = source.loose ?? engine.getPositions().get(source.node);
    const to = target.loose ?? engine.getPositions().get(target.node);
    if (!from || !to) return [];
    const points = waypointsOf({ ...edge.data, ...patch });
    const world = points.map((point) => waypointToWorld(point, { x: from.x, y: from.y }, { x: to.x, y: to.y }));
    const handles = world.map((at, index) => ({ index, at, insert: false }));
    /*
      One offer per gap — before the first point, between each pair, and after the last — placed by
      measuring where the existing points fall along the drawn line rather than by dividing it into
      equal lengths. `bendPoints` carries the reasoning; the short of it is that a point sits
      wherever somebody put it, so the k-th equal division is not the k-th gap, and an offer drawn in
      the wrong gap splices its new point at an index the pointer was never near.
    */
    const gaps = bendPoints(polyline(route), world).map((at, index) => ({ index, at, insert: true }));
    return [...handles, ...gaps];
  }

  /** Take one point out of a route — the double-click path. See `beginWaypoint` for the other. */
  function removeWaypoint(edgeId: string, index: number) {
    const edge = engine.store.edge(edgeId);
    if (!edge) return;
    const points = waypointsOf({ ...edge.data, ...engine.edgeOverlayFor(edgeId) }).filter((_, at) => at !== index);
    setAnchorDraft({ id: edgeId, patch: { waypoints: JSON.stringify(points) } });
    const behind = edge.reifiedAs ? parseAddress(edge.reifiedAs) : null;
    props.onEdgeReroute?.({
      id: edgeId,
      points,
      ...(isRecordAddress(behind) && { recordId: behind.id, recordType: behind.type }),
    });
  }

  /**
   * Where a card's connect dot sits in the world, for the tooltip to point at.
   *
   * Derived here rather than measured, because the dot is placed by CSS — `left`/`top` off the
   * node's own box plus a reach in screen pixels — and asking the DOM for it would mean reading a
   * layout back out of the thing that just wrote it. The same two numbers, said once more.
   */
  function connectDotAt(entry: { node: GraphNode }, edge: 'n' | 'e' | 's' | 'w'): Point {
    const row = nodes().find((candidate) => candidate.node.id === entry.node.id);
    const box = row ? boxOf(row) : { x: 0, y: 0, width: 0, height: 0 };
    const half = { x: (box.width ?? 0) / 2, y: (box.height ?? 0) / 2 };
    // `--reach` in the stylesheet, in screen pixels, so it is divided by the camera exactly as the
    // dot itself is. One number in two places is a drift waiting to happen; it is small enough that
    // a tooltip a few pixels out is invisible, and naming it here is what makes that a decision.
    const reach = CONNECT_DOT_REACH / zoom();
    return {
      x: box.x + (edge === 'e' ? half.x + reach : edge === 'w' ? -(half.x + reach) : 0),
      y: box.y + (edge === 's' ? half.y + reach : edge === 'n' ? -(half.y + reach) : 0),
    };
  }

  /** Whether a point has been dropped back onto the route its neighbours would draw without it. */
  function nearRoute(points: EdgeWaypoint[], index: number, world: Point, from: Point, to: Point): boolean {
    const without = points.filter((_, at) => at !== index);
    const through = [from, ...without.map((point) => waypointToWorld(point, from, to)), to];
    const route = { id: '', from: through[0], to: through[through.length - 1], curve: 'smooth' as const, mid: world };
    const shape = without.length ? { ...route, segments: splineThrough(through) } : route;
    return distanceToEdge(world, shape) <= REMOVE_WAYPOINT_WITHIN / engine.viewport.get().zoom;
  }

  function beginResize(
    event: PointerEvent,
    entry: {
      node: GraphNode;
      at: { x: number; y: number };
      visual: { shape: string; cardShape?: string; width?: number; height?: number };
    },
    grip: Grip,
  ) {
    // Never reaches the canvas dispatcher, which would read the same press as the start of a drag —
    // the node under the handle is the node being resized, so both gestures would run at once.
    event.stopPropagation();
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture?.(event.pointerId);
    const from = { x: event.clientX, y: event.clientY };
    const width = entry.visual.width ?? DEFAULT_CARD_WIDTH;
    const height = entry.visual.height ?? DEFAULT_CARD_HEIGHT;

    const move = (moved: PointerEvent) => {
      moved.stopPropagation();
      // Screen pixels over zoom: the card is measured in world units, so a drag at 2x has to move it
      // half as far or the card runs away from the pointer.
      const scale = zoom() || 1;
      const delta = { x: (moved.clientX - from.x) / scale, y: (moved.clientY - from.y) / scale };
      // Held to the shape's own proportions while the key is down — a circle, a square, a regular
      // hexagon — see `shapeRatio`.
      const next = resizeBox({ at: entry.at, width, height }, grip, delta, MIN_CARD, {
        ...(moved.ctrlKey ? { ratio: shapeRatio(entry.visual) } : {}),
      });
      setResizing({ id: entry.node.id, x: next.at.x, y: next.at.y, width: next.width, height: next.height });
    };
    const end = (ended: PointerEvent) => {
      ended.stopPropagation();
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      const box = resizing();
      setResizing(null);
      if (!box) return;
      /*
        Hold the card where the drag left it, exactly as dropping one does.

        Resizing from an edge moves the centre, and the engine still has the old one — so without
        this the card would jump back on the next refresh and creep to its new position only when the
        write came round. `drag-node` pins on drop for the same reason; a pin survives a refresh,
        which is what makes both gestures land where the pointer left them.
      */
      engine.behaviourContext().pin(entry.node.id, { x: box.x, y: box.y });
      const at = parseAddress(entry.node.id);
      props.onNodeResize?.({
        id: entry.node.id,
        x: Math.round(box.x),
        y: Math.round(box.y),
        width: Math.round(box.width),
        height: Math.round(box.height),
        ...(isRecordAddress(at) && { recordId: at.id, recordType: at.type }),
      });
    };

    // On the handle rather than the window: the pointer is captured to it, so it sees the whole drag
    // wherever the cursor goes, and nothing else on the page has to be listened to.
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  /**
   * Where and how big a card is drawn right now — the live drag where there is one, otherwise what
   * the engine and the style rules resolved.
   *
   * Position comes through here too because a resize that anchors one edge moves the centre, so the
   * transform and the size have to be read from the same place or the card would grow around a point
   * it is no longer centred on.
   */
  function boxOf(entry: {
    node: GraphNode;
    at: { x: number; y: number };
    visual: { width?: number; height?: number };
  }) {
    const live = resizing();
    if (live && live.id === entry.node.id) return live;
    return { x: entry.at.x, y: entry.at.y, width: entry.visual.width, height: entry.visual.height };
  }

  /**
   * Where a node is and how large, as the style both its own element and its chrome's are placed by.
   *
   * One function for the two because the chrome is a separate element now (see the layer after the
   * nodes), and a handle positioned from a second copy of this arithmetic would drift off its card
   * the first time one of the copies changed — during a resize, say, which is exactly when both are
   * being read every frame.
   */
  function anchorStyle(entry: NodeEntry, fold = 1): JSX.CSSProperties {
    const box = boxOf(entry);
    return {
      /*
        Scaled about the node's own point, which is the card's centre, so a card folding away shrinks
        into itself rather than towards its top-left corner — and after the translate, so it shrinks
        where it currently *is* rather than being pulled towards the origin as it goes.

        Left out entirely at full size: `scale(1)` composites the same as no scale, but writing it
        would put every card in the graph on a path the browser treats as animated.
      */
      transform: fold < 1 ? `translate(${box.x}px, ${box.y}px) scale(${fold})` : `translate(${box.x}px, ${box.y}px)`,
      '--node-width': `${box.width ?? entry.visual.size * 2}px`,
      '--node-height': `${box.height ?? entry.visual.size * 2}px`,
    };
  }

  /**
   * The box round everything selected, in world units — centre and size, as a node reports itself.
   *
   * Deliberately the same shape a node's own box has, so the frame and its bar are placed by
   * `anchorStyle` and by exactly the stylesheet rules that place a card's. The bar then sits the
   * same distance above a selection as it does above one card and scales with the camera the same
   * way, with no second copy of that placement to drift out of step with the first.
   *
   * Measured through `boxOf`, so a card mid-resize contributes the size it is being dragged to
   * rather than the one the data still holds.
   *
   * Declared here rather than beside `selectedRows` because `createMemo` runs its body eagerly, and
   * `boxOf` reads the `resizing` signal declared above this line — see the note in `mount.test.tsx`
   * about the last memo that reached backwards.
   */
  const selectionBox = createMemo(() => {
    const rows = selectedRows();
    if (rows.length < 2) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const { entry } of rows) {
      const box = boxOf(entry);
      const halfWidth = (box.width ?? entry.visual.size * 2) / 2;
      const halfHeight = (box.height ?? entry.visual.size * 2) / 2;
      minX = Math.min(minX, box.x - halfWidth);
      minY = Math.min(minY, box.y - halfHeight);
      maxX = Math.max(maxX, box.x + halfWidth);
      maxY = Math.max(maxY, box.y + halfHeight);
    }
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, width: maxX - minX, height: maxY - minY };
  });

  /**
   * The selection frame, dressed as a node so `anchorStyle` can place it.
   *
   * A synthetic entry rather than a second placement path: everything downstream — the transform,
   * `--node-width`, `--node-height`, the bar's lift — is written against a `NodeEntry`, and giving
   * the frame its own arithmetic would mean maintaining the two in step forever.
   */
  const selectionEntry = createMemo(() => {
    const box = selectionBox();
    if (!box) return null;
    return {
      node: { id: SELECTION_FRAME_ID, kind: 'selection', type: '' },
      at: { x: box.x, y: box.y },
      visual: { shape: 'rect', size: 0, width: box.width, height: box.height },
    } as unknown as NodeEntry;
  });

  /** This graph's endpoint grips, at the camera's scale — see `edgeEndAt`. */
  const edgeEndUnder = (at: Point): string | null =>
    /*
      A bundle has no ends to take hold of.

      It stands for several connections at once, so there is nothing an anchor or a re-attachment
      could be *about* — and the grips are the one part of the edge chrome that is geometric rather
      than driven by the selection, so without this a fold's summary line handed out handles that
      would report a route against an id no record has.
    */
    props.onEdgeAnchor
      ? edgeEndAt(
          at,
          edges().filter((entry) => entry.edge.type !== FOLD_BUNDLE),
          HANDLE_HIT_R / zoom(),
        )
      : null;

  /** Whether a right-drag from a card draws a connection here — the `connect-nodes` quick form. */
  const rightDragConnects = createMemo(() =>
    (props.behaviours ?? []).some(
      (spec) =>
        typeof spec === 'object' &&
        spec?.type === 'connect-nodes' &&
        (spec.options as { button?: string } | undefined)?.button === 'secondary',
    ),
  );

  function dispatch(phase: Parameters<typeof dispatchPointer>[1], event: PointerEvent | WheelEvent | MouseEvent) {
    dispatchPointer(behaviours(), phase, toInput(event), engine.behaviourContext());
  }

  /**
   * The delete key, on whatever is selected.
   *
   * The graph's only keyboard, and it is deliberately one key. A canvas is operated by pointing at
   * it; what a keyboard buys here is the accelerator for the one action whose alternative — reach
   * for the panel, find the control — is disproportionate to how often it is wanted.
   *
   * **On the surface rather than on `window`.** The alternative was tempting and wrong: a document
   * listener would fire while somebody is typing a label into the inspector beside the canvas, so a
   * Backspace mid-word would delete the record the word is about. Guarding that by sniffing
   * `event.target` for editability is a list of element names that is wrong the first time a control
   * puts its input in a shadow root. Focus is the question actually being asked — is the canvas what
   * the keyboard is aimed at — so focus is what answers it.
   *
   * The listener writes nothing. See `onDeleteSelection` for why the graph reports rather than acts.
   */
  /**
   * An element that owns its own text input — the same test `we-sortable` makes, for the same reason.
   *
   * The keys below are bound on the graph's **root**, which contains the chrome as well as the hit
   * surface (see the note there), and some of that chrome types: a colour control's hex field is an
   * `input` inside a popup inside the selected card's bar. Without this, backspacing a wrong digit
   * would delete the card the colour is being chosen for.
   *
   * `composedPath` rather than `target`, because a field inside a primitive's shadow root reports
   * the host element as the target and the field itself only in the path.
   */
  const typingIn = (event: KeyboardEvent): boolean =>
    event.composedPath().some((node) => {
      if (!(node instanceof HTMLElement)) return false;
      return (
        node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT' || node.isContentEditable
      );
    });

  function onKeyDown(event: KeyboardEvent) {
    if (typingIn(event)) return;
    /*
      Escape, reported for the interface to put something away — an inspector beside the canvas.
      Skipped while typing (above), so Escape in the chrome's own field is that field's.
    */
    if (event.key === 'Escape') {
      const report = props.onEscape;
      if (!report) return;
      event.preventDefault();
      report();
      return;
    }
    /*
      Undo and redo, on the surface for exactly the reason delete is.

      A document-level listener would revert a card move while somebody is typing a label into the
      inspector beside the canvas — the keystroke belongs to whatever has focus, and focus is the
      only thing that can answer which of the two the reader meant. The cost is real and worth
      stating: undo works while the canvas has focus and not while the inspector does. The
      alternative silently steals the key from every text field on the page.

      Both spellings of redo, because both are in use: Ctrl+Shift+Z everywhere, and Ctrl+Y on
      Windows, where a good many people will only ever try that one.
    */
    if ((event.ctrlKey || event.metaKey) && (event.key === 'z' || event.key === 'Z' || event.key === 'y')) {
      const redoing = event.key === 'y' || event.shiftKey;
      const report = redoing ? props.onRedo : props.onUndo;
      if (!report) return;
      event.preventDefault();
      report();
      return;
    }

    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    const report = props.onDeleteSelection;
    if (!report) return;

    /*
      The edge first, and then the nodes — never both.

      `selectEdge` clears the node selection and `select` clears the edge, so at most one of these is
      ever non-empty. Asking in this order is belt and braces rather than a rule: if that invariant
      ever broke, deleting the line somebody can see handles is the less surprising of the two.
    */
    const edgeId = engine.getSelectedEdge();
    if (edgeId) {
      const edge = engine.store.edge(edgeId);
      // The record behind the line, as `edgeClick` resolves it. Absent on an ordinary edge, which
      // stands for a declared relation and has no record to delete — the payload then carries a
      // count and no ids, and the interface says so rather than removing something else.
      const behind = edge?.reifiedAs ? parseAddress(edge.reifiedAs) : null;
      event.preventDefault();
      report({
        count: 1,
        kind: 'edge',
        ...(isRecordAddress(behind) && { recordId: behind.id, recordType: behind.type }),
      });
      return;
    }

    const ids = engine.getSelection();
    if (!ids.length) return;
    // Only an entity node stands for a record. A property, a literal or a synthetic cluster has
    // nothing to delete, so it is left out of `records` rather than reported as an empty one.
    const records = selectedRecords();
    event.preventDefault();
    report({
      count: ids.length,
      kind: 'node',
      // Still filled for a selection of one, which is what every existing consumer reads.
      ...(ids.length === 1 ? records[0] : undefined),
      ...(records.length ? { records } : {}),
    });
  }

  /**
   * A press on a card, remembered in case the drag that follows turns out to be a carry.
   *
   * Nothing is begun here. Most presses are clicks and most drags are ordinary moves, so the session
   * waits until the pointer has actually travelled — see `carryTo`.
   */
  function armCarry(event: PointerEvent): void {
    carrying = null;
    carriedAway = false;
    // The primary button only: a right-drag from a card is a connection, not a card being carried off.
    if (!props.carry || engine.isLocked() || event.button !== 0) return;
    const [hit] = engine.index.hitTest(engine.viewport.toWorld(toInput(event).at));
    if (!hit) return;
    const ids = draggedBy(hit);
    const items = itemsFor(ids);
    // Nothing a receiver could be given — a property node, a cluster, a literal — is not a carry.
    if (!items.length) return;
    const home = ids.flatMap((id) => {
      const at = engine.getPositions().get(id);
      return at ? [{ id, at: { x: at.x, y: at.y } }] : [];
    });
    carrying = { items, home, began: false };
  }

  /** Feed the session while a card drag is running, beginning one the first time it has moved. */
  function carryTo(event: PointerEvent): void {
    if (!carrying || !surface) return;
    // No button held means no drag — the same guard the behaviours carry, for the same dropped
    // pointer-up that leaves a gesture latched.
    if (event.buttons === 0) {
      dragSession.cancel();
      carrying = null;
      return;
    }
    const point = { x: event.clientX, y: event.clientY };
    if (!carrying.began) {
      carrying.began = true;
      dragSession.begin({
        payload: { items: carrying.items, effect: 'copy' },
        pointer: point,
        // Nothing drawn: the card itself is already following the cursor. See the note on `carrying`.
        ghost: { kind: 'none' },
        // The graph, so the graph's own drop zone refuses this drag — see the note on `carrying`.
        from: surface,
        release: () => {
          carrying = null;
        },
      });
      return;
    }
    dragSession.move(point);
  }

  /**
   * The release: did a zone take the cards, or was this an ordinary move?
   *
   * `copy`, whichever it was. The cards go back where they started rather than off the canvas,
   * because nothing here knows what the receiver did with what it was given — and taking a card off
   * a canvas on the strength of a drop that may have been refused is the one outcome worth refusing
   * to risk. A Pocket that gathered it now holds a reference; the canvas is unchanged.
   */
  function endCarry(event: PointerEvent): void {
    const held = carrying;
    carrying = null;
    if (!held?.began) return;
    carriedAway = dragSession.drop({ x: event.clientX, y: event.clientY });
    if (!carriedAway) return;
    for (const { id, at } of held.home) engine.pin(id, at);
  }

  /**
   * The last world point reported to `onPointerAt`, and whether a report is already queued.
   *
   * Coalesced to one per animation frame because a pointer fires far more often than a screen
   * changes — on a high-rate mouse, several times per frame — and a consumer that has to sample it
   * itself is a consumer doing the host's job. The *latest* position is sent when the frame comes, so
   * nothing is averaged and nothing lags.
   */
  let pointerFrame: number | null = null;
  let pointerAt: { x: number; y: number } | null = null;

  function reportPointer(at: { x: number; y: number } | null) {
    if (!props.onPointerAt) return;
    pointerAt = at;
    if (pointerFrame !== null) return;
    pointerFrame = requestAnimationFrame(() => {
      pointerFrame = null;
      props.onPointerAt?.(pointerAt);
    });
  }

  onCleanup(() => {
    if (pointerFrame !== null) cancelAnimationFrame(pointerFrame);
  });

  /** A card pressed without a pointer (`pressableCards`): what `select` does with a click. */
  function pressCard(id: string): void {
    follow.stop();
    engine.select([id]);
    engine.emit({ type: 'nodeClick', node: { id, kind: 'entity', type: '' } });
  }

  function onPointerMove(event: PointerEvent) {
    carryTo(event);
    dispatch('onPointerMove', event);
    // Hover is read straight off the index rather than from DOM enter/leave, so it behaves the same
    // whether the node is an element or a painted shape.
    const at = engine.viewport.toWorld(toInput(event).at);
    reportPointer(at);
    const [hit] = engine.index.hitTest(at);
    if (hit !== hovered()) setHovered(hit ?? null);
    /*
      Edges are hovered too, and nodes win — the same rule picking follows.

      Worth more here than on a node: a node is a shape you can see the boundary of, and an edge is a
      two-pixel line whose clickable width is a tolerance nobody can see. Without a hover mark the
      only way to find out whether you are on the line is to click and see what opens.
    */
    const edge = hit ? edgeEndUnder(at) : engine.hitTestEdge(at);
    if (edge !== hoveredEdge()) setHoveredEdge(edge);
  }

  /*
    The graph as a drop target, for whatever the app's drag session carries.

    Registered here rather than by wrapping the graph in a `we-drop-zone`, because the zone hands
    its receiver a client point and a canvas needs a world one — and only this component holds the
    camera. Only while `onDrop` is bound: a graph nobody asked to receive drops should not light up
    as a target when something is carried past it. The session decides the innermost zone and fires
    exactly once, so a drop on a card lands on the canvas beneath it at the card's point, which is
    the right reading — the card was never the destination.
  */
  onMount(() => {
    if (!props.onDrop || !surface) return;
    const el = surface;
    const unregister = dragSession.registerZone({
      el,
      label: 'the canvas',
      onDrop: ({ payload, point }) => {
        const box = el.getBoundingClientRect();
        const world = engine.viewport.toWorld({ x: point.x - box.left, y: point.y - box.top });
        for (const item of payload.items) {
          props.onDrop?.({
            entity: item.ref.entity,
            id: item.ref.id,
            ...(item.ref.dataset ? { dataset: item.ref.dataset } : {}),
            ...(item.within ? { within: item.within } : {}),
            ...(item.preview ? { preview: item.preview } : {}),
            label: item.label,
            x: world.x,
            y: world.y,
          });
        }
      },
    });
    onCleanup(unregister);
  });

  return (
    <div
      class="we-graph"
      ref={surface}
      /*
        The keyboard, on the **root** rather than on the hit surface.

        `.we-graph__surface` is a self-closing element: the node layer, every card's chrome and the
        selection's own bar are *siblings* of it, not descendants. So a press on any of them — a bin
        in a card's bar, a swatch, the selection's controls — moved focus outside the surface, and a
        key pressed afterwards bubbled to this root and reached nothing. Delete had that from the
        start; undo inherited it, and it reads as a key that is simply not wired up.

        The root still answers the question the surface was chosen to answer — is the keyboard aimed
        at this graph, or at the inspector beside it — and it now covers the graph's own furniture
        as well, which was always part of the graph. `typingIn` guards the one thing that moves in
        with it: chrome that takes text.
      */
      onKeyDown={onKeyDown}
      /*
        The graph never scrolls: its camera pans. But the browser scrolls the nearest box to show a
        focused element, `overflow: hidden` or not, so tabbing to a card out of view scrolled this
        root and carried the legend and controls away with it. A card's `onFocus` pans the camera to
        it; this takes the browser's scroll back.
      */
      onScroll={(event) => {
        event.currentTarget.scrollTop = 0;
        event.currentTarget.scrollLeft = 0;
      }}
      /*
        The pointer left the graph, so there is nothing to report about it.

        On the **root**, not on `.we-graph__surface`, for the reason the keyboard is: the node layer,
        every card's chrome and the selection's bar are siblings of the hit surface rather than
        descendants, so a pointer moving from the canvas onto a card's own controls *leaves* the
        surface without leaving the graph. Bound there, a peer's cursor would blink out every time
        they passed over a card.
      */
      onPointerLeave={() => reportPointer(null)}
      style={{
        width: props.width ?? '100%',
        height: props.height ?? '100%',
        /*
          `page`, the role, not `neutral-0`, the step.

          A graph fills its route, so its ground is the route's ground — and every consumer takes
          this default, which meant every canvas in the app painted one step off whatever the
          template around it painted. On the workshop template that put the canvas visibly darker
          than the tasks and events routes beside it, because a scale position follows the theme's
          polarity and `neutral-0` is the *darkest* end in a dark theme where `page` is not.

          A step cannot follow what a theme decides a page is, and the contrast corrections at apply
          time skip it entirely. `role-audit` exists to catch exactly this and structurally cannot
          see it here: it walks composed schema trees, and this is a component's own style.
        */
        'background-color': color(props.bg, 'page'),
        ...backdrop(),
      }}
    >
      {/*
        The canvas hit target. Every gesture is handled here, not on the root — see the note in the
        stylesheet for why that is what lets the chrome be an ordinary sibling rather than something
        each overlay has to opt out of.
      */}
      <div
        class="we-graph__surface"
        /*
          Whether the focus the surface holds came from a press — see `:focus-visible` in the
          stylesheet for why that is decided here rather than left to the browser.

          Cleared on blur, so reaching the canvas again by tabbing shows the ring.
        */
        classList={{ 'we-graph__surface--pointer-focus': pointerFocused() }}
        onBlur={() => setPointerFocused(false)}
        /*
          Focusable only where a key is bound to something — see `onDeleteSelection` and `onUndo`.

          A graph with no answer for any of them has no reason to be a tab stop, and making every one
          of them focusable would add a stop to every page holding a map, for a focus that does
          nothing. `0` rather than `-1` so the keyboard can reach it at all: a canvas only a mouse can
          focus is a canvas only a mouse can delete from.
        */
        tabIndex={props.onDeleteSelection || props.onUndo || props.onRedo || props.onEscape ? 0 : undefined}
        onPointerDown={(event) => {
          (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
          /*
            Pointing at the canvas is aiming the keyboard at it — which is also what takes focus off
            whatever field was being typed into, correctly: the press was on the canvas.

            `preventScroll`, because focusing an element scrolls it into view by default and this one
            fills its container. In a template where the graph sits below the fold, a click on a card
            would otherwise jump the page.
          */
          setPointerFocused(true);
          // Somebody is moving the canvas themselves: a focus being followed lets go.
          follow.stop();
          (event.currentTarget as HTMLElement).focus?.({ preventScroll: true });
          armCarry(event);
          dispatch('onPointerDown', event);
        }}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => {
          /*
            The session is asked **before** the behaviours are.

            `drag-node` emits `nodeDragEnd` on this dispatch, and whether that drop should be written
            depends on whether a zone just took the cards. Asking first sets the flag the event
            handler reads; asking after would report a position for a card that is about to go back
            where it came from.
          */
          endCarry(event);
          dispatch('onPointerUp', event);
        }}
        // Without this a gesture interrupted by the browser leaves whichever behaviour was tracking it
        // latched onto a node.
        onPointerCancel={(event) => {
          dragSession.cancel();
          carrying = null;
          dispatch('onPointerCancel', event);
        }}
        onDblClick={(event) => dispatch('onDoubleClick', event)}
        /*
          The browser's own menu, kept off a card while a right-drag there means something — see
          `connect-nodes`'s `button`. Only on a card, so the canvas around them keeps it.
        */
        onContextMenu={(event) => {
          if (!rightDragConnects()) return;
          const [hit] = engine.index.hitTest(engine.viewport.toWorld(toInput(event).at));
          if (hit) event.preventDefault();
        }}
        onWheel={(event) => {
          event.preventDefault();
          follow.stop();
          dispatch('onWheel', event);
        }}
      />

      {/*
        `--stale` while a reload runs, because what is drawn is the graph being replaced.

        `start` clears the store and only notifies once it has finished, so every node here belongs to
        the canvas that was open a moment ago. Fading them says which of the two the spinner is about
        — without it, a centred "Loading graph…" over a perfectly crisp canvas reads as though *that*
        canvas is what is arriving.
      */}
      <div
        classList={{
          'we-graph__layer': true,
          'we-graph__layer--stale': status().reloading,
        }}
        style={{
          transform: transform(),
          /*
            Load-bearing, and inline so it cannot be lost to a stale stylesheet.

            The layer is a viewport-sized box that sits *above* the hit surface, and the camera
            translates it — so with `pointer-events: auto` it silently covers whichever region it has
            been moved over, and gestures there never reach the surface underneath. That showed up as
            a dead quadrant of the canvas once handlers moved off the root.

            Everything the layer contains is already `pointer-events: none`, and picking is geometry
            the engine owns, so the layer never needs events at all.
          */
          'pointer-events': 'none',
          // Published so anything that must keep a constant on-screen size can divide by it in CSS,
          // rather than every such element needing its own reactive computation in JS.
          '--graph-zoom': String(zoom()),
        }}
      >
        {/*
          The areas the layout named, behind everything.

          First in document order, so a card always covers its region rather than the other way round —
          a region is *about* the cards in it, exactly as a decoration is about the canvas. It is inside
          the camera's layer, so it pans and zooms with the drawing for nothing.

          The caption is counter-scaled against the camera, like a decoration's content: a zone's name
          is chrome about the arrangement rather than part of the drawing, and a label that shrank to
          nothing when the reader zoomed out to see the whole forest would vanish exactly when it is
          most needed.
        */}
        {/*
          A region with an outline of its own — the hull round a cluster — is drawn as that shape, in
          its colour where it has one; its caption still hangs off the div below.
        */}
        <svg class="we-graph__edges we-graph__hulls" aria-hidden="true">
          <For each={regions().filter((region) => region.outline && region.outline.length > 2)}>
            {(region) => (
              <path
                class="we-graph__hull"
                d={hullPath(region.outline ?? [])}
                style={region.color ? { '--region-color': color(region.color, '') } : {}}
              />
            )}
          </For>
        </svg>
        <For each={regions()}>
          {(region) => (
            <div
              class="we-graph__region"
              classList={{
                'we-graph__region--hull': !!region.outline && region.outline.length > 2,
                'we-graph__region--coloured': !!region.color,
                'we-graph__region--inside': region.caption === 'inside',
                'we-graph__region--header': region.caption === 'header',
                'we-graph__region--head': region.caption === 'head',
              }}
              style={{
                ...(region.color ? { '--region-color': color(region.color, '') } : {}),
                transform: `translate(${region.bounds.minX}px, ${region.bounds.minY}px)`,
                width: `${Math.max(0, region.bounds.maxX - region.bounds.minX)}px`,
                height: `${Math.max(0, region.bounds.maxY - region.bounds.minY)}px`,
              }}
            >
              <Show when={region.label}>
                <span class="we-graph__region-label">{region.label}</span>
              </Show>
            </div>
          )}
        </For>

        <svg class="we-graph__edges" aria-hidden="true">
          <For each={drawnEdges()}>
            {(entry) => (
              <g>
                {/*
                  A wider, transparent copy of the line under the real one — the hover mark, and the
                  reason it is a second path rather than a thicker stroke: the visible line keeps its
                  own width, so nothing about the drawing changes shape when the pointer is near it.

                  The **selected** line carries the same mark, one step stronger, and keeps it once
                  the pointer has gone. A card says which one is selected with a ring that stays; an
                  edge said it with nothing at all, so selecting a line and moving away left the
                  inspector talking about a connection nobody could see on the canvas. One path
                  rather than two, so the two states cannot stack into a third brightness.
                */}
                <Show when={hoveredEdge() === entry.edge.id || selectedEdge() === entry.edge.id}>
                  <path
                    classList={{
                      'we-graph__edge-hover': true,
                      'we-graph__edge-hover--selected': selectedEdge() === entry.edge.id,
                    }}
                    d={entry.path}
                    fill="none"
                    stroke={color(entry.visual.color, 'neutral-300')}
                    stroke-width={entry.visual.width * 4}
                    vector-effect={entry.visual.scaleWithZoom ? undefined : 'non-scaling-stroke'}
                  />
                </Show>
                <path
                  classList={{
                    'we-graph__edge--near': !!emphasised()?.edges.has(entry.edge.id),
                    'we-graph__edge--dimmed': !!emphasised() && !emphasised()?.edges.has(entry.edge.id),
                  }}
                  d={entry.path}
                  fill="none"
                  stroke={
                    emphasised()?.edges.has(entry.edge.id)
                      ? 'var(--we-role-accent)'
                      : color(entry.visual.color, 'neutral-300')
                  }
                  stroke-width={entry.visual.width}
                  // The element's opacity, not the stroke's: an arrowhead is a marker, drawn apart from
                  // the stroke, and a faded line with a whole arrowhead still pointed somewhere.
                  opacity={entry.visual.opacity ?? 1}
                  stroke-dasharray={entry.visual.dotted ? '1.5 4' : entry.visual.dashed ? '4 4' : undefined}
                  stroke-linecap={entry.visual.dotted ? 'round' : undefined}
                  // SVG's own answer to "keep this stroke a constant width whatever the transform".
                  vector-effect={entry.visual.scaleWithZoom ? undefined : 'non-scaling-stroke'}
                  marker-start={entry.visual.arrow === 'both' ? `url(#${arrowId(entry.visual.color)})` : undefined}
                  marker-end={
                    entry.visual.arrow === 'none'
                      ? undefined
                      : `url(#${emphasised()?.edges.has(entry.edge.id) ? 'we-graph-arrow-pending' : arrowId(entry.visual.color)})`
                  }
                />
                {/*
                  A grip on each end, for dragging the attachment around the node's rim.

                  Only where the template is listening, like the connect dots and the resize handles:
                  a gesture that ends in nothing is worse than an affordance that was never offered.
                  On hover rather than always, for the reason the dots are on the selection — a grip
                  at both ends of every line would speckle a canvas with furniture over the cards it is
                  there to show.

                  And on the edge being dragged whatever the pointer is over, because the pointer
                  leaves the line immediately: that is the gesture.
                */}
                {/*
                  The points this route is bent through, and the gaps between them.

                  A filled handle is a point that exists; a hollow one is the middle of a leg, which
                  becomes a point the moment it is dragged. That is what lets a route grow with no
                  "add a point" mode — the line is the control, which needs no instruction.

                  On the **selected** edge rather than the hovered one, unlike the anchors: reshaping
                  is sustained work where anchoring is a flick, and grips that vanished the moment the
                  pointer left the line would be unusable for the first. Which is also why clicking a
                  line selects it — see `selectBehaviour`.
                */}
                <Show when={props.onEdgeReroute && (selectedEdge() === entry.edge.id || gesturing() === entry.edge.id)}>
                  <For each={waypointHandles(entry.edge.id, entry.route)}>
                    {(handle) => (
                      <g
                        class="we-graph__handle we-graph__handle--waypoint"
                        classList={{ 'we-graph__handle--ghost': handle.insert }}
                        onPointerDown={(event) => beginWaypoint(event, entry.edge.id, handle.index, handle.insert)}
                        // The other way to remove one, for a point somebody would rather not have to
                        // land back on the line. Both exist because they suit different moments.
                        onDblClick={(event) => {
                          if (handle.insert) return;
                          event.stopPropagation();
                          removeWaypoint(entry.edge.id, handle.index);
                        }}
                        {...hintFor(() => ({
                          at: handle.at,
                          text: handle.insert ? 'Drag to bend the line here' : 'Drag to move · double-click to remove',
                        }))}
                      >
                        <circle
                          class="we-graph__handle-hit"
                          cx={handle.at.x}
                          cy={handle.at.y}
                          r={HANDLE_HIT_R / zoom()}
                        />
                        <circle
                          class="we-graph__handle-dot"
                          cx={handle.at.x}
                          cy={handle.at.y}
                          r={(handle.insert ? WAYPOINT_GHOST_R : WAYPOINT_HANDLE_R) / zoom()}
                          stroke-width={1.5 / zoom()}
                        />
                      </g>
                    )}
                  </For>
                </Show>
                <Show
                  when={
                    props.onEdgeAnchor &&
                    (hoveredEdge() === entry.edge.id ||
                      anchorDraft()?.id === entry.edge.id ||
                      // Held open for the whole gesture: a snap onto the side an edge is already
                      // anchored to settles the draft on the spot, and without this the grips would
                      // vanish from under the finger holding one.
                      gesturing() === entry.edge.id)
                  }
                >
                  <For each={['source', 'target'] as const}>
                    {(end) => (
                      <g
                        class="we-graph__handle we-graph__handle--anchor"
                        onPointerDown={(event) => beginAnchor(event, entry.edge.id, end)}
                        {...hintFor(() => ({
                          at: end === 'source' ? entry.route.from : entry.route.to,
                          text: 'Drag around the card to pin a side · onto another card to reconnect',
                        }))}
                      >
                        {/*
                          The target, and then the dot. Two circles because they answer different
                          questions — see `HANDLE_HIT_R`; the first is invisible and takes the press,
                          the second is painted and takes none, so the paint can stay small.
                        */}
                        <circle
                          class="we-graph__handle-hit"
                          cx={end === 'source' ? entry.route.from.x : entry.route.to.x}
                          cy={end === 'source' ? entry.route.from.y : entry.route.to.y}
                          r={HANDLE_HIT_R / zoom()}
                        />
                        <circle
                          class="we-graph__handle-dot"
                          cx={end === 'source' ? entry.route.from.x : entry.route.to.x}
                          cy={end === 'source' ? entry.route.from.y : entry.route.to.y}
                          // World units over zoom, so the grip is one size on screen at every camera
                          // — the same arithmetic every other handle in here does.
                          r={ANCHOR_HANDLE_R / zoom()}
                          stroke-width={1.5 / zoom()}
                        />
                      </g>
                    )}
                  </For>
                </Show>
              </g>
            )}
          </For>
          {/*
            The line being drawn during a connect gesture.

            Routed exactly as the edge it is proposing — see `getPendingConnection` — so nothing about
            the drawing changes at the moment of commitment. It was a straight segment between two raw
            points, which became an S-curve leaving a different side of the card the instant it landed:
            a jump at the one moment somebody is deciding whether the gesture did what they meant.

            Dashed, and that is the only difference kept on purpose: it says proposal. It is still not
            in the store, so nothing lays it out, hit-tests it or counts it.

            The arrowhead says which way round the connection will be, which nothing else does — the
            highlight under the pointer names the card and not the direction. Its own marker rather
            than the edges', because that one is filled `border-strong` and this line is not; `context-
            stroke` would say it once, and Safari does not support it.
          */}
          <Show when={pending()}>
            {(route) => (
              <path
                d={pathFrom(route(), ARROW_LENGTH * PENDING_WIDTH)}
                fill="none"
                stroke="var(--we-role-accent)"
                stroke-width={PENDING_WIDTH}
                stroke-dasharray="6 4"
                vector-effect="non-scaling-stroke"
                marker-end="url(#we-graph-arrow-pending)"
              />
            )}
          </Show>
          {/*
            The place a held card would land, and the line it would have there.

            An outline in the card's own shape rather than a second copy of the card: it reads as a place, not
            as another card, and it needs none of the card's content. Dashed like the connect gesture's line,
            because both say the same thing — a proposal, not yet written.

            Where letting go would change nothing, the place is the card's own and is drawn as a hole: a faint
            neutral outline, and its line drawn solid in the ordinary line colour and faded to match — the
            connection it already has, still there. Without the line the hole read as a card about to be cut
            loose from its parent. Two looks, so that "nothing will happen" is never mistaken for one more
            destination.
          */}
          <Show when={arranging()}>
            {(preview) => (
              <g class="we-graph__ghost" classList={{ 'we-graph__ghost--home': !preview().change }}>
                <path class="we-graph__ghost-outline" d={ghostOutline(preview().visual, preview().at)} />
                <Show when={preview().line}>
                  {(line) => (
                    <path
                      class="we-graph__ghost-line"
                      d={pathFrom(line(), ARROW_LENGTH * PENDING_WIDTH)}
                      fill="none"
                      stroke={preview().change ? 'var(--we-role-accent)' : 'var(--we-role-border-strong)'}
                      stroke-width={PENDING_WIDTH}
                      stroke-dasharray={preview().change ? '6 4' : undefined}
                      vector-effect="non-scaling-stroke"
                      marker-end={preview().change ? 'url(#we-graph-arrow-pending)' : 'url(#we-graph-arrow)'}
                    />
                  )}
                </Show>
              </g>
            )}
          </Show>
          {/*
            The rectangle a selection sweep is drawing.

            In the transformed group with everything else, so it is anchored to the canvas rather than
            to the window — pan mid-sweep and it keeps hold of what it has already caught.

            `non-scaling-stroke` on the outline and a zoom-divided dash: the fill scales because it is
            a region of the canvas, and the border does not because it is chrome. Without the divide
            the dashes stretch into a solid line when you zoom in and vanish when you zoom out, which
            is the one thing that would make it read as a drawn shape rather than a tool.
          */}
          <Show when={marquee()}>
            {(bounds) => (
              <rect
                class="we-graph__marquee"
                x={bounds().minX}
                y={bounds().minY}
                width={Math.max(0, bounds().maxX - bounds().minX)}
                height={Math.max(0, bounds().maxY - bounds().minY)}
                stroke-dasharray={`${4 / zoom()} ${3 / zoom()}`}
                vector-effect="non-scaling-stroke"
              />
            )}
          </Show>
          <defs>
            <marker
              id="we-graph-arrow"
              viewBox="0 0 10 10"
              // Base at the path end, not tip. The stroke is shortened by the same length in
              // `backOff`, so the line meets the arrowhead instead of running under it.
              refX="0"
              refY="5"
              markerWidth={ARROW_LENGTH}
              markerHeight={ARROW_LENGTH}
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--we-role-border-strong)" />
            </marker>
            {/*
              One head per colour anybody has actually asked for.

              A marker paints in its own right rather than inheriting from the path referencing it,
              and `context-stroke` — the one way to say it once — is SVG 2 and unsupported in Safari.
              So a coloured line kept the default grey head, which reads as a line that failed to
              finish rather than as a colour. These are generated from the edges on screen, so an
              uncoloured graph emits none of them and looks exactly as it did.
            */}
            <For each={arrowColors()}>
              {(stroke) => (
                <marker
                  id={arrowId(stroke)}
                  viewBox="0 0 10 10"
                  refX="0"
                  refY="5"
                  markerWidth={ARROW_LENGTH}
                  markerHeight={ARROW_LENGTH}
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill={color(stroke, 'neutral-400')} />
                </marker>
              )}
            </For>
            {/*
              The same head in the proposal's colour. A marker paints in its own right rather than
              inheriting from the path that references it, and the one way to say it once —
              `context-stroke` — is SVG 2 and unsupported in Safari, so this is a copy on purpose.
            */}
            <marker
              id="we-graph-arrow-pending"
              viewBox="0 0 10 10"
              refX="0"
              refY="5"
              markerWidth={ARROW_LENGTH}
              markerHeight={ARROW_LENGTH}
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--we-role-accent)" />
            </marker>
          </defs>
        </svg>

        {/*
          Edge labels are DOM, not SVG `<text>`.

          They were SVG, and jittered for seconds after a zoom while everything around them moved
          cleanly — the browser rasterises SVG text into a cached texture and re-renders it at the new
          scale on its own schedule, which nothing on our side can hurry. Node labels never had the
          problem because they are ordinary HTML text, re-laid out with the transform.
          One text pipeline for the whole graph is the fix, rather than a third attempt at persuading
          the SVG one.

          Only labelled edges produce an element, so an unlabelled graph pays nothing.
        */}
        <For each={drawnEdges().filter((entry) => entry.visual.label)}>
          {(entry) => (
            <span
              class="we-graph__edge-label"
              classList={{ 'we-graph__edge-label--plate': entry.visual.labelPlate }}
              style={{
                // Second translate centres the element on the midpoint. A percentage *margin* would
                // resolve against the containing block's width rather than the label's own, which is
                // the classic way to almost centre something.
                transform: `translate(${entry.route.mid.x}px, ${entry.route.mid.y}px) translate(-50%, -50%)`,
                /*
                  A custom property, not `color` — so the default lives in the stylesheet, as a node
                  label's does.

                  It was `color(labelColor, 'neutral-500')`, and 500 is the one step on the neutral
                  ramp that a theme's polarity does not move: it is the ramp's fixed point, so the
                  same mid-grey came out in a light theme and a dark one. Legible on paper-white,
                  and on a dark canvas a label sat dimmer than every other word on screen — the
                  worst place for it, since what an edge label says is what a line *means*.

                  `DEFAULT_NODE` already argues this for node labels: a fixed step on the neutral
                  ramp gets ink right in neither polarity, and the renderer's own stylesheet does.
                  So the same shape here, and a rule that names a colour still wins.
                */
                ...(entry.visual.labelColor ? { '--edge-label-color': color(entry.visual.labelColor, '') } : {}),
              }}
            >
              {entry.visual.label}
            </span>
          )}
        </For>

        {/*
          Marks something outside the graph put on the canvas — a peer's cursor, a pin on a card.

          Inside the camera's own layer, which is the whole reason this is cheap: a decoration pans
          and zooms with the drawing for nothing, because the layer it sits in is the thing being
          transformed. Nothing here recomputes on a pan.

          Before the nodes in document order, so a card drawn afterwards covers a mark rather than the
          other way round — a mark is *about* the canvas and must not obscure what it is about. A
          cursor is the exception and says so itself: `we-live-cursor` carries its own `z-index`.
        */}
        <Show when={props.host?.decorations}>
          <div class="we-graph__decorations">
            {/*
              Keyed by **id**, which is why this iterates ids rather than marks.

              `<For>` keys by reference, and a host recomputing its list hands over fresh objects every
              time — so iterating the marks themselves recreates every row on every move. That is not a
              performance note: a recreated element has no previous transform to transition *from*, so
              a cursor jumps and the CSS meant to smooth it is still there looking correct. Iterating
              ids is enough to fix it, because two equal strings are the same value.
            */}
            <For each={decorationIds()}>
              {(id) => {
                const mark = () => decorationsById().get(id);
                /*
                  Drawn once while this id is present, and then left alone — see `render`'s own note.
                  Calling it inside the JSX would re-run it whenever the list was rebuilt, which is
                  the remount this is all here to avoid.
                */
                const drawn = mark()?.render();
                return (
                  <div
                    class="we-graph__decoration"
                    classList={{ 'we-graph__decoration--eased': mark()?.ease === true }}
                    style={{
                      transform: `translate(${mark()?.x ?? 0}px, ${mark()?.y ?? 0}px)`,
                      // A variable rather than the transition itself, so the stylesheet keeps the curve
                      // and the timing function and this carries only the one number it knows.
                      ...(mark()?.easeMs ? { '--we-decoration-ease': `${mark()!.easeMs}ms` } : {}),
                    }}
                  >
                    {/*
                    Counter-scaled against the camera, so a mark stays the size it was drawn at.

                    In CSS rather than in JS: the layer publishes `--graph-zoom`, so this costs one
                    declaration and no reactive computation per mark. A separate element from the one
                    carrying the translate because that one may be transitioned — see `ease` — and a
                    zoom folded into a transitioned transform would make every wheel click animate
                    the cursors as well as move them.
                  */}
                    <div class="we-graph__decoration-scale">{drawn}</div>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>

        {/*
          The nodes, in a stacking context of their own — see `.we-graph__nodes`. A card's `z` orders
          it among the other cards and can never lift it over the selection chrome drawn after this.
        */}
        <div class="we-graph__nodes">
          <For each={drawnRows()}>
            {({ entry }) => (
              <div
                class="we-graph__node"
                classList={{
                  'we-graph__node--selected': entry.selected,
                  'we-graph__node--hovered': hovered() === entry.node.id,
                  'we-graph__node--unresolved': entry.node.unresolved === true,
                  'we-graph__node--card': entry.visual.shape === 'card',
                  'we-graph__node--chip': entry.visual.shape === 'chip',
                  'we-graph__node--focus': emphasised()?.focus === entry.node.id,
                  'we-graph__node--near':
                    !!emphasised() && emphasised()?.focus !== entry.node.id && !!emphasised()?.nodes.has(entry.node.id),
                  'we-graph__node--dimmed': !!emphasised() && !emphasised()?.nodes.has(entry.node.id),
                  // Held state has to be visible — a node the layout will not move, looking exactly
                  // like one it will, is a graph behaving differently for no reason you can see, and
                  // the reason is usually a drag somebody forgot making. Only where it is an exception,
                  // though: under a layout that reads positions from the data every node is placed, so
                  // the same mark lands on all of them and says nothing.
                  'we-graph__node--pinned': entry.at.fixed === true && engine.pinningIsMeaningful(),
                  // In the hand during a rearranging drag, lifted above the tree making room under it.
                  'we-graph__node--held': entry.held,
                  'we-graph__node--held-idle': entry.heldIdle,
                }}
                style={{
                  ...anchorStyle(entry, entry.foldScale),
                  // Only where a rule chose an order; unset, document order stands, as it always has.
                  ...(entry.visual.z !== undefined ? { 'z-index': String(entry.visual.z) } : {}),
                  '--node-size': `${entry.visual.size * 2}px`,
                  '--node-color': color(entry.visual.color, 'accent-500'),
                  '--node-border': color(entry.visual.borderColor, 'transparent'),
                  '--node-border-width': `${entry.visual.borderWidth ?? 0}px`,
                  '--node-border-style': entry.visual.borderStyle ?? 'solid',
                  ...(entry.visual.ring
                    ? {
                        '--node-ring': color(entry.visual.ring, 'accent'),
                        '--node-ring-width': `${entry.visual.ringWidth ?? 2}px`,
                      }
                    : {}),
                  '--node-radius': nodeRadius(entry.visual),
                  '--node-clip': nodeClip(entry.visual),
                  '--node-inset': nodeInset(entry.visual),
                  '--content-opacity': String(contentLayout(entry.visual).opacity),
                  '--flow-left': nodeFlow(entry.visual).left,
                  '--flow-right': nodeFlow(entry.visual).right,
                  /*
                  The ring behind a cut shape, only while it is wanted — hovered or selected — and
                  worked out at this zoom, since it is a screen-constant thickness in world units.
                  A cut shape at rest carries no ring and pays nothing for one.
                */
                  ...(() => {
                    const wanted = entry.selected ? 3 : hovered() === entry.node.id ? 2 : 0;
                    if (!wanted || nodeClip(entry.visual) === 'none') return {};
                    const scale = zoom() || 1;
                    const ring = wanted / scale;
                    const pad = ring + 1 / scale;
                    const box = boxOf(entry);
                    return {
                      '--ring-pad': `${pad}px`,
                      '--ring-clip': ringClip(
                        entry.visual,
                        box.width ?? DEFAULT_CARD_WIDTH,
                        box.height ?? DEFAULT_CARD_HEIGHT,
                        ring,
                        pad,
                      ),
                    };
                  })(),
                  '--content-scale': String(entry.visual.contentScale ?? 1),
                  /*
                  Only where a rule chose one. Left unset, the stylesheet answers: a caption under a
                  dot in the page's own text colour, and a card's text in black or white by the
                  lightness of its fill — see `.we-graph__card`. The old fixed default here was
                  `neutral-800`, which in a dark theme is near-white on a pale post-it.
                */
                  ...(entry.visual.labelColor ? { '--node-label-color': color(entry.visual.labelColor, '') } : {}),
                  ...(entry.visual.iconColor ? { '--node-icon-color': color(entry.visual.iconColor, '') } : {}),
                  /*
                  A card's words are the theme's size where no rule chose one (`components.graph-card`,
                  `fontSize`), as its corners and padding are — see `.we-graph__card-shape`.
                */
                  '--node-label-size':
                    entry.visual.labelSize !== undefined
                      ? `${entry.visual.labelSize}px`
                      : entry.visual.shape === 'card'
                        ? 'var(--we-theme-graph-card-font-size, 12px)'
                        : '12px',
                  // A rule that inks a card's glyph inks its kind's words too, at full strength — see `CANVAS_RECORD_CARD`.
                  ...(entry.visual.iconColor ? { '--node-kind-opacity': '1' } : {}),
                  '--label-scale': entry.visual.scaleLabelWithZoom ? '1' : 'calc(1 / var(--graph-zoom))',
                  /*
                  Published for the drawn parts to read rather than set here, because `opacity`
                  composites the *whole* subtree and this element is not only the node — it also
                  anchors the resize handles and the action buttons.

                  A faded card is a statement about the record: unsettled, not yours yet. Faded
                  controls on top of it say the controls are unavailable, which is the opposite of
                  true — they are the way to settle it. So the fade goes on what is drawn and the
                  chrome anchored beside it stays legible.
                */
                  /*
                  Faded with the shrink, so a card leaving is on its way out rather than merely
                  small. Multiplied rather than replaced: a suggestion is already half-faded and
                  folding one should not restore it to full strength on the way past.
                */
                  '--node-opacity': String(
                    (entry.visual.opacity ?? 1) *
                      entry.foldScale *
                      (emphasised() && !emphasised()?.nodes.has(entry.node.id) ? 0.2 : 1),
                  ),
                }}
                title={entry.visual.label}
                data-id={entry.node.id}
                data-type={entry.node.type || undefined}
              >
                {/*
                  The record's class, as `data-type`. The header draws a label, and `modelLabel` turns
                  `TaskBlock` into "Task", so the words on the card cannot tell the two apart.
                */}
                {/*
                A card carries its text *inside* the box — the post-it, where the content is the node
                rather than a caption attached to a mark. Everything else keeps the label underneath,
                which is what keeps a dense map readable when the marks are 8px across.
              */}
                <Show
                  when={entry.visual.shape === 'card'}
                  fallback={
                    <Show
                      when={entry.visual.shape === 'chip'}
                      fallback={
                        <>
                          <div class="we-graph__dot">
                            <Show when={entry.visual.image}>
                              <img class="we-graph__image" src={entry.visual.image} alt="" />
                            </Show>
                            {/* A mark with an icon draws it inside: a round glyph, its label under it. */}
                            <Show when={!entry.visual.image && !entry.hasMore && entry.visual.icon}>
                              <we-icon class="we-graph__dot-icon" name={entry.visual.icon} />
                            </Show>
                            <Show when={!entry.visual.image && entry.hasMore}>
                              {/* An open node with more to give says so — otherwise a paged expansion looks
                            identical to one that returned everything. */}
                              <span class="we-graph__more">+</span>
                            </Show>
                          </div>
                          <span class="we-graph__label">{entry.visual.label}</span>
                        </>
                      }
                    >
                      {/*
                        A chip: the label in a box as wide as it, which the engine sized — see
                        `NodeStyle.lead`. The lead is a dot or a person's initials on a disc.
                      */}
                      <div
                        class="we-graph__chip"
                        style={{
                          ...(entry.visual.labelWeight
                            ? { '--chip-label-weight': String(entry.visual.labelWeight) }
                            : {}),
                          ...(entry.visual.radius !== undefined ? { '--node-radius': `${entry.visual.radius}px` } : {}),
                        }}
                        classList={{
                          'we-graph__chip--solid': entry.visual.fill === 'solid',
                          'we-graph__chip--surface': entry.visual.fill === 'surface',
                          'we-graph__chip--bordered': (entry.visual.borderWidth ?? 0) > 0,
                          'we-graph__chip--edge': entry.visual.accent === 'edge',
                          'we-graph__chip--dashed': entry.visual.borderStyle === 'dashed',
                        }}
                      >
                        <Show when={entry.visual.lead === 'dot'}>
                          <span class="we-graph__chip-dot" />
                        </Show>
                        <Show when={entry.visual.lead === 'initials'}>
                          <span class="we-graph__chip-initials">{entry.visual.initials}</span>
                        </Show>
                        <Show when={entry.visual.lead === 'mark'}>
                          <span class="we-graph__chip-mark" data-mark={entry.visual.mark} />
                        </Show>
                        <Show when={entry.visual.lead === 'icon' && entry.visual.icon}>
                          <we-icon class="we-graph__chip-icon" name={entry.visual.icon} />
                        </Show>
                        <Show
                          when={entry.visual.detail}
                          fallback={
                            <span class="we-graph__chip-label">
                              {entry.visual.label}
                              <Show when={entry.visual.meta}>
                                <span class="we-graph__chip-meta">{entry.visual.meta}</span>
                              </Show>
                            </span>
                          }
                        >
                          <span class="we-graph__chip-text">
                            <span class="we-graph__chip-label">
                              {entry.visual.label}
                              <Show when={entry.visual.meta}>
                                <span class="we-graph__chip-meta">{entry.visual.meta}</span>
                              </Show>
                            </span>
                            <span class="we-graph__chip-detail">
                              <Show when={entry.visual.avatars}>
                                {(people) => (
                                  <span class="we-graph__chip-avatars">
                                    <For each={people()}>
                                      {(letter) => <span class="we-graph__chip-avatar">{letter}</span>}
                                    </For>
                                  </span>
                                )}
                              </Show>
                              {entry.visual.detail}
                            </span>
                          </span>
                        </Show>
                        <Show when={entry.visual.trailing}>
                          <span class="we-graph__chip-badge">{entry.visual.trailing}</span>
                        </Show>
                      </div>
                    </Show>
                  }
                >
                  {/*
                  Two layers. The outer is the card's box — where it is, how large, how faded — and
                  carries the selection ring. The inner is its shape: the fill, the border, the
                  radius and, for the polygons, the clip. Split because a clip cuts everything on
                  its own element, including a ring drawn around it; a ring on the box outside the
                  clip follows the shape's silhouette instead — see `.we-graph__card--cut`.
                */}
                  <div
                    class="we-graph__card"
                    classList={{
                      /*
                        Cut, but not while it is *becoming* cut.

                        `--cut` strips the border, the radius and the box-shadow, because none of the
                        three belongs on a polygon. Applied from the first frame of a morph it is a pop
                        at the one moment the transition exists to smooth: a note's corners square and
                        its border vanishes while the outline is still exactly its box. So a morphing
                        card keeps all three and lets the clip take them away *geometrically* — the
                        border shows wherever the polygon still meets the box edge, and is gone by the
                        time it does not — and borrows only the drop-shadow, which is the one part that
                        has to follow the silhouette rather than the box.
                      */
                      'we-graph__card--cut': nodeClip(entry.visual) !== 'none' && !entry.visual.morph,
                      'we-graph__card--morphing': !!entry.visual.morph,
                      'we-graph__card--flow': nodeFlow(entry.visual).left !== 'none',
                      'we-graph__card--centred': entry.visual.labelAlign === 'center',
                      'we-graph__card--unfaded': entry.visual.fade === false,
                      // A card with no fill is text on the board, and a shadow would draw the box it does not have.
                      'we-graph__card--clear': entry.visual.color === 'transparent',
                    }}
                  >
                    <div
                      class="we-graph__card-shape"
                      /*
                        The button is the shape rather than the card, which also holds the badge and the
                        caret. A pointer never reaches it — the surface beneath takes presses — so its
                        click is a screen reader's.
                      */
                      role={props.pressableCards ? 'button' : undefined}
                      tabIndex={props.pressableCards ? 0 : undefined}
                      onClick={() => props.pressableCards && pressCard(entry.node.id)}
                      onKeyDown={(event) => {
                        if (!props.pressableCards || (event.key !== 'Enter' && event.key !== ' ')) return;
                        event.preventDefault();
                        if (!event.repeat) pressCard(entry.node.id);
                      }}
                      // Tabbing to a card out of view brings it into view.
                      onFocus={() => {
                        follow.stop();
                        revealPoint(entry.at);
                      }}
                    >
                      {/*
                    The card's real content, when a style rule named one and the host supplies it.

                    Falls back to the label rather than to nothing — a card whose content component
                    is missing, or whose data has not arrived, still has to say what it is. That is
                    also what makes `contentMinZoom` cheap: below the threshold the card draws one
                    string instead of a document, which is all that is legible at that size anyway.
                  */}
                      <div class="we-graph__card-content">
                        {/*
                        The scale lives on an inner element because it has to change the box the
                        content is *laid out* in, not just how large the result is drawn. Scaling
                        the clipping element would shrink the drawing and leave the same amount of
                        text in it; a wider inner box at a smaller scale is what fits more of the
                        document into the same card.

                        The fallback label lives in the same box as a document, so it flows to the
                        shape the same way — it used to sit outside, where no float could reach it.
                      */}
                        <div class="we-graph__card-scale" ref={watchOverflow}>
                          {/*
                          For a shape with an outline, two floats hugging its edges — the exterior
                          on each side — so every line wraps to it. `shape-inside` does not exist;
                          this is what does.
                        */}
                          <Show when={nodeFlow(entry.visual).left !== 'none'}>
                            <div class="we-graph__card-flow we-graph__card-flow--left" />
                            <div class="we-graph__card-flow we-graph__card-flow--right" />
                          </Show>
                          <Show
                            when={contentMayMount(entry) && cardContent(entry.visual)}
                            fallback={
                              <span class="we-graph__card-text">
                                {/* Inline, so the label wraps beside it and under it like a word. */}
                                <Show when={entry.visual.icon}>
                                  <we-icon class="we-graph__card-icon" name={entry.visual.icon} />
                                </Show>
                                <span class="we-graph__card-label">{entry.visual.label}</span>
                              </span>
                            }
                          >
                            {(Content) => <Dynamic component={Content()} node={entry.node} />}
                          </Show>
                        </div>
                      </div>
                      <Show when={entry.hasMore}>
                        <span class="we-graph__more we-graph__more--card">+</span>
                      </Show>
                    </div>
                    {/*
                      A mark on the card's lower edge that takes its own presses — see `NodeStyle.badge`.
                      A sibling of the shape rather than inside it, so no silhouette's clip and no long
                      note's overflow can cut it off.

                      Its presses are its own without anything being stopped: the canvas takes presses on
                      the surface beneath the drawn layers, which are inert, so a badge that takes the
                      pointer is the only thing a press on it reaches.
                    */}
                    <Show when={caretInCorner(entry) || cornerActions(entry).length > 0}>
                      {/*
                        Its presses are its own for the badge's reason below: the canvas takes presses
                        on the surface beneath the drawn layers, which are inert.
                      */}
                      <div class="we-graph__corner">
                        <For each={cornerActions(entry)}>
                          {(action) => (
                            <we-tooltip content={action.title ?? action.id}>
                              <we-button
                                variant="ghost"
                                size="xs"
                                square
                                label={action.title ?? action.id}
                                color="text-muted"
                                prop:hoverProps={{ color: 'text' }}
                                onClick={() => reportAction(entry, action)}
                              >
                                <we-icon name={action.icon ?? 'dot'} />
                              </we-button>
                            </we-tooltip>
                          )}
                        </For>
                        <Show when={caretInCorner(entry)}>
                          {/* Down to open, up to close, since what it opens grows below the card. */}
                          <we-tooltip content={caretTitle(entry)}>
                            <we-button
                              variant="ghost"
                              size="xs"
                              square
                              label={caretLabel(entry)}
                              disabled={!caretSays(entry).enabled}
                              color="text-muted"
                              prop:hoverProps={{ color: 'text' }}
                              onClick={() => pressCaret(entry)}
                            >
                              <we-icon name={caretSays(entry).mode === 'close' ? 'caret-up' : 'caret-down'} />
                            </we-button>
                          </we-tooltip>
                        </Show>
                      </div>
                    </Show>
                    {/*
                      The people whose sidebar row is this record, small, on the top-left corner. Only
                      reads `presence` for this card, so somebody moving redraws two cards' faces and
                      nothing else.
                    */}
                    <Show when={cardPeople(entry.node.id)}>
                      {(people) => (
                        <div class="we-graph__presence">
                          <For each={people().slice(0, PRESENCE_MAX)}>
                            {(person) => (
                              <we-avatar
                                class="we-graph__presence-face"
                                size="xxs"
                                title={person.name || 'Someone'}
                                hash={person.did}
                                image={person.image}
                                initials={Array.from((person.name || '').trim())[0]?.toUpperCase() ?? ''}
                              />
                            )}
                          </For>
                          <Show when={people().length > PRESENCE_MAX}>
                            <span class="we-graph__presence-count">+{people().length - PRESENCE_MAX}</span>
                          </Show>
                        </div>
                      )}
                    </Show>
                    <Show when={cardBadge(entry.visual)}>
                      {(Badge) => {
                        const at = parseAddress(entry.node.id);
                        /*
                          The card stays where it is while the pointer is on its badge, so a press that
                          changes its place does not slide it out from under the hand — see
                          `GraphEngine.keepStill`. Released on the way out, and if the badge goes away
                          with the pointer still on it, which fires no leave.
                        */
                        const pointer = `badge-pointer:${entry.node.id}`;
                        const opened = `badge-open:${entry.node.id}`;
                        onCleanup(() => {
                          engine.keepStill(pointer, false);
                          engine.keepStill(opened, false);
                        });
                        return (
                          <div
                            class="we-graph__badge"
                            onPointerEnter={() => engine.keepStill(pointer, true)}
                            onPointerLeave={() => engine.keepStill(pointer, false)}
                          >
                            <Dynamic
                              component={Badge()}
                              node={entry.node}
                              keepStill={(on: boolean) => engine.keepStill(opened, on)}
                              {...(isRecordAddress(at) && at.id ? { recordId: at.id, recordType: at.type } : {})}
                            />
                          </div>
                        );
                      }}
                    </Show>
                  </div>
                </Show>
              </div>
            )}
          </For>
        </div>

        {/*
          The selected node's chrome — resize handles, connect dots, the action bar — in a layer of
          its own, after every node.

          It used to live inside the node it belongs to, and that cannot work: each node is
          positioned with a transform, which makes it a stacking context, so nothing inside one can
          ever be drawn over a sibling however high its `z-index`. Every card later in the list
          painted over the bar, the handles and any picker the bar opened. Out here the chrome is
          above all of them, and a card's own stacking order stays what somebody chose rather than
          jumping forward whenever it is selected.

          Same anchor and the same custom properties the node publishes, so the stylesheet places
          everything exactly as it did against the node.

          **One card only.** Above that the selection wears a single frame instead — see the layer
          after this one. Handles, dots and a bar are all statements about *this record*, and twelve
          copies of them is ninety-six grab targets over the content they exist to reveal.
        */}
        <For each={multiSelected() ? [] : selectedRows()}>
          {({ entry }) => (
            <div
              class="we-graph__chrome"
              classList={{
                /*
                  Drawing connect dots, which the action bar above the card has to clear — the dot
                  at the top edge sits exactly where the bar hung, so a selected card's bar covered
                  it and took every press meant for it. The same condition the dots themselves are
                  rendered on, and it is a class rather than a style because what CSS needs to know
                  is only whether there is a dot up there.
                */
                'we-graph__chrome--connectable': !!props.onEdgeCreate && entry.visual.shape === 'card',
              }}
              style={anchorStyle(entry)}
            >
              {/*
                Resize handles, on a selected card only.

                Only when the template is listening: a handle that moved and then changed nothing is
                worse than no handle. Only on the selection, because handles on every card would put
                grab targets over the content of each one — and selecting first is how you say which
                card you mean anyway.

                Eight of them, because an edge and a corner are different requests: an edge changes
                one dimension, a corner changes both. The corners are marked and the edges are not —
                an edge is a strip along the side of the card, found by the cursor changing, which is
                what every canvas tool does and what keeps a selected card from being ringed with
                furniture.
              */}
              <Show when={props.onNodeResize && props.resizable !== false && entry.visual.shape === 'card'}>
                <For each={HANDLES}>
                  {(handle) => (
                    <div
                      class={`we-graph__resize we-graph__resize--${handle.id}`}
                      onPointerDown={(event) => beginResize(event, entry, handle.grip)}
                    />
                  )}
                </For>
              </Show>
              {/*
                The node's own controls, above it, while it is selected.

                Above rather than over: a card's content is the reason it is on the canvas, and
                furniture inside the box hides the thing being decided about. Above the top edge is
                also where nothing else is — the resize handles ring the box, so a toolbar on any
                other side would sit on one of them.

                `matches` is the style rules' own clause, so which controls a node offers is written
                in the vocabulary that already decides how it looks. Filtered per node rather than
                once, because that is the point: a suggestion gets a tick and a cross, everything
                else gets whatever the interface offers for an ordinary card.
              */}
              {/*
                A dot off each edge of a selected card: press one and drag to connect.

                Only where the template is listening, like the resize handles — a gesture that ends
                in nothing is worse than an affordance that was never offered. Only on the selection,
                for the same reason as those: dots on every card would ring the whole canvas with
                furniture over the content it is there to show, and selecting first is how you say
                which card you mean anyway.

                Off the edge rather than on it, so they do not sit on the resize strips: the corners
                and edges of the box are already a grab area for changing its size.
              */}
              <Show when={props.onEdgeCreate && entry.visual.shape === 'card'}>
                <For each={CONNECT_EDGES}>
                  {(handle) => (
                    <div
                      class={`we-graph__connect we-graph__connect--${handle.edge}`}
                      onPointerDown={(event) => beginConnect(event, entry)}
                      /*
                        The same tooltip the route handles use, rather than the `title` attribute
                        this carried. A native tooltip is the browser's: it ignores the theme
                        outright — a blue plate with a white outline over a canvas that is neither —
                        and there is no way to style one.
                      */
                      {...hintFor(() => ({ at: connectDotAt(entry, handle.edge), text: 'Drag to connect' }))}
                    >
                      {/*
                        A plain screen-pixel length: the handle is laid out at its real size and
                        counter-scaled by the camera, so nothing in here divides by the zoom. See the
                        stylesheet for why that is not the same as dividing — an arrow asked for at
                        3.75px lands wherever sub-pixel snapping puts it, which is what made it drift
                        off centre the further in you zoomed. `size` takes a length as well as a
                        token, and the element writes it to its own `--icon-size`.
                      */}
                      <we-icon name={handle.icon} size="17px" />
                    </div>
                  )}
                </For>
              </Show>
              <Show
                when={
                  actionsFor(entry).length > 0 ||
                  (caretSays(entry).mode !== null && !caretInCorner(entry)) ||
                  props.carry
                }
              >
                {/*
                  `pointerdown` stopped, as well as the click — on the bar, once, for everything in
                  it. The canvas hit-tests in world space from a pointer press on the layer beneath,
                  so a press that reached it would start a drag of the very node the bar sits above:
                  the button would work and the card would move. A click that reached it would
                  reselect. Here rather than per button, because a host control is arbitrary DOM
                  and the press that opens a picker needs stopping just the same.
                */}
                <div
                  class="we-graph__actions"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => event.stopPropagation()}
                >
                  {/*
                    The bar itself is a design-system row, so its padding and gap are spacing
                    tokens rather than pixels of its own; the box around it only positions it and
                    takes the presses. One bar, not a row of pills: the buttons used to be raised
                    discs each with a border and a shadow, and a host control stretched its disc
                    into whatever ellipse its contents needed.
                  */}
                  <Row ay="center" gap="0" p="200" bg="surface-raised" border="1px solid border" r="300" shadow="md">
                    {/*
                      The grip, before everything — including the fold, which is otherwise first.

                      Left-most because it is the only thing in the bar that is not a button: it is a
                      grab area, and a grab area between two buttons is one somebody presses by
                      accident on the way to the second of them.
                    */}
                    {/*
                      The fold, first among the buttons.

                      First because it is the one control here that is about the card's *place in the
                      arrangement* rather than about the record or how the card is painted — and
                      because a caret at the left of a row of buttons reads as a disclosure, which is
                      what it is.

                      It carries the count when there is something inside, so selecting a folded card
                      does not take the count away with the chip it replaces. Icons rather than words:
                      the caret points the way the contents are about to go.
                    */}
                    <Show when={caretSays(entry).mode !== null}>
                      <we-tooltip content={caretTitle(entry)}>
                        <we-button
                          variant="ghost"
                          size="md"
                          // Square only while there is no count beside the caret.
                          square={!entry.folded}
                          label={caretLabel(entry)}
                          /*
                            Shown and refused, rather than absent. Where everything under a card is held
                            elsewhere there is nothing a fold may take — and a control that simply was not
                            there said that about the card instead of about the rule.
                          */
                          disabled={!caretSays(entry).enabled}
                          color={caretSays(entry).mode === 'open' && entry.folded ? 'accent-text' : 'text-muted'}
                          prop:hoverProps={{
                            color: caretSays(entry).mode === 'open' && entry.folded ? 'accent' : 'text',
                          }}
                          onClick={() => pressCaret(entry)}
                        >
                          <we-icon name={caretSays(entry).mode === 'close' ? 'caret-down' : 'caret-right'} />
                          <Show when={entry.folded && entry.foldedCount > 0}>
                            <we-text variant="label" color="accent-text">
                              {String(entry.foldedCount)}
                            </we-text>
                          </Show>
                        </we-button>
                      </we-tooltip>
                    </Show>
                    <For each={actionsFor(entry)}>
                      {(action) => {
                        const report = (extra: { value?: unknown; preview?: boolean } = {}) =>
                          reportAction(entry, action, extra);
                        const control = () => (action.control ? props.host?.nodeControls?.[action.control] : undefined);
                        return (
                          <Show
                            when={control()}
                            fallback={
                              /*
                              The design system's own button, ghost and square: the bar is chrome
                              that appears once, for the selected node, so the per-node cost that
                              keeps the card itself raw does not apply. `sm` is the bar's square,
                              and the icon inside takes the size a small control gives it.

                              The two answers, coloured — a status foreground at rest, the status
                              fill on hover. Said in colour rather than only in the icon: a bin and
                              a tick the same shade is a pair of buttons you have to read before
                              pressing.
                            */
                              <we-tooltip content={action.title ?? action.id}>
                                <we-button
                                  variant="ghost"
                                  square
                                  size="md"
                                  label={action.title ?? action.id}
                                  color={
                                    action.tone === 'positive'
                                      ? 'success-text'
                                      : action.tone === 'danger'
                                        ? 'danger-text'
                                        : 'text-muted'
                                  }
                                  // Hover behaves as every other button's does; only the glyph
                                  // strengthens, from the status text role to the status fill.
                                  prop:hoverProps={
                                    action.tone === 'positive'
                                      ? { color: 'success' }
                                      : action.tone === 'danger'
                                        ? { color: 'danger' }
                                        : { color: 'text' }
                                  }
                                  onClick={() => report()}
                                >
                                  <we-icon name={action.icon ?? 'dot'} />
                                </we-button>
                              </we-tooltip>
                            }
                          >
                            {(component) => (
                              <div class="we-graph__control">
                                <Dynamic
                                  component={component()}
                                  node={entry.node}
                                  value={action.value ? readField(entry.node, action.value.from) : undefined}
                                  fill={color(entry.visual.color, 'accent-500')}
                                  title={action.title}
                                  onPreview={(value: unknown) => report({ value, preview: true })}
                                  onChange={(value: unknown) => report({ value })}
                                />
                              </div>
                            )}
                          </Show>
                        );
                      }}
                    </For>
                  </Row>
                </div>
              </Show>
            </div>
          )}
        </For>

        {/*
          The frame round a selection of several, and the one bar that acts on it.

          It replaces the per-card chrome rather than joining it — see the `multiSelected` gate on
          the layer above. What is drawn is deliberately little: an outline saying what is caught,
          a count saying how much, and whatever the interface offers for a set.

          Placed by `anchorStyle` off a synthetic entry, so the bar is lifted and counter-scaled by
          the same stylesheet rules that place a single card's. The outline is a `div` sized from the
          same two custom properties rather than an SVG rect, because it belongs to the chrome layer
          — which is already the transformed, per-node coordinate space these vars are written in.
        */}
        <Show when={selectionEntry()}>
          {(entry) => (
            <div class="we-graph__chrome" style={anchorStyle(entry())}>
              <div class="we-graph__selection" />
              <div
                class="we-graph__actions"
                // The same two presses the per-card bar stops, and for the same reason: the canvas
                // hit-tests in world space from a press on the layer beneath, so one that reached it
                // would start dragging whichever card happens to be under the bar.
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}
              >
                <Row ay="center" gap="100" p="200" bg="surface-raised" border="1px solid border" r="300" shadow="md">
                  {/*
                    How many, then — the one thing a frame cannot say for itself. A rectangle round
                    a dense patch of canvas does not tell you whether it caught nine cards or
                    eleven, and that is exactly what somebody about to press a bin wants to know.
                  */}
                  <we-text variant="label" color="text-muted" px="200">
                    {`${selectedRows().length} selected`}
                  </we-text>
                  <For each={selectionActions()}>
                    {(action) => {
                      const report = (extra: { value?: unknown; preview?: boolean } = {}) =>
                        props.onSelectionAction?.({
                          action: action.id,
                          records: selectedRecords(),
                          count: selectedRecords().length,
                          ...extra,
                        });
                      const control = () => (action.control ? props.host?.nodeControls?.[action.control] : undefined);
                      return (
                        <Show
                          when={control()}
                          fallback={
                            <we-tooltip content={action.title ?? action.id}>
                              <we-button
                                variant="ghost"
                                square
                                size="md"
                                label={action.title ?? action.id}
                                color={
                                  action.tone === 'positive'
                                    ? 'success-text'
                                    : action.tone === 'danger'
                                      ? 'danger-text'
                                      : 'text-muted'
                                }
                                prop:hoverProps={
                                  action.tone === 'positive'
                                    ? { color: 'success' }
                                    : action.tone === 'danger'
                                      ? { color: 'danger' }
                                      : { color: 'text' }
                                }
                                onClick={() => report()}
                              >
                                <we-icon name={action.icon ?? 'dot'} />
                              </we-button>
                            </we-tooltip>
                          }
                        >
                          {(component) => (
                            <div class="we-graph__control">
                              {/*
                                A set has no single value, so the control opens on the first selected
                                card that carries one. That is a starting point for what is about to
                                be set, not a readout of what the set is — and saying nothing at all
                                would leave a colour picker opening on black every time.
                              */}
                              <Dynamic
                                component={component()}
                                node={selectedRows()[0]?.entry.node}
                                value={
                                  action.value
                                    ? selectedRows()
                                        .map(({ entry: row }) => readField(row.node, action.value!.from))
                                        .find((value) => value !== undefined && value !== '')
                                    : undefined
                                }
                                fill={color(selectedRows()[0]?.entry.visual.color, 'accent-500')}
                                title={action.title}
                                onPreview={(value: unknown) => report({ value, preview: true })}
                                onChange={(value: unknown) => report({ value })}
                              />
                            </div>
                          )}
                        </Show>
                      );
                    }}
                  </For>
                </Row>
              </div>
            </div>
          )}
        </Show>

        {/*
          What a folded card is holding, on the card, whether or not anybody has selected it.

          A fold that showed nothing would be the canvas lying: an isolated card where there were six
          related ones, with no sign the rest exist. So the count is *always* drawn — this chip on an
          unselected card, the action bar's own count on a selected one — and it is the press that
          brings them back, so unfolding needs no selecting first.

          In the chrome layer rather than inside the card, for the reason the action bar is: a node is
          positioned by a transform and therefore a stacking context, so a chip drawn inside one is
          painted under every card later in the list. This layer is above all of them.
        */}
        <For each={foldedRows()}>
          {({ entry }) => (
            <div class="we-graph__chrome" style={anchorStyle(entry)}>
              <div
                class="we-graph__fold"
                // The same two presses the action bar stops, for the same reason: the canvas
                // hit-tests from a press on the layer beneath, so one that reached it would drag the
                // very card this chip belongs to.
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  reportFold(entry);
                }}
              >
                <we-tooltip content={foldTitle(entry, foldSays(entry))}>
                  <we-button
                    variant="soft"
                    size="xs"
                    r="pill"
                    label={`Unfold ${entry.foldedCount}`}
                    // The count is drawn either way — a fold has to say what it is holding — but
                    // there is nothing to press where the interface is not listening for it.
                    disabled={!props.onNodeFold}
                    gap="100"
                  >
                    <we-icon name="caret-right" />
                    <we-text variant="label">{String(entry.foldedCount)}</we-text>
                  </we-button>
                </we-tooltip>
              </div>
            </div>
          )}
        </For>
      </div>

      {/*
        Chrome is design-system, canvas is not — and the line is drawn on cost, not taste.

        Everything below is ordinary UI that appears once, so it is `Column`/`Row` with design-system
        props and primitives inside: the theme reaches it, and there is no stylesheet to keep in sync.

        The canvas above is not. `we-graph__layer` is re-transformed every frame, and `we-graph__node`
        exists once per node — at a two-thousand-node budget that is two thousand component instances
        wrapping two thousand divs, on the hottest path in the system. They also have to survive a
        canvas renderer that has no elements at all. So they stay raw, and the SCSS that remains is
        exactly that: the canvas, plus where these overlays sit.
      */}
      <Show when={controls().length > 0 || props.host?.overlay}>
        <Column position="absolute" right={past('right')} bottom={past('bottom')} gap="100" ax="end">
          {/* The host's own furniture, stacked over the controls so the two never share a corner. */}
          {props.host?.overlay?.()}
          <Show
            when={props.controlsBar}
            fallback={<For each={controls()}>{(control) => controlButton(control, false)}</For>}
          >
            <Row gap="25" p="25" bg="surface" border="1px solid border" r="control" ay="center">
              <For each={controls()}>{(control) => controlButton(control, true)}</For>
            </Row>
          </Show>
        </Column>
      </Show>

      {/*
        What the handle under the pointer does.

        `we-tooltip` rather than a `title` attribute or a box of our own: the native tooltip is the
        browser's, so it ignores the theme entirely — a blue plate with a white outline over a canvas
        that is neither — and a box built here would be a copy of the primitive's look that stops
        matching the first time the design system moves.

        The primitive wraps its own trigger and positions against it, so the trigger is a zero-size
        div put where the handle is. Outside the scaled layer and placed in *screen* coordinates,
        which is what keeps the tooltip one size at every zoom without any counter-scaling: it is
        chrome, and chrome is not part of the drawing.
      */}
      {/*
        Why a drop would change nothing, when the reason is a refusal rather than the card being home — said
        above the card in the hand, where the reader is looking, before it is let go rather than after.
      */}
      <Show when={arranging()?.refused ? arranging() : null}>
        {(preview) => {
          const top = () => {
            const at = engine.getPositions().get(preview().id);
            const half = (preview().visual.height ?? preview().visual.size * 2) / 2;
            return at ? engine.viewport.toScreen({ x: at.x, y: at.y - half }) : null;
          };
          return (
            <Show when={top()}>
              {(point) => (
                <we-tooltip
                  open
                  content={preview().refused}
                  placement="top"
                  style={{
                    position: 'absolute',
                    left: `${point().x}px`,
                    top: `${point().y - TOOLTIP_LIFT}px`,
                    'pointer-events': 'none',
                  }}
                >
                  <div style={{ width: '0px', height: '0px' }} />
                </we-tooltip>
              )}
            </Show>
          );
        }}
      </Show>

      <Show when={!gesturing() && handleHint()}>
        {(hint) => (
          <we-tooltip
            open
            content={hint().text}
            placement="top"
            style={{
              position: 'absolute',
              left: `${engine.viewport.toScreen(hint().at).x}px`,
              // Lifted clear of the handle: the plate is placed above its trigger, and a trigger
              // sitting exactly on the dot leaves the two touching.
              top: `${engine.viewport.toScreen(hint().at).y - TOOLTIP_LIFT}px`,
              'pointer-events': 'none',
            }}
          >
            <div style={{ width: '0px', height: '0px' }} />
          </we-tooltip>
        )}
      </Show>

      <Show
        when={props.showStatus !== false && (backgroundLoading() || status().budgetReached || status().warnings.length)}
      >
        <Column
          class="we-graph__status"
          pointerEvents="none"
          position="absolute"
          left={past('left')}
          bottom={past('bottom')}
          gap="100"
          maxWidth="60%"
        >
          {/*
            Only ever background work. The whole-graph case is announced in the middle of the canvas
            instead — see `loadingWholeGraph` — and showing both would be one load reported twice.
          */}
          <Show when={backgroundLoading()}>
            <Row
              ay="center"
              gap="200"
              bg="surface-raised"
              border="1px solid border"
              shadow="sm"
              r="200"
              px="300"
              py="200"
            >
              <we-animated-icon name="spinner" size="xs" />
              <we-text variant="footnote" color="text-muted">
                Loading…
              </we-text>
            </Row>
          </Show>
          <Show when={status().budgetReached}>
            <we-alert tone="warning">Node limit reached — collapse something to keep exploring</we-alert>
          </Show>
          <For each={status().warnings}>{(warning) => <we-alert tone="warning">{warning}</we-alert>}</For>
        </Column>
      </Show>

      {/*
        One box for two states that must never both appear, and never both be absent.

        "Loading" and "nothing to show" answer the same question — why is there nothing here — and as
        two independent conditions they drifted: the empty state was suppressed while loading, so a
        first load left the middle of the canvas genuinely blank and the only word for it was a
        footnote in the far corner. Branching inside one centred box makes them exclusive by
        construction rather than by two conditions agreeing.

        Covers the whole canvas, so it must not intercept anything — an empty graph is still one you
        can pan and drop things onto.
      */}
      <Show when={loadingWholeGraph() || !nodes().length}>
        <Column
          pointerEvents="none"
          position="absolute"
          top="0"
          left="0"
          width="100%"
          height="100%"
          ax="center"
          ay="center"
        >
          {/*
            The empty state is sized as a page's placeholder, not as a footnote.

            It stands in the middle of a whole canvas — often the first thing a reader sees of a
            template — where `lg` and a footnote read as a caption for content that is about to
            appear. Icon at `xl`, body text and the narrow measure: the same scale every other
            full-surface placeholder uses, so a route that gates on one thing and a canvas that is
            empty for another do not look like two different qualities of nothing.
          */}
          <Show
            when={loadingWholeGraph()}
            fallback={
              <Column ax="center" ay="center" gap="400" maxWidth="var(--we-layout-xs)" px="400">
                <we-icon
                  name={props.emptyIcon ?? 'graph'}
                  size="xl"
                  gradient={props.emptyGradient ?? ''}
                  color={props.emptyGradient ? '' : 'text-faint'}
                />
                <we-text variant="body" color="text-muted" textAlign="center">
                  {props.empty ?? 'Nothing to show yet.'}
                </we-text>
                {/*
                  The one part of this box that takes the pointer back.

                  Everything around it is `pointerEvents: none`, because an empty graph is still one
                  you can pan and drop things onto — and a transparent sheet over the whole canvas
                  would swallow both. A control inside that sheet has to opt back in, or it renders,
                  looks pressable and does nothing.

                  `display: contents`, so the wrapper is not a box. A caller's action is usually a
                  node that decides for itself whether to draw anything — the canvas passes one
                  gated on there being no call — so a real element here would be an empty child on
                  every other reading, and the column's `gap` would put 16px of nothing under the
                  sentence. Pointer-events inherits through a contents box, which is what makes the
                  opt-in survive not having one.
                */}
                <Show when={props.emptyAction}>
                  <div style={{ display: 'contents', 'pointer-events': 'auto' }}>{props.emptyAction}</div>
                </Show>
              </Column>
            }
          >
            {/*
              Held back for a moment before it appears — see the stylesheet. A seed answered from a
              local cache resolves inside a frame, and a spinner that flashes on every fast load is
              worse than none at all.
            */}
            <Column class="we-graph__loading" ax="center" ay="center" gap="200">
              <we-animated-icon name="spinner" size="lg" />
              <we-text variant="footnote" color="text-muted">
                Loading graph…
              </we-text>
            </Column>
          </Show>
        </Column>
      </Show>
    </div>
  );
}

export type { GraphNode };
