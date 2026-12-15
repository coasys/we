/**
 * The forest — separate tidy trees, side by side, ordered by data.
 *
 * ## Why this is not `tree`
 *
 * `tree` is a **layered** layout: it puts every node on the rank its hop distance names and then sorts
 * each rank to minimise edge crossings. That is the right answer for a schema map or a dependency
 * graph, where nodes are shared between many parents and the tangle of lines is the thing to reduce.
 *
 * It is the wrong answer for a map somebody is *reading an order off*, and the conflict is exact:
 * crossing reduction decides a node's position within its rank, and in a ranked map that position **is
 * the content** — leftmost means strongest. The two cannot both have it. So here the order is
 * authoritative and crossings are a cost, drawn honestly rather than optimised away.
 *
 * Two consequences follow from that, and they are why this is a separate layout rather than a flag:
 *
 * - **Children sit under their own parent.** `tree` centres each *rank* against the widest rank and
 *   only keeps siblings adjacent, which reads as layers rather than as trees. A parent centred over
 *   its own children is the shape people mean by a tree, and getting it needs a subtree to own a
 *   horizontal span — which is a different algorithm, not a different constant.
 * - **A component is a tree of its own.** `tree` puts every root on rank 0 and lets the crossing
 *   heuristic interleave their subtrees, so two trees in one graph come out as one wide tangle.
 *
 * `tree` stays. They answer different questions and both belong in the catalog.
 *
 * ## The spine
 *
 * A canvas's connections are a general graph: a card may be related to several others in several ways,
 * and nothing in the data says which of those relations makes a *parent*. So a forest is always
 * "follow this one relation", and {@link ForestLayoutOptions.spine} is what names it. Every other edge
 * is still drawn — it simply does not decide where a card goes.
 *
 * ## One placement per card, and what that costs
 *
 * A card reachable from two parents is placed under **one** of them: the shallowest, and among equals
 * the one whose id sorts first, so the same data always draws the same way. The second relation is
 * still an edge and is still drawn, so nothing is hidden — what is lost is the *other* possible
 * position.
 *
 * That is a deliberate limit rather than an oversight. Drawing a card under every parent means two
 * nodes standing for one record, and a position in this engine belongs to a node address: two of them
 * would then disagree about which card a placement, a selection, a drag and a fold are about — and the
 * whole point of this mode is that it is the *same data* as the freeform canvas, which has exactly one
 * position per card. Showing the second parent belongs to the renderer, on hover, where it costs
 * nothing and says the true thing.
 */
import type {
  Bounds,
  GraphEdge,
  GraphValue,
  Layout,
  LayoutInput,
  LayoutRegion,
  LayoutResult,
  Placement,
} from '@we/graph-protocol';
import { CONTAINMENT_EDGE_TYPES } from '@we/graph-protocol';

/** Where cards that are on no tree go. */
export type UnattachedPlacement = 'right' | 'bottom' | 'trees';

