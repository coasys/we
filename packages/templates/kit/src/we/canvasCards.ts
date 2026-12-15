/**
 * Making things on a canvas: double-click empty space, choose what goes there, and it is made where
 * you clicked — a note in the composer, anything else through the record form.
 *
 * Shared by every canvas that makes things — the workshop's and the Coasys space's — so the chooser,
 * the composer and where the new card lands are one behaviour. A canvas route declares `CARD_LOCALS`
 * and the space's colours by kind (`typeStyles`, `KIND_STYLES_QUERY`), binds `onCanvasDoubleClick` to
 * `askWhatGoesHere`, and places `newThingChooser`, `newNoteModal` and the kit's `heldRecordForm`
 * (with `back: BACK_TO_CHOOSER`), which the chooser opens on the kind picked. Each kind is drawn in its colour
 * (`kindColour.ts`), as its cards on the canvas are.
 */
import { composerModal } from '@we/schema-kit';
import type { LocalStateField, SchemaNode, SchemaProp } from '@we/schema-shared';

import { openRecordForm, recordFormLocals } from './heldRecordForm.ts';
import { kindDisc, kindGlyph } from './kindColour.ts';
import { typePicker } from './typePicker.ts';

/** The locals a canvas route declares for these. All ephemeral: nothing here survives a reload. */
export const CARD_LOCALS: Record<string, LocalStateField> = {
  /** Where a double-click landed, in world units — where whatever is made next goes. */
  newAt: { type: 'object', initial: null },
  /**
   * The card a dragged line came from, when the line was let go on empty canvas: `{ id, type, title }`.
   * What is made next is connected to it. Null after a double-click.
   */
  newFrom: { type: 'object', initial: null },
  /** The kind picked in the chooser: the connection's target type, which the form forgets on save. */
  newKind: { type: 'string', initial: '' },
  chooserOpen: { type: 'boolean', initial: false },
  newNoteOpen: { type: 'boolean', initial: false },
  /** The composer over the selected note. Reads the selection rather than copying an id. */
  noteOpen: { type: 'boolean', initial: false },
  /** The record form the chooser opens on a kind — see `heldRecordForm`. */
  ...recordFormLocals(),
};

/**
 * What a double-click on empty canvas does, and a line dragged out of a card and let go there
 * (`onEdgeDrop`): remember the point, remember the card the line came from (none for a double-click),
 * and ask what goes there. What is made is connected to that card (`connectNew`).
 *
 * Only when there is a canvas to put it on. Every choice writes against the canvas — a placement on
 * it, a card in it — so with none the chooser opened onto a list of things that could only fail.
 * Asked when the gesture lands rather than gated on the canvas, which is drawn either way.
 */
export function askWhatGoesHere(canvas: { $: string }): SchemaProp {
  return {
    $if: {
      condition: canvas,
      then: [
        { $setLocal: 'newAt', value: { $: '{ x: event.x, y: event.y }' } },
        {
          $setLocal: 'newFrom',
          value: {
            $: 'event.sourceId ? { id: event.sourceId, type: event.sourceType, title: event.sourceLabel } : null',
          },
        },
        { $setLocal: 'chooserOpen', value: true },
      ],
    },
  };
}

/**
 * After something is made from the chooser: connect it to the card the line came from, if a line
 * brought the chooser up. `id` is an expression for the new record's id, `type` for its kind. The
 * connection runs from the card the line was dragged out of, as a line drawn between two cards does.
 */
export function connectNew(id: string, type: string): SchemaProp[] {
  return [
    {
      $if: {
        condition: { $: `local.newFrom && ${id}` },
        then: {
          $invoke: 'ops.core.connectRecords',
          args: [
            {
              $: `{ source: local.newFrom.id, sourceType: local.newFrom.type, sourceTitle: local.newFrom.title, target: ${id}, targetType: ${type} }`,
            },
          ],
        },
      },
    },
    { $setLocal: 'newFrom', value: null },
  ];
}

