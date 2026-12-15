import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  askWhatGoesHere,
  BACK_TO_CHOOSER,
  CANVAS_MAX_CARDS,
  canvasEditing,
  canvasSeedOptions,
  canvasUndo,
  canvasUndoButtons,
  CARD_LOCALS,
  connectNew,
  focusDimWhere,
  heldRecordForm,
  hideSuggestedShapes,
  KIND_CARD_RULES,
  KIND_STYLES_QUERY,
  kindGlyph,
  landmark,
  landmarksQuery,
  newNoteModal,
  newThingChooser,
  PLACED_CARD_STYLE,
  SUGGESTION_STYLES,
  suggestionShapeFilter,
  TREE_BEHAVIOURS,
  TREE_CARD_STYLE,
  TREE_EDGE_RULES,
  TREE_LOCALS,
  TREE_ON,
  TREE_QUERIES,
  TREE_REFRAME,
  TREE_RELATIONS,
  TREE_VOICE_SUMMARY,
  TREE_WEIGH,
  TREE_WEIGHTS,
  treeArrange,
  treeLayout,
  treeStrip,
  vocabularyMap,
} from '@we/template-kit';

import { type Crumb, viewBar } from './bar.ts';
import { BUCKET, bucketOf, CLASS_QUERIES, DNA_AT, dnaCrumbs, dnaFocusOf, editDna, onFocus, onMapModel } from './dna.ts';
import { DNA_FOCUS, DNA_PARAM, IN_CANVAS, inspect, MADE_CANVASES, PAGE_EXPR, viewSlot } from './paths.ts';

/**
 * The space's canvas: a page of the space at `/canvas`, which the tree's Canvas row opens, and which
 * can be docked beside any other page.
 *
 * The Social DNA is the one thing the tree can put in focus here (`dna` in the address): the
 * vocabulary map, its kind open, the definition open into what it is, the rest dimmed.
 *
 * Two maps, never one: the content canvas is what the space holds, arranged by people; the vocabulary
 * is what it has defined, generated and laid out by itself. Social DNA is never a card on the content
 * canvas, so choosing it shows the vocabulary map over the canvas instead (the kit's `vocabularyMap`).
 *
 * One graph, many canvases, listed under Knowledge in the tree, set in the address (`?canvas=`):
 * `space` (the default) is the space's own canvas — goals, work items and other records, with what only
 * makes sense inside one conversation left off unless placed; a record's id is a canvas somebody made
 * (a `CollectionBlock` of kind `canvas`), which draws what is placed on it, what was made on it and, muted,
 * what those relate to on other canvases; `call` is "This call", offered only while in a call: everything
 * extracted from it plus what that relates to. Each canvas has its own placements, so a record can sit
 * on several. Calls and canvases are places, never cards.
 *
 * A route (`views.ts`), so it is mounted while the address is the canvas and drawn again when it comes
 * back; what it keeps across that is kept in `persist`ed locals.
 */

/**
 * The call whose page is open, read from the address as the page is: the inspector asks it. Read
 * directly rather than through the tree's whole choice (`SELECTED_EXPR`), which is long enough that
 * the few places using it passed what an expression may be.
 */
export const CALL = `(${PAGE_EXPR}) == 'record' && navigation.params.kind == 'call' ? navigation.params.id : ''`;

/** The space's canvas — its `canvas` landmark, whose placements are its children. */
const CANVAS_EXPR = `${landmark('canvas')} ?? ''`;
export const CANVAS = { $: CANVAS_EXPR };

/** A record's own page, which a double-click opens. */
const RECORD_PAGE = "navigation.spacePath + '/record/' + event.recordType + '?id=' + event.recordId";
const OPEN_RECORD: SchemaProp = { $invoke: 'navigation.navigate', args: [{ $: RECORD_PAGE }, { keep: false }] };

