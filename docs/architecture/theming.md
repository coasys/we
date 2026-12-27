# Theming

How a theme becomes what is on screen, where it reaches and where it stops, how to extend the
system, and what it deliberately cannot do.

Two other documents cover the rest. [`THEME_AUTHORING.md`](../../packages/design-system/2-themes/THEME_AUTHORING.md)
is how to write a theme. The generated **theming reference** lists every setting with one line on
what it does. It is built from the registries by `themingReference()` in
`packages/design-system/2-themes/src/reference.ts`, and appears in
`packages/design-system/2-themes/AGENTS.md` and in the theme tools an agent edits with. This page holds no list the reference already holds, so the two cannot disagree.

## The model

A theme is an object of **settings**, not a stylesheet: polarity and a lightness range, a hue,
saturation and fill lightness per colour family, shape and density per family of component, how each
kind of text looks. A theme that sets nothing still produces a complete, legible interface, and one
that sets a single hue recolours all of it.

Three things follow from that, and the rest of this page is about keeping them true:

- **A theme applies to templates it has never seen.** It names roles ("raised surface", "muted
  text"), never components' internals, so a template written after the theme still wears it.
- **A theme is corrected where it lands.** Foregrounds, fills and states are measured against what is
  actually behind them when the theme is applied, and moved until they read.
- **A theme is data from strangers.** It is installed from a marketplace and applied to a community's
  space, so it can fetch nothing and cannot reach past where it was applied.

## Three tiers, broad to narrow

| Tier           | What it says                                                                                                                                                                 | Where it lives                                     |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| **System**     | colour families and their roles, the palette, type roles, shape and density per family (`control`, `surface`, `input`, `avatar`, `media`, `item`), elevation, surface images | top-level settings                                 |
| **Components** | one component, or one variant of it, apart from its family, with the same keys a family takes                                                                                | `components.<name>[.variants.<variant>]`           |
| **CSS**        | effects no setting should express: clip-paths, keyframes, scanlines                                                                                                          | the theme's `css`, against public `::part()` names |

A component reads its own value, then its family's, then its default. The chain, for a button's
radius in the `soft` variant:

```
radius prop on the element
  → --we-theme-button--soft-radius     (components.button.variants.soft.radius)
  → --we-button-sized-radius           (components.button.sizes.<the size it is drawn at>.radius)
  → --we-theme-button-radius           (components.button.radius)
  → --we-theme-control-radius          (controlRadius)
  → the button's own default
```

The component keys are the family keys — `radius`, `padding`, `gap`, `borderWidth`, `shadow`,
`type`, `fill`, `text`, `border` — and `height`, `minWidth` (a count badge's least width, its height
unless set), `iconSize` (the glyph a component draws beside its words, as a length or a size token)
and `paddingX` (the inset at its start and end alone, where it works its start out itself, as a tree
row does) and `icon` (the colour role its glyph is drawn in, which a state can change: a tree row's
glyph turns accent on the row you are on), so the vocabulary does not grow per component. A variant's `iconSize` is read ahead of its size's. The
type keys `fontFamily`, `fontSize`, `fontWeight`, `letterSpacing`, `lineHeight`, `textTransform`,
`fontStyle` and `textDecoration` set one component's words without swapping its whole role (a type role
takes `textDecoration` too: a done task's title struck through), and a heading level reads
`typeStyles.heading.levels.<sm…xl, display>` (its size, weight, tracking, leading and slant) ahead of
the heading role. `borderStyle`
and `borderSides` shape the border a component draws itself; `borderSides` is written as the widths
of the sides it leaves out (`--we-theme-input-border-top-width: 0px`), which `themeBorderSides` in
`helpers.ts` reads into every side, at rest and in each state. Each side it names is marked
`--we-theme-<name>-border-<side>-drawn: 1`, so a component that draws only some sides (a
blockquote's left rule, a table row's divider) draws a named side it never drew, in the look of the
side it does draw, at `calc(<drawn> * <width>)`. `type` names a type role; `fill`,
`text` and `border` name a colour role, or carry a design's own colour (`#1d1d1f`, `rgb(…)`,
`oklch(…)`, `color-mix(…)`, `transparent`), which passes through as written. A resting `fill` may
also be a gradient (one of the theme's `gradients` by name, `gradient-accent` or `gradient-<name>`, or
`linear-gradient(…)` written out), written to
`--we-theme-<name>[--<variant>]-fill-image` and drawn as the background image behind any the element
sets. `glass` frosts what shows through the component: a blur length or backdrop filter functions,
read as the component's `backdrop-filter` unless the element sets its own. A bare word is always
a role, even where CSS has a colour by that name.

