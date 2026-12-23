# Primitives — Design Conventions

Rules and patterns for building and maintaining `@we/primitives` components.

## Event Naming

Components use **standard DOM event names** where one fits, and put the new value in the event's `detail` property.

| Event Name | Use For                                   | `detail` Payload |
| ---------- | ----------------------------------------- | ---------------- |
| `change`   | Value committed (blur, selection, toggle) | New value        |
| `input`    | Value updating while typing               | Current value    |
| `focus`    | Element received focus                    | _(none)_         |
| `blur`     | Element lost focus                        | _(none)_         |
| `keydown`  | Key pressed                               | `{ key, code }`  |
| `close`    | Dismissible element closed/dismissed      | _(none)_         |
| `click`    | Element clicked                           | _(contextual)_   |

**Rules:**

1. **Use standard DOM event names** when the semantics match a native event (`change`, `input`, `focus`, `blur`, `click`, `close`, `keydown`, `toggle`).
2. **Internal coordination events** (parent ↔ child within the same component family) use kebab-case descriptive names (e.g. `tab-select` for tab → tabs). These are not part of the public API and never reach the schema system.
3. **A DOM-named value event sets `bubbles: true, composed: true`**, so it crosses shadow DOM boundaries.
4. **An element's own event does not bubble where nesting would confuse it.** A list inside a list, or a row inside a row, would otherwise hear the inner one's event as its own. These set `bubbles: false`: `we-sortable`'s `moved` and `reorder`, `we-drop-zone`'s `dropped`, `dropenter` and `dropleave`, and `we-tree-item`'s `openchange`.
5. **A custom event name is one lower-case word** (`openchange`, `rowdrag`). A template's `onOpenChange` listens for the prop's name in lower case, so a name with a hyphen or a capital can never be heard.
6. **Put the new value in `detail`**, not just on `event.target`. This ensures framework wrappers (Solid, React, Vue, etc.) can read values via `event.detail` without direct DOM access. The value is `detail` itself, except where an element sends more than one fact or names a chosen child: `we-tabs`' `change`, `we-menu-item`'s `select` and `we-tree`'s `select` and `selectedchange` send an object with a `value`.
7. **Prevent internal element events from leaking.** If a component contains a native `<input>` or `<select>`, either stop propagation on its native events or ensure they don't conflict with the component's own dispatched events.

### Framework Interop

Standard event names are critical for framework compatibility. All major frameworks map handler props to DOM event listeners:

| Handler prop | DOM event | Value access   |
| ------------ | --------- | -------------- |
| `onChange`   | `change`  | `event.detail` |
| `onInput`    | `input`   | `event.detail` |
| `onFocus`    | `focus`   | —              |
| `onBlur`     | `blur`    | —              |
| `onClick`    | `click`   | `event.detail` |
| `onClose`    | `close`   | —              |
| `onKeyDown`  | `keydown` | `event.detail` |

```ts
// Dispatch with standard name + detail payload
this.dispatchEvent(new CustomEvent('change', { detail: this.value, bubbles: true, composed: true }));
```

## Base Class Selection

| Base Class            | Layers                                  | Use When                                                                                  |
| --------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------- |
| `DesignSystemElement` | layout, visual, flex, typography, state | Component needs padding, gap, alignment, hover/focus/disabled states — **default choice** |
| `OverlayElement`      | (extends DSE)                           | Full-viewport backdrop with sized content (modals, drawers)                               |
| `LayoutElement`       | layout only                             | Truly structural: a divider, an icon, a popover, a handle                                 |
| `LayoutVisualElement` | layout, visual                          | A box of media with no text or children to arrange: an image, a video, an avatar          |

State and breakpoint props (`hoverProps`, `mdUpProps`, …) work on every element, whichever base it has. `LayoutTypographyElement` and `LayoutVisualTypographyElement` also exist, but nothing uses them: prefer `DesignSystemElement`, so padding, gap and alignment are available.

**Rule:** When in doubt, use `DesignSystemElement`. Unused layer keys are harmless (they only apply when set). Choosing a narrow base class to "save" keys leads to CSS escape hatches when requirements grow.

