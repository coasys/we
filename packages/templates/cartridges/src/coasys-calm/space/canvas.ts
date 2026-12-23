import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  askWhatGoesHere,
  BACK_TO_CHOOSER,
  CANVAS_MAX_CARDS,
  canvasEditing,
  canvasSeedOptions,
  CARD_LOCALS,
  connectNew,
  heldRecordForm,
  KIND_CARD_RULES,
  KIND_STYLES_QUERY,
  kindGlyph,
  kindLabel,
  landmark,
  landmarksQuery,
  newNoteModal,
  newThingChooser,
  openRecord,
  PLACED_CARD_STYLE,
  SUGGESTION_STYLES,
} from '@we/template-kit';

import { icon, row, text } from '../parts.ts';

/**
 * The space's canvas: the whole window under the bar, drawn as the space's own cards.
 *
 * The cards are what the space keeps, read by the kit's `canvas` seed from the space's collection:
 * each kind in its colour, with its kind named above its title, topics larger than the rest. A card
 * somebody has put somewhere stays there (`placedBy`); the cards nobody has placed are shaped by
 * what they are connected to — the `relations` of their classes (a question or an action item is
 * `about` a topic) and the lines drawn between cards — so a fresh space draws as a brain, not a row.
 *
 * What is suggested (staged by a call's reading and not yet kept) is a card with a dashed border,
 * and Keep and Skip on it; they are the kit's accept and reject, which write through
 * `modules.transcribe`.
 *
 * Pressing a card selects it, and the right panel (`panels.ts`) reads the card from the address, as
 * every inspector in WE does. A double-click on a card opens its own page; on empty canvas it asks
 * what goes there.
 */

/** The space's canvas: its `canvas` landmark, whose placements are its children. */
export const CANVAS = { $: `${landmark('canvas')} ?? ''` };

/** The kinds this app is about, in the order the chips list them. */
export const KINDS = ['DiscussionTopic', 'Question', 'ActionItem'];

/** The kinds switched off, in the address (`?hide=Question,ActionItem`), so a link carries the choice. */
export const HIDE_PARAM = 'hide';
export const HIDDEN_KINDS = `split(navigation.params.${HIDE_PARAM} ?? '', ',')`;

/** Which tool the floating bar has armed: `select`, or `connect`, which draws a line from a card to another. */
export const TOOL = "(local.tool ?? 'select')";

/** A card's box, and a topic's: the thing a conversation is about reads larger than what hangs off it. */
const CARD = { width: 200, height: 140 };
const TOPIC = { width: 260, height: 170 };

/** Places, never cards: a call, a channel, a board or a canvas, though one may hold a placement from before. */
const PLACES = ['call', 'channel', 'board', 'canvas'].map((kind) => ({ type: 'CollectionBlock', 'data.kind': kind }));

/** What is left off the canvas: the places, and the kinds the chips switched off, suggestions of them too. */
const HIDE: SchemaProp = {
  $: `[${[
    ...PLACES.map((place) => `{ type: 'CollectionBlock', 'data.kind': '${place['data.kind']}' }`),
    `{ type: { in: ${HIDDEN_KINDS} } }`,
  ].join(', ')}]`,
};

/** The canvas's card queries and locals, which the graph, the chips, the tools and the panels share. */
export const CANVAS_LOCALS = { ...CARD_LOCALS, tool: { type: 'string', initial: 'select' } } as const;
export const CANVAS_QUERIES = {
  // The space's colours by kind, which the cards, the chips and the panels are drawn in.
  typeStyles: KIND_STYLES_QUERY,
  // Which canvas is the space's own: its `canvas` landmark.
  ...landmarksQuery(),
};

/** Cleared: nothing selected. */
export const CLEAR_CARD: SchemaProp[] = [
  { $invoke: 'navigation.setParam', args: ['card', null] },
  { $invoke: 'navigation.setParam', args: ['cardType', null] },
];

/** A card pressed on the canvas is the one selected: the address names it. */
const select: SchemaProp = {
  $if: {
    condition: { $: "event.recordId && event.recordType && event.recordType != '$schema'" },
    then: openRecord('event.recordId', { $: 'event.recordType' }),
  },
};

