# Workflows: moves

## Entering a workflow

`start(workflow, record, at?)` puts a record into a workflow: at state `at`, or the first. A record
already in the workflow stays where it stands. The record MUST be of one of the workflow's `entities`,
where it names any.

A record that existed before the workflow did can enter where it already stands: asking for a move
with `from` naming its current state places it there first, so it does not restart at the first state.
`from` is used only when the workflow has no place for the record yet, and ignored when it names no
state of the workflow.

## Asking for a move

`move(workflow, record, to, { from?, note? })` is one person asking for the record to move to `to`.
Asking and agreeing are the same act: the first ask proposes the move, and each later ask by another
person agrees with it.

1. If the record is not in the workflow, it enters ([above](#entering-a-workflow)).
2. If no transition goes from where the record stands to `to`, the ask is refused
   (`not-allowed`), and nothing is written.
3. If `to`'s evidence requirements do not hold, the ask is refused (`unmet`), and nothing is written.
4. The ask is recorded. If the record already stands at `to`, the outcome is `moved` with no moves.
5. If `to`'s approvals requirement is met by the asks recorded for this move (distinct people, counted
   only where its `from` names them), the record moves: the outcome is `moved`, and the move is
   recorded with the people whose asks made it and the evidence that met the requirements.
6. Otherwise the outcome is `waiting`, with who has asked so far.

A move with no requirements happens on the first ask.

### Outcomes

| `outcome` | Means                                                                                                                                                                                       | Carries                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `moved`   | The record moved, or already stood at `to`.                                                                                                                                                 | `state`, and the `moves` it made                                                               |
| `waiting` | The ask is recorded and short of what `to` requires.                                                                                                                                        | `state`, `to`, the `approvers` so far, and `approved`: false when the caller had already asked |
| `refused` | Nothing was written ([Refusals](#refusals)).                                                                                                                                                | `reason`, `state`                                                                              |
| `stalled` | Two moves out of where the record stands are both agreed, and the engine's [contention](README.md#what-an-engine-declares) is `stall`: more asks cannot help, and somebody has to withdraw. | `state`                                                                                        |
| `pending` | The ask was made, and the engine has not answered in time. Not a failure: what happened arrives by [watching](#watching-and-history).                                                       | —                                                                                              |

`state` is where the record stands after the ask, or `null` where the engine cannot say yet (a replica
that has not derived it): a reader then falls back to what the record itself says.

### Refusals

| `reason`      | Refused because                                          |
| ------------- | -------------------------------------------------------- |
| `not-allowed` | No transition goes from where the record stands to `to`. |
| `unmet`       | `to`'s evidence requirements do not hold.                |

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
(`WorkflowPort`, `MoveResult`, `WorkflowItem`, `Move`).
Pinned by: `workflows.move-and-watch`, `workflows.enter-where-it-stands`,
`workflows.waiting-and-withdraw`, `workflows.remove-refused-with-records` in the backend conformance
suite.
