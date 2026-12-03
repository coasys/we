/**
 * The expander contract — the graph system's primary extension point.
 *
 * "Show the whole dataset", "map these query results", "open this collection's children", "zoom a
 * model out into its properties", "explore spaces and neighbourhoods" are not five features. They are
 * one: a lazily-explored frontier, where each *kind* of node knows what is adjacent to it. An
 * expander answers that question for the kinds it claims, and the core does the rest — dedup,
 * expansion state, collapse, layout, rendering.
 *
 * A module adding a new source of nodes writes an expander and (optionally) a renderer. Nothing in
 * the core changes. That is the whole design.
 *
 * ## Why expansion is paged
 *
 * A hub node with four thousand neighbours must not be able to kill the frame on one click. The core
 * needs `total` back to offer "expanding adds 4,231 — top 50 / all", which is only possible if paging
 * is in the contract from the first version. Retrofitting it means every expander written before the
 * change is a lie about its own cost.
 *
 * ## Why this is not graph-specific
 *
 * `expand(id) -> neighbours` is what a tree view, a nested picker and a breadcrumb trail also want.
 * It lives here for now because there is one consumer; when a second appears it should move to a
 * package of its own rather than have that consumer depend on the graph.
 */
import type { Query } from '@we/query';

import type { GraphFragment } from './graph';

/** Which way an expansion walks. */
export type ExpandDirection =
  /** Follow this node's own relations — what it points at. */
  | 'out'
  /** Follow relations that point *at* this node. Half of what makes a map explorable rather than a
   *  one-directional tree, and cheap on a link-shaped backend. */
  | 'in'
  /** Both, merged. */
  | 'both';

export interface ExpandRequest {
  /** Address of the node being expanded. */
  id: string;
  direction: ExpandDirection;
  /** Page size. An expander that cannot page should return everything and set `total`. */
  limit?: number;
  /** Opaque continuation from a previous {@link ExpandResult}. */
  cursor?: string;
  /**
   * Restrict to these edge types (relation names / predicates). Absent means all.
   * Filtering here rather than after the fact keeps the wire cost proportional to what is shown.
   */
  edgeTypes?: string[];
  /** Cancellation — expansion is user-driven, and users navigate away mid-flight. */
  signal?: AbortSignal;
}

export interface ExpandResult extends GraphFragment {
  /**
   * How many neighbours exist in total, if the expander can say cheaply.
   *
   * `undefined` means unknown, which the core must render as "unknown" rather than as `nodes.length`.
   * A count that is silently the page size is the failure this field exists to prevent.
   */
  total?: number;
  /** Present iff more remain. */
  cursor?: string;
}

/**
 * What an expander needs from the host to do its job.
 *
 * Ports only — never a host object, and never a backend SDK. An expander that reaches AD4M directly
 * is a coupled expander, which is allowed (declare it on the module) but must be a deliberate act
 * rather than something that happens because the context handed it the means.
 */
export interface ExpanderContext {
  /**
   * Run a read against the data layer. The neutral query shape the renderer already speaks, so an
   * expander needs no backend knowledge to fetch entities.
   */
  query(request: ExpanderQuery): Promise<Record<string, unknown>[]>;
  /** The dataset id to use when none is named — normally the space currently open. */
  defaultDataset(): string | null;
  /** Entity shapes available in a dataset, for expanders that work off the schema rather than a fixed model. */
  models(dataset?: string): EntityShape[];
  /**
   * Ask to be told when a read's answer changes, and get back a function that stops the watch.
   *
   * **The whole read, not just the type.** This was coarse — entity and dataset only — on the
   * reasoning that the signal is "look again" and the engine's answer is to re-run its seeds, which
   * is idempotent. The reasoning was sound and the premise was not: a host implements this over
   * whatever change notification its backend has, and a backend that reports "this query's answer
   * changed" cannot report anything about a query nobody asked. WE's does exactly that — its model
   * subscriptions fire only when the rows of *their own* query change — so a coarse watch was
   * subscribed to a one-row probe over the whole type, and a record created behind an existing one
   * left that probe's answer identical. The canvas that read it never heard, and stayed as loaded
   * while the panel beside it, subscribed to its own narrower query, updated.
   *
   * So a watch carries the read it came from, and a host subscribes to *that*. The cost the coarse
   * form was avoiding — one subscription per distinct read — is what makes the answer trustworthy,
   * and it is bounded by what the seeds actually asked for: a canvas makes four.
   *
   * Optional because it is a *capability*, not a requirement: a host with no change notification
   * (a fixture, a static export) simply omits it and the graph stays as loaded. Nothing calls this
   * directly — the engine derives what to watch from the reads its seeds performed.
   *
   * ## The new answer, when the host has it
   *
   * A host whose notification carries the read's new rows passes them to `onChange`, and the engine
   * answers that same read from them on the refresh the change sets off rather than asking again. A
   * live query has usually just re-run the read to find out that it changed, so asking again ran the
   * whole canvas twice for every write — on a large one, seconds of reads each time.
   *
   * Pass rows only when they are exactly what `query` would return for this request: the whole
   * answer, in the shape `query` gives it. A host that cannot say so — a partial page, an answer
   * `query` assembles some other way — calls `onChange()` with none, and the read is asked again.
   */
  watch?(request: WatchQuery, onChange: (rows?: readonly Record<string, unknown>[]) => void): () => void;
  /**
   * Read, and keep watching what was read: `query` and `watch` for one request, in one.
   *
   * A graph reads its seeds and then opens a watch on each read, and a live query's first act is
   * to run its read. So opening a graph asked every read twice: once to draw it, and again a moment
   * later as each watch opened, which on a large canvas is seconds of the backend's time while the
   * person is looking at it. A host that can answer the read from the subscription's first result
   * asks once.
   *
   * `rows` is exactly what `query` would return. `onChange` is as for `watch`, from the read on:
   * a change that lands after the read is reported, however soon. `stop` ends the watch and is
   * safe to call before `rows` settles.
   *
   * Optional, beside `watch` rather than instead of it: the engine calls it only for a read that is
   * about to need a watch, and keeps `query` for one that has a watch already.
   */
  watchRead?(
    request: WatchQuery,
    onChange: (rows?: readonly Record<string, unknown>[]) => void,
  ): { rows: Promise<readonly Record<string, unknown>[]>; stop: () => void };
  /** Structured, non-fatal reporting. An expander that cannot answer says so; it does not throw. */
  warn(message: string): void;
  /**
   * Say what happened, for somebody watching. Off unless the host has a sink; absent on hosts with
   * none.
   *
   * Distinct from `warn`, which is for a reader: a warning appears in the graph's own status strip
   * and describes something that went wrong. This is for whoever is debugging *an empty canvas*,
   * which is the failure a graph is worst at explaining — a seed that read nothing, a seed that read
   * rows and built no nodes, and a graph whose nodes are all off screen look identical, and the
   * numbers that tell them apart are known only inside the walk.
   */
  trace?(event: string, detail?: Record<string, unknown>): void;
}

