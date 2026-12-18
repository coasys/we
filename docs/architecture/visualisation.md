# Visualisation

Charts in WE are data. A template places a `VisChart` and gives it a **spec**: which marks to draw,
which fields of the data map to which visual channels, and how to reshape the data first. The spec
grammar is a subset of Vega-Lite's vocabulary, so a chart reads the way a chart in that grammar
reads, and an author or a model that knows one knows the other. WE draws the spec with its own
renderer, in its own theme, and adds two things Vega-Lite has no word for: **slots**, which place the
template's own nodes inside the chart, and **time**, which ties an axis to one of the app's clocks.

The point is that a new kind of chart is a spec, not a code island. A marketplace author who wants a
seasons wheel, a burn-down chart or a reading log composes it from marks and channels, and it
inherits theming, selection, keyboard access, the text alternative and clock binding for free.

## Packages

| Package                                                  | What it is                                                                                                                                                                                                                                 |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@we/vis-core` (`packages/vis-system/core`)              | The grammar's types, scales, transforms and `layout()`, which turns a spec and its data into a neutral **scene** of positioned marks. Pure: no DOM, no framework, no clock. Also `describe()` (the text alternative) and `validateSpec()`. |
| `@we/vis-solid` (`packages/vis-system/frameworks/solid`) | `VisChart`: draws a scene in SVG, or on a canvas past `canvasAbove` marks (default 1500), and turns pointer, wheel and keys into template handlers and clock moves.                                                                        |
| `@we/module-vis` (`packages/module-system/vis`)          | The Charts module: contributes `VisChart` (lent by the host, as `GraphView` and `CesiumGlobe` are), the grammar's catalogue for authors and the AI context, `visProblems()`, and the parts below.                                          |

The host loads `VisChart` lazily (`moduleComponents.tsx`) and fills in the app's clocks, so a spec's
`time.clock` names the clock a scrubber or a globe follows.

The scale and path arithmetic is written in `vis-core` rather than taken from d3. It is a page of
maths (1-2-5 ticks, band and linear scales, arc paths) and keeping it in-house keeps the engine free
of dependencies.

## The spec

```json
{
  "data": { "values": [{ "day": "2026-05-01", "kind": "text", "posts": 3 }] },
  "mark": { "type": "bar", "cornerRadius": 2 },
  "encoding": {
    "x": { "field": "day", "type": "temporal" },
    "y": { "field": "posts", "type": "quantitative", "aggregate": "sum" },
    "color": { "field": "kind" }
  }
}
```

- **Marks:** `bar`, `rect`, `point`, `line`, `area`, `rule`, `text`, `arc`.
- **Mark options** a designer reaches for: `cornerRadiusEnd` (round the data end of a bar, the top of
  a stack), `gap` (pixels cut between touching fills), `interpolate` (`linear`, `step`, `monotone`,
  `basis`), `cornerRadius` on arcs, a `diamond` point, `dodge` (a deterministic beeswarm), `edge` (a
  solid strip along one side of a soft bar) and an area's `label` (each series named inside itself
  at its thickest point, where it fits). Labels have `avoid` (push apart, with leaders; or with
  `tiers`, each label in turn drops to the first stem length where it clears its neighbours),
  `contain` (kept in the plot, flipping to the other side of its anchor), `background` (a badge),
  `halo`, `fit` (hide what does not fit its box) and `clip: false` (draw in the margin, beside a
  line's end).
- **Channels:** `x`, `y`, `x2`, `y2` (cartesian); `theta`, `theta2`, `radius`, `radius2` (polar);
  `color`, `fill`, `stroke`, `opacity`, `size`, `text`, `text2` (a smaller, muted second line), `key`,
  `detail`, `tooltip`. A channel holds a
  `field` with a `type` (`quantitative`, `nominal`, `ordinal`, `temporal`), or a constant `value`, and
  may carry `aggregate`, `scale`, `stack` (`zero`, `normalize`, `center`, `wiggle`) with
  `stackOrder` (`insideOut`), `axis`, `sort`, `group` (a band axis's categories under a header row per
  group, as a roadmap's workstreams), `format` and a `condition`. Scales are `linear`, `log`,
  `sqrt` (area-true radii), `band`, `point`, `time`, `threshold` (colour steps) and `identity`
  (pixels a layout transform already placed). Constant `x`/`y` values are pixels from the plot's
  origin.
- **Axes:** `title` (at the far end of an x axis, over the top of a y axis, never rotated),
  `tickCount`, `grid`, `format`, `labelOverrides` (`{ "40": "40+" }`), `labelAlign: 'left'` (a y
  axis's names in the margin), `orient: 'top'`, `offset` (negative moves the axis line into the plot,
  as through the middle of a timeline) and `labelPadding`. A time axis takes the calendar step whose
  count comes nearest `tickCount` (months over a year, fortnights over a quarter) and names it by the
  step: month names with the year marked where it turns (`Jan '27`), days as `28 Sep`. `format` is a
  pattern instead: `%b %e` reads `Sep 28`, `%e %b` `28 Sep` (also `%B`, `%d`, `%Y`, `%y`, `%a`,
  `%H:%M`). Lines and areas run edge to edge; dots and bars are padded in so the ends are whole.
