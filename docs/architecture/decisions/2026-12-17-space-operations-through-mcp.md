# Decision: Bots do space operations through MCP tools only

**Status:** Proposed. Nothing here is built yet.

## Context

A bot that works in a WE space today has two ways in. It calls the AD4M executor's MCP tools, or it
writes a script against the AD4M SDK. The tools are generic (links, instances, flows), so for any WE
convention the bot falls back to a script. A launch-plan load (7 goals, 73 work items, 31 workflow runs,
81 canvas placements) showed nine gaps:

| # | Gap | Whose rule is it |
|---|---|---|
| 1 | `describe_perspective` returns 333 KB. It has no filter by class or bundle and no compact form. | Executor |
| 2 | No tool names the space structure: the root, the main canvas, the calls, the installed bundles. | WE |
| 3 | `instance_transcript` has no paging, time range or compact form. | Executor |
| 4 | No batch create of a tree. The load took 81 calls. | WE |
| 5 | No tool moves a record through a flow. The bot used `FlowInstance.start` and `proposeFlowTransition` from the SDK. `FlowInstance.findAll(p, flow, subject)` does not filter by subject. | Executor (SDK bug), WE (the move's rules) |
| 6 | An owner is a free string. | Being fixed in the executor (a person reference) |
| 7 | No tool places a card on a canvas. `core.placeCard` and `core.composeCard` exist but MCP cannot reach them. | WE |
| 8 | A `TextBlock`'s `marks` must be JSON encoded into a string. | WE |
| 9 | No `get_parents`. | Executor |

The "whose rule" column follows the test in [agents.md](../agents.md): if an agent needs WE's rules to
know the result is correct, the tool is WE's. If any app on the backend needs it the same way, the tool
is the backend's.

## Decision

**One tool surface: the executor's MCP server.** Every bot reaches it already. Sovereign and OpenClaw
bots connect over MCP. The executor's own agent harness calls the same tools in process
(`rust-executor/src/mcp/tools/harness_bridge.rs`). A tool added there reaches every kind of bot at once.
No second MCP server.

**WE's rules stay in WE's code, and the executor runs that code.** The executor already compiles in
WE's `agent-tools` bundle and runs its template toolset in a sandbox (`rust-executor/src/tool_bundles/`).
This decision extends that to the data toolset (`packages/agent-tools/src/space/dataToolset.ts`) and so
to the declared operations. The UI, the executor's harness and MCP bots then run the same
`runOperation` over the same operation definitions, and write the same links. No rule exists twice.

**A bot never needs a script.** When a bot needs a write that no tool can make, the fix is a tool or an
operation, never a script.

### Where each tool lives

| Tool | Lives in | Input | Output | Gap |
|---|---|---|---|---|
| `describe_perspective` | Executor | `perspective`, `classes?: string[]`, `bundle?: string`, `compact?: boolean` | The classes asked for. Compact: names, properties and relations only, no SHACL text. | 1 |
| `instance_transcript` | Executor | `perspective`, `subject`, `since?`, `until?`, `limit?`, `cursor?`, `compact?` | One page of entries and the next `cursor`. | 3 |
| `get_parents` | Executor | `perspective`, `subject`, `predicate?` | The sources that link to `subject` (by `we://child` by default). | 9 |
| `move_record` | WE data toolset, backed by the executor's flows | `workflow`, `record`, `to` | moved, waiting, not-allowed, unmet, stalled or slow. Starts the run when the record has none. | 5 |
| `describe_space` | WE data toolset | `perspective` | The root, the main canvas, the calls, the installed bundles and their views, the operations. | 2 |
| `find_records`, `read_record`, `create_record`, `update_record`, `delete_record` | WE data toolset | As today | As today | — |
| `create_records` | WE data toolset | `records: { ref, kind, fields, parent?: ref or id, via?: relation }[]` | The id of each `ref`. One transaction. | 4 |
| `write_post` | WE data toolset | As today, with `blocks[].marks` as objects, not a string | The post id | 8 |
| `list_operations`, `run_operation` | WE data toolset | As today: `name`, `args` | The operation's result and its effect summary | 7 |
| `canvas_arrange` | WE data toolset | `canvas`, `root`, `layout: 'tree'` | The cards moved. Only `root`'s descendants move. | New |

`move_record` exists in the data toolset today. The host gives it the move
(`DataToolsetOptions.moveRecord`). In WE that is `workflows.move`
(`packages/backend-system/ad4m/src/workflowPort.ts`), which calls the executor's flows through the SDK.
In the executor, the host gives it the executor's own flow engine (`flow_actions`,
`flow_proposal_accept`). Both are checked against the workflow vectors.

Tools that need nothing beyond WE's existing operations reach them through `run_operation`:

