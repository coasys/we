/**
 * Declarative styling — rules, not callbacks.
 *
 * The widget this replaces took `size?: (node) => number` and `color?: (node) => string`, which is
 * why no template ever used it: a schema is JSON and JSON has no functions. Every style decision here
 * is therefore data, and the match vocabulary is deliberately the one WE's schema system already uses
 * for `$filter` — `contains`, `exists`, `not`, `in` — so an author who can filter a list can style a
 * graph without learning a second dialect.
 *
 * Rules are evaluated in order and shallow-merged, last match winning per property. That makes
 * "everything is grey, beliefs are purple, *unresolved* beliefs are outlined" three rules that read
 * top to bottom, rather than one condition tree.
 *
 * Where a value genuinely has to be computed — size by centrality, colour by a scale — the answer is
 * not to grow this vocabulary toward a programming language. It is {@link MetricRef}: a named,
 * registered plugin, referenced from data with parameters. Same bargain the template system makes
 * with components.
 */
import type { GraphEdge, GraphNode, GraphValue } from './graph';
import type { EdgeCurve, EdgeSide } from './layout';

/** Operators a match clause may use against a node/edge field. Mirrors the schema system's `$filter`. */
export interface MatchOperators {
  not?: GraphValue | GraphValue[];
  contains?: string;
  exists?: boolean;
  in?: GraphValue[];
  gt?: number;
  lt?: number;
}

/**
 * A match clause. Keys are `kind`, `type`, `label`, `unresolved`, or `data.<field>`; sibling keys are
 * ANDed. A bare value means equality.
 */
export type MatchClause = Record<string, GraphValue | MatchOperators>;

/** Read a match key off a node or edge. `data.x` reaches into the data bag; everything else is a field. */
export function readField(subject: GraphNode | GraphEdge, key: string): unknown {
  if (key.startsWith('data.')) return subject.data?.[key.slice(5)];
  return (subject as unknown as Record<string, unknown>)[key];
}

function isOperators(value: unknown): value is MatchOperators {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  return ['not', 'contains', 'exists', 'in', 'gt', 'lt'].some((k) => k in value);
}

function matchesOperators(actual: unknown, ops: MatchOperators): boolean {
  if (ops.exists !== undefined) {
    const present = actual !== undefined && actual !== null;
    if (present !== ops.exists) return false;
  }
  if (ops.not !== undefined) {
    const excluded = Array.isArray(ops.not) ? ops.not : [ops.not];
    if (excluded.includes(actual as GraphValue)) return false;
  }
  if (ops.in !== undefined && !ops.in.includes(actual as GraphValue)) return false;
  if (ops.contains !== undefined) {
    if (typeof actual !== 'string') return false;
    if (!actual.toLowerCase().includes(ops.contains.toLowerCase())) return false;
  }
  if (ops.gt !== undefined && !(typeof actual === 'number' && actual > ops.gt)) return false;
  if (ops.lt !== undefined && !(typeof actual === 'number' && actual < ops.lt)) return false;
  return true;
}

/** Does a subject satisfy a clause? Sibling keys are ANDed; an empty clause matches everything. */
export function matches(subject: GraphNode | GraphEdge, clause?: MatchClause): boolean {
  if (!clause) return true;
  for (const [key, expected] of Object.entries(clause)) {
    const actual = readField(subject, key);
    if (isOperators(expected)) {
      if (!matchesOperators(actual, expected)) return false;
    } else if (actual !== expected) {
      return false;
    }
  }
  return true;
}

/**
 * A value computed by a registered metric rather than read off the node.
 *
 * This is the escape hatch, and it is the reason the rule vocabulary can stay small: anything
 * computational becomes a plugin with a name and parameters, so the data surface never has to grow
 * conditionals, arithmetic or scales.
 */
/**
 * What a computed metric is filed under: its id, and its options when it has any.
 *
 * By id alone, two rules reading `field` from different fields — a colour by weight and a size by
 * comment count — would be one metric computed once, and the options would have nowhere to go. That was
 * the bug this exists for: options were dropped on the way to `compute`, so `field` never knew which
 * field to read and every heat rule fell through to its fallback. Keys are sorted, so the same options
 * written in a different order are the same metric.
 */
export function metricKey(ref: { metric: string; options?: Record<string, unknown> }): string {
  if (!ref.options || !Object.keys(ref.options).length) return ref.metric;
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, sorted((value as Record<string, unknown>)[key])]),
          )
        : value;
  return `${ref.metric} ${JSON.stringify(sorted(ref.options))}`;
}