## Variant / Size Pattern

All visual variation should flow through the **JS merge chain**, not CSS attribute selectors.

```ts
const DEFAULT_PROPS: Partial<DesignSystemProps> = { bg: '...', r: '...', ... };

const VARIANT_DEFAULTS: Record<string, Partial<DesignSystemProps>> = {
  solid: { bg: 'accent', color: 'on-accent' },
};

const SIZE_DEFAULTS: Record<string, Partial<DesignSystemProps>> = {
  sm: { fontSize: '...', height: '...' },
};
```

The component overrides `getInstanceProps()` with a 4-layer merge:

```
explicit user props  >  variant defaults  >  size defaults  >  component defaults
```

Using `mergeProps()` from `@we/design-utils`, which handles shorthand precedence (`p` vs `px`/`py`, etc.).

### Density-cascade properties: keep out of SIZE_DEFAULTS

Properties that participate in the theme density cascade (`px`/`gap` for controls) do not belong in `SIZE_DEFAULTS` or `DEFAULT_PROPS`: a value there does nothing. `updateAllCustomVars` writes the instance var (e.g. `--we-button-padding`) only for a padding or gap somebody passed explicitly, so that a default never hides the theme's `--we-theme-control-padding-x`.

Instead, those properties live in **CSS host rules** that set the size-specific CSS custom variable:

```css
:host([size='sm']) {
  --we-button-size-padding-x: var(--we-space-300);
}
:host([size='md']) {
  --we-button-size-padding-x: var(--we-space-400);
}
```

The static DS stylesheet then emits the full fallback chain:

```css
padding: var(
  --we-button-padding /* explicit prop */,
  var(
    --we-button-sized-padding /* the theme, for this size: components.button.sizes.sm.padding */,
    var(
      --we-theme-button-padding /* the theme, for this component: components.button.padding */,
      0 var(--we-theme-control-padding-x /* group density */, var(--we-button-size-padding-x) /* size default */)
    )
  )
);
```

`--we-button-sized-padding` is an alias every DS stylesheet declares per size
(`:host([size='sm']) { --we-button-sized-padding: var(--we-theme-button-size-sm-padding) }`, from
`componentSizeAliases` in `@we/tokens`). It is invalid, and so falls through, wherever the theme says
nothing for that size. The generated chains for radius, gap and the themed keys read it the same way.

Components that use this pattern set `nativePadding: true` in `COMPONENT_CASCADE` (helpers.ts) to suppress the generic padding declaration, and add their own custom padding rule in `CSS_STYLES`. Gap follows the same pattern via `gapGroup` in `COMPONENT_CASCADE`.

### When to use CSS instead

The rule is about **selector**, not property name. `DesignSystemElement` adopts a
per-instance generated stylesheet _after_ the component's own `static styles` (see
`applyDSBehavior` in `design-system-element.ts`), and that generated sheet declares
**every** `DesignSystemProps` key covered by the component's layers as
`property: var(--we-{name}-<x>)` — with no fallback in most cases — but only on two
selectors: `:host` and `[part='base']`. Any equal-or-lower-specificity rule for the
same property on one of those two selectors, written earlier in the component's own
`static styles`, is silently overridden back to the CSS-initial value once an instance
renders (`overflow: auto` → `visible`, `position: relative` → `static`, `min-height: 0`
→ `auto`, etc.) — regardless of which property it is. This isn't limited to obviously
"DS-ish" properties like `bg`/`padding`; it includes `position`, `top`/`right`/`bottom`/`left`,
`z-index`, `flex`, `align-self`, `overflow`/`overflowX`/`overflowY`, `scrollbarWidth`,
`scrollbarGutter`, `zoom`, and the full visual/flex/typography layers (see `HOST_LAYOUT` /
`BASE_LAYOUT` / `BASE_VISUAL` / `BASE_FLEX` / `BASE_TYPOGRAPHY` in `helpers.ts` for
the exact lists).

