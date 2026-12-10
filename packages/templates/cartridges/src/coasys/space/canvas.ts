import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  askWhatGoesHere,
  BACK_TO_CHOOSER,
  CANVAS_MAX_CARDS,
  canvasEditing,
  canvasSeedOptions,
  CARD_LOCALS,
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
  scopeLens,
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
  viewSwitcher,
  vocabularyMap,
  WORKFLOW,
} from '@we/template-kit';

import { type Crumb, viewBar } from './bar.ts';
import { BUCKET, bucketOf, CLASS_QUERIES, DNA_AT, dnaCrumbs, dnaFocusOf, editDna, onFocus, onMapModel } from './dna.ts';
import { callPath, DNA_FOCUS, DNA_PARAM, IN_CANVAS, inspect, PAGE_EXPR, viewSlot } from './paths.ts';

/**
 * The space in Canvas mode: whatever the tree has chosen, seen on the map it lives on.
 *
 * Every row of the tree is a focus. In Page mode it opens its page; here it keeps the canvas to what
 * belongs to it, and the rest is dimmed, hidden or left alone as the reader chose in the bar
 * ("Everything else"). Dimmed to begin with, so somebody keeps their bearings:
 *
 * | Chosen | On the canvas |
 * |---|---|
 * | The Feed, a group's page | everything |
 * | Calls | what any call produced |
 * | A call | what was interpreted from it: its node, with its own graph open beside the Feed |
 * | A person | what they made |
 * | A workflow | the records going through it |
 * | Social DNA, a kind of it, one definition, the policy | the vocabulary map: its kind open, the definition open into what it is, the rest dimmed |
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
 * Drawn outside the routes, so it stays mounted while the focus changes: choosing one thing after
 * another restyles the canvas rather than drawing it again.
 */

/**
 * What is in focus, each read from the address as the page it would open is: a call's page, a person's,
 * the workflow open on the Workflows page. Read directly rather than through the tree's whole choice
 * (`SELECTED_EXPR`), which is long enough that the few places using it here passed what an expression
 * may be.
 */
export const CALL = `(${PAGE_EXPR}) == 'record' && navigation.params.kind == 'call' ? navigation.params.id : ''`;
const PERSON = `(${PAGE_EXPR}) == 'person' ? navigation.params.did : ''`;
const WORKFLOW_SHOWN = `(${PAGE_EXPR}) == 'workflows' && ${WORKFLOW('navigation.params.flow')}`;
/** The Calls group, chosen as a whole. */
const CALLS = `(${PAGE_EXPR}) == 'calls'`;

/**
 * What happens to everything outside what is chosen: `dim`, `hide` or `show`. A preference kept on
 * the device rather than in the address, since it outlives the choice: the tree's links each name
 * their own query, so a parameter would be dropped by the next row somebody picks.
 */
const OTHERS = 'local.others';

/**
 * The lens, one scope per kind of focus, each naming the cards outside it.
 *
 * Calls is what any call produced: a card from no conversation was made by hand, and one from the
 * space collection was found in what people typed into the Feed. Two clauses, since a clause has no
 * `OR`. A card comes from a call by the link the call owns, so a class a bot installed, which says
 * nothing about calls, still has one.
 */
const LENS = scopeLens({
  mode: OTHERS,
  scopes: [
    { on: CALL, rest: [`{ 'data.origin': { not: (${CALL}) } }`] },
    { on: CALLS, rest: ["{ 'data.origin': { exists: false } }", "{ 'data.origin': spaceSettings.currentSpace.root }"] },
    { on: PERSON, rest: [`{ 'data.author': { not: (${PERSON}) } }`] },
    {
      on: WORKFLOW_SHOWN,
      rest: [`{ 'data.recordId': { not: ${WORKFLOW('navigation.params.flow')}.records.map(r, r.record) } }`],
    },
  ],
});
/** Something is chosen that the lens can scope to. */
const SCOPED = `(${CALL}) || (${CALLS}) || (${PERSON}) || (${WORKFLOW_SHOWN})`;

/** The space's canvas — its `canvas` landmark, whose placements are its children. */
const CANVAS_EXPR = `${landmark('canvas')} ?? ''`;
export const CANVAS = { $: CANVAS_EXPR };

/** A record's own page, which a double-click opens. */
const RECORD_PAGE = "navigation.spacePath + '/record/' + event.recordType + '?id=' + event.recordId";

/**
 * The call whose graph is open: the one in focus, until the reader opens another or closes it. `at`
 * is the call in focus when they did, so what they chose lasts as long as that focus does.
 */
