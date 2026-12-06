/**
 * A canvas view configuration: how a canvas reads its cards, as switchable features.
 *
 * From the 12-03 UX call — the group-brain canvas has to be usable for us first. Two readings here:
 *
 * - **Size by weight.** A card that holds more is drawn bigger; a card that holds (almost) nothing
 *   shrinks to a dot, so the canvas shows where the substance is before anybody reads a word.
 *   Weight is child count today; signals can join it later through `signalWeight`.
 * - **Collapse.** A collapsed card hides its whole subtree. Hidden cards keep their placements —
 *   nothing here writes a coordinate — so expanding finds every card where it was (spatial coherence).
 *
 * Pure: no store, no renderer. The canvas route hands it the tree and the config and draws what comes
 * back, which keeps it out of the store refactor that is in flight.
 */

export interface CanvasViewConfig {
  /** Size a card by its weight rather than one fixed size. */
  sizeByWeight: boolean;
  /** Draw a card at or below `dotMaxWeight` as a dot. */
  dots: boolean;
  /** Let cards collapse their subtree. Off means the collapsed set is ignored. */
  collapse: boolean;
  /** How much one signal weighs against one child. 0 = children only. */
  signalWeight: number;
  dotMaxWeight: number;
}

export const DEFAULT_CANVAS_VIEW: CanvasViewConfig = {
  sizeByWeight: true,
  dots: true,
  collapse: true,
  signalWeight: 0,
  dotMaxWeight: 0,
};

/** A card as this module needs it. */
export interface ViewCard {
  id: string;
  parent?: string;
  signals?: number;
}

/**
 * `scale` is the factor the card's box was grown by. The renderer draws the card's content — title,
 * body, padding, icons — at that factor too, so a card twice the size reads as a card twice the size
 * rather than as the same small text floating in a big box.
 */
export type CardShape =
  | { form: 'dot'; width: number; height: number; scale: 1 }
  | { form: 'card'; width: number; height: number; scale: number };

const BASE = { width: 180, height: 135 };
const DOT = 24;
/**
 * The sizes a card can take, as factors on `BASE`. Snapped rather than continuous: with every card a
 * slightly different size, and its text with it, a canvas reads as noise. Four steps are few enough that
 * the eye sorts them at a glance ("small, medium, large, huge") and many enough to show where weight is.
 */
export const SIZE_STEPS = [1, 1.25, 1.5, 2] as const;

/** The largest step at or below the continuous scale a weight earns. */
export function sizeStep(weight: number): number {
  const continuous = 1 + Math.log2(1 + Math.max(0, weight)) / 4;
  let step: number = SIZE_STEPS[0];
  for (const s of SIZE_STEPS) if (s <= continuous + 1e-9) step = s;
  return step;
}

/** Direct children per card id. */
export function childCounts(cards: readonly ViewCard[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const card of cards) {
    if (card.parent) counts.set(card.parent, (counts.get(card.parent) ?? 0) + 1);
  }
  return counts;
}

export function weightOf(card: ViewCard, children: number, config: CanvasViewConfig): number {
  return children + config.signalWeight * (card.signals ?? 0);
}

/**
 * The box a card is drawn in. Growth is logarithmic and capped, so one card with a hundred children
 * does not swallow the canvas.
 */
export function cardShape(weight: number, config: CanvasViewConfig): CardShape {
  if (config.dots && weight <= config.dotMaxWeight) return { form: 'dot', width: DOT, height: DOT, scale: 1 };
  if (!config.sizeByWeight) return { form: 'card', ...BASE, scale: 1 };
  const scale = sizeStep(weight);
  return { form: 'card', width: Math.round(BASE.width * scale), height: Math.round(BASE.height * scale), scale };
}

/**
 * Which cards are drawn: every card with no collapsed ancestor. A collapsed card itself stays drawn.
 * Cycles in parent links are tolerated (a card is never its own hider).
 */
export function visibleCards(
  cards: readonly ViewCard[],
  collapsed: ReadonlySet<string>,
  config: CanvasViewConfig,
): Set<string> {
  const ids = new Set(cards.map((c) => c.id));
  if (!config.collapse || collapsed.size === 0) return ids;
  const parentOf = new Map(cards.map((c) => [c.id, c.parent]));
  const visible = new Set<string>();
  for (const id of ids) {
    let hidden = false;
    const seen = new Set([id]);
    for (let p = parentOf.get(id); p && !seen.has(p); p = parentOf.get(p)) {
      seen.add(p);
      if (collapsed.has(p)) {
        hidden = true;
        break;
      }
    }
    if (!hidden) visible.add(id);
  }
  // A parent cycle whose cards are all collapsed would hide itself entirely, with no badge left to
  // reopen it. Keep the smallest id of each such cycle drawn.
  const done = new Set<string>();
  for (const id of [...ids].sort()) {
    if (visible.has(id) || done.has(id)) continue;
    const cycle = [id];
    let p = parentOf.get(id);
    while (p && p !== id && cycle.length <= ids.size) {
      cycle.push(p);
      p = parentOf.get(p);
    }
    if (p !== id) continue; // not on a cycle
    cycle.forEach((c) => done.add(c));
    if (!cycle.some((c) => visible.has(c))) visible.add([...cycle].sort()[0]);
  }
  return visible;
}

