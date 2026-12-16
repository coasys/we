# Agent context is AGENTS.md only, split by folder

**Status:** Accepted — 2026-11-30

**Decision.** `@we/ai-context` writes a short root `AGENTS.md` (orientation, commands, key rules and an
index) and puts each reference section in the `AGENTS.md` of the folder it describes, or in
`docs/reference/` when it has no folder. The repo has no `CLAUDE.md`. The layout lives in
[`packages/ai-context/src/layout.ts`](../../../packages/ai-context/src/layout.ts), and its tests check
that each section is in exactly one file.

**Why.** Agents load the root file into every session. At 640 KB it cost every session the whole
reference, most of it about packages the task never touches. Folder files load only when an agent works
in that folder. Claude Code reads `AGENTS.md` only when no `CLAUDE.md` exists in the folder or above it,
so a root `CLAUDE.md` copy hid every folder file from it.

**Requires.** Claude Code v2.1.277 or later, and v2.1.281 or later in sessions such as those on Amazon
Bedrock or with telemetry disabled ([its memory docs](https://code.claude.com/docs/en/memory#agents-md)).
For an older version, the supported response is to update Claude Code, not to add a `CLAUDE.md`.

**Rejected.**

- _One root file, generated as now._ Simple, but every session pays for all of it.
- _Keep a root `CLAUDE.md` copy for Claude Code._ It blocks the folder files and doubles the generated
  output. Claude Code reads `AGENTS.md` when there is no `CLAUDE.md`.
- _Hand-written folder files._ They drift from the code. The generator keeps them current, and the build
  check fails on a stale one.

**Revisit when.** Agent tools stop loading context by folder, or a folder file grows large enough that
it needs its own split.
