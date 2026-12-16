# Conformance

`@we/template-conformance` holds the **vectors** of the template language: JSON files of cases, each an input and the output that a conforming implementation gives. A family of vectors covers one part of the format, such as expressions, functions, paths, navigation, query compilation, rendering, validation, safety, panels, host contracts, function catalogs, authorship, style and tokens.

**Why:** A template is data that another host, in another language, may render. The vectors state the contract as data that such a host can run. A person writes the cases by hand. The TypeScript implementation records the outputs, so a vector never drifts from the code without a test failure.

**Parent:** [Renderer](README.md)

<details><summary>How it works</summary>

1. A case in `src/cases/` gives an `id`, a `note` and an input.
2. `pnpm --filter @we/template-conformance record` runs each case through the real implementation and writes `vectors/*.json`. The navigation, render, safety and contract families mount the Solid renderer on jsdom. `record:tokens` reads the computed CSS variables of each theme in Chrome.
3. `vectors.test.ts` records each family again in memory and fails on the first case that differs from the committed file.
4. `encode.ts` writes values that JSON cannot hold (`undefined`, `NaN`, `Infinity`) as one-key marker objects.

The spec gives each family a kind: a `format` family is for every implementation, a `host` family (safety, panels, authorship) is for a host and not for a renderer alone.

</details>

<details><summary>Where in the code</summary>

- [packages/schema-system/conformance/](../../../packages/schema-system/conformance): the package; see its [README.md](../../../packages/schema-system/conformance/README.md).
- [src/cases/](../../../packages/schema-system/conformance/src/cases): the cases per family. [src/index.ts](../../../packages/schema-system/conformance/src/index.ts): `VECTOR_FILES`, `recordAll`.
- [vectors/](../../../packages/schema-system/conformance/vectors): the recorded vectors.
- [tests/vectors.test.ts](../../../packages/schema-system/conformance/tests/vectors.test.ts): the drift check.
- [docs/spec/template/conformance.md](../../../docs/spec/template/conformance.md): the families, their formats and which implementation runs each.

</details>
