/**
 * The graph specification — what a template writes, and the whole authoring surface.
 *
 * Everything here is JSON. That is the constraint the design is built around: a template is data, an
 * LLM edits data in place, and a value that can only be expressed as a function is a value no
 * community member can ever author. Where something genuinely needs code, it is named here and
 * implemented as a registered plugin — expander, layout, renderer, behaviour, metric — which is the
 * same ladder WE already runs between templates and components, one level down.
 */
import type { GraphFragment } from './graph';
import type { EdgeStyleRules, NodeStyleRules } from './style';

/**
 * Where the graph starts.
 *
 * A static diagram uses `nodes`/`edges` and nothing else — no seeds, no expanders, no exploration
 * vocabulary. An explorer names a source and its options. Both are the same field because a literal
 * fragment *is* a source; separating them would make the simple case learn the hard case's shape.
 */
export type SeedSpec =
  | ({ literal: true } & GraphFragment)
  | {
      /** Registered seed source id — `query`, `dataset`, `models`, … */
      source: string;
      options?: Record<string, unknown>;
    };

/** When to expand automatically, rather than waiting for a click. */
export interface AutoExpandRule {
  /** Match clause against the node — same vocabulary as style rules. */
  when?: Record<string, unknown>;
  /** How many hops to open from matching nodes. */
  depth: number;
  direction?: 'in' | 'out' | 'both';
  /** Cap per node, so an auto-rule cannot open a hub. */
  limit?: number;
}

export interface ExpansionSpec {
  /** Hops opened from every seed node. `0` shows only the seeds. */
  defaultDepth?: number;
  /** Direction used for click-expansion and for rules that do not name one. */
  direction?: 'in' | 'out' | 'both';
  /** Page size for one expansion. */
  limit?: number;
  /** Expander ids to enable. Absent means every registered expander that claims a node. */
  expanders?: string[];
  /** Only follow these edge types. */
  edgeTypes?: string[];
  auto?: AutoExpandRule[];
  /**
   * Hard ceiling on nodes held at once.
   *
   * Not a performance tweak — a correctness one. Without it a single click on a hub can take the tab
   * down, and the user's last action becomes unrecoverable. On reaching it the engine stops expanding
   * and says so rather than silently truncating.
   */
  maxNodes?: number;
  /**
   * The graph is exactly what its seeds reach. A restart whose seeds overlap the graph on screen
   * normally folds the new rows in and keeps every node somebody opened — right for a canvas being
   * worked on, wrong for a map grown from one record, where choosing another record must redraw its
   * rings rather than add them to the old ones. Set, a restart re-reaches from the seeds every time,
   * keeping where the cards that stay were drawn.
   */
  exact?: boolean;
}

export interface LayoutSpec {
  /** Registered layout id — `force`, `radial`, `grid`, `manual`, … */
  type: string;
  /** Layout-specific options, passed through untouched. */
  options?: Record<string, unknown>;
}

/** Registered behaviour id, or an id with options. */
export type BehaviourSpec = string | { type: string; options?: Record<string, unknown> };

export interface GraphSpec {
  seeds?: SeedSpec | SeedSpec[];
  expansion?: ExpansionSpec;
  layout?: LayoutSpec;
  nodeStyle?: NodeStyleRules;
  edgeStyle?: EdgeStyleRules;
  behaviours?: BehaviourSpec[];
  /**
   * Buttons the graph draws in its own corner, by registered id.
   *
   * Omit for the sensible set (`zoom-in`, `zoom-out`, `fit`); pass `[]` for a graph with no chrome at
   * all, which is what an embedded thumbnail wants.
   */
  controls?: string[];
  /**
   * Light up one node's neighbourhood: the node under the pointer (`on: 'hover'`, the default) or the
   * selected one (`'select'`) keeps full strength with everything `depth` hops from it (default 1),
   * the lines between them take the accent, and the rest of the graph steps back.
   *
   * The answer to "what is this connected to" on a map too dense to trace a line through by eye —
   * and data rather than a behaviour plugin because it is a way of drawing, not a gesture: it changes
   * what is painted and nothing about what a press does.
   */
  emphasis?: { on?: 'hover' | 'select'; depth?: number };
  /**
   * Room a fit leaves round the content, in screen pixels. Default 60, which keeps a map's outermost
   * nodes clear of the corner controls; a graph drawn in a card with no chrome wants less.
   *
   * Stated, the fit frames what is drawn — every node's whole box, and the layout's regions — and the
   * margin is exactly the room left round it. Absent, it frames the nodes' centres.
   */
  fitMargin?: number;
  /** Starting camera. Absent fits the seeds to the viewport. */
  viewport?: { x?: number; y?: number; zoom?: number };
  /**
   * Follow the data, re-reading the seeds when records of the types they read change.
   *
   * On by default wherever the host can report changes, because the alternative is a graph that is
   * quietly wrong: a space is shared, so the records behind a map are being written by other people
   * while it is on screen, and one loaded at open and never refreshed states as fact something that
   * stopped being true. Updates merge, so nothing the reader has arranged moves.
   *
   * Set `false` for a graph that must not change under the reader — a diagram in a document, a
   * thumbnail, anything being screenshotted or presented. A graph with no query-backed seeds is
   * unaffected either way, since nothing is watched.
   */
  live?: boolean;
}
