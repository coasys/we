/**
 * What a template may write inside a `VisChart`'s `spec`: the marks, channels, transforms, scales,
 * slot anchors and time binding the engine draws.
 *
 * Picked up by `@we/ai-context` (`context: { type: 'plugins' }` in this package's `package.json`) so
 * an author — or a model — composing a chart sees the subset as it is, rather than the full grammar it
 * resembles. What is outside the subset is named by `validateSpec` in `@we/vis-core`, and by the
 * `visProblems` function this module contributes, so a spec written from memory of the full grammar
 * says what it lost.
 *
 * Keep the examples runnable: each is a spec the engine draws as written.
 */
import type { PluginCatalog, PluginEntry } from '@we/schema-shared';

const COLOUR = 'A theme role (accent, text-muted, green, blue), a palette position (green-500) or CSS.';

const marks: PluginEntry[] = [
  {
    id: 'bar',
    category: 'mark',
    description:
      'Bars: from zero to the value along the quantitative axis, across a band of the other. With x and x2 on a time axis and y on lanes, a span (a roadmap task, a project). Stacks when a color field splits a band.',
    options: [
      { name: 'cornerRadius', type: 'number', description: 'Rounded corners, px.' },
      {
        name: 'thickness',
        type: 'number',
        description: 'Across the axis, px: on a time axis, or narrower than a lane band (centred in it).',
      },
      { name: 'color', type: 'string', description: COLOUR },
    ],
    example:
      '{ "mark": "bar", "encoding": { "x": { "field": "day", "type": "nominal" }, "y": { "field": "posts", "type": "quantitative", "aggregate": "sum" } } }',
  },
  {
    id: 'rect',
    category: 'mark',
    description: 'A box from x to x2 and y to y2; a channel left out fills the plot that way (a background band).',
    options: [
      { name: 'cornerRadius', type: 'number' },
      { name: 'decorative', type: 'boolean', description: 'Not hit-tested and left out of the text alternative.' },
    ],
    example:
      '{ "mark": { "type": "rect", "color": "accent-soft", "decorative": true }, "encoding": { "x": { "field": "from", "type": "temporal" }, "x2": { "field": "to" } } }',
  },
  {
    id: 'point',
    category: 'mark',
    description: 'A dot at x, y (or at theta, radius in a polar chart).',
    options: [
      { name: 'size', type: 'number', description: 'Area in square px; default 48.' },
      { name: 'shape', type: "'circle' | 'square'" },
    ],
    example:
      '{ "mark": "point", "encoding": { "x": { "field": "at", "type": "temporal" }, "y": { "field": "lane", "type": "nominal" } } }',
  },
  {
    id: 'line',
    category: 'mark',
    description: 'A line through the data sorted along x, one per color value. Cartesian only.',
    options: [
      { name: 'interpolate', type: "'linear' | 'step'" },
      { name: 'strokeWidth', type: 'number' },
      { name: 'strokeDash', type: 'number[]' },
    ],
    example:
      '{ "mark": "line", "encoding": { "x": { "field": "day", "type": "temporal" }, "y": { "field": "count", "type": "quantitative" } } }',
  },
  {
    id: 'area',
    category: 'mark',
    description: 'A filled band under a line, or between y and y2; stacks by color. Cartesian only.',
    options: [{ name: 'interpolate', type: "'linear' | 'step'" }],
    example:
      '{ "mark": "area", "encoding": { "x": { "field": "day", "type": "temporal" }, "y": { "field": "count", "type": "quantitative" }, "color": { "field": "kind" } } }',
  },
  {
    id: 'rule',
    category: 'mark',
    description:
      'A line: across the whole plot at an x (or a y) — a now line, a target — or from y to y2 at x, or x to x2 at y. With a bend, the line from x to x2 arcs: an arc diagram joining an answer to what it answers. In a polar chart, a hand from innerRadius to outerRadius at theta.',
    options: [
      { name: 'strokeDash', type: 'number[]' },
      {
        name: 'bend',
        type: 'number',
        description: 'Arc the line: its middle lifted by this share of its length (positive bows up).',
      },
      { name: 'innerRadius', type: 'number | "N%"', description: 'Polar: where the hand starts.' },
    ],
    example:
      '{ "data": [{}], "transform": [{ "calculate": "now", "as": "at" }], "mark": { "type": "rule", "color": "danger" }, "encoding": { "x": { "field": "at", "type": "temporal" } } }',
  },
  {
    id: 'arc',
    category: 'mark',
    description:
      'A ring segment or pie slice. theta nominal: equal segments, one per value. theta quantitative alone: a pie, each datum its share. theta with theta2 (or a scale domain): a span of the circle. radius nominal: one ring per value. Rings of one chart share its centre; layers with different innerRadius/outerRadius nest.',
    options: [
      { name: 'innerRadius', type: 'number | "N%"', description: 'px, or a share of the chart radius.' },
      { name: 'outerRadius', type: 'number | "N%"' },
      { name: 'padAngle', type: 'number', description: 'Gap between neighbours, radians.' },
    ],
    example:
      '{ "mark": { "type": "arc", "innerRadius": "60%", "padAngle": 0.01 }, "encoding": { "theta": { "field": "season", "type": "nominal" }, "color": { "field": "season" } } }',
  },
  {
    id: 'text',
    category: 'mark',
    description: 'A label at x, y, or in a polar chart at the middle of theta and at mark.radius.',
    options: [
      { name: 'text', type: 'string', description: 'The text when no text channel gives it.' },
      { name: 'radius', type: 'number | "N%"', description: 'Polar: how far out the label sits.' },
      { name: 'fontSize', type: 'number' },
      { name: 'fontWeight', type: 'number | string' },
      { name: 'align', type: "'left' | 'center' | 'right'" },
      { name: 'baseline', type: "'top' | 'middle' | 'bottom'" },
      { name: 'dx', type: 'number' },
      { name: 'dy', type: 'number' },
    ],
    example:
      '{ "mark": { "type": "text", "radius": "85%" }, "encoding": { "theta": { "field": "season", "type": "nominal" }, "text": { "field": "season" } } }',
  },
];

