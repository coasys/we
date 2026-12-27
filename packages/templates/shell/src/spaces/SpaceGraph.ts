/**
 * A space's Graph area: how its records connect, grown outward from the one chosen.
 *
 * Never the whole space at once, unless asked. The graph starts from one record and opens up to six
 * steps out from it, through the links every record carries (what it holds and what was said in
 * answer to it, the graph's `links` expander) and the relations its type declares (`entity`). The
 * steps are the graph's own `expansion.defaultDepth`, so a step is one more ring. How many records it
 * draws is the other half, chosen beside the steps: past three or four steps most of a connected
 * space is in reach, so it is the count (`expansion.maxNodes`, and how many open from any one record,
 * `expansion.limit`) that decides how much of a busy space the picture holds.
 *
 * It is a picture to explore, so it takes the whole panel (`fill` on the area panel) rather than a
 * card of fixed height. And it is exactly what its record reaches (`expansion.exact`): choosing
 * another record redraws the rings around that one.
 *
 * ## Which record
 *
 * `local.chosen`, the record Content and Graph share (`spacePanelBody`): chosen in either, it is the
 * one both show. Pressing a node here chooses it, so the graph re-centres on it and Content follows.
 * Until somebody chooses, the graph starts from the space's newest record of a type the community
 * defined. Newest, because it is what someone opening the area is most likely to be asking about; of
 * the community's own types, because WE's own (the posts and replies a record gathers) are what a
 * record connects to rather than where a look at the space begins. A space that has defined none, or
 * has no records of them yet, starts from its newest record of any type a person can make there: an
 * empty canvas until somebody searches says nothing about the space. Only a space with no records at
 * all says how to choose one.
 *
 * ## Which space
 *
 * The graph reads the space on screen: the graph engine's data host addresses the current dataset,
 * and its type styles are read through `spaceSettings.currentSpace`. The panel can be opened on any
 * of the person's spaces, so for one that is not on screen it says so rather than drawing another
 * space's records under this one's name.
 *
 * ## Colours
 *
 * Each node, and its dot in the key, takes its kind's colour as every other surface draws a kind
 * (`kindGlyph`): the community's choice where it made one, else the kind's own palette hue, through
 * the theme's roles. The key lists only the kinds on the graph (`onTypesChange`).
 */
import type { ExpressionToken, SchemaNode, SchemaProp } from '@we/schema-shared';
import { KIND_STYLES_QUERY, kindGlyph, segmented } from '@we/template-kit';

/** How far out the graph opens: one step to six. */
const MOST_STEPS = 6;

/**
 * How many records it draws, and how many open from any one: more of each together, so a bigger
 * picture is a wider one rather than one record's every reply. `0` is all of them, as far as the
 * engine draws at once.
 */
const SIZES = [
  { value: 40, label: '40', perRecord: 8 },
  { value: 100, label: '100', perRecord: 12 },
  { value: 250, label: '250', perRecord: 20 },
  { value: 0, label: 'All', perRecord: 40 },
];
/** "All", as a number the engine holds: its own default ceiling. */
const ALL = 2000;
const MOST = `(local.size == 0 ? ${ALL} : local.size)`;
const PER_RECORD = SIZES.slice(1).reduceRight(
  (rest, size) => `(local.size == ${size.value} ? ${size.perRecord} : ${rest})`,
  String(SIZES[0].perRecord),
);

/** The space the panel is open on is the one on screen. */
const ON_SCREEN = 'space.id == weApp.spaces.currentDataset.id';

/** A one-row query result as where to start, `{ id, entity }`. */
const startAt = (rows: string) => `{ id: ${rows}[0].id, entity: ${rows}[0].__subjectClass }`;
/** The newest record of the community's own types, else of any type, as `{ id, entity }`, or null. */
const NEWEST = `count(local.newest) ? ${startAt('local.newest')} : (count(local.newestAny) ? ${startAt('local.newestAny')} : null)`;
/** Where the graph starts: the chosen record, else the newest. */
const START = `(local.chosen ? local.chosen : (${NEWEST}))`;

/** A record's name, whatever its type calls it — the field a finder matches and lists. */
const nameOf = (row: string) => `(${row}.title ?? ${row}.name ?? ${row}.textContent ?? '')`;
const NEEDLE = 'lower(trim(local.find))';

const text = (content: string | ExpressionToken, props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children: [content],
});

const note = (words: string): SchemaNode => text(words, { variant: 'footnote', color: 'text-faint' });

