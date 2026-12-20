/**
 * The chart library: sixteen everyday charts, each a fragment that emits a card — a title, a line
 * saying what it shows, a key where there is more than one series, the chart, and a summary line —
 * around a plain `VisChart` whose spec a reader can open and change.
 *
 * Each takes its data and the names of the fields it reads, so a template binds one to its own
 * records (`data: { $: 'query.rows' }` over a `$query`) and keeps the drawing. Colours are theme
 * roles throughout, so a chart takes the space's theme, light or dark. The parts registered for each
 * draw the sample data in `./samples`.
 *
 * Every chart here is written in the grammar any author has. Where one needed something the engine
 * lacked (a bin, a treemap, a swarm, a moving stack baseline), the engine grew it, so the next
 * chart of that kind is a spec too.
 */
import type { SchemaNode } from '@we/schema-shared';
import { type Datum, emphasisRuns, type UnitSpec, type VisSpec } from '@we/vis-core';

type Data = Datum[] | Record<string, unknown>;

/** The categorical palette, in a fixed order: blue, orange, teal, yellow, pink, green. */
export const SERIES_COLOURS = ['blue', 'orange', 'teal', 'yellow', 'pink', 'green'];

const values = (rows: Data): UnitSpec['data'] =>
  Array.isArray(rows) ? { values: rows } : (rows as unknown as Datum[]);

const text = (children: string | SchemaNode, props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-text',
  props: props as Record<string, never>,
  children: [children],
});

export interface KeyItem {
  label: string;
  color: string;
  /** How the swatch is drawn: a square (default), a line, a dashed line or a pale band. */
  kind?: 'square' | 'line' | 'dash' | 'band' | 'diamond';
}

/** A key: a swatch and a name for each series, in a row. */
export function chartKey(items: KeyItem[]): SchemaNode {
  return {
    type: 'Row',
    props: { gap: 'group', wrap: true, ay: 'center' },
    children: items.map((item) => ({
      type: 'Row',
      props: { gap: 'related', ay: 'center' },
      children: [swatch(item), text(item.label, { fontSize: '100', color: 'text-muted' })],
    })),
  };
}

function swatch(item: KeyItem): SchemaNode {
  const kind = item.kind ?? 'square';
  if (kind === 'line') return { type: 'Column', props: { width: '14px', height: '2px', bg: item.color, r: 'full' } };
  if (kind === 'dash')
    return { type: 'Column', props: { width: '14px', height: '0', borderTop: `2px dashed ${item.color}` } };
  if (kind === 'diamond')
    return { type: 'Column', props: { width: '8px', height: '8px', bg: item.color, rotate: '45deg' } };
  return {
    type: 'Column',
    props: { width: '10px', height: '10px', r: '100', bg: item.color, ...(kind === 'band' ? { opacity: '350' } : {}) },
  };
}

export interface ChartCardOptions {
  title: string;
  subtitle?: string;
  /** A node at the top right: a total, a view switch. */
  aside?: SchemaNode;
  key?: KeyItem[];
  /** The chart and anything drawn beside it. */
  body: SchemaNode | SchemaNode[];
  /**
   * A sentence or two saying what the chart shows. `**…**` emphasises a run ("grew from **59**"),
   * set in bold on the card and kept as emphasis in the chart's text alternative, which leads with it.
   */
  summary?: string | SchemaNode;
  width?: string;
}

/** A sentence as text whose `**…**` runs are set in bold. */
export function emphasised(sentence: string, props: Record<string, unknown> = {}): SchemaNode {
  return {
    type: 'we-text',
    props: props as Record<string, never>,
    children: emphasisRuns(sentence).map((run) =>
      run.strong
        ? { type: 'we-text', props: { inline: true, fontWeight: '700', color: 'text' }, children: [run.text] }
        : run.text,
    ),
  };
}

/** A card's chart says what its summary says, first, in its text alternative. */
function describedBy(body: SchemaNode | SchemaNode[], summary: ChartCardOptions['summary']) {
  const nodes = Array.isArray(body) ? body : [body];
  // A card without a summary still spreads its body — a lone chart is a list of one.
  if (typeof summary !== 'string') return nodes;
  const visit = (n: SchemaNode): SchemaNode => {
    if (n.type === 'VisChart') {
      const spec = (n.props as { spec?: Record<string, unknown> } | undefined)?.spec;
      if (spec && !spec.description) return { ...n, props: { ...n.props, spec: { ...spec, description: summary } } };
      return n;
    }
    return n.children
      ? { ...n, children: n.children.map((c) => (c && typeof c === 'object' ? visit(c as SchemaNode) : c)) }
      : n;
  };
  return nodes.map(visit);
}

/** The card every chart in the library sits in. */
export function chartCard(o: ChartCardOptions): SchemaNode {
  const header: SchemaNode = {
    type: 'Row',
    props: { ax: 'between', ay: 'start', gap: 'peers' },
    children: [
      {
        type: 'Column',
        props: { gap: 'tight' },
        children: [
          text(o.title, { fontSize: '250', fontWeight: '600', color: 'text' }),
          ...(o.subtitle ? [text(o.subtitle, { fontSize: '12.5px', color: 'text-muted' })] : []),
        ],
      },
      ...(o.aside ? [o.aside] : []),
    ],
  };
  return {
    type: 'Column',
    props: {
      width: o.width ?? '640px',
      bg: 'surface',
      border: '1px solid border',
      r: '400',
      p: 'surface',
      gap: 'peers',
    },
    children: [
      header,
      ...(o.key ? [chartKey(o.key)] : []),
      ...describedBy(o.body, o.summary),
      ...(o.summary
        ? [
            {
              type: 'Column',
              props: {
                borderTop: '1px solid border',
                /* pinned: no family: space above a summary under a divider */ pt: '300',
              },
              children: [
                typeof o.summary === 'string'
                  ? emphasised(o.summary, { fontSize: '12.5px', color: 'text', lineHeight: '18px' })
                  : o.summary,
              ],
            },
          ]
        : []),
    ],
  };
}

/** A segmented switch drawn at a card's top right. Static here: a template wires it to its own state. */
export function viewSwitch(options: string[], selected: string): SchemaNode {
  return {
    type: 'Row',
    props: { gap: 'tight', p: '100', r: '300', border: '1px solid border', flex: '0 0 auto' },
    children: options.map((o) => ({
      type: 'Column',
      props: {
        /* pinned: no family: segmented control option inset */ px: '300',
        py: '100',
        r: '200',
        ...(o === selected ? { bg: 'surface-sunken' } : {}),
      },
      children: [text(o, { fontSize: '50', color: o === selected ? 'text' : 'text-muted' })],
    })),
  };
}

const chart = (spec: VisSpec, children?: SchemaNode[], onSelect?: unknown): SchemaNode => ({
  type: 'VisChart',
  props: {
    spec: spec as unknown as Record<string, unknown>,
    ...(onSelect ? { onSelect: onSelect as Record<string, unknown> } : {}),
  },
  ...(children ? { children } : {}),
});

const PLOT_WIDTH = 596;

/** A dashed reference rule, labelled at its top: a median, a target, a ratio. */
function referenceRule(field: string, label: string, at: 'x' | 'y' = 'x'): UnitSpec[] {
  return [
    {
      name: `${field}-rule`,
      mark: { type: 'rule', color: 'text-muted', strokeWidth: 1.5, strokeDash: [6, 4], decorative: true },
      encoding: { [at]: { field, type: 'quantitative' } },
    },
    {
      name: `${field}-label`,
      mark: {
        type: 'text',
        align: 'left',
        baseline: 'top',
        dx: 5,
        color: 'text',
        fontSize: 11,
        halo: true,
        clip: false,
      },
      encoding: {
        [at]: { field, type: 'quantitative' },
        ...(at === 'x' ? { y: { value: -14 } } : {}),
        text: { field: label },
      },
    },
  ];
}

// ─── 1. Stacked bars ──────────────────────────────────────────────────────────

export interface StackedBarsOptions {
  data: Data;
  /** The period along x (a day or week, ISO), the count, and the series. */
  x?: string;
  y?: string;
  series?: string;
  /** The series in stacking order, with their colours. */
  order?: string[];
  colours?: string[];
  /** Label the total of this period on its cap — the peak, the latest. */
  highlight?: string;
  title?: string;
  subtitle?: string;
  summary?: string;
  /** `stacked` (default) or `grouped`: the series side by side in each period. */
  mode?: 'stacked' | 'grouped';
  height?: number;
  onSelect?: unknown;
  /** How the weeks are named on the axis: a time pattern, `%b %e` (Sep 28) by default. */
  dateFormat?: string;
}

