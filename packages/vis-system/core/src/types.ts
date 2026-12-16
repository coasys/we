/**
 * The visualisation grammar: what a spec says, and the scene it is laid out to.
 *
 * The vocabulary is a subset of Vega-Lite's, so a spec reads the way a chart in that grammar reads
 * and an author (or a model) that knows one knows the other: a spec names a `mark`, maps fields of the
 * data to visual channels in `encoding`, and may reshape the data first in `transform`. Several specs
 * drawn over one another are a `layer`. Two things are WE's own: `slots`, which place the template's
 * own nodes at positions in the chart, and `time`, which ties a time axis to one of the app's clocks.
 *
 * What is not here is not drawn: {@link validateSpec} names it, so a spec copied from elsewhere says
 * what it lost rather than drawing something else quietly.
 */

/** One row of data: an object of fields. */
export type Datum = Record<string, unknown>;

/** How a channel's values are read. */
export type FieldType = 'quantitative' | 'nominal' | 'ordinal' | 'temporal';

export type MarkType = 'arc' | 'rect' | 'bar' | 'point' | 'line' | 'area' | 'rule' | 'text';

export type AggregateOp = 'count' | 'sum' | 'mean' | 'min' | 'max' | 'median' | 'q1' | 'q3' | 'distinct';

/** A length: pixels, or a share of what it is measured against (`"40%"` of the chart's radius). */
export type Length = number | `${number}%`;

/**
 * A mark: its type, and properties that hold for every datum unless a channel says otherwise.
 * Colours are theme roles (`accent`, `text-muted`, `green`), palette tokens (`green-500`) or CSS.
 */