const iconButton = (icon: SchemaProp, label: SchemaProp, onClick: SchemaProp, pressed?: string): SchemaNode => ({
  type: 'we-tooltip',
  props: { content: label },
  children: [
    {
      type: 'we-button',
      props: {
        variant: pressed ? { $: `${pressed} ? 'soft' : 'ghost'` } : 'ghost',
        size: 'sm',
        square: true,
        label,
        onClick,
      },
      children: [{ type: 'we-icon', props: { name: icon } }],
    },
  ],
});

/** How many steps out: a slider, applied when it is let go, since each change redraws the graph. */
const stepsControl: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'center', flex: '1 1 160px', minWidth: '140px', maxWidth: '280px' },
  children: [
    text(
      { $: "local.depth == 1 ? '1 step' : local.depth + ' steps'" },
      {
        fontSize: '100',
        color: 'text-muted',
        whiteSpace: 'nowrap',
        minWidth: '52px',
      },
    ),
    {
      type: 'we-slider',
      props: {
        size: 'sm',
        flex: '1',
        min: 1,
        max: MOST_STEPS,
        step: 1,
        ticks: 'on',
        label: 'Steps out from the record',
        value: { $: 'local.depth' },
        onChange: { $setLocal: 'depth', value: { $: 'event.detail' } },
      },
    },
  ],
};

/** How many records: a few, more, many, or all of them. */
const sizeControl: SchemaNode = segmented({
  value: { $: 'local.size' },
  onChoose: (value) => ({ $setLocal: 'size', value }),
  size: 'sm',
  options: SIZES.map((size) => ({
    value: size.value,
    label: size.label,
    hint: size.value ? `Up to ${size.value} records` : 'Every record it reaches',
  })),
});

const toolbar: SchemaNode = {
  type: 'Row',
  props: { ay: 'center', gap: 'peers', wrap: true },
  children: [
    stepsControl,
    sizeControl,
    { type: 'Row', props: { flex: '1' } },
    iconButton('magnifying-glass', 'Find a record to start from', { $toggleLocal: 'finding' }, 'local.finding'),
  ],
};

/** Choose the record `id` of class `entity` (expressions) as where the graph starts. */
const choose = (id: string, entity: string): SchemaProp => ({
  $setLocal: 'chosen',
  value: { $: `{ id: ${id}, entity: ${entity} }` },
});

