# Query: traversal

_Level: traversal._ Requires core.

`scope` reads the records reached from **anchor** records along a relation, instead of every record
of the type: the children of a container, the replies under a comment and the replies under those,
everything that points at a record.

| Key              | Value                                                                                                                                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `via`            | REQUIRED. The relation walked: a relation of the anchors' record type.                                                                                                                                           |
| `anchorId`       | REQUIRED. An anchor's id, or a list of them. A list asks the same question of every anchor at once; `[]` answers with no rows.                                                                                   |
| `anchor`         | The anchors' record type, whose relation `via` is. SHOULD be given (below).                                                                                                                                      |
| `direction`      | `"out"` (the default): the records the anchors' `via` holds. `"in"`: the records whose `via` holds an anchor.                                                                                                    |
| `transitive`     | `true`: every record reached at any depth, not only one step.                                                                                                                                                    |
| `levels`         | A list of whole numbers ≥ 1: walk depth by depth, keeping at most that many records under each record at each depth. `[10, 5, 3]` is ten under each anchor, five under each of those, three under each of those. |
| `limitPerAnchor` | A whole number ≥ 1: at most that many records under each anchor, for one step.                                                                                                                                   |

`transitive` and `levels` MUST NOT both be given. `limitPerAnchor` goes with a one-step walk only.

## What is reached

- A one-step walk out reaches the records the anchors' `via` holds; in, the records whose `via` holds
  an anchor.
- A transitive walk repeats the step from each record reached, to any depth, and reaches each record
  once however many paths lead to it. A walk that leads back to a record already reached stops there.
- A walk goes through every record on its way, whatever its record type, along the relation that type
  declares as `via`. So a record of the query's type is reached below one of another type.
- A bound of `levels` counts every record reached under a record, of any type, not only those the
  answer holds.
- The anchors themselves are not in the answer, unless one is reached from another.
- Of the records reached, the answer holds those of the query's record type that match its `where`.
  `where`, `order`, `limit`, `offset` and `after` apply to the records reached, as they apply to a
  whole record type without a scope.

## The answer is flat

A walked answer is a list of rows, as any answer is. A row says it was reached, never from where or
at what depth. A reader that draws the tree includes the relation that points back (for a walk out
along `children`, its inverse) and rebuilds it.

`order` sorts the whole answer, whatever depth each row was reached at, and `limit` keeps the first
rows of that order. An implementation MUST NOT answer a walk level by level, each level in `order`,
when an `order` is given. Without an `order`, the rows' order is not specified.

> **Why flat.** A nested answer fixes one shape of tree for every reader. A flat one with each row
> naming its parent can be drawn as a tree, a list, a count or a graph, and is the same answer on a
> backend that walks natively and one that walks in steps.

## Bounds

Where `levels` or `limitPerAnchor` must leave records out, the query's `order` decides which are
kept: the first under each record (or anchor) in that order. Without an `order`, which are kept is
not specified.

`limitPerAnchor` is not a substitute for `levels`: a walk from one anchor is one group, so it would
bound the total, not the breadth at each depth.

## Naming the anchor

A scope SHOULD name `anchor`. `via` is a relation of the anchors' record type, and a backend that
looks it up there MAY refuse a scope that names none. One that answers reads the relation called
`via` that holds the query's record type.

## What a backend runs

A backend claiming traversal MUST run a one-step walk out from one anchor or a list of them. It MAY
refuse `direction: "in"`, `transitive`, `levels` and `limitPerAnchor` each on its own, and then MUST
refuse a query that uses it.

> **Why these may be refused.** A backend can answer a list of anchors by asking once per anchor, but
> it cannot honour a per-anchor bound without reading every record under every anchor, which is the
> cost the bound exists to avoid. Refused, the writer learns that the bound is not there.

---

Implemented by: [`queryIR.ts`](../../../packages/query/src/queryIR.ts) (`Scope`),
[`queryEngine.ts`](../../../packages/query/src/queryEngine.ts) (`scopeRows`),
[`queryCapabilities.ts`](../../../packages/query/src/queryCapabilities.ts) (`boundedTraversal`).
Pinned by: `query.traversal.*`; `query-compile.json` (`q.scope`, `q.everything`); the operations
vectors `find-scope-levels` and `find-scope-transitive`.

**Not yet right in WE's engine.** With `direction: "in"` a walk takes one step, whatever
`transitive` or `levels` says, and finds nothing through a relation with no declared target.
