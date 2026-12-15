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
  KIND_CARD_RULES,
  KIND_STYLES_QUERY,
  kindGlyph,
  landmark,
  landmarksQuery,
  newNoteModal,
  newThingChooser,
  PLACED_CARD_STYLE,
  SUGGESTION_STYLES,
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
import { callPath, DNA_FOCUS, DNA_PARAM, IN_CANVAS, inspect, PAGE_EXPR, viewSlot } from './paths.ts';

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
 * One graph, two canvases, and a switch between them at the top ("Space" | "This call", set in the
 * address: `?canvas=call&call=<id>`). The space canvas is what the space keeps: goals, work items and
 * other records, with what only makes sense inside one conversation left off unless placed. "This call"
 * is the verbose view: everything extracted from the call plus the space records those relate to, one
 * hop out, drawn muted. Each canvas has its own placements, so a record can sit on both. A call is a
 * card of its own on the space canvas; its corner button opens "This call" and a double-click its page.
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

/**
 * Which canvas is drawn, said in the address: `?canvas=space` or `?canvas=call`, and for a call, `&call=<id>`.
 * Without `canvas`, the call's canvas is the default whenever a call is known — chosen in the address or
 * the one the reader is in — and the space's otherwise.
 */
const CANVAS_PARAM = 'canvas';
const CALL_PARAM = 'call';
/** The call whose canvas "This call" draws: the one the address names, else the one being held. */
const CALL_ID = `(navigation.params.call ? navigation.params.call : (modules.call.callRecordId ?? ''))`;
/** "This call" is the canvas on screen. */
const ON_CALL = `(${CALL_ID}) && (navigation.params.canvas ? navigation.params.canvas == 'call' : true)`;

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

/** Where the bar says this is: the Social DNA in focus, or the canvas. */
const CRUMBS: Crumb[] = [...dnaCrumbs(ON_DNA), { label: 'Canvas', when: `!(${ON_DNA})` }];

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
    onNodeDoubleClick: { $invoke: 'navigation.navigate', args: [{ $: RECORD_PAGE }, { keep: false }] },
    focus: { $: 'navigation.params.card' },
  },
};

/** One segment of the Space | This call switch: sets the address, which says which canvas is drawn. */
const canvasSegment = (label: string, mode: 'space' | 'call', on: string): SchemaNode => ({
  type: 'we-button',
  props: {
    size: 'sm',
    variant: { $: `(${on}) ? 'soft' : 'ghost'` },
    onClick: [
      { $invoke: 'navigation.setParam', args: [CANVAS_PARAM, mode] },
      ...(mode === 'call' ? [{ $invoke: 'navigation.setParam', args: [CALL_PARAM, { $: CALL_ID }] }] : []),
    ],
  },
  children: [label],
});

/** The switch between the space's canvas and the call's. "This call" only where a call is chosen or being held. */
const canvasSwitch: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `!(${ON_DNA})` },
    then: {
      type: 'Row',
      props: { gap: '100', ay: 'center' },
      children: [
        canvasSegment('Space', 'space', `!(${ON_CALL})`),
        { type: '$if', props: { condition: { $: CALL_ID }, then: canvasSegment('This call', 'call', ON_CALL) } },
      ],
    },
  },
};