/**
 * Which canvas is drawn, said in the address: `?canvas=space` (or none) for the space's own, `call` for
 * the call being held, else the id of a canvas record somebody made.
 */
const CANVAS_PARAM = 'canvas';
const PARAM = `navigation.params.${CANVAS_PARAM}`;
/** The call the reader is in, which "This call" draws; empty when in none. */
const CALL_ID = `(modules.call.callRecordId ?? '')`;
/** "This call" is the canvas on screen: asked for, and still in the call. */
const ON_CALL = `(${CALL_ID}) && ${PARAM} == 'call'`;
/** The id of the made canvas on screen; empty on the space's or the call's. */
const USER_CANVAS = `(${PARAM} && ${PARAM} != 'space' && ${PARAM} != 'call' ? ${PARAM} : '')`;
/** A made canvas is on screen. */
const ON_USER = `(${USER_CANVAS}) != ''`;
/** The canvas gestures write to: the made one on screen, else the space's own. */
const ACTIVE_EXPR = `(${USER_CANVAS}) ? ${USER_CANVAS} : (${CANVAS_EXPR})`;
const ACTIVE = { $: ACTIVE_EXPR };
/** Where a record made on the canvas is filed: inside a made canvas, else in the space. */
const HOME = { $: `(${USER_CANVAS}) ? ${USER_CANVAS} : spaceSettings.currentSpace.root` };
/** On the space's canvas a canvas card opens that canvas, any other its record's page. */
const OPEN_RECORD_OR_CANVAS: SchemaProp = {
  $if: {
    condition: { $: "event.data.kind == 'canvas'" },
    // A fresh address, so the card chosen on the canvas left behind does not follow into this one.
    then: {
      $invoke: 'navigation.navigate',
      args: [{ $: "navigation.spacePath + '/canvas'" }, { $: '{ query: { canvas: event.recordId } }' }],
    },
    else: OPEN_RECORD,
  },
};

/** Places, not records: a call, a channel, a board or a canvas is never a card, though it may hold a placement from before. */
const PLACES = ['call', 'channel', 'board', 'canvas'].map((kind) => ({ type: 'CollectionBlock', 'data.kind': kind }));

/** Kinds that only make sense inside one conversation: on the space canvas only where somebody placed one. */
const CONVERSATION_ONLY = ['AgendaItem', 'DiscussionTopic', 'Position', 'Question'];

/** A card as both canvases draw it before anything about the record says otherwise. */
const CARD_STYLE = { style: { shape: 'card', width: 200, height: 140, content: 'record', contentMinZoom: 0.4 } };

/** Social DNA in focus, over the canvas. */
const ON_DNA = `(${IN_CANVAS}) && ${DNA_FOCUS}`;

/** A bucket's node on the map, by the address the vocabulary seed gives it. */
const bucketNode = (kind: string, id: string) => `'we-graph://cluster/vocabulary/' + ${bucketOf(kind, id)}`;

/**
 * Social DNA in focus, as two dimmings: everything in the other buckets, and — with one thing in a
 * bucket chosen — the others in it. Naming what to dim rather than what to keep, so what a chosen
 * definition opens into (its fields, its records) stays whole. A record is chosen by its id, a class
 * that is a model on the map by its name, a rule of the policy by its words.
 */
const OTHER_KINDS = `{ 'data.bucket': { exists: true, not: ${BUCKET} } }`;
const SIBLING = (bucket: string, key: string, value: string) =>
  `{ 'data.bucket': ${bucket}, type: { not: 'vocabulary' }, '${key}': { not: ${value} } }`;
const SIBLINGS = onFocus(
  (kind, id, record) =>
    `(${record} ? ${SIBLING(bucketOf(kind, id), 'data.recordId', record)} : ${kind} == 'policy' ? ${SIBLING(bucketOf(kind, id), 'data.item', id)} : ${SIBLING(bucketOf(kind, id), 'data.entity', id)})`,
);
/** One thing in a bucket is chosen: a record, a rule, or a model. A class of WE's vocabulary alone is its whole bucket. */
const ONE_CHOSEN = onFocus(
  (kind, id, record) => `${record} || (${kind} == 'policy' && ${id}) || ${onMapModel(kind, id)}`,
);

