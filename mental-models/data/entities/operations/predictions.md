# Predictions

A **prediction** is the set of writes that one invocation of a declared operation is predicted to make, drawn by every read until the real rows replace it. `speculateOperation` makes it: the same runner, over the dataset as this host sees it, with every write recorded instead of made.

**Why:** On AD4M a write comes back through a subscription after about a second, and a control that shows the old value for that long reads as a failed press. The speculation and the real run share one invocation id, so the ids they derive are equal. A real row then retires its prediction by id, not by a guess. A speculation that fails draws nothing, so a write that the backend will refuse never looks as if it worked.

**Parent:** [Declared operations](README.md)

<details><summary>How it works</summary>

1. `createPredictions()` makes one `Predictions` per composition. `composeStores` binds it with `bindPredictions`.
2. `invoke` starts the speculation and the real run together, without awaiting the speculation, and calls `predict(dataset, invocationId, writes)` when the speculation returns, unless the real run has already settled. The real run calls `landed` when it returns, or `withdraw` when it fails.
3. Speculations run one after another per dataset, so each one reads the predictions made before it.
4. A speculation reads the rows that the live reads on screen already hold, where those are enough (`heldAnswer`, `heldRows`).
5. Reads draw predictions in two places. An entity proxy wraps `query`, `findAll` and `findOne` with `withPredictions`. `withPredictedReads` wraps the renderer's data bindings, so a template's `$query` draws them too.
6. A preview (`invoke` with `preview`) draws an operation's writes while a person still chooses, and writes nothing.
7. `applyPredictions` lays the predicted writes over a result by id.
8. A live read stops drawing a prediction by the [optimism](optimism.md) rules, judged per read. A one-shot read draws only predictions whose real run is still going.

</details>

<details><summary>Where in the code</summary>

- [packages/entities/src/operations/speculate.ts](../../../../packages/entities/src/operations/speculate.ts): `speculateOperation`, `onSpeculationMiss`.
- [packages/entities/src/predictions/](../../../../packages/entities/src/predictions): `registry.ts` (`createPredictions`, `Predictions`, `PredictedWrite`, `bindPredictions`), `overlay.ts` (`applyPredictions`, `predictionFingerprint`), `live.ts` (`withPredictions`), `previews.ts` (`PreviewLayer`), `held.ts`.
- [packages/entities/src/entityProxy.ts](../../../../packages/entities/src/entityProxy.ts): `PREDICTED_READS`.
- [packages/app-shell/src/shared/predictedBindings.ts](../../../../packages/app-shell/src/shared/predictedBindings.ts): `withPredictedReads`.
- [packages/app-shell/src/shared/invokeOperation.ts](../../../../packages/app-shell/src/shared/invokeOperation.ts): where `invoke` speculates and predicts.

</details>
