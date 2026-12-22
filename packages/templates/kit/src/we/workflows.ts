/**
 * The Workflows page — every workflow in the space, the records going through each, and the editor.
 *
 * A workflow is drawn as lanes: the main line across the top, each branch below it saying where it leaves
 * and whether it rejoins or ends, and any move the rest does not cover listed as an exception. A
 * record going through it is drawn as a **walk** — the steps it has taken, the one it is at, the ones
 * ahead — because a record never branches: it takes one path, whatever the workflow allows.
 *
 * Everything shown is computed by the host (the `workflows` contract: the definition, requirements in
 * words, the walk) and by the `requirements` catalog (`workflowLanes` lays a saved one out as lanes);
 * this file arranges it and names the actions. Which workflow is shown is the page's own
 * state, `local.flow`, mirrored in the address so a link elsewhere can open one.
 *
 * ## The editor
 *
 * The workflow being written is the page's own too: one local, `workflowEdit`, opened with
 * `workflowDraftOpen`, changed one command at a time with `workflowDraftApply` and drawn with
 * `workflowDraftView` (the `requirements` function catalog). Nothing reaches the space until Save,
 * which is the host's (`workflows.save`). An edit that cannot be made leaves the draft as it
 * was and says why (`refused`) rather than half happening, and a form submitting one stays open,
 * holding what was typed, until one is made. While the draft differs from what was saved, leaving the
 * page asks first.
 *
 * ## The task-state workflow
 *
 * Listed, and shown read-only: the board's task states write it (`vocabulary.taskFlow` names it), and
 * tasks move on the board. "Edit in Task states" goes where it is edited.
 */
import { foldingBody, foldingSectionLabel, formModal } from '@we/schema-kit';
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { askLine } from './askLine.ts';
import { CARD_ON_PARAM } from './cardOnParam.ts';
import { KIND_STYLES_QUERY, kindGlyph } from './kindColour.ts';
import { pressCard } from './pressCard.ts';
import { evidenceModal, stepRequirementFields } from './stepRequirements.ts';
import { WORKFLOW, WORKFLOW_LANES, WORKFLOW_MOVES } from './workflowView.ts';

/** The workflow being written, as the page holds it: `null` while nothing is. */
const EDIT = 'local.workflowEdit';

/** The workflow being written, drawn. */
const DRAFT =
  'workflowDraftView({ edit: local.workflowEdit, workflows: workflows.list, capabilities: workflows.capabilities, labels: vocabulary.involvementKinds })';

/**
 * What a page's title says while a new flow is being made, as an expression: the name once the
 * draft has one, "New flow" before it does (the dialog asking for the name included), and empty when
 * no new flow is being made — so the page keeps its own title.
 */
export const NEW_FLOW_TITLE = `(${EDIT} && ${DRAFT}.isNew) ? (${DRAFT}.label ? ${DRAFT}.label : 'New flow') : (local.newWorkflowOpen || navigation.params.new == '1') ? 'New flow' : ''`;

/** Make one change to the workflow being written: `command` is an expression for a `WorkflowCommand`. */
const apply = (command: string): SchemaProp => ({
  $setLocal: 'workflowEdit',
  value: { $: `workflowDraftApply({ edit: ${EDIT}, command: ${command} })` },
});

/**
 * The same change, submitted by a form: the form closes once it is made, and stays open with what was
 * typed when it is refused, saying why.
 */
const submitted = (command: string): Record<string, unknown>[] => [
  apply(command) as Record<string, unknown>,
  { $if: { condition: { $: `!${EDIT}.refused` }, then: [] } },
];

/** Why the last change to the workflow being written was not made, where one was refused. */
const refusal: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${EDIT}.refused` },
    then: { type: 'we-text', props: { variant: 'footnote', color: 'danger' }, children: [{ $: `${EDIT}.refused` }] },
  },
};

/**
 * Where a page keeps which workflow it shows, by name — the page's own state, never the host's: an
 * expression reading it, and the handler that changes it to a value.
 */
export interface FlowChoice {
  read: string;
  set: (value: SchemaProp) => SchemaProp;
}

/** In the page's `local.flow` ({@link FLOWS_LOCALS}): for a page with no address of its own, such as a settings panel. */
export const LOCAL_FLOW: FlowChoice = { read: 'local.flow', set: (value) => ({ $setLocal: 'flow', value }) };

/**
 * In the address, as `?flow=`: so a link from a card, an inspector or a tree row opens one wherever the
 * page is drawn, and Back returns to the one before.
 */
export const ADDRESS_FLOW: FlowChoice = {
  read: 'navigation.params.flow',
  set: (value) => ({ $invoke: 'navigation.setParam', args: ['flow', value, { push: true }] }),
};

/** The workflow shown, drawn. */
const shown = (f: FlowChoice) => WORKFLOW(f.read);
/** The same, laid out as lanes. */
const shownLanes = (f: FlowChoice) => WORKFLOW_LANES(f.read);

/** The space's task-state workflow is the one shown: written by the task states, moved on the board. */
const taskFlowShown = (f: FlowChoice) => `${f.read} == vocabulary.taskFlow`;

/** The viewer may save, archive and delete the space's workflows: whoever administers it. */
const CAN_EDIT = 'workflows.workflowsAvailable && spaceSettings.canAdministerCurrentSpace';

/**
 * The locals the page declares: the workflow being written, which modal is open, and what it is about
 * — and, for a page keeping the workflow it shows itself ({@link LOCAL_FLOW}), which one.
 */
export const FLOWS_LOCALS = {
  flow: { type: 'string', initial: '' },
  workflowEdit: { type: 'object', initial: null },
  newWorkflowOpen: { type: 'boolean', initial: false },
  addStepLane: { type: 'number', initial: -1 },
  addStepAfter: { type: 'string', initial: '' },
  branchFrom: { type: 'string', initial: '' },
  editStep: { type: 'string', initial: '' },
  /** The step the editor's diagram has picked, by name: its pane shows beside the diagram. */
  flowStep: { type: 'string', initial: '' },
  /** How the flow being written is shown: as a diagram, or as its steps in lanes. */
  flowView: { type: 'string', initial: 'diagram' },
  /** What was typed to ask the assistant to change the flow being written. */
  flowAsk: { type: 'string', initial: '' },
  evidenceStep: { type: 'string', initial: '' },
  excFrom: { type: 'string', initial: '' },
  excTo: { type: 'string', initial: '' },
  historyOf: { type: 'string', initial: '' },
  showArchived: { type: 'boolean', initial: false },
  workflowAsGraph: { type: 'boolean', initial: false },
} as const;

const text = (content: string | { $: string }, props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children: [content],
});

const iconButton = (
  icon: string,
  label: string,
  onClick: SchemaProp,
  extra: Record<string, unknown> = {},
): SchemaNode => ({
  type: 'we-tooltip',
  props: { placement: 'top', content: label },
  children: [
    {
      type: 'we-button',
      props: { variant: 'ghost', size: 'sm', square: true, label, onClick, ...extra },
      children: [{ type: 'we-icon', props: { name: icon, size: 'sm' } }],
    },
  ],
});

/** A count or a status word stays on one line; a sentence (`wrap`) wraps inside its chip. */
const chip = (content: string | { $: string }, tone = 'surface-sunken', wrap = false): SchemaNode => ({
  type: 'Row',
  props: { px: '200', py: '100', r: 'full', bg: tone, ay: 'center', gap: 'tight' },
  children: [text(content, { variant: 'footnote', ...(wrap ? {} : { whiteSpace: 'nowrap' }) })],
});

// ─── Lanes ─────────────────────────────────────────────────────────────────────

/** One step, as a card. `editing` adds the controls that change it. */
function stepCard(editing: boolean): SchemaNode {
  return {
    type: 'Column',
    props: {
      gap: 'tight',
      p: '300',
      r: 'surface',
      bg: 'surface-raised',
      border: '1px solid border',
      /*
        One size for every step, so where a lane is is a number of steps along and a number of lanes
        down, and a line can be drawn exactly to a step it joins — see `lanes`. Taller while editing,
        for the controls. What does not fit is cut, each line to one line.
      */
      width: `${STATION}px`,
      height: `${editing ? STATION_H_EDITING : STATION_H}px`,
      overflow: 'hidden',
      flexShrink: '0',
    },
    children: [
      {
        type: 'Row',
        props: { gap: 'related', ay: 'center' },
        children: [
          text({ $: 'step.label' }, { fontWeight: 'semibold', truncate: true }),
          {
            type: '$if',
            props: {
              condition: { $: 'step.final' },
              then: { type: 'we-icon', props: { name: 'flag-checkered', size: 'sm' } },
            },
          },
        ],
      },
      {
        type: '$each',
        props: { items: { $: 'step.requires' }, as: 'need' },
        children: [text({ $: 'need' }, { variant: 'footnote', color: 'text-muted', truncate: true })],
      },
      {
        type: '$if',
        props: {
          condition: { $: 'step.hint' },
          then: text({ $: 'step.hint' }, { variant: 'footnote', color: 'text-faint', truncate: true }),
        },
      },
      {
        // A move nothing else covers, said on the step it leads into — see `exceptions`.
        type: '$if',
        props: {
          condition: { $: 'count(step.alsoFrom ?? [])' },
          then: {
            type: 'Row',
            props: { gap: 'tight', ay: 'center' },
            children: [
              { type: 'we-icon', props: { name: 'arrow-bend-down-right', size: 'xs', color: 'accent-text' } },
              text(
                { $: "`also from ${join(step.alsoFrom, ', ')}`" },
                { variant: 'footnote', color: 'accent-text', truncate: true },
              ),
            ],
          },
        },
      },
      ...(editing
        ? [
            {
              type: 'Row',
              props: { gap: 'tight', wrap: true },
              children: [
                iconButton('arrow-left', 'Earlier', apply("{ op: 'moveStep', name: step.name, by: -1 }")),
                iconButton('arrow-right', 'Later', apply("{ op: 'moveStep', name: step.name, by: 1 }")),
                iconButton('plus', 'Add a step after this one', [
                  { $setLocal: 'addStepLane', value: { $: 'lane.index' } },
                  { $setLocal: 'addStepAfter', value: { $: 'step.name' } },
                ]),
                iconButton('git-branch', 'Branch from here', { $setLocal: 'branchFrom', value: { $: 'step.name' } }),
                iconButton('pencil-simple', 'Edit this step', { $setLocal: 'editStep', value: { $: 'step.name' } }),
                iconButton('trash', 'Remove this step', apply("{ op: 'removeStep', name: step.name }")),
              ],
            } satisfies SchemaNode,
          ]
        : []),
    ],
  };
}

/** A step's width, the line between two, and the two together: one step along the line. */
const STATION = 180;
/** A step's height, reading and editing. */
const STATION_H = 112;
const STATION_H_EDITING = 176;
const LINK = 48;
const PITCH = STATION + LINK;
/** How far down a step its line runs — level with its name — and the gap between one lane and the next. */
const MID = 22;
const LANE_GAP = 32;
const LINE = '3px solid accent';

/** The line between two steps on a lane. */
const link: SchemaNode = {
  type: 'we-divider',
  props: { width: `${LINK}px`, thickness: '3px', color: 'accent', mt: `${MID - 1}px`, flexShrink: '0' },
};

/**
 * Every lane of a workflow, as lines on a map — `source` is the workflow shown or the one being written.
 *
 * The main line across the top, and each branch under it, joined to the step it leaves by a line that
 * drops from that step's foot and turns into the branch's first. A branch that rejoins further along
 * climbs back up into the foot of the step it rejoins at; one that rejoins earlier says where. A move no
 * lane covers is said on the step it leads into ("also from Draft").
 *
 * Every step is one size and every lane one height, so a step's place is a number of steps along
 * (`lane.column`) and of lanes down (`lane.index`), and a line is drawn exactly to the step it joins —
 * through the lanes in between, behind their steps — whatever is written on the steps. The lanes scroll
 * sideways rather than wrap, which would move a branch out from under its step.
 */
function lanes(source: string, editing: boolean): SchemaNode {
  const height = editing ? STATION_H_EDITING : STATION_H;
  const pitch = height + LANE_GAP;
  /** How far above this lane's top a step on lane `other` ends, as the top of a line climbing to it. */
  const climb = (other: string) => `${height} - (lane.index - ${other}) * ${pitch}`;
  /** A line climbing to a step on another lane, turning at this lane's line — `side` is the turn's corner. */
  const climber = (other: string, width: string, side: 'left' | 'right'): SchemaNode => ({
    type: 'Column',
    props: {
      width: { $: width },
      mt: { $: `\`\${${climb(other)}}px\`` },
      height: { $: `\`\${${MID + 1} - (${climb(other)})}px\`` },
      ...(side === 'left' ? { borderLeft: LINE, rbl: '500' } : { borderRight: LINE, rbr: '500' }),
      borderBottom: LINE,
      flexShrink: '0',
      // Behind the steps of the lanes it passes, so it reads as running under them to the one it joins.
      position: 'relative',
      zIndex: -1,
    },
  });
  return {
    type: 'Column',
    // Its own stacking context, so the climbing lines can go behind the steps and not behind the page.
    props: {
      gap: `${LANE_GAP}px`,
      width: '100%',
      overflowX: 'auto',
      /* pinned: room under the scroller's content */ pb: '200',
      pt: '100',
      position: 'relative',
      zIndex: 0,
    },
    children: [
      {
        type: '$each',
        props: { items: { $: `${source}.lanes` }, as: 'lane' },
        children: [
          {
            type: 'Row',
            props: { ay: 'start', gap: '0', height: `${height}px` },
            children: [
              {
                type: '$if',
                props: {
                  condition: { $: '!lane.main && lane.leavesLane >= 0' },
                  then: {
                    type: 'Row',
                    props: { ay: 'start', gap: '0', flexShrink: '0' },
                    children: [
                      {
                        type: 'Row',
                        props: {
                          width: { $: `\`\${(lane.column - 1) * ${PITCH} + ${STATION / 2}}px\`` },
                          flexShrink: '0',
                        },
                      },
                      climber('lane.leavesLane', `'${PITCH - STATION / 2}px'`, 'left'),
                    ],
                  },
                },
              },
              {
                type: '$each',
                props: { items: { $: 'lane.steps' }, as: 'step' },
                children: [
                  {
                    type: 'Row',
                    props: { ay: 'start', gap: '0', flexShrink: '0' },
                    children: [
                      { type: '$if', props: { condition: { $: 'index > 0' }, then: link } },
                      stepCard(editing),
                    ],
                  },
                ],
              },
              {
                type: '$if',
                props: {
                  condition: { $: '!lane.main && lane.rejoinsLane >= 0 && lane.rejoinsColumn > lane.lastColumn' },
                  then: climber(
                    'lane.rejoinsLane',
                    `\`\${(lane.rejoinsColumn - lane.lastColumn) * ${PITCH} - ${STATION / 2}}px\``,
                    'right',
                  ),
                },
              },
              {
                // Rejoining at or before where it is: no line can climb back, so it says where.
                type: '$if',
                props: {
                  condition: { $: '!lane.main && lane.rejoins && lane.rejoinsColumn <= lane.lastColumn' },
                  then: {
                    type: 'Row',
                    props: { gap: 'tight', ay: 'center', mt: `${MID - 10}px`, ml: '200', flexShrink: '0' },
                    children: [
                      { type: 'we-icon', props: { name: 'arrow-bend-left-up', size: 'sm', color: 'accent-text' } },
                      text({ $: '`back to ${lane.rejoinsLabel}`' }, { variant: 'footnote', color: 'text-muted' }),
                    ],
                  },
                },
              },
              ...(editing
                ? [
                    {
                      // On the lane's own row, so every lane stays one height and the lines meet.
                      type: 'Row',
                      props: { gap: 'related', ay: 'center', mt: `${MID - 14}px`, ml: '300', flexShrink: '0' },
                      children: [
                        iconButton('plus', 'Add a step to the start of this line', [
                          { $setLocal: 'addStepLane', value: { $: 'lane.index' } },
                          { $setLocal: 'addStepAfter', value: '' },
                        ]),
                        {
                          type: '$if',
                          props: {
                            condition: { $: '!lane.main' },
                            then: {
                              type: 'we-select',
                              props: {
                                fit: true,
                                size: 'sm',
                                value: { $: 'lane.rejoins' },
                                options: {
                                  $: `distinct([{ label: 'Ends here', value: '' }], ${source}.steps.map(s, { label: 'Rejoins at ' + s.label, value: s.name }))`,
                                },
                                onChange: apply("{ op: 'setBranchEnd', lane: lane.index, rejoins: event.detail }"),
                              },
                            },
                          },
                        },
                      ],
                    } satisfies SchemaNode,
                  ]
                : []),
            ],
          },
        ],
      },
    ],
  };
}