/** The record's own page, the host's `/record/:entity?id=`, which the page slot draws over the canvas. */
export const openPage = (type: string, id: string): SchemaProp => ({
  $invoke: 'navigation.navigate',
  args: [{ $: `navigation.spacePath + '/record/' + ${type}` }, { $: `{ query: { id: ${id} }, keep: false }` }],
});

/** A double-click opens the record's page. */
const open: SchemaProp = {
  $if: {
    condition: { $: 'event.recordId && event.recordType' },
    then: openPage('event.recordType', 'event.recordId'),
  },
};

const editing = canvasEditing({
  canvas: CANVAS,
  onReview: select,
  onInspect: select,
  onEscape: { $if: { condition: { $: 'navigation.params.card' }, then: CLEAR_CARD } },
});

/** Accept and reject, said as the app says them: Keep and Skip. */
const SAID: Record<string, string> = { accept: 'Keep', reject: 'Skip' };
const nodeActions = editing.nodeActions.map((action) =>
  SAID[action.id] ? { ...action, title: SAID[action.id] } : action,
);

/**
 * Each kind's ink for its name above the title. The card writes its kind's glyph in `iconColor`,
 * which a rule can set; a kind the space coloured keeps its colour (`kindGlyph`).
 */
const KIND_INK: SchemaProp = {
  $: `recordTypes.kinds.map(k, { when: { type: k.value }, style: { iconColor: ${kindGlyph('k.value')} } })`,
};

/** A card as the canvas draws it before anything about the record says otherwise. */
const CARD_STYLE = { style: { shape: 'card', ...CARD, content: 'record', contentMinZoom: 0.4 } };

export const canvasGraph: SchemaNode = {
  type: 'GraphView',
  props: {
    width: '100%',
    height: '100%',
    seeds: {
      source: 'canvas',
      options: {
        ...canvasSeedOptions({
          canvas: CANVAS,
          members: { id: { $: 'spaceSettings.currentSpace.root' }, via: 'children' },
        }),
        // The canvas is not a card of itself; places and the kinds switched off are left off, as are the
        // suggestions of the shapes the call's bar put away.
        hidden: [CANVAS],
        hideWhere: HIDE,
        /*
          The classes' declared relations, as lines: an action item or a question is `about` a topic.
          Not `children`: the cards nobody placed are not pulled in on the strength of what a placed
          one holds — the space's own collection is what says what is on the canvas.
        */
        relations: { children: false },
      },
    },
    /*
      Placed cards stay where somebody put them; the rest are drawn by the connections between them.
      Settled, so the same cards are in the same places for everyone who opens the space.
    */
    layout: {
      type: 'force',
      options: {
        placedBy: { x: 'x', y: 'y' },
        distance: 260,
        charge: -900,
        collide: 1,
        boxes: { gapX: 48, gapY: 48 },
        settle: true,
        seed: 7,
      },
    },
    expansion: { maxNodes: CANVAS_MAX_CARDS },
    backdrop: { pattern: 'dots', gap: 24 },
    nodeStyle: [
      CARD_STYLE,
      KIND_CARD_RULES,
      KIND_INK,
      { when: { type: 'DiscussionTopic' }, style: { ...TOPIC } },
      { style: PLACED_CARD_STYLE },
      ...SUGGESTION_STYLES,
    ],
    behaviours: {
      $: `[{ type: 'connect-nodes', options: { button: 'secondary' } }, { type: 'connect-nodes', options: { armed: ${TOOL} == 'connect' } }, 'node-double-click', 'canvas-double-click', 'marquee-select', 'select', { type: 'drag-node', options: { pin: true } }, 'pan-zoom']`,
    },
    resizable: true,
    // The zoom as one bar along the bottom; the rest of the floating bar is the app's own (`tools`).
    controls: ['zoom-out', 'zoom-in', 'fit'],
    controlsBar: true,
    empty: {
      $: `(${CANVAS.$}) ? 'Nothing on this canvas yet. Double-click anywhere to add a card, or start a call: what it commits to appears here.' : 'This space has no canvas of its own. Spaces made with a starter kit have one.'`,
    },
    emptyIcon: 'squares-four',
    ...editing,
    nodeActions,
    onNodeClick: select,
    onNodeDoubleClick: open,
    onCanvasClick: CLEAR_CARD,
    onCanvasDoubleClick: askWhatGoesHere(CANVAS),
    // A line let go on empty canvas: the same chooser, and what is made is connected to its card.
    onEdgeDrop: askWhatGoesHere(CANVAS),
    focus: { $: 'navigation.params.card' },
    presence: { $: 'modules.live.peopleOnRecords' },
  },
};

