/**
 * Add a view: one sheet with three ways in, wherever a space adds a view — the panel's Views & modules,
 * a template's own "+" beside its list of views. The way chosen decides what is under the three cards:
 * the sheet opens on Describe it, and only the chosen way's part is drawn.
 *
 * - **Describe it.** The words go to the assistant, in its field for the person to send
 *   (`shell.openAssistantWith`); it builds the view, with an Undo, as it does anything else.
 * - **From the library.** The views that fit what this space holds, from every slot of its template
 *   (`spaceSettings.viewSlots[].options`), searched by name. Pressing one picks it; Preview shows it in its slot for this
 *   reader only (the address's `view-<slot>`), and Add puts it in the space's list for everyone
 *   (`ops.core.placeView`). The whole library is a press further, on its own page.
 * - **Start blank.** A name; then the editor, on an empty view of that name (`shell.startView`).
 *
 * Under whichever way is chosen, where the template has more than one slot: **Shows in**, the part of
 * the space the view is drawn in. One choice for all three ways: it goes with the words to the
 * assistant, narrows the library to the views for that slot, and is where a blank view starts.
 *
 * The sheet is the caller's to open: it shows while `local.<open>` is true, and the caller declares
 * that local. Picked and chosen-door state is the sheet's own.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { askLine } from './askLine.ts';
import { openLibrary } from './openLibrary.ts';
import { pressCard } from './pressCard.ts';

export interface AddViewSheetOptions {
  /** The boolean local that shows it. **The caller declares it.** */
  open: string;
  /**
   * Where the view goes, in words, after "Add a view to" in the title and on the Add button: "Work",
   * "this space". An expression or plain text.
   */
  to: string | { $: string };
  /** The library page to open from All views. Default the views shelf. */
  library?: string;
}

/**
 * The slots new views are offered for: every one, unless the template names those it offers
 * (`meta.viewSlots`), which then come in its order and under its names.
 */
const SLOTS = 'spaceSettings.viewSlots.filter(s, s.offered != false)';

/** Every view the space's slots could show, each with the slot it is for: `{ id, name, icon, slot, slotLabel, row }`. */
const OPTIONS = `flat(${SLOTS}.map(s, s.options.map(o, { id: o.id, name: o.name, icon: o.icon, entity: o.entity ?? s.accepts.entity ?? '', fromSpace: o.fromSpace, slot: s.id, slotLabel: s.label, row: s.id + '|' + o.id })))`;

/** Whether there is a slot to choose: one slot, and Shows in is not asked. */
const SLOTS_TO_CHOOSE = `count(${SLOTS}) > 1`;

/**
 * The slot to open on: where the space's listed views already go; else the first slot that shows the
 * space itself, rather than one for a single record.
 */
const DEFAULT_SLOT = `find(${SLOTS}, { id: split(first(spaceSettings.currentSpace.placedViews ?? []) ?? '', '|')[0] }) ?? first(${SLOTS}.filter(s, s.accepts.subject == 'space')) ?? first(${SLOTS})`;

/** The slot the view shows in: the one chosen under Shows in, else the one opened on. */
const SLOT = `find(${SLOTS}, { id: local.addViewSlot }) ?? ${DEFAULT_SLOT}`;

/** The library's views for a slot, by its id. */
const OPTIONS_IN = (slotId: string) => `${OPTIONS}.filter(o, o.slot == ${slotId})`;

/**
 * Of those, what the cards show: the chosen slot's, where there is a choice; all of them, or only
 * this space's own; and of those, what the search finds.
 */
const SHOWN = `(${SLOTS_TO_CHOOSE} ? ${OPTIONS_IN(`(${SLOT}).id`)} : ${OPTIONS}).filter(o, !local.addViewMine || o.fromSpace).filter(o, contains(lower(o.name + ' ' + o.slotLabel), lower(trim(local.addViewSearch))))`;

/** The view picked, as its row (`<slot>|<view>`), or empty. */
const PICKED = 'local.addViewPicked';
const PICKED_OPTION = `find(${OPTIONS}, { row: ${PICKED} })`;

/** A view already in the space's list, which Add would only move. */
const PLACED = 'spaceSettings.currentSpace.placedViews ?? []';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

/**
 * One of the three ways in: its glyph on a soft tile, its name and a line on what it does. The one
 * chosen is lifted (the raised surface and the strong border) rather than lit: the lit card is the
 * library's, the view picked.
 */