/** The moves nothing else covers. */
function exceptions(source: string, editing: boolean): SchemaNode {
  return {
    type: 'Column',
    props: { gap: 'related' },
    children: [
      {
        type: '$if',
        props: {
          condition: { $: `count(${source}.exceptions) || ${editing}` },
          then: text('Other next steps', { variant: 'label', color: 'text-muted' }),
        },
      },
      {
        type: '$each',
        props: { items: { $: `${source}.exceptions` }, as: 'move' },
        children: [
          {
            type: 'Row',
            props: { gap: 'related', ay: 'center' },
            children: [
              text({ $: '`${move.fromLabel} → ${move.toLabel}`' }, { variant: 'footnote' }),
              ...(editing
                ? [
                    iconButton(
                      'x',
                      'Remove this next step',
                      apply("{ op: 'removeException', from: move.from, to: move.to }"),
                    ),
                  ]
                : []),
            ],
          },
        ],
      },
      ...(editing
        ? [
            {
              type: 'Row',
              props: { gap: 'related', ay: 'center', wrap: true },
              children: [
                {
                  type: 'we-select',
                  props: {
                    fit: true,
                    size: 'sm',
                    placeholder: 'From',
                    value: { $: 'local.excFrom' },
                    options: { $: `${source}.steps.map(s, { label: s.label, value: s.name })` },
                    onChange: { $setLocal: 'excFrom', value: { $: 'event.detail' } },
                  },
                },
                { type: 'we-icon', props: { name: 'arrow-right', size: 'sm' } },
                {
                  type: 'we-select',
                  props: {
                    fit: true,
                    size: 'sm',
                    placeholder: 'To',
                    value: { $: 'local.excTo' },
                    options: { $: `${source}.steps.map(s, { label: s.label, value: s.name })` },
                    onChange: { $setLocal: 'excTo', value: { $: 'event.detail' } },
                  },
                },
                {
                  type: 'we-button',
                  props: {
                    size: 'sm',
                    variant: 'soft',
                    disabled: { $: '!local.excFrom || !local.excTo' },
                    onClick: [
                      apply("{ op: 'addException', from: local.excFrom, to: local.excTo }"),
                      { $setLocal: 'excFrom', value: '' },
                      { $setLocal: 'excTo', value: '' },
                    ],
                  },
                  children: [text('Add next step')],
                },
              ],
            } satisfies SchemaNode,
          ]
        : []),
    ],
  };
}

/** The sequence rule of a workflow, in a sentence. */
const ruleWords = (source: string) =>
  `${source}.rule == 'any' ? 'Any step can move to any other.' : ${source}.rule == 'next-and-back' ? 'Each step moves on to the next, or back to the one before.' : 'Each step moves on to the next.'`;

// ─── Records ───────────────────────────────────────────────────────────────────

/**
 * A record's walk, as a stepper.
 *
 * A track joins the steps and fills with the accent as far as the record has got: the segment before
 * a step is filled when the record has reached that step. Without it the steps read as a row of
 * unrelated words rather than one path.
 */
const walk: SchemaNode = {
  type: 'Row',
  props: { gap: 'tight', ay: 'center', wrap: true },
  children: [
    {
      type: '$each',
      props: { items: { $: 'rec.walk' }, as: 'step' },
      children: [
        {
          type: 'Row',
          props: { gap: 'tight', ay: 'center' },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: 'index > 0' },
                // A divider rather than a sized box: a Row keeps a height of its own and drew an oval.
                then: {
                  type: 'we-divider',
                  props: {
                    width: '24px',
                    thickness: '3px',
                    color: { $: "step.at == 'ahead' ? 'border' : 'accent'" },
                  },
                },
              },
            },
            {
              type: 'we-icon',
              props: {
                size: 'sm',
                name: { $: "step.at == 'done' ? 'check-circle' : step.at == 'current' ? 'record' : 'circle'" },
                weight: { $: "step.at == 'ahead' ? 'regular' : 'fill'" },
                color: { $: "step.at == 'ahead' ? 'text-faint' : 'accent-text'" },
              },
            },
            text(
              { $: 'step.label' },
              {
                variant: 'footnote',
                fontWeight: { $: "step.at == 'current' ? 'semibold' : 'normal'" },
                color: { $: "step.at == 'ahead' ? 'text-faint' : 'text'" },
              },
            ),
          ],
        },
      ],
    },
  ],
};

/** Who agreed to a move, as faces — `step.approvers` are DIDs, and the space's members carry the faces. */
const VOTER_FACES =
  'step.approvers.map(d, { image: find(identity.profiles, { did: d }).avatar, hash: d, initials: find(identity.profiles, { did: d }).name })';
/** The same people as a sentence, for the tooltip over the faces. */
const VOTER_NAMES = "join(step.approvers.map(d, find(identity.profiles, { did: d }).name ?? 'Someone'), ', ')";

/**
 * What has happened to a record: one row per move, saying where it went, who agreed and when.
 *
 * The faces carry the "who" rather than a count, because "by 2 people" is the one thing a person
 * looking at a history wants named. Their names are in the tooltip, where a row has no room for them.
 */