const OPENED = `local.callView.at == (${CALL}) ? local.callView.id : (${CALL})`;
/** Opens that call's graph — the empty string closes whichever is open. */
const openCall = (id: string): SchemaProp => ({
  $setLocal: 'callView',
  value: { $: `{ at: (${CALL}), id: ${id} }` },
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
 * The vocabulary map with the Social DNA in focus, drawn over the canvas in Canvas mode — how the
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

/** The group of the tree what is in focus belongs to — the page a crumb goes back to — or nothing. */
const GROUPS: Record<string, string> = {
  calls: 'Calls',
  people: 'People',
  channels: 'Channels',
  workflows: 'Flows',
};
const GROUP = `(${CALL}) ? 'calls' : (${PERSON}) ? 'people' : ({ ${Object.keys(GROUPS)
  .map((g) => `${g}: '${g}'`)
  .join(', ')} }[${PAGE_EXPR}] ?? '')`;
const ITEM = `(${CALL}) || (${PERSON}) || (${WORKFLOW_SHOWN})`;

/**
 * Where the bar says this is: the Social DNA in focus, or what the tree chose and the group it is in —
 * Calls › the call, People › a person, Flows › one — each step back staying on the canvas.
 */
const CRUMBS: Crumb[] = [
  ...dnaCrumbs(ON_DNA),
  {
    label: {
      $: `{ ${Object.entries(GROUPS)
        .map(([g, label]) => `${g}: '${label}'`)
        .join(', ')} }[${GROUP}]`,
    },
    onClick: [{ $invoke: 'navigation.navigate', args: [{ $: `navigation.spacePath + '/' + (${GROUP})` }] }],
    when: `!(${ON_DNA}) && (${GROUP}) != ''`,
  },
  {
    label: {
      $: [
        `(${CALL}) ? (first(local.focusCall).title ? first(local.focusCall).title : 'A call')`,
        `: (${PERSON}) ? (identity.profiles.find(p, p.did == (${PERSON})).name ?? 'A person')`,
        `: ${WORKFLOW('navigation.params.flow')}.label`,
      ].join(' '),
    },
    when: `!(${ON_DNA}) && (${ITEM})`,
  },
  { label: 'Canvas', when: `!(${ON_DNA}) && (${GROUP}) == ''` },
];

/**
 * The lens's control, in the bar while something is chosen: what happens to everything else. The
 * Workshop's lens offers the same two words for the same choice.
 */
const othersControl: SchemaNode = {
  type: 'DropdownMenu',
  props: {
    triggerIcon: { $: `${OTHERS} == 'hide' ? 'eye-slash' : ${OTHERS} == 'dim' ? 'circle-half' : 'eye'` },
    triggerLabel: {
      $: `${OTHERS} == 'hide' ? 'Others hidden' : ${OTHERS} == 'dim' ? 'Others dimmed' : 'Showing everything'`,
    },
    triggerTitle: 'What happens to everything outside what is chosen',
    triggerVariant: 'ghost',
    items: {
      $:
        `[{ type: 'group', id: 'rest', label: 'Everything else', items: [` +
        `{ id: 'dim', label: 'Dim', icon: 'circle-half', selected: ${OTHERS} == 'dim' }, ` +
        `{ id: 'hide', label: 'Hide', icon: 'eye-slash', selected: ${OTHERS} == 'hide' }, ` +
        `{ id: 'show', label: 'Show', icon: 'eye', selected: ${OTHERS} != 'dim' && ${OTHERS} != 'hide' }` +
        `] }]`,
    },
    onSelect: { $setLocal: 'others', value: { $: 'arg.id' } },
  },
};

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
              }),
            },
            layout: {
              type: 'manual',
              options: {
                size: { width: 200, height: 140 },
                widthField: 'canvasWidth',
                heightField: 'canvasHeight',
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
            nodeStyle: [CARD_STYLE, KIND_CARD_RULES, { style: PLACED_CARD_STYLE }, ...SUGGESTION_STYLES],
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
    // Which call's graph is open — see `OPENED`. Kept: switching to Page and back mounts the canvas
    // again.
    callView: { type: 'object', initial: { $: "{ at: '', id: '' }" }, persist: 'coasys.canvas.callOpen' },
    // What happens to everything outside what is chosen — see `OTHERS`.
    others: { type: 'string', initial: 'dim', persist: 'coasys.canvas.others' },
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
    focusCall: {
      entity: 'CollectionBlock',
      where: { id: { $: CALL } },
      select: ['title'],
      limit: 1,
      when: { $: CALL },
    },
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
      { type: '$if', props: { condition: { $: ON_DNA }, then: editDna } },
      { type: '$if', props: { condition: { $: `!(${ON_DNA}) && (${SCOPED})` }, then: othersControl } },
      viewSwitcher('canvas'),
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
                  // The lens, hiding: the cards it dims, put away instead. See `LENS`.
                  hideWhere: LENS.hideWhere,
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
                { style: PLACED_CARD_STYLE },
                /*
                In the tree every card gets one box — a rank reads as significance, so a size somebody
                chose while arranging would claim an importance the data does not support. Its colour
                survives. See `TREE_CARD_STYLE`.
              */
                { style: TREE_CARD_STYLE },
                ...SUGGESTION_STYLES,
                // The focus, after the suggestions: a suggestion out of focus is dimmed with the rest.
                ...LENS.dimmed,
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
              // Out of the canvas onto the page of the record, or of the call, leaving the canvas mode behind.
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
        */
          { type: '$if', props: { condition: { $: `!(${ON_DNA})` }, then: treeStrip() } },
        ],
      },
    ),
    // The record form the chooser opens on a kind: the kit's held form, for its Back to the chooser.
    heldRecordForm({ back: BACK_TO_CHOOSER, entityPicker: false, iconColor: kindGlyph }),
    newThingChooser(CANVAS),
    newNoteModal(CANVAS),
  ],
};
