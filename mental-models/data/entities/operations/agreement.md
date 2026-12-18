# Agreement

An **agreement** is a part of a declared operation that says who must agree before the operation runs. Invoking such an operation writes nothing at first: it opens a run of a small [workflow](../../backend/workflows.md), and the operation runs when the last person needed agrees.

**Why:** The rule sits in the definition, beside the steps it guards, so every caller meets it: a template, a store, a module or an agent. The host reuses the workflow port to ask and to count, so agreement on an operation and agreement on a state have one implementation.

**Parent:** [Declared operations](README.md)

<details><summary>How it works</summary>

1. `OperationDefinition.agreement` is an `OperationAgreement`: a `count` of people with who they are `from`, or a consensus `rule`. `on` names the parameter that holds the record the agreement is about.
2. `agreementWorkflow(operation, definition)` derives the workflow from the definition. It has two states, `proposed` and `agreed`.
3. `invoke` hands the operation to `invokeWithAgreement`, which opens a run with the arguments kept on it and answers `pending`. When the invoker's own ask is enough, the operation runs at once.
4. Other people agree through the workflow. The ask that completes the agreement runs the operation with the kept arguments, as the person who asked last.
5. `runOperation` refuses such an operation with `needsAgreement` when it is called without a completed agreement.

An agreement needs a workflow port that supports `consensus`, `completion` and `runs`. The in-memory backend declares all three. The AD4M backend declares none of them.

</details>

<details><summary>Where in the code</summary>

- [packages/backend-system/shared/src/manifest.ts](../../../../packages/backend-system/shared/src/manifest.ts): `OperationAgreement`.
- [packages/backend-system/shared/src/agreement.ts](../../../../packages/backend-system/shared/src/agreement.ts): `agreementWorkflow`, `agreementRule`, `agreementProblems`.
- [packages/entities/src/operations/agreement.ts](../../../../packages/entities/src/operations/agreement.ts): `invokeWithAgreement`.
- [packages/app-shell/src/shared/invokeOperation.ts](../../../../packages/app-shell/src/shared/invokeOperation.ts): where the host's `invoke` uses it.
- [packages/backend-system/conformance/src/agreementVectors.ts](../../../../packages/backend-system/conformance/src/agreementVectors.ts): the vectors.

</details>