export interface MetricRef {
  /** Registered metric id — `degree`, `betweenness`, `community`, … */
  metric: string;
  /** Metric-specific options, passed through untouched. */
  options?: Record<string, unknown>;
  /** Map the metric's normalised 0..1 output onto an output range. */
  range?: [number, number];
  /**
   * Map onto a colour scale instead of a numeric range: a named one — `heat`, `cool`, `categorical` —
   * or two colours to blend between, `{ from, to }`, low to high.
   *
   * A named scale steps, and every one of them is the theme's: `categorical` is its ten palette hues,
   * `heat` and `cool` its accent and its blue mixed up out of the page, so the hot end is the
   * strongest colour in a dark theme as in a light one. A pair blends continuously, in OKLCH so the middle of the range looks like the
   * middle rather than a muddy detour. The pair is what a reader picking "cold" and "hot" for a heat
   * map needs, and the continuity is the point of it: with three cards, the middle one's colour says
   * whether it sits nearer the top or the bottom, which five steps cannot. Either colour may be a token,
   * a role or any CSS colour.
   */
  scale?: string | { from: string; to: string };
}

/**
 * A value read off the subject itself, rather than written into the rule.
 *
 * The sibling of {@link MetricRef}, and the other half of the same bargain: a metric answers
 * "computed from the graph's shape", this answers "already on the record". It exists because a rule
 * list is fixed when the template is written, and per-instance presentation is not — a canvas where
 * every card carries its own size and colour would otherwise need one rule per card, minted by
 * whatever drew them.
 *
 * `from` uses the {@link MatchClause} key vocabulary, so `data.canvasColor` reaches into the data bag
 * and a bare name reads a field. **A reference the subject cannot answer contributes nothing**: the
 * property falls through to whatever an earlier rule set, rather than to the built-in default. That
 * is what lets a per-card colour sit in front of a per-type colour and only override the cards that
 * actually carry one.
 */
export interface FieldRef<T> {
  /** Field path on the node or edge — `data.<field>`, or a bare field name. */
  from: string;
  /** Used when the field is present but the wrong type. Absence is *not* an error; it defers. */
  fallback?: T;
}

export type StyleValue<T> = T | MetricRef | FieldRef<T>;

/**
 * A card's outline. Only meaningful for `shape: 'card'`.
 *
 * Presentation a person chooses per card, which is why it is separate from `shape` rather than more
 * values on it: `shape: 'card'` is structural — it decides that the content goes *inside* the box —
 * and a card that stopped being a card the moment somebody rounded it would drop its content.
 */
export type CardShape = 'note' | 'square' | 'round' | 'triangle' | 'diamond' | 'pentagon' | 'hexagon';

