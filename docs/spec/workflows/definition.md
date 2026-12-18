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

| Key           | Value                                                                                                                                                                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | REQUIRED. The workflow's name within its dataset: letters and digits.                                                                                                                                                                                                                     |
| `entities`    | REQUIRED. The record types a record moved through it may be. `[]`: any record.                                                                                                                                                                                                            |
| `states`      | REQUIRED. The [states](#states), in order, at least one. A record the workflow has not seen starts in the first, unless whoever moves it says where it already stands ([Moves](moves.md#entering-a-workflow)).                                                                            |
| `transitions` | REQUIRED. The only [moves](#transitions) that may be asked for; who may ask is the policy's ([Moves](moves.md#who-may-ask)). A set: its order means nothing.                                                                                                                              |
| `hint`        | One sentence on what the workflow is about.                                                                                                                                                                                                                                               |
| `operation`   | _Level: runs._ The declared operation this workflow is short for, by its qualified name: an operation needing agreement ([Operations: format](../operations/format.md#agreement)). Its runs are [opened](moves.md#opened-runs), one per invocation; a record has no run of its own in it. |

## States

| Key          | Value                                                                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`       | REQUIRED. Unique in the workflow: letters, digits, `-` and `_`, not starting with `_`.                                                                      |
| `requires`   | What entering this state requires: a list of [requirements](#requirements), all of which must hold. Absent or `[]`: one ask from anybody moves a record in. |
| `hint`       | One sentence on what being in this state means, for a reader reasoning about the record.                                                                    |
| `onComplete` | For a final state only: the operation a record entering it calls ([Completion](#completion)).                                                               |

A state no transition leaves is **final**.

**A requirement belongs to the state being entered**, whichever transition leads there. A way out of
a state that one person may take, where entering the usual next state needs agreement, is a state of
its own (Withdrawn), not a transition around the requirement.

## Completion

_Level: completion._ A final state may name a declared [operation](../operations/README.md) that a
record entering it calls: `{ "call": "<namespace>.<name>", "args"?: { … } }`. Entering the state
**completes** the record's run, and the operation is what completing it writes:

```json
{
  "name": "adopted",
  "requires": [{ "kind": "approvals", "rule": { "majority": true, "of": { "role": "member" } } }],
  "onComplete": {
    "call": "decisions.adopt",
    "args": { "proposal": { "$": "this.id" }, "adoptedAt": { "$": "receipt.at" } }
  }
}
```

| Key    | Value                                                                                                                            |
| ------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `call` | REQUIRED. The operation, by its qualified name.                                                                                  |
| `args` | Its params, by name: values in the operation format, whose expressions read `this` and `receipt` and nothing else. Absent: `{}`. |

- **`this`** is the record that completed, as it stands when the operation runs: its fields, its
  relations as ids, `id` and `author`.
- **`receipt`** is the move that completed it: `workflow`, `record`, `from`, `to`, `by` (the person
  whose ask made the move), `approvers`, `evidence`, `at` (when, as RFC 3339 text) and `note`; for an
  [opened run](moves.md#opened-runs), also `run` (its address) and `params` (what it was opened with),
  and `record` only when the run is about one. A run about no record has no `this`.

The operation runs as `by`, under the dataset's policy like any write of theirs, and reads only
within the **closed list**: the record, the records its relations reach, and what the run makes
([Operations: the closed list](../operations/execution.md#the-closed-list)). How a move into the
state goes, and what happens when completing it is refused or the operation fails, is in
[Moves: completing a run](moves.md#completing-a-run).

Only a final state completes. A record can leave any other state, so a state it may enter many times
would run the operation each time, and a reader could not say from the state whether it had.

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

### Consensus rules

_Level: consensus._ `{ "kind": "approvals", "rule": r }`: in place of `count` (never beside it), a rule
over the votes on the move ([Moves: voting against](moves.md#voting-against)). Each person's last vote
on a move is `accept` (asking for it), `reject` or `abstain`; the move happens the first time the rule
holds over them.

| Form                          | Holds when                                                            |
| ----------------------------- | --------------------------------------------------------------------- |
| `{ "atLeast": n, "of"? }`     | at least `n` distinct people of `of` accept — what `count` means      |
| `{ "ratio": r, "of" }`        | the people of `of` who accept are at least `r` times its holders      |
| `{ "majority": true, "of"? }` | more people of `of` accept than reject; abstaining counts for neither |
| `{ "every": true, "of" }`     | every holder of `of` accepts                                          |
| `{ "noVeto": true, "of"? }`   | nobody of `of` rejects                                                |
| `{ "allOf": [r, …] }`         | every rule listed holds                                               |
| `{ "anyOf": [r, …] }`         | at least one rule listed holds                                        |

`of` names who counts, and absent means anybody:

| `of`               | Names                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `"members"`        | anybody — the same as leaving `of` out                                                      |
| `{ "role": name }` | the people holding the dataset's role `name` now: its grants, less those a revocation names |
| `{ "part": kind }` | the people holding an involvement of `kind` in the record moved                             |
| `{ "slot": name }` | whoever the dataset wires the app's slot to, as `from` does ([above](#approvals))           |
| a query            | as `from` names people ([above](#approvals))                                                |

The **holders** of `of` are the people it names when the rule is judged, not when each vote was
cast: a person whose role is revoked stops counting, and their vote with them. `ratio` and `every`
count against the holders, so their `of` MUST name a set (never `members`). Where `of` names nobody,
`ratio` and `every` hold — `0 ≥ r × 0` — and a step that should not open to nobody adds
`{ "atLeast": 1, "of": … }` beside it in an `allOf`. A tie under `majority` does not hold. A rule is
judged only when somebody asks, so `noVeto` alone moves on the first ask nobody has rejected yet;
it is meant to be combined, `{ "allOf": [{ "atLeast": 2 }, { "noVeto": true, "of": { "role": "lead" } }] }`.

A plain count is the approvals level: `{ "rule": { "atLeast": n, "of": q } }` is `count: n, from: q`.
Every other form is the consensus level, and an engine that does not declare it refuses the
definition ([A valid definition](#a-valid-definition)).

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
- an `approvals` count is not a whole number of at least 1, or a requirement has both `count` and
  `rule`, or neither;
- a rule is not exactly one of its forms, combines no rules, has an `atLeast` that is not a whole
  number of at least 1 or a `ratio` outside (0, 1], writes `majority`, `every` or `noVeto` as anything
  but `true`, asks `ratio` or `every` of everybody, or counts an `of` it cannot name;
- an `evidence` requirement names no record type, has a `min` that is not a whole number of at least
  0, a `max` below its `min`, or a `via` naming nothing;
- a transition names a state the workflow does not have, goes from a state to itself, or appears
  twice;
- a requirement is of a kind the engine does not [enforce](README.md#what-an-engine-declares);
- a state has an `onComplete` and a transition leaves it, its `call` is not an operation's qualified
  name, or its `args` are not an object; or the engine does not declare the completion level;
- the operation an `onComplete` calls is not registered, its args read a name other than `this` and
  `receipt`, or it, or an operation it calls, has a `find` that is neither scoped nor names its
  records by id ([Operations: the closed list](../operations/execution.md#the-closed-list));
- the operation an `onComplete` calls [needs agreement](../operations/format.md#agreement) and entering
  the state does not ask for at least as much
  ([Operations: covering an agreement](../operations/format.md#covering-an-agreement)), or it calls an
  operation that needs agreement: no workflow is a way round what an operation asks;
- it has an `operation` that is not an operation's qualified name, or no state's `onComplete` calls
  it; or the engine does not declare the runs level.

Installing a definition **replaces** the workflow's previous one, never merges with it: a rule left
over from an earlier version beside the new one is not a stricter rule, it is two rules. Installing
an unchanged definition changes nothing.

---

Implemented by: [`workflows.ts`](../../../packages/backend-system/shared/src/workflows.ts)
(`WorkflowDefinition`, `Requirement`, `validateWorkflowDefinition`);
[`consensus.ts`](../../../packages/backend-system/shared/src/consensus.ts) (`consensusHolds`, the one test of a rule every engine and `canAt()` share).
Pinned by: the [workflow vectors](conformance.md) `definition-round-trip` and `evidence`;
`workflows.revoked-holder` in the backend conformance suite; the completion vectors ([`completion.json`](../../../packages/backend-system/conformance/vectors/workflows/completion.json), `workflows.completion.*`: a completion calling an operation, reading through relations, a read off the closed list refused when it runs and when installed, an operation that fails, a completion the policy refuses); and the consensus
vectors ([`consensus.json`](../../../packages/backend-system/conformance/vectors/workflows/consensus.json):
ties, nobody holding a role, a revoked holder, a changed mind), which the suite replays against every
engine declaring the consensus level (`workflows.consensus.*`).
