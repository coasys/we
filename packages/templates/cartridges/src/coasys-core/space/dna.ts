import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  flowEditable,
  flowEditor,
  FLOWS_LOCALS,
  kindColour,
  kindGlyph,
  LOCAL_FLOW,
  workflowModals,
} from '@we/template-kit';

import { col, icon, muted, row, section, text } from '../parts.ts';

/**
 * The Social DNA panel's body: the space's subject classes, and one subject class's editor in the same panel.
 *
 * **The list.** Every subject class the space defined, each with its colour, its icon, its name and what it is
 * (the sentence the call is told to read it by). Pressing one puts its name in the address
 * (`?kind=`), so a link opens the panel at that subject class and Back returns to the list.
 *
 * **The editor.** One subject class at a time, top to bottom: its name, icon and colour; what it is; its fields; the
 * flow it moves through; and what a call does with one it finds (the adoption rule). Each change
 * is saved as it is made, through what the host already offers:
 *
 * - the name, the icon, the sentence and the adoption rule are `shell.updateRecordType`, one write
 *   of the subject class's own definition;
 * - the colour is `ops.core.colorSpaceType`, the colour the whole space draws the subject class in;
 * - the flow is the kit's flow editor, opened on the flow the subject class moves through.
 *
 * **What is not here.** Adding, renaming, removing and retyping a field goes through the full editor
 * (`shell.openRecordTypeEditor`), which keeps the stored name a field's data lives under and says
 * what a change does to records already written; the panel lists the fields and opens it.
 *
 * **Locals.** `dnaKey` / `dnaText` hold one text being typed (which field of which subject class, and what is in
 * it) until the field loses focus, then the write; the draft goes once the write was kept, `dnaSaving`
 * is the text the latest write carried and `dnaPending` counts the writes still out: a write that comes back
 * while a later one is out leaves the draft, which is the later one's. The flow's own locals are the kit's.
 */

const KIND = 'navigation.params.kind';

/** The subject classes this space defined, in the colours it draws them in. */
const SPACE_KINDS = "recordTypes.declared.filter(c, c.source == 'space' && !c.plumbing)";

/** The subject class the address names, as a list of one (empty when none, or one the space does not have). */
const OPEN_KIND = `(${KIND} ? ${SPACE_KINDS}.filter(c, c.name == ${KIND}) : [])`;

/** Whether a call can find the subject class at all: it says so, or the space lets calls look for it. */
const FINDABLE = '(kind.adoption || kind.name in recordTypes.interpretable)';

/** The subject class's current adoption rule, as the three words. */
const RULE = "(kind.adoption ?? 'ask')";

/** The palette's hues (`PALETTE_HUES` of the tokens): the colours a subject class may be given from here. */
const HUES = ['red', 'orange', 'yellow', 'lime', 'green', 'teal', 'cyan', 'blue', 'purple', 'pink'];

const ICONS = ['chat-circle', 'question', 'check-circle', 'lightbulb', 'flag', 'star', 'calendar', 'users'];

/** Change the open subject class. */
const change = (changes: string): { $invoke: string; args: SchemaProp[] } => ({
  $invoke: 'shell.updateRecordType',
  args: [{ $: 'kind.shapeId' }, { $: `{ ${changes} }` }],
});

/** A text kept while it is typed, and written when the field loses focus. */
const typed = (key: string, changes: string): { value: SchemaProp; onInput: SchemaProp; onBlur: SchemaProp } => ({
  value: {
    $: `local.dnaKey == '${key}:' + kind.name ? local.dnaText : ${key == 'name' ? 'kind.label' : "(kind.interpretationHint ?? '')"}`,
  },
  onInput: [
    { $setLocal: 'dnaKey', value: { $: `'${key}:' + kind.name` } },
    { $setLocal: 'dnaText', value: { $: 'event.detail' } },
  ],
  onBlur: [
    {
      $if: {
        condition: { $: `local.dnaKey == '${key}:' + kind.name` },
        then: [
          // What is being saved, so a save that comes back after more was typed does not take the newer text with it.
          { $setLocal: 'dnaSaving', value: { $: 'local.dnaText' } },
          { $setLocal: 'dnaPending', value: { $: 'local.dnaPending + 1' } },
          {
            ...change(changes),
            // The draft goes only once the host says it was kept (`onSuccess` does not run when it refuses the
            // change, which is `onRefused`); until then the field still shows what was typed, and the next blur tries again.
            onSuccess: [
              {
                $if: {
                  condition: {
                    // Only the newest save still out may clear it: an earlier save coming back after a later blur
                    // has the later text in `dnaSaving`, which no write has kept yet.
                    $: `local.dnaPending == 1 && local.dnaKey == '${key}:' + kind.name && local.dnaText == local.dnaSaving`,
                  },
                  then: { $setLocal: 'dnaKey', value: '' },
                },
              },
            ],
            onFinally: [{ $setLocal: 'dnaPending', value: { $: 'local.dnaPending - 1' } }],
          },
        ],
      },
    },
  ],
});