const historyList = (f: FlowChoice): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: 'local.historyOf == rec.record' },
    enterTransition: [
      { type: 'reveal', duration: 250 },
      { type: 'fade', duration: 150 },
    ],
    then: {
      type: 'Column',
      props: { gap: 'related', /* pinned: indent of nested content */ pl: '400' },
      children: [
        {
          type: '$each',
          props: { items: { $: `${WORKFLOW_MOVES(f.read, 'rec.record')} ?? []` }, as: 'step' },
          children: [
            {
              type: 'Row',
              props: { gap: 'peers', ay: 'center', wrap: true },
              children: [
                text({ $: '`${step.fromLabel} → ${step.toLabel}`' }, { variant: 'footnote' }),
                {
                  type: 'we-tooltip',
                  props: { placement: 'top', content: { $: `'Agreed by ' + ${VOTER_NAMES}` } },
                  children: [
                    {
                      type: 'AvatarStack',
                      props: { avatars: { $: VOTER_FACES }, size: 'xs', max: 5 },
                    },
                  ],
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: 'step.when' },
                    then: {
                      type: 'we-timestamp',
                      props: { value: { $: 'step.when' }, relative: true, color: 'text-faint', fontSize: '100' },
                    },
                  },
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: 'count(step.evidence) || step.note' },
                    then: text(
                      {
                        $: "`${count(step.evidence) ? `${count(step.evidence)} cited` : ''}${count(step.evidence) && step.note ? ' · ' : ''}${step.note ? `“${step.note}”` : ''}`",
                      },
                      { variant: 'footnote', color: 'text-muted' },
                    ),
                  },
                },
              ],
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: `!count(${WORKFLOW_MOVES(f.read, 'rec.record')} ?? [])` },
            then: text('Nothing has moved it yet.', { variant: 'footnote', color: 'text-faint' }),
          },
        },
      ],
    },
  },
});

/** The record of the shown workflow that the address names (`card`), as a list of one or none. */
const OPEN_RECORD = (f: FlowChoice) => `(${shown(f)}.records ?? []).filter(r, r.record == navigation.params.card)`;

/** What the record is, which workflow it is going through and where it stands in it. */
const recordName = (f: FlowChoice, open: boolean): SchemaNode => ({
  type: 'Column',
  props: { gap: open ? '100' : '0', ax: 'start' },
  children: [
    text({ $: 'rec.title' }, open ? { variant: 'heading-sm' } : { truncate: true, maxWidth: '360px' }),
    text(
      {
        $: `(rec.kind ? rec.kind + ' in ' : 'In ') + ${shown(f)}.label + (rec.stateLabel ? ' · at ' + rec.stateLabel : '')`,
      },
      { variant: 'footnote', color: 'text-muted', ...(open ? {} : { truncate: true, maxWidth: '360px' }) },
    ),
  ],
});

/**
 * One record going through the open workflow: a row of the "In use" list, which opens the record's
 * own page, or — `open` — that page, with this record and nothing else.
 */
const recordRow = (f: FlowChoice, open = false): SchemaNode => ({
  type: 'Column',
  props: open
    ? { gap: 'group', width: '100%' }
    : { gap: 'related', p: '300', r: 'surface', border: '1px solid border' },
  children: [
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', wrap: true },
      children: [
        open
          ? recordName(f, true)
          : {
              type: 'we-button',
              props: {
                variant: 'bare',
                onClick: [
                  { $invoke: 'navigation.setParam', args: ['card', { $: 'rec.record' }] },
                  // A way in with no canvas to say, as `openRecord` has it.
                  { $invoke: 'navigation.setParam', args: [CARD_ON_PARAM, ''] },
                ],
              },
              children: [recordName(f, false)],
            },
        {
          type: '$if',
          props: {
            condition: { $: 'rec.startedAt' },
            then: {
              type: 'Row',
              props: { gap: 'tight', ay: 'center', flexShrink: '0' },
              children: [
                text('started', { variant: 'footnote', color: 'text-faint' }),
                {
                  type: 'we-timestamp',
                  props: { value: { $: 'rec.startedAt' }, relative: true, color: 'text-faint', fontSize: '100' },
                },
              ],
            },
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: 'rec.stalled' },
            then: chip('Stuck: two next steps are agreed, and one must be withdrawn', 'warning-soft', true),
          },
        },
        { type: 'Row', props: { flex: '1' } },
        iconButton('clock-counter-clockwise', 'What has happened to it', [
          { $invoke: 'workflows.loadMoves', args: [{ $: f.read }, { $: 'rec.record' }] },
          { $setLocal: 'historyOf', value: { $: "local.historyOf == rec.record ? '' : rec.record" } },
        ]),
      ],
    },
    walk,
    {
      type: '$each',
      props: { items: { $: 'rec.waiting' }, as: 'move' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center', wrap: true },
          children: [
            text(
              { $: '`Asked to move to ${move.toLabel} · ${count(move.approvers)} of ${move.needs}`' },
              { variant: 'footnote' },
            ),
            {
              type: '$if',
              props: {
                condition: { $: `!(${taskFlowShown(f)})` },
                then: {
                  type: '$if',
                  props: {
                    condition: { $: 'move.mine' },
                    then: {
                      type: 'we-button',
                      props: {
                        size: 'sm',
                        variant: 'ghost',
                        onClick: {
                          $invoke: 'workflows.withdraw',
                          args: [{ $: f.read }, { $: 'rec.record' }],
                        },
                      },
                      children: [text('Withdraw')],
                    },
                    else: {
                      type: 'we-button',
                      props: {
                        size: 'sm',
                        variant: 'soft',
                        onClick: {
                          $invoke: 'workflows.move',
                          args: [{ $: f.read }, { $: 'rec.record' }, { $: 'move.to' }],
                        },
                      },
                      children: [text('Agree')],
                    },
                  },
                },
              },
            },
          ],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: `!(${taskFlowShown(f)}) && count(rec.next)` },
        then: {
          type: 'Row',
          props: { gap: 'related', ay: 'center', wrap: true },
          children: [
            text('Next step', { variant: 'footnote', color: 'text-muted' }),
            {
              type: '$each',
              props: { items: { $: 'rec.next' }, as: 'to' },
              children: [
                {
                  type: 'we-button',
                  props: {
                    size: 'sm',
                    variant: 'ghost',
                    onClick: {
                      $invoke: 'workflows.move',
                      args: [{ $: f.read }, { $: 'rec.record' }, { $: 'to.name' }],
                    },
                  },
                  children: [text({ $: 'to.label' })],
                },
              ],
            },
          ],
        },
      },
    },
    historyList(f),
  ],
});

// ─── The open workflow ─────────────────────────────────────────────────────────────

/**
 * What can be done to the shown workflow, as buttons for its header: edit it, archive or bring it
 * back, delete it while nothing is going through it — and for the task states', where they are edited.
 */
export const workflowActions = (f: FlowChoice): SchemaNode[] => [
  {
    type: '$if',
    props: {
      // The task states are written in the host's space settings, where it has them (`shell`).
      condition: { $: `shell && (${taskFlowShown(f)})` },
      then: {
        type: 'we-button',
        props: {
          size: 'sm',
          variant: 'soft',
          onClick: { $invoke: 'shell.openSpaceSettings', args: ['vocabulary'] },
        },
        children: [text('Edit in Task states')],
      },
    },
  },
  {
    type: '$if',
    props: {
      condition: { $: `${CAN_EDIT} && !(${taskFlowShown(f)})` },
      then: {
        type: 'Row',
        props: { gap: 'related' },
        children: [
          {
            type: '$if',
            props: {
              // Only one that reads back as lanes is written as lanes.
              condition: { $: `${shown(f)}.editable && ${shownLanes(f)}.fits` },
              then: {
                type: 'we-button',
                props: {
                  size: 'sm',
                  variant: 'soft',
                  onClick: {
                    $setLocal: 'workflowEdit',
                    value: { $: `workflowDraftOpen({ definition: ${shown(f)}.definition })` },
                  },
                },
                children: [text('Edit')],
              },
            },
          },
          {
            type: 'we-button',
            props: {
              size: 'sm',
              variant: 'ghost',
              onClick: {
                $invoke: 'ops.core.setWorkflowArchived',
                args: [
                  {
                    $: `{ space: spaceSettings.currentSpace.id, workflow: ${f.read}, archived: !${shown(f)}.archived }`,
                  },
                ],
              },
            },
            children: [text({ $: `${shown(f)}.archived ? 'Bring back' : 'Archive'` })],
          },
          {
            type: '$if',
            props: {
              // Only once the records are read: before then the count is 0 for every workflow,
              // and Delete showed for a moment on one that had records.
              condition: { $: `answered(${shown(f)}.recordsStatus) && !count(${shown(f)}.records)` },
              then: {
                type: 'we-button',
                props: {
                  size: 'sm',
                  variant: 'ghost',
                  onClick: {
                    $invoke: 'workflows.remove',
                    args: [{ $: f.read }],
                    onSuccess: [f.set('')],
                  },
                },
                children: [text('Delete')],
              },
            },
          },
        ],
      },
    },
  },
];

const openHeader = (f: FlowChoice): SchemaNode => ({
  type: 'Column',
  props: { gap: 'related' },
  children: [
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', wrap: true },
      children: [
        text({ $: `${shown(f)}.label` }, { variant: 'heading-sm' }),
        { type: '$if', props: { condition: { $: `${shown(f)}.archived` }, then: chip('Archived') } },
        { type: 'Row', props: { flex: '1' } },
        ...workflowActions(f),
      ],
    },
    {
      type: '$if',
      props: { condition: { $: `${shown(f)}.hint` }, then: text({ $: `${shown(f)}.hint` }, { color: 'text-muted' }) },
    },
    text({ $: ruleWords(shown(f)) }, { variant: 'footnote', color: 'text-muted' }),
    {
      type: '$if',
      props: {
        condition: { $: `!${shownLanes(f)}.fits` },
        then: text(
          'This flow was not written as lines, so it is shown as one line of steps with every other next step listed below it.',
          {
            variant: 'footnote',
            color: 'text-faint',
          },
        ),
      },
    },
  ],
});

/** The shown workflow's steps and moves, as `workflows.list` holds them once its definition is read. */
const shownDefinition = (f: FlowChoice) => `workflows.list.find(w, w.name == ${f.read})`;

/**
 * The open workflow as a graph: one node per step, a line per move, laid out as a tree from the first.
 *
 * Read-only, and a second way of looking rather than a second editor: lanes are where a workflow is
 * written. What a graph shows that lanes do not is a workflow that does not fit them — one written by
 * another app, all moves and no line — and the shape of the wiring at a glance.
 */
