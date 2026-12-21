/**
 * A library of graphs, as fragments: the node-link views a community workspace most often wants, each
 * a complete card (title, subtitle, key and the graph) around a plain `GraphView`.
 *
 * Each takes its seeds — a literal sample for the library's own parts, a `{ source: 'query', … }` seed
 * for a space's records — and the field names it reads, so a template binds one to its own data and
 * keeps the drawing. Colours are theme roles (`blue`, `teal`, …) and the chips are the engine's, so a
 * graph takes the space's theme in light and dark with nothing restated.
 *
 * Where nodes go is the engine's work and none of it is computed here: these are JSON, so an author or
 * a model can open one and change the layout, a colour or a rule in place. What each needed from the
 * engine — boxes sized to their labels, seeded settled forces, hulls, layered ranks, a grid of bands,
 * trees grown sideways and to both sides, a neighbourhood lit on hover — went into the engine as a
 * general option, named in the comment above each fragment.
 */
import type { SchemaNode } from '@we/schema-shared';

/** A seed, as `GraphView` takes one: a literal graph or a registered source with its options. */
export type GraphSeeds = { literal: true; nodes: unknown[]; edges: unknown[] } | { source: string; options?: object };

type Rule = { when?: Record<string, unknown>; style: Record<string, unknown> };

const text = (children: string, props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-text',
  props: props as Record<string, never>,
  children: [children],
});

export interface GraphKeyItem {
  label: string;
  color?: string;
  /** How the swatch is drawn: a dot (default), a rounded square for a group, or a line for an edge kind. */
  kind?: 'dot' | 'square' | 'line' | 'dash' | 'dots' | 'outline';
}

/** A key: a swatch and a name for each kind, in a row. */
export function graphKey(items: GraphKeyItem[]): SchemaNode {
  return {
    type: 'Row',
    props: { gap: 'group', wrap: true, ay: 'center' },
    children: items.map((item) => ({
      type: 'Row',
      props: { gap: 'related', ay: 'center' },
      children: [swatch(item), text(item.label, { fontSize: '50', color: 'text-muted' })],
    })),
  };
}

function swatch(item: GraphKeyItem): SchemaNode {
  const color = item.color ?? 'text-muted';
  const kind = item.kind ?? 'dot';
  if (kind === 'line') return { type: 'Column', props: { width: '16px', height: '1.5px', bg: color } };
  if (kind === 'dash' || kind === 'dots')
    return {
      type: 'Column',
      props: { width: '16px', height: '0', borderTop: `1.5px ${kind === 'dash' ? 'dashed' : 'dotted'} ${color}` },
    };
  // A dashed square: something present but empty — an open seat.
  if (kind === 'outline')
    return {
      type: 'Column',
      props: { width: '8px', height: '8px', border: `1px dashed ${item.color ?? 'border-strong'}`, r: '100' },
    };
  return { type: 'Column', props: { width: '8px', height: '8px', bg: color, r: kind === 'square' ? '100' : 'full' } };
}

export interface GraphCardOptions {
  title: string;
  subtitle?: string;
  key?: GraphKeyItem[];
  /** A second key under the graph — the edge kinds, where the first names the node kinds. */
  footKey?: GraphKeyItem[];
  graph: SchemaNode;
  width?: string;
}

/** The card every library graph sits in: a title and subtitle, a key, and the graph. */
export function graphCard(o: GraphCardOptions): SchemaNode {
  return {
    type: 'Column',
    // Its own width where there is room, and no wider than a phone where there is not: the graph refits.
    props: {
      width: o.width ?? '720px',
      maxWidth: '100%',
      bg: 'surface',
      border: '1px solid border',
      r: '400',
      p: 'surface',
      gap: 'peers',
    },
    children: [
      {
        type: 'Row',
        props: { ax: 'between', ay: 'start', gap: 'group', wrap: true },
        children: [
          {
            type: 'Column',
            props: { gap: 'tight' },
            children: [
              text(o.title, { fontSize: '200', fontWeight: '650', color: 'text' }),
              ...(o.subtitle ? [text(o.subtitle, { fontSize: '11.5px', color: 'text-muted' })] : []),
            ],
          },
          ...(o.key ? [graphKey(o.key)] : []),
        ],
      },
      o.graph,
      ...(o.footKey ? [graphKey(o.footKey)] : []),
    ],
  };
}

