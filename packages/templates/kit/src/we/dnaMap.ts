/**
 * A space's Social DNA as one map: its flows, its shapes and the templates that draw them, side by
 * side, with a line for each thing the data says joins them — a flow moving a shape's records, a
 * shape linking to another, a template drawing one.
 *
 * The graph is the `social-dna` seed in the `bands` layout, as columns: Flows | Shapes | Templates,
 * read across. It fills whatever it is given and draws for the room it has:
 *
 * - **compact** (a docked panel): each card is a round icon with its name under it, and what is
 *   pressed opens in a pane under the map;
 * - otherwise (the panel expanded, a page): the cards themselves, and the pane beside the map.
 *
 * Which app's shapes and flows it draws is `bundle`: one of the apps the space was set up for,
 * the space's own (`space`: what no app brings), or every one (`all`). A shape or flow that links to
 * one outside the app on screen still draws that one, as a locked reference.
 *
 * Every list it reads is a WE contract — the space's record types, its flows, its installed apps, its
 * templates — so any app's panel or page can place it.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { RECORD_TYPE_WORD, RECORD_TYPES_WORD, RECORDS_WORD } from './brand.ts';
import { chooseTemplate, SPACE_TEMPLATE_CHOICES } from './designChoices.ts';
import { OTHER_APP_CLASS_NAMES } from './vocabularyMap.ts';

/** The map's button for a new record type, in the app's words ("New shape type" in Coasys). */
const NEW_TYPE = `'New ' + ${RECORD_TYPE_WORD}`;

/** The bundles the space was set up for, by id (`Space.bundles`); empty in a space from before they were kept. */
const SET_UP_FOR = '(spaceSettings.currentSpace.bundles ?? [])';
/**
 * The apps the space was set up for, of those installed here, and the flows a space runs. A space from
 * before that was kept is told by what it holds: an app any of whose record types or flows it has.
 */
const BUNDLES = `weApp.bundles.installed.filter(b, count(${SET_UP_FOR}) > 0 ? b.id in ${SET_UP_FOR} : (b.shapes.exists(s, s in recordTypes.creatable.map(k, k.value)) || b.flows.exists(f, !!find(workflows.list, { name: f }))))`;
const FLOW_DEFINITIONS = 'workflows.list.filter(f, !f.archived)';
const CAN_EDIT_FLOWS = 'workflows.workflowsAvailable && spaceSettings.canAdministerCurrentSpace';

export interface DnaMapOptions {
  /** An expression: the app to draw (a bundle id), `'space'` for the space's own, or `'all'`. */
  bundle: string;
  /** An expression: true where the map is drawn small, as marks, with its pane under it. */
  compact: string;
  /** The local that holds what is pressed, `<node type>|<name>`. The caller declares it, as a string. */
  picked: string;
  /** What pressing a flow does: `name` is an expression for the flow's name. */
  openFlow: (name: string) => SchemaProp;
  /** What "Its records" does for a shape; absent, the pane offers no such button. */
  openRecords?: (name: string) => SchemaProp;
  /** What the "New flow" card does. Absent, the map offers no new flow. */
  newFlow?: SchemaProp;
}

/** The list of names an app brings of a kind (`shapes` or `flows`). */
const appBrings = (part: 'shapes' | 'flows', bundle: string, name: string) =>
  `(${bundle} == 'all' || (${bundle} == 'space' ? !${BUNDLES}.exists(b, ${name} in b.${part}) : ${BUNDLES}.exists(b, b.id == ${bundle} && ${name} in b.${part})))`;

/** Which app `name` comes from, said only where the map shows more than one. */
const appOf = (part: 'shapes' | 'flows', bundle: string, name: string) =>
  `(${bundle} == 'all' ? (${BUNDLES}.exists(b, ${name} in b.${part}) ? first(${BUNDLES}.filter(b, ${name} in b.${part}).map(b, b.name)) : 'This space') : '')`;