const workflowGraph = (f: FlowChoice): SchemaNode => ({
  type: 'Column',
  props: { width: '100%', height: '480px', r: 'surface', border: '1px solid border', overflow: 'hidden' },
  children: [
    {
      type: 'GraphView',
      props: {
        seeds: {
          literal: true,
          nodes: {
            /*
              From the open workflow's own steps, which say what entering each takes and what it means — the
              same lines a step's card carries in the lanes. The list's steps carried only their names.
            */
            $: `(${shown(f)}.steps ?? []).map(s, { id: 'step:' + s.name, kind: 'cluster', type: 'workflow-step', label: s.label + (count(s.requires) ? '\\n' + join(s.requires, '\\n') : '') + (s.hint ? '\\n' + s.hint : ''), data: { final: s.final } })`,
          },
          edges: {
            $: `(${shownDefinition(f)}.moves ?? []).map(m, { id: m.from + '>' + m.to, source: 'step:' + m.from, target: 'step:' + m.to, type: 'move' })`,
          },
        },
        /*
          Room between steps for the lines to read. The tree's gaps are centre to centre, and at its
          defaults a step sat closer to the next than its own width — overlapping — so a move back or a
          branch had nowhere to go but a sharp bend. A step's width plus 120 along, its height plus 70
          across.
        */
        layout: { type: 'tree', options: { direction: 'right', levelGap: 290, siblingGap: 166 } },
        nodeStyle: [
          { style: { shape: 'card', width: 170, height: 96, color: 'surface-raised' } },
          { when: { 'data.final': true }, style: { borderColor: 'accent-text', borderWidth: 2 } },
        ],
        edgeStyle: [{ style: { color: 'accent-text' } }],
        controls: ['zoom-in', 'zoom-out', 'fit'],
        behaviours: ['pan-zoom'],
      },
    },
  ],
});

/** The records going through the shown workflow, newest first, or what to do to start one. */
export const workflowInUse = (f: FlowChoice): SchemaNode[] => [
  {
    type: 'Row',
    props: { gap: 'related', ay: 'center', wrap: true },
    children: [
      text('In use', { variant: 'label' }),
      chip({ $: `count(${shown(f)}.records)` }),
      {
        type: '$if',
        props: {
          condition: { $: `count(${shown(f)}.records) > 1` },
          then: text('Newest first', { variant: 'footnote', color: 'text-faint' }),
        },
      },
    ],
  },
  {
    type: '$if',
    props: {
      condition: { $: `count(${shown(f)}.records)` },
      then: {
        type: 'Column',
        props: { gap: 'related' },
        children: [
          { type: '$each', props: { items: { $: `${shown(f)}.records` }, as: 'rec' }, children: [recordRow(f)] },
        ],
      },
      else: text(
        {
          $: `${taskFlowShown(f)} ? 'Tasks join this flow the first time somebody moves them on the board.' : 'Nothing yet. Start this flow on a record from its inspector.'`,
        },
        {
          variant: 'footnote',
          color: 'text-faint',
        },
      ),
    },
  },
];

const openWorkflow = (f: FlowChoice): SchemaNode => ({
  type: 'Column',
  props: { gap: 'region', width: '100%' },
  children: [
    openHeader(f),
    {
      type: 'Row',
      props: { gap: 'related' },
      children: [
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: { $: "local.workflowAsGraph ? 'ghost' : 'soft'" },
            onClick: { $setLocal: 'workflowAsGraph', value: false },
          },
          children: [text('Steps')],
        },
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: { $: "local.workflowAsGraph ? 'soft' : 'ghost'" },
            onClick: { $setLocal: 'workflowAsGraph', value: true },
          },
          children: [text('Graph')],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'local.workflowAsGraph' },
        then: workflowGraph(f),
        else: {
          type: 'Column',
          props: { gap: 'region', width: '100%' },
          // The moves no lane covers are said on the steps they lead into; the list is the editor's.
          children: [lanes(shownLanes(f), false)],
        },
      },
    },
    { type: 'we-divider' },
    ...workflowInUse(f),
  ],
});

// ─── The editor ────────────────────────────────────────────────────────────────

/** The kind of record the flow being written is for, as `recordTypes.kinds` names it. */
const DRAFT_KIND = `find(recordTypes.kinds, { value: ${DRAFT}.entities[0] ?? '' })`;

/** The draft's name, what it is for, how it is shown, and Discard and Save. */
const draftHeader = (f: FlowChoice): SchemaNode => ({
  type: 'Row',
  props: { gap: 'peers', ay: 'center', wrap: true },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: `${DRAFT}.isNew` },
        then: {
          type: 'we-input',
          props: {
            size: 'lg',
            label: 'Name',
            placeholder: 'Called…',
            value: { $: `${DRAFT}.label` },
            onChange: apply("{ op: 'setLabel', label: event.detail }"),
          },
        },
        else: text({ $: `${DRAFT}.label` }, { variant: 'heading-md' }),
      },
    },
    {
      type: 'Row',
      props: { gap: 'tight', ay: 'center', px: '200', py: '100', r: 'full', bg: 'surface-sunken' },
      children: [
        { type: 'we-icon', props: { name: { $: `${DRAFT_KIND}.icon ?? 'squares-four'` }, size: 'xs' } },
        text({ $: `'For ' + (${DRAFT_KIND}.label ?? 'any record')` }, { variant: 'footnote', whiteSpace: 'nowrap' }),
      ],
    },
    { type: 'Row', props: { flex: '1' } },
    {
      type: 'Row',
      props: { gap: '0', p: '50', r: 'control', bg: 'surface-sunken' },
      children: [viewTab('diagram', 'flow-arrow', 'Diagram'), viewTab('steps', 'rows', 'Steps')],
    },
    {
      type: '$if',
      props: {
        condition: { $: `${DRAFT}.dirty` },
        then: {
          type: 'Row',
          props: { gap: 'tight', ay: 'center' },
          children: [
            { type: 'Column', props: { width: '0.5rem', height: '0.5rem', r: 'full', bg: 'warning' } },
            text(
              { $: `${DRAFT}.isNew ? 'Not saved yet' : 'Changes not saved'` },
              { variant: 'footnote', color: 'text-muted' },
            ),
          ],
        },
      },
    },
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        onClick: [
          { $setLocal: 'workflowEdit', value: null },
          { $setLocal: 'flowStep', value: '' },
        ],
      },
      children: [text({ $: `${DRAFT}.isNew ? 'Cancel' : 'Discard'` })],
    },
    {
      type: 'we-button',
      props: {
        variant: 'solid',
        disabled: { $: `count(${DRAFT}.problems) > 0 || !${DRAFT}.dirty` },
        onClick: {
          $invoke: 'workflows.save',
          args: [{ $: `workflowDefinition({ edit: ${EDIT} })` }, { $: `${DRAFT}.isNew` }],
          // The workflow saved is the one shown: a new one's name is made from its label.
          onSuccess: [
            { $setLocal: 'workflowEdit', value: null },
            { $setLocal: 'flowStep', value: '' },
            f.set({ $: 'result' }),
          ],
        },
      },
      children: [text('Save')],
    },
  ],
});

/** One of the two ways the draft is shown. */
function viewTab(view: string, icon: string, words: string): SchemaNode {
  return {
    type: 'we-button',
    props: {
      size: 'sm',
      variant: { $: `local.flowView == '${view}' ? 'soft' : 'ghost'` },
      onClick: { $setLocal: 'flowView', value: view },
    },
    children: [{ type: 'we-icon', props: { name: icon, size: 'sm' } }, words],
  };
}

/** What the flow is for, what it moves, how steps move, and what a backend would refuse. */
const flowSettings: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  children: [
    {
      type: 'we-input',
      props: {
        label: 'What it is for',
        value: { $: `${DRAFT}.hint` },
        onChange: apply("{ op: 'setHint', hint: event.detail }"),
      },
    },
    {
      type: 'Row',
      props: { gap: 'peers', wrap: true },
      children: [
        {
          type: 'we-form-field',
          props: { label: 'For' },
          children: [
            {
              type: 'we-select',
              props: {
                value: { $: `${DRAFT}.entities[0] ?? ''` },
                /*
                  A note and a post are each a collection (`CollectionBlock`), not the text inside one
                  (`TextBlock`), which is what this used to name — so a workflow for "notes and posts" was
                  offered on none of them. "Collections" picked the same records, and goes.
                */
                options: {
                  $: "[{ label: 'Any record', value: '' }, { label: 'Tasks', value: 'TaskBlock' }, { label: 'Notes and posts', value: 'CollectionBlock' }, { label: 'Events', value: 'EventBlock' }]",
                },
                onChange: apply("{ op: 'setEntities', entities: event.detail ? [event.detail] : [] }"),
              },
            },
          ],
        },
        {
          type: 'we-form-field',
          props: { label: 'Steps move' },
          children: [
            {
              type: 'we-select',
              props: {
                value: { $: `${DRAFT}.rule` },
                options: {
                  $: "[{ label: 'On to the next', value: 'next' }, { label: 'On, or back one', value: 'next-and-back' }, { label: 'Anywhere', value: 'any' }]",
                },
                onChange: apply("{ op: 'setRule', rule: event.detail }"),
              },
            },
          ],
        },
      ],
    },
    refusal,
    {
      type: '$each',
      props: { items: { $: `${DRAFT}.problems` }, as: 'problem' },
      children: [text({ $: 'problem' }, { variant: 'footnote', color: 'danger' })],
    },
    {
      // Said where two ends that each ask for agreement sit side by side, on a backend that will not
      // choose between them.
      type: '$if',
      props: {
        condition: { $: "workflows.capabilities.contention == 'stall'" },
        then: text(
          'If two next steps out of one step are both agreed, the record stops there until somebody withdraws — so give the ends of a vote different numbers, or expect to settle a via.',
          { variant: 'footnote', color: 'text-faint' },
        ),
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: "workflows.capabilities.enforcement == 'peers'" },
        then: text(
          'These rules are kept by every member’s app. Somebody running other software could write past them, and nobody else’s screen would show it.',
          { variant: 'footnote', color: 'text-faint' },
        ),
      },
    },
  ],
};

/** The picked step, read out of the draft. */
const PICKED = `${DRAFT}.steps.find(s, s.name == local.flowStep)`;
/** The lane the picked step is on. */
const PICKED_LANE = `${DRAFT}.lanes.find(l, count(l.steps.filter(s, s.name == local.flowStep)) > 0)`;

/*
  The draft as a diagram, drawn as the panel's read view draws a saved flow: a press on a step picks
  it, and its pane opens beside the diagram. The lanes stay where steps are added, moved and branched
  in order; this is where a flow is read at a glance and a step is changed.
*/
/** The draft's step names, in order: where a move goes back up the line, and which step is first. */
const STEP_NAMES = `${DRAFT}.steps.map(s, s.name)`;

/**
 * A chip per step after a start dot, coloured as the panel's read view colours a flow it has no space
 * states for: the first not started, the last done, the rest under way. Dashed where entering it asks
 * for something.
 */
const DIAGRAM_NODES = `concat([{ id: 'start', kind: 'start', label: '' }], ${DRAFT}.steps.map(s, { id: 'step:' + s.name, kind: 'state', label: s.label, data: { name: s.name, color: s.final ? 'success' : (indexOf(${STEP_NAMES}, s.name) == 0 ? 'text-muted' : 'accent'), gated: count(s.requires) > 0 } }))`;

/** A line from the start dot to the first step, and one per move; a move back up the line is a `back`. */
const DIAGRAM_EDGES = `concat(count(${DRAFT}.steps) ? [{ id: 'start>', source: 'start', target: 'step:' + first(${STEP_NAMES}), type: 'start' }] : [], ${DRAFT}.moves.map(m, { id: m.id, source: 'step:' + m.from, target: 'step:' + m.to, type: indexOf(${STEP_NAMES}, m.to) < indexOf(${STEP_NAMES}, m.from) ? 'back' : 'move' }))`;

