# @we/agent-tools

What a language model can do with WE: the tools, their handlers, and the rules they enforce.
Framework-free, so the editor's AI panel and any host that runs an agent use the same code.

- **`@we/ai-context`** is what the model _knows_ about WE: the reference and the catalogue.
- **`@we/agent-tools`** (this package) is what it can _do_: create and edit templates and themes,
  work with a space's records, and act on the person's screen.
- **`@we/schema-shared`** holds the rules both use: validation, the catalogue, tree utilities.

## Where things are

The source is laid out by where a tool can run, since that decides whether it can move to a
backend that runs the agent:

| Folder                | Holds                                                                                                                                        | Runs                                |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `src/core/`           | the shapes every tool takes; `runAgentConversation`, WE's own loop                                                                           | anywhere                            |
| `src/records/<kind>/` | record toolsets (`template`, `theme`): handed the stored record, they answer the properties to write                                         | anywhere; what the bundle exports   |
| `src/space/`          | tools over the space the person is in: its records (`createDataToolset`), flows, policy, sharing, and creating a theme                       | only where WE runs the conversation |
| `src/session/`        | tools only the person's screen can carry out: `show`, choices, pointing, undo, the library, the app's own actions, and reading documentation | declared here, done by the client   |
| `src/assistant/`      | the space's assistant: what it is told, and which of these tools it is given                                                                 | only where WE runs the conversation |

A tool is a **record toolset** when it can be handed one stored record and answer with the properties to
write, as `template` and `theme` do. It is a **space tool** when the write is the host's to make: flows
(`flowToolset.ts`) and the policy (`policyToolset.ts`) check the model's definition here, then save it
through functions the host supplies.

## Two ways in

**A host runs the agent** (the AD4M executor, an MCP server): `toolsets`. A host offers a
toolset's tools to whichever agent it runs, beside its own, and serves its documentation beside
its own docs. Nothing here prompts a model or holds a session: every call is given the record as it
is stored now, and answers from that alone.

```ts
const toolset = toolsets.template; // appliesTo: ['Template']
toolset.tools; // template_read (writes: false), template_update, template_create (writes: true)
const { text, properties, create } = await toolset.call(name, { record, args, models, author: agentDid });
// text → the model; failures start with "Error: ". properties → write them, all in one transaction
// create → present when properties are a NEW record's: make one of create.entity in create.place
const topics = await toolset.docs.list(); // `template` first, then template/core/*, components, stores…
const start = await toolset.docs.read('template');
```

`record` is `{ id, className, properties }`, with file properties already resolved (a `data:` URI,
the form the app reads them in). The host adds its own way of naming the record to each tool's
parameters, and passes the record it names. `author` is the DID the write goes out as; the app
applies its own agent's changes on every device and offers anybody else's. What `properties` holds
is exactly what the app's own save writes (`schema` and `version`), so an open screen picks it up
like a save from another device.

**A tool that creates** says so on the tool (`creates: { entity, places }`), takes no record — or
one to start from, such as a template to fork — and answers with `create: { entity, place }` beside
the new record's properties. The place is `library`, the person's own, or `space`, the space the
agent works in, and which dataset each one is stays the host's to know. A host refuses an answer
naming a place the tool does not list. `template_create` puts a template in the library unless the
call asks for the space, and an app template only ever in the library.

Two rules an agent is told and a host should know:

- **An edit is one `template_update` call.** Each call is saved, so its patches go together.
- **A save renumbers the node ids.** Ids are aliases numbered by walking the tree — the same on
  every read of the same stored template, which is what lets a read and the update after it agree,
  and different once anything changes it. So `template_update` takes the `version` the read gave
  and refuses a template that has moved on, whoever moved it.

**WE runs the agent** (the editor, the context eval): `prepareTemplateRequest` and
`runEditSession`.

Both run on `createTemplateSession`, which is the only place that decides what an edit may do:
patches apply to a working copy, the result is judged as the tree it will render, only problems the
edit introduced count against it, and an edit is kept whole or not at all.

**WE runs an agent over a space** (where the backend does not run one): `runAgentConversation`,
with tools bound to where the person is rather than handed a record per call.

