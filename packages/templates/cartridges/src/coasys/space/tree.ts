import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  type Choice,
  chooseTemplate,
  chooseTheme,
  closeWhenCompact,
  field,
  formModal,
  KIND_STYLES_QUERY,
  kindGlyph,
  landmark,
  landmarksQuery,
  MEMBERS,
  peopleRow,
  peopleTooltip,
  RECORD_TYPE_WORD,
  RECORD_TYPES_WORD,
  type RowAction,
  SPACE_TEMPLATE_CHOICES,
  SPACE_THEME_CHOICES,
  spaceFace,
  templateChoice,
  themeChoice,
  TREE_LEAD,
  treeRow,
} from '@we/template-kit';

import { BUNDLES, CAN_EDIT_FLOWS, FLOW_DEFINITIONS, MODEL, SPACE_CLASSES } from './dna.ts';
import { countPill, liveDot } from './marks.ts';
import {
  BUNDLE_PARAM,
  CALL_VIEW,
  callPath,
  canvasShown,
  channelPath,
  DNA_PARAM,
  dnaPage,
  GROUP_PAGES,
  IN_CANVAS,
  INSPECTOR_PANEL,
  MADE_CANVASES,
  PAGE_EXPR,
  panesOn,
  panesToggled,
  ROW_ID,
  SELECTED_EXPR,
  showDna,
  SLOT_ON_SCREEN,
} from './paths.ts';

/**
 * The space as three trees, under the space's name and who is in it: Knowledge (the space itself and
 * what it holds, the canvas's minimap), Space (the Feed, the calls, then the views the space placed
 * there) and Social DNA (each bundle's Shapes, Flows and Views, where the views are edited and from where
 * they are dragged to the Space list). Nico's sidebar, built on `we-tree`.
 *
 * Each group is a query, not a list somebody keeps: a call held, a flow written, a member joining
 * — each appears here because it exists. Choosing a row navigates; the view beside the tree draws
 * whatever was chosen. What is selected comes from the address, so arriving by a link lights the same
 * row a click would.
 *
 * The Feed is the space collection, the root channel. Sub-channels (`CollectionBlock`s of kind
 * `channel` under it) are not listed while a space is one integrated conversation; a sub-channel that
 * exists still opens by its address. Chat lines are never rows: the Feed is opened to read them.
 */

/**
 * How far the lane's blocks sit in from its edges — the header, the purpose prompt, the search and
 * the running call — so they line up with each other. The tree's own list sits closer to the edge
 * (`px: '200'`): its rows draw their own padding, and a lit row's background reaches nearer the edge
 * than the words above it.
 */
const INSET = '300';

/** Open rows, by row value — every fold in the tree. Empty by default; kept on this device for the signed-in account, not in the address. */
const OPEN = 'local.openRows';
const isOpen = (value: string): SchemaProp => ({ $: `'${value}' in ${OPEN}` });
const toggle = (value: SchemaProp): SchemaProp => ({ $toggleLocalIn: 'openRows', value });

/**
 * A group: one of the space's kinds of thing, with its glyph, opened or closed by a press anywhere on
 * its row as by its caret. Most groups' rows open a page of what the group lists as well (see
 * `onSelect`).
 *
 * `count` is how many rows it holds, as an expression. Every group says it at the end of its row, and
 * only a group with something in it has a caret and opens: an empty one has nothing to show, and a
 * caret on it promised rows that were not there — `expandable` says otherwise where the count is not
 * of rows (running flows are counted and not listed). `tone` colours the count — Calls goes green
 * while one is running. `action` is a control beside the count, the + that makes one more. `nested`
 * draws it as a row inside another group, and `kind` is its value's prefix (`group|<key>`). A group with
 * no `count` shows none (Social DNA's is not a number of anything a member counts).
 */
const group = (
  key: string,
  label: string,
  icon: string,
  children: SchemaNode[],
  opts: {
    count?: string;
    tone?: SchemaProp;
    action?: SchemaNode;
    openness?: { open: SchemaProp; onOpenChange: SchemaProp };
    expandable?: SchemaProp;
    nested?: boolean;
    kind?: string;
    actions?: RowAction[];
  },
): SchemaNode =>
  treeRow({
    ...(opts.nested ? { nested: true } : {}),
    ...(opts.actions ? { actions: opts.actions } : {}),
    value: `${opts.kind ?? 'group'}|${key}`,
    label,
    icon,
    ...(opts.openness ?? {
      open: isOpen(`${opts.kind ?? 'group'}|${key}`),
      onOpenChange: toggle(`${opts.kind ?? 'group'}|${key}`),
    }),
    expandable: opts.expandable ?? { $: `${opts.count ?? '0'} > 0` },
    ...(opts.count === undefined && !opts.action
      ? {}
      : {
          badge: {
            type: 'Row',
            props: { gap: '100', ay: 'center' },
            children: [
              ...(opts.count === undefined ? [] : [countPill(opts.count, opts.tone)]),
              ...(opts.action ? [opts.action] : []),
            ],
          },
        }),
    children,
  });

/**
 * The Feed: the space's own conversation, every call and message and what was found in them, in one
 * stream — the root channel, drawn by the Feed module. One row rather than a group of channels: a
 * space starts as one integrated conversation, and channels of its own come later, each a whole
 * space in miniature. Nothing here makes one yet.
 */
export const feedRow = treeRow({
  value: { $: "'channel|' + spaceSettings.currentSpace.root" },
  label: 'Feed',
  icon: 'chats-circle',
});

/*
  Knowledge: the space's shared second brain, as a tree. Its first row is the space itself — the same
  node as the centre of the canvas, so choosing either lights both. Under it, the cards of the space: those on its
  canvas (its `Placement`s) and those filed in the space (what a call's interpretation found, which nobody
  need have placed), each with a dot in its kind's colour. A connection drawn between two
  cards (a `Relationship` with no type, source → target) puts the target under the source, as a tree
  is drawn: a line from a goal to a task reads "this goal breaks down into that task". It is one tree: `spanningForest` keeps the
  oldest link of each card as its place, and its other links show as dim "also here" rows under the
  other card. A typed connection never builds the tree. Cards with no such link do not show.
  Choosing a row goes
  to the canvas with that card chosen and open in the inspector. The tree is the canvas's minimap.
*/

/** What the space's canvas is called wherever it is named: the tree's root row and the canvas's path strip. */
export const SPACE_CANVAS_LABEL = 'Space canvas';

/** The space's own row, `knowledge|root`: the canvas with nothing chosen. */
export const KNOWLEDGE_ROOT = 'knowledge|root';

/** The space's canvas, by its landmark. */
const SPACE_CANVAS = `${landmark('canvas')} ?? ''`;

/** The canvas's cards and the connections between them, read once for the whole tree. */
const KNOWLEDGE_QUERIES = {
  ...landmarksQuery(),
  knowledgePlacements: {
    entity: 'Placement',
    scope: { anchor: 'CollectionBlock', via: 'children', anchorId: { $: SPACE_CANVAS } },
    include: { node: true },
    limit: 300,
    subscribe: true,
    when: { $: SPACE_CANVAS },
  },
  // What a pass filed in the space: children of its root collection, whether or not anyone has placed them.
  knowledgeFiled: {
    entity: { $: "recordTypes.interpretable.filter(k, k != 'Relationship')" },
    scope: { anchor: 'CollectionBlock', via: 'children', anchorId: { $: 'spaceSettings.currentSpace.root' } },
    limit: 300,
    subscribe: true,
    when: { $: 'spaceSettings.currentSpace.root' },
  },
  knowledgeLinks: {
    entity: 'Relationship',
    select: ['source', 'target', 'relationshipTypeId', 'createdAt'],
    limit: 1000,
    subscribe: true,
  },
  // The canvases somebody made, a row each under the space's own.
  madeCanvases: MADE_CANVASES,
};

