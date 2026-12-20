/**
 * Design System Props fragment — documents the prop groups inherited by all primitives.
 *
 * Hand-maintained: update when DesignSystemProps layers change.
 * Source: packages/design-system/utils/src/index.ts
 */
import { quotedSteps, SCALE_STEPS } from '@we/design-utils';

export const designSystemProps = `
## Design System Props

Most @we/primitives inherit **all** layers below. Props use design token values — not raw CSS.

### Token Value Reference

| Token Type | Valid Values |
|---|---|
| SpaceValue | ${quotedSteps(SCALE_STEPS.space)}. The theme says what each step is. (A CSS length is accepted, but only layout belongs in one.) |
| ColorValue | A **role** — see the table below — or a scale position "{hue}-{shade}" where hue = neutral, accent, success, warning, danger or a palette hue (red, orange, yellow, lime, green, teal, cyan, blue, purple, pink) and shade = 0, 25, 50, 75, 100, 200–900, 1000. Also "white", "black". (or CSS color). **Prefer a role.** |
| RadiusValue | ${quotedSteps(SCALE_STEPS.radius)}. Also five *theme-family* names that follow the theme instead of naming a size — see "Theme families" below. Prefer them on an \`EditableImage\`, a \`Card\`, or a raw element standing in for one: a pinned "full" or "pill" cannot follow a theme's shape settings. Note "full" is 50%, so it is an ellipse on any box that is not square; reach for "pill" on wide boxes. |
| ShadowValue | ${quotedSteps(SCALE_STEPS.shadow)} |
| FontSizeValue | ${quotedSteps(SCALE_STEPS.fontSize)}. The theme says what each step is. |
| FontFamilyValue | "base" (or CSS font-family) |
| LineHeightValue | "none", "tight", "snug", "normal", "relaxed", "loose" (or CSS value) |
| LetterSpacingValue | "tighter", "tight", "normal", "wide", "wider", "widest" (or CSS value) |
| FontWeightValue | Named tokens: "regular" (400), "medium" (500), "semibold" (600), "bold" (700). Numeric: "100"–"900". CSS pass-through: "light", "normal", "bolder". |

### Theme families — for \`r\`, \`p\` and \`gap\`, the counterpart of a colour role

A colour role says what a colour is *for*. A **family** says what kind of thing a box *is*, so the
theme can decide its shape and density: buttons are rounded like this, sheets like that. Naming one
is how a box follows a theme's \`surfaceRadius\` or \`surfacePadding\` instead of pinning a number.

| Name | \`r\` | \`p\` | \`gap\` | For |
|---|---|---|---|---|
| \`control\` | ✓ | | ✓ | Buttons, badges, tags — anything pressed. |
| \`surface\` | ✓ | ✓ | ✓ | Cards, modals, sheets — **and anything inset inside one**. |
| \`input\` | ✓ | | | Fields, selects, pickers. |
| \`avatar\` | ✓ | | | Anything square that reads as a profile picture. |
| \`media\` | ✓ | | | A **full-bleed** banner, video or embed spanning an edge. |
| \`lines\` | | | ✓ | Between the lines of one block of text: a name and its handle. |
| \`tight\` | | | ✓ | Between the parts of one thing: an icon and its words, a label and its value. |
| \`related\` | | | ✓ | Between things read together: a row's avatar, name and time; a set of chips. |
| \`peers\` | | | ✓ | Between the members of a set: a list's rows, a form's fields, a toolbar's buttons. |
| \`group\` | | | ✓ | Between groups of things: a card's sections, cards in a grid. |
| \`region\` | | | ✓ | Between a page's or panel's major blocks. |
| \`item\` | ✓ | ✓ | | A list row or nav entry: its inset (across and down differ) and its corners. |
| \`bar\` | | ✓ | | Inside a header, footer or toolbar (across and down differ). |
| \`gutter\` | | ✓ | | A page's sides, across only: \`px: 'gutter'\`. |

The first five name **what kind of box** this is (a card's gap is \`surface\`). The gap names say
**how closely the things belong**, in a \`Row\` or a \`Column\` alike, for any layout box that is not
itself a card; the insets say **what is inset**. Each is a theme setting (\`linesGap\`, \`tightGap\`,
\`relatedGap\`, \`peersGap\`, \`groupGap\`, \`regionGap\`, \`itemPaddingX\`/\`Y\`, \`barPaddingX\`/\`Y\`,
\`gutter\`, and for corners \`itemRadius\`). A row in a list or a nav that holds words, not a button, is
\`r: 'item'\`: \`r: 'control'\` turns it into a pill under a theme with pill buttons.

\`surface\` and \`media\` read the same theme variable and differ only in what they fall back to when a
theme sets nothing: \`surface\` is rounded like a card, \`media\` is **square**. Pick by whether the box
is inset in something rounded or spans the edge — a cover image inside a modal is \`surface\`, the
same image as a page-width header is \`media\`.

\`\`\`json
{ "type": "Column", "props": { "bg": "surface", "r": "surface", "p": "surface", "gap": "surface" } }
\`\`\`

**The blanks are constraints, not gaps.** A family only takes \`p\` when its theme value is a single
length: \`control\`'s padding is horizontal-only (the vertical comes from the control's height, per
size) and \`input\`'s is a full shorthand, and padding is assembled as four values in one declaration,
so either would produce an invalid rule.

**Only these props.** A family is meaningless on a margin or an offset — it says how much room a box
puts *inside* itself, which answers nothing about the space between it and its neighbour. \`m:
"surface"\` resolves to nothing and warns.

**A pull is a negative step.** A margin or an offset takes a step with a minus sign: \`mt: "-200"\`
lifts an element by the theme's step 200, so an overlap (an avatar over a cover) follows the theme
instead of pinning \`-8px\`. A padding or a gap cannot be negative, and the validator says so.

### Semantic Colour Roles — reach for these before a scale position

A scale position says *which grey*. A role says *what the colour is for*, and that is what a theme
can redesign. Some relationships invert between light and dark — a raised surface gets **lighter**
in dark rather than casting a shadow — and a scale position cannot express that, because the whole
scale flips together. Templates written with roles restyle correctly under any theme; templates
written with \`neutral-100\` are frozen into one theme's idea of what that grey meant.

Two naming conventions run through the table. A bare noun is a **fill or a foreground in its own
right** (\`surface\`, \`accent\`, \`text\`). \`on<Fill>\` is a foreground that sits **on** a
specific fill and exists to contrast with it (\`on-accent\`, \`on-inverse\`) — so \`accent-text\`
is the accent *used as* text, and \`on-accent\` is the text *placed on* the accent. They are
different colours and the prefix is what tells you which you want.

**Use a role for every \`bg\`, \`color\` and border colour.** Reach for a scale position only when the
colour is a *palette* rather than a meaning — a graph's node colours by category, a chart series,
a user-chosen swatch.

| Role | Use for |
|---|---|
| \`chrome\` | The app's ground, and the bottom of the stack: the sidebar, the module rail, a docked panel's frame, and the app's own screens (profile, settings, about, the marketplace). Reach for it when what you are painting belongs to the app rather than to a community — and for a space template meant to blend into the app instead of sitting above it. |
| \`page\` | The plane a **space's own content** sits on, a step above the chrome framing it, and what the surfaces below are measured from. Set it on a space template's root node. |
| \`surface\` | A card, panel or sheet sitting on the page. |
| \`surface-raised\` | Something floating above the page — a popover, a floating bar, a docked rail with a shadow. |
| \`surface-sunken\` | A well recessed into a surface — an inset box, a code block, an input trough. |
| \`surface-hover\` / \`surface-active\` | Row and item feedback — something sitting **on** a surface. Use inside \`hoverProps\` / \`activeProps\`. |
| \`surface-sunken-hover\` | A **well** lifted — an input, a textarea, a picker trigger. Hovering one with \`surface-hover\` lands it at about surface level and it stops looking recessed, so use this wherever the resting fill is \`surface-sunken\`. One state, not a hover/pressed pair: a field is clicked *into* rather than pushed, so hover, press and focus all resolve here and the ring is what says "focused". |
| \`control-surface\` | The filled neutral of a *control* — a slider or switch track, a progress trough, a scrollbar thumb, a secondary button, a count chip. Not a surface and not a state. |
| \`text\` | Primary body and heading text. |
| \`text-muted\` | Secondary text — captions, labels, metadata. |
| \`text-faint\` | Tertiary text — placeholders, disabled labels, decorative icons. |
| \`surface-inverse\` | A surface deliberately opposite to the page — a tooltip. Holds a fixed lightness, so it does *not* flip with the theme. |
| \`on-inverse\` | Text or an icon **on top of** \`surface-inverse\` — a tooltip's own text. **Not** for text on the accent, which is \`on-accent\`. |
| \`on-inverse-muted\` | Secondary text on \`surface-inverse\` — a note under a dark band's heading, a tooltip's shortcut hint. The \`text-muted\` of the inverse surface; \`text-muted\` itself is measured against the page and fails there. |
| \`field-inverse\` (\`-hover\`, \`-border\`, \`-border-hover\`) | A field on \`surface-inverse\`. Never written in a template: inside a box with \`bg: "surface-inverse"\`, fields read these in place of the field roles by themselves. |
| \`border\` | Default borders and dividers. |
| \`border-strong\` | Emphasised separation — two regions that are genuinely apart. Not a hover state. |
| \`border-hover\` | The edge of an interactive box under the pointer. Sits between \`border\` and \`border-strong\`, which are three ramp steps apart; borrowing the latter for hover makes an outline jump rather than acknowledge. |
| \`accent\` | An accent *fill* — a primary button, a selected disc. |
| \`accent-hover\` / \`accent-active\` | Hover and pressed states of an accent fill. |
| \`on-accent\` | Text or an icon **on top of** an accent fill. |
| \`on-accent-muted\` | Secondary text on an accent fill — a caption under a heading on an accent panel, or on \`gradient-accent\`. The \`text-muted\` of fills, and the **only** correct choice there: \`text-muted\` and \`text-faint\` are measured against the *page*, so on a fill they are measured against the wrong thing and can vanish entirely. |
| \`accent-text\` | The accent used **as text** — an accented heading or icon on an ordinary surface, where \`accent\` is often too light to read. |
| \`accent-soft\` | An accent-tinted fill — a selected row, a subtle highlight. |
| \`checked\` / \`on-checked\` | Rows ticked for a bulk action, as distinct from the one chosen (\`selected\`). A \`we-table-row\` with \`checked\` is drawn in them; the selected pair unless the theme sets them. |
| \`focus\` | The focus ring. Rarely set directly; \`--we-ring-color\` already resolves to it. |
| \`danger-text\` / \`success-text\` / \`warning-text\` | Status as a **foreground** — an error message, a warning icon, a "connected" tick. |
| \`danger-soft\` / \`success-soft\` / \`warning-soft\` | The tinted **panel** behind status content. |
| \`overlay\` | The scrim behind a modal or drawer. Carries its own alpha. |
| \`shadow-color\` | The colour shadows are built from. |

\`\`\`json
{ "type": "Column", "props": { "bg": "surface", "border": "1px solid border" }, "children": [
  { "type": "we-text", "props": { "variant": "heading-md", "color": "text" }, "children": ["Title"] },
  { "type": "we-text", "props": { "color": "text-muted" }, "children": ["Supporting line"] }
]}
\`\`\`

Roles work anywhere a colour token does, including inside a border shorthand
(\`"1px solid border"\`) and behind a ternary
(\`{ "$": "row.selected ? 'accent-soft' : 'surface-sunken'" }\`).

**A kind of card the design repeats** (a stat tile, a feature card) is a \`Card\` with \`variant\`, a name
the theme gives under \`components.card.variants\`, and \`size\` reads \`components.card.sizes\`:
\`{ "type": "Card", "props": { "variant": "stat" } }\`. The look lives in the theme; the template only
names the kind. Every component that takes a \`variant\` takes one the theme names the same way
(\`components.button.variants.pill\`, drawn by \`variant: 'pill'\`), starting from its default look;
\`we-link\` has no variants of its own, only the theme's, and a \`size\`.

**Names the theme gives.** Beside the built-in roles a theme can name its own colours (\`roles: { gutter:
'#4d576a' }\`) and its own type roles (\`typeStyles: { kicker: { … } }\`). Write them as you would a
built-in name, dashed: \`color: 'gutter'\`, \`border: '1px solid gutter'\`, \`we-text\` with \`variant:
'kicker'\`. Use one only where the theme the template is drawn under names it: under any other it
draws nothing (a colour unset, the text as it was, a variant at the default look), and the validator
warns where no theme in reach declares it. Prefer a built-in role wherever one means what you want.

**A line between every two children** is \`dividers\` on the \`Row\`, \`Column\` or \`Card\` that holds
them, never a \`we-divider\` between each pair or a \`borderBottom\` on each child, which an \`$each\`
cannot leave off the last: \`{ "type": "Column", "props": { "dividers": true }, "children": [...] }\`.
The line is the theme's divider (\`components.divider\`); \`"dashed"\`, \`"dotted"\` or \`"double"\` in
place of \`true\` draws it that way, a divider variant the theme names (\`"hairline"\`) draws that one,
and space either side of it is the children's own padding.

**Not \`$if\` in a prop.** \`$if\` is a *node* type and, in a value position, resolves to a handler —
so the colour resolver is handed a function, paints nothing, and warns about nothing at runtime. A
condition that chooses a value is a ternary, which is what the expression language has one for.

The validator refuses it. It asks whether the prop holds a function rather than whether its name
starts with \`on\`, so a handler prop that is not an event — \`we-modal\`'s \`close\`, which every
\`discardGuard\` passes a \`$if\` to — stays legal.

**Always kebab-case: \`"surface-sunken"\`, never \`"surfaceSunken"\`.** The camelCase spelling is the
TypeScript key of a \`ThemeRole\`; a schema writes the CSS spelling. Getting it wrong fails silently —
the value resolves to a variable that does not exist and the element paints nothing at all — so the
validator rejects it with the right spelling rather than letting it through.

### \`tone\` — which colour family an element is in

Colour is **\`tone\`**, a prop every element takes, and never \`variant\`. \`variant\` says only how a
component is drawn — \`solid\`, \`soft\`, \`outline\`, \`ghost\`, \`bare\` on a button; \`soft\` or \`solid\`
on a badge or a tag; \`soft\` or \`edge\` on an alert — so any tone combines with any style.

| Tone | For |
|---|---|
| \`accent\` | The theme's own colour. What an untoned \`solid\` button, alert or progress bar already is. |
| \`neutral\` | Grey. What an untoned \`soft\`, \`outline\` or \`ghost\` button, badge or tag already is. |
| \`success\` / \`warning\` / \`danger\` | A status. A destructive button is \`variant: 'solid', tone: 'danger'\`. |
| \`red\` \`orange\` \`yellow\` \`lime\` \`green\` \`teal\` \`cyan\` \`blue\` \`purple\` \`pink\` | The theme's palette, for categories a community names — a label, a lane, a kind of thing. |

A tone re-points the accent's roles inside the element, so **everything in it follows**: a toned
Card's buttons, selected rows and focus rings are drawn in its family without being told.

\`\`\`json
{ "type": "we-button", "props": { "variant": "solid", "tone": "danger" }, "children": ["Delete"] }
{ "type": "we-badge", "props": { "tone": "warning" }, "children": ["Pending"] }
{ "type": "Card", "props": { "tone": "teal", "bg": "accent-soft" }, "children": ["…drawn in teal…"] }
\`\`\`

A palette name is also a colour role — \`"bg": "teal-soft"\`, \`"color": "teal-text"\` — with the same
seven roles every family has. So \`"red"\` as a colour is the theme's red, not CSS red; write \`#f00\`
for that.

**Layout-only primitives** — these accept only Layout props (not Visual, Flex, Typography, or State):
we-animated-icon, we-divider, we-icon, we-menu-group, we-popover, we-tooltip

### Layout

| Prop | Type | Description |
|------|------|-------------|
| width | string | Element width |
| height | string | Element height |
| minWidth | string | Minimum width |
| minHeight | string | Minimum height |
| maxWidth | string | Maximum width |
| maxHeight | string | Maximum height |
| aspectRatio | string | Width to height, as CSS writes it ('16 / 9', '1'): the box keeps that shape at any width, before what is inside has loaded |
| containerUnits | boolean | This box is what \`cqw\`/\`cqi\` measure inside it, so a card sized in its own width scales as one piece and a smaller copy nests by the same rule. Its width must come from outside; not a surface (\`mdUpProps\` still answer to the surface) |
| position | "relative" \\| "absolute" \\| "fixed" \\| "sticky" | CSS position |
| top | SpaceValue | Top offset — space token or CSS length |
| right | SpaceValue | Right offset — space token or CSS length |
| bottom | SpaceValue | Bottom offset — space token or CSS length |
| left | SpaceValue | Left offset — space token or CSS length |
| zIndex | number | Stack order |
| display | "flex" \\| "block" \\| "inline" \\| "inline-block" \\| "grid" \\| "inline-flex" | Display mode |
| flex | string | Flex shorthand (e.g. "1", "0 0 auto", "none") — controls grow/shrink/basis |
| flexShrink | number \\| string | \`flex-shrink\` alone, for the common "just don't let it shrink" case (\`0\`) without committing to a grow and a basis |
| alignSelf | string | Override parent cross-axis alignment for this child |
| overflow | "hidden" \\| "auto" \\| "overlay" | Overflow behavior, both axes |
| overflowX | "hidden" \\| "auto" \\| "overlay" | Horizontal overflow alone — a nav strip or tab bar that scrolls sideways instead of pushing the page wide |
| overflowY | "hidden" \\| "auto" \\| "overlay" | Vertical overflow alone |
| scrollbarWidth | "auto" \\| "thin" \\| "none" | How much room the scrollbar takes. \`none\` for a strip in fixed-height chrome, where a gutter would not fit. **Use \`none\` or leave it unset — never \`thin\` or \`auto\`:** Chromium reads this property as "use the platform scrollbar" and drops the app's own styling for that element, so it becomes the one scroll region that does not match the rest (a different colour, square corners, and stepper arrows on Linux). \`none\` is safe because a hidden bar has nothing to style. |
| scrollbarGutter | "auto" \\| "stable" \\| "stable both-edges" | Reserve the gutter whether or not it scrolls, so content does not shift when a scrollbar appears |
| zoom | number \\| string | Draw the element and everything in it at this scale (text, icons, padding, gaps), at the width its parent gives it. \`0.7\` makes a dense panel |
| gridColumn | string | Which columns this child spans in a grid parent: \`'1 / 3'\`, \`'span 2'\` |
| gridRow | string | Which rows it spans, same spelling |
| gridArea | string | The named area it sits in (\`'side'\`), from the parent's \`gridAreas\`. Wins over \`gridColumn\` / \`gridRow\` |
| scrollSnap | string | Snap scrolling on this scroll box (scroll-snap-type): \`'x mandatory'\`, \`'y proximity'\` |
| scrollSnapAlign | "start" \\| "center" \\| "end" \\| "none" | Where a child of a snapping box comes to rest |
| verticalAlign | "baseline" \\| "top" \\| "middle" \\| "bottom" \\| "text-top" \\| "text-bottom" | Where it sits on its line (an inline-block badge or icon in running text) or, on a \`display: 'table-cell'\` box, where its content sits in a taller row: \`middle\` centres it. Does nothing in a flex or grid parent; use \`ay\` / \`alignSelf\` there |
| userSelect | "auto" \\| "none" \\| "text" \\| "all" | Whether its text can be selected. \`all\` selects a code or an id in one click |
| m | SpaceValue | Margin (all sides) |
| mx | SpaceValue | Margin left + right |
| my | SpaceValue | Margin top + bottom |
| mt | SpaceValue | Margin top |
| mr | SpaceValue | Margin right |
| mb | SpaceValue | Margin bottom |
| ml | SpaceValue | Margin left |

**\`position\`, \`top\`, \`right\`, \`bottom\` and \`left\` do not respond to a breakpoint or a state.**
They are excluded from the tier and state pipelines, so \`mdUpProps: { left: '300px' }\` would set a
variable nothing reads — **the validator refuses it** rather than letting it through silently. To
move something at a breakpoint use \`x\` / \`y\` / \`rotate\` (see Visual), which compose into
\`transform\` and do tier — as do \`width\`, \`height\` and \`zIndex\`.

**A row that overflows is a row where nobody said who gives up space.** Inside a \`Row\`, a child's
\`maxWidth\` is not a promise: a flex item's automatic minimum size is its *content*, so an item whose
content cannot narrow — a strip of \`we-button\`s, which set \`white-space: nowrap\` — refuses every
request to compress. Flexbox then takes the whole deficit out of whichever sibling *can* shrink
(usually a run of text, which folds onto two lines) and pushes the rest past the container. Where a
template is mounted in a scrolling box, that reads as the entire page sliding sideways.

Say who does what, and the row cannot overflow:

\`\`\`json
{ "type": "Row", "props": { "ay": "center" }, "children": [
  { "type": "Row", "props": { "flex": "1 1 auto", "minWidth": "0", "overflowX": "auto", "scrollbarWidth": "none" },
    "children": ["…the strip that gives up space and scrolls instead…"] },
  { "type": "Row", "props": { "flex": "0 0 auto" },
    "children": ["…the ornament that never absorbs somebody else's overflow…"] }
]}
\`\`\`

\`minWidth: '0'\` is the half that gets forgotten. Without it \`overflowX\` has nothing to do, because
the item is never asked to be narrower than its content in the first place.

### Visual

| Prop | Type | Description |
|------|------|-------------|
| bg | ColorValue | Background color (token) |
| bgImage | string | Background image — a URL, or a CSS gradient (linear-, radial- or conic-gradient, including several comma-separated for a mesh). A role named inside a gradient is the theme's colour — \`radial-gradient(circle at 70% 0%, accent-soft, transparent 70%)\`, or a share of one with \`color-mix(in oklch, accent 14%, transparent)\` — so a wash follows the theme, a scoped \`theme\` included; a bare palette word (\`red\`) keeps CSS's meaning there. Sets background-image, defaults background-size to cover, background-position to center, background-repeat to no-repeat. Composes with bg, which paints beneath it — one element's own picture. A surface role in \`bg\` (\`page\`, \`surface\`, \`surface-raised\`, …) already wears the theme's image for that kind of surface, if its theme sets one; bgImage replaces it there |
| bgFit | "cover" \\| "contain" | Background image sizing (default: "cover") — only meaningful with bgImage |
| bgPosition | string | Background image position (default: "center", e.g. "top", "50% 20%") — only meaningful with bgImage |
| bgImageOpacity | number | Fades bgImage only (0–1), independent of the element's own content/opacity — only meaningful with bgImage |
| bgImageTint | ColorValue | Color bgImage fades toward as bgImageOpacity decreases (default: the element's own \`bg\`, or neutral-0) — only meaningful with bgImageOpacity |
| color | ColorValue | Text/foreground color (token) |
| opacity | step \\| number | A step of the opacity scale, in thousandths (\`"500"\` is half; every 50, \`"50"\`–\`"950"\`), which the theme restates. Write a step, not a number. |
| border | string | Border shorthand: width, style, colour token (\`"1px solid border"\`). \`1px\` is the theme's hairline; a heavier stroke is a step of the border-width scale, in hundredths of a pixel (\`"200 solid accent"\` is 2px; \`50\`–\`800\`), which the theme restates. |
| borderColor | ColorValue | Border color (token, e.g. "border", "border-strong") |
| borderTop | string | Top border shorthand (color tokens resolved) |
| borderRight | string | Right border shorthand (color tokens resolved) |
| borderBottom | string | Bottom border shorthand (color tokens resolved) |
| borderLeft | string | Left border shorthand (color tokens resolved) |
| borderWidth | string | Border width: a step of the border-width scale (\`"200"\` is 2px, \`"100"\` the hairline), or CSS (\`"2px 0"\`) |
| shadow | "xs" \\| "sm" \\| "md" \\| "lg" \\| "xl" \\| "xxl" \\| "left" \\| "right" \\| "top" \\| "bottom" \\| "glow" | Elevation, built from the theme's shadow colour and strength, \`xs\` the faintest and \`xxl\` the deepest. "left", "right", "top" and "bottom" cast it off that side only, for a panel docked to the opposite edge (a right-hand drawer is \`shadow: 'left'\`). "glow" is the accent as light — a thin ring and a soft halo — and follows the element's \`tone\` |
| cursor | "pointer" \\| "default" \\| "text" \\| "not-allowed" | Cursor style |
| pointerEvents | "none" \\| "auto" | Pointer events |
| transform | string | CSS transform |
| scale | number \\| string | Draw it larger or smaller (\`1.02\`), composed into \`transform\` with \`x\` / \`y\` / \`rotate\`. Takes no layout space, so a hover lift does not move its neighbours. Unlike \`zoom\`, which changes the size it is laid out at |
| transformOrigin | string | The point \`scale\` and \`rotate\` turn about (\`'top left'\`, \`'50% 100%'\`). Default: the centre |
| backdropFilter | string | Filters what is *behind* it (backdrop-filter): \`'blur(12px)'\`, \`'blur(8px) saturate(1.4)'\`. Frosted glass over a translucent \`bg\`. No \`url()\` |
| ring | string | A box-shadow layer drawn in front of \`shadow\`: \`'0 0 0 2px accent'\`. An outline that takes no space |
| visibility | "visible" \\| "hidden" \\| "collapse" | Hidden but still taking its space, unlike \`$if\` |
| x | number \\| string | Horizontal offset from where the element would otherwise sit. A bare number is px; a string carries its own unit. Composes into \`transform\` |
| y | number \\| string | Vertical offset, same rules |
| rotate | number \\| string | Degrees clockwise about the element's own centre. A bare number is degrees |
| filter | string | CSS filter functions: \`'grayscale(1)'\`, \`'sepia(0.4) contrast(1.2)'\`, \`'blur(4px)'\`, \`'drop-shadow(…)'\`, or \`'none'\`. No \`url()\` — a value with one is dropped |
| blend | "normal" \\| "multiply" \\| "screen" \\| "overlay" \\| "soft-light" \\| "darken" \\| "lighten" \\| "difference" \\| … | How it mixes with what is behind it (mix-blend-mode). \`multiply\` lays ink on paper |
| clip | string | Where it is cut (clip-path): one basic shape — \`'polygon(…)'\`, \`'inset(… round 8px)'\`, \`'circle(50%)'\`, \`'ellipse(…)'\`, \`"path('M…')"\` — or \`'none'\`. No \`url()\` |
| transition | string | CSS transition. Durations may be animation tokens (\`'0'\`–\`'500'\`): \`'width 300 ease-in-out'\`. Prefer the token — a theme's animationSpeed preset overrides those, so \`300\` respects a reduced-motion setting where \`300ms\` overrides it. Use for a property whose *value* changes in place (a width bound to a local); for something appearing and disappearing use \`$if\`/\`$animate\` transitions instead |
| r | RadiusValue | Border radius (all corners) |
| rt | RadiusValue | Border radius top |
| rb | RadiusValue | Border radius bottom |
| rl | RadiusValue | Border radius left |
| rr | RadiusValue | Border radius right |
| rtl | RadiusValue | Border radius top-left |
| rtr | RadiusValue | Border radius top-right |
| rbr | RadiusValue | Border radius bottom-right |
| rbl | RadiusValue | Border radius bottom-left |

**Placing something: \`x\` / \`y\` / \`rotate\`, never \`top\` / \`left\`.** All three compose into one
\`transform\`, in front of any \`transform\` you also write — so the element is put where it goes and
turned, and anything else happens in that frame.

\`\`\`json
{ "type": "Column", "props": { "x": 40, "y": 120, "rotate": -3, "mdUpProps": { "x": 300, "y": 80 } } }
\`\`\`

They are the placement spelling for four reasons, any one of which decides it: the offsets are the
only ones that respond to a breakpoint at all; they compose with rotation and scale in one property
instead of fighting them; they move on the compositor, so a drag costs no layout; and they stay
correct inside a scaled surface, where a pixel offset would be measured in the wrong units.

Two things to know. A **percentage resolves against the element's own size**, not its parent's —
that is what \`translate\` does, and rarely what \`x: '50%'\` means, so give a coordinate a length.
And setting any of them makes the element a **containing block** for absolutely positioned
descendants, as any transform does.

They are meaningful anywhere, and they are *coordinates* inside a \`Canvas\`, whose \`artboard\`
declares what space those numbers are in.

**Treating a picture: \`filter\`, \`blend\`, \`clip\`.** They are \`transform\`'s neighbours, so they take
\`hoverProps\` and \`*UpProps\` and can be bound to a record:

\`\`\`json
{ "type": "we-image", "props": {
  "src": { "$": "row.image" },
  "filter": { "$": "row.mono ? 'grayscale(1) contrast(1.1)' : 'none'" },
  "blend": "multiply",
  "hoverProps": { "filter": "none" } } }
\`\`\`

A photograph printed in grey that comes up in colour under the pointer; \`blend: 'multiply'\` sits it in
the page like ink. \`clip\` cuts a box to a shape — a die-cut header is a \`Row\` with
\`clip: 'polygon(0 0, 100% 0, 100% 72%, 62% 72%, 58% 100%, 0 100%)'\` — and what is cut away takes no
pointer.

### Flex (Container)

| Prop | Type | Description |
|------|------|-------------|
| direction | "row" \\| "row-reverse" \\| "column" \\| "column-reverse" | Flex direction |
| ax | "start" \\| "center" \\| "end" \\| "between" \\| "around" \\| "even" \\| "stretch" | Horizontal alignment, whatever the direction: the main axis in a row, the cross axis in a column. \`between\`, \`around\` and \`even\` apply in a row; \`stretch\` in a column |
| ay | "start" \\| "center" \\| "end" \\| "between" \\| "around" \\| "even" \\| "stretch" \\| "baseline" | Vertical alignment, whatever the direction: the cross axis in a row, the main axis in a column. \`between\`, \`around\` and \`even\` apply in a column; \`stretch\` and \`baseline\` (first lines share a baseline) in a row |
| wrap | boolean | Enable flex wrap |
| gap | SpaceValue | Gap between children (token) |
| rowGap | SpaceValue | Gap between rows alone (a grid, or a wrapping row). Defaults to \`gap\` |
| columnGap | SpaceValue | Gap between columns alone. Defaults to \`gap\` |
| gridColumns | number \\| string | With \`display: 'grid'\`: a number is that many equal columns (\`3\`); a string is a track list (\`'240px 1fr'\`, \`'repeat(auto-fill, minmax(200px, 1fr))'\`) |
| gridRows | string | The row tracks, same spelling as a \`gridColumns\` string |
| gridAreas | string[] \\| string | Named areas, one string per row: \`['head head', 'side main']\`. Children take a name with \`gridArea\` |
| p | SpaceValue | Padding (all sides) |
| px | SpaceValue | Padding left + right |
| py | SpaceValue | Padding top + bottom |
| pt | SpaceValue | Padding top |
| pr | SpaceValue | Padding right |
| pb | SpaceValue | Padding bottom |
| pl | SpaceValue | Padding left |

### Typography

| Prop | Type | Description |
|------|------|-------------|
| textAlign | "start" \\| "end" \\| "left" \\| "center" \\| "right" \\| "justify" | Text alignment. \`start\` / \`end\` follow the writing direction |
| fontFamily | "base" \\| {css-font-family} | Font family token |
| fontWeight | "regular" \\| "medium" \\| "semibold" \\| "bold" (named tokens) or "100"–"900" (numeric; any weight from "1" to "1000" for a variable font) or "light" \\| "normal" \\| "bolder" (CSS pass-through) | Font weight |
| fontSize | "base" \\| "100"–"1000" \\| {css-length} | Font size token. A pixel size (a design's \`15px\`) follows the reader's text size, as the steps do |
| lineHeight | "none" \\| "tight" \\| "snug" \\| "normal" \\| "relaxed" \\| "loose" \\| number \\| {css-length} | Line height token, a ratio (\`1.4\`), or a length; a pixel leading follows the text size with the text |
| letterSpacing | "tighter" \\| "tight" \\| "normal" \\| "wide" \\| "wider" \\| "widest" | Letter spacing token |
| textDecoration | "underline" \\| "line-through" \\| "overline" \\| "none" | Text decoration |
| textTransform | "uppercase" \\| "lowercase" \\| "capitalize" \\| "none" | Text transform |
| fontStretch | string | How wide a face with a width axis is set ('118%', 'condensed'); a face without one ignores it |
| whiteSpace | "normal" \\| "nowrap" \\| "pre" \\| "pre-wrap" \\| "pre-line" \\| "break-spaces" | How whitespace and line breaks in the source text are treated |
| overflowWrap | "normal" \\| "break-word" \\| "anywhere" | Where a line may break inside a word too long to fit. **Defaults to \`anywhere\`** — see below |
| fontStyle | "normal" \\| "italic" \\| "oblique" | Italic text |
| fontVariantNumeric | string | Figure style: \`'tabular-nums'\` so counts and prices line up in a column, \`'oldstyle-nums'\`, \`'slashed-zero'\` |
| textOverflow | "clip" \\| "ellipsis" | How one line cut short ends. Needs \`whiteSpace: 'nowrap'\` and \`overflow: 'hidden'\` |
| lineClamp | number | Show at most this many lines and end with an ellipsis: \`2\` for a card's summary. Sets the display and overflow it needs unless you set them |

**Text that cannot break is text that breaks the page.** \`overflowWrap\` defaults to \`anywhere\` on
every typography component and on \`Column\`/\`Row\`/\`Grid\`/\`Card\`, so a URL, a DID, or a transcriber's
run-together output wraps instead of stretching its card off the screen. **Do not set it, and do not
reach for \`styles: { 'word-break': ... }\` — that is the patch this default replaced.**

Set \`overflowWrap: 'normal'\` only to deliberately opt a box *out* of breaking. Note \`'break-word'\` is
the value that looks right and is not: it breaks in the same places as \`anywhere\` but does not
reduce the element's min-content width, and a flex item and a \`1fr\` grid track are both sized by
min-content — so under it the long string still pushes its container wider than the viewport.

**Typography defaults:** fontSize and fontWeight have **no built-in defaults** — omitting them inherits from parent elements (browser default is ~16px / normal weight). Do not set fontSize or fontWeight unless you need a non-default value. For example, \`fontSize: '300'\` (16px) and \`fontWeight: '400'\` (normal) are the inherited defaults — omit them.

\`we-text\` variants (set via the \`variant\` prop) bundle typography presets. Always pair with a semantic \`tag\` prop for correct HTML structure:
body (300, tag: p/span), label (200 + medium, tag: span), footnote (100, tag: span), subheading (400 + medium, tag: h5/p), ingress (400 + lineHeight 1.6, tag: p), heading-sm (500 + bold, tag: h4), heading-md (600 + bold, tag: h3), heading-lg (700 + bold, tag: h2), heading-xl (800 + bold, tag: h1), display (900 + bold, tight leading — the hero line above every heading: a landing page's headline, a cover's title; tag: h1), overline (100, wide tracking, capitals — the name of a group or an eyebrow above a heading, tag: span).
A variant is a type role, and the theme says how each role looks (any other name is a type role the theme names in \`typeStyles\`): its face, size, weight, leading, tracking, case and, when the theme gives one, its colour (\`typeStyles.<role>.color\`). So leave \`color\` off text that should take its role's colour, and set it only where this text means something its role does not (\`color: 'text-muted'\` on a footnote the theme leaves at the body colour).

### State

| Prop | Type | Description |
|------|------|-------------|
| hoverProps | Partial\\<DesignSystemProps\\> | Styles on :hover |
| activeProps | Partial\\<DesignSystemProps\\> | Styles on :active |
| focusProps | Partial\\<DesignSystemProps\\> | Styles on keyboard focus (:focus-visible) — deliberately not applied on mouse click. \`we-button\` and \`we-input\` already carry a default focus ring; only set this to override it |
| disabledProps | Partial\\<DesignSystemProps\\> | Styles when disabled |
| hoverGroup | boolean | Makes this element a hover group: while the pointer is anywhere on it, or keyboard focus is anywhere inside it, the \`groupHoverProps\` of the elements inside it apply |
| groupHoverProps | Partial\\<DesignSystemProps\\> | Styles while the nearest \`hoverGroup\` around this element is hovered or holds focus. Reveal a row's actions with \`{ opacity: "0", groupHoverProps: { opacity: "1" } }\` on the actions and \`hoverGroup: true\` on the row — never local state set by pointer handlers |
| current | boolean | This is the current one of a set: the chosen row, the page a nav item leads to, the picked day. Drawn in the theme's \`selected\` fill and \`on-selected\` words and announced as \`aria-current\`. Write \`current: { "$": "local.picked == item.id" }\` instead of a ternary on \`bg\` and \`color\` |
| currentProps | Partial\\<DesignSystemProps\\> | Styles while \`current\` is true, in place of the theme's chosen look — for when a design draws chosen some other way (an accent edge, bold words) |

Where several states are true at once, the later in this order wins: group hover, hover, current, focus, active, disabled. Focus sits above current, so a chosen row keeps its focus ring.

### Responsive — adapting to the space available

| Prop | Type | Description |
|------|------|-------------|
| smUpProps | Partial\\<DesignSystemProps\\> | Values that take over from 640px up |
| mdUpProps | Partial\\<DesignSystemProps\\> | …from 900px up |
| lgUpProps | Partial\\<DesignSystemProps\\> | …from 1200px up |

A partial prop bag applying above a width, exactly like \`hoverProps\` applies in a state:

\`\`\`json
{ "type": "Column", "props": { "gap": "300", "px": "300", "mdUpProps": { "gap": "500", "px": "400" } } }
\`\`\`

**Measured against the nearest surface, not the window.** A template renders inside a docked panel,
an editor preview pane and a phone, so the viewport is the wrong subject in two of those. The host
declares a surface wherever it mounts a schema tree; a template can declare its own with \`$surface\`
(see Block-level Dynamic Structures) when a pane should adapt to itself rather than to the page.

**Write the narrow value at base and grow.** Every tier is min-width — there is no \`smDownProps\` —
so the unqualified value is what a phone gets and each tier adds room as it appears. Tiers cascade
through: something set only in \`smUpProps\` still applies at \`lg\`.

\`mdUpProps\`, not \`mdProps\`: \`md\` is already a size value on ~15 primitives (\`size="md"\`), and \`Up\`
settles whether a tier means at-this-width or below it. The validator suggests the right spelling.

States and tiers do not cross — there is no \`mdUpHoverProps\`. A tier sets base values at that width;
\`hoverProps\` applies at every width.

### Which mechanism to reach for

Four ways to respond to size, and they are not interchangeable:

| Need | Use | Why |
|---|---|---|
| Different **values** — padding, gap, width, font size | \`*UpProps\` | Pure CSS. Nothing remounts. |
| A different **tree** — a pane becomes a drawer, two panes become one | \`$surface\` + \`$if\` on \`surface.tier\` | Only a branch can swap DOM. |
| Same-shaped things **filling a box** — video tiles, a photo wall | \`Grid\` with \`childAspect\` | Needs both axes and an argmax; CSS cannot express it. |
| A **composition the author placed by hand** — a scrapbook, a poster, a diagram | \`Canvas\` with an \`artboard\` | The coordinates mean something; declaring the space is what lets them be scaled rather than guessed. |

**Prefer \`*UpProps\` for anything that is a value.** \`$if\` on the tier works and is tempting, because
branching is the familiar tool — but it **unmounts and rebuilds the subtree** every time the surface
crosses a threshold. That loses scroll position, half-typed input, and anything holding a live
resource: it is why a video call laid out that way goes black when its panel is resized. Reserve it
for genuine structural change.

**Prefer intrinsic sizing over either, where it works.** A wrapping \`Row\` whose children have a flex
basis, or a \`Grid\` with \`minChildWidth\`, adapts continuously at every width instead of at three
thresholds, needs no surface, and cannot be got wrong. Reach for a breakpoint when the layout must
genuinely change its mind, not merely stretch.

### Additional

| Prop | Type | Description |
|------|------|-------------|
| styles | Record\\<string, string \\| number\\> | Inline CSS applied directly to the component's own element (raw CSS values allowed). For Column, Row, Grid — use this when you need CSS the DS props don't cover. Applied last, so it genuinely overrides a DS prop setting the same property. **Do not confuse with node-level styles** (see Schema Structure) which applies to a wrapper div, not the component. |
| onClick | InvokeToken | Event handler (see dynamic logic) |
`;
