# Components & Widgets — Design Conventions

Rules and patterns for building UI components (`4-components/`) and widgets (`5-widgets/`).

## Package Roles

| Package                           | Scope                                                    | Examples                               |
| --------------------------------- | -------------------------------------------------------- | -------------------------------------- |
| `4-components` (`@we/components`) | Single-purpose Solid components composed from primitives | AvatarStack, Column, Row, DropdownMenu |
| `5-widgets` (`@we/widgets`)       | Composite blocks combining multiple components           | currently empty — see its README       |

Components are leaf-level building blocks. Widgets encapsulate higher-level features. Composition above widgets is handled by the schema system.

## Does this deserve to be code at all?

> **Code owns only what data cannot express**: behaviour and focus management, accessibility
> semantics, browser APIs, measurement, performance-critical rendering. That is the whole list.
> Everything above it is arrangement, and arrangement belongs in the schema layer — a template
> fragment (`@we/template-kit`) or plain nodes — where an author can edit it.

A component that is only a fixed arrangement of primitives is the anti-pattern this rule exists
for: it freezes layout decisions behind props nobody can extend from a template, and because
templates cannot use it and code does not need it, it dies unused. Nine of them were deleted in
one sweep (`PostCard`, `CircleButton`, `IconLabelButton`, `List`, `Table`, `Timeline`, `Accordion`,
`Breadcrumbs`, `Stepper`) — every one pure arrangement, every one with zero consumers, one
carrying an invalid design token nobody had noticed because nothing rendered it. Function-valued
props (`renderItem`, `renderCell`) are the tell: a schema cannot express a render function, so a
component built around one is unreachable from the layer composition is supposed to happen in.

The test before adding a component: **name the thing it does that a `Column` full of primitives
cannot.** `AvatarStack` has overlap maths; `CollapsedContent` measures; `DropdownMenu` owns focus.
If the answer is "it groups things nicely", it is a fragment.

## One vocabulary, two grammars

Components serve two consumers, and the same rules keep them from diverging:

- **Schemas** reach components through the registry (`componentRegistry.tsx`). A registry entry is
  vocabulary the validator accepts and the AI is taught — never register a component templates
  cannot meaningfully drive.
- **TSX code** (the editor, app-shell chrome) imports components directly, and composes them with
  JSX the way schemas compose them with fragments.

Neither side may re-implement what the other layer owns: fragments arrange components, never
rebuild them; TSX composes primitives and components, never raw HTML with inline styles. That is
what keeps visual identity single-sourced while the two arrangement grammars stay independent.

When one _pattern_ is genuinely needed identically on both sides, there are exactly two moves —
never a second copy:

1. **Demote it to a component** — when it carries behaviour anyway, or pixel-identity matters more
   than template editability (`SignalControl`).
2. **Mount a schema island in TSX** via `RenderSchema` — when the shared thing is data-driven and
   themeable. The shell does this wholesale: Settings, BootScreen and the sidebar are schemas
   rendered inside the Solid app.

Which app surfaces get built as schemas at all follows one rule: **surfaces a deployment should be
able to white-label or replace are schemas; tools are code.** The settings pages are schemas; the
editor's inspector is not, and should not be — the tool must keep working while the schema it is
editing is broken, and rebuilding tool UI as schemas would pressure the operator language toward
general-purpose growth the schema system deliberately refuses.

## Taking part in theming

The rules are the primitives' — `3-primitives/CONVENTIONS.md`, "Taking part in theming" — and a
component keeps them the same way:

- **A layout component names itself.** `createLayoutComponent({ name: 'card', … })` puts it in the
  theme's component tier: `components.card.radius` and the rest reach it ahead of its family, and a
  prop on the node still wins. A component a theme should be able to set apart needs a name.
