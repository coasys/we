/**
 * A flow, opened in the space panel: its states and the moves between them as a diagram — down the
 * panel while it is docked, across once it is widened (the panel's own Expand) — or as a list, and
 * under it, the state picked in the diagram: what it counts as, what it asks before anything moves
 * on, and its ways on.
 *
 * Drawn from the flow's shape (`workflows.list`'s `path` and `side`, read by `flowShape` in the host):
 * the main path, the other ways on from each step, and the states every step can reach, which are
 * said once under the diagram rather than drawn as a line from every step. A state takes the colour
 * of the space state of its name, as in the Flows card (`flowParts.ts`).
 *
 * Editing is the kit's: the header's Edit opens the same editor the Flows card has always had, and
 * the records going through the flow are listed under it as before (`workflowInUse`).
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { LOCAL_FLOW, WORKFLOW_LANES, workflowActions, workflowInUse } from '@we/template-kit';

import { statePill, stepTone, stoppedOf } from './flowParts.ts';
import { words } from './panelParts.ts';

/*
  Read through three names bound once, so no expression spells the flow out again: `fl`, the flow as
  the list holds it (its path, forks and side states); `fs`, its main path's names and the states only
  a fork reaches; `fx`, every state it names with its label and tone. Spelled out in place, the
  diagram's nodes ran past what one expression may hold.
*/
/** The flow opened, as the list holds it. */
const FLOW = 'workflows.list.find(w, w.name == local.flow)';
/** Its definition once read: what each step asks, in words. */
const DETAIL = 'workflows.details[local.flow]';
/** The main path's names, and the states only a fork reaches, each once. */
const SHAPE =
  '{ id: fl.name, names: fl.path.map(p, p.name), off: distinct(flat(fl.path.map(p, p.forks.map(k, k.name)))).filter(n, indexOf(fl.path.map(p, p.name), n) < 0) }';

/** A main-path state's tone where no space state has its name, as the Flows card has it. */
const fallback = (n: string) =>
  `indexOf(fs.names, ${n}) < 0 ? '' : (fl.path[indexOf(fs.names, ${n})].final ? 'success' : (indexOf(fs.names, ${n}) > 0 ? 'accent' : ''))`;
/** A state's label, by name, from wherever the flow names it. */
const labelOf = (n: string) =>
  `(first(concat(fl.path, flat(fl.path.map(p, p.forks)), fl.side).filter(x, x.name == ${n})).label ?? ${n})`;
/** Every state the flow names: its label, its tone, and whether it stops work. */
const STATES = `{ id: fl.name, states: concat(fs.names, fs.off, fl.side.map(x, x.name)).map(n, { name: n, label: ${labelOf('n')}, tone: ${stepTone('n', fallback('n'))}, stopped: ${stoppedOf('n')} }) }`;

/** One of them, by name. */
const st = (n: string) => `fx.states.find(t, t.name == ${n})`;

/** The state picked in the diagram: else the first with other ways on, else the first. */
const PICKED = `(local.flowState ? local.flowState : (first(fl.path.filter(p, count(p.forks) > 0)).name ?? first(fl.path).name))`;
const PICKED_STEP = `fl.path.find(p, p.name == ${PICKED})`;

/** The panel has room to run the diagram across: dragged wide or widened. */
const WIDE = 'surface.width >= 760';

/** What a state counts as, in words: its colour, said. */
const countsAs = (n: string) =>
  `${st(n)}.stopped ? 'stopped' : (${st(n)}.tone == 'success' ? 'done' : (${st(n)}.tone == 'orange' ? 'waiting' : (${st(n)}.tone == 'accent' ? 'under way' : 'not started')))`;

/** A diagram node for each state but the side ones: a chip in its tone, hollow and dashed where it stops work. */
const NODES = `concat([{ id: 'start', kind: 'start', label: '' }], fx.states.filter(t, indexOf(fs.names, t.name) >= 0 || indexOf(fs.off, t.name) >= 0).map(t, { id: 'state:' + t.name, kind: 'state', label: t.label, data: { name: t.name, color: t.tone ? t.tone : 'text-muted', stopped: t.stopped } }))`;