/** What every library graph shares: a still drawing, no corner chrome, hover lights a neighbourhood. */
function graphView(props: Record<string, unknown>, height = '400px'): SchemaNode {
  return {
    type: 'GraphView',
    props: {
      live: false,
      controls: [],
      showStatus: false,
      behaviours: ['select', 'pan-zoom', { type: 'drag-node' }],
      emphasis: { on: 'hover' },
      fitMargin: 12,
      width: '100%',
      height,
      bg: 'surface',
      ...props,
    },
  };
}

/** A tinted chip in a kind's colour, with a dot. */
const chip = (color: unknown, extra: Record<string, unknown> = {}) => ({
  shape: 'chip',
  color,
  lead: 'dot',
  ...extra,
});

const EDGE = { color: 'border-strong', width: 1.2, curve: 'arc', arrow: 'none' };

// ─── 1. Knowledge map ─────────────────────────────────────────────────────────

export interface KnowledgeMapCardOptions {
  seeds: GraphSeeds;
  title?: string;
  subtitle?: string;
  /** Each record kind (the node's `type`): its name and colour, and whether it is drawn solid. */
  types: Record<string, { label: string; color: string; solid?: boolean; person?: boolean }>;
  /** The field naming the area each record belongs to, which holds its kind of thing together. */
  clusterBy?: string;
  /** Each area's home on the map, in the graph's own units. */
  clusters?: Record<string, { at: [number, number] }>;
}

/**
 * Every kind of record in a space, joined by its typed links. A seeded, settled force layout whose
 * boxes are kept apart by their real sizes (`boxes`), with each area held round a home (`groupBy`)
 * and its own link lengths (`distanceBy`). Topics are solid chips, people carry initials, tags are
 * dashed, containment dotted, a citation an arrow.
 */
export function knowledgeMapCard(o: KnowledgeMapCardOptions): SchemaNode {
  const nodeStyle: Rule[] = [{ style: chip('neutral') }];
  for (const [type, kind] of Object.entries(o.types)) {
    nodeStyle.push({
      when: { type },
      style: kind.solid
        ? { shape: 'chip', color: kind.color, fill: 'solid', size: 13, labelSize: 12 }
        : kind.person
          ? { shape: 'chip', color: kind.color, lead: 'initials', initials: { from: 'data.initials' } }
          : chip(kind.color),
    });
  }
  return graphCard({
    title: o.title ?? 'Knowledge map',
    subtitle: o.subtitle,
    key: Object.values(o.types).map((kind) => ({ label: kind.label, color: kind.color })),
    footKey: [
      { label: 'authored / assigned', kind: 'line' },
      { label: 'tagged', kind: 'dash' },
      { label: 'in collection', kind: 'dots' },
      { label: 'references →', kind: 'line' },
    ],
    graph: graphView({
      seeds: o.seeds,
      layout: {
        type: 'force',
        options: {
          seed: 7,
          settle: true,
          iterations: 400,
          boxes: { gapX: 18, gapY: 22 },
          distance: 34,
          distanceBy: { authored: 26, tagged: 34, assigned: 34, contains: 34, references: 44 },
          charge: -90,
          centre: 0.03,
          ...(o.clusterBy ? { groupBy: o.clusterBy, groupStrength: 0.08, groups: o.clusters } : {}),
        },
      },
      nodeStyle,
      edgeStyle: [
        { style: EDGE },
        { when: { type: 'tagged' }, style: { dashed: true } },
        { when: { type: 'contains' }, style: { dashed: true, width: 1.6 } },
        { when: { type: 'references' }, style: { arrow: 'target' } },
      ],
    }),
  });
}

// ─── 2. Conversation tree ─────────────────────────────────────────────────────

export interface ConversationTreeOptions {
  seeds: GraphSeeds;
  title?: string;
  subtitle?: string;
}

/**
 * Threads of replies as a forest grown to the right (`direction: 'right'`), every reply in the column
 * of its depth and lined up by its left edge (`align: 'start'`). The thread's first message is a
 * larger chip carrying who started it, when and how many replies (`detail`); every reply wears its
 * author's initials. An unread reply carries the accent.
 */
