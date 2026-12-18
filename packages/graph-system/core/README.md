# @we/graph-core

The graph engine: what is on a graph, where it sits, how it is styled, and what a click or a drag does
to it. It has no framework, no DOM and no backend. `@we/graph-solid` draws with it, and the globe
borrows its style rules and metrics (`@we/globe-core`).

Read [the graph system's README](../README.md) first for the design, and
[`CONVENTIONS.md`](../CONVENTIONS.md) before changing anything here.

## What it exports

| Export                                                         | What it is                                                                                        |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `GraphEngine`                                                  | One graph: loads its seeds, expands and collapses, runs the layout, tells a renderer what changed |
| `PluginRegistry`                                               | The expanders, seeds, layouts, behaviours, renderers, metrics and controls a spec can name        |
| `GraphStore`, `ExpansionState`                                 | The nodes and edges held, and which node brought in which                                         |
| `Viewport`, `SpatialIndex`                                     | Pan and zoom, and what is under a point                                                           |
| `foldGraph`, `foldableIn`, `downstreamOf`                      | Hiding cards that stay loaded                                                                     |
| `defaultBehaviours()`, `defaultControls()`, `defaultMetrics()` | The built-in plugins of those kinds, ready to register                                            |
| `nodeVisual`, `edgeVisual`, `resolveStyle`                     | Style rules worked out for one node or edge                                                       |
| `routeEdge`, `pointAlong`, `distanceToEdge`                    | Edge geometry, for drawing a line and for hitting it                                              |

```ts
import { defaultMetrics, GraphEngine, PluginRegistry } from '@we/graph-core';

const registry = new PluginRegistry({ expanders, seeds, layouts, metrics: defaultMetrics() });
const engine = new GraphEngine({ spec, registry, context });
const stop = engine.subscribe((reason) => redraw(reason));
```

`context` is an `ExpanderContext` from `@we/graph-protocol`: the engine's only way to data.

## Changing it

- **A new source of nodes is not a change here.** Write an expander in
  [`@we/graph-expanders`](../expanders/README.md), or in your own package.
- **Keep the DOM out.** Behaviours get world coordinates and ask the engine what is there.
- **A registry belongs to one graph.** There is no global one, so two graphs on a page cannot affect
  each other.
- **A metric answers 0 to 1**, because that is what a style rule's range maps from.
- **Say the narrowest `ChangeReason`.** A renderer uses it to decide how much to redraw.

## Testing

```bash
pnpm --filter @we/graph-core test
```

The engine is tested against fake expanders, with nothing mounted.