/** The seed's lists, each from the contract that holds it. */
export function dnaSeedOptions(bundle: string): Record<string, SchemaProp> {
  const appModels = `flat(${BUNDLES}.filter(b, ${bundle} == 'all' || b.id == ${bundle}).map(b, b.shapes)).filter(n, n in recordTypes.creatable.map(k, k.value)).map(n, { id: n, name: n, label: recordTypes.displays[n].label ?? n, icon: recordTypes.displays[n].icon })`;
  const own = `(${bundle} == 'all' || ${bundle} == 'space')`;
  return {
    modelNote: { $: RECORD_TYPE_WORD },
    flows: {
      // A task-state flow is the one kind whose moves write a field of its records: their status.
      $: `${FLOW_DEFINITIONS}.filter(f, ${appBrings('flows', bundle, 'f.name')}).map(f, { name: f.name, label: f.label, entities: f.entities, steps: f.steps, moves: f.moves, field: f.name == vocabulary.taskFlow ? 'status' : '', bundle: ${appOf('flows', bundle, 'f.name')} })`,
    },
    // The space's own shapes first, then another app's, then an installed app's.
    models: {
      $: [
        'distinct(recordTypes.spaceDefined.map(s, { id: s.name, name: s.name, label: recordTypes.displays[s.name].label ?? s.name, icon: s.icon, version: s.version }),',
        `${OTHER_APP_CLASS_NAMES}.map(n, { id: n, name: n, label: recordTypes.displays[n].label ?? n }),`,
        `${appModels})`,
        `.filter(m, ${appBrings('shapes', bundle, 'm.name')}).map(m, { id: m.id, name: m.name, label: m.label, icon: m.icon, version: m.version, bundle: ${appOf('shapes', bundle, 'm.name')} })`,
      ].join(' '),
    },
    // Templates are the space's own, not an app's.
    templates: { $: `${own} ? (${SPACE_TEMPLATE_CHOICES}) : []` },
    known: { $: 'recordTypes.creatable.map(k, { name: k.value, label: k.label, icon: k.icon })' },
    // A new one is the space's own, so it is offered where the space's own is drawn.
    add: {
      $: `${own} ? (${CAN_EDIT_FLOWS} ? { flows: 'New flow', models: ${NEW_TYPE} } : { models: ${NEW_TYPE} }) : {}`,
    },
  };
}

/**
 * The line each kind of edge is drawn with, and what it says. A flow's lines are its own colour and
 * heavier, since they are what moves; the rest are the border's ink, told apart by their pattern:
 * a shape's link dashed, a template's drawing dotted.
 */
const EDGES = [
  { type: 'applies', label: 'moves it', color: 'warning-text', pattern: 'solid', width: 2, opacity: 0.85 },
  { type: 'changes', label: 'changes', color: 'warning-text', pattern: 'dashed', width: 2, opacity: 0.85 },
  { type: 'refers', label: 'links to', color: 'border-strong', pattern: 'dashed', width: 1.4, opacity: 1 },
  { type: 'renders', label: 'draws it', color: 'border-strong', pattern: 'dotted', width: 1.4, opacity: 1 },
] as const;

const COLUMNS = [
  { id: 'flows', label: 'Flows' },
  // A record type's column, under the app's word for them ("Shape types" in Coasys).
  { id: 'models', label: { $: RECORD_TYPES_WORD } },
  { id: 'templates', label: 'Templates' },
];

/**
 * Each card in the border's quiet ring, its glyph in its kind's colour: a flow the colour of its
 * lines, a shape the accent's, a template the cyan. One built in, which nothing here made, is faint.
 */
const KIND_GLYPHS = [
  { style: { borderColor: 'border', borderWidth: 1 } },
  { when: { type: 'dna-flow' }, style: { iconColor: 'warning-text' } },
  { when: { type: 'dna-model' }, style: { iconColor: 'accent-text' } },
  { when: { type: 'dna-template' }, style: { iconColor: 'cyan' } },
  { when: { 'data.builtIn': true }, style: { iconColor: 'text-faint' } },
];

/** "New flow", "New shape": a dashed pill with a plus, under its column, as quiet as the map behind it. */
const ADD_PILL = {
  when: { type: 'dna-add' },
  style: {
    shape: 'chip',
    size: 14,
    lead: 'icon',
    icon: 'plus',
    borderStyle: 'dashed',
    labelSize: 11.5,
    labelColor: 'text-faint',
    labelWeight: 400,
    // A pill as wide as its words, whatever the cards beside it are.
    radius: 14,
    width: 0,
  },
};