const channel = (id: string, description: string): PluginEntry => ({ id, category: 'channel', description });

const channels: PluginEntry[] = [
  channel(
    'x',
    'Horizontal position. temporal makes a time axis (bound to spec.time when given); nominal/ordinal a band axis; quantitative a linear one.',
  ),
  channel('y', 'Vertical position. A nominal y lists lanes from the top down.'),
  channel('x2', 'Where a bar, rect or rule ends along x: a span from x to x2.'),
  channel('y2', 'Where a bar, rect, rule or area ends along y.'),
  channel('theta', 'Angle, clockwise from twelve o’clock. Makes the chart polar.'),
  channel('theta2', 'Where an arc ends: a span of the circle from theta to theta2.'),
  channel(
    'radius',
    'Distance from the centre: quantitative scales from innerRadius to outerRadius; nominal gives each value its own ring.',
  ),
  channel('radius2', 'Where an arc starts radially, with radius its outer edge.'),
  channel(
    'color',
    'Fill (and stroke of lines). A field: a palette by value, or a blend for quantitative; scale.range names the colours. value: one colour.',
  ),
  channel('fill', 'Fill only.'),
  channel('stroke', 'Outline only.'),
  channel('opacity', 'Opacity, 0–1; a quantitative field scales from 0.15 to 1.'),
  channel('size', 'Point area; a quantitative field scales from 12 to 320 square px.'),
  channel('text', 'A text mark’s text; format applies to numbers.'),
  channel('key', 'A datum’s identity, so selection survives the data changing.'),
  channel(
    'tooltip',
    'What hovering a mark (and its row in the text alternative) shows; by default every encoded field.',
  ),
];

const transforms: PluginEntry[] = [
  {
    id: 'filter',
    category: 'transform',
    description: 'Keep the rows a WE expression over datum holds for (WE expressions, not Vega’s).',
    example: '{ "transform": [{ "filter": "datum.kind == \'voice\' && datum.count > 0" }] }',
  },
  {
    id: 'calculate',
    category: 'transform',
    description: 'Add a field computed by a WE expression over datum, index and now (the current time, ms).',
    options: [{ name: 'as', type: 'string', description: 'The new field.' }],
    example: '{ "transform": [{ "calculate": "datum.minutes / 60", "as": "hours" }] }',
  },
  {
    id: 'aggregate',
    category: 'transform',
    description:
      'Group by fields and summarise: count, sum, mean, min, max, median, distinct. A channel may also aggregate itself (y: { field, aggregate: "sum" }).',
    options: [
      { name: 'aggregate', type: '{ op, field?, as }[]' },
      { name: 'groupby', type: 'string[]' },
    ],
    example: '{ "transform": [{ "aggregate": [{ "op": "count", "as": "n" }], "groupby": ["author"] }] }',
  },
];

