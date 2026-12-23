/**
 * A space's How it works area: what it keeps track of, and how work moves through it.
 *
 * ## One card per thing
 *
 * What a member reads the space by: its record types, its states and the flows built from them, the
 * parts people take, what a reaction means, its topics, the connections people draw and how deep a
 * conversation goes. Each card says it in a line and offers its own actions; a chip opens what there
 * is to say about it. The states' editor is the States box's own ("Edit states": their order, how
 * cards move, withdrawing one, the name tasks store each by), and an opened flow has the panel to
 * itself (`flowOpen.ts`).
 *
 * ## Read from the space on screen
 *
 * The vocabulary is read with `$query` and the space's stores, which answer for the dataset that is
 * open, so like Settings' Vocabulary tab this asks for the space to be open first (`openSpaceFirst`).
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  chosenMark,
  type Content,
  createSignalTypeModal,
  dnaAppFilter,
  dnaMap,
  flowEditable,
  flowEditor,
  FLOWS_LOCALS,
  fromApp,
  inApp,
  KIND_STYLES_QUERY,
  kindGlyph,
  LOCAL_FLOW,
  OTHER_APP_CLASS_NAMES,
  segmented,
  workflowModals,
  workflowPane,
} from '@we/template-kit';

import { WIDE } from '../areaPanel.ts';
import { openedFlow } from './flowOpen.ts';
import { SPACE_STATES, spaceStatePill, statesBox } from './flowParts.ts';
import { HOW_NAME, RECORD_TYPE_WORD, RECORD_TYPES_WORD, RECORD_WORD } from './howName.ts';
import { onSpace } from './onSpace.ts';
import { cardRow, listCard, listRow, panelCard, words } from './panelParts.ts';
import { ADDABLE, libraryPickerModal } from './spacePicker.ts';
import { openSpaceFirst } from './SpaceVocabulary.ts';
import { ADMINISTERS, adminOnly } from './vocabulary/adminOnly.ts';
import {
  createModal as createInvolvementTypeModal,
  editModal as editInvolvementTypeModal,
} from './vocabulary/InvolvementTypesSection.ts';
import {
  createModal as createConnectionKindModal,
  kindRow as connectionKindRow,
} from './vocabulary/RelationshipTypesSection.ts';
import { taskStateModals, taskStatesEditor } from './vocabulary/TaskStatesSection.ts';
import { createModal as createTopicModal } from './vocabulary/TopicsSection.ts';

// ─── Small parts ───────────────────────────────────────────────────────────────

interface ChipOptions {
  label: Content;
  /** A glyph before the words. */
  icon?: SchemaProp;
  /** A colour for a dot before the words, as a topic is marked on a map. */
  dot?: SchemaProp;
  /** What pressing it does. Absent, it is a word and not a control. */
  onClick?: SchemaProp;
  /** The chip's own words for a reader, where they say more than its label. */
  hint?: SchemaProp;
}

/** What a chip holds: its glyph or its dot, then its words. */
function chipContent(opts: ChipOptions): SchemaNode[] {
  return [
    ...(opts.icon
      ? [{ type: 'we-icon', props: { name: opts.icon, size: 'xs', color: 'text-muted' } } as SchemaNode]
      : []),
    ...(opts.dot
      ? [
          {
            type: 'Column',
            props: { width: '8px', height: '8px', r: 'pill', flexShrink: '0', bg: opts.dot },
          } as SchemaNode,
        ]
      : []),
    words([opts.label], { fontSize: '0.78125rem', whiteSpace: 'nowrap' }),
  ];
}

/** The box a chip is drawn in, as a button or as plain words. */
const CHIP_BOX = {
  height: '1.875rem',
  px: '0.6875rem',
  gap: '150',
  r: 'pill',
  ay: 'center',
  flexShrink: '0',
  bg: 'item-hover',
  border: '1px solid border',
  color: 'text',
};

/**
 * One of a vocabulary's words, as a chip: "Assigned", "Like", "● Garden". A button where it opens
 * something; for whoever cannot change the vocabulary, the same chip as plain words.
 */
function chip(opts: ChipOptions): SchemaNode {
  if (!opts.onClick) return { type: 'Row', props: CHIP_BOX, children: chipContent(opts) };
  return {
    type: 'we-button',
    props: { variant: 'bare', ...CHIP_BOX, onClick: opts.onClick, ...(opts.hint ? { label: opts.hint } : {}) },
    children: chipContent(opts),
  };
}