/** A line from the start dot, one along the main path, and one for every other way on. */
const EDGES = `concat(count(fl.path) ? [{ id: 'start>', source: 'start', target: 'state:' + fs.names[0], type: 'start' }] : [], slice(fl.path, 1).map(p, { id: 'main:' + p.name, source: 'state:' + fs.names[indexOf(fs.names, p.name) - 1], target: 'state:' + p.name, label: p.move ?? '', type: 'move' }), flat(fl.path.map(p, p.forks.map(k, { id: p.name + '>' + k.name, source: 'state:' + p.name, target: 'state:' + k.name, label: k.move ?? '', type: indexOf(fs.names, k.name) >= 0 && indexOf(fs.names, k.name) < indexOf(fs.names, p.name) ? 'back' : 'move' }))))`;

const pick = (value: SchemaProp): SchemaProp => ({ $setLocal: 'flowState', value });

/** A state as a pill, by an expression over a `{ name, label }`. */
const wayPill = (way: string): SchemaNode =>
  statePill(`${way}.label`, `${st(`${way}.name`)}.tone`, `${st(`${way}.name`)}.stopped`);

/** "From any step": the side states, once, under the diagram or the list. */
const fromAnyStep = (editable: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `count(fl.side) > 0 || (${editable})` },
    then: {
      type: 'Row',
      props: {
        gap: 'related',
        ay: 'center',
        wrap: true,
        p: '200',
        r: 'surface',
        bg: 'surface',
        border: '1px solid border',
        width: '100%',
        minWidth: '0',
      },
      children: [
        words(['From any step'], { fontSize: '100', color: 'text-faint' }),
        { type: '$each', props: { items: { $: `fl.side` }, as: 'side' }, children: [wayPill('side')] },
        {
          type: '$if',
          props: {
            condition: { $: `count(fl.side) > 0` },
            then: words(['and back to where it was'], { fontSize: '100', color: 'text-faint', flex: '1' }),
            else: { type: 'Row', props: { flex: '1' } },
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: editable },
            then: {
              type: 'we-button',
              props: {
                variant: 'outline',
                size: 'sm',
                gap: '150',
                label: 'Add a state every step can reach',
                // The ways on are written in the flow's editor.
                onClick: {
                  $setLocal: 'workflowEdit',
                  value: { $: `workflowDraftOpen({ definition: ${DETAIL}.definition })` },
                },
              },
              children: [{ type: 'we-icon', props: { name: 'plus', size: 'xs' } }, 'Add'],
            },
          },
        },
      ],
    },
  },
});

/** The diagram: one chip per state, a line per move, the moves named. */
const diagram: SchemaNode = {
  type: 'Column',
  props: { width: '100%', height: { $: `${WIDE} ? '260px' : '480px'` }, minWidth: '0', overflow: 'hidden' },
  children: [
    {
      type: 'GraphView',
      props: {
        seeds: { literal: true, nodes: { $: NODES }, edges: { $: EDGES } },
        layout: {
          type: 'tree',
          options: {
            direction: { $: `${WIDE} ? 'right' : 'down'` },
            levelGap: { $: `${WIDE} ? 130 : 80` },
            siblingGap: { $: `${WIDE} ? 70 : 150` },
            ports: 'spread',
          },
        },
        nodeStyle: [
          {
            style: {
              shape: 'chip',
              lead: 'dot',
              color: { from: 'data.color' },
              size: 13,
              labelSize: 13,
              labelWeight: 500,
            },
          },
          { when: { 'data.stopped': true }, style: { borderStyle: 'dashed', fill: 'surface' } },
          { when: { kind: 'start' }, style: { shape: 'circle', size: 4, color: 'text-muted' } },
        ],
        edgeStyle: [
          { style: { color: 'text-faint', curve: 'smooth', showLabel: true, labelColor: 'text-muted' } },
          /*
            A way back up the path leaves and meets the side, round the line it would otherwise run
            back along: the left docked, the top widened.
          */
          {
            when: { type: 'back' },
            style: { sourceAnchor: { $: `${WIDE} ? 'n' : 'w'` }, targetAnchor: { $: `${WIDE} ? 'n' : 'w'` } },
          },
          { when: { type: 'start' }, style: { showLabel: false } },
        ],
        behaviours: ['select', 'pan-zoom'],
        // The start dot names no state, and leaves the one picked as it was.
        onNodeClick: pick({ $: 'event.data.name ?? local.flowState' }),
      },
    },
  ],
};

