# Workflows

A **workflow** is a set of states that a record moves through, with the moves allowed between them and what each state asks for. `WorkflowPort` is the optional port that stores the definitions, moves the records and reports where each one stands.

**Why:** A state can ask for approvals or evidence before a record enters it, and only the backend can judge that the same way for every member. Each backend declares what it supports in `WorkflowCapabilities`, so a definition that needs more is refused with a reason and does not run with a requirement missing.

**Parent:** [Backend contract](README.md)

<details><summary>How it works</summary>

1. A `WorkflowDefinition` has a `name`, the `entities` it applies to, `states` and `transitions`. A state can have `requires` and, for a final state, `onComplete`: a declared operation to call.
2. A requirement is `approvals` (a `count` from a set of agents, or a consensus `rule`) or `evidence` (records of an entity that must exist).
3. `move` asks for a state, and the same call agrees to a move that somebody else asked for. Its `MoveResult` says whether the record moved, waits for more people, or was refused.
4. `vote` accepts, rejects or abstains, `withdraw` takes an ask back, and `watch` reports every record in a workflow (`WorkflowView`). `open` starts a run that keeps its own parameters.
5. `consensusHolds(rule, tally, holdersOf)` judges a consensus rule for every backend that supports one.
6. Before a start, a proposal or a vote, the host's check judges the action against the space's [policy](../spaces/policy.md), where the backend enforces space rules.

| Backend   | How it runs a workflow                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------- |
| In memory | a state machine over its rows; supports consensus, completion and runs                                  |
| AD4M      | compiles the definition to an AD4M flow; supports approval counts and evidence, and refuses other kinds |

`WorkflowStore` gives a space's workflows to templates. The lanes of a [board](../../interface/chrome/boards.md) can show a workflow's states.

</details>

<details><summary>Where in the code</summary>

- [packages/backend-system/shared/src/workflows.ts](../../../packages/backend-system/shared/src/workflows.ts): `WorkflowPort`, `WorkflowDefinition`, `WorkflowCapabilities`, `MoveResult`; [consensus.ts](../../../packages/backend-system/shared/src/consensus.ts): `ConsensusRule`, `consensusHolds`.
- [packages/backend-system/inmemory/src/workflows.ts](../../../packages/backend-system/inmemory/src/workflows.ts): `createInMemoryWorkflowPort`.
- [packages/backend-system/ad4m/src/workflowPort.ts](../../../packages/backend-system/ad4m/src/workflowPort.ts): the AD4M port.
- [packages/app-shell/src/shared/stores/WorkflowStore.ts](../../../packages/app-shell/src/shared/stores/WorkflowStore.ts): `WorkflowStore`.
- [docs/architecture/workflows.md](../../../docs/architecture/workflows.md) and [docs/spec/workflows/](../../../docs/spec/workflows/README.md): the long form.

</details>