/** Counts per period split by series: stacked by default, or grouped side by side. */
export function stackedBars(o: StackedBarsOptions): SchemaNode {
  const x = o.x ?? 'week';
  const y = o.y ?? 'posts';
  const series = o.series ?? 'channel';
  const colours = o.colours ?? SERIES_COLOURS;
  const grouped = o.mode === 'grouped';
  const colour = { field: series, scale: o.order ? { domain: o.order, range: colours } : { range: colours } };
  const layer: UnitSpec[] = [
    {
      name: 'bars',
      mark: grouped
        ? { type: 'bar', cornerRadiusEnd: 3, thickness: 7 }
        : { type: 'bar', cornerRadiusEnd: 4, gap: 2, thickness: 24 },
      encoding: {
        x: { field: x, type: 'temporal', axis: { grid: false, tickCount: 6, format: o.dateFormat ?? '%b %e' } },
        y: { field: y, type: 'quantitative', axis: { tickCount: 4 } },
        color: colour,
        tooltip: { field: series },
      },
    },
  ];
  if (o.highlight !== undefined)
    layer.push({
      name: 'total',
      transform: [
        { filter: `datum.${x} == ${JSON.stringify(o.highlight)}` },
        { aggregate: [{ op: 'sum', field: y, as: 'total' }], groupby: [x] },
      ],
      mark: {
        type: 'text',
        baseline: 'bottom',
        dy: -4,
        fontSize: 11,
        fontWeight: 700,
        color: 'text',
        decorative: true,
      },
      encoding: {
        x: { field: x, type: 'temporal' },
        y: { field: 'total', type: 'quantitative' },
        text: { field: 'total' },
      },
    });
  return chartCard({
    title: o.title ?? 'Posts per week',
    subtitle: o.subtitle ?? 'By channel, last 12 weeks',
    aside: viewSwitch(['Stacked', 'Grouped'], grouped ? 'Grouped' : 'Stacked'),
    key: (o.order ?? []).map((label, i) => ({ label, color: colours[i] })),
    body: chart(
      {
        width: PLOT_WIDTH,
        height: o.height ?? 230,
        padding: { top: 14, right: 6, bottom: 26, left: 32 },
        data: values(o.data),
        layer,
      },
      undefined,
      o.onSelect,
    ),
    summary: o.summary,
  });
}

// ─── 2. Line and area with a range ────────────────────────────────────────────

export interface RangeLineOptions {
  data: Data;
  /** Fields: the period, the middle value, the low and high of the range, and a comparison. */
  x?: string;
  value?: string;
  low?: string;
  high?: string;
  compare?: string;
  /** Names for the key. */
  labels?: { value: string; range: string; compare?: string };
  title?: string;
  subtitle?: string;
  summary?: string;
  colour?: string;
  height?: number;
}

/** A measure over time with its range as a band, a pale wash under it, and an earlier period dashed. */
export function rangeLine(o: RangeLineOptions): SchemaNode {
  const x = o.x ?? 'week';
  const v = o.value ?? 'mean';
  const lo = o.low ?? 'lo';
  const hi = o.high ?? 'hi';
  const colour = o.colour ?? 'blue';
  const at = { field: x, type: 'temporal' as const };
  const layer: UnitSpec[] = [
    {
      name: 'wash',
      mark: { type: 'area', color: colour, opacity: 0.08, interpolate: 'monotone', decorative: true },
      encoding: { x: { ...at, axis: { grid: false } }, y: { field: v, type: 'quantitative', axis: { tickCount: 5 } } },
    },
    {
      name: 'range',
      mark: { type: 'area', color: colour, opacity: 0.2, interpolate: 'monotone', decorative: true },
      encoding: { x: at, y: { field: hi, type: 'quantitative' }, y2: { field: lo } },
    },
  ];
  if (o.compare)
    layer.push({
      name: 'compare',
      mark: { type: 'line', color: 'border-strong', strokeWidth: 1.5, strokeDash: [5, 4], interpolate: 'monotone' },
      encoding: { x: at, y: { field: o.compare, type: 'quantitative' } },
    });
  layer.push(
    {
      name: 'value',
      mark: { type: 'line', color: colour, strokeWidth: 2, interpolate: 'monotone' },
      encoding: { x: at, y: { field: v, type: 'quantitative' } },
    },
    {
      name: 'latest',
      transform: [{ filter: 'index == count - 1' }],
      mark: { type: 'point', color: colour, size: 64, stroke: 'surface', strokeWidth: 2, clip: false },
      encoding: { x: at, y: { field: v, type: 'quantitative' } },
    },
    // Each line's end value, beside its end.
    {
      name: 'latest-value',
      transform: [{ filter: 'index == count - 1' }, { calculate: `round(datum.${v})`, as: '__label' }],
      mark: {
        type: 'text',
        align: 'left',
        dx: 9,
        fontSize: 11,
        fontWeight: 700,
        color: 'text',
        clip: false,
        decorative: true,
      },
      encoding: { x: at, y: { field: v, type: 'quantitative' }, text: { field: '__label' } },
    },
    ...(o.compare
      ? [
          {
            name: 'compare-value',
            transform: [{ filter: 'index == count - 1' }, { calculate: `round(datum.${o.compare})`, as: '__label' }],
            mark: {
              type: 'text' as const,
              align: 'left' as const,
              dx: 9,
              fontSize: 11,
              color: 'text-muted',
              clip: false,
              decorative: true,
            },
            encoding: { x: at, y: { field: o.compare, type: 'quantitative' as const }, text: { field: '__label' } },
          },
        ]
      : []),
  );
  return chartCard({
    title: o.title ?? 'Daily active members',
    subtitle: o.subtitle,
    aside: viewSwitch(['3M', '6M', '1Y'], '6M'),
    key: [
      { label: o.labels?.value ?? 'Weekly mean', color: colour, kind: 'line' },
      { label: o.labels?.range ?? 'Daily low–high', color: colour, kind: 'band' },
      ...(o.compare
        ? [{ label: o.labels?.compare ?? 'Same weeks last year', color: 'border-strong', kind: 'dash' as const }]
        : []),
    ],
    body: chart({
      width: PLOT_WIDTH,
      height: o.height ?? 230,
      padding: { top: 12, right: 40, bottom: 26, left: 32 },
      data: values(o.data),
      layer,
    }),
    summary: o.summary,
  });
}

// ─── 3. Sparklines in a list ──────────────────────────────────────────────────

export interface SparklineListOptions {
  /** One row per item, each with its own series. */
  rows: Data;
  /** The row's binding in the list, and its fields. */
  as?: string;
  name?: string;
  detail?: string;
  value?: string;
  change?: string;
  series?: string;
  x?: string;
  y?: string;
  title?: string;
  subtitle?: string;
  summary?: string;
  columns?: [string, string, string, string];
}

/** One small line per row: each scaled to its own row, so shapes compare and the number gives size. */
export function sparkline(series: unknown, x = 'day', y = 'posts', colour = 'text-muted'): SchemaNode {
  return chart({
    width: 120,
    height: 28,
    padding: { top: 4, right: 5, bottom: 4, left: 1 },
    data: series as UnitSpec['data'],
    encoding: { x: { field: x, type: 'quantitative', axis: null }, y: { field: y, type: 'quantitative', axis: null } },
    layer: [
      { name: 'wash', mark: { type: 'area', color: colour, opacity: 0.08, decorative: true } },
      { name: 'line', mark: { type: 'line', color: colour, strokeWidth: 1.5 } },
      {
        name: 'end',
        transform: [{ filter: 'index == count - 1' }],
        mark: { type: 'point', color: 'accent', size: 38, stroke: 'surface', strokeWidth: 1.5, clip: false },
      },
    ],
  });
}

export function sparklineList(o: SparklineListOptions): SchemaNode {
  const as = o.as ?? 'row';
  const f = (name: string) => ({ $: `${as}.${name}` });
  const cols = o.columns ?? ['Channel', 'Posts', 'vs prior', 'Last 30 days'];
  const head = (label: string, align: 'start' | 'end' = 'start') =>
    text(label, { fontSize: '50', color: 'text-muted', textAlign: align === 'end' ? 'right' : 'left' });
  const grid = { template: '1fr 56px 64px 124px', gap: 'peers', ay: 'center' };
  return chartCard({
    title: o.title ?? 'Channel activity',
    subtitle: o.subtitle ?? 'Posts in the last 30 days, daily trend',
    width: '460px',
    body: {
      type: 'Column',
      children: [
        {
          type: 'Grid',
          props: { ...grid, pb: 'item', borderBottom: '1px solid border' },
          children: [head(cols[0]), head(cols[1], 'end'), head(cols[2], 'end'), head(cols[3])],
        },
        {
          type: '$each',
          props: { items: o.rows as never, as },
          children: [
            {
              type: 'Grid',
              props: { ...grid, height: '46px', borderBottom: '1px solid border' },
              children: [
                {
                  type: 'Column',
                  children: [
                    text(f(o.name ?? 'name') as never, { fontSize: '150', color: 'text' }),
                    text({ $: `${as}.${o.detail ?? 'members'} + ' members'` } as never, {
                      fontSize: '50',
                      color: 'text-muted',
                    }),
                  ],
                },
                text(f(o.value ?? 'posts') as never, { fontSize: '150', fontWeight: '600', textAlign: 'right' }),
                text(
                  {
                    $: `(${as}.${o.change ?? 'change'} >= 0 ? '↗ +' : '↘ −') + round(abs(${as}.${o.change ?? 'change'}) * 100) + '%'`,
                  } as never,
                  {
                    fontSize: '100',
                    textAlign: 'right',
                    color: { $: `${as}.${o.change ?? 'change'} >= 0 ? 'success-text' : 'danger-text'` },
                  },
                ),
                sparkline({ values: f(o.series ?? 'days') }, o.x ?? 'day', o.y ?? 'posts'),
              ],
            },
          ],
        },
      ],
    },
    summary: o.summary,
  });
}

// ─── 4. Donut and progress rings ──────────────────────────────────────────────

export interface DonutOptions {
  parts: Data;
  label?: string;
  value?: string;
  colours?: string[];
  /** The big number in the middle, and the word under it. */
  total?: string | number;
  unit?: string;
  /** Steps measured against the same whole, each a progress ring. */
  steps?: Data;
  title?: string;
  subtitle?: string;
  summary?: string;
}