/** Room to run the diagram across, as the panel's read view decides it; down a narrow panel. */
const DIAGRAM_WIDE = 'surface.width >= 760';

const flowDiagram: SchemaNode = {
  type: 'Column',
  // As tall as there is room for, where the editor fills a panel; never shorter than a flow of a few steps needs.
  props: {
    height: '100%',
    minHeight: '30rem',
    r: 'surface',
    border: '1px solid border',
    bg: 'surface-sunken',
    overflow: 'hidden',
  },
  children: [
    {
      type: 'GraphView',
      props: {
        // The sunken well behind it, under a grid of faint dots, as the map draws its own ground.
        bg: 'transparent',
        backdrop: {
          pattern: 'dots',
          gap: 20,
          size: 1,
          color: 'color-mix(in srgb, var(--we-role-text) 10%, transparent)',
        },
        controlsBar: true,
        seeds: { literal: true, nodes: { $: DIAGRAM_NODES }, edges: { $: DIAGRAM_EDGES } },
        layout: {
          type: 'tree',
          options: {
            direction: { $: `${DIAGRAM_WIDE} ? 'right' : 'down'` },
            levelGap: { $: `${DIAGRAM_WIDE} ? 150 : 80` },
            siblingGap: { $: `${DIAGRAM_WIDE} ? 80 : 150` },
            ports: 'spread',
          },
        },
        nodeStyle: [
          {
            style: {
              shape: 'chip',
              lead: 'dot',
              color: { from: 'data.color' },
              // A pill 40px high, as the editor's steps are drawn to be pressed.
              size: 20,
              radius: 20,
              labelSize: 14,
              labelWeight: 600,
            },
          },
          { when: { 'data.gated': true }, style: { borderStyle: 'dashed' } },
          { when: { kind: 'start' }, style: { shape: 'circle', size: 4, color: 'text-muted' } },
        ],
        edgeStyle: [
          { style: { color: 'text-faint', curve: 'smooth' } },
          // A way back leaves and meets the side, round the line it would otherwise run back along.
          {
            when: { type: 'back' },
            style: {
              sourceAnchor: { $: `${DIAGRAM_WIDE} ? 'n' : 'w'` },
              targetAnchor: { $: `${DIAGRAM_WIDE} ? 'n' : 'w'` },
            },
          },
        ],
        controls: ['zoom-in', 'zoom-out', 'fit'],
        // `pan-zoom` last: it claims a press on the background, which `select` needs to clear the selection.
        behaviours: ['select', 'pan-zoom'],
        // The start dot names no step, and leaves the one picked as it was.
        onNodeClick: { $setLocal: 'flowStep', value: { $: 'event.data.name ?? local.flowStep' } },
        flex: '1',
        minHeight: '0',
      },
    },
    {
      // Changing the flow in words, at the foot of the diagram it changes.
      type: 'Column',
      props: { p: '400', pt: '0' },
      children: [
        askLine({
          words: 'flowAsk',
          placeholder: 'Ask to change this flow — “add a review step before Done”',
          send: [
            {
              $invoke: 'shell.openAssistantWith',
              args: [{ $: `'Change the flow ' + ${DRAFT}.label + ': ' + trim(local.flowAsk)` }],
            },
            { $setLocal: 'flowAsk', value: '' },
          ],
          props: { height: 'var(--we-size-1050)', bg: 'surface', border: '1px solid accent-border' },
        }),
      ],
    },
  ],
};

/** The main line's step names, in order. */
const MAIN_NAMES = `(first(${DRAFT}.lanes).steps ?? []).map(s, s.name)`;
/** What a way on is: the next step along the main line, a way back up the line, or neither. */
const WAY_KIND = `indexOf(${MAIN_NAMES}, move.from) >= 0 && indexOf(${MAIN_NAMES}, move.to) == indexOf(${MAIN_NAMES}, move.from) + 1 ? 'main path' : (indexOf(${STEP_NAMES}, move.to) < indexOf(${STEP_NAMES}, move.from) ? 'back' : '')`;

/** A step under way: a touch of the accent in the raised fill, quieter than the accent's own tint. */
const MID_FILL = 'color-mix(in oklab, var(--we-role-accent) 16%, var(--we-role-surface-raised))';

/**
 * A step as a small pill: a dot and its name, toned by where it sits. `tone` is an expression giving
 * `'done'` for a step that ends the flow, `'mid'` for one under way, or anything else for where it starts.
 */
const stepPill = (label: string | { $: string }, tone: string): SchemaNode => ({
  type: 'Row',
  props: {
    gap: 'tight',
    ay: 'center',
    height: 'var(--we-size-600)',
    px: '200',
    r: 'full',
    bg: {
      $: `(${tone}) == 'done' ? 'success-soft' : ((${tone}) == 'mid' ? '${MID_FILL}' : 'surface-raised')`,
    },
    color: { $: `(${tone}) == 'done' ? 'success' : 'text'` },
    flexShrink: '0',
  },
  children: [
    {
      type: 'Column',
      props: {
        width: 'var(--we-size-175)',
        height: 'var(--we-size-175)',
        r: 'full',
        bg: { $: `(${tone}) == 'done' ? 'success' : ((${tone}) == 'mid' ? 'accent' : 'text-faint')` },
      },
    },
    { type: 'we-text', props: { fontSize: '50', fontWeight: 'semibold', whiteSpace: 'nowrap' }, children: [label] },
  ],
});

/** A small heading in the step pane. */
const paneLabel = (words: string | { $: string }): SchemaNode => text(words, { fontSize: '100', color: 'text-faint' });

/** The pane's own heading: what it is about. */
const paneHead = (words: string): SchemaNode => text(words, { variant: 'overline', color: 'text-muted' });

/** The step picked in the diagram: its name, what being there means, what entering it takes, the ways on. */
const stepPane: SchemaNode = {
  type: 'Column',
  props: { gap: 'group' },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center' },
      children: [
        paneHead('Step'),
        { type: 'Row', props: { flex: '1' } },
        iconButton('x', 'Close the step', { $setLocal: 'flowStep', value: '' }),
      ],
    },
    {
      type: 'we-input',
      props: {
        size: 'lg',
        label: 'Name',
        value: { $: `${PICKED}.label` },
        // Renaming a step renames it in the draft too, so the pane follows it by its new label.
        onChange: [
          apply("{ op: 'renameStep', name: local.flowStep, label: event.detail }"),
          {
            $setLocal: 'flowStep',
            value: { $: `find(${DRAFT}.steps, { label: event.detail }).name ?? local.flowStep` },
          },
        ],
      },
    },
    {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        paneLabel('What it means'),
        {
          type: 'we-input',
          props: {
            placeholder: 'A named person said they will do it.',
            value: { $: `${PICKED}.hint` },
            onChange: apply("{ op: 'setStepHint', name: local.flowStep, hint: event.detail }"),
          },
        },
        text('The interpretation reads this when it places what was said in a call.', {
          variant: 'footnote',
          color: 'text-faint',
        }),
      ],
    },
    {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        paneLabel('Before a record can be here'),
        {
          type: 'Row',
          props: { gap: 'tight', wrap: true, ay: 'center' },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: `count(${PICKED}.requires)` },
                then: {
                  type: '$each',
                  props: { items: { $: `${PICKED}.requires` }, as: 'need' },
                  children: [chip({ $: 'need' }, 'surface-sunken', true)],
                },
                else: text('Anyone can move a record here.', { variant: 'footnote', color: 'text-faint' }),
              },
            },
            {
              type: 'we-button',
              props: {
                size: 'sm',
                variant: 'ghost',
                onClick: { $setLocal: 'editStep', value: { $: 'local.flowStep' } },
              },
              children: [{ type: 'we-icon', props: { name: 'pencil-simple', size: 'sm' } }, 'Change'],
            },
          ],
        },
      ],
    },
    {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        paneLabel({ $: `'Ways on from ' + ${PICKED}.label` }),
        {
          type: 'Column',
          props: { r: 'surface', border: '1px solid border' },
          children: [
            {
              type: '$each',
              props: { items: { $: `${DRAFT}.moves.filter(m, m.from == local.flowStep)` }, as: 'move' },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'related', ay: 'center', p: 'item', borderBottom: '1px solid border' },
                  children: [
                    { type: 'we-icon', props: { name: 'arrow-right', size: 'sm', color: 'text-faint' } },
                    {
                      // The step it goes to, toned as the diagram tones it; pressing it picks that step.
                      type: 'Row',
                      props: {
                        role: 'button',
                        tabindex: 0,
                        cursor: 'pointer',
                        onClick: { $setLocal: 'flowStep', value: { $: 'move.to' } },
                      },
                      children: [
                        stepPill(
                          { $: 'move.toLabel' },
                          `find(${DRAFT}.steps, { name: move.to }).final ? 'done' : (move.to == first(${STEP_NAMES}) ? '' : 'mid')`,
                        ),
                      ],
                    },
                    { type: 'Row', props: { flex: '1' } },
                    {
                      // A way on nothing else makes can be taken away; the rest come from the lanes.
                      type: '$if',
                      props: {
                        condition: {
                          $: `count(${DRAFT}.exceptions.filter(e, e.from == move.from && e.to == move.to))`,
                        },
                        then: iconButton(
                          'x',
                          'Take this way on away',
                          apply("{ op: 'removeException', from: move.from, to: move.to }"),
                        ),
                        else: text({ $: WAY_KIND }, { variant: 'footnote', color: 'text-faint' }),
                      },
                    },
                  ],
                },
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: `!count(${DRAFT}.moves.filter(m, m.from == local.flowStep))` },
                then: {
                  type: 'Row',
                  props: { p: 'item' },
                  children: [text('None: a record here has finished.', { variant: 'footnote', color: 'text-faint' })],
                },
              },
            },
          ],
        },
        {
          type: 'we-select',
          props: {
            size: 'sm',
            placeholder: 'A way on to another step…',
            options: {
              $: `${DRAFT}.steps.filter(s, s.name != local.flowStep).map(s, { label: s.label, value: s.name })`,
            },
            value: '',
            onChange: apply("{ op: 'addException', from: local.flowStep, to: event.detail }"),
          },
        },
      ],
    },
    refusal,
    {
      type: 'Row',
      props: { gap: 'related', wrap: true },
      children: [
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'outline',
            onClick: [
              { $setLocal: 'addStepAfter', value: { $: 'local.flowStep' } },
              { $setLocal: 'addStepLane', value: { $: `${PICKED_LANE}.index ?? 0` } },
            ],
          },
          children: [{ type: 'we-icon', props: { name: 'plus', size: 'sm' } }, 'A step after this'],
        },
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'outline',
            onClick: { $setLocal: 'branchFrom', value: { $: 'local.flowStep' } },
          },
          children: [{ type: 'we-icon', props: { name: 'git-branch', size: 'sm' } }, 'A branch from here'],
        },
        { type: 'Row', props: { flex: '1' } },
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'ghost',
            color: 'danger',
            onClick: [apply("{ op: 'removeStep', name: local.flowStep }"), { $setLocal: 'flowStep', value: '' }],
          },
          children: [{ type: 'we-icon', props: { name: 'trash', size: 'sm' } }, 'Remove'],
        },
      ],
    },
  ],
};

