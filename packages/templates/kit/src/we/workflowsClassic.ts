/**
 * The flow editor as the kit drew it first: the draft's name and what it is for, Diagram or Steps,
 * and beside the diagram a pane for the picked step or the flow's settings.
 *
 * The kit's own editor is the lanes editor (`workflows.ts`); this one stays for a template that is
 * kept as it was while the other moves on, which names it as its `FlowChoice.editor`. Both write the
 * same draft (`workflowEdit`) with the same commands, and share the lanes, the exceptions and the
 * small pieces they are drawn with.
 */
import type { SchemaNode } from '@we/schema-shared';

import { askLine } from './askLine.ts';
import { RECORD_WORD } from './brand.ts';
import {
  apply,
  chip,
  DRAFT,
  EDIT,
  exceptions,
  type FlowChoice,
  iconButton,
  lanes,
  refusal,
  text,
} from './workflows.ts';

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
        text(
          { $: `'For ' + (${DRAFT_KIND}.label ?? 'any ' + lower(${RECORD_WORD}))` },
          { variant: 'footnote', whiteSpace: 'nowrap' },
        ),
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
                  $: `[{ label: 'Any ' + lower(${RECORD_WORD}), value: '' }, { label: 'Tasks', value: 'TaskBlock' }, { label: 'Notes and posts', value: 'CollectionBlock' }, { label: 'Events', value: 'EventBlock' }]`,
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
          {
            $: `'If two next steps out of one step are both agreed, the ' + lower(${RECORD_WORD}) + ' stops there until somebody withdraws — so give the ends of a vote different numbers, or expect to settle a via.'`,
          },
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

/** A line from the start dot to the first step, and one per move. */
const DIAGRAM_EDGES = `concat(count(${DRAFT}.steps) ? [{ id: 'start>', source: 'start', target: 'step:' + first(${STEP_NAMES}), type: 'start' }] : [], ${DRAFT}.moves.map(m, { id: m.id, source: 'step:' + m.from, target: 'step:' + m.to, type: 'move' }))`;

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
          // Which faces a line joins is the layout's (`ports: 'spread'`): a way back arcs over the top.
          { style: { color: 'text-faint', curve: 'smooth' } },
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
        paneLabel({ $: `'Before a ' + lower(${RECORD_WORD}) + ' can be here'` }),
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
                else: text(
                  { $: `'Anyone can move a ' + lower(${RECORD_WORD}) + ' here.'` },
                  { variant: 'footnote', color: 'text-faint' },
                ),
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
                  children: [
                    text(
                      { $: `'None: a ' + lower(${RECORD_WORD}) + ' here has finished.'` },
                      { variant: 'footnote', color: 'text-faint' },
                    ),
                  ],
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

/**
 * The flow being written, as the kit drew it before the lanes editor: Diagram or Steps, the diagram
 * with the picked step's pane beside it. A caller asks for it as its `FlowChoice.editor`.
 */
export const classicFlowEditor = (f: FlowChoice): SchemaNode => ({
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