/**
 * Placements whose card loaded, one for each card. A call, a channel or a canvas is a place rather than a
 * card: one that holds a placement from before (a call card dragged on the canvas) is left out, else it
 * reads as the kind's bare name, "Collection".
 *
 * A card can hold more than one placement on a canvas — two people placing it before either synced, or
 * one for another breakpoint — and each would be a row of its own, the same record twice in the same
 * place. The first placement of each card is the one that stands, as `drawnAmong` picks one to draw.
 */
const PLACED = [
  "local.knowledgePlacements.filter(p, p.node && p.node.id && !(p.node.kind in ['call', 'channel', 'board', 'canvas']))",
  '.filter(p, indexOf(local.knowledgePlacements.map(q, q.node.id), p.node.id) == indexOf(local.knowledgePlacements, p))',
].join('');

/**
 * The records filed in the space that are cards, shaped like a placement (`node`, `nodeType`, `id`) so
 * the rows read both alike. What a call's interpretation finds is filed here and placed nowhere, so
 * reading the placements alone left the tree under the root empty. Places are left out, as above.
 */
const FILED = [
  "local.knowledgeFiled.filter(r, r.id && !(r.kind in ['call', 'channel', 'board', 'canvas']))",
  '.map(r, { id: r.id, node: r, nodeType: r.__subjectClass })',
].join('');

/** The cards of the tree: those placed on the space's canvas, then the filed ones not placed — one row each. */
const KNOWLEDGE_CARDS = `distinct(${PLACED}.map(p, put(p, 'id', p.node.id)), ${FILED})`;

/**
 * The one tree, decided once by `spanningForest` (see it for the rule): the placed and the filed cards, each with its
 * own id as `id`, and the connections read for them. The rows below read `forest.roots`,
 * `forest.children`, `forest.references` and `forest.descendants`, and `forest.cards` for a card's record.
 */
const FOREST = `spanningForest(${KNOWLEDGE_CARDS}, local.knowledgeLinks)`;

/** The placements for a list of card ids, in that order. */
const CARDS = (ids: string) => `(${ids}).map(i, forest.cards[i])`;

/** The card ids `forest.<part>` holds for a card; none for a card that has none. */
const OF = (part: 'children' | 'references' | 'descendants', card: string) => `(forest.${part}[${card}.node.id] ?? [])`;

/**
 * How many levels of rows nest in the tree. A row's own children are nested rows, and a template is
 * written to a fixed depth (a `$ref` cannot lead back to itself), so a branch deeper than this lists
 * everything below its last nested row flat, in tree order, under that row. Nothing is dropped.
 */
const KNOWLEDGE_DEPTH = 6;

/**
 * A card's name: what its kind's display names as its title (a question's is its `question`), else its `title`,
 * its name, its text (a note's is `textContent`), else its kind's.
 */
const cardLabel = (p: string) => {
  const named = `${p}.node[recordTypes.displays[${p}.nodeType].title ?? 'title']`;
  return `${named} ? ${named} : ${p}.node.name ? ${p}.node.name : ${p}.node.text ? ${p}.node.text : ${p}.node.textContent ? ${p}.node.textContent : (recordTypes.displays[${p}.nodeType].label ?? ${p}.nodeType)`;
};

const cardValue = (p: string) => `'item|' + ${p}.nodeType + '|' + ${p}.node.id`;

/**
 * A card that sits under `parent` by a link that did not make it a child there: its place is
 * elsewhere in the tree. Drawn dim, with no caret, as a row of its own whose value ends in the parent,
 * so it is never the row that lights. Pressing it goes to the card, as pressing its real row does.
 */
function referenceRows(parent: string, depth: number): SchemaNode {
  const r = `r${depth}`;
  return {
    type: '$each',
    props: { items: { $: CARDS(OF('references', parent)) }, as: r },
    children: [
      treeRow({
        nested: true,
        value: { $: `${cardValue(r)} + '|' + ${parent}.node.id` },
        label: { $: cardLabel(r) },
        icon: 'circle',
        iconColor: { $: kindGlyph(`${r}.nodeType`) },
        dim: true,
        hint: 'Also here. Its own place is elsewhere in the tree.',
      }),
    ],
  };
}

/**
 * `items`' rows, and under each its children, then the cards that point at it as references, down to
 * `KNOWLEDGE_DEPTH`. At the last level a card's children are everything below it, listed flat.
 */
function cardRows(items: string, depth: number): SchemaNode {
  const p = `k${depth}`;
  const flat = depth > KNOWLEDGE_DEPTH;
  const last = depth === KNOWLEDGE_DEPTH;
  const below = OF(last ? 'descendants' : 'children', p);
  return {
    type: '$each',
    props: { items: { $: items }, as: p },
    children: [
      treeRow({
        nested: true,
        value: { $: cardValue(p) },
        label: { $: cardLabel(p) },
        icon: 'circle',
        iconColor: { $: kindGlyph(`${p}.nodeType`) },
        ...(flat
          ? {}
          : {
              open: { $: `(${cardValue(p)}) in ${OPEN}` },
              onOpenChange: toggle({ $: cardValue(p) }),
              expandable: { $: `${below}.length > 0 || ${OF('references', p)}.length > 0` },
              children: [cardRows(CARDS(below), depth + 1), ...(last ? [] : [referenceRows(p, depth)])],
            }),
      }),
    ],
  };
}

/** The forest, bound once as `forest` for every row below. */
const knowledgeItems: SchemaNode = {
  type: '$each',
  props: { items: { $: `[${FOREST}]` }, as: 'forest' },
  children: [cardRows(CARDS('forest.roots'), 0)],
};

const knowledgeRoot = treeRow({
  value: KNOWLEDGE_ROOT,
  label: SPACE_CANVAS_LABEL,
  icon: 'graph',
  open: isOpen(KNOWLEDGE_ROOT),
  onOpenChange: toggle(KNOWLEDGE_ROOT),
  expandable: true,
  badge: { type: 'we-badge', props: { tone: 'success', size: 'xs' }, children: ['root'] },
  children: [knowledgeItems],
});

/** The canvases somebody made, a row each, by title: pressed, one opens (`ROW_PAGE`). Not nodes of the space's tree. */
const canvasRows: SchemaNode = {
  type: '$each',
  props: { items: { $: `local.madeCanvases.filter(c, c.id != (${SPACE_CANVAS}))` }, as: 'madeCanvas' },
  children: [
    treeRow({
      value: { $: "'canvas|' + madeCanvas.id" },
      label: { $: "madeCanvas.title ? madeCanvas.title : 'Untitled canvas'" },
      icon: 'squares-four',
    }),
  ],
};

/** A call still running carries a Live tag, so the way back into it is on the row. */
export const LIVE = 'find(modules.call.liveCalls, { recordId: call.id })';

/**
 * Who is in a running call, on its row: their faces, overlapped, and on hover everyone in it, one
 * per line with a picture and a name. Shown whether or not this agent is in the call — it is the
 * row's answer to "who is there", which matters most before joining.
 */
