# The reactivity system

How a store holds state that the screen follows, without knowing which UI framework is drawing it. A store
is given a `ReactivityPort` (signals, memos, effects and a few more) and uses that instead of
importing Solid.

| Package                | Where               | Role                                                                           |
| ---------------------- | ------------------- | ------------------------------------------------------------------------------ |
| `@we/reactivity`       | `shared/`           | The port, and under `/testing` a second implementation and the guarantee suite |
| `@we/reactivity-solid` | `frameworks/solid/` | `solidReactivity`: the port as Solid provides it                               |

**Read [`shared/README.md`](./shared/README.md)** for the port itself, the three timing guarantees a store
may rely on, and what belongs in each package.

```ts
import { solidReactivity } from '@we/reactivity-solid';

const [count, setCount] = solidReactivity.signal(0);
setCount(1);
count(); // 1
```

Only a host, a Solid binding or a test imports `@we/reactivity-solid`. A store or a module takes the port
it is given.

A setter takes a value, not an updater as Solid's does: `setCount((n) => n + 1)` would store the function.

## Adding a framework

Add a package under `frameworks/` that exports a `ReactivityPort`, and run
`describeReactivityGuarantees` from `@we/reactivity/testing` against it.
`frameworks/solid/src/index.test.ts` is the example. It has to pass the whole suite.

## Testing

```bash
pnpm --filter @we/reactivity --filter @we/reactivity-solid test
pnpm check:neutral-stores
```

The second fails if a package marked framework-neutral imports Solid.