const EDGE_STYLE = [
  { style: { curve: 'bezier', arrow: 'none', scaleWithZoom: false } },
  ...EDGES.map((edge) => ({
    when: { type: edge.type },
    style: {
      color: edge.color,
      width: edge.width,
      opacity: edge.opacity,
      ...(edge.pattern === 'dashed' ? { dashed: true } : edge.pattern === 'dotted' ? { dotted: true } : {}),
    },
  })),
  // A line from one app to another, last so it keeps its kind's colour and only gets heavier.
  { when: { 'data.across': true }, style: { width: 3 } },
];

function onPress(opts: DnaMapOptions): SchemaProp[] {
  const when = (condition: string, then: SchemaProp): SchemaProp => ({
    $if: { condition: { $: condition }, then },
  });
  return [
    when("event.type == 'dna-add' && event.data.name == 'models'", { $invoke: 'shell.openRecordTypeEditor' }),
    ...(opts.newFlow ? [when("event.type == 'dna-add' && event.data.name == 'flows'", opts.newFlow)] : []),
    when("event.type == 'dna-flow'", opts.openFlow('event.data.name')),
    {
      $setLocal: opts.picked,
      value: {
        $: `event.type == 'dna-model' || event.type == 'dna-template' ? event.type + '|' + event.data.name : ''`,
      },
    },
  ];
}

const graphProps = (opts: DnaMapOptions): Record<string, SchemaProp> => ({
  seeds: { source: 'social-dna', options: dnaSeedOptions(opts.bundle) },
  edgeStyle: EDGE_STYLE,
  controls: ['zoom-out', 'zoom-in', 'fit'],
  controlsBar: true,
  // The map's own ground: the sunken well behind it, under a grid of the border's dots.
  bg: 'transparent',
  backdrop: { pattern: 'dots', gap: 18, size: 1, color: 'color-mix(in srgb, var(--we-role-border) 70%, transparent)' },
  // `pan-zoom` last: it claims a press on the background, which `select` needs to clear the selection.
  behaviours: ['select', 'pan-zoom'],
  onNodeClick: onPress(opts),
  pressableCards: true,
  // The card picked and what it joins stay; the rest step back.
  emphasis: { on: 'select', depth: 1 },
  showStatus: true,
  flex: '1',
  minHeight: '0',
});

/**
 * With room: each card a glyph, its name and a line under it, at the same corners as the map's well,
 * in the same captioned columns as the docked map, wider apart.
 */
const cardsGraph = (opts: DnaMapOptions): SchemaNode => ({
  type: 'GraphView',
  props: {
    ...graphProps(opts),
    fitMargin: 12,
    layout: {
      type: 'bands',
      options: {
        bands: COLUMNS,
        anchor: 'models',
        direction: 'columns',
        // A card's least box: one whose words run longer is laid out at the width it is drawn.
        nodeSize: { width: 152, height: 48 },
        gap: 25,
        // Room between the columns for the lines across them and, past the shapes, for the links
        // between shapes, each in a lane of its own.
        bandGap: 120,
        captions: 'heads',
        follow: true,
        minZoom: 0.7,
      },
    },
    nodeStyle: [
      {
        style: {
          shape: 'chip',
          fill: 'surface',
          // Half its height: a 48px card.
          size: 24,
          width: 152,
          radius: 13,
          lead: 'icon',
          icon: { from: 'data.icon' },
          detail: { from: 'data.note' },
          labelSize: 13,
          labelWeight: 600,
        },
      },
      { when: { type: 'dna-flow' }, style: { icon: 'flow-arrow' } },
      { when: { type: 'dna-template' }, style: { icon: 'squares-four' } },
      ...KIND_GLYPHS,
      ADD_PILL,
    ],
  },
});

