# @we/globe-protocol

What a globe layer is: the types a layer implements and the globe reads. It is for someone writing a
layer, which is a separate job from placing a globe in a template. Nothing here runs.

The other packages in the family are the layers WE ships ([`@we/globe-layers`](../layers/README.md)), the
shared logic (`@we/globe-core`), the component (`@we/globe-widget`) and the module (`@we/module-globe`).

## What it exports

| Type                                               | What it is                                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `LayerKind`                                        | A layer: its `id`, its `slot` (`planet` or `background`) and a renderer per engine |
| `RendererFactory`, `LayerRenderer`                 | What draws it, and what that returns: an optional `update`                         |
| `CesiumRendererContext`, `MapLibreRendererContext` | What a renderer is given: the shared context, and the engine's viewer or map       |
| `LayerClock`, `LayerFrame`, `LayerEventBus`        | The moment to draw, where the data lies, and messages between layers               |
| `LayerConfig`                                      | One layer as a template writes it                                                  |

```ts
import type { LayerKind } from '@we/globe-protocol';

export const markLayer: LayerKind<{ color?: string }> = {
  id: 'markLayer',
  slot: 'planet',
  description: 'One mark on the globe.',
  renderers: {
    cesium: ({ viewer, onCleanup }, options) => {
      const entity = viewer.entities.add({/* … */});
      onCleanup(() => viewer.entities.remove(entity));
    },
  },
};
```

## The rules

- **A template never names an engine.** It names a kind by `factory`. A kind with no renderer for the
  engine in use is absent, not broken.
- **Undo everything through `onCleanup`.** It runs when the layer unmounts.
- **Without `update`, a changed option remounts the layer.** That is correct, and slower.
- **`clock.at()` may be `null`.** It means no particular moment, so draw everything.
- **Two layers of one kind need an `id` each** in the template. Otherwise only one is drawn.
- **Types only.** Import Cesium and MapLibre with `import type`, so that depending on this package loads
  neither.

To add a layer to WE, follow [Globe layers](../../../../docs/contributing/surfaces.md#globe-layers).

## Checking a change

There is nothing to run, so there are no tests here. Typecheck it, then the packages that implement it:

```bash
pnpm --filter @we/globe-protocol build
pnpm --filter @we/globe-protocol --filter @we/globe-core --filter @we/globe-layers --filter @we/globe-widget typecheck
```
