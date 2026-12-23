/**
 * The Flows card's pieces: a space's states as pills, the States box at the top of the card, and a
 * flow drawn as its main path, with a badge where a step has other ways on and a row for what any
 * step can reach.
 *
 * ## One list of states
 *
 * A space's states are its task states (`vocabulary.taskStates`): each says what it counts as
 * (`semantic`: not started, under way, waiting, done, stopped), and that is its colour wherever it is
 * drawn. A flow's step takes the colour of the space state with its name, so recolouring a state
 * recolours it in every flow. A step no space state names keeps the tone its place gives it.
 *
 * ## The path, its forks and side states
 *
 * Read by `flowShape` in the host (the store's `path` and `side`): nothing about forks or side states
 * is stored, they are ordinary moves.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { words } from './panelParts.ts';

/** The space's states, in their order, without the retired ones. */
export const SPACE_STATES = 'vocabulary.taskStates.filter(s, !s.retired)';

/** The space state a flow's step is, by name. */
const stateNamed = (name: string) => `first(vocabulary.taskStates.filter(s, lower(s.name) == lower(${name})))`;

/** A palette tone for what a state counts as; '' for not started. */
const semanticTone = (semantic: string) =>
  `(${semantic} == 'done' ? 'success' : (${semantic} == 'active' ? 'accent' : (${semantic} == 'blocked' ? 'orange' : '')))`;

/**
 * A step's tone: the space state of its name, else where it sits — where work ends is done, a step
 * that asks for something is waiting, any other after the first is under way.
 */
export const stepTone = (name: string, fallback: string) =>
  `(${stateNamed(name)} ? ${semanticTone(`${stateNamed(name)}.semantic`)} : (${fallback}))`;

/** A stopped state (cancelled, withdrawn) is drawn hollow, with a dashed edge. */
export const stoppedOf = (name: string) => `${stateNamed(name)}.semantic == 'cancelled'`;

/**
 * A state as a pill: a dot and its name, on its tone's tint. Hollow and dashed where it counts as
 * stopped.
 */
export function statePill(label: string, tone: string, stopped = 'false'): SchemaNode {
  return {
    type: 'Row',
    props: {
      gap: '150',
      ay: 'center',
      px: '250',
      py: '100',
      r: 'pill',
      flexShrink: '0',
      whiteSpace: 'nowrap',
      bg: { $: `${stopped} ? 'transparent' : ((${tone}) ? (${tone}) + '-soft' : 'item-hover')` },
      border: { $: `${stopped} ? '1px dashed border-strong' : '1px solid transparent'` },
    },
    children: [
      {
        type: 'Row',
        props: {
          width: '6px',
          height: '6px',
          r: 'full',
          flexShrink: '0',
          bg: { $: `${stopped} ? 'transparent' : ((${tone}) ? (${tone}) : 'text-faint')` },
          border: { $: `${stopped} ? '1px solid text-faint' : 'none'` },
        },
      },
      words([{ $: label }], {
        fontSize: '100',
        // Regular in a button too, which would set it bold.
        fontWeight: 'regular',
        color: { $: `(${tone}) && !(${stopped}) ? (${tone}) + '-text' : 'text'` },
      }),
    ],
  };
}

/** One of the space's states as a pill, toned by what it counts as. */
export const spaceStatePill = (state: string): SchemaNode =>
  statePill(`${state}.name`, semanticTone(`${state}.semantic`), `${state}.semantic == 'cancelled'`);

/** A flow's step as a pill: toned by the space state of its name. */
export const stepPill = (step: string, fallback: string): SchemaNode =>
  statePill(`${step}.label`, stepTone(`${step}.name`, fallback), stoppedOf(`${step}.name`));

/** The key under the States box: what each colour counts as. */
const KEY: { label: string; tone: string; stopped?: boolean }[] = [
  { label: 'Not started', tone: "''" },
  { label: 'Under way', tone: "'accent'" },
  { label: 'Waiting', tone: "'orange'" },
  { label: 'Done', tone: "'success'" },
  { label: 'Stopped', tone: "''", stopped: true },
];

/** What the States box offers whoever may change the space's states. */
export interface StatesBoxEditing {
  /** Whether the viewer may. */
  when: string;
  /** What the "+" after the states does: add one. */
  add: SchemaProp;
  /** What pressing a state does, with the state as `state`: open it to edit. */
  pick: SchemaProp;
  /** What "Edit states" does, and whether the editor it opens is open. */
  toggle: SchemaProp;
  open: string;
}

/**
 * The space's states, every flow's building blocks, in a box at the top of the Flows card. With
 * `editing`, whoever may change them presses a state to edit it, "+" to add one, and "Edit states"
 * for the rest: their order, withdrawing one, how cards move.
 */