export const callPeople: SchemaNode = peopleTooltip({
  items: { $: `${LIVE}.faces` },
  as: 'person',
  image: { $: 'person.image' },
  hash: { $: 'person.hash' },
  // `initials` carries the profile's name: the stack draws initials from it.
  name: { $: 'person.initials' },
  placement: 'right',
  children: [
    {
      type: 'AvatarStack',
      props: { avatars: { $: `${LIVE}.faces.map(f, { image: f.image, hash: f.hash })` }, max: 3, size: 'xs' },
    },
  ],
});

/**
 * What a call holds, a row each under it, in the order the call's page draws them. Each is a switch
 * (`callpart|<id>|<part>`): the Transcript and Interpretation rows for a side pane of that page, lit while
 * the page is open with it on; the Canvas row for the page's main view, lit while that is the canvas (always
 * for a call this agent is not in, which has no media). The page's own defaults are read from the address, so
 * a choice kept on this device but not in the address is not shown here.
 */
const CALL_PARTS = [
  ['transcript', 'Transcript', 'waveform'],
  ['canvas', 'Canvas', 'squares-four'],
  ['interpretation', 'Interpretation', 'sparkle'],
] as const;

const calls = group(
  'calls',
  'Calls',
  'phone',
  [
    {
      type: '$each',
      props: { items: { $: 'local.calls' }, as: 'call' },
      children: [
        treeRow({
          nested: true,
          value: { $: "'call|' + call.id" },
          // A call has no name of its own unless somebody gave it one. While it runs, the Live tag
          // beside "Call" says so (a longer name does not fit beside the tag); once it is over it
          // says "Call ended", and the time beside it is when it was.
          label: { $: `call.title ? call.title : (${LIVE} ? 'Call' : 'Call ended')` },
          icon: { $: `${LIVE} ? 'phone-call' : 'phone'` },
          open: { $: `('call|' + call.id) in ${OPEN}` },
          onOpenChange: { $toggleLocalIn: 'openRows', value: { $: "'call|' + call.id" } },
          expandable: true,
          children: CALL_PARTS.map(([part, label, icon]) =>
            treeRow({
              nested: true,
              value: { $: `'callpart|' + call.id + '|${part}'` },
              label,
              icon,
              pressed: {
                $: `(${PAGE_EXPR}) == 'record' && navigation.params.id == call.id && ${
                  part === 'canvas'
                    ? canvasShown('modules.call.callRecordId == call.id', "navigation.params.view ?? ''")
                    : `'${part}' in (${panesOn("navigation.params.panes ?? ''", LIVE)})`
                }`,
              },
            }),
          ),
          badge: {
            type: '$if',
            props: {
              condition: { $: LIVE },
              then: {
                type: 'Row',
                props: { gap: '100', ay: 'center' },
                children: [
                  callPeople,
                  { type: 'we-badge', props: { tone: 'success', size: 'xs' }, children: [liveDot, 'Live'] },
                ],
              },
              else: {
                type: 'we-timestamp',
                props: {
                  value: { $: 'call.createdAt' },
                  relative: true,
                  relativeStyle: 'narrow',
                  color: 'text-faint',
                  fontSize: '100',
                },
              },
            },
          },
        }),
      ],
    },
  ],
  {
    count: 'count(local.calls)',
    tone: { $: "count(modules.call.liveCalls) ? 'success' : ''" },
  },
);

const FLOWS_PAGE = "navigation.spacePath + '/workflows'";

/** The + beside a group's count: make another. */
const newButton = (tooltip: string, onClick: SchemaProp): SchemaNode => ({
  type: 'we-tooltip',
  props: { content: tooltip, placement: 'top' },
  children: [
    {
      type: 'we-button',
      props: { size: 'xs', variant: 'ghost', square: true, label: tooltip, onClick },
      children: [{ type: 'we-icon', props: { name: 'plus' } }],
    },
  ],
});

/**
 * The views this space can show in place of one of its own parts — a flow builder, a map of the
 * calls, another person page. Pressing one (under Social DNA, or in the Space list) shows it in its part
 * for this reader, goes there and lights its row; any other row goes back to the space's default. Making
 * one the default for everyone is in the space's settings. The + on "This space" makes a new one for a
 * part, named in the host's dialog and edited where it is drawn. See `viewSlot` in `paths.ts`.
 */
/** Where each part of the space that has a page of its own is, for a view row to go to. */
const SLOT_PAGES = `{ canvas: '/canvas', channels: '/channels', calls: '/calls', people: '/people', dna: '/dna', flows: '/workflows', plan: '/plan' }`;

/** Show a view in its part, for this reader, and go to that part — `slot` and `view` are expressions. */
const showViewIn = (slot: string, view: string): SchemaProp[] => [
  { $invoke: 'navigation.setParam', args: [{ $: `'view-' + ${slot}` }, { $: view }] },
  {
    $if: {
      condition: { $: `${SLOT_PAGES}[${slot}]` },
      then: { $invoke: 'navigation.navigate', args: [{ $: `navigation.spacePath + ${SLOT_PAGES}[${slot}]` }] },
    },
  },
  {
    $if: {
      condition: { $: `${slot} == 'channel'` },
      then: { $invoke: 'navigation.navigate', args: [{ $: channelPath('spaceSettings.currentSpace.root') }] },
    },
  },
];

const VIEW_SLOT_OF = "split(event.detail.value, '|')[1]";
const VIEW_OF = "split(event.detail.value, '|')[2]";

/**
 * Every view of every slot, as `{ slot, option }`: what a view row draws. They are listed under Social DNA,
 * where they are edited. A view a bundle brings sits under its bundle (`bundleViews`); the rest, the
 * space's own, sit under "This space".
 */
const EVERY_VIEW = 'flat(spaceSettings.viewSlots.map(s, s.options.map(o, { slot: s, option: o })))';

/** The views no bundle brought: the space's own. */
const ALL_VIEWS = `${EVERY_VIEW}.filter(e, !weApp.bundles.installed.exists(b, e.option.id in b.views))`;

/**
 * The part of the space a bundle's views are shown in: the plan. A view that draws the space fits every
 * part that shows the space, so a bundle's views would be listed once per part; they are listed in this
 * one, where the bundle's row opens them.
 */
const BUNDLE_VIEW_SLOT = 'plan';

/** A bundle's views, as `{ slot, option }`, for its row to list. */
const bundleViews = (bundle: string) =>
  `${EVERY_VIEW}.filter(e, e.slot.id == '${BUNDLE_VIEW_SLOT}' && e.option.id in ${bundle}.views)`;

/**
 * The pages for one record of a shape, as `{ slot, option }`, for the shape's row to list under it: the
 * views that draw that type of record (a goal's page, a work item's), which a slot for any record
 * offers as its `recordOptions`. They are listed to be found and edited. Pressing one opens nothing,
 * since a page for a record needs a record.
 */
const recordPages = (shape: string) =>
  `flat(spaceSettings.viewSlots.map(s, (s.recordOptions ?? []).filter(o, o.entity == ${shape}).map(o, { slot: s, option: o })))`;

/**
 * The views the space has placed in its Space list, in its order, each as `{ slot, option }`. The list
 * holds `<slot id>|<view id>`; one whose view is gone is left out, not shown.
 */
export const PLACED_VIEWS = [
  "(spaceSettings.currentSpace.placedViews ?? []).map(p, [find(spaceSettings.viewSlots, { id: split(p, '|')[0] })]",
  ".map(s, { slot: s, option: find(s.options, { id: split(p, '|')[1] }) })[0]).filter(e, e.option)",
].join('');

