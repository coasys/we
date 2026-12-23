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
 * that lists what it found as rows to keep or drop, each opening into a card of all it would hold, over
 * what has been kept.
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

/*
  ── The interpretation pane ──────────────────────────────────────────────────

  What the call was read into, waiting to be kept or dropped, as quiet rows: a caret, the kind, the
  title, who and when, and a tick and a cross. Pressing a row (or its caret) opens it into a card of
  everything the record would hold, with Keep, Edit and Drop; one is open at a time, the first to
  begin with. A suggested change to a record already there is the same card, tagged as a change and
  reading each field as it is now and as it would be. What has been kept folds open into the same
  rows, read only.

  Every decision is the transcribe module's (`acceptProposal`, `rejectProposal`, `editProposal` and its
  draft), so a decision here is the one the old panel makes, asked first where it is tied to others.
*/

/** A suggestion's field by name, or no value. */
const fieldOf = (name: string): string => `find(s.fields, { name: '${name}' }).value`;

/** What the record's kind says about it: its title, its summary and its fields. */
const DISPLAY_S = 'recordTypes.displays[s.entity]';
const DISPLAY_R = `recordTypes.displays[${'r.__subjectClass'}]`;

/** A change, rather than a record a pass made. */
const IS_CHANGE = "s.kind == 'update'";

/** The record a change is to, as it is stored now: the page's read of every record a change names. */
const CURRENT = 'find(local.changedRecords, { id: s.id })';

/** The suggestions, newest first: the top one is always the latest the call was read into. */
const LIST = `reverse(sortBy(${WAITING_LIST}, 'seenAt'))`;

/** A suggestion's headline: a change's record's own title, else what the pass called it. */
const TITLE = `(${IS_CHANGE} ? (${CURRENT}[${DISPLAY_S}.title ?? 'title'] ?? s.summary) : (find(s.fields, { name: ${DISPLAY_S}.title ?? 'title' }).value ?? ${fieldOf('label')} ?? s.summary))`;

/**
 * Whether a suggestion is open: any that were opened, the one being edited, and the newest until it is
 * folded. Opening one leaves the others as they are, so several can be read side by side.
 */
const OPEN = `(modules.transcribe.editingProposal == s.id || s.id in local.openSuggestions || (first(${LIST}).id == s.id && !(s.id in local.foldedSuggestions)))`;
const EDITING = 'modules.transcribe.editingProposal == s.id';

/** A kind's pill, in the kind's own colour. */
const kindPill = (entity: string): SchemaNode => ({
  type: 'we-badge',
  props: { size: 'sm', tone: { $: kindColour(entity) }, flexShrink: '0' },
  children: [{ $: tagOf(entity) }],
});

/** "Update", beside the kind of a suggested change. The theme draws it (`badge.variants.suggested-change`). */
const changePill: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: IS_CHANGE },
    then: {
      type: 'we-badge',
      props: { size: 'sm', variant: 'suggested-change', flexShrink: '0' },
      children: ['Update'],
    },
  },
};

/** The caret that opens a row into its card, and folds it back. */
const caret = (open: string, onClick: SchemaProp, label: string): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'ghost', size: 'xs', square: true, label, color: 'text-faint', flexShrink: '0', onClick },
  children: [{ type: 'we-icon', props: { name: { $: `(${open}) ? 'caret-down' : 'caret-right'` } } }],
});

/** A small square answer at a row's end: keep (in the accent) or drop. */
const answer = (keep: boolean): SchemaNode => ({
  type: 'we-tooltip',
  props: { content: keep ? 'Keep' : 'Drop' },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        size: 'xs',
        square: true,
        label: keep ? 'Keep' : 'Drop',
        color: keep ? 'accent-text' : 'text-muted',
        flexShrink: '0',
        onClick: {
          $invoke: keep ? 'modules.transcribe.acceptProposal' : 'modules.transcribe.rejectProposal',
          args: [{ $: 's.id' }],
        },
      },
      children: [{ type: 'we-icon', props: { name: keep ? 'check' : 'x' } }],
    },
  ],
});