/** The dashed "+" at the end of a row of chips: adds another, for whoever may. */
function addChip(label: string, onClick: SchemaProp): SchemaNode {
  return adminOnly({
    type: 'we-button',
    props: {
      variant: 'bare',
      label,
      title: label,
      width: '1.875rem',
      height: '1.875rem',
      ax: 'center',
      ay: 'center',
      r: 'pill',
      flexShrink: '0',
      border: '1px dashed border',
      color: 'text-muted',
      onClick,
    },
    children: [{ type: 'we-icon', props: { name: 'plus', size: 'xs' } }],
  });
}

/** A wrapping row of chips. */
const chipRow = (children: SchemaNode[]): SchemaNode => ({
  type: 'Row',
  props: { gap: '150', wrap: true, width: '100%', ay: 'center' },
  children,
});

/** A chip that opens a small card about it: what it means, and what can be done to it. */
function chipWithCard(trigger: ChipOptions, body: SchemaNode[]): SchemaNode {
  return {
    type: 'we-popover',
    props: { placement: 'bottom-start' },
    children: [
      { ...chip({ ...trigger, onClick: [] }), slot: 'trigger' },
      {
        type: 'div',
        slot: 'content',
        children: [
          {
            type: 'Column',
            props: {
              bg: 'surface-raised',
              r: '500',
              p: '300',
              gap: 'related',
              width: '260px',
              shadow: 'lg',
              border: '1px solid border',
            },
            children: body,
          },
        ],
      },
    ],
  };
}

/** A setting's row inside a card: its name and the line under it, then its control. */
function settingRow(name: string, sub: Content, control: SchemaNode, divided: boolean): SchemaNode {
  return cardRow(
    [
      {
        type: 'Column',
        props: { gap: 'lines', flex: '1', minWidth: '0' },
        children: [
          words([name], { fontSize: '200', fontWeight: 'semibold' }),
          words([sub], { fontSize: '100', color: 'text-muted', lineHeight: '1.4' }),
        ],
      },
      control,
    ],
    { px: '0', py: '250' },
    divided,
  );
}

/** A note where a card has nothing to list yet. */
const nothingYet = (text: Content): SchemaNode =>
  words([text], {
    fontSize: '100',
    color: 'text-muted',
    /* pinned: no family: empty-note inset */ py: '200',
    px: '150',
  });

// ─── Record types ──────────────────────────────────────────────────────────────

/** How many of them the space holds. */
const RECORD_COUNT = 'count(local.howRecords.filter(r, r.__subjectClass == rt.name))';

/** The app on screen (`dnaAppFilter`): `all`, an installed app's id, or `space`. */
const APP = 'local.dnaApp';

/** Which app a row's record type comes from, where the list shows more than one. */
const RT_APP = fromApp('shapes', APP, 'rt.name');

/** The space's record types the app on screen brings. */
const SHOWN_TYPES = `recordTypes.spaceDefined.filter(rt, ${inApp('shapes', APP, 'rt.name')})`;

/**
 * Another app's shapes: classes the space carries that nothing here declares. Shown with everything,
 * or with the space's own, since no installed app brings them.
 */
const OTHER_APPS_SHOWN = `(${APP} == 'all' || ${APP} == 'space') ? ${OTHER_APP_CLASS_NAMES} : []`;

const otherAppsRows: SchemaNode = {
  type: '$each',
  props: { items: { $: OTHER_APPS_SHOWN }, as: 'other' },
  children: [
    cardRow(
      [
        {
          type: 'Column',
          props: {
            width: '2.125rem',
            height: '2.125rem',
            r: '450',
            ax: 'center',
            ay: 'center',
            flexShrink: '0',
            bg: 'surface-sunken',
          },
          children: [{ type: 'we-icon', props: { name: 'package', size: '450', color: 'text-muted' } }],
        },
        {
          type: 'Column',
          props: { gap: 'lines', flex: '1', minWidth: '0' },
          children: [
            words([{ $: 'recordTypes.displays[other].label ?? other' }], {
              fontSize: '200',
              fontWeight: 'semibold',
              truncate: true,
            }),
            words(['From another app: read here, changed there'], {
              fontSize: '100',
              color: 'text-muted',
              truncate: true,
            }),
          ],
        },
      ],
      {},
      true,
    ),
  ],
};

