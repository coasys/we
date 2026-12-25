import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { discussionSection, kindGlyph } from '@we/template-kit';

import { DNA_OPEN } from '../app.ts';
import { coreKindLabel } from '../labels.ts';
import { col, icon, iconButton, muted, panel, row, section, text } from '../parts.ts';
import { arrangeChildren, CANVAS, CLEAR_CARD, openPage } from './canvas.ts';
import { dnaEditor } from './dna.ts';
import { dnaViews } from './views.ts';

/**
 * What stands over the canvas: a left panel, a right panel and a page, each absolutely placed in the
 * space, so the canvas stays mounted — and where it is — under all three.
 *
 * Each side holds at most one panel. The left is the Social DNA's (opened from the bar's DNA button,
 * `left=dna` in the address); the right is the card selected on the canvas (`card`, as everywhere in
 * WE). The page slot is for what takes the whole window under the bar: a record's own page, which
 * the host appends to every template, and the pages later steps add.
 *
 * On a phone a panel is the width of the window less a margin, and the page the whole of it.
 */

const TYPE = 'navigation.params.cardType';

/** What the card is called: the field its subject class names as its title. */
const TITLE = `first([row[recordTypes.displays[${TYPE}].title], 'Untitled'].filter(v, v))`;

/** The card's subject class, named in its colour. */
const kindTag: SchemaNode = row(
  { gap: 'tight' },
  icon('circle', { weight: 'fill', size: 'xs', color: { $: kindGlyph(TYPE) } }),
  text({ $: coreKindLabel(TYPE) }, { fontWeight: 'semibold', color: { $: kindGlyph(TYPE) } }),
);

/**
 * Where the card stands in each flow it is in: its state, and the states it may move to next. Pressing
 * one is `workflows.move`, which asks for agreement where the flow says so; the asks waiting on the
 * card are answered here too (Agree, or Withdraw one's own).
 */
const flows: SchemaNode = {
  type: '$each',
  props: { items: { $: '(workflows.byRecord[row.id] ?? [])' }, as: 'inWorkflow' },
  children: [
    section(
      'Where it stands',
      row(
        { gap: 'tight', wrap: true },
        text({ $: 'inWorkflow.label' }, { color: 'text-muted', variant: 'footnote' }),
        { type: 'we-badge', props: { tone: 'accent' }, children: [{ $: 'inWorkflow.stateLabel' }] },
        {
          type: '$each',
          props: { items: { $: 'inWorkflow.next' }, as: 'to' },
          children: [
            row({ gap: 'tight' }, muted('→'), {
              type: 'we-button',
              props: {
                size: 'sm',
                variant: 'outline',
                onClick: {
                  $invoke: 'workflows.move',
                  args: [{ $: 'inWorkflow.workflow' }, { $: 'row.id' }, { $: 'to.name' }],
                },
              },
              children: [{ $: 'to.label' }],
            }),
          ],
        },
      ),
      {
        type: '$each',
        props: { items: { $: 'inWorkflow.asks' }, as: 'ask' },
        children: [
          row(
            { gap: 'tight', wrap: true },
            muted(
              { $: '`Asked to move to ${ask.toLabel} · ${count(ask.approvers)} of ${ask.needs}`' },
              {
                variant: 'footnote',
              },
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
                    onClick: { $invoke: 'workflows.withdraw', args: [{ $: 'inWorkflow.workflow' }, { $: 'row.id' }] },
                  },
                  children: ['Withdraw'],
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
                  children: ['Agree'],
                },
              },
            },
          ),
        ],
      },
    ),
  ],
};

/** Where it came from: a record a call's reading made says so, with who ran it and when. */
const origin: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'row.extractedFrom' },
    then: section(
      'From the call',
      col(
        { p: '300', r: 'surface', bg: 'surface-sunken', gap: 'tight' },
        {
          type: '$if',
          props: {
            condition: { $: 'row.summary ?? row.text' },
            then: text({ $: 'row.summary ?? row.text' }, { italic: true }),
          },
        },
        {
          type: '$agent',
          props: { did: { $: 'row.author' }, as: 'author' },
          children: [
            row(
              { gap: 'tight', wrap: true },
              muted(
                { $: "'Interpreted from the conversation · run by ' + author.name + ' · '" },
                { variant: 'footnote' },
              ),
              { type: 'we-timestamp', props: { value: { $: 'row.createdAt' }, relative: true, fontSize: '100' } },
            ),
          ],
        },
      ),
    ),
  },
};

