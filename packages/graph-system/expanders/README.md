# @we/graph-expanders

WE's own answers to "what is next to this node?" and "where does this graph start?". An **expander**
answers the first and a **seed** the second; both are contracts from
[`@we/graph-protocol`](../protocol/README.md). `@we/graph-solid` registers the default set, and the app
shell uses some of the readers here for its trees, canvases and votes.

## What it exports

`defaultExpanders()` returns `{ expanders, seeds }`, ready for a `PluginRegistry`.

| Expander                                     | Opens                                                               |
| -------------------------------------------- | ------------------------------------------------------------------- |
| `entityExpander`                             | A record into the records it relates to, in both directions         |
| `collectionExpander`                         | A record into an untyped list it holds                              |
| `propertyExpander`                           | A record into its own fields, or into shared nodes for their values |
| `schemaExpander`, `schemaPropertiesExpander` | A record type into its records, or into its fields                  |

| Seed                                     | Starts from                                                                        |
| ---------------------------------------- | ---------------------------------------------------------------------------------- |
| `querySeed`, `schemaSeed`, `datasetSeed` | A query's results, a dataset's record types, or the dataset itself                 |
| `canvasSeed`                             | A canvas's cards, where people placed them                                         |
| `socialDnaSeed`                          | A space's workflows, record types and templates, and how they depend on each other |
| `staticSeed`                             | Nodes and edges written out in its options                                         |

`vocabularyPlugins()` brings a seed and its expanders together: what a space has defined, in buckets.

Three sets of rules are exported because other surfaces must give the same answers:
`followedRelations` and `readRelations` (which relations a record follows), `resolvePlacement`
(which placement applies to a card) and `weighVotes` (how votes are counted).

```ts
staticSeed().seed({
  nodes: [
    { id: 'a', label: 'Soil' },
    { id: 'b', label: 'Roots' },
  ],
  edges: [{ source: 'a', target: 'b' }],
});
```

That is the seed called directly; a template names it by its id, `static`.

## Adding one

1. Copy `src/collection.ts`, export yours from `src/index.ts`, and add it to `defaultExpanders()`.
2. Add it to `GRAPH_PLUGIN_CATALOG` in `packages/module-system/graph/src/catalog.ts`. Without an entry,
   no template author learns that it exists.
3. Mint addresses with the functions in `@we/graph-protocol`, never by hand. Two expanders reach one
   node only when they agree on its address.
4. When a source cannot answer, call `context.warn` and return what you have. Do not throw.

[Graph plugins](../../../docs/contributing/surfaces.md#graph-plugins) lists the full steps, and
[`CONVENTIONS.md`](../CONVENTIONS.md) says what may be exposed.

## Testing

```bash
pnpm --filter @we/graph-expanders test
```