/** A view row's pair, `<slot id>|<view id>`: what the Space list stores and a drag carries. */
export const viewPair = (entry: string) => `${entry}.slot.id + '|' + ${entry}.option.id`;
const VIEW_PAIR = viewPair('entry');

/** The zone the Space list's rows sit in, and the group it shares with every list of views to place from. */
export const PLACED_ZONE = 'placed';
export const VIEW_GROUP = 'views';

/** Put the view a drop carried in the Space list, at the place it was dropped. */
export const placeDropped: SchemaProp = {
  $invoke: 'ops.core.placeView',
  args: [{ $: '{ space: spaceSettings.currentSpace.id, view: event.detail.id, index: event.detail.index }' }],
};

/**
 * One view's row. Under Social DNA it is edited where it is drawn: shown in its part, then the editor
 * opened on it there — only a stored copy, and one of the space's own only for whoever runs the space;
 * editing needs the host's editor (`shell`). In the Space list it is taken out again, by whoever runs the
 * space. Both are pressed to show the view in its part. Reads the entry as `entry`.
 */
const viewRow = (opts: {
  placed?: boolean;
  nested?: boolean;
  grab?: boolean;
  bare?: boolean;
  /** The name the entry is bound to; a page's row sits inside its shape's, so it needs its own. */
  as?: string;
  /** A page for one record, listed under its shape: edited where it is, and not opened (it needs a record). */
  page?: boolean;
}): SchemaNode => {
  const entry = opts.as ?? 'entry';
  const pair = viewPair(entry);
  const key = `'${opts.placed ? 'placed' : opts.page ? 'page' : 'view'}|' + ${pair}`;
  return treeRow({
    ...(opts.nested ? { nested: true } : {}),
    ...(opts.grab ? { grab: true } : {}),
    // Its own prefix in the Space list, so a view placed there lights that row and not also its row under Views.
    value: { $: key },
    // Under a bundle's row every view is in the one part the bundle's views are listed in, so its name says enough.
    label: {
      $: opts.placed || opts.bare ? `${entry}.option.name` : `${entry}.option.name + ' · ' + ${entry}.slot.label`,
    },
    icon: { $: `${entry}.option.icon` },
    actions: opts.placed
      ? [
          {
            icon: 'push-pin-slash',
            tooltip: 'Unpin from space',
            when: { $: 'spaceSettings.canAdministerCurrentSpace' },
            onClick: {
              $invoke: 'ops.core.removePlacedView',
              args: [{ $: `{ space: spaceSettings.currentSpace.id, view: ${pair} }` }],
            },
          },
        ]
      : [
          {
            icon: 'pencil-simple',
            tooltip: 'Edit this view',
            when: {
              $: `shell && ${entry}.option.editable && (!${entry}.option.fromSpace || spaceSettings.canAdministerCurrentSpace)`,
            },
            onClick: [
              // A page for a record is not shown in a slot first: it needs a record, and the editor opens on the view itself.
              ...(opts.page ? [] : showViewIn(`${entry}.slot.id`, `${entry}.option.id`)),
              { $invoke: 'shell.editView', args: [{ $: `${entry}.option.id` }] },
            ],
          },
        ],
  });
};

/** The rows of the pages for one record of a shape, one level in under the shape's row. */
const recordPageRows = (shape: string): SchemaNode => ({
  type: '$each',
  props: { items: { $: recordPages(shape) }, as: 'page' },
  children: [viewRow({ nested: true, bare: true, as: 'page', page: true })],
});

/**
 * A list of view rows. For whoever runs the space they are dragged: a row's glyph and label are its
 * grab area, in a `we-sortable` of the shared group, so a view dropped on the Space list is placed there
 * and one dragged within it is moved. The lists under Social DNA refuse drops (`locked`) and the Space
 * list takes them. Everyone else gets plain rows. `entries` is an expression for the `{ slot, option }`
 * list, and `under` says the rows go under a bundle's row, in its `children` slot.
 */
const viewList = (entries: string, under: boolean, bare = false): SchemaNode => {
  const placed = !under;
  const rows = (drag: boolean): SchemaNode => ({
    type: '$each',
    props: { items: { $: entries }, as: 'entry' },
    children: [
      drag
        ? {
            type: 'div',
            // A native box: `we-sortable` reads `data-we-id` from the DOM. Not a tab stop of its own: the tree's rows are.
            props: { 'data-we-id': { $: VIEW_PAIR }, tabindex: -1, style: { width: '100%' } },
            children: [viewRow({ placed, grab: true, bare })],
          }
        : viewRow({ placed, nested: under, bare }),
    ],
  });
  return {
    type: '$if',
    props: {
      condition: { $: 'spaceSettings.canAdministerCurrentSpace' },
      then: {
        type: 'we-sortable',
        ...(under ? { slot: 'children' } : {}),
        props: {
          zone: placed ? PLACED_ZONE : `${VIEW_GROUP}-from`,
          group: VIEW_GROUP,
          locked: under,
          // An empty Space list is still somewhere to drop.
          ...(placed ? { minHeight: '1.5rem' } : {}),
          onMoved: placed
            ? placeDropped
            : { $if: { condition: { $: `event.detail.to == '${PLACED_ZONE}'` }, then: placeDropped } },
        },
        children: [rows(true)],
      },
      else: rows(false),
    },
  };
};

/** The Space list: the views the space placed under the Feed and the calls. */
export const placedViewList: SchemaNode = viewList(PLACED_VIEWS, false);

/** The + on "This space"'s Views: the host's editor, making a view for the part on screen. */
const newView: RowAction = {
  icon: 'plus',
  tooltip: 'Make a view',
  when: { $: 'shell && count(spaceSettings.viewSlots) > 0 && spaceSettings.canAdministerCurrentSpace' },
  onClick: {
    $invoke: 'shell.startView',
    args: [
      {
        $: `find(spaceSettings.viewSlots, { id: ${SLOT_ON_SCREEN} }) ?? find(spaceSettings.viewSlots, { id: 'canvas' })`,
      },
    ],
  },
};

/**
 * Pressing a view: show it in its part and go there, its row lit. A view is a page of its own: Feed,
 * Calls and every other row open their own page as before, with no view in it.
 */
const chooseView: SchemaProp[] = showViewIn(VIEW_SLOT_OF, VIEW_OF);

/*
  Social DNA, by bundle: a row for each bundle the space has (its name and version), opening into the
  Shapes and Flows it brings, then "This space" for the shapes and flows the space wrote itself. A
  shape is a leaf opening its page (`dna|model|<name>`), a flow opens the flows page with it chosen
  (`workflow|<name>`). WE's vocabulary classes and the policy are on the Social DNA page, as before.
*/

/** The flows the space has, by name. */
const FLOW_NAMES = `${FLOW_DEFINITIONS}.map(f, f.name)`;

/** What a bundle brings that this space has: its shapes the space can make, and its flows the space runs. */
const bundleShapes = (bundle: string) => `${bundle}.shapes.filter(s, s in recordTypes.creatable.map(k, k.value))`;
const bundleFlows = (bundle: string) => `${bundle}.flows.filter(f, f in ${FLOW_NAMES})`;

