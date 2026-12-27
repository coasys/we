/**
 * Ready-made charts, as schema fragments: a ring (nested polar, with a centre slot), an events
 * timeline on a clock, an activity chart and a roadmap.
 *
 * Each is a function of the few things that vary, emitting a plain `VisChart` node whose spec a reader
 * can see and change — the fragment is a starting point written in the same grammar as everything
 * else, not a component with its own props. Between them they show the polar and cartesian halves of
 * the grammar, slots, a time axis bound to a clock and the `now` an expression reads, so an author
 * composing a chart of their own has a worked example of each.
 *
 * Data is whatever the template hands in: rows, or an expression (`{ $: ... }`) over a query.
 */
import type { SchemaNode } from '@we/schema-shared';
import type { Datum, Length, UnitSpec, VisSpec } from '@we/vis-core';

type Data = Datum[] | Record<string, unknown>;

/** A `VisChart` node: the spec as a prop, the handler when there is one, the slot children. */
function chart(spec: VisSpec, onSelect: unknown, children?: SchemaNode[]): SchemaNode {
  return {
    type: 'VisChart',
    props: {
      spec: spec as unknown as Record<string, unknown>,
      ...(onSelect ? { onSelect: onSelect as Record<string, unknown> } : {}),
    },
    ...(children ? { children } : {}),
  };
}

const data = (rows: Data | undefined): UnitSpec['data'] =>
  rows === undefined ? undefined : Array.isArray(rows) ? { values: rows } : (rows as unknown as Datum[]);

// ─── Ring ─────────────────────────────────────────────────────────────────────

/** One ring of a ring chart. */
export interface Ring {
  /** Names the layer, for slots and selection. */
  name: string;
  data: Data;
  /** The field each segment is: equal segments, one per value, in data order. */
  field: string;
  /**
   * A span of the circle instead of equal segments: `field` is where each segment starts and `to`
   * where it ends, on a scale from `domain[0]` to `domain[1]` (a year's first and last day, say).
   */
  to?: string;
  domain?: [unknown, unknown];
  /** A share of the whole instead (a pie): the quantitative field. */
  value?: string;
  inner: Length;
  outer: Length;
  /** One colour, or a field whose values pick from `range` (the theme's palette by default). */
  color?: string | { field: string; domain?: unknown[]; range?: string[] };
  /** A field labelling each segment, at the ring's middle. */
  label?: string;
  padAngle?: number;
  /** Where a segment's datum is placed as a child node: give `slots` children in order. */
}

export interface RingChartOptions {
  rings: Ring[];
  /** A node drawn in the middle, sized to the free disc inside the innermost ring. */
  centre?: SchemaNode;
  /** Square size in px; absent, the chart fills its box. */
  size?: number;
  /** The template handler for a pressed segment. */
  onSelect?: unknown;
}

/**
 * Rings around a centre: seasons around months around a hub, a dial, a donut. Each ring is a layer of
 * arcs; the centre is a slot, so the node there can be anything — a label, a count, another chart.
 */
export function ringChart(opts: RingChartOptions): SchemaNode {
  const layer: UnitSpec[] = [];
  for (const ring of opts.rings) {
    const theta = ring.value
      ? { field: ring.value, type: 'quantitative' as const }
      : ring.to
        ? {
            field: ring.field,
            type: 'temporal' as const,
            scale: ring.domain ? { domain: [...ring.domain] } : undefined,
          }
        : { field: ring.field, type: 'nominal' as const };
    const colour =
      typeof ring.color === 'string'
        ? { value: ring.color }
        : ring.color
          ? {
              field: ring.color.field,
              scale:
                ring.color.domain || ring.color.range
                  ? { domain: ring.color.domain, range: ring.color.range }
                  : undefined,
            }
          : { field: ring.field };
    layer.push({
      name: ring.name,
      data: data(ring.data),
      mark: { type: 'arc', innerRadius: ring.inner, outerRadius: ring.outer, padAngle: ring.padAngle ?? 0.012 },
      encoding: {
        theta,
        ...(ring.to ? { theta2: { field: ring.to } } : {}),
        color: colour,
        key: { field: ring.field },
      },
    });
    if (ring.label) {
      layer.push({
        name: `${ring.name}-labels`,
        data: data(ring.data),
        mark: {
          type: 'text',
          radius: midRadius(ring.inner, ring.outer),
          fontSize: 12,
          fontWeight: 600,
          selectable: false,
          decorative: true,
        },
        encoding: {
          theta,
          ...(ring.to ? { theta2: { field: ring.to } } : {}),
          text: { field: ring.label },
          color: { value: 'on-accent' },
        },
      });
    }
  }
  const spec: VisSpec = {
    ...(opts.size ? { width: opts.size, height: opts.size } : {}),
    ...(opts.centre ? { slots: [{ at: 'center' as const }] } : {}),
    layer,
  };
  return chart(spec, opts.onSelect, opts.centre ? [opts.centre] : undefined);
}

