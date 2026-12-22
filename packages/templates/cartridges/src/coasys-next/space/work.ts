import type { RouteSchema, SchemaNode } from '@we/schema-shared';
import {
  ADDRESS_FLOW,
  emptyNote,
  emptyState,
  flowBoardArgs,
  FLOWS_LOCALS,
  landmarkNamed,
  LANDMARKS_LOADED,
  landmarksQuery,
  taskBoard,
  taskBoardLoading,
  workflowModals,
  workflowPane,
} from '@we/template-kit';

import { viewBar } from '../../coasys/space/bar.ts';
import { inspect, SPACE_SUBJECT, viewSlot } from '../../coasys/space/paths.ts';

/**
 * A flow's page, as Work opens it: its board, the work going through it in a column per step, or the
 * flow itself (its steps and ways on, and what each record is waiting for), switched in the bar.
 *
 * The board is the space's board for that flow, named by the landmark `flow:<name>`. The sidebar makes
 * it on the first press of the flow's row; a page reached by a link before anybody has pressed it
 * offers to make it, since making a board writes into a space everybody shares.
 *
 * Making and changing flows is configuration, and lives in WE's space panel (Social DNA); this page
 * only shows the work.
 */

/** The flow the address names, as `workflows.list` summarises it. */
const FLOW = 'find(workflows.list, { name: navigation.params.flow })';

/**
 * What the board arranges: the kind of record the flow moves. A flow that may move several is drawn
 * with the first; one that may move any record has nothing to draw a board of, and shows the flow.
 */
const ENTITY = `first(${FLOW}.entities ?? []) ?? ''`;

/** The flow's board, or no value where the space has none yet. */
const BOARD = landmarkNamed("'flow:' + navigation.params.flow");

/** Board or Flow, from the address so a link keeps it. Board unless it says otherwise, and for a flow with nothing to board. */
const SHOWS_FLOW = `navigation.params.show == 'flow' || !(${ENTITY})`;

/** The flow's glyph, as the sidebar draws it: the kind of record it moves. */
const FLOW_ICON = `(${ENTITY}) ? (recordTypes.displays[${ENTITY}].icon ?? 'flow-arrow') : 'flow-arrow'`;

/** Board | Flow, two buttons with the chosen one filled, as the board's own Dim | Hide is drawn. */
const showSwitch: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: ENTITY },
    then: {
      type: 'Row',
      props: { ay: 'center', r: 'control', border: '1px solid border' },
      children: (
        [
          ['board', 'kanban', 'Board', `!(${SHOWS_FLOW})`],
          ['flow', 'flow-arrow', 'Flow', SHOWS_FLOW],
        ] as const
      ).map(([value, icon, label, on]): SchemaNode => ({
        type: 'we-button',
        props: {
          size: 'sm',
          height:
            'calc(var(--we-component-height-sm) + var(--we-theme-control-height-offset, 0px) - 2 * var(--we-border-width))',
          label,
          variant: { $: `(${on}) ? 'soft' : 'ghost'` },
          onClick: { $invoke: 'navigation.setParam', args: ['show', value === 'board' ? '' : value] },
        },
        children: [{ type: 'we-icon', props: { name: icon } }, label],
      })),
    },
  },
};

/** The flow's records on its board: who is on each, where each came from, and the inspector on a press. */
const board: SchemaNode = taskBoard({
  boardId: { $: BOARD },
  flow: { $: 'navigation.params.flow' },
  entity: { $: ENTITY },
  extracted: 'card.extractedFrom',
  people: true,
  workflows: true,
  suggestions: true,
  select: { selected: 'navigation.params.card', onSelect: inspect('card.id', { $: ENTITY }) },
  empty: emptyState({
    icon: 'kanban',
    label: 'work',
    message: 'Nothing is going through this flow yet. Records join it as a call names them, or from their own page.',
  }),
});

/** No board for the flow yet: once the landmarks are read, an offer to make one; until then, the board's own wait. */
const noBoard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: LANDMARKS_LOADED },
    then: {
      type: 'Column',
      props: { flex: '1', ax: 'center', ay: 'center', gap: 'peers', p: '600' },
      children: [
        emptyState({
          icon: 'kanban',
          message: 'This flow has no board yet. Making one arranges the work in it — it never moves anything.',
        }),
        {
          type: 'we-button',
          props: { onClick: { $invoke: 'ops.core.makeSpaceBoard', args: [{ $: flowBoardArgs(FLOW) }] } },
          children: [{ type: 'we-icon', props: { name: 'kanban' } }, 'Make the board'],
        },
      ],
    },
    else: taskBoardLoading,
  },
};

/** The flow itself — what Coasys's flow page always drew — for the Flow side of the switch. */
const flowPane: SchemaNode = viewSlot('flows', 'Flows', { subject: 'space' }, SPACE_SUBJECT, {
  type: 'Column',
  props: { flex: '1', minHeight: '0', overflowY: 'auto', ax: 'center', px: 'gutter' },
  children: [
    {
      type: 'Column',
      props: { width: '100%', maxWidth: 'var(--we-layout-lg)', gap: 'group', pt: 'surface', pb: '600' },
      children: [workflowPane(ADDRESS_FLOW, emptyNote('Choose a flow under Work.'))],
    },
    ...workflowModals,
  ],
});

export const workRoute: RouteSchema = {
  path: '/workflows',
  type: 'Column',
  props: { width: '100%', height: '100%' },
  $localState: { ...FLOWS_LOCALS },
  $queries: landmarksQuery(),
  children: [
    viewBar([{ label: { $: `${FLOW} ? ${FLOW}.label : 'Work'` } }], { $: FLOW_ICON }, [showSwitch]),
    {
      type: '$if',
      props: {
        condition: { $: SHOWS_FLOW },
        then: flowPane,
        else: {
          type: 'Column',
          props: { flex: '1', minHeight: '0', px: 'gutter', pt: 'bar' },
          children: [{ type: '$if', props: { condition: { $: BOARD }, then: board, else: noBoard } }],
        },
      },
    },
  ],
};