The states `hover`, `active`, `focus`, `disabled`, `selected` and `checked` each take `fill`, `text`, `border`,
`borderWidth` and `shadow`, written as `--we-theme-<name>[--<variant>]-<state>-<key>`. `selected` is the
look a component puts on when it is chosen — a tab, the current menu item, a toggle that is on, the
tree row you are on. Those components report what selection gave them (`getSelectedProps`), and
`applyComponentTheme` reads the `selected` keys for exactly those values, so a theme's resting keys
never reach the selected look. `checked` is the same for a component ticked rather than chosen (a
table row checked for a bulk action): it reports `getChosenState()` as `checked`, and its look reads
the `checked` keys and the `checked`/`onChecked` roles, which are the selected pair unless set. A
component both chosen and checked is drawn chosen. A component-wide state `fill`, `text` or `shadow` is also read by the
static state rule behind the element's own state variable, so it adds a change where a component
makes none.

`components.<name>.parts.<part>` reaches a part that is not the component's base. `COMPONENT_PARTS`
in `componentTheme.ts` lists each part and its keys; each part's CSS reads `partChain`, the schema
refuses parts and keys the table doesn't list, and `componentParts.browser.test.ts` walks the whole
table. Parts are variables rather than `::part()` CSS because `::part()` only reaches components in the
document, not ones drawn inside another component. Every floating list reads `menu` and its options
`menu-item` (`panel-style.ts`). A variant may carry its own parts on a component whose element names
its variant (`VARIANT_PART_COMPONENTS`: switch, checkbox and radio): the element points
`--we-<name>-variant__<part>-<key>` at `--we-theme-<name>--<variant>__<part>-<key>`, and `partChain`
reads it ahead of the part's own. One component in the table is drawn by the schema kit rather than a
primitive: the rail (`railTile` in `layout/rail.ts`), whose `pip` is the bar beside the place on screen
and whose `place` is a place off screen, stepping back by its `opacity` and `saturation`. Its own tests
hold its parts to their variables, and the browser walk passes over it.

Every key can be set for one size,
`components.<name>.sizes.<xs…xl>`: each DS stylesheet aliases `--we-<name>-sized-<key>` to the
theme's value for the size the element is drawn at, and every chain reads it behind a variant and
ahead of the component's own. A card's variant may carry its own sizes
(`components.card.variants.<v>.sizes`, written `--we-theme-card--<v>-size-<sz>-<key>`), read ahead of
the variant; only a layout component names a variant's size in its chain (`VARIANT_SIZE_COMPONENTS`).
`componentChain` and `componentThemeVar` in
`1-tokens/src/componentTheme.ts` build these; `applyComponentTheme` in
`3-primitives/src/shared/helpers.ts` wires them into a primitive.

Reach for the broadest tier that says it. A component override where a family setting would do
leaves the rest of the family behind; CSS where a setting would do opts out of the corrections below
and breaks when the component's internals change.

## Three registries

Everything about the vocabulary is generated from three lists. A change to the vocabulary is a change
to one of them, and the tests named below fail until everything generated from it agrees.

| Registry            | Where                                                                                                           | What it generates                                                                                                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Colour families** | `COLOR_FAMILIES`, `SEMANTIC_FAMILIES`, `PALETTE_HUES` in `1-tokens/src/families.ts`                             | the ramps, seven roles per family (`familyRoles.ts`), `tone`'s re-pointing (`toneVariables`), the contrast derivation lists, the editor's colour blocks, the graph's categorical scale |
| **Theme settings**  | `THEME_SETTINGS` and `SPECIAL_SETTINGS` in `2-themes/src/themeSettings.ts`                                      | the variables a theme writes, what the editor reads back, the scoping test, the reference                                                                                              |
| **Components**      | `COMPONENT_CASCADE` in `3-primitives/src/shared/helpers.ts`, open to modules through `registerComponentCascade` | which family each component reads, its type role, its surface image, its component-override chain                                                                                      |

## Colour

The semantic families are `accent`, `success`, `warning` and `danger`, with `neutral` for greys.
The palette is ten hues for categories a community names: `red`, `orange`, `yellow`, `lime`,
`green`, `teal`, `cyan`, `blue`, `purple`, `pink`. **Status uses the semantic families; categories
use the palette.** A task state coloured `danger` says something is wrong; one coloured `red` is
just red.