function midRadius(inner: Length, outer: Length): Length {
  const pct = (l: Length) => (typeof l === 'string' ? parseFloat(l) : null);
  const [a, b] = [pct(inner), pct(outer)];
  if (a !== null && b !== null) return `${(a + b) / 2}%`;
  if (typeof inner === 'number' && typeof outer === 'number') return (inner + outer) / 2;
  return outer;
}

// ─── Events timeline ──────────────────────────────────────────────────────────

export interface EventsTimelineOptions {
  /** The clock the timeline scrolls; a globe or list on the same clock moves with it. */
  clock?: string;
  /** A calendar (a shipped id such as `mementer`, or a document) whose units name the ticks. */
  calendar?: unknown;
  units?: string[];
  /** Moments: one dot each. */
  events?: Data;
  /** Stretches: one bar each, from `from` to `to`. */
  spans?: Data;
  /** Field names. Defaults: `at`, `from`, `to`, `lane`, `title`. */
  at?: string;
  from?: string;
  to?: string;
  lane?: string;
  title?: string;
  /** A field colouring events and spans. */
  color?: string;
  /** Shade the time from this instant to now — a life, a project so far. */
  lived?: unknown;
  /** Draw a line at now. Default true. */
  now?: boolean;
  height?: number;
  onSelect?: unknown;
}

/**
 * Events and spans on a time axis bound to a clock: drag to scroll, wheel to zoom, ticks named by a
 * calendar's units when one is given. The lived band and the now line are ordinary layers, which is
 * the point — a timeline is a chart, not a component of its own.
 */
export function eventsTimeline(opts: EventsTimelineOptions): SchemaNode {
  const at = opts.at ?? 'at';
  const from = opts.from ?? 'from';
  const to = opts.to ?? 'to';
  const lane = opts.lane ?? 'lane';
  const title = opts.title ?? 'title';
  const colour = opts.color ? { color: { field: opts.color } } : {};
  const layer: UnitSpec[] = [];
  if (opts.lived !== undefined) {
    layer.push({
      name: 'lived',
      data: [{ from: opts.lived }],
      transform: [{ calculate: 'now', as: 'to' }],
      mark: { type: 'rect', color: 'accent-soft', decorative: true, opacity: 0.6 },
      encoding: { x: { field: 'from', type: 'temporal' }, x2: { field: 'to' } },
    });
  }
  if (opts.spans !== undefined) {
    layer.push({
      name: 'spans',
      data: data(opts.spans),
      mark: { type: 'bar', cornerRadius: 3, thickness: 14 },
      encoding: {
        x: { field: from, type: 'temporal' },
        x2: { field: to },
        y: { field: lane, type: 'nominal', axis: null },
        tooltip: { field: title },
        ...colour,
      },
    });
  }
  if (opts.events !== undefined) {
    layer.push({
      name: 'events',
      data: data(opts.events),
      mark: { type: 'point', size: 90, stroke: 'surface', strokeWidth: 1.5 },
      encoding: {
        x: { field: at, type: 'temporal' },
        y: { field: lane, type: 'nominal', axis: null },
        tooltip: { field: title },
        ...colour,
      },
    });
  }
  if (opts.now !== false) {
    layer.push({
      name: 'now',
      data: [{}],
      transform: [{ calculate: 'now', as: 'at' }],
      mark: { type: 'rule', color: 'danger', strokeWidth: 1.5, decorative: true },
      encoding: { x: { field: 'at', type: 'temporal' } },
    });
  }
  const spec: VisSpec = {
    height: opts.height ?? 180,
    time: {
      ...(opts.clock ? { clock: opts.clock } : {}),
      ...(opts.calendar !== undefined ? { calendar: opts.calendar } : {}),
      ...(opts.units ? { units: opts.units } : {}),
    },
    layer,
  };
  return chart(spec, opts.onSelect);
}