/** A progress ring: a track and an accent arc for the share done, the percentage in the middle. */
const asExpr = (v: unknown): unknown => (typeof v === 'string' ? { $: v } : v);

/** A ring filled to `done / of`. Each may be a number or an expression source. */
export function progressRing(done: unknown, of: unknown, size = 52): SchemaNode {
  return chart(
    {
      width: size,
      height: size,
      padding: 0,
      // A string is an expression source ('step.done'), resolved per row by the template.
      data: [{ done: asExpr(done), of: asExpr(of) }] as never,
      transform: [
        { calculate: 'datum.done / datum.of', as: 'share' },
        { calculate: '0', as: 'start' },
      ],
      layer: [
        {
          name: 'track',
          mark: { type: 'arc', innerRadius: '76%', outerRadius: '100%', color: 'border', decorative: true },
        },
        {
          name: 'done',
          mark: { type: 'arc', innerRadius: '76%', outerRadius: '100%', color: 'accent', cornerRadius: 3 },
          encoding: {
            theta: { field: 'start', type: 'quantitative', scale: { domain: [0, 1] } },
            theta2: { field: 'share' },
          },
        },
      ],
      slots: [{ at: 'center' }],
    },
    [text({ $: `round(${String(done)} / ${String(of)} * 100)` } as never, { fontSize: '50', fontWeight: '600' })],
  );
}

