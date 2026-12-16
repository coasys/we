# Visualisation

A **chart** is a JSON spec that a template writes: data, a mark, and encodings from fields to position, size and colour. `@we/vis-core` turns the spec into a **scene** of shapes, and `@we/vis-solid` draws the scene. The module `vis` gives templates the component `VisChart`.

**Why:** A chart in a template must be data, as the rest of the template is. The core has no framework and no DOM, so it can be tested alone, and another renderer can draw the same scene.

**Parent:** [Modules](README.md)

<details><summary>How it works</summary>

1. The spec uses a subset of the vocabulary of Vega-Lite, with slots for template nodes and a `time` that a named clock drives.
2. `validateSpec` reports what is wrong with a spec. `layout` applies the transforms and scales, and returns the scene. `describe` gives the chart as text.
3. `VisChart` draws the scene as SVG, and as canvas above `canvasAbove` marks (1500 by default).
4. The module contributes the function `visProblems` and ready parts, such as `seasonsWheel`, `eventsTimeline`, `activityChart` and `roadmap`. The host lends it the component, as it lends the graph module its own ([Host kernels](registry/host-kernels.md)).

A picture of records and their links is a graph, not a chart: [Graph system](graph-system/README.md).

</details>

<details><summary>Where in the code</summary>

- [packages/vis-system/core/src/](../../packages/vis-system/core/src): `types.ts` (the spec), `scales.ts`, `transform.ts`, `layout.ts`, `describe.ts`, `validate.ts`.
- [packages/vis-system/frameworks/](../../packages/vis-system/frameworks): `@we/vis-solid`.
- [packages/module-system/vis/src/](../../packages/module-system/vis/src): the module, its `parts.ts`, `library.ts` and `catalog.ts`.
- [docs/architecture/visualisation.md](../../docs/architecture/visualisation.md): visualisation in depth.

</details>
