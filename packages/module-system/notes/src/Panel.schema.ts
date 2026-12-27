/**
 * The notes panel — every note you have written, and the composer to write another.
 *
 * Every piece is a fragment. Nothing here imports a framework: `BlockComposer`, `BlockRenderer` and
 * the `we-*` primitives are registry keys resolved by whichever renderer is running.
 *
 * ## Where the data is
 *
 * The personal space, named once as {@link PERSONAL}. Reads are `$query` with that dataset; writes go
 * through the module's store, because a note is a composition and only the host can write one (see
 * `store.ts`). The panel therefore has no `record.*` in it at all.
 *
 * ## The composer is inline, and saving is a button
 *
 * A note is written in the panel rather than in a modal: a scratchpad that takes over the screen is
 * not one. The composer's save is a handshake — `onReady` hands over `save()`, a button calls it, and
 * `onSave` receives the document — so a Save button is what drives it. Saving on blur or after a pause
 * would need a timer and the draft's identity across two writes (create, then update), and neither is
 * something a fragment can hold; it is a follow-up for the store, not something to fake here.
 */
import { confirmModal, loadMore, panelScroll, panelShell } from '@we/schema-kit';
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { NOTE_KIND } from './entities';

/** How many of the latest notes the quick note lists under its composer. */
const QUICK_LATEST = 3;

/**
 * How many notes the panel reads at a time.
 *
 * The list was every note somebody had ever written, newest first, with no bound — and each note
 * drawn opens its OWN `shares` drill-down to say which spaces it has been posted into. So the cost
 * was a note's worth of subscription per note, for a panel that shows the top of the list.
 */
const NOTES_PAGE = 20;
const NOTES_PAGE_FIELD = 'notesPageSize';

/** The dataset every read here names. Chrome tier only — a space's template has no such path. */
const PERSONAL = 'weApp.spaces.personalDataset';

/** The same dataset as the renderer and composer want it: the handle, for resolving stored files. */
const personalHandle = { $: `${PERSONAL}.handle` };

/** A note's dataset key, as a reference names it — so a note dragged into the Pocket is kept by reference. */
const personalKey = { $: `'p:' + ${PERSONAL}.id` };

/**
 * A composer and its two buttons — shared by a new note and an edit, which differ only in what they
 * start from and which action saves.
 *
 * The `$localState` sits on this node rather than on the panel so an edit open on one card and a new
 * note open at the top each hold their own `save()`: one function slot shared by both would call
 * whichever composer mounted last.
 */
function editor(opts: {
  editorState?: SchemaProp;
  save: Record<string, SchemaProp>;
  cancel: SchemaProp;
  /** Without the block handles and their gutter: a small composer whose menu is a slash away. */
  plain?: boolean;
}): SchemaNode {
  return {
    type: 'Column',
    props: { gap: 'related', width: '100%' },
    $localState: {
      /** The composer's own `save()`, handed over by `onReady`. Read by `$callLocal`. */
      saveNote: { type: 'function', initial: null },
    },
    children: [
      {
        type: 'Column',
        // `pl` clears the composer's left gutter, where the slash-command affordance sits.
        props: { width: '100%', bg: 'surface-raised', r: '300', p: '300', ...(!opts.plain && { pl: '900' }) },
        children: [
          {
            type: 'BlockComposer',
            props: {
              ...(opts.editorState !== undefined && { editorState: opts.editorState }),
              // Stored files in a note are addresses in the personal space; without this the composer
              // would try to fetch them from whichever space is on screen, and draw broken pictures.
              dataset: personalHandle,
              ...(opts.plain && { handles: false }),
              onReady: { $setLocal: 'saveNote', value: { $: 'event.save' } },
              onSave: [opts.save],
            },
          },
        ],
      },
      {
        type: 'Row',
        props: { gap: 'related', ax: 'end', width: '100%' },
        children: [
          {
            type: 'we-button',
            props: { variant: 'ghost', size: 'sm', onClick: opts.cancel },
            children: ['Cancel'],
          },
          {
            type: 'we-button',
            props: {
              variant: 'solid',
              size: 'sm',
              loading: { $: "modules.notes.saving != ''" },
              disabled: { $: "modules.notes.saving != ''" },
              onClick: { $callLocal: 'saveNote' },
            },
            children: ['Save'],
          },
        ],
      },
    ],
  };
}

