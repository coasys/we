import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  chooseTemplate,
  classicFlowEditor,
  LOCAL_FLOW,
  OTHER_APP_CLASS_NAMES,
  RECORD_TYPE_WORD,
  RECORD_TYPES_WORD,
  RECORDS_WORD,
  SPACE_TEMPLATE_CHOICES,
  workflowPane,
} from '@we/template-kit';

import { BUNDLES, CAN_EDIT_FLOWS, FLOW_DEFINITIONS } from './dna.ts';
import { BUNDLE_ALL, BUNDLE_AT, dnaPage } from './paths.ts';

/**
 * The space's flows, shapes and templates as one graph, in three bands, edited from the graph.
 *
 * The graph is the `social-dna` seed in the `bands` layout: a line says what the data says — a flow's
 * records, the field it writes, a shape's relations, what a template draws. The shapes band holds the
 * space's own shapes in full; one of WE's classes is there only where something links to it, as a locked
 * reference, and the rest stay in the sidebar's tree. Pressing a node opens its
 * editor beside the graph, and the card at the end of a band makes a new one. The editors are the ones
 * the settings and the Flows page use: the host's shape dialogs (`shell.openRecordTypeEditor`), and the
 * kit's flow editor, whose modals are mounted on the route.
 */

/*
  Which bundle's graph is drawn (`?bundle=`, see `BUNDLE_AT`): one bundle's shapes and flows, "This space"'s
  own (`space`), or every bundle's together (`all`). A bundle's membership is what the bundle says it
  brings (`shapes`, `flows`); what no bundle brings is the space's own. A shape or flow of the bundle that
  links to one outside it still draws that one, as a locked reference. Under `all` each card says its
  bundle, and a line between two bundles is drawn heavier (`data.across`).
*/
const ALL = `${BUNDLE_AT} == '${BUNDLE_ALL}'`;
const SPACE = `${BUNDLE_AT} == 'space'`;
/** `name` (an expression) is one of what the bundle on screen brings (`part`: `shapes` or `flows`). */
export const inBundle = (part: 'shapes' | 'flows', name: string) =>
  `(${ALL} || (${SPACE} ? !${BUNDLES}.exists(b, ${name} in b.${part}) : ${BUNDLES}.exists(b, b.id == ${BUNDLE_AT} && ${name} in b.${part})))`;
/** Which bundle `name` is from, said only where the graph shows more than one. */
export const bundleOf = (part: 'shapes' | 'flows', name: string) =>
  `(${ALL} ? (${BUNDLES}.exists(b, ${name} in b.${part}) ? first(${BUNDLES}.filter(b, ${name} in b.${part}).map(b, b.name)) : 'This space') : '')`;

/** The classes the bundle on screen brings, that the space can make, as the seed lists a shape. */
const BUNDLE_MODELS = `flat(${BUNDLES}.filter(b, ${ALL} || b.id == ${BUNDLE_AT}).map(b, b.shapes)).filter(n, n in recordTypes.creatable.map(k, k.value)).map(n, { id: n, name: n, label: recordTypes.displays[n].label ?? n, icon: recordTypes.displays[n].icon })`;

/** The seed's lists, each from the contract that holds it. */
export const SEED_OPTIONS = {
  modelNote: { $: RECORD_TYPE_WORD },
  flows: {
    // A task-state flow is the one kind whose moves write a field of its records: their status.
    $: `${FLOW_DEFINITIONS}.filter(f, ${inBundle('flows', 'f.name')}).map(f, { name: f.name, label: f.label, entities: f.entities, steps: f.steps, moves: f.moves, field: f.name == vocabulary.taskFlow ? 'status' : '', bundle: ${bundleOf('flows', 'f.name')} })`,
  },
  // The space's own shapes first, then another app's, then the bundle's: the order the band is drawn in.
  models: {
    $: [
      'distinct(recordTypes.spaceDefined.map(s, { id: s.name, name: s.name, label: recordTypes.displays[s.name].label ?? s.name, icon: s.icon, version: s.version }),',
      `${OTHER_APP_CLASS_NAMES}.map(n, { id: n, name: n, label: recordTypes.displays[n].label ?? n }),`,
      `${BUNDLE_MODELS})`,
      `.filter(m, ${inBundle('shapes', 'm.name')}).map(m, { id: m.id, name: m.name, label: m.label, icon: m.icon, version: m.version, bundle: ${bundleOf('shapes', 'm.name')} })`,
    ].join(' '),
  },
  // Templates are the space's own, not a bundle's.
  templates: { $: `(${ALL} || ${SPACE}) ? (${SPACE_TEMPLATE_CHOICES}) : []` },
  known: { $: 'recordTypes.creatable.map(k, { name: k.value, label: k.label, icon: k.icon })' },
  add: {
    // A new one is the space's own, so it is offered where the space's own is drawn.
    $: `(${ALL} || ${SPACE}) ? (${CAN_EDIT_FLOWS} ? { flows: 'New flow', models: 'New ' + ${RECORD_TYPE_WORD} } : { models: 'New ' + ${RECORD_TYPE_WORD} }) : {}`,
  },
};