// ─── Activity ─────────────────────────────────────────────────────────────────

export interface ActivityChartOptions {
  data: Data;
  /** The field along x: a day (temporal) or a category. */
  x: string;
  xType?: 'temporal' | 'nominal' | 'ordinal';
  /** The count; summed per x unless `aggregate` says otherwise. */
  y: string;
  aggregate?: 'sum' | 'count' | 'mean' | 'max' | 'min';
  /** Split (and stack) by this field. */
  color?: string;
  kind?: 'bar' | 'line' | 'area';
  /** A line over the bars: a second field, such as a moving average. */
  overlay?: string;
  title?: string;
  height?: number;
  onSelect?: unknown;
}

/** Activity over time or across categories: bars (stacked by `color`), a line or an area, with an optional line over. */
export function activityChart(opts: ActivityChartOptions): SchemaNode {
  const xType = opts.xType ?? 'temporal';
  const layer: UnitSpec[] = [
    {
      name: 'activity',
      mark:
        opts.kind === 'line'
          ? { type: 'line', strokeWidth: 2 }
          : opts.kind === 'area'
            ? 'area'
            : { type: 'bar', cornerRadius: 2, thickness: 10 },
      encoding: {
        y: { field: opts.y, type: 'quantitative', ...(opts.aggregate ? { aggregate: opts.aggregate } : {}) },
        ...(opts.color ? { color: { field: opts.color } } : {}),
      },
    },
  ];
  if (opts.overlay) {
    layer.push({
      name: 'overlay',
      mark: { type: 'line', color: 'warning', strokeWidth: 2 },
      encoding: { y: { field: opts.overlay, type: 'quantitative' } },
    });
  }
  const spec: VisSpec = {
    height: opts.height ?? 220,
    ...(opts.title ? { title: opts.title } : {}),
    data: data(opts.data),
    encoding: { x: { field: opts.x, type: xType } },
    layer,
  };
  return chart(spec, opts.onSelect);
}

// ─── Roadmap ──────────────────────────────────────────────────────────────────

export interface RoadmapOptions {
  data: Data;
  /** Field names. Defaults: `title`, `lane`, `from`, `to`, `state`. */
  title?: string;
  lane?: string;
  from?: string;
  to?: string;
  state?: string;
  /** The states in order, and their colours. */
  states?: string[];
  colours?: string[];
  clock?: string;
  height?: number;
  onSelect?: unknown;
}

/** Work as bars in lanes on a time axis, coloured by state and labelled, with a line at now. */
export function roadmap(opts: RoadmapOptions): SchemaNode {
  const title = opts.title ?? 'title';
  const lane = opts.lane ?? 'lane';
  const from = opts.from ?? 'from';
  const to = opts.to ?? 'to';
  const state = opts.state ?? 'state';
  const states = opts.states ?? ['done', 'doing', 'next'];
  const colours = opts.colours ?? ['success', 'accent', 'text-muted'];
  const spec: VisSpec = {
    height: opts.height ?? 240,
    time: opts.clock ? { clock: opts.clock } : {},
    data: data(opts.data),
    encoding: { y: { field: lane, type: 'nominal' } },
    layer: [
      {
        name: 'work',
        mark: { type: 'bar', cornerRadius: 4 },
        encoding: {
          x: { field: from, type: 'temporal' },
          x2: { field: to },
          color: { field: state, scale: { domain: states, range: colours } },
          tooltip: { field: title },
          key: { field: title },
        },
      },
      {
        name: 'labels',
        mark: {
          type: 'text',
          align: 'left',
          dx: 6,
          fontSize: 11,
          fontWeight: 600,
          color: 'on-accent',
          decorative: true,
        },
        encoding: { x: { field: from, type: 'temporal' }, text: { field: title } },
      },
      {
        name: 'now',
        data: [{}],
        transform: [{ calculate: 'now', as: 'at' }],
        mark: { type: 'rule', color: 'danger', strokeDash: [4, 3], decorative: true },
        encoding: { x: { field: 'at', type: 'temporal' }, y: undefined },
      },
    ],
  };
  return chart(spec, opts.onSelect);
}