export interface MarkDef {
  type: MarkType;
  color?: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeDash?: number[];
  opacity?: number;
  /** Arcs: the inner and outer radius, in pixels or as a share of the chart's radius. */
  innerRadius?: Length;
  outerRadius?: Length;
  /** Arcs: the gap between neighbouring arcs, in radians. */
  padAngle?: number;
  /** Rects, bars and arcs: rounded corners, in pixels. */
  cornerRadius?: number;
  /**
   * Bars: round only the end away from the baseline (the data end), leaving the end on the axis
   * square — Vega-Lite's word. A stacked segment rounds only when it is the last of its stack.
   */
  cornerRadiusEnd?: number;
  /**
   * Bars, rects, arcs and areas: a gap of this many pixels where neighbouring fills touch, cut from
   * the shape rather than stroked round it, so it shows the surface behind whatever that is.
   */
  gap?: number;
  /** Points: area in square pixels. Rules and lines: ignored. */
  size?: number;
  /** Points: `circle` (default), `square` or `diamond`. */
  shape?: 'circle' | 'square' | 'diamond';
  /** Bars and rects: the thickness across the axis in pixels — on a continuous axis, or narrower than a band (centred in it). */
  thickness?: number;
  /**
   * Rules between two points: bend the line into a curve, its middle lifted off the straight line by
   * this share of the line's length — `0.5` arcs a half-circle-ish hump. Positive bows toward the top
   * of the chart (toward the right for an upright rule), negative the other way. An arc diagram (an
   * answer joined to what it answers along a time axis) is a rule from `x` to `x2` with a bend.
   */
  bend?: number;
  /**
   * Lines and areas: `linear` (default), `step`, `monotone` (smooth, never overshooting a datum —
   * for measurements) or `basis` (a B-spline through the points' hull — for flows, a streamgraph).
   */
  interpolate?: 'linear' | 'step' | 'monotone' | 'basis';
  /**
   * Points: a beeswarm — each point keeps its x and is moved off its row's centre line, the least
   * it can be, until it overlaps no point placed before it. `padding` is the space between points
   * in pixels (default 1); `side` keeps them to one side of the line. Placement is deterministic.
   */
  dodge?: boolean | { padding?: number; side?: 'both' | 'up' | 'down' };
  /**
   * Text marks: push labels of this layer apart along an axis until they are `gap` pixels apart
   * (default the font size plus 3), keeping their order — direct labels at the ends of lines that
   * would otherwise overprint. `leader` draws a short line from a moved label back to where it was.
   *
   * With `tiers` (pixel offsets from the label's anchor, nearest first: `[30, 58, 86]`), labels are
   * taken left to right and each drops to the first tier where its box clears every label already on
   * that tier — the stems of an events timeline. `leader` then draws the stem from the anchor down to
   * the label. Negative tiers rise above the anchor.
   */
  avoid?: { axis?: 'x' | 'y'; gap?: number; leader?: boolean; tiers?: number[] };
  /**
   * Text marks: a band of the surface colour (or the colour named) behind the glyphs' outline, so a
   * label stays legible where it crosses other ink. `true` is a 4px halo in `surface`.
   */
  halo?: boolean | string;
  /** Text marks: hide a label that would not fit inside its mark's box (a treemap tile, a stream). */
  fit?: boolean;
  /**
   * Text marks: keep the label inside the plot. A label that would run past an edge moves to the
   * other side of its anchor (its `dx` mirrored, its alignment flipped), and is shifted in if it still
   * would not fit — the last label on a timeline, a milestone's name near the end of a roadmap.
   */
  contain?: boolean;
  /**
   * Text marks: a filled pill behind the label — a badge, like "Today" at the foot of a now line.
   * `color` names the fill; `padding` and `radius` are in pixels (defaults 6 and fully round). The
   * label's own colour should read on the fill (`on-accent`).
   */
  background?: string | { color: string; padding?: number; radius?: number };
  /**
   * Bars and rects: a solid strip along one side, drawn at full opacity whatever the mark's own —
   * the accent edge of a soft span. `side` defaults to `left`, `width` to 3 pixels.
   */
  edge?: { side?: 'left' | 'right' | 'top' | 'bottom'; width?: number; color?: string };
  /**
   * Areas: label each series inside itself at its thickest point, where the label fits. `minSize` is
   * the least thickness in pixels to label (default 16); `inset` skips that many points at each end
   * (default 3), so a label is not crammed against the edge. `color` is the label's ink (default
   * `on-accent`), or a map from series value to ink, for a fill a light label would not read on.
   */
  label?:
    | boolean
    | {
        minSize?: number;
        inset?: number;
        color?: string | Record<string, string>;
        fontSize?: number;
        fontWeight?: number | string;
      };
  /** Text marks: size, weight, alignment and offset. */
  fontSize?: number;
  fontWeight?: number | string;
  align?: 'left' | 'center' | 'right';
  baseline?: 'top' | 'middle' | 'bottom';
  dx?: number;
  dy?: number;
  /**
   * Text marks: where the `text2` channel's quieter text goes — `below` the label (default), or
   * `after` it on the same line, a count after a name: "Garden 3".
   */
  sub?: 'below' | 'after';
  /** Text marks: the text, when no `text` channel gives it. */
  text?: string;
  /** Polar text marks: the radius they sit at. */
  radius?: Length;
  /** Whether a press on the mark selects it. Default true for marks with data. */
  selectable?: boolean;
  /** Whether this layer is skipped by hit tests and the text alternative (a background). */
  decorative?: boolean;
  /**
   * Cartesian marks are clipped to the plot (default true), so a panned time axis never draws past
   * its edge. `false` lets a layer draw in the margin: end labels beside the last point.
   */
  clip?: boolean;
}

/** A scale's settings, as a channel overrides them. */
export interface ScaleDef {
  /**
   * `log` and `sqrt` are continuous like `linear`: log for values spanning orders of magnitude,
   * sqrt for sizes and radii that should read by area. `threshold` maps a number to the `range`
   * entry for the first `domain` break it is below (a colour key in steps). `identity` reads the
   * value as pixels from the plot's origin, for layouts that place marks themselves (a treemap).
   */
  type?: 'linear' | 'log' | 'sqrt' | 'band' | 'point' | 'ordinal' | 'time' | 'threshold' | 'identity';
  domain?: unknown[];
  range?: unknown[];
  /** Linear scales: include zero in the domain. Default true for bars and areas. */
  zero?: boolean;
  /** Round the domain out to nice values. Default true for linear scales without a domain. */
  nice?: boolean;
  /** Band scales: the share of a band left empty, 0–1. Default 0.1. */
  padding?: number;
  /** Band scales: the share left empty at the ends, when it differs from between bands. */
  paddingOuter?: number;
  /** Clamp values outside the domain to its ends. */
  clamp?: boolean;
  /** Reverse the range. */
  reverse?: boolean;
}

