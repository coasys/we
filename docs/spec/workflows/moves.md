# Workflows: moves

## Entering a workflow

`start(workflow, record, at?)` puts a record into a workflow: at state `at`, or the first. A record
already in the workflow stays where it stands. The record MUST be of one of the workflow's `entities`,
where it names any.

Putting a record into a workflow is the policy action `F.start` ([Who may ask](#who-may-ask)). A
`start` the policy refuses rejects with the policy's refusal, and the record does not enter.

A record that existed before the workflow did can enter where it already stands: asking for a move
with `from` naming its current state places it there first, so it does not restart at the first state.
`from` is used only when the workflow has no place for the record yet, and ignored when it names no
state of the workflow.

## Asking for a move

`move(workflow, record, to, { from?, note? })` is one person asking for the record to move to `to`.
Asking and agreeing are the same act: the first ask proposes the move, and each later ask by another
person agrees with it. An ask is the asker's vote **for** the move, and replaces any vote of theirs
against it or abstaining on it ([Voting against](#voting-against)).

1. The ask is judged by the dataset's policy ([Who may ask](#who-may-ask)): the entry as `F.start`
   when the record is not in the workflow, and the ask itself unless the record already stands at
   `to`. If either is refused, the ask is refused with the policy's reason, and nothing is written.
2. If the record is not in the workflow, it enters ([above](#entering-a-workflow)).
3. If no transition goes from where the record stands to `to`, the ask is refused
   (`not-allowed`), and nothing is written.
4. If `to`'s approvals requirement counts an unwired slot, anywhere in its rule, ([Approvals](definition.md#approvals)), the
   ask is refused (`unwired`, carrying the `slot`), and nothing is written: nobody could agree to it.
5. If `to`'s evidence requirements do not hold, the ask is refused (`unmet`), and nothing is written.
6. The ask is recorded. If the record already stands at `to`, the outcome is `moved` with no moves.
7. If `to`'s approvals requirement holds over the votes recorded for this move — its `count` of
   distinct people, counted only where its `from` names them, or its
   [rule](definition.md#consensus-rules) — the record moves, after completing its run where `to` calls
   an operation ([Completing a run](#completing-a-run)): the outcome is `moved`, and the move is
   recorded with the people whose asks made it and the evidence that met the requirements.
8. Otherwise the outcome is `waiting`, with who has asked so far.

A move with no requirements happens on the first ask.

### Who may ask

Asking is judged by the dataset's [policy](../policy/README.md) like any write, as a flow action
([Policy: actions](../policy/format.md#actions)):

| The ask                                                                           | Is judged as                           |
| --------------------------------------------------------------------------------- | -------------------------------------- |
| putting a record into the workflow, by `start` or by a first move                 | `F.start`                              |
| asking for a move into `to` that nobody else has asked for out of where it stands | `F.to.propose`                         |
| asking for a move into `to` that somebody else has asked for already              | `F.to.vote`                            |
| voting against a move into `to`, or abstaining on it                              | `F.to.vote`                            |
| the ask that agrees a move into a final state calling an operation                | `F.complete`, as well as the ask's own |

The record a flow action is on is the record being moved: `author` and a `record` condition read it.
Asking again for a move you alone have asked for is `propose` again.

The policy says who may **ask**; the state's approvals requirement says whose asks **count**. Under
the presets every member may ask, as before ([Judgement: the policy in force](../policy/judgement.md#the-policy-in-force)),
and a policy that keeps a move to some people names it exactly (`review.done.propose`).

### Outcomes

| `outcome` | Means                                                                                                                                                                                       | Carries                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `moved`   | The record moved, or already stood at `to`.                                                                                                                                                 | `state`, and the `moves` it made                                                               |
| `waiting` | The ask is recorded and short of what `to` requires.                                                                                                                                        | `state`, `to`, the `approvers` so far, and `approved`: false when the caller had already asked |
| `refused` | Nothing was written ([Refusals](#refusals)).                                                                                                                                                | `reason`, `state`, and `refusal` when the policy refused                                       |
| `stalled` | Two moves out of where the record stands are both agreed, and the engine's [contention](README.md#what-an-engine-declares) is `stall`: more asks cannot help, and somebody has to withdraw. | `state`                                                                                        |
| `pending` | The ask was made, and the engine has not answered in time. Not a failure: what happened arrives by [watching](#watching-and-history).                                                       | —                                                                                              |

`state` is where the record stands after the ask, or `null` where the engine cannot say yet (a replica
that has not derived it): a reader then falls back to what the record itself says.

### Refusals

| `reason`                                                        | Refused because                                                                                                                                                                                         |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `not-asked`                                                     | A vote against, or an abstention, on a move nobody has asked for ([Voting against](#voting-against)).                                                                                                   |
| `not-allowed`                                                   | No transition goes from where the record stands to `to`.                                                                                                                                                |
| `unwired`                                                       | `to`'s approvals requirement counts a slot the dataset has not wired to anybody. Carries the `slot`.                                                                                                    |
| `unmet`                                                         | `to`'s evidence requirements do not hold.                                                                                                                                                               |
| a policy reason (`not-permitted`, `condition`, `unreadable`, …) | The dataset's policy does not let the caller ask for the move, or put the record into the workflow ([Who may ask](#who-may-ask)). `refusal` is the policy's [refusal](../policy/judgement.md#refusals). |

> **Open for the shared version.** Refusals an engine that derives state from replicated votes also
> has: an ask out of a state the record has since left, a record the workflow does not hold. Such an engine's typed refusals name them.

## Completing a run

A move into a final state that calls an operation ([Definition: completion](definition.md#completion))
**completes** the record's run. When an ask agrees such a move (step 7 above):

1. Completing is judged by the dataset's policy as `F.complete`, for the person whose ask agreed it.
   If it is refused, the move does not happen; the ask stays recorded, and the outcome is `waiting`
   with `held: { "by": "policy", "refusal" }`.
2. The operation runs as that person, with its args read from the record and the receipt, under the
   dataset's policy, reading only within the closed list
   ([Operations: run as a workflow's completion](../operations/execution.md#run-as-a-workflows-completion)).
   If it fails, nothing it wrote lands and the move does not happen; the ask stays recorded, and the
   outcome is `waiting` with `held: { "by": "operation", "error": { "class", "code", "message" } }`.
   An operation that has come to need more agreement than the state asks for since the workflow was
   installed fails so, with `needsAgreement`
   ([Operations: needing agreement](../operations/execution.md#needing-agreement)).
3. Otherwise the operation's writes and the move land together: the outcome is `moved`, carrying
   `completed: { "call", "result" }`, what the operation returned.

**One act, all or nothing.** The move and the operation's writes are one: a reader never sees the
record in the final state without the writes, nor the writes without the move. An engine that cannot
hold a move back until its writes have landed does not declare the completion level, and refuses a
definition calling an operation.

**Anybody it allows completes it.** A held move waits for an ask that can complete it: another
person's, which agrees it as well, or the same person's again once whatever held it has changed. Who
completes a run is whoever's ask agreed it, not whoever asked first; that person's writes are judged
as theirs. A second completion of the same move would make the records the first made, under the same
ids (the invocation id derives from the workflow, the record and the move), and is refused rather than
made twice.

## Opened runs

_Level: runs._ A record's own run is one per record per workflow, and a final state completes it once.
An operation needing agreement is invoked many times on one record — every member's vote in one poll
— and each invocation must complete once, with its own args. So a run can also be **opened** apart
from records:

`open(workflow, { to, record?, params?, note? })` opens a new run in the workflow's first state and asks
it into `to` as the opener, as one call:

1. Opening is judged by the dataset's policy as `F.start`, and the opener's ask as `F.to.propose`, both
   on `record` when the run is about one. If either is refused, nothing is kept.
2. The ask is then taken as any first ask is ([Asking for a move](#asking-for-a-move)). If it is refused
   (`not-allowed`, `unwired`, `unmet`), nothing is kept and the answer's `run` is `null`.
3. Otherwise the run is kept, with `params` and `record`, and the answer is `{ run, result }`: the run's
   **address**, a new one for every call, and what the ask came to — `waiting`, or `moved` (completed,
   when the rule held at once).

Every later ask, vote against, withdrawal and history read addresses the run by that address, where a
record's own run is addressed by the record's id. A watch lists an opened run as an item whose
`record` is its address and whose `opened` is `{ record?, params?, by }`.

**The params stay with the run until it completes**, and its completion reads them as
`receipt.params` ([Definition: completion](definition.md#completion)); the record it is about, when it
is about one, is the completion's `this`, and what counts a part (`{ part }`) counts the people holding
that part in it. A run about no record has no `this`, and a part counts nobody.

In a workflow that is short for an operation (`operation`), every run is opened: an ask addressed to a
record rather than a run is refused `not-allowed`.

## Voting against

`vote(workflow, record, to, value)` records the caller's vote against a move (`reject`) or their
abstention on it (`abstain`). It never moves the record.

1. The vote is judged by the dataset's policy as `F.to.vote` ([Who may ask](#who-may-ask)). If it is
   refused, nothing is written.
2. If nobody has asked for the move into `to` out of where the record stands, the vote is refused
   (`not-asked`), and nothing is written: a vote is on a proposal, and proposing is asking.
3. The vote is recorded as the caller's, replacing any ask of theirs for the move: **one vote per
   person, and the last one counts**. The outcome is `waiting`, with the `approvers` so far.

Whether a vote against stops a move is the rule's: a count ignores it, a majority weighs it against the
votes for, `noVeto` is stopped by it ([Consensus rules](definition.md#consensus-rules)). A vote changes
a rule's answer only from no to no, or from yes to no, so it never makes a move happen; but an ask that
comes after it is judged over the votes as they then stand.

A move with no votes for it left is no longer waiting: votes against a move nobody asks for are
dropped with it.

## Withdrawing

`withdraw(workflow, record)` takes back every vote the caller has on the record's waiting moves — for,
against or abstaining —
and answers with how many it took back. It never takes back another person's ask, and never undoes a
move that happened. Withdrawing is how a stalled record is freed.

## Watching and history

`watch(workflow)` gives every record going through the workflow, at once and again whenever that
changes, including when another person's ask arrives. For each record:

| Member         | Holds                                                                                                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `record`       | The record's id.                                                                                                                                                              |
| `state`        | Where it stands, or `null` where the engine cannot say yet.                                                                                                                   |
| `since`        | When it entered the workflow.                                                                                                                                                 |
| `lastActivity` | When anything last happened to it: it entered, a move was asked for, or a move was made.                                                                                      |
| `waiting`      | The moves asked for out of where it stands: each `to`, its `approvers` (first asker first), its `rejecters` and `abstainers`, when first asked, and the first asker's `note`. |
| `stalled`      | Whether it is stalled.                                                                                                                                                        |

`history(workflow, record)` gives the moves the record has made, oldest first: each `from`, `to`, its
`approvers`, when it was first asked for, its `evidence` (the ids of the records that met `to`'s
evidence requirements), and its `note`.

Times are RFC 3339 text.

## Removing a workflow

`remove(workflow)` takes a workflow out of its dataset, and is refused while any record is going
through it: those records would be left where they stand with nothing to move them, and a workflow
made later under the same name could pick them up.

---

Implemented by: [`workflows.ts`](../../../packages/backend-system/shared/src/workflows.ts)
(`WorkflowPort`, `MoveResult`, `WorkflowItem`, `Move`);
[`entityRegistry.ts`](../../../packages/entities/src/entityRegistry.ts) (`checkFlowAction`, which each
engine asks); [`spacePolicy.ts`](../../../packages/app-shell/src/shared/spacePolicy.ts)
(`createFlowCheck`, which WE's host registers).
Pinned by: the [workflow vectors](conformance.md) `move-and-watch`, `enter-where-it-stands`,
`waiting-and-withdraw`, `remove-refused-with-records`, `unwired` and `vote-against`;
`workflows.asks-judged` in the backend conformance suite; and the `workflows.consensus.*` and
`workflows.completion.*` vectors.