- **Colour from roles, and from the accent roles for anything a `tone` should move.** A component
  that takes a status (`Toast`, `DropdownMenu`'s items) takes a `tone`, never a colour or a
  colour-named variant.
- **Compose primitives for the states.** A row that hovers, a chosen item, a focus ring: a
  `we-button` or a `we-menu-item` already reads the state contract, and a hand-rolled one does not.

How the system fits together is `docs/architecture/theming.md`.

## Directory Structure

Every component/widget follows the same layout:

```
ComponentName/
├── ComponentName.types.ts      ← shared prop interface (framework-agnostic)
├── ComponentName.solid.tsx     ← SolidJS implementation
├── ComponentName.scss          ← optional: what DS props cannot say
└── index.ts                    ← optional barrel
```

A `.scss` file is compiled into the package's one stylesheet once `src/styles/index.scss` names it. The
app loads that stylesheet with `import '@we/components/styles'`.

The barrel export at `src/frameworks/solid/index.ts` re-exports all components/widgets with framework-specific type declarations (e.g., `solid-elements.d.ts` for web component JSX types).

## Shared Types (`*.types.ts`)

A component's prop interface lives in its `*.types.ts` file. Keep it **framework-agnostic** where you can, so another framework's implementation could import it.

**Rules:**

- Describe data without framework types: no `Accessor<T>`, no `JSX.CSSProperties`
- Solid is the only implementation today, so two Solid types are allowed: `JSX.Element` for a prop that takes content, and `LayoutProps` (from `@we/design-utils/solid`) for a component that takes the design-system props. Import them with `import type`
- Use `Record<string, string | number>` instead of `JSX.CSSProperties` for inline styles
- Use plain `boolean` instead of `Accessor<boolean>` for reactive state
- Otherwise use `string`, `number`, basic objects, arrays, and callbacks

```ts
// ✅ Good — framework-agnostic
export interface DropdownMenuProps {
  items: DropdownMenuEntry[];
  searchable?: boolean;
  styles?: Record<string, string | number>;
}

// ❌ Bad — Solid types where plain ones would do
import type { Accessor, JSX } from 'solid-js';
export interface DropdownMenuProps {
  items: DropdownMenuEntry[];
  searchable?: Accessor<boolean>;
  styles?: JSX.CSSProperties;
}
```

### Slot Props

Slots (children, header, footer) are a **rendering concern** — they work differently across frameworks (JSX.Element in Solid, ReactNode in React, `v-slot` in Vue). Prefer to leave them out of the shared type and add them where the framework is:

```ts
// ComponentName.types.ts — pure data contract
export interface DropdownMenuProps {
  items: DropdownMenuEntry[];
}

// ComponentName.solid.tsx — Solid adds slots
interface SolidDropdownMenuProps extends DropdownMenuProps {
  children?: JSX.Element; // what to press, in place of the default button
}
```

### Reactive Values in Arrays

When a shared type has a field like `checked: boolean` but the Solid impl needs to accept `Accessor<boolean> | boolean` (for signal passthrough in array items), define a Solid-specific override:

```ts
// Solid-specific: items within arrays can pass reactive accessors
type SolidDropdownMenuToggle = Omit<DropdownMenuToggle, 'checked'> & {
  checked: Accessor<boolean> | boolean;
};
```

This pattern is only needed for **values inside arrays** where Solid's compiler can't automatically wrap in getters (direct props are wrapped by the compiler).

## Framework Implementation (`*.solid.tsx`)

**Required pattern:**

```ts
// 1. Wildcard re-export all shared types for downstream consumers
export type * from './Component.types';
// 2. Import only the types used locally
import type { ComponentProps } from './Component.types';

// 3. Component function uses shared type (or Solid-specific extension)
export function Component(props: ComponentProps) { ... }
```

The `export type *` on line 1 ensures barrel exports chain correctly — the barrel imports from `.solid.tsx` and gets both the component and its types. Using `export type *` (TS 5.0+) avoids duplicating the named list between import and export.

## `@ai` JSDoc

Add `@ai` tags to types with non-obvious contracts:

```ts
/**
 * @ai Flexible dropdown menu for actions, toggles, and grouped items.
 * Use for context menus, settings panels, layer controls, and command palettes.
 */
export interface DropdownMenuProps { ... }
```

**Add `@ai` when:** Complex option shapes, multiple related types, nested structures, or non-schema-renderable components.

**Skip `@ai` when:** Name + props are self-describing (Row, Column, Grid).

## Extending Utility Components with Layout Props

Utility components that appear in schemas and need layout control (width, flex sizing, margins, etc.) should support the full Design System prop set via `LayoutProps`.

### When to apply

Add this pattern when a component is used inline in schemas and authors need to control its size or position — e.g. `Search` inside a `Row`, where `flex: '1'` or `maxWidth` is needed.

### Two variants

#### Variant A — inner element is a Solid component (Column, Row, etc.)

The inner element handles its own DS props, so the wrapper takes all of `layoutProps`.

**`ComponentName.solid.tsx`**:

```tsx
import type { LayoutProps } from '@we/design-utils/solid';
import { buildLayoutStyles } from '@we/design-utils/solid';
import { createMemo, splitProps } from 'solid-js';
import type { ComponentNameProps as ComponentNameOwnProps } from './ComponentName.types';

export type ComponentNameProps = Omit<LayoutProps, 'children' | 'styles'> & ComponentNameOwnProps;

const ownKeys = ['propA', 'propB', 'class'] as const;

export function ComponentName(allProps: ComponentNameProps) {
  const [props, layoutProps] = splitProps(allProps, ownKeys);

  const wrapperStyle = createMemo(() =>
    buildLayoutStyles({ ...layoutProps, display: layoutProps.display ?? 'block' } as LayoutProps, 'column'),
  );

  return (
    <div style={wrapperStyle()}>
      <inner-solid-component style={{ width: '100%' }} ... />
    </div>
  );
}
```

#### Variant B — inner element is a web component (we-input, we-button, etc.)

Web components (Lit `DesignSystemElement`) have their own built-in DS defaults (e.g. `we-input` defaults to `bg: 'field'`). If the wrapper div receives `bg`, `r`, etc., the web component's shadow DOM overrides them. The fix: split DS props into two groups — container props on the wrapper div, visual/typography/state props forwarded to the web component via DOM property assignment.

**`ComponentName.solid.tsx`**:

```tsx
import type { LayoutProps } from '@we/design-utils/solid';
import { buildLayoutStyles } from '@we/design-utils/solid';
import { createEffect, createMemo, createSignal, splitProps } from 'solid-js';
import type { ComponentNameProps as ComponentNameOwnProps } from './ComponentName.types';

export type ComponentNameProps = Omit<LayoutProps, 'children'> & Omit<ComponentNameOwnProps, 'styles'>;

const ownKeys = ['propA', 'propB', 'class'] as const;

// Layout/positioning props that stay on the outer wrapper div.
// Everything else (bg, color, r, border, typography, state, padding, height) is forwarded to the WC.
const containerKeys = [
  'display', 'flex', 'alignSelf',
  'width', 'minWidth', 'maxWidth',
  'm', 'mx', 'my', 'mt', 'mr', 'mb', 'ml',
  'position', 'top', 'right', 'bottom', 'left', 'zIndex',
  'overflow', 'overflowX', 'overflowY', 'scrollbarWidth', 'scrollbarGutter', 'zoom',
] as const;

export function ComponentName(allProps: ComponentNameProps) {
  const [props, rest] = splitProps(allProps, ownKeys);
  const [containerProps, inputProps] = splitProps(rest, containerKeys);

  const wrapperStyle = createMemo(() =>
    buildLayoutStyles({ ...containerProps, display: containerProps.display ?? 'block' } as LayoutProps, 'column'),
  );

  let wcRef: (HTMLElement & Record<string, unknown>) | undefined;

  // Forward visual DS props to the web component as DOM properties.
  // DesignSystemElement registers all DS keys as reactive Lit properties, so property
  // assignment triggers its updated() cycle and applies the new CSS custom vars.
  createEffect(() => {
    if (!wcRef) return;
    for (const key of Object.keys(inputProps as object)) {
      const val = (inputProps as Record<string, unknown>)[key];
      if (val !== undefined) wcRef[key] = val;
    }
  });

  return (
    <div style={wrapperStyle()}>
      <we-web-component
        ref={wcRef}
        style={{ width: '100%' }}
        ...
      />
    </div>
  );
}
```

**Why property assignment, not JSX attributes?** DS state props (`hoverProps`, `activeProps`, `focusProps`) are registered as `@property({ type: Object, attribute: false })` in the Lit mixin — they must be set as JS properties, not HTML attributes. Using DOM property assignment via `ref` + `createEffect` handles both string and object props uniformly.

### Rules (both variants)

- **`ownKeys`** lists only the component's own props. All unrecognised props route to the wrapper (Variant A) or to the WC (Variant B).
- **`class`** goes in `ownKeys` so it forwards to the inner element, not the wrapper — unless you want it on the wrapper.
- **Default `display: 'block'`** on the wrapper. `buildLayoutStyles` defaults to `'flex'`, which is wrong for non-layout components. Users can still pass `display: 'flex'` explicitly to override.
- **Inner element gets `width: 100%`** so it fills whatever size the wrapper is given.
- **Keep `LayoutProps` out of a wrapper's `*.types.ts`.** Its own props are plain data, and the extended type belongs beside the `splitProps` that divides them. Only a component that _is_ a layout box (`Column`, `Card`, `Canvas`) names `LayoutProps` in its shared type.
- **After any change**, rebuild the package (`pnpm --filter @we/components build`) and regenerate docs (`pnpm --filter @we/ai-context generate-context`) so the component registry in `packages/design-system/AGENTS.md` reflects the new props.

## Widget-Specific Patterns

No widget lives in `5-widgets/` today, and feature widgets live with their module family. One added here
follows the component layout above, and may also carry what a larger piece needs: its own domain types, a
context provider, and mock data.

## Build

Both packages use tsup with `esbuild-plugin-solid`:

```
entry: { 'solid/index': 'src/frameworks/solid/index.ts' }
→ dist/solid/index.js + dist/solid/index.d.ts
```

The `frameworks/` directory exists to support future framework implementations (`frameworks/react/`, `frameworks/vue/`, etc.) without cluttering the source root.