/**
 * The order of the chooser's built-in section: tasks and events, which are what a meeting mostly
 * produces, then media, then the rest. Named rather than sorted by a flag because the choice is this
 * canvas's — another picker over the same list has its own reasons. A kind not named here follows.
 */
const LEADING_KINDS = [
  'TaskBlock',
  'EventBlock',
  'ImageBlock',
  'AudioBlock',
  'VideoBlock',
  'TextBlock',
  'FileBlock',
  'LocationBlock',
  'LinkBlock',
  'CodeBlock',
  'TagBlock',
  'CalloutBlock',
];

/** Back to the chooser, from whichever form or composer it opened. */
export const BACK_TO_CHOOSER: SchemaProp[] = [{ $setLocal: 'chooserOpen', value: true }];

/**
 * "What goes here?" — anything this space can make, as `typePicker`'s searchable grid.
 *
 * The note first (a collection, written in the composer — its description says it is a document of
 * blocks, which is what tells it apart from Text), then this space's own types, then WE's blocks led by
 * tasks and events. Each card's glyph is drawn in its kind's colour, on its kind's tint, as the
 * kind's cards are on the canvas.
 *
 * A composed kind opens the composer. Anything else opens the record form held in the route's locals
 * (`openRecordForm`) on the kind picked, aimed at the canvas and the point. Nothing is written until
 * the form or the composer is saved.
 */
export function newThingChooser(canvas: SchemaProp, home?: SchemaProp): SchemaNode {
  const close: SchemaProp = { $setLocal: 'chooserOpen', value: false };
  return {
    type: '$if',
    props: {
      condition: { $: 'local.chooserOpen' },
      then: {
        type: 'we-modal',
        // Wide enough for three columns of cards where the screen has room; it narrows with the screen.
        props: { size: 'lg', close },
        children: [
          { type: 'we-text', slot: 'header', props: { variant: 'heading-md' }, children: ['Add to the canvas'] },
          typePicker({
            lead: LEADING_KINDS,
            composedLabel: 'Note',
            composedIcon: 'note',
            // A kind's colour is looked up by its *name*; a picker entry is the whole row.
            fill: (kind: string) => kindGlyph(`${kind}.value`),
            disc: (kind: string) => kindDisc(`${kind}.value`),
            pick: (kind) => [
              close,
              { $setLocal: 'newKind', value: { $: `${kind}.value` } },
              {
                $if: {
                  condition: { $: `${kind}.via == 'composer'` },
                  then: { $setLocal: 'newNoteOpen', value: true },
                  else: openRecordForm({
                    entity: { $: `${kind}.value` },
                    canvas,
                    at: { $: 'local.newAt' },
                    ...(home !== undefined && { home }),
                  }),
                },
              },
            ],
          }),
        ],
      },
    },
  };
}

/**
 * A note, composed onto the canvas at the point that was double-clicked.
 *
 * One action, because it is one act: the note and the coordinate that says where it sits land as
 * a single commit, so nothing watching the data layer sees a note in the tray for as long as the
 * placement takes to arrive. The same handshake the graph section's canvas uses.
 */
export function newNoteModal(canvas: SchemaProp): SchemaNode {
  return composerModal({
    openLocal: 'newNoteOpen',
    title: 'New note',
    saveLabel: 'Add',
    saveAction: {
      $invoke: 'weApp.content.createCardOnCanvas',
      // `arg` first: the serialized tree, then where it goes.
      args: [{ $: 'arg' }, { canvas, at: { $: 'local.newAt' } }],
    },
    // `result` is the new card's id.
    onSaved: [...connectNew('result', "'CollectionBlock'"), { $setLocal: 'newAt', value: null }],
    back: BACK_TO_CHOOSER,
    // The disc the chooser drew a note with — its glyph, in the note's colour.
    icon: { name: 'note', color: { $: kindGlyph("'CollectionBlock'") } },
  });
}