export interface ForestLayoutOptions {
  /**
   * Which edges make a parent a parent — one field of an edge and the value it must hold.
   *
   * `{ field: 'data.relationshipTypeId', value: '<id>' }` follows one kind of connection a community
   * named; `{ field: 'type', value: 'contains' }` follows containment. Absent means **every** edge,
   * which is right for a canvas whose connections are all one kind and wrong the moment they are not.
   *
   * One object rather than two options because neither half is usable alone: a field with no value
   * selects nothing, and a value with no field has nothing to compare. The conventions call that one
   * field, not two.
   */
  spine?: { field: string; value: GraphValue };
  /**
   * Edge types that make a parent whatever the spine says — containment rather than relation. A field
   * opened out of a card, a bucket's members, a type's records: each is *inside* what opened it, and a
   * tree that left them in the unattached zone because they are not the chosen kind of connection
   * would draw a card's own fields as strangers to it. Defaults to `CONTAINMENT_EDGE_TYPES`; `[]` for
   * a forest that follows the spine and nothing else.
   */
  containment?: string[];
  /**
   * Node data field that decides the order of siblings, left to right.
   *
   * Absent leaves them in the order the graph holds them, which is stable but says nothing. `weight`
   * for "strongest first", `createdAt` for "oldest first", `rank` for an order somebody dragged.
   */
  sortBy?: string;
  /** `desc` puts the largest first. Default `asc`, which is what a date wants. */
  sortDirection?: 'asc' | 'desc';
  /**
   * The second key, used only where the first ties.
   *
   * Not decoration. Two cards with the same number of votes have no order under `sortBy` alone, so
   * whichever the graph happened to hold first wins — and a subscription hands the graph fresh objects
   * every time anything changes, so the pair swap places at random while somebody is reading them.
   * That reads as the map being unstable rather than as a missing tiebreak. Defaults to `createdAt`,
   * and falls through to the node's address, which cannot tie.
   */
  tiebreakBy?: string;
  /**
   * The box every card is given. Uniform, deliberately: a tree's meaning is in its shape, and cards
   * at the sizes somebody chose on a freeform canvas make a rank read as significance it does not
   * carry. What a card is *drawn* as is a style rule's business; this is the room it is allotted.
   */
  card?: { width: number; height: number };
  /**
   * Data fields holding each card's own box, where the *data* says how big it should be — a seed
   * that sizes cards by what they hold names them here, and the allotment follows the drawing.
   *
   * Deliberately distinct from a placement's size fields: a rank's meaning is still significance,
   * so a *chosen* size has no business in it, while a *computed* one is the significance itself.
   * `card` still answers for a node the fields do not cover and still derives the gaps.
   */
  widthField?: string;
  heightField?: string;
  /** Clear space between two cards side by side. Defaults to a share of the card's width. */
  siblingGap?: number;
  /** Clear space between the bottom of one rank and the top of the next. A share of the card's height. */
  levelGap?: number;
  /** Clear space between one tree and the next. Defaults to three sibling gaps. */
  treeGap?: number;
  /**
   * Where cards on no tree go. Default `right`; `bottom` suits a narrow screen. `trees` makes each one
   * a tree of its own, in line with the others — for a forest whose roots are given rather than
   * found, where a root with nothing under it yet is still a root (an empty category on a map of a
   * space's words), and a zone apart would say it is something else.
   */
  unattached?: UnattachedPlacement;
  /** How many cards wide the unconnected zone is. Default 3, so it reads as a column rather than a field. */
  unattachedColumns?: number;
  /**
   * What the unconnected zone is called. The count is appended by the layout, since only it knows one.
   * Empty leaves the zone unlabelled; absent uses "Unconnected".
   */
  unattachedLabel?: string;
}

/**
 * The gaps, as fractions of the card rather than as pixels.
 *
 * A constant gap is wrong at every card size but one: 28px between 120-wide cards is comfortable and
 * between 260-wide cards it reads as a row of cards touching. And the reader chooses the card size —
 * it is the tree's one reading preference — so a fixed number is wrong on purpose a third of the time.
 *
 * Sideways is the tighter of the two because a rank is read *along*, and the cards in it belong
 * together; the vertical gap is where the lines live and has to be legible on its own, which is why it
 * is a larger share of a smaller dimension.
 */
const GAP_OF_CARD = { sibling: 0.34, level: 0.62 };

const DEFAULTS = {
  card: { width: 160, height: 120 },
  unattached: 'right' as UnattachedPlacement,
  unattachedColumns: 3,
  unattachedLabel: 'Unconnected',
  tiebreakBy: 'createdAt',
};

/**
 * One field of an edge, by the same `data.<key>` spelling the style rules use.
 *
 * A local three-liner rather than the core's `readField`, because this package depends on the protocol
 * and nothing else — and the protocol is types only. Kept to the two cases a spine can name so the
 * two implementations cannot drift in any way that matters.
 */