/** The shapes and flows no bundle brought: the space's own. */
const OWN_SHAPES = `${SPACE_CLASSES}.map(c, c.id).filter(s, !${BUNDLES}.exists(b, s in b.shapes))`;
const OWN_FLOWS = `${FLOW_NAMES}.filter(f, !${BUNDLES}.exists(b, f in b.flows))`;

/** A shape's icon as its display draws it (a cube for a shape with none), as its page and graph tile do. */
const SHAPE_ICON = `recordTypes.displays[shape].icon ?? 'cube'`;

/** The + on "This space"'s shape types: the host's dialog for a new one. */
const newShape: RowAction = {
  icon: 'plus',
  tooltip: { $: `'New ' + ${RECORD_TYPE_WORD}` },
  when: { $: 'spaceSettings.canAdministerCurrentSpace' },
  onClick: { $invoke: 'shell.openRecordTypeEditor' },
};

/** The + on "This space"'s Flows: the Flows page, with its new-flow dialog open (`?new=1`). */
const newFlow: RowAction = {
  icon: 'plus',
  tooltip: 'New flow',
  when: { $: CAN_EDIT_FLOWS },
  onClick: { $invoke: 'navigation.navigate', args: [{ $: `${FLOWS_PAGE} + '?new=1'` }] },
};

/**
 * A quiet heading inside a bundle — Shapes, Flows, Views — that goes nowhere. Under "This space" it
 * carries the + that makes one more of what it heads.
 */
/** A part's heading. `id` names it in the row's value; `label` is what it says, text or an expression. */
const partHeading = (key: string, id: string, label: string | { $: string }, add?: RowAction): SchemaNode =>
  treeRow({
    nested: true,
    heading: true,
    value: { $: `'bundlepart|' + ${key} + '|${id}'` },
    label,
    ...(add ? { actions: [add] } : {}),
  });

/** One bundle: its name, its version and how much it brings, opening into its Shapes and Flows. */
const bundleRow = (opts: {
  key: string;
  label: string;
  version: string;
  shapes: string;
  flows: string;
  /** An expression for the views it holds, `{ slot, option }` each; none where it brings none. */
  views?: string;
  /**
   * The space's own group: its headings are always there, each with a + for one more, so the first
   * shape, flow or view has somewhere to be made.
   */
  own?: boolean;
}): SchemaNode =>
  treeRow({
    value: { $: `'bundle|' + ${opts.key}` },
    label: { $: opts.label },
    icon: 'dna',
    open: { $: `('bundle|' + ${opts.key}) in ${OPEN}` },
    onOpenChange: { $toggleLocalIn: 'openRows', value: { $: `'bundle|' + ${opts.key}` } },
    expandable: opts.own
      ? true
      : { $: `count(${opts.shapes}) + count(${opts.flows}) + ${opts.views ? `count(${opts.views})` : '0'} > 0` },
    badge: {
      type: 'Row',
      props: { gap: '100', ay: 'center' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: opts.version },
            then: {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [{ $: `'v' + ${opts.version}` }],
            },
          },
        },
        countPill(`count(${opts.shapes}) + count(${opts.flows})${opts.views ? ` + count(${opts.views})` : ''}`),
      ],
    },
    children: [
      opts.own
        ? partHeading(opts.key, 'Shapes', { $: RECORD_TYPES_WORD }, newShape)
        : {
            type: '$if',
            props: {
              condition: { $: `count(${opts.shapes}) > 0` },
              then: partHeading(opts.key, 'Shapes', { $: RECORD_TYPES_WORD }),
            },
          },
      {
        type: '$each',
        props: { items: { $: opts.shapes }, as: 'shape' },
        children: [
          treeRow({
            nested: true,
            value: { $: `'dna|${MODEL}|' + shape` },
            label: { $: 'recordTypes.displays[shape].label ?? shape' },
            icon: { $: SHAPE_ICON },
            iconColor: { $: kindGlyph('shape') },
            // Under it, the pages for one record of this shape: found here, and edited by their pencil.
            expandable: { $: `count(${recordPages('shape')}) > 0` },
            open: { $: `('dna|${MODEL}|' + shape) in ${OPEN}` },
            onOpenChange: { $toggleLocalIn: 'openRows', value: { $: `'dna|${MODEL}|' + shape` } },
            children: [recordPageRows('shape')],
          }),
        ],
      },
      opts.own
        ? partHeading(opts.key, 'Flows', 'Flows', newFlow)
        : {
            type: '$if',
            props: { condition: { $: `count(${opts.flows}) > 0` }, then: partHeading(opts.key, 'Flows', 'Flows') },
          },
      {
        type: '$each',
        props: { items: { $: opts.flows }, as: 'flow' },
        children: [
          treeRow({
            nested: true,
            value: { $: "'workflow|' + flow" },
            label: { $: `find(${FLOW_DEFINITIONS}, { name: flow }).label ?? flow` },
            icon: 'flow-arrow',
          }),
        ],
      },
      ...(opts.views
        ? [
            opts.own
              ? partHeading(opts.key, 'Views', 'Views', newView)
              : {
                  type: '$if',
                  props: {
                    condition: { $: `count(${opts.views}) > 0` },
                    then: partHeading(opts.key, 'Views', 'Views'),
                  },
                },
            viewList(opts.views, true, !opts.own),
          ]
        : []),
    ],
  });

/** Social DNA's +: the space's settings, at its Social DNA (vocabulary) section. */
const dnaSettings = newButton('Edit Social DNA', { $invoke: 'shell.openSpaceSettings', args: ['vocabulary'] });

/** Knowledge's +: make a canvas in the space and open it. */
const newCanvas = newButton('New canvas', {
  $invoke: 'record.create',
  args: [
    'CollectionBlock',
    { kind: 'canvas', title: 'Untitled canvas' },
    { parent: { id: { $: 'spaceSettings.currentSpace.root' }, relation: 'children', entity: 'CollectionBlock' } },
  ],
  onSuccess: [
    {
      $invoke: 'navigation.navigate',
      args: [{ $: "navigation.spacePath + '/canvas'" }, { $: '{ query: { canvas: result.id } }' }],
    },
  ],
});

const socialDnaRows: SchemaNode[] = [
  // Every bundle's graph at once, with the links between bundles.
  treeRow({ value: 'bundle|all', label: 'All', icon: 'dna' }),
  {
    type: '$each',
    props: {
      items: { $: `${BUNDLES}.filter(b, count(${bundleShapes('b')}) + count(${bundleFlows('b')}) > 0)` },
      as: 'bundle',
    },
    children: [
      bundleRow({
        key: 'bundle.id',
        label: 'bundle.name',
        version: 'bundle.version',
        shapes: bundleShapes('bundle'),
        flows: bundleFlows('bundle'),
        views: bundleViews('bundle'),
      }),
    ],
  },
  bundleRow({
    key: "'space'",
    label: "'This space'",
    version: "''",
    shapes: OWN_SHAPES,
    flows: OWN_FLOWS,
    views: ALL_VIEWS,
    own: true,
  }),
];

/** A class row's kind and name — `dna|model|<name>`. */
const DEF_KIND = "split(event.detail.value, '|')[1]";
const DEF_ID = "split(event.detail.value, '|')[2]";

/**
 * Fold the lane behind a row that goes somewhere, on a phone, where the lane is the whole window —
 * `closeWhenCompact` as a compact rail's rows carry it, only this sidebar is a `PanelLane`, not a
 * rail, so it folds through the shell rather than a local. The view's bar opens it again
 * (`showTree`). A row that only opens or closes — a group heading, a template's star — is nowhere
 * new, and leaves the lane be.
 *
 * The phone is read as the surface at `base`, not `layoutStore.narrowWindow`: the window's width is
 * chrome's to know, a template answers to the surface it is drawn in — the same `sm` breakpoint.
 */