/** The outline's row for the card on screen, and the placement that says where it stands. */
const CARD_ROW = 'first(local.outlineRows.filter(r, r.recordId == row.id && !r.ref))';
/*
  The placement the canvas draws for the card, chosen as the canvas chooses it (`drawnPlacement` in
  `@we/entities`): a width-less row, the latest written, the highest id among equals. A card two people
  placed at once has two, and the first one listed is not the one on screen. Spelled here because a
  template does not import the entities package; `coasysCore.test.ts` holds it to the same expression.
*/
export const PLACED =
  "first(sortBy(sortBy(local.cardPlacements.filter(p, p.node == row.id && (p.tier ?? '') == ''), 'id', 'desc'), 'updatedAt', 'desc'))";

/** The card, opened: its subject class and title, where it stands, where it came from, what was said, and what can be done. */
const card: SchemaNode = {
  type: '$each',
  props: { items: { $: 'local.card' }, as: 'row' },
  // Where the card stands on this canvas, for Arrange children: the tree hangs from it.
  $queries: {
    cardPlacements: {
      entity: 'Placement',
      scope: { anchor: 'CollectionBlock', via: 'children', anchorId: CANVAS },
      limit: 500,
    },
  },
  children: [
    row(
      { gap: 'related', width: '100%' },
      kindTag,
      { type: 'Row', props: { flex: '1' } },
      iconButton('x', 'Close', CLEAR_CARD),
    ),
    text({ $: TITLE }, { variant: 'heading', tag: 'h2' }),
    {
      type: '$if',
      props: {
        condition: { $: 'row.owner' },
        then: muted({ $: "'Owner: ' + row.owner" }, { variant: 'footnote' }),
      },
    },
    flows,
    origin,
    section('Replies', discussionSection({ record: 'row', recordEntity: { $: TYPE } })),
    row(
      { gap: 'tight', wrap: true, mt: 'auto' },
      {
        type: 'we-button',
        props: {
          size: 'sm',
          variant: 'outline',
          label: 'Draw a line from this card to another',
          onClick: { $setLocal: 'tool', value: 'connect' },
        },
        children: [icon('line-segment'), 'Connect'],
      },
      {
        type: 'we-button',
        props: {
          size: 'sm',
          variant: 'outline',
          label: 'Lay the cards under this one out as a tree below it',
          disabled: { $: `!${PLACED}` },
          onClick: arrangeChildren(`${CARD_ROW}.id`, `${PLACED}.x`, `${PLACED}.y`),
        },
        children: [icon('tree-structure'), 'Arrange children'],
      },
      {
        type: 'we-button',
        props: { size: 'sm', variant: 'solid', onClick: openPage(TYPE, 'row.id') },
        children: ['Open'],
      },
    ),
  ],
};

/** The card panel: shown while the address names a card, once the card has been read. */
export const cardPanel: SchemaNode = {
  type: '$if',
  props: { condition: { $: 'navigation.params.card' }, then: panel('right', card) },
};

/** The Social DNA panel: the subject classes of card this space is made of, and one subject class's editor (`dna.ts`). */
export const dnaPanel: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: DNA_OPEN },
    then: panel(
      'left',
      row(
        { gap: 'related', width: '100%' },
        icon('dna'),
        text('Social DNA', { variant: 'heading', tag: 'h2' }),
        { type: 'Row', props: { flex: '1' } },
        iconButton('x', 'Close', { $invoke: 'navigation.setParam', args: ['left', null] }),
      ),
      dnaEditor,
      dnaViews,
    ),
  },
};

/**
 * The page slot: whatever the address names under the space (a record's own page, which WE adds to
 * every template), over the canvas and under the bar. The canvas stays mounted beneath it, so closing
 * the page puts everything back as it was.
 */
export const PAGE_OPEN: SchemaProp = { $: 'navigation.templateSegments[0]' };

export const pageSlot: SchemaNode = {
  type: '$if',
  props: {
    condition: PAGE_OPEN,
    then: {
      type: 'Column',
      props: {
        position: 'absolute',
        top: '0',
        left: '0',
        right: '0',
        bottom: '0',
        bg: 'page',
        zIndex: 8,
        overflowY: 'auto',
      },
      children: [
        row(
          { p: '200', px: 'gutter', borderBottom: '1px solid border', gap: 'related' },
          {
            type: 'we-button',
            props: {
              variant: 'ghost',
              onClick: { $invoke: 'navigation.navigate', args: [{ $: 'navigation.spacePath' }] },
            },
            children: [icon('arrow-left'), 'Back to the canvas'],
          },
        ),
        { type: 'Column', props: { flex: '1', minHeight: '0' }, children: [{ type: '$routes' }] },
      ],
    },
  },
};