export function donutChart(o: DonutOptions): SchemaNode {
  const label = o.label ?? 'label';
  const value = o.value ?? 'members';
  const colours = o.colours ?? SERIES_COLOURS;
  const donut = chart(
    {
      width: 210,
      height: 210,
      padding: 4,
      data: values(o.parts),
      mark: { type: 'arc', innerRadius: '70%', outerRadius: '100%', padAngle: 0.022, cornerRadius: 3 },
      encoding: {
        theta: { field: value, type: 'quantitative' },
        color: { field: label, scale: { range: colours } },
        key: { field: label },
      },
      slots: [{ at: 'center' }],
    },
    [
      {
        type: 'Column',
        props: { ax: 'center', gap: '0' },
        children: [
          text(String(o.total ?? '276'), { fontSize: '30px', fontWeight: '600', lineHeight: '1' }),
          text(o.unit ?? 'members', { fontSize: '100', color: 'text-muted' }),
        ],
      },
    ],
  );
  const legend: SchemaNode = {
    type: 'Column',
    props: { gap: 'peers', width: '150px' },
    children: [
      {
        type: '$each',
        props: { items: o.parts as never, as: 'part' },
        children: [
          {
            type: 'Row',
            props: { gap: 'related', ay: 'start' },
            children: [
              {
                type: 'Column',
                props: {
                  width: '10px',
                  height: '10px',
                  r: '100',
                  mt: '100',
                  bg: { $: `${JSON.stringify(colours)}[index]` },
                },
              },
              {
                type: 'Column',
                props: { flex: '1' },
                children: [
                  text({ $: `part.${label}` } as never, { fontSize: '12.5px' }),
                  text({ $: `part.${value} + ' members'` } as never, { fontSize: '50', color: 'text-muted' }),
                ],
              },
              text({ $: `round(part.${value} / 276 * 100) + '%'` } as never, { fontSize: '12.5px', fontWeight: '600' }),
            ],
          },
        ],
      },
    ],
  };
  const steps: SchemaNode[] = o.steps
    ? [
        {
          type: 'Column',
          props: {
            gap: 'peers',
            /* pinned: no family: indent of a nested list */ pl: '400',
            borderLeft: '1px solid border',
          },
          children: [
            text('Onboarding', { fontSize: '50', color: 'text-muted' }),
            {
              type: '$each',
              props: { items: o.steps as never, as: 'step' },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'peers', ay: 'center' },
                  children: [
                    {
                      type: 'Column',
                      props: { width: '52px', height: '52px' },
                      children: [progressRing('step.done', 'step.of')],
                    },
                    {
                      type: 'Column',
                      children: [
                        text({ $: 'step.label' } as never, { fontSize: '12.5px' }),
                        text({ $: "step.done + ' of ' + step.of" } as never, { fontSize: '50', color: 'text-muted' }),
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ]
    : [];
  return chartCard({
    title: o.title ?? 'Members',
    subtitle: o.subtitle ?? 'How often members show up, and how far through onboarding they are',
    body: { type: 'Row', props: { gap: 'region', ay: 'center' }, children: [donut, legend, ...steps] },
    summary: o.summary,
  });
}

// ─── 5. Activity heatmap ──────────────────────────────────────────────────────

export interface ActivityHeatmapOptions {
  data: Data;
  date?: string;
  count?: string;
  /** The breaks between colour steps (default 1, 3, 6, 10, 16). */
  steps?: number[];
  colour?: string;
  title?: string;
  subtitle?: string;
  total?: string | number;
  summary?: string;
}

/**
 * A year of days as a grid: a column per week (Monday first), a row per weekday, each cell coloured
 * by its count in steps. Weeks and weekdays are computed from the date in the spec itself.
 */
export function activityHeatmap(o: ActivityHeatmapOptions): SchemaNode {
  const date = o.date ?? 'date';
  const count = o.count ?? 'count';
  const colour = o.colour ?? 'blue';
  const steps = o.steps ?? [1, 3, 6, 10, 16];
  const ramp = [
    'surface-sunken',
    `color-mix(in oklab, ${colour} 22%, surface)`,
    `color-mix(in oklab, ${colour} 45%, surface)`,
    `color-mix(in oklab, ${colour} 72%, surface)`,
    colour,
    `color-mix(in oklab, ${colour} 70%, text)`,
  ];
  const DAY = 864e5;
  // Days since the epoch (a Thursday): weekday 0 is Monday, and a week runs Monday to Sunday.
  const transform = [
    { calculate: `round(time(datum.${date}) / ${DAY})`, as: '__day' },
    { calculate: '(datum.__day + 3) % 7', as: 'weekday' },
    { calculate: 'round((datum.__day + 3 - datum.weekday) / 7)', as: 'week' },
  ];
  const months = JSON.stringify(
    Object.fromEntries(
      ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m, i) => [
        String(i + 1).padStart(2, '0'),
        m,
      ]),
    ),
  ).replace(/"/g, "'");
  return chartCard({
    title: o.title ?? 'Community activity',
    subtitle: o.subtitle ?? 'Posts, replies and event check-ins per day, past 12 months',
    width: '766px',
    aside: {
      type: 'Column',
      props: { ax: 'end' },
      children: [
        text(String(o.total ?? '1,144'), { fontSize: '350', fontWeight: '600' }),
        text('contributions', { fontSize: '50', color: 'text-muted' }),
      ],
    },
    body: [
      chart({
        width: 722,
        height: 112,
        padding: { top: 18, right: 4, bottom: 4, left: 30 },
        data: values(o.data),
        transform,
        layer: [
          {
            name: 'days',
            mark: { type: 'rect', cornerRadius: 2, gap: 3 },
            encoding: {
              x: { field: 'week', type: 'ordinal', axis: null, scale: { padding: 0.23, paddingOuter: 0 } },
              y: {
                field: 'weekday',
                type: 'ordinal',
                axis: null,
                scale: { domain: [0, 1, 2, 3, 4, 5, 6], padding: 0.23, paddingOuter: 0 },
              },
              color: { field: count, type: 'quantitative', scale: { type: 'threshold', domain: steps, range: ramp } },
              tooltip: { field: date },
            },
          },
          {
            name: 'weekdays',
            data: [
              { weekday: 0, label: 'Mon' },
              { weekday: 2, label: 'Wed' },
              { weekday: 4, label: 'Fri' },
            ] as never,
            mark: { type: 'text', align: 'right', fontSize: 10, color: 'text-muted', clip: false, decorative: true },
            encoding: { y: { field: 'weekday', type: 'ordinal' }, x: { value: -6 }, text: { field: 'label' } },
          },
          {
            name: 'months',
            // A month is named over its first Monday's column; January carries the year.
            transform: [
              { filter: `split(datum.${date}, '-')[2] <= '07' && datum.weekday == 0` },
              {
                calculate: `${months}[split(datum.${date}, '-')[1]] + (split(datum.${date}, '-')[1] == '01' ? ' ' + split(datum.${date}, '-')[0] : '')`,
                as: 'month',
              },
            ],
            mark: {
              type: 'text',
              align: 'left',
              baseline: 'bottom',
              fontSize: 10,
              color: 'text-muted',
              clip: false,
              decorative: true,
            },
            encoding: { x: { field: 'week', type: 'ordinal' }, y: { value: -6 }, text: { field: 'month' } },
          },
        ],
      }),
      {
        type: 'Row',
        props: { ax: 'between', ay: 'center', pl: '700' },
        children: [
          text(
            steps
              .map((b, i) =>
                i === 0 ? `0 · ${b}–${steps[1] - 1}` : i < steps.length - 1 ? `${b}–${steps[i + 1] - 1}` : `${b}+`,
              )
              .join(' · ') + ' per day',
            { fontSize: '10.5px', color: 'text-muted' },
          ),
          {
            type: 'Row',
            props: { gap: 'tight', ay: 'center' },
            children: [
              text('Less', { fontSize: '10.5px', color: 'text-muted' }),
              ...ramp.map((c) => ({ type: 'Column', props: { width: '10px', height: '10px', r: '100', bg: c } })),
              text('More', { fontSize: '10.5px', color: 'text-muted' }),
            ],
          },
        ],
      },
    ],
    summary: o.summary,
  });
}

// ─── 6. Scatter / bubble ──────────────────────────────────────────────────────

export interface ScatterOptions {
  data: Data;
  x?: string;
  y?: string;
  size?: string;
  group?: string;
  groups?: string[];
  colours?: string[];
  /** A field naming the points worth a label. */
  label?: string;
  /** A ratio line y = k·x, with its label. */
  ratio?: { k: number; label: string };
  /** The axes' names, x then y. */
  axisTitles?: [string, string];
  title?: string;
  subtitle?: string;
  summary?: string;
}

/** Two measures against each other, sized by a third and coloured by group, with a ratio line. */
export function scatterChart(o: ScatterOptions): SchemaNode {
  const x = o.x ?? 'posts';
  const y = o.y ?? 'replies';
  const size = o.size ?? 'events';
  const group = o.group ?? 'cohort';
  const colours = o.colours ?? SERIES_COLOURS;
  const layer: UnitSpec[] = [];
  if (o.ratio)
    layer.push({
      name: 'ratio',
      data: [
        { x: 0, y: 0 },
        { x: 80, y: 80 * o.ratio.k },
      ] as never,
      mark: { type: 'line', color: 'text-muted', strokeWidth: 1.5, strokeDash: [6, 4], decorative: true },
      encoding: { x: { field: 'x', type: 'quantitative' }, y: { field: 'y', type: 'quantitative' } },
    });
  layer.push(
    {
      name: 'members',
      transform: [{ calculate: `-datum.${size}`, as: '__order' }],
      mark: { type: 'point', opacity: 0.85, stroke: 'surface', strokeWidth: 1.5 },
      encoding: {
        x: { field: x, type: 'quantitative', axis: { title: o.axisTitles?.[0] ?? 'Posts' } },
        y: { field: y, type: 'quantitative', axis: { title: o.axisTitles?.[1] ?? 'Replies received' } },
        size: { field: size, type: 'quantitative', scale: { range: [38, 530] } },
        color: { field: group, scale: o.groups ? { domain: o.groups, range: colours } : { range: colours } },
      },
    },
    {
      name: 'names',
      transform: [{ filter: `datum.${o.label ?? 'name'} != null` }],
      mark: { type: 'text', align: 'left', dx: 12, fontSize: 11, color: 'text', halo: true, decorative: true },
      encoding: {
        x: { field: x, type: 'quantitative' },
        y: { field: y, type: 'quantitative' },
        text: { field: o.label ?? 'name' },
      },
    },
  );
  return chartCard({
    title: o.title ?? 'Who starts conversations',
    subtitle: o.subtitle ?? 'Posts vs replies received per member, last 90 days · size = events attended',
    key: (o.groups ?? []).map((label, i) => ({ label, color: colours[i] })),
    body: chart({
      width: PLOT_WIDTH,
      height: 286,
      padding: { top: 14, right: 12, bottom: 42, left: 32 },
      data: values(o.data),
      layer,
    }),
    summary: o.summary,
  });
}

// ─── 7. Histogram ─────────────────────────────────────────────────────────────

export interface HistogramOptions {
  data: Data;
  field?: string;
  /** Bin width and the range binned; values past the end fold into the last bin. */
  step?: number;
  extent?: [number, number];
  /** Quantiles to mark with a labelled rule: `[[0.5, 'Median'], [0.9, '90th pct']]`. */
  marks?: [number, string][];
  unit?: string;
  colour?: string;
  title?: string;
  subtitle?: string;
  summary?: string;
  /** The x axis's name. */
  axisTitle?: string;
}

export function histogram(o: HistogramOptions): SchemaNode {
  const field = o.field ?? 'days';
  const extent = o.extent ?? [0, 40];
  const step = o.step ?? 2;
  const unit = o.unit ?? 'd';
  const layer: UnitSpec[] = [
    {
      name: 'bins',
      transform: [
        { bin: { step, extent, clamp: true }, field, as: ['from', 'to'] },
        { aggregate: [{ op: 'count', as: 'count' }], groupby: ['from', 'to'] },
      ],
      mark: { type: 'bar', color: o.colour ?? 'blue', cornerRadiusEnd: 3, gap: 2 },
      encoding: {
        x: {
          field: 'from',
          type: 'quantitative',
          scale: { domain: extent, nice: false },
          // The last bin holds everything past the end: its tick says so.
          axis: {
            tickCount: 8,
            title: o.axisTitle ?? 'Days to close',
            labelOverrides: { [String(extent[1])]: `${extent[1]}+` },
          },
        },
        x2: { field: 'to' },
        y: { field: 'count', type: 'quantitative', axis: { tickCount: 4 } },
        opacity: { value: 1, condition: { test: `datum.to >= ${extent[1]}`, value: 0.55 } },
      },
    },
  ];
  for (const [p, name] of o.marks ?? [
    [0.5, 'Median'],
    [0.9, '90th pct'],
  ]) {
    layer.push(
      ...referenceRule('value', 'label').map((l) => ({
        ...l,
        name: `${l.name}-${p}`,
        transform: [
          { quantile: field, probs: [p], as: ['prob', 'value'] as [string, string] },
          { calculate: `'${name} ' + round(datum.value * 10) / 10 + ' ${unit}'`, as: 'label' },
        ],
      })),
    );
  }
  return chartCard({
    title: o.title ?? 'How long tasks take',
    subtitle: o.subtitle ?? 'Days from opened to done, 268 tasks closed in 2026',
    body: chart({
      width: PLOT_WIDTH,
      height: 276,
      padding: { top: 26, right: 6, bottom: 42, left: 32 },
      data: values(o.data),
      layer,
    }),
    summary: o.summary,
  });
}

// ─── 8. Roadmap / Gantt ───────────────────────────────────────────────────────

export interface GanttOptions {
  tasks: Data;
  milestones?: Data;
  stream?: string;
  name?: string;
  from?: string;
  to?: string;
  progress?: string;
  streams?: string[];
  colours?: string[];
  /** The range shown. */
  view?: { from: string; to: string };
  clock?: string;
  title?: string;
  subtitle?: string;
  summary?: string;
}

/** Work in streams on a time axis: each bar a pale track with its progress solid, milestones as diamonds. */
export function gantt(o: GanttOptions): SchemaNode {
  const stream = o.stream ?? 'stream';
  const name = o.name ?? 'name';
  const from = o.from ?? 'from';
  const to = o.to ?? 'to';
  const progress = o.progress ?? 'progress';
  const colours = o.colours ?? SERIES_COLOURS;
  const colour = { field: stream, scale: o.streams ? { domain: o.streams, range: colours } : { range: colours } };
  // Tasks under their workstream's header row, names left-aligned in the margin.
  const y = {
    field: name,
    type: 'nominal' as const,
    group: { field: stream, header: 20, gap: 4 },
    scale: { padding: 0.44 },
    axis: { labelAlign: 'left' as const },
  };
  const x = {
    field: from,
    type: 'temporal' as const,
    ...(o.view ? { scale: { domain: [o.view.from, o.view.to] } } : {}),
  };
  const rows = Array.isArray(o.tasks) ? o.tasks.length : 8;
  const groups = o.streams?.length ?? 3;
  const plotHeight = groups * 20 + (groups - 1) * 4 + rows * 25;
  return chartCard({
    title: o.title ?? 'Roadmap',
    subtitle: o.subtitle ?? 'Workspace projects, Nov 2026 – May 2027 · filled part = progress',
    key: [
      ...(o.streams ?? []).map((label, i) => ({ label, color: colours[i] })),
      { label: 'Milestone', color: 'text', kind: 'diamond' as const },
    ],
    body: chart({
      width: PLOT_WIDTH,
      height: plotHeight + 30,
      padding: { top: 22, right: 10, bottom: 8, left: 156 },
      time: { ...(o.clock ? { clock: o.clock } : {}), ...(o.view ? { view: o.view } : {}), interactive: !!o.clock },
      data: values(o.tasks),
      encoding: { y },
      layer: [
        {
          name: 'track',
          mark: { type: 'bar', cornerRadius: 4, thickness: 14, opacity: 0.28, decorative: true },
          encoding: { x: { ...x, axis: { tickCount: 7, orient: 'top' } }, x2: { field: to }, color: colour },
        },
        {
          name: 'done',
          transform: [
            {
              calculate: `time(datum.${from}) + (time(datum.${to}) - time(datum.${from})) * datum.${progress}`,
              as: '__done',
            },
          ],
          mark: { type: 'bar', cornerRadius: 4, thickness: 14 },
          encoding: {
            x,
            x2: { field: '__done' },
            color: colour,
            tooltip: { field: name },
          },
        },
        ...(o.milestones
          ? [
              {
                name: 'milestones',
                data: values(o.milestones),
                mark: {
                  type: 'point' as const,
                  shape: 'diamond' as const,
                  size: 70,
                  color: 'text',
                  stroke: 'surface',
                  strokeWidth: 2,
                },
                encoding: {
                  x: { field: 'date', type: 'temporal' as const },
                  y: { field: 'task', type: 'nominal' as const },
                },
              },
              {
                name: 'milestone-names',
                data: values(o.milestones),
                mark: {
                  type: 'text' as const,
                  align: 'left' as const,
                  dx: 11,
                  fontSize: 11,
                  color: 'text',
                  halo: true,
                  decorative: true,
                  // Near the end of the range a name sits left of its diamond rather than run off.
                  contain: true,
                },
                encoding: {
                  x: { field: 'date', type: 'temporal' as const },
                  y: { field: 'task', type: 'nominal' as const },
                  text: { field: 'name' },
                },
              },
            ]
          : []),
        {
          name: 'today',
          data: [{}] as never,
          transform: [{ calculate: 'now', as: 'at' }],
          mark: { type: 'rule', color: 'accent', strokeWidth: 1.5, decorative: true },
          encoding: { x: { field: 'at', type: 'temporal' }, y: undefined },
        },
        {
          name: 'today-label',
          data: [{}] as never,
          transform: [{ calculate: 'now', as: 'at' }],
          mark: {
            type: 'text',
            text: 'Today',
            fontSize: 10.5,
            fontWeight: 600,
            color: 'on-accent',
            background: { color: 'accent', padding: 7 },
            clip: false,
            decorative: true,
          },
          encoding: { x: { field: 'at', type: 'temporal' }, y: { value: plotHeight - 2 } },
        },
      ],
    }),
    summary: o.summary,
  });
}

// ─── 9. Events timeline (cartesian, with programmes in lanes) ─────────────────

export interface YearTimelineOptions {
  events: Data;
  programmes?: Data;
  date?: string;
  type?: string;
  size?: string;
  name?: string;
  types?: string[];
  colours?: string[];
  view?: { from: string; to: string };
  clock?: string;
  title?: string;
  subtitle?: string;
  summary?: string;
}

/**
 * A year of events on one axis, sized by turnout and coloured by kind, the named ones labelled on
 * stems, with programmes as soft bars in lanes above. Pans and zooms when given a clock.
 */
export function yearTimeline(o: YearTimelineOptions): SchemaNode {
  const date = o.date ?? 'date';
  const type = o.type ?? 'type';
  const size = o.size ?? 'attendance';
  const name = o.name ?? 'name';
  const colours = o.colours ?? SERIES_COLOURS;
  const colour = { field: type, scale: o.types ? { domain: o.types, range: colours } : { range: colours } };
  // Rows in pixels from the plot's top: programme lanes, then the axis the events sit on.
  const LANE = 22;
  const AXIS = 74;
  const x = {
    field: date,
    type: 'temporal' as const,
    ...(o.view ? { scale: { domain: [o.view.from, o.view.to] } } : {}),
  };
  const layer: UnitSpec[] = [];
  if (o.programmes)
    layer.push(
      {
        name: 'programmes',
        data: values(o.programmes),
        transform: [{ calculate: `datum.lane * ${LANE} + ${LANE / 2}`, as: '__y' }],
        mark: { type: 'bar', cornerRadius: 3, thickness: 18, opacity: 0.16, edge: { width: 3 } },
        encoding: {
          x: { ...x, field: 'from' },
          x2: { field: 'to' },
          y: { field: '__y', type: 'quantitative', scale: { type: 'identity' }, axis: null },
          color: { value: 'accent', condition: { test: 'datum.quiet == true', value: 'border-strong' } },
          tooltip: { field: 'name' },
        },
      },
      {
        name: 'programme-names',
        data: values(o.programmes),
        transform: [{ calculate: `datum.lane * ${LANE} + ${LANE / 2}`, as: '__y' }],
        mark: { type: 'text', align: 'left', dx: 9, fontSize: 11, color: 'text', decorative: true, contain: true },
        encoding: {
          x: { ...x, field: 'from' },
          y: { field: '__y', type: 'quantitative', scale: { type: 'identity' } },
          text: { field: 'name' },
        },
      },
    );
  layer.push(
    {
      name: 'events',
      data: values(o.events),
      mark: { type: 'point', stroke: 'surface', strokeWidth: 2, clip: false },
      encoding: {
        x: { ...x, axis: { tickCount: 12, orient: 'top', offset: -AXIS, labelPadding: 16 } },
        y: { value: AXIS },
        size: { field: size, type: 'quantitative', scale: { domain: [0, 220], range: [50, 380] } },
        color: colour,
        tooltip: { field: name },
      },
    },
    {
      name: 'event-names',
      data: values(o.events),
      transform: [
        // By truthiness: a missing name is undefined, which `!= null` lets through.
        { filter: `datum.${name} ? true : false` },
        { calculate: `timeFormat(datum.${date}, '%b %e') + ' · ' + datum.${size}`, as: '__when' },
      ],
      mark: {
        type: 'text',
        align: 'left',
        baseline: 'top',
        dx: 3,
        fontSize: 11,
        color: 'text',
        halo: true,
        decorative: true,
        contain: true,
        // Each name takes the first stem length where it clears the names already at that length.
        avoid: { tiers: [30, 58, 86], leader: true },
      },
      encoding: {
        x,
        y: { value: AXIS },
        text: { field: name },
        text2: { field: '__when' },
      },
    },
  );
  return chartCard({
    title: o.title ?? 'The year in events',
    subtitle: o.subtitle ?? 'Programmes (spans) and one-off events (points), 2026',
    aside: viewSwitch(['Year', 'Quarter'], 'Year'),
    key: [
      ...(o.types ?? []).map((label, i) => ({ label, color: colours[i] })),
      { label: 'Programme', color: 'accent', kind: 'band' as const },
      { label: 'Break', color: 'border-strong', kind: 'band' as const },
    ],
    body: chart({
      width: PLOT_WIDTH,
      height: 206,
      padding: { top: 2, right: 6, bottom: 2, left: 6 },
      time: { ...(o.clock ? { clock: o.clock } : {}), ...(o.view ? { view: o.view } : {}), interactive: !!o.clock },
      layer,
    }),
    summary: o.summary,
  });
}

// ─── 10. Cycle wheel ──────────────────────────────────────────────────────────

export interface CycleWheelOptions {
  data: Data;
  /** The unit around the wheel (a month), the measure, and the group it belongs to (a season). */
  unit?: string;
  value?: string;
  group?: string;
  units?: string[];
  groups?: string[];
  colours?: string[];
  total?: string | number;
  title?: string;
  subtitle?: string;
  summary?: string;
}

/**
 * A cycle as a wheel: radial bars per unit (area-true), quiet rings for scale, an outer ring for
 * the groups, and the total in the middle.
 */
export function cycleWheel(o: CycleWheelOptions): SchemaNode {
  const unit = o.unit ?? 'month';
  const value = o.value ?? 'checkins';
  const group = o.group ?? 'season';
  const units = o.units ?? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const groups = o.groups ?? ['Winter', 'Spring', 'Summer', 'Autumn'];
  const colours = o.colours ?? ['blue', 'green', 'yellow', 'orange'];
  // Twelve steps with the first centred at twelve o'clock: the domain starts half a step early.
  const theta = { field: '__i', type: 'quantitative' as const, scale: { domain: [0, units.length] } };
  const theta2 = { field: '__j' };
  const index = [
    { calculate: `indexOf(${JSON.stringify(units)}, datum.${unit}) - 0.5`, as: '__i' },
    { calculate: 'datum.__i + 1', as: '__j' },
  ];
  const wheel = chart(
    {
      width: 300,
      height: 300,
      padding: 4,
      data: values(o.data),
      layer: [
        {
          // Quiet rings for scale, on the bars' own radius scale.
          name: 'rings',
          data: [{ r: 100 }, { r: 200 }, { r: 300 }] as never,
          mark: {
            type: 'arc',
            innerRadius: 42,
            outerRadius: '79%',
            fill: 'transparent',
            stroke: 'border',
            strokeWidth: 1,
            decorative: true,
          },
          encoding: {
            radius: { field: 'r', type: 'quantitative', scale: { type: 'sqrt', domain: [0, 320] } },
            radius2: { field: 'r' },
          },
        },
        {
          name: 'bars',
          transform: index,
          mark: { type: 'arc', padAngle: 0.07, cornerRadius: 3, innerRadius: 42, outerRadius: '79%' },
          encoding: {
            theta,
            theta2,
            radius: { field: value, type: 'quantitative', scale: { type: 'sqrt', domain: [0, 320] } },
            color: { field: group, scale: { domain: groups, range: colours } },
            key: { field: unit },
          },
        },
        {
          name: 'groups',
          transform: index,
          mark: { type: 'arc', innerRadius: '84%', outerRadius: '87.5%', cornerRadius: 2.5, padAngle: 0.004 },
          encoding: { theta, theta2, color: { field: group, scale: { domain: groups, range: colours } } },
        },
        {
          name: 'units',
          transform: index,
          mark: { type: 'text', radius: '95.5%', fontSize: 11, color: 'text-muted', decorative: true },
          encoding: { theta, theta2, text: { field: unit } },
        },
      ],
      slots: [{ at: 'center' }],
    },
    [
      {
        type: 'Column',
        props: { ax: 'center' },
        children: [
          text(String(o.total ?? '1,697'), { fontSize: '19px', fontWeight: '600' }),
          text('check-ins', { fontSize: '10.5px', color: 'text-muted' }),
        ],
      },
    ],
  );
  return chartCard({
    title: o.title ?? 'Event attendance through the year',
    subtitle: o.subtitle ?? 'Check-ins per month, 2026, grouped by season',
    body: {
      type: 'Row',
      props: { gap: '600', ay: 'center' },
      children: [
        wheel,
        {
          type: 'Column',
          props: { gap: 'group', width: '170px' },
          children: groups.map((g, i) => ({
            type: 'Column',
            props: { gap: 'tight' },
            children: [
              {
                type: 'Row',
                props: { gap: 'related', ay: 'center' },
                children: [
                  { type: 'Column', props: { width: '10px', height: '10px', r: '100', bg: colours[i] } },
                  text(g, { fontSize: '12.5px', flex: '1' }),
                ],
              },
              text(`${units[(i * 3 + 11) % 12]} · ${units[(i * 3) % 12]} · ${units[(i * 3 + 1) % 12]}`, {
                fontSize: '50',
                color: 'text-muted',
              }),
            ],
          })),
        },
      ],
    },
    summary: o.summary,
  });
}

// ─── 11. Streamgraph ──────────────────────────────────────────────────────────

export interface StreamgraphOptions {
  data: Data;
  x?: string;
  y?: string;
  series?: string;
  order?: string[];
  colours?: string[];
  /** `stream` (default), `stacked` or `share` (100%). */
  mode?: 'stream' | 'stacked' | 'share';
  title?: string;
  subtitle?: string;
  summary?: string;
  /** The ink of each stream's label, by series value, where the default light ink would not read. */
  labelInk?: Record<string, string>;
}

/** Series over time as flowing layers around a moving centre line, each labelled at its widest. */
export function streamgraph(o: StreamgraphOptions): SchemaNode {
  const x = o.x ?? 'week';
  const y = o.y ?? 'posts';
  const series = o.series ?? 'topic';
  const colours = o.colours ?? SERIES_COLOURS;
  const mode = o.mode ?? 'stream';
  const stack = mode === 'stream' ? 'wiggle' : mode === 'share' ? 'normalize' : 'zero';
  return chartCard({
    title: o.title ?? 'What people talk about',
    subtitle: o.subtitle ?? 'Posts per week by topic, 2026',
    aside: viewSwitch(
      ['Stacked', 'Stream', '100%'],
      mode === 'stream' ? 'Stream' : mode === 'share' ? '100%' : 'Stacked',
    ),
    key: (o.order ?? []).map((label, i) => ({ label, color: colours[i] })),
    body: chart({
      width: PLOT_WIDTH,
      height: 250,
      padding: { top: 6, right: 4, bottom: 24, left: 4 },
      data: values(o.data),
      // Each stream named inside itself where it is thickest; yellow takes dark ink.
      mark: {
        type: 'area',
        interpolate: 'basis',
        opacity: 1,
        gap: 1.5,
        label: {
          minSize: 16,
          inset: 3,
          color:
            o.labelInk ??
            Object.fromEntries(
              (o.order ?? []).map((k, i) => [k, colours[i] === 'yellow' ? 'on-warning' : 'on-accent']),
            ),
        },
      },
      encoding: {
        x: { field: x, type: 'temporal', axis: { grid: true } },
        // No baseline means anything in a stream, so the scale is the data's extent, not rounded out.
        y: {
          field: y,
          type: 'quantitative',
          stack,
          stackOrder: 'insideOut',
          axis: null,
          scale: { nice: false, zero: false },
        },
        color: { field: series, scale: o.order ? { domain: o.order, range: colours } : { range: colours } },
      },
    }),
    summary: o.summary,
  });
}

// ─── 12. Slope chart ──────────────────────────────────────────────────────────

export interface SlopeChartOptions {
  data: Data;
  label?: string;
  before?: string;
  after?: string;
  /** The two columns' headings. */
  periods?: [string, string];
  /** Rises at least this big are drawn in the accent. */
  rise?: number;
  title?: string;
  subtitle?: string;
  summary?: string;
}

/** Two periods as two columns, a line per item between them; the ones that rose most stand out. */
export function slopeChart(o: SlopeChartOptions): SchemaNode {
  const label = o.label ?? 'topic';
  const before = o.before ?? 'before';
  const after = o.after ?? 'after';
  const [p0, p1] = o.periods ?? ['2025', '2026'];
  const rise = o.rise ?? 2;
  // Each item folded into one row per period, so a line runs from its first value to its second.
  const long = [
    { calculate: `datum.${after} - datum.${before}`, as: '__delta' },
    { calculate: `datum.__delta >= ${rise}`, as: '__rising' },
    { fold: [before, after], as: ['__field', '__v'] as [string, string] },
    { calculate: `datum.__field == '${before}' ? '${p0}' : '${p1}'`, as: '__period' },
  ];
  const y = { field: '__v', type: 'quantitative' as const, scale: { domain: [4, 25], nice: false }, axis: null };
  const x = {
    field: '__period',
    type: 'ordinal' as const,
    scale: { domain: [p0, p1], padding: 1.3 },
    axis: { grid: true, labels: false },
  };
  const emphasis = (rest: unknown, rising: unknown) => ({
    value: rest,
    condition: { test: 'datum.__rising', value: rising },
  });
  const labels = (period: string, side: 'left' | 'right'): UnitSpec => ({
    name: `labels-${period}`,
    transform: [
      { filter: `datum.__period == '${period}'` },
      {
        calculate:
          side === 'left'
            ? `datum.__v + '%  ' + datum.${label}`
            : `datum.__v + '%  ' + datum.${label} + (datum.__rising ? '  +' + round(datum.__delta * 10) / 10 + ' pts' : '')`,
        as: '__text',
      },
    ],
    mark: {
      type: 'text',
      align: side === 'left' ? 'right' : 'left',
      dx: side === 'left' ? -10 : 10,
      fontSize: 11,
      color: 'text',
      clip: false,
      avoid: { gap: 13, leader: true },
    },
    encoding: {
      x,
      y,
      text: { field: '__text' },
      opacity: emphasis(0.8, 1),
    },
  });
  return chartCard({
    title: o.title ?? 'Topic share, year on year',
    subtitle: o.subtitle ?? 'Share of all posts by topic, 2025 vs 2026 · rising topics highlighted',
    body: chart({
      width: PLOT_WIDTH,
      height: 300,
      padding: { top: 24, right: 6, bottom: 8, left: 6 },
      data: values(o.data),
      transform: long,
      encoding: { x, y },
      layer: [
        {
          name: 'slopes',
          mark: { type: 'line', strokeWidth: 1.5 },
          encoding: { detail: { field: label }, color: emphasis('border-strong', 'accent') },
        },
        {
          name: 'rising',
          transform: [{ filter: 'datum.__rising' }],
          mark: { type: 'line', strokeWidth: 2.5, color: 'accent' },
          encoding: { detail: { field: label } },
        },
        {
          name: 'dots',
          mark: { type: 'point', stroke: 'surface', strokeWidth: 1.5 },
          encoding: { size: emphasis(40, 64), color: emphasis('border-strong', 'accent'), tooltip: { field: label } },
        },
        labels(p0, 'left'),
        labels(p1, 'right'),
        {
          name: 'periods',
          data: [{ __period: p0 }, { __period: p1 }] as never,
          transform: [],
          mark: { type: 'text', fontSize: 11, fontWeight: 600, color: 'text', clip: false, decorative: true },
          encoding: { x, y: { value: -12 }, text: { field: '__period' } },
        },
      ],
    }),
    summary: o.summary,
  });
}

// ─── 13. Bullet / KPI tiles ───────────────────────────────────────────────────

export interface KpiTilesOptions {
  data: Data;
  as?: string;
  title?: string;
  subtitle?: string;
  summary?: string;
}

/**
 * A bullet: three qualitative bands (poor, fair, good — darkest is poor, so the order turns when lower
 * is better), the measure as a bar and the target as a tick, all on one scale from zero to `max`.
 * `item` names a binding holding `{ value, target, bands: [poor, fair, good], max, higherIsBetter }`.
 */
export function bulletChart(item: string): SchemaNode {
  const x = (field: string) => ({
    field,
    type: 'quantitative' as const,
    scale: { domain: { $: `[0, ${item}.max]` } as never, nice: false },
    axis: null,
  });
  const shade = (k: number) => {
    const dark = ['border-strong', 'border', 'surface-sunken'];
    return { value: dark[k], condition: { test: 'datum.higherIsBetter == false', value: dark[2 - k] } };
  };
  return chart({
    width: 278,
    height: 22,
    padding: 0,
    data: { values: { $: `[${item}]` } } as never,
    transform: [{ calculate: '0', as: '__zero' }],
    layer: [
      ...[0, 1, 2].map((k) => ({
        name: `band-${k}`,
        mark: { type: 'rect' as const, opacity: 0.6, decorative: true },
        encoding: { x: x(k === 0 ? '__zero' : `bands.${k - 1}`), x2: { field: `bands.${k}` }, color: shade(k) },
      })),
      {
        name: 'measure',
        mark: { type: 'bar', color: 'text', thickness: 8, cornerRadiusEnd: 2 },
        encoding: { x: x('__zero'), x2: { field: 'value' } },
      },
      {
        name: 'target',
        mark: { type: 'rule', color: 'accent', strokeWidth: 2.5 },
        encoding: { x: x('target'), y: { value: 3 }, y2: { value: 19 } },
      },
    ],
  });
}

export function kpiTiles(o: KpiTilesOptions): SchemaNode {
  const as = o.as ?? 'kpi';
  return chartCard({
    title: o.title ?? 'Quarter at a glance',
    subtitle: o.subtitle ?? 'Q4 2026 to date against targets · bands = poor / fair / good',
    width: '680px',
    body: {
      type: 'Grid',
      props: { columns: 2, gap: 'peers' },
      children: [
        {
          type: '$each',
          props: { items: o.data as never, as },
          children: [
            {
              type: 'Column',
              props: { gap: 'related', p: '400', r: '300', border: '1px solid border' },
              children: [
                text({ $: `${as}.label` } as never, { fontSize: '100', color: 'text-muted' }),
                {
                  type: 'Row',
                  props: { gap: 'related', ay: 'baseline' },
                  children: [
                    text({ $: `${as}.value` } as never, { fontSize: '28px', fontWeight: '600', lineHeight: '1' }),
                    text({ $: `${as}.unit ?? ''` } as never, { fontSize: '150', color: 'text-muted' }),
                    text(
                      {
                        $: `(${as}.value >= ${as}.prev ? '▲ +' : '▼ −') + round(abs(${as}.value / ${as}.prev - 1) * 100) + '% vs Q3'`,
                      } as never,
                      {
                        fontSize: '11.5px',
                        color: {
                          $: `(${as}.value >= ${as}.prev) == ${as}.higherIsBetter ? 'success-text' : 'danger-text'`,
                        },
                      },
                    ),
                  ],
                },
                bulletChart(as),
                {
                  type: 'Row',
                  props: { ax: 'between' },
                  children: [
                    text({ $: `'Target ' + ${as}.target + (${as}.unit ? ' ' + ${as}.unit : '')` } as never, {
                      fontSize: '50',
                      color: 'text-muted',
                    }),
                    text({ $: `${as}.higherIsBetter ? 'Higher is better' : 'Lower is better'` } as never, {
                      fontSize: '50',
                      color: 'text-muted',
                    }),
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    summary: o.summary,
  });
}

// ─── 14. Waffle ───────────────────────────────────────────────────────────────

export interface WaffleOptions {
  data: Data;
  label?: string;
  value?: string;
  colours?: string[];
  cells?: number;
  columns?: number;
  title?: string;
  subtitle?: string;
  summary?: string;
}

/** A whole as a hundred squares, each group one block, with a list of the groups beside it. */
export function waffleChart(o: WaffleOptions): SchemaNode {
  const label = o.label ?? 'label';
  const value = o.value ?? 'members';
  const colours = o.colours ?? SERIES_COLOURS;
  const columns = o.columns ?? 10;
  const cells = o.cells ?? 100;
  const rowsOf = Math.ceil(cells / columns);
  const grid = chart({
    width: 236,
    height: 236,
    padding: 0,
    data: values(o.data),
    transform: [{ waffle: value, cells, columns }],
    mark: { type: 'rect', cornerRadius: 4, thickness: 20 },
    encoding: {
      x: {
        field: 'col',
        type: 'ordinal',
        axis: null,
        scale: { domain: range(columns), padding: 0.17, paddingOuter: 0 },
      },
      y: {
        field: 'row',
        type: 'ordinal',
        axis: null,
        scale: { domain: range(rowsOf).reverse(), padding: 0.17, paddingOuter: 0 },
      },
      color: { field: label, scale: { range: colours } },
      tooltip: { field: label },
    },
  });
  return chartCard({
    title: o.title ?? 'How members found us',
    subtitle: o.subtitle ?? '276 members, each square ≈ 1% · from the join form',
    body: {
      type: 'Row',
      props: { gap: '600', ay: 'center' },
      children: [
        grid,
        {
          type: 'Column',
          props: { gap: 'peers', flex: '1' },
          children: [
            {
              type: '$each',
              props: { items: o.data as never, as: 'part' },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'related', ay: 'start' },
                  children: [
                    {
                      type: 'Column',
                      props: {
                        width: '10px',
                        height: '10px',
                        r: '100',
                        mt: '100',
                        bg: { $: `${JSON.stringify(colours)}[index]` },
                      },
                    },
                    {
                      type: 'Column',
                      props: { flex: '1' },
                      children: [
                        text({ $: `part.${label}` } as never, { fontSize: '12.5px' }),
                        text({ $: `part.${value} + ' members'` } as never, { fontSize: '50', color: 'text-muted' }),
                      ],
                    },
                    text({ $: `round(part.${value} / 276 * 100) + '%'` } as never, {
                      fontSize: '250',
                      fontWeight: '700',
                    }),
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    summary: o.summary,
  });
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

// ─── 15. Treemap ──────────────────────────────────────────────────────────────

export interface TreemapOptions {
  data: Data;
  group?: string;
  item?: string;
  value?: string;
  groups?: string[];
  colours?: string[];
  title?: string;
  subtitle?: string;
  summary?: string;
}

/** A two-level whole as nested tiles, area by value: groups with a header strip, items inside. */
export function treemapChart(o: TreemapOptions): SchemaNode {
  const group = o.group ?? 'area';
  const item = o.item ?? 'tag';
  const value = o.value ?? 'posts';
  const colours = o.colours ?? SERIES_COLOURS;
  const colour = { field: group, scale: o.groups ? { domain: o.groups, range: colours } : { range: colours } };
  const tiles = {
    treemap: value,
    groupby: [group],
    paddingInner: [8, 2],
    paddingTop: [0, 20],
    ratio: 1.4,
    round: true,
  };
  const box = {
    x: { field: 'x0', scale: { type: 'identity' as const } },
    x2: { field: 'x1' },
    y: { field: 'y0', scale: { type: 'identity' as const } },
    y2: { field: 'y1' },
  };
  return chartCard({
    title: o.title ?? 'Where the conversation is',
    subtitle: o.subtitle ?? 'Posts in 2026 by area and tag · area = post count',
    body: chart({
      width: PLOT_WIDTH,
      height: 266,
      padding: 0,
      data: values(o.data),
      transform: [tiles],
      layer: [
        {
          name: 'tiles',
          transform: [{ filter: 'datum.leaf' }],
          mark: { type: 'rect', cornerRadius: 4 },
          encoding: {
            ...box,
            color: colour,
            opacity: { field: 'rank', type: 'quantitative', scale: { domain: [0, 5], range: [1, 0.35] } },
            tooltip: { field: item },
          },
        },
        {
          name: 'tile-names',
          transform: [{ filter: 'datum.leaf' }],
          mark: {
            type: 'text',
            align: 'left',
            baseline: 'top',
            dx: 6,
            dy: 6,
            fontSize: 11.5,
            fontWeight: 600,
            color: 'on-accent',
            fit: true,
            decorative: true,
          },
          encoding: { ...box, text: { field: item } },
        },
        {
          name: 'tile-counts',
          transform: [{ filter: 'datum.leaf' }],
          mark: {
            type: 'text',
            align: 'left',
            baseline: 'top',
            dx: 6,
            dy: 21,
            fontSize: 11,
            color: 'on-accent',
            opacity: 0.85,
            fit: true,
            decorative: true,
          },
          encoding: { ...box, text: { field: value } },
        },
        {
          name: 'group-names',
          transform: [{ filter: 'datum.depth == 1' }],
          mark: {
            type: 'text',
            align: 'left',
            baseline: 'top',
            dy: 4,
            fontSize: 11.5,
            fontWeight: 700,
            color: 'text',
            decorative: true,
          },
          encoding: { x: box.x, y: box.y, text: { field: group } },
        },
      ],
    }),
    summary: o.summary,
  });
}

// ─── 16. Beeswarm ─────────────────────────────────────────────────────────────

export interface BeeswarmOptions {
  data: Data;
  value?: string;
  group?: string;
  groups?: string[];
  colours?: string[];
  label?: string;
  /** Draw x on a log scale (default true). */
  log?: boolean;
  title?: string;
  subtitle?: string;
  summary?: string;
}

/** Every value a dot, swarmed in a row per group so none overlap, with each group's median. */
export function beeswarm(o: BeeswarmOptions): SchemaNode {
  const value = o.value ?? 'attendance';
  const group = o.group ?? 'type';
  const colours = o.colours ?? SERIES_COLOURS;
  const x = {
    field: value,
    type: 'quantitative' as const,
    scale: o.log === false ? { domain: [0, 260] } : { type: 'log' as const, domain: [4, 260] },
    axis: { grid: true },
  };
  const y = {
    field: group,
    type: 'nominal' as const,
    scale: o.groups ? { domain: o.groups, padding: 0 } : { padding: 0 },
  };
  return chartCard({
    title: o.title ?? 'Turnout by event type',
    subtitle: o.subtitle ?? 'Check-ins per event, 2024–2026 · one dot per event · log scale',
    body: chart({
      width: PLOT_WIDTH,
      height: 300,
      padding: { top: 8, right: 10, bottom: 26, left: 90 },
      data: values(o.data),
      layer: [
        {
          name: 'events',
          mark: { type: 'point', size: 50, stroke: 'surface', strokeWidth: 1, dodge: { padding: 1 } },
          encoding: {
            x,
            y,
            color: { field: group, scale: o.groups ? { domain: o.groups, range: colours } : { range: colours } },
            tooltip: { field: o.label ?? 'name' },
          },
        },
        {
          name: 'medians',
          transform: [{ aggregate: [{ op: 'median', field: value, as: value }], groupby: [group] }],
          mark: { type: 'rule', color: 'text', strokeWidth: 1.5, thickness: 34, decorative: true },
          encoding: { x, y, y2: { field: group } },
        },
        {
          name: 'median-labels',
          transform: [
            { aggregate: [{ op: 'median', field: value, as: value }], groupby: [group] },
            { calculate: `'median ' + round(datum.${value})`, as: '__label' },
          ],
          mark: { type: 'text', dy: -24, fontSize: 10.5, color: 'text', halo: true, decorative: true },
          encoding: { x, y, text: { field: '__label' } },
        },
      ],
    }),
    summary: o.summary,
  });
}

// ─── 17. Collection tree ──────────────────────────────────────────────────────

export interface CollectionTreeOptions {
  /** One row per collection: its id, the id of the one it sits in, a name and its own item count. */
  data: Data;
  id?: string;
  parent?: string;
  name?: string;
  /** Items filed directly in a collection; a branch's bar is its own plus everything below it. */
  own?: string;
  /** How many sub-collections a folded collection hides — drawn as a "+N" pill, chevron closed. */
  more?: string;
  /** Each top-level collection's colour, by id; what is below it inherits it. */
  branches: Record<string, string>;
  title?: string;
  subtitle?: string;
  summary?: string;
}

/**
 * Nested collections as an indented list (the `tree` transform): a rail from each collection down
 * and into what it holds, a folder in its branch's colour, a bar of how much of the space's items
 * sit in it and below — the darker start is what is filed directly in it — and the count.
 */
export function collectionTree(o: CollectionTreeOptions): SchemaNode {
  const name = o.name ?? 'name';
  const more = o.more ?? 'more';
  const pitch = 20;
  const rows = Array.isArray(o.data) ? o.data.length : 20;
  const bar = { from: 330, width: 200 };
  const px = (expr: string) => ({ field: expr, scale: { type: 'identity' as const } });
  const at = (x: string, y = 'y') => ({ x: px(x), y: px(y) });
  const branch = {
    field: 'branch',
    scale: { domain: Object.keys(o.branches), range: Object.values(o.branches) },
  };
  // Every position is a pixel the transform or a calculate placed; a glyph's centre is `gx`.
  const place = [
    { calculate: 'datum.x + 14', as: 'gx' },
    { calculate: 'datum.parentX + 14', as: 'rx' },
    { calculate: 'datum.parentY + 7', as: 'ry' },
  ];
  const box = (dx0: number, dx1: number, dy0: number, dy1: number, suffix: string) => [
    { calculate: `datum.gx + ${dx0}`, as: `${suffix}x0` },
    { calculate: `datum.gx + ${dx1}`, as: `${suffix}x1` },
    { calculate: `datum.y + ${dy0}`, as: `${suffix}y0` },
    { calculate: `datum.y + ${dy1}`, as: `${suffix}y1` },
  ];
  const boxEncoding = (suffix: string) => ({
    x: px(`${suffix}x0`),
    x2: { field: `${suffix}x1` },
    y: px(`${suffix}y0`),
    y2: { field: `${suffix}y1` },
  });
  const folder = (suffix: string, dx0: number, dx1: number, dy0: number, dy1: number) => [
    { filter: 'datum.depth > 0' },
    ...box(dx0, dx1, dy0, dy1, suffix),
  ];
  const header = (text: string, x: number, align: 'left' | 'right') => ({
    name: `header-${text}`,
    data: [{}] as never,
    mark: {
      type: 'text' as const,
      text,
      align,
      fontSize: 10,
      fontWeight: 600,
      color: 'text-muted',
      clip: false,
      decorative: true,
    },
    encoding: { x: { value: x }, y: { value: -14 } },
  });
  return chartCard({
    title: o.title ?? 'Collections',
    subtitle: o.subtitle,
    body: chart({
      width: PLOT_WIDTH,
      height: rows * pitch + 30,
      padding: { top: 28, right: 0, bottom: 2, left: 0 },
      data: values(o.data),
      transform: [
        { tree: o.own ?? 'own', id: o.id ?? 'id', parent: o.parent ?? 'parent', rowHeight: pitch, indent: 20 },
        ...place,
      ],
      layer: [
        header('COLLECTION', 6, 'left'),
        header('SHARE OF ITEMS', bar.from, 'left'),
        header('ITEMS', PLOT_WIDTH - 4, 'right'),
        {
          name: 'stripes',
          transform: [
            { filter: 'datum.odd' },
            { calculate: `datum.y - ${pitch / 2 - 1}`, as: 'top' },
            { calculate: `datum.y + ${pitch / 2 - 1}`, as: 'bottom' },
          ],
          mark: { type: 'rect', color: 'text', opacity: 0.035, cornerRadius: 5, decorative: true },
          encoding: {
            x: { value: 0 },
            x2: { value: PLOT_WIDTH },
            y: px('top'),
            y2: { field: 'bottom' },
          },
        },
        {
          name: 'rail-down',
          transform: [{ filter: 'datum.depth > 0' }],
          mark: { type: 'rule', color: 'border-strong', strokeWidth: 1.1, decorative: true },
          encoding: { x: px('rx'), y: px('ry'), x2: { field: 'rx' }, y2: { field: 'y' } },
        },
        {
          name: 'rail-in',
          transform: [
            { filter: 'datum.depth > 0' },
            { calculate: `datum.gx - (datum.children > 0 || datum.${more} > 0 ? 20 : 8)`, as: 'railEnd' },
          ],
          mark: { type: 'rule', color: 'border-strong', strokeWidth: 1.1, decorative: true },
          encoding: { x: px('rx'), x2: { field: 'railEnd' }, y: px('y') },
        },
        {
          name: 'chevrons',
          transform: [
            { filter: `datum.depth > 0 && (datum.children > 0 || datum.${more} > 0)` },
            { calculate: 'datum.gx - 14', as: 'cx' },
            { calculate: `datum.${more} > 0 ? '›' : '⌄'`, as: 'chevron' },
          ],
          mark: { type: 'text', align: 'center', fontSize: 9, color: 'text-muted', decorative: true },
          encoding: {
            ...at('cx'),
            text: { field: 'chevron' },
          },
        },
        {
          name: 'root',
          transform: [{ filter: 'datum.depth == 0' }, ...box(-6, 6, -6, 6, 'r')],
          mark: { type: 'rect', color: 'text', cornerRadius: 3, decorative: true },
          encoding: boxEncoding('r'),
        },
        {
          name: 'folder-edge',
          transform: folder('e', -6.5, 6.5, -4.5, 5),
          mark: { type: 'rect', cornerRadius: 2, decorative: true },
          encoding: { ...boxEncoding('e'), color: branch },
        },
        {
          name: 'folder-body',
          transform: folder('b', -5.2, 5.2, -3.2, 3.7),
          mark: { type: 'rect', color: 'surface', cornerRadius: 1, decorative: true },
          encoding: boxEncoding('b'),
        },
        {
          name: 'folder-tint',
          transform: folder('t', -5.2, 5.2, -3.2, 3.7),
          mark: { type: 'rect', cornerRadius: 1, opacity: 0.2, decorative: true },
          encoding: { ...boxEncoding('t'), color: branch },
        },
        {
          name: 'folder-tab',
          transform: folder('f', -6.5, -1, -6.5, -3.5),
          mark: { type: 'rect', cornerRadius: 1, decorative: true },
          encoding: { ...boxEncoding('f'), color: branch },
        },
        // Names: the space and its top-level collections set heavier, a parent's child count after.
        ...[
          { filter: 'datum.depth < 2', weight: 650 },
          { filter: 'datum.depth >= 2', weight: 400 },
        ].map(({ filter, weight }) => ({
          name: weight > 400 ? 'names-top' : 'names',
          transform: [
            { filter },
            { calculate: 'datum.gx + 11', as: 'nx' },
            {
              calculate: `datum.${more} > 0 || datum.depth == 0 || datum.children == 0 ? '' : datum.children`,
              as: 'count',
            },
          ],
          mark: {
            type: 'text' as const,
            align: 'left' as const,
            fontSize: 11.5,
            fontWeight: weight,
            color: 'text',
            sub: 'after' as const,
          },
          encoding: { ...at('nx'), text: { field: name }, text2: { field: 'count' }, tooltip: { field: name } },
        })),
        {
          name: 'more',
          transform: [
            { filter: `datum.${more} > 0` },
            { calculate: `datum.gx + 22 + count(split(datum.${name}, '')) * 6.4`, as: 'mx' },
            { calculate: `'+' + datum.${more}`, as: 'label' },
          ],
          mark: {
            type: 'text',
            align: 'left',
            fontSize: 9.5,
            color: 'text-muted',
            background: { color: 'surface-sunken', padding: 5 },
            decorative: true,
          },
          encoding: { ...at('mx'), text: { field: 'label' } },
        },
        {
          name: 'track',
          transform: [{ filter: 'datum.depth > 0' }],
          mark: { type: 'rect', color: 'text', opacity: 0.06, cornerRadius: 3, thickness: 6, decorative: true },
          encoding: {
            x: { value: bar.from },
            x2: { value: bar.from + bar.width },
            y: px('y'),
          },
        },
        {
          name: 'share',
          transform: [
            { filter: 'datum.depth > 0' },
            { calculate: `${bar.from}`, as: 'start' },
            { calculate: `${bar.from} + datum.share * ${bar.width}`, as: 'end' },
          ],
          mark: { type: 'rect', opacity: 0.7, cornerRadius: 3, thickness: 6 },
          encoding: {
            x: px('start'),
            x2: { field: 'end' },
            y: px('y'),
            color: branch,
            tooltip: { field: 'total' },
          },
        },
        {
          name: 'own',
          transform: [
            { filter: 'datum.depth > 0 && datum.children > 0 && datum.ownShare > 0' },
            { calculate: `${bar.from}`, as: 'start' },
            { calculate: `${bar.from} + max(3, datum.ownShare * ${bar.width})`, as: 'end' },
          ],
          mark: { type: 'rect', cornerRadius: 3, thickness: 6, decorative: true },
          encoding: { x: px('start'), x2: { field: 'end' }, y: px('y'), color: branch },
        },
        {
          name: 'counts',
          mark: { type: 'text', align: 'right', fontSize: 10.5, color: 'text-muted', decorative: true },
          encoding: { x: { value: PLOT_WIDTH - 4 }, y: px('y'), text: { field: 'total' } },
        },
      ],
    }),
    summary: o.summary,
  });
}
