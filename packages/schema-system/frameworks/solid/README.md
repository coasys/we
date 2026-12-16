# @we/schema-solid

The SolidJS renderer: it takes a template (plain data) and draws it as live DOM.

```tsx
import { RenderSchema } from '@we/schema-solid';

<RenderSchema node={template} stores={stores} registry={registry} />;
```

`registry` maps the component names a template may use to Solid components. `stores` is what its
expressions and actions can reach.

## What belongs here

**Only what needs Solid or the DOM.** What a template means (expressions, handlers, queries, validation) is
in [`@we/schema-shared`](../../shared/README.md), which takes its reactivity from the renderer. A rule that
another framework's renderer would also need goes there.

| File                      | What it does                                                                     |
| ------------------------- | -------------------------------------------------------------------------------- |
| `SchemaRenderer.tsx`      | Turns each node into DOM: finds its component, resolves props, holds local state |
| `ConditionalRenderer.tsx` | `$if`, with its show and hide transitions (`transitionUtils.ts`)                 |
| `AnimateRenderer.tsx`     | `$animate`                                                                       |
| `SurfaceRenderer.tsx`     | `$surface`; `createSurface.ts` is the measuring half, which a host can use alone |
| `keptRows.ts`             | Keeps an `$each` row mounted while its record stays the same                     |
| `readingLine.ts`          | `onInView` and `onOutOfView`                                                     |
| `schemaUpdater.ts`        | `updateSchema()`: applies a changed template to the one on screen                |
| `VisualEditorContext.ts`  | What the template editor gives the renderer, so nodes can be pointed at          |

## Rules to keep

- **One bad node costs that node, not the page.** An unknown component draws a marker and logs an error;
  nothing throws while drawing.
- **A change updates what changed.** Replacing a node that could have been updated loses its local state,
  its focus and its scroll position.

Tests: `pnpm --filter @we/schema-solid test`. What every renderer must do is checked by
[`@we/template-conformance`](../../conformance/README.md).