/** Beside the diagram: the picked step, or the flow's own settings while none is. */
const draftPane: SchemaNode = {
  type: 'Column',
  props: {
    flex: '0 1 22rem',
    minWidth: '17rem',
    /* pinned: no family: the mock's inspector */ gap: '350',
    /* pinned: no family: the mock's inspector */ p: '350',
    r: 'surface',
    border: '1px solid border',
    bg: 'surface',
    overflowY: 'auto',
  },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: PICKED },
        then: stepPane,
        else: {
          type: 'Column',
          props: { gap: 'group' },
          children: [
            paneHead('This flow'),
            flowSettings,
            text('Press a step to change it.', { variant: 'footnote', color: 'text-faint' }),
          ],
        },
      },
    },
  ],
};

const draftEditor = (f: FlowChoice): SchemaNode => ({
  type: 'Column',
  // Fills a panel that gives it the height, and grows to its content in one that does not.
  props: { /* pinned: no family: the mock's editor */ gap: '350', width: '100%', flex: '1', minHeight: '0' },
  // Whatever was written is lost with the page, so leaving it asks while there is anything to lose.
  leaveGuard: { when: { $: `${DRAFT}.dirty` }, message: 'This flow is not saved.' },
  children: [
    draftHeader(f),
    {
      type: '$if',
      props: {
        condition: { $: "local.flowView == 'steps'" },
        then: {
          type: 'Column',
          props: { gap: 'region', width: '100%' },
          children: [flowSettings, lanes(DRAFT, true), exceptions(DRAFT, true)],
        },
        else: {
          type: 'Row',
          props: {
            /* pinned: no family: the mock's editor */ gap: '350',
            ay: 'stretch',
            wrap: true,
            width: '100%',
            flex: '1',
            minHeight: '0',
          },
          children: [
            { type: 'Column', props: { flex: '1 1 28rem', minWidth: '0' }, children: [flowDiagram] },
            draftPane,
          ],
        },
      },
    },
  ],
});

// ─── Modals ────────────────────────────────────────────────────────────────────

/** A numbered question of the New flow dialog. */
const question = (n: number, words: string): SchemaNode => ({
  type: 'Row',
  props: { /* pinned: no family: the mock's question line */ gap: '200', ay: 'center' },
  children: [
    {
      type: 'Column',
      props: { width: '1.25rem', height: '1.25rem', r: 'full', ax: 'center', ay: 'center', bg: 'accent-soft' },
      children: [text(String(n), { fontSize: '50', color: 'accent-text' })],
    },
    text(words, { fontSize: '100', color: 'text-faint' }),
  ],
});

/** A question and what answers it, the question close above. */
const asked = (n: number, words: string, answers: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: { /* pinned: no family: the mock's question line */ gap: '150' },
  children: [question(n, words), ...answers],
});

/**
 * A preset's main line of steps, read from the draft it opens, so the pills are what the editor will
 * hold. The main line only: the steps off to the side (rejected, withdrawn) are what any flow can end
 * in, and showing them made every preset look alike.
 */
const presetSteps = (preset: string) =>
  `(first(workflowDraftView({ edit: workflowDraftOpen({ preset: '${preset}', label: 'Preview' }) }).lanes).steps ?? [])`;

/** One way to start: a preset, named, with its steps as pills — or, for one with nothing to show, a line. */
const presetCard = (preset: string, title: string, source: string, instead?: string): SchemaNode =>
  pressCard(
    `local.workflowPreset == '${preset}'`,
    { $setLocal: 'workflowPreset', value: preset },
    [
      {
        type: 'Row',
        props: { gap: 'related', ay: 'center' },
        children: [
          text(title, { variant: 'title', fontSize: '200', flex: '1', truncate: true }),
          text(source, { fontSize: '100', color: 'text-faint', whiteSpace: 'nowrap' }),
        ],
      },
      instead !== undefined
        ? text(instead, { fontSize: '100', color: 'text-faint' })
        : {
            type: 'Row',
            props: { /* pinned: no family: the mock's pill row */ gap: '100', wrap: true },
            children: [
              {
                type: '$each',
                props: { items: { $: presetSteps(preset) }, as: 'step' },
                children: [
                  stepPill(
                    { $: 'step.label' },
                    `step.final ? 'done' : (step.name == first(${presetSteps(preset)}).name ? '' : 'mid')`,
                  ),
                ],
              },
            ],
          },
    ],
    {
      /* pinned: no family: the mock's start card */ gap: '200',
      /* pinned: no family: the mock's sheet measure */ py: '300',
      px: '350',
    },
  );

/** One kind of record a flow may be for: its glyph in the kind's colour, and a check when chosen. */
const entityCard = (
  selected: string,
  onClick: SchemaProp,
  icon: SchemaProp,
  iconColor: SchemaProp,
  title: string | { $: string },
  sub: string | { $: string },
) =>
  pressCard(selected, onClick, [
    {
      type: 'Row',
      props: {
        /* pinned: no family: the mock's shape card */ gap: '250',
        ay: 'center',
        py: '250',
        /* pinned: no family: the mock's sheet measure */ px: '300',
      },
      children: [
        // The mock's 20px glyph, drawn 23px wide by the icon font it was measured in.
        { type: 'we-icon', props: { name: icon, size: '575', color: iconColor } },
        {
          type: 'Column',
          props: { gap: '0', minWidth: '0', flex: '1' },
          children: [
            { type: 'we-text', props: { variant: 'title', fontSize: '150', truncate: true }, children: [title] },
            { type: 'we-text', props: { fontSize: '100', color: 'text-faint', truncate: true }, children: [sub] },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: selected },
            then: { type: 'we-icon', props: { name: 'check-circle', size: '400', color: 'accent-text' } },
          },
        },
      ],
    },
  ]);

/*
  Open from the page's own +, or from anywhere that goes to the page with `?new=1` — a tree's +, say.
  Read off the address while it holds the param, rather than through a synced local: a local reads
  its param once, when it mounts, and the page is kept alive, so going to `?new=1` a second time
  opened nothing. Closing it takes the param away again.

  Three questions, in the order a person answers them: what moves through it, what it starts from,
  and what it is called. Nothing is saved: it opens the editor on the draft.
*/
const newWorkflowModal: SchemaNode = formModal({
  open: { $: "local.newWorkflowOpen || navigation.params.new == '1'" },
  /*
    One handler rather than a list: `we-modal`'s `close` is a prop, not an event, and a list there is
    read as a value, so the ✕ and the backdrop did nothing. A `$if` is a handler and may run a list.
  */
  close: {
    $if: {
      condition: { $: "navigation.params.new == '1'" },
      then: [
        { $invoke: 'navigation.setParam', args: ['new', null] },
        { $setLocal: 'newWorkflowOpen', value: false },
      ],
      else: { $setLocal: 'newWorkflowOpen', value: false },
    },
  },
  title: 'New flow',
  subtitle: { $: "'in ' + spaceSettings.currentSpace.name" },
  size: 'lg',
  // Three kinds to a row, and two ways to start.
  maxWidth: 'min(880px, calc(100dvw - 2rem))',
  localState: {
    workflowLabel: { type: 'string', initial: '' },
    workflowPreset: { type: 'string', initial: 'proposal' },
    workflowEntity: { type: 'string', initial: '' },
    workflowWords: { type: 'string', initial: '' },
  },
  // The space's colours by kind, for the kinds' glyphs.
  queries: { typeStyles: KIND_STYLES_QUERY },
  children: [
    {
      type: 'Column',
      props: { /* pinned: no family: the mock's sheet measure */ gap: '400' },
      children: [
        asked(1, 'What moves through it?', [
          {
            type: 'Grid',
            props: { columns: 3, /* pinned: no family: the mock's sheet measure */ gap: '200' },
            children: [
              entityCard(
                "local.workflowEntity == ''",
                { $setLocal: 'workflowEntity', value: '' },
                'squares-four',
                'accent-text',
                'Any record',
                'Whatever is started on it',
              ),
              {
                type: '$each',
                // The space's own kinds come first in `creatable`, then WE's blocks: two rows, with the two cards beside.
                props: { items: { $: 'slice(recordTypes.creatable, 0, 4)' }, as: 'kind' },
                children: [
                  entityCard(
                    'local.workflowEntity == kind.value',
                    { $setLocal: 'workflowEntity', value: { $: 'kind.value' } },
                    { $: "kind.icon ? kind.icon : 'cube'" },
                    { $: kindGlyph('kind.value') },
                    { $: 'kind.label' },
                    { $: 'kind.group' },
                  ),
                ],
              },
              pressCard(
                'false',
                { $invoke: 'shell.openRecordTypeEditor' },
                [
                  {
                    type: 'Row',
                    props: {
                      gap: '250',
                      ay: 'center',
                      py: '250',
                      /* pinned: no family: the mock's sheet measure */ px: '300',
                      height: '100%',
                    },
                    children: [
                      { type: 'we-icon', props: { name: 'plus', size: '575', color: 'text-muted' } },
                      text('A new kind of record…', { fontSize: '150', color: 'text-muted' }),
                    ],
                  },
                ],
                { bg: 'transparent', border: '1px dashed border' },
              ),
            ],
          },
        ]),
        asked(2, 'Start from', [
          askLine({
            words: 'workflowWords',
            placeholder:
              'Decisions get proposed in a call, need two people to second them, then go to the group for a week…',
            send: [
              { $setLocal: 'newWorkflowOpen', value: false },
              {
                $invoke: 'shell.openAssistantWith',
                args: [{ $: "'Make a flow in this space: ' + trim(local.workflowWords)" }],
              },
            ],
          }),
          {
            type: 'Grid',
            props: { columns: 2, /* pinned: no family: the mock's sheet measure */ gap: '200', mt: '100' },
            children: [
              presetCard('proposal', 'A proposal', 'WE · preset'),
              presetCard('review', 'A review', 'WE · preset'),
              presetCard('blank', 'Blank', 'WE', 'One step, and you draw the rest'),
            ],
          },
        ]),
        {
          type: 'Row',
          props: { gap: '250', ay: 'center' },
          children: [
            question(3, 'Called'),
            {
              type: 'we-input',
              props: {
                flex: '1',
                // Seen as the question beside it; said by this to a reader who cannot see it.
                label: 'Called',
                placeholder: 'Decisions',
                value: { $: 'local.workflowLabel' },
                onInput: { $setLocal: 'workflowLabel', value: { $: 'event.detail' } },
              },
            },
          ],
        },
      ],
    },
  ],
  note: 'Opens in the editor — nothing is saved until you press Save.',
  // It saves nothing, so the close and the backdrop are the way out.
  cancel: false,
  disabled: { $: '!trim(local.workflowLabel)' },
  submitLabel: 'Make the flow',
  submit: [
    {
      $setLocal: 'workflowEdit',
      value: {
        $: 'workflowDraftOpen({ preset: local.workflowPreset, label: trim(local.workflowLabel), entities: local.workflowEntity ? [local.workflowEntity] : [] })',
      },
    },
    { $setLocal: 'flowStep', value: '' },
  ],
});