export function conversationTree(o: ConversationTreeOptions): SchemaNode {
  return graphCard({
    title: o.title ?? 'Reply trees',
    subtitle: o.subtitle,
    key: [{ label: 'new reply', color: 'accent' }],
    graph: graphView({
      seeds: o.seeds,
      layout: {
        type: 'forest',
        options: {
          direction: 'right',
          align: 'start',
          card: { width: 22, height: 170 },
          siblingGap: 10,
          levelGap: 46,
          treeGap: 40,
          unattached: 'trees',
        },
      },
      nodeStyle: [
        {
          style: {
            shape: 'chip',
            color: { from: 'data.color', fallback: 'blue' },
            lead: 'initials',
            initials: { from: 'data.initials' },
          },
        },
        {
          when: { type: 'thread' },
          style: { size: 18, labelSize: 12, detail: { from: 'data.detail' } },
        },
        { when: { 'data.unread': true }, style: { borderColor: 'accent', borderWidth: 1.5 } },
      ],
      edgeStyle: [{ style: { ...EDGE, curve: 'smooth' } }],
    }),
  });
}

// ─── 3. People network ────────────────────────────────────────────────────────

export interface PeopleNetworkOptions {
  seeds: GraphSeeds;
  title?: string;
  subtitle?: string;
  /** Each group (`data.group`): its name and colour. */
  groups: Record<string, { label: string; color: string }>;
}

/**
 * Who replies to whom: people as discs sized by how much they wrote, coloured by their group and held
 * near it (`groupBy`), lines thickened by how often two of them answered each other. Settled and
 * seeded, so the same people sit in the same places on every load.
 */
export function peopleNetwork(o: PeopleNetworkOptions): SchemaNode {
  const nodeStyle: Rule[] = [{ style: { shape: 'circle', size: 9, labelSize: 11, scaleLabelWithZoom: true } }];
  for (const [group, meta] of Object.entries(o.groups))
    nodeStyle.push({ when: { 'data.group': group }, style: { color: meta.color } });
  nodeStyle.push(
    { when: { 'data.messages': { gt: 20 } }, style: { size: 13 } },
    { when: { 'data.messages': { gt: 40 } }, style: { size: 17 } },
  );
  return graphCard({
    title: o.title ?? 'Who replies to whom',
    subtitle: o.subtitle,
    key: Object.values(o.groups).map((group) => ({ label: group.label, color: group.color })),
    graph: graphView({
      seeds: o.seeds,
      layout: {
        type: 'force',
        options: {
          seed: 11,
          settle: true,
          iterations: 400,
          distance: 62,
          charge: -170,
          collide: 44,
          centre: 0.04,
          groupBy: 'data.group',
          groupStrength: 0.08,
        },
      },
      nodeStyle,
      edgeStyle: [
        { style: { ...EDGE, curve: 'straight', width: 1 } },
        { when: { 'data.weight': { gt: 4 } }, style: { width: 2.2 } },
        { when: { 'data.weight': { gt: 8 } }, style: { width: 4 } },
      ],
    }),
  });
}

// ─── 4. Mind map ──────────────────────────────────────────────────────────────

export interface MindMapOptions {
  seeds: GraphSeeds;
  title?: string;
  subtitle?: string;
}

/**
 * One idea in the middle, its branches grown out to both sides (`direction: 'sides'`, a branch's
 * `data.side` choosing), each branch a solid chip in its colour and its ideas lined up beside it. The
 * lines take their branch's colour from the edge's own data.
 */
export function mindMap(o: MindMapOptions): SchemaNode {
  return graphCard({
    title: o.title ?? 'Mind map',
    subtitle: o.subtitle,
    graph: graphView({
      seeds: o.seeds,
      layout: {
        type: 'forest',
        options: {
          direction: 'sides',
          align: 'start',
          card: { width: 22, height: 96 },
          siblingGap: 8,
          levelGap: 26,
          treeGap: 24,
        },
      },
      nodeStyle: [
        { style: chip({ from: 'data.color', fallback: 'neutral' }) },
        { when: { type: 'branch' }, style: { lead: undefined, fill: 'solid', size: 13, labelSize: 12 } },
        {
          when: { type: 'idea' },
          style: {
            lead: undefined,
            fill: 'solid',
            color: 'text',
            size: 20,
            labelSize: 13,
            detail: { from: 'data.detail' },
          },
        },
      ],
      edgeStyle: [
        { style: { ...EDGE, curve: 'smooth', width: 2, color: { from: 'data.color', fallback: 'border-strong' } } },
      ],
    }),
  });
}

// ─── 5. Roles chart ───────────────────────────────────────────────────────────

export interface RolesChartOptions {
  seeds: GraphSeeds;
  title?: string;
  subtitle?: string;
  key?: GraphKeyItem[];
}

/**
 * A space's circles and the roles inside them, top down: a tidy forest, one tree per circle. Each role
 * is a two-line chip — the role, then who holds it (`detail`) — and an open seat is dashed.
 */
