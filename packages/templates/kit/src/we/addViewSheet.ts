/**
 * Add a view: one sheet with three ways in, wherever a space adds a view — the panel's Views & modules,
 * a template's own "+" beside its list of views.
 *
 * - **Describe it.** The words go to the assistant, in its field for the person to send
 *   (`shell.openAssistantWith`); it builds the view, with an Undo, as it does anything else.
 * - **From the library.** The views that fit what this space holds, from every slot of its template
 *   (`spaceSettings.viewSlots[].options`). Pressing one picks it; Preview shows it in its slot for this
 *   reader only (the address's `view-<slot>`), and Add puts it in the space's list for everyone
 *   (`ops.core.placeView`). The whole library is a press further, on its own page.
 * - **Start blank.** The editor, on an empty view in the slot chosen (`shell.startView`).
 *
 * The sheet is the caller's to open: it shows while `local.<open>` is true, and the caller declares
 * that local. Picked and chosen-door state is the sheet's own.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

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

/** Every view the space's slots could show, each with the slot it is for: `{ id, name, icon, slot, slotLabel, row }`. */
const OPTIONS =
  "flat(spaceSettings.viewSlots.map(s, s.options.map(o, { id: o.id, name: o.name, icon: o.icon, entity: o.entity ?? s.accepts.entity ?? '', fromSpace: o.fromSpace, slot: s.id, slotLabel: s.label, row: s.id + '|' + o.id })))";

/** Of those, what the chips show: all of them, or only this space's own. */
const SHOWN = `local.addViewMine ? ${OPTIONS}.filter(o, o.fromSpace) : ${OPTIONS}`;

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
      args: [{ $: "'Add a view to ' + (" + toWords(opts.to) + ") + ': ' + trim(local.addViewWords)" }],
    },
  ];
  return {
    type: 'Row',
    props: {
      /* pinned: no family: the mock's sheet measure */ gap: '200',
      ay: 'center',
      height: 'var(--we-size-1100)',
      px: '250',
      r: 'input',
      border: '1px solid border',
      bg: 'surface-sunken',
    },
    children: [
      { type: 'we-icon', props: { name: 'sparkle', size: '400', color: 'accent-text' } },
      {
        type: 'we-input',
        props: {
          flex: '1',
          bg: 'transparent',
          border: 'none',
          px: '0',
          color: 'text-muted',
          value: { $: 'local.addViewWords' },
          placeholder: 'A board of decisions by the call they came from…',
          onInput: { $setLocal: 'addViewWords', value: { $: 'event.detail' } },
          onFocus: { $setLocal: 'addViewDoor', value: 'describe' },
          onKeyDown: {
            $if: { condition: { $: "arg.detail.key == 'Enter' && trim(local.addViewWords)" }, then: ask },
          },
        },
      },
      text(['Enter'], { fontSize: '50', color: 'text-faint', px: '100', r: '250', border: '1px solid border' }),
    ],
  };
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
                { $invoke: 'navigation.navigate', args: ['~/examples', { query: { show: opts.library ?? 'views' } }] },
              ]),
              chip('Mine', 'local.addViewMine', { $setLocal: 'addViewMine', value: true }),
            ],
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
                $: "local.addViewMine ? 'This space has no views of its own yet.' : 'Nothing in the library fits what this space holds yet.'",
              },
            ],
            { variant: 'footnote', color: 'text-muted', py: '400' },
          ),
        },
      },
    ],
  };
}

/** Start blank: the slots a view can go in, each opening the editor on an empty one there. */
const blank = (open: string): SchemaNode => ({
  type: 'Column',
  props: { gap: 'tight' },
  children: [
    text(['Where it goes'], {
      variant: 'footnote',
      color: 'text-faint',
      textTransform: 'uppercase',
      letterSpacing: 'wide',
    }),
    {
      type: '$each',
      props: { items: { $: 'spaceSettings.viewSlots' }, as: 'slot', key: 'id' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            width: '100%',
            ax: 'start',
            onClick: [
              { $setLocal: open, value: false },
              {
                $invoke: 'shell.startView',
                args: [{ $: '{ id: slot.id, label: slot.label, accepts: slot.accepts }' }],
              },
            ],
          },
          children: [{ type: 'we-icon', props: { name: 'note-pencil' } }, text([{ $: 'slot.label' }])],
        },
      ],
    },
  ],
});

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
          addViewDoor: { type: 'string', initial: 'library' },
          addViewWords: { type: 'string', initial: '' },
          addViewMine: { type: 'boolean', initial: false },
          // The first that fits, so Preview and Add have something to act on from the start.
          addViewPicked: { type: 'string', initial: { $: `first(${OPTIONS}).row ?? ''` } },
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
                children: [
                  text(['Add a view'], { variant: 'heading', fontSize: '500' }),
                  text([{ $: `'to ' + (${to}) + ' in ' + spaceSettings.currentSpace.name` }], {
                    fontSize: '150',
                    color: 'text-muted',
                  }),
                ],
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
              describeLine(opts),
              {
                type: '$if',
                props: {
                  condition: { $: "local.addViewDoor == 'blank'" },
                  then: blank(opts.open),
                  else: library(opts),
                },
              },
              {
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
                    children: [
                      { type: 'we-icon', props: { name: 'plus', size: '375' } },
                      text([{ $: `'Add to ' + (${to})` }]),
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
}