- `core.placeCard`, `core.placeCards`, `core.composeCard` and `core.styleCards` cover gap 7.
- `core.moveUnder` moves a record to another parent: `holder`, `relation`, `record`, `from`, `to`.
  It removes the old link and adds the new one in one write
  (`packages/entities/src/manifest/operations/records.ts`). Today the record always goes to the end of
  the new parent's list (`move` in `packages/entities/src/operations/run.ts`). The proposal adds an
  optional `index` to `core.moveUnder`, and an `at` to the `unlink … moveTo` step, for ordered
  relations such as `CollectionBlock.children`. A bot never writes a containment link by hand: the
  backend's containment predicate (`ad4m://has_child`) is the backend adapter's to choose.

### The one change the executor's sandbox needs

`runOperation` reads during a run: a `find` step, a `forEach` over what it found, the write check. A
template tool does not: the host gives it the record, and it answers with the properties to write. The
sandbox today can only compute (`tool_bundles/AGENTS.md`: "never add an op that reaches the agent").

The proposal: give the data toolset's isolate one read-only host op, scoped to the perspective of the
call and to what the caller may read. The bundle runs the operation with its writes recorded, not made
(`packages/entities/src/operations/speculate.ts` already runs this way). It answers with the write list.
The executor checks the caller may write each link and commits the list as one link batch.

The alternative keeps the sandbox compute-only: the executor runs the operation again from the start
for each read it cannot answer yet, with the earlier answers given in. Ids are deterministic for a
given invocation id and time (`ids.ts`), so a rerun gives the same writes. This costs one rerun per
sequential read, and a `forEach` with a `find` inside it makes that one rerun per item.

A third route, a runner written again in Rust, is possible because the operations spec has
language-neutral vectors (`packages/backend-system/conformance/vectors/operations`). It makes the
operation rules exist twice, so this proposal does not take it.

### The canvas: containment is drawn, not written twice

The canvas draws only `Relationship` records (`connections: 'Relationship'` in
`packages/templates/kit/src/we/canvas.ts`). A goal tree is containment, so a bot had to write a
`Relationship` beside each child link: two records for one fact.

The canvas seed can already draw the relations that classes declare, as tree edges
(`relations` in `packages/graph-system/expanders/src/canvas.ts`). Turn it on for the space's canvas,
with `children: false`, so it draws only edges between cards that are on the canvas. A child link then
draws by itself, and no tool writes a `Relationship` for containment. A `Relationship` stays what
people draw between two cards.

**Arrange children** uses the same pieces. The card's menu gets "Arrange children". It reads the
card's descendants on this canvas, runs the `tree` layout (`packages/graph-system/layouts/src/deterministic.ts`)
on that subtree only, anchored at the card's position, and writes the positions with `core.placeCards`.
`canvas_arrange` is the same function in the data toolset, so a bot and the button move cards in the
same way.

## What each host needs

**The executor's harness:** nothing of its own. It sees the static tools through `harness_bridge.rs`.
Today each static tool needs one dispatch arm there and one `#[tool]` method. The bundle's tools get one
generic arm and one generic MCP registration from `agent-tools.json`, so a new WE tool needs no Rust
change. Each provider's tool subset (the interpretation pass, `perspective.runAgent`) names the new
tools it may use.

**Sovereign and OpenClaw bots:** an MCP connection to the executor with a capability token that covers
the space, as today. Their skill text says that every write goes through a tool, and lists the tools
above. Scripts against the SDK are removed from the skill.

## Migration order

1. **Executor reads** (no WE change): `describe_perspective` filters and compact form,
   `instance_transcript` paging, `get_parents`, and the `FlowInstance.findAll` subject filter.
2. **Canvas edges** (WE): turn on `relations` for the space's canvas. Then the `Relationship` records
   written by hand for containment draw a second line, and the space owner removes them.
3. **The bundle host** (executor): the generic registration and dispatch of the bundle's toolsets, and
   the read op with the write-list commit (or the rerun loop, if that is chosen). Then
   `describe_space`, `list_operations`, `run_operation` (and so `core.moveUnder`) and `write_post`
   reach every bot.
4. **New WE tools:** `create_records`, `canvas_arrange` with the "Arrange children" button, structured
   `marks`, and `index` on `core.moveUnder`. Each ships in an `agent-tools` release, and the executor
   takes it by a version bump.
5. **`move_record` in the executor:** the executor gives the data toolset its flow engine as the move,
   checked against the workflow vectors in `packages/backend-system/conformance/vectors/workflows`.
6. **Bots:** the skill text for Sovereign and OpenClaw bots, and the harness's provider subsets.

## Not checked

- That the goal tree's child link is a declared, typed relation. The canvas seed draws only those.
- That the sandbox can await a host op in the middle of a call.
- How the AD4M backend stores the order of an ordered relation, which `index` on `core.moveUnder` writes.
- Where an installed bundle keeps its operations, so that the executor can register them under the
  bundle's id (`packages/app-shell/src/shared/bundles/bundleOperations.ts` reads them from the install
  record).