/** One subject class in the list. */
const kindRow: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'bare',
    label: { $: 'k.label' },
    styles: { width: '100%', justifyContent: 'flex-start', textAlign: 'start' },
    // A step in the history, so Back returns to the list as it does from any page.
    onClick: { $invoke: 'navigation.setParam', args: ['kind', { $: 'k.name' }, { push: true }] },
  },
  children: [
    row(
      { gap: 'peers', width: '100%', p: '300', r: 'surface', bg: 'surface-sunken', ay: 'start' },
      icon('circle', { weight: 'fill', size: 'sm', color: { $: kindGlyph('k.name') } }),
      col(
        { gap: 'tight', flex: '1', minWidth: '0' },
        row({ gap: 'related' }, icon({ $: 'k.icon' } as never), text({ $: 'k.label' }, { fontWeight: 'semibold' })),
        muted(
          { $: "k.interpretationHint ?? ''" },
          {
            variant: 'footnote',
            styles: { display: '-webkit-box', WebkitLineClamp: '2', WebkitBoxOrient: 'vertical', overflow: 'hidden' },
          },
        ),
      ),
      icon('caret-right', { color: 'text-muted' }),
    ),
  ],
};

const kindList: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `!${OPEN_KIND}.length` },
    then: col(
      { gap: 'related' },
      muted('The types of card this space is made of. Press one to change it.', { variant: 'footnote' }),
      { type: '$each', props: { items: { $: SPACE_KINDS }, as: 'k' }, children: [kindRow] },
      {
        type: '$if',
        props: {
          condition: { $: `!${SPACE_KINDS}.length` },
          then: muted('This space has no types of its own yet.', { variant: 'footnote' }),
        },
      },
      {
        type: 'we-button',
        props: { variant: 'outline', onClick: { $invoke: 'shell.openRecordTypeEditor', args: [] } },
        children: [icon('plus'), 'New type'],
      },
    ),
  },
};

/** A round colour button: the colour it sets the subject class to. */
const swatch = (hue: string): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'bare',
    square: true,
    label: hue,
    pressed: { $: `${kindColour('kind.name')} == '${hue}'` },
    onClick: {
      $invoke: 'ops.core.colorSpaceType',
      args: [{ $: `{ space: spaceSettings.currentSpace.id, nodeType: kind.name, color: '${hue}' }` }],
    },
  },
  children: [
    {
      type: 'Row',
      props: {
        width: '24px',
        height: '24px',
        r: 'full',
        // The hue's text role, as the subject class's own dot is drawn (`kindGlyph`), so a swatch shows the colour the subject class will have.
        bg: `${hue}-text`,
        border: { $: `${kindColour('kind.name')} == '${hue}' ? '2px solid text' : '2px solid transparent'` },
      },
    },
  ],
});

const iconChoice = (name: string): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'ghost',
    square: true,
    label: name,
    pressed: { $: `kind.icon == '${name}'` },
    onClick: change(`icon: '${name}'`),
  },
  children: [icon(name)],
});

/** One of the three things a call can do with a subject class it finds. */
const rule = (value: 'ask' | 'auto' | 'never', label: string): SchemaNode => ({
  type: 'we-button',
  props: {
    size: 'sm',
    label,
    variant: { $: `${RULE} == '${value}' ? 'soft' : 'outline'` },
    pressed: { $: `${RULE} == '${value}'` },
    onClick: change(`adoption: '${value}'`),
  },
  children: [label],
});

const fields: SchemaNode = section(
  'Fields',
  {
    type: '$each',
    props: { items: { $: 'kind.properties.filter(p, kind.fields[p])' }, as: 'prop' },
    children: [
      row(
        { gap: 'related', p: '200', r: 'surface', bg: 'surface-sunken' },
        text({ $: 'prop' }, { flex: '1' }),
        muted({ $: 'kind.fields[prop].type' }, { variant: 'footnote' }),
      ),
    ],
  },
  {
    type: 'we-button',
    props: {
      variant: 'outline',
      size: 'sm',
      onClick: { $invoke: 'shell.openRecordTypeEditor', args: [{ $: 'kind.shapeId' }] },
    },
    children: [icon('pencil-simple'), 'Add, rename or remove fields'],
  },
);