```ts
const result = await runAgentConversation({
  converse, // LanguageModelPort.converse
  system,
  turns, // the conversation so far, the request last
  toolsets: [createDataToolset({ dataset, models, invoker: me, invoke }), bindRecordToolset(toolsets.template, host)],
  mayWrite: true, // absent: tools that write are not offered at all
  confirm: (question) => askThePerson(question), // absent: nothing that asks runs
});
// result.text, result.actions (offer as "Show me" buttons), result.wrote (what changed)
```

`invoker` is the person's id, and `invoke` is how the host runs a declared operation, the same call a
button in a template reaches.

- **`createDataToolset`** is a space's records: describe, find, read, create, update, delete, over
  the entity proxies and so through the app's own write path, the space's policy included. Beside
  them, WE's conventions: `write_post` writes a composition through `core.createPost`, and a reply as
  a response threaded under its subject; `in` puts a record in a collection; `create_record` for an
  entity whose creation has rules (a Signal, an Involvement) runs the operation that holds them.
  `define_model` is offered when the host can define one, and `move_record` when the host can ask for
  a record's move through a workflow — the person's vote, so it asks them first. Everything runs as `invoker` (the person's
  id), and the declared operations are offered too: `list_operations` reads them from the registry
  with their params and what each may write, and `run_operation` runs one through `runOperation` as
  that person, asking first when it deletes.
- **`bindRecordToolset`** runs a record toolset in the same conversation: each tool gains an `id`,
  and the host's `read`, `write` and `create` stand where a backend's host would.
- **The loop's guards** hold whatever the model asks for: a tool that writes is neither offered nor
  run without `mayWrite`; a delete, a new kind of record and anything put in a space ask the person
  first; what a read answers reaches the model fenced as other people's writing; the model is called
  at most `maxModelCalls` times.

`tests/feedConversation.test.ts` runs the feed's requests through all of it against the in-memory
backend, with the model's replies scripted, and reads back what landed.

## The bundle

`dist/agent-tools.bundle.js` (also `@we/agent-tools/bundle`) is one ESM file with everything
inlined: the catalogue, the reference and the validator. It is for a host that loads WE's tools as
a single file rather than installing packages. It needs no DOM, no Node and no network.
`pnpm --filter @we/agent-tools test:deno` runs it under Deno against real templates, and CI does
too.

### What a host provides

The language's own globals (ECMAScript and `Intl`), and on `globalThis` only:

- `structuredClone`
- `TextEncoder`, `TextDecoder`, `atob`, `btoa`: reading and writing the template file
- `crypto.getRandomValues`: ids for new nodes. No other part of `crypto`
- `console`, if the host wants the bundle's warnings

No timers, `fetch`, `URL`, `performance` or anything else. The smoke test removes every other
global before it loads the bundle, so a change that starts relying on one fails CI there rather
than in a host. The list is `HOST_GLOBALS` in `scripts/deno-smoke.deno.js`; widen it only together
with the hosts that run the bundle.

The catalogue inside is the one the bundle was built with, so the file describes one WE build. A
space's own models are passed in as `models`.

### Releases

A host that compiles the bundle in takes it from a GitHub release rather than from a WE checkout.
Pushing the tag `agent-tools-v<version>`, `<version>` being this package's, runs
`.github/workflows/agent-tools-release.yaml`: it refuses a tag on a commit that is not on `dev`,
builds the whole workspace, fails if the build changed a tracked file, runs the Deno smoke test, and
publishes a pre-release with three files.

| File                    | What it is                                                                                    |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `agent-tools.bundle.js` | The bundle                                                                                    |
| `agent-tools.json`      | Each toolset's `appliesTo` and `tools` as the bundle exports them, the version and the commit |
| `SHA256SUMS`            | Both files' sha256                                                                            |

To release: set `version` in this `package.json` on `dev`, merge, then tag the merge and push the
tag: `git tag agent-tools-v<version> <commit> && git push origin agent-tools-v<version>`. A host
then takes it by moving its pin to the new version and the hashes in `SHA256SUMS`.
