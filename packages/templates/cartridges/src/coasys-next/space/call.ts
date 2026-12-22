import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { KIND_STYLES_QUERY, kindColour } from '@we/template-kit';

import { viewBar } from '../../coasys/space/bar.ts';
import { liveDot } from '../../coasys/space/marks.ts';
import { CALL_VIEW, type CallPane } from '../../coasys/space/paths.ts';
import {
  CALL_ID,
  CALL_TITLE,
  callPageWith,
  canvasOn,
  inCall,
  INTERPRETATION_SUBJECT,
  paneOn,
  togglePane,
  TRANSCRIBE_ON,
  WAITING,
} from '../../coasys/space/views.ts';

/**
 * A call's page, as the redesign draws it: the same page as the old app's — the main view, the
 * call's media or its canvas, with the transcript and the interpretation beside it — under a bar of
 * the call's name, Live and how long it has run, and one switch for the three; and an interpretation
 * that lists what it found by kind, each with Keep and Drop, over what has been kept.
 */

/** The call's own record, live: what the bar's Live and the pane's line say. */
const LIVE = `find(modules.call.liveCalls, { recordId: ${CALL_ID} })`;

/** The suggestions from this call nobody has kept or dropped yet. */
const WAITING_LIST = `modules.transcribe.proposalsFor[${INTERPRETATION_SUBJECT}]`;

/**
 * The kinds a call is read into, in the order the pane lists them, with the words the redesign
 * gives each: a suggestion's tag, and its heading. A kind not here is listed after them, in its
 * own name.
 */
const KINDS: { entity: string; one: string; many: string }[] = [
  { entity: 'AgendaItem', one: 'Agenda', many: 'Agenda' },
  { entity: 'DiscussionTopic', one: 'Topic', many: 'Topics' },
  { entity: 'Decision', one: 'Decision', many: 'Decisions' },
  { entity: 'Position', one: 'Position', many: 'Positions' },
  { entity: 'Question', one: 'Question', many: 'Questions' },
  { entity: 'ActionItem', one: 'Action', many: 'Action items' },
];

/** The kinds above as a list literal, for `in`. */
const NAMED = `[${KINDS.map((kind) => `'${kind.entity}'`).join(', ')}]`;

/** A kind's tag: the redesign's word for it, else its own name. `entity` is an expression. */
const tagOf = (entity: string): string =>
  KINDS.reduceRight(
    (rest, kind) => `(${entity} == '${kind.entity}' ? '${kind.one}' : ${rest})`,
    `(recordTypes.displays[${entity}].label ?? ${entity})`,
  );

/** One button of the bar's switch: lit while what it shows is showing. */
const segment = (opts: {
  label: string;
  icon: SchemaNode;
  on: string;
  onClick: SchemaProp;
  disabled?: string;
  after?: SchemaNode[];
}): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'ghost',
    size: 'sm',
    label: opts.label,
    pressed: { $: opts.on },
    // Lifted while on, as the mock's switch is; quiet words until then.
    bg: { $: `(${opts.on}) ? 'surface-raised' : 'transparent'` },
    color: { $: `(${opts.on}) ? 'text' : 'text-muted'` },
    fontWeight: '600',
    onClick: opts.onClick,
    ...(opts.disabled ? { disabled: { $: opts.disabled } } : {}),
  },
  children: [opts.icon, opts.label, ...(opts.after ?? [])],
});

/** A side pane's segment. */
const paneSegment = (pane: CallPane, label: string, icon: string, after: SchemaNode[] = []): SchemaNode =>
  segment({
    label,
    icon: { type: 'we-icon', props: { name: icon } },
    on: paneOn(pane),
    onClick: togglePane(pane),
    after,
  });

/**
 * Transcript | Canvas | Interpretation, in one sunken track, each lit while it shows. The transcript
 * and the interpretation are panes, each on or off; Canvas swaps the main view for the call's canvas,
 * and is only a switch for somebody in the call, the only one with media: anyone else sees the canvas
 * always. Interpretation counts the suggestions waiting, and spins while a pass runs.
 */
