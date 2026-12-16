# Tokens — Design Conventions

Rules and patterns for adding or modifying design tokens in `@we/tokens`.

## What Is a Token?

A token is a **named design value with a curated scale** that generates CSS custom properties (`--we-*`). If a value set is just standard CSS keywords (e.g. `display: flex | block | grid`), it's a **type**, not a token — those belong in `@we/design-types`.

**Rule of thumb:** If there's a value map → token (`@we/tokens`). If it's a CSS keyword union → type (`@we/design-types`).

## File Structure

Each token category lives in its own source file under `src/`:

| File            | Tokens                                                    | CSS Prefix                                                                      |
| --------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `color.ts`      | Colour ramps, lightness steps, base colours               | `--we-color-*`                                                                  |
| `space.ts`      | Spacing scale                                             | `--we-space-*`                                                                  |
| `font.ts`       | Font family, size and weight; line height; letter spacing | `--we-font-*`, `--we-line-height-*`, `--we-letter-spacing-*`                    |
| `size.ts`       | Component sizes and heights, radius, avatar sizes         | `--we-size-*`, `--we-component-height-*`, `--we-radius-*`, `--we-avatar-size-*` |
| `border.ts`     | Border width (a border's colour is a role)                | `--we-border-width`                                                             |
| `shadow.ts`     | Shadow scale (the one components use via `shadow=`)       | `--we-shadow-*`                                                                 |
| `role.ts`       | Semantic role slots over the scale                        | `--we-role-*`                                                                   |
| `layout.ts`     | Layout measure widths                                     | `--we-layout-*`                                                                 |
| `breakpoint.ts` | The widths at which a layout may change                   | `--we-breakpoint-*`                                                             |
| `z-index.ts`    | Stacking layers                                           | `--we-z-*`                                                                      |
| `animation.ts`  | Transition durations and easing curves                    | `--we-transition-*`, `--we-ease-*`                                              |
| `component.ts`  | Component-specific tokens (scrollbar)                     | `--we-scrollbar-*`                                                              |

Beside them sit the files that say how a theme and a component meet the tokens:

| File                | Holds                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------- |
| `families.ts`       | The colour families. Ramps, roles, `tone` and contrast checks are generated from this list   |
| `familyRoles.ts`    | The roles every family has (`danger`, `on-danger`, `danger-soft`, …), and what `tone` writes |
| `componentTheme.ts` | The variables a theme's component overrides and type roles are written to                    |
| `themeFamily.ts`    | The shape and density groups (`control`, `surface`, `input`, …)                              |
| `themeInputs.ts`    | Variables worked out from a theme's settings, re-declared wherever a theme is applied        |
| `states.ts`         | How focus, a disabled state and reduced motion are drawn                                     |
| `surfaceImages.ts`  | The surfaces a theme can lay a gradient over                                                 |
| `texture.ts`        | The names a theme's texture layer is written to                                              |

What other packages use is exported from `src/index.ts`.

## Naming Conventions

### Scale Types

- **Numbered scales** (`'100'`–`'1000'`) — for continuous/metric values where relative ordering matters: spacing, font-size, radius, transition duration.
- **Named scales** (`'sm'`, `'md'`, `'lg'`) — for semantic/categorical values: component sizes, shadow presets.
- **Keyword scales** (`'tight'`, `'normal'`, `'loose'`) — for named presets with descriptive meaning: line-height, letter-spacing.
- **Special named tokens** (`'pill'`, `'full'`) — non-linear values that don't fit a numeric scale, used alongside numeric scales (e.g. radius).

### Type Naming

Every token category exports up to two types:

```ts
// The token type — only valid scale values, gives autocomplete
export type SpaceToken = '0' | '100' | '200' | ... | '1000';

// The value type — token + escape hatch for raw CSS
export type SpaceValue = SpaceToken | (string & {});
```

| Suffix   | Purpose                              | Example                                      |
| -------- | ------------------------------------ | -------------------------------------------- |
| `*Token` | Strict union of scale values         | `SpaceToken`, `FontSizeToken`, `RadiusToken` |
| `*Value` | Token + `(string & {})` escape hatch | `SpaceValue`, `ColorValue`, `RadiusValue`    |

**When to add an escape hatch (`*Value` type):**

- The property might reasonably need a raw CSS value (e.g. `padding="clamp(1rem, 2vw, 2rem)"`)
- The token scale can't cover all valid use cases (e.g. shadow, line-height)
- Other similar tokens already have one (consistency)

**When NOT to add an escape hatch:**

- The token + keyword union already covers all valid CSS values (e.g. `FontWeight = FontWeightToken | 'bold' | 'normal' | ...`)

### Value Map Naming

```ts
// Named same as the CSS property / token category
export const space = { ... };
export const fontSize = { ... };
export const fontWeight = { ... };
```

Use `satisfies Record<TokenType, string>` to enforce completeness:

```ts
export const lineHeight = {
  none: '1',
  tight: '1.25',
  normal: '1.5',
} satisfies Record<LineHeightToken, string>;
```

## Adding a New Token

1. **Define the token type** in the appropriate `src/*.ts` file.
2. **Define the value map** — a `Record<TokenType, string>` with `satisfies`.
3. **Add a Value type** if an escape hatch is needed (see rules above).
4. **Export** types and values from `src/index.ts`.
5. **Update CSS generation** in `scripts/generate-css.ts` to produce `--we-{prefix}-{key}` variables.
6. **Update helpers** in `@we/design-utils` or `@we/primitives` `helpers.ts` to call `tokenVar(prefix, value)` for the new token.
7. **Update `DesignSystemProps`** in `@we/design-types` to reference the new type.

## CSS Generation

The `scripts/generate-css.ts` script runs as a post-build hook (via tsup). It:

1. Imports compiled token maps from `dist/index.js`
2. Generates per-category CSS files in `dist/css/`
3. Creates `dist/css/index.css` as an aggregator with `@import` statements

**Naming rule:** CSS custom properties follow `--we-{category}-{key}`, e.g.:

- `--we-space-300`
- `--we-color-accent-500`
- `--we-font-size-400`
- `--we-radius-400`

## Roles vs scale positions

`color.ts` holds the **scale** — `neutral-0` … `neutral-1000`, one ramp per hue. `role.ts` holds the
**vocabulary**: `surface`, `text-muted`, `border`, `accent-text`, `danger-text`. A scale position says
which grey; a role says what the colour is _for_.

**Anything with a meaning takes a role.** Every `bg`, `color` and border colour in a template, in the
app chrome and in a feature module names a role, and `tokenVar('color', …)` resolves role names to
`--we-role-*` exactly as it resolves scale positions to `--we-color-*`, so they are interchangeable
at every call site — including inside a border shorthand and behind `$if`.

Two reasons it matters, and only the second is obvious:

1. A role is what a theme can redefine. `ThemeOverrides.roles` pins any of them; the theme editor
   exposes all of them.
2. Some relationships **invert** between light and dark and a scale position cannot express that,
   because the whole ramp flips together. A raised surface gets _lighter_ in dark rather than
   casting a shadow; a rail that must stay darker than its page in both modes cannot be written as
   `neutral-100` over `neutral-50`. This is the reason roles exist, not a nicety.

**Categories take a palette family, not a status.** The ten palette hues (`teal`, `purple`, …) have
the same roles as the accent does. A node painted `warning` because it is a note is not a warning.

**Scale positions remain right for a swatch**: a colour somebody picked from the ramp, where nothing
about a theme should say it means something else.

Colours may be written in `oklch()` anywhere a colour is accepted; it is parsed and converted to
sRGB like any other notation, so an author can paste a value from a modern palette tool.

### Adding a role

Give it a parametric default over the scale, so every existing theme keeps working untouched, and say
in its doc comment what relationship it exists to express. If the answer is only "a slightly different
grey", it is a scale position and does not belong here.

Write the default as a relationship where there is one. In `role.ts` the surfaces are steps from the
page, written with `oklch(from var(--we-role-page) …)`:

- It holds when a theme moves the page.
- A step of lightness in OKLCH looks the same size in a light theme and a dark one. A fixed percentage
  in `color-mix` does not: it moves by a share of the distance left to the other colour.
- It carries the page's hue and tint along.

`surfaceInverse`, the tooltip's fill, is written the same way: a little darker than the page and held
within a dark range, so it stays dark in every theme.

Some roles are corrected when a theme is applied, so a default is not the last word on them. See
[How a theme becomes CSS](../../../docs/architecture/theming.md#how-a-theme-becomes-css). How a theme
should pin a role, and which forms follow the theme afterwards, is in
[THEME_AUTHORING.md](../2-themes/THEME_AUTHORING.md#6-pin-roles-sparingly).

### What the scales are built on

Keep these when changing a ramp or a scale:

- **The ramps are OKLCH**, so one step is equally light in every hue. Changing a hue does not change
  how heavy a colour reads, and a family's text can sit at the same step as another's.
- **Saturation is a share of what a hue can hold**, measured when a theme is applied. sRGB holds much
  more violet than teal, so one fixed ceiling would make the same number mean different things. The
  measure uses Display P3 where the screen has it, which a `@media` block could not do: the ceiling
  depends on the theme's hue, and CSS cannot compute it.
- **Spacing is in `rem`**, so `fontScale` carries spacing with it. That respects a reader's own font
  size. A layout can be made denser without shrinking its text, but not the other way round: to scale
  type alone, a theme sets `fontScale` and `spacingScale` together.
- **There is no radius scale setting.** Doubling a 2px radius and a 16px one gives two different
  designs, so shape is set per family of component instead.
- **Colour never carries a status alone.** Many people cannot tell red and green apart at the same
  lightness, so every status also has its own icon. The theme editor warns when a theme's `danger` and
  `success` come too close.

## Runtime Consumption

Tokens are consumed at runtime via two mechanisms in `@we/design-utils`:

### `tokenVar()` — for most props

```ts
tokenVar('space', '300'); // → 'var(--we-space-300)'
tokenVar('color', '#ff0000'); // → '#ff0000' (raw CSS passthrough)
tokenVar('space', undefined); // → '0' (fallback)
```

Raw CSS values (hex, px, rem, %, rgba, `auto`, `none`, etc.) are detected by `isRawCSSValue()` and passed through unchanged. Named tokens become CSS variable references.

Use `tokenVar()` when raw CSS values for that prop are **syntactically distinguishable** from token keys — i.e. they contain units, `#`, `var()`, or known keywords. This covers `color`, `space`, `fontSize`, `radius`, `letterSpacing`, `shadow`, etc.

### `makeTokenResolver()` — for ambiguous props

Some props have token keys that are syntactically identical to valid raw CSS values (bare numbers, CSS keywords without units). `isRawCSSValue()` cannot distinguish them, so `tokenVar()` would silently generate a non-existent CSS variable.

For these props, use `makeTokenResolver()` to build a dedicated resolver that checks the exact set of valid token keys:

```ts
// In utils/src/index.ts:
const resolveLineHeight = makeTokenResolver(
  new Set(['none', 'tight', 'snug', 'normal', 'relaxed', 'loose']),
  'line-height',
);
// resolveLineHeight('normal')  → 'var(--we-line-height-normal)'
// resolveLineHeight('1.6')     → '1.6'   (raw passthrough)
// resolveLineHeight('2')       → '2'     (raw passthrough — works, unlike tokenVar)
// resolveLineHeight('24px')    → '24px'  (raw passthrough)
```

**Current props using `makeTokenResolver`:**

| Prop         | Token keys                                               | Why not tokenVar?                                                                 |
| ------------ | -------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `lineHeight` | `none`, `tight`, `snug`, `normal`, `relaxed`, `loose`    | Bare number ratios (`1.6`, `2`) are indistinguishable from integer token keys     |
| `fontWeight` | `'100'`–`'900'`, `regular`, `medium`, `semibold`, `bold` | CSS keywords (`normal`, `bolder`, `lighter`) are strings without units            |
| `fontFamily` | `base`, `mozilla`, `boldonse`, `mono`                    | A font stack is a bare string. `base` and `mono` resolve to the theme's own faces |

**Rule:** Any new token prop whose raw CSS escape hatch values are bare strings or numbers (no units, no `#`, no `var()`) should use `makeTokenResolver` instead of `tokenVar`.
