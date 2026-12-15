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
  MANUAL_SIZE_CARD_RULES,
  newNoteModal,
  newThingChooser,
  PLACED_CARD_STYLE,
  SIZE_BY_CONTENTS,
  SIZE_CARD_RULES,
  SUGGESTION_STYLES,
  TREE_BEHAVIOURS,
  TREE_CARD_STYLE,
  TREE_EDGE_RULES,
  TREE_LOCALS,
  TREE_ON,
  TREE_QUERIES,
  TREE_REFRAME,
  TREE_RELATIONS,
  TREE_SIZE_BY,
  TREE_UNSTAMPED_RULE,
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
 * A call is one node standing for what was interpreted from it. The button in its corner opens the
 * call's own graph in a framed view over the Feed (`callView`), and a double-click opens its page. That
 * view is a canvas whose record is the call, so what is arranged there is placed against the call and
 * the Feed never moves. What people made by hand, or what was found in what they typed into the Feed,
 * are cards of their own.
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

/** The call whose graph is open over the canvas: the one the reader opened, until they close it. */
const OPENED = 'local.callView.id';
/** Opens that call's graph — the empty string closes whichever is open. */
const openCall = (id: string): SchemaProp => ({
  $setLocal: 'callView',
  value: { $: `{ id: ${id} }` },
});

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
 * One call's graph — what was interpreted from it and the lines between those — framed over the right
 * of the Feed canvas, so the Feed stays in sight and where it was. The call is the canvas: moves,
 * sizes, colours and line routes are written against it.
 */