/** One chip: the kind, in its colour, pressed to put its cards away or bring them back. */
const chip = (kind: string): SchemaNode => {
  const hidden = `'${kind}' in ${HIDDEN_KINDS}`;
  const next = `join(${hidden} ? ${HIDDEN_KINDS}.filter(k, k != '${kind}') : distinct(${HIDDEN_KINDS}, ['${kind}']), ',')`;
  return {
    type: 'we-button',
    props: {
      variant: { $: `${hidden} ? 'outline' : 'soft'` },
      size: 'sm',
      pressed: { $: `!(${hidden})` },
      label: { $: `(${hidden} ? 'Show ' : 'Hide ') + ${kindLabel(`'${kind}'`)}` },
      onClick: { $invoke: 'navigation.setParam', args: [HIDE_PARAM, { $: `${next} || null` }] },
    },
    children: [
      icon('circle', {
        weight: 'fill',
        size: 'xs',
        color: { $: kindGlyph(`'${kind}'`) },
        opacity: { $: `${hidden} ? 0.3 : 1` },
      }),
      text({ $: kindLabel(`'${kind}'`) }),
    ],
  };
};

/** The kind filter, floating at the canvas's top left. */
export const kindChips: SchemaNode = row(
  { position: 'absolute', top: '16px', left: '16px', gap: '100', wrap: true, zIndex: 4 },
  ...KINDS.map(chip),
);

/** A tool of the floating bar, lit while it is the one armed. */
const tool = (id: string, glyph: string, label: string, onPress: SchemaProp): SchemaNode => ({
  type: 'we-button',
  props: { variant: { $: `${TOOL} == '${id}' ? 'soft' : 'ghost'` }, size: 'sm', onClick: onPress },
  children: [icon(glyph), text(label)],
});

/**
 * The floating tools along the bottom: Select, Note, Connect. Zoom is the graph's own bar, drawn in
 * the same corner (`controlsBar`). Note asks what goes here, at the centre of nothing in particular:
 * the chooser puts it where the next double-click would; Connect arms drawing a line from one card to
 * another with the primary button.
 */
export const tools: SchemaNode = row(
  { position: 'absolute', bottom: '20px', left: '0', right: '0', ax: 'center', zIndex: 4, pointerEvents: 'none' },
  row(
    {
      gap: '100',
      p: '100',
      bg: 'surface',
      r: 'control',
      border: '1px solid border',
      shadow: 'md',
      pointerEvents: 'auto',
    },
    tool('select', 'cursor', 'Select', { $setLocal: 'tool', value: 'select' }),
    tool('note', 'note-pencil', 'Note', [
      { $setLocal: 'tool', value: 'select' },
      { $setLocal: 'newAt', value: null },
      { $setLocal: 'newFrom', value: null },
      { $setLocal: 'chooserOpen', value: true },
    ]),
    tool('connect', 'line-segment', 'Connect', {
      $setLocal: 'tool',
      value: { $: `${TOOL} == 'connect' ? 'select' : 'connect'` },
    }),
  ),
);

/** What making a card opens: the chooser, the held form and the note composer, over everything. */
export const makers: SchemaNode[] = [
  heldRecordForm({
    back: BACK_TO_CHOOSER,
    entityPicker: false,
    iconColor: kindGlyph,
    onCreated: connectNew('result', 'local.newKind'),
    onCancel: [{ $setLocal: 'newFrom', value: null }],
  }),
  newThingChooser(CANVAS, { $: 'spaceSettings.currentSpace.root' }),
  newNoteModal(CANVAS),
];