export function rolesChart(o: RolesChartOptions): SchemaNode {
  return graphCard({
    title: o.title ?? 'Roles',
    subtitle: o.subtitle,
    key: o.key,
    graph: graphView({
      seeds: o.seeds,
      layout: {
        type: 'forest',
        options: {
          card: { width: 120, height: 40 },
          siblingGap: 34,
          levelGap: 48,
          treeGap: 40,
          unattached: 'trees',
          stack: 'leaves',
          // Circles and roles in the order the space keeps them, not by name.
          sortBy: 'order',
        },
      },
      nodeStyle: [
        {
          style: {
            shape: 'chip',
            color: { from: 'data.color', fallback: 'neutral' },
            fill: 'surface',
            accent: 'edge',
            width: 120,
            size: 20,
            labelSize: 11.5,
            labelWeight: 600,
            detail: { from: 'data.detail' },
            avatars: { from: 'data.holders' },
          },
        },
        { when: { type: 'circle' }, style: { fill: 'tint', width: 200, size: 23, labelSize: 12.5 } },
        { when: { 'data.open': true }, style: { borderStyle: 'dashed', accent: undefined } },
      ],
      edgeStyle: [{ style: { ...EDGE, curve: 'step' } }],
      height: '350px',
    }),
  });
}

// ─── 6. Task dependencies ─────────────────────────────────────────────────────

export interface TaskDependenciesOptions {
  seeds: GraphSeeds;
  title?: string;
  subtitle?: string;
  /**
   * Each status (`data.status`): its name, colour and the glyph it leads with (`NodeStyle.mark`). A
   * status coloured `red` is also outlined in red, so the task that holds things up stands out.
   */
  statuses: Record<string, { label: string; color: string; mark?: string }>;
}

/**
 * Tasks in the order they can be done: a layered drawing grown to the right where each task sits one
 * step after its slowest prerequisite (`rank: 'longest'`), the steps named and drawn as columns
 * (`levelLabel`). Arrows run from a prerequisite to what waits on it.
 */
export function taskDependencies(o: TaskDependenciesOptions): SchemaNode {
  const nodeStyle: Rule[] = [
    {
      style: {
        shape: 'chip',
        lead: 'mark',
        fill: 'surface',
        width: 100,
        size: 21,
        labelSize: 12.5,
        labelWeight: 600,
        detail: { from: 'data.due' },
        trailing: { from: 'data.assignee' },
        color: 'neutral',
      },
    },
  ];
  for (const [status, meta] of Object.entries(o.statuses)) {
    const style: Rule['style'] = { color: meta.color, ...(meta.mark ? { mark: meta.mark } : {}) };
    if (meta.color === 'red') Object.assign(style, { borderColor: 'red', borderWidth: 1.5 });
    nodeStyle.push({ when: { 'data.status': status }, style });
  }
  return graphCard({
    title: o.title ?? 'Task dependencies',
    subtitle: o.subtitle,
    key: Object.values(o.statuses).map((status) => ({ label: status.label, color: status.color })),
    graph: graphView({
      seeds: o.seeds,
      layout: {
        type: 'tree',
        options: {
          direction: 'right',
          rank: 'longest',
          levelGap: 120,
          siblingGap: 62,
          levelLabel: 'Step {n}',
          ports: 'spread',
        },
      },
      nodeStyle,
      edgeStyle: [{ style: { ...EDGE, color: 'border', width: 1, curve: 'smooth', arrow: 'target' } }],
    }),
  });
}

// ─── 7. Time bands ────────────────────────────────────────────────────────────

export interface TimeBandsOptions {
  seeds: GraphSeeds;
  title?: string;
  subtitle?: string;
  /** Each kind (the node's `type`): its name and colour. */
  kinds: Record<string, { label: string; color: string }>;
  /** What each row is called, in order — `data.week` indexes it. */
  rows: string[];
  /** What each column is called, in order — `data.day` indexes it. */
  columns?: string[];
}

/**
 * Things on the day they happened: one band per week, a column per weekday (`matrix`), and lines from
 * each item back to what it followed from, crossing the bands.
 */
