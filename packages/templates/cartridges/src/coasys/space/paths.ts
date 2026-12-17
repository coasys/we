import type { SchemaNode, SchemaProp, ViewDraws } from '@we/schema-shared';
import { CARD_ON_PARAM, openRecord } from '@we/template-kit';

import { VOCABULARY_NAMES } from './vocabulary.ts';

/**
 * Where a Coasys space's things live, named once.
 *
 * A space is one tree and one view: the tree says what is selected, the view draws it. Both read the
 * same few expressions, so they are written here rather than twice.
 */

/** Which part of the page the address is on — '' for a channel's chat. */
export const PAGE_EXPR = "navigation.templateSegments[0] ?? ''";

/**
 * The canvases somebody made (`CollectionBlock` of kind `canvas`), oldest first, by kind rather than by
 * where they are filed, so those made before they were filed in the space are found too. The space's
 * own canvas, a `canvas` landmark of the same kind, is among them.
 */
export const MADE_CANVASES = {
  entity: 'CollectionBlock',
  where: { kind: 'canvas' },
  order: { createdAt: 'asc' },
  subscribe: true,
};

/**
 * The canvas: a page of the space like the Feed, at `/canvas`, which the tree's Canvas row goes to.
 *
 * A route, so a link to somebody's work on the canvas opens on the canvas and a docked page can be
 * the canvas. What the canvas focuses (`dna`, `card`) is set beside it, so that stays on the canvas.
 */
export const IN_CANVAS = `(${PAGE_EXPR}) == 'canvas'`;

/**
 * The Social DNA in focus — `all`, a class (`model|<name>`), one of its records (`model|<name>|<id>`),
 * the policy (`policy`) or one rule of it (`policy|<rule>`) — drawn as the vocabulary map: over the canvas when the address is the canvas, as its own
 * page (`/dna`) elsewhere. A definition is read in the inspector as well, which follows `card`.
 */
export const DNA_PARAM = 'dna';
export const DNA_FOCUS = `navigation.params.${DNA_PARAM}`;

/**
 * The social DNA bundle the graph shows (`?bundle=<id>`; `space` is what no bundle brought). Absent, or
 * `all`, the graph shows every bundle together, with the links between them.
 */
export const BUNDLE_PARAM = 'bundle';
export const BUNDLE_ALL = 'all';
export const BUNDLE_AT = `(navigation.params.${BUNDLE_PARAM} ?? '${BUNDLE_ALL}')`;

/**
 * What an address from before a class was a model meant: its kind, as the class it named. A bookmark
 * keeps working — `signal|like` is `model|SignalType|like` — and `class|X` is `model|X`.
 */
const LEGACY_CLASSES: [string, string][] = [
  ['signal', 'SignalType'],
  ['connection', 'RelationshipType'],
  ['relationship', 'RelationshipType'],
  ['taskstate', 'TaskState'],
  ['involvement', 'InvolvementType'],
  ['topic', 'Topic'],
];
const LEGACY_AT = `{ ${LEGACY_CLASSES.map(([k, v]) => `${k}: '${v}'`).join(', ')} }`;

/**
 * The focus as the rest of Social DNA reads it: `all` where the address names none or one nobody knows,
 * the focus as written where it is `all`, `policy` or `model|…`, and an old kind as the class it was.
 * Written over one binding of the address's parts, since it stands inside every expression that reads
 * the focus.
 */
export const DNA_AT = `(${DNA_FOCUS} ? [split(${DNA_FOCUS}, '|')].map(p, p[0] in ['all', 'policy', 'model'] ? ${DNA_FOCUS} : [p[0] == 'class' ? p[1] : ${LEGACY_AT}[p[0]]].map(c, c ? 'model|' + c + (p[p[0] == 'class' ? 2 : 1] ? '|' + p[p[0] == 'class' ? 2 : 1] : '') : 'all')[0])[0] : 'all')`;

/** The vocabulary map is being shown: over the canvas, or as its own page. */
export const ON_DNA_PAGE = "(navigation.templateSegments[0] ? navigation.templateSegments[0] : '') == 'dna'";
export const DNA_SHOWN = `((${IN_CANVAS}) || ${ON_DNA_PAGE}) && ${DNA_FOCUS}`;

/**
 * Show a focus of Social DNA: on the canvas when the address is the canvas, which stays where it is; on
 * the Social DNA page otherwise, as every other group row opens its page. `focus` is an expression.
 */
export const showDna = (focus: string): SchemaProp => ({
  $if: {
    condition: { $: IN_CANVAS },
    then: { $invoke: 'navigation.setParam', args: [DNA_PARAM, { $: focus }] },
    else: dnaPage(focus),
  },
});

