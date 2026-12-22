/**
 * The engine — seeds, expansion, layout and the scene, driven from one place.
 *
 * Framework-neutral by construction: it holds state, mutates it, and tells subscribers something
 * changed. A Solid adapter turns that into signals; a React one would turn it into a store. Nothing
 * here imports a framework or a backend, so the whole engine is testable with a fake expander and no
 * DOM — which is how the collapse and budget logic gets tested at all, since both are invisible until
 * they go wrong.
 */
import type {
  ArrangeState,
  BehaviourContext,
  Bounds,
  CardShape,
  EdgeAnchors,
  EdgeGeometry,
  EdgeSide,
  EdgeStyle,
  ExpandDirection,
  ExpanderContext,
  GraphEdge,
  GraphEvent,
  GraphFragment,
  GraphNode,
  GraphSpec,
  GraphValue,
  Layout,
  LayoutFrame,
  LayoutHierarchy,
  LayoutRegion,
  LayoutResult,
  LayoutRoute,
  NodeVisual,
  Placement,
  Point,
  StyleRules,
  WatchQuery,
} from '@we/graph-protocol';
import { addressKind, metricKey } from '@we/graph-protocol';

import { connectionTarget } from './connect';
import { type CollapseResult, ExpansionState, SEED_OPENER } from './expansion';
import { downstreamOf, FOLD_BUNDLE, foldableIn, foldGraph, type FoldResult, wouldFold } from './fold';
import type { EdgeClearance, EdgeWaypoint } from './geometry';
import {
  anchorsOf,
  blendRoutes,
  bowOffsets,
  distanceToEdge,
  edgeBounds,
  endOf,
  groupByEndpoints,
  normaliseCurve,
  routeEdge,
  waypointFromWorld,
  waypointsOf,
  waypointToWorld,
} from './geometry';
import { PluginRegistry } from './registry';
import { SpatialIndex } from './spatial';
import { GraphStore } from './store';
import { flattenRules, nodeVisual, resolveStyle } from './style';
import { planRoute, type RoutePlan, Travel } from './travel';
import { boundsOf, Viewport } from './viewport';

/** Screen space kept clear around a layout's own frame, and around a selected node brought back into view. */
const FRAME_MARGIN = 16;

/** A point moved across by `by`, which is how a layout shifts a line's end along a card's face. */
const across = (point: Point, by = 0, side?: string): Point =>
  side === 'e' || side === 'w' ? { x: point.x, y: point.y + by } : { x: point.x + by, y: point.y };

/**
 * The id the connect gesture's preview is routed under.
 *
 * A route needs one and this one is never stored, so it names nothing: it exists so the geometry can
 * be handed to the same `pathFrom` a real edge's is, and so a style rule matching on `id` cannot
 * accidentally claim a line that stands for nothing yet.
 */
const PENDING_EDGE_ID = '__pending__';

/**
 * How long a fold takes, and the tick it advances on.
 *
 * Short enough to read as one movement rather than as a wait — a fold is punctuation between two
 * things somebody is doing, not an event — and long enough for the eye to follow where the cards
 * went, which is the whole reason they travel instead of blinking out. The tick matches the layout's.
 */
const FOLD_MS = 200;

/**
 * How long a node takes to open or close — its contents growing out of it or shrinking back in. Between
 * a fold's snap and a layout switch's long travel: the same in both directions, so opening and closing
 * read as one movement and its reverse.
 */
const PASS_MS = 650;

/**
 * The frame both of the engine's own animations advance on.
 *
 * One constant because it is one fact — how often a position that is being interpolated is rewritten
 * — and because a fold and a layout travel can be in flight at the same time. Two timers at two
 * rates rewriting one positions map is a card that judders, and the cause is invisible: each
 * mechanism looks correct on its own.
 *
 * Driven by a timer rather than by the layout's tick, because the layouts that most want to animate
 * are the ones that do not tick at all: `manual` and `forest` compute once and report nothing
 * running, so there would be no frames to ride on.
 */
const ANIM_TICK = 16;

/**
 * How long the tree takes to make room while a card is dragged through it, and to take the card in when it is
 * let go. Short, because it answers the pointer: a reshuffle that lagged the hand would read as the tree
 * arguing with it. Never longer than the switch between arrangements, so reduced motion makes it instant too.
 */
const ARRANGE_TRAVEL_MS = 180;

/**
 * How long a dropped card is held where the drop put it, waiting for the write to come back. The data
 * agreeing ends the hold at once; this is only for a write that failed or was refused, after which the tree
 * travels back to what the data says.
 */
const ARRANGE_SETTLE_MS = 5000;

/** The id the line to a held card's ghost is routed under — see {@link PENDING_EDGE_ID}. */
const ARRANGE_EDGE_ID = '__arranging__';

/** Whether two answers to "where would this drop put the card" are the same answer. */
/**
 * How a relayout moves the camera: not at all, framing the graph (`true`), or keeping it in view
 * without zooming in (`'contain'`) — see `Viewport.contain`.
 */
export type Fit = boolean | 'contain';

/**
 * Connections a host has written and not yet seen come back, drawn as if they had.
 *
 * `added` are lines with no record yet, each with a node id at both ends; `patches` move an end or
 * change a field of a line that exists, by edge id — `source`/`target` re-attach it, as a gesture's
 * draft does; `removed` are edge ids to stop drawing. Presentation only: the layout never sees them,
 * and nothing about the stored graph changes.
 */
export interface PendingEdges {
  added: readonly GraphEdge[];
  patches: ReadonlyMap<string, Record<string, GraphValue>>;
  removed: ReadonlySet<string>;
}

export const NO_PENDING_EDGES: PendingEdges = { added: [], patches: new Map(), removed: new Set() };

/** How a line with no record behind it yet is marked, so rules and pickers can tell. */
export const PENDING_EDGE_TYPE = 'pending-edge';
/** And how its id begins, so it cannot collide with a node address. */
export const PENDING_EDGE_PREFIX = 'pending-edge:';

function sameArrangeTo(a: ArrangeState['to'], b: ArrangeState['to']): boolean {
  if (!a || !b) return a === b;
  return a.parent === b.parent && a.index === b.index;
}

/** Nothing folded: the shape {@link GraphEngine.setFolded} starts from and returns to. */
const NO_FOLD: FoldResult = { hidden: new Set(), counts: new Map(), owners: new Map(), bundles: [] };

export interface EngineOptions {
  spec: GraphSpec;
  registry: PluginRegistry;
  /** What expanders reach the data layer through. */
  context: ExpanderContext;
  /** Where graph events go — a template's `onNodeClick` and friends. */
  onEvent?: (event: GraphEvent) => void;
}

/** What changed, so a renderer can decide how much to redo. */
export type ChangeReason =
  | 'graph'
  | 'positions'
  | 'viewport'
  | 'selection'
  | 'status'
  /**
   * The line being drawn during a connect gesture moved.
   *
   * Its own reason rather than `positions`, which is the channel it looks most like. `positions`
   * legitimately re-runs the node and edge projections — the nodes have moved — and this changes
   * one straight segment while every node stays exactly where it was. Sharing the channel would
   * make dragging a connection across a settled graph re-derive the whole scene on every pointer
   * move, which is the most expensive way to draw a line anybody has thought of.
   */
  | 'connection'
  /**
   * The rectangle a marquee is sweeping out moved.
   *
   * Its own reason for exactly the argument above, and a sharper case of it: a selection sweep runs
   * across a whole canvas, fires on every pointer move, and changes one rectangle while nothing else
   * on the graph moves at all. It is kept apart from `connection` as well as from `positions` so a
   * renderer can hold the marquee in a signal of its own and leave the connect preview alone.
   */
  | 'marquee';

export interface EngineStatus {
  loading: boolean;
  /**
   * The *whole* graph is being replaced — a {@link GraphEngine.start}, not an expansion or a refresh.
   *
   * A separate flag rather than a shade of `loading` because the two want opposite treatment. An
   * expansion loads beside a graph that stays on screen and stays usable, so it belongs in a corner;
   * a reload means everything currently drawn is about to be thrown away, and a renderer that cannot
   * tell them apart has to pick one and be wrong about the other. It matters most where it is least
   * visible: `start` clears the store and only notifies at the end, so the *previous* graph stays
   * painted for the whole load — announcing that in a footnote is how a stale canvas reads as a live one.
   */
  reloading: boolean;
  /** Set when expansion stopped because the node budget was reached. */
  budgetReached: boolean;
  /** Non-fatal problems worth surfacing — an expander that could not answer, a dropped ref. */
  warnings: string[];
}

/**
 * How much of the graph a load covers.
 *
 * `reload` is the whole graph; `partial` is anything that lands beside what is already there — a
 * seed refresh, an expansion. Only the caller can tell them apart: `loadSeeds` runs under both.
 */
type LoadScope = 'reload' | 'partial';

/** Metrics deliberately do not participate in hit-testing — see `hitRadius`. */
const NO_METRICS = new Map<string, ReadonlyMap<string, number>>();

/**
 * Metric ids a rule set actually references.
 *
 * Computed metrics are cheap but not free, and a graph whose rules mention none should pay nothing —
 * so the engine runs exactly the metrics the style asks for and no others.
 */
function referencedMetrics(
  rules: StyleRules<Record<string, unknown>> | undefined,
): { metric: string; options?: Record<string, unknown> }[] {
  const found: { metric: string; options?: Record<string, unknown> }[] = [];
  // Through the nesting, so a metric named by a rule a `$map` produced is still computed. Missing it
  // would leave that rule resolving to its fallback — a graph that draws, plainly, for no visible reason.
  for (const rule of flattenRules(rules)) {
    for (const value of Object.values(rule.style ?? {})) {
      if (value && typeof value === 'object' && 'metric' in value) {
        const ref = value as { metric: unknown; options?: unknown };
        const options =
          ref.options && typeof ref.options === 'object' ? (ref.options as Record<string, unknown>) : undefined;
        found.push({ metric: String(ref.metric), ...(options ? { options } : {}) });
      }
    }
  }
  return found;
}

const DEFAULT_MAX_NODES = 2000;

/**
 * The most nodes any spec may ask for, whatever it says.
 *
 * `maxNodes` is set by the *template*, which is data a stranger can write, and it is the only thing
 * standing between an expansion and unbounded work: each node is a query, a layout body and a
 * rendered mark. A template asking for a million is not a template with an ambitious map, it is a
 * template that hangs the tab of everybody who opens the space it is installed in.
 *
 * Well above anything legible — a force graph is already unreadable at a few thousand marks — so the
 * clamp is a backstop rather than a design constraint. It costs a template nothing it could have
 * used, which is what makes it the right shape for a host limit.
 */
const HOST_MAX_NODES = 20000;
const DEFAULT_EXPAND_LIMIT = 50;

/**
 * How long a change waits for company before the graph re-reads.
 *
 * One user action is many writes — composing a post creates a collection and every block in it — and
 * each arrives as its own notification. Long enough to collapse that into one pass, short enough
 * that a record someone just created appears while they are still looking at where it should be.
 */
const WATCH_DEBOUNCE_MS = 250;

/**
 * What the seeds read, and so what is worth watching — the read itself, not merely its type.
 *
 * A host subscribes to what it is given, and a backend that reports "this query's answer changed"
 * can only report about a query somebody asked. See `ExpanderContext.watch` for what the coarse
 * form cost: a canvas whose records arrived behind an existing one was never told.
 */
type WatchTarget = WatchQuery;

/**
 * Identity of a watch. Only ever compared, never parsed back — the target is carried alongside it.
 *
 * Two spellings of one filter (the same keys in a different order) key as two watches. Harmless:
 * duplicates cost a subscription and answer identically, where a key that tried to canonicalise
 * would have to know what every field of a read means.
 */
function watchKey(target: WatchTarget): string {
  return JSON.stringify([
    target.entity,
    target.dataset ?? '',
    target.scope ?? null,
    target.where ?? null,
    target.order ?? null,
    target.limit ?? null,
    target.offset ?? null,
    target.include ?? null,
  ]);
}

export class GraphEngine {
  readonly store = new GraphStore();
  readonly expansion = new ExpansionState();
  readonly viewport = new Viewport();
  readonly index = new SpatialIndex();

  private readonly registry: PluginRegistry;
  private readonly context: ExpanderContext;
  private readonly onEvent?: (event: GraphEvent) => void;
  private spec: GraphSpec;

  private positions = new Map<string, Placement>();
  private selected = new Set<string>();
  private layout?: Layout;
  /** Type *and* options of the live layout, so a re-tuned layout is rebuilt rather than reused. */
  private layoutKey?: string;
  private layoutTimer?: ReturnType<typeof setTimeout>;
  private listeners = new Set<(reason: ChangeReason) => void>();
  private status: EngineStatus = { loading: false, reloading: false, budgetReached: false, warnings: [] };
  private inFlight = 0;
  /** Of those, how many cover the whole graph. See {@link EngineStatus.reloading}. */
  private reloadsInFlight = 0;
  /** Aborts the reads of a load that has been replaced — see `loadSeeds`. */
  private loadAbort?: AbortController;
  /** Which load is current. Anything finishing on an older one drops what it found. */
  private loadGeneration = 0;
  private disposed = false;
  /** What the layout last complained about, so a new arrangement can retire it. */
  private layoutWarnings: string[] = [];
  /** A refresh is running. See {@link refresh} for why a second one queues rather than joining in. */
  private refreshing = false;
  private refreshPending = false;
  /** A refresh queued behind the running one asked for its reads to be fetched — see {@link refresh}. */
  private refreshFetches = false;
  /** Live watches held on the types the seeds read, keyed by entity and dataset. */
  private readonly watchers = new Map<string, () => void>();
  /**
   * The latest answer to each watched read: what it fetched, or what its watch last delivered.
   *
   * What a refresh set off by a watch answers its reads from — see {@link loadSeeds}. Held only for
   * reads with a live watch, since a watch is what keeps the answer current, and dropped with it.
   */
  private readonly watchedRows = new Map<string, readonly Record<string, unknown>[]>();
  /**
   * How many answers each watch has delivered. A fetch notes it before asking and keeps what it got
   * only if no newer answer arrived meanwhile — or a slow read finishing after a watch delivered
   * would put the older answer back, and the next refresh would draw it.
   */
  private readonly watchDeliveries = new Map<string, number>();
  private watchTimer?: ReturnType<typeof setTimeout>;
  /** What the last seed load read, so watches can be re-synced without re-running the queries. */
  private lastSeedReads: ReadonlyMap<string, WatchTarget> = new Map();
  /**
   * What each seed last fetched, before `derive` — by its place in the spec, so a derive-only change can
   * be applied again with no read. See {@link rederive}.
   */
  private fetchedSeeds: ({ source: string; fragment: GraphFragment } | null)[] = [];
  /** The last summary each seed's `derive` reported, as JSON — so an unchanged one is not re-announced. */
  private seedSummaries = new Map<string, string>();
  /** A fit was asked for before there was a surface to fit into. Applied on the next real resize. */
  private pendingFit = false;
  /** Whether the user may move nodes. See `isLocked`. */
  private locked = false;
  /**
   * Nodes the user has asked to hold, owned here rather than read back off the layout.
   *
   * A layout is told about a pin and reports positions, and the two are not the same thing: every
   * `tick` replaces the position map wholesale, so a layout that does not think to re-report `fixed`
   * silently drops it. The force layout survives by re-deriving it, which is luck rather than
   * contract — and a request the *user* made should not be something a plugin can forget.
   */
  private pinnedIds = new Set<string>();
  /** The expansion spec the graph on screen was reached with — see `start`. */
  private loadedReach: string | undefined;
  /**
   * Keep framing until a running layout stops moving.
   *
   * A fit applied once at `init` frames the positions a force simulation *starts* from, and it then
   * spends a second or two spreading out from under the camera — which reads as the graph wandering
   * off into a corner. Following it until it settles costs nothing for a layout that computes in one
   * pass, since those never report themselves as running.
   */
  private fitUntilSettled: Fit = false;
  /** What is keeping the cards still, by reason — see {@link keepStill}. */
  private readonly stillBy = new Set<string>();
  /** A re-arrangement a refresh wanted while the cards were being kept still. */
  private relayoutHeld = false;
  /** Computed metric values, by metric id then node id. Recomputed when the graph changes. */
  private metrics: Map<string, ReadonlyMap<string, number>> = new Map();
  /** Where every edge runs, recomputed with positions. Read by the renderer and by edge picking. */
  private edgeGeometry = new Map<string, EdgeGeometry>();
  /** Bounds per edge, so picking rejects most edges without measuring them. */
  private edgeBoxes = new Map<string, { minX: number; minY: number; maxX: number; maxY: number }>();
  /** The connect gesture in progress — see {@link getPendingConnection}. */
  private pendingConnection: { from: string; to: Point } | null = null;
  /** The marquee being swept out, in world units — see {@link getPendingMarquee}. */
  private pendingMarquee: Bounds | null = null;
  /** Cards the reader has folded, by node id — see {@link setFolded}. */
  private foldedIds = new Set<string>();
  /** What that fold works out to: what is hidden, how much under each, and the lines standing in. */
  private fold: FoldResult = NO_FOLD;
  /**
   * Which cards are worth offering a fold on, worked out on demand and kept until the graph moves.
   *
   * Lazily, because the answer is exact — folding a card whose only child a second parent is holding
   * would take nothing away, and a control that promises to fold and then does nothing is worse than
   * no control — and exact means a recomputation per candidate. Nobody pays for it unless something
   * is selected, since the fold control is drawn on the selection.
   */
  private foldableIds?: Set<string>;
  /**
   * How far each hidden card sat from the fold holding it, captured as it went away.
   *
   * Kept because a fold is a thing you tidy *with*: fold a cluster, carry it into a corner, unfold it
   * there. An offset rather than a position, so it stays true however the fold moves and whoever
   * moves it — a delta would need the drag's start, and a remembered coordinate would have to be
   * re-remembered on every frame of one. Captured once and only once: the layout goes on reporting
   * the card's stored place, which does not move when the fold does, so recomputing this would
   * shrink the offset by exactly the distance the fold had travelled. See {@link foldedUnder}.
   */
  private foldedOffset = new Map<string, Point>();
  /** Cards travelling between the two states, and how far along each is. See {@link stepFold}. */
  private foldAnim = new Map<string, { from: Point; to: Point; started: number; at: number; out: boolean }>();
  private foldTimer?: ReturnType<typeof setTimeout>;
  private foldDuration = FOLD_MS;
  /** How the graph moves from one arrangement to the next — see `Travel`. */
  private readonly travel = new Travel();
  private travelTimer?: ReturnType<typeof setTimeout>;
  /**
   * A card held by a rearranging gesture — see `ArrangeState`.
   *
   * While `at` is set the card is drawn under the pointer and the layout places it at `to`; `slot` is where
   * that put it, which is the ghost, and `ghostFrom` is where the ghost was drawn when the slot last moved, so
   * it travels with the cards making room rather than jumping ahead of them. Once let go, `at` is null and the
   * layout goes on placing it at `to` until the data agrees — see {@link arrangementSettled}.
   */
  private arrangement: {
    id: string;
    at: Point | null;
    to: ArrangeState['to'];
    refused?: string;
    slot?: Point;
    ghostFrom?: Point;
  } | null = null;
  private arrangeTimer?: ReturnType<typeof setTimeout>;
  /** The tree the layout last read out of the graph — see `LayoutHierarchy`. */
  private hierarchy: LayoutHierarchy | null = null;
  /** Areas the current layout asked to have drawn behind the nodes — see {@link getLayoutRegions}. */
  private layoutRegions: LayoutRegion[] = [];
  /** How the current layout wants particular lines drawn, and the graph framed — see `LayoutResult`. */
  private layoutRoutes = new Map<string, LayoutRoute>();
  private layoutFrame?: LayoutFrame;
  /**
   * How long a rearrangement the **engine itself** decides on should take.
   *
   * Every travel so far has been asked for by a caller, which is right: the renderer is the only thing
   * that can ask the browser about reduced motion, and the engine has no business knowing there is one.
   * But some rearrangements are the engine's own — a card released back to a layout that computes once
   * has to be drawn into place, and nobody is there to name a duration for it.
   *
   * So the renderer states it once and the engine spends it. Zero until told, which keeps a graph with
   * no renderer at all behaving exactly as it did: instant.
   */
  private selfTravel = 0;