/** `picked` is `<node type>|<name>`. */
const PICKED_KIND = "split(local.picked, '|')[0]";
const PICKED_ID = "split(local.picked, '|')[1]";

const pick = (value: string): SchemaProp => ({ $setLocal: 'picked', value: { $: value } });
const when = (condition: string, then: SchemaProp): SchemaProp => ({ $if: { condition: { $: condition }, then } });

const NODE_CLICK: SchemaProp[] = [
  when("event.type == 'dna-add' && event.data.name == 'models'", { $invoke: 'shell.openRecordTypeEditor' }),
  when("event.type == 'dna-add' && event.data.name == 'flows'", { $setLocal: 'newWorkflowOpen', value: true }),
  // The flow shown is the page's own (`LOCAL_FLOW`), and choosing one drops a draft, as its page does.
  when("event.type == 'dna-flow'", { $setLocal: 'workflowEdit', value: null }),
  when("event.type == 'dna-flow'", LOCAL_FLOW.set({ $: 'event.data.name' })),
  // A new flow's draft opens the panel by itself, and a new model has its own wizard.
  pick("event.type != 'dna-add' ? event.type + '|' + event.data.name : local.picked"),
];

/** The line each kind of edge is drawn with: its colour role, and whether it is dashed. */
const EDGES = [
  { type: 'applies', label: 'applies to', color: 'warning-text', dashed: false },
  { type: 'changes', label: 'changes', color: 'warning-text', dashed: true },
  { type: 'refers', label: 'refers to', color: 'success-text', dashed: false },
  { type: 'renders', label: 'renders', color: 'accent-text', dashed: false },
];

const legend: SchemaNode = {
  type: 'Row',
  props: {
    // Bottom right, clear of the graph's own column of controls in that corner.
    position: 'absolute',
    right: '64px',
    bottom: '300',
    zIndex: 1,
    gap: '400',
    py: '200',
    px: '300',
    wrap: true,
    r: 'surface',
    bg: 'surface',
    border: '1px solid border',
  },
  children: [
    ...EDGES.map((edge): SchemaNode => ({
      type: 'Row',
      props: { gap: '200', ay: 'center' },
      children: [
        {
          type: 'Row',
          props: { width: '28px', borderTop: `2px ${edge.dashed ? 'dashed' : 'solid'} ${edge.color}` },
        },
        { type: 'we-text', props: { variant: 'footnote', whiteSpace: 'nowrap' }, children: [edge.label] },
      ],
    })),
    {
      // Only where the graph shows more than one bundle.
      type: '$if',
      props: {
        condition: { $: ALL },
        then: {
          type: 'Row',
          props: { gap: '200', ay: 'center' },
          children: [
            { type: 'Row', props: { width: '28px', borderTop: '400 solid text-muted' } },
            { type: 'we-text', props: { variant: 'footnote', whiteSpace: 'nowrap' }, children: ['between bundles'] },
          ],
        },
      },
    },
  ],
};

const graph: SchemaNode = {
  type: 'GraphView',
  props: {
    seeds: { source: 'social-dna', options: SEED_OPTIONS },
    layout: {
      type: 'bands',
      options: {
        bands: [
          { id: 'flows', label: 'Flows' },
          { id: 'models', label: { $: RECORD_TYPES_WORD } },
          { id: 'templates', label: 'Templates' },
        ],
        anchor: 'models',
      },
    },
    nodeStyle: [
      {
        style: {
          shape: 'card',
          width: { from: 'data.width' },
          height: { from: 'data.height' },
          color: 'surface',
          borderWidth: 2,
          content: 'definition',
          contentMinZoom: 0.3,
        },
      },
      { when: { type: 'dna-flow' }, style: { borderColor: 'warning-text' } },
      { when: { type: 'dna-model' }, style: { borderColor: 'success-text' } },
      { when: { type: 'dna-template' }, style: { borderColor: 'accent-text' } },
      { when: { type: 'dna-add' }, style: { borderColor: 'border', dashed: true } },
      { when: { 'data.builtIn': true }, style: { borderColor: 'border' } },
    ],
    edgeStyle: [
      ...EDGES.map((edge) => ({
        when: { type: edge.type },
        style: {
          color: edge.color,
          // The one line labelled: which field of which model the flow writes.
          ...(edge.dashed ? { dashed: true, showLabel: true, labelPlate: true } : {}),
        },
      })),
      // A line from one bundle to another, last so it keeps its kind's colour and only gets heavier.
      { when: { 'data.across': true }, style: { width: 4 } },
    ],
    controls: ['zoom-in', 'zoom-out', 'fit'],
    // `pan-zoom` last: it claims a press on the background, which `select` needs to clear the selection.
    behaviours: ['select', 'pan-zoom'],
    onNodeClick: NODE_CLICK,
    // The cards are the page, so they are reached and pressed from the keyboard too.
    pressableCards: true,
    showStatus: true,
  },
};