So: **hardcoding a DS-covered property on `:host` or `[part='base']` in a component's
own CSS does not work** — set it via `DEFAULT_PROPS` instead (see below), which routes
through `updateAllCustomVars()` and writes an inline custom property on the host,
outranking any stylesheet. `select.ts` takes the other way that works for `[part='base']`'s
`position: relative`: it sets it as an inline style directly in `render()`
(`styleMap({ position: 'relative', ... })`) rather than in `static styles`. That
works for the same reason `DEFAULT_PROPS` does (inline style beats any stylesheet).

**`:host`'s own `overflow` is the one property that goes the _other_ way — it is
never DS-covered at all**, even though `overflow` on `[part='base']` is. `HOST_LAYOUT`
in `helpers.ts` (the list the generated stylesheet declares on `:host`) simply doesn't
include `overflow` — it's `[part='base']`-only. This is a real trap for any wrapper
component whose whole job is to clip or scroll its content (`we-scroll-area`, and check
anything similar): setting `overflow: auto` on `[part='base']` alone is not enough. If
`[part='base']` ends up taller than the host's own box — which happens easily, e.g. if
its `height: 100%` doesn't resolve to something smaller than its content — the excess
just visually spills out past the host, fully visible, with no scrollbar anywhere,
_because nothing ever told the host itself to clip or scroll it_. `[part='base']`'s
overflow only matters once `[part='base']` is actually bounded to something smaller
than its content; don't assume that follows automatically from a definite host height.
The fix (see `we-scroll-area`'s `scroll-area.ts`) is to set `overflow: auto` directly
on `:host` in the component's own `static styles` — safe to hardcode, since (unlike
almost every other layout property) `:host`'s overflow is never touched by the
generated stylesheet. When building or debugging a scrollable/clippable wrapper,
verify by giving the host a literal pixel height and confirming content actually clips
— don't assume a "definite height + `overflow:auto` on an inner div" combination works
without checking.

All of the above is about the **base** rules, which is the only place specificity still
decides. Breakpoints and states work differently — see the next section — and a component's
own rule is never undone by one.

The two selectors above are the _only_ ones the generated stylesheet touches. CSS
targeting any other shadow part (`[part='trigger']`, `[part='arrow']`,
`[part='backdrop']`, `[part='listbox']`, custom classes, pseudo-elements, etc.) is
completely unaffected and safe to hardcode freely — this is how most existing
`position: absolute` usage in this package (tooltip's arrow, modal's backdrop,
select's listbox) already works correctly.

Safe to hardcode in a component's own `static styles` (not DS-covered, or not on
`:host`/`[part='base']`):

- Positioning/layout on any part _other than_ `:host` or `[part='base']`
- Pseudo-elements (`::before`, `::after`)
- Animations / transitions
- Structural resets on inner elements (`[part='base'] { all: unset }` — targets
  properties `all` doesn't include in the generated sheet's explicit list, but verify
  case-by-case)
- Host display override (`--we-{name}-host-display`) — a uniquely-named custom
  property the generated sheet only ever _reads_ via `var()`, never sets itself
- **Size-specific CSS custom properties** for density-cascade vars (see above)

**Never** use `:host([variant='...'])` or `:host([size='...'])` CSS selectors to directly set DS-covered properties (bg, color, padding, fontSize, etc.) — those belong in the JS maps. **Exception:** setting CSS custom properties (e.g. `--we-button-size-padding-x`) via host selectors is fine — that feeds the cascade rather than bypassing it.

## Taking part in theming

A theme reaches a primitive through what the primitive reads, so a primitive that reads the wrong
thing is a primitive no theme can reach. The model is in `docs/architecture/theming.md`; these are
the rules a component has to keep.

**Register its cascade.** An entry in `COMPONENT_CASCADE` (`src/shared/helpers.ts`) — or
`registerComponentCascade` from a module — names the family it takes shape and density from
(`radiusGroup`, `paddingGroup`, `gapGroup`), its `typeRole`, and for a surface its `surfaceImage`.
With that, the theme's component tier (`components.<name>`, variant first) is wired in for it by
`applyComponentTheme`; nothing in the component reads a `--we-theme-*` variable by hand.