/** The flow as a list: each state on the main path, its other ways on under it. */
const stepsList: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', width: '100%', minWidth: '0' },
  children: [
    {
      type: '$each',
      props: { items: { $: `fl.path` }, as: 'step' },
      children: [
        {
          type: 'Column',
          props: { gap: 'tight', width: '100%', minWidth: '0' },
          children: [
            {
              type: 'Row',
              props: { gap: 'related', ay: 'center', minWidth: '0' },
              children: [
                {
                  type: 'we-button',
                  props: { variant: 'bare', label: { $: "'Show ' + step.label" }, onClick: pick({ $: 'step.name' }) },
                  children: [wayPill('step')],
                },
                words([{ $: "step.move ? step.move : (index == 0 ? 'Where it starts' : '')" }], {
                  fontSize: '100',
                  color: 'text-muted',
                  truncate: true,
                }),
              ],
            },
            {
              type: '$each',
              props: { items: { $: 'step.forks' }, as: 'fork' },
              children: [
                {
                  type: 'Row',
                  props: {
                    gap: 'related',
                    ay: 'center',
                    /* pinned: indents a fork under its step */ pl: '400',
                    minWidth: '0',
                  },
                  children: [
                    { type: 'we-icon', props: { name: 'arrow-elbow-down-right', size: 'xs', color: 'text-faint' } },
                    wayPill('fork'),
                    words([{ $: "fork.move ?? ''" }], { fontSize: '100', color: 'text-muted', truncate: true }),
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

/** A box beside its twin under the diagram. */
const inspectorBox = (children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: {
    gap: 'tight',
    p: '300',
    r: '500',
    bg: 'page',
    border: '1px solid border',
    flex: '1 1 10rem',
    minWidth: '0',
  },
  children,
});

/** The ways on from the picked state: the next on the main path, then its forks; else every move out. */
const WAYS = `${PICKED_STEP} ? concat(fs.names[indexOf(fs.names, ${PICKED}) + 1] ? [{ name: fs.names[indexOf(fs.names, ${PICKED}) + 1], label: ${st(`fs.names[indexOf(fs.names, ${PICKED}) + 1]`)}.label, move: 'main path' }] : [], ${PICKED_STEP}.forks) : fl.moves.filter(m, m.from == ${PICKED}).map(m, { name: m.to, label: ${st('m.to')}.label })`;
/** What the picked state asks before anything moves on from it. */
const ASKS = `${DETAIL}.steps.find(s, s.name == ${PICKED})`;

const inspector: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', wrap: true, width: '100%', minWidth: '0', ay: 'stretch' },
  children: [
    inspectorBox([
      words([{ $: `${st(PICKED)}.label` }], { fontSize: '200', fontWeight: 'medium' }),
      words([{ $: `'Counts as: ' + (${countsAs(PICKED)})` }], { fontSize: '100', color: 'text-muted' }),
      {
        type: '$if',
        props: {
          condition: { $: `count(${ASKS}.requires) > 0` },
          then: words([{ $: `'Asks for ' + join(${ASKS}.requires, ' and ') + ' first'` }], {
            fontSize: '100',
            color: 'text-muted',
          }),
        },
      },
      {
        type: '$if',
        props: {
          condition: { $: `${ASKS}.hint` },
          then: words([{ $: `${ASKS}.hint` }], { fontSize: '100', color: 'text-muted' }),
        },
      },
    ]),
    inspectorBox([
      words([{ $: `'Ways on from ' + ${st(PICKED)}.label` }], { fontSize: '200', fontWeight: 'medium' }),
      {
        type: '$if',
        props: {
          condition: { $: `count(${WAYS}) > 0` },
          then: {
            type: 'Column',
            props: { gap: 'tight', pt: '100' },
            children: [
              {
                type: '$each',
                props: { items: { $: WAYS }, as: 'way' },
                children: [
                  {
                    type: 'Row',
                    props: { gap: 'related', ay: 'center', minWidth: '0' },
                    children: [
                      wayPill('way'),
                      words([{ $: "way.move ?? ''" }], { fontSize: '100', color: 'text-muted', truncate: true }),
                    ],
                  },
                ],
              },
            ],
          },
          else: words(['Work ends here.'], { fontSize: '100', color: 'text-muted' }),
        },
      },
    ]),
  ],
};

/** A kind of record by its entity name, in lower case, as a sentence names it. */
const kindWord = (e: string) => `lower(find(recordTypes.kinds, { value: ${e} }).label ?? ${e})`;

/** The viewer may write this flow, and it reads back as lanes: the kit's own test for its Edit. */
const EDITABLE = `workflows.workflowsAvailable && spaceSettings.canAdministerCurrentSpace && ${DETAIL}.editable && ${WORKFLOW_LANES('local.flow')}.fits`;

/** Diagram or Steps: the two ways to see the flow, the one shown raised out of a sunken track. */
const VIEWS = [
  { value: 'diagram', label: 'Diagram' },
  { value: 'steps', label: 'Steps' },
];
const viewSwitch: SchemaNode = {
  type: 'Row',
  props: {
    gap: 'tight',
    p: '50',
    r: 'control',
    bg: 'field',
    border: '1px solid border',
    flexShrink: '0',
    role: 'group',
  },
  children: VIEWS.map((v): SchemaNode => {
    const on = `(local.flowView ? local.flowView : 'diagram') == '${v.value}'`;
    return {
      type: 'we-button',
      props: {
        variant: 'ghost',
        size: 'xs',
        bg: { $: `${on} ? 'surface-raised' : 'transparent'` },
        color: { $: `${on} ? 'text' : 'text-muted'` },
        shadow: { $: `${on} ? 'sm' : ''` },
        pressed: { $: on },
        onClick: { $setLocal: 'flowView', value: v.value },
      },
      children: [v.label],
    };
  }),
};

const back: SchemaProp = [{ $setLocal: 'flowState', value: '' }, LOCAL_FLOW.set('')];

/** The opened flow's parts, inside its three names. */
const body = (editable: string): SchemaNode => ({
  type: 'Column',
  props: { gap: 'related', width: '100%', minWidth: '0' },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', width: '100%', minWidth: '0' },
      children: [
        {
          type: 'we-button',
          props: { variant: 'outline', size: 'sm', gap: 'tight', flexShrink: '0', onClick: back },
          children: [{ type: 'we-icon', props: { name: 'caret-left', size: 'xs' } }, 'Flows'],
        },
        words([{ $: `fl.label` }], { variant: 'title', tag: 'h3', truncate: true, flex: '1' }),
        viewSwitch,
      ],
    },
    words(
      [
        {
          $: `(count(fl.entities) ? 'For ' + join(fl.entities.map(e, ${kindWord('e')}), ' or ') : 'For anything') + ' · ' + fl.running + ' open'`,
        },
      ],
      { fontSize: '100', color: 'text-muted' },
    ),
    {
      type: '$if',
      props: {
        condition: { $: "local.flowView == 'steps'" },
        then: {
          type: 'Column',
          props: { gap: 'related', width: '100%', minWidth: '0' },
          children: [stepsList, fromAnyStep(editable)],
        },
        else: {
          type: 'Column',
          props: {
            gap: 'related',
            p: '200',
            r: '500',
            bg: 'page',
            border: '1px solid border',
            width: '100%',
            minWidth: '0',
          },
          children: [diagram, fromAnyStep(editable)],
        },
      },
    },
    { type: '$if', props: { condition: { $: `count(fl.path) > 0` }, then: inspector } },
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', wrap: true },
      children: workflowActions(LOCAL_FLOW),
    },
    ...workflowInUse(LOCAL_FLOW),
  ],
});

/** The opened flow, in place of the Flows card. */
export const openedFlow = (editable = EDITABLE): SchemaNode => ({
  type: '$single',
  props: { item: { $: FLOW }, as: 'fl' },
  children: [
    {
      type: '$single',
      props: { item: { $: SHAPE }, as: 'fs' },
      children: [{ type: '$single', props: { item: { $: STATES }, as: 'fx' }, children: [body(editable)] }],
    },
  ],
});