const text = (content: string | { $: string }, props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children: [content],
});

const button = (label: string | { $: string }, icon: string, onClick: SchemaProp, variant = 'ghost'): SchemaNode => ({
  type: 'we-button',
  props: { size: 'sm', variant, onClick },
  children: [{ type: 'we-icon', props: { name: icon } }, text(label)],
});

/** The panel's first line: what is picked, and the way to close it. */
const header = (icon: string | { $: string }, title: { $: string }): SchemaNode => ({
  type: 'Row',
  props: { gap: '200', ay: 'center' },
  children: [
    { type: 'we-icon', props: { name: icon, color: 'text-muted' } },
    text(title, { variant: 'heading-sm', flex: '1', truncate: true }),
    {
      type: 'we-button',
      props: { variant: 'ghost', size: 'sm', square: true, label: 'Close', onClick: pick("''") },
      children: [{ type: 'we-icon', props: { name: 'x' } }],
    },
  ],
});

const actions = (children: SchemaNode[]): SchemaNode => ({
  type: 'Row',
  props: { gap: '200', wrap: true },
  children,
});

const hintsButton = (entity: string): SchemaNode =>
  button('AI hints', 'sparkle', { $invoke: 'shell.openRecordTypeHints', args: [{ $: entity }] });

const recordsButton = (name: string): SchemaNode =>
  button({ $: `'See ' + lower(${RECORDS_WORD})` }, 'list', dnaPage(`'model|' + ${name}`));

/** One of the space's own models: what it is, and every action on one. */
const SPACE_MODEL = `recordTypes.spaceDefined.filter(s, s.name == (${PICKED_ID}))`;
/** Its fields and relations, as the class declares them. A model that cannot be adopted declares none. */
const DECLARED = `find(recordTypes.declared, { name: ${PICKED_ID}, source: 'space' })`;
const FIELD_COUNT = `(count(keys(${DECLARED}.fields)) + count(keys(${DECLARED}.relations)))`;
const SHAPE_RELATION = `${DECLARED}.relations[field]`;
const SHAPE_TARGET = `(${SHAPE_RELATION}.target ? ${SHAPE_RELATION}.target : 'anything')`;