const scales: PluginEntry[] = ['linear', 'band', 'point', 'ordinal', 'time'].map((id) => ({
  id,
  category: 'scale',
  description:
    id === 'time'
      ? 'Instants on a time axis; ticks come from spec.time.calendar’s units when one is named, else from the gregorian calendar.'
      : id === 'linear'
        ? 'Numbers. Options on a channel’s scale: domain, range, zero, nice, clamp, reverse.'
        : id === 'band'
          ? 'Categories as bands (bars); padding sets the gap.'
          : id === 'point'
            ? 'Categories as points (lines, dots).'
            : 'Categories to colours, by scale.range.',
}));

const slots: PluginEntry[] = [
  {
    id: 'center',
    category: 'slot',
    description:
      'The chart’s middle; in a polar chart sized to the free disc inside its innermost ring, so a node (or another chart) placed there nests.',
    example: '{ "slots": [{ "at": "center" }] }',
  },
  {
    id: 'each',
    category: 'slot',
    description:
      'One child node per datum of a named layer, each centred on its mark: the remaining children are consumed in order.',
    example: '{ "slots": [{ "at": { "each": "months" }, "width": 40, "height": 40 }] }',
  },
  {
    id: 'mark',
    category: 'slot',
    description: 'The middle of one mark, by layer name and datum index.',
    example: '{ "slots": [{ "at": { "mark": "seasons", "index": 2 } }] }',
  },
  {
    id: 'point',
    category: 'slot',
    description:
      'A point in data terms, read through the chart’s scales: { x, y }, or { theta, radius } in a polar chart.',
    example: '{ "slots": [{ "at": { "x": "2026-05-01", "y": "Moments" } }] }',
  },
];

const time: PluginEntry = {
  id: 'time',
  category: 'time',
  description:
    'spec.time ties the x axis to one of the app’s clocks: the clock’s range in view is the axis, and dragging pans it, the wheel and +/- zoom it, so a globe or list on the same clock moves with the chart. calendar (a shipped id such as mementer, or a Space calendar) names the ticks by its units, the finest of units that fits.',
  options: [
    { name: 'clock', type: 'string', description: 'The clock’s name; the VisChart clock prop overrides it.' },
    { name: 'calendar', type: 'string | Calendar', description: 'A shipped calendar id or a calendar document.' },
    { name: 'units', type: 'string[]', description: 'The calendar units to tick by, largest first.' },
    { name: 'interactive', type: 'boolean', description: 'Pan and zoom; default true.' },
    { name: 'minSpan', type: 'number', description: 'The narrowest view a zoom reaches, ms.' },
    { name: 'maxSpan', type: 'number', description: 'The widest, ms.' },
    {
      name: 'view',
      type: '{ from, to }',
      description:
        'The range to open at, ms or ISO: put into the clock’s view when the chart opens and whenever it changes, never on an unrelated redraw.',
    },
  ],
  example: '{ "time": { "clock": "main", "calendar": "mementer", "units": ["game", "spin", "play"] } }',
};

export const VIS_CATALOG: PluginCatalog = {
  component: 'VisChart',
  description:
    'VisChart draws a spec: a subset of Vega-Lite’s grammar (mark, encoding, layer, transform) plus slots (template children placed at positions in the chart) and time (an x axis bound to a clock). Data comes from the data prop or data.values in the spec or a layer, or is generated by data.sequence { start, stop, step?, as? } (one row per number, as rows of { [as]: n }: ticks round a dial, grains in a disc); layers inherit data and encoding. Expressions in filter, calculate and condition.test are WE expressions over datum. Not drawn: facet/concat/repeat, selections declared in the spec (use onSelect, onHover, onBrush), maps (use the globe), 3D, log/pow scales, binning and time units (use calculate). visProblems({ spec }) lists what a spec uses that is not drawn.',
  placements: [{ prop: 'spec', key: 'mark', categories: ['mark'] }],
  plugins: [...marks, ...channels, ...transforms, ...scales, ...slots, time],
};
