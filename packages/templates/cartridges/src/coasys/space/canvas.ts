import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  askWhatGoesHere,
  BACK_TO_CHOOSER,
  CANVAS_MAX_CARDS,
  CANVAS_VIEW_ACTION,
  CANVAS_VIEW_BADGE,
  CANVAS_VIEW_CENTRE,
  CANVAS_VIEW_FOCUS,
  CANVAS_VIEW_LOCALS,
  CANVAS_VIEW_SEED,
  CANVAS_VIEW_STYLE,
  canvasEditing,
  canvasSeedOptions,
  canvasViewDoubleClick,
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
  vocabularyMap,
  WORKFLOW,
} from '@we/template-kit';

import { type Crumb, viewBar } from './bar.ts';
import { BUCKET, bucketOf, CLASS_QUERIES, DNA_AT, dnaCrumbs, dnaFocusOf, editDna, onFocus, onMapModel } from './dna.ts';
import { DNA_FOCUS, DNA_PARAM, IN_CANVAS, inspect, PAGE_EXPR, withView } from './paths.ts';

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
 * | A call | what was interpreted from it |
 * | A person | what they made |
 * | A workflow | the records going through it |
 * | Social DNA, a kind of it, one definition, the policy | the vocabulary map: its kind open, the definition open into what it is, the rest dimmed |
 *
 * Two maps, never one: the content canvas is what the space holds, arranged by people; the vocabulary
 * is what it has defined, generated and laid out by itself. Social DNA is never a card on the content
 * canvas, so choosing it shows the vocabulary map over the canvas instead (the kit's `vocabularyMap`).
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
const OTHERS = `((${CALL}) ? (local.callOthers ?? 'hide') : local.others)`;

/**
 * The records a call pulled in: ones that already existed in the space and that the interpretation
 * recognised in what was said (`CollectionBlock.recognised`). A call's canvas starts empty — hiding
 * everything not from it is the default there, see `callOthers` — and fills with what the call made
 * and these, each with what it holds, as the conversation touches them.
 */
const PULLED_IN = `(${CALL}) ? (first(local.focusCall).recognised ?? []) : []`;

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
    /*
      A call: what it made (its origin is the call), what it pulled in, and what those hold (their
      origin is a pulled card). One clause, since the keys are ANDed: outside is neither pulled in nor
      from the call or a pulled card.
    */
    {
      on: CALL,
      rest: [
        `{ 'data.origin': { not: distinct([(${CALL})], ${PULLED_IN}) }, 'data.recordId': { not: (${PULLED_IN}) } }`,
      ],
    },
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
const CANVAS = { $: CANVAS_EXPR };

/** A record's own page, which a double-click opens. */
const RECORD_PAGE = "navigation.spacePath + '/record/' + event.recordType + '?id=' + event.recordId";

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

/** A node pressed, opened in the inspector — when it stands for a record the inspector reads. */
const OPEN_IN_INSPECTOR: SchemaProp = {
  $if: {
    condition: { $: "event.recordId && event.recordType && event.recordType != '$schema'" },
    then: inspect('event.recordId', { $: 'event.recordType' }),
  },
};

/**
 * The vocabulary map with the Social DNA in focus, drawn over the canvas in Canvas mode — how the
 * definitions connect, where the Social DNA page (`socialDna.ts`) lists them to read through.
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
    OPEN_IN_INSPECTOR,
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
    onClick: [{ $invoke: 'navigation.navigate', args: [{ $: withView(`navigation.spacePath + '/' + (${GROUP})`) }] }],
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
    // A call keeps its own choice: its canvas starts empty, where the rest start dimmed.
    onSelect: {
      $if: {
        condition: { $: CALL },
        then: { $setLocal: 'callOthers', value: { $: 'arg.id' } },
        else: { $setLocal: 'others', value: { $: 'arg.id' } },
      },
    },
  },
};

/** Every editing gesture on the space's canvas — see `canvasEditing` in the kit. */
const EDITING = canvasEditing({
  canvas: CANVAS,
  treeOn: TREE_ON,
  // Read old against new in the inspector beside the canvas, as the workshop does.
  onReview: inspect('event.recordId', { $: 'event.recordType' }),
});

/**
 * How the cards are drawn — sized by what they hold, empty ones as dots — and a way back out of every
 * fold at once. Always in the bar on the content canvas: these are the reader's, not a lens's.
 */
const viewControl: SchemaNode = {
  type: 'DropdownMenu',
  props: {
    triggerIcon: 'sliders-horizontal',
    triggerLabel: 'View',
    triggerTitle: 'How the cards are drawn',
    triggerVariant: 'ghost',
    items: {
      $:
        `[{ type: 'group', id: 'draw', label: 'Cards', items: [` +
        `{ id: 'size', label: 'Size by what they hold', icon: 'arrows-out-simple', selected: local.sizeByWeight }, ` +
        `{ id: 'dots', label: 'Empty cards as dots', icon: 'dot-outline', selected: local.dots }, ` +
        `{ id: 'expand', label: 'Expand everything', icon: 'arrows-out', disabled: count(local.collapsed) == 0 }` +
        `] }]`,
    },
    onSelect: [
      {
        $if: {
          condition: { $: "arg.id == 'size'" },
          then: { $setLocal: 'sizeByWeight', value: { $: '!local.sizeByWeight' } },
        },
      },
      { $if: { condition: { $: "arg.id == 'dots'" }, then: { $setLocal: 'dots', value: { $: '!local.dots' } } } },
      { $if: { condition: { $: "arg.id == 'expand'" }, then: { $setLocal: 'collapsed', value: { $: '[]' } } } },
    ],
  },
};

export const canvasPane: SchemaNode = {
  type: 'Column',
  props: { width: '100%', height: '100%' },
  $localState: {
    ...CARD_LOCALS,
    // Which nodes of the vocabulary map are open, beside the bucket a focus opens.
    vocabOpen: { type: 'array', initial: [] },
    // What happens to everything outside what is chosen — see `OTHERS`.
    others: { type: 'string', initial: 'dim', persist: 'coasys.canvas.others' },
    /*
      The same, while a call is chosen. Hidden to begin with: a call's canvas starts empty and fills
      with what the call made and what it pulled in from the space (`PULLED_IN`).
    */
    callOthers: { type: 'string', initial: 'hide', persist: 'coasys.canvas.callOthers' },
    /*
      How the canvas is being read: freeform or a tree, and what the tree is made of — the mode, the
      spine and the order in the address, so a link carries the reading. See `canvasTree` in the kit.
      Declared here rather than on the graph, because the strip that sets them is a sibling of it.
    */
    ...TREE_LOCALS,
    /*
      The view: which cards are folded and which one is focused into (in the address), and whether
      cards are sized by what they hold or drawn as dots (on the device). See `canvasViewWiring` in the kit.
    */
    ...CANVAS_VIEW_LOCALS,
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
      // `recognised`: what the call pulled in from the space — see `PULLED_IN`.
      select: ['title', 'recognised'],
      limit: 1,
      when: { $: CALL },
    },
  },
  children: [
    viewBar(CRUMBS, { $: `(${ON_DNA}) ? 'dna' : 'squares-four'` }, [
      { type: '$if', props: { condition: { $: ON_DNA }, then: editDna } },
      { type: '$if', props: { condition: { $: `!(${ON_DNA}) && (${SCOPED})` }, then: othersControl } },
      // Not in the tree, which gives every card one box: sizes and dots say nothing there.
      { type: '$if', props: { condition: { $: `!(${ON_DNA}) && !${TREE_ON}` }, then: viewControl } },
    ]),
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
                // Sizes, dots, what is folded away and what is focused into — see `CANVAS_VIEW_SEED`.
                view: CANVAS_VIEW_SEED,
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
              { style: { shape: 'card', width: 200, height: 140, content: 'record', contentMinZoom: 0.4 } },
              // Each kind in its colour; a card somebody coloured keeps its own, over it.
              KIND_CARD_RULES,
              // Sized by what a card holds, with its "+N" — before a placement's own box, which wins.
              ...CANVAS_VIEW_STYLE,
              { style: PLACED_CARD_STYLE },
              /*
                In the tree every card gets one box — a rank reads as significance, so a size somebody
                chose while arranging would claim an importance the data does not support. Its colour
                survives. See `TREE_CARD_STYLE`.
              */
              { style: TREE_CARD_STYLE },
              // The "+N" back on the canvas, which the tree's rule just named away — see the kit.
              CANVAS_VIEW_BADGE,
              ...SUGGESTION_STYLES,
              // The focus, after the suggestions: a suggestion out of focus is dimmed with the rest.
              ...LENS.dimmed,
              // A card double-clicked into: the rest dimmed, the way the lens dims.
              CANVAS_VIEW_FOCUS,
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
              $: `(${CANVAS_EXPR}) ? 'Nothing on this canvas yet. Double-click anywhere to add a card, or start a call: what it commits to appears here on its own.' : 'This space has no canvas of its own. Spaces made with a starter kit have one.'`,
            },
            emptyIcon: 'squares-four',
            emptyGradient: 'accent',
            ...EDITING,
            // The editing toolbar's actions, and the "+N" badge's press folding a card.
            onNodeAction: [...EDITING.onNodeAction, CANVAS_VIEW_ACTION],
            // A drag in the tree writes the structure the layout reads, not a coordinate it then
            // erases — and the spine goes with it, which only the reader knows. See `treeArrange`.
            onNodeArrange: treeArrange(CANVAS),
            // Who answered with the reaction the tree is weighed by, for the strip's list of voices.
            onSeedSummary: TREE_VOICE_SUMMARY,
            onCanvasDoubleClick: askWhatGoesHere(CANVAS),
            // Into a card that holds others; a card that holds nothing opens its page.
            onNodeDoubleClick: canvasViewDoubleClick({ $invoke: 'navigation.navigate', args: [{ $: RECORD_PAGE }] }),
            // A card opens in the inspector beside the canvas, which selects what the inspector shows.
            onNodeClick: OPEN_IN_INSPECTOR,
            // The card focused into, or the one the address names.
            focus: CANVAS_VIEW_CENTRE,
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
    // The record form the chooser opens on a kind: the kit's held form, for its Back to the chooser.
    heldRecordForm({ back: BACK_TO_CHOOSER, entityPicker: false, iconColor: kindGlyph }),
    newThingChooser(CANVAS),
    newNoteModal(CANVAS),
  ],
};