**Never a literal where a family or a role says it.** A radius, a padding, a gap or a colour written
as a number is one no theme can move. Defaults go in `DEFAULT_PROPS` as tokens and roles.

**Colour from the accent roles, so `tone` works.** `accent`, `on-accent`, `accent-soft`,
`accent-text`, `accent-border`, `accent-hover`, `accent-active`, and the focus ring. A `tone`
re-points exactly those, so a component that draws its "danger" look from the danger roles directly
cannot be toned, and one that draws from the accent can be every family. Neutral looks come from the
surface and text roles.

**`variant` is how it is drawn, never what colour.** `solid`, `soft`, `outline`, `ghost`, `bare` — and
`tone` for the family. A variant called `danger` is two props folded into one, and the validator
refuses the retired spellings.

**States from the shared contract.** Hover is `itemHover` for a row in a list and `surface-hover` /
`surface-active` for something on a surface; what is chosen is `selected` with `on-selected`; focus is
`FOCUS_RING` (or `FOCUS_RING_INSET` / `FOCUS_RING_WITHIN_BORDER`, from `@we/tokens`);
disabled is the shared host rule in `shared/styles.ts` and `DISABLED_OPACITY`. A component with its
own idea of hover is one a theme's `stateDuration` and state roles do not reach.

**Text drawn in CSS reads its type role.** Text the component styles in its stylesheet rather than
through DS props — a field's label, a group's overline — uses `typeRoleDeclarations(role, fallbacks)`,
so a theme's `typeStyles` reaches it.

**Anything that floats uses the floating-panel style.** `floatingPanel()` and its constants in
`shared/panel-style.ts`: the raised surface through the theme's opacity and blur, the surface radius,
the large shadow. A popover that picks its own is the one that does not turn to glass with the rest.

**Parts are API.** A `part` a theme may style is listed in `PUBLIC_PARTS` (`src/parts.ts`); one that
is structural only goes in `INTERNAL_PARTS`. `parts.test.ts` holds both lists to the source, so a part
cannot be added, renamed or removed without saying which it is — and renaming a public one breaks
somebody's theme.

## Cascade Layers

Every primitive's shadow root is arranged in cascade layers, lowest first:

| Layer                                                 | Holds                                                             |
| ----------------------------------------------------- | ----------------------------------------------------------------- |
| `we-base`                                             | The component's own `static styles`, and the generated base rules |
| `we-tier-sm` / `we-tier-md` / `we-tier-lg`            | `smUpProps` / `mdUpProps` / `lgUpProps`                           |
| `we-state-hover` / `-focus` / `-active` / `-disabled` | `hoverProps` / `focusProps` / `activeProps` / `disabledProps`     |
| `we-overlay`                                          | `OverlayElement`'s surface rules                                  |

Inside `we-base` nothing has changed: component rules and generated base rules resolve by
specificity and order, as described above. Every declaration in a tier or state layer is
`prop: var(--we-{name}-{variant}-{prop}, revert-layer)`, so a breakpoint or a state changes only
what it names and rolls back to the layer below for everything else. That is what lets a hover
leave a truncated label's `white-space` alone, keep a breakpoint's `display`, and combine with a
focus ring instead of erasing it. Two states that set the same property resolve in the order
above; a state beats a breakpoint.

The tier and state rules match only `:host([data-we-tiers])` / `:host([data-we-states])`, which
`updateAllCustomVars` writes when an element's merged props include a bag of that kind. An
element with none carries no variant rules, so `revert-layer` costs it nothing.

**The rule for authors: nothing may be adopted into a primitive's shadow root outside a layer.**
A rule outside every layer beats every layer, so it would override every breakpoint and state on
that component. `static styles` are moved into `we-base` for you as Lit finalizes them — write
them as normal, with no `@layer` of your own. Anything adopted another way (as `OverlayElement`
does) must be wrapped in a named layer after `DS_LAYER_ORDER`. `src/cascade.browser.test.ts`
checks every registered primitive for this.

## Static `getDefaultProps()`

Every component with non-trivial defaults should define:

```ts
static getDefaultProps() {
  return DEFAULT_PROPS;
}
```

This is read once at class registration to generate the static DS stylesheet (CSS custom property fallbacks).

## Property Declarations

- Use `@property({ reflect: true })` for `variant`, `size`, and any attribute that should appear in the DOM for CSS/testing.
- Do **not** redeclare DS props (`bg`, `color`, `fontSize`, etc.) as `@property` on the class — they're handled by the mixin via `filterProps()`.
- Exception: if a legacy prop (e.g. `weight`) was previously declared and has consumers, migrate consumers to the DS prop name (`fontWeight`) and remove the legacy declaration.

## Naming

- Unique variant/size type unions live in `types.ts` (e.g. `ButtonVariant`, `ModalSize`). Shared types (`ComponentSize`, `ToneName`) come from `@we/tokens`. Colour is never a variant: it is `tone`, a DS prop every element takes.
- Default props map: `DEFAULT_PROPS`
- Variant map: `VARIANT_DEFAULTS`
- Size map: `SIZE_DEFAULTS`
- CSS block: `styles` or `CSS_STYLES`

## Record-anchored decorations — `data-we-record`

Some marks belong at a **record** rather than at a coordinate: a live cursor, a highlight on something
an interpretation pass touched, a comment pin, "two people are reading this". They all need one answer
from the DOM — _which box is that record, and where is it right now_ — and `data-we-record` is it.

```html
<we-draggable recordid="post-1" data-we-record="post-1">…the card…</we-draggable>
```

**Why an id and not a position.** In a flow layout there is nothing else durable to measure against.
A kanban column is wherever the columns before it ended, so a pixel offset lands somewhere else on a
screen with a different width or a different panel docked; a DOM path lands somewhere else the moment
a template rearranges itself, and a template is data that changes under you. Two agents are
guaranteed to agree about a record id and about nothing else on screen.

**Who sets it.** `we-draggable` sets it from its own `recordId`, which covers the great majority of
cards for nothing — anything a person can pick up is something a mark can be anchored to, and both
are the same id. Any other surface that wants to be anchorable stamps it on the element standing for
the record.

**Reading it: the marker may have no box.** `we-draggable` is `display: contents` by design, so the
attribute frequently sits on an element whose `getBoundingClientRect()` is empty with the real box one
level down. **Fall back to the first child that has a box** — the same rule `we-sortable` follows for
`data-we-id`. Measuring the marker blindly gives a zero rect, and every fraction computed against it
collapses into a corner.

The constant is `RECORD_ATTR`, exported from `@we/design-utils` so the app shell can read it too. Do not hardcode the string.

## Token Types vs CSS Enums

When adding or referencing types in `DesignSystemProps`:

- **Design scale values** (curated numeric/named scales with a value map) belong in `@we/tokens` — e.g. `FontSizeToken`, `SpaceValue`, `ColorValue`, `FontWeightToken`.
- **CSS keyword enums** (standard CSS value sets with no design-specific scale) stay in `@we/design-types` — e.g. `Display`, `Cursor`, `FlexDirection`, `Position`.

**Rule of thumb:** If there's a value map that generates CSS custom properties, it's a token. If it's just a union of CSS keywords, it's a type.

## Migration Checklist

When aligning an existing primitive to this pattern:

1. Switch base class to `DesignSystemElement` (unless overlay).
2. Create `DEFAULT_PROPS`, `VARIANT_DEFAULTS`, `SIZE_DEFAULTS` maps with DS token values.
3. Add `static getDefaultProps()` returning `DEFAULT_PROPS`.
4. Override `getInstanceProps()` with the 4-layer merge chain.
5. Remove manual `:host([variant])` / `:host([size])` CSS selectors for DS-covered properties.
6. Remove manual `@property` declarations for DS props (`bg`, `color`, `weight`, etc.).
7. Remove manual `updated()` handlers that set CSS custom properties for DS-covered props.
8. Update consumers using removed legacy props (e.g. `weight` → `fontWeight`).
9. Keep CSS only for non-DS concerns (host display, child layout, animations).