export function statesBox(editing?: StatesBoxEditing): SchemaNode {
  const pill: SchemaNode = editing
    ? {
        type: '$if',
        props: {
          condition: { $: editing.when },
          then: {
            type: 'we-button',
            props: { variant: 'bare', r: 'pill', label: { $: "'Edit ' + state.name" }, onClick: editing.pick },
            children: [spaceStatePill('state')],
          },
          else: spaceStatePill('state'),
        },
      }
    : spaceStatePill('state');
  return {
    type: 'Column',
    props: { gap: 'related', p: '300', r: '500', bg: 'page', border: '1px solid border', width: '100%', minWidth: '0' },
    children: [
      {
        type: 'Row',
        props: { gap: 'related', ay: 'center', ax: 'between', width: '100%' },
        children: [
          words(['States'], { fontSize: '200', fontWeight: 'medium' }),
          ...(editing
            ? [
                {
                  type: '$if',
                  props: {
                    condition: { $: editing.when },
                    then: {
                      type: 'we-button',
                      props: { variant: 'ghost', size: 'xs', onClick: editing.toggle },
                      children: [{ $: `${editing.open} ? 'Done' : 'Edit states'` }],
                    },
                    else: words(['Every flow is built from these'], { fontSize: '100', color: 'text-faint' }),
                  },
                } as SchemaNode,
              ]
            : [words(['Every flow is built from these'], { fontSize: '100', color: 'text-faint' })]),
        ],
      },
      {
        type: 'Row',
        props: { gap: '150', wrap: true, ay: 'center', minWidth: '0' },
        children: [
          {
            type: '$each',
            props: { items: { $: SPACE_STATES }, as: 'state' },
            children: [pill],
          },
          ...(editing
            ? [
                {
                  type: '$if',
                  props: {
                    condition: { $: editing.when },
                    then: {
                      type: 'we-button',
                      props: { variant: 'outline', size: 'xs', r: 'pill', label: 'Add a state', onClick: editing.add },
                      children: [{ type: 'we-icon', props: { name: 'plus', size: 'xs' } }],
                    },
                  },
                } as SchemaNode,
              ]
            : []),
        ],
      },
      {
        type: 'Row',
        props: { gap: 'peers', wrap: true, ay: 'center' },
        children: KEY.map((k): SchemaNode => ({
          type: 'Row',
          props: { gap: 'tight', ay: 'center' },
          children: [
            {
              type: 'Row',
              props: {
                width: '6px',
                height: '6px',
                r: 'full',
                bg: k.stopped ? 'transparent' : { $: `${k.tone} ? ${k.tone} : 'text-faint'` },
                border: k.stopped ? '1px solid text-faint' : 'none',
              },
            },
            words([k.label], { fontSize: '100', color: 'text-faint' }),
          ],
        })),
      },
    ],
  };
}

/** Which step's branches are open, as `flow/step`: one at a time across the card. */
const OPEN_FORK = 'local.flowFork';
const forkKey = (flow: string, step: string) => `${flow}.name + '/' + ${step}.name`;

/**
 * A flow's main path as one line: each step a pill, a chevron between them, and after a step with
 * other ways on, a "+N" badge that opens them under the line. `fallback` is a step's tone where no
 * space state has its name, over `step` and `index`.
 */
export function flowPath(flow: string, fallback: string): SchemaNode[] {
  return [
    {
      type: 'Row',
      props: { gap: 'tight', ay: 'center', wrap: true, minWidth: '0' },
      children: [
        {
          type: '$each',
          props: { items: { $: `${flow}.path` }, as: 'step' },
          children: [
            {
              type: 'Row',
              props: { gap: 'tight', ay: 'center', flexShrink: '0' },
              children: [
                {
                  type: '$if',
                  props: {
                    condition: { $: 'index > 0' },
                    then: { type: 'we-icon', props: { name: 'caret-right', size: 'xs', color: 'text-faint' } },
                  },
                },
                stepPill('step', fallback),
                {
                  type: '$if',
                  props: {
                    condition: { $: 'count(step.forks) > 0' },
                    then: {
                      type: 'we-button',
                      props: {
                        variant: { $: `${OPEN_FORK} == ${forkKey(flow, 'step')} ? 'soft' : 'outline'` },
                        size: 'xs',
                        r: 'pill',
                        gap: 'lines',
                        label: { $: "'Other ways on from ' + step.label" },
                        onClick: {
                          $setLocal: 'flowFork',
                          value: { $: `${OPEN_FORK} == ${forkKey(flow, 'step')} ? '' : ${forkKey(flow, 'step')}` },
                        },
                      },
                      children: [
                        { type: 'we-icon', props: { name: 'arrow-elbow-down-right', size: 'xs' } },
                        { $: "'+' + count(step.forks)" },
                      ],
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    },
    {
      type: '$each',
      props: {
        items: { $: `${flow}.path.filter(s, count(s.forks) > 0 && ${OPEN_FORK} == ${flow}.name + '/' + s.name)` },
        as: 'from',
      },
      children: [
        {
          type: 'Column',
          props: { gap: 'related', p: '300', r: 'surface', border: '1px solid border', width: '100%' },
          children: [
            words([{ $: "'Also from ' + from.label" }], { fontSize: '100', color: 'text-faint' }),
            {
              type: '$each',
              props: { items: { $: 'from.forks' }, as: 'fork' },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'related', ay: 'center', minWidth: '0' },
                  children: [
                    { type: 'we-icon', props: { name: 'arrow-elbow-down-right', size: 'xs', color: 'text-faint' } },
                    stepPill('fork', "''"),
                    words([{ $: "fork.move ?? ''" }], { fontSize: '100', color: 'text-muted', truncate: true }),
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: `count(${flow}.side) > 0` },
        then: {
          type: 'Row',
          props: {
            gap: 'related',
            ay: 'center',
            wrap: true,
            /* pinned: no family: space above a dashed rule */ pt: '200',
            borderTop: '1px dashed border',
            width: '100%',
          },
          children: [
            words(['From any step'], { fontSize: '100', color: 'text-faint' }),
            {
              type: '$each',
              props: { items: { $: `${flow}.side` }, as: 'side' },
              children: [stepPill('side', "'orange'")],
            },
          ],
        },
      },
    },
  ];
}