Every family has the same seven roles: `<family>`, `on-<family>`, `<family>-soft`,
`<family>-text`, `<family>-border`, `<family>-hover`, `<family>-active`. Neutral's are built from
the roles that already mean those things for greys.

**A fill is off the ramp; its text, tint and border are on it.** The surface roles (`page`,
`surface`, `surface-raised`, …) are relationships to the page, so they invert with polarity. A fill
is a thing in its own right — a red is red in a light theme and a dark one — so it states its own
lightness and takes only its hue and chroma budget from the theme. `familyRoles.ts` has the long form.

**`tone`** on any element re-points the accent's roles inside it at one family
(`toneVariables`). Components draw their colour from the accent roles alone, so a toned element and
everything in it — buttons, focus rings, selected rows, `shadow: 'glow'` — follow without being told.
`variant` is never colour: it says how a component is drawn.

`tone: 'accent'` restores the theme's own accent, pins and corrections included, even inside another
tone. Every theme root declares `--we-held-accent-*: var(--we-role-accent-*)`
(`HELD_ACCENT_VARS`); a custom property is computed where it is declared, so those hold that root's
accent, and no tone ever re-points them. Writing the vocabulary's default definitions instead, as it
once did, lost any accent a theme had pinned.

A theme's own colours stated as roles follow a tone as well: `button: { fill: 'accent' }` is written
on the theme root as `--we-theme-button-fill: var(--we-role-accent)`, which resolves there, so a tone
further down could not reach it. Every themed root carries `data-we-themed-root`, and one rule per
root (`roleScope.ts` in `2-themes`) re-declares its role-valued `--we-theme-*` and `--we-type-*`
variables on each element that re-points roles (`ROLE_SCOPE_ATTR`, set by a `tone` and by
`bg: 'surface-inverse'`), scoped with `@scope (root) to ([data-we-themed-root])` so it stops at a
theme inside. There they resolve against the roles as re-pointed: a toned card's themed buttons take
its tone, and a dark band's themed fields its inverse field roles.

## How a theme becomes CSS

`applyThemeVars(root, theme)` in `2-themes/src/themeStyles.ts` is the single chokepoint, called for
the document, a space's content and any node carrying a `theme`:

1. **Display preferences** are laid over the theme (`withDisplay`, `display.ts`): which side, more
   contrast, text size, density, motion.
2. **Settings become variables.** `writeThemeSettings` writes each direct setting; the special ones
   (polarity, the palette, type roles, components, surface images, shadows, motion) are expanded in
   `themeParametersToStyle`.
3. **The token CSS works out the ramps and roles** from those inputs — fourteen OKLCH steps per
   family between the theme's floor and ceiling, and every role as an expression over them. A step
   up the surface stack (`chrome`, `page`, `surface`, `surfaceRaised`) bounds its chroma by the
   lightness it lands on, and the bound is 0 at white (`stepUp` in
   [`role.ts`](../../packages/design-system/1-tokens/src/role.ts)). The bound does not depend on the
   hue, so it also lowers some colours that were inside sRGB.
4. **The derivation measures and corrects.** `deriveRoleVars` reads the roles as they resolved on
   this root and, for every role the theme left unset: picks the label on each fill
   (`FILL_LABELS`), moves a fill no label can sit on (`DERIVED_FILLS`), moves muted and coloured
   text until it clears its ground (`LEGIBLE_FOREGROUNDS`), and sets hover and pressed steps away from
   the label. Contrast is measured by WCAG 2 and APCA, and the stricter governs.
5. **Everything is written inline on the root**, including every role's default, so an unpinned role
   resolves against the theme it belongs to rather than an ancestor's.

A role the theme pins is the theme's to keep legible; the derivation does not overrule it. Pins
merge key by key with the base preset's, so leaving a role out keeps the preset's pin; stating it as
`''` takes it back, for the theme and its preset alike (`withoutUnpinned`). The theme editor does
this for a family's fill and label when a colour is picked for it, so the fill is the one picked and
the label is chosen against it.

