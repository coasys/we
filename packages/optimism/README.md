# @we/optimism

Showing a change before it has been saved and read back. A write takes a moment to return through the
backend, and until then the screen would show the old value, as if the press had failed. This package
holds the new value meanwhile, and decides when to stop.

It also holds one rule about saved data: when a person has written from two devices, which of their
records counts.

## Holding a value

| Function    | Call it when                                                                  |
| ----------- | ----------------------------------------------------------------------------- |
| `hold`      | A write goes out                                                              |
| `done`      | That write has succeeded. The value stays until the data moves                |
| `reconcile` | Something has just been drawn. It drops each hold the data has caught up with |

Each takes the current `Holds` and returns the next; nothing is stored here. If a write fails, remove its
hold yourself. `DEFAULT_TTL_MS` is the longest any hold stands.

```ts
import { done, hold, type Holds, reconcile } from '@we/optimism';

let holds: Holds<string> = {};
holds = hold(holds, card.id, 'done');
await save(card.id, 'done');
holds = done(holds, card.id);
// after each draw, with what the data said:
holds = reconcile(holds, (id) => statusOf(id), { same: (a, b) => a === b });
```

In WE the one user of these is `@we/entities`, whose predictions cover every declared operation. **A
feature that writes through an operation already gets this** and should not add holds of its own. See
[`@we/entities`](../entities/README.md).

## One person, several devices

| Export                                            | What it does                                       |
| ------------------------------------------------- | -------------------------------------------------- |
| `compareWritten`, `newestWritten`                 | Which of two records, or of many, was written last |
| `newestPerPerson`                                 | One record for each person                         |
| `keepNewestAcrossDevices`, `replaceAcrossDevices` | Removing a person's older records after a write    |

Votes, reactions and assignments all read through `compareWritten`, so every screen picks the same record
even where an older one could not be removed.

## Changing it

- **It never predicts a merge.** It shows what was asked for, then gives way to whatever comes back.
- **`undefined` from `reconcile`'s reader means "not drawn".** It is not evidence that a value changed.
- The comment at the top of `src/index.ts` gives the five rules and what each prevents. Read it first.
- No dependencies and no framework: `pnpm check:neutral-stores` refuses Solid here.

```bash
pnpm --filter @we/optimism test
```