const door = (key: string, icon: string, title: string, sub: string, also: SchemaProp[] = []): SchemaNode => {
  const on = `local.addViewDoor == '${key}'`;
  return pressCard(
    on,
    [{ $setLocal: 'addViewDoor', value: key }, ...also],
    [
      {
        type: 'Row',
        props: {
          /* pinned: no family: the mock's sheet measure */ gap: '300',
          ay: 'center',
          /* pinned: no family: the mock's sheet measure */ py: '300',
          px: '350',
        },
        children: [
          {
            type: 'Column',
            props: {
              width: '2.25rem',
              height: '2.25rem',
              r: '450',
              ax: 'center',
              ay: 'center',
              bg: 'accent-soft',
              color: 'accent-text',
              flexShrink: '0',
            },
            children: [{ type: 'we-icon', props: { name: icon, size: '450' } }],
          },
          {
            type: 'Column',
            props: { gap: '0', minWidth: '0' },
            children: [
              text([title], { variant: 'title', fontSize: '200' }),
              text([sub], { fontSize: '100', color: 'text-faint' }),
            ],
          },
        ],
      },
    ],
    {
      bg: { $: `(${on}) ? 'surface-raised' : 'surface'` },
      border: { $: `(${on}) ? '1px solid border-strong' : '1px solid border'` },
      shadow: 'none',
      hoverProps: { borderColor: 'border-strong' },
    },
  );
};

/** A chip of the library's filter. */
const chip = (label: string, on: string, onClick: SchemaProp): SchemaNode => ({
  type: 'we-button',
  props: { size: 'sm', r: 'pill', variant: 'outline', height: 'var(--we-size-650)', pressed: { $: on }, onClick },
  children: [label],
});

/** One view of the library: its mark on a sunken tile, its name, and what it is for. */
const viewCard: SchemaNode = pressCard(
  `${PICKED} == view.row`,
  { $setLocal: 'addViewPicked', value: { $: 'view.row' } },
  [
    {
      type: 'Column',
      props: {
        height: '92px',
        mb: '150',
        r: '450',
        bg: 'surface-sunken',
        ax: 'center',
        ay: 'center',
        color: 'text-muted',
      },
      children: [{ type: 'we-icon', props: { name: { $: "view.icon ? view.icon : 'squares-four'" }, size: '700' } }],
    },
    text([{ $: 'view.name' }], { variant: 'title', fontSize: '200', truncate: true }),
    text([{ $: "view.slotLabel + (view.fromSpace ? ' · this space' : '')" }], {
      fontSize: '100',
      color: 'text-faint',
      truncate: true,
    }),
  ],
  { p: '200', /* pinned: no family: the mock's sheet measure */ gap: '50', r: '550' },
);

/** The line the Describe door is: what to build, sent to the assistant to read and send. */
function describeLine(opts: AddViewSheetOptions): SchemaNode {
  const ask: SchemaProp[] = [
    { $setLocal: opts.open, value: false },
    {
      $invoke: 'shell.openAssistantWith',
      args: [
        {
          $: `'Add a view to ' + (${toWords(opts.to)}) + (${SLOTS_TO_CHOOSE} ? ', shown in ' + (${SLOT}).label : '') + ': ' + trim(local.addViewWords)`,
        },
      ],
    },
  ];
  return askLine({
    words: 'addViewWords',
    placeholder: 'A board of decisions by the call they came from…',
    send: ask,
    onFocus: { $setLocal: 'addViewDoor', value: 'describe' },
  });
}

/** `to` as an expression, for building sentences with it. */
function toWords(to: string | { $: string }): string {
  return typeof to === 'string' ? `'${to.replace(/'/g, "\\'")}'` : to.$;
}