export interface AxisDef {
  /**
   * The axis's name: under the tick labels at the right end of an x axis, over the top of a y axis,
   * reading left to right (no rotated text).
   */
  title?: string;
  /** How many ticks to aim for. */
  tickCount?: number;
  /** Draw grid lines across the chart at each tick. */
  grid?: boolean;
  /**
   * A format for numbers (`d`, `.1f`, `%`), or for time when no calendar names the ticks, as a
   * pattern: `%b` (Sep), `%B` (September), `%e` (day, 28), `%d` (day, 08), `%Y` (2026), `%y` (26),
   * `%a` (Mon), `%H:%M`. `%b %e` reads "Sep 28", `%e %b` "28 Sep". Absent, the format follows the
   * span: month names for months (with the year marked where it turns), day and month for days.
   */
  format?: string;
  labels?: boolean;
  /**
   * Text to show for some tick values: `{ "40": "40+" }`, keyed by the value as the axis would
   * otherwise label it.
   */
  labelOverrides?: Record<string, string>;
  /** A y axis: labels right-aligned against the plot (default) or left-aligned in the margin. */
  labelAlign?: 'left' | 'right';
  /** Pixels between the axis line and its labels (default 6): room for dots sitting on the line. */
  labelPadding?: number;
  /** An x axis: under the plot (default) or over it. */
  orient?: 'bottom' | 'top';
  /**
   * Move the axis line this many pixels out from the plot's edge; negative moves it in — an axis
   * through the middle of a timeline, its labels over the line. Grid lines still span the plot.
   */
  offset?: number;
}

/** What a channel holds when one value is drawn for one datum. */
export interface ChannelDef {
  field?: string;
  type?: FieldType;
  /** A constant: drawn for every datum. */
  value?: unknown;
  aggregate?: AggregateOp;
  scale?: ScaleDef | null;
  /**
   * Stack values along this channel: `zero` (default for bars and areas with a color), `normalize`
   * (each stack sums to one: a 100% chart), `center` (stacks centred on the axis: a silhouette) or
   * `wiggle` (the baseline that moves the layers least: a streamgraph), or off.
   */
  stack?: 'zero' | 'normalize' | 'center' | 'wiggle' | boolean | null;
  /**
   * The order layers stack in: `input` (default, data order) or `insideOut` (the largest layers in
   * the middle, smaller ones outside — what a streamgraph wants).
   */
  stackOrder?: 'input' | 'insideOut';
  /** A value used where a WE expression over `datum` holds, the channel's own value otherwise. */
  condition?: { test: string; value: unknown };
  title?: string;
  axis?: AxisDef | null;
  /** Sort a band axis: `ascending`, `descending`, or by another channel (`-y`). */
  sort?: 'ascending' | 'descending' | string | null;
  /**
   * Band axes: group the categories by another field, each group under a header row naming it —
   * the workstreams of a roadmap. `header` is the header row's height and `gap` the space after each
   * group, in pixels (defaults 20 and 4); categories keep their order within a group.
   */
  group?: string | { field: string; header?: number; gap?: number };
  /** A WE number format for a text channel. */
  format?: string;
}

export type Channel =
  | 'x'
  | 'y'
  | 'x2'
  | 'y2'
  | 'theta'
  | 'theta2'
  | 'radius'
  | 'radius2'
  | 'color'
  | 'fill'
  | 'stroke'
  | 'opacity'
  | 'size'
  | 'text'
  | 'text2'
  | 'key'
  | 'detail'
  | 'tooltip';

export type Encoding = Partial<Record<Channel, ChannelDef>>;

export type Transform =
  | { filter: string }
  | { calculate: string; as: string }
  | {
      aggregate: { op: AggregateOp; field?: string; as: string }[];
      groupby?: string[];
    }
  | { fold: string[]; as?: [string, string] }
  | BinTransform
  | QuantileTransform
  | WaffleTransform
  | TreemapTransform
  | TreeRowsTransform;

/**
 * Bin a quantity into equal steps: each row gains the start and end of its bin (`as`, `as_end`, or
 * the two names given). Count the rows per bin with an `aggregate` after it, or a `count` on y.
 */
export interface BinTransform {
  bin: true | BinParams;
  field: string;
  as: string | [string, string];
}

