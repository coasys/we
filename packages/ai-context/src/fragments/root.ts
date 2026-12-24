/**
 * What only the root AGENTS.md says: how the files are laid out, where things are in the repository,
 * how to build and test it, and the rules that apply wherever the work is.
 *
 * Every agent session loads the root file whole, so it holds orientation and rules and nothing that
 * can be looked up — that goes in a folder's AGENTS.md (see `layout.ts`), which the root indexes.
 * The tests hold the finished file under its size limit.
 *
 * Hand-authored. When a top-level folder, a root script or a CI gate changes, update by hand.
 */

export const agentFiles = `
Per-folder agent docs live in \`AGENTS.md\` only. Do not add a \`CLAUDE.md\`: Claude Code reads
\`AGENTS.md\` only when no \`CLAUDE.md\`, \`.claude/CLAUDE.md\` or \`CLAUDE.local.md\` sits in the working
folder or above it, so one such file stops every \`AGENTS.md\` below it from loading. To keep a personal
\`CLAUDE.local.md\`, set Claude Code's Project instructions to \`claude-md-and-agents-md\` (\`/config\`).

This file is orientation and rules. The reference — components, tokens, stores, patterns, developer
notes — is split by the folder it describes: see the **Reference index** at the end. A folder's
\`AGENTS.md\` covers the code in that folder, so read it before you work there. A cross-reference that
names a section ("see Design System Props") means the file the index lists it under.

- **Working in the codebase?** Read on, then the contribution surfaces, which route what you are about
  to build to the slot it belongs in and name the file that registers it.
- **Authoring a WE UI schema (JSON)?** Start at the schema section of the index. All schemas must be
  valid JSON using only the documented components, props, tokens and patterns.
`;

export const workingRules = `
## Repository layout

| Path | Holds |
|---|---|
| \`apps/\` | Thin hosts over \`@we/app-shell\` (web, Electron, Tauri), the screenshot host and playgrounds |
| \`packages/\` | Everything else: design system, schema system, backend, modules, templates, stores — package map in \`packages/AGENTS.md\` |
| \`bundles/\` | Whole apps as data |
| \`we-seed.json\`, \`seeds/\`, \`seed-examples/\` | What a deployment includes and how it is arranged |
| \`docs/\` | Architecture, contributing, getting started, testing, spec; generated reference in \`docs/reference/\` |
| \`scripts/\` | Repository tooling |

## Build and test

\`\`\`sh
pnpm install
pnpm build                        # the whole monorepo; takes minutes, so keep it for the end
pnpm --filter <package> build     # while iterating: what you touched and what depends on it
pnpm --filter <package> test
pnpm dev                          # web; or dev:electron, dev:tauri
\`\`\`

Before a PR: \`pnpm build\`, then \`pnpm typecheck\` and \`pnpm lint\` (both read each package's built
types), \`pnpm test\`, \`pnpm lint:css\`, \`pnpm format:check\`, \`pnpm check:we-props\`,
\`pnpm check:neutral-stores\` and \`pnpm check:source-consumers\`. After a template, view or fragment
change: \`pnpm validate:schemas\`, \`pnpm audit:roles\` and \`pnpm audit:surfaces\`. After a seed change:
\`pnpm validate:seed\`. CI fails if \`pnpm build\` leaves the tree dirty, so commit regenerated files.
A stale \`dist\` hides a change: see Rebuilding in the development reference.

## Key rules

- Branch from \`dev\` and diff against \`dev\`; \`main\` is for releases. PRs follow
  \`docs/contributing/pull-requests.md\`. Never commit a draft written for GitHub.
- Read a package's \`CONVENTIONS.md\` (and its \`AGENTS.md\`) before changing it.
- UI strings follow \`docs/ui-copy.md\`; \`pnpm copy:check\` enforces the term list.
- Find the contribution surface before creating a file, and do its registration step: an unregistered
  view or module is correct code that never appears.
- Code owns only what data cannot express; arrangement stays data. Never extract speculatively.
- Fix a problem in the layer that causes it. Name any workaround and where the real fix belongs.
- Record a decision every later change must respect in \`docs/architecture/decisions/\`.
- Dependencies point inward to the contract packages, with no sideways edges. Who may import
  \`@coasys/*\` is in \`docs/architecture/package-conventions.md\`; stores, templates and neutral packages never do.
- Create records with \`Model.create(...)\`, never \`new Model()\` followed by \`save()\`.
- Name a colour role, not a scale position, in schemas and in code.
- In Solid TSX use design-system primitives, and give a computed camelCase prop on a \`we-*\` element
  \`prop:\` or \`weProps\` (\`packages/app-shell/AGENTS.md\`).
- The expression grammar is closed: add a library function or a host source, never an operator.
- Read before changing: relations between models → \`docs/architecture/relations.md\`; boards →
  \`boards.md\`; workflows → \`workflows.md\`; who may write what → \`space-policy.md\`; the boot screen,
  host confirmations or template switching → \`protected-pieces.md\`; adding a module, panel or store →
  \`capabilities-and-surfaces.md\` (all in \`docs/architecture/\`).
`;

/** The generated files, said once, in the file every session reads. */
export const generatedFiles = `
## Auto-generated files — never edit directly

\`pnpm --filter @we/ai-context generate-context\` writes all of these. Edit the source, regenerate and
commit both together. \`schemaContext.ts\` and \`context.json\` are gitignored build outputs: regenerate them, never commit them.

| File | Source to edit instead |
|---|---|
| Every \`AGENTS.md\` in the index, \`docs/reference/\`, \`.github/copilot-instructions.md\`, \`.cursor/rules/we-schema.mdc\` | The sources its header names; the root and its copies: \`packages/ai-context/src/fragments/\` (where a section goes: \`layout.ts\`) |
| \`packages/ai-context/src/schemaContext.ts\` | \`packages/ai-context/src/fragments/\` or \`assembler.ts\` |
| \`packages/ai-context/context.json\`, \`packages/schema-system/shared/src/generated/\`, \`packages/schema-system/conformance/catalog/\` | \`packages/ai-context/src/generate.ts\`, or the code it extracts from |
`;
