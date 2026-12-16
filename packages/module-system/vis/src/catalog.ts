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
        name: 'cornerRadiusEnd',
        type: 'number',
        description: 'Round only the data end (the top of a stack), leaving the baseline end square.',
      },
      { name: 'gap', type: 'number', description: 'px cut between touching fills: stacked segments, histogram bins.' },
      {
        name: 'thickness',
        type: 'number',
        description: 'Across the axis, px: on a time axis, or narrower than a lane band (centred in it).',
      },
      {
        name: 'edge',
        type: "{ side?: 'left' | 'right' | 'top' | 'bottom', width?, color? }",
        description: 'A solid strip along one side at full opacity: the accent edge of a soft span.',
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
      { name: 'shape', type: "'circle' | 'square' | 'diamond'", description: 'Default circle.' },
      {
        name: 'dodge',
        type: "true | { padding?, side?: 'both' | 'up' | 'down' }",
        description: 'A beeswarm: each point moved off its row’s line the least it can until none overlap.',
      },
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
      { name: 'interpolate', type: "'linear' | 'step' | 'monotone' | 'basis'" },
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
    options: [
      { name: 'interpolate', type: "'linear' | 'step' | 'monotone' | 'basis'" },
      {
        name: 'label',
        type: 'true | { minSize?, inset?, color?, fontSize?, fontWeight? }',
        description:
          'Name each series inside itself at its thickest point, where at least minSize px (16) thick. color: an ink, or a map from series value to ink (on-warning on yellow).',
      },
    ],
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
      { name: 'cornerRadius', type: 'number', description: 'Rounded corners, px.' },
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
      {
        name: 'avoid',
        type: "{ axis?: 'x' | 'y', gap?, leader?, tiers? }",
        description:
          'Push this layer’s labels apart, keeping their order; leader draws a line back from a moved one. tiers (px from the anchor, [30, 58, 86]): each label, left to right, takes the first tier where it clears the labels there, on a stem (leader).',
      },
      {
        name: 'contain',
        type: 'boolean',
        description:
          'Keep the label in the plot: past an edge it flips to the other side of its anchor, then shifts in.',
      },
      {
        name: 'background',
        type: 'string | { color, padding?, radius? }',
        description:
          'A pill behind the label: a badge ("Today" at a now line). Give the label a colour that reads on it.',
      },
      {
        name: 'halo',
        type: 'boolean | string',
        description: 'A band of the surface behind the glyphs, for labels over ink.',
      },
      { name: 'fit', type: 'boolean', description: 'Hide a label that does not fit its x–x2, y–y2 box (a tile).' },
      {
        name: 'sub',
        type: "'below' | 'after'",
        description:
          'Where the text2 channel goes: below the label (default), or after it on its line — a count after a name.',
      },
      { name: 'clip', type: 'boolean', description: 'false draws in the margin: an end label beside the last point.' },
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
    'Horizontal position. temporal makes a time axis (bound to spec.time when given); nominal/ordinal a band axis; quantitative a linear one. axis: { title, tickCount, format, labelOverrides, orient: top, offset, grid }; on time, format is a pattern (%b %e reads Sep 28) and ticks take the calendar step nearest tickCount (months over a year, with the year marked where it turns).',
  ),
  channel(
    'y',
    'Vertical position. A nominal y lists lanes from the top down; group: { field, header?, gap? } puts them under a header row per group (a roadmap’s workstreams). stack: zero, normalize (100%), center or wiggle (a streamgraph); stackOrder: insideOut.',
  ),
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
  channel('text2', 'A second line under a text mark’s text, smaller and muted: a date under a name.'),
  channel('key', 'A datum’s identity, so selection survives the data changing.'),
  channel('detail', 'Splits lines and areas into one per value without colouring them: a slope per topic.'),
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
    description:
      'Add a field computed by a WE expression over datum, index, count (the rows given; index == count - 1 is the last) and now (the current time, ms). In a chart’s transforms, timeFormat(t, pattern) names an instant: timeFormat(datum.date, \'%b %e\') is "Sep 28".',
    options: [{ name: 'as', type: 'string', description: 'The new field.' }],
    example: '{ "transform": [{ "calculate": "datum.minutes / 60", "as": "hours" }] }',
  },
  {
    id: 'aggregate',
    category: 'transform',
    description:
      'Group by fields and summarise: count, sum, mean, min, max, median, q1, q3, distinct. A channel may also aggregate itself (y: { field, aggregate: "sum" }).',
    options: [
      { name: 'aggregate', type: '{ op, field?, as }[]' },
      { name: 'groupby', type: 'string[]' },
    ],
    example: '{ "transform": [{ "aggregate": [{ "op": "count", "as": "n" }], "groupby": ["author"] }] }',
  },
  {
    id: 'bin',
    category: 'transform',
    description:
      'Bin a quantity into equal steps: each row gains its bin’s start and end. Count per bin with an aggregate after it. clamp folds values past the extent into the end bins (a "40+" bin).',
    options: [
      { name: 'bin', type: 'true | { step?, maxbins?, extent?, clamp? }' },
      { name: 'field', type: 'string' },
      { name: 'as', type: 'string | [start, end]' },
    ],
    example:
      '{ "transform": [{ "bin": { "step": 2, "extent": [0, 40], "clamp": true }, "field": "days", "as": ["from", "to"] }, { "aggregate": [{ "op": "count", "as": "n" }], "groupby": ["from", "to"] }], "mark": "bar", "encoding": { "x": { "field": "from", "type": "quantitative" }, "x2": { "field": "to" }, "y": { "field": "n", "type": "quantitative" } } }',
  },
  {
    id: 'quantile',
    category: 'transform',
    description: 'Quantiles of a field, one row per probability ({ prob, value }): a median or 90th percentile line.',
    options: [
      { name: 'quantile', type: 'string' },
      { name: 'probs', type: 'number[]' },
      { name: 'as', type: '[string, string]' },
    ],
    example:
      '{ "transform": [{ "quantile": "days", "probs": [0.5] }], "mark": "rule", "encoding": { "x": { "field": "value", "type": "quantitative" } } }',
  },
  {
    id: 'fold',
    category: 'transform',
    description:
      'Turn several fields into rows: each row becomes one per field, with its name and value (key, value by default).',
    options: [
      { name: 'fold', type: 'string[]' },
      { name: 'as', type: '[string, string]' },
    ],
    example: '{ "transform": [{ "fold": ["before", "after"], "as": ["period", "share"] }] }',
  },
  {
    id: 'waffle',
    category: 'transform',
    description:
      'Share cells (100 by default) out by a field, by largest remainder so they sum exactly, laid in columns: one row per cell with col and row. Draw with a rect on two ordinal axes.',
    options: [
      { name: 'waffle', type: 'string' },
      { name: 'cells', type: 'number' },
      { name: 'columns', type: 'number' },
      { name: 'order', type: "'column' | 'row'" },
    ],
    example: '{ "transform": [{ "waffle": "members", "cells": 100, "columns": 10 }] }',
  },
  {
    id: 'treemap',
    category: 'transform',
    description:
      'A squarified treemap: rows are leaves sized by the field, grouped by groupby (outermost first). Emits leaves and groups with x0 y0 x1 y1 in pixels across the plot, depth, rank and leaf; encode with scale type identity.',
    options: [
      { name: 'treemap', type: 'string' },
      { name: 'groupby', type: 'string[]' },
      { name: 'paddingInner', type: 'number | number[]' },
      { name: 'paddingTop', type: 'number | number[]' },
      { name: 'ratio', type: 'number' },
      { name: 'round', type: 'boolean' },
    ],
    example: '{ "transform": [{ "treemap": "posts", "groupby": ["area"], "paddingTop": [0, 20] }] }',
  },
  {
    id: 'tree',
    category: 'transform',
    description:
      'A hierarchy given as id and parent fields, as an indented list: one row per node, each before its children. Emits x (indent) and y (row centre) in pixels, parentX and parentY for a rail, depth, row, odd, children, total (own field plus descendants), share and ownShare (of the largest top-level total) and branch (the top-level ancestor id). Encode with scale type identity.',
    options: [
      { name: 'tree', type: 'string' },
      { name: 'id', type: 'string' },
      { name: 'parent', type: 'string' },
      { name: 'rowHeight', type: 'number' },
      { name: 'indent', type: 'number' },
    ],
    example: '{ "transform": [{ "tree": "own", "id": "id", "parent": "parent", "rowHeight": 20, "indent": 20 }] }',
  },
];