/** Toggle one card's collapse, returning a new set. */
export function toggleCollapsed(collapsed: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(collapsed);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** Everything the canvas draws, per visible card: its shape and how many cards it hides. */
export function canvasView(
  cards: readonly ViewCard[],
  collapsed: ReadonlySet<string>,
  config: CanvasViewConfig = DEFAULT_CANVAS_VIEW,
): Map<string, CardShape & { hidden: number }> {
  const counts = childCounts(cards);
  const visible = visibleCards(cards, collapsed, config);
  const hiddenUnder = new Map<string, number>();
  if (config.collapse) {
    const parentOf = new Map(cards.map((c) => [c.id, c.parent]));
    for (const card of cards) {
      if (visible.has(card.id)) continue;
      // Charge a hidden card to its nearest visible ancestor: the collapsed card that hides it.
      let p = card.parent;
      const seen = new Set<string>();
      while (p && !visible.has(p) && !seen.has(p)) {
        seen.add(p);
        p = parentOf.get(p);
      }
      if (p) hiddenUnder.set(p, (hiddenUnder.get(p) ?? 0) + 1);
    }
  }
  const out = new Map<string, CardShape & { hidden: number }>();
  for (const card of cards) {
    if (!visible.has(card.id)) continue;
    const shape = cardShape(weightOf(card, counts.get(card.id) ?? 0, config), config);
    out.set(card.id, { ...shape, hidden: hiddenUnder.get(card.id) ?? 0 });
  }
  return out;
}

/** What `applyView` needs of a graph's node and edge — kept structural so this module stays pure. */
interface ViewNode {
  id: string;
  data?: Record<string, unknown>;
}
interface ViewEdge {
  source: string;
  target: string;
}

/** The record id a graph address ends in — `we-graph://entity/<dataset>/<type>/<id>`. */
function recordIdOf(address: string): string {
  const at = address.lastIndexOf('/');
  return at < 0 ? address : decodeURIComponent(address.slice(at + 1));
}

/**
 * The view applied to a canvas's nodes, as the canvas seed hands them over: each card's parent is its
 * `data.origin` when that is on the canvas too. Cards under a collapsed one are left off, with every
 * line touching them; the rest are stamped with what the style rules draw from. Positions are carried
 * through untouched.
 */
export function applyView<N extends ViewNode, E extends ViewEdge>(
  nodes: readonly N[],
  edges: readonly E[],
  view: { collapsed?: readonly string[]; config?: Partial<CanvasViewConfig>; focus?: string },
): { nodes: N[]; edges: E[] } {
  const config = { ...DEFAULT_CANVAS_VIEW, ...view.config };
  const ids = new Map(nodes.map((n) => [n.id, recordIdOf(n.id)]));
  const present = new Set(ids.values());
  const cards: ViewCard[] = nodes.map((n) => {
    const origin = n.data?.origin;
    const parent = typeof origin === 'string' && present.has(origin) && origin !== ids.get(n.id) ? origin : undefined;
    const count = n.data?.signalsCount;
    const signals = typeof count === 'number' ? count : undefined;
    return { id: ids.get(n.id)!, ...(parent ? { parent } : {}), ...(signals !== undefined ? { signals } : {}) };
  });
  const collapsed = new Set(view.collapsed ?? []);
  const drawn = canvasView(cards, collapsed, config);
  const counts = childCounts(cards);
  const inFocus = new Set<string>();
  if (view.focus && present.has(view.focus)) {
    inFocus.add(view.focus);
    const parentOf = new Map(cards.map((c) => [c.id, c.parent]));
    if (!drawn.has(view.focus)) {
      // Focus on a card a collapse has hidden: the nearest drawn ancestor stands in for it, so the
      // canvas never dims every card it draws.
      const seen = new Set([view.focus]);
      for (let p = parentOf.get(view.focus); p && !seen.has(p); p = parentOf.get(p)) {
        seen.add(p);
        if (drawn.has(p)) {
          inFocus.add(p);
          break;
        }
      }
    }
    for (const card of cards) {
      const seen = new Set<string>([card.id]);
      for (let p = parentOf.get(card.id); p && !seen.has(p); p = parentOf.get(p)) {
        seen.add(p);
        if (p === view.focus) {
          inFocus.add(card.id);
          break;
        }
      }
    }
  }
  const kept = new Set<string>();
  const out: N[] = [];
  for (const node of nodes) {
    const id = ids.get(node.id)!;
    const shape = drawn.get(id);
    if (!shape) continue;
    kept.add(node.id);
    out.push({
      ...node,
      data: {
        ...node.data,
        viewForm: shape.form,
        viewWidth: shape.width,
        viewHeight: shape.height,
        viewScale: shape.scale,
        childCount: counts.get(id) ?? 0,
        hiddenCount: shape.hidden,
        ...(config.collapse && collapsed.has(id) && (counts.get(id) ?? 0) > 0 ? { collapsed: true } : {}),
        ...(inFocus.has(id) ? { inFocus: true } : {}),
      },
    });
  }
  return { nodes: out, edges: edges.filter((e) => kept.has(e.source) && kept.has(e.target)) };
}