const switches: SchemaNode = {
  type: 'Row',
  props: { gap: 'lines', p: '50', ay: 'center', r: 'control', bg: 'surface-sunken', border: '1px solid border' },
  children: [
    paneSegment('transcript', 'Transcript', 'file-text'),
    segment({
      label: 'Canvas',
      icon: { type: 'we-icon', props: { name: 'graph' } },
      on: canvasOn(CALL_ID),
      disabled: `!(${inCall(CALL_ID)})`,
      onClick: {
        $setLocal: 'view',
        value: { $: `${canvasOn(CALL_ID)} ? '${CALL_VIEW.media}' : '${CALL_VIEW.canvas}'` },
      },
    }),
    {
      type: '$if',
      props: {
        condition: { $: TRANSCRIBE_ON },
        then: segment({
          label: 'Interpretation',
          icon: {
            type: '$if',
            props: {
              condition: { $: 'modules.transcribe.passRunning' },
              then: { type: 'we-animated-icon', props: { name: 'spinner' } },
              else: { type: 'we-icon', props: { name: 'sparkle' } },
            },
          },
          on: paneOn('interpretation'),
          onClick: togglePane('interpretation'),
          after: [
            {
              type: '$if',
              props: {
                condition: { $: WAITING },
                then: { type: 'we-badge', props: { size: 'xs', tone: 'accent' }, children: [{ $: WAITING }] },
              },
            },
          ],
        }),
      },
    },
  ],
};

/**
 * The end of the bar: the way in for somebody not in the call (Join while it runs, Pick it back up
 * once it has ended), Live with how long it has run, and the switch.
 */
const barAside: SchemaNode[] = [
  {
    type: '$if',
    props: {
      condition: { $: `modules.call.callRecordId != ${CALL_ID}` },
      then: {
        type: 'we-button',
        props: {
          variant: 'solid',
          size: 'sm',
          onClick: { $invoke: 'modules.call.continueCall', args: [{ $: CALL_ID }] },
        },
        children: [{ type: 'we-icon', props: { name: 'phone' } }, { $: `${LIVE} ? 'Join' : 'Pick it back up'` }],
      },
    },
  },
  {
    type: '$if',
    props: {
      condition: { $: LIVE },
      then: {
        type: 'we-badge',
        props: { tone: 'success', size: 'xs' },
        children: [
          liveDot,
          'Live · ',
          { type: 'we-timestamp', props: { value: { $: 'first(local.callRecord).createdAt' }, clock: true } },
        ],
      },
    },
  },
  switches,
];

/** Who a suggestion names to do it, where it names somebody: their face and name. */
const ownerLine = (owner: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: owner },
    then: {
      type: 'Row',
      props: { gap: '150', ay: 'center', color: 'text-muted', fontSize: '100' },
      children: [
        { type: 'we-avatar', props: { initials: { $: owner }, hash: { $: owner }, size: '550', fill: 'vivid' } },
        { type: 'we-text', props: { truncate: true }, children: [{ $: owner }] },
      ],
    },
  },
});

/** A suggestion's field by name, or no value. */
const fieldOf = (name: string): string => `find(s.fields, { name: '${name}' }).value`;

/**
 * One suggestion, as a card: its kind's tag and its title, what else it says — who is to do it, or
 * what it is about — and Keep and Drop. Keep and Drop are the transcribe module's, which ask first
 * where deciding this one decides others with it.
 */
const suggestionCard: SchemaNode = {
  type: 'Column',
  props: { gap: '150', px: 'item', py: '250', bg: 'surface', border: '1px solid border', r: '550' },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center' },
      children: [
        {
          type: 'we-badge',
          props: { size: 'sm', tone: { $: kindColour('s.entity') }, flexShrink: '0' },
          children: [{ $: tagOf('s.entity') }],
        },
        {
          type: 'we-text',
          props: { fontWeight: '700', flex: '1', minWidth: '0' },
          children: [{ $: `${fieldOf('title')} ?? ${fieldOf('label')} ?? s.summary` }],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: fieldOf('owner') },
        then: ownerLine(fieldOf('owner')),
        else: {
          type: '$if',
          props: {
            condition: { $: fieldOf('summary') },
            then: {
              type: 'we-text',
              props: { color: 'text-muted', fontSize: '100' },
              children: [{ $: fieldOf('summary') }],
            },
          },
        },
      },
    },
    {
      type: 'Row',
      props: { gap: '150', mt: '50' },
      children: [
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'solid',
            onClick: { $invoke: 'modules.transcribe.acceptProposal', args: [{ $: 's.id' }] },
          },
          children: ['Keep'],
        },
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'ghost',
            color: 'text-muted',
            onClick: { $invoke: 'modules.transcribe.rejectProposal', args: [{ $: 's.id' }] },
          },
          children: ['Drop'],
        },
      ],
    },
  ],
};

/** A heading over a run of the pane's list. */
const overline = (label: string | { $: string }): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'overline' },
  children: [label],
});