/** Who a suggestion names to do it: a small face. */
const ownerFace = (owner: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: owner },
    then: {
      type: 'we-tooltip',
      props: { content: { $: owner } },
      children: [
        { type: 'we-avatar', props: { initials: { $: owner }, hash: { $: owner }, size: 'xs', fill: 'vivid' } },
      ],
    },
  },
});

/** A suggestion's row: caret, kind, title, who and when, then keep and drop. Pressing it opens it. */
const toggleOpen: SchemaProp[] = [
  {
    $setLocal: 'openSuggestions',
    value: { $: `${OPEN} ? local.openSuggestions.filter(x, x != s.id) : concat(local.openSuggestions, [s.id])` },
  },
  {
    $setLocal: 'foldedSuggestions',
    value: { $: `${OPEN} ? concat(local.foldedSuggestions, [s.id]) : local.foldedSuggestions.filter(x, x != s.id)` },
  },
];
const suggestionRow: SchemaNode = {
  type: 'Row',
  props: {
    gap: 'tight',
    ay: 'center',
    pl: '50',
    pr: '100',
    py: '100',
    bg: 'surface',
    border: '1px solid border',
    r: '550',
    minWidth: '0',
  },
  children: [
    {
      type: 'we-button',
      props: { variant: 'bare', flex: '1', minWidth: '0', label: 'Show all of it', onClick: toggleOpen },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center', minWidth: '0', width: '100%' },
          children: [
            {
              type: 'Row',
              props: { width: 'var(--we-size-550)', ax: 'center', flexShrink: '0', color: 'text-faint' },
              children: [{ type: 'we-icon', props: { name: 'caret-right' } }],
            },
            kindPill('s.entity'),
            changePill,
            {
              type: 'we-text',
              props: { fontWeight: '700', truncate: true, flex: '1', minWidth: '0' },
              children: [{ $: TITLE }],
            },
          ],
        },
      ],
    },
    ownerFace(fieldOf('owner')),
    {
      type: '$if',
      props: {
        condition: { $: fieldOf('dueDate') },
        then: {
          type: 'we-timestamp',
          props: {
            value: { $: fieldOf('dueDate') },
            glance: true,
            color: 'text-faint',
            fontSize: '100',
            flexShrink: '0',
          },
        },
      },
    },
    answer(true),
    answer(false),
  ],
};

/**
 * One field's value as a reader knows it: a date as a date, a related record by its title, else the
 * words. `kind` and `target` are expressions for the field's kind and the model a relation names.
 */
const fieldValue = (value: string, kind: string, target: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `${kind} == 'date' || ${kind} == 'datetime'` },
    then: { type: 'we-timestamp', props: { value: { $: value }, dateStyle: 'medium', fontSize: '150' } },
    else: {
      type: '$if',
      props: {
        condition: { $: `${kind} == 'relation'` },
        then: {
          type: '$single',
          props: { item: { $query: { entity: { $: target }, where: { id: { $: value } }, limit: 1 } }, as: 'related' },
          children: [
            {
              type: 'we-text',
              props: { fontSize: '150', truncate: true },
              children: [{ $: `related[recordTypes.displays[${target}].title] ?? ${value}` }],
            },
          ],
        },
        else: { type: 'we-text', props: { fontSize: '150', minWidth: '0' }, children: [{ $: `'' + ${value}` }] },
      },
    },
  },
});

/** A label and what follows it, a line of a card's list. */
const fieldLine = (label: string, value: SchemaNode): SchemaNode => ({
  type: 'Row',
  props: { gap: 'related', ay: 'center', minWidth: '0' },
  children: [
    {
      type: 'we-text',
      props: { fontSize: '150', color: 'text-faint', width: '76px', flexShrink: '0', truncate: true },
      children: [{ $: label }],
    },
    { type: 'Row', props: { gap: 'tight', ay: 'center', minWidth: '0', flex: '1' }, children: [value] },
  ],
});

