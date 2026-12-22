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
  FLOWS_LOCALS,
  fromApp,
  inApp,
  KIND_STYLES_QUERY,
  kindDisc,
  kindGlyph,
  LOCAL_FLOW,
  OTHER_APP_CLASS_NAMES,
  segmented,
  workflowModals,
  workflowPane,
} from '@we/template-kit';

import { WIDE } from '../areaPanel.ts';
import { openedFlow } from './flowOpen.ts';
import { flowPath, SPACE_STATES, spaceStatePill, statesBox } from './flowParts.ts';
import { onSpace } from './onSpace.ts';
import { cardRow, panelCard, words } from './panelParts.ts';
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

/** A card's one action at its head: quiet, outlined, with its glyph — "+ New". */
function outlineAction(label: string, icon: string, onClick: SchemaProp): SchemaNode {
  return {
    type: 'we-button',
    props: { variant: 'outline', size: 'sm', onClick, gap: '150', flexShrink: '0' },
    children: [{ type: 'we-icon', props: { name: icon, size: 'xs' } }, label],
  };
}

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
const nothingYet = (text: string): SchemaNode =>
  words([text], {
    fontSize: '100',
    color: 'text-muted',
    /* pinned: no family: empty-note inset */ py: '200',
    px: '150',
  });

// ─── Record types ──────────────────────────────────────────────────────────────

/** The record type a row draws, its fields as drawn: "Title, who, how often, done". */
const FIELDS = 'recordTypes.displays[rt.name].fields';
const FIELDS_SUMMARY = `count(${FIELDS}) ? first(${FIELDS}).label + (count(${FIELDS}) > 1 ? ', ' + join(slice(${FIELDS}, 1).map(f, lower(f.label)), ', ') : '') : (rt.description ?? '')`;

/** How many of them the space holds. */
const RECORD_COUNT = 'count(local.howRecords.filter(r, r.__subjectClass == rt.name))';

/** The app on screen (`dnaAppFilter`): `all`, an installed app's id, or `space`. */
const APP = 'local.dnaApp';

/** Which app a row's record type comes from, where the list shows more than one. */
const RT_APP = fromApp('shapes', APP, 'rt.name');

const recordTypeRow: SchemaNode = cardRow(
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
        bg: { $: kindDisc('rt.name') },
      },
      children: [
        {
          type: 'we-icon',
          props: { name: { $: "rt.icon ? rt.icon : 'cube'" }, size: '450', color: { $: kindGlyph('rt.name') } },
        },
      ],
    },
    {
      type: 'Column',
      props: { gap: 'lines', flex: '1', minWidth: '0' },
      children: [
        {
          type: 'Row',
          props: { gap: '150', ay: 'baseline', minWidth: '0' },
          children: [
            words([{ $: 'rt.name' }], { fontSize: '200', fontWeight: 'semibold', truncate: true }),
            {
              type: '$if',
              props: {
                condition: { $: RT_APP },
                then: words([{ $: `'· ' + ${RT_APP}` }], { fontSize: '100', color: 'text-muted', truncate: true }),
              },
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'count(rt.problems)' },
            then: words([{ $: "join(rt.problems, ' ')" }], {
              fontSize: '100',
              color: 'warning-text',
              lineHeight: '1.4',
            }),
            else: words([{ $: FIELDS_SUMMARY }], { fontSize: '100', color: 'text-muted', truncate: true }),
          },
        },
      ],
    },
    words([{ $: RECORD_COUNT }], {
      fontSize: '100',
      color: 'text-faint',
      minWidth: '22px',
      textAlign: 'right',
      flexShrink: '0',
    }),
    adminOnly({
      type: 'we-button',
      props: {
        variant: 'ghost',
        size: 'sm',
        square: true,
        color: 'text-muted',
        label: { $: "'Edit ' + rt.name" },
        onClick: { $invoke: 'shell.openRecordTypeEditor', args: [{ $: 'rt.id' }] },
      },
      children: [{ type: 'we-icon', props: { name: 'pencil-simple', size: 'xs', color: 'text-muted' } }],
    }),
  ],
  {},
  { $: 'index > 0' },
);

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

const recordTypesCard: SchemaNode = panelCard({
  title: 'Record types',
  sub: 'The kinds of thing this space keeps track of.',
  action: adminOnly(outlineAction('New', 'plus', { $invoke: 'shell.openRecordTypeEditor' })),
  children: [
    {
      type: '$if',
      props: {
        condition: { $: `count(${SHOWN_TYPES}) || count(${OTHER_APPS_SHOWN})` },
        then: {
          type: 'Column',
          props: { gap: '0', width: '100%' },
          children: [
            { type: '$each', props: { items: { $: SHOWN_TYPES }, as: 'rt' }, children: [recordTypeRow] },
            otherAppsRows,
          ],
        },
        else: nothingYet('This space has no record types of its own yet.'),
      },
    },
  ],
});

// ─── Flows ─────────────────────────────────────────────────────────────────────

/** The viewer may write the space's workflows: the kit's own test (`workflows.ts`). */
const CAN_EDIT_FLOWS = 'workflows.workflowsAvailable && spaceSettings.canAdministerCurrentSpace';

/** The flows listed: not put away, and not the task states' own, which the Tasks card draws. */
const FLOWS = `workflows.list.filter(f, !f.archived && f.name != vocabulary.taskFlow && ${inApp('flows', 'local.dnaApp', 'f.name')})`;

/** A kind of record by its entity name, in lower case, as a sentence names it. */
const kindWord = (e: string) => `lower(find(recordTypes.kinds, { value: ${e} }).label ?? ${e})`;

