# The visualisation system

Charts from data. A chart is a **spec**, a JSON object that says which marks to draw and which fields they
show, and these packages turn it into a picture. Templates use it through `VisChart`.

[Visualisation](../../docs/architecture/visualisation.md) owns the spec: its marks, channels, scales, time,
slots and limits. This page is for working on the engine.

## Packages

| Package         | Where               | Role                                                                                 |
| --------------- | ------------------- | ------------------------------------------------------------------------------------ |
| `@we/vis-core`  | `core/`             | Turns a spec and its rows into a **scene** of placed marks. No DOM and no framework  |
| `@we/vis-solid` | `frameworks/solid/` | `VisChart`: draws a scene as SVG or on a canvas, and handles pointer, wheel and keys |

`@we/module-vis`, in `packages/module-system/vis`, is the Charts module. It puts `VisChart` within a
template's reach and holds the catalogue authors read.

`@we/vis-core` exports `layout` (spec to scene), `validateSpec` (what is wrong with a spec), `describe`
(the chart as words and tables, for a screen reader), and the scales, transforms and paths underneath.

```ts
import { layout, validateSpec, type VisSpec } from '@we/vis-core';

const spec: VisSpec = {
  data: {
    values: [
      { day: 'Mon', posts: 3 },
      { day: 'Tue', posts: 5 },
    ],
  },
  mark: 'bar',
  encoding: { x: { field: 'day', type: 'nominal' }, y: { field: 'posts', type: 'quantitative' } },
};
validateSpec(spec); // []
const scene = layout(spec, { width: 320, height: 200 });
```

## Changing it

- **Deciding belongs in `core`, drawing in the renderer.** If a second renderer would need to work it out
  again, it belongs in the scene.
- **`core` stays pure.** It takes the size, the time range in view and how to resolve a colour as options,
  and reads no clock and no theme.
- **New grammar is more than `layout`.** Add it to `types.ts` and to `validate.ts`, which refuses what it
  does not know, then to the Charts module's catalogue and the visualisation page.
- **Prefer a spec to a new mark.** Most new charts are a combination of the marks there are.
- SVG and canvas must draw the same scene. The renderer switches by the number of marks, so a reader may
  see either.

## Testing

```bash
pnpm --filter @we/vis-core --filter @we/vis-solid --filter @we/module-vis test
```