/** The Social DNA page, with `focus` in the address, and the bundle `bundle` (an expression) shown where one is given. */
export const dnaPage = (focus: string, bundle?: string): SchemaProp => ({
  $invoke: 'navigation.navigate',
  args: [
    { $: "navigation.spacePath + '/dna'" },
    { $: `{ query: { ${DNA_PARAM}: ${focus}${bundle ? `, ${BUNDLE_PARAM}: ${bundle}` : ''} } }` },
  ],
});

/** The inspector's panel id, as the space declares it — see `template.ts`. */
export const INSPECTOR_PANEL = 'inspector';

/**
 * `CARD_ON_PARAM` is the canvas the inspected card was opened from, where it was not the space's own,
 * as `<canvas>|<card>`. Every way in through `openRecord` writes it; it names the card too, so that an
 * address changed some other way says nothing about the next card.
 */
export { CARD_ON_PARAM };

/** The canvas the inspected card was opened from, or `otherwise`. Both are expressions. */
export const openedOn = (otherwise: string): string =>
  `split(navigation.params.${CARD_ON_PARAM} ?? '', '|')[1] == navigation.params.card ? split(navigation.params.${CARD_ON_PARAM} ?? '', '|')[0] : (${otherwise})`;

/**
 * Open a record in the inspector beside the view: name it in the address, which is what the inspector
 * reads, and open the inspector's panel, which starts closed. `canvas` is an expression for the canvas
 * the record was pressed on, where that is not the space's own — see `CARD_ON_PARAM`.
 */
export const inspect = (id: string, type: SchemaProp, canvas?: string): SchemaProp[] => [
  ...openRecord(id, type, canvas ? { $: `(${canvas}) + '|' + ${id}` } : ''),
  { $invoke: 'viewState.openTemplatePanel', args: [INSPECTOR_PANEL] },
];

/** Put the inspector away: nothing chosen, and its panel closed. */
export const CLOSE_INSPECTOR: SchemaProp[] = [
  { $invoke: 'navigation.setParam', args: ['card', ''] },
  { $invoke: 'navigation.setParam', args: ['cardType', ''] },
  { $invoke: 'navigation.setParam', args: [CARD_ON_PARAM, ''] },
  { $invoke: 'viewState.closeTemplatePanel', args: [INSPECTOR_PANEL] },
];

/** A definition read in the inspector beside a page lights its class's row. */
const INSPECTED_DNA = `navigation.params.cardType in ${VOCABULARY_NAMES}`;

/** The channel on screen: the one the address names, or the space's own collection, its root channel. */
export const CHANNEL_EXPR = 'navigation.params.channel ? navigation.params.channel : spaceSettings.currentSpace.root';
export const CHANNEL = { $: CHANNEL_EXPR };

/** Whether the channel on screen is the space's root — "General", which every space has. */
export const IN_ROOT_EXPR = `(${CHANNEL_EXPR}) == spaceSettings.currentSpace.root`;

/**
 * Whether `IN_ROOT_EXPR` can be answered yet: the space's record, and so its root, is on screen.
 *
 * A channel's address names it (`?channel=<id>`), General's included, and the root is empty until the
 * record is there. So for that moment General's own address compared unequal to the root, and the view
 * drew General as a sub-channel — mounting the sub-channel chat, sending its reads — then tore it down
 * and drew the Feed when the root arrived. Choose between them only once this is true. A space the host
 * lists has its record at once, from the list's row; a space with no collection never answers this,
 * and has no Feed to choose either.
 */
export const ROOT_KNOWN_EXPR = 'spaceSettings.currentSpace.root';

/**
 * A channel's address, General's included: always `?channel=<id>`.
 *
 * Not the bare space path for General, though that also shows it: navigating to a bare path brings
 * back the query string last used there, so "the space with no channel named" came back as the last
 * channel opened and General could not be reached once another had been.
 */
export const channelPath = (idExpr: string): string => `navigation.spacePath + '?channel=' + (${idExpr})`;

/**
 * A call's address: its record's own page, drawn by the call view.
 *
 * The id goes in twice. `id` names the record the page draws; `call` is the parameter the call and
 * transcribe modules read for "the call on screen" (`navigation.params.call`), so the interpretation
 * panel, its count on the call bar and the transcript all follow the page's call rather than the
 * call this agent has joined.
 */
export const callPath = (idExpr: string): string =>
  `navigation.spacePath + '/record/CollectionBlock?kind=call&id=' + (${idExpr}) + '&call=' + (${idExpr})`;