/** One icon button with a tooltip — the card's actions all have this shape. */
function iconAction(opts: {
  label: string;
  icon: string;
  onClick: SchemaProp;
  disabled?: SchemaProp;
  loading?: SchemaProp;
}): SchemaNode {
  return {
    type: 'we-tooltip',
    props: { content: opts.label },
    children: [
      {
        type: 'we-button',
        props: {
          label: opts.label,
          variant: 'ghost',
          size: 'sm',
          square: true,
          onClick: opts.onClick,
          ...(opts.disabled !== undefined && { disabled: opts.disabled }),
          ...(opts.loading !== undefined && { loading: opts.loading }),
        },
        children: [{ type: 'we-icon', props: { name: opts.icon } }],
      },
    ],
  };
}

/**
 * Where a note has been shared — a line per post it became, each going to that post.
 *
 * Read from `NoteShare` beside the note rather than from anything in the space: the post carries no
 * link back, on purpose. See `entities.ts`.
 */
const sharedIn: SchemaNode = {
  type: '$each',
  props: { items: { $: 'local.shares' }, as: 'share' },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center' },
      children: [
        { type: 'we-icon', props: { name: 'share-network', size: 'sm', color: 'text-faint' } },
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'xs',
            onClick: { $invoke: 'navigation.openRecordRef', args: [{ $: 'share.ref' }] },
          },
          children: [{ $: "share.spaceName ? 'Shared in ' + share.spaceName : 'Shared'" }],
        },
        {
          type: 'we-timestamp',
          props: { value: { $: 'share.sharedAt' }, relative: true, fontSize: '100', color: 'text-faint' },
        },
      ],
    },
  ],
};

/**
 * One note — drawn, or open for editing.
 *
 * Draggable as the record it is, so it can be dropped into the Pocket and filed in a folder beside
 * whatever it is about. The two modules never name each other: the drag carries a reference, and the
 * Pocket keeps references.
 */
const noteCard: SchemaNode = {
  type: 'we-draggable',
  props: {
    entity: 'CollectionBlock',
    recordId: { $: 'note.id' },
    datasetKey: personalKey,
    label: { $: "note.textContent ? note.textContent : 'Note'" },
    icon: 'note',
    preview: { content: { $: 'note.editorState' }, date: { $: 'note.createdAt' } },
    // Not while it is open for editing: a press in the composer is selecting text, not picking up.
    disabled: { $: 'local.editing == note.id' },
  },
  children: [
    {
      type: 'Column',
      props: { bg: 'surface', r: '300', p: '300', gap: 'related', width: '100%' },
      $queries: {
        shares: { entity: 'NoteShare', where: { noteId: { $: 'note.id' } }, dataset: PERSONAL },
      },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'local.editing == note.id' },
            then: editor({
              editorState: { $: 'note.editorState' },
              save: {
                $invoke: 'modules.notes.update',
                args: [{ $: 'note.id' }, { $: 'arg' }],
                onSuccess: [{ $setLocal: 'editing', value: '' }],
              },
              cancel: { $setLocal: 'editing', value: '' },
            }),
            else: {
              type: 'BlockRenderer',
              props: {
                editorState: { $: 'note.editorState' },
                dataset: personalHandle,
                // A picture or a paragraph out of a note, into the Pocket or a space, on its own.
                blockDrag: { within: { $: 'note.id' }, datasetKey: personalKey },
              },
            },
          },
        },
        {
          type: 'Row',
          props: { gap: 'tight', ay: 'center', width: '100%' },
          children: [
            {
              type: 'we-timestamp',
              props: { value: { $: 'note.createdAt' }, relative: true, fontSize: '100', color: 'text-faint' },
            },
            { type: 'Column', props: { flex: '1' } },
            iconAction({
              label: 'Edit',
              icon: 'pencil-simple',
              onClick: { $setLocal: 'editing', value: { $: 'note.id' } },
              disabled: { $: 'local.editing == note.id' },
            }),
            iconAction({
              label: 'Share into this space as a post',
              icon: 'share-network',
              onClick: { $setLocal: 'confirmShareId', value: { $: 'note.id' } },
              // Nowhere to share into outside a space. Disabled rather than hidden, so the action is
              // discoverable before it is available.
              disabled: { $: '!currentDataset' },
              loading: { $: 'modules.notes.sharing == note.id' },
            }),
            iconAction({
              label: 'Delete',
              icon: 'trash',
              onClick: { $setLocal: 'confirmDeleteId', value: { $: 'note.id' } },
            }),
          ],
        },
        sharedIn,
        {
          type: '$if',
          props: {
            condition: {
              $: 'modules.notes.lastError && (modules.notes.saving == note.id || local.editing == note.id)',
            },
            then: {
              type: 'we-text',
              props: { variant: 'footnote', color: 'danger-text' },
              children: [{ $: 'modules.notes.lastError' }],
            },
          },
        },
      ],
    },
  ],
};