/**
 * A read an expander asks for: a query in the query language (`@we/query`), the same one a template's
 * `$query` writes, so the host routes it to its backend the same way, through `routeQuery`.
 *
 * `entity` may name several, for one read over all of them: one round trip, and one watch, where a
 * read per entity costs one of each. Every row then carries the entity it was read as under
 * `NODE_TYPE_KEY`; `where`, `order` and `limit` apply once over the whole; a record two of them
 * answer comes back once; and an `include` or count over a relation one of them lacks is left off
 * that entity's rows rather than refusing the read. `scope` may name several anchors in one read, the
 * way a level of a tree is one round trip rather than one per parent; `direction: 'in'` reads
 * `result --via--> anchor`, so `via` is then the *result's* relation.
 *
 * Imported as a type only: this package still depends on nothing at run time.
 */
export interface ExpanderQuery extends WatchQuery {
  /** The load that made the read; cancelling it cancels the read. */
  signal?: AbortSignal;
}

/**
 * A read to be watched: the query as it was asked, less the abort signal.
 *
 * The signal belongs to the load that made the read and is already spent by the time anything
 * subscribes; carrying it would tie a standing watch to a cancelled fetch.
 */
export interface WatchQuery extends Query {
  /** The dataset the read names; the host decides which datasets a graph may read. */
  dataset?: string;
}

/**
 * Whether the record holding a declared link is the tree's *child* — the one direction rule.
 *
 * A link is read from its forward declaration (a reverse is never followed; see
 * {@link EntityShape.relations}):
 *
 * - a forward to-one: the record holding the field is the child, and the value its parent — a
 *   reply's `replyTo` names the message it hangs under;
 * - a forward to-many: the holder is the parent, and each value a child.
 *
 * Here rather than in each consumer because three of them must agree: the canvas seed draws the
 * edge by it, a tree drop writes the field by it, and a named spine decides which two classes it
 * joins by it. A drop working it out differently from the seed writes a link the tree then draws
 * the other way round.
 */
export function heldByChild(relation: { cardinality: 'one' | 'many' }): boolean {
  return relation.cardinality === 'one';
}

/** The two ends of one held link — `holder` names `value` through `relation` — as the tree reads them. */
export function treeEnds(
  relation: { cardinality: 'one' | 'many' },
  holder: string,
  value: string,
): { parent: string; child: string } {
  return heldByChild(relation) ? { parent: value, child: holder } : { parent: holder, child: value };
}

/**
 * An entity type as the engine sees it — the neutral projection of whatever the backend calls a
 * schema. Enough to build a generic node from an instance nobody wrote code for.
 */