  constructor(options: EngineOptions) {
    this.spec = options.spec;
    this.registry = options.registry;
    this.onEvent = options.onEvent;
    // Warnings arrive from expanders, which must degrade rather than throw: a source that cannot
    // answer should leave the rest of the graph standing and say why.
    this.context = { ...options.context, warn: (message) => this.warn(message) };
  }

  // ─── Subscription ────────────────────────────────────────────────────────────

  subscribe(listener: (reason: ChangeReason) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(reason: ChangeReason): void {
    if (this.disposed) return;
    for (const listener of this.listeners) listener(reason);
  }

  // ─── State readers ───────────────────────────────────────────────────────────

  getPositions(): ReadonlyMap<string, Placement> {
    return this.positions;
  }

  /**
   * Where a node will come to rest: where it is going while the layout is moving it, else where it
   * is. For a camera that should arrive where a card will be rather than chase it there — chasing a
   * card the travel is still moving, on another clock, reads as a shudder.
   */
  restingPosition(id: string): Point | undefined {
    const going = this.travel.destination(id);
    if (going) return { x: going.x, y: going.y };
    const at = this.positions.get(id);
    return at ? { x: at.x, y: at.y } : undefined;
  }

  getSelection(): string[] {
    return [...this.selected];
  }

  /**
   * The one edge whose route is open for editing, or null.
   *
   * Its own slot rather than a member of the node selection, and singular rather than a set. An edge
   * is selected here for one reason — to reveal the handles that reshape it — and "reshape these
   * four at once" is not a gesture anybody has asked for, where multi-select on nodes carries
   * dragging, pinning and deleting. A set would be a vocabulary with one word in it.
   */
  private selectedEdge: string | null = null;

  getSelectedEdge(): string | null {
    return this.selectedEdge;
  }

  /**
   * Open an edge's route for editing, or close whichever was open.
   *
   * Clears the node selection, and `select` clears this — the two are alternatives rather than
   * layers. A canvas showing a selected card's connect dots *and* a selected line's waypoints at once
   * is two sets of handles a few pixels apart, and a press that could plausibly mean either.
   */
  selectEdge(id: string | null): void {
    if (this.selectedEdge === id) return;
    this.selectedEdge = id;
    /*
      Announced only when the node selection actually emptied.

      `selectionChange` means "these nodes are selected now", and firing it because an *edge* was
      clicked says something untrue about nodes — a host reading an empty list as "nothing is
      selected, clear the panel" is right to, and would be acting on a change that did not happen.
      The workshop canvas does exactly that, which is how this was found.

      When a card really was selected, clearing it *is* a change and saying so is the point.
    */
    const emptied = Boolean(id) && this.selected.size > 0;
    if (emptied) {
      this.selected.clear();
      this.emit({ type: 'selectionChange', ids: [] });
    }
    this.notify('selection');
  }

  getStatus(): Readonly<EngineStatus> {
    return this.status;
  }

  getSpec(): Readonly<GraphSpec> {
    return this.spec;
  }

  /**
   * Where each edge runs, in world units.
   *
   * The renderer draws from this rather than deriving its own, for the same reason node geometry has
   * one source: two derivations of the same thing drift, and here the second consumer is hit-testing,
   * where drift means clicking an edge that is not the one under the cursor.
   */
  getEdgeGeometry(): ReadonlyMap<string, EdgeGeometry> {
    // Reading it is drawing it, and a line's next travel starts from what was drawn.
    this.travel.drewRoutes();
    return this.edgeGeometry;
  }

  /** Computed metric values, for a renderer resolving `MetricRef` styles. */
  getMetrics(): ReadonlyMap<string, ReadonlyMap<string, number>> {
    return this.metrics;
  }

  /**
   * Recompute whatever the current style rules reference.
   *
   * Structure-dependent by definition — degree changes when an edge arrives, communities change when
   * a cluster grows — so this runs on graph change rather than on a timer, and never per frame.
   */
  private recomputeMetrics(): void {
    const wanted = [
      ...referencedMetrics(this.spec.nodeStyle as StyleRules<Record<string, unknown>> | undefined),
      ...referencedMetrics(this.spec.edgeStyle as StyleRules<Record<string, unknown>> | undefined),
    ];
    if (!wanted.length) {
      if (this.metrics.size) this.metrics = new Map();
      return;
    }

    const snapshot = {
      /*
        Overlaid, for the reason the layout's input is: a metric reading a node's own data must see the
        value that is on screen. Without it a card whose weight has just been written optimistically is
        coloured from the number it had before the round trip, so the fill and the order disagree for
        the second it takes to land.
      */
      nodes: [...this.store.nodes()],
      edges: [...this.store.edges()].map((edge) => ({ source: edge.source, target: edge.target })),
    };

    // Filed by id and options together — see `metricKey` — and computed with the options it was asked with.
    const next = new Map<string, ReadonlyMap<string, number>>();
    for (const ref of wanted) {
      const key = metricKey(ref);
      if (next.has(key)) continue;
      const metric = this.registry.metric(ref.metric);
      if (!metric) {
        this.warn(`no metric registered as "${ref.metric}"`);
        continue;
      }
      try {
        next.set(key, metric.compute(snapshot, ref.options));
      } catch (error) {
        // A metric that throws must not take the graph down with it — the map still draws, just
        // without that dimension.
        this.warn(`metric "${ref.metric}" failed: ${describe(error)}`);
      }
    }
    this.metrics = next;
  }

  // ─── Lifecycle ───────────────────────────────────────────────────────────────

  /**
   * Replace the spec.
   *
   * Does not restart on its own — the caller decides whether the change warrants re-running the
   * queries. Changing a colour rule must not re-fetch a graph, and an adapter that could only swap the
   * whole spec would have no way to express that difference.
   *
   * Nothing about the styling being replaced is recorded here: a travel starts from what was drawn, so the
   * outgoing rules are never needed and the order of calls around a switch cannot matter. See `Travel`.
   */
  setSpec(spec: GraphSpec): void {
    this.spec = spec;
  }

  /**
   * Load the seeds and open whatever the auto-expand rules ask for.
   *
   * Re-running is a full reset rather than a merge: `start` means "this is a different graph now",
   * which happens when the template's spec changes, and carrying the old expansion state into a new
   * seed set would leave nodes on screen that nothing can account for.
   */
  async start(): Promise<void> {
    this.context.trace?.('reload', { nodes: this.store.nodeCount });
    /*
      Held across the whole method, not just the seed load.

      What follows the seeds — auto-expansion, metrics, the first layout — is still the graph
      arriving, and `loadSeeds` releasing its own count between the two phases would report a settled
      frame in the middle of a load. Held here, `reloading` covers the gap and the renderer never sees
      an empty graph claim to be finished.
    */
    // What the last graph had to say is not about this one, whichever path the load takes below;
    // what this load says lands after this and is kept.
    this.status = { ...this.status, warnings: [] };
    this.beginLoading('reload');
    try {
      const fragment = await this.loadSeeds();
      // Disposed, or replaced by a later load — either way this one has nothing to say about what
      // is on screen now. See `loadSeeds`.
      if (this.disposed || !fragment) return;

      /*
        The same graph, asked for again, keeps its arrangement.

        A spec change restarts the graph, and a restart used to reset everything — positions, pins,
        the selection, the camera — before it had even read the seeds. Right when the spec names a
        different graph. Wrong, and visibly so, when it names the same one with a detail changed: a
        canvas whose list of pending suggestions moved as a pass settled restarted every few
        seconds, every card snapped back to its stored place, the camera refitted, and a card being
        dragged fell out of the hand holding it. What decides is not the spec but what the seeds
        return: if any node on screen is among them, this is the graph the reader is looking at with
        newer data behind it, which is exactly what `refresh` is for — so it takes that path, and
        every hold survives. No survivors is a different graph, and it starts clean with a fit.
      */
      /*
        Unless how far it reaches has changed. The reconcile path only opens what newly *arrived*, and
        never lets go of what an expansion opened, so a graph asked for one step instead of two kept
        both rings, and asked for three never grew one. Same for a spec that says the graph is exactly
        what its seeds reach (`expansion.exact`): a different centre must re-derive its rings rather
        than leave the old centre's on screen. Either way it is re-reached from scratch, and the cards
        that are still on it keep where they were, their pins and the selection.
      */
      const reach = JSON.stringify(this.spec.expansion ?? null);
      const sameReach = reach === this.loadedReach;
      this.loadedReach = reach;
      const overlaps = fragment.nodes.some((node) => this.store.hasNode(node.id));
      if (overlaps && sameReach && !this.spec.expansion?.exact) {
        await this.reconcile(fragment);
        return;
      }
      const kept = overlaps
        ? { positions: this.positions, pinned: this.pinnedIds, selected: this.selected }
        : undefined;

      this.store.clear();
      this.expansion.reset();
      this.positions = new Map();
      // A different graph cannot inherit holds on nodes it does not contain.
      this.pinnedIds = new Set();
      this.droppedPins.clear();
      this.selected = new Set();
      /*
        A fold in mid-travel is abandoned, and the fold *set* is not.

        The animation belongs to the graph that is going away — carrying it over would tween a card
        towards a fold that is no longer on screen. The set belongs to the reader, who has not
        changed their mind; on a canvas it lives in the address, so it outlives the graph by
        construction and is simply re-derived against whatever arrives.
      */
      this.foldAnim.clear();
      this.foldedOffset.clear();
      this.status = { ...this.status, budgetReached: false };
      this.layoutWarnings = [];

      this.store.merge(fragment);
      this.expansion.attribute(
        SEED_OPENER,
        fragment.nodes.map((n) => n.id),
        fragment.edges.map((e) => e.id),
      );

      await this.runAutoExpansion();
      // What it still holds of the graph it was re-reached from, as the reader left it.
      if (kept) {
        for (const [id, placement] of kept.positions) if (this.store.hasNode(id)) this.positions.set(id, placement);
        for (const id of kept.pinned) if (this.store.hasNode(id)) this.pinnedIds.add(id);
        for (const id of kept.selected) if (this.store.hasNode(id)) this.selected.add(id);
      }
      this.recomputeMetrics();
      this.relayout({ fit: true });
      // Before the count is released, so the nodes are on screen by the time the load reports itself
      // finished. The other order hands the renderer one frame of "settled, and empty".
      this.notify('graph');
    } finally {
      this.endLoading('reload');
    }
  }

  /**
   * Re-run the seed sources and reconcile the result into the graph already on screen.
   *
   * The counterpart to {@link start}, and the difference is the entire point: `start` says "this is a
   * different graph now" and resets everything, while this says "the same graph, with newer data".
   * Positions, pins, the selection, the camera and every open node survive — so a record created in a
   * modal appears as one more node among the ones the user arranged, and a peer's edit arriving over
   * the network does not rearrange a canvas somebody is working on.
   *
   * Rows that have gone are removed, but only where the seeds were the *only* thing holding them:
   * a node the user reached by expanding something else is theirs, not the seed query's, and it stays
   * until they close what opened it.
   *
   * Deliberately does **not** fit the camera. A refresh is usually not something the user asked for —
   * it can arrive from a subscription while they are reading — and a viewport that jumps whenever a
   * peer writes something would make a shared graph unusable.
   */
  async refresh(options?: { watched?: boolean }): Promise<void> {
    if (this.disposed) return;
    const watched = options?.watched === true;
    // A second request while one is running becomes one more pass at the end, rather than a
    // concurrent pair racing to reconcile against each other's half-applied state. That pass fetches
    // if any request folded into it asked to: a watch's rows cannot stand in for a reload.
    if (this.refreshing) {
      this.refreshPending = true;
      if (!watched) this.refreshFetches = true;
      return;
    }
    this.refreshing = true;
    let fromWatches = watched;
    try {
      do {
        this.refreshPending = false;
        this.refreshFetches = false;
        await this.refreshOnce(fromWatches);
        fromWatches = !this.refreshFetches;
      } while (this.refreshPending && !this.disposed);
    } finally {
      this.refreshing = false;
    }
  }

  private async refreshOnce(fromWatches = false): Promise<void> {
    const fragment = await this.loadSeeds(fromWatches);
    // As in `start`: a load that was replaced must not reconcile its rows into the graph that
    // replaced it.
    if (this.disposed || !fragment) return;
    await this.reconcile(fragment);
  }

  /**
   * Fold a freshly read fragment into the graph on screen, keeping everything the reader has done to
   * it. The body of a refresh, and of a restart that turned out to be the same graph — see `start`.
   */
  private async reconcile(fragment: { nodes: GraphNode[]; edges: GraphEdge[] }): Promise<void> {
    /*
      A graph arriving on an empty screen is framed, whichever path brought it.

      `start` frames what it loads and `refresh` deliberately does not — a viewport that jumped
      whenever a peer wrote something would make a shared graph unusable. That reads as a rule about
      the two methods, and it is really a rule about the graph: there is nothing to disturb when
      nothing is on screen, and nothing else will ever frame it either. `resize` only re-frames on
      the FIRST measurement, which on a cold boot happens seconds before any row arrives, with no
      positions to find bounds in.

      Which matters because `start` can end up doing nothing at all. A load that has been replaced
      returns null and `start` gives up before its fit — so a refresh landing while the first load
      was still in flight left the whole canvas at the origin, the reader seeing whichever cards
      happened to be placed near it and no sign of the rest. On the workshop's canvas that is the
      ordinary case on a reload mid-call: the transcriber's `pending` list arrives a moment after
      mount, and a marker moving goes down `refresh`.

      Measured before the merge, so this is "the screen was empty", not "the seeds found nothing".
    */
    const wasEmpty = this.store.nodeCount === 0;
    const nodes = this.trimToBudget(fragment.nodes);
    const seedNodes = new Set(nodes.map((n) => n.id));
    const seedEdges = new Set(fragment.edges.map((e) => e.id));

    // Claimed before anything is released, so a node that was previously held only by an expansion
    // and now also answers the seed query is not briefly unheld.
    //
    // The seeds are a fresh read of every node they return, so their data replaces what is held
    // rather than merging into it — a key a seed has stopped writing is a key that is no longer true.
    const change = this.store.merge({ nodes, edges: fragment.edges }, { replaceData: true });
    this.expansion.attribute(SEED_OPENER, seedNodes, seedEdges);

    const released = this.expansion.releaseFrom(SEED_OPENER, seedNodes, seedEdges);
    if (released.edges.length) this.store.removeEdges(released.edges);
    if (released.nodes.length) {
      this.store.removeNodes(released.nodes);
      for (const id of released.nodes) {
        this.positions.delete(id);
        this.selected.delete(id);
        this.pinnedIds.delete(id);
      }
    }

    // Only the arrivals are auto-expanded. Running the rules over the whole graph would re-open every
    // node the user had deliberately collapsed, on every refresh — the map would keep growing back.
    if (change.addedNodes.length) await this.runAutoExpansion(change.addedNodes);

    // Rows going away can bring a blocked graph back under the ceiling; leaving the flag set would
    // make the next expansion refuse with no visible reason.
    if (this.status.budgetReached && !this.atBudget()) {
      this.status = { ...this.status, budgetReached: false };
      this.notify('status');
    }

    this.recomputeMetrics();
    /*
      Held back while something is keeping the graph still — see {@link keepStill} — when all this read
      changed is what the cards say rather than which cards there are. The cards redraw with their new
      data where they stand, and the re-arrangement runs when the hold is let go.
    */
    const structural =
      change.addedNodes.length ||
      change.removedNodes.length ||
      change.addedEdges.length ||
      change.removedEdges.length ||
      released.nodes.length ||
      released.edges.length;
    if (this.stillBy.size && !wasEmpty && !structural && this.layout?.derivesPositions !== false) {
      this.relayoutHeld = true;
      this.notify('graph');
      return;
    }
    /*
      Travelled where the layout derives the positions. There a refresh can reorder things by itself —
      a vote landing, a card's reactions read for the first time, a peer's drop — and that is the engine
      rearranging the graph, which should read as the cards moving rather than as a new picture. On a
      canvas the positions are the data and a refresh moves nothing the data did not already say.
    */
    const derived = this.layout?.derivesPositions !== false;
    this.relayout({ fit: wasEmpty, travel: derived ? this.selfTravel : 0 });
    this.notify('graph');
  }

  /**
   * Run every seed source and return what they produced as one fragment.
   *
   * Shared by {@link start} and {@link refresh} so the two can never disagree about what the seeds
   * *are* — the difference between them is entirely what happens to the result.
   *
   * Also the one place that learns *what the seeds read*. The seed sources are given a context whose
   * `query` records the entity and dataset of every read, which is how the engine can watch the right
   * types without understanding a single seed source's options. A seed plugin nobody has written yet
   * becomes live for free; the alternative — the engine parsing `options.entity` — would work for
   * exactly the sources that happen to spell it that way and silently fail for the rest.
   */
  /**
   * What the seeds found, or `null` when this load was replaced before it finished.
   *
   * With `fromWatches`, a read the graph is watching is answered with what its watch last delivered
   * rather than asked again. That is the refresh a watch sets off: the backend has just re-run that
   * read to find it had changed, and on a canvas asking every read again cost seconds per write. A
   * read with no watch, or one whose question changed — the lines, once the cards are different — is
   * still asked.
   */
  private async loadSeeds(fromWatches = false): Promise<GraphFragment | null> {
    const specs = this.spec.seeds ? (Array.isArray(this.spec.seeds) ? this.spec.seeds : [this.spec.seeds]) : [];
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    const read = new Map<string, WatchTarget>();

    /*
      The load that is happening now, and the one it replaces.

      Two things were wrong without this, and the second is the serious one.

      Every seed here takes an `AbortSignal` and threads it through each of its reads — the canvas
      seed has done so since it was written — and nothing ever passed one, so the whole of that
      plumbing was dead and a superseded load's queries all ran to completion. On a canvas that is
      eleven reads nobody is waiting for.

      Worse, they were not merely wasted. `refresh` serialises itself, but nothing serialised a
      `refresh` against a `start`: switching canvases while a refresh was in flight left the older
      load to finish afterwards and reconcile its rows into the graph that had replaced it. Rare,
      silent, and indistinguishable from the backend having answered with the wrong canvas.

      So a load takes a generation, and anything that finishes holding a stale one drops what it
      found instead of applying it — the same shape as the `disposed` checks after every await here.
    */
    this.loadAbort?.abort();
    const controller = new AbortController();
    this.loadAbort = controller;
    const generation = ++this.loadGeneration;
    /** This load has been replaced, so whatever it found is about a graph nobody is looking at. */
    const superseded = () => generation !== this.loadGeneration;

    /*
      Watches this load opened as it read, through `watchRead`, not yet handed to `syncWatchers`.
      They belong to this load until it finishes: kept if its reads are wanted, stopped otherwise —
      and all stopped if it is replaced, since its reads are no longer anybody's.
    */
    const opened = new Map<string, () => void>();
    const release = () => {
      for (const stop of opened.values()) stop();
      opened.clear();
    };

    const recording: ExpanderContext = {
      ...this.context,
      query: (request) => {
        // The whole read, less the signal — a standing watch must not hold the abort signal of the
        // load that happened to make the read.
        const { signal: _signal, ...target } = request;
        const key = watchKey(target);
        read.set(key, target);
        const answered = fromWatches && this.watchers.has(key) ? this.watchedRows.get(key) : undefined;
        if (answered) {
          this.context.trace?.('read:watched', { entity: target.entity, rows: answered.length });
          return Promise.resolve([...answered]);
        }
        const asked = this.watchDeliveries.get(key) ?? 0;
        const keep = (rows: readonly Record<string, unknown>[]) => {
          if (this.watching() && !superseded() && (this.watchDeliveries.get(key) ?? 0) === asked) {
            this.watchedRows.set(key, rows);
          }
          return [...rows];
        };
        /*
          A read that is about to need a watch is read through it. Otherwise the watch `syncWatchers`
          opens after the load runs the same read again on the backend, a moment after this one — on
          a large canvas, the whole canvas read twice every time it is opened.
        */
        if (this.context.watchRead && this.watching() && !superseded() && !this.watchers.has(key) && !opened.has(key)) {
          const { rows, stop } = this.context.watchRead(target, this.onWatchedChange(key));
          opened.set(key, stop);
          return rows.then(keep);
        }
        return this.context.query(request).then(keep);
      },
    };

    const fetched: ({ source: string; fragment: GraphFragment } | null)[] = [];
    this.beginLoading('partial');
    try {
      for (const seed of specs) {
        const fragment =
          'literal' in seed
            ? { nodes: seed.nodes, edges: seed.edges }
            : await this.registry
                .seed(seed.source)
                ?.seed(seed.options ?? {}, recording, controller.signal)
                .catch((error: unknown) => {
                  // A load that was replaced did not fail. Reporting the abort would put a warning
                  // on screen naming the seed, for a load whose results were never wanted.
                  if (!superseded()) this.warn(`seed "${seed.source}" failed: ${describe(error)}`);
                  return undefined;
                });
        if (superseded()) {
          release();
          return null;
        }
        if (!fragment) {
          if (!('literal' in seed) && !this.registry.seed(seed.source)) {
            this.warn(`no seed source registered as "${seed.source}"`);
          }
          fetched.push(null);
          continue;
        }
        const source = 'literal' in seed ? '' : seed.source;
        fetched.push(source ? { source, fragment } : null);
        const finished = 'literal' in seed ? fragment : this.derived(seed.source, fragment, seed.options);
        nodes.push(...finished.nodes);
        edges.push(...finished.edges);
      }
    } finally {
      this.endLoading('partial');
    }

    /*
      The watches belong to the load that is current, never to one that was replaced.

      Registering a superseded load's reads would tear down the live graph's subscriptions and put
      back the old graph's — `syncWatchers` reconciles against exactly the set it is handed.
    */
    if (superseded()) {
      release();
      return null;
    }
    this.fetchedSeeds = fetched;
    this.lastSeedReads = read;
    this.syncWatchers(read, opened);
    // What `syncWatchers` did not take — a graph that stopped following while it loaded.
    release();
    return { nodes, edges };
  }

  /**
   * A fetched fragment finished by its seed's `derive`, with the summary it gave announced if it changed.
   * A seed with no `derive` is its fragment as fetched.
   */
  private derived(source: string, fragment: GraphFragment, options: unknown): GraphFragment {
    const seed = this.registry.seed(source);
    if (!seed?.derive) return fragment;
    try {
      const { summary, ...finished } = seed.derive(fragment, options ?? {});
      if (summary) {
        const said = JSON.stringify(summary);
        if (this.seedSummaries.get(source) !== said) {
          this.seedSummaries.set(source, said);
          this.emit({ type: 'seedSummary', source, summary });
        }
      }
      return finished;
    } catch (error) {
      // A derive that throws leaves the rows as fetched rather than taking the graph down with it.
      this.warn(`seed "${source}" could not finish what it read: ${describe(error)}`);
      return fragment;
    }
  }

  /**
   * Apply the seeds' `derive` again to what they last fetched, with the options as they are now — for a
   * change to a {@link SeedSource.deriveOptions} option, which needs no read. Merged into the graph the way
   * a refresh is, so a card whose place changes travels there, and nothing re-arranges while something
   * is keeping the cards still.
   */
  async rederive(): Promise<void> {
    if (this.disposed || !this.fetchedSeeds.length) return;
    const specs = this.spec.seeds ? (Array.isArray(this.spec.seeds) ? this.spec.seeds : [this.spec.seeds]) : [];
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    specs.forEach((seed, index) => {
      if ('literal' in seed) {
        nodes.push(...seed.nodes);
        edges.push(...seed.edges);
        return;
      }
      const held = this.fetchedSeeds[index];
      // A seed the spec now names differently was not what was fetched; its rows wait for the next read.
      if (!held || held.source !== seed.source) return;
      const finished = this.derived(held.source, held.fragment, seed.options);
      nodes.push(...finished.nodes);
      edges.push(...finished.edges);
    });
    await this.reconcile({ nodes, edges });
  }

  // ─── Following the data ──────────────────────────────────────────────────────

  /**
   * Turn following the data on or off without reloading.
   *
   * Its own entry point rather than a `setSpec` field the caller then has to know to act on, because
   * the two spec paths already mean different things — one reloads, one restyles — and this is a
   * third: nothing about the graph changes, only whether it keeps listening.
   */
  /** Whether this graph follows its reads at all. */
  private watching(): boolean {
    return this.spec.live !== false && typeof this.context.watch === 'function';
  }

  setLive(live: boolean): void {
    if ((this.spec.live !== false) === live) return;
    this.spec = { ...this.spec, live };
    this.syncWatchers(this.lastSeedReads);
  }

  /**
   * Hold a watch on exactly the types the seeds just read — no more, and no fewer.
   *
   * Recomputed after every load rather than set up once, because what the seeds read can change: a
   * schema seed reads whatever classes the space now has, and a `$local`-driven entity picker reads a
   * different type every time somebody uses it. Watches nothing when the host cannot report changes,
   * or when the template asked for a graph that does not move.
   */
  private syncWatchers(read: ReadonlyMap<string, WatchTarget>, opened: Map<string, () => void> = new Map()): void {
    // After `dispose` nothing is followed again: a watch put in `watchers` now would never be stopped.
    if (this.disposed) {
      for (const stop of opened.values()) stop();
      opened.clear();
      return;
    }
    const wanted = this.watching() ? read : new Map<string, WatchTarget>();

    for (const [key, stop] of this.watchers) {
      if (wanted.has(key)) continue;
      stop();
      this.watchers.delete(key);
    }
    // An answer nothing keeps current any more is not one to answer from.
    for (const key of this.watchedRows.keys()) if (!wanted.has(key)) this.watchedRows.delete(key);
    for (const key of this.watchDeliveries.keys()) if (!wanted.has(key)) this.watchDeliveries.delete(key);

    for (const [key, target] of wanted) {
      if (this.watchers.has(key)) continue;
      // Opened by the read itself (`watchRead`): already following, from the moment it read.
      const adopted = opened.get(key);
      if (adopted) {
        opened.delete(key);
        this.watchers.set(key, adopted);
        continue;
      }
      this.watchers.set(key, this.context.watch!(target, this.onWatchedChange(key)));
    }
  }

  /** What a watch on `key` does when it reports, whichever call opened it. */
  private onWatchedChange(key: string) {
    return (rows?: readonly Record<string, unknown>[]) => {
      // A watch that brings no rows leaves this read to be asked again.
      this.watchDeliveries.set(key, (this.watchDeliveries.get(key) ?? 0) + 1);
      if (rows) this.watchedRows.set(key, rows);
      else this.watchedRows.delete(key);
      this.onDataChanged();
    };
  }

  /**
   * Something changed underneath. Coalesce and re-read.
   *
   * Debounced because one user action is many writes: composing a post creates the collection and
   * every block inside it, and a graph that re-queried on each link would run a dozen rounds of
   * queries to arrive at the state the last one already had. The delay is short enough to read as
   * immediate and long enough to collapse a batch.
   */
  private onDataChanged(): void {
    if (this.disposed) return;
    if (this.watchTimer) clearTimeout(this.watchTimer);
    this.watchTimer = setTimeout(() => {
      this.watchTimer = undefined;
      void this.refresh({ watched: true });
    }, WATCH_DEBOUNCE_MS);
  }

  dispose(): void {
    this.disposed = true;
    /*
      A load still reading belongs to nobody now. Superseded, it stops the watches it opened as it read
      (`release`) when it returns, rather than handing them to `syncWatchers` after the loop below has
      already stopped the rest. Before this, leaving a large canvas while it loaded left its live reads
      running for the rest of the session, each holding its whole result: over a gigabyte, still
      growing after the canvas had gone.
    */
    this.loadGeneration++;
    this.loadAbort?.abort();
    if (this.layoutTimer) clearTimeout(this.layoutTimer);
    if (this.watchTimer) clearTimeout(this.watchTimer);
    if (this.foldTimer) clearTimeout(this.foldTimer);
    if (this.travelTimer) clearTimeout(this.travelTimer);
    if (this.arrangeTimer) clearTimeout(this.arrangeTimer);
    this.travel.settle();
    // A leaked watch outlives the graph and keeps a whole engine — store, index, layout — reachable
    // from a backend subscription, which is the shape of leak that only shows up as a slow app.
    for (const stop of this.watchers.values()) stop();
    this.watchers.clear();
    this.watchedRows.clear();
    this.watchDeliveries.clear();
    this.layout?.stop?.();
    this.listeners.clear();
  }

  // ─── Expansion ───────────────────────────────────────────────────────────────

  /**
   * Open a node, or fetch its next page if it is already open and has more.
   *
   * Clicking an exhausted node is a no-op rather than a re-fetch: an expansion that silently repeats
   * itself looks identical to one that is broken.
   */
  async expand(id: string, direction?: ExpandDirection, expanders?: string[]): Promise<void> {
    const node = this.store.node(id);
    if (!node) return;
    /*
      An override reopens a node that is already open.

      "Open its relations" and "open its properties" are different questions about the same node,
      and the ordinary guard — an exhausted node ignores a second click — would answer the second
      one with silence. Only when the caller names the expanders, so double-clicking an exhausted
      node still does nothing, which is what stops a repeat expansion looking like a broken one.
    */
    if (!expanders && this.expansion.isExpanded(id) && !this.expansion.hasMore(id)) return;
    // Refusing because the graph is full is itself worth saying. Landing exactly on the ceiling used
    // to stop expansion without ever tripping the flag, so the map went quiet with no explanation —
    // which is the precise failure the budget exists to prevent.
    if (this.atBudget()) {
      this.reportBudgetReached();
      return;
    }

    const spec = this.spec.expansion ?? {};
    const chosen = this.registry.expandersFor(node.kind, node.type, expanders ?? spec.expanders);
    if (!chosen.length) {
      this.warn(`nothing can expand a ${node.kind}/${node.type} node`);
      return;
    }

    // Retract the bundles this node's own collapse produced — the real edges are coming back.
    const staleBundles = this.expansion.bundlesFor(id);
    if (staleBundles.length) {
      this.store.removeEdges(staleBundles);
      this.expansion.clearBundles(id);
    }

    const page = this.expansion.pageState(id);
    const request = {
      id,
      direction: direction ?? spec.direction ?? 'both',
      limit: spec.limit ?? DEFAULT_EXPAND_LIMIT,
      cursor: page?.cursor,
      edgeTypes: spec.edgeTypes,
    } as const;

    this.beginLoading('partial');
    let added = 0;
    let total: number | undefined;
    let cursor: string | undefined;
    /** What this opening put on the graph for the first time — what grows out of the node. */
    const arrived: string[] = [];

    try {
      for (const expander of chosen) {
        const result = await expander.expand({ ...request }, this.context).catch((error: unknown) => {
          this.warn(`expander "${expander.id}" failed on ${id}: ${describe(error)}`);
          return undefined;
        });
        if (!result) continue;

        const trimmed = this.trimToBudget(result.nodes);
        const change = this.store.merge({ nodes: trimmed, edges: result.edges });
        // Attribute every node the expander returned, not only the newly added ones: a second opener
        // on a node that was already present is precisely what stops a later collapse removing it.
        this.expansion.attribute(
          id,
          trimmed.map((n) => n.id),
          result.edges.map((e) => e.id),
        );
        added += change.addedNodes.length;
        arrived.push(...change.addedNodes);
        /*
          Opened again while shrinking back in from the last close: still in the store, so not added —
          but standing at the parent's centre, where they were shrinking to. Placed again and grown back
          out, or a layout that keeps a card's last place left them stuck on top of their parent.
        */
        for (const node of trimmed) {
          if (this.passing.get(node.id)?.out !== false) continue;
          this.positions.delete(node.id);
          arrived.push(node.id);
        }
        if (result.total !== undefined) total = (total ?? 0) + result.total;
        cursor = cursor ?? result.cursor;
      }
    } finally {
      this.endLoading('partial');
    }

    this.expansion.markExpanded(id, { cursor, total, added });
    this.emit({ type: 'expanded', id, added, total });
    this.recomputeMetrics();
    // What arrived sets off from the node it came out of, so the opening reads as the node growing.
    this.passThrough(id, arrived, this.passMs(), true);
    this.relayout({ travel: this.passMs(), steady: id, emergeFrom: { node: id, ids: arrived } });
    // Where each is heading, for the side its line holds while it travels — see `routeOf`.
    for (const arrival of arrived) {
      const passing = this.passing.get(arrival);
      const home = this.travel.destination(arrival) ?? this.positions.get(arrival);
      if (passing && home) passing.home = { x: home.x, y: home.y };
    }
    this.routeEdges();
    this.notify('graph');
  }

  /**
   * Close a node: drop what only it was holding, and bundle what crossed the boundary.
   *
   * What goes travels back into the node first, and is removed when it gets there — the opening run
   * backwards. Removed at once, a closing card simply vanished, where a fold on the same canvas draws
   * its cards in. Opened again before they arrive, they stay: a card something holds again is not
   * removed.
   */
  collapse(id: string): void {
    const result = this.expansion.collapse(id, this.store);
    if (!result.removedNodes.length && !result.bundles.length) return;

    const into = this.positions.get(id);
    const travel = this.passMs();
    if (travel > 0 && into && result.removedNodes.length) {
      const inward = new Map(this.positions);
      this.passThrough(id, result.removedNodes, travel, false);
      for (const nodeId of result.removedNodes) {
        const home = inward.get(nodeId);
        const passing = this.passing.get(nodeId);
        if (passing && home) passing.home = { x: home.x, y: home.y };
        const at = inward.get(nodeId);
        if (at) inward.set(nodeId, { ...at, x: into.x, y: into.y });
      }
      this.applyPositions(inward, undefined, travel);
      this.notify('graph');
      setTimeout(() => {
        if (!this.disposed) this.finishCollapse(id, result);
      }, travel);
      return;
    }
    this.finishCollapse(id, result);
  }

  /**
   * Cards travelling out of (`out`) or back into a node, by the node, and when they set off — drawn
   * under it, and shrunk into it or grown out of it as a fold's cards are. See {@link passingScale}.
   */
  private readonly passing = new Map<
    string,
    { node: string; out: boolean; started: number; ms: number; home?: Point }
  >();

  /** Draw these under `node`, growing out of it or shrinking into it, for as long as their travel takes. */
  private passThrough(node: string, ids: readonly string[], ms: number, out: boolean): void {
    if (!ids.length || ms <= 0) return;
    const started = Date.now();
    for (const passer of ids) this.passing.set(passer, { node, out, started, ms });
    setTimeout(() => {
      for (const passer of ids) if (this.passing.get(passer)?.started === started) this.passing.delete(passer);
      if (this.disposed) return;
      // Its lines took the shortest way while it moved; routed again now it has landed, they go back to
      // their own sides — left alone, a tree's line stayed on the child's edge rather than its top.
      this.routeEdges();
      this.notify('graph');
    }, ms);
  }

  /**
   * The sides a line to a moving card holds — see `routeOf`. From the node it comes out of toward where
   * the card stands, along whichever axis that mostly runs, and the card's side facing back.
   */
  private passingSides(edge: GraphEdge): EdgeAnchors | undefined {
    const end = this.passing.get(edge.target) ? edge.target : this.passing.get(edge.source) ? edge.source : null;
    const passing = end ? this.passing.get(end) : undefined;
    if (!end || !passing?.home) return undefined;
    const parent = this.positions.get(passing.node);
    const fromParent = parent ? { x: passing.home.x - parent.x, y: passing.home.y - parent.y } : null;
    if (!fromParent) return undefined;
    const across = Math.abs(fromParent.x) >= Math.abs(fromParent.y);
    const away: EdgeSide = across ? (fromParent.x < 0 ? 'w' : 'e') : fromParent.y < 0 ? 'n' : 's';
    const back: EdgeSide = ({ w: 'e', e: 'w', n: 's', s: 'n' } as const)[away];
    // The parent is whichever end is not moving.
    return end === edge.target ? { source: away, target: back } : { source: back, target: away };
  }

  /** How long opening and closing take: {@link PASS_MS}, or nothing where the reader wants no motion. */
  private passMs(): number {
    return this.selfTravel > 0 ? PASS_MS : 0;
  }

  /**
   * Whether a line to this card is left undrawn while it grows out of a node or shrinks back in.
   *
   * Where the layout works positions out — a tree — lines are pinned from a parent's bottom to a child's
   * top, and a card moving across its parent's edge drags such a line into a loop whatever is done with
   * its ends. There the line is drawn when the card lands. On a canvas, where nothing else moves, the
   * line follows the card as a fold's does.
   */
  hidesLinesTo(id: string): boolean {
    return this.passing.has(id) && this.layout?.derivesPositions !== false;
  }

  /**
   * How much of a card coming out of a node, or going back in, is drawn this frame — 0 at the node, 1
   * at full size — with the fold's ease, so opening and folding move alike.
   *
   * Shrunk rather than faded, as a fold's cards are: moved into its parent at full size, a card passed
   * over it as a box, and its lines bent round the overlap. One shrinking to a point at the parent's
   * centre never covers it, and its lines meet its edge all the way in. On its own clock rather than
   * the layout travel's, which starts again whenever anything re-runs the layout mid-way — a scale
   * tied to it jumped back and flashed.
   */
  private passingScale(id: string): number | undefined {
    const passing = this.passing.get(id);
    if (!passing) return undefined;
    const t = Math.min(1, Math.max(0, (Date.now() - passing.started) / passing.ms));
    // Eased in and out alike, so growing and shrinking are one movement walked both ways.
    const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    return passing.out ? eased : 1 - eased;
  }

  private finishCollapse(id: string, result: CollapseResult): void {
    // Anything opened again on the way in is held again, and stays.
    const removed = result.removedNodes.filter((nodeId) => !this.expansion.isHeld(nodeId));
    this.store.removeNodes(removed);
    for (const nodeId of removed) {
      this.positions.delete(nodeId);
      this.selected.delete(nodeId);
    }
    if (result.bundles.length) this.store.merge({ nodes: [], edges: result.bundles });

    // Removing nodes can bring a budget-blocked graph back under the ceiling, and leaving the flag
    // set would make the next expansion silently refuse for no visible reason.
    if (this.status.budgetReached && !this.atBudget()) {
      this.status = { ...this.status, budgetReached: false };
    }
    this.recomputeMetrics();
    this.relayout({ travel: this.layout?.derivesPositions !== false ? this.passMs() : 0, steady: id });
    this.notify('graph');
  }

  toggle(id: string, direction?: ExpandDirection): void {
    if (this.expansion.isExpanded(id) && !this.expansion.hasMore(id)) this.collapse(id);
    else void this.expand(id, direction);
  }

  // ─── Folding ─────────────────────────────────────────────────────────────────

  /**
   * The cards the reader has folded — everything under them goes away.
   *
   * The scene-layer sibling of {@link collapse}, and deliberately not the same thing. Collapsing is
   * about *resolution*: an explorer drops what it fetched, and the nodes are gone from the store.
   * Folding is about *reading*: everything stays loaded and the reader is hiding part of it, so
   * nothing is re-queried, nothing is re-laid-out, and unfolding puts every card back exactly where
   * it was rather than wherever a layout would now put it. Which is also why this is a setter over a
   * whole set rather than a fold/unfold pair: the set is view state somebody else owns — on WE's
   * canvas it rides in the address — and an engine that kept its own copy would be a second answer to
   * the same question, out of step the moment a link was pasted.
   *
   * Hidden is spelled *no position*, which the three things downstream of a position already read as
   * absent: {@link reindex} gives it no hit area, {@link routeEdges} drops the lines that reached it,
   * and the renderer draws only what is placed. One fact, three consequences, no flag to keep in step.
   *
   * `durationMs` is the travel — cards slide into the fold rather than blinking out, so it is legible
   * where they went. Zero is instant, which is what a caller passes under `prefers-reduced-motion`;
   * the engine cannot ask the browser that question and should not try.
   */
  setFolded(ids: readonly string[], durationMs = FOLD_MS): void {
    const next = new Set(ids.filter((id) => typeof id === 'string' && id));
    const same = next.size === this.foldedIds.size && [...next].every((id) => this.foldedIds.has(id));
    if (same) return;

    /*
      Where everything was standing before the fold set changed — the start of every card's travel,
      and the only moment it is knowable. A card about to be hidden loses its position in the
      relayout below, and by then "where did it come from" is gone.
    */
    const before = new Map(this.positions);
    const wasHidden = this.fold.hidden;
    const wasOwners = this.fold.owners;
    /*
      The offsets as they stand, because `recomputeFold` below forgets the ones it no longer needs —
      and the cards being *unfolded* are exactly the ones it forgets. Those offsets are where they
      are going: see the correction after the relayout.
    */
    const wasOffsets = new Map(this.foldedOffset);

    this.foldedIds = next;
    this.foldDuration = Math.max(0, durationMs);
    this.recomputeFold();

    // A selection nobody can see is a ring on a card that is not on screen — and an inspector
    // beside the canvas reading from it would be describing something invisible.
    for (const id of this.fold.hidden) this.selected.delete(id);

    if (this.foldDuration > 0) {
      const now = Date.now();
      for (const id of this.fold.hidden) {
        if (wasHidden.has(id) || this.foldAnim.has(id)) continue;
        const from = before.get(id);
        const to = before.get(this.fold.owners.get(id) ?? '');
        if (!from || !to) continue;
        this.foldAnim.set(id, { from, to, started: now, at: 0, out: true });
      }
      /*
        The way back in: a card returns *from* the fold it was in rather than fading up where it
        belongs, so unfolding reads as the same movement run backwards. Where it is going is settled
        after the relayout below.
      */
      for (const id of wasHidden) {
        if (this.fold.hidden.has(id)) continue;
        const from = before.get(wasOwners.get(id) ?? '');
        if (from) this.foldAnim.set(id, { from, to: from, started: now, at: 0, out: false });
      }
    } else {
      this.foldAnim.clear();
    }

    /*
      Re-laid-out rather than patched, because unfolding has to put cards back and only the layout
      knows where they go. For the canvas this is exact and cheap: `manual` reads each card's stored
      coordinates, so it answers with the arrangement somebody made, unchanged.
    */
    this.relayout();

    /*
      Where the arriving cards are going — beside the fold they came out of, not where the layout
      says they live.

      The layout is right about a fold that has not moved and stale about one that has. A canvas
      reads each card's coordinates from its stored placement, and a fold carried across the canvas
      writes new placements for its contents (see `foldedUnder`) which take a round trip to the data
      layer and a re-read to arrive. Unfolding in that window sent every card back to where it was
      before the fold was moved, and then the re-read landed and moved them all again — two jumps,
      the first of them to a place nobody had put anything.

      The offset is the answer to both: it is what the drag wrote, and it is what the placement will
      say once it comes back, so the card goes straight where it belongs and the re-read agrees with
      what is already on screen. A card with no offset — one that arrived under the fold from a live
      query and was never measured — falls back to the layout, which is all anybody knows about it.
    */
    let corrected = false;
    for (const id of wasHidden) {
      if (this.fold.hidden.has(id)) continue;
      const offset = wasOffsets.get(id);
      const root = this.positions.get(wasOwners.get(id) ?? '');
      const home = offset && root ? { x: root.x + offset.x, y: root.y + offset.y } : this.positions.get(id);
      const anim = this.foldAnim.get(id);
      if (!home) {
        // Nowhere to go and nothing to animate — the card is not placed at all.
        this.foldAnim.delete(id);
        continue;
      }
      if (anim) {
        anim.to = { x: home.x, y: home.y };
        continue;
      }
      // No travel (reduced motion, or the fold arrived with the canvas): put it in the right place
      // at once rather than letting the stale coordinate paint a frame.
      this.positions.set(id, { ...this.positions.get(id), x: home.x, y: home.y });
      corrected = true;
    }

    if (this.foldAnim.size) this.stepFold();
    else {
      // The positions were written after the relayout had already indexed and routed them.
      if (corrected) {
        this.reindex();
        this.routeEdges();
      }
      this.notify('graph');
    }
  }

  /** The cards the reader has folded, as given. */
  foldedNodes(): string[] {
    return [...this.foldedIds];
  }

  isFolded(id: string): boolean {
    return this.foldedIds.has(id);
  }

  /** How many cards went away under this fold — the count a folded card wears. */
  foldedCount(id: string): number {
    return this.fold.counts.get(id) ?? 0;
  }

  /** How many connections the fold is standing in for, so it can say so as well as count cards. */
  foldedLinks(id: string): number {
    let weight = 0;
    for (const bundle of this.fold.bundles) {
      if (bundle.source === id || bundle.target === id) weight += bundle.weight ?? 1;
    }
    return weight;
  }

  /**
   * How many cards a press on this card's fold control is about to hide — or, on a folded card,
   * bring back.
   *
   * What the control says it will do, rather than what the graph looks like: a fold whose tooltip
   * promised three cards and took two would be describing a computation nobody can check.
   */
  foldImpact(id: string): number {
    return this.foldedIds.has(id) ? this.foldedCount(id) : wouldFold(id, this.foldedIds, this.store);
  }

  /**
   * How many cards under this one a fold has to **leave**, because something outside it is also
   * pointing at them.
   *
   * The counterpart to {@link foldImpact}, and the reason it exists is that the rule behind it is
   * invisible otherwise. A fold never takes a card another card still points at — it would leave
   * that one with a line running to nothing — so folding a card with four things under it sometimes
   * takes two, and the two that stayed look like a fold that half worked. This is the number an
   * interface needs to say which it was.
   */
  foldHeldElsewhere(id: string): number {
    const under = downstreamOf(id, this.store);
    if (!under.size) return 0;
    const hidden = this.foldedIds.has(id) ? this.fold.hidden : foldGraph([...this.foldedIds, id], this.store).hidden;
    let held = 0;
    for (const nodeId of under) if (!hidden.has(nodeId)) held += 1;
    return held;
  }

  /**
   * Whether opening this node could bring anything in: a registered expander the spec allows claims
   * it, it is not already open with nothing more to give, and the graph has room. What a caret asks
   * before offering to open a card — asked, like `canFold`, of the selected card only.
   */
  canExpand(id: string): boolean {
    const node = this.store.node(id);
    if (!node || node.leaf || this.atBudget()) return false;
    if (this.expansion.isExpanded(id) && !this.expansion.hasMore(id)) return false;
    return this.registry.expandersFor(node.kind, node.type, this.spec.expansion?.expanders).length > 0;
  }

  /** Whether folding this card would take anything away — see {@link foldableIds}. */
  canFold(id: string): boolean {
    if (this.foldedIds.has(id)) return true;
    this.foldableIds ??= foldableIn(this.foldedIds, this.store);
    return this.foldableIds.has(id);
  }

  /** The lines standing in for connections that crossed a fold's boundary. */
  foldBundles(): readonly GraphEdge[] {
    return this.fold.bundles;
  }

  /**
   * The fold holding this card, if a fold is what put it out of sight.
   *
   * So that something *beside* the graph asking for a card — an inspector opening one end of a
   * connection, a link somebody sent — can be answered by revealing it rather than by selecting
   * nothing. The outermost fold where several are nested, which is one step rather than the whole
   * path: unfolding it leaves the card held by the next fold down, and asking again walks the rest.
   */
  foldHiding(id: string): string | undefined {
    return this.fold.hidden.has(id) ? this.fold.owners.get(id) : undefined;
  }

  /**
   * How much of a card is left, while it travels — 1 at full size, 0 folded away.
   *
   * Read by the renderer to scale and fade the card, and by {@link clearanceFor} so the line to it
   * keeps meeting its edge as it shrinks. Without the second one the line stops where the card used
   * to be and the last frames read as a card detaching from its own connection.
   */
  foldScale(id: string): number {
    const anim = this.foldAnim.get(id);
    if (!anim) return this.passingScale(id) ?? 1;
    return anim.out ? 1 - anim.at : anim.at;
  }

  /**
   * What is hidden under a fold and where it was standing, so a drag can carry it.
   *
   * Offsets rather than positions, because the caller is writing to a data layer and has to say
   * *where* each card now is: a fold dragged across the canvas and then unfolded must find its
   * contents around it, not back where they were. Cards with no remembered position are left out —
   * nothing useful can be said about where they should land.
   */
  foldedUnder(id: string): { id: string; x: number; y: number }[] {
    const root = this.positions.get(id);
    if (!root) return [];
    const carried: { id: string; x: number; y: number }[] = [];
    for (const [nodeId, owner] of this.fold.owners) {
      if (owner !== id) continue;
      const offset = this.foldedOffset.get(nodeId);
      // No offset means the card was never on screen to measure one from — it arrived from a live
      // query already under the fold. Left out rather than guessed at: it keeps the place it has.
      if (!offset) continue;
      carried.push({ id: nodeId, x: root.x + offset.x, y: root.y + offset.y });
    }
    return carried;
  }

  /**
   * Work the fold out again, and forget what was derived from the last one.
   *
   * Called wherever the *graph* changes as well as when the fold set does — a refresh that brings a
   * card back would otherwise show it despite its parent being folded, since nothing about the fold
   * is stored on a node.
   */
  private recomputeFold(): void {
    this.fold = this.foldedIds.size ? foldGraph(this.foldedIds, this.store) : NO_FOLD;
    this.foldableIds = undefined;
    for (const id of this.foldedOffset.keys()) if (!this.fold.hidden.has(id)) this.foldedOffset.delete(id);
  }

  /**
   * One frame of the travel: move what is moving, and drop what has arrived.
   *
   * Eased out rather than linear — a card leaves briskly and settles — and driven by a timer rather
   * than by the layout's tick, because a canvas's layout does not tick at all: `manual` computes once
   * and reports nothing running, so there would be no frames to ride on.
   */
  private stepFold(): void {
    if (this.foldTimer) {
      clearTimeout(this.foldTimer);
      this.foldTimer = undefined;
    }
    const now = Date.now();
    let running = false;

    for (const [id, anim] of this.foldAnim) {
      const elapsed = now - anim.started;
      const t = this.foldDuration > 0 ? Math.min(1, elapsed / this.foldDuration) : 1;
      // Cubic ease-out: most of the distance early, so the eye catches the direction of travel.
      const eased = 1 - (1 - t) ** 3;
      anim.at = eased;
      /*
        One interpolation for both directions. A fold travels from where the card stood to the card
        that swallowed it, and an unfold travels from that card to where this one belongs — the same
        line, walked the other way, which is what makes the two read as one movement and its reverse.
        Only the size differs, and that is {@link foldScale}'s business rather than this one's.
      */
      const x = anim.from.x + (anim.to.x - anim.from.x) * eased;
      const y = anim.from.y + (anim.to.y - anim.from.y) * eased;
      if (t >= 1) {
        this.foldAnim.delete(id);
        // Gone for good: no position is what makes it undrawn, unroutable and unhittable. A card that
        // has arrived keeps whatever else its placement said — pinned, most of all.
        if (anim.out) this.positions.delete(id);
        else this.positions.set(id, { ...this.positions.get(id), x: anim.to.x, y: anim.to.y });
        continue;
      }
      running = true;
      this.positions.set(id, { ...this.positions.get(id), x, y });
    }

    this.reindex();
    this.routeEdges();
    this.notify('positions');
    if (running) this.foldTimer = setTimeout(() => this.stepFold(), ANIM_TICK);
    // The last frame changed what the graph *holds*, not only where it is — a fold that has finished
    // has cards and lines that are no longer there, which is a different kind of news.
    else this.notify('graph');
  }

  /**
   * Open what the depth and the auto rules ask for.
   *
   * `from` narrows the starting frontier, which is what a refresh passes: the rules should reach the
   * nodes that have just arrived and nothing else. Omitted — the case `start` uses — it begins at
   * every node in the store.
   */
  private async runAutoExpansion(from?: string[]): Promise<void> {
    const spec = this.spec.expansion;
    const depth = spec?.defaultDepth ?? 0;
    const rules = spec?.auto ?? [];
    if (!depth && !rules.length) return;

    // Breadth-first by depth, so a shallow rule never gets starved by a deep one, and each level is
    // fully open before the next begins — otherwise the graph grows down one arm while the user waits.
    let frontier = from ?? [...this.store.nodes()].map((n) => n.id);
    for (let level = 0; level < Math.max(depth, ...rules.map((r) => r.depth), 0); level += 1) {
      const next: string[] = [];
      for (const id of frontier) {
        // Same reasoning as in `expand`: auto-expansion stopping because the graph is full is a fact
        // the user needs, not a silent early return.
        if (this.atBudget()) {
          this.reportBudgetReached();
          return;
        }
        const node = this.store.node(id);
        if (!node) continue;
        const rule = rules.find((r) => matchesAuto(node, r.when));
        const allowed = rule ? level < rule.depth : level < depth;
        if (!allowed || this.expansion.isExpanded(id)) continue;
        await this.expand(id, rule?.direction);
        next.push(...this.store.neighbours(id));
      }
      frontier = [...new Set(next)];
      if (!frontier.length) break;
    }
  }

  // ─── Budget ──────────────────────────────────────────────────────────────────

  private maxNodes(): number {
    // Clamped, and floored at 1: a spec asking for zero or a negative would make every expansion a
    // no-op with no way to tell that from an empty graph. See `HOST_MAX_NODES`.
    const asked = this.spec.expansion?.maxNodes ?? DEFAULT_MAX_NODES;
    return Math.max(1, Math.min(asked, HOST_MAX_NODES));
  }

  private atBudget(): boolean {
    return this.store.nodeCount >= this.maxNodes();
  }

  /**
   * Cut an incoming batch to what the budget allows, and say so.
   *
   * Truncating silently is the failure mode this exists to avoid: a map that quietly stops growing
   * reads as complete, and every conclusion drawn from it is wrong.
   *
   * Only nodes the graph does not already hold cost anything. A refresh hands back the seed's whole
   * answer — mostly the very nodes on screen — and an expansion repeated hands back children already
   * there; counting those against the room left once made a refresh of more than half the budget cut
   * itself, and the cut nodes were then released as though the seed had stopped returning them. A
   * canvas of 1,500 cards came back as 500, and the next refresh as 1,500 again.
   */
  private trimToBudget(nodes: GraphNode[]): GraphNode[] {
    let room = this.maxNodes() - this.store.nodeCount;
    if (nodes.length <= room) return nodes;
    const kept: GraphNode[] = [];
    const admitted = new Set<string>();
    let cut = false;
    for (const node of nodes) {
      if (this.store.hasNode(node.id) || admitted.has(node.id)) kept.push(node);
      else if (room > 0) {
        kept.push(node);
        admitted.add(node.id);
        room -= 1;
      } else cut = true;
    }
    if (cut) this.reportBudgetReached();
    return kept;
  }

  private reportBudgetReached(): void {
    if (this.status.budgetReached) return;
    this.status = { ...this.status, budgetReached: true };
    this.emit({ type: 'budgetReached', limit: this.maxNodes() });
    this.notify('status');
  }

  // ─── Layout ──────────────────────────────────────────────────────────────────

  /**
   * Re-run the layout over the current graph, keeping what is already placed.
   *
   * Warm start is not an optimisation. Nodes arrive continuously — from expansion, and from live
   * queries while the user watches — and a layout that restarts from scratch each time makes the
   * whole map jump every few seconds.
   *
   * `travel` is how long the cards take to get there, and it is what makes swapping layouts legible:
   * the same set of cards rearranging is one movement a reader can follow, where the same swap
   * applied instantly is a new picture they have to find their card in again. See
   * {@link beginTravel}. Omitted means instant, which is right for every path that is not a reader
   * changing how the graph is arranged — an expansion, a subscription, a first load.
   */
  /**
   * Keep the cards where they are while something needs them there — or let them go.
   *
   * A reader pressing a card's reaction mark changes the card's score, and in a tree ordered by that
   * reaction the card's place along with it. The re-sort arrives when the write comes back, a second
   * later, and would slide the card out from under the pointer that just pressed it — or from under the
   * popover somebody is still choosing a rating in. So while a hold is on, a refresh that changes only
   * what the cards say redraws them where they stand, and the re-arrangement it would have made waits
   * until every hold is released; then the cards travel to their new places, while the reader is
   * watching rather than under their hand.
   *
   * Keyed by reason, so a pointer over the mark and a popover opened from it are two holds, released
   * separately. Anything that re-arranges the graph for another reason — a new layout, cards arriving —
   * runs as it would, and takes the held re-arrangement with it.
   */
  keepStill(reason: string, on: boolean): void {
    if (on) {
      this.stillBy.add(reason);
      return;
    }
    if (!this.stillBy.delete(reason) || this.stillBy.size || !this.relayoutHeld) return;
    this.relayoutHeld = false;
    this.relayout({ travel: this.selfTravel });
  }

  /**
   * `steady` names a node to keep where it is: the arrangement the layout returns is shifted so that
   * node does not move. Opening a node in a tree grows the tree around it, and without this the tree
   * grew from its left edge — its root slid right by half of every child added, and every tree after
   * it with it. Only where the layout works positions out; a pinned card is never shifted.
   */
  relayout(options?: {
    fit?: Fit;
    travel?: number;
    steady?: string;
    /** Cards that set off from another node's place rather than appearing at their own — see `expand`. */
    emergeFrom?: { node: string; ids: string[] };
  }): void {
    this.relayoutHeld = false;
    const spec = this.spec.layout ?? { type: 'force' };
    /*
      Keyed on the options as well as the type.

      A layout is constructed with its options and holds them, so comparing only the type reused a
      live instance whenever a spec re-tuned a layout without swapping it. Everything downstream
      looked correct — the spec updated, `relayout` ran, positions were reapplied — and the graph
      simply did not move, because it had been laid out again by the same layout with the same
      numbers. It showed up as a picker that worked from every layout except the one the graph was
      already using, and it would have silently ignored any template that changed `levelGap` or
      `columns` on its own.
    */
    const key = `${spec.type}:${JSON.stringify(spec.options ?? null)}`;
    /*
      A different KIND of layout frames what it lays out, whoever asked for the relayout.

      The renderer asks with a fit when its layout changes — but the spec reaches the engine through
      every effect that sets it, and a seed option changed by the same click (a re-derive, a refresh)
      can relay out first, synchronously, with the new layout already in the spec and no fit asked for.
      The cards then travelled to where the tree goes while the camera stayed on the freeform view,
      which emptied the screen until the renderer's own fit caught up and slid the tree back in. The
      camera moves when the layout does, so it is decided here, where the layout actually changes.
    */
    const was = this.layoutKey ?? '';
    const swapping = !!this.layout && was.slice(0, was.indexOf(':')) !== spec.type;
    // And travels, for the same reason: a caller that did not know it was swapping asked for none.
    if (swapping) options = { fit: options?.fit || true, travel: options?.travel || this.selfTravel };
    /*
      Pins made where a pin means nothing are not carried into a layout where it means everything.

      A canvas's drag pins the card it drops (`drag-node` with `pin`), and on a layout that places
      nothing itself that is inert — every card already stays where its data says. Carried into a tree,
      the same pin told the tree to leave that one card where it was dropped on the canvas, so a card
      moved moments before the switch sat outside the tree until a reload cleared the pins. A pin the
      reader asked for (`setPinned`, the pin control) is theirs, and survives.
    */
    if (swapping && this.layout?.derivesPositions === false) {
      for (const id of this.droppedPins) this.pinnedIds.delete(id);
      this.droppedPins.clear();
    }
    if (!this.layout || this.layoutKey !== key) {
      this.layout?.stop?.();
      this.layout = this.registry.layout(spec.type, spec.options);
      if (!this.layout) {
        this.warn(`no layout registered as "${spec.type}"`);
        return;
      }
      this.layoutKey = key;
    }

    /*
      The fold, worked out again before anything is placed.

      Every path that changes the graph ends here — a seed load, a refresh arriving from a
      subscription, an expansion — and nothing about a fold is stored on a node, so this is the one
      choke point where a card that has just arrived under a folded parent can be caught. Without it
      a live canvas leaks its contents back onto the screen a few seconds after being folded, which
      reads as the fold not having worked.
    */
    this.recomputeFold();

    const { width, height } = this.viewport.get();
    const result = this.layout.init({
      nodes: [...this.store.nodes()],
      edges: [...this.store.edges()],
      previous: this.warmStart(),
      containment: this.containment(),
      viewport: { width: width || 800, height: height || 600 },
      sizes: this.layoutSizes(),
      ...(width && height ? { visible: this.visibleWorldRect() } : {}),
      // Where a card being dragged through a hierarchy would go — see `LayoutArranging`.
      ...(this.arrangement?.to
        ? {
            arranging: {
              id: this.arrangement.id,
              parent: this.arrangement.to.parent,
              ...(this.arrangement.to.index === undefined ? {} : { index: this.arrangement.to.index }),
            },
          }
        : {}),
    });
    this.setLayoutWarnings(result.warnings ?? []);
    this.hierarchy = result.hierarchy ?? null;
    // Areas the layout named — see `LayoutRegion`. Replaced wholesale rather than merged: a region is
    // a fact about *this* arrangement, so one kept from the previous run would be drawn around cards
    // that have since moved out of it.
    const shift = this.steadyShift(options?.steady, result.positions);
    this.takeAreas(result, shift ?? { x: 0, y: 0 });
    this.fitUntilSettled = result.running ? (options?.fit ?? false) : false;
    if (shift) {
      for (const [id, at] of result.positions) {
        if (!this.pinnedIds.has(id)) result.positions.set(id, { ...at, x: at.x + shift.x, y: at.y + shift.y });
      }
    }
    const origin = options?.emergeFrom ? result.positions.get(options.emergeFrom.node) : undefined;
    const origins =
      origin && options?.emergeFrom
        ? new Map(options.emergeFrom.ids.map((nodeId) => [nodeId, { x: origin.x, y: origin.y }]))
        : undefined;
    this.applyPositions(result.positions, options?.fit, options?.travel, origins);
    // A dropped card whose write has come back needs holding no longer: the data now says what the hold did.
    if (this.arrangement && !this.arrangement.at && this.arrangementSettled()) this.endArrangement();
    // A fit that could not run yet (no surface measured) is remembered, not dropped.
    if (options?.fit && !this.positions.size) this.pendingFit = true;
    if (result.running) this.scheduleTick();

    /*
      The last line of the load, and the one that says which kind of empty this is.

      A graph with no nodes, a graph whose nodes never got a position, and a graph laid out three
      thousand world-units from the camera are the same blank rectangle on screen. These four numbers
      separate them, and only here are all four in one place.
    */
    this.context.trace?.('layout', {
      layout: spec.type,
      // What moves the camera: whether this fitted, travelled, and swapped the kind of layout.
      fit: options?.fit ?? false,
      travel: options?.travel ?? 0,
      swapping,
      nodes: this.store.nodeCount,
      edges: [...this.store.edges()].length,
      positioned: this.positions.size,
      viewport: { width, height },
    });
  }

  /** What a layout said in world coordinates besides the positions, moved by the same shift they are. */
  private takeAreas(result: LayoutResult, by: Point): void {
    const moved = (bounds: LayoutRegion['bounds']) => ({
      minX: bounds.minX + by.x,
      minY: bounds.minY + by.y,
      maxX: bounds.maxX + by.x,
      maxY: bounds.maxY + by.y,
    });
    this.layoutRegions = (result.regions ?? []).map((region) => ({ ...region, bounds: moved(region.bounds) }));
    this.layoutFrame = result.frame && { ...result.frame, bounds: moved(result.frame.bounds) };
    this.layoutRoutes = new Map(
      [...(result.routes ?? [])].map(([id, route]) => [
        id,
        { ...route, through: route.through?.map((p) => ({ x: p.x + by.x, y: p.y + by.y })) },
      ]),
    );
  }

  /**
   * The world rectangle currently on screen.
   *
   * Handed to a layout that has to *put* a node somewhere rather than derive where it goes. Computed
   * here rather than by the layout because the camera is the engine's, and a layout that reached for
   * it would be a layout that knew about a viewport it is not supposed to own.
   *
   * Only when there is a surface to measure: before the first resize the numbers are zero, and a
   * rectangle of nothing at the origin is worse than no answer at all.
   *
   * **What the reader can see, not what the canvas spans.** A host may float panels over the graph
   * without shrinking its box — the covered pixels are still canvas — so the two differ, and this is
   * the one that answers the question a layout asks. `manual` puts a node with no stored position in
   * the top-left of this rectangle, which is right where a transcript panel sits: on the workshop's
   * canvas every freshly interpreted card appeared underneath one, present and unreachable. See
   * `Viewport.setObscured`.
   */
  private visibleWorldRect(): { x: number; y: number; width: number; height: number } {
    return this.viewport.visibleWorldRect();
  }

  private scheduleTick(): void {
    if (this.layoutTimer || this.disposed) return;
    this.layoutTimer = setTimeout(() => {
      this.layoutTimer = undefined;
      const result = this.layout?.tick?.();
      if (!result) {
        this.fitUntilSettled = false;
        return;
      }
      this.applyPositions(result.positions, this.fitUntilSettled);
      if (result.running) this.scheduleTick();
      else this.fitUntilSettled = false;
    }, 16);
  }

  private applyPositions(
    positions: Map<string, Placement>,
    fit?: Fit,
    travel?: number,
    /** Where cards with no place yet set off from, for a travel — see `relayout`'s `emergeFrom`. */
    origins?: ReadonlyMap<string, Point>,
  ): void {
    // Re-asserted over whatever the layout returned — see `pinnedIds`.
    for (const id of this.pinnedIds) {
      const at = positions.get(id);
      if (at && !at.fixed) positions.set(id, { ...at, fixed: true });
    }
    /*
      Folded-away cards lose the position the layout just gave them — see {@link setFolded}.

      Here rather than by asking the layout for less, because a layout is handed the whole graph on
      purpose: `manual` has to know what is on the canvas to park a new card clear of it, and a card
      that is merely hidden still occupies the space it will come back to. One left in mid-travel
      keeps the position {@link stepFold} is writing, or a fold would snap the moment anything else
      moved.
    */
    for (const id of this.fold.hidden) {
      /*
        Measured on the way out, where both the card and the fold that swallowed it still have a
        place — see `foldedOffset`. The only moment it is knowable, and only the first time.

        Measured for a card in mid-travel as well, which is why this comes before the `continue`: the
        travel ends in `stepFold`, which deletes the position without coming back through here, so a
        card that animated out would never have been measured at all — and then dragging the fold
        carried nothing, on the one path every real fold takes.
      */
      if (!this.foldedOffset.has(id)) {
        const at = positions.get(id);
        const owner = this.fold.owners.get(id);
        const root = owner ? positions.get(owner) : undefined;
        if (at && root) this.foldedOffset.set(id, { x: at.x - root.x, y: at.y - root.y });
      }
      if (this.foldAnim.has(id)) continue;
      positions.delete(id);
    }

    /*
      Where every card was standing a moment ago, which is the start of a travel and is knowable only
      here. One line below, the layout's answer has replaced it and "where did this come from" is gone
      — the same reason `setFolded` captures the positions before it recomputes the fold.
    */
    const before: ReadonlyMap<string, Placement> = origins?.size
      ? new Map([...origins, ...this.positions] as [string, Placement][])
      : this.positions;
    this.positions = positions;
    // A card that has gone — deleted, or folded away — takes its record of how it was drawn with it.
    this.travel.keepVisuals(this.positions);
    /*
      A card held by a rearranging drag is drawn under the pointer, and the place the layout just gave it is
      its ghost. Where the ghost is drawn right now is taken first, while the previous travel's clock still
      answers for it, so a ghost whose slot has moved travels there with the cards making room.
    */
    const held = this.arrangement?.at ? this.arrangement : null;
    const slot = held ? this.positions.get(held.id) : undefined;
    if (held && slot) {
      held.ghostFrom = this.ghostAt() ?? { x: slot.x, y: slot.y };
      held.slot = { x: slot.x, y: slot.y };
      this.positions.set(held.id, { ...slot, x: held.at!.x, y: held.at!.y });
    }

    /*
      The camera before the travel, and against where the layout actually put things.

      A fit computed from a travel's first frame frames the arrangement the cards are *leaving*, so a
      switch into a layout that needs more room would settle with half the graph off screen — and the
      reader would have watched it go there.
    */
    // Where the camera was before the fit, so it can travel with the cards. Captured whether or not a fit
    // happens, since that is only known after it.
    const cameraFrom = { ...this.viewport.get() };
    const fitted = fit ? this.fitToContent(fit) : false;
    if (fit && !fitted) this.pendingFit = true;

    /*
      Then the travel, which rewinds the moving cards to where they stood. Everything below derives from
      what is drawn, so it comes after: an index built from the destinations would leave every card
      pickable at a place it has not reached yet.
    */
    this.travel.start({
      before,
      positions: this.positions,
      asked: Math.max(0, travel ?? 0),
      now: Date.now(),
      // A folding card is moving on the fold's own clock, and a held one is where the pointer holds it.
      skip: (id) => this.foldAnim.has(id) || (id === this.arrangement?.id && !!this.arrangement.at),
      plan: () => this.planRoutes(),
    });
    // The camera goes with the cards, and a fit with no travel lands at once.
    if (fitted && this.travel.running) this.beginCameraTravel(cameraFrom);
    // Landed at once, the camera still moved: whoever reads the view region has to hear about it.
    else if (fitted) this.notify('viewport');
    this.reindex();
    this.routeEdges();
    this.notify('positions');
    if (this.travel.running && !this.travelTimer && !this.disposed) {
      this.travelTimer = setTimeout(() => this.stepTravel(), ANIM_TICK);
    }
  }

  /**
   * The positions handed to a layout as its warm start — with `fixed` meaning what the protocol says.
   *
   * `Placement.fixed` is documented as "the user pinned it and the layout must not move it", and every
   * deriving layout honours it: the deterministic ones through `keepFixed`, force through `fx`/`fy`.
   * But `manual` marks **every** position fixed, and is right to — on a canvas a coordinate *is* the
   * data, and a ticking layout must not move it.
   *
   * Those are two different meanings of one flag, and they collide the moment a reader switches from a
   * canvas to a tree: every card counted as pinned, so the new layout kept all of them and the switch
   * did nothing at all. Nothing about that is visible from inside either layout — each behaves exactly
   * as documented — so it can only be answered here, at the boundary that is the engine's.
   *
   * A pin is {@link pinnedIds}, written by `pin` and `setPinned` and by nothing else. The coordinate a
   * layout read out of the data is still handed over, because a warm start is the whole point of
   * `previous`; it simply stops claiming to be an instruction.
   */
  private warmStart(): ReadonlyMap<string, Placement> {
    const warm = new Map<string, Placement>();
    for (const [id, drawn] of this.positions) {
      /*
        Where a travelling card is going, not where it is drawn this frame. A layout that keeps a card's
        previous place — `manual` does, for a card it parked — re-run mid-travel by an unrelated refresh
        took the half-travelled point as that place, and the card stopped there: a note's opened blocks
        froze in a heap just off the note.
      */
      const at = this.travel.destination(id) ?? drawn;
      warm.set(id, this.pinnedIds.has(id) ? { x: at.x, y: at.y, fixed: true } : { x: at.x, y: at.y });
    }
    return warm;
  }

  /**
   * How every line's route parameters travel across this rearrangement — see `planRoute`.
   *
   * The start is what each line was last drawn with. The destination is the line routed for real against
   * where the layout has put the cards and the rules now in force, so the plan lands exactly on what the
   * ordinary routing answers once the travel ends. A line never drawn — one that has only just appeared —
   * belongs where it is put, and gets no plan.
   */
  private planRoutes(): Map<string, RoutePlan> {
    const plans = new Map<string, RoutePlan>();
    for (const edge of this.drawnEdges()) {
      const drawn = this.travel.drawnRoute(edge.id);
      if (!drawn) continue;
      const patch = this.edgePatch(edge.id);
      const { node: sourceId, loose: looseFrom } = endOf(patch, 'source', edge.source);
      const { node: targetId, loose: looseTo } = endOf(patch, 'target', edge.target);
      // A held card's lines run from its ghost, which travels on its own — see `ghostAt` — and need no plan.
      const held = this.arrangement?.at ? this.arrangement.id : null;
      if (held && (sourceId === held || targetId === held)) continue;
      const from = this.positions.get(sourceId);
      const to = this.positions.get(targetId);
      if (!from || !to) continue;
      const style = resolveStyle(edge, this.spec.edgeStyle);
      const route = this.routeOf(edge, patch, style);
      const ends = {
        source: across(from, route.shift?.source, route.anchors.source),
        target: across(to, route.shift?.target, route.anchors.target),
      };
      const destination = routeEdge(
        edge.id,
        ends.source,
        ends.target,
        route.curve,
        0,
        looseTo ? 0 : this.clearanceFor(this.store.node(targetId)),
        looseFrom ? 0 : this.clearanceFor(this.store.node(sourceId), 0),
        route.anchors,
        route.bend > 0 ? route.waypoints.map((point) => waypointToWorld(point, from, to)) : [],
      );
      const plan = planRoute({
        drawn,
        destination,
        centres: ends,
        loose: { source: !!looseFrom, target: !!looseTo },
        bend: { stored: route.waypoints.length > 0, wanted: route.bend },
      });
      if (plan) plans.set(edge.id, plan);
    }
    return plans;
  }

  /**
   * Send the camera back where it was, so it can travel to the fit rather than jumping to it.
   *
   * The fit has already been applied, which is what makes this possible at all: the viewport's own
   * `fit` answers with a camera rather than a number, so the only way to know where it lands is to let
   * it land and read it back.
   *
   * Nothing to do when the fit did not actually move the camera — switching between two arrangements
   * that happen to frame identically, which is common on a small graph.
   */
  private beginCameraTravel(from: { x: number; y: number; zoom: number }): void {
    const now = this.viewport.get();
    if (!this.travel.startCamera(from, { x: now.x, y: now.y, zoom: now.zoom })) return;
    this.context.trace?.('camera:travel', { from, to: { x: now.x, y: now.y, zoom: now.zoom } });
    this.lastTravelStep = Date.now();
    this.viewport.set({ x: from.x, y: from.y, zoom: from.zoom });
    this.notify('viewport');
  }

  /**
   * Stop the camera travelling, and leave it where it is.
   *
   * Called wherever the reader takes hold of the view — a pan, a zoom. Without it the tween keeps
   * writing the camera every frame and the gesture is fought for the rest of the travel, which reads as
   * a canvas that will not be moved rather than as two writers.
   */
  private stopCameraTravel(): void {
    if (this.travel.running) this.context.trace?.('camera:stop', {});
    this.travel.stopCamera();
  }

  /** For the trace's alarms only: when the last travel frame ran, and whether this travel has alarmed. */
  private lastTravelStep = 0;
  private travelAlarmed = false;

  /** How many placed cards have their centre inside the viewport — for the trace's alarms only. */
  private onScreenCount(): number {
    const { x, y, zoom, width, height } = this.viewport.get();
    let count = 0;
    for (const at of this.positions.values()) {
      const sx = at.x * zoom + x;
      const sy = at.y * zoom + y;
      if (sx > 0 && sx < width && sy > 0 && sy < height) count += 1;
    }
    return count;
  }

  /** One frame of the travel: cards, camera, shapes and lines, all on its one clock. */
  private stepTravel(): void {
    if (this.travelTimer) {
      clearTimeout(this.travelTimer);
      this.travelTimer = undefined;
    }
    const running = this.travel.step(Date.now(), this.positions);
    const camera = this.travel.cameraNow();
    if (camera) {
      const before = this.viewport.get();
      // An alarm for the trace: a camera that moves a third of the screen in one frame is a cut, not a travel.
      if (this.context.trace && Math.abs(camera.x - before.x) > before.width / 3) {
        this.context.trace('camera:jump', { from: { x: before.x, y: before.y }, to: camera });
      }
      this.viewport.set(camera);
      this.notify('viewport');
    }
    if (this.context.trace && this.positions.size) {
      /*
        Alarms for the trace, each once per travel. Most of the cards off screen is what a reader sees as the
        graph vanishing, whether or not one card is still in view; and a long gap between two frames is the
        main thread stalling, which a reader sees as the travel cut short, since the clock is the wall's.
      */
      const now = Date.now();
      const gap = this.lastTravelStep ? now - this.lastTravelStep : 0;
      this.lastTravelStep = now;
      if (gap > 120) this.context.trace('travel:stall', { gap, progress: this.travel.progress });
      const onScreen = this.onScreenCount();
      if (onScreen * 2 < this.positions.size && !this.travelAlarmed) {
        this.travelAlarmed = true;
        this.context.trace('travel:offscreen', {
          onScreen,
          of: this.positions.size,
          progress: this.travel.progress,
          camera: this.viewport.get(),
        });
      }
      if (!running) {
        this.context.trace('travel:done', { onScreen, of: this.positions.size });
        this.lastTravelStep = 0;
        this.travelAlarmed = false;
      }
    }
    // Before the reindex, because a card's hit area resolves from the same blended visual that is painted.
    this.reindex();
    this.routeEdges();
    this.notify('positions');
    if (running && !this.disposed) this.travelTimer = setTimeout(() => this.stepTravel(), ANIM_TICK);
    else this.travel.settle();
  }

  /**
   * Stop one card travelling, and leave it exactly where the hand is.
   *
   * Called wherever something *else* takes ownership of a position — a drag, a pin. Without it the
   * travel goes on rewriting the card every frame and the drag is fought for as long as it lasts,
   * which reads as a card that will not be picked up rather than as two writers.
   */
  private stopTravel(id: string): void {
    this.travel.release(id);
  }

  /**
   * How long the engine's own rearrangements take — see {@link selfTravel}.
   *
   * Set by the renderer, which is the only thing that can ask the browser whether the reader wants less
   * movement. Zero is the honest answer for both "nobody said" and "the reader asked for none".
   */
  setSelfTravel(ms: number): void {
    this.selfTravel = Math.max(0, ms || 0);
  }

  /**
   * How far to move a new arrangement so `steady` stays where it was — see {@link relayout}. Nothing
   * where there is no such node, where it was not placed before, or where the layout does not work
   * positions out.
   */
  private steadyShift(steady: string | undefined, next: Map<string, Placement>): Point | null {
    if (!steady || this.layout?.derivesPositions === false) return null;
    const before = this.positions.get(steady);
    const after = next.get(steady);
    if (!before || !after) return null;
    const shift = { x: before.x - after.x, y: before.y - after.y };
    return shift.x || shift.y ? shift : null;
  }

  /** Whether a travel is running — for a caller that should wait for the arrangement to settle. */
  isTravelling(): boolean {
    return this.travel.running;
  }

  /**
   * Areas of the arrangement the layout named, for the renderer to draw behind the nodes.
   *
   * Empty for every layout where a position says the whole of what was decided, which is most of them.
   * See `LayoutRegion`: a region is a caption on a part of the arrangement, not a node, so nothing
   * here is picked, selected, dragged or counted against the budget.
   */
  getLayoutRegions(): readonly LayoutRegion[] {
    return this.layoutRegions;
  }

  /** Recompute routes after a style change — `curve` decides the shape, so it decides the geometry. */
  refreshEdgeRoutes(): void {
    this.routeEdges();
    this.notify('positions');
  }

  /**
   * Rebuild the spatial index from the current positions.
   *
   * Every path that moves a node has to call this. Missing one does not fail loudly — the node paints
   * in its new place and stays *hittable in its old one*, so it silently stops responding to hover and
   * cannot be picked up again. That is invisible under a running force simulation, which reindexes on
   * the next tick anyway, and permanent under a layout that computes once.
   */
  private reindex(): void {
    this.index.rebuild(
      [...this.store.nodes()].flatMap((node) => {
        const position = this.positions.get(node.id);
        // A card in mid-fold is drawn and not picked. It is moving, it is on its way out or in, and a
        // press landing on it would grab a card that is not going to be there — or, worse, drag one
        // out of a fold it is halfway into.
        if (!position || this.foldAnim.has(node.id)) return [];
        return [{ id: node.id, x: position.x, y: position.y, ...this.hitArea(node) }];
      }),
    );
  }

  /**
   * How large a node is for picking, from the same style rules that draw it.
   *
   * Resolved here rather than passed in by the renderer because the engine owns hit-testing, and a
   * radius the renderer computed separately would drift from the one it paints. A fixed radius —
   * which this used to be — gives a 6px property node an 18px grab area that swallows its neighbours,
   * and a 28px type node one smaller than it looks.
   */
  /**
   * Fields drawn over a connection's own, by edge id.
   *
   * Routing is all it can affect, which is why this re-routes and does
   * not re-index — an edge is not in the spatial index; `hitTestEdge` measures the geometry.
   *
   * Two jobs, and they are the same job at different moments. While somebody drags an anchor around
   * a card's rim, the line has to follow the pointer — a preview that only appeared on release would
   * be asking people to guess. And after they let go, the write goes to a peer-to-peer data layer and
   * comes back through a subscription and a re-seed: without this the edge would snap to its derived
   * side for that whole round trip and then move again, which reads as the gesture having failed.
   */
  private edgeOverlay: ReadonlyMap<string, Record<string, GraphValue>> = new Map();

  setEdgeOverlay(overlay: ReadonlyMap<string, Record<string, GraphValue>>): void {
    this.edgeOverlay = overlay;
    this.routeEdges();
    this.notify('graph');
  }

  /**
   * The fields a gesture's own draft lays over this edge, if any — the draft alone, which is what a
   * renderer compares against its draft to know whether to hand it over again.
   */
  edgeOverlayFor(id: string): Record<string, GraphValue> | undefined {
    return this.edgeOverlay.get(id);
  }

  /**
   * Connections written and not yet seen come back — see {@link PendingEdges}.
   *
   * The host's to say, because only it knows what it wrote: a line somebody just drew, a connection
   * just deleted, an end just moved. Drawn at once rather than a round trip later, and dropped the
   * moment the host decides the data has caught up.
   */
  private pendingEdges: PendingEdges = NO_PENDING_EDGES;
  private pendingEdgesKey = '';

  setPendingEdges(pending: PendingEdges): void {
    // Compared by value: the renderer hands this over on every redraw, and each one notifies.
    const key = JSON.stringify([pending.added, [...pending.patches], [...pending.removed]]);
    if (key === this.pendingEdgesKey) return;
    this.pendingEdgesKey = key;
    this.pendingEdges = pending;
    this.routeEdges();
    this.notify('graph');
  }

  /**
   * Everything laid over one edge: the host's pending write, then a dropped tree card's new parent,
   * then a gesture's draft — the nearest to the reader's hand winning.
   */
  private edgePatch(id: string): Record<string, GraphValue> | undefined {
    const pending = this.pendingEdges.patches.get(id);
    const arranged = this.arrangedLines();
    const tree = arranged.patch?.[0] === id ? arranged.patch[1] : undefined;
    const draft = this.edgeOverlay.get(id);
    if (!pending && !tree && !draft) return undefined;
    return { ...pending, ...tree, ...draft };
  }

  /**
   * What a dropped tree card's line should be while the layout holds the card in its new place.
   *
   * The engine already holds the CARD there until the data agrees — see {@link arrangementSettled} —
   * but its line read its ends from the stored connection, so it ran from the old parent to the new
   * place for the whole round trip. The engine knows the answer the moment of the drop, which the
   * store cannot: the store learns what the card's connection is only by reading the tree, itself a
   * round trip. So the line is drawn from here — re-attached to the new parent, taken away for a card
   * dropped out of its tree, or made up for a card that had no parent before.
   */
  private arrangedLines(): { patch?: [string, Record<string, GraphValue>]; added?: GraphEdge; removed?: string } {
    const held = this.arrangement;
    const tree = this.hierarchy;
    if (!held || held.at || !held.to || !tree || this.arrangementSettled()) return {};
    const parentEdge = tree.parentEdges.get(held.id);
    const parent = held.to.parent;
    if (!parent) return parentEdge ? { removed: parentEdge } : {};
    if (parentEdge) return { patch: [parentEdge, { source: parent }] };
    return {
      added: {
        id: `${PENDING_EDGE_PREFIX}arranged:${held.id}`,
        source: parent,
        target: held.id,
        type: PENDING_EDGE_TYPE,
        data: this.spineData(),
      },
    };
  }

  /** The field a made-up tree line carries so the rules draw it as the spine the tree follows. */
  private spineData(): Record<string, GraphValue> {
    const spine = (this.spec.layout?.options as { spine?: { field?: unknown; value?: unknown } } | undefined)?.spine;
    const field = typeof spine?.field === 'string' && spine.field.startsWith('data.') ? spine.field.slice(5) : '';
    return field && spine?.value !== undefined ? { [field]: spine.value as GraphValue } : {};
  }

  /**
   * The lines to draw: the stored ones less any pending removal, plus lines written and not yet seen,
   * plus what a fold stands in with. What routing, travel planning and a renderer all walk, so they
   * cannot disagree about which lines exist. The layout does not — it reads the data, since a line
   * that is only a promise must not move cards.
   */
  drawnEdges(): GraphEdge[] {
    const arranged = this.arrangedLines();
    const hidden = this.pendingEdges.removed;
    const present = (edge: GraphEdge) => !!this.store.node(edge.source) && !!this.store.node(edge.target);
    return [
      ...[...this.store.edges()].filter((edge) => !hidden.has(edge.id) && edge.id !== arranged.removed),
      ...this.pendingEdges.added.filter(present),
      ...(arranged.added ? [arranged.added] : []),
      ...this.fold.bundles,
    ];
  }

  /**
   * Every boxed node's drawn size, for a layout that keeps boxes apart — see `LayoutInput.sizes`.
   * From `nodeVisual`, so the layout spaces exactly the box that is painted and picked.
   */
  private layoutSizes(): Map<string, { width: number; height: number }> {
    const sizes = new Map<string, { width: number; height: number }>();
    for (const node of this.store.nodes()) {
      const visual = nodeVisual(node, resolveStyle(node, this.spec.nodeStyle, NO_METRICS), NO_METRICS);
      if (visual.width && visual.height) sizes.set(node.id, { width: visual.width, height: visual.height });
    }
    return sizes;
  }

  /**
   * How a node is drawn — and, mid-rearrangement, how far between two answers it is.
   *
   * **Geometry comes from one function.** `nodeVisual` produces what is painted and what is picked, so
   * anything that changes the one has to change the other or a card is clicked where it no longer is.
   * The blend belongs here for the same reason: CSS cannot interpolate a polygon against a border
   * radius, nor two polygons of different point counts, so a card becoming a note cannot be eased by
   * the browser — and a renderer that eased it on its own would be easing the drawing away from the hit
   * area.
   *
   * One resolution per node per frame, blended mid-travel with how the card was drawn when the travel
   * started. Deliberately uncached: the rules are a handful of comparisons, and a cache keyed by node would
   * have to be invalidated by every metric and marker that can change what a card looks like.
   */
  private resolvedVisual(node: GraphNode, metrics: ReadonlyMap<string, ReadonlyMap<string, number>>) {
    return this.travel.visual(node.id, nodeVisual(node, resolveStyle(node, this.spec.nodeStyle, metrics), metrics));
  }

  /**
   * How a node should be drawn right now, blended if the arrangement is mid-change.
   *
   * What a renderer paints from. It resolves nothing about styling itself — see {@link resolvedVisual}
   * for why the engine owns this rather than the renderer.
   */
  visualOf(node: GraphNode): NodeVisual {
    const resolved = this.resolvedVisual(node, this.metrics);
    /*
      Under the node it is coming out of or going back into. A card stacks by when it arrived, so an
      opened card is drawn over its parent, and travelling in or out across it read as the parent being
      covered rather than as the card emerging from behind it.
    */
    const passing = this.passing.get(node.id);
    const parentNode = passing ? this.store.node(passing.node) : undefined;
    const visual = parentNode
      ? { ...resolved, z: (this.resolvedVisual(parentNode, this.metrics).z ?? 0) - 1 }
      : resolved;
    // Recorded here rather than in `resolvedVisual`, because this is the drawing path: the hit area
    // resolves from the same blend without metrics, and is not what anybody saw.
    this.travel.drewVisual(node.id, visual);
    return visual;
  }

  private hitArea(rawNode: GraphNode): {
    radius: number;
    halfWidth?: number;
    halfHeight?: number;
    shape?: CardShape;
    outline?: readonly (readonly [number, number])[];
    z?: number;
    passive?: boolean;
  } {
    // Resolved through `nodeVisual` — the same function the renderer paints from — rather than read
    // off the raw style rules. Deriving it separately is how a card ended up with an 18px hit spot in
    // the middle of a 170px box: a card sets `width`, never `size`, so the rule-reading version fell
    // through to its default and picked a dot.
    //
    // Metrics are deliberately not resolved here: they change what a node *means*, not where it is,
    // and a hit area that moved when a metric finished computing would be worse than a stale one.
    const visual = this.resolvedVisual(rawNode, NO_METRICS);
    // Stacking travels with the hit area so picking agrees with what is drawn in front.
    const z = {
      ...(visual.z !== undefined ? { z: visual.z } : {}),
      ...(visual.passive ? { passive: true } : {}),
    };
    if (visual.shape === 'chip' && visual.width && visual.height) {
      // A chip is a box, picked and met on its edges like a card's but with no cut outline.
      return { radius: visual.size, halfWidth: visual.width / 2, halfHeight: visual.height / 2, ...z };
    }
    if (visual.shape === 'card' && visual.width && visual.height) {
      // The outline comes with the box. Picking stays on the box deliberately — a forgiving hit area
      // is right, and a triangle whose corners could not be clicked would be a worse trade than a
      // line that met one — but routing wants the shape, which is what `cardShape` carries.
      return {
        radius: visual.size,
        halfWidth: visual.width / 2,
        halfHeight: visual.height / 2,
        shape: visual.cardShape,
        // Mid-morph the name is the shape the card is *becoming*, so the blend has to travel with it or
        // a line meets the note a triangle has not turned into yet. See `EdgeClearance.outline`.
        ...(visual.morph ? { outline: visual.morph.outline } : {}),
        ...z,
      };
    }
    // A few pixels of slack, so a mark is grabbable at its edge rather than only inside it.
    return { radius: visual.size + 4, ...z };
  }

  /**
   * A few pixels beyond the target's edge, so an arrowhead sits against it.
   *
   * A number for a round node and half-extents for a box, which is a real distinction rather than a
   * convenience: on a 45° approach a circle of radius r is r away and a square of half-extent r is
   * r√2, so treating every node as a box would push every diagonal arrow 40% too far out.
   */
  /**
   * How far short of a node's centre an edge stops — its hit area, plus a standoff.
   *
   * The standoff is for the end an arrowhead points at: the head lands on the node's edge and the
   * line stops before it, so the node is pointed *at* rather than run into. At the source there is
   * no head, so the same standoff was a line starting a few pixels clear of the card it leaves —
   * a gap that read as the line not being attached. Callers pass `0` for that end.
   */
  private clearanceFor(node: GraphNode | undefined, gap = 6): number | EdgeClearance {
    if (!node) return 14 + gap;
    const area = this.hitArea(node);
    /*
      Shrunk with a card that is folding away, so the line keeps meeting its edge all the way in.

      Held at full size the line stops where the card *used* to reach and the last frames read as a
      connection detaching from the thing it connects — the one part of the movement that would look
      broken rather than quick.
    */
    const scale = this.foldScale(node.id);
    if (area.halfWidth === undefined || area.halfHeight === undefined) return area.radius * scale + gap;
    // The standoff travels with the box rather than inside it: a shape cannot be inflated by adding
    // to its half-extents, since that moves its sides and its corners by different amounts.
    return {
      halfWidth: area.halfWidth * scale,
      halfHeight: area.halfHeight * scale,
      shape: area.shape,
      outline: area.outline,
      gap,
    };
  }

  /**
   * Work out where every edge runs, and cache the bounds picking rejects against.
   *
   * Grouped by endpoint pair first, so mutual and parallel edges fan apart instead of stacking into a
   * single line that understates the graph.
   */
  private routeEdges(): void {
    this.edgeGeometry = new Map();
    this.edgeBoxes = new Map();
    this.travel.beginRouting();

    /*
      The real lines, plus the ones standing in for what a fold hid.

      Routed together so a bundle fans apart from a real line between the same pair exactly as two
      real lines do, and stops short of a card the same way. Grouped with them rather than drawn on
      top, because a summary line that overlapped a claim would be indistinguishable from it.
    */
    for (const group of groupByEndpoints(this.drawnEdges()).values()) {
      const offsets = bowOffsets(group.length);
      group.forEach((edge, index) => {
        const patch = this.edgePatch(edge.id);
        /*
          An endpoint the overlay has moved — what a drag from one card to another previews with.

          `source`/`target` are reserved names in an edge overlay for exactly this: everything else in
          the patch is a data field routing reads, and these two say the line arrives somewhere else
          entirely. Held here rather than by editing the edge, because the claim has not changed yet:
          the store still says what it said, and a released drag whose write fails leaves nothing
          behind to undo.
        */
        /*
          Where each end routes to, which an overlay may have taken hold of — see `endOf`.

          A re-attachment being dragged moves the end to another node; a drag in open canvas holds it
          at a bare point, which is what makes dragging one *smooth*. A card has four sides and a
          canvas has however many cards, so an end that could only ever be on one of those moves in
          jumps however finely the pointer moves.
        */
        const { node: sourceId, loose: looseFrom } = endOf(patch, 'source', edge.source);
        const { node: targetId, loose: looseTo } = endOf(patch, 'target', edge.target);
        /*
          A card held by a rearranging drag is in two places: under the pointer, and in the gap the tree has
          made for it. Its lines belong to the second — they are what the drop will draw — so they run from the
          ghost, and its line to its present parent is not drawn at all: the ghost carries the line it would
          have instead, from whichever parent the drop would give it. See `getArrangePreview`.
        */
        const held = this.arrangement?.at ? this.arrangement.id : null;
        if (held && edge.id === this.hierarchy?.parentEdges.get(held)) return;
        const placed = (id: string) => (id === held ? (this.ghostAt() ?? undefined) : this.positions.get(id));
        const from = looseFrom ?? placed(sourceId);
        const to = looseTo ?? placed(targetId);
        if (!from || !to) return;
        const style = resolveStyle(edge, this.spec.edgeStyle);
        // Where a connection leaves and arrives, and what it is bent through, when somebody has said. Off
        // the edge's own data, so whatever loaded it decides — the canvas seed reads them from an
        // `EdgeRoute` — with any overlay in front, which is how a drag previews and how a write holds until
        // it lands. See `routeOf` for what the rules may override.
        const route = this.routeOf(edge, patch, style);
        // No node at a loose end, so nothing to stand off from: the line reaches the pointer itself.
        const targetNode = looseTo ? undefined : this.store.node(targetId);
        const sourceNode = looseFrom ? undefined : this.store.node(sourceId);
        /*
          Stop short of the node's *edge*, so an arrowhead lands on it rather than inside it or short
          of it. Measured from the same place the renderer gets its size, so the two cannot disagree.

          Per axis, not as a radius. A radius is half the node's largest dimension, which describes a
          circle drawn around a card — right on its long side and well outside it on its short one.
          Narrowing a wide card left every arrow stopping where the old width used to be, with a gap
          no re-read could close, because the geometry was doing exactly what it had been told.

          *Where* on the node it lands is still the route's decision, not this one: a curve that
          arrives along an axis does not meet the node where the straight line between centres would.

          Both ends, so an edge is the segment *between* two shapes. It used to start at the source's
          centre and be covered by whatever was painted over it, which is invisible under an opaque
          card and wrong under everything else — a translucent one has a line running through its
          text, and a round node has one crossing it.
        */
        const start = across(from, route.shift?.source, route.anchors.source);
        const end = across(to, route.shift?.target, route.anchors.target);
        const routeThrough = (waypoints: Point[]) =>
          routeEdge(
            edge.id,
            start,
            end,
            route.curve,
            offsets[index],
            // A loose end stands off nothing — the point IS the end, so any clearance would leave the
            // line trailing the cursor by a gap that reads as lag.
            looseTo ? 0 : this.clearanceFor(targetNode),
            // No standoff where the line leaves: it should touch the card it comes from.
            looseFrom ? 0 : this.clearanceFor(sourceNode, 0),
            // A loose end has no side, whatever the fields still say: the end is a point, and pinning
            // it to an axis would send the line off north from wherever the cursor happens to be.
            {
              source: looseFrom ? undefined : route.anchors.source,
              target: looseTo ? undefined : route.anchors.target,
            },
            waypoints,
            // Mid-travel, how far round each end has swept. A direction rather than a side, so the attach
            // point walks the card's outline and the arrowhead keeps pointing at its centre.
            this.travel.facing(edge.id),
          );
        /*
          How much of the stored bend to draw. All or none is one route — every edge nobody bent, and every
          bent one at rest. Part of it, mid-travel, blends the edge's two routes, with and without its
          points, both routed against this frame's positions and facings — see `blendRoutes`.
        */
        const bend = route.waypoints.length ? this.travel.bend(edge.id, route.bend) : 0;
        // Stored in the edge's own frame, so a bend keeps its proportions when either card moves — see
        // `EdgeWaypoint`. Converted here, where both centres are in hand.
        const bentThrough = () => route.waypoints.map((point) => waypointToWorld(point, from, to));
        const drawn =
          bend >= 1
            ? routeThrough(bentThrough())
            : bend <= 0
              ? routeThrough([])
              : blendRoutes(routeThrough([]), routeThrough(bentThrough()), bend);
        this.edgeGeometry.set(edge.id, drawn);
        // What this line was routed with, which its next travel starts from once it has been drawn.
        this.travel.routed(edge.id, {
          source: looseFrom ? undefined : Math.atan2(drawn.from.y - start.y, drawn.from.x - start.x),
          target: looseTo ? undefined : Math.atan2(drawn.to.y - end.y, drawn.to.x - end.x),
          bend,
        });
        /*
          A bundle is drawn and not picked.

          It stands for several connections at once, so there is nothing for a click to open: picking
          one would have to answer "which claim is this?" with one of them, which is a lie an
          interface would then act on. No bounds means no hit, and the cards at either end are still
          there to be clicked.
        */
        // A line with no record behind it yet has nothing a press could open, so it is not pickable.
        if (edge.type !== FOLD_BUNDLE && edge.type !== PENDING_EDGE_TYPE)
          this.edgeBoxes.set(edge.id, edgeBounds(drawn));
      });
    }
  }

  /**
   * What an edge carries about its own route, and how much of it the rules let through.
   *
   * The anchors are the edge's own unless `ignoreRoute` says to use the rules' instead. The stored bend is
   * always read, and the rules decide only how much of it to draw — all or none — because a bend going
   * away has to be drawn going away. Shared by routing and {@link planRoutes}, so the two cannot disagree
   * about a line's destination.
   */
  private routeOf(
    edge: GraphEdge,
    patch: Record<string, GraphValue> | undefined,
    style: EdgeStyle,
  ): {
    anchors: EdgeAnchors;
    waypoints: EdgeWaypoint[];
    bend: number;
    curve: ReturnType<typeof normaliseCurve>;
    shift?: LayoutRoute['shift'];
  } {
    const data = { ...edge.data, ...patch };
    const ignore = style.ignoreRoute === true;
    const curve = normaliseCurve(style.curve);
    /*
      On a canvas, a line to a card coming out of a node or going back in holds the sides it will meet
      at where the card stands — the parent's side facing it, and the card's facing back — for the whole
      move. Left free it was routed from wherever the card was that frame, which starts inside the
      parent: a property heading left left from the parent's top or bottom and swung round to its side.
      In a tree such a line is not drawn while the card moves (`hidesLinesTo`) and keeps its own sides,
      so that it reappears where it belongs rather than sweeping there.
    */
    const moving = this.layout?.derivesPositions === false ? this.passingSides(edge) : undefined;
    if (moving) return { anchors: moving, waypoints: [], bend: 0, curve };
    // The layout's route is behind both a rule's anchors and the edge's own.
    const route = this.layoutRoutes.get(edge.id);
    const anchors = anchorsOf(ignore ? undefined : data, {
      source: style.sourceAnchor ?? route?.source,
      target: style.targetAnchor ?? route?.target,
    });
    const stored = waypointsOf(data);
    const from = this.positions.get(edge.source);
    const to = this.positions.get(edge.target);
    if (!stored.length && route?.through && from && to) {
      const waypoints = route.through.map((point) => waypointFromWorld(point, from, to));
      // Drawn leg by leg: a spline through the layout's points would swing back over what they steer round.
      return { anchors, waypoints, bend: 1, curve: 'straight', shift: route.shift };
    }
    return { anchors, waypoints: stored, bend: ignore ? 0 : 1, curve, ...(route?.shift ? { shift: route.shift } : {}) };
  }

  /**
   * The edge nearest a point, within a tolerance — the engine's answer to what used to be
   * `pointer-events: stroke` on an SVG path.
   *
   * A linear scan with bounds rejection rather than a spatial structure: edges are re-routed on every
   * position change, so an index would be rebuilt as often as it is queried, and picking happens on a
   * click rather than per frame. If a graph ever holds enough edges for this to show up, the grid the
   * nodes use is the shape to copy.
   */
  hitTestEdge(at: Point, tolerance = 8): string | null {
    let nearestId: string | null = null;
    let nearest = tolerance;

    for (const [id, box] of this.edgeBoxes) {
      if (
        at.x < box.minX - tolerance ||
        at.x > box.maxX + tolerance ||
        at.y < box.minY - tolerance ||
        at.y > box.maxY + tolerance
      ) {
        continue;
      }
      const geometry = this.edgeGeometry.get(id);
      if (!geometry) continue;
      const distance = distanceToEdge(at, geometry);
      if (distance <= nearest) {
        nearest = distance;
        nearestId = id;
      }
    }
    return nearestId;
  }

  /**
   * What a fit frames when the layout named no frame: a little room round every placed node's centre.
   *
   * A graph that states its own `fitMargin` is framed by what is drawn instead: each node's box — a chip
   * as wide as its label, a card its size — and the regions the layout drew, so a hull or a band is not
   * cut at the edge. Only then, because the default margin already leaves room for a card's overhang,
   * and counting the box as well would open every canvas of cards smaller.
   */
  private contentBounds() {
    if (this.spec.fitMargin === undefined)
      return boundsOf([...this.positions.values()].map((p) => ({ ...p, radius: 30 })));
    const sizes = this.layoutSizes();
    const points: (Point & { radius: number })[] = [];
    for (const [id, at] of this.positions) {
      const size = sizes.get(id);
      if (!size) points.push({ x: at.x, y: at.y, radius: 30 });
      else
        points.push(
          { x: at.x - size.width / 2, y: at.y - size.height / 2, radius: 0 },
          { x: at.x + size.width / 2, y: at.y + size.height / 2, radius: 0 },
        );
    }
    // A caption sits above its region, so the room above counts too.
    for (const region of this.layoutRegions)
      points.push(
        { x: region.bounds.minX, y: region.bounds.minY - 16, radius: 0 },
        { x: region.bounds.maxX, y: region.bounds.maxY, radius: 0 },
      );
    return boundsOf(points);
  }

  /**
   * Frame everything currently placed — or, with `'contain'`, centre it without zooming in. Nothing to
   * frame is not a failure — it is an empty graph. A layout that names its own frame is fitted to it.
   */
  private fitToContent(mode: Fit = true): boolean {
    const frame = mode === 'contain' ? undefined : this.layoutFrame;
    const bounds = frame?.bounds ?? this.contentBounds();
    if (!bounds) return false;
    const { width, height } = this.viewport.get();
    if (!width || !height) return false;
    const margin = this.spec.fitMargin;
    if (mode === 'contain') this.viewport.contain(bounds, margin);
    else if (frame) this.viewport.fit(bounds, margin ?? FRAME_MARGIN, frame.minZoom, frame.anchor);
    else this.viewport.fit(bounds, margin);
    return true;
  }

  /**
   * Tell the engine how large its surface is.
   *
   * More than a setter: the first fit is requested during `start()`, which runs before any renderer
   * has had a chance to measure itself, and `Viewport.fit` cannot frame content into a zero-sized
   * box. So a fit asked for too early is remembered and applied here, the moment there is a viewport
   * to fit into. Without this the camera stays at the origin and a graph laid out from `0,0` — every
   * deterministic layout — sits in the top-left corner with half of it off-screen.
   */
  resize(width: number, height: number): void {
    const previous = this.viewport.get();
    this.context.trace?.('resize', { width, height, pendingFit: this.pendingFit, travelling: this.travel.running });
    const selected = this.selectedBox();
    const wasInView = !!selected && this.shortfall(selected).every((by) => by === 0);
    this.viewport.resize(width, height);
    if (!width || !height) return;

    if (this.pendingFit) {
      if (this.fitToContent()) this.pendingFit = false;
      this.notify('viewport');
      return;
    }
    // Growing from nothing is a first measurement, not a resize — anything already placed was laid
    // out against a guess, so it is worth re-framing rather than leaving off-centre.
    if (!previous.width || !previous.height) {
      this.fitToContent();
    } else if (wasInView) {
      // A panel opening beside the graph takes part of it away. What was selected and in view stays there.
      const [x, y] = this.shortfall(this.selectedBox()!);
      if (x || y) this.viewport.pan(x, y);
    }
    this.notify('viewport');
  }

  /** The selected node's box on screen, where one is selected and placed. */
  private selectedBox(): { minX: number; minY: number; maxX: number; maxY: number } | undefined {
    const [id] = this.getSelection();
    const node = id === undefined ? undefined : this.store.node(id);
    const at = id === undefined ? undefined : this.positions.get(id);
    if (!node || !at) return undefined;
    const { width = 0, height = 0 } = this.visualOf(node);
    const { zoom } = this.viewport.get();
    const centre = this.viewport.toScreen(at);
    return {
      minX: centre.x - (width * zoom) / 2,
      minY: centre.y - (height * zoom) / 2,
      maxX: centre.x + (width * zoom) / 2,
      maxY: centre.y + (height * zoom) / 2,
    };
  }

  /** How far a screen box has to move, per axis, to be inside the part of the canvas in view. */
  private shortfall(box: { minX: number; minY: number; maxX: number; maxY: number }): [number, number] {
    const clear = this.viewport.visibleRect();
    // Past the far edge first, then back where that would push the near edge out.
    const axis = (min: number, max: number, from: number, size: number) => {
      const back = Math.min(0, from + size - FRAME_MARGIN - max);
      return back + Math.max(0, from + FRAME_MARGIN - (min + back));
    };
    return [axis(box.minX, box.maxX, clear.x, clear.width), axis(box.minY, box.maxY, clear.y, clear.height)];
  }

  /**
   * Recompute hit areas after a style change.
   *
   * Public because the radius comes from `nodeStyle`, and a renderer may change styling without
   * anything moving — at which point the index is holding areas sized by the old rules.
   *
   * Either order with `relayout` is fine: a travel starts from what was drawn, which neither call changes.
   */
  refreshHitAreas(): void {
    this.recomputeMetrics();
    this.reindex();
    // Node size decides where an edge stops, and the edge's own shape decides how it gets there, so a
    // restyle moves the routes too.
    this.routeEdges();
    // And has to say so. Without this the new geometry sat in the map unpainted until something else
    // happened to notify — dragging a node, usually — so changing an edge's shape appeared to do
    // nothing until you touched the graph, and then applied retroactively.
    this.notify('positions');
  }

  /** Frame the graph now, or as soon as there is a surface to frame it into. */
  fit(): void {
    if (!this.fitToContent()) this.pendingFit = true;
    else this.notify('viewport');
  }

  /**
   * Frame one world rectangle — what following somebody else's view does.
   *
   * Distinct from {@link fit}, which frames the *content*: this frames a region somebody named, which
   * may be empty canvas, and does so with no margin. A margin here would be a follower seeing
   * slightly less than the driver at every hop, and the region is already what the driver could see
   * rather than the extent of anything.
   *
   * Does nothing before there is a surface to frame into, and deliberately does not remember the
   * request the way `fit` does: a view somebody was sharing a moment ago is not worth applying once a
   * box finally exists, by which time they have moved.
   */
  frame(region: { x: number; y: number; width: number; height: number }): void {
    const { width, height } = this.viewport.get();
    if (!width || !height) return;
    this.context.trace?.('camera:frame', { region, travelling: this.travel.running });
    this.viewport.frameRegion(region);
    this.notify('viewport');
  }

  /**
   * Parent → children, for layouts that place children inside a parent's region.
   *
   * Derived from the expansion tree rather than from the data: what *contains* what on screen is a
   * question about how the user opened things, and two graphs over the same data can legitimately
   * nest differently.
   */
  private containment(): Map<string, string[]> {
    const result = new Map<string, string[]>();
    for (const parent of this.expansion.expandedIds()) {
      const children = this.store.neighbours(parent, 'out');
      if (children.length) result.set(parent, children);
    }
    return result;
  }

  /**
   * Whether the user may move nodes.
   *
   * Scene state, not a spec field: a template says whether a graph is draggable at all by listing
   * `drag-node`, and this is the viewer saying "not right now" about a graph that is. Two different
   * questions, and collapsing them would mean a lock that a template could not offer without also
   * being able to take dragging away permanently.
   */
  isLocked(): boolean {
    return this.locked;
  }

  setLocked(locked: boolean): void {
    if (this.locked === locked) return;
    this.locked = locked;
    this.notify('status');
  }

  /**
   * Whether being pinned means anything on this graph.
   *
   * False under a layout that reads positions from the data, where every node is placed and none is
   * held against anything — so a renderer marking pinned nodes marks all of them.
   */
  pinningIsMeaningful(): boolean {
    return this.layout?.derivesPositions !== false;
  }

  isPinned(id: string): boolean {
    return this.pinnedIds.has(id) || this.positions.get(id)?.fixed === true;
  }

  /**
   * Hold nodes where they are, or release them back to the layout.
   *
   * Batched, because pinning a selection of forty nodes one at a time would reindex and re-route
   * every edge forty times — `positionsChanged` is not cheap and it is the same work each time.
   */
  setPinned(ids: readonly string[], pinned: boolean): void {
    let changed = false;
    for (const id of ids) {
      const at = this.positions.get(id);
      if (!at) continue;
      // Held or released, the layout's travel is no longer the authority on where this card is.
      this.stopTravel(id);
      if (pinned) {
        // Pinned by a drop already: now the reader's own, which is kept through a change of layout. Asked
        // of the pins themselves rather than `isPinned`, which a canvas answers yes for every card.
        if (this.pinnedIds.has(id)) {
          this.droppedPins.delete(id);
          continue;
        }
        this.pinnedIds.add(id);
        this.positions.set(id, { x: at.x, y: at.y, fixed: true });
        this.layout?.fix?.(id, { x: at.x, y: at.y });
      } else {
        if (!this.isPinned(id)) continue;
        this.pinnedIds.delete(id);
        this.droppedPins.delete(id);
        this.positions.set(id, { x: at.x, y: at.y });
        this.layout?.fix?.(id, null);
      }
      changed = true;
    }
    if (!changed) return;
    this.positionsChanged();
    // Releasing especially: a node handed back to the layout should be drawn into place, not left
    // sitting where it was let go — which for a layout that computes once means running it again.
    this.resumeLayout(!pinned);
  }

  /**
   * Pins a gesture left behind — a card dropped where it was dragged — as opposed to pins the reader
   * asked for through `setPinned`. Kept apart because only these are inert on a canvas and wrong in a
   * tree; see the note where a layout swap lets them go.
   */
  private droppedPins = new Set<string>();

  pin(id: string, at: Point | null): void {
    // Whoever is pinning owns this card's position now — see {@link stopTravel}.
    this.stopTravel(id);
    if (at) {
      if (!this.pinnedIds.has(id)) this.droppedPins.add(id);
      this.pinnedIds.add(id);
      this.positions.set(id, { ...at, fixed: true });
    } else {
      this.pinnedIds.delete(id);
      this.droppedPins.delete(id);
      const existing = this.positions.get(id);
      if (existing) this.positions.set(id, { x: existing.x, y: existing.y });
    }
    this.layout?.fix?.(id, at);
    this.positionsChanged();
    this.resumeLayout(at === null);
  }

  /**
   * Ask a settled layout for more frames, after something gave it a reason to move.
   *
   * A force simulation re-energises itself when a node is held or released — that is what makes the
   * rest of the graph flow around the one you are dragging. But the engine stops polling once a layout
   * reports itself settled, so the reheat went nowhere: the dragged node moved and nothing else
   * responded, which makes a force layout look like a deterministic one and makes pinning look like it
   * does nothing at all.
   *
   * Costs nothing for a layout that computes in one pass — `tick` is absent, the first poll returns
   * undefined, and polling stops again.
   */
  private resumeLayout(released = false): void {
    if (this.layout?.tick) {
      this.scheduleTick();
      return;
    }
    /*
      A layout that computes once has no frames to resume into, so a node handed back to it stays
      exactly where the hand let go — which on a tree is a card sitting in open space with the
      arrangement broken around it, and is precisely what "released back to the layout" must not mean.
      The comment on `setPinned` has always claimed this happens; for a deterministic layout it did not.

      Only on a **release**. `pin` is called on every frame of a drag, so re-deriving there would lay the
      whole graph out per pointer move — and worse, the siblings would shuffle under the card being
      dragged, which is a feature to build deliberately rather than a side effect to discover.

      And only where the layout derives positions at all: on a canvas a coordinate is the data, so
      re-running `manual` would put the card back where its placement still says it is and undo the drop
      a frame before the write lands.
    */
    if (released && this.layout?.derivesPositions !== false) this.relayout({ travel: this.selfTravel });
  }

  /**
   * Everything that must happen when a node moves, in one place.
   *
   * There are two consumers of a position — the spatial index and the edge routes — and both fail
   * silently when they are missed. A stale index leaves a dragged node hittable where it *started*;
   * stale routes leave its edges drawn and picked where they used to run. Both self-heal under a
   * ticking layout, which makes them look intermittent, and are permanent under one that computes
   * once. `pin` originally updated only the first, which is exactly the bug this consolidates away.
   */
  private positionsChanged(): void {
    this.reindex();
    this.routeEdges();
    this.notify('positions');
  }

  // ─── Selection ───────────────────────────────────────────────────────────────

  /**
   * What is selected now.
   *
   * **Silent when nothing changed**, which stopped being a nicety the moment a marquee existed. A
   * sweep recomputes the selection on every pointer move — that is what makes rings appear under the
   * rectangle as it grows — so a hundred moves over empty canvas used to be a hundred
   * `selectionChange` events carrying the same empty list. The workshop's canvas mirrors its
   * selection into the address, so those were a hundred `replaceState` calls a frame apart for a
   * selection that never moved.
   *
   * Compared by membership rather than by order: the set is unordered, and a comparison that read
   * the two arrays positionally would call an unchanged selection changed whenever the same ids came
   * back in a different sequence.
   */
  select(ids: string[], mode: 'replace' | 'add' | 'toggle' = 'replace'): void {
    const before = this.selected;
    const next = mode === 'replace' ? new Set(ids) : new Set(before);
    if (mode !== 'replace') {
      for (const id of ids) {
        if (mode === 'toggle' && next.has(id)) next.delete(id);
        else next.add(id);
      }
    }

    /*
      An open route closes whatever the selection does, so this is decided before the early return:
      clicking a card that is already the only one selected still has to put a line's handles away.
      See `selectEdge`.
    */
    const closedRoute = this.selectedEdge !== null;
    this.selectedEdge = null;

    const same = next.size === before.size && [...next].every((id) => before.has(id));
    if (same) {
      // The set is unchanged, so there is no `selectionChange` to report — but a route that just
      // closed is a visible change and the renderer has to hear about it.
      if (closedRoute) this.notify('selection');
      return;
    }

    this.selected = next;
    this.emit({ type: 'selectionChange', ids: [...this.selected] });
    this.notify('selection');
  }

  // ─── Behaviour plumbing ──────────────────────────────────────────────────────

  /** The narrow surface a behaviour is given. Screen↔world lives here so behaviours never do maths. */
  behaviourContext(): BehaviourContext {
    return {
      hitTest: (at) => this.index.hitTest(at),
      hitTestEdge: (at, tolerance) => this.hitTestEdge(at, tolerance),
      regionAt: (at) => {
        // Last one wins, so a region declared later sits in front — the same rule a style rule cascade
        // follows, and the only sensible answer for a point two regions both claim.
        let found: string | null = null;
        for (const region of this.layoutRegions) {
          const { minX, minY, maxX, maxY } = region.bounds;
          if (at.x >= minX && at.x <= maxX && at.y >= minY && at.y <= maxY) found = region.id;
        }
        return found;
      },
      select: (ids, mode) => this.select(ids, mode),
      selection: () => this.getSelection(),
      locked: () => this.locked,
      expand: (id, direction) => void this.expand(id, direction),
      collapse: (id) => this.collapse(id),
      pin: (id, at) => this.pin(id, at),
      positionOf: (id) => {
        const at = this.positions.get(id);
        return at ? { x: at.x, y: at.y } : null;
      },
      pan: (dx, dy) => {
        // The reader owns the view now — see {@link stopCameraTravel}.
        this.stopCameraTravel();
        this.viewport.pan(dx, dy);
        this.notify('viewport');
      },
      zoomAt: (at, factor) => {
        this.stopCameraTravel();
        this.viewport.zoomAt(at, factor);
        this.notify('viewport');
      },
      toWorld: (at) => this.viewport.toWorld(at),
      toScreen: (at) => this.viewport.toScreen(at),
      drawConnection: (from, to) => this.drawConnection(from, to),
      drawMarquee: (bounds) => this.drawMarquee(bounds),
      hierarchy: () => this.hierarchy,
      boundsOf: (id) => {
        const node = this.store.node(id);
        const at = this.positions.get(id);
        if (!node || !at) return null;
        const area = this.hitArea(node);
        const halfWidth = area.halfWidth ?? area.radius;
        const halfHeight = area.halfHeight ?? area.radius;
        return { minX: at.x - halfWidth, minY: at.y - halfHeight, maxX: at.x + halfWidth, maxY: at.y + halfHeight };
      },
      edgeOf: (id) => this.store.edge(id) ?? null,
      placesOf: (id, places) => this.placesOf(id, places),
      arrange: (state) => this.arrange(state),
      /*
        Folded cards are not in the index, so a sweep cannot catch what a fold is hiding — which is
        the right answer and worth saying out loud: a card nobody can see must not end up in a
        selection they are about to delete.
      */
      within: (bounds) => this.index.within(bounds, true),
      selectEdge: (id) => this.selectEdge(id),
      emit: (event) => this.emit(event),
    };
  }

  /**
   * The line currently being drawn, or null.
   *
   * Read by the renderer each frame of a connect gesture. Not an edge in the store, deliberately:
   * it stands for nothing yet, it must not be hit-tested, counted against the budget or seen by a
   * metric — and putting it there would mean every one of those had to learn to skip it.
   *
   * It *is* routed, through the same `routeEdge` a real edge goes through, because the preview's job
   * is to show the edge it is proposing. It was two raw points drawn as a straight segment, so the
   * line changed shape at the exact moment of commitment: a straight line became an S-curve, which is
   * a jump at the one instant somebody is deciding whether the gesture did what they wanted.
   *
   * ## Over a card, it ends on that card
   *
   * Once the pointer is over something this drag could connect to, the far end stops being the
   * pointer and becomes the target — routed to its centre with its own clearance, which is exactly
   * what a real edge does, so the preview and the edge that lands are the same drawing. Without it
   * the arrowhead sat wherever the cursor happened to be, usually somewhere inside the card, and read
   * as pointing at its middle.
   *
   * Which card is `connectionTarget`'s decision and nobody else's — the same rule the release uses to
   * decide what is connected and the renderer uses to decide what to mark. A line that snapped to a
   * card the drop then refused would be worse than one that never snapped.
   *
   * Over empty canvas, or back over the card it came from, the far end is the pointer again and there
   * is no target clearance: a pointer is not a shape to stop short of, and a clearance there would
   * leave the arrowhead hanging a node's width from the cursor.
   *
   * **No offset**, either way. Bowing apart from a mutual pair is a question about two edges that
   * both exist, and this one does not exist yet.
   *
   * The style is resolved against a placeholder edge, so a rule with no `when` applies and one that
   * matches on a type or a property does not. That is the right answer either way: what a connection
   * with nothing said about it yet would be drawn as.
   */
  getPendingConnection(): EdgeGeometry | null {
    if (!this.pendingConnection) return null;
    const from = this.positions.get(this.pendingConnection.from);
    if (!from) return null;
    const source = this.store.node(this.pendingConnection.from);
    const style = resolveStyle(
      { id: PENDING_EDGE_ID, source: this.pendingConnection.from, target: '', type: '' },
      this.spec.edgeStyle,
    );
    const target = connectionTarget(this.index.hitTest(this.pendingConnection.to)[0], this.pendingConnection.from);
    const landing = target ? this.positions.get(target) : undefined;
    return routeEdge(
      PENDING_EDGE_ID,
      { x: from.x, y: from.y },
      landing ? { x: landing.x, y: landing.y } : this.pendingConnection.to,
      normaliseCurve(style.curve),
      0,
      landing ? this.clearanceFor(this.store.node(target!)) : 0,
      // The gesture's line leaves its card the way a finished edge does — touching it.
      this.clearanceFor(source, 0),
    );
  }

  /**
   * A card held by a rearranging drag, for the renderer: where its ghost is and what it looks like, and the
   * line the drop would give it — or null when nothing is held.
   *
   * The ghost is the empty place the tree has made, drawn where the layout put the held card. The line runs
   * to it from the parent the drop would give it, routed like a real edge against the ghost's own outline,
   * and drawn as a proposal the way the connect gesture's line is — see {@link getPendingConnection}. The
   * card's real line to its present parent is not drawn while it is held, so the two never disagree.
   *
   * `change` is false where the drop would change nothing — the card is over its own place, off the tree, or
   * `refused` says why the move would be turned down. The renderer draws that as quietly as it can, because
   * "nothing will happen" must not look like one more destination.
   */
  getArrangePreview(): {
    id: string;
    at: Point;
    visual: NodeVisual;
    line: EdgeGeometry | null;
    change: boolean;
    refused?: string;
  } | null {
    const held = this.arrangement;
    const at = this.ghostAt();
    const node = held ? this.store.node(held.id) : undefined;
    if (!held || !at || !node) return null;
    const parent = held.to ? held.to.parent : (this.hierarchy?.parents.get(held.id) ?? null);
    const parentAt = parent ? this.positions.get(parent) : undefined;
    const parentNode = parent ? this.store.node(parent) : undefined;
    let line: EdgeGeometry | null = null;
    if (parent && parentAt && parentNode) {
      // What a connection with nothing said about it would be drawn as — the tree's own rule, for one.
      const style = resolveStyle(
        { id: ARRANGE_EDGE_ID, source: parent, target: held.id, type: '' },
        this.spec.edgeStyle,
      );
      line = routeEdge(
        ARRANGE_EDGE_ID,
        { x: parentAt.x, y: parentAt.y },
        at,
        normaliseCurve(style.curve),
        0,
        this.clearanceFor(node),
        this.clearanceFor(parentNode, 0),
        anchorsOf(undefined, { source: style.sourceAnchor, target: style.targetAnchor }),
      );
    }
    return {
      id: held.id,
      at,
      visual: this.resolvedVisual(node, this.metrics),
      line,
      change: held.to !== null,
      ...(held.refused ? { refused: held.refused } : {}),
    };
  }

  /**
   * Where a card would land at each of these places — see `BehaviourContext.placesOf`.
   *
   * A fresh layout instance rather than the live one, so asking cannot disturb whatever the live one holds
   * between runs — a simulation's velocities, a warm start. Nothing is applied or drawn.
   */
  private placesOf(id: string, places: readonly NonNullable<ArrangeState['to']>[]): (Point | null)[] {
    const spec = this.spec.layout ?? { type: 'force' };
    const layout = places.length ? this.registry.layout(spec.type, spec.options) : undefined;
    if (!layout) return places.map(() => null);
    const nodes = [...this.store.nodes()];
    const edges = [...this.store.edges()];
    const containment = this.containment();
    const sizes = this.layoutSizes();
    const { width, height } = this.viewport.get();
    const answers = places.map((place) => {
      const at = layout
        .init({
          nodes,
          edges,
          containment,
          viewport: { width: width || 800, height: height || 600 },
          sizes,
          arranging: { id, parent: place.parent, ...(place.index === undefined ? {} : { index: place.index }) },
        })
        .positions.get(id);
      return at ? { x: at.x, y: at.y } : null;
    });
    layout.stop?.();
    return answers;
  }

  /** The card a rearranging drag is holding under the pointer, if any. */
  heldCard(): string | null {
    return this.arrangement?.at ? this.arrangement.id : null;
  }

  /**
   * Hold, move or let go of a card for a rearranging gesture — see `ArrangeState`.
   *
   * Laid out again only when where the drop would put it changes. Between those, only the pointer is moving,
   * and the card follows it without anything else being asked. Let go with somewhere to go, the card travels
   * into its place and is held there until the data agrees; let go with nowhere, it travels home.
   */
  private arrange(state: ArrangeState | null): void {
    if (this.arrangeTimer) clearTimeout(this.arrangeTimer);
    this.arrangeTimer = undefined;
    const previous = this.arrangement;
    if (!state) {
      if (!previous) return;
      this.arrangement = null;
      this.relayout({ travel: this.arrangeTravel() });
      return;
    }
    // Whoever holds a card owns its position — see `stopTravel`.
    if (previous?.id !== state.id) this.stopTravel(state.id);
    const same = previous?.id === state.id && sameArrangeTo(previous.to, state.to);
    this.arrangement = {
      ...(previous?.id === state.id ? previous : {}),
      id: state.id,
      at: state.at,
      to: state.to,
      refused: state.refused,
    };
    if (same && state.at && previous?.at) {
      const placed = this.positions.get(state.id);
      if (placed) this.positions.set(state.id, { ...placed, x: state.at.x, y: state.at.y });
      this.positionsChanged();
      return;
    }
    this.relayout({ travel: this.arrangeTravel() });
    if (!state.at && this.arrangement) {
      this.arrangeTimer = setTimeout(() => {
        this.arrangeTimer = undefined;
        if (!this.arrangement || this.arrangement.at) return;
        this.arrangement = null;
        this.relayout({ travel: this.arrangeTravel() });
      }, ARRANGE_SETTLE_MS);
    }
  }

  /** Whether the data now says what a dropped card is being held at — see {@link arrangement}. */
  private arrangementSettled(): boolean {
    const held = this.arrangement;
    const tree = this.hierarchy;
    if (!held?.to || !tree) return true;
    const parent = tree.parents.get(held.id) ?? null;
    if (parent !== held.to.parent) return false;
    if (!parent || held.to.index === undefined) return true;
    return (tree.children.get(parent) ?? []).indexOf(held.id) === held.to.index;
  }

  private endArrangement(): void {
    this.arrangement = null;
    if (this.arrangeTimer) clearTimeout(this.arrangeTimer);
    this.arrangeTimer = undefined;
  }

  /** Where a held card's ghost is drawn this frame: travelling to its slot with the cards making room for it. */
  private ghostAt(): Point | null {
    const held = this.arrangement;
    if (!held?.at || !held.slot) return null;
    const from = held.ghostFrom ?? held.slot;
    const t = this.travel.running ? this.travel.progress : 1;
    return { x: from.x + (held.slot.x - from.x) * t, y: from.y + (held.slot.y - from.y) * t };
  }

  /** A rearranging gesture's travel — see {@link ARRANGE_TRAVEL_MS}. */
  private arrangeTravel(): number {
    return Math.min(this.selfTravel, ARRANGE_TRAVEL_MS);
  }

  private drawConnection(from: string | null, to?: Point): void {
    this.pendingConnection = from && to ? { from, to } : null;
    this.notify('connection');
  }

  /**
   * The rectangle a marquee is currently sweeping out, in world units, or null.
   *
   * World rather than screen, like everything else a behaviour deals in, so the renderer converts it
   * once with the camera it is already drawing from. Panning mid-sweep therefore keeps the rectangle
   * anchored to the canvas rather than to the window, which is what a sweep over a graph larger than
   * the viewport needs — the cards it has already swallowed stay swallowed as the view moves.
   */
  getPendingMarquee(): Bounds | null {
    return this.pendingMarquee;
  }

  private drawMarquee(bounds: Bounds | null): void {
    // Cleared twice over a gesture — once on release and once by the cancel path — and notifying for
    // a marquee that was already null would redraw the scene for nothing.
    if (!bounds && !this.pendingMarquee) return;
    this.pendingMarquee = bounds;
    this.notify('marquee');
  }

  emit(event: GraphEvent): void {
    this.onEvent?.(event);
  }

  // ─── Status ──────────────────────────────────────────────────────────────────

  private beginLoading(scope: LoadScope): void {
    this.inFlight += 1;
    if (scope === 'reload') this.reloadsInFlight += 1;
    this.syncLoading();
  }

  private endLoading(scope: LoadScope): void {
    this.inFlight = Math.max(0, this.inFlight - 1);
    if (scope === 'reload') this.reloadsInFlight = Math.max(0, this.reloadsInFlight - 1);
    this.syncLoading();
  }

  /**
   * Publish both flags from the counters, rather than each call site deciding.
   *
   * A reload holds two counts at once — its own, and the seed load nested inside it — so "is anything
   * in flight" is a question about the counters and never about which call arrived last. Derived
   * together and compared before notifying, so the phases of a reload (seeds, then auto-expansion)
   * cannot flicker `loading` off and on between them and hand the renderer a spurious settled frame.
   */
  private syncLoading(): void {
    const loading = this.inFlight > 0;
    const reloading = this.reloadsInFlight > 0;
    if (loading === this.status.loading && reloading === this.status.reloading) return;
    this.status = { ...this.status, loading, reloading };
    this.notify('status');
  }

  /**
   * Replace whatever the layout last complained about.
   *
   * A layout warning describes the arrangement *as it is now* — "every node stayed where it was" —
   * so a later arrangement supersedes it rather than joining it. Left to accumulate through `warn`,
   * a complaint that was true of an empty canvas stayed on screen after the first drag made it
   * false, which is a worse failure than the one it was reporting: the reader has no way to tell a
   * live warning from a spent one.
   *
   * Expander and seed warnings deliberately do not work this way. Those describe an *event* — a
   * query that failed, a scan that truncated — and an event does not stop having happened.
   */
  private setLayoutWarnings(warnings: string[]): void {
    const previous = this.layoutWarnings;
    if (!previous.length && !warnings.length) return;
    this.layoutWarnings = warnings;
    const kept = this.status.warnings.filter((message) => !previous.includes(message));
    const next = [...kept, ...warnings.filter((message) => !kept.includes(message))];
    if (next.length === this.status.warnings.length && next.every((m, i) => m === this.status.warnings[i])) return;
    this.status = { ...this.status, warnings: next };
    this.notify('status');
  }

  private warn(message: string): void {
    // Deduped: a failing expander is re-hit on every expansion, and a warning list that grows
    // without bound is one nobody reads.
    if (this.status.warnings.includes(message)) return;
    this.status = { ...this.status, warnings: [...this.status.warnings, message] };
    this.notify('status');
  }
}

function matchesAuto(node: GraphNode, when?: Record<string, unknown>): boolean {
  if (!when) return true;
  for (const [key, expected] of Object.entries(when)) {
    const actual = key.startsWith('data.')
      ? node.data?.[key.slice(5)]
      : (node as unknown as Record<string, unknown>)[key];
    if (actual !== expected) return false;
  }
  return true;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Structural kind of an address, defaulting to `resource` for anything unrecognised. */
export function kindOf(address: string): string {
  return addressKind(address) ?? 'resource';
}