// ─── Flows ─────────────────────────────────────────────────────────────────────

/** The viewer may write the space's workflows: the kit's own test (`workflows.ts`). */
const CAN_EDIT_FLOWS = 'workflows.workflowsAvailable && spaceSettings.canAdministerCurrentSpace';

/** The flows listed: not put away, and not the task states' own, which the Tasks card draws. */
const FLOWS = `workflows.list.filter(f, !f.archived && f.name != vocabulary.taskFlow && ${inApp('flows', 'local.dnaApp', 'f.name')})`;

/** How cards move, in words, from a sequence rule. */
const ruleWords = (rule: string) =>
  `(${rule} == 'any' ? ' · cards move to any step' : (${rule} == 'next' ? ' · one step at a time' : (${rule} == 'next-and-back' ? ' · on, or back one' : '')))`;

/** A flow at a glance, in a box of its own inside the card. */
function flowBox(children: SchemaNode[]): SchemaNode {
  return {
    type: 'Column',
    props: { gap: 'tight', p: '300', r: '500', bg: 'page', border: '1px solid border', width: '100%', minWidth: '0' },
    children,
  };
}

/** A flow's name and, at the right, how many are in it. */
function flowTop(name: SchemaNode, count: Content): SchemaNode {
  return {
    type: 'Row',
    props: { gap: 'related', ay: 'start', width: '100%' },
    children: [
      { type: 'Row', props: { flex: '1', minWidth: '0' }, children: [name] },
      words([count], { fontSize: '100', color: 'text-faint', flexShrink: '0' }),
    ],
  };
}

/** The task states as a flow: the stages a task moves through, where the space has tasks. */
const TASK_STATES = 'vocabulary.taskStates.filter(s, !s.retired)';
const HAS_TASKS = "'TaskBlock' in recordTypes.creatable.map(k, k.value)";

const tasksCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${HAS_TASKS} && count(${TASK_STATES}) > 0` },
    then: flowBox([
      flowTop(words(['Tasks'], { fontSize: '200', fontWeight: 'semibold' }), ''),
      words(
        [
          {
            $: `'For each task' + ${ruleWords("(spaceSettings.currentSpace.taskWorkflowRule ? spaceSettings.currentSpace.taskWorkflowRule : 'any')")}`,
          },
        ],
        { fontSize: '100', color: 'text-muted' },
      ),
      {
        type: 'Column',
        props: { /* pinned: no family: space above a step path */ pt: '200', pb: '50' },
        children: [
          {
            type: 'Row',
            props: { gap: 'tight', ay: 'center', wrap: true, minWidth: '0' },
            children: [
              {
                type: '$each',
                props: { items: { $: TASK_STATES }, as: 'state' },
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
                      spaceStatePill('state'),
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ]),
  },
};

/** The space's states, and the tasks' own, where they are named and changed. */
const statesCard: SchemaNode = panelCard({
  title: 'States',
  sub: { $: `'The steps a ' + lower(${RECORD_WORD}) + ' can be at, and the stages a task moves through.'` },
  children: [
    {
      type: 'Column',
      props: { gap: 'related', width: '100%' },
      children: [
        {
          type: '$if',
          props: {
            // Whoever may add one sees the box with none yet: it is where they are added.
            condition: { $: `count(${SPACE_STATES}) > 0 || ${ADMINISTERS}` },
            then: statesBox({
              when: ADMINISTERS,
              add: { $setLocal: 'createTaskStateOpen', value: true },
              pick: [
                // Its requirements first, so the form opens holding them (`TaskStatesSection`).
                { $setLocal: 'editTaskStateEvidence', value: { $: 'state.evidence ?? []' } },
                { $setLocal: 'editTaskStateSlug', value: { $: 'state.slug' } },
              ],
              toggle: { $toggleLocal: 'statesEditing' },
              open: 'local.statesEditing',
            }),
          },
        },
        { type: '$if', props: { condition: { $: 'local.statesEditing' }, then: taskStatesEditor(false, true) } },
        tasksCard,
      ],
    },
  ],
});

/** A flow open as the editor: one being written, or a saved one that reads back as lanes. */
export const FLOW_AS_EDITOR = `local.workflowEdit || (local.flow && ${flowEditable(LOCAL_FLOW)})`;

/** Back to the area's lists: out of the flow, and out of any edit not saved. */
const leaveFlow: SchemaProp = [
  { $setLocal: 'workflowEdit', value: null },
  { $setLocal: 'flowStep', value: '' },
  LOCAL_FLOW.set(''),
];

/** One step of the trail: pressed, it goes back to the lists. */
const crumb = (words: SchemaNode['children']): SchemaNode => ({
  type: 'we-text',
  props: {
    role: 'button',
    tabindex: 0,
    cursor: 'pointer',
    fontSize: '100',
    color: 'text-faint',
    hoverProps: { color: 'text' },
    whiteSpace: 'nowrap',
    onClick: leaveFlow,
  },
  children: words,
});

/** Where the flow is: the area, its flows, the flow. Pressing either of the first two goes back to the lists. */
const flowTrail: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'center', minWidth: '0' },
  children: [
    crumb([{ $: HOW_NAME }]),
    { type: 'we-icon', props: { name: 'caret-right', size: 'xs', color: 'text-faint' } },
    crumb(['Flows']),
    { type: 'we-icon', props: { name: 'caret-right', size: 'xs', color: 'text-faint' } },
    {
      type: 'we-text',
      props: { fontSize: '100', truncate: true },
      children: [{ $: "workflows.list.find(w, w.name == local.flow).label ?? 'New flow'" }],
    },
  ],
};

/**
 * A flow opened, or being written: the panel to itself, as an opened record type has it. As the
 * editor, it is drawn on the page rather than in a card, and fills the panel: the diagram and the
 * step beside it are a workspace, and want all the height there is. A flow that does not read back
 * as lanes (written by another app, all moves and no line) is read in a card, as before.
 */
const flowOpenCard: SchemaNode = {
  type: 'Column',
  props: {
    gap: 'peers',
    width: '100%',
    minWidth: '0',
    flex: { $: `(${FLOW_AS_EDITOR}) ? '1' : 'none'` },
    minHeight: '0',
  },
  children: [
    flowTrail,
    {
      type: '$if',
      props: {
        condition: { $: FLOW_AS_EDITOR },
        then: flowEditor(LOCAL_FLOW),
        else: panelCard({
          props: { minHeight: '0' },
          children: [workflowPane(LOCAL_FLOW, undefined, openedFlow())],
        }),
      },
    },
  ],
};

// ─── Taking part, Reactions, Topics ──────────────────────────────────────────────

const takingPartCard: SchemaNode = panelCard({
  title: 'Taking part',
  sub: 'How people say they are involved.',
  children: [
    chipRow([
      {
        type: '$each',
        props: { items: { $: 'vocabulary.involvementKinds.filter(k, !k.retired)' }, as: 'kind' },
        children: [
          {
            type: '$if',
            props: {
              condition: { $: ADMINISTERS },
              then: chip({
                label: { $: 'kind.name' },
                icon: { $: "kind.icon ? kind.icon : 'user'" },
                hint: { $: "'Edit ' + kind.name" },
                onClick: { $setLocal: 'editInvolvementTypeSlug', value: { $: 'kind.slug' } },
              }),
              else: chip({ label: { $: 'kind.name' }, icon: { $: "kind.icon ? kind.icon : 'user'" } }),
            },
          },
        ],
      },
      addChip('Add a way to take part', { $setLocal: 'createInvolvementTypeOpen', value: true }),
    ]),
    createInvolvementTypeModal,
    editInvolvementTypeModal,
  ],
});

/** What a reaction is, behind its chip: what it means, how it is given and counted, and retiring it. */
const reactionCard: SchemaNode[] = [
  words([{ $: 'signalType.name' }], { fontSize: '200', fontWeight: 'semibold' }),
  {
    type: '$if',
    props: {
      condition: { $: 'signalType.description' },
      then: words([{ $: 'signalType.description' }], { fontSize: '100', color: 'text-muted', lineHeight: '1.45' }),
    },
  },
  words([{ $: "'Given as a ' + signalType.mode + ', added up as a ' + signalType.aggregate" }], {
    fontSize: '100',
    color: 'text-faint',
  }),
  adminOnly({
    type: 'we-button',
    props: {
      variant: 'ghost',
      size: 'sm',
      alignSelf: 'start',
      onClick: {
        $invoke: 'ops.core.setSignalTypeRetired',
        args: [{ $: '{ slug: signalType.slug, retired: !signalType.retired }' }],
      },
    },
    children: [
      {
        type: 'we-icon',
        props: { name: { $: "signalType.retired ? 'arrow-counter-clockwise' : 'archive'" }, size: 'xs' },
      },
      { $: "signalType.retired ? 'Bring it back' : 'Retire it'" },
    ],
  }),
];

const reactionsCard: SchemaNode = panelCard({
  title: 'Reactions',
  sub: 'What a reaction means here.',
  children: [
    chipRow([
      {
        type: '$each',
        props: { items: { $: 'local.howSignalTypes.filter(s, !s.retired)' }, as: 'signalType' },
        children: [
          chipWithCard(
            { label: { $: 'signalType.name' }, icon: { $: "signalType.icon ? signalType.icon : 'heart'" } },
            reactionCard,
          ),
        ],
      },
      addChip('Add a reaction', { $setLocal: 'createSignalTypeOpen', value: true }),
    ]),
    createSignalTypeModal({
      open: { $: 'local.createSignalTypeOpen' },
      close: { $setLocal: 'createSignalTypeOpen', value: false },
    }),
  ],
});

/** A topic, behind its chip: what counts as it, and removing it. */
const topicCard: SchemaNode[] = [
  words([{ $: 'topic.name' }], { fontSize: '200', fontWeight: 'semibold' }),
  words([{ $: "topic.description ? topic.description : 'No line yet on what counts as this topic.'" }], {
    fontSize: '100',
    color: 'text-muted',
    lineHeight: '1.45',
  }),
  // No question of its own: the host asks before any delete a template runs.
  adminOnly({
    type: 'we-button',
    props: {
      variant: 'ghost',
      size: 'sm',
      alignSelf: 'start',
      color: 'danger-text',
      onClick: { $invoke: 'record.delete', args: ['Topic', { $: 'topic.id' }] },
    },
    children: [{ type: 'we-icon', props: { name: 'trash', size: 'xs' } }, 'Delete this topic'],
  }),
];

/** A topic's dot: the colour it was given, else a quiet one. */
const TOPIC_DOT = chosenMark('topic.color');

/** The connections people can name, as a sentence: “came out of”, “blocks”. */
const CONNECTIONS =
  "count(local.howConnectionKinds) ? join(local.howConnectionKinds.map(k, '“' + k.name + '”'), ', ') : 'None named yet'";

const connectionsList: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'local.connectionsOpen' },
    then: {
      type: 'Column',
      props: { gap: '0', width: '100%', /* pinned: no family: space after a list */ pb: '200' },
      children: [
        {
          type: '$each',
          props: { items: { $: 'local.howConnectionKinds' }, as: 'kind' },
          children: [connectionKindRow],
        },
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            alignSelf: 'start',
            mt: '200',
            onClick: { $setLocal: 'createRelationshipTypeOpen', value: true },
          },
          children: [{ type: 'we-icon', props: { name: 'plus', size: 'xs' } }, 'Name a kind of connection'],
        },
        createConnectionKindModal,
      ],
    },
  },
};

/** Whether a reply may be replied to: stored as `flat` for one level, anything else branching. */
const THREAD_MODE = "spaceSettings.currentSpace.threadMode == 'flat' ? 'flat' : 'fractal'";

const replyDepth: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: ADMINISTERS },
    then: segmented({
      size: 'sm',
      value: { $: THREAD_MODE },
      onChoose: (mode) => onSpace('setThreadMode', `mode: '${mode}'`),
      options: [
        { value: 'fractal', label: 'Branching' },
        { value: 'flat', label: 'One level' },
      ],
    }),
    else: words([{ $: `${THREAD_MODE} == 'flat' ? 'One level' : 'Branching'` }], {
      fontSize: '100',
      color: 'text-muted',
    }),
  },
};

const topicsCard: SchemaNode = panelCard({
  title: 'Topics',
  children: [
    chipRow([
      {
        type: '$each',
        props: { items: { $: 'local.howTopics' }, as: 'topic' },
        children: [
          {
            type: '$if',
            props: {
              condition: { $: ADMINISTERS },
              then: chipWithCard({ label: { $: 'topic.name' }, dot: { $: TOPIC_DOT } }, topicCard),
              else: chip({ label: { $: 'topic.name' }, dot: { $: TOPIC_DOT } }),
            },
          },
        ],
      },
      addChip('Add a topic', { $setLocal: 'createTopicOpen', value: true }),
    ]),
    createTopicModal,
    { type: 'Column', props: { height: '0.625rem' } },
    settingRow(
      'Connections',
      { $: CONNECTIONS },
      adminOnly({
        type: 'we-button',
        props: {
          variant: 'outline',
          size: 'sm',
          flexShrink: '0',
          'aria-expanded': { $: 'local.connectionsOpen' },
          onClick: { $setLocal: 'connectionsOpen', value: { $: '!local.connectionsOpen' } },
        },
        children: [{ $: "local.connectionsOpen ? 'Done' : 'Edit'" }],
      }),
      false,
    ),
    connectionsList,
    settingRow('Replies to replies', 'How deep a conversation can go.', replyDepth, true),
  ],
});

// ─── As lists ──────────────────────────────────────────────────────────────────

/**
 * A list's heading: its name in the theme's overline, and its one action at the right, quiet — what
 * the record types and the flows are listed under.
 */
function listHead(title: Content, action?: SchemaNode): SchemaNode {
  return {
    type: 'Row',
    props: { ay: 'center', gap: 'related', width: '100%', minHeight: '850' },
    children: [words([title], { variant: 'overline', flex: '1' }), ...(action ? [action] : [])],
  };
}

/** A heading's action: "+ New shape". */
function headAction(label: Content, onClick: SchemaProp, icon = 'plus'): SchemaNode {
  return {
    type: 'we-button',
    props: { variant: 'ghost', size: 'sm', onClick, flexShrink: '0' },
    children: [{ type: 'we-icon', props: { name: icon, size: 'xs' } }, label],
  };
}

/** A record type's name as its display says it, else its own. */
const RT_LABEL = 'recordTypes.displays[rt.name].label ?? rt.name';

/** A record type as a row: its glyph in its kind's colour, its name and its app, and how many there are. */
const recordTypeListRow = (onClick: SchemaProp): SchemaNode =>
  listRow({
    icon: { $: "rt.icon ? rt.icon : 'cube'" },
    iconColor: { $: kindGlyph('rt.name') },
    name: { $: RT_LABEL },
    plain: true,
    aside: { $: `${RT_APP} ? '· ' + ${RT_APP} : ''` },
    end: { $: RECORD_COUNT },
    onClick,
    divided: { $: 'index > 0' },
    label: { $: `'Open ' + (${RT_LABEL})` },
  });

const recordTypesList: SchemaNode = {
  type: 'Column',
  props: { /* pinned: no family: the mock's 14px between a panel's parts */ gap: '350', width: '100%' },
  children: [
    listHead(
      { $: `upper(${RECORD_TYPES_WORD})` },
      {
        type: 'Row',
        props: { gap: 'lines', flexShrink: '0' },
        children: [
          // What other spaces and apps have made, brought in whole.
          {
            type: '$if',
            props: {
              condition: { $: `count(${ADDABLE}) > 0` },
              then: headAction('From the library', { $setLocal: 'howPickerOpen', value: true }, 'books'),
            },
          },
          adminOnly(headAction({ $: `'New ' + ${RECORD_TYPE_WORD}` }, { $invoke: 'shell.openRecordTypeEditor' })),
        ],
      },
    ),
    {
      type: '$if',
      props: {
        condition: { $: `count(${SHOWN_TYPES}) || count(${OTHER_APPS_SHOWN})` },
        then: listCard([
          {
            type: '$each',
            props: { items: { $: SHOWN_TYPES }, as: 'rt' },
            children: [
              // Whoever may change it opens it to change; anybody else opens its records.
              {
                type: '$if',
                props: {
                  condition: { $: ADMINISTERS },
                  then: recordTypeListRow({ $invoke: 'shell.openRecordTypeEditor', args: [{ $: 'rt.id' }] }),
                  else: recordTypeListRow([
                    { $setLocal: 'contentKind', value: { $: 'rt.name' } },
                    { $setLocal: 'area', value: 'content' },
                  ]),
                },
              },
            ],
          },
          otherAppsRows,
        ]),
        else: nothingYet('This space has none of its own yet.'),
      },
    },
  ],
};

/** A flow in a line: "Topic: Raised → Discussing → Resonant · Parked", its side states after the dot. */
const FLOW_LINE = `flow.label + ': ' + join(flow.path.map(s, s.label), ' → ') + (count(flow.side) ? ' · ' + join(flow.side.map(s, s.label), ' · ') : '')`;

const flowListRow: SchemaNode = listRow({
  icon: 'flow-arrow',
  iconColor: { $: `count(flow.entities) ? ${kindGlyph('first(flow.entities)')} : 'text-faint'` },
  name: { $: FLOW_LINE },
  plain: true,
  end: { $: "flow.running > 0 ? flow.running + ' open' : ''" },
  onClick: [{ $setLocal: 'flowState', value: '' }, LOCAL_FLOW.set({ $: 'flow.name' })],
  divided: { $: 'index > 0' },
  label: { $: "'Open ' + flow.label" },
});

const flowsList: SchemaNode = {
  type: 'Column',
  props: { /* pinned: no family: the mock's 14px between a panel's parts */ gap: '350', width: '100%' },
  children: [
    listHead('FLOWS', {
      type: '$if',
      props: {
        condition: { $: CAN_EDIT_FLOWS },
        then: headAction('New flow', { $setLocal: 'newWorkflowOpen', value: true }),
      },
    }),
    {
      type: '$if',
      props: {
        condition: { $: `count(${FLOWS})` },
        then: listCard([{ type: '$each', props: { items: { $: FLOWS }, as: 'flow' }, children: [flowListRow] }]),
        else: nothingYet({
          $: `'No flows yet. A flow says what a ' + lower(${RECORD_WORD}) + ' goes through — talked over, then agreed — and nothing can skip a step.'`,
        }),
      },
    },
  ],
};

/** The rest, each opening where it is kept: the words the space uses, and who may do what. */
const moreList: SchemaNode = listCard([
  listRow({
    icon: 'book-open',
    name: 'Words · reactions, task states, taking part',
    plain: true,
    onClick: { $setLocal: 'howWords', value: true },
    divided: false,
  }),
  listRow({
    icon: 'shield-check',
    name: 'Policy · who may do what',
    plain: true,
    end: 'in People',
    onClick: { $setLocal: 'area', value: 'people' },
  }),
]);

/** The words, opened: the states, the parts people take, what a reaction means, the topics. */
const wordsPage: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', width: '100%' },
  children: [
    {
      type: 'we-button',
      props: { variant: 'ghost', size: 'sm', alignSelf: 'start', onClick: { $setLocal: 'howWords', value: false } },
      children: [{ type: 'we-icon', props: { name: 'arrow-left', size: 'xs' } }, { $: `'All of ' + ${HOW_NAME}` }],
    },
    statesCard,
    takingPartCard,
    reactionsCard,
    topicsCard,
  ],
};

// ─── The area ──────────────────────────────────────────────────────────────────

/** Which app's, and as lists or as the map. */
const viewBar: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', width: '100%' },
  children: [
    // Only where an app brings any: with none installed, everything is the space's own.
    {
      type: '$if',
      props: { condition: { $: 'count(weApp.bundles.installed) > 0' }, then: dnaAppFilter('dnaApp', 'dnaPicked') },
    },
    {
      type: 'Row',
      props: { ax: 'between', ay: 'center', gap: 'peers', width: '100%' },
      children: [
        words([{ $: "local.howView == 'map' ? 'Press a card to open it' : ''" }], {
          fontSize: '100',
          color: 'text-muted',
        }),
        segmented({
          size: 'sm',
          value: { $: 'local.howView' },
          onChoose: (value) => [
            { $setLocal: 'howView', value },
            { $setLocal: 'dnaPicked', value: '' },
          ],
          options: [
            { value: 'list', icon: 'list', label: 'List' },
            { value: 'map', icon: 'graph', label: 'Map' },
          ],
        }),
      ],
    },
  ],
};

/** The map, in what is left of the panel. A flow opens as it does from its row. */
const map: SchemaNode = dnaMap({
  bundle: APP,
  compact: `!(${WIDE})`,
  picked: 'dnaPicked',
  openFlow: (name) => [{ $setLocal: 'flowState', value: '' }, LOCAL_FLOW.set({ $: name })],
  openRecords: (name) => [
    { $setLocal: 'contentKind', value: { $: name } },
    { $setLocal: 'area', value: 'content' },
  ],
  newFlow: { $setLocal: 'newWorkflowOpen', value: true },
});

const intro: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', width: '100%' },
  children: [
    words(
      [
        {
          $: "'What ' + space.name + ' is made of: the kinds of thing it holds, how they move, and the words it uses.'",
        },
      ],
      { fontSize: '150', color: 'text-muted', lineHeight: '1.45' },
    ),
    libraryPickerModal({ shelf: 'recordTypes', title: 'Add to how this space works', openLocal: 'howPickerOpen' }),
  ],
};

/** The space's own records of its own types, for each type's count. */
const HOW_QUERIES = {
  typeStyles: KIND_STYLES_QUERY,
  howRecords: {
    entity: { $: 'recordTypes.spaceDefined.map(t, t.name)' },
    subscribe: true,
    when: { $: 'count(recordTypes.spaceDefined) > 0' },
  },
  howSignalTypes: { entity: 'SignalType', subscribe: true },
  howTopics: { entity: 'Topic', order: { createdAt: 'asc' }, subscribe: true },
  howConnectionKinds: { entity: 'RelationshipType', order: { createdAt: 'asc' }, subscribe: true },
};

const { flow: _opened, workflowEdit: _writing, ...FLOWS_OF_AREA } = FLOWS_LOCALS;

/** The How it works area. Draw it inside the panel's `space` row. */
export const spaceHowSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'space.id == weApp.spaces.currentDataset.id' },
    then: {
      type: 'Column',
      // The map and the flow editor take what is left of the panel (`FILLS`); the lists are as tall as they are.
      props: {
        gap: 'peers',
        width: '100%',
        flex: { $: `local.howView == 'map' || ${FLOW_AS_EDITOR} ? '1' : 'none'` },
        minHeight: '0',
      },
      $queries: HOW_QUERIES,
      $localState: {
        // The opened flow and the one being written are the panel's (`spacePanelBody`), so widening keeps them.
        ...FLOWS_OF_AREA,
        howPickerOpen: { type: 'boolean', initial: false },
        flowFork: { type: 'string', initial: '' },
        // The app the lists and the map show (`dnaAppFilter`), and what is pressed on the map.
        dnaApp: { type: 'string', initial: 'all' },
        dnaPicked: { type: 'string', initial: '' },
        statesEditing: { type: 'boolean', initial: false },
        // The words the space uses, opened from their row.
        howWords: { type: 'boolean', initial: false },
        createTaskStateOpen: { type: 'boolean', initial: false },
        // The state being edited, by slug, and its requirements until Save (`TaskStatesSection`).
        editTaskStateSlug: { type: 'string', initial: '' },
        evidenceTaskStateSlug: { type: 'string', initial: '' },
        editTaskStateEvidence: { type: 'array', initial: [] },
        connectionsOpen: { type: 'boolean', initial: false },
        createSignalTypeOpen: { type: 'boolean', initial: false },
        createRelationshipTypeOpen: { type: 'boolean', initial: false },
        createTopicOpen: { type: 'boolean', initial: false },
        createInvolvementTypeOpen: { type: 'boolean', initial: false },
        editInvolvementTypeSlug: { type: 'string', initial: '' },
      },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'local.flow || local.workflowEdit' },
            then: flowOpenCard,
            else: {
              type: '$if',
              props: {
                condition: { $: "local.howView == 'map'" },
                then: {
                  type: 'Column',
                  props: { gap: 'peers', width: '100%', flex: '1', minHeight: '0' },
                  children: [viewBar, map],
                },
                else: {
                  type: 'Column',
                  props: { gap: 'peers', width: '100%' },
                  children: [
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'local.howWords' },
                        then: wordsPage,
                        else: {
                          type: 'Column',
                          props: {
                            /* pinned: no family: the mock's 14px between a panel's parts */ gap: '350',
                            width: '100%',
                          },
                          children: [intro, viewBar, recordTypesList, flowsList, moreList],
                        },
                      },
                    },
                  ],
                },
              },
            },
          },
        },
        ...workflowModals,
        ...taskStateModals,
      ],
    },
    else: openSpaceFirst,
  },
};