/** Find a record by name and start from it. Reads only while open. */
const finder: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'local.finding' },
    then: {
      type: 'Column',
      props: { gap: 'related' },
      $queries: {
        records: {
          entity: { $: 'recordTypes.creatable.map(k, k.value)' },
          order: { createdAt: 'desc' },
          limit: 200,
        },
      },
      children: [
        {
          type: 'we-input',
          props: {
            size: 'sm',
            width: '100%',
            placeholder: 'Find a record',
            autofocus: true,
            value: { $: 'local.find' },
            onInput: { $setLocal: 'find', value: { $: 'arg.detail' } },
          },
        },
        {
          type: 'Column',
          props: { gap: '0', maxHeight: '200px', overflow: 'auto' },
          children: [
            {
              type: '$each',
              props: {
                items: {
                  $: `local.records.filter(r, ${nameOf('r')} != '' && (${NEEDLE} == '' || contains(lower(${nameOf('r')}), ${NEEDLE}))).slice(0, 12)`,
                },
                as: 'found',
              },
              children: [
                {
                  type: 'we-button',
                  props: {
                    variant: 'ghost',
                    size: 'sm',
                    width: '100%',
                    ax: 'start',
                    onClick: [choose('found.id', 'found.__subjectClass'), { $setLocal: 'finding', value: false }],
                  },
                  children: [
                    {
                      type: 'Row',
                      props: {
                        width: '8px',
                        height: '8px',
                        r: 'pill',
                        flexShrink: '0',
                        bg: { $: kindGlyph('found.__subjectClass') },
                      },
                    },
                    text({ $: nameOf('found') }, { truncate: true }),
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

const graph: SchemaNode = {
  type: 'GraphView',
  props: {
    height: '100%',
    seeds: {
      $: `{ source: 'query', options: { entity: ${START}.entity, where: { id: ${START}.id }, limit: 1 } }`,
    },
    expansion: {
      expanders: ['entity', 'links'],
      direction: 'both',
      defaultDepth: { $: 'local.depth' },
      limit: { $: PER_RECORD },
      maxNodes: { $: MOST },
      // The picture of what this record reaches: another record chosen redraws it around that one.
      exact: true,
      // The space's own collection holds everything top-level: one step into it would be the whole space.
      auto: [{ when: { 'data.recordId': { $: 'spaceSettings.currentSpace.root' } }, depth: 0 }],
    },
    // Rings by steps from the record, which is what the graph is a picture of.
    layout: { type: 'radial', options: { ringGap: 110, centre: { $: `${START}.id` } } },
    nodeStyle: [
      {
        style: {
          shape: 'circle',
          size: 7,
          color: 'text-faint',
          labelColor: 'text-muted',
          labelSize: 11,
          scaleLabelWithZoom: false,
        },
      },
      { $: `recordTypes.kinds.map(k, { when: { type: k.value }, style: { color: ${kindGlyph('k.value')} } })` },
      // Where it starts: larger, named in the page's own text colour, and ringed.
      {
        when: { 'data.recordId': { $: `${START}.id` } },
        style: { size: 11, ring: 'accent-border', ringWidth: 3, labelColor: 'text' },
      },
    ],
    edgeStyle: [
      { style: { color: 'border-strong', arrow: 'none', curve: 'straight', width: 1, scaleWithZoom: false } },
    ],
    // A small map in a card: no corner controls, and no fit margin meant to clear them.
    controls: [],
    fitMargin: 36,
    behaviours: ['select', 'pan-zoom'],
    showStatus: false,
    onNodeClick: choose('event.recordId', 'event.recordType'),
    onTypesChange: { $setLocal: 'shown', value: { $: 'event.types' } },
  },
};

/** The panel's height, less the controls: at least a readable card where the panel is short. */
const canvas: SchemaNode = {
  type: 'Column',
  props: { flex: '1', minHeight: '360px', r: '400', border: '1px solid border', bg: 'surface', overflow: 'hidden' },
  children: [graph],
};

/** A dot in each kind's colour and its name, for the kinds on the graph. */
const key: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', wrap: true, px: '100' },
  children: [
    {
      type: '$each',
      props: { items: { $: 'local.shown' }, as: 'kind' },
      children: [
        {
          type: 'Row',
          props: { gap: 'tight', ay: 'center' },
          children: [
            { type: 'Row', props: { width: '8px', height: '8px', r: 'pill', bg: { $: kindGlyph('kind') } } },
            text(
              { $: "kind == 'CollectionBlock' ? 'Posts and replies' : (recordTypes.displays[kind].label ?? kind)" },
              { variant: 'footnote', color: 'text-faint' },
            ),
          ],
        },
      ],
    },
  ],
};

/** Nothing to start from yet. */
const unchosen: SchemaNode = {
  type: 'Column',
  props: {
    height: '200px',
    ax: 'center',
    ay: 'center',
    gap: 'related',
    p: '400',
    r: '400',
    border: '1px dashed border',
    textAlign: 'center',
  },
  children: [
    { type: 'we-icon', props: { name: 'graph', size: 'lg', color: 'text-faint' } },
    note('Choose a record in Content, or find one above, and what it connects to is drawn here.'),
  ],
};

const drawn: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', flex: '1', minHeight: '0' },
  $queries: {
    newest: {
      entity: { $: 'recordTypes.spaceDefined.map(s, s.name)' },
      order: { createdAt: 'desc' },
      limit: 1,
      when: { $: 'count(recordTypes.spaceDefined) > 0' },
    },
    // The same over every type a person can make here, for a space with none of its own records yet.
    newestAny: {
      entity: { $: 'recordTypes.creatable.map(k, k.value)' },
      order: { createdAt: 'desc' },
      limit: 1,
      when: { $: 'count(recordTypes.creatable) > 0' },
    },
    typeStyles: KIND_STYLES_QUERY,
  },
  children: [
    toolbar,
    finder,
    {
      type: '$if',
      props: {
        condition: { $: START },
        then: { type: 'Column', props: { gap: 'peers', flex: '1', minHeight: '0' }, children: [canvas, key] },
        else: unchosen,
      },
    },
    note('Starts from the record you choose and grows outward. Press a record to start from it.'),
  ],
};

export const spaceGraphSection: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', flex: '1', minHeight: '0' },
  $localState: {
    depth: { type: 'number', initial: 2 },
    size: { type: 'number', initial: 40 },
    finding: { type: 'boolean', initial: false },
    find: { type: 'string', initial: '' },
    shown: { type: 'array', initial: [] },
  },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: ON_SCREEN },
        then: drawn,
        else: note('Open this space to see how its records connect. The graph reads the space on screen.'),
      },
    },
  ],
};