const addStepModal: SchemaNode = formModal({
  open: { $: 'local.addStepLane >= 0' },
  close: { $setLocal: 'addStepLane', value: -1 },
  title: 'Add a step',
  size: 'sm',
  localState: { stepLabel: { type: 'string', initial: '' } },
  children: [
    {
      type: 'we-input',
      props: {
        label: 'Name',
        value: { $: 'local.stepLabel' },
        onChange: { $setLocal: 'stepLabel', value: { $: 'event.detail' } },
      },
    },
    refusal,
  ],
  disabled: { $: '!local.stepLabel' },
  submitLabel: 'Add',
  submit: submitted("{ op: 'addStep', lane: local.addStepLane, label: local.stepLabel, after: local.addStepAfter }"),
});

const branchModal: SchemaNode = formModal({
  open: { $: 'local.branchFrom' },
  close: { $setLocal: 'branchFrom', value: '' },
  title: 'Branch from here',
  size: 'sm',
  localState: {
    branchLabel: { type: 'string', initial: '' },
    branchRejoins: { type: 'string', initial: '' },
  },
  children: [
    {
      type: 'we-input',
      props: {
        label: 'First step on the branch',
        value: { $: 'local.branchLabel' },
        onChange: { $setLocal: 'branchLabel', value: { $: 'event.detail' } },
      },
    },
    {
      type: 'we-form-field',
      props: { label: 'Afterwards', description: 'More steps can be added to the branch once it exists.' },
      children: [
        {
          type: 'we-select',
          props: {
            value: { $: 'local.branchRejoins' },
            options: {
              $: `distinct([{ label: 'It ends there', value: '' }], ${DRAFT}.steps.map(s, { label: 'It rejoins at ' + s.label, value: s.name }))`,
            },
            onChange: { $setLocal: 'branchRejoins', value: { $: 'event.detail' } },
          },
        },
      ],
    },
    refusal,
  ],
  disabled: { $: '!local.branchLabel' },
  submitLabel: 'Add branch',
  submit: submitted(
    "{ op: 'addBranch', from: local.branchFrom, label: local.branchLabel, rejoins: local.branchRejoins }",
  ),
});

/** The step being edited, read out of the draft's lanes. */
const EDITING = `${DRAFT}.steps.find(s, s.name == local.editStep)`;

const editStepModal: SchemaNode = formModal({
  open: { $: 'local.editStep' },
  close: { $setLocal: 'editStep', value: '' },
  title: 'Edit step',
  size: 'sm',
  localState: {
    stepName: { type: 'string', initial: { $: `${EDITING}.label` } },
    stepHint: { type: 'string', initial: { $: `${EDITING}.hint` } },
    stepApprovals: { type: 'number', initial: { $: `${EDITING}.approvals ?? 1` } },
    stepKind: { type: 'string', initial: { $: `${EDITING}.approverKind ?? ''` } },
  },
  children: [
    {
      type: 'we-input',
      props: {
        label: 'Name',
        value: { $: 'local.stepName' },
        onChange: { $setLocal: 'stepName', value: { $: 'event.detail' } },
      },
    },
    {
      type: 'we-input',
      props: {
        label: 'What being here means',
        value: { $: 'local.stepHint' },
        onChange: { $setLocal: 'stepHint', value: { $: 'event.detail' } },
      },
    },
    // The same fields a task state's form shows — see `stepRequirementFields`.
    ...stepRequirementFields({
      approvals: {
        value: { $: 'local.stepApprovals' },
        onChange: { $setLocal: 'stepApprovals', value: { $: 'event.detail' } },
      },
      kind: { value: { $: 'local.stepKind' }, onChange: { $setLocal: 'stepKind', value: { $: 'event.detail' } } },
      evidence: {
        items: `${EDITING}.evidence ?? []`,
        onRemove: apply("{ op: 'removeEvidence', name: local.editStep, index: index }"),
        onAdd: { $setLocal: 'evidenceStep', value: { $: 'local.editStep' } },
      },
    }),
    refusal,
  ],
  disabled: { $: '!local.stepName' },
  submitLabel: 'Save step',
  submit: submitted(
    "{ op: 'updateStep', name: local.editStep, label: local.stepName, hint: local.stepHint, approvals: local.stepApprovals, kind: local.stepKind }",
  ),
});

const evidenceStepModal: SchemaNode = evidenceModal({
  open: { $: 'local.evidenceStep' },
  close: { $setLocal: 'evidenceStep', value: '' },
  submit: () =>
    submitted(
      "{ op: 'addEvidence', name: local.evidenceStep, entity: local.evidenceEntity, via: local.evidenceVia, min: local.evidenceMin }",
    ),
});

// ─── The list ──────────────────────────────────────────────────────────────────

const workflowButton = (f: FlowChoice): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: { $: `${f.read} == workflow.name && !${EDIT} ? 'soft' : 'ghost'` },
    width: '100%',
    // Choosing another workflow puts the one being written away, as Cancel does.
    onClick: [{ $setLocal: 'workflowEdit', value: null }, f.set({ $: 'workflow.name' })],
  },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', width: '100%' },
      children: [
        {
          type: 'we-icon',
          props: { name: { $: "workflow.name == vocabulary.taskFlow ? 'kanban' : 'flow-arrow'" }, size: 'sm' },
        },
        text({ $: 'workflow.label' }, { truncate: true, flex: '1' }),
        text({ $: 'workflow.records' }, { variant: 'footnote', color: 'text-faint' }),
      ],
    },
  ],
});

/**
 * "New flow", for a page's bar: the Flows page shows one flow at the full width, so the list and its +
 * are not on screen while a flow is open. Opens `newWorkflowOpen`, a local of `FLOWS_LOCALS`.
 */
export const newFlowButton: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: CAN_EDIT },
    then: {
      type: 'we-button',
      props: { size: 'sm', variant: 'soft', onClick: { $setLocal: 'newWorkflowOpen', value: true } },
      children: [{ type: 'we-icon', props: { name: 'plus', size: 'sm' } }, 'New flow'],
    },
  },
};

/** The flows a record can be started on: not put away, and not the task states' own. */
const STARTABLE = 'workflows.list.filter(f, !f.archived && f.name != vocabulary.taskFlow)';
/** The flow chosen in "Start a flow". */
const START_FLOW = 'find(workflows.list, { name: local.startFlow })';
/** The kinds of record that flow takes: those it names, or any that can be made when it names none. */
const startTypes = (flow: string) =>
  `recordTypes.creatable.filter(k, !count(${flow}.entities) || k.value in ${flow}.entities).map(k, { label: k.label, value: k.value })`;

/**
 * "Start a flow", for the page of flows in progress: choose a flow, then the record to put through it,
 * and start it (`workflows.start`, as the inspector's own menu does). The records offered are those of
 * the chosen kind not already in that flow. Holds its own locals, so any bar can carry it.
 */
export const startFlowButton: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `workflows.workflowsAvailable && count(${STARTABLE})` },
    then: {
      type: 'Row',
      $localState: { startFlowOpen: { type: 'boolean', initial: false } },
      children: [
        {
          type: 'we-button',
          props: { size: 'sm', variant: 'soft', onClick: { $setLocal: 'startFlowOpen', value: true } },
          children: [{ type: 'we-icon', props: { name: 'play', size: 'sm' } }, 'Start a flow'],
        },
        formModal({
          open: { $: 'local.startFlowOpen' },
          close: { $setLocal: 'startFlowOpen', value: false },
          title: 'Start a flow',
          size: 'sm',
          localState: {
            startFlow: { type: 'string', initial: '' },
            startType: { type: 'string', initial: '' },
            startRecord: { type: 'string', initial: '' },
          },
          children: [
            {
              type: 'we-form-field',
              props: { label: 'Flow' },
              children: [
                {
                  type: 'we-select',
                  props: {
                    placeholder: 'Choose a flow…',
                    value: { $: 'local.startFlow' },
                    options: { $: `${STARTABLE}.map(f, { label: f.label, value: f.name })` },
                    onChange: [
                      { $setLocal: 'startFlow', value: { $: 'event.detail' } },
                      {
                        $setLocal: 'startType',
                        value: {
                          $: `first(${startTypes('find(workflows.list, { name: event.detail })')}).value ?? ''`,
                        },
                      },
                      { $setLocal: 'startRecord', value: '' },
                    ],
                  },
                },
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: `local.startFlow && count(${startTypes(START_FLOW)}) > 1` },
                then: {
                  type: 'we-form-field',
                  props: { label: 'Kind of record' },
                  children: [
                    {
                      type: 'we-select',
                      props: {
                        value: { $: 'local.startType' },
                        options: { $: startTypes(START_FLOW) },
                        onChange: [
                          { $setLocal: 'startType', value: { $: 'event.detail' } },
                          { $setLocal: 'startRecord', value: '' },
                        ],
                      },
                    },
                  ],
                },
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: 'local.startType' },
                then: {
                  type: 'we-form-field',
                  props: { label: 'Record' },
                  // One subscription, mounted once there is a kind to read.
                  $queries: { candidates: { entity: { $: 'local.startType' }, limit: 200 } },
                  children: [
                    {
                      type: 'we-select',
                      props: {
                        searchable: true,
                        placeholder: 'Choose a record…',
                        value: { $: 'local.startRecord' },
                        options: {
                          $: 'local.candidates.filter(c, !(workflows.byRecord[c.id] ?? []).exists(r, r.workflow == local.startFlow)).map(c, { label: c[recordTypes.displays[local.startType].title] ?? c.id, value: c.id })',
                        },
                        onChange: { $setLocal: 'startRecord', value: { $: 'event.detail' } },
                      },
                    },
                  ],
                },
              },
            },
          ],
          disabled: { $: '!local.startFlow || !local.startRecord' },
          submitLabel: 'Start',
          submit: { $invoke: 'workflows.start', args: [{ $: 'local.startFlow' }, { $: 'local.startRecord' }] },
        }),
      ],
    },
  },
};