export interface NodeStyle {
  /** Radius in world units, or the box's half-height for non-circular shapes. */
  size?: StyleValue<number>;
  /** Design token (`accent-500`) or CSS colour. Tokens resolve against the live theme. */
  color?: StyleValue<string>;
  borderColor?: string;
  borderWidth?: number;
  /**
   * A ring round a dot, standing clear of it — the one node a map is drawn around, such as the record
   * a neighbourhood was grown from. A colour (design token or CSS). Only on `shape: 'circle'`.
   *
   * Apart from `borderColor` because a border is the dot's own edge and reads as part of its colour;
   * a ring with a gap reads as a mark *on* the node, so it can say "this one" in any tone the dot is.
   * Apart from the selection, too, which is a state a press changes; this is what the data says.
   */
  ring?: string;
  /** The ring's thickness, in world units. Default 2. The gap inside it is the same. */
  ringWidth?: number;
  /**
   * `dashed` for a node that stands for something not yet settled — a suggestion nobody has kept.
   * Default `solid`. A line style rather than a colour because the difference is a state, and a card
   * keeps whatever fill a key gives it either way.
   */
  borderStyle?: 'solid' | 'dashed';
  /**
   * `circle` and `rect` draw in both DOM and canvas modes; `template` requires DOM.
   *
   * `card` is the post-it: a sized box with the label *inside* it, wrapped, rather than a mark with a
   * caption underneath. Worth being a shape rather than a flag because it changes what `size` means —
   * a card is `width` × `height`, not a radius — and because a canvas is mostly cards.
   */
  shape?: 'circle' | 'rect' | 'card' | 'chip' | 'template';
  /**
   * What a chip draws before its label: a `dot` in its colour, or `initials` on a disc of it — a
   * person's two letters. Only meaningful for `shape: 'chip'`.
   *
   * A chip is the node most maps want: a label in a rounded box exactly as wide as the label, so the
   * text is the node and nothing is cut. Sized by the engine from the label rather than measured
   * in the page, so a layout knows how much room every chip takes before anything is drawn, and the
   * box that is picked, the box lines end on and the box that is painted are one box.
   */
  lead?: 'dot' | 'initials' | 'mark' | 'icon';
  /** The letters for `lead: 'initials'`. Absent, the first letters of the label's first two words. */
  initials?: StyleValue<string>;
  /**
   * The glyph `lead: 'mark'` draws — a state read at a glance: `check` (done), `half` (under way),
   * `ring` (not started), `dashed` (not yet possible), `cross` (stopped). A field reference gives each
   * node its own; an unknown value draws a ring.
   */
  mark?: StyleValue<string>;
  /**
   * How a chip is filled: `tint` (the default) is a pale wash of its colour with a line of it round
   * the edge, the label in the page's text colour; `solid` fills with the colour itself and the label
   * goes light — for the few chips a map is organised around.
   */
  fill?: 'tint' | 'solid' | 'surface';
  /**
   * A second, quieter line under a chip's label — who and when, a count, a date. A field reference
   * (`{ from: 'data.when' }`) gives each node its own. Give the chip a larger `size` to make room.
   */
  detail?: StyleValue<string>;
  /**
   * Quiet text after a chip's label on the same line — a count, a size: "Compost rota 9". A field
   * reference gives each node its own.
   */
  meta?: StyleValue<string>;
  /** Letters in a small disc at a chip's trailing end — who holds it. A field reference per node. */
  trailing?: StyleValue<string>;
  /**
   * A chip's people, drawn as overlapping discs of their first letters at the start of its second
   * line — who holds a role. A list of names, or one name. A field reference per node.
   */
  avatars?: StyleValue<string | string[]>;
  /** `edge`: a bar of the chip's colour down its left side — the colour names the group, quietly. */
  accent?: 'edge';
  /** A chip's label weight: 600 sets a card's title. Default 400 (600 on a solid chip). */
  labelWeight?: number;
  /**
   * A chip's corner radius in pixels. Absent, a one-line chip is a pill and a two-line one (with a
   * `detail`) has small corners: set it for a chip that is a card in a map rather than a tag.
   */
  radius?: number;
  /** Card width in world units. Only meaningful for `shape: 'card'`; defaults to a readable box. */
  width?: StyleValue<number>;
  /** Card height. Defaults to `width` × 0.75, roughly a post-it. */
  height?: StyleValue<number>;
  /** The card's outline — see {@link CardShape}. Defaults to `note`. */
  cardShape?: StyleValue<CardShape>;
  /**
   * How large the card's *content* is drawn, as a multiplier. Default 1.
   *
   * Not a zoom and not a font size: it scales the whole content — text, images, everything the
   * content component draws — inside a box whose size does not change, so a smaller scale fits more
   * of the document into the same card. Presentation only. The document is untouched, and the same
   * post on another canvas can be shown at another scale.
   */
  contentScale?: StyleValue<number>;
  /**
   * Stacking order among nodes: higher is drawn in front, and is what a press on an overlap picks.
   * Default 0, and ties keep the order the graph already had.
   *
   * A style rather than a layout concern because on a canvas it is presentation a person chose per
   * card — "this photo goes on top of that note" — and it is kept beside the card's colour and size.
   * Rounded to a whole number, since that is all a stacking order can be.
   */
  z?: StyleValue<number>;
  opacity?: number;
  labelColor?: string;
  labelSize?: number;
  /** Hide the label below this zoom, so a dense graph stays readable when zoomed out. */
  labelMinZoom?: number;
  /**
   * Name of a registered node-content renderer to draw *inside* the node.
   *
   * The escape hatch `scalars()` has always pointed at — "anything else belongs behind a node
   * template". A label is one string, which is right for a mark with a caption and hopeless for a
   * card standing in for a document: a post holding an image, a task and three paragraphs shows as
   * its first sixty characters, and everything else in it silently is not there.
   *
   * Named rather than passed, like every other plugin here, so a template stays JSON. The component
   * itself arrives through the host bindings — which is what keeps a block renderer, and everything
   * it drags in, out of a graph package that is meant to be portable.
   *
   * Only meaningful on `shape: 'card'`. A dot has nowhere to put it.
   */
  content?: string;
  /**
   * Hide the content below this zoom, falling back to the label.
   *
   * The sibling of `labelMinZoom`, and the answer to the one thing that decides whether rich cards
   * scale: a hundred documents rendered at once is a hundred component trees, and at the zoom where
   * a canvas is a wall of coloured rectangles none of them can be read anyway.
   */
  contentMinZoom?: number;
  /**
   * Name of a registered badge to pin to the card's lower edge — a small mark a reader can press.
   *
   * Not content, on purpose. A card's content is inert: it takes no pointer events, so a press anywhere
   * on the card picks it up, and it is clipped to the card's shape and box, so the end of a long note is
   * cut off. A mark somebody is meant to press cannot live there. A badge sits on the card's edge,
   * outside the clip, takes its own presses and never starts a drag — a reaction on a card, pressed
   * without opening anything.
   *
   * Named, and supplied through the host bindings, for the reason `content` is. Only on a card.
   */
  badge?: string;
  /**
   * Whether the label grows and shrinks with the camera. Default `true`.
   *
   * `false` pins it to a constant on-screen size, which keeps text readable at any zoom — right for a
   * map you navigate by reading, wrong for a canvas where the text *is* the artwork.
   *
   * Only the label. A node's mark always scales: its size is world units and so is its hit area, and
   * letting the two disagree is precisely the class of bug where what you can click stops matching
   * what you can see.
   */
  scaleLabelWithZoom?: boolean;
  /**
   * A Phosphor icon name. A card draws it before its label; a mark (`circle`, `rect`) draws it inside
   * itself, with its label under it as ever — a round glyph and its name. A field reference
   * (`{ from: 'data.icon' }`) lets each node carry its own, as a colour can.
   */
  icon?: StyleValue<string>;
  /**
   * The colour the icon is drawn in, where it is not the border's: a mark in a quiet ring whose glyph
   * says what kind of thing it is. A design token or CSS colour. Absent, the glyph takes the border's.
   */
  iconColor?: string;
  image?: string;
  /**
   * Drawn, never picked: a press over it lands on what is beneath, the canvas included, so it pans.
   * For a frame around a group of cards, or a caption on the board, which would otherwise swallow
   * every press inside its box.
   */
  passive?: boolean;
  /**
   * Where a card's label sits: `top` (the default), where a note's first line starts, or `center`,
   * its middle on the card's middle, for a card that is a name and nothing more.
   */
  labelAlign?: 'top' | 'center';
  /**
   * `false`: no fade at the bottom of a card whose text runs past it. The fade says "there is more,
   * open it", which is right for a note and wrong for a card that is only ever a name.
   */
  fade?: boolean;
  /** Name of a registered node renderer, when the built-in shapes are not enough. */
  renderer?: string;
}