/** Each card a round icon with its name under it: the map in a docked panel. */
const marksGraph = (opts: DnaMapOptions): SchemaNode => ({
  type: 'GraphView',
  props: {
    ...graphProps(opts),
    // Framed close, so a docked panel's map is drawn at its own size rather than shrunk to clear a margin.
    fitMargin: 12,
    layout: {
      type: 'bands',
      options: {
        bands: COLUMNS,
        anchor: 'models',
        direction: 'columns',
        // A 34px round glyph and its name under it, 77px from the next down a column, the columns'
        // middles 135px apart, each named over it with no box: drawn at its own size in a docked panel.
        nodeSize: { width: 84, height: 52 },
        gap: 25,
        bandGap: 51,
        captions: 'heads',
        follow: true,
        minZoom: 0.5,
      },
    },
    nodeStyle: [
      {
        style: {
          shape: 'circle',
          // A radius: a 34px mark.
          size: 17,
          color: 'surface',
          icon: { from: 'data.icon' },
          labelSize: 11.5,
          labelColor: 'text-muted',
          // A name read at the size it is written, however far the map is zoomed out to fit.
          scaleLabelWithZoom: false,
        },
      },
      { when: { type: 'dna-flow' }, style: { icon: 'flow-arrow' } },
      { when: { type: 'dna-template' }, style: { icon: 'squares-four' } },
      ...KIND_GLYPHS,
      ADD_PILL,
    ],
  },
});

/** What each kind of line means, in the map's lower corner, in the ink every line shares at rest. */
const legend: SchemaNode = {
  type: 'Row',
  props: {
    position: 'absolute',
    left: '350',
    bottom: '300',
    height: '500',
    gap: '350',
    ay: 'center',
    pointerEvents: 'none',
  },
  children: EDGES.filter((edge) => edge.type !== 'changes').map((edge): SchemaNode => ({
    type: 'Row',
    props: { gap: '150', ay: 'center' },
    children: [
      {
        type: 'Row',
        props: { width: 'var(--we-size-450)', flexShrink: '0', borderTop: `200 ${edge.pattern} border-strong` },
      },
      {
        type: 'we-text',
        props: { fontSize: '50', color: 'text-faint', whiteSpace: 'nowrap' },
        children: [edge.label],
      },
    ],
  })),
};

// ─── The pane: what is pressed ─────────────────────────────────────────────────

/** Words, or an expression for them. */
type Words = string | { $: string };

const text = (content: Words, props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children: [content],
});

const button = (label: string | { $: string }, icon: string, onClick: SchemaProp, color = 'text'): SchemaNode => ({
  type: 'we-button',
  props: { size: 'sm', variant: 'ghost', onClick, gap: '150', flex: '1', color },
  children: [{ type: 'we-icon', props: { name: icon, size: 'xs' } }, label],
});

/** A small heading in the pane: FIELDS, CONNECTED, in the theme's overline. */
const caption = (label: string): SchemaNode => text(label, { variant: 'overline' });

