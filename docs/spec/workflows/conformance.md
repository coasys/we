# Workflows: conformance

The workflow suite is a set of language-neutral files under
[`vectors/workflows/`](../../../packages/backend-system/conformance/vectors/workflows/), each valid
against the schema beside it that its `$schema` names. The file holds everything a case needs. There
are four kinds of file, each with its own contract ([The runner](#the-runner)):

| File                                                                                                | Cases                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`workflows.json`](../../../packages/backend-system/conformance/vectors/workflows/workflows.json)   | Sequences of steps on one fresh dataset, each step with the answer it expects: the record types, definitions and records each case starts with are in the file.       |
| [`consensus.json`](../../../packages/backend-system/conformance/vectors/workflows/consensus.json)   | [Consensus rules](definition.md#consensus-rules): a rule, the role grants it counts against, the votes in order; whether it holds and at which vote the record moves. |
| [`completion.json`](../../../packages/backend-system/conformance/vectors/workflows/completion.json) | A final state that [calls an operation](definition.md#completion): the records, the operation, who asks, and what each ask comes to.                                  |
| [`agreement.json`](../../../packages/backend-system/conformance/vectors/workflows/agreement.json)   | An operation that [needs agreement](../operations/format.md#agreement): who invokes it with which args, who agrees, rejects or withdraws, and what each comes to.     |

The cases were recorded on the reference implementation and are re-recorded only on purpose. As for
the [operations vectors](../operations/conformance.md), an implementation that disagrees with one
opens a question about the spec rather than re-recording the case.

## The file

Every file starts with the same header: `$schema`, `family`, `version`, `spec`, `about` (how a case is
run, in a sentence) and `compare`. `workflows.json` is
`{ $schema, family, version, spec, about, compare, entities, definitions, cases }`:

| Member        | Holds                                                                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `$schema`     | The schema the file is valid against, beside it.                                                                                                               |
| `family`      | `"workflows"`.                                                                                                                                                 |
| `version`     | The vector set's version ([Versions](#versions)).                                                                                                              |
| `spec`        | The spec and its version the cases pin: `{ "name": "workflows", "version": "0.1" }`.                                                                           |
| `compare`     | How an answer is compared with what a step expects ([Comparing](#comparing)).                                                                                  |
| `entities`    | The record types every case's dataset holds, in the [operations data model](../operations/README.md#the-data-model): `{ "properties", "relations" }` for each. |
| `definitions` | Named [definitions](definition.md), which an `install` step names.                                                                                             |
| `cases`       | `{ id, note, dataset, steps }`: `dataset` the records the case starts with, as `{ entity, id, fields, relations? }`, and `steps` what is done, in order.       |

Every step is `{ do, …, expect }`, and some carry `settles: true` ([Running](#the-runner)):

| `do`       | Its other members                      | Does                                                                                                   | Answers                                                                       |
| ---------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `install`  | `definition`: a key of `definitions`   | Installs the definition ([Definition](definition.md)).                                                 | `null`, or `{ "refused": true }` when the engine refuses it                   |
| `read`     | `workflow`                             | Reads a workflow's definition.                                                                         | the definition, or `null`                                                     |
| `list`     | —                                      | Lists the dataset's workflows.                                                                         | `[{ name, editable, records }]`                                               |
| `remove`   | `workflow`                             | Removes a workflow.                                                                                    | `null`, or `{ "refused": true }`                                              |
| `start`    | `workflow`, `record`, `at`?            | [Starts](moves.md) a record in the workflow.                                                           | where it stands: `{ record, state, waiting, stalled, since?, lastActivity? }` |
| `move`     | `workflow`, `record`, `to`, `options`? | Asks for a [move](moves.md); `options` is `{ from?, note? }`.                                          | the [outcome](moves.md#outcomes)                                              |
| `vote`     | `workflow`, `record`, `to`, `value`    | Votes on the [move](moves.md#voting-against) into `to`: `value` is `reject` (against it) or `abstain`. | the [outcome](moves.md#outcomes)                                              |
| `withdraw` | `workflow`, `record`                   | Withdraws the invoker's asks on the record.                                                            | how many were withdrawn                                                       |
| `history`  | `workflow`, `record`                   | Reads the record's moves, oldest first.                                                                | `[{ from, to, approvers, evidence, note?, at? }]`                             |
| `view`     | `workflow`                             | What a watch of the workflow delivers now: open one, take its first delivery, stop it.                 | `{ workflow, items }`                                                         |
| `create`   | `entity`, `id`, `fields`               | Writes a record outside any workflow, with the id given.                                               | `null`                                                                        |
| `link`     | `entity`, `id`, `relation`, `target`   | Adds `target` to the record's to-many `relation`.                                                      | `null`                                                                        |

**The invoker.** Every case is run by one person, `did:example:invoker`, who writes the seed records
and takes every step. A runner runs each case as a key of its own: wherever the file names the invoker
it puts that key's id, and wherever the id comes back (an approver, an asker) it reads it as the
invoker's name. One person per case means nothing in the suite is agreed by two people: an engine's
handling of several people is its own suite's.

## The runner

An implementation writes one function for each kind of file it runs:

```
workflows.json    open(file, case) → { step(step) → answer, close?() }
consensus.json    holds(rule, grants, votes) → boolean
completion.json   complete(file, case) → { asks, titles, state } | { refusedAtInstall: true }
agreement.json    invoke(file, case) → { steps, titles }
```

Any of them may answer with a promise. A runner skips a kind whose function an implementation does not
have, and says so: a rule library with no engine runs `consensus.json` alone.

**Steps.** `open` makes a fresh dataset holding the file's `entities` and the case's `dataset`, written
as the invoker. `step` takes one step as the invoker, with an `install`'s `definition` already looked
up in the file's `definitions`, and answers what the table above says. `close` lets the dataset go.
A runner calls `step` for each step in order and compares its answer with `expect`; a case stops at
the first step that differs, since every later step stands on it. A step that only reads (`read`,
`list`, `view`, `history`), or one marked `settles`, may be repeated until it matches, within the
runner's own time limit: an engine whose writes arrive a moment later is not wrong. `settles` is set
only on a step that writes nothing until it answers as expected, such as a move refused until its
evidence has arrived.

**Consensus.** A case is `{ id, about, rule, grants, votes, holds, movesAt }`. `grants` are
`{ role, agent, revoked? }`: a revoked grant holds nothing. `votes` are `{ by, value }` in the order
cast, `value` one of `accept`, `reject`, `abstain`; the first is always an accept, since a vote is on a
move somebody asked for. `holds(rule, grants, votes)` answers whether the rule holds, where `votes` is
each voter's last vote, `{ [agent]: value }`. The runner replays the votes: the record moves at the
first accept after which the rule holds (`movesAt`, the vote's index, or `null` when it never does),
since a move happens the moment it does and a vote against moves nothing; `holds` is the answer over
everybody's last vote. The two are compared as `{ "consensus": { holds, movesAt } }`.

**Completion.** A case is `{ id, about, records, onComplete, count, deny?, refusedAtInstall?, asks,
titles, state }`. `complete` makes `records` in order, as the file's `Errand` type (`mentions` names
earlier records by key), declares the file's `operations` under its `namespace`, and installs a
workflow over `Errand` from `open` into a final `done` that needs `count` approvals and calls
`onComplete` (a string arg `@key` names the record made under that key). The last record goes through
it. Then it asks for each move into `done` in order, as the ask's `by`, with the policy letting no one
in `deny` complete a run (the `<workflow>.complete` action). It answers, for each ask, its `outcome`;
for a waiting move whose state's requirements hold, what `held` it back (`{ by: "policy" }`, or
`{ by: "operation", error: { class, code } }`); for a move that completed, what the operation returned
(`completed`, absent when it returned nothing); then every record's title by key, and the state the
record ends in. A definition the engine refuses to install answers `{ refusedAtInstall: true }`. The
answer is compared with the case's under `complete`. A completion case asks as several people, so an
implementation runs it with a key for each.

**Agreement.** A case is `{ id, about, records, steps, titles }`. `invoke` makes `records` in
order, as the file's `Errand` type, and declares the file's `operations`, each with its `agreement`,
under its `namespace`. Then it takes each step in order, as the step's `by`: an `invoke` of an
operation with `args` (a string arg `@key` names the record made under that key), or an `agree`,
`reject` or `withdraw` on the run with that number, counting the runs the case's invocations opened
from 0. An invoke answers `{ status: "pending", why, run, approvers }`, `{ status: "done", value }`
or `{ status: "refused", why }`; a vote answers its move's `outcome`, with `approvers` when it waits
and `completed` (what the operation returned, or `null`) when it completed the run; a withdraw answers
`{ withdrawn: n }`. Then every record's title. The answer is compared with the case's under `invoke`.
A run is opened apart from any record, so an implementation without the [`runs` level](README.md#levels)
skips the file, and says so.

An implementation conforms to a version of the set when every case of every file runs to the end
matching.

[`runners/workflows.mjs`](../../../packages/backend-system/conformance/runners/workflows.mjs) is that
runner for any implementation callable from JavaScript. It needs Node and nothing else, and with no
files named runs every file of the set:

```sh
node runners/workflows.mjs --implementation ./my-workflows.mjs --settle 2000
```

WE runs every backend's workflow port through the same runner, with its side of the contract written
once ([`workflowVectors.ts`](../../../packages/backend-system/conformance/src/workflowVectors.ts),
[`completionVectors.ts`](../../../packages/backend-system/conformance/src/completionVectors.ts),
[`agreementVectors.ts`](../../../packages/backend-system/conformance/src/agreementVectors.ts)), and its
consensus rule through [`runners/we-workflows.mjs`](../../../packages/backend-system/conformance/runners/we-workflows.mjs),
so this section and WE's run cannot say different things. `node runners/workflows.mjs --implementation
runners/we-workflows.mjs` runs the consensus cases from the files and the built rule alone.

## Comparing

Each answer, and what the step expects, are put under the step's kind (`{ "move": answer }`) and
compared as JSON values: an object's keys in any order, a list in order. The file's `compare` leaves
out when anything happened, which is each engine's clock (a move's `at`, an item's `since` and
`lastActivity`, a waiting move's `askedAt`), and compares as sets the lists that have no order: a
definition's `transitions` as `read` answers them, the `list` answer and a view's `items`. A refusal's
message is never compared: `install` and `remove` answer only that they refused. `consensus.json`,
`completion.json` and `agreement.json` leave nothing out, save that `agreement.json` compares its
`titles` without order: their answers hold no clock, and a completion's error is its class
and code, never its message.

## Versions

Every file of the set carries the set's version as semver, one version for all of them. A major version changes the file's shape or an answer a
step expects; a minor version adds cases; a patch changes only wording. An implementation states the
version of the set it passes, as in "workflow vectors 1.1.0". What each version changed is in the set's
[`CHANGELOG.md`](../../../packages/backend-system/conformance/vectors/workflows/CHANGELOG.md).

## The cases

In `workflows.json`:

| Case                          | What it shows                                                                                                                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `definition-round-trip`       | A definition reads back as written, and is listed; installing it with a changed rule replaces the rule.                                                                            |
| `move-and-watch`              | A move is reported, seen by a watcher, kept as a step; an ask short of two approvals waits; a move whose evidence is missing is refused.                                           |
| `enter-where-it-stands`       | A record that predates the workflow enters where the caller says it stands.                                                                                                        |
| `waiting-and-withdraw`        | An ask waits with its note; asking again does not count again; the asker withdraws, and the record stands where it was with nothing waiting.                                       |
| `evidence`                    | A move is refused until its evidence is there, then made with that record as its evidence.                                                                                         |
| `remove-refused-with-records` | A workflow a record is going through cannot be removed.                                                                                                                            |
| `unwired`                     | An ask into a state counting a slot the space has not wired is refused `unwired` and leaves nothing waiting; a move counting no slot goes as ever; the slot reads back as written. |
| `vote-against`                | A vote against a move nobody asked for is refused `not-asked`; the asker voting against replaces their ask, and with nobody asking the move is gone.                               |

`consensus.json` holds a case for every form of rule (`atLeast`, `ratio`, `majority`, `every`,
`noVeto`, `allOf`, `anyOf`), with ties, nobody holding a role, revoked holders, a changed mind and
votes from people the rule does not count. `completion.json` holds a completion calling an operation
as the person whose ask agreed it, one reading through the record's relations, a read off the
[closed list](../operations/execution.md#the-closed-list) refused when it runs and when installed, an
operation that fails, a completion the policy refuses, and an operation needing agreement called by a
state asking for less (refused when installed) and for more. `agreement.json` holds an invocation that waits
and then is agreed, several invocations each with a run and args of its own, one agreed at once by a
rule of one, one vetoed, one about no record, one withdrawn, and args the operation refuses before
anything opens.

> **Planned.** Step cases with several people: approvals counted from a query of who counts, a
> stalled record, and contention, each by the engine's declared `contention`. They need a step runner
> that plays more than one key, which this version of the contract does not ask for.

---

Implemented by: [`runners/workflows.mjs`](../../../packages/backend-system/conformance/runners/workflows.mjs)
(the runner and the contract), [`runners/compare.mjs`](../../../packages/backend-system/conformance/runners/compare.mjs)
(the comparison), [`workflowVectors.ts`](../../../packages/backend-system/conformance/src/workflowVectors.ts)
and [`completionVectors.ts`](../../../packages/backend-system/conformance/src/completionVectors.ts)
(WE's side of the contract, over a backend's workflow port),
[`runners/we-workflows.mjs`](../../../packages/backend-system/conformance/runners/we-workflows.mjs) (WE's
consensus rule bound to `holds`), and
[`recordWorkflowVectors.ts`](../../../packages/backend-system/conformance/scripts/recordWorkflowVectors.ts)
(recording `expect`, on the in-memory backend).
Pinned by: every backend's conformance suite, which runs the step cases as `workflows.<id>`, the
completion cases as `workflows.completion.<id>`, and replays the consensus cases' votes through the
engine as `workflows.consensus.<id>`
([`portsConformance.test.ts`](../../../packages/backend-system/inmemory/tests/portsConformance.test.ts)
for the in-memory backend); [`workflowVectors.test.ts`](../../../packages/backend-system/inmemory/tests/workflowVectors.test.ts)
(the step cases on a backend built from the file's entities alone);
[`consensusVectors.test.ts`](../../../packages/backend-system/conformance/tests/consensusVectors.test.ts)
(every consensus case through WE's rule; `UPDATE_CONSENSUS_VECTORS=1` re-records `holds` and
`movesAt`); and [`vectorFiles.test.ts`](../../../packages/backend-system/conformance/tests/vectorFiles.test.ts)
(every file is valid against its schema, and the set's version is in the changelog).
