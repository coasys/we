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
person agrees with it.

1. The ask is judged by the dataset's policy ([Who may ask](#who-may-ask)): the entry as `F.start`
   when the record is not in the workflow, and the ask itself unless the record already stands at
   `to`. If either is refused, the ask is refused with the policy's reason, and nothing is written.
2. If the record is not in the workflow, it enters ([above](#entering-a-workflow)).
3. If no transition goes from where the record stands to `to`, the ask is refused
   (`not-allowed`), and nothing is written.
4. If `to`'s approvals requirement counts an unwired slot ([Approvals](definition.md#approvals)), the
   ask is refused (`unwired`, carrying the `slot`), and nothing is written: nobody could agree to it.
5. If `to`'s evidence requirements do not hold, the ask is refused (`unmet`), and nothing is written.
6. The ask is recorded. If the record already stands at `to`, the outcome is `moved` with no moves.
7. If `to`'s approvals requirement is met by the asks recorded for this move (distinct people, counted
   only where its `from` names them), the record moves: the outcome is `moved`, and the move is
   recorded with the people whose asks made it and the evidence that met the requirements.
8. Otherwise the outcome is `waiting`, with who has asked so far.

A move with no requirements happens on the first ask.

### Who may ask

Asking is judged by the dataset's [policy](../policy/README.md) like any write, as a flow action
([Policy: actions](../policy/format.md#actions)):

| The ask                                                                           | Is judged as   |
| --------------------------------------------------------------------------------- | -------------- |
| putting a record into the workflow, by `start` or by a first move                 | `F.start`      |
| asking for a move into `to` that nobody else has asked for out of where it stands | `F.to.propose` |
| asking for a move into `to` that somebody else has asked for already              | `F.to.vote`    |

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
| `not-allowed`                                                   | No transition goes from where the record stands to `to`.                                                                                                                                                |
| `unwired`                                                       | `to`'s approvals requirement counts a slot the dataset has not wired to anybody. Carries the `slot`.                                                                                                    |
| `unmet`                                                         | `to`'s evidence requirements do not hold.                                                                                                                                                               |
| a policy reason (`not-permitted`, `condition`, `unreadable`, …) | The dataset's policy does not let the caller ask for the move, or put the record into the workflow ([Who may ask](#who-may-ask)). `refusal` is the policy's [refusal](../policy/judgement.md#refusals). |

> **Open for the shared version.** Refusals an engine that derives state from replicated votes also
> has: an ask out of a state the record has since left, a record the workflow does not hold. Such an engine's typed refusals name them.

## Withdrawing

`withdraw(workflow, record)` takes back every ask the caller has made on the record's waiting moves,
and answers with how many it took back. It never takes back another person's ask, and never undoes a
move that happened. Withdrawing is how a stalled record is freed.

## Watching and history

`watch(workflow)` gives every record going through the workflow, at once and again whenever that
changes, including when another person's ask arrives. For each record:

| Member         | Holds                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `record`       | The record's id.                                                                                                                            |
| `state`        | Where it stands, or `null` where the engine cannot say yet.                                                                                 |
| `since`        | When it entered the workflow.                                                                                                               |
| `lastActivity` | When anything last happened to it: it entered, a move was asked for, or a move was made.                                                    |
| `waiting`      | The moves asked for out of where it stands: each `to`, its `approvers` (first asker first), when first asked, and the first asker's `note`. |
| `stalled`      | Whether it is stalled.                                                                                                                      |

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
Pinned by: `workflows.move-and-watch`, `workflows.enter-where-it-stands`,
`workflows.waiting-and-withdraw`, `workflows.remove-refused-with-records`, `workflows.asks-judged` in
the backend conformance suite.