/**
 * The side panes of a call's page, in the order they are drawn: the transcript on the left of the main view
 * and the interpretation on its right. Each is a toggle (the tree's rows under the call, the bar's buttons);
 * the ones on are in the address as `?panes=`, a comma-separated list (`panes=transcript,interpretation`),
 * and `none` when both are put away. The main view, the call's media or its canvas, is not a pane: it is
 * `?view=` (`CALL_VIEW`).
 */
export const CALL_PANES = ['transcript', 'interpretation'] as const;
export type CallPane = (typeof CALL_PANES)[number];

const PANE_ORDER = `[${CALL_PANES.map((p) => `'${p}'`).join(', ')}]`;

/**
 * The panes that are on, in order, as a list: the ones the address names (`paramExpr`, the text of
 * `?panes=`), else a call's own default — the interpretation, with the transcript too while the call is
 * live (`liveExpr`, truthy while it is).
 */
export const panesOn = (paramExpr: string, liveExpr: string): string =>
  `[${paramExpr}].map(t, t == '' ? ((${liveExpr}) ? ${PANE_ORDER} : ['interpretation']) : ${PANE_ORDER}.filter(p, p in split(t, ',')))[0]`;

/**
 * The text `?panes=` takes after `pane` is pressed, given the list that is on now (`onExpr`): that pane
 * flipped, the rest as they were, in the fixed order; `none` when nothing is left, since an empty address
 * means the default.
 */
export const panesToggled = (onExpr: string, paneExpr: string): string =>
  `[${onExpr}].map(cur, [${PANE_ORDER}.filter(p, p == (${paneExpr}) ? !(p in cur) : (p in cur))].map(next, count(next) > 0 ? join(next, ',') : 'none')[0])[0]`;

/**
 * The call page's main view, which fills the page beside the side panes: the call's media (`media`, the
 * stage: everyone's video and the controls) or its canvas (`canvas`), one at a time. The address's
 * `?view=`. A call this agent is not in has no media, so it is always the canvas; in one it is in, the media
 * until the canvas is asked for.
 */
export const CALL_VIEW = { media: 'media', canvas: 'canvas' } as const;

/** Whether the main view is the canvas: `inCall` (an expression) says this agent is in the call, `viewExpr` is the address's `?view=`. */
export const canvasShown = (inCall: string, viewExpr: string): string =>
  `(!(${inCall}) || (${viewExpr}) == '${CALL_VIEW.canvas}')`;

/** A person's address: their profile, drawn as the view. */
export const personPath = (didExpr: string): string => `navigation.spacePath + '/person?did=' + (${didExpr})`;

/**
 * A channel's chat covering the whole window: on a phone, once the tree lane is folded, the thread
 * is the window — the app's bar included — and its own bar's way back opens the lane again. Only on
 * a phone: on a desktop a folded lane and the view sit side by side, as they always have.
 *
 * The phone is the surface at `base` — under `sm`, the same breakpoint `layoutStore.narrowWindow`
 * answers to. A template answers to its own surface, never to the window: `narrowWindow` is
 * chrome's. It is the host, not this mark, that says when the ask holds — a `"window"` mark is
 * granted only while the window is narrow (`windowCover.ts`), so a wider window keeps its chrome and
 * its bands whatever this answers. Which is exactly what lets the mark read the surface's tier: the
 * frame it could empty only under a narrow window never moves on a wider one, so the mark cannot
 * chase the tier that writes it.
 */
export const CHAT_COVERS = "surface.tier == 'base' && ('tree' in layout.collapsedLanes)";

/**
 * The groups of the tree that are pages as well: pressing the row opens the page, a full view of what
 * the group lists. The key is both the group's row (`group|<key>`) and the page's address segment.
 */
export const GROUP_PAGES = ['channels', 'calls', 'people'] as const;
export type GroupPage = (typeof GROUP_PAGES)[number];

/** A group's page. */
export const groupPath = (page: GroupPage): string => `navigation.spacePath + '/${page}'`;

/** The part of the space the page on screen is, as a view slot — the canvas when the page is none of them. */
export const SLOT_ON_SCREEN = `{ canvas: 'canvas', '': 'channel', channels: 'channels', calls: 'calls', people: 'people', dna: 'dna', workflows: 'flows', plan: 'plan', person: 'person' }[${PAGE_EXPR}] ?? 'canvas'`;

/**
 * The tree row that matches the address, as `we-tree`'s `selected` takes it: `<kind>|<id>`. Each row
 * reports its value in the same form, so choosing one and arriving at it by link light the same row.
 * A group's page lights the group's row — every group with a page, not only Workflows.
 *
 * Under `MAX_EXPRESSION_LENGTH`: a longer one does not parse, and no row is lit. So each long part
 * (`DNA_AT`, the slot on screen) is written once and bound with `.map`.
 */