export const shutOnPhone = closeWhenCompact(
  { $: "surface.tier == 'base'" },
  {
    $invoke: 'layout.setLaneCollapsed',
    args: ['tree', true],
  },
);

/**
 * Where a call's part row goes (`callpart|<id>|<part>`): the call's page with that switch flipped. A row is a
 * switch, not a place: on the call's page it flips the side pane in the address (`?panes=`), or the main view
 * (`?view=`) for Canvas, and keeps the other as it is; from anywhere else it opens the call showing its
 * defaults with that one flipped.
 */
const CALL_PART_PAGE = [
  `[split(event.detail.value, '|')].map(v, [(${PAGE_EXPR}) == 'record' && navigation.params.id == v[1]]`,
  `.map(here, [here ? (navigation.params.panes ?? '') : ''].map(kept, [here ? (navigation.params.view ?? '') : ''].map(view, [${panesOn('kept', 'find(modules.call.liveCalls, { recordId: v[1] })')}]`,
  `.map(cur, { path: navigation.spacePath + '/record/CollectionBlock', query: { kind: 'call', id: v[1], call: v[1],`,
  `panes: v[2] == 'canvas' ? kept : ${panesToggled('cur', 'v[2]')},`,
  `view: v[2] == 'canvas' ? (${canvasShown('modules.call.callRecordId == v[1]', 'view')} ? '${CALL_VIEW.media}' : '${CALL_VIEW.canvas}') : view } })[0])[0])[0])[0])[0]`,
].join(' ');

/**
 * Where a row of the tree goes, as `{ path, query? }` — `path` an address in the space, `query` the
 * parameters it is opened with — or `''` for a row that goes nowhere (a group's caret, a template or
 * theme being worn, a view chosen for a part).
 *
 * The one answer, asked by both ways of using a row: a press goes there in the main view
 * (`onSelect`, unless that page is already in a panel, which comes forward instead), and dropping a drag
 * of it on the dock opens a page there in a panel of its own (`onRowDrag`). Social
 * DNA's rows are the exception on a press — over the canvas they focus it rather than leave — and the
 * page they open anywhere else is this one.
 *
 * `query` holds the ids, never pasted after a `?`: an interpreted record's id carries its source
 * already encoded (`we://interpreted/ad4m%3A%2F%2Fobj…`), and pasted raw it was decoded on the way
 * back, so the `card` read back was not the record's id and neither its row here nor its card on the
 * page was lit.
 */
export const ROW_PAGE = [
  `event.detail.value == '${KNOWLEDGE_ROOT}' ? { path: navigation.spacePath + '/canvas', query: { canvas: 'space' } }`,
  `: startsWith(event.detail.value, 'canvas|') ? { path: navigation.spacePath + '/canvas', query: { canvas: ${ROW_ID} } }`,
  `: startsWith(event.detail.value, 'item|') ? { path: navigation.spacePath + '/canvas', query: { card: split(event.detail.value, '|')[2], cardType: split(event.detail.value, '|')[1] } }`,
  `: event.detail.value in [${GROUP_PAGES.map((p) => `'group|${p}'`).join(', ')}] ? { path: navigation.spacePath + '/' + ${ROW_ID} }`,
  `: startsWith(event.detail.value, 'bundle|') ? { path: navigation.spacePath + '/dna', query: { ${DNA_PARAM}: 'all', ${BUNDLE_PARAM}: ${ROW_ID} } }`,
  `: startsWith(event.detail.value, 'dna|') ? { path: navigation.spacePath + '/dna', query: { ${DNA_PARAM}: ${DEF_KIND} + '|' + ${DEF_ID} } }`,
  `: startsWith(event.detail.value, 'channel|') ? { path: ${channelPath(ROW_ID)} }`,
  `: startsWith(event.detail.value, 'call|') ? { path: ${callPath(ROW_ID)} }`,
  `: startsWith(event.detail.value, 'callpart|') ? ${CALL_PART_PAGE}`,
  `: startsWith(event.detail.value, 'workflow|') ? { path: ${FLOWS_PAGE}, query: { flow: ${ROW_ID} } }`,
  // A view placed in the Space list: its part's page, showing that view (`view-<slot>`), as pressing it does.
  `: startsWith(event.detail.value, 'placed|') && ${SLOT_PAGES}[${VIEW_SLOT_OF}] ? { path: navigation.spacePath + ${SLOT_PAGES}[${VIEW_SLOT_OF}], query: put({}, 'view-' + ${VIEW_SLOT_OF}, ${VIEW_OF}) }`,
  `: ''`,
].join(' ');

/** The inputs of a row's `page` panel: one instance per page, so the same page is the same panel. */
const PAGE_INPUTS = `[${ROW_PAGE}].map(r, { path: r.path, query: r.query ?? {} })[0]`;

/** The row's page brought forward where it is already in a panel, and `otherwise` only where it is not: one page in one place. */
const revealOr = (otherwise: SchemaProp): SchemaProp => ({
  $invoke: 'viewState.revealPanel',
  args: ['page', { $: PAGE_INPUTS }],
  onSuccess: [{ $if: { condition: { $: "result == ''" }, then: otherwise } }],
});

/** A Social DNA row: over the canvas it focuses the vocabulary map; elsewhere it is a page like any other. */
const dnaRow = (focus: string): SchemaProp => ({
  $if: { condition: { $: IN_CANVAS }, then: showDna(focus), else: revealOr(dnaPage(focus)) },
});

/**
 * What choosing a row does, by the kind its value names.
 *
 * Every row is a place. A group's row opens its page — Channels, Calls, Flows and People are full
 * views of what the group lists — and opens or closes the group, as its caret does. Opening on a press
 * but closing only on the caret read as two rules for one row, so a press folds as well. Social DNA's
 * page is the vocabulary map (`showDna`).
 */
