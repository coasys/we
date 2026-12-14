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

export type AggregateOp = 'count' | 'sum' | 'mean' | 'min' | 'max' | 'median' | 'distinct';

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
  /** Rects and bars: rounded corners, in pixels. */
  cornerRadius?: number;
  /** Points: area in square pixels. Rules and lines: ignored. */
  size?: number;
  /** Points: `circle` (default) or `square`. */
  shape?: 'circle' | 'square';
  /** Bars and rects: the thickness across the axis in pixels — on a continuous axis, or narrower than a band (centred in it). */
  thickness?: number;
  /**
   * Rules between two points: bend the line into a curve, its middle lifted off the straight line by
   * this share of the line's length — `0.5` arcs a half-circle-ish hump. Positive bows toward the top
   * of the chart (toward the right for an upright rule), negative the other way. An arc diagram (an
   * answer joined to what it answers along a time axis) is a rule from `x` to `x2` with a bend.
   */
  bend?: number;
  /** Lines and areas: `linear` (default) or `step`. */
  interpolate?: 'linear' | 'step';
  /** Text marks: size, weight, alignment and offset. */
  fontSize?: number;
  fontWeight?: number | string;
  align?: 'left' | 'center' | 'right';
  baseline?: 'top' | 'middle' | 'bottom';
  dx?: number;
  dy?: number;
  /** Text marks: the text, when no `text` channel gives it. */
  text?: string;
  /** Polar text marks: the radius they sit at. */
  radius?: Length;
  /** Whether a press on the mark selects it. Default true for marks with data. */
  selectable?: boolean;
  /** Whether this layer is skipped by hit tests and the text alternative (a background). */
  decorative?: boolean;
}

/** A scale's settings, as a channel overrides them. */
export interface ScaleDef {
  type?: 'linear' | 'band' | 'point' | 'ordinal' | 'time';
  domain?: unknown[];
  range?: unknown[];
  /** Linear scales: include zero in the domain. Default true for bars and areas. */
  zero?: boolean;
  /** Round the domain out to nice values. Default true for linear scales without a domain. */
  nice?: boolean;
  /** Band scales: the share of a band left empty, 0–1. Default 0.1. */
  padding?: number;
  /** Clamp values outside the domain to its ends. */
  clamp?: boolean;
  /** Reverse the range. */
  reverse?: boolean;
}

export interface AxisDef {
  title?: string;
  /** How many ticks to aim for. */
  tickCount?: number;
  /** Draw grid lines across the chart at each tick. */
  grid?: boolean;
  /** A format for numbers (`d`, `.1f`, `%`) or for time when no calendar names the ticks. */
  format?: string;
  labels?: boolean;
}

/** What a channel holds when one value is drawn for one datum. */
export interface ChannelDef {
  field?: string;
  type?: FieldType;
  /** A constant: drawn for every datum. */
  value?: unknown;
  aggregate?: AggregateOp;
  scale?: ScaleDef | null;
  /** Stack values along this channel: `zero` (default for bars and areas with a color), `normalize`, or off. */
  stack?: 'zero' | 'normalize' | boolean | null;
  /** A value used where a WE expression over `datum` holds, the channel's own value otherwise. */
  condition?: { test: string; value: unknown };
  title?: string;
  axis?: AxisDef | null;
  /** Sort a band axis: `ascending`, `descending`, or by another channel (`-y`). */
  sort?: 'ascending' | 'descending' | string | null;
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
  | 'key'
  | 'tooltip';

export type Encoding = Partial<Record<Channel, ChannelDef>>;

export type Transform =
  | { filter: string }
  | { calculate: string; as: string }
  | {
      aggregate: { op: AggregateOp; field?: string; as: string }[];
      groupby?: string[];
    };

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
  type: 'linear' | 'band' | 'point' | 'time';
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