export const SELECTED_EXPR = [
  // A view shown in the part on screen lights one row: its row in the Space list where the space placed it
  // there (`placed|`), else its row under Views (`view|`) — the two never share a value.
  `[${SLOT_ON_SCREEN}].map(s, navigation.params['view-' + s] ? ((spaceSettings.currentSpace.placedViews ?? []).exists(p, p == s + '|' + navigation.params['view-' + s]) ? 'placed|' : 'view|') + s + '|' + navigation.params['view-' + s]`,
  // Social DNA in focus, on the canvas or its page: a class lights its row, with one of its records
  // chosen as well. The graph of every flow and shape lights the bundle row it shows.
  `: ${DNA_SHOWN} ? [${DNA_AT}].map(a, a == 'all' ? 'bundle|' + ${BUNDLE_AT} : startsWith(a, 'policy|') ? 'dnaprop|' + a : startsWith(a, 'model|') ? 'dna|model|' + split(a, '|')[1] : 'dnakind|' + a)[0]`,
  // On the canvas, the record chosen there lights its Knowledge row, else a made canvas its own row, else the space's.
  `: (${IN_CANVAS}) ? (navigation.params.card ? 'item|' + navigation.params.cardType + '|' + navigation.params.card : navigation.params.canvas && !(navigation.params.canvas in ['space', 'call']) ? 'canvas|' + navigation.params.canvas : 'knowledge|root')`,
  `: navigation.params.card && ${INSPECTED_DNA} ? 'dna|model|' + navigation.params.cardType`,
  // A call's page lights the call's row; its panes' rows are switches, lit apart from it (`pressed`).
  `: (${PAGE_EXPR}) == 'record' ? 'call|' + navigation.params.id`,
  // A flow's page lights the flow's row under Social DNA, with one of its records open too.
  `: (${PAGE_EXPR}) == 'workflows' ? 'workflow|' + navigation.params.flow`,
  `: (${PAGE_EXPR}) in [${GROUP_PAGES.map((p) => `'${p}'`).join(', ')}] ? 'group|' + (${PAGE_EXPR})`,
  `: 'channel|' + (${CHANNEL_EXPR}))[0]`,
].join(' ');

/**
 * The name of the view drawn in `slot`, as an expression, or `''` while the slot shows the template's
 * own page. Most specific first, as the slot chooses: the reader's (`view-<slot>` in the address), then
 * the community's (`chosen`). A bar names what is drawn under it, so it reads this for its title.
 */
export const chosenViewName = (slot: string): string =>
  `[find(spaceSettings.viewSlots, { id: '${slot}' })].map(s, [navigation.params['view-${slot}'] ? navigation.params['view-${slot}'] : s.chosen].map(v, v ? find(s.options, { id: v }).name : '')[0])[0]`;

/** A bar's title: the view drawn in `slot` when it has been given another, else `title` (a quoted expression). */
export const slotTitle = (slot: string, title: string): string =>
  `(${chosenViewName(slot)}) ? (${chosenViewName(slot)}) : ${title}`;

/** A bar's glyph: the icon of the view drawn in `slot` when it has been given another, else `icon` (a quoted expression). */
export const slotIcon = (slot: string, icon: string): string => {
  const chosen = `[find(spaceSettings.viewSlots, { id: '${slot}' })].map(s, [navigation.params['view-${slot}'] ? navigation.params['view-${slot}'] : s.chosen].map(v, v ? find(s.options, { id: v }).icon : '')[0])[0]`;
  return `(${chosen}) ? (${chosen}) : ${icon}`;
};

/** The id part of a tree row's value. */
export const ROW_ID = "split(event.detail.value, '|')[1]";

/**
 * A part of the space another view can take: the page for a channel, a person, the flows, the canvas.
 *
 * What the template draws there is the slot's default; a community can choose another view that draws
 * the same thing (Settings → the space → Views), and a reader another for themselves from the slot's
 * switcher. Only the part under the bar is the slot — the bar, with its trail and its switcher, stays
 * the template's whichever view is drawn. See `viewSlots.ts` in the schema system.
 */
export const viewSlot = (
  id: string,
  label: string,
  accepts: ViewDraws,
  subject: string,
  node: SchemaNode,
  /** `byShape`: a record shows the view of its shape that suits a panel before `node` (the inspector). */
  opts: { byShape?: boolean } = {},
): SchemaNode => ({
  type: '$viewSlot',
  props: { id, label, accepts: { ...accepts }, subject: { $: subject }, default: node, ...opts },
});

/** The space itself, as the subject of a slot that shows something of the whole space. */
export const SPACE_SUBJECT = "{ type: 'space', id: spaceSettings.currentSpace.id }";