function edgeField(edge: GraphEdge, field: string): GraphValue | undefined {
  if (field.startsWith('data.')) return edge.data?.[field.slice(5)];
  const value = (edge as unknown as Record<string, unknown>)[field];
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : undefined;
}

/**
 * Compare two sort values, with **absent always last**.
 *
 * Whichever direction is asked for: a card nobody has voted on belongs at the end of a list ordered by
 * votes, and a card with no date belongs at the end of one ordered by date. Sending it to the front
 * when the direction flips would make "least first" mean "the ones with no answer first", which is not
 * a reading of the data anybody wants.
 */
function compareValues(a: GraphValue | undefined, b: GraphValue | undefined, descending: boolean): number {
  const aMissing = a === undefined || a === null || a === '';
  const bMissing = b === undefined || b === null || b === '';
  if (aMissing || bMissing) return aMissing && bMissing ? 0 : aMissing ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return descending ? b - a : a - b;
  const order = String(a).localeCompare(String(b));
  return descending ? -order : order;
}

export function forestLayout(rawOptions?: Record<string, unknown>): Layout {
  const options = { ...DEFAULTS, ...(rawOptions as ForestLayoutOptions) };
  const card = options.card ?? DEFAULTS.card;
  // Derived from the card unless asked for, so a reader switching to large cards gets room to match
  // rather than a tree whose cards have grown into each other. See `GAP_OF_CARD`.
  const siblingGap = options.siblingGap ?? Math.round(card.width * GAP_OF_CARD.sibling);
  const levelGap = options.levelGap ?? Math.round(card.height * GAP_OF_CARD.level);
  const treeGap = options.treeGap ?? siblingGap * 3;
  const descending = options.sortDirection === 'desc';

  return {
    id: 'forest',
    description:
      'Separate tidy trees side by side along one named relation, siblings ordered by a data field, with whatever is on no tree in a zone of its own.',
    init(input): LayoutResult {
      const warnings: string[] = [];
      const present = new Set(input.nodes.map((node) => node.id));
      const nodeById = new Map(input.nodes.map((node) => [node.id, node]));

      /*
        The room each card is given — its own where the seed named one (`widthField`/`heightField`),
        `card` where it did not. Read per node rather than shared so the allotment follows what the
        card is drawn as: a tree of weighted cards allots each its step, and a card the fields do
        not cover keeps the uniform box.
      */
      const widthOf = (id: string): number => {
        const value = Number(options.widthField ? nodeById.get(id)?.data?.[options.widthField] : undefined);
        return Number.isFinite(value) && value > 0 ? value : card.width;
      };
      const heightOf = (id: string): number => {
        const value = Number(options.heightField ? nodeById.get(id)?.data?.[options.heightField] : undefined);
        return Number.isFinite(value) && value > 0 ? value : card.height;
      };

      // ─── The spine ─────────────────────────────────────────────────────────

      /*
        A selector with no value names nothing, which is never what anybody means by one.

        `{ field: 'data.relationshipTypeId', value: '' }` is what a template produces the moment its
        spine picker is on "any kind" — and read literally it matches only lines whose kind is the empty
        string, so *every* card came out unconnected. Treated as absent instead, which is the house rule
        for an empty value everywhere else in WE and the only reading of it that is any use.
      */
      const spine = options.spine?.field && options.spine.value !== '' ? options.spine : undefined;
      const containment = new Set(options.containment ?? CONTAINMENT_EDGE_TYPES);
      /** The connections that make a parent a parent. */
      const links: SpineLink[] = [];
      for (const edge of input.edges) {
        // A line to something that is not on the graph cannot make a parent of anything. Filtered
        // here rather than trusted, because a seed drops hidden cards and keeps the edges they were on.
        if (!present.has(edge.source) || !present.has(edge.target) || edge.source === edge.target) continue;
        if (spine && edgeField(edge, spine.field) !== spine.value && !containment.has(edge.type)) continue;
        links.push({ id: edge.id, source: edge.source, target: edge.target });
      }

      /*
        The tree as the data has it, and — while a card is being dragged to a new place — as it would be
        once the drop is written. The first is what `hierarchy` reports, since it is what a drop changes;
        the second is what is drawn, so the preview is the arrangement the drop will produce.
      */
      const data = shapeOf(links);
      const arranging =
        input.arranging &&
        present.has(input.arranging.id) &&
        (input.arranging.parent === null || present.has(input.arranging.parent))
          ? input.arranging
          : undefined;
      const drawn = arranging
        ? shapeOf([
            ...links.filter((link) => link.target !== arranging.id),
            ...(arranging.parent ? [{ id: '', source: arranging.parent, target: arranging.id }] : []),
          ])
        : data;

      if (data.brokeLoop) {
        warnings.push(
          'forest layout: some cards are connected in a loop along the spine, so no card in that group is above the others. The loop was opened at one of them to draw it as a tree.',
        );
      }
      const loneAreTrees = options.unattached === 'trees';
      // Where lone cards are trees, a forest of them is the expected state rather than a mistake.
      if (!links.length && input.nodes.length && !loneAreTrees) {
        warnings.push(
          spine
            ? `forest layout: no connection matched the spine (${spine.field} = ${String(spine.value)}), so every card is in the unconnected zone. Pick a different kind of connection, or draw some.`
            : 'forest layout: there are no connections between these cards, so every one of them is in the unconnected zone.',
        );
      }

      // ─── Sibling order ──────────────────────────────────────────────────────

      const sortKey = (id: string): GraphValue | undefined =>
        options.sortBy ? nodeById.get(id)?.data?.[options.sortBy] : undefined;
      const tiebreakKey = (id: string): GraphValue | undefined =>
        options.tiebreakBy ? nodeById.get(id)?.data?.[options.tiebreakBy] : undefined;

      /*
        Three keys, in order, and the third cannot tie. Without the last one two cards equal on both
        of the first two are ordered by whatever `sort` does with equal elements over an array a
        subscription just rebuilt — so a reordering nobody asked for arrives with every unrelated
        change to the space.
      */
      const inOrder = (ids: string[]): string[] =>
        [...new Set(ids)].sort(
          (a, b) =>
            compareValues(sortKey(a), sortKey(b), descending) ||
            // The tiebreak is always ascending: it is there to be stable, not to be read.
            compareValues(tiebreakKey(a), tiebreakKey(b), false) ||
            a.localeCompare(b),
        );

      /** A card's children, in reading order, and only the ones it is the primary parent of. */
      const childrenIn = (shape: Shape, id: string): string[] =>
        inOrder((shape.childrenOf.get(id) ?? []).filter((child) => shape.primaryParent.get(child) === id));

      /** What is drawn: the data's order, with a card being arranged spliced in where the drag would put it. */
      const orderedChildren = (id: string): string[] => {
        const kids = childrenIn(drawn, id);
        if (!arranging || id !== arranging.parent || arranging.index === undefined) return kids;
        const others = kids.filter((kid) => kid !== arranging.id);
        others.splice(Math.max(0, Math.min(arranging.index, others.length)), 0, arranging.id);
        return others;
      };

      // ─── One tidy tree ──────────────────────────────────────────────────────

      /**
       * How far each subtree reaches past its own centre, bottom-up.
       *
       * Spacing by *span* — card width or children side by side, whichever is wider — lets two
       * subtrees touch: a parent centres over its outer children's centres rather than over the span
       * they were dealt, so a card wider than that span leans out of the side it was measured by.
       * What a sibling or a neighbouring tree has to stay clear of is the reach on each side of the
       * centre, card overhang included — that is the number `reachLeft`/`reachRight` carry.
       *
       * The extreme edges of a subtree are always its first and last child's: each next centre is
       * placed a reach plus a gap past the previous one, so the reaches only ever grow left to right,
       * and the parent's own card is folded in beside them.
       */
      const reachLeft = new Map<string, number>();
      const reachRight = new Map<string, number>();
      /** Each child's centre relative to the first's, for `assign` to hand down under the parent's. */
      const kidCentres = new Map<string, number[]>();
      const measure = (id: string): void => {
        const kids = orderedChildren(id);
        const own = widthOf(id) / 2;
        if (!kids.length) {
          reachLeft.set(id, own);
          reachRight.set(id, own);
          return;
        }
        for (const kid of kids) measure(kid);
        const centres = [0];
        for (let i = 1; i < kids.length; i += 1) {
          centres.push(
            centres[i - 1] + (reachRight.get(kids[i - 1]) ?? 0) + (reachLeft.get(kids[i]) ?? 0) + siblingGap,
          );
        }
        kidCentres.set(id, centres);
        // The parent sits over the midpoint of the outer centres — half the run — so the furthest a
        // child reaches is half the run plus its own reach, and the card's own half beside it.
        const half = centres[centres.length - 1] / 2;
        reachLeft.set(id, Math.max(own, half + (reachLeft.get(kids[0]) ?? 0)));
        reachRight.set(id, Math.max(own, half + (reachRight.get(kids[kids.length - 1]) ?? 0)));
      };

      const centreX = new Map<string, number>();
      /** Top-down: hand each node its centre, each parent centred over its outer children's. */
      const assign = (id: string, centre: number): void => {
        centreX.set(id, centre);
        const kids = orderedChildren(id);
        const centres = kidCentres.get(id);
        if (!kids.length || !centres) return;
        const shift = centre - centres[centres.length - 1] / 2;
        for (let i = 0; i < kids.length; i += 1) assign(kids[i], shift + centres[i]);
      };

      // ─── The forest ─────────────────────────────────────────────────────────

      // Trees read left to right in the same order siblings do, by their own root — so "the strongest
      // proposal" is the top-left card whether it is a sibling or a tree of its own.
      const lone = input.nodes.map((node) => node.id).filter((id) => !drawn.depthOf.has(id));
      const roots = inOrder([
        ...[...drawn.treeOf.entries()].filter(([id, root]) => id === root).map(([id]) => id),
        ...(loneAreTrees ? lone : []),
      ]);
      const positions = new Map<string, Placement>();
      let cursorX = 0;

      for (const root of roots) {
        measure(root);
        // The tree's left edge is its reach — card overhang counted — not the span it was dealt.
        const left = reachLeft.get(root) ?? widthOf(root) / 2;
        assign(root, cursorX + left);
        cursorX += left + (reachRight.get(root) ?? widthOf(root) / 2) + treeGap;
      }
      // One trailing gap was added by the last tree; take it back so the zone beside it is not doubly far.
      const forestRight = roots.length ? cursorX - treeGap : 0;

      /*
        A rank's band is as tall as its tallest card, and each card is centred on the band's midline.
        The midline's pitch is per rank rather than one card-plus-gap for all of them, so a rank of
        dots does not stretch a card's height apart and a rank of big cards is not clipped into the
        next. The first midline sits at 0, as it always has — a one-rank drawing keeps the origin.
      */
      const rankMid = new Map<number, number>();
      const rankHeight = new Map<number, number>();
      {
        let midline = 0;
        let previousHeight: number | undefined;
        for (const depth of [...new Set(drawn.depthOf.values())].sort((a, b) => a - b)) {
          const height = Math.max(...[...drawn.depthOf].filter(([, d]) => d === depth).map(([id]) => heightOf(id)));
          rankHeight.set(depth, height);
          if (previousHeight !== undefined) midline += previousHeight / 2 + levelGap + height / 2;
          rankMid.set(depth, midline);
          previousHeight = height;
        }
      }

      for (const [id, depth] of drawn.depthOf) {
        const x = centreX.get(id);
        if (x === undefined) continue;
        positions.set(id, { x, y: rankMid.get(depth) ?? 0 });
      }
      // A lone card made a tree is a root: on the top rank's midline, where `assign` put it.
      if (loneAreTrees) for (const id of lone) positions.set(id, { x: centreX.get(id) ?? 0, y: rankMid.get(0) ?? 0 });

      // ─── Whatever is on no tree ─────────────────────────────────────────────

      const loose = loneAreTrees ? [] : inOrder(lone);
      const regions: LayoutRegion[] = [];

      if (loose.length) {
        const columns = Math.max(1, Math.floor(options.unattachedColumns ?? DEFAULTS.unattachedColumns));
        const pitchX = card.width + siblingGap;
        const maxDepth = drawn.depthOf.size ? Math.max(...drawn.depthOf.values()) : 0;
        const forestBottom = drawn.depthOf.size
          ? (rankMid.get(maxDepth) ?? 0) + (rankHeight.get(maxDepth) ?? card.height) / 2
          : 0;

        // A clear run between the trees and the zone, so the divider is read as a boundary rather than
        // as one more gap between siblings.
        const gutter = treeGap * 2;
        const wide = options.unattached === 'bottom';
        const perRow = wide ? Math.max(columns, Math.floor(Math.max(forestRight, pitchX) / pitchX)) : columns;

        /*
          The grid's pitch is per column and per row rather than uniform — the tallest and widest card
          in each sets it — so a column of dots packs tight beside one of cards, exactly as the ranks do.
        */
        const colWidths = Array.from({ length: Math.min(perRow, loose.length) }, (_, column) =>
          Math.max(...loose.filter((_, index) => index % perRow === column).map(widthOf)),
        );
        const rowHeights = Array.from({ length: Math.ceil(loose.length / perRow) }, (_, row) =>
          Math.max(...loose.slice(row * perRow, row * perRow + perRow).map(heightOf)),
        );

        /*
          `originY` is where the zone's top *edge* is, and a position is a centre — so the first row's
          midline sits its own half-height below it. Placing the first midline on the edge drew the
          top half of a tall first row over the last rank it was put clear of.
        */
        const originX = wide ? 0 : forestRight + gutter;
        const originY = wide ? forestBottom + gutter + rowHeights[0] / 2 : 0;
        // Edges for the columns, midlines for the rows — a card's position is a centre, so the zone
        // reads the same offsets the ranks do.
        const colLeft: number[] = [];
        const rowMid: number[] = [];
        let across = 0;
        let down = 0;
        for (const width of colWidths) {
          colLeft.push(across);
          across += width + siblingGap;
        }
        rowHeights.forEach((height, index) => {
          if (index) down += rowHeights[index - 1] / 2 + levelGap + height / 2;
          rowMid.push(down);
        });

        loose.forEach((id, index) => {
          const column = index % perRow;
          const row = Math.floor(index / perRow);
          positions.set(id, {
            x: originX + colLeft[column] + colWidths[column] / 2,
            y: originY + rowMid[row],
          });
        });

        const bounds: Bounds = {
          minX: originX - siblingGap / 2,
          minY: originY - rowHeights[0] / 2 - siblingGap / 2,
          maxX: originX + (across - siblingGap) + siblingGap / 2,
          maxY: originY + rowMid[rowMid.length - 1] + rowHeights[rowHeights.length - 1] / 2 + siblingGap / 2,
        };
        const label = options.unattachedLabel ?? DEFAULTS.unattachedLabel;
        regions.push({
          id: 'forest:unattached',
          // The count is here rather than in the caller's label because only the layout knows one, and
          // "Unconnected" over a zone whose size the reader has to estimate says less than it could.
          ...(label ? { label: `${label} · ${loose.length}` } : {}),
          bounds,
        });
      }

      // The tree the data describes, for a gesture that rearranges it — from `data`, never from `drawn`.
      const children = new Map<string, string[]>();
      for (const id of data.depthOf.keys()) {
        const kids = childrenIn(data, id);
        if (kids.length) children.set(id, kids);
      }

      return {
        positions: keepFixed(positions, input),
        ...(regions.length ? { regions } : {}),
        ...(warnings.length ? { warnings } : {}),
        hierarchy: { parents: data.primaryParent, children, parentEdges: data.parentEdge },
      };
    },
  };
}

