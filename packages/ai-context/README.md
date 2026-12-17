# @we/ai-context

Generates WE's AI/schema reference from the code itself — the package behind the
`AGENTS.md` files. One assembly, emitted to every surface that needs it:

| Output                                                                    | Consumer                                               |
| ------------------------------------------------------------------------- | ------------------------------------------------------ |
| `AGENTS.md` (repo root)                                                   | Every coding agent: orientation, rules and an index    |
| Folder `AGENTS.md` files and `docs/reference/*.md`                        | Agents working in that folder: the reference, by topic |
| `.github/copilot-instructions.md`                                         | GitHub Copilot (the root file)                         |
| `.cursor/rules/we-schema.mdc`                                             | Cursor (the root file)                                 |
| `packages/ai-context/src/schemaContext.ts`                                | The in-app AI editor's system prompt                   |
| `packages/ai-context/context.json`                                        | Structured form of the same reference                  |
| `packages/schema-system/shared/src/generated/` and `conformance/catalog/` | The schema validator's and renderer's component facts  |

`schemaContext.ts` and `context.json` are gitignored build outputs:
`pnpm build` writes them and nothing is committed. The rest are tracked; CI regenerates them in `pnpm build` and
fails on a dirty tree, so changing an input without committing the regenerated output fails the build.

```bash
pnpm --filter @we/ai-context generate-context   # regenerate everything
```

## Where a section goes

`src/layout.ts` names the file each section is written to: the `AGENTS.md` of the folder it
describes, or `docs/reference/` when no folder is its own. The root `AGENTS.md` is loaded by every
agent session, so it holds only orientation, rules and an index built from that list, and
`src/tests/layout.test.ts` holds it under 15,000 characters. The same tests check that every section
is in exactly one file, that links resolve, and that each output is covered by `.gitattributes` and
`.prettierignore`.

Each entry also lists its `source`: the paths its content is built from, which the file's header names
as what to edit. Its `related` files become the header's "Also read" links, less any this run does not
write because the deployment has nothing for it.

To add a section, add its fragment export (or a key in `referenceSections`) to a file's `parts` in
`layout.ts` and what it is built from to its `source`; to add a file, add an entry there. Generated
files are not deleted by a run, so remove one by hand when its entry goes; the tests fail on a file the
root no longer links.

The repository has no `CLAUDE.md`, and none should be added: Claude Code reads `AGENTS.md` only when
no `CLAUDE.md` is in the working folder or above it.

## How it works: extractors × fragments

**Extractors** (`src/extractors/`) derive what can be derived, so the
reference cannot silently drift from the code:

- `cem.ts` — primitives + props from the Custom Elements Manifest
- `typescript.ts` — Solid component props via ts-morph (exported
  functions whose first parameter is a `*Props` type; a `@superclass` JSDoc tag
  leaves out the props inherited from it)
- `appShell.ts` — the store surface (every expression- or `$invoke`-reachable
  member) parsed from the store interfaces; its header records why this is
  derived rather than hand-listed
- `entities.ts` / `tokens.ts` / `plugins.ts` — entity models, design tokens,
  and component plugin registries (GraphView's seeds/expanders/layouts)
- `modules.ts` — what a schema may name of each module the seed ships
- `foreignElements.ts` — the custom elements the seed allows from other
  libraries, read from each library's manifest

**Fragments** (`src/fragments/`) are the hand-written halves: the
architecture orientation, schema structure and operator prose, store member
_descriptions_ (`stores.ts` — merged against the extracted surface; an entry
for a member that no longer exists fails the build), rules, and patterns.

`generate.ts` merges the two and writes every output. **Never edit the
outputs directly** — edit a fragment or an extractor and regenerate.

## Write the reference in the present tense

A fragment's reader is a model authoring a schema, and it has never seen a
previous version of this document. So **the reference describes the system as
it is. It never describes what the reference used to say.**

"The validator does refuse it, which this said it did not" is a sentence about
this document's own history: there is nothing the reader can do with it, and a
reference that admits it has been wrong invites doubt about every other claim
in it. Why something changed belongs in the commit message. Why the code is
shaped as it is belongs in a comment beside that code — including in the
non-emitted parts of these files, where it reads correctly, because there the
reader is a maintainer.

Three things look like history and only two of them are:

|                     | Example                                                                                      |                                                                                                                                                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Document history    | "the idiom this section used to recommend"                                                   | **Cut it.**                                                                                                                                                                                                                                  |
| Behaviour history   | "It used to crash; now each member is read as its own class"                                 | **State the present.** The fact survives, the archaeology goes.                                                                                                                                                                              |
| Evidence for a rule | "three symptoms, all of which have happened here"; "every gate prompt in the repo copied it" | **Keep — while it is true.** A reader who will meet the bad pattern in this repo needs to know it is bad, and "this has really happened" is how a rule earns attention. Say what the repo contains now, not what this document once advised. |

The third row is why this is a judgement rather than a find-and-replace: these
documents are concrete on purpose, and stripping every past tense would take
the evidence out with the archaeology.

## When you change…

- A store's public surface → regenerate; add/update the member's description
  in `fragments/stores.ts` (stale entries and undescribed members a template can
  reach fail the build).
- A primitive/component/prop → rebuild the package (the CEM regenerates),
  then regenerate here.
- Schema semantics, rules, patterns → the matching fragment, then regenerate.

The runtime side: `@we/agent-tools` dynamically imports this package for the AI
editor's context (`packages/agent-tools/src/records/template/aiInfra.ts`), so it
is a runtime dependency there, not just tooling. The validator does not depend
on it: the component facts it reads are written into `@we/schema-shared`.