/** What is chosen, opened: a record or a model by what the graph's `open` takes; a rule has nothing inside. */
const OPEN_DEFINITION = onFocus(
  (kind, id, record) => `${record} ? [${record}] : ${onMapModel(kind, id)} ? [${id}] : []`,
);

/**
 * What the map centres on: a record, a model by its name, a rule of the policy by its key on the map
 * (`policy:<rule>`), or a bucket — the policy's, or a class of WE's vocabulary's. All of it, nothing.
 */
const FOCUS = onFocus((kind, id, record) =>
  [
    `${DNA_AT} == 'all' ? ''`,
    `: ${record} ? ${record}`,
    `: ${kind} == 'policy' ? (${id} ? 'policy:' + ${id} : ${bucketNode(kind, id)})`,
    `: ${onMapModel(kind, id)} ? ${id} : ${bucketNode(kind, id)}`,
  ].join(' '),
);

/**
 * A node pressed, opened in the inspector — when it stands for a record the inspector reads. `canvas`
 * as `inspect` takes it.
 */
const openInInspector = (canvas?: string): SchemaProp => ({
  $if: {
    condition: { $: "event.recordId && event.recordType && event.recordType != '$schema'" },
    then: inspect('event.recordId', { $: 'event.recordType' }, canvas),
  },
});

/**
 * The vocabulary map with the Social DNA in focus, drawn over the canvas — how the
 * definitions connect, where the Social DNA page (`socialDna.ts`) draws flows, models and templates in bands.
 */
const dnaMap: SchemaNode = vocabularyMap({
  // Its kind opened, and the definition chosen opened into what it is.
  open: {
    $: `distinct(local.vocabOpen, ${DNA_AT} != 'all' ? [${onFocus((kind, id) => bucketNode(kind, id))}] : [], ${OPEN_DEFINITION})`,
  },
  onNodeOpen: {
    $setLocal: 'vocabOpen',
    value: {
      $: 'event.open ? distinct(local.vocabOpen, [event.id]) : local.vocabOpen.filter(k, k != event.id)',
    },
  },
  // What the tree chose, centred and held there while the map opens around it.
  focus: { $: FOCUS },
  focusCentre: true,
  /*
    Pressing a bucket, a definition, a model or a rule moves the focus to it, as choosing its row in the
    tree does — the map lights it and dims the rest, and the tree lights its row. It used to only open
    the inspector, so the map stayed lit for whatever the tree had chosen before. A definition, or one
    of its uses, opens in the inspector as well; a model is not a record it reads.
  */
  onNodeClick: [
    {
      $if: {
        condition: { $: dnaFocusOf('event') },
        then: { $invoke: 'navigation.setParam', args: [DNA_PARAM, { $: dnaFocusOf('event') }] },
      },
    },
    openInInspector(),
  ],
  focusRules: [focusDimWhere(`${DNA_AT} != 'all'`, OTHER_KINDS), focusDimWhere(ONE_CHOSEN, SIBLINGS)],
});

/**
 * "Call window | On canvas", in the bar while in a call. On canvas (the default) shows each person as
 * their pointer and leaves the call bar's strip; Call window brings the floating stage back.
 */