export function timeBands(o: TimeBandsOptions): SchemaNode {
  const nodeStyle: Rule[] = [{ style: chip('neutral') }];
  for (const [type, meta] of Object.entries(o.kinds)) nodeStyle.push({ when: { type }, style: { color: meta.color } });
  return graphCard({
    title: o.title ?? 'Time bands',
    subtitle: o.subtitle,
    key: Object.values(o.kinds).map((kind) => ({ label: kind.label, color: kind.color })),
    graph: graphView(
      {
        seeds: o.seeds,
        layout: {
          type: 'matrix',
          options: {
            rows: { field: 'data.week', labels: o.rows, size: 52 },
            columns: { field: 'data.day', labels: o.columns ?? ['M', 'T', 'W', 'T', 'F', 'S', 'S'], size: 86 },
            gutter: 64,
            align: 'start',
          },
        },
        nodeStyle,
        edgeStyle: [{ style: { ...EDGE, arrow: 'target' } }],
      },
      '420px',
    ),
  });
}

// ─── 8. Topic map ─────────────────────────────────────────────────────────────

export interface TopicMapOptions {
  seeds: GraphSeeds;
  title?: string;
  subtitle?: string;
  /** Each topic (`data.topic`): its name, colour and where it sits. */
  topics: Record<string, { label: string; color: string; at?: [number, number] }>;
}

/**
 * Posts gathered by topic: a seeded force layout holding each topic's posts round its home
 * (`groupBy`) and drawing the topic as a hull in its colour, named on its top edge (`hulls`). Lines
 * within a topic are solid, across topics dashed.
 */
export function topicMap(o: TopicMapOptions): SchemaNode {
  const nodeStyle: Rule[] = [{ style: { shape: 'chip', color: 'neutral', size: 11, meta: { from: 'data.replies' } } }];
  for (const [topic, meta] of Object.entries(o.topics))
    nodeStyle.push({ when: { 'data.topic': topic }, style: { color: meta.color } });
  return graphCard({
    title: o.title ?? 'Topic map',
    subtitle: o.subtitle,
    key: [
      { label: 'same topic', kind: 'line' },
      { label: 'cross-topic', kind: 'dash' },
    ],
    graph: graphView(
      {
        seeds: o.seeds,
        layout: {
          type: 'force',
          options: {
            seed: 5,
            settle: true,
            iterations: 400,
            boxes: { gapX: 10, gapY: 12 },
            distance: 30,
            charge: -120,
            centre: 0.01,
            groupBy: 'data.topic',
            groupStrength: 0.18,
            groupCounts: true,
            hullGap: 30,
            groups: Object.fromEntries(
              Object.entries(o.topics).map(([id, t]) => [
                id,
                { label: t.label, color: t.color, ...(t.at ? { at: t.at } : {}) },
              ]),
            ),
            hulls: true,
          },
        },
        nodeStyle,
        edgeStyle: [{ style: { ...EDGE, curve: 'straight' } }, { when: { type: 'cross' }, style: { dashed: true } }],
      },
      '420px',
    ),
  });
}

// ─── 10. Cross-space references ──────────────────────────────────────────────

export interface CrossSpaceOptions {
  seeds: GraphSeeds;
  title?: string;
  subtitle?: string;
  /** Each space (`data.space`): its name, colour and where it sits. */
  spaces: Record<string, { label: string; color: string; at?: [number, number] }>;
}

/**
 * Records in several spaces and the references between them: each space's records held together in a
 * hull of its colour, references inside a space quiet, references across spaces in the colour of the
 * space that cites, with an arrow.
 */
export function crossSpaceReferences(o: CrossSpaceOptions): SchemaNode {
  const nodeStyle: Rule[] = [{ style: chip({ from: 'data.color', fallback: 'neutral' }) }];
  return graphCard({
    title: o.title ?? 'References across spaces',
    subtitle: o.subtitle,
    key: [
      { label: 'within a space', kind: 'line' },
      { label: 'across spaces', kind: 'line', color: 'blue' },
    ],
    graph: graphView(
      {
        seeds: o.seeds,
        layout: {
          type: 'force',
          options: {
            seed: 3,
            settle: true,
            iterations: 400,
            boxes: { gapX: 16, gapY: 16 },
            distance: 40,
            charge: -160,
            centre: 0.01,
            groupBy: 'data.space',
            groupStrength: 0.22,
            groups: Object.fromEntries(
              Object.entries(o.spaces).map(([id, s]) => [
                id,
                { label: s.label, color: s.color, ...(s.at ? { at: s.at } : {}) },
              ]),
            ),
            hulls: true,
          },
        },
        nodeStyle,
        edgeStyle: [
          { style: { ...EDGE, curve: 'straight' } },
          {
            when: { type: 'across' },
            style: { curve: 'arc', arrow: 'target', width: 1.4, color: { from: 'data.color', fallback: 'blue' } },
          },
        ],
      },
      '420px',
    ),
  });
}
