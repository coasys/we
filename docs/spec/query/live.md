# Query: live

_Level: live._ Requires core, and applies to every other level a backend claims: a backend claiming
live and traversal follows a walk, one claiming live and aggregates follows a count.

A query with `subscribe: true` (the default) **follows the data**: it gives a first answer, then a
new answer each time the data changes it, until it is stopped. A query with `subscribe: false` is
**read once** and keeps the answer it was given.

## The rule

**A live query's answer is the answer a read-once query would give at that moment.** Every rule
below follows from it: what is followed, when an answer comes, and in what order.

> **Why one rule.** Two ways to ask one question that could answer differently would make every
> reader check which way it asked. With this rule, following is a matter of time, never of meaning:
> the vectors for a read-once query pin the live one too.

## The sequence of answers

A live query moves through three states: **loading**, until its first answer; **ready**, holding its
latest answer; and **stopped**.

1. **The first answer** is flagged **initial**. It is the only one so flagged. Before it, the query
   has no answer: _not answered yet_ is distinct from _answered with no rows_, and a reader MUST be
   able to tell them apart.
2. **A later answer** comes when a write changes what a read-once query would answer. It is not
   initial. An implementation MUST NOT give an answer equal to the one before it (equal as JSON
   values, object keys in any order).
3. **Order.** Answers come in the order of the data they reflect: once an answer reflecting a write
   has been given, no later answer reflects the data before that write.
4. **Settling.** Several writes close together MAY give one answer reflecting all of them. Once
   writes stop, the latest answer MUST equal what a read-once query gives, within a time the binding
   states.
5. **Stopping.** A reader stops a live query when it no longer needs it. After that, it gives no
   answer, and the backend MAY release whatever it held to follow it.

## What is followed

A write is followed when it changes the answer, wherever in the query it lands:

- a record of the queried type created, changed so it starts or stops matching `where`, changed in a
  field the rows carry, or deleted;
- a record an `include` carries, or one it stops or starts carrying;
- a record that a count projection counts, or a relation it counts through;
- a relation a `scope` walks, at any depth the walk reaches, and the anchors' own `via`;
- for a cursor or offset page, a record entering or leaving the page.

A write that changes nothing in the answer MAY give no answer, and by rule 2 gives no new one.

## Failure

- A live query whose first read fails goes to **stopped** with the reason, and gives no answer.
- A read that fails after the first answer is not an answer: the latest answer stands, and the
  implementation tries again on the next write. A binding MAY report the failure beside the answer.
- A query refused before it runs ([Refusal](core.md#refusal)) never starts.

> **Open for the shared version.** Whether a failure after the first answer is reported to the reader
> (as a status beside the answer), and when a binding gives up retrying.

## On the wire

This spec defines each answer as a whole. A binding between a backend and a reader in another
process MAY send changes instead (the ids that left, the rows that entered or changed, and a
revision number to order them), as long as applying them in order gives exactly the answers above.
A reader that misses a change MUST be able to ask for the whole answer again.

> **Open for the shared version.** The change format. The ids that left, the rows upserted, and a revision is the proposed basis.

## A binding's handle

A binding gives the reader a way to read the first answer, the latest answer with its state and the
initial flag, to hear each later one, and to stop. In a JavaScript binding this is one handle with
`first` (a promise of the first answer), `getSnapshot`, `subscribe` (which calls a new listener at
once with the latest answer, once there is one) and `dispose`. The shape is the binding's; the
behaviour is this file's.

---

Implemented by: [`liveQuery.ts`](../../../packages/query/src/liveQuery.ts) (`LiveQuery`,
`createLiveQuery`, `combineLiveQueries`, `mapLiveQuery`).
Pinned by: `query.live.*` ([Conformance](conformance.md#live-cases)); the backend conformance suite's
`live.first-and-initial`, `live.pushes-writes`, `live.dispose-stops`, `live.included-child-edit` and
`live.identical-queries-independent` cases
([`conformance/src/index.ts`](../../../packages/backend-system/conformance/src/index.ts)).