**What it costs, and the held slider.** Measuring is the expensive part: the chroma ceilings read
the hues the theme resolved to, and the derivation reads the roles, and each read after a write to
the root is a whole-document style recalculation. Both read everything they need in one pass, so an
apply costs two recalculations however many families and roles there are. While a slider is held —
`setThemeLive(true)`, which the theme editor drives from its drag — an apply writes the theme and
skips measuring, keeping what the root was last measured to (a colour family's own roles excepted,
since the slider may be moving them); letting go measures once, in full. `perfThemeDrag` in the
browser harness reports both against a large page.

## Where a theme reaches

| Scope        | Set by                                                        | Reaches                                               | Does not reach                                                                                              |
| ------------ | ------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Document** | the person's own choice                                       | the whole window                                      | —                                                                                                           |
| **Space**    | the space's default theme, or the person's pin for that space | the space's content, inside `[data-we-theme-scope]`   | the sidebar, the module rail, the app's own screens — unless the person lets a space theme the whole window |
| **Node**     | `theme` on a schema node                                      | that node's subtree, on a `display: contents` wrapper | anything outside it                                                                                         |
| **Tone**     | `tone` on an element                                          | the accent roles inside it                            | anything else                                                                                               |

Each scope re-declares the variables the token CSS derives on `:root`
(`THEME_DERIVED_VARIABLES`), so a scoped theme is complete in itself rather than inheriting half its
ramp from the document. `scoping.test.ts` checks that every setting changes something inside a
scoped wrapper.

A space's theme CSS is confined with `@scope` to the space's content. A node theme carries no CSS.

## Room for what paints outside a box

A glow, a halo or a ring is drawn outside its element, and a scroller clips whatever falls outside
its padding box. So a glowing card at the edge of a list would lose its glow. The system makes room
for it in three places, and no template has to remember to:

- **Edges stay inside.** A field's focus ring is drawn inside its border (`FOCUS_RING_WITHIN_BORDER`
  in the tokens), so a focused field needs no room around it.
- **The theme measures its reach.** `paintRoom(theme)` in `@we/themes` reads every component shadow
  and the glow intensity. It counts how far the centred, outward layers reach (blur plus spread),
  skipping inset and offset drop shadows, and writes the answer as `--we-paint-room`. A theme with
  no glow has 0, so nothing moves.
- **Content scrollers keep it.** A primitive that declares `static keepsPaintRoom = true`
  (`we-scroll-area`) pads each side to at least `--we-paint-room` while it scrolls. Layout boxes that
  only happen to scroll, such as a rail, a tree or a sidebar, do not. The modal uses the same measure
  for its ring room, and its flush content clips with that margin (`overflow-clip-margin`).

A template whose scroller sits in an empty gutter can hand the room back, so its content lines up
with the column beside it: `PAINT_ROOM_OUTSET` from the templates kit is the negative margin, and
`PAINT_ROOM` the room itself. `panelScroll` hands it back on its start side.

## Modes — the person wins

Six axes, each independent of the others:

| Axis                       | Values                 | Follows the system       |
| -------------------------- | ---------------------- | ------------------------ |
| `colorScheme`              | light, dark, system    | `prefers-color-scheme`   |
| `contrast`                 | standard, more, system | `prefers-contrast`       |
| `recommendedAccessibility` | on, off (default)      | on under more contrast   |
| `textSize`                 | a multiplier           | —                        |
| `density`                  | compact, normal, roomy | —                        |
| `motion`                   | full, reduced, system  | `prefers-reduced-motion` |

A theme may say how it looks in a mode — its `light` and `dark` sides, its `contrast.more` block — but
**which mode is worn is the person's**, and it applies over every theme, a space's included. Somebody
who needs more contrast or larger text needs it in the space they are visiting as much as at home.

**Contrast floors are recommended, not imposed on a theme's look.** A theme may pin a role below the
floors the contrast suite holds every theme to (a design's quiet text, a label that is the theme's
character). Nothing is declared: `rolesBelowFloors` measures which pinned roles fall short (the
foreground, where both sides of a pair are pinned). The suite keeps a table of which built-in themes
go below, so a change that moves one shows up, and requires every theme with those pins taken away
to clear every pair. That stripped theme is what somebody who turns on `recommendedAccessibility` sees,
and the theme picker marks a theme the measure finds below.

**So are underlines.** A link is coloured and bare at rest and underlined under the pointer and on
focus, the cue that is not colour. In running text colour alone needs 3:1 against the words (WCAG
1.4.1, G183): `proseLinksTooFaint` measures it, the picker marks a theme that falls short and does not
underline links there (`proseLinkUnderline`), and `recommendedAccessibility` turns that on. Running
text is a `we-text` and markdown: `we-text` defines `--we-prose-link-decoration` for what it holds,
so a link in a toolbar or a row is never underlined by it.