export const onSelect: SchemaProp = [
  // A call opens on a press, to show what it holds; it never closes on one, for its page is where the press goes.
  {
    $if: {
      condition: { $: "startsWith(event.detail.value, 'call|') && !(event.detail.value in local.openRows)" },
      then: { $toggleLocalIn: 'openRows', value: { $: 'event.detail.value' } },
    },
  },
  {
    $if: {
      condition: { $: "startsWith(event.detail.value, 'group|')" },
      then: { $toggleLocalIn: 'openRows', value: { $: 'event.detail.value' } },
    },
  },
  // A bundle opens and closes on a press, as a group does, and opens the Social DNA page: the graph of that bundle's shapes and flows (All: every bundle's, and the links between them).
  {
    $if: {
      condition: { $: "startsWith(event.detail.value, 'bundle|')" },
      then: [
        { $toggleLocalIn: 'openRows', value: { $: 'event.detail.value' } },
        revealOr(dnaPage("'all'", ROW_ID)),
        shutOnPhone,
      ],
    },
  },
  /*
    A class is lit on the vocabulary map when the address is the canvas and is its page elsewhere,
    where its records are.
  */
  {
    $if: {
      condition: { $: "startsWith(event.detail.value, 'dna|')" },
      then: [dnaRow(`${DEF_KIND} + '|' + ${DEF_ID}`), shutOnPhone],
    },
  },
  // Every other row that is a page goes to it — the page a drag of the row would keep open.
  {
    $if: {
      condition: {
        $: `(${ROW_PAGE}) != '' && !startsWith(event.detail.value, 'bundle|') && !startsWith(event.detail.value, 'dna|')`,
      },
      /*
        A page already open in the dock is brought forward; only a page that is not goes to the main view.
        The query is always stated, empty too: a bare path brings back the query last seen there, so
        the Canvas row reopened the card last inspected on the canvas. `keep: false` leaves behind the
        view chosen for a part (`view-<slot>`), which the host otherwise carries to every page: a view
        is a page of its own, and Feed, Calls and the rest open as themselves.
      */
      then: revealOr([
        {
          $invoke: 'navigation.navigate',
          args: [{ $: `(${ROW_PAGE}).path` }, { $: `{ query: (${ROW_PAGE}).query ?? {}, keep: false }` }],
        },
        shutOnPhone,
      ]),
    },
  },
  // A record chosen in Knowledge is open in the inspector beside the canvas.
  {
    $if: {
      condition: { $: "startsWith(event.detail.value, 'item|')" },
      then: { $invoke: 'viewState.openTemplatePanel', args: [INSPECTOR_PANEL] },
    },
  },
  {
    $if: {
      condition: { $: "startsWith(event.detail.value, 'view|') || startsWith(event.detail.value, 'placed|')" },
      then: [...chooseView, shutOnPhone],
    },
  },
  // A template or a theme is worn by choosing it, as in the rail's pickers.
  {
    $if: {
      condition: { $: "startsWith(event.detail.value, 'template|')" },
      then: chooseTemplate(ROW_ID),
    },
  },
  {
    $if: {
      condition: { $: "startsWith(event.detail.value, 'theme|')" },
      then: chooseTheme(ROW_ID),
    },
  },
];

/**
 * Where the main view goes once the row it shows is in the dock: the Feed, or the canvas when the
 * docked page is the Feed itself.
 */
const MAIN_AFTER_DOCKING = [
  `event.detail.value == 'channel|' + spaceSettings.currentSpace.root`,
  `? navigation.spacePath + '/canvas' : ${channelPath('spaceSettings.currentSpace.root')}`,
].join(' ');

/**
 * A row pulled out of the tree: a page of it, shown as an outline under the pointer while it is held.
 * Released over a snap point or lane edge it opens there in a panel (`page`) titled by the row's own
 * words; released over nothing it opens nothing. A page already in a panel is moved, never opened
 * twice. If the row is the page the main view shows, the main view then goes elsewhere
 * (`MAIN_AFTER_DOCKING`). The press that began the drag is what allows it.
 */
export const onRowDrag: SchemaProp = {
  $if: {
    condition: { $: `(${ROW_PAGE}) != ''` },
    then: {
      $invoke: 'viewState.dragPanel',
      onSuccess: [
        {
          $if: {
            condition: { $: `result != '' && (${SELECTED_EXPR}) == event.detail.value` },
            then: { $invoke: 'navigation.navigate', args: [{ $: MAIN_AFTER_DOCKING }] },
          },
        },
      ],
      args: [
        'page',
        { $: PAGE_INPUTS },
        {
          $: '{ x: event.detail.clientX, y: event.detail.clientY, pointerId: event.detail.pointerId }',
        },
        // Titled as its row reads: the tree sends the row's label.
        { $: "{ title: event.detail.label ? event.detail.label : 'Page' }" },
      ],
    },
  },
};

/**
 * The space's face, its name and what it is for, the way to its settings, and the way to fold the
 * tree away. d12's header: a rounded-square avatar — the space's, where other avatars are people's
 * circles — with the name beside it and the description under the name.
 */
const header: SchemaNode = {
  type: 'Row',
  // Wraps: in a narrow sidebar the two buttons drop under the name rather than leaving it a letter.
  props: { gap: '300', ay: 'center', wrap: true, px: INSET, pt: '400', pb: '300' },
  children: [
    // Large enough to stand beside the name and two lines of what the space is for.
    ...spaceFace({ size: 'xl', r: '600', lines: 2, minWidth: '5rem' }),
    {
      type: 'we-tooltip',
      props: { content: 'Space settings', placement: 'bottom' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'md',
            square: true,
            label: 'Space settings',
            onClick: {
              $if: {
                condition: { $: 'shell.spaceSettingsOpen' },
                then: { $invoke: 'shell.closeSpaceSettings' },
                else: { $invoke: 'shell.openSpaceSettings' },
              },
            },
          },
          children: [{ type: 'we-icon', props: { name: 'gear-six' } }],
        },
      ],
    },
    {
      type: 'we-tooltip',
      props: { content: 'Hide the sidebar', placement: 'bottom' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'md',
            square: true,
            label: 'Hide the sidebar',
            onClick: { $invoke: 'layout.setLaneCollapsed', args: ['tree', true] },
          },
          children: [{ type: 'we-icon', props: { name: 'sidebar-simple' } }],
        },
      ],
    },
  ],
};

/**
 * Who is in the space, as a stack of faces and a count above the search: present, but one line.
 * Pressing it opens the People page, the full list. A row per person in the tree took a line each.
 */
const peopleStrip: SchemaNode = {
  type: 'Row',
  props: { px: INSET, pb: '300' },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'bare',
        label: 'People',
        onClick: [{ $invoke: 'navigation.navigate', args: [{ $: "navigation.spacePath + '/people'" }] }, shutOnPhone],
      },
      children: [peopleRow({ items: { $: MEMBERS }, noun: 'member', size: 'xs', max: 6 })],
    },
  ],
};

/**
 * d12's "Find or ask": one field for finding something in the space and asking the space's assistant.
 *
 * Typing only holds the draft on `local.findQuery` — nothing searches as it is typed.
 * Enter asks: the question opens a chat scoped to this one dataset, a window over the space
 * (a sheet on a phone) whose tools may not reach any other.
 */
const findOrAsk: SchemaNode = {
  type: 'Column',
  props: { px: INSET, pb: '500' },
  $localState: { findQuery: { type: 'string', initial: '' } },
  children: [
    {
      type: 'we-input',
      props: {
        placeholder: 'Find or ask',
        value: { $: 'local.findQuery' },
        onInput: { $setLocal: 'findQuery', value: { $: 'event.detail' } },
        onKeyDown: {
          $if: {
            // `isComposing` rides the detail now (we-input forwards it): an Enter still in an IME
            // composition is the IME's, not an ask.
            condition: { $: "event.detail.key == 'Enter' && !event.detail.isComposing && trim(local.findQuery)" },
            then: [
              {
                $invoke: 'shell.openChat',
                args: [
                  {
                    $: `{ spaceName: spaceSettings.currentSpace.name, draft: local.findQuery }`,
                  },
                ],
              },
              { $setLocal: 'findQuery', value: '' },
            ],
          },
        },
      },
      children: [
        { type: 'we-icon', slot: 'start', props: { name: 'magnifying-glass', color: 'text-muted', mr: '200' } },
      ],
    },
  ],
};

/**
 * Start a call here. Shown only while no call is running, so this is only ever a new call.
 *
 * `startCall`, not `goToCall`: with nothing running, `goToCall` continues the call the address
 * names, and on this space the address names one long after it ended. Joining a call puts it in
 * `?call=`, nothing takes it out, and the router gives a page back its last query string. So a
 * Calls list where a call was once started kept naming that call, and Start a call there rejoined
 * the first call the space ever had. Picking a past call back up is its page's own button.
 */