/** The suggestions of the kind `entity` (an expression), under its heading, when there are any. */
const kindSection = (entity: string, heading: string | { $: string }): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `${WAITING_LIST}.exists(s, s.entity == ${entity})` },
    then: {
      type: 'Column',
      props: { gap: '350' },
      children: [
        overline(heading),
        {
          type: '$each',
          props: { items: { $: `${WAITING_LIST}.filter(s, s.entity == ${entity})` }, as: 's' },
          children: [suggestionCard],
        },
      ],
    },
  },
});

/** What this call made that is no longer a suggestion: its `extracted` records nobody is still deciding. */
const KEPT = `local.keptRecords.filter(r, !${WAITING_LIST}.exists(s, s.id == r.id))`;

/** A kept record's kind: a read of several kinds says which each row is. */
const KIND_OF_KEPT = 'r.__subjectClass';

/** The page's read of those records, by the kinds a call is read into. */
const keptQuery = {
  entity: { $: 'recordTypes.interpretable' },
  where: { id: { $: 'first(local.callRecord).extracted' } },
  when: { $: 'count(first(local.callRecord).extracted)' },
  limit: 50,
};

/** The kept records, a line each: a tick, the kind's tag and the title. */
const keptSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${KEPT})` },
    then: {
      type: 'Column',
      props: { gap: '350' },
      children: [
        overline('Kept'),
        {
          type: '$each',
          props: { items: { $: KEPT }, as: 'r' },
          children: [
            {
              type: 'Row',
              props: { gap: 'related', ay: 'center', color: 'text-muted', fontSize: '150' },
              children: [
                { type: 'we-icon', props: { name: 'check-circle', color: 'text-faint', size: '350' } },
                {
                  type: 'Row',
                  props: { gap: 'tight', minWidth: '0' },
                  children: [
                    { type: 'we-text', props: { flexShrink: '0' }, children: [{ $: `${tagOf(KIND_OF_KEPT)} + ':'` }] },
                    {
                      type: 'we-text',
                      props: { fontWeight: '700', truncate: true, minWidth: '0' },
                      children: [{ $: 'r.title' }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

/**
 * The interpretation pane: its name, and while the call runs that it is reading; then what it found,
 * by kind, each to keep or drop; then what has been kept. Nothing found yet says so.
 */
const interpretationPane: SchemaNode[] = [
  {
    type: 'Row',
    props: {
      height: '48px',
      flexShrink: '0',
      px: '350',
      gap: 'related',
      ay: 'center',
      borderBottom: '1px solid border',
    },
    children: [
      { type: 'we-icon', props: { name: 'sparkle', size: '400' } },
      { type: 'we-text', props: { fontWeight: '600', flex: '1' }, children: ['Interpretation'] },
      {
        type: '$if',
        props: {
          condition: { $: LIVE },
          then: { type: 'we-text', props: { color: 'text-faint', fontSize: '100' }, children: ['reading as you talk'] },
        },
      },
    ],
  },
  {
    type: 'Column',
    props: {
      flex: '1',
      minHeight: '0',
      overflowY: 'auto',
      /* pinned: the mock's 12px over a pane's list, which no family names */
      py: '300',
      px: '350',
      gap: '350',
    },
    children: [
      ...KINDS.map((kind) => kindSection(`'${kind.entity}'`, kind.many)),
      {
        type: '$each',
        props: {
          items: { $: `distinct(${WAITING_LIST}.map(s, s.entity)).filter(e, !(e in ${NAMED}))` },
          as: 'e',
        },
        children: [kindSection('e', { $: tagOf('e') })],
      },
      keptSection,
      {
        type: '$if',
        props: {
          condition: { $: `!count(${WAITING_LIST}) && !count(${KEPT})` },
          then: {
            type: 'we-text',
            props: { color: 'text-muted', fontSize: '150' },
            children: [
              {
                $: `${LIVE} ? 'Nothing found yet. Topics, decisions and actions show here as they are said.' : 'Nothing was found in this call.'`,
              },
            ],
          },
        },
      },
    ],
  },
];

/** The redesign's page for a call's record: see the module comment. */
export const callNextPage: SchemaNode = callPageWith({
  bar: viewBar([{ label: { $: CALL_TITLE } }], 'phone-call', barAside, [
    // Renaming is the call module's, so it is the same here as anywhere a call's name is drawn.
    { type: '$part', props: { id: 'call.renameCallButton', subject: { $: CALL_ID } } },
  ]),
  interpretation: interpretationPane,
  paneLook: { bg: 'chrome' },
  paneWidth: 340,
  queries: { keptRecords: keptQuery, typeStyles: KIND_STYLES_QUERY },
});