// ─── Parts, with sample data so they draw when placed ─────────────────────────

const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
const MONTHS = ['Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb'];

/** A year as a wheel: seasons around months, with the year in the middle. */
export const seasonsWheel: SchemaNode = ringChart({
  rings: [
    {
      name: 'seasons',
      data: SEASONS.map((season) => ({ season })),
      field: 'season',
      inner: '72%',
      outer: '100%',
      color: { field: 'season', range: ['green', 'yellow', 'orange', 'blue'] },
      label: 'season',
    },
    {
      name: 'months',
      data: MONTHS.map((month, i) => ({ month, season: SEASONS[Math.floor(i / 3)] })),
      field: 'month',
      inner: '46%',
      outer: '70%',
      color: { field: 'season', domain: SEASONS, range: ['green-soft', 'yellow-soft', 'orange-soft', 'blue-soft'] },
      label: 'month',
    },
  ],
  centre: {
    type: 'Column',
    props: { alignItems: 'center', gap: 'tight' },
    children: [
      { type: 'we-text', props: { variant: 'label', color: 'text-muted' }, children: ['The year'] },
      { type: 'we-text', props: { variant: 'heading-lg' }, children: ['2027'] },
    ],
  },
});

const today = Date.UTC(2026, 11, 13);
const day = 864e5;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A timeline of moments and stretches on the main clock, with the lived band and a now line. */
export const sampleTimeline: SchemaNode = eventsTimeline({
  clock: 'main',
  lived: iso(today - 400 * day),
  spans: [
    { from: iso(today - 300 * day), to: iso(today - 120 * day), lane: 'Projects', title: 'First season' },
    { from: iso(today - 90 * day), to: iso(today + 60 * day), lane: 'Projects', title: 'Second season' },
  ],
  events: [
    { at: iso(today - 330 * day), lane: 'Moments', title: 'Founding' },
    { at: iso(today - 150 * day), lane: 'Moments', title: 'First gathering' },
    { at: iso(today - 20 * day), lane: 'Moments', title: 'Launch' },
  ],
});

/** Posts a day for two weeks, stacked by kind. */
export const sampleActivity: SchemaNode = activityChart({
  title: 'Activity',
  data: Array.from({ length: 28 }, (_, i) => ({
    day: iso(today - (13 - Math.floor(i / 2)) * day),
    kind: i % 2 ? 'voice' : 'text',
    posts: ((i * 7) % 9) + (i % 2 ? 1 : 3),
  })),
  x: 'day',
  y: 'posts',
  color: 'kind',
});

/** A quarter's work in three lanes. */
export const sampleRoadmap: SchemaNode = roadmap({
  data: [
    { title: 'Research', lane: 'Design', from: iso(today - 60 * day), to: iso(today - 25 * day), state: 'done' },
    { title: 'Prototype', lane: 'Design', from: iso(today - 20 * day), to: iso(today + 10 * day), state: 'doing' },
    { title: 'Engine', lane: 'Build', from: iso(today - 40 * day), to: iso(today + 20 * day), state: 'doing' },
    { title: 'Parts', lane: 'Build', from: iso(today + 22 * day), to: iso(today + 50 * day), state: 'next' },
    { title: 'Launch', lane: 'Release', from: iso(today + 52 * day), to: iso(today + 60 * day), state: 'next' },
  ],
});