/** Every flow, to choose one: what the Flows page shows while none is chosen. */
const workflowList = (f: FlowChoice): SchemaNode => ({
  type: 'Column',
  props: { gap: 'related', width: '100%', maxWidth: 'var(--we-layout-sm)' },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center' },
      children: [
        text('Flows', { variant: 'label', flex: '1' }),
        {
          type: '$if',
          props: {
            condition: { $: CAN_EDIT },
            then: iconButton('plus', 'New flow', { $setLocal: 'newWorkflowOpen', value: true }),
          },
        },
      ],
    },
    {
      type: '$each',
      props: { items: { $: 'workflows.list.filter(f, !f.archived)' }, as: 'workflow' },
      children: [workflowButton(f)],
    },
    /*
      Loading, then the list or "No workflows yet." — never "No workflows yet." while the list is still being
      read. On a shared node the read takes seconds, and the empty sentence said the space had lost
      its workflows until they arrived.
    */
    {
      type: '$if',
      props: {
        condition: { $: 'answered(workflows.listStatus)' },
        then: {
          type: '$if',
          props: {
            condition: { $: '!count(workflows.list)' },
            // A list that could not be read is not an empty one.
            then: text(
              { $: "workflows.listStatus.state == 'error' ? 'The flows could not be read.' : 'No flows yet.'" },
              { variant: 'footnote', color: 'text-faint' },
            ),
          },
        },
        else: {
          type: 'Column',
          props: { gap: 'related' },
          children: [
            { type: 'we-skeleton', props: { height: '28px' } },
            { type: 'we-skeleton', props: { height: '28px', width: '80%' } },
          ],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: 'workflows.list.exists(f, f.archived)' },
        then: {
          type: 'Column',
          props: { gap: 'tight' },
          children: [
            {
              type: 'we-button',
              props: { size: 'sm', variant: 'ghost', onClick: { $toggleLocal: 'showArchived' } },
              children: [text({ $: "local.showArchived ? 'Hide archived' : 'Archived'" }, { variant: 'footnote' })],
            },
            {
              type: '$if',
              props: {
                condition: { $: 'local.showArchived' },
                then: {
                  type: 'Column',
                  props: { gap: 'tight' },
                  children: [
                    {
                      type: '$each',
                      props: { items: { $: 'workflows.list.filter(f, f.archived)' }, as: 'workflow' },
                      children: [workflowButton(f)],
                    },
                  ],
                },
              },
            },
          ],
        },
      },
    },
  ],
});

/**
 * The draft being written, or the record of the workflow `f` names that the address names (`card`), or
 * that workflow — drawn as `open` where the host draws it its own way, else as lanes — or `otherwise`
 * when there is none of them. The editor
 * of one workflow, shared by the Workflows page and the Social DNA page: mount `workflowModals` beside
 * it, on a node declaring `FLOWS_LOCALS`.
 */
export function workflowPane(f: FlowChoice, otherwise?: SchemaNode, open?: SchemaNode): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: EDIT },
      then: draftEditor(f),
      else: {
        type: '$if',
        props: {
          condition: { $: shown(f) },
          // A record of it that the address names has the page to itself; else the workflow.
          then: {
            type: '$if',
            props: {
              condition: { $: `count(${OPEN_RECORD(f)})` },
              then: {
                type: '$each',
                props: { items: { $: OPEN_RECORD(f) }, as: 'rec' },
                children: [recordRow(f, true)],
              },
              else: open ?? openWorkflow(f),
            },
          },
          ...(otherwise ? { else: otherwise } : {}),
        },
      },
    },
  };
}

/** The modals a workflow's editor opens, and the one that starts a new workflow (`newWorkflowOpen`). */
export const workflowModals: SchemaNode[] = [
  newWorkflowModal,
  addStepModal,
  branchModal,
  editStepModal,
  evidenceStepModal,
];

/**
 * The page. `band` is the route's padding below the pinned chrome, which the workshop owns; `f` is
 * where the page keeps which workflow it shows — its own local by default, or the address for a page
 * that links elsewhere open at a workflow.
 *
 * One flow at a time, at the full width: the chosen flow, or the list of flows while none is chosen.
 * A page that keeps the choice in the address has a bar and a sidebar to go back with; a page that
 * keeps it in a local gets "All flows", which clears it.
 */
export function workflowsPage(band: Record<string, string>, f: FlowChoice = LOCAL_FLOW): SchemaNode {
  return {
    type: 'Column',
    props: { width: '100%', minHeight: '100%', ax: 'center', px: 'gutter' },
    children: [
      {
        type: '$if',
        props: {
          condition: { $: 'workflows.workflowsAvailable' },
          then: {
            type: 'Column',
            props: { width: '100%', maxWidth: 'var(--we-layout-lg)', gap: 'group', ...band },
            children: [
              ...(f === ADDRESS_FLOW
                ? []
                : [
                    {
                      type: '$if',
                      props: {
                        condition: { $: `${f.read} || ${EDIT}` },
                        then: {
                          type: 'Row',
                          children: [
                            {
                              type: 'we-button',
                              props: {
                                size: 'sm',
                                variant: 'ghost',
                                onClick: [{ $setLocal: 'workflowEdit', value: null }, f.set('')],
                              },
                              children: [{ type: 'we-icon', props: { name: 'arrow-left', size: 'sm' } }, 'All flows'],
                            },
                          ],
                        },
                      },
                    },
                  ]),
              workflowPane(f, workflowList(f)),
            ],
          },
          else: {
            type: 'Column',
            props: { width: '100%', maxWidth: 'var(--we-layout-md)', ...band },
            children: [text('Flows are not available in this space.', { color: 'text-faint' })],
          },
        },
      },
      ...workflowModals,
    ],
  };
}

// ─── The inspector's section ───────────────────────────────────────────────────

/**
 * What can be done to a record in one workflow from its inspector: the moves waiting on agreement, with
 * Agree or Withdraw, and where it may be asked to go next. `inWorkflow` is one of its `workflows.byRecord`.
 */
const inspectorMoves: SchemaNode = {
  type: 'Column',
  props: { gap: 'tight', pl: '600' },
  children: [
    {
      type: '$each',
      props: { items: { $: 'inWorkflow.asks' }, as: 'ask' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center', wrap: true },
          children: [
            text(
              { $: '`Asked to move to ${ask.toLabel} · ${count(ask.approvers)} of ${ask.needs}`' },
              { variant: 'footnote', color: 'text-muted' },
            ),
            {
              type: '$if',
              props: {
                condition: { $: 'ask.mine' },
                then: {
                  type: 'we-button',
                  props: {
                    size: 'xs',
                    variant: 'ghost',
                    onClick: {
                      $invoke: 'workflows.withdraw',
                      args: [{ $: 'inWorkflow.workflow' }, { $: 'row.id' }],
                    },
                  },
                  children: [text('Withdraw')],
                },
                else: {
                  type: 'we-button',
                  props: {
                    size: 'xs',
                    variant: 'soft',
                    onClick: {
                      $invoke: 'workflows.move',
                      args: [{ $: 'inWorkflow.workflow' }, { $: 'row.id' }, { $: 'ask.to' }],
                    },
                  },
                  children: [text('Agree')],
                },
              },
            },
          ],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'count(inWorkflow.next)' },
        then: {
          type: 'Row',
          props: { gap: 'tight', ay: 'center', wrap: true },
          children: [
            text('Next step', { variant: 'footnote', color: 'text-muted' }),
            {
              type: '$each',
              props: { items: { $: 'inWorkflow.next' }, as: 'to' },
              children: [
                {
                  type: 'we-button',
                  props: {
                    size: 'xs',
                    variant: 'ghost',
                    onClick: {
                      $invoke: 'workflows.move',
                      args: [{ $: 'inWorkflow.workflow' }, { $: 'row.id' }, { $: 'to.name' }],
                    },
                  },
                  children: [text({ $: 'to.label' })],
                },
              ],
            },
          ],
        },
      },
    },
  ],
};

/**
 * The workflows a record is going through, in its inspector, and the one control that starts another.
 *
 * Shown wherever the space has workflows. `row` is the record the inspector's loop binds, `type` the
 * expression naming its entity. Where it stands in each is read from `workflows.byRecord`, over every
 * workflow the space runs, so a card and its inspector agree without either asking. The task-state
 * workflow is left out: a task's state has its own control above.
 *
 * Each workflow offers what can be done to the record from here — move it on, agree with a move somebody
 * asked for, or take back one's own ask — so moving a record does not mean leaving it. "Open" goes to
 * the Workflows page with that workflow open, where its whole walk and its history are read: the inspector
 * does not grow a second copy of the stepper. `workflowsPath` is the template's own page; without one,
 * "Open" opens the host's space settings at the workflow (`shell`), where a host draws them.
 */
export function workflowsSection(opts: {
  type: string;
  open: { field: string };
  workflowsPath?: SchemaProp;
}): SchemaNode {
  const openButton: SchemaNode = {
    type: 'we-button',
    props: {
      size: 'xs',
      variant: 'ghost',
      onClick: opts.workflowsPath
        ? {
            $invoke: 'navigation.navigate',
            args: [opts.workflowsPath, { $: '{ query: { flow: inWorkflow.workflow } }' }],
          }
        : { $invoke: 'shell.openSpaceSettings', args: ['workflows', { $: 'inWorkflow.workflow' }] },
    },
    children: [text('Open')],
  };
  const mine = '(workflows.byRecord[row.id] ?? []).filter(c, c.workflow != vocabulary.taskFlow)';
  const startable = STARTABLE;
  return {
    type: '$if',
    props: {
      condition: {
        $: `workflows.workflowsAvailable && (count(${startable}) || count(${mine}))`,
      },
      then: {
        type: 'Column',
        props: { gap: 'tight' },
        children: [
          foldingSectionLabel({
            label: 'Flows',
            count: `count(${mine})`,
            open: opts.open,
            action: {
              type: 'DropdownMenu',
              props: {
                triggerIcon: 'flow-arrow',
                triggerTitle: 'Start a flow',
                triggerVariant: 'ghost',
                size: 'xs',
                itemSize: 'sm',
                placement: 'bottom-end',
                items: {
                  $: `${startable}.filter(f, (${opts.type} in f.entities || !count(f.entities)) && !(${mine}).exists(c, c.workflow == f.name)).map(f, { id: f.name, label: f.label })`,
                },
                onSelect: { $invoke: 'workflows.start', args: [{ $: 'arg.id' }, { $: 'row.id' }] },
              },
            },
          }),
          foldingBody({
            open: opts.open,
            children: [
              {
                type: 'Column',
                props: { gap: 'related' },
                children: [
                  {
                    type: '$each',
                    props: { items: { $: mine }, as: 'inWorkflow' },
                    children: [
                      {
                        type: 'Column',
                        props: { gap: 'tight' },
                        children: [
                          {
                            type: 'Row',
                            props: { gap: 'related', ay: 'center', wrap: true },
                            children: [
                              { type: 'we-icon', props: { name: 'flow-arrow', size: 'sm' } },
                              text({ $: 'inWorkflow.label' }, { variant: 'label' }),
                              text(
                                { $: "inWorkflow.stateLabel ? inWorkflow.stateLabel : 'Not placed yet'" },
                                { variant: 'footnote', color: 'text-muted' },
                              ),
                              {
                                type: '$if',
                                props: {
                                  condition: { $: 'inWorkflow.waiting' },
                                  then: chip({ $: '`${inWorkflow.waiting} waiting`' }, 'warning-soft'),
                                },
                              },
                              {
                                type: '$if',
                                props: { condition: { $: 'inWorkflow.stalled' }, then: chip('Stuck', 'warning-soft') },
                              },
                              { type: 'Row', props: { flex: '1' } },
                              opts.workflowsPath
                                ? openButton
                                : { type: '$if', props: { condition: { $: 'shell' }, then: openButton } },
                            ],
                          },
                          inspectorMoves,
                        ],
                      },
                    ],
                  },
                  {
                    type: '$if',
                    props: {
                      condition: { $: `!count(${mine})` },
                      then: text('Not in any flow.', { variant: 'footnote', color: 'text-faint' }),
                    },
                  },
                ],
              },
            ],
          }),
        ],
      },
    },
  };
}