/** Every field of a model, however many its card lists. */
const fieldList: SchemaNode = {
  type: 'Column',
  props: { gap: '100' },
  children: [
    {
      type: '$each',
      props: { items: { $: `keys(${DECLARED}.fields)` }, as: 'field' },
      children: [text({ $: 'field' }, { variant: 'footnote' })],
    },
    {
      type: '$each',
      props: { items: { $: `keys(${DECLARED}.relations)` }, as: 'field' },
      children: [
        {
          type: 'Row',
          props: { ax: 'between', ay: 'center', gap: '200' },
          children: [
            text({ $: 'field' }, { variant: 'footnote' }),
            {
              type: 'we-badge',
              props: { size: 'xs' },
              children: [
                {
                  $: `${SHAPE_RELATION}.many ? \`[\${${SHAPE_TARGET}}]\` : \`→ \${${SHAPE_TARGET}}\``,
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const spaceModel: SchemaNode = {
  type: '$each',
  props: { items: { $: SPACE_MODEL }, as: 'shape' },
  children: [
    {
      type: 'Column',
      props: { gap: '300' },
      children: [
        header(
          { $: "shape.icon ? shape.icon : 'cube'" },
          { $: 'recordTypes.displays[shape.name].label ?? shape.name' },
        ),
        text(
          {
            $: `${DECLARED} ? \`\${${FIELD_COUNT}} \${plural(${FIELD_COUNT}, 'field', 'fields')} · v\${shape.version}\` : \`v\${shape.version}\``,
          },
          { variant: 'footnote', color: 'text-muted' },
        ),
        text({ $: 'shape.description' }),
        {
          type: '$each',
          props: { items: { $: 'shape.problems' }, as: 'problem' },
          children: [{ type: 'we-alert', props: { tone: 'warning' }, children: [{ $: 'problem' }] }],
        },
        fieldList,
        actions([
          button(
            { $: `'Edit ' + ${RECORD_TYPE_WORD}` },
            'pencil-simple',
            { $invoke: 'shell.openRecordTypeEditor', args: [{ $: 'shape.id' }] },
            'soft',
          ),
          hintsButton('shape.name'),
          recordsButton('shape.name'),
          // The host asks before it runs — see DestructivePrompt.schema.ts.
          button('Delete', 'trash', { $invoke: 'shell.deleteRecordType', args: [{ $: 'shape.id' }] }),
        ]),
      ],
    },
  ],
};

/** A model the space did not write: one of WE's, whose AI hints are still the space's, or another app's. */
const CORE_MODEL = `(${PICKED_ID}) in recordTypes.hintable`;
const otherModel: SchemaNode = {
  type: 'Column',
  props: { gap: '300' },
  children: [
    header('package', { $: PICKED_ID }),
    {
      type: '$if',
      props: {
        condition: { $: CORE_MODEL },
        then: {
          type: 'Column',
          props: { gap: '300' },
          children: [
            text(
              {
                $: '`Ships with ${appearance.brand.name}. Its structure is fixed; how AI interprets it here is yours to tune.`',
              },
              { color: 'text-muted' },
            ),
            actions([hintsButton(PICKED_ID), recordsButton(PICKED_ID)]),
          ],
        },
        else: {
          type: 'Column',
          props: { gap: '300' },
          children: [
            text(
              {
                $: `'Not one of this space’s ' + lower(${RECORD_TYPES_WORD}) + ', so its fields are not edited here.'`,
              },
              { color: 'text-muted' },
            ),
            actions([recordsButton(PICKED_ID)]),
          ],
        },
      },
    },
  ],
};

const templatePanel: SchemaNode = {
  type: '$each',
  props: { items: { $: `(${SPACE_TEMPLATE_CHOICES}).filter(t, t.id == (${PICKED_ID}))` }, as: 'template' },
  children: [
    {
      type: 'Column',
      props: { gap: '300' },
      children: [
        header({ $: "template.icon ? template.icon : 'layout'" }, { $: 'template.name' }),
        {
          type: '$if',
          props: {
            condition: { $: 'template.id == spaceSettings.currentSpace.defaultTemplateId' },
            then: text('The space’s default template.', { color: 'text-muted' }),
          },
        },
        actions([
          {
            type: 'we-button',
            props: {
              size: 'sm',
              variant: 'soft',
              disabled: { $: 'template.id == appearance.currentSwitcherId' },
              onClick: chooseTemplate('template.id'),
            },
            children: [{ $: "template.id == appearance.currentSwitcherId ? 'In use' : 'Use this template'" }],
          },
        ]),
      ],
    },
  ],
};

/** `then` where the picked node is of this type, else `otherwise`. */
const forKind = (type: string, then: SchemaNode, otherwise?: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: `${PICKED_KIND} == '${type}'` }, then, ...(otherwise ? { else: otherwise } : {}) },
});

/** The editor beside the graph: the draft being written, else the editor of the node picked. */
const panel: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'local.workflowEdit || local.picked' },
    then: {
      type: 'Column',
      props: {
        width: 'min(480px, 50%)',
        flexShrink: '0',
        minHeight: '0',
        overflow: 'auto',
        p: '400',
        gap: '300',
        bg: 'surface',
        borderLeft: '1px solid border',
      },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: `local.workflowEdit || ${PICKED_KIND} == 'dna-flow'` },
            then: {
              type: 'Column',
              props: { gap: '300', width: '100%' },
              children: [
                {
                  type: '$if',
                  props: {
                    condition: { $: '!local.workflowEdit' },
                    then: {
                      type: 'Row',
                      props: { ax: 'end' },
                      children: [button('Close', 'x', pick("''"))],
                    },
                  },
                },
                // Coasys keeps the flow editor as it first drew it, while the kit's moves on.
                workflowPane({ ...LOCAL_FLOW, editor: classicFlowEditor }),
              ],
            },
            else: forKind(
              'dna-model',
              {
                type: '$if',
                props: { condition: { $: `count(${SPACE_MODEL})` }, then: spaceModel, else: otherModel },
              },
              forKind('dna-template', templatePanel),
            ),
          },
        },
      ],
    },
  },
};

export const dnaGraph: SchemaNode = {
  type: 'Row',
  props: { flex: '1', minHeight: '0', width: '100%' },
  children: [
    {
      type: 'Column',
      // Clipped, so that the legend stays inside a page squeezed narrower than it is.
      props: { flex: '1', minWidth: '0', minHeight: '0', position: 'relative', overflow: 'hidden' },
      children: [
        {
          // The graph frames what it first draws, so it waits for the lists it is drawn from.
          type: '$if',
          props: {
            condition: { $: 'answered(recordTypes.declaredStatus) && answered(workflows.listStatus)' },
            then: graph,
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
    panel,
  ],
};
