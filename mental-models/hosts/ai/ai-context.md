# AI context

`@we/ai-context` generates the reference that tells a model what WE is and how to write a template. It finds each package with a `"context"` field in its `package.json`, extracts that package's components, props, tokens, entities, modules or plugins, joins them with hand-written fragments, and writes the result for coding agents and for the in-app assistant.

**Why:** Discovery is spread over the packages and extraction stays in one place. A package joins with one `"context"` field. A command-line tool for each package would need a build in three phases and a reverse dependency on `@we/ai-context`, and a script for each package would be the same code many times (decision record `2026-04-10-ai-context-discovery.md`).

**Parent:** [AI](README.md)

<details><summary>How it works</summary>

1. `generate.ts` scans `packages/**/package.json` for a `"context"` field: the entities, the tokens, the primitives, the components, the widgets, the graph, globe and vis modules, and the block, graph and vis Solid packages.
2. The field's `type` picks the extractor: `primitives` (`cem.ts`, the Custom Elements Manifest), `components` and `widgets` (`typescript.ts`), `tokens`, `models` (`entities.ts`) and `plugins`. Three extractors read the repository directly: `appShell.ts` (the stores in `app-shell/src/shared/stores/` and the groups in `templateSurface.ts`), `modules.ts` and `foreignElements.ts`.
3. `contractNamespaces` moves each host contract's members out of the stores that hold them into the contract's namespace. `operationCatalog()` lists the declared operations of WE and of the bundled modules.
4. `assembler.ts` builds the schema reference from the extracted data and the fragments in `src/fragments/` (stores, patterns, rules, routing, panels, theming and others).
5. The coding-agent reference puts the architecture and the contribution surfaces first, then the schema reference, theming and the developer patterns. `layout.ts` names the file that each section goes to. The root `AGENTS.md` holds the orientation, the rules and an index. An `AGENTS.md` in a folder holds what that folder needs, and `docs/reference/` holds the long tables. `.github/copilot-instructions.md` and `.cursor/rules/we-schema.mdc` are written for the tools that read them.
6. The schema reference alone goes to `packages/ai-context/src/schemaContext.ts`, which the [agent tools](agent-tools.md) load as the model's reference. `context.json` holds the structured data. Both are build outputs and are not committed. Generated files in `@we/schema-shared` (`src/generated/`) and the node-prop catalog in `schema-system/conformance/catalog/` give the validator and the renderer the same data.

Run it with `pnpm --filter @we/ai-context generate-context`.

</details>

<details><summary>Where in the code</summary>

- [src/generate.ts](../../../packages/ai-context/src/generate.ts): discovery and the written files; [src/assembler.ts](../../../packages/ai-context/src/assembler.ts): `assembleReference`; [src/aggregate.ts](../../../packages/ai-context/src/aggregate.ts); [src/layout.ts](../../../packages/ai-context/src/layout.ts): which file holds each section; [src/contractNamespaces.ts](../../../packages/ai-context/src/contractNamespaces.ts): `contractNamespaces`.
- [src/extractors/](../../../packages/ai-context/src/extractors/) and [src/fragments/](../../../packages/ai-context/src/fragments/).
- [aiInfra.ts](../../../packages/agent-tools/src/records/template/aiInfra.ts): loads `schemaContext`.
- The host contracts: [docs/spec/host-contracts/](../../../docs/spec/host-contracts/README.md).
- Depth: [README.md](../../../packages/ai-context/README.md), [2026-04-10-ai-context-discovery.md](../../../docs/architecture/decisions/2026-04-10-ai-context-discovery.md), [2026-11-30-agent-context-is-agents-md-split-by-folder.md](../../../docs/architecture/decisions/2026-11-30-agent-context-is-agents-md-split-by-folder.md).

</details>