/** The library: what fits, as a grid of cards to pick from. */
function library(opts: AddViewSheetOptions): SchemaNode {
  return {
    type: 'Column',
    props: { /* pinned: no family: the mock's sheet measure */ gap: '400', minHeight: '0' },
    children: [
      {
        type: 'Row',
        props: { ay: 'center', gap: '150', wrap: true },
        children: [
          text(['From the library · fits what this space holds'], { variant: 'overline', flex: '1' }),
          {
            type: 'Row',
            props: { gap: '150' },
            children: [
              chip('Suggested', '!local.addViewMine', { $setLocal: 'addViewMine', value: false }),
              chip('All views', 'false', [
                { $setLocal: opts.open, value: false },
                ...openLibrary(opts.library ?? 'views'),
              ]),
              chip('Mine', 'local.addViewMine', { $setLocal: 'addViewMine', value: true }),
            ],
          },
        ],
      },
      {
        type: 'we-input',
        props: {
          label: 'Search the library',
          placeholder: 'Search views by name…',
          value: { $: 'local.addViewSearch' },
          onInput: { $setLocal: 'addViewSearch', value: { $: 'event.detail' } },
        },
        children: [
          {
            type: 'we-icon',
            slot: 'start',
            props: { name: 'magnifying-glass', size: 'xs', color: 'text-faint', mr: '150' },
          },
        ],
      },
      {
        type: '$if',
        props: {
          condition: { $: `count(${SHOWN})` },
          then: {
            type: 'Grid',
            props: {
              columns: 3,
              /* pinned: no family: the mock's sheet measure */ gap: '300',
              maxHeight: '46vh',
              overflowY: 'auto',
              p: '50',
            },
            children: [{ type: '$each', props: { items: { $: SHOWN }, as: 'view', key: 'row' }, children: [viewCard] }],
          },
          else: text(
            [
              {
                $: `trim(local.addViewSearch) ? 'No view is called that.' : (local.addViewMine ? 'This space has no views of its own yet.' : (${SLOTS_TO_CHOOSE} ? 'Nothing in the library shows in ' + (${SLOT}).label + ' yet.' : 'Nothing in the library fits what this space holds yet.'))`,
              },
            ],
            { variant: 'footnote', color: 'text-muted', py: '400' },
          ),
        },
      },
    ],
  };
}

/** Start blank: the new view's name. */
const blank: SchemaNode = {
  type: 'we-input',
  props: {
    label: 'Name',
    placeholder: 'What the view is called',
    value: { $: 'local.addViewName' },
    onInput: { $setLocal: 'addViewName', value: { $: 'event.detail' } },
  },
};

/**
 * Shows in: the slot the view is drawn in, as chips, under whichever way in is chosen. Choosing one
 * also picks the first of its views, so the library's foot always names a card that is showing.
 */