const callView: SchemaNode = (() => {
  const option = (label: string, icon: string, hint: string, windowed: boolean): SchemaNode => ({
    type: 'we-tooltip',
    props: { content: hint },
    children: [
      {
        type: 'we-button',
        props: {
          size: 'sm',
          height: 'calc(var(--we-component-height-sm) + var(--we-theme-control-height-offset, 0px) - 2px)',
          label,
          variant: {
            $: windowed
              ? "modules.call.callWindowOnCanvas ? 'soft' : 'ghost'"
              : "!modules.call.callWindowOnCanvas ? 'soft' : 'ghost'",
          },
          onClick: { $invoke: 'modules.call.setCallWindowOnCanvas', args: [windowed] },
        },
        children: [
          { type: 'we-icon', props: { name: icon } },
          { type: 'we-text', props: { variant: 'label-sm' }, children: [label] },
        ],
      },
    ],
  });
  return {
    type: '$if',
    props: {
      condition: { $: `modules.call.active && !(${ON_DNA})` },
      then: {
        type: 'Row',
        props: { ay: 'center', r: '300', border: '1px solid border' },
        children: [
          option('Call window', 'video-conference', 'Show the call in its own window', true),
          option('On canvas', 'cursor', 'Show each person as their pointer on the canvas', false),
        ],
      },
    },
  };
})();

/** Where the bar says this is: the Social DNA in focus, or the canvas. */
const CRUMBS: Crumb[] = [
  ...dnaCrumbs(ON_DNA),
  {
    label: {
      $: `(${ON_USER}) ? [find(local.madeCanvases, { id: ${USER_CANVAS} })].map(c, c && c.title ? c.title : 'Untitled canvas')[0] : (${ON_CALL}) ? 'This call' : 'Canvas'`,
    },
    when: `!(${ON_DNA})`,
  },
];

/**
 * "This call": the verbose canvas of one call — everything extracted from it, plus the space's records
 * those relate to (one hop, marked as belonging to the space). The call is the canvas: moves, sizes,
 * colours and line routes are written against it, apart from the space canvas's own for the same record.
 */
const callGraph: SchemaNode = {
  type: 'GraphView',
  props: {
    width: '100%',
    height: '100%',
    seeds: {
      source: 'canvas',
      options: {
        ...canvasSeedOptions({
          canvas: { $: CALL_ID },
          members: { id: { $: CALL_ID }, via: 'extracted' },
        }),
        // What the finds relate to in the space, so a line from a find to a goal has an end.
        neighbours: true,
        // Not the space's own record, which every find is filed under.
        hidden: [{ $: 'spaceSettings.currentSpace.root' }],
        // Places are never cards; and the unaccepted finds of the shapes the bar switched off.
        hideWhere: hideSuggestedShapes(PLACES),
      },
    },
    layout: {
      type: 'manual',
      options: {
        size: { width: 200, height: 140 },
        widthField: 'canvasWidth',
        heightField: 'canvasHeight',
        // Cards nobody has placed go in a captioned box, as on the space canvas (see `treeLayout`).
        unplacedLabel: 'Not placed yet',
        unplacedColumns: 3,
        // Room between cards nobody has placed, for the lines between them.
        margin: 48,
      },
    },
    expansion: { maxNodes: CANVAS_MAX_CARDS },
    backdrop: { pattern: 'dots', gap: 24 },
    nodeStyle: [
      CARD_STYLE,
      KIND_CARD_RULES,
      // A record of the space that a find relates to, not one found in this call: muted.
      { when: { 'data.neighbour': true }, style: { opacity: 0.6, borderColor: 'border-strong', borderWidth: 2 } },
      { style: PLACED_CARD_STYLE },
      ...SUGGESTION_STYLES,
    ],
    // The space canvas's freeform gestures, less the double-click that adds a card.
    behaviours: [
      { type: 'connect-nodes', options: { button: 'secondary' } },
      'node-double-click',
      'marquee-select',
      'select',
      { type: 'drag-node', options: { pin: true } },
      'pan-zoom',
    ],
    resizable: true,
    empty: 'Nothing has been found in this call yet.',
    emptyIcon: 'phone',
    ...canvasEditing({
      canvas: { $: CALL_ID },
      contained: true,
      onReview: inspect('event.recordId', { $: 'event.recordType' }, CALL_ID),
    }),
    onNodeClick: openInInspector(CALL_ID),
    onNodeDoubleClick: OPEN_RECORD,
    focus: { $: 'navigation.params.card' },
    // Whoever's sidebar row is a card's record, as small faces on it. See `peopleOnRecords`.
    presence: { $: 'modules.live.peopleOnRecords' },
  },
};