The theme editor previews a theme in a mode — the side being edited, more contrast — through
`previewDisplay`, which lays a display over the person's preferences without changing them, and is
taken off when the panel closes.

That is enforced at the chokepoint rather than asked of callers: `applyThemeVars` lays the current
preferences over every theme it applies, and `setDisplayPreferences` re-applies every root on screen.
The preferences are stored per agent in `AgentSettings.displayPreferences`.

## Trust

A theme arrives from strangers, so:

- **Nothing fetches.** `sanitiseCss` drops `@import` and every `url()` that is not a `data:` URL, after
  re-serialising through the browser's own parser. A fetch would tell a third party who opened the
  space, from where and when. A theme carries its typefaces in `fontFaces`, as `data:` URLs registered
  through the FontFace API, never written as `@font-face`.
- **Nothing escapes.** A space's CSS is confined with `@scope`; its `@keyframes` are namespaced.
- **Surface images are gradients only**, for the same reason a font is carried.
- **Settings are typed.** A theme on a schema node is validated against the vocabulary
  (`zodSchemas.ts` in `schema-shared`), and every stored theme is read through `parseOverrides`
  (`migrate.ts`), so one written in an older vocabulary still loads.

## Writing a preset

A preset is settings first and pins second. `slate` (`2-themes/src/presets.ts`) is the worked
example: start from it.

1. **State the settings.** The hues, `saturation` and `neutralSaturation`, the fill lightnesses
   (`accentLightness`, …), `polarity` and the lightness range, even where they equal the defaults.
   They are what the editor's controls show and move, and the pins below are stated against them.
2. **Let the derivation draw what it can.** Ramp steps, fills, labels, hover and pressed states,
   and tints are all derived, and the derivation keeps them legible. A role left unpinned is one
   the contrast passes still correct.
3. **Pin only what the settings cannot reach**: a surface stack a design drew a few points off the
   ramp, an accent at a lightness and chroma of its own. Write each pin as arithmetic on the
   settings, so it is exact at the settings it was drawn at and moves with every control from
   there. `neutralAt` and `accentAt` in `presets.ts` write them: lightness at the same place between
   the floor and the ceiling, chroma scaled by the saturation, the hue by name.
4. **Never write a hue, chroma or lightness as a bare number in a pin.** `oklch(0.67 0.155 255)`
   is exact and dead: no control reaches it. `controls.test.ts` moves each control on every
   built-in theme and side and fails when a role does not follow.
5. **Tints by setting, not by pin.** `tints: 'wash'` draws every family's tint, border and text as
   a see-through wash of its fill (`tints.ts`). Pinning four families' tints by hand left the other
   ten drawn the other way.
6. **A side restates only what differs.** `light` and `dark` merge with the base one level down
   (`sides.ts`): a side restyling `badge` keeps the base's `tree`. To take a base group entry back
   on one side, state it empty (`switch: {}`).
7. **A pin below a contrast floor is a decision, and says so** in a comment, as `slate`'s muted
   text does. The theme list marks it, and recommended contrast replaces it.

Chroma is scaled from the saturation setting rather than from the measured chroma ceiling: the
ceiling is measured per display gamut, so a colour stated against it would differ between an sRGB
screen and a P3 one.

## Extending the system

**Add a palette hue.** One entry in `PALETTE_HUES` and one in `COLOR_FAMILIES`
(`1-tokens/src/families.ts`). Its ramp, roles, `tone` value, editor block and contrast pairs follow.
The graph's `CATEGORICAL_SCALE` (`graph-system/core/src/style.ts`) is written out, and its test will
say it is missing the hue. Run `--filter @we/tokens test` and `--filter @we/themes test`.

**Add a semantic family.** As above, in `SEMANTIC_FAMILIES`, plus its `<family>Hue`,
`<family>Saturation` and `<family>Lightness` settings in `overrides.ts` and `themeSettings.ts`. Think
twice: a status is a meaning every theme must then design for.

**Add a theme setting.** One field in `ThemeOverrides` (`overrides.ts`) and one entry in
`THEME_SETTINGS` with its variable and a `doc` line — the type requires both — or a name in
`SPECIAL_SETTINGS` plus its expansion in `themeStyles.ts` if it is not one value into one variable.
The zod schema in `schema-shared` (`zodSchemas.ts`) admits it. `scoping.test.ts` then checks that it
reaches a scoped wrapper, and `reference.test.ts` that the reference lists it.