export interface EdgeStyle {
  width?: StyleValue<number>;
  color?: StyleValue<string>;
  opacity?: number;
  /** `bezier` is the readable default for dense graphs; `orthogonal` suits trees and flows. */
  /**
   * See `EdgeCurve`. `bezier` and `orthogonal` are accepted as the previous names for `arc` and
   * `step`, so templates written against them keep working.
   */
  curve?: EdgeCurve | 'bezier' | 'orthogonal';
  arrow?: 'none' | 'target' | 'both';
  dashed?: boolean;
  /** Drawn as round dots rather than dashes: a third kind of line beside solid and dashed. Wins over `dashed`. */
  dotted?: boolean;
  /**
   * Whether stroke width grows with the camera. Default `true`.
   *
   * `true` treats the edge as part of the drawing, which is what a canvas wants — zoom in and the line
   * gets thicker, like ink. `false` keeps it a constant on-screen width, which is what a large network
   * wants, since hairlines vanish when you zoom out to see the whole thing.
   */
  scaleWithZoom?: boolean;
  showLabel?: boolean;
  labelColor?: string;
  /**
   * Draw the label as a chip — body-sized text on a plate. For a label that is part of what the drawing
   * says and has to be read at a glance; the plate covers the line under it.
   */
  labelPlate?: boolean;
  /**
   * Which side of each node the line leaves and arrives on — see {@link EdgeSide}.
   *
   * Normally derived from where the two nodes are, which is right on a canvas: a line between two cards
   * somebody placed should take the shortest sensible path. It is wrong wherever the *arrangement*
   * carries the meaning. In a downward tree a parent's children sit below it and spread sideways, so the
   * geometry attaches the outer ones to their left and right edges while the middle one gets its top —
   * three children, three different-looking relationships, when they are the same relationship.
   * `{ sourceAnchor: 's', targetAnchor: 'n' }` says "these hang off the bottom" and the rank reads as one.
   *
   * A rule, so it is behind an edge's own stored anchors rather than in front of them: those are one
   * canvas's tidying of one connection, which is the more specific fact, exactly as a card's own colour
   * sits in front of its type's.
   */
  sourceAnchor?: EdgeSide;
  targetAnchor?: EdgeSide;
  /**
   * Ignore what one canvas has tidied about this connection — its stored anchors and the points it is bent
   * through — and draw it as the rules say.
   *
   * The precedence above is right on a canvas and wrong wherever the ARRANGEMENT is what carries the
   * meaning. In a tree every child hangs off its parent's underside and is met at its own top, and that
   * uniformity is the whole of what makes a rank readable — so a line somebody once pulled to a card's left
   * side, or bent around something that is no longer in the way, is one card disagreeing with the shape for
   * a reason that belonged to a different reading of the same records.
   *
   * Nothing is unwritten. The route is still stored, still the canvas's, and comes back the moment the
   * arrangement that reads it does — and the change of shape in between is animated rather than snapped:
   * the engine routes the line both with and without its bend and blends the two control point by control
   * point for the duration of the travel. That only happens for a line somebody bent, whose bend is actually
   * appearing or going away, which is why turning this on costs nothing for the lines that have no bend.
   */
  ignoreRoute?: boolean;
}

