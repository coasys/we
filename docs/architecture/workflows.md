# Workflows

A **workflow** is a set of rules over a record's state: the states a record can be in, the moves allowed
between them, and what entering a state requires — a number of people agreeing, or something being
present. A record **moves** when somebody asks for a move and what the state requires is met.

The task-state board is one workflow (see [boards.md](./boards.md), "When a state asks for agreement").
The Workflows page in the workshop template lists every workflow in a space, shows what is going through
each, and edits them.

## The contract speaks in rules and moves

`WorkflowPort` (`packages/backend-system/shared/src/workflows.ts`) describes the domain and nothing about how a
backend enforces it:

- **A definition** is states, transitions and, per state, `requires` — a list of rule kinds:
  `approvals` (how many, and optionally from whom: the agents named by records of an entity, or a
  slot an app declares, `{ slot }`, which the space wires to one of its roles — see
  [apps-as-data.md](./apps-as-data.md#slots); or, in place of a count, a consensus `rule` —
  `atLeast`, `ratio`, `majority`, `every`, `noVeto`, combined by `allOf` / `anyOf`, each counting a
  role, a part in the record, a slot, a query or anybody — judged by the one pure test
  `consensusHolds` in `consensus.ts`, which both engines and `canAt()` share) and
  `evidence` (records of an entity that must exist, tied to the record `via` one of its relations by
  name, or by a field naming it).
- **`move(workflow, record, to, { from, note })`** answers `moved`, `waiting`, `refused`
  (`not-allowed` / `unwired` / `unmet`, or the space policy's own reason with its `refusal`), `stalled` or
  `pending`. Asking and agreeing are the same call, and the policy judges it before anything is
  written: `<workflow>.start` for a record entering, `<workflow>.<to>.propose` for a first ask and
  `<workflow>.<to>.vote` for a later one by somebody else (see
  [space-policy.md](./space-policy.md), "Workflow asks"). `from` says
  where a record the workflow has not seen already stands, so a record that predates the workflow keeps its
  place. The AD4M adapter reads a refusal from the typed `FlowRefusal` that the executor sends as the
  `data` of an `RpcError` with status 409 — never from the text of the message. It maps `not-reachable`,
  `guard-unmet` and `contested`; any other refusal kind, and any error with status 500, is thrown. A
  slot still unwired is carried in the flow as a role whose class is `we://unwired-slot/<slot>`, so it
  reads back as the slot; the adapter refuses an ask into its state as `unwired` before asking.
- **`vote(workflow, record, to, 'reject' | 'abstain')`** records the caller's vote against a move
  somebody has asked for, or their abstention, as their last vote on it (an ask of theirs goes); judged
  by the policy as `<workflow>.<to>.vote`, refused `not-asked` when nobody has asked. It never moves
  the record. The in-memory engine judges every rule form and declares the `consensus` level; the graph
  backend's adapter keeps a vote against as a link the voter signs beside the flow's accepts, and declares only
  counts, so it refuses a definition with any other rule.
- **A final state may call a declared operation** (`onComplete: { call, args }`, the `completion`
  level). When an ask agrees the move into it, the engine asks the policy whether that person may
  complete the run (`<workflow>.complete`), then runs the operation as them through
  `runOperation`'s `completion` mode — args read from `this` (the record) and `receipt` (the move),
  reads held to the record and what its relations reach — and records the move only once the writes
  have landed. A refusal or a failed operation answers `waiting` with `held`, the ask recorded. The
  in-memory engine declares the level; the graph backend's engine moves a run on whichever replica
  derives it, so it cannot hold a move back for the writes and refuses such a definition.
- **`open(workflow, { to, record?, params? })`** opens a run apart from any record (the `runs`
  level), addressed by its own id (`run:…`) wherever a record id goes — `move`, `vote`, `withdraw`,
  `history` — and keeps `params` for its completion to read (`receipt.params`). A record may have many
  such runs at once, each completing once. It is how a declared operation that needs agreement runs:
  invoking it opens a run of the one-step workflow it is short for (`proposed` → `agreed`, named from
  the operation, `operation` set on the definition) holding the invoker's args, and answers `pending`;
  the agreement that makes the rule hold completes the run, which calls the operation with those args
  as any completion does. Another workflow may call that operation on completion only where its state asks
  for at least as much, judged at install and again as each run completes. An ask straight on a record of such a workflow is refused. The in-memory
  engine declares the level; the graph backend refuses a definition naming an `operation`, and so an
  operation needing agreement, at install. `docs/spec/operations/format.md`, "Agreement".
- **`withdraw`** takes back only the caller's own votes on moves still waiting — never a move that
  happened.
- **`watch`** reports each record's state (`null` when the backend cannot say yet), its waiting moves
  and whether it is stuck; **`history`** the moves it made, with the records that met each state's evidence requirements.
- **`list`, `read`, `remove`**; `remove` refuses while any record is going through the workflow, because
  those records would be left with nothing to move them and a workflow made later under the same name
  could pick them up.

What is **not** in the contract: a record's own run and proposal ids, an entry state, a state not yet
derived here. Those are how a peer-to-peer backend works, and they stay in its adapter. A run opened
apart from a record is the one run the contract names, because nothing else could hold an invocation's
args.

### Where backends differ, they say so

`WorkflowPort.capabilities`:

| Field            | Meaning                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requirements`   | The rule kinds it enforces. A definition using another is refused on install, and the editor offers only these.                                   |
| `enforcement`    | `server`: one authority applies every rule. `peers`: every member's software applies them, so a member running other software can write past one. |
| `sealedEvidence` | A move's evidence is sealed: a later edit does not change what it was agreed on.                                                                  |
| `contention`     | Two moves out of one step both agreed: `stall` leaves the record stuck until somebody withdraws; `first` lets the earlier win.                    |

A surface reads these rather than guessing — the editor says beside a rule when it is kept by
members' software rather than a server, and warns about ties where the backend stalls on them.

### The two adapters

- **In memory** (`backend-system/inmemory/src/workflows.ts`) is a plain state machine, as a backend with
  one authority would hold one: each record's state, its waiting asks, its history. `server`,
  `first`.
- **AD4M** (`backend-system/ad4m/src/workflowPort.ts`, `flowRuns.ts`) compiles a definition to a
  `SHACLFlow` with a hidden entry state, evidence to the engine's `requires` guards with `linkedTo` (the
  relation's storage predicate, looked up by name), and reads the engine's runs and proposals back as
  records. It counts a role by its grants alone, so a person whose role was revoked still counts toward a
  state that asks for that role. It reads a definition back with `fromShaclFlow` and calls it editable
  only when that round-trips link for link — a workflow another app wrote, carrying what the contract
  cannot hold, shows read-only. `peers`, `stall`, sealed.

The conformance suite (`backend-system/conformance`, `workflows.*`) pins the behaviour both share.

## Editing a workflow as lanes

A wiring diagram scales badly for the workflows people write, so a workflow is edited as **lanes**
(`app-shell/src/shared/kernels/workflowLanes.ts`, a kernel with recorded vectors): a main line,
branches that leave it at a step and either rejoin at a later one or end, a **sequence rule**
(`next`, `next-and-back`, `any`) and **exceptions**
for any move the rest does not cover.

Nothing about lanes is stored. A definition is written lane by lane, main line first, so the lanes are
read back out of the state order and the moves. Where a reading is ambiguous — the same moves say a
branch plus a shortcut either way round — it takes the one with fewest exceptions, then the simpler
rule, then the latest fork. A definition that does not compile back to itself is shown, not edited.

A record never branches: it takes one path. So a record is drawn as a **walk** — the steps taken, the
one it is at, the ones ahead — whatever the workflow allows.

**A requirement belongs to the step being entered**, whichever move leads there. So a way out that one
person may take is a step of its own (the Proposal preset's Withdrawn), not a shortcut into a step
that asks for agreement.

## The store

`workflowStore` (`app-shell/src/shared/stores/WorkflowStore.ts`) is a host store, because the board, a
record's inspector and the Workflows page all call it, and templates read it as the `workflows` host
contract (`docs/spec/host-contracts/`): the list, every running workflow's runs, each workflow drawn
(`details`), a record's place in each (`byRecord`) and its moves (`history`), with `start`, `move` and
`withdraw`. It watches every workflow the space has not put away, so which one a page shows is the page's
own state (`workflows.details[local.flow]`, the kit's `WORKFLOW(name)`), not something opened in the
store. A workflow being written is not in the store at all: the page holds it in one local
(`workflowEdit: { draft, saved, refused }`), opens it with `workflowDraftOpen` (from a preset, or from
`workflowStore.definitions[name]`), changes it one command at a time with `workflowDraftApply` (a refused
command leaves the draft as it was and says why in `refused`), draws it with `workflowDraftView` and asks
before leaving while it is `dirty` (`leaveGuard`). Those are the `requirements` function catalog
(`shared/sources/workflowEdit.ts`), with a vector for every command and every refusal. Saving is
`workflowStore.saveWorkflow(workflowDefinition(…), isNew)`, which is WE's own, as is deleting, on the
Workflows page and in the space's settings under Workflows. The store is composed over two parts in
`stores/workflow/`: `watches.ts`, one watch per workflow however many readers follow it, and
`taskStateWorkflow.ts`, the space's task states compiled into a workflow, installed by whoever
administers the space, watched for the board, and moved, agreed with or withdrawn from there. The space
store builds that one, since it compiles the space's task states and `spaceStore` fronts it (`taskFlow`,
read as `vocabulary.taskFlow`, and `archivedWorkflows`); the rule moves follow is written by
`core.setTaskWorkflowRule`, which is for whoever administers the space. Its logic is in framework-neutral
files beside the lanes kernel (`kernels/workflowLanes.ts`): `workflowDraft.ts` (every edit to a workflow
being written, and the presets) and `workflowViews.ts` (steps, requirements and a record's walk, in
words). Saving, deleting and archiving are for whoever administers the space; whoever the space's policy
lets (every member, under the presets) may start a workflow on a record and ask for a move, and anybody
may take back their own ask. Who administers the space is only held to where the backend enforces the
space's rules; on AD4M today every member may do all of this ([space-policy.md](./space-policy.md)).
Archived workflows are listed on the space (`Space.archivedWorkflows`).

In the flow's own view the header holds the view controls and, for whoever administers the space, a
"More actions" menu: "Archive flow" (which asks first) or, on an archived flow, "Unarchive". The flows
list keeps archived flows under "Show archived", each with an "Unarchive" button. The view shows the
flow's definition only (steps, moves, requirements); the items going through it are in the space's
views and the inspector, not here.

The task-state workflow is listed and shown read-only: it is written from the space's task states. A
record moves through any workflow by `workflows.move(workflow, record, to, note?)`, which answers what
the ask came to (`moved`, `waiting`, `not-allowed` …), `workflows.reject` / `workflows.abstain` vote against or abstain, and `workflows.withdraw` takes back the viewer's
own votes. For the task-state workflow `move` is the one way a task's state changes where a state asks
for agreement: the board, Approve, an agent and Keep on a suggestion all call it. Once the move has
happened the task's state is its run's, and nothing is written to the task; every read a template makes
has the run's state in the task's `status` (`runStates.ts`); a board chains `ops.core.moveCard` with
`keepState` on `moved` to place the card where it was dropped. A write of `status`
straight into a state that asks for agreement is refused by the write check (see
[boards.md](./boards.md), "When a state asks for agreement").

## Drawn as a graph

The same definition, as nodes and lines, in two places: the Workflows page's **Graph** view (a read-only
tree of the open workflow's steps, laid out from the first), and the workshop canvas's **Vocabulary** map,
whose Workflows bucket opens into one node per workflow and each workflow into its steps and moves (the
`vocabulary` seed and expander in `@we/graph-expanders`). Neither edits: lanes are where a workflow is
written. `workflows.list` carries each workflow's `steps` and `moves` for both.

## Not built yet

- Workflow-level AI context, a step's AI check (`semanticCheck`) and a final step's outputs with
  receipts — AD4M has all three; the contract does not carry them yet. A completion's receipt is
  handed to the operation it calls, and not stored.
- Runs opened apart from a record on the graph backend: it refuses an operation needing agreement at
  install rather than keep the args somewhere other members' software would not read them.
- The board over any workflow, with task states only its display details.