const scales: PluginEntry[] = [
  'linear',
  'log',
  'sqrt',
  'band',
  'point',
  'ordinal',
  'time',
  'threshold',
  'identity',
].map((id) => ({
  id,
  category: 'scale',
  description:
    id === 'log'
      ? 'Numbers spanning orders of magnitude; ticks at 1, 2 and 5 a decade.'
      : id === 'sqrt'
        ? 'Read by area: for sizes, and for radial bars (radius) so a wedge’s area tracks its value.'
        : id === 'threshold'
          ? 'Numbers to colours in steps: domain lists the breaks, range one more colour than breaks.'
          : id === 'identity'
            ? 'The value is pixels from the plot’s origin, for a layout transform (treemap) that placed the mark.'
            : id === 'time'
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
    'VisChart draws a spec: a subset of Vega-Lite’s grammar (mark, encoding, layer, transform) plus slots (template children placed at positions in the chart) and time (an x axis bound to a clock). Data comes from the data prop or data.values in the spec or a layer, or is generated by data.sequence { start, stop, step?, as? } (one row per number, as rows of { [as]: n }: ticks round a dial, grains in a disc); layers inherit data and encoding. Expressions in filter, calculate and condition.test are WE expressions over datum. Not drawn: facet/concat/repeat, selections declared in the spec (use onSelect, onHover, onBrush), maps (use the globe), 3D, pow scales and time units (use calculate; timeFormat for labels). description is the text alternative’s lead; **…** marks emphasis, which it keeps. visProblems({ spec }) lists what a spec uses that is not drawn.',
  placements: [{ prop: 'spec', key: 'mark', categories: ['mark'] }],
  plugins: [...marks, ...channels, ...transforms, ...scales, ...slots, time],
};