/** How cards move, in words, from a sequence rule. */
const ruleWords = (rule: string) =>
  `(${rule} == 'any' ? ' · cards move to any step' : (${rule} == 'next' ? ' · one step at a time' : (${rule} == 'next-and-back' ? ' · on, or back one' : '')))`;

/** A flow's details, once its definition has been read. */
const DETAILS = 'workflows.details[flow.name]';
const STEPS = `(${DETAILS}.steps ?? flow.steps)`;

/** What a step asks before anything goes in, said once per step that asks. */
const ASKS = `join(${STEPS}.filter(s, count(s.requires) > 0).map(s, s.label + ' needs ' + join(s.requires, ' and ') + ' first.'), ' ')`;

/**
 * A step's tone where no space state has its name: where work ends is done, and any other step after
 * the first is work in hand.
 */
const PATH_TONE = "step.final ? 'success' : (index > 0 ? 'accent' : '')";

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

const flowCard: SchemaNode = flowBox([
  flowTop(
    {
      type: 'we-button',
      props: {
        variant: 'bare',
        fontSize: '200',
        fontWeight: 'semibold',
        color: 'text',
        label: { $: "'Open ' + flow.label" },
        onClick: [{ $setLocal: 'flowState', value: '' }, LOCAL_FLOW.set({ $: 'flow.name' })],
      },
      children: [{ $: 'flow.label' }],
    },
    { $: "flow.running > 0 ? flow.running + ' in progress' : ''" },
  ),
  words(
    [
      {
        $: `(count(flow.entities) ? 'For each ' + join(flow.entities.map(e, ${kindWord('e')}), ' or ') : 'For anything') + ${ruleWords(`${DETAILS}.rule`)}`,
      },
    ],
    { fontSize: '100', color: 'text-muted' },
  ),
  {
    type: 'Column',
    props: { gap: 'related', /* pinned: no family: space above a step path */ pt: '200', pb: '50', width: '100%' },
    children: flowPath('flow', PATH_TONE),
  },
  {
    type: '$if',
    props: {
      condition: { $: `${ASKS} != ''` },
      then: words([{ $: ASKS }], { fontSize: '100', color: 'text-faint', lineHeight: '1.5' }),
    },
  },
]);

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

/** The flows as boxes, with the space's states above them. */
const flowsCard: SchemaNode = panelCard({
  title: 'Flows',
  sub: 'The steps work moves through.',
  action: {
    type: '$if',
    props: {
      condition: { $: CAN_EDIT_FLOWS },
      then: outlineAction('New', 'plus', { $setLocal: 'newWorkflowOpen', value: true }),
    },
  },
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
        { type: '$each', props: { items: { $: FLOWS }, as: 'flow' }, children: [flowCard] },
        tasksCard,
        {
          type: '$if',
          props: {
            condition: { $: `!count(${FLOWS}) && !(${HAS_TASKS})` },
            then: nothingYet(
              'No flows yet. A flow says what a record goes through — talked over, then agreed — and nothing can skip a step.',
            ),
          },
        },
      ],
    },
  ],
});

/** A flow opened, or being written: the panel to itself, as an opened record type has it. */
const flowOpenCard: SchemaNode = panelCard({
  children: [
    {
      type: 'Column',
      props: { gap: 'peers', width: '100%', minWidth: '0' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'local.workflowEdit' },
            then: {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'sm',
                alignSelf: 'start',
                onClick: [{ $setLocal: 'workflowEdit', value: null }, LOCAL_FLOW.set('')],
              },
              children: [{ type: 'we-icon', props: { name: 'arrow-left', size: 'xs' } }, 'All flows'],
            },
          },
        },
        workflowPane(LOCAL_FLOW, undefined, openedFlow()),
      ],
    },
  ],
});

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
          $: "'What ' + space.name + ' keeps track of, and how work moves through it. Everyone sees this — even what the template doesn’t show.'",
        },
      ],
      { fontSize: '0.78125rem', color: 'text-muted', lineHeight: '1.5' },
    ),
    {
      type: '$if',
      props: {
        condition: { $: `count(${ADDABLE}) > 0` },
        then: {
          type: 'we-button',
          props: {
            variant: 'solid',
            size: 'sm',
            alignSelf: 'start',
            gap: '150',
            onClick: { $setLocal: 'howPickerOpen', value: true },
          },
          children: [{ type: 'we-icon', props: { name: 'plus', size: 'xs' } }, 'Add from library'],
        },
      },
    },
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

const { flow: _opened, ...FLOWS_OF_AREA } = FLOWS_LOCALS;

/** The How it works area. Draw it inside the panel's `space` row. */
export const spaceHowSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'space.id == weApp.spaces.currentDataset.id' },
    then: {
      type: 'Column',
      // The map takes what is left of the panel (`FILLS`); the lists are as tall as they are.
      props: { gap: 'peers', width: '100%', flex: { $: "local.howView == 'map' ? '1' : 'none'" }, minHeight: '0' },
      $queries: HOW_QUERIES,
      $localState: {
        // The opened flow is the panel's (`spacePanelBody`), so widening keeps it.
        ...FLOWS_OF_AREA,
        howPickerOpen: { type: 'boolean', initial: false },
        flowFork: { type: 'string', initial: '' },
        // The app the lists and the map show (`dnaAppFilter`), and what is pressed on the map.
        dnaApp: { type: 'string', initial: 'all' },
        dnaPicked: { type: 'string', initial: '' },
        statesEditing: { type: 'boolean', initial: false },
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
                  children: [intro, viewBar, recordTypesCard, flowsCard, takingPartCard, reactionsCard, topicsCard],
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