export interface BinParams {
  /** The bin width. Absent, a 1-2-5 step that gives about `maxbins` bins. */
  step?: number;
  maxbins?: number;
  /** The range binned. Absent, the data's. */
  extent?: [number, number];
  /** Fold values beyond the extent into the end bins rather than dropping them ("40+"). */
  clamp?: boolean;
}

/** Quantiles of a field: one row per probability, `{ prob, value }` unless `as` names them. */
export interface QuantileTransform {
  quantile: string;
  probs?: number[];
  groupby?: string[];
  as?: [string, string];
}

/**
 * A waffle: `cells` squares (default 100) shared out by `field` by largest remainder, so they sum to
 * exactly the whole, laid in `columns` columns. One row per cell, carrying its group's fields, with
 * `col` and `row` (or the names in `as`). `order: 'column'` (default) fills up each column from the
 * bottom left, so each group is one block read left to right; `row` fills each row left to right.
 */
export interface WaffleTransform {
  waffle: string;
  cells?: number;
  columns?: number;
  order?: 'column' | 'row';
  as?: [string, string];
}

/**
 * A squarified treemap of a hierarchy given as grouping fields, outermost first: the rows are the
 * leaves, `field` their size. Output is one row per node, leaves and groups: `x0 y0 x1 y1` in pixels
 * across `size` (default the chart's plot), `depth` (0 the root, 1 the first group, …), `value`, and
 * the grouping fields down to its own. Encode it with `scale: { type: 'identity' }`.
 */
export interface TreemapTransform {
  treemap: string;
  groupby: string[];
  size?: [number, number];
  /** Tiles' aim for width over height (default the golden ratio). */
  ratio?: number;
  /** The gap between siblings, per depth (a number is the same for all). */
  paddingInner?: number | number[];
  /** Room left at the top of a group for its header. */
  paddingTop?: number | number[];
  /** Round edges to whole pixels. */
  round?: boolean;
}

/**
 * A hierarchy given as `id` and `parent` fields, laid out as an indented list: one row per node in
 * reading order (each node, then its children, depth first, siblings in data order). Each row gains,
 * in pixels for `scale: { type: 'identity' }`: `y` (the row's centre), `x` (its indent), and for the
 * rail drawn from its parent, `parentX` and `parentY`. And: `depth` (0 the roots), `row` (its place,
 * from 0), `children` (how many it has), `total` (its own `tree` field plus every descendant's),
 * `share` (`total` over the largest `total` at depth 1, or of the roots when there is one level),
 * `ownShare` (its own amount on the same scale), `odd` (every other row, for zebra stripes) and
 * `branch` (the id of its depth-1 ancestor, or its own at depth 0 or 1) — what a branch's colour keys
 * on. A node whose parent is not in the data is a root.
 */
export interface TreeRowsTransform {
  tree: string;
  id?: string;
  parent?: string;
  /** Row pitch in pixels (default 20). */
  rowHeight?: number;
  /** Indent per level in pixels (default 20). */
  indent?: number;
}

/** Where a slot places one of the chart's own child nodes. */
export type SlotAnchor =
  /** The middle of the chart: for a polar chart, sized to the free disc inside its innermost arcs. */
  | 'center'
  /** The middle of one mark of a layer, by the layer's `name` and the datum's index. */
  | { mark: string; index: number }
  /** One child per datum of a layer, in order: the rest of the children go here. */
  | { each: string }
  /** A point in data terms, read through the chart's scales: `{ x: "2026-05-01", y: 3 }`. */
  | { x?: unknown; y?: unknown; theta?: unknown; radius?: unknown };

export interface SlotDef {
  at: SlotAnchor;
  /** The box the node is drawn in, in pixels. Default: a centre slot fills the free disc; others fit their content. */
  width?: number;
  height?: number;
}