/** A new record's fields, as its kind lists its details. */
const proposedFields: SchemaNode = {
  type: '$each',
  props: {
    items: { $: `${DISPLAY_S}.fields.filter(f, f.role == 'detail' && find(s.fields, { name: f.name }).value)` },
    as: 'f',
  },
  children: [fieldLine('f.label', fieldValue('find(s.fields, { name: f.name }).value', 'f.kind', 'f.target'))],
};

/** A change's fields, each as it is now and as it would be. */
const FIELD_OF_CHANGE = `find(${DISPLAY_S}.fields, { name: c.name })`;
const changedFields: SchemaNode = {
  type: '$each',
  props: { items: { $: `s.fields.filter(c, ('' + ${CURRENT}[c.name]) != ('' + c.value))` }, as: 'c' },
  children: [
    fieldLine(`${FIELD_OF_CHANGE}.label ?? c.name`, {
      type: 'Row',
      props: { gap: 'tight', ay: 'center', wrap: true, minWidth: '0' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: `${CURRENT}[c.name]` },
            then: {
              type: 'Row',
              props: { color: 'text-faint', textDecoration: 'line-through' },
              children: [fieldValue(`${CURRENT}[c.name]`, `${FIELD_OF_CHANGE}.kind`, `${FIELD_OF_CHANGE}.target`)],
            },
          },
        },
        { type: 'we-icon', props: { name: 'arrow-right', color: 'text-faint', size: '300' } },
        {
          type: 'Row',
          props: { fontWeight: '700' },
          children: [fieldValue('c.value', `${FIELD_OF_CHANGE}.kind`, `${FIELD_OF_CHANGE}.target`)],
        },
      ],
    }),
  ],
};

/**
 * The open suggestion's fields as controls over the module's draft: a calendar for a date, a choice
 * where the kind closes the set, words otherwise. A relation is left out, as the old editor leaves it:
 * the draft holds words, and picking a record is not typing one.
 */
const DRAFT = 'modules.transcribe.proposalDraft[f.name]';
const setDraft = { $invoke: 'modules.transcribe.setProposalField', args: [{ $: 'f.name' }, { $: 'event.detail' }] };
const draftFields: SchemaNode = {
  type: '$each',
  props: {
    items: { $: `${DISPLAY_S}.fields.filter(f, f.kind != 'relation' && find(s.fields, { name: f.name }).value)` },
    as: 'f',
  },
  children: [
    {
      type: 'we-form-field',
      props: { size: 'xs', label: { $: 'f.label' } },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: "f.kind == 'date' || f.kind == 'datetime'" },
            then: {
              type: 'we-date-picker',
              props: { size: 'sm', showTime: { $: "f.kind == 'datetime'" }, value: { $: DRAFT }, onChange: setDraft },
            },
            else: {
              type: '$if',
              props: {
                condition: { $: 'count(f.options)' },
                then: {
                  type: 'we-select',
                  props: {
                    size: 'sm',
                    value: { $: DRAFT },
                    options: { $: 'f.options.map(o, { label: o, value: o })' },
                    onChange: setDraft,
                  },
                },
                else: { type: 'we-input', props: { size: 'sm', value: { $: DRAFT }, onInput: setDraft } },
              },
            },
          },
        },
      ],
    },
  ],
};

const button = (
  label: string | { $: string },
  icon: string | null,
  variant: string,
  onClick: SchemaProp,
): SchemaNode => ({
  type: 'we-button',
  props: { size: 'sm', variant, onClick },
  children: [...(icon ? [{ type: 'we-icon', props: { name: icon } }] : []), typeof label === 'string' ? label : label],
});