- **Transforms:** `filter` and `calculate` (WE expressions over `datum`, `index`, `count` and `now`;
  inside a chart, `timeFormat(t, pattern)` names an instant with the axis's patterns),
  `aggregate` with `groupby` (including `q1`, `median`, `q3`), `fold`, `bin` (with `clamp` for a
  "40+" bin), `quantile`, `waffle` (cells by largest remainder) and `treemap` (squarified, with header
  room and gaps per depth). Each is a page of maths in `vis-core` whose output is fixed by its input.
- **Layers:** `layer: [...]` draws several units over one another. A layer inherits its parent's data
  and encoding, and the parent's transforms run first.
- **Data:** the template's `data` prop for the top of the spec, or `data` (a list, or `{ values }`) on
  the spec or any layer. `{ sequence: { start, stop, step, as } }` generates one row per number
  (`{ [as]: n }`, at most 10 000), for marks that come from a count rather than from records: the
  ticks round a dial, grains scattered in a disc. A `{ $: ... }` expression anywhere in the spec is resolved by the template
  renderer before the chart sees it.

Expressions are WE's, not Vega's: `"datum.kind == 'voice' && datum.count > 0"`. `now` is the current
time in milliseconds. A template cannot spell it, and a now line or a "lived so far" band needs it.
The chart refreshes it each minute.

### Coordinates

A spec whose layers use `theta` or `radius`, or draw `arc`s, is **polar**. Every layer shares one
centre and radius. Arc radii are pixels or a share of the radius (`"40%"`), so rings nest by giving
each layer its own `innerRadius` and `outerRadius`. `theta` reads three ways:

- nominal: equal segments, one per value (seasons, months);
- quantitative on its own: a pie, each datum its share;
- with `theta2`, or a `scale.domain`: a span of the circle (a term within a year).

Each polar layer's theta scale is its own unless the channel names a domain, so rings of different
granularity nest without agreeing on categories. Otherwise the spec is **cartesian**: `x` and `y`
scales are shared by every layer, with axes and grid drawn for them. Bars and areas stack when a
`color` field splits a band.

### Slots

`slots` place the chart's children, in order:

| `at`                                | Places                                                                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `"center"`                          | The middle. In a polar chart the slot is sized to the free disc inside the innermost ring, so a node, or another chart, nests. |
| `{ "each": "<layer>" }`             | One child per datum of that layer, centred on its mark. Consumes the remaining children.                                       |
| `{ "mark": "<layer>", "index": n }` | The middle of one mark.                                                                                                        |
| `{ "x": ..., "y": ... }`            | A point in data terms, read through the chart's scales (`theta`, `radius` in a polar chart).                                   |

### Time

`time: { clock, calendar, units, interactive, minSpan, maxSpan, view }` makes the x axis a time axis bound
to a clock. The axis is the clock's range in view, or its playing range when nothing has narrowed
it, and dragging, the wheel, `+`/`-` and shift+arrows move the view. A globe or list on the same clock
moves with the chart. The chart also contributes its data's span to the clock's range, leaving out
decorative layers, so a scrubber on the clock reaches every datum. With `calendar` (a shipped id such
as `mementer`, or a calendar document), ticks are named by the finest of `units` that fits. Without
one, the ticks are gregorian. Without a clock the view belongs to the chart. `view: { from, to }`
is the range to open at. It goes into the clock's view when the chart opens and again whenever the
value changes (compared by content), never on an unrelated redraw, so a timeline can open on a year
or on the record the address names, and a drag after that stays where it was put.

## Interaction and access

- `onSelect` runs with the pressed datum, and with `null` when the selection clears. The layer's other
  marks fade.
- `onHover` runs with the datum under the pointer.
- With `selection: 'interval'`, a drag (shift-drag on a time axis) brushes a span along x. `onBrush`
  then runs with `{ from, to, data }`.
- Arrow keys move between marks, Enter selects and Escape clears.
- `describe()` generates a summary and one table per non-decorative layer from the same layers the
  chart draws, so the two cannot drift apart. The summary leads with the spec's `description`, where
  `**…**` marks emphasis ("grew from **59** to **89**"): `describe()` returns it as plain text for an
  `aria-label` and as runs that the shown summary sets in bold. The library's cards pass their summary
  as the description, so a card's sentence and its chart's text alternative are the same. The chart carries them for screen readers, or shows them
  with `showTable`. Mark the background layers `decorative: true` to keep them out of the text
  alternative and out of hit tests.

Colours are names: theme roles (`accent`, `text-muted`, `green`), palette positions (`green-500`) or
CSS. They resolve by the rule the graph and the globe use (`colorValueCss`). The default category
palette is the theme's colour roles, which a theme redefines for its own polarity, so a chart looks
right in light and dark themes alike.

## Parts and fragments

`@we/module-vis` exports fragment functions that emit plain `VisChart` nodes. The spec stays visible
and editable:

- `ringChart({ rings, centre })`: nested rings around a centre slot. Each ring is equal segments, a pie
  share or spans against a domain.
- `eventsTimeline({ clock, calendar, units, events, spans, lived })`: events and spans on a clock, with a
  lived band and a now line, both written as ordinary layers.
- `activityChart({ data, x, y, color, kind, overlay })`: bars (stacked), a line or an area, with an
  optional line drawn over them.
- `roadmap({ data, states, colours })`: work in lanes on a time axis, coloured by state.

Each ships as a part with sample data (`vis.seasonsWheel`, `vis.eventsTimeline`, `vis.activityChart`,
`vis.roadmap`).

### The chart library

Sixteen everyday charts, each a fragment (in `library.ts`) that emits a card around a plain
`VisChart`: a title, a line saying what it shows, a key, the chart and a summary. They take their
data and field names, so a template binds one to its own records and keeps the drawing:

| Part                  | Fragment                     | What it shows                                                 |
| --------------------- | ---------------------------- | ------------------------------------------------------------- |
| `vis.stackedBars`     | `stackedBars`                | Counts per period by series, stacked (or grouped)             |
| `vis.rangeLine`       | `rangeLine`                  | A measure with its low–high band and an earlier period dashed |
| `vis.sparklineList`   | `sparklineList`, `sparkline` | A row per item with a small line, each on its own scale       |
| `vis.donut`           | `donutChart`, `progressRing` | Parts of a whole, and steps as progress rings                 |
| `vis.activityHeatmap` | `activityHeatmap`            | A year of days as weeks × weekdays, in colour steps           |
| `vis.scatter`         | `scatterChart`               | Two measures, sized by a third, with a ratio line             |
| `vis.histogram`       | `histogram`                  | A spread in bins, the median and 90th percentile marked       |
| `vis.gantt`           | `gantt`                      | Work in streams, progress solid over a pale track, milestones |
| `vis.yearTimeline`    | `yearTimeline`               | Events sized by turnout on stems, programmes in lanes         |
| `vis.cycleWheel`      | `cycleWheel`                 | A cycle as radial bars (area-true), grouped by an outer ring  |
| `vis.streamgraph`     | `streamgraph`                | Series as layers round a moving centre (or stacked, or 100%)  |
| `vis.slopeChart`      | `slopeChart`                 | Two periods, a line per item, the risers in the accent        |
| `vis.kpiTiles`        | `kpiTiles`, `bulletChart`    | A tile per measure with a bullet against bands and a target   |
| `vis.waffle`          | `waffleChart`                | A whole as a hundred squares                                  |
| `vis.treemap`         | `treemapChart`               | A two-level whole as nested tiles                             |
| `vis.beeswarm`        | `beeswarm`                   | Every value a dot, swarmed per group, medians marked          |

Each was matched against a hand-built reference chart; what each needed and the engine lacked
became engine vocabulary above rather than a special case in the chart.

## Limits

- **The grammar is closed to authors.** A marketplace author composes specs. A new mark, transform or
  coordinate system is engine code in `vis-core`. That is deliberate: every mark gets theming,
  selection, the text alternative and canvas fallback, which an author-supplied renderer would not.
  `validateSpec()` and `visProblems()` name everything a spec uses outside the subset: facets,
  concatenation, declared selections, maps, pow scales, time units and the other Vega-Lite
  transforms. Each comes with what to do instead.
- **Performance.** SVG draws comfortably to a couple of thousand marks. Past `canvasAbove` the chart
  switches to a canvas with geometric hit tests. Layout runs in full on every change (a pan re-lays
  the scene), which is fine to tens of thousands of rows and not beyond. There is no streaming,
  incremental layout or level-of-detail.
- **No 3D and no maps.** Maps are the globe's job. A chart and a globe on one clock play together.
- **No polar lines or areas.** Lines, areas and bars are cartesian only. A polar chart uses arcs,
  rules, points and text.
- **WE expressions, not Vega's.** A spec copied from Vega-Lite needs its expressions rewritten (Vega's
  `datum.x` mostly carries over; its functions do not), and its `params` become handlers.
