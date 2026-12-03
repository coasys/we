/**
 * The canvas view — size by what a card holds, dots, collapse, focus into one subtree — as the props
 * a canvas route spreads onto its `GraphView`. The reading itself is `canvasView` in
 * `@we/graph-expanders`, which the canvas seed applies when it is handed `view`; this is the template
 * half: where the state lives, how a card is drawn from what the seed stamped, and the gestures.
 *
 * ## Where the state lives
 *
 * - `collapsed` and `within` are **view state**, in the address: a link carries what was folded or
 *   unfolded (calls start folded, so a call listed there is open) and which card the reader had zoomed
 *   into, as the tree's mode and spine do.
 * - `sizeByWeight` and `dots` are **preferences**, on the device: how somebody likes a canvas drawn.
 *
 * ## The gestures
 *
 * - The "+N" badge on a card (`collapse`, in the host) folds or unfolds what it holds. Nothing writes a
 *   placement, so unfolding finds every card where it was.
 * - Double-click on a card that holds others focuses it: the rest is dimmed as the lens dims and the
 *   graph brings the card into view. Again on the same card leaves. A card that holds nothing opens
 *   its page, as before.
 */
import type { LocalStateField, SchemaProp } from '@we/schema-shared';

import { focusDimWhere } from './canvas.ts';
import { BY_SIGNAL, TREE_ON } from './canvasTree.ts';

export const CANVAS_VIEW_LOCALS: Record<'collapsed' | 'within' | 'sizeByWeight' | 'dots', LocalStateField> = {
  collapsed: { type: 'array', initial: [], syncParam: 'collapsed' },
  within: { type: 'string', initial: '', syncParam: 'within' },
  sizeByWeight: { type: 'boolean', initial: true, persist: 'canvas.view.sizeByWeight' },
  /*
    Off to begin with. A canvas of fresh notes has no children anywhere, and drawing every one as a dot
    would turn it into a scatter nobody can read. A reader who wants the shape of a big canvas turns it on.
  */
  dots: { type: 'boolean', initial: false, persist: 'canvas.view.dots' },
};

/**
 * What the canvas seed is handed as `view`.
 *
 * `collapseRoots`: a call is one card. What was transcribed and interpreted from it hangs under it by
 * `origin`, and that whole subgraph starts folded under the call's "+N". So `collapsed` in the address
 * names the cards somebody *toggled*: a call there is open, any other card there is shut.
 */
export const CANVAS_VIEW_SEED: SchemaProp = {
  $: '{ collapsed: local.collapsed, collapseRoots: true, focus: local.within, config: { sizeByWeight: local.sizeByWeight, dots: local.dots } }',
};

/**
 * How a card is drawn from what the seed stamped, for a `nodeStyle` list *before* `PLACED_CARD_STYLE`,
 * so a box somebody dragged out keeps its size. A dot carries no content and no badge.
 */
export const CANVAS_VIEW_STYLE = [
  {
    when: { 'data.viewForm': 'card' },
    style: { width: { from: 'data.viewWidth' }, height: { from: 'data.viewHeight' }, badge: 'collapse' },
  },
  {
    when: { 'data.viewForm': 'dot' },
    style: {
      width: { from: 'data.viewWidth' },
      height: { from: 'data.viewHeight' },
      cardShape: 'round',
      contentMinZoom: 1000,
    },
  },
];

/**
 * The "+N" badge again, for a `nodeStyle` list *after* `TREE_CARD_STYLE`. That rule names the card's
 * badge in both modes (the reaction score in the tree, nothing on the canvas), so the `collapse`
 * that `CANVAS_VIEW_STYLE` named is overwritten before it is drawn. In the tree it keeps the tree's
 * rule; on the canvas a card goes back to the `collapse` badge.
 */
export const CANVAS_VIEW_BADGE = {
  when: { 'data.viewForm': 'card' },
  style: { badge: { $: `${TREE_ON} ? (${BY_SIGNAL} ? 'reaction' : '') : 'collapse'` } },
};

/** The focus into a subtree, for a `nodeStyle` list after the lens: everything outside it dimmed. */
export const CANVAS_VIEW_FOCUS: SchemaProp = focusDimWhere(
  "local.within != ''",
  "{ 'data.inFocus': { exists: false } }",
);

/** What the graph centres on: the card focused into, or the address's card. */
export const CANVAS_VIEW_CENTRE: SchemaProp = { $: 'local.within ? local.within : navigation.params.card' };

/** The collapsed list with one card toggled — the badge's press. */
export const TOGGLE_COLLAPSED =
  'event.recordId in local.collapsed ? local.collapsed.filter(c, c != event.recordId) : distinct(local.collapsed, [event.recordId])';

/** The badge's press, for a route's `onNodeAction` list. */
export const CANVAS_VIEW_ACTION: SchemaProp = {
  $if: {
    condition: { $: "event.action == 'collapse' && event.recordId" },
    then: { $setLocal: 'collapsed', value: { $: TOGGLE_COLLAPSED } },
  },
};

/**
 * A double-click on a card: into it when it holds others (out again on the one already in), and
 * `otherwise` — opening its page, as a rule — when it holds nothing.
 */
export function canvasViewDoubleClick(otherwise: SchemaProp): SchemaProp {
  return {
    $if: {
      condition: { $: 'event.data.childCount > 0' },
      then: { $setLocal: 'within', value: { $: "local.within == event.recordId ? '' : event.recordId" } },
      else: otherwise,
    },
  };
}