/** The open suggestion: everything it would hold, with Keep, Edit and Drop, or its draft while edited. */
const suggestionCard: SchemaNode = {
  type: 'Column',
  props: {
    gap: 'related',
    pl: '50',
    pr: '350',
    pt: '150',
    /* pinned: the card's uneven inset, as the mock draws it */ pb: '300',
    bg: 'surface',
    border: '1px solid border',
    r: '550',
  },
  children: [
    {
      type: 'Row',
      props: { gap: 'tight', ay: 'center', minWidth: '0' },
      children: [
        caret('true', toggleOpen, 'Fold it'),
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center', minWidth: '0', flex: '1' },
          children: [
            kindPill('s.entity'),
            changePill,
            { type: 'we-text', props: { fontWeight: '700', flex: '1', minWidth: '0' }, children: [{ $: TITLE }] },
          ],
        },
      ],
    },
    {
      type: 'Column',
      props: { gap: 'related', /* pinned: the body's indent under the caret, as the mock draws it */ pl: '300' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: EDITING },
            then: { type: 'Column', props: { gap: 'related' }, children: [draftFields] },
            else: {
              type: 'Column',
              props: { gap: 'related' },
              children: [
                {
                  type: '$if',
                  props: {
                    condition: { $: IS_CHANGE },
                    then: {
                      type: 'we-text',
                      props: { fontSize: '150', color: 'text-muted' },
                      children: [{ $: `'A suggested change to this ' + lower(${tagOf('s.entity')}) + '.'` }],
                    },
                    else: {
                      type: '$if',
                      props: {
                        condition: {
                          $: `${DISPLAY_S}.summary && find(s.fields, { name: ${DISPLAY_S}.summary }).value`,
                        },
                        then: {
                          type: 'we-text',
                          props: { fontSize: '150', color: 'text-muted' },
                          children: [{ $: `find(s.fields, { name: ${DISPLAY_S}.summary }).value` }],
                        },
                      },
                    },
                  },
                },
                { type: '$if', props: { condition: { $: IS_CHANGE }, then: changedFields, else: proposedFields } },
              ],
            },
          },
        },
        {
          type: 'Row',
          props: { gap: 'tight', ay: 'center', mt: '50' },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: EDITING },
                then: {
                  type: 'Row',
                  props: { gap: 'tight', ay: 'center' },
                  children: [
                    button('Keep as edited', 'check', 'solid', {
                      $invoke: 'modules.transcribe.acceptProposal',
                      args: [{ $: 's.id' }],
                    }),
                    button('Cancel', null, 'ghost', { $invoke: 'modules.transcribe.cancelProposalEdit' }),
                  ],
                },
                else: {
                  type: 'Row',
                  props: { gap: 'tight', ay: 'center', flex: '1' },
                  children: [
                    button({ $: `${IS_CHANGE} ? 'Update it' : 'Keep'` }, 'check', 'solid', {
                      $invoke: 'modules.transcribe.acceptProposal',
                      args: [{ $: 's.id' }],
                    }),
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'modules.transcribe.canEditProposals' },
                        then: button('Edit', 'pencil-simple', 'ghost', {
                          $invoke: 'modules.transcribe.editProposal',
                          args: [{ $: 's.id' }],
                        }),
                      },
                    },
                    { type: 'Row', props: { flex: '1' } },
                    button('Drop', null, 'ghost', {
                      $invoke: 'modules.transcribe.rejectProposal',
                      args: [{ $: 's.id' }],
                    }),
                  ],
                },
              },
            },
          ],
        },
      ],
    },
  ],
};

/** A heading over a run of the pane's list. */
const overline = (label: string | { $: string }): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'overline', flex: '1' },
  children: [label],
});

