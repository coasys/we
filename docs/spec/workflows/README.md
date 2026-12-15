# Workflows

**Spec version 0.1 (draft).** Offered as the starting point for a shared workflows spec. Until one is
agreed, this is WE's.

A **workflow** is a set of rules over a record's state: the states a record can be in, the moves
allowed between them, and what entering a state requires, such as a number of people agreeing or a
record being there. A record **moves** when somebody asks for a move and what the state requires is
met. A task going from "doing" to "done" once a reviewer agrees, a proposal going to "accepted" once
three members have, a request going to "approved" once a document is attached: each is a workflow.

This spec defines a workflow's definition, what asking for a move does and answers, and what an
engine says about how strongly it keeps the rules. It defines nothing about how an engine keeps them:
a server applying each rule in a transaction, and replicas each deriving a record's state from the
votes they hold, both conform as long as they answer as this spec says.

## Reuses, restricts, adds

**Reuses:**

| Standard                                   | For                                                                                                                                                                                                         |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [SCXML](https://www.w3.org/TR/scxml/)      | The terms of a state machine: a **state**, a **transition** from one state to another, a **guard** a transition waits on. A definition reads as a flat SCXML machine with no events but "a move asked for". |
| [Records](../records/README.md)            | What moves: a record, by its id.                                                                                                                                                                            |
| [Query](../query/core.md#the-where-object) | The where-object, for the conditions of what a state requires.                                                                                                                                              |

**Restricts:** of SCXML, flat states only (no nesting, no parallel states, no history states), no
executable content but a final state's one call to a declared operation, no events other than asking
for a move.

**Adds:**

- **requirements** a state asks before a record may enter it: **approvals** (a number of distinct
  people asking, perhaps only some people) and **evidence** (records that must be there, or must not);
- **asking and agreeing as one act**: a move is asked for, and each further ask counts toward its
  approvals;
- **the outcome of asking**, typed: moved, waiting, refused (and why), stalled, or pending;
- **completion**: a final state may call a declared operation, whose writes land with the move into it;
- **runs apart from records**: a run opened for one invocation of an operation needing agreement, with
  the invocation's params kept until it completes, so one record can have many such runs, each
  completing once;
- **declared enforcement**: whether one authority keeps the rules or every replica does, whether a
  move's evidence is sealed, and what happens when two moves are agreed at once.

## Contents

| File                          | What it specifies                                                                                     |
| ----------------------------- | ----------------------------------------------------------------------------------------------------- |
| [This file](#levels)          | What a workflow is, levels, terms, what an engine declares.                                           |
| [Definition](definition.md)   | A workflow's definition: states, transitions, requirements; a valid definition.                       |
| [Moves](moves.md)             | Starting a record, asking for a move and its outcomes, withdrawing, watching, history.                |
| [Conformance](conformance.md) | The vectors: steps on a dataset and their answers, the runner contract, and how answers are compared. |

## Levels

| Level          | What it holds                                                                                                                             | Requires   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **core**       | Definitions, states and transitions; starting, moving, withdrawing, watching and history; moves with no requirement.                      | —          |
| **approvals**  | The `approvals` requirement.                                                                                                              | core       |
| **evidence**   | The `evidence` requirement, and a move's evidence recorded.                                                                               | core       |
| **consensus**  | An approvals requirement's `rule` beyond a plain count, and votes against and abstentions counted by it.                                  | approvals  |
| **completion** | A final state's `onComplete`: the operation a record entering it calls, as part of the move.                                              | core       |
| **runs**       | Runs opened apart from records, each with params of its own ([Moves: opened runs](moves.md#opened-runs)), and a definition's `operation`. | completion |

An engine refuses to install a definition using a requirement whose level it does not implement.

## What an engine declares

An engine says, as data, how it keeps a workflow's rules, and a reader shows that rather than
guessing:

| Member           | Says                                                                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requirements`   | The requirement kinds it enforces: its levels.                                                                                                                                                                                              |
| `enforcement`    | `server`: one authority applies every rule, and nobody gets round it. `peers`: every member's software applies the rules to what it holds; a member running other software can write past them, and nobody else's replica shows the result. |
| `sealedEvidence` | Whether a move's evidence is sealed: a later edit to an evidence record does not change what the move was agreed on.                                                                                                                        |
| `contention`     | When two moves out of one state are both agreed: `stall` (neither happens, and the record is [stalled](moves.md#outcomes) until somebody withdraws) or `first` (the earlier one happens).                                                   |

> **Why declared.** A rule kept by a server and a rule kept by each member's software are both rules,
> and both worth having; but a person deciding whether to rely on one should be told which it is.

## A workflow does not stop a write

A workflow governs moves, not writes: a record's other fields stay as writable as the dataset's
[policy](../policy/README.md) makes them.

The one exception is a field naming the record's state where no workflow governs it (a task's
`status`, where the task's workflow is written from the dataset's states). A write of that field which
would put the record into a state asking for agreement is refused (`needs-agreement`, [Policy:
refusals](../policy/judgement.md#refusals)): the move is asked for instead.

### A record's state

A record's state in a workflow is where the workflow has it, derived from the asks and moves, and
nobody writes it. A record the workflow has not seen has no state in it. Where a dataset also keeps a
field naming a record's state, for records no workflow governs, a reader takes **the workflow's state
where the record has one, and the field's otherwise**, and nothing writes the workflow's state back
into the field: a field that copied it would be a second state, which a write could put out of step
with the asks. A record that stood somewhere before its workflow did enters the workflow there on its
first move ([Moves](moves.md#entering-a-workflow)), so a workflow that begins to govern records needs
nothing done to them.

## Terms

| Term            | Meaning                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------- |
| **Workflow**    | A definition: states, transitions and what each state requires.                                 |
| **State**       | Where a record stands in a workflow.                                                            |
| **Transition**  | A move a workflow allows, from one state to another.                                            |
| **Requirement** | Something that must hold before a record enters a state.                                        |
| **Ask**         | One person asking for a move. Asking again for a move already asked for is agreeing with it.    |
| **Vote**        | One person's last word on a waiting move: for it (an ask), against it, or abstaining.           |
| **Move**        | A record going from one state to another, once what the state requires holds.                   |
| **Evidence**    | The records that met a state's evidence requirements when its move was asked for.               |
| **Completion**  | A record entering a final state, and the operation that state calls, as one.                    |
| **Receipt**     | The move that completed a run, as a completion's args read it.                                  |
| **Run**         | One way through a workflow: a record's own, or one opened apart from records, by its address.   |
| **Opened run**  | A run opened for one invocation, about a record or none, holding the params it was opened with. |

## Open for the shared version

1. **The definition's encoding.** An engine may store a workflow in an encoding of its own (a flow in a graph, with an entry state of its own and guards as queries). This draft's definition is JSON, and such an encoding is one engine's binding of it. A workflow written by another application, carrying more
   than this definition holds, is read but not edited.
2. **Refusal kinds.** This draft's refusals ([Moves](moves.md#refusals)) and those of an engine that derives state from replicated votes (a target that cannot follow, a guard unmet on this replica, two moves contested, a stale proposal) map onto each other but are not the same list. One list, or a declared mapping.
3. **Conditions.** A requirement's conditions are equality only. The where-object is the richer form
   this family uses elsewhere.
4. **A step's outputs and an AI check.** Some engines can require a final step's outputs, with
   receipts, and a semantic check by a model. Not in this version.

## Pending renames

| Key today    | Means                                                 | Proposed      |
| ------------ | ----------------------------------------------------- | ------------- |
| `entities`   | the record types a workflow moves                     | `types`       |
| `agentField` | the field naming a person who counts toward approvals | `personField` |

---

Implemented by: [`workflows.ts`](../../../packages/backend-system/shared/src/workflows.ts)
(`WorkflowPort`, `WorkflowDefinition`, `validateWorkflowDefinition`); the in-memory engine
([`inmemory/src/workflows.ts`](../../../packages/backend-system/inmemory/src/workflows.ts)) and the production adapter's ([`workflowPort.ts`](../../../packages/backend-system/ad4m/src/workflowPort.ts)).
Pinned by: the [workflow vectors](conformance.md), which every backend's conformance suite runs as
its `workflows.*` cases.