const callView: SchemaNode = {
  type: 'Column',
  props: {
    position: 'absolute',
    top: '300',
    right: '300',
    bottom: '300',
    // Most of a narrow surface, so the header has room for its way out.
    width: '90%',
    mdUpProps: { width: '60%' },
    zIndex: 3,
    bg: 'page',
    border: '1px solid border',
    r: 'surface',
    shadow: 'lg',
    overflow: 'hidden',
  },
  children: [
    {
      type: 'Row',
      // Wraps rather than clips: Close is last, and the frame hides what overflows it.
      props: { p: '200', pl: '400', gap: '200', ay: 'center', bg: 'surface-raised', wrap: true },
      children: [
        { type: 'we-icon', props: { name: 'phone' } },
        {
          type: 'we-text',
          props: { variant: 'label' },
          children: [{ $: "first(local.openedCall).title ? first(local.openedCall).title : 'Call'" }],
        },
        {
          type: 'we-timestamp',
          props: {
            value: { $: 'first(local.openedCall).createdAt' },
            relative: true,
            color: 'text-muted',
            fontSize: '100',
          },
        },
        { type: 'Row', props: { flex: '1' } },
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            onClick: { $invoke: 'navigation.navigate', args: [{ $: callPath(`(${OPENED})`) }, { keep: false }] },
          },
          children: ['Open page'],
        },
        {
          type: 'we-button',
          props: { variant: 'ghost', size: 'sm', square: true, label: 'Close', onClick: openCall("''") },
          children: [{ type: 'we-icon', props: { name: 'x' } }],
        },
      ],
    },
    {
      type: 'Column',
      props: { flex: '1', minHeight: '0' },
      children: [
        {
          type: 'GraphView',
          props: {
            width: '100%',
            height: '100%',
            seeds: {
              source: 'canvas',
              options: canvasSeedOptions({
                canvas: { $: OPENED },
                members: { id: { $: OPENED }, via: 'extracted' },
                // Sized by what each card holds, while the reader's preference says so — the same
                // reading the Feed canvas draws. See `TREE_SIZE_BY`.
                sizeBy: TREE_SIZE_BY,
              }),
            },
            layout: {
              type: 'manual',
              options: {
                size: { width: 200, height: 140 },
                // A chosen size first, the stamped step beside it, as `treeLayout` writes them.
                widthField: { $: `${SIZE_BY_CONTENTS} ? ['canvasWidth', 'sizeWidth'] : 'canvasWidth'` },
                heightField: { $: `${SIZE_BY_CONTENTS} ? ['canvasHeight', 'sizeHeight'] : 'canvasHeight'` },
                // Cards nobody has placed go in a captioned box, as on the Feed canvas (see `treeLayout`):
                // two wide, since this frame is narrower than it is tall.
                unplacedLabel: 'Not placed yet',
                unplacedColumns: 2,
                // Room between cards nobody has placed, for the lines between them.
                margin: 48,
              },
            },
            expansion: { maxNodes: CANVAS_MAX_CARDS },
            backdrop: { pattern: 'dots', gap: 24 },
            // The sized rules before the placed one, as the Feed canvas orders them — a size somebody
            // chose still wins. See `SIZE_CARD_RULES`. Always freeform here: the rule set scoped to
            // this view's own mode, not the mode the Feed beside it happens to be in.
            nodeStyle: [
              CARD_STYLE,
              KIND_CARD_RULES,
              MANUAL_SIZE_CARD_RULES,
              { style: PLACED_CARD_STYLE },
              ...SUGGESTION_STYLES,
            ],
            // The Feed canvas's freeform gestures, less the double-click that adds a card.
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
              canvas: { $: OPENED },
              contained: true,
              onReview: inspect('event.recordId', { $: 'event.recordType' }, OPENED),
            }),
            onNodeClick: openInInspector(OPENED),
            onNodeDoubleClick: { $invoke: 'navigation.navigate', args: [{ $: RECORD_PAGE }, { keep: false }] },
          },
        },
      ],
    },
  ],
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
    // Which call's graph is open — see `OPENED`. Kept: leaving the canvas and coming back mounts it again.
    callView: { type: 'object', initial: { $: "{ id: '' }" }, persist: 'coasys.canvas.callOpen' },
    /*
      The folded cards — everything hanging off each is hidden and the card says how much. In the
      address like the tree's own state, for the same reason: a fold is what a reader is looking at,
      so a link carries which families are collapsed and a reload comes back to them. Record ids, as
      `onNodeFold` reports them.
    */
    folded: { type: 'array', initial: [], syncParam: 'folded' },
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
    // The call whose graph is open, for its frame's header. Nothing for a call this space does not hold.
    openedCall: {
      entity: 'CollectionBlock',
      where: { id: { $: OPENED }, kind: 'call' },
      select: ['title', 'createdAt'],
      limit: 1,
      when: { $: OPENED },
    },
  },
  children: [
    viewBar(CRUMBS, { $: `(${ON_DNA}) ? 'dna' : 'squares-four'` }, [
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
          {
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
                    /*
                    Each card's box stamped from how much it holds — while the reader's preference
                    says so. The layouts place by it and the card's rules draw it. See `TREE_SIZE_BY`.
                  */
                    sizeBy: TREE_SIZE_BY,
                  }),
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
                  // Each call as one node holding what was interpreted from it.
                  // Named, and marked with the phone, as the sidebar's list of calls names them.
                  group: { entity: 'CollectionBlock', where: { kind: 'call' }, untitled: 'Call', icon: 'phone' },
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
                // A call's node: what the call was and what it holds, never the call's record drawn as a card.
                // Before the placed style, so a colour somebody chose for it keeps.
                {
                  when: { kind: 'cluster' },
                  style: { content: 'group', color: 'surface-raised', borderColor: 'accent', borderWidth: 2 },
                },
                /*
                Sized by what each card holds — a dot for one holding nothing, the stamped step for
                one that holds. Before the placed style: on the freeform canvas a size somebody
                *chose* is the narrower fact and still wins. See `SIZE_CARD_RULES`.
              */
                SIZE_CARD_RULES,
                { style: PLACED_CARD_STYLE },
                /*
                In the tree every card gets one box — a rank reads as significance, so a size somebody
                chose while arranging would claim an importance the data does not support. Its colour
                survives. See `TREE_CARD_STYLE`.
              */
                { style: TREE_CARD_STYLE },
                /*
                A node the seed did not stamp — a call's node is one on purpose — takes the uniform
                box too, rather than the canvas size the stamped references defer to. See
                `TREE_UNSTAMPED_RULE`.
              */
                TREE_UNSTAMPED_RULE,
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
              // A call's node offers what it stands for, in sight without selecting it.
              nodeActions: [
                {
                  id: 'open-call',
                  icon: 'arrows-out',
                  title: 'Show what it found',
                  corner: true,
                  when: { kind: 'cluster' },
                },
                ...feedEditing.nodeActions,
              ],
              onNodeAction: [
                { $if: { condition: { $: "event.action == 'open-call'" }, then: openCall('event.recordId') } },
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
                  { $: `event.kind == 'cluster' ? (${callPath('event.recordId')}) : ${RECORD_PAGE}` },
                  { keep: false },
                ],
              },
              // A card opens in the inspector beside the canvas, which selects what the inspector shows. A
              // call's node does not: the inspector's delete would take the call's record with it.
              onNodeClick: { $if: { condition: { $: "event.kind != 'cluster'" }, then: openInInspector() } },
              focus: { $: 'navigation.params.card' },
              /*
              The folded cards, from the address — binding `onNodeFold` is also what puts the control
              on a card at all. The handler writes the set the event asks for rather than toggling
              blindly: `event.folded` is the state being asked for, `recordId` whose — the same shape
              as `vocabOpen`'s on the map.
            */
              folded: { $: 'local.folded' },
              onNodeFold: {
                $setLocal: 'folded',
                value: {
                  $: 'event.folded ? distinct(local.folded, [event.recordId]) : local.folded.filter(k, k != event.recordId)',
                },
              },
            },
          },
          // The open call's graph, over the Feed canvas, which stays as it was beneath. Only once the row
          // read is that call's: choosing another unmounts the frame rather than leaving the last call's
          // cards on screen, writing to the new one.
          {
            type: '$if',
            props: {
              condition: { $: `(${OPENED}) && first(local.openedCall).id == (${OPENED}) && !(${ON_DNA})` },
              then: callView,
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
          `sized` because this canvas asks the seed for it — the toggle sets the preference the
          `sizeBy`, the layout and the card rules all read.
        */
          { type: '$if', props: { condition: { $: `!(${ON_DNA})` }, then: treeStrip({ sized: true }) } },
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