/** What is waiting: its count and Keep all over a row each, the open one a card. */
const waitingSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${LIST})` },
    then: {
      type: 'Column',
      props: { gap: 'related' },
      children: [
        {
          type: 'Row',
          props: { ay: 'center', gap: 'related', minHeight: 'var(--we-size-700)' },
          children: [
            overline({ $: `'Waiting · ' + count(${LIST})` }),
            {
              type: '$if',
              props: {
                condition: { $: `count(${LIST}) > 1` },
                then: button('Keep all', null, 'ghost', {
                  $invoke: 'modules.transcribe.acceptProposals',
                  args: [{ $: `${LIST}.map(s, s.id)` }],
                }),
              },
            },
          ],
        },
        {
          type: '$each',
          props: { items: { $: LIST }, as: 's' },
          children: [{ type: '$if', props: { condition: { $: OPEN }, then: suggestionCard, else: suggestionRow } }],
        },
      ],
    },
  },
};

/** What this call made that is no longer a suggestion: its `extracted` records nobody is still deciding. */
const KEPT = `local.keptRecords.filter(r, !${WAITING_LIST}.exists(s, s.id == r.id))`;

/** The page's read of those records, by the kinds a call is read into. */
const keptQuery = {
  entity: { $: 'recordTypes.interpretable' },
  where: { id: { $: 'first(local.callRecord).extracted' } },
  when: { $: 'count(first(local.callRecord).extracted)' },
  // The latest kept first, as the waiting ones are.
  order: { createdAt: 'desc' },
  limit: 50,
};

/** The records a suggested change is to, as they are now: what the change's "before" reads. */
const changedQuery = {
  entity: { $: 'recordTypes.interpretable' },
  where: { id: { $: `${WAITING_LIST}.filter(s, ${IS_CHANGE}).map(s, s.id)` } },
  when: { $: `${WAITING_LIST}.exists(s, ${IS_CHANGE})` },
  limit: 50,
};

const KEPT_OPEN = 'r.id in local.openKept';
const toggleKept: SchemaProp = {
  $setLocal: 'openKept',
  value: { $: `${KEPT_OPEN} ? local.openKept.filter(x, x != r.id) : concat(local.openKept, [r.id])` },
};

/** A kept record's row: caret, kind, title, and that it was kept. Pressing it opens it, read only. */
const keptRow: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', pl: '50', pr: '350', py: '100', border: '1px solid border', r: '550' },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'bare',
        width: '100%',
        minWidth: '0',
        label: { $: `${KEPT_OPEN} ? 'Fold it' : 'Show all of it'` },
        onClick: toggleKept,
      },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center', minWidth: '0', width: '100%', py: '50' },
          children: [
            {
              type: 'Row',
              props: { width: 'var(--we-size-550)', ax: 'center', flexShrink: '0', color: 'text-faint' },
              children: [{ type: 'we-icon', props: { name: { $: `${KEPT_OPEN} ? 'caret-down' : 'caret-right'` } } }],
            },
            kindPill('r.__subjectClass'),
            {
              type: 'we-text',
              props: { fontWeight: '700', truncate: true, flex: '1', minWidth: '0' },
              children: [{ $: `r[${DISPLAY_R}.title ?? 'title'] ?? r.title` }],
            },
            { type: 'we-text', props: { fontSize: '100', color: 'text-faint', flexShrink: '0' }, children: ['Kept'] },
          ],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: KEPT_OPEN },
        then: {
          type: 'Column',
          props: { gap: 'related', pl: '600', pb: '150' },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: `${DISPLAY_R}.summary && r[${DISPLAY_R}.summary]` },
                then: {
                  type: 'we-text',
                  props: { fontSize: '150', color: 'text-muted' },
                  children: [{ $: `r[${DISPLAY_R}.summary]` }],
                },
              },
            },
            {
              type: '$each',
              props: {
                items: {
                  $: `${DISPLAY_R}.fields.filter(f, f.role == 'detail' && (f.many ? count(r[f.name]) : r[f.name]))`,
                },
                as: 'f',
              },
              children: [fieldLine('f.label', fieldValue('r[f.name]', 'f.kind', 'f.target'))],
            },
          ],
        },
      },
    },
  ],
};

/** What has been kept, folded to its count until opened. */
const keptSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${KEPT})` },
    then: {
      type: 'Column',
      props: { gap: 'related', mt: '200' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'bare',
            width: '100%',
            label: { $: "local.keptOpen ? 'Fold what was kept' : 'Show what was kept'" },
            onClick: { $setLocal: 'keptOpen', value: { $: '!local.keptOpen' } },
          },
          children: [
            {
              type: 'Row',
              props: { gap: 'related', ay: 'center', width: '100%', minHeight: 'var(--we-size-700)' },
              children: [
                {
                  type: 'Row',
                  props: { width: 'var(--we-size-550)', ax: 'center', flexShrink: '0', color: 'text-faint' },
                  children: [
                    { type: 'we-icon', props: { name: { $: "local.keptOpen ? 'caret-down' : 'caret-right'" } } },
                  ],
                },
                overline({ $: `'Kept · ' + count(${KEPT})` }),
              ],
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'local.keptOpen' },
            then: {
              type: 'Column',
              props: { gap: 'related' },
              children: [{ type: '$each', props: { items: { $: KEPT }, as: 'r' }, children: [keptRow] }],
            },
          },
        },
      ],
    },
  },
};