/**
 * What the canvas offers on a card and takes from a gesture; it writes to the canvas on screen. A card
 * opened from a made canvas names it, so the inspector's delete forgets that canvas's undo and not the
 * space's.
 */
const feedEditing = (made: boolean) =>
  canvasEditing({
    canvas: ACTIVE,
    treeOn: TREE_ON,
    // Read old against new in the inspector beside the canvas, as the workshop does.
    onReview: inspect('event.recordId', { $: 'event.recordType' }, made ? USER_CANVAS : undefined),
  });

/**
 * The canvas of the space or of one somebody made, drawn as a freeform page or a tree.
 *
 * The space's own reads its cards from the space's records. A made one has no tray of the space: it
 * draws what is placed on it and what is filed inside it, and, muted, what those relate to on other
 * canvases, since records are one graph and one record may sit on several canvases.
 */
const contentGraph = (made: boolean): SchemaNode => ({
  type: 'GraphView',
  props: {
    width: '100%',
    height: '100%',
    seeds: {
      source: 'canvas',
      options: {
        ...canvasSeedOptions(
          made
            ? { canvas: ACTIVE }
            : {
                canvas: CANVAS,
                members: { id: { $: 'spaceSettings.currentSpace.root' }, via: 'children' },
                // What the space keeps: what only makes sense inside one conversation stays on "This call"
                // unless somebody placed it here.
                without: CONVERSATION_ONLY,
                // The canvases filed in the space, drawn as cards; calls and channels are left off by `hideWhere`.
                also: ['CollectionBlock'],
              },
        ),
        ...(made ? { neighbours: true } : {}),
        // The space's canvas draws the canvases as cards, which open on a double-click; none draws itself.
        hideWhere: hideSuggestedShapes(made ? PLACES : PLACES.filter((place) => place['data.kind'] !== 'canvas')),
        ...(made ? {} : { hidden: [CANVAS] }),
        /*
          What each card weighs, whenever the tree is shown or the order is a reaction — read
          early so ordering by one is a re-sort rather than a reload. See `TREE_WEIGH`.
        */
        weigh: TREE_WEIGH,
        // How much each person's voice counts in that weight — re-applied without a read.
        weights: TREE_WEIGHTS,
        // The models' own declared relations, followed as tree edges in tree mode — what the
        // spine picker's model relations draw. See `TREE_RELATIONS`.
        relations: TREE_RELATIONS,
      },
    },
    /*
      One expression over one graph, freeform or forest — so switching is a rearrangement of
      the cards already loaded, not a remount. The freeform side is `manual` as it was, parked
      at this canvas's card size. See `treeLayout` in the kit.
    */
    layout: treeLayout({ card: { width: 200, height: 140 } }),
    // The canvas's card budget, which the graph's default of 2,000 sat under. See the kit.
    expansion: { maxNodes: CANVAS_MAX_CARDS },
    // Back into view when the tree's cards change size — see `TREE_REFRAME`.
    reframeOn: TREE_REFRAME,
    // A dot grid, as d12's canvas has: it moves with the canvas, so a pan reads as a pan.
    backdrop: { pattern: 'dots', gap: 24 },
    nodeStyle: [
      CARD_STYLE,
      // Each kind in its colour; a card somebody coloured keeps its own, over it.
      KIND_CARD_RULES,
      // A canvas of the space on the space's canvas: its name and glyph, no body.
      { when: { 'data.kind': 'canvas' }, style: { content: '', icon: 'squares-four', height: 56 } },
      // A record of another canvas that a card here relates to: muted.
      ...(made
        ? [{ when: { 'data.neighbour': true }, style: { opacity: 0.6, borderColor: 'border-strong', borderWidth: 2 } }]
        : []),
      { style: PLACED_CARD_STYLE },
      /*
        In the tree every card gets one box — a rank reads as significance, so a size somebody
        chose while arranging would claim an importance the data does not support. Its colour
        survives. See `TREE_CARD_STYLE`.
      */
      { style: TREE_CARD_STYLE },
      ...SUGGESTION_STYLES,
    ],
    /*
      The connections the tree is not following, faint — the honest counterpart of placing each
      card under one parent. Freeform the list answers nothing, so the lines are as they were.
      See `TREE_EDGE_RULES`.
    */
    edgeStyle: [TREE_EDGE_RULES],
    /*
      `arrange-nodes` replaces `drag-node` in the tree rather than joining it — both claim a
      press on a card, and a coordinate is not what a drag there writes. See `TREE_BEHAVIOURS`.
    */
    behaviours: TREE_BEHAVIOURS,
    // Not in the tree, which gives every card one box: a resize there would change nothing on
    // screen, and its handles would sit over the card's reaction badge on the same edge.
    resizable: { $: `!${TREE_ON}` },
    /*
      `CANVAS_EXPR` parenthesised: it is a ternary itself, and a ternary binds to the right, so
      pasted in bare it answered with the canvas's own `ad4m://` address whenever there was a
      canvas. Drawn as an invitation, with the workshop's gradient, since neither sentence is a dead end.
    */
    empty: made
      ? 'Nothing on this canvas yet. Double-click anywhere to add a card.'
      : {
          $: `(${CANVAS_EXPR}) ? 'Nothing on this canvas yet. Double-click anywhere to add a card, or start a call: what it commits to appears here.' : 'This space has no canvas of its own. Spaces made with a starter kit have one.'`,
        },
    emptyIcon: 'squares-four',
    emptyGradient: 'accent',
    ...feedEditing(made),
    // A drag in the tree writes the structure the layout reads, not a coordinate it then
    // erases — and the spine goes with it, which only the reader knows. See `treeArrange`.
    onNodeArrange: treeArrange(ACTIVE),
    // Who answered with the reaction the tree is weighed by, for the strip's list of voices.
    onSeedSummary: TREE_VOICE_SUMMARY,
    onCanvasDoubleClick: askWhatGoesHere(ACTIVE),
    // A line let go on empty canvas: the same chooser, and what is made is connected to its card.
    onEdgeDrop: askWhatGoesHere(ACTIVE),
    // Out of the canvas onto the page of the record, leaving the canvas's view choice behind.
    onNodeDoubleClick: made ? OPEN_RECORD : OPEN_RECORD_OR_CANVAS,
    // A card opens in the inspector beside the canvas, which selects what the inspector shows.
    onNodeClick: openInInspector(made ? USER_CANVAS : undefined),
    focus: { $: 'navigation.params.card' },
    // Whoever's sidebar row is a card's record, as small faces on it. See `peopleOnRecords`.
    presence: { $: 'modules.live.peopleOnRecords' },
  },
});

