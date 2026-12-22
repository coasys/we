import type { RouteSchema, SchemaNode } from '@we/schema-shared';
import {
  ADDRESS_FLOW,
  emptyNote,
  emptyState,
  flowBoardArgs,
  FLOWS_LOCALS,
  heldRecordForm,
  landmarkNamed,
  LANDMARKS_LOADED,
  landmarksQuery,
  openRecordForm,
  recordFormLocals,
  segmented,
  taskBoard,
  taskBoardLoading,
  workflowModals,
  workflowPane,
} from '@we/template-kit';

import { viewBar } from '../../coasys/space/bar.ts';
import { inspect, SPACE_SUBJECT, viewSlot } from '../../coasys/space/paths.ts';
import { flowLabel } from './sidebar.ts';
import { sourceQueries, workCard, workList } from './workCard.ts';

/**
 * A flow's page, as Work opens it: its board, the work going through it in a column per step; the same
 * work as a list; or the flow itself (its steps and ways on, and what each record is waiting for) —
 * switched in the bar, beside New.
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
export const ENTITY = `first(${FLOW}.entities ?? []) ?? ''`;

/** The flow's board, or no value where the space has none yet. */
const BOARD = landmarkNamed("'flow:' + navigation.params.flow");

/**
 * Board, List or Flow, from the address so a link keeps it: Board unless it says otherwise, and Flow
 * for a flow with nothing to arrange.
 */
const SHOWS = `(navigation.params.show == 'flow' || !(${ENTITY})) ? 'flow' : navigation.params.show == 'list' ? 'list' : 'board'`;

/** The flow's glyph, as the sidebar draws it: the kind of record it moves. */
const FLOW_ICON = `(${ENTITY}) ? (recordTypes.displays[${ENTITY}].icon ?? 'flow-arrow') : 'flow-arrow'`;

/** The calls of the space, for "From a call". */
const CALLS = 'workCalls';

/** Board | List | Flow, the chosen one raised, and New — for a flow with something to arrange. */
const barActions: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: ENTITY },
    then: {
      type: 'Row',
      props: { gap: 'related', ay: 'center' },
      children: [
        segmented({
          size: 'sm',
          value: { $: SHOWS },
          options: [
            { value: 'board', label: 'Board', icon: 'kanban' },
            { value: 'list', label: 'List', icon: 'rows' },
            { value: 'flow', label: 'Flow', icon: 'flow-arrow' },
          ],
          onChoose: (value) => ({ $invoke: 'navigation.setParam', args: ['show', value === 'board' ? '' : value] }),
        }),
        {
          type: 'we-button',
          props: { size: 'sm', onClick: openRecordForm({ entity: { $: ENTITY } }) },
          children: [{ type: 'we-icon', props: { name: 'plus' } }, 'New'],
        },
      ],
    },
  },
};

/**
 * From a call: narrow the board to what one call produced — a phone to press, lit while a call is
 * chosen, opening the space's calls. The board's own `onlyFrom` lens does the narrowing, in its own
 * Dim | Hide (`fromShow`), beside the people filter.
 */
const fromCall: SchemaNode = {
  type: 'we-tooltip',
  props: {
    content: {
      $: "navigation.params.from ? 'From ' + find(local.workCalls, { id: navigation.params.from }).title : 'From a call'",
    },
  },
  children: [
    {
      type: 'DropdownMenu',
      props: {
        triggerTitle: 'From a call',
        size: 'sm',
        itemSize: 'sm',
        placement: 'bottom-end',
        items: {
          $: `concat([{ type: 'toggle', id: '', label: 'Any call', checked: !navigation.params.from }], local.${CALLS}.map(c, { type: 'toggle', id: c.id, label: c.title, checked: c.id == navigation.params.from }))`,
        },
        onSelect: { $invoke: 'navigation.setParam', args: ['from', { $: 'arg.id' }] },
      },
      children: [
        {
          type: 'we-button',
          props: {
            variant: { $: `local.boardGrouped ? 'outline' : navigation.params.from ? 'soft' : 'ghost'` },
            size: { $: "local.boardGrouped ? 'xs' : 'sm'" },
            square: { $: '!local.boardGrouped' },
            label: 'From a call',
          },
          // Beside Rows by person's words while that is on, it says what it is set to in words too.
          children: [
            { type: 'we-icon', props: { name: 'phone' } },
            {
              $: `local.boardGrouped ? 'From: ' + (navigation.params.from ? find(local.${CALLS}, { id: navigation.params.from }).title : 'any call') : ''`,
            },
            {
              type: '$if',
              props: {
                condition: { $: 'local.boardGrouped' },
                then: { type: 'we-icon', props: { name: 'caret-down' } },
              },
            },
          ],
        },
      ],
    },
  ],
};

/** Pressing a card or a row opens it in the inspector. */
const SELECT = { selected: 'navigation.params.card', onSelect: inspect('card.id', { $: ENTITY }) };

/** The flow's records on its board: who is on each, where each came from, and the inspector on a press. */
const board: SchemaNode = taskBoard({
  boardId: { $: BOARD },
  flow: { $: 'navigation.params.flow' },
  entity: { $: ENTITY },
  extracted: 'card.extractedFrom',
  people: true,
  workflows: true,
  suggestions: true,
  fill: true,
  headings: 'plain',
  addRow: 'first',
  // The record's own form, as New opens it: the board's add modal names tasks only.
  onAdd: openRecordForm({ entity: { $: ENTITY } }),
  foldFinished: 1,
  personBands: true,
  columnSize: { width: '232px', minHeight: '0' },
  onlyFrom: { record: { $: 'navigation.params.from' }, param: 'fromShow' },
  controls: [fromCall],
  card: (as, state) => workCard(as, state, { $: ENTITY }),
  select: SELECT,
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
  $localState: { ...FLOWS_LOCALS, ...recordFormLocals() },
  $queries: {
    ...landmarksQuery(),
    ...sourceQueries(),
  },
  children: [
    viewBar([{ label: { $: `${FLOW} ? (${flowLabel(FLOW)}) : 'Work'` } }], { $: FLOW_ICON }, [barActions]),
    {
      type: '$if',
      props: {
        condition: { $: `(${SHOWS}) == 'flow'` },
        then: flowPane,
        else: {
          type: '$if',
          props: {
            condition: { $: `(${SHOWS}) == 'list'` },
            then: workList({ flow: 'navigation.params.flow', entity: ENTITY, select: SELECT }),
            else: {
              type: 'Column',
              props: { flex: '1', minHeight: '0' },
              children: [{ type: '$if', props: { condition: { $: BOARD }, then: board, else: noBoard } }],
            },
          },
        },
      },
    },
    // New, for the kind of record the flow moves.
    heldRecordForm({ entityPicker: false }),
  ],
};