/** A square button in the pane's head. */
const headTool = (label: string, icon: string, extra: Record<string, unknown>): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'ghost', size: 'sm', square: true, label, color: 'text-muted', ...extra },
  children: [{ type: 'we-icon', props: { name: icon } }],
});

/** Read the whole call again: the module's one-shot pass over the call on screen. */
const interpretAgain: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'modules.transcribe.interpretable' },
    then: {
      type: 'we-tooltip',
      props: { content: { $: "modules.transcribe.interpretStatus == 'running' ? 'Reading…' : 'Interpret again'" } },
      children: [
        headTool('Interpret again', 'arrows-clockwise', {
          disabled: { $: "modules.transcribe.interpretStatus == 'running'" },
          onClick: { $invoke: 'modules.transcribe.interpretCollection', args: [{ $: INTERPRETATION_SUBJECT }] },
        }),
      ],
    },
  },
};

/** What a call is read into: the module's own choice of kinds, in a popover off the head. */
const whatToLookFor: SchemaNode = {
  type: 'we-popover',
  props: { placement: 'bottom-end' },
  children: [
    { ...headTool('What to look for', 'sliders-horizontal', {}), slot: 'trigger' },
    {
      type: 'div',
      slot: 'content',
      children: [
        {
          type: 'Column',
          props: { bg: 'surface-raised', r: 'surface', p: '400', gap: 'peers', width: '300px', shadow: 'lg' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: ['What to look for'] },
            { type: '$part', props: { id: 'transcribe.interpretationTargets' } },
          ],
        },
      ],
    },
  ],
};

/**
 * The interpretation pane: its name, that it is reading while the call runs, Interpret again and What
 * to look for; then what is waiting, then what was kept. Nothing found yet says so.
 */
const interpretationPane: SchemaNode[] = [
  {
    type: 'Column',
    props: { flex: '1', minHeight: '0' },
    $localState: {
      openSuggestions: { type: 'array', initial: [] },
      foldedSuggestions: { type: 'array', initial: [] },
      openKept: { type: 'array', initial: [] },
      keptOpen: { type: 'boolean', initial: false },
    },
    children: [
      {
        type: 'Row',
        props: {
          height: '48px',
          flexShrink: '0',
          pl: '350',
          pr: '200',
          gap: 'related',
          ay: 'center',
          borderBottom: '1px solid border',
        },
        children: [
          { type: 'we-icon', props: { name: 'sparkle', size: '400' } },
          { type: 'we-text', props: { fontWeight: '600', flex: '1', truncate: true }, children: ['Interpretation'] },
          {
            type: '$if',
            props: {
              condition: { $: LIVE },
              then: {
                type: 'we-text',
                props: { color: 'text-faint', fontSize: '100', flexShrink: '0' },
                children: ['reading as you talk'],
              },
            },
          },
          interpretAgain,
          whatToLookFor,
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
          gap: 'related',
        },
        children: [
          waitingSection,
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
  queries: { keptRecords: keptQuery, changedRecords: changedQuery, typeStyles: KIND_STYLES_QUERY },
});
