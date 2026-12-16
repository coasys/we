# @we/module-testing

Test a feature module without running the app. It gives a module's store stand-ins for everything the
host would supply, and runs the same checks on a module's definition that the host does.

## What it exports

| Export                              | What it is                                                                         |
| ----------------------------------- | ---------------------------------------------------------------------------------- |
| `fakeDeps(overrides)`               | What a store is built with, set to the barest host: no kernels, no space, no agent |
| `buildStore(definition, deps)`      | The module's store, given only the kernels its manifest names                      |
| `lintModule(definition)`            | The host's own judgement of a definition, from `@we/module-shared`                 |
| `storeSurface(store)`               | What the store publishes to templates                                              |
| `fakeRecords()`, `fakeAgentData()`  | Records in a space, and in the agent's personal space, held in memory              |
| `fakeDocuments()`                   | Composed documents, as a map                                                       |
| `fakeOperations(answers)`           | Declared operations, each answered by a function you give; every call is kept      |
| `fakePresence()`, `fakeEphemeral()` | Who is here, and messages between agents                                           |
| `fakeView()`                        | The pointer and the frame, moved by the test                                       |
| `plainSignal(initial)`              | A signal as a plain closure                                                        |

```ts
import { buildStore, fakeDeps, fakeRecords, lintModule } from '@we/module-testing';

const records = fakeRecords();
const store = buildStore(myModule, fakeDeps({ kernels: { records: records.kernel } }));
// …call the store, then look at records.rows and records.writes
expect(lintModule(myModule).problems).toEqual([]);
```

[Writing a module](../../../docs/guides/writing-a-module.md#testing) has a worked example with operations.

## What to know

- **Build stores with `buildStore`, not `createStore`.** It drops a kernel the manifest forgot, as the
  app does, so the test fails where the app would.
- **The default `effect` runs once.** `fakeDeps` is not reactive. Pass a real reactivity port's `signal`
  and `effect` when the test is about something changing later.
- **`fakeEphemeral` is kinder than a real network.** It addresses one agent natively and delivers at
  least once, which AD4M does not. To test lost messages, use its `drop`.

## Changing it

A fake should do what a module can observe and no more: the host's own work is tested in the host. When
a kernel in `@we/module-shared` gains a member, give it one here too. The package is marked
framework-neutral, so it must not import Solid; `pnpm check:neutral-stores` checks.

```bash
pnpm --filter @we/module-testing test
```
