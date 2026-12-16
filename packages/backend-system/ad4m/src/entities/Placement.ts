/**
 * GENERATED from src/manifest/Placement.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Ad4mModel, Flag, HasOne, Model, Property } from '@coasys/ad4m';

/**
 * Where something sits, on one canvas.
 *
 * A position is a fact about a **pair** — this view, this node — and not about either one alone.
 * Every design that stores it on one side loses information the moment the other side multiplies:
 * `x`/`y` on a block means a record can be on one canvas only, and the same note pinned to two
 * canvases in two places is the ordinary case rather than the exotic one. So the coordinate lives on
 * the relation, which is what this is.
 *
 * ## Why many small records rather than a map on the canvas
 *
 * A canvas holding `{ nodeId: {x, y} }` in one field is a read-modify-write, and a shared canvas is
 * the worst possible place for one: two people dragging two *different* cards would clobber each
 * other, and the loser would watch their card snap back with no explanation. `MutedAgent` made the
 * same call for the same reason — one record per fact, so two independent changes are two
 * independent writes. Two people dragging the *same* card is a real conflict and last-write-wins is
 * the right answer to it; two people dragging different cards is not a conflict at all and must not
 * be turned into one.
 *
 * ## Why `Ad4mModel` and not `WeNode` — the contrast with `Relationship`
 *
 * A relationship is a **claim**: arguable, ratable, authored as a statement, which is exactly why
 * being a `WeNode` is the whole point of it. A placement is **bookkeeping about a view**. Nobody
 * wants to argue with a coordinate, and somebody who wants to comment on a sticky note comments on
 * the note, which is already a `WeNode`. Making these commentable would double the storage per card
 * to enable a thread nobody will open.
 *
 * It is still authored, because every expression is — which is what makes "everybody shares one
 * arrangement" and "everybody keeps their own" a difference of one `where` clause rather than a
 * migration. Shared is the default, since a canvas is a shared artifact; per-agent stays free.
 *
 * ## What it does not decide
 *
 * A canvas is the container today. It should not be the container forever: the general thing is an
 * *arrangement* (a pool of records and how they are laid out), and a canvas is its degenerate case — one where every node happens to be placed and
 * the layout is `manual`. The evidence is already in the engine, where pinning a node on a knowledge
 * map holds it exactly until the page reloads. When that becomes durable it wants this record and a
 * different thing on the other end of the parent link, which costs a query rather than a model.
 */
@Model({ name: 'Placement', namespace: 'we://' })
export class Placement extends Ad4mModel {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://Placement' })
  flag: string = '';

  /**
   * Entity name of the placed record.
   *
   * The same fact `Relationship` carries beside its endpoints, for the same reason: a graph
   * address is minted from a dataset, a type and an id, and an untyped relation supplies no
   * type. Storing it means the canvas can work out what to query without first resolving every
   * reference to ask it what it is.
   */
  @Property({ through: 'we://node_type' })
  nodeType: string = '';

  @Property({ through: 'we://x', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  x: number = 0;

  @Property({ through: 'we://y', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  y: number = 0;

  @Property({ through: 'we://width', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  width: number = 0;

  @Property({ through: 'we://height', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  height: number = 0;

  /** Multiplier on the content drawn inside the card. 0 is unset; see `NodeStyle.contentScale`. */
  @Property({ through: 'we://content_scale', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  contentScale: number = 0;

  @Property({ through: 'we://rotation', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  rotation: number = 0;

  @Property({ through: 'we://z', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  z: number = 0;

  /** Design token or CSS colour. Empty is unset, so the canvas's own rules decide. */
  @Property({ through: 'we://color' })
  color: string = '';

  /** `note`, `square` or `round`. Empty is unset; anything else is ignored by the renderer. */
  @Property({ through: 'we://card_shape' })
  cardShape: string = '';

  @Property({ through: 'we://rank', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  rank: number = 0;

  /**
   * What is placed. Untyped, because a canvas holds whatever its community puts on it.
   *
   * Read as a bare URI rather than hydrated — deliberately, and it is why the canvas never asks
   * for `include` on this. An untyped relation has no target class for the ORM to hydrate into,
   * and the canvas wants the id anyway: it queries the placed records by type, in batches, and
   * matches them up here.
   */
  @HasOne({ through: 'we://placed_node', polymorphic: true })
  node?: string;
}