export interface EntityShape {
  name: string;
  /** Scalar fields, in declaration order. */
  properties: { name: string; type: 'string' | 'number' | 'boolean' | 'uri'; required?: boolean }[];
  /**
   * Typed relations — the edges of a schema-derived graph.
   *
   * `reverse` marks a `belongsTo`/`reverseOf` relation: the link is owned by the *target* side and
   * this property reads it back. A graph draws a link from its forward declaration only, so a reverse
   * is never followed — see {@link heldByChild} for which end of a forward link is the parent.
   */
  relations: { name: string; target: string; cardinality: 'one' | 'many'; reverse?: boolean }[];
  /**
   * The property that names an instance — what a node is captioned with.
   *
   * The host's answer, resolved once for every surface that needs a record's name rather than
   * guessed again here (see `nameFromProperties` in `@we/backend-shared`). Absent only when a host
   * supplies shapes without one, in which case `labelProperty` guesses.
   */
  nameProperty?: string;
  /**
   * The property a backend dedups instances by, where it declares one.
   *
   * **Not the name**, and the distinction is load-bearing: an event's identity is its title and day
   * glued together, so labelling by it captions a card `Standup|2026-09-14`. Consulted for a label
   * only after {@link nameProperty} and the conventional names, where it is better than nothing.
   */
  identityProperty?: string;
  /**
   * The host's own bookkeeping — reactions, model runs, placements, the space itself — rather than
   * anything a community's DNA declares. A seed following the models' relations skips a class marked
   * so: the link is real, but following it fills the tree with furniture. WE marks its plumbing the
   * same way the interpretation candidates do — one list, `WE_PLUMBING_CLASSES` in the app shell.
   */
  bookkeeping?: boolean;
  /** Human description of the type, where the backend has one. Shown in legends and tooltips. */
  description?: string;
}

/**
 * A registered expander.
 *
 * `id` is what a template names to enable it. `kinds` and `types` decide dispatch: an expander claims
 * the structural kinds it handles, and optionally narrows to specific semantic types.
 */
export interface Expander {
  id: string;
  /** Structural node kinds this expands. */
  kinds: string[];
  /** Semantic types to narrow to. Absent means every type of the claimed kinds. */
  types?: string[];
  /**
   * Ordering when several expanders claim the same node. Higher wins the *primary* slot; all matching
   * expanders still run, and their results merge by address.
   */
  priority?: number;
  description?: string;
  /**
   * Answers from what a seed has just read, so a refresh asks it again for every node it has open:
   * what is on screen inside one changes with the graph around it, and what it no longer returns goes.
   * Asked for one page, so it answers with everything the node holds.
   */
  rereads?: boolean;
  expand(request: ExpandRequest, context: ExpanderContext): Promise<ExpandResult>;
}

/** Factory form, so a template can configure an expander with options. */
export type ExpanderFactory<TOptions = unknown> = (options?: TOptions) => Expander;

/**
 * A seed source: where a graph starts, before anything is expanded.
 *
 * Same shape as an expansion minus the anchor. A static diagram is this and nothing else — which is
 * why authoring a flowchart does not require thinking about exploration at all.
 */
export interface SeedSource {
  id: string;
  description?: string;
  /**
   * Options whose change leaves this the same graph — the same records, drawn or read differently —
   * as opposed to the options that decide which records it is.
   *
   * A seed's options are one bag holding two kinds of thing. Most decide which records the graph is
   * made of: which canvas, which types, how many. A few change nothing about that: which cards to mark
   * as suggestions, which to leave off, how much to read about each card that is already there. The
   * host cannot tell them apart, and the difference decides whether a change is worth throwing the
   * graph away for.
   *
   * A change to one of the first kind goes down {@link GraphEngine.start}, which raises the loading
   * state and treats the result as a different graph. A change to one named here goes down
   * {@link GraphEngine.refresh}, which re-reads and merges in the background — nothing on screen
   * dims, goes stale or loses its place, and the new data arrives as one more change to a graph that
   * never went away.
   *
   * It matters most for the options that change often. The workshop's suggestion markers come
   * straight from the transcriber and change every couple of minutes during a call; each change used
   * to be a full reload, the old graph faded under a spinner for two cards changing opacity. And
   * ordering a tree by a reaction needs each card's reactions read — more data about the same cards,
   * which is a refresh and not a new graph.
   *
   * A seed that names nothing behaves exactly as before.
   */
  refreshOptions?: string[];
  /**
   * Options applied to rows this seed has already fetched — see {@link derive}. A change to one of these
   * re-runs `derive` over the rows in hand and asks the backend nothing.
   *
   * The third kind of option, beside the ones that decide which records the graph is and the ones that
   * read them again (`refreshOptions`). A slider re-weighing whose reactions count moves many times a
   * second; a round trip per movement would have the tree trailing the hand by a second or more, where
   * recomputing a score from values already on the cards costs a few microseconds a card.
   */
  deriveOptions?: string[];
  /**
   * Finish what {@link seed} fetched, from nothing but the fetched rows and the options — pure, and
   * cheap enough to run on every movement of a control. Run after every fetch, and again on its own
   * whenever only a {@link deriveOptions} option changes.
   *
   * May also answer a `summary`: facts about the whole fragment a host shows beside the graph — the
   * people whose reactions a score was made from, say — reported as a `seedSummary` event.
   */
  derive?(fragment: GraphFragment, options: unknown): GraphFragment & { summary?: Record<string, unknown> };
  seed(options: unknown, context: ExpanderContext, signal?: AbortSignal): Promise<ExpandResult>;
}