**Add a component to the component tier.** Register its cascade — `COMPONENT_CASCADE` for a
primitive, `registerComponentCascade` from a module — naming its family, its type role and, for a
surface, its surface image. Read colour from the accent roles so `tone` works; read geometry through
`applyComponentTheme`. `componentTier.test.ts` and `themeReach.test.ts` cover the chain.

**Add a display mode.** A field in `DisplayPreferences`, its entry in `DISPLAY_AXES`, its effect in
`withDisplay` (`display.ts`), and a control in the shell's display settings. Prefer an axis the
operating system has a signal for.

## Templates carry layout; the theme carries the look

The aim is that any design converts to a template that matches it to the pixel, and that the same
template then looks right under every other theme. Both follow from one split: every size, space,
corner and type value is the theme's, and the template says only what goes where. For any visual
value a template takes the first of these that fits:

1. **A component** that draws the thing, sized by its `size` prop (`we-icon-tile`, a read-only
   `we-input`, `we-badge`). A theme sizes each component per size: `components.<name>.sizes`.
2. **A name** for what the value is for: `gap: 'lines' | 'tight' | 'related' | 'peers' | 'group' |
'region'`, `p: 'surface' | 'item' | 'bar'`, `px: 'gutter'`, `r: 'control' | 'item'`, a `we-text`
   variant (`title`, `caption`, `label`, `code`). `item` and `bar` are insets with their own across and
   down values (`itemPaddingX`, `itemPaddingY`), so `p` sets both and `px`/`py` take the matching half.
   `item` is also a corner, `itemRadius` (step 300 unless set): a row in a list or a nav takes it
   rather than `control`, so a theme with pill buttons leaves the rows alone.
3. **A scale step**, `gap: '250'`. The theme gives each step its value (`scales`), and the half steps
   (50, 150, 250, 350, 450) leave room for the values between. An icon's or avatar's `size` names a
   step of the size scale (100 is 4px: `450` is 18px) where its names (`xs`…`xxl`, each standing for
   a step) are too coarse, and `we-icon size: 'text'` is sized to the words around it (1.2em; a theme's
   `iconTextScale` says otherwise).
4. **A literal**, for layout only: a pane's width, a percentage, `fr`, an aspect ratio.

`pnpm audit:literals` reports lengths on padding, margin, gap, corners and type, fixed sizes on sized
components, weights off the weight scale, faces other than the theme's (`base`, `heading`, `mono`),
opacities, borders wider than a hairline, written-out shadows and durations, and the same in `styles`. It is a ratchet: each file's count is in `literal-baseline.json`, and may only fall.