const showsIn: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: SLOTS_TO_CHOOSE },
    then: {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'baseline', wrap: true },
          children: [
            text(['Shows in'], { variant: 'overline' }),
            text(['The part of the space the view is drawn in.'], { fontSize: '100', color: 'text-faint' }),
          ],
        },
        {
          type: 'Row',
          props: { gap: '150', wrap: true },
          children: [
            {
              type: '$each',
              props: { items: { $: SLOTS }, as: 'slot', key: 'id' },
              children: [
                {
                  type: 'we-button',
                  props: {
                    size: 'sm',
                    r: 'pill',
                    variant: 'outline',
                    height: 'var(--we-size-650)',
                    pressed: { $: `(${SLOT}).id == slot.id` },
                    // The chosen part in the accent, washed: a place picked, not a filter switched on, so not the
                    // filter chips' look. In roles, so every theme draws it in its own accent.
                    bg: { $: `(${SLOT}).id == slot.id ? 'accent-soft' : 'transparent'` },
                    color: { $: `(${SLOT}).id == slot.id ? 'accent-text' : 'text-muted'` },
                    border: { $: `(${SLOT}).id == slot.id ? '1px solid accent-border' : '1px solid border'` },
                    onClick: [
                      { $setLocal: 'addViewSlot', value: { $: 'slot.id' } },
                      { $setLocal: 'addViewPicked', value: { $: `first(${OPTIONS_IN('slot.id')}).row ?? ''` } },
                    ],
                  },
                  children: [{ $: 'slot.label' }],
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

/** The sheet — see the file's docblock. */
export function addViewSheet(opts: AddViewSheetOptions): SchemaNode {
  const close: SchemaProp = { $setLocal: opts.open, value: false };
  const to = toWords(opts.to);
  return {
    type: '$if',
    props: {
      condition: { $: `local.${opts.open}` },
      then: {
        type: 'we-modal',
        // The mock's 860px: three doors and three views to a row.
        // Flush: the library scrolls itself, and the sheet's own scroller would take its gutter off the rows.
        props: { size: 'lg', maxWidth: 'min(860px, calc(100dvw - 2rem))', flush: true, close },
        $localState: {
          addViewDoor: { type: 'string', initial: 'describe' },
          addViewWords: { type: 'string', initial: '' },
          addViewSearch: { type: 'string', initial: '' },
          addViewName: { type: 'string', initial: '' },
          addViewSlot: { type: 'string', initial: '' },
          addViewMine: { type: 'boolean', initial: false },
          // The first that fits the slot opened on, so Preview and Add have something to act on from the start.
          addViewPicked: {
            type: 'string',
            initial: { $: `first(${OPTIONS_IN(`(${DEFAULT_SLOT}).id`)}).row ?? first(${OPTIONS}).row ?? ''` },
          },
        },
        children: [
          {
            type: 'Column',
            props: { /* pinned: no family: the mock's sheet measure */ gap: '400', minWidth: '0' },
            children: [
              {
                type: 'Row',
                // As tall as the sheet's close, which sits at its end.
                props: { gap: '250', ay: 'baseline', wrap: true, pb: '150' },
                children: [text(['Add a view'], { variant: 'heading', fontSize: '500' })],
              },
              {
                type: 'Grid',
                props: { columns: 3, gap: '250' },
                children: [
                  door('describe', 'sparkle', 'Describe it', 'The assistant builds it here, with an Undo'),
                  door('library', 'book-open', 'From the library', 'Views other spaces and apps use'),
                  door('blank', 'note-pencil', 'Start blank', 'Open the editor on an empty page'),
                ],
              },
              showsIn,
              {
                type: '$if',
                props: {
                  condition: { $: "local.addViewDoor == 'describe'" },
                  then: describeLine(opts),
                },
              },
              { type: '$if', props: { condition: { $: "local.addViewDoor == 'library'" }, then: library(opts) } },
              { type: '$if', props: { condition: { $: "local.addViewDoor == 'blank'" }, then: blank } },
              {
                type: '$if',
                props: { condition: { $: "local.addViewDoor == 'library'" }, then: libraryFoot(close, to) },
              },
              {
                type: '$if',
                props: { condition: { $: "local.addViewDoor == 'blank'" }, then: blankFoot(close) },
              },
            ],
          },
        ],
      },
    },
  };
}

/** The library's foot: what is picked, Preview for this reader, and Add for everyone. */
function libraryFoot(close: SchemaProp, to: string): SchemaNode {
  return {
    type: 'Row',
    props: {
      /* pinned: no family: the mock's sheet measure */ gap: '200',
      ay: 'center',
      pt: '350',
      borderTop: '1px solid border',
      wrap: true,
    },
    children: [
      {
        type: 'Row',
        props: {
          /* pinned: no family: the mock's sheet measure */ gap: '100',
          ay: 'center',
          flex: '1',
          minWidth: '0',
          color: 'text-faint',
        },
        children: [
          { type: 'we-icon', props: { name: 'eye', size: '375' } },
          text(
            [
              {
                $: `${PICKED} ? ${PICKED_OPTION}.name + ' · ' + (${PICKED} in ${PLACED} ? 'already in the list; Add moves it to the end' : 'for ' + ${PICKED_OPTION}.slotLabel) : 'Pick a view, or describe one'`,
              },
            ],
            { fontSize: '100', color: 'text-faint', truncate: true },
          ),
        ],
      },
      {
        type: 'we-button',
        props: {
          variant: 'outline',
          disabled: { $: `!${PICKED}` },
          // This reader's own choice for the slot, in the address: nothing changes for anybody else.
          onClick: [
            close,
            {
              $invoke: 'navigation.setParam',
              args: [{ $: `'view-' + ${PICKED_OPTION}.slot` }, { $: `${PICKED_OPTION}.id` }],
            },
          ],
        },
        children: ['Preview'],
      },
      {
        type: 'we-button',
        props: {
          variant: 'solid',
          disabled: { $: `!${PICKED}` },
          onClick: [
            {
              $invoke: 'ops.core.placeView',
              args: [{ $: `{ space: spaceSettings.currentSpace.id, view: ${PICKED} }` }],
            },
            close,
          ],
        },
        children: [{ type: 'we-icon', props: { name: 'plus', size: '375' } }, text([{ $: `'Add to ' + (${to})` }])],
      },
    ],
  };
}

/** Start blank's foot: the editor, on an empty view of the name given, in the part chosen. */
function blankFoot(close: SchemaProp): SchemaNode {
  return {
    type: 'Row',
    props: {
      /* pinned: no family: the mock's sheet measure, as the library's foot */ gap: '200',
      ax: 'end',
      ay: 'center',
      pt: '350',
      borderTop: '1px solid border',
    },
    children: [
      {
        type: 'we-button',
        props: {
          variant: 'solid',
          disabled: { $: `!trim(local.addViewName) || count(${SLOTS}) == 0` },
          onClick: [
            close,
            {
              $invoke: 'shell.startView',
              args: [
                { $: `{ id: (${SLOT}).id, label: (${SLOT}).label, accepts: (${SLOT}).accepts }` },
                { $: 'trim(local.addViewName)' },
              ],
            },
          ],
        },
        children: [{ type: 'we-icon', props: { name: 'note-pencil', size: '375' } }, 'Open the editor'],
      },
    ],
  };
}