/**
 * Sharing is publishing, so it asks.
 *
 * A note is private and a post is not, and the step between them should be a decision rather than a
 * misclick on the icon beside Edit.
 */
const confirmShare = confirmModal({
  open: { $: 'local.confirmShareId' },
  close: { $setLocal: 'confirmShareId', value: '' },
  tone: 'accent',
  icon: 'share-network',
  title: 'Share this note?',
  body: {
    $: "spaceSettings.currentSpace.name ? 'It will be posted in ' + spaceSettings.currentSpace.name + ', where its members can read it.' : 'It will be posted in this space, where its members can read it.'",
  },
  detail: 'A copy is posted. Editing the note afterwards does not change the post.',
  confirmLabel: 'Share',
  confirm: {
    $invoke: 'modules.notes.share',
    args: [{ $: 'local.confirmShareId' }, { $: 'spaceSettings.currentSpace.name' }],
  },
  busy: { $: "modules.notes.sharing != ''" },
});

const confirmDelete = confirmModal({
  open: { $: 'local.confirmDeleteId' },
  close: { $setLocal: 'confirmDeleteId', value: '' },
  title: 'Delete this note?',
  body: 'It cannot be recovered.',
  detail: 'Posts it was shared as stay where they are.',
  confirmLabel: 'Delete',
  confirm: { $invoke: 'modules.notes.remove', args: [{ $: 'local.confirmDeleteId' }] },
  busy: { $: "modules.notes.saving != ''" },
});

/** The docked panel. */
export const panel: SchemaNode = {
  type: '$if',
  props: {
    // The personal space, not a current space: notes are yours wherever you are, including outside
    // every space. Absent only for the frames before its schema is installed.
    condition: { $: PERSONAL },
    then: {
      ...panelShell({
        title: 'Notes',
        aside: {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'soft',
            disabled: { $: 'local.composing' },
            onClick: { $setLocal: 'composing', value: true },
          },
          children: [
            {
              type: 'Row',
              props: { gap: 'tight', ay: 'center' },
              children: [{ type: 'we-icon', props: { name: 'plus', size: 'sm' } }, 'New note'],
            },
          ],
        },
        children: [
          {
            // Mounted only while open, so each new note starts from an empty composer: remounting is
            // what resets it, the same reason `composerModal` is an `$if`.
            type: '$if',
            props: {
              condition: { $: 'local.composing' },
              then: editor({
                save: {
                  $invoke: 'modules.notes.create',
                  args: [{ $: 'arg' }],
                  onSuccess: [{ $setLocal: 'composing', value: false }],
                },
                cancel: { $setLocal: 'composing', value: false },
              }),
            },
          },
          panelScroll({
            children: [
              {
                type: 'Column',
                props: { gap: 'peers', width: '100%' },
                children: [
                  {
                    type: '$if',
                    props: {
                      condition: { $: 'count(local.notes)' },
                      then: {
                        type: '$each',
                        props: { items: { $: 'local.notes' }, as: 'note' },
                        children: [noteCard],
                      },
                      else: {
                        type: 'we-text',
                        props: { variant: 'footnote', color: 'text-muted' },
                        children: [
                          'Notes are private to you and follow you between spaces. Share one into a space when it is ready to be a post.',
                        ],
                      },
                    },
                  },
                  /*
                    A page at a time — see `NOTES_PAGE`.

                    The panel is read from the top, newest first, so a page is what anybody looks at.
                    It also bounds the per-note `shares` subscription, which is one drill-down for
                    every note drawn: unbounded, somebody with two hundred notes held two hundred of
                    them open to say which spaces each had been shared into.
                  */
                  loadMore({ field: NOTES_PAGE_FIELD, rowsLocal: 'notes', pageSize: NOTES_PAGE }),
                ],
              },
            ],
          }),
          confirmShare,
          confirmDelete,
        ],
      }),
      $localState: {
        [NOTES_PAGE_FIELD]: { type: 'number', initial: NOTES_PAGE },
        composing: { type: 'boolean', initial: false },
        /** The note open for editing, or empty. One at a time: two open editors is two unsaved drafts. */
        editing: { type: 'string', initial: '' },
        confirmShareId: { type: 'string', initial: '' },
        confirmDeleteId: { type: 'string', initial: '' },
      },
      $queries: {
        // Every note, newest first. A note is a post in the personal space — see `entities.ts`.
        notes: {
          entity: 'CollectionBlock',
          where: { kind: NOTE_KIND },
          order: { createdAt: 'desc' },
          limit: { $: `local.${NOTES_PAGE_FIELD}` },
          dataset: PERSONAL,
        },
      },
    },
  },
};

