# Optimism

**Optimism** (`@we/optimism`) is the lifecycle of a value that the screen draws before its write comes back: what is held, when it is believed, and when the data has overtaken it. A **hold** is one such value, by key, with the data's value at the first draw after the write as its baseline. [Predictions](predictions.md) apply it per read.

**Why:** The hold is a promise about presentation, not a prediction of the merge. On AD4M an ordered relation can converge to a list that neither writer wrote, so the hold never merges, renumbers or breaks a tie. It gives way to the next answer from the data. It is not a cache and not part of the backend contract, so nothing can trust it as data.

**Parent:** [Declared operations](README.md)

<details><summary>How it works</summary>

The five rules:

1. **Release only on failure.** A successful write does not release its hold, because the promise resolves before the data arrives.
2. **Settle on the data moving, not on it agreeing.** A hold retires when the data differs from the baseline, even if a peer's write makes it differ.
3. **Take the baseline at the first draw**, not at hold time, so no extra read is needed.
4. **Nothing settles while a write is still going.** A hold counts the writes behind it (`writing`) and is judged only after the last one returns, against a fresh baseline.
5. **A backstop.** A hold older than `ttlMs` (`DEFAULT_TTL_MS`, 10 000 ms) is not believed.

| Function                              | Use                                                                   |
| ------------------------------------- | --------------------------------------------------------------------- |
| `hold(holds, key, value)`             | a write goes out; the hold counts it                                  |
| `done(holds, key)`                    | the write returned; the hold stays, and takes a fresh baseline        |
| `reconcile(holds, observedBy, rules)` | take a baseline, or drop a hold whose data has moved or that is stale |

The functions are pure: each takes `Holds` and returns `Holds`. `Rules` gives `same`, how two values compare, and `ttlMs`.

</details>

<details><summary>Where in the code</summary>

- [packages/optimism/src/index.ts](../../../../packages/optimism/src/index.ts): `Held`, `Holds`, `Rules`, `DEFAULT_TTL_MS`, `hold`, `done`, `reconcile`.
- [packages/entities/src/predictions/live.ts](../../../../packages/entities/src/predictions/live.ts): the rules applied to a live read.

</details>
