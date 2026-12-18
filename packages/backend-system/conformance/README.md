# @we/backend-conformance

What WE expects of a backend, as tests. Use it when you write a backend, change the backend contract, or
implement one of the specs somewhere else.

It holds two things, for two readers.

## The suite, for a backend WE runs on

`describeBackendConformance(name, harness)` runs every case against the ports your backend provides. You
write the `ConformanceHarness`: how to set up a fresh dataset for each case, how long a write takes to come
back, and which query levels you support.

- To copy for a backend that runs in the test process:
  [`inmemory/tests/portsConformance.test.ts`](../inmemory/tests/portsConformance.test.ts)
- To copy for one that needs a running process:
  [`ad4m/tests/live/conformance.live.ts`](../ad4m/tests/live/conformance.live.ts)

**A case your backend fails is declared, not skipped.** List it in `knownGaps` with the reason. It then runs
inverted: it passes while the gap is open and fails the day the gap closes, so the entry gets removed.
`knownOrderGaps` is for a case that is wrong only in its order, and `knownIntermittent` for one that fails
only some of the time. The comment at the top of `src/index.ts` says how each one runs.

## The vectors, for an implementation in any language

`vectors/` holds plain JSON cases for the [specs](../../../docs/spec/README.md), one folder per family:
operations, policy, query, records and workflows. Each spec's own conformance page gives the format and the
functions to write.

`runners/` runs the operations, policy and workflow vectors against any implementation that can be called
from JavaScript. The runners need Node and nothing from WE. The `we-*.mjs` files bind WE's own
implementation to the same contract.

## Working here

- Tests: `pnpm --filter @we/backend-conformance test`. The backends run the suite in their own tests.
- Recorded vectors are written by a script and never by hand: `record:operations`, `record:suites` and
  `record:workflows`.
- A vector set with a `CHANGELOG.md` is versioned: say there what a change to it means for an implementer.