/**
 * A drop-in trigger a template can place wherever it likes.
 *
 * Through the host, because the host holds the flag: `launchModule` takes a panel's dock id and does
 * what the rail's button does, including bringing a panel that is open but out of sight into view.
 */
export const toggleButton: SchemaNode = {
  type: 'we-button',
  props: { variant: 'ghost', size: 'sm', onClick: { $invoke: 'shell.launchModule', args: ['notes:main'] } },
  children: [{ type: 'we-icon', props: { name: 'note' } }],
};

/**
 * A note written in place, for a page that is not the notes panel — Home's "Quick note". Saving files
 * it with the rest of the person's notes and starts a fresh one; Cancel clears what was typed.
 *
 * The composer is drawn once per round (`noteRound`), so a new round is an empty composer: it holds
 * what was typed itself, and there is no other way to empty it.
 */
export const quickNote: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', width: '100%' },
  $localState: { noteRound: { type: 'number', initial: 0 } },
  $queries: {
    // The latest few, so a note saved here is seen landing, and is there after a reload.
    latest: {
      entity: 'CollectionBlock',
      where: { kind: NOTE_KIND },
      // What the rows show, and not every block id in each note.
      select: ['textContent', 'createdAt'],
      order: { createdAt: 'desc' },
      limit: QUICK_LATEST,
      dataset: PERSONAL,
    },
  },
  children: [
    {
      type: '$each',
      props: { items: { $: '[local.noteRound]' }, as: 'round' },
      children: [
        editor({
          // No handles: a card on a page other panels squeeze, where a slash opens the menu.
          plain: true,
          save: {
            $invoke: 'modules.notes.create',
            args: [{ $: 'arg' }],
            onSuccess: [{ $setLocal: 'noteRound', value: { $: 'local.noteRound + 1' } }],
          },
          cancel: { $setLocal: 'noteRound', value: { $: 'local.noteRound + 1' } },
        }),
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: "modules.notes.lastError != ''" },
        then: {
          type: 'we-text',
          props: { variant: 'footnote', color: 'danger-text' },
          children: [{ $: 'modules.notes.lastError' }],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: 'count(local.latest) > 0' },
        then: {
          type: 'Column',
          props: { gap: '0', width: '100%' },
          children: [
            {
              type: '$each',
              props: { items: { $: 'local.latest' }, as: 'note' },
              children: [
                {
                  type: 'we-button',
                  props: {
                    variant: 'ghost',
                    size: 'sm',
                    width: '100%',
                    ax: 'start',
                    onClick: { $invoke: 'shell.launchModule', args: ['notes:main'] },
                  },
                  children: [
                    {
                      type: 'Row',
                      props: { gap: 'related', ay: 'center', width: '100%', minWidth: '0' },
                      children: [
                        { type: 'we-icon', props: { name: 'note', size: 'xs', color: 'text-faint' } },
                        {
                          type: 'we-text',
                          props: { truncate: true, flex: '1', minWidth: '0', fontSize: '200' },
                          children: [{ $: "note.textContent ? note.textContent : 'Note'" }],
                        },
                        {
                          type: 'we-timestamp',
                          props: {
                            value: { $: 'note.createdAt' },
                            relative: true,
                            fontSize: '100',
                            color: 'text-faint',
                          },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'sm',
                ax: 'start',
                onClick: { $invoke: 'shell.launchModule', args: ['notes:main'] },
              },
              children: ['All notes'],
            },
          ],
        },
      },
    },
  ],
};