/** A time axis tied to one of the app's clocks. */
export interface TimeDef {
  /** The clock whose range in view is the x domain; panning and zooming the chart moves it. */
  clock?: string;
  /** A calendar document (or a shipped calendar's id) whose units name the ticks. */
  calendar?: unknown;
  /** The calendar units to tick by, largest first; the engine uses the finest that fits. */
  units?: string[];
  /** Whether pan and zoom are on. Default true when a clock is named. */
  interactive?: boolean;
  /** The narrowest and widest range a zoom may reach, in ms. */
  minSpan?: number;
  maxSpan?: number;
  /**
   * The range to show, ms or ISO dates: put into the clock's view (or the chart's own) when the chart
   * opens and again whenever this value changes, never on an unrelated redraw — so a timeline opens
   * on a year, or on the record the address names, and a drag after that is left alone.
   */
  view?: { from: number | string; to: number | string } | null;
}

export interface Padding {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

/**
 * Generated rows: one per number from `start` up to (not including) `stop`, `step` apart, each
 * `{ [as]: n }` (`as` defaults to `data`). Vega-Lite's word for it. For marks that come from a count
 * rather than from records: ticks round a dial, grains in a disc, a year's weeks. At most 10 000.
 */
export interface SequenceDef {
  start: number;
  stop: number;
  step?: number;
  as?: string;
}

/** A layer's rows: a list, `{ values }`, or `{ sequence }`. */
export type DataDef = { values: Datum[] } | { sequence: SequenceDef } | Datum[];

/** One drawable unit: a mark with its data, encoding and transforms, or a layer of them. */
export interface UnitSpec {
  /** Names the layer, for slots, selections and hit tests. */
  name?: string;
  data?: DataDef;
  mark?: MarkType | MarkDef;
  encoding?: Encoding;
  transform?: Transform[];
  layer?: UnitSpec[];
}

export interface VisSpec extends UnitSpec {
  /** Drawn size in pixels. Absent, the chart fills the box it is given. */
  width?: number;
  height?: number;
  padding?: number | Padding;
  /** A one-line description: the start of the text alternative. */
  description?: string;
  title?: string;
  slots?: SlotDef[];
  time?: TimeDef;
}

// ─── The scene ────────────────────────────────────────────────────────────────

/** What a scene mark is drawn as. */
export type ShapeKind = 'path' | 'rect' | 'circle' | 'line' | 'text';

export interface SceneMark {
  kind: ShapeKind;
  /** The layer's name, or `layer-<n>`. */
  layer: string;
  /** The datum's index within its layer, or -1 for axes and decoration. */
  index: number;
  datum: Datum | null;
  /** `data` for marks drawn from data, `axis`/`grid` for the chart's own furniture. */
  role: 'data' | 'axis' | 'grid' | 'label';
  d?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rx?: number;
  cx?: number;
  cy?: number;
  r?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  text?: string;
  fontSize?: number;
  fontWeight?: number | string;
  anchor?: 'start' | 'middle' | 'end';
  baseline?: 'hanging' | 'middle' | 'alphabetic';
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeDash?: number[];
  opacity?: number;
  /** Drawn past the plot's edge (the mark's `clip: false`). */
  unclipped?: boolean;
  /** Text: a band of this colour behind the glyphs' outline, `haloWidth` wide. */
  halo?: string;
  haloWidth?: number;
  /** Where a slot or a tooltip attaches: the mark's middle. */
  centre: { x: number; y: number };
  selectable: boolean;
  /** A short line naming what the mark shows, for tooltips and the text alternative. */
  title?: string;
  /** The datum's identity from the `key` channel, so a renderer keeps a mark's element across updates. */
  key?: string;
}

/** A slot placed: which child, and the box it is drawn in. */
export interface PlacedSlot {
  child: number;
  x: number;
  y: number;
  width?: number;
  height?: number;
  /** Centre the node on (x, y) rather than placing its corner there. */
  centred: boolean;
}

/** A positional scale as laid out, so a renderer can invert a pointer into data terms. */
export interface SceneScale {
  channel: 'x' | 'y';
  type: 'linear' | 'log' | 'sqrt' | 'band' | 'point' | 'time' | 'identity';
  domain: unknown[];
  range: [number, number];
}

export interface Scene {
  width: number;
  height: number;
  /** The plotting area inside the padding. */
  plot: { x: number; y: number; width: number; height: number };
  marks: SceneMark[];
  slots: PlacedSlot[];
  scales: SceneScale[];
  /** For a polar chart: its centre and radius. */
  polar?: { cx: number; cy: number; radius: number; free: number };
  /** The x domain of a time axis, in ms, when there is one. */
  timeDomain?: [number, number];
}