/** One connection along the spine: which edge, and the parent and child it joins. */
interface SpineLink {
  id: string;
  source: string;
  target: string;
}

/** The tree a set of spine links describes. */
interface Shape {
  childrenOf: Map<string, string[]>;
  depthOf: Map<string, number>;
  /** The one parent each card is placed under. */
  primaryParent: Map<string, string>;
  /** The link that made each card's primary parent its parent. */
  parentEdge: Map<string, string>;
  /** Which root's tree each card belongs to — what groups the forest into components. */
  treeOf: Map<string, string>;
  brokeLoop: boolean;
}

/**
 * Roots, depths and the one parent each card is placed under, from the spine's links.
 *
 * Breadth-first from the roots, so a card reachable at two depths sits at the shallower one and the
 * traversal order cannot decide the drawing. Roots and children are walked in id order for the same
 * reason: the same data has to lay out the same way every time, and a `Map`'s insertion order is
 * whatever the query happened to return.
 */
function shapeOf(links: readonly SpineLink[]): Shape {
  const childrenOf = new Map<string, string[]>();
  const parentsOf = new Map<string, string[]>();
  const linkOf = new Map<string, string>();
  for (const { id, source, target } of links) {
    (childrenOf.get(source) ?? childrenOf.set(source, []).get(source)!).push(target);
    (parentsOf.get(target) ?? parentsOf.set(target, []).get(target)!).push(source);
    const key = `${source}\u0000${target}`;
    if (!linkOf.has(key)) linkOf.set(key, id);
  }

  /** Cards the spine touches at all. Everything else is unattached by definition. */
  const onSpine = new Set<string>([...childrenOf.keys(), ...parentsOf.keys()]);
  const depthOf = new Map<string, number>();
  const primaryParent = new Map<string, string>();
  const parentEdge = new Map<string, string>();
  const treeOf = new Map<string, string>();

  const walk = (roots: string[]) => {
    const queue = [...roots];
    for (const root of roots) {
      depthOf.set(root, 0);
      treeOf.set(root, root);
    }
    for (let head = 0; head < queue.length; head += 1) {
      const id = queue[head];
      const depth = (depthOf.get(id) ?? 0) + 1;
      for (const child of [...(childrenOf.get(id) ?? [])].sort()) {
        if (depthOf.has(child)) continue;
        depthOf.set(child, depth);
        primaryParent.set(child, id);
        const link = linkOf.get(`${id}\u0000${child}`);
        if (link) parentEdge.set(child, link);
        treeOf.set(child, treeOf.get(id)!);
        queue.push(child);
      }
    }
  };

  walk([...onSpine].filter((id) => !parentsOf.has(id)).sort());

  /*
    A loop along the spine has no root, so a component made entirely of one would be walked by nothing
    and every card in it would land in the unconnected zone — which is a lie: they are connected, just
    circularly. Opening the loop at its lowest id is arbitrary and deterministic, which is the best
    available answer, and it is reported rather than done quietly.
  */
  let brokeLoop = false;
  for (const id of [...onSpine].sort()) {
    if (depthOf.has(id)) continue;
    brokeLoop = true;
    walk([id]);
  }
  return { childrenOf, depthOf, primaryParent, parentEdge, treeOf, brokeLoop };
}

/**
 * A user-pinned node stays where it was put, whatever the layout would prefer.
 *
 * The same rule `deterministic.ts` applies, and duplicated rather than shared for now because it is
 * three lines and exporting it would put a helper in this package's public surface. If a third layout
 * needs it, it moves.
 */
function keepFixed(positions: Map<string, Placement>, input: LayoutInput): Map<string, Placement> {
  if (!input.previous) return positions;
  for (const [id, previous] of input.previous) {
    if (previous.fixed && positions.has(id)) positions.set(id, previous);
  }
  return positions;
}