/** What the Feed canvas offers on a card and takes from a gesture. */
const feedEditing = canvasEditing({
  canvas: CANVAS,
  treeOn: TREE_ON,
  // Read old against new in the inspector beside the canvas, as the workshop does.
  onReview: inspect('event.recordId', { $: 'event.recordType' }),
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
  },
  children: [
    viewBar(CRUMBS, { $: `(${ON_DNA}) ? 'dna' : 'squares-four'` }, [
      canvasSwitch,
      {
        type: '$if',
        props: {
          condition: { $: ON_DNA },
          then: editDna,
          // The canvas's undo and redo, as its keys press them (`canvasEditing`).
          else: {
            type: 'Row',
            props: { gap: '100', ay: 'center' },
            children: canvasUndoButtons(canvasUndo(CANVAS, TREE_ON)),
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
      `{ type: 'record', entity: 'CollectionBlock', kind: 'canvas', id: ${CANVAS_EXPR} }`,
      {
        type: 'Column',
        props: { flex: '1', minHeight: '0', position: 'relative' },
        children: [
          // One or the other, never one over the other: this call's canvas, or the space's.
          {
            type: '$if',
            props: {
              condition: { $: `(${ON_CALL}) && !(${ON_DNA})` },
              then: callGraph,
              else: {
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
                        // What the space keeps. A call is a record too, so its card is read; what only makes sense
                        // inside one conversation stays on "This call" unless somebody placed it here.
                        without: CONVERSATION_ONLY,
                        also: ['CollectionBlock'],
                      }),
                      // Of the space's collections, only calls are cards: a channel or a canvas is a place, not a record.
                      hideWhere: { type: 'CollectionBlock', 'data.kind': { not: 'call' } },
                      // A call nobody named is "Call", as the sidebar's list names it.
                      untitled: { CollectionBlock: 'Call' },
                      /*
                  What each card weighs, whenever the tree is shown or the order is a reaction — read
                  early so ordering by one is a re-sort rather than a reload. See `TREE_WEIGH`.
                */
                      weigh: TREE_WEIGH,
                      // How much each person's voice counts in that weight — re-applied without a read.
                      weights: TREE_WEIGHTS,
                      /*
                  The models' own declared relations, followed as tree edges in tree mode — what the
                  spine picker's model relations draw. See `TREE_RELATIONS`.
                */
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
                    { style: PLACED_CARD_STYLE },
                    /*
                In the tree every card gets one box — a rank reads as significance, so a size somebody
                chose while arranging would claim an importance the data does not support. Its colour
                survives. See `TREE_CARD_STYLE`.
              */
                    { style: TREE_CARD_STYLE },
                    // A call's card is its name and the phone, not an empty record body: what it found is on "This call".
                    {
                      when: { type: 'CollectionBlock' },
                      style: { icon: 'phone', contentMinZoom: 100, height: 56, borderColor: 'accent', borderWidth: 2 },
                    },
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
              canvas — the workshop's canvas once said a call's id the same way. Drawn as an invitation,
              with the workshop's gradient, since neither sentence is a dead end.
            */
                  empty: {
                    $: `(${CANVAS_EXPR}) ? 'Nothing on this canvas yet. Double-click anywhere to add a card, or start a call: it appears here as one card, holding what it commits to.' : 'This space has no canvas of its own. Spaces made with a starter kit have one.'`,
                  },
                  emptyIcon: 'squares-four',
                  emptyGradient: 'accent',
                  ...feedEditing,
                  // A call's card offers its canvas, in sight without selecting it.
                  nodeActions: [
                    {
                      id: 'open-call',
                      icon: 'arrows-out',
                      title: 'Show what it found',
                      corner: true,
                      when: { type: 'CollectionBlock' },
                    },
                    ...feedEditing.nodeActions,
                  ],
                  onNodeAction: [
                    {
                      $if: {
                        condition: { $: "event.action == 'open-call'" },
                        then: [
                          { $invoke: 'navigation.setParam', args: [CANVAS_PARAM, 'call'] },
                          { $invoke: 'navigation.setParam', args: [CALL_PARAM, { $: 'event.recordId' }] },
                        ],
                      },
                    },
                    ...feedEditing.onNodeAction,
                  ],
                  // A drag in the tree writes the structure the layout reads, not a coordinate it then
                  // erases — and the spine goes with it, which only the reader knows. See `treeArrange`.
                  onNodeArrange: treeArrange(CANVAS),
                  // Who answered with the reaction the tree is weighed by, for the strip's list of voices.
                  onSeedSummary: TREE_VOICE_SUMMARY,
                  onCanvasDoubleClick: askWhatGoesHere(CANVAS),
                  // A line let go on empty canvas: the same chooser, and what is made is connected to its card.
                  onEdgeDrop: askWhatGoesHere(CANVAS),
                  // Out of the canvas onto the page of the record, or of the call, leaving the canvas's view choice behind.
                  onNodeDoubleClick: {
                    $invoke: 'navigation.navigate',
                    args: [
                      { $: `event.recordType == 'CollectionBlock' ? (${callPath('event.recordId')}) : ${RECORD_PAGE}` },
                      { keep: false },
                    ],
                  },
                  // A card opens in the inspector beside the canvas, which selects what the inspector shows. A
                  // call's card does not: the inspector's delete would take the call's record with it.
                  onNodeClick: {
                    $if: { condition: { $: "event.recordType != 'CollectionBlock'" }, then: openInInspector() },
                  },
                  focus: { $: 'navigation.params.card' },
                },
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
    newThingChooser(CANVAS),
    newNoteModal(CANVAS),
  ],
};