/** One rule: match, then apply. A rule with no `when` is the base style. */
export interface StyleRule<TStyle> {
  when?: MatchClause;
  style: TStyle;
}

/**
 * An ordered rule list, where an entry may itself be a list.
 *
 * Nesting exists because a schema cannot build one array out of two. `$concat` joins strings, and
 * there is no array-merge operator — so a template that wants a base rule plus one rule *per row of
 * data* has no way to write the combined array, and styling driven by a community's own vocabulary
 * is unreachable. That is the case this is for: a `$map` over the relationship kinds a space has
 * named produces a rule each, and it sits in the list beside the hand-written ones.
 *
 * Flattened before use, so precedence reads exactly as written — a nested group applies in the
 * position it occupies, and later matches still win per property.
 */
export type StyleRules<TStyle> = (StyleRule<TStyle> | StyleRule<TStyle>[])[];

export type NodeStyleRules = StyleRules<NodeStyle>;
export type EdgeStyleRules = StyleRules<EdgeStyle>;

/**
 * A registered metric.
 *
 * Runs over the visible graph on demand — a user action, an expansion settling — never per frame.
 * Returns a value per node, which the core normalises before a {@link MetricRef} maps it onto a range
 * or a scale.
 */
export interface Metric {
  id: string;
  description?: string;
  /**
   * `nodes` are the nodes as everything downstream sees them, **data included**.
   *
   * It used to be `{ id }` alone, on the reasoning that a metric is about the graph's *shape*. That
   * was true of the two that existed and false of the interesting one: "colour by how strongly people
   * feel about this" reads a number off the node and needs to know the range the rest of the graph
   * spans, which is exactly a metric's job and is impossible from ids. Widening it costs the existing
   * metrics nothing — they go on reading `id` — and is what `field` is built on.
   */
  compute(
    graph: { nodes: GraphNode[]; edges: { source: string; target: string }[] },
    options?: Record<string, unknown>,
  ): Map<string, number>;
}

/**
 * What each card shape is actually drawn as, in fractions of its box, clockwise from the top.
 *
 * **One outline, four consumers.** The renderer already derived three things from these points so
 * they could not disagree — the clip a card is cut to, the ring behind it when it is selected, and
 * the floats its text wraps to. The fourth is where an edge attaches, and it was the one that did
 * not: routing met the card's *box*, which is what the shape is cut *out of*. Where the outline
 * touches the box there was no gap and nothing looked wrong; where it does not, the line stopped in
 * mid-air — 45px short of a triangle's side on a 180px card, a quarter of its width.
 *
 * So the table lives here, in the vocabulary both sides share, rather than in the renderer that
 * happened to need it first.
 *
 * Only the shapes a radius cannot make. `square` and `note` are the box (a note's corner radius is
 * small enough that nothing attaches inside it), and `round` is the ellipse inscribed in the box —
 * exact by formula, and a polygon of it would be an approximation of something already known.
 */