/** The flows the subject class is started on. A flow with no subject classes named is for any, so it is not the subject class's own. */
const OWN_FLOWS = 'workflows.list.filter(w, kind.name in w.entities)';

const moves: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${OWN_FLOWS}.length > 0` },
    then: section('Moves through', {
      type: '$each',
      props: { items: { $: OWN_FLOWS }, as: 'flow' },
      children: [
        col(
          { gap: 'related' },
          row(
            { gap: 'tight', wrap: true },
            {
              type: '$each',
              props: { items: { $: 'flow.steps' }, as: 'step' },
              children: [
                {
                  type: 'we-badge',
                  props: { variant: 'soft', tone: { $: "step.final ? 'success' : 'neutral'" } },
                  children: [{ $: 'step.label' }],
                },
              ],
            },
          ),
          {
            type: '$if',
            props: {
              condition: { $: 'flow.editable' },
              then: {
                type: 'we-button',
                props: {
                  variant: 'outline',
                  size: 'sm',
                  onClick: { $setLocal: 'flow', value: { $: "local.flow == flow.name ? '' : flow.name" } },
                },
                children: [
                  icon('flow-arrow'),
                  { $: "local.flow == flow.name ? 'Close the flow' : 'Change how it moves'" } as never,
                ],
              },
            },
          },
          // The flow itself, opened here, where the kit's editor draws it.
          {
            type: '$if',
            props: {
              condition: { $: `local.flow == flow.name && ${flowEditable(LOCAL_FLOW)}` },
              then: flowEditor(LOCAL_FLOW),
            },
          },
        ),
      ],
    }),
  },
};

const editor: SchemaNode = {
  type: '$each',
  props: { items: { $: OPEN_KIND }, as: 'kind' },
  children: [
    col(
      { gap: 'group' },
      row(
        { gap: 'related' },
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            onClick: [
              { $setLocal: 'flow', value: '' },
              { $invoke: 'navigation.setParam', args: ['kind', null] },
            ],
          },
          children: [icon('arrow-left'), 'All types'],
        },
      ),
      section(
        'Name',
        row({ gap: 'related' }, icon('circle', { weight: 'fill', color: { $: kindGlyph('kind.name') } }), {
          type: 'we-input',
          props: { label: 'Name', ...typed('name', 'label: local.dnaText'), styles: { flex: '1' } },
        }),
        row({ gap: 'tight', wrap: true }, ...ICONS.map(iconChoice)),
        row({ gap: 'related', wrap: true }, ...HUES.map(swatch)),
      ),
      section(
        'What it is',
        {
          type: 'we-textarea',
          props: { label: 'What it is', rows: 4, ...typed('hint', 'hint: local.dnaText') },
        },
        muted('Coasys reads this when it listens to a call.', { variant: 'footnote' }),
      ),
      fields,
      moves,
      {
        type: '$if',
        props: {
          condition: { $: FINDABLE },
          then: section(
            'Call suggestions',
            row(
              { gap: 'related', wrap: true },
              rule('ask', 'Ask me first'),
              rule('auto', 'Add by itself'),
              rule('never', 'Never'),
            ),
            muted(
              {
                $: `${RULE} == 'auto' ? 'It goes straight onto the canvas as a card.' : ${RULE} == 'never' ? 'Calls will not look for this type.' : 'It shows up as a suggestion, and you decide.'`,
              },
              { variant: 'footnote' },
            ),
          ),
        },
      },
      section(
        'More',
        row(
          { gap: 'related', wrap: true },
          {
            type: 'we-button',
            props: {
              variant: 'outline',
              size: 'sm',
              onClick: { $invoke: 'shell.openRecordTypeHints', args: [{ $: 'kind.name' }] },
            },
            children: [icon('microphone'), 'What calls look for'],
          },
          {
            type: 'we-button',
            props: {
              variant: 'outline',
              size: 'sm',
              onClick: { $invoke: 'shell.openRecordTypeEditor', args: [{ $: 'kind.shapeId' }] },
            },
            children: [icon('graph'), 'The full editor'],
          },
        ),
      ),
    ),
  ],
};

/**
 * What the DNA panel holds under its header: the list, or the open subject class. Declares the locals it
 * keeps and mounts the dialogs the flow editor opens, so it stands wherever the panel does.
 */
export const dnaEditor: SchemaNode = {
  type: 'Column',
  props: { gap: 'group' },
  $localState: {
    ...FLOWS_LOCALS,
    dnaKey: { type: 'string', initial: '' },
    dnaText: { type: 'string', initial: '' },
    dnaSaving: { type: 'string', initial: '' },
    dnaPending: { type: 'number', initial: 0 },
  },
  children: [kindList, editor, ...workflowModals],
};