function pane(opts: DnaMapOptions): SchemaNode {
  const kind = `split(local.${opts.picked}, '|')[0]`;
  const name = `split(local.${opts.picked}, '|')[1]`;
  const fields = `recordTypes.displays[${name}].fields`;
  const close: SchemaNode = {
    type: 'we-button',
    props: {
      variant: 'ghost',
      size: 'sm',
      square: true,
      label: 'Close',
      onClick: { $setLocal: opts.picked, value: '' },
    },
    children: [{ type: 'we-icon', props: { name: 'x' } }],
  };
  const head = (icon: SchemaProp, title: Words): SchemaNode => ({
    type: 'Row',
    props: { gap: 'related', ay: 'center', width: '100%' },
    children: [
      { type: 'we-icon', props: { name: icon, size: '500', color: 'accent-text' } },
      text(title, { fontSize: '250', fontWeight: 'semibold', flex: '1', truncate: true }),
      close,
    ],
  });
  /** A line of the pane's CONNECTED list: what joins this shape to another thing. */
  const connected = (icon: string, verb: string, items: string): SchemaNode => ({
    type: '$if',
    props: {
      condition: { $: `count(${items}) > 0` },
      then: {
        type: 'Row',
        props: { gap: 'related', ay: 'center', wrap: true },
        children: [
          { type: 'we-icon', props: { name: icon, size: '400', color: 'text-muted' } },
          text(verb, { fontSize: '150', color: 'text-muted' }),
          text({ $: `join(${items}, ', ')` }, { fontSize: '150', fontWeight: 'semibold' }),
        ],
      },
    },
  });
  const shape: SchemaNode = {
    type: 'Column',
    // The pane's height, so its buttons sit at the foot.
    props: { gap: 'peers', width: '100%', flex: '1' },
    children: [
      head(
        { $: `recordTypes.displays[${name}].icon ?? 'cube'` },
        { $: `recordTypes.displays[${name}].label ?? ${name}` },
      ),
      // Where it comes from, under its name.
      text(
        {
          $: `${BUNDLES}.exists(b, ${name} in b.shapes) ? first(${BUNDLES}.filter(b, ${name} in b.shapes).map(b, b.name)) : 'This space'`,
        },
        { fontSize: '100', color: 'text-faint', mt: 'calc(-1 * var(--we-space-150))' },
      ),
      {
        type: '$if',
        props: {
          condition: { $: `count(${fields}) > 0` },
          then: {
            type: 'Column',
            props: { gap: 'related', width: '100%' },
            children: [
              caption('Fields'),
              {
                // One line a field, ruled off from the next.
                type: 'Column',
                props: { width: '100%', dividers: true },
                children: [
                  {
                    type: '$each',
                    props: { items: { $: fields }, as: 'field' },
                    children: [
                      {
                        type: 'Row',
                        props: { ax: 'between', gap: 'related', width: '100%', py: '150' },
                        children: [
                          text({ $: 'field.label' }, { fontSize: '150', truncate: true }),
                          text(
                            { $: "field.kind == 'relation' && field.target ? field.target : field.kind" },
                            { fontSize: '150', color: 'text-faint', flexShrink: '0', textTransform: 'capitalize' },
                          ),
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          else: text(
            {
              $: `(${name}) in ${OTHER_APP_CLASS_NAMES} ? 'Another app’s ' + ${RECORD_TYPE_WORD} + ': its fields are that app’s to change.' : 'One of WE’s ' + lower(${RECORD_TYPES_WORD}) + ': its structure is fixed.'`,
            },
            { fontSize: '100', color: 'text-muted' },
          ),
        },
      },
      {
        type: 'Column',
        props: { gap: 'related', width: '100%' },
        children: [
          caption('Connected'),
          connected(
            'flow-arrow',
            'Moved by',
            `${FLOW_DEFINITIONS}.filter(f, (${name}) in f.entities).map(f, f.label ?? f.name)`,
          ),
          connected(
            'arrow-right',
            'Links to',
            `${fields}.filter(f, f.kind == 'relation' && f.target).map(f, recordTypes.displays[f.target].label ?? f.target)`,
          ),
        ],
      },
      {
        // At the foot of the pane, sharing its width.
        type: 'Row',
        props: { gap: 'related', mt: 'auto', width: '100%' },
        children: [
          {
            type: '$if',
            props: {
              condition: {
                $: `count(recordTypes.spaceDefined.filter(s, s.name == ${name})) > 0 && spaceSettings.canAdministerCurrentSpace`,
              },
              then: button(
                { $: `'Edit ' + ${RECORD_TYPE_WORD}` },
                'pencil-simple',
                {
                  $invoke: 'shell.openRecordTypeEditor',
                  args: [{ $: `first(recordTypes.spaceDefined.filter(s, s.name == ${name})).id` }],
                },
                'text',
              ),
            },
          },
          ...(opts.openRecords
            ? [button({ $: `'Its ' + lower(${RECORDS_WORD})` }, 'rows', opts.openRecords(name), 'text-muted')]
            : []),
        ],
      },
    ],
  };
  const template: SchemaNode = {
    type: '$each',
    props: { items: { $: `(${SPACE_TEMPLATE_CHOICES}).filter(t, t.id == ${name})` }, as: 'template' },
    children: [
      {
        type: 'Column',
        props: { gap: 'peers', width: '100%' },
        children: [
          head({ $: "template.icon ? template.icon : 'layout'" }, { $: 'template.name' }),
          {
            type: 'we-button',
            props: {
              size: 'sm',
              variant: 'soft',
              alignSelf: 'start',
              disabled: { $: 'template.id == appearance.currentSwitcherId' },
              onClick: chooseTemplate('template.id'),
            },
            children: [{ $: "template.id == appearance.currentSwitcherId ? 'In use' : 'Use this template'" }],
          },
        ],
      },
    ],
  };
  return {
    type: '$if',
    props: {
      condition: { $: `local.${opts.picked}` },
      then: {
        type: 'Column',
        props: {
          gap: 'peers',
          py: '400',
          px: '450',
          bg: 'surface',
          border: '1px solid border',
          r: 'surface',
          overflowY: 'auto',
          minHeight: '0',
          // Beside the map with room, under it in a docked panel.
          width: { $: `${opts.compact} ? '100%' : 'min(300px, 40%)'` },
          maxHeight: { $: `${opts.compact} ? '45%' : 'none'` },
          flexShrink: '0',
        },
        children: [
          {
            type: '$if',
            props: { condition: { $: `${kind} == 'dna-template'` }, then: template, else: shape },
          },
        ],
      },
    },
  };
}

/** The map, its legend and its pane, filling what it is given. */
export function dnaMap(opts: DnaMapOptions): SchemaNode {
  const stage = stageOf(opts);
  return {
    type: 'Column',
    props: { flex: '1', minHeight: '0', width: '100%', gap: 'peers' },
    children: [
      {
        // Beside the map with room, under it in a docked panel.
        type: '$if',
        props: {
          condition: { $: opts.compact },
          then: { type: 'Column', props: STAGE, children: stage },
          else: { type: 'Row', props: STAGE, children: stage },
        },
      },
    ],
  };
}

const STAGE = { flex: '1', minHeight: '0', width: '100%', gap: 'peers' } as const;

function stageOf(opts: DnaMapOptions): SchemaNode[] {
  return [
    {
      type: 'Column',
      props: {
        flex: '1',
        minWidth: '0',
        minHeight: '0',
        position: 'relative',
        // A well a step into the panel, its corners a little tighter than the panel's own.
        r: 'calc(var(--we-theme-surface-radius, var(--we-radius-400)) * 0.6)',
        bg: 'surface-sunken',
        border: '1px solid border',
        overflow: 'hidden',
      },
      children: [
        {
          // The graph frames what it first draws, so it waits for the lists it is drawn from.
          type: '$if',
          props: {
            condition: { $: 'answered(recordTypes.declaredStatus) && answered(workflows.listStatus)' },
            then: {
              type: '$if',
              props: { condition: { $: opts.compact }, then: marksGraph(opts), else: cardsGraph(opts) },
            },
            else: {
              type: 'Column',
              props: { flex: '1', ax: 'center', ay: 'center' },
              children: [{ type: 'we-animated-icon', props: { name: 'spinner', size: 'lg' } }],
            },
          },
        },
        legend,
      ],
    },
    pane(opts),
  ];
}

/**
 * The app filter over Social DNA: All, each installed app, and This space. `bundle` is the local it
 * sets, a string the caller declares with `'all'` as its start; `picked`, the map's picked card, if
 * there is a map, which a change of app clears.
 */
export function dnaAppFilter(bundle: string, picked?: string): SchemaNode {
  const chip = (label: Words, value: SchemaProp, selected: string, icon?: SchemaProp): SchemaNode => ({
    type: 'we-button',
    props: {
      size: 'sm',
      // A filter chip: on while its app is the one shown, in the theme's look for a toggle that is on.
      variant: 'outline',
      pressed: { $: selected },
      r: 'pill',
      gap: '150',
      // A card picked under another app may not be drawn under this one, so its pane closes.
      onClick: [{ $setLocal: bundle, value }, ...(picked ? [{ $setLocal: picked, value: '' }] : [])],
    },
    children: [...(icon ? [{ type: 'we-icon', props: { name: icon, size: 'xs' } } as SchemaNode] : []), label],
  });
  return {
    type: 'Row',
    props: { gap: '150', wrap: true },
    children: [
      chip('All', 'all', `local.${bundle} == 'all'`),
      {
        type: '$each',
        props: { items: { $: BUNDLES }, as: 'app' },
        children: [
          chip({ $: 'app.name' }, { $: 'app.id' }, `local.${bundle} == app.id`, { $: "app.icon ?? 'package'" }),
        ],
      },
      chip('This space', 'space', `local.${bundle} == 'space'`),
    ],
  };
}

/** `name` (an expression) is one of what the app on screen brings, by kind. For a list beside the map. */
export const inApp = appBrings;
/** Which app `name` is from, for a list beside the map, where it shows more than one. */
export const fromApp = appOf;