export const CARD_SILHOUETTES: Partial<Record<CardShape, readonly (readonly [number, number])[]>> = {
  triangle: [
    [0.5, 0],
    [1, 1],
    [0, 1],
  ],
  diamond: [
    [0.5, 0],
    [1, 0.5],
    [0.5, 1],
    [0, 0.5],
  ],
  pentagon: [
    [0.5, 0],
    [1, 0.38],
    [0.82, 1],
    [0.18, 1],
    [0, 0.38],
  ],
  hexagon: [
    [0.25, 0],
    [0.75, 0],
    [1, 0.5],
    [0.75, 1],
    [0.25, 1],
    [0, 0.5],
  ],
};

/** The outline of a shape that has one — a cut card. `undefined` for a box, an ellipse, or a dot. */
export function cardSilhouette(shape?: CardShape): readonly (readonly [number, number])[] | undefined {
  return shape ? CARD_SILHOUETTES[shape] : undefined;
}

/**
 * How many points a circle is worth while it is turning into something else.
 *
 * Only ever seen mid-morph: at rest a round card is drawn by a border radius and attached to by formula,
 * both exact. Forty-eight because the polygon is visible from the first frame — the card is clipped to
 * it — and at twenty-four a large card's facets could be picked out.
 */
const ROUND_STEPS = 48;

/**
 * How much of a note's corner is rounded, as a fraction of its box, and in how many steps.
 *
 * A card is clipped to its polygon for the whole of a blend, so a note given four sharp corners could not
 * show its radius until the clip stopped — it would appear in one step at the end. A rounded polygon keeps
 * the corner round throughout. A twelfth is close to the radius token at the sizes a card is read at, and
 * four steps reads as a curve rather than a chamfer.
 */
const NOTE_CORNER = 1 / 12;
const CORNER_STEPS = 4;

/** One corner of a rounded box, as points, turning from `fromAngle` a quarter turn clockwise. */
function noteCorner(cx: number, cy: number, fromAngle: number): (readonly [number, number])[] {
  return Array.from({ length: CORNER_STEPS + 1 }, (_, i) => {
    const angle = fromAngle + (i / CORNER_STEPS) * (Math.PI / 2);
    return [cx + NOTE_CORNER * Math.cos(angle), cy + NOTE_CORNER * Math.sin(angle)] as const;
  });
}

/**
 * Every shape as a polygon, for the one job a name cannot do: turning into another shape.
 *
 * `CARD_SILHOUETTES` is deliberately partial — a box and an ellipse are better described by a radius than
 * by points — but a name does not interpolate, and a border radius cannot be lerped against a polygon. So
 * these are the same shapes in the one representation that can be blended, and they are transient: nothing
 * draws from them at rest, which is what makes their fidelity compromises free. Point counts are kept
 * minimal because four things read an outline every frame; blending and stringifying 200 cards costs
 * 0.12–0.84 ms a frame depending on the pair.
 */
export const MORPH_OUTLINES: Record<CardShape, readonly (readonly [number, number])[]> = {
  /*
    A rounded box, clockwise from the top-left corner's start — see `NOTE_CORNER` for why it is rounded
    rather than the four points a box would take.
  */
  note: [
    ...noteCorner(NOTE_CORNER, NOTE_CORNER, Math.PI),
    ...noteCorner(1 - NOTE_CORNER, NOTE_CORNER, -Math.PI / 2),
    ...noteCorner(1 - NOTE_CORNER, 1 - NOTE_CORNER, 0),
    ...noteCorner(NOTE_CORNER, 1 - NOTE_CORNER, Math.PI / 2),
  ],
  // Square keeps its four, because its corners are the point of choosing it over a note.
  square: [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ],
  round: Array.from({ length: ROUND_STEPS }, (_, i) => {
    const angle = -Math.PI / 2 + (i / ROUND_STEPS) * Math.PI * 2;
    return [0.5 + 0.5 * Math.cos(angle), 0.5 + 0.5 * Math.sin(angle)] as const;
  }),
  triangle: CARD_SILHOUETTES.triangle!,
  diamond: CARD_SILHOUETTES.diamond!,
  pentagon: CARD_SILHOUETTES.pentagon!,
  hexagon: CARD_SILHOUETTES.hexagon!,
};

/** The polygon a shape is blended as — see {@link MORPH_OUTLINES}. */
export function morphOutline(shape?: CardShape): readonly (readonly [number, number])[] {
  return MORPH_OUTLINES[shape ?? 'note'] ?? MORPH_OUTLINES.note;
}