const callButton: SchemaNode = {
  type: '$if',
  props: {
    // Only while there is no call here: once there is, its row under Calls, tagged Live, is the way in.
    condition: { $: 'modules.call.canCall && !count(modules.call.liveCalls)' },
    then: {
      type: 'Column',
      props: { p: '300', ax: 'start' },
      children: [
        {
          type: 'we-button',
          // Solid, in the accent: starting a call is the one thing the tree invites.
          props: { variant: 'solid', onClick: { $invoke: 'modules.call.startCall' } },
          children: [{ type: 'we-icon', props: { name: 'phone' } }, 'Start a call'],
        },
      ],
    },
  },
};

/**
 * The new-channel dialog, opened by a boolean local the caller declares — the tree's + and the empty
 * channel's "Make a channel" card each hold their own.
 */
export const newChannelDialog = (openLocal: string): SchemaNode =>
  formModal({
    open: { $: `local.${openLocal}` },
    close: { $setLocal: openLocal, value: false },
    title: 'New channel',
    size: 'sm',
    localState: { channelName: { type: 'string', initial: '' } },
    children: [field({ name: 'channelName', label: 'Name', placeholder: 'What it is about' })],
    disabled: { $: '!trim(local.channelName)' },
    submitLabel: 'Make channel',
    submit: {
      $invoke: 'record.create',
      args: [
        'CollectionBlock',
        { kind: 'channel', title: { $: 'trim(local.channelName)' } },
        { parent: { id: { $: 'spaceSettings.currentSpace.root' }, relation: 'children', entity: 'CollectionBlock' } },
      ],
    },
  });

/** The channels under the space's root, oldest first — General is the root itself. Shared with the Channels page. */
export const SUB_CHANNELS = {
  entity: 'CollectionBlock',
  where: { kind: 'channel' },
  scope: { anchor: 'CollectionBlock', via: 'children', anchorId: { $: 'spaceSettings.currentSpace.root' } },
  order: { createdAt: 'asc' },
  limit: 100,
  when: { $: 'spaceSettings.currentSpace.root' },
};

/**
 * The space's calls, newest first. The tree lists the latest few; the Calls page more.
 *
 * By the fields a call row draws — its id, title and time (see `LIVE` and the rows above). A whole
 * call also carries the id of every line said in it, which is most of what a call weighs.
 */
export const CALLS = {
  entity: 'CollectionBlock',
  where: { kind: 'call' },
  order: { createdAt: 'desc' },
  select: ['title', 'createdAt'],
};

/**
 * The sidebar's latest calls. The Feed's empty-space prompt asks whether there is any call with this
 * same question, so the renderer holds one subscription for both rather than a second for a count.
 *
 * Read once the first screen is up: neither is on the Feed's first page, and the executor answers one
 * read at a time. The prompt waits for the answer (`anyCallStatus`), so it is never shown wrongly
 * meanwhile.
 */
export const LATEST_CALLS = { ...CALLS, limit: 12, when: { $: 'weApp.spaces.firstScreenOpen' } };

/*
  Look: how the space is dressed — the templates and the themes somebody would switch between here.
  What a row is (the one in use, the space's default, what pressing and its actions do) is the template
  kit's `templateChoice` and `themeChoice`, shared with the rail's pickers; this draws it as a tree row.
  Pressing a row wears it (see `onSelect`); its pencil opens the same editor the pickers open.
*/

/** A template or theme as a row of the tree: the one in use is ticked, and its actions are the pickers'. */
const lookRow = (kind: 'template' | 'theme', choice: Choice): SchemaNode =>
  treeRow({
    value: { $: `'${kind}|' + ${kind}.id` },
    label: choice.label,
    icon: choice.icon,
    isDefault: choice.isDefault,
    badge: {
      type: '$if',
      props: { condition: choice.selected, then: { type: 'we-icon', props: { name: 'check', color: 'accent-text' } } },
    },
    actions: choice.actions,
  });

/** A quiet heading over the rows that follow. */
const lookHeading = (value: string, label: string): SchemaNode =>
  treeRow({ value: `lookpart|${value}`, label, heading: true });

const lookRows: SchemaNode[] = [
  lookHeading('templates', 'Templates'),
  {
    type: '$each',
    props: { items: { $: SPACE_TEMPLATE_CHOICES }, as: 'template' },
    children: [lookRow('template', templateChoice())],
  },
  lookHeading('themes', 'Themes'),
  {
    type: '$each',
    props: { items: { $: SPACE_THEME_CHOICES }, as: 'theme' },
    children: [lookRow('theme', themeChoice())],
  },
];

/**
 * One section of the sidebar: a quiet heading, with an action at its end where it has one, over a tree
 * of its rows. Every tree shares one choice (`SELECTED_EXPR`) and one way of pressing and dragging a row.
 */
const section = (title: string, icon: string, label: string, rows: SchemaNode[], action?: SchemaNode): SchemaNode => ({
  type: 'Column',
  children: [
    {
      type: 'Row',
      props: { gap: '100', ay: 'center', px: '200', pb: '100' },
      children: [
        { type: 'we-icon', props: { name: icon, size: 'xs', color: 'text-faint' } },
        { type: 'we-text', props: { variant: 'overline', flex: '1' }, children: [title] },
        ...(action ? [action] : []),
      ],
    },
    {
      type: 'we-tree',
      /*
        The caret at the end: a row is a place, pressed to go there, and the caret beside its count
        is the one thing that folds. Guides drop from each row's glyph, so a lead's width is given.
      */
      props: {
        label,
        selected: { $: SELECTED_EXPR },
        // Others' faces on the rows they are on, and where this person is told to them: every section
        // says the same row, and the module publishes it only when it changes.
        presence: { $: 'modules.live.peopleAt' },
        onSelectedChange: { $invoke: 'modules.live.setWhere', args: [{ $: 'event.detail.value' }] },
        onSelect,
        onRowDrag,
        caret: 'end',
        lead: TREE_LEAD,
      },
      children: rows,
    },
  ],
});

/**
 * The tree section, as the space template's left lane holds it — the lane paints the chrome behind it.
 * `zoom` draws the whole lane at 77%: its text, glyphs, padding and gaps shrink together, so the
 * lane holds more rows and keeps its proportions. It is the one control of the lane's size.
 */
export const treeSection: SchemaNode = {
  type: 'Column',
  props: { width: '100%', height: '100%', zoom: '0.77' },
  $localState: {
    // The one state of the tree's folds: a row is open when its value is here. Nothing is open until
    // the person opens it (the long tree stays short); what they opened is remembered, per account.
    openRows: { type: 'array', initial: [], persist: 'coasys.tree.open' },
  },
  $queries: { calls: LATEST_CALLS, typeStyles: KIND_STYLES_QUERY, ...KNOWLEDGE_QUERIES },
  children: [
    header,
    peopleStrip,
    findOrAsk,
    {
      type: 'Column',
      props: { flex: '1', minHeight: '0', overflowY: 'auto', px: '200', gap: '300' },
      children: [
        section('Knowledge', 'graph', 'Knowledge', [knowledgeRoot, canvasRows], newCanvas),
        section('Space', 'squares-four', 'This space', [feedRow, calls, placedViewList]),
        section('Social DNA', 'dna', 'Social DNA', socialDnaRows, dnaSettings),
        section('Look', 'paint-brush', 'Look', lookRows),
      ],
    },
    callButton,
  ],
};