`pnpm audit:families` reports the next rung down: a step where a name fits. `gap: '300'` is what
`peers` resolves to with no theme, so writing `peers` changes nothing today and lets a theme make a
list roomier without moving every other 300. The finding lists each family with that value; which
one is the job, and only the author knows it. A step that must stay a step (an optical nudge, a
shape's geometry, a place that must not grow with the theme) carries its reason just before the prop,
`/* pinned: centres the glyph on the avatar */ gap: '100'`, and is counted apart. Also a ratchet,
in `family-baseline.json`.

### Adding a family

A family is worth having only if templates use it, and the families before this rule were used about
three times in four thousand steps. So a new one:

1. **Has evidence from two or more designs** that the same relationship recurs and wants one value.
   One design's habit is a step.
2. **Is named for its job**, what it separates or insets (`peers`, `item`, `gutter`), never for a size
   (`medium`) or a place (`sidebar`).
3. **Defaults to the step templates already use** for that job, so moving them onto it moves no
   pixel, and is a theme setting (`themeSettings.ts`) with its type in `overrides.ts`.
4. **Lands with its audit**: `audit:families` reads the family table, so a new family's default is
   reported wherever templates write it as a step, and its baseline goes up in the same change.

Matching a particular design is then theme work, not template work: its spacing and type values
become the theme's `scales`, its control sizes `components.<name>.sizes`, its text styles type roles.
The steps are in [`THEME_AUTHORING.md`](../../packages/design-system/2-themes/THEME_AUTHORING.md),
"Matching a design", and the route from HTML, a token file or a screenshot is in
[Converting a Design](../guides/converting-a-design.md).

## What is not possible, and why

Each of these is a decision, not a gap. Do not build a workaround for one.

- **Rich text inside a heading.** A heading is one string in one type role. Two weights in one line is
  content, and belongs in the template as two text nodes.
- **`url()` in a theme**, for fonts or pictures. See Trust. Carry the bytes instead.
- **A space's theme on the app's chrome**, unless the person lets it. The chrome is the person's; a
  space choosing for it would let a community restyle somebody's way out of that community.
- **A theme over a person's display needs.** See Modes.
- **A new component key from a theme.** The keys a component reads are the registries. A key a
  theme needs that they lack is a code change, which is how it reaches every other theme too. What a
  theme can add is names: its own colours (`roles`), type roles (`typeStyles`) and variants
  (`components.<name>.variants`). These are words a design has and WE does not. A template writes
  them like the built-in names, and they draw nothing under a theme that does not declare them.
- **Redistributing the ramp.** The fourteen steps sit at fixed lightnesses; a theme moves the ends,
  the hue and the saturation, not the spacing between steps. This one is a real limit rather than a
  principle, and could be lifted.

## Vocabulary

| Concept                                | Name                                                                                                                                                                                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The main interactive colour            | `accent` — the family, its roles, its scale `accent-500`, `accentHue`                                                                                                                                                                                   |
| A colour family on an element          | `tone`                                                                                                                                                                                                                                                  |
| How a component is drawn               | `variant`: `solid`, `soft`, `outline`, `ghost`, `bare`; an alert's `edge`                                                                                                                                                                               |
| A family's roles                       | `<family>`, `on-<family>`, `<family>-soft`, `<family>-text`, `<family>-border`, `<family>-hover`, `<family>-active`                                                                                                                                     |
| Words and fields on an inverse surface | `onInverse`, `onInverseMuted`; `fieldInverse` (`Hover`, `Border`, `BorderHover`), which a box with `bg: 'surface-inverse'` re-points `field` to inside itself (`surfaceRoleVariables` in `@we/tokens`)                                                  |
| Kinds of text                          | type roles: `heading`, `body`, `label`, `control`, `badge`, `overline`, `eyebrow`, `caption`, `footnote`, `title`, `code`; a role's `size` may be one per component size; `eyebrow` and `footnote` read the overline's and the caption's keys until set |
| What each step of a scale is           | `scales.<scale>.<step>`: `space`, `fontSize`, `radius`, `size`, `componentHeight`, `avatarSize`                                                                                                                                                         |
| One size of one component              | `components.<name>.sizes.<xs…xl>`, the same keys                                                                                                                                                                                                        |
| A kind of card a design draws          | `components.card.variants.<name>`, drawn by a `Card` with `variant: '<name>'`; `sizes` by its `size`                                                                                                                                                    |
| A design's own colour                  | a name in `roles` that is no built-in role (`gutter`, `textStrong`), written `--we-role-<name>`; a template writes it, dashed, wherever it writes a role                                                                                                |
| A design's own kind of text            | a name in `typeStyles` that is no built-in role (`kicker`), drawn by `we-text variant: '<name>'` and a component's `type`                                                                                                                               |
| A design's own kind of component       | `components.<name>.variants.<variant>` on any component that takes a variant, drawn from its default look                                                                                                                                               |
| A field whose value is wrong           | `invalid` or `aria-invalid="true"` on input, textarea, number input, select; the theme's `components.<field>.invalid`                                                                                                                                   |
| One component's values                 | `components.<name>`, keys as listed above                                                                                                                                                                                                               |
| A gradient on a kind of surface        | `surfaceImages`                                                                                                                                                                                                                                         |
| Elevation                              | `shadow` (`xs`…`xxl`; `left`, `right`, `top`, `bottom` cast off one side; `glow`); `shadowIntensity`, `glowIntensity`                                                                                                                                   |
| Lines between things                   | `components.divider` (`border`, `borderWidth`, `borderStyle`, variants `dashed`/`dotted`/`double`), drawn by `we-divider` and a box's `dividers`                                                                                                        |
| A person's needs                       | display preferences: `colorScheme`, `contrast`, `textSize`, `density`, `motion`                                                                                                                                                                         |

The decision behind the tiers, registries, modes and names is recorded in
[`decisions/2026-10-23-theme-tiers-registries-and-modes.md`](decisions/2026-10-23-theme-tiers-registries-and-modes.md).
