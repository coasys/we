# Workflows: definition

```json
{
  "name": "review",
  "entities": ["Task"],
  "states": [
    { "name": "doing" },
    {
      "name": "in-review",
      "requires": [{ "kind": "evidence", "entity": "Document", "via": { "relation": "responses" } }]
    },
    {
      "name": "done",
      "requires": [
        {
          "kind": "approvals",
          "count": 1,
          "from": {
            "entity": "Involvement",
            "agentField": "person",
            "where": { "kind": "reviewer" },
            "recordField": "node"
          }
        }
      ]
    }
  ],
  "transitions": [
    { "from": "doing", "to": "in-review" },
    { "from": "in-review", "to": "done" },
    { "from": "in-review", "to": "doing", "name": "Send back" }
  ]
}
```

| Key           | Value                                                                                                                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | REQUIRED. The workflow's name within its dataset: letters and digits.                                                                                                                                          |
| `entities`    | REQUIRED. The record types a record moved through it may be. `[]`: any record.                                                                                                                                 |
| `states`      | REQUIRED. The [states](#states), in order, at least one. A record the workflow has not seen starts in the first, unless whoever moves it says where it already stands ([Moves](moves.md#entering-a-workflow)). |
| `transitions` | REQUIRED. The only [moves](#transitions) that may be asked for; who may ask is the policy's ([Moves](moves.md#who-may-ask)). A set: its order means nothing.                                                   |
| `hint`        | One sentence on what the workflow is about.                                                                                                                                                                    |

## States

| Key        | Value                                                                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`     | REQUIRED. Unique in the workflow: letters, digits, `-` and `_`, not starting with `_`.                                                                      |
| `requires` | What entering this state requires: a list of [requirements](#requirements), all of which must hold. Absent or `[]`: one ask from anybody moves a record in. |
| `hint`     | One sentence on what being in this state means, for a reader reasoning about the record.                                                                    |

A state no transition leaves is **final**.

**A requirement belongs to the state being entered**, whichever transition leads there. A way out of
a state that one person may take, where entering the usual next state needs agreement, is a state of
its own (Withdrawn), not a transition around the requirement.

## Transitions

| Key    | Value                                                                      |
| ------ | -------------------------------------------------------------------------- |
| `from` | REQUIRED. A state's name.                                                  |
| `to`   | REQUIRED. Another state's name.                                            |
| `name` | What the move is called where a person is offered it. Derived when absent. |

## Requirements

### Approvals

_Level: approvals._ `{ "kind": "approvals", "count": n, "from"? }`: `n` distinct people must ask for
the move, counting only those `from` names.

`from` names who counts, as records saying so: "the people reviewing this task" is whichever records
say they are, in the dataset's own vocabulary.

| Key           | Value                                                                                                                                    |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `entity`      | REQUIRED. The record type whose records name the people who count.                                                                       |
| `agentField`  | REQUIRED. The field of each such record holding a person's identifier.                                                                   |
| `where`       | Conditions each such record meets: field to value, equality only.                                                                        |
| `recordField` | A field of each such record that must hold the id of the record being moved: who counts for _this_ record, not for the dataset.          |
| `revokedBy`   | `{ "entity": t, "field": f }`: a record of type `t` naming one of these records in its field `f` takes it back, and it no longer counts. |

A record is taken back by another record naming it rather than by an edit, where the records are
append-only: `{ "entity": "RoleGrant", "agentField": "agent", "where": { "role": "lead" }, "revokedBy": { "entity": "RoleRevocation", "field": "grant" } }`
counts the people holding `lead` now, every grant of it that no revocation names. An engine that
cannot exclude such records counts them, and lists the conformance case `workflows.revoked-holder`
as a known gap.

`from` may instead name a **slot**, `{ "slot": "reviewer" }`: who counts as whatever the dataset
says fills that slot. A definition an app brings names its slots so, because it cannot know the
dataset's roles; the app declares each one, and each dataset wires it to a role or a kind of
involvement ([Apps as data](../../architecture/apps-as-data.md#slots)). The definition a dataset holds
has each wired slot replaced by the query it is wired to. A slot still in a held definition is
**unwired**: nobody counts, and an ask into the state is refused ([Moves](moves.md#refusals)). A slot
name is lowercase letters, digits and dashes, starting with a letter.

People count by person: two devices of one person, or an agent acting for them, are one ask.

### Evidence

_Level: evidence._ `{ "kind": "evidence", "entity": t, "where"?, "min"?, "max"?, "via"? }`: records of
type `t` matching `where` must exist, at least `min` of them (default 1) and at most `max`. With
`max: 0`, none may.

`via` ties the evidence to the record being moved:

- `{ "relation": r }`: the record holds the evidence through its own relation `r` (what was made in
  response to it, its parts);
- `{ "field": f }`: each evidence record names the record being moved in its own field `f`;
- absent: matching records anywhere in the dataset count.

The records that met a state's evidence requirements when a move into it was asked for are that
move's **evidence**, and are recorded with it ([Moves: history](moves.md#watching-and-history)).

## A valid definition

An engine MUST refuse to install a definition, changing nothing, when:

- `name` or a state's name is not of its form, or two states share a name;
- `states` is empty;
- a state has more than one `approvals` requirement;
- an `approvals` count is not a whole number of at least 1;
- an `evidence` requirement names no record type, has a `min` that is not a whole number of at least
  0, a `max` below its `min`, or a `via` naming nothing;
- a transition names a state the workflow does not have, goes from a state to itself, or appears
  twice;
- a requirement is of a kind the engine does not [enforce](README.md#what-an-engine-declares).

Installing a definition **replaces** the workflow's previous one, never merges with it: a rule left
over from an earlier version beside the new one is not a stricter rule, it is two rules. Installing
an unchanged definition changes nothing.

---

Implemented by: [`workflows.ts`](../../../packages/backend-system/shared/src/workflows.ts)
(`WorkflowDefinition`, `Requirement`, `validateWorkflowDefinition`).
Pinned by: `workflows.definition-round-trip`, `workflows.evidence`, `workflows.revoked-holder` in the backend conformance suite.