export const canvasPane: SchemaNode = {
  type: 'Column',
  props: { width: '100%', height: '100%' },
  $localState: {
    ...CARD_LOCALS,
    // Which nodes of the vocabulary map are open, beside the bucket a focus opens.
    vocabOpen: { type: 'array', initial: [] },
    /*
      How the canvas is being read: freeform or a tree, and what the tree is made of — the mode, the
      spine and the order in the address, so a link carries the reading. See `canvasTree` in the kit.
      Declared here rather than on the graph, because the strip that sets them is a sibling of it.
    */
    ...TREE_LOCALS,
  },
  $queries: {
    // The vocabularies the strip's pickers offer — the connection kinds a spine is chosen from, the
    // reactions an order is weighed by. See `TREE_QUERIES`.
    ...TREE_QUERIES,
    // What the Social DNA crumbs name a record by, asked only while it is on the canvas.
    ...Object.fromEntries(
      Object.entries(CLASS_QUERIES).map(([name, query]) => [
        name,
        { ...query, when: { $: `(${ON_DNA}) && (${query.when.$})` } },
      ]),
    ),
    // The space's colours by kind, which the cards and the chooser below are drawn in.
    typeStyles: KIND_STYLES_QUERY,
    // Which canvas is the space's own: its `canvas` landmark.
    ...landmarksQuery(),
    // The canvases somebody made, for the bar to name the one on screen.
    madeCanvases: MADE_CANVASES,
  },
  children: [
    viewBar(CRUMBS, { $: `(${ON_DNA}) ? 'dna' : 'squares-four'` }, [
      callView,
      /*
        Which shapes of unaccepted finds the canvas shows. On "This call" the call's own, anywhere else
        every call's, since a find of any call may be drawn on a canvas of the space. The choice is in the
        address (`hideShapes`), so it is per canvas.
      */
      {
        type: '$if',
        props: {
          condition: { $: `!(${ON_DNA})` },
          then: suggestionShapeFilter({
            proposals: `((${ON_CALL}) ? modules.transcribe.proposalsFor[${CALL_ID}] : modules.transcribe.pendingProposals)`,
          }),
        },
      },
      {
        type: '$if',
        props: {
          condition: { $: ON_DNA },
          then: editDna,
          // The canvas's undo and redo, as its keys press them (`canvasEditing`).
          else: {
            type: 'Row',
            props: { gap: '100', ay: 'center' },
            children: canvasUndoButtons(canvasUndo(ACTIVE, TREE_ON)),
          },
        },
      },
    ]),
    /*
      The canvas is a view slot too: another way of drawing the space's canvas — a timeline of it, a
      map — can take it, handed the canvas as its subject. The Social DNA map stays in the default
      view, since it is not the canvas. The bar stays the template's.
    */
    viewSlot(
      'canvas',
      'Canvas',
      { subject: 'record', entity: 'CollectionBlock', kind: 'canvas' },
      `{ type: 'record', entity: 'CollectionBlock', kind: 'canvas', id: ${ACTIVE_EXPR} }`,
      {
        type: 'Column',
        props: { flex: '1', minHeight: '0', position: 'relative' },
        children: [
          // One or the other, never one over the other: this call's canvas, a made one, or the space's.
          {
            type: '$if',
            props: {
              condition: { $: `(${ON_CALL}) && !(${ON_DNA})` },
              then: callGraph,
              else: {
                type: '$if',
                props: { condition: { $: ON_USER }, then: contentGraph(true), else: contentGraph(false) },
              },
            },
          },
          // Social DNA, over the canvas, which stays mounted beneath so coming back to it is instant.
          {
            type: '$if',
            props: {
              condition: { $: ON_DNA },
              then: dnaMap,
            },
          },
          /*
          How the canvas is read: the mode, and what the tree is made of. In the canvas's own corner
          rather than a panel, because a panel can be closed and this is the only way out of the
          mode — the viewBar ends above the box this strip is absolute inside, so it wants no `below`.
          Not over the Social DNA map: the tree reads the canvas, which the map covers.
        */
          { type: '$if', props: { condition: { $: `!(${ON_DNA}) && !(${ON_CALL})` }, then: treeStrip() } },
        ],
      },
    ),
    // The record form the chooser opens on a kind: the kit's held form, for its Back to the chooser.
    heldRecordForm({
      back: BACK_TO_CHOOSER,
      entityPicker: false,
      iconColor: kindGlyph,
      onCreated: connectNew('result', 'local.newKind'),
      onCancel: [{ $setLocal: 'newFrom', value: null }],
    }),
    newThingChooser(ACTIVE, HOME),
    newNoteModal(ACTIVE),
  ],
};
