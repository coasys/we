# Authoring a theme

A theme in WE is **not a stylesheet**. It is a small object of settings, and everything the app is
painted with follows from it. That is what lets a theme be authored in a browser, shared as data,
installed from a marketplace, and applied to somebody else's template without either party knowing
about the other.

```json
{
  "themeName": "dark",
  "accentHue": 160,
  "palette": { "lightness": 8 },
  "typeStyles": { "heading": { "weight": 300, "letterSpacing": "-0.01em" } },
  "surfaceRadius": "16px",
  "shadowIntensity": "flat",
  "components": { "button": { "variants": { "soft": { "borderWidth": "1.5px" } } } }
}
```

Work down this page in order and stop when the theme looks right. Each step is narrower than the
one before, and each step you skip is one fewer thing that can go wrong in a template you never saw.

- **How the system works** — tiers, registries, scoping, trust — is
  [`docs/architecture/theming.md`](../../../docs/architecture/theming.md).
- **Every setting, with one line on what it does,** is the generated theming reference
  (`themingReference()` in `src/reference.ts`, printed in [AGENTS.md](./AGENTS.md)). This page does not
  repeat that list.

## 1. Start from a preset

`themeName` names the built-in a theme builds on: `light`, `dark`, `slate`, `black`, `retro` or `cyberpunk`.
It brings that preset's settings and its CSS; everything the theme sets is
laid over them. A preset is the cheapest way to get a polarity, a lightness range and a set of
considered role pins at once.

`polarity` decides which end of the ramp the scale counts from. `lightnessFloor` and
`lightnessCeiling` are the darkest and lightest lightness the theme uses — together they are also
its _contrast_: a narrow span is a soft theme, a full 0–100 span is a stark one. A ceiling above 100%
is legal and compresses the top of the ramp against white.

## 2. Set the families

Each colour family — `accent`, `success`, `warning`, `danger` — takes a hue, a saturation and a fill
lightness: `accentHue`, `accentSaturation`, `accentLightness`. `neutralHue` and `neutralSaturation`
tint the greys; top-level `saturation` is what every family starts from.

Hues are **OKLCH angles**, not HSL: blue is 263, not 220; amber is 90, not 45. Saturation is 0–100, a
share of the chroma that hue can actually hold, so 100 means "as colourful as this hue gets" wherever
the hue is.

`<family>Lightness` says how light the **fill** is. It is separate from the ramp on purpose: surfaces
invert with polarity and a fill must not — a red is red in a light theme and a dark one. Each
defaults to where its hue is most itself (violet is dark, gold is light). Reach for it when a fill is
the wrong weight rather than the wrong colour. It is much the better alternative to pinning the role:
a pin opts the fill out of the label and state derivations, so "make the delete button brighter"
becomes "and now nobody can read it".

## 3. Tune the palette

The ten palette hues are the colours a community picks for its categories — a task state, a topic, a
lane. `palette` tunes them as a set, because a palette is designed as one: `saturation` for how vivid,
`lightness` for points lighter (pastel) or deeper, and `hues.<hue>` to set one hue's own angle,
lightness or saturation. In the panel each hue is a swatch: a picked colour is written as those three
numbers, and held within 20° of the colour the hue is named for. Text on a palette fill is corrected for contrast wherever its lightness lands.

## 4. Type roles

`typeStyles` sets how each kind of text looks — `heading`, `body`, `label`, `control`, `badge`,
`overline` — with `family`, `size`, `weight`, `letterSpacing`, `lineHeight`, `textTransform`, `stretch`
(the width of a face that has a width axis, such as `'118%'`), `fontStyle` (`'italic'` for a standfirst
set in italic, `'normal'` to set a role upright), `textDecoration` (`'line-through'` for a done
task's title, `'underline'`, `'none'`) and `color` (a role name). `size` is a font-size token (`'200'`) or a length, and is not taken by
`heading`: headings are a scale of sizes, not one. A role has no defaults: each component keeps what it had for any key left unset, so
setting `heading.weight` changes heading weights and nothing else. A kind of text the design has and
none of these is gets a name of its own (see [Naming your own](#naming-your-own)).

`heading.levels` sets each step of that scale (`sm`, `md`, `lg`, `xl`, `display`) with `size` and every
key a role takes, `family` and `color` included: `"levels": { "display": { "family": "Georgia, serif",
"size": "56px", "textTransform": "uppercase" } }`. A key a level leaves out is the heading role's.
`we-text`'s heading variants and a markdown document's headings read them.

`lineHeight` is a token (`'snug'`), a ratio or a length. The token `'normal'` is WE's 1.5, not CSS's
`normal`; a design's `line-height: normal` (the face's own leading) is written `'font'`.

`caption` is a meta line (a time, a count, a byline), `title` a card's or a row's title, and `code`
anything set in the mono face; `we-text` takes each as a `variant`.

`eyebrow` and `footnote` are the second of a kind, for a design that draws two. An eyebrow is a
short label in the overline's manner that the design sets apart from it (a sidebar's section names
beside a table's column heads); a footnote is a meta line quieter than the caption (a summary under
a title, a byline set apart from the dates). Each reads its parent's keys — the overline's, the
caption's — wherever the theme leaves its own unset, so it looks like its parent until the theme
says otherwise: `"footnote": { "lineHeight": "font" }` changes the footnote's leading and nothing else.
`we-text` takes both as a `variant`, and a component's `type` may name either.

`size` can also be one value per component size, for a role a design sizes with its controls:
`"control": { "size": { "sm": "150", "md": "200", "lg": "300" } }`. A size left out keeps the
component's own default for that size.

`control` is a control's own words — a button's label, a tab, a menu item. What a field holds, and
its placeholder, is `body`: it is what somebody wrote or chose, so a strong `control` weight makes
buttons emphatic without setting every field in bold. A field's label is `label`.

`fontFamily`, `headingFontFamily`, `letterSpacing` and `lineHeight` at the top level are the broad
settings the roles fall back to. A face nobody has installed goes in `fontFaces`, as a `data:` URL —
see `retro/vt323.ts`. A theme never fetches a font.

## 5. Shape, density, elevation and surfaces

Shape and density go by family of component: `controlRadius`, `surfaceRadius`, `inputRadius`,
`avatarRadius`, `itemRadius` (a list row's or nav entry's corners, `r: 'item'`; step 300 unless set,
and apart from `controlRadius` so pill buttons leave the rows alone); `controlPaddingX`, `controlGap`, `surfacePadding`, `surfaceGap`, `inputPadding`;
`borderWidth`, `focusRingWidth`. `spacingScale` and `controlHeightOffset` move the whole scale.
`focusRingOffset` sets a gap between a focused thing and its ring (`"2px"`), painted in the
`focusGap` role (the page unless pinned); the ring's colour is the `focus` role, which takes a
translucent colour for a soft ring. `paragraphSpacing` is the space under a paragraph of prose
(`"24px"`): a `we-text` set as a `p`, and markdown's paragraphs.

Templates space things by what separates them, and each name is a setting: `linesGap` (lines of text
read as one block, a name over its caption), `tightGap` (the parts of one thing, an icon and its words),
`relatedGap` (things read together, a row's avatar, name and time), `peersGap` (a set's members, a
list's rows), `groupGap` (groups of items, a form's
sections) and `regionGap` (a page's major blocks), each a step looser than the last, in a row or a
column alike. Insets are named the same way: `surfacePadding`
(inside a card or panel), `itemPaddingX`/`itemPaddingY` (a list row or menu item), `barPaddingX`/
`barPaddingY` (a toolbar or header strip) and `gutter` (a page's side margins). A roomier design is
mostly these.

### Scales

Every step of every scale is the theme's to set, so a design's own values can be the steps a
template names:

```json
{
  "scales": {
    "space": { "150": "6px", "250": "10px", "300": "12px" },
    "fontSize": { "100": "12px", "200": "14px" },
    "radius": { "250": "5px", "400": "8px" },
    "componentHeight": { "sm": "28px", "md": "34px" }
  }
}
```

`space`, `fontSize`, `radius`, `size`, `componentHeight` and `avatarSize` each take the steps the
token scale has, half steps included (space 50 to 950; type 50, 150, 250, 350; radius
150 to 650). `size` is the numeric scale icons, shapes and avatars name (100 is 4px: `450` is 18px;
`100`, `150`, `175`, `200` and `225` for a dot of 4 to 9px, every pixel from `250` to `600`, every 2px to `1200`, then `1400` to `3000`), plus the icon names `xxs` to
`xxl`; `avatarSize` takes the avatar names. `fontWeight` takes the weights (`100` to `900`, and `regular`,
`medium`, `semibold`, `bold`, each standing for a step): `{ "600": "560" }` for a variable face
whose 600 is too heavy. `opacity` takes the fades templates name, in thousandths every 0.05 (`500`
is half): `{ "500": "0.6" }` fades everything named `500` less. `borderWidth` takes the stroke
widths, in hundredths of a pixel (`200` is 2px, `100` the hairline, the theme's `borderWidth`), kept
in `px` since a stroke does not grow with the text: `{ "200": "1.75px" }`. A name stands for a step (an icon's `sm` is `600`, an
avatar's `md` is `1000`) and reads the theme's length for itself first, then the step's: restate a
step to move everything that names it, a name to move only that. A step left out keeps its default. A step may be fluid — `clamp(18px, 2vw + 1rem, 28px)`, or `min()`, `max()`, `calc()` over lengths. Pixels are written as `rem`, so a person's text size
still moves them.

`shadowIntensity` sets how strong shadows are and which one a surface rests at; `glowIntensity` how
bright `shadow: 'glow'` is. Shadows are built from the `shadowColor` role, so a coloured shadow is one
pin. The steps run `xs`, `sm`, `md`, `lg`, `xl`, `xxl`, and `left`, `right`, `top` and `bottom` cast a
shadow off that one side of a box, for a panel docked to the opposite edge: a drawer on the right is
`shadow: 'left'`. `shadows` restates any of them as the design draws it:
`{ "shadows": { "left": "-6px 0 14px rgb(0 0 0 / 0.08)" } }`.

`stateSteps` says how far a filled colour (accent, success, danger…) moves under the pointer and when
pressed, as OKLCH lightness: `{ "hover": 0.03, "active": 0.06 }` for a quiet hover, `0` for none.
Unset, 0.05 and 0.09. A surface's hover is a role (`surfaceHover`, `surfaceActive`); pin that.
`gradients` names the theme's own gradients. `accent` is the accent gradient, which
`bg: 'gradient-accent'` and a solid button's `gradient` draw, drawn from the accent hue unless the
theme gives one; any other name is the theme's to add, and `bg: 'gradient-<name>'`, a component's
`fill: 'gradient-<name>'` and a `we-text`'s `gradient: '<name>'` draw it:
`{ "gradients": { "headline": "linear-gradient(100deg, teal-400 45%, purple-600 90%)" } }`. Inside a
gradient a role (`accent`, `accent-soft`) or a ramp position (`teal-400`) is the theme's colour; a
palette hue's bare name (`teal`) keeps its CSS meaning, so name its step. Inside a gradient or a
shadow a role or a colour the theme names may be spelled either way, `textStrong` or `text-strong`.

A component's `fill`, `text` and `border` take a role or a design's own colour (`"#1d1d1f"`,
`"rgb(0 0 0 / 0.4)"`) — a one-off colour does not need a name. One the design reaches for in several
places can have one (see [Naming your own](#naming-your-own)). Selected text and the
text cursor are roles too: `textSelection` (the highlight), `textSelectionText` and `caret`, each the
text's own colour until pinned. `placeholder` is every field's placeholder, `textFaint` until pinned.

`surfaceImages` lays a gradient over every surface of a kind — `page`, `chrome`, `surface`,
`surfaceRaised`, `surfaceSunken`. Gradients, or a picture the theme carries as a `data:` URL (a
paper scan, a photograph; at most 256 KB) — never one it would fetch. `page` and `chrome` stay put
as content scrolls; `surfaceOpacity` and `surfaceBlur` make surfaces glass.

`scrollbar` draws every scroll region's bar: `{ "width": "8px", "thumb": "border-strong",
"thumbHover": "text-faint", "track": "transparent", "radius": "pill", "inset": "2px" }`.

`radiusScale` multiplies every corner step the theme doesn't state itself — the one `--radius` a
shadcn theme derives its corners from. `0` is square; `pill` stays a pill.

A theme that says something the writer would drop — a colour word that names no role
(`"fill": "crimson"`), a step without a unit, a picture that would be fetched — is refused when it
is validated, with the path and the reason (`themeProblems` in @we/themes).

`texture` lays a grain over everything the theme reaches, photographs and type included:
`{ "grain": 0.4 }`, or an `image` tile carried as a `data:` URL. It is dropped when somebody asks for
more contrast.

## 6. Pin roles, sparingly

Everything else is a _role_ — `surface`, `textMuted`, `accent`, `dangerText`. Each has a parametric
default, so a theme that pins nothing still recolours completely. Pin one when the relationship the
scale produces is not the one you want.

| Form                                                  | Follows                               | Use for                              |
| ----------------------------------------------------- | ------------------------------------- | ------------------------------------ |
| unset                                                 | everything                            | most roles, most of the time         |
| `var(--we-role-page)`                                 | whatever that role follows            | "this theme has no elevation"        |
| `oklch(from var(--we-role-page) calc(l + 0.045) c h)` | the role it names, in both polarities | "one step above the page"            |
| `var(--we-color-accent-700)`                          | the parameters, but not the decisions | a palette, not a meaning — see below |
| `oklch(53% 0.18 266)`                                 | nothing                               | a brand colour that must not move    |

A role stated as `''` is not pinned — by the theme or by its base preset — which is how a theme takes
back a role its preset pins. Picking a family's colour in the panel does this for the fill and its
label, so the colour is the one picked and the label is chosen against it.

Prefer the highest rung that expresses the intent. A literal is the only form that stops following
the theme entirely, and a theme made of literals is a stylesheet with extra steps.

**A role stated as another role** is right when two things are meant to be the same thing rather than
the same colour. A theme whose list and page are one sheet says `surface: var(--we-role-page)`. Written as a number that happens to match, they come apart the moment the page moves.

**A scale position is the rung most often used wrongly.** It moves with the hue, saturation, range
and polarity, but not with what the theme _decides_ — a `surface` stated as `neutral-100` cannot hear
the theme setting its surface equal to its page. And a foreground stated as a step is never measured
against what is behind it, so it is never corrected. Use a step for a palette; a role for a meaning.

### What you do not have to get right

These are **derived when the theme is applied**, and will overrule a bad default — but only if you
leave them unset:

- **Labels on fills** (`onAccent`, `onDanger`, and every family's) are chosen by measuring, so a
  bright fill gets a dark label. `onAccentMuted` follows `onAccent` at 0.8 alpha, and
  `onInverseMuted`, the quieter words on `surfaceInverse` (a note in a dark band), follows
  `onInverse` at 0.75.
- **Text on surfaces** (`textMuted`, `textFaint`, every `<family>Text`) keeps its hue and moves its
  lightness until it clears.
- **Fills** move if no label can sit on them at all.
- **Hover and pressed states** are steps from their fill, away from its label.
- **The elevation stack** (`surface`, `surfaceRaised`, `surfaceSunken`) is measured from `page`.
- **Fields** (`field`, `fieldHover`) follow `surfaceSunken` and its hover unless pinned. Pin them to
  draw inputs differently from troughs, wells and code blocks, which keep `surfaceSunken`: for
  example, `field: surface` gives outlined fields on the sheet, as many design systems draw them.
- **Fields on an inverse surface** (`fieldInverse`, `fieldInverseHover`, `fieldInverseBorder`,
  `fieldInverseBorderHover`) are the page's field roles unless pinned. Inside any box whose `bg` is
  `surface-inverse` they stand in for `field` and its border, so a dark band's email box is drawn
  from them with no prop: `"fieldInverse": "oklch(100% 0 0 / 0.08)", "fieldInverseBorder":
"oklch(100% 0 0 / 0.24)"`. The field's words stay the template's to set (`color: 'on-inverse'`).

Pin one of these and you own it, including in the polarity you were not looking at.

**Two rules that are not obvious.** A filled control must sit away from the middle of its ramp — at
mid-lightness neither a light nor a dark label reads. And contrast is measured twice, WCAG 2 _and_
APCA, with the stricter governing: WCAG 2 is generous about dark backgrounds, so a dark theme can pass
it and be unreadable.

## 7. Tune the modes

A theme can carry both sides of itself, so an app ships one theme rather than a pair. Write the base
as one side and add a `light` or `dark` block holding only what differs — usually `polarity`, the
range, and the role pins that only hold there. In the theme panel this is the **Sides** control:
Light or Dark turns the theme, Both adds the other side, and with both every control edits the side
chosen under it while the app previews that side.

```ts
{
  polarity: 'dark', accentHue: 160, lightnessFloor: '16%', lightnessCeiling: '104%',
  roles: { page: 'oklch(18.5% 0.04 278)' },
  light: { polarity: 'light', lightnessFloor: '0%', lightnessCeiling: '100%', roles: { page: 'oklch(98% 0.01 278)' } },
}
```

`contrast.more` is the same kind of block, laid over the general more-contrast rule when somebody asks
for more contrast — for a theme whose colours need saying differently rather than merely firmer.

A design may want quieter text than the recommended contrast floors allow, and a theme may pin a role
below its floor: nothing has to be declared. WE measures each pinned role against the roles it is read
on. The theme list marks a theme that goes below, and a person who turns on **Recommended
accessibility** (or asks for more contrast) gets the pins that fall short dropped back to the ramp's
values, which clear the floors. Where a foreground and its background are both pinned, the foreground
is the one dropped: the surface is the design, the words on it are what must be read.

Links work the same way. A link is told from its words by colour at rest and by a line under the
pointer and on keyboard focus (`linkHoverUnderline`, on unless `false`); where the line sits and how
thick it is are `linkUnderlineOffset` and `linkUnderlineThickness`. Colour alone is enough in running
text only at 3:1 against the words around it (WCAG 1.4.1, technique G183), so a theme whose link
colour is closer to its text than that is marked too, unless it underlines them: `proseLinkUnderline:
true` underlines links in running text (a `we-link` in a `we-text`, and markdown) and leaves links in
toolbars, rows and cards bare; `"link": { "textDecoration": "underline" }` underlines every link.
Recommended accessibility turns `proseLinkUnderline` on for every theme. The built-in themes set it,
since their link colour is under 3:1 against their text.

Which side is worn, and whether contrast is raised, text enlarged, density changed or motion reduced,
is **the person's choice and wins over the theme**. Design for every mode; do not try to prevent one.

## 8. Override a component

When one component should differ from its family, set it under `components`, by the name it
registers (`button`, `menu-item`, `card`), with the family's own keys: `radius`, `padding`, `gap`,
`borderWidth`, `shadow`, `type`, `fill`, `text`, `border`, `height`, `iconSize` (the glyph beside its
words; a variant's is read ahead of its size's), `minWidth` (a badge's least width, its height unless
set, so a count of one is round and a count of 99 grows), and the type keys `fontFamily`,
`fontSize`, `fontWeight`, `letterSpacing`, `lineHeight`, `textTransform`, `fontStyle` and `textDecoration`
(`"link": { "textDecoration": "underline" }` underlines every link). A type key wins over the role
`type` names: `"tag": { "type": "caption", "fontWeight": "600" }` is the caption at 600. `radius` is a
step, a family, a length, or up to four of them for the corners as CSS writes them: `"blockquote":
{ "radius": "0 8px 8px 0" }` rounds the side away from its rule. The states `hover`, `active`,
`focus`, `disabled`, `selected`, `checked` and `invalid` each take `fill`, `text`, `border`, `borderWidth`
and `shadow`.
`invalid` is a field whose value is wrong: an input, textarea, number input or select with `invalid`
or `aria-invalid="true"`. Its keys win over the field's resting and hover keys; focus keeps its ring.
`"input": { "invalid": { "border": "danger", "fill": "danger-soft", "shadow": "0 0 0 3px danger-soft" } }`.
Unset, an invalid field draws as it always has.
`selected` is the chosen one: the selected tab, the current menu item, the tree row you are on, a
toggle button that is on. A theme's resting `fill` never reaches it. A template's own rows and
cards that are chosen (`current: true`) are drawn in the `selected` and `onSelected` roles, so
setting those roles decides what chosen looks like in every list, not only in the components. A
component with `selected` keys of its own (a card's variant, a badge's) is drawn with those when it
is `current`, ahead of the roles.
`checked` is one ticked rather than chosen, a table row checked for a bulk action beside the one
row open: it is drawn in the `checked` and `onChecked` roles, which are the selected pair until you
set them, and reads a component's `checked` keys. One both chosen and checked is drawn chosen. `parts` styles a part that is
not the component's base, such as a switch's `track` and `thumb` or a checkbox's `control`; the
parts and their keys are listed in `AGENTS.md` beside this file. A part's `fill` takes a gradient
as a component's does (`"progress-bar": { "parts": { "fill": { "fill": "gradient-accent" } } }`),
except a slider's `track` and `range`, whose fills are colour stops. Every floating list (a select's
listbox, a picker's panel) is drawn from `menu`, and its options from `menu-item`. A variant goes
one level down, and on a switch, checkbox or radio (each takes a `variant` the theme names) it may
carry `parts` of its own, ahead of every one's:
`"switch": { "variants": { "compact": { "parts": { "thumb": { "width": "10px" } } } } }`.

```json
{
  "components": {
    "badge": { "type": "overline", "radius": "pill" },
    "button": { "variants": { "outline": { "borderWidth": "1.5px" } } }
  }
}
```

`sizes` sets the same keys for one size, for a design that draws a small button differently from a
large one rather than merely smaller. A size goes ahead of the component's settings for every size,
and a variant ahead of both:

```json
{
  "components": {
    "button": { "sizes": { "sm": { "height": "28px", "padding": "0 10px" }, "md": { "height": "34px" } } },
    "icon-tile": { "radius": "8px", "sizes": { "md": { "height": "34px", "iconSize": "18px" } } }
  }
}
```

A card's variants and sizes are the theme's to name. `card.variants.<name>` is a kind of card the
design draws (a feature card, a stat tile) and a template's `Card` with `variant: '<name>'` draws it;
`card.sizes.<xs…xl>` is read by a `Card` with that `size`. A variant takes every key a card does, its
states included; a name the theme does not give draws the plain card:
`"card": { "variants": { "stat": { "fill": "surface-sunken", "padding": "12px", "radius": "8px" } } }`.
A card's variant may carry its own `sizes`, read ahead of the variant and of the size:
`"today": { "padding": "8px", "sizes": { "sm": { "padding": "4px" } } }`. Only `card` reads a
variant's sizes; the theme check refuses them anywhere else.

A component's keys reach that component and not its family. `input`'s `padding` and `radius` change
inputs only; `inputPadding` and `inputRadius` (step 5) change every field, a select's inset and
corner included, and `select`'s own `padding` changes selects only. A field's `height` is shared on
purpose: `input.height` sets every field's, and a select's or a textarea's own goes ahead of it,
of `input.sizes` too: `select.height` is every select's whatever `input` says for a size. A
textarea's `height` is one row's, the floor it starts from, and its `lineHeight` is the leading its
text is set in. A select's and a picker's own `fill`, `border`, `borderWidth`, `radius` and `shadow`,
and their states, are drawn on the field you see, once: `select.borderWidth: '2px'` is a 2px edge on
a field of the usual height. A field's `disabled` keys reach it whenever it is disabled, its
`border` included, and a disabled field takes no hover look.

A `border` colour or a `borderWidth` on a component that draws no border of its own (a badge, a
solid button, a `Card`) draws one, solid unless `borderStyle` says otherwise, at the theme's hairline
unless `borderWidth` says otherwise. In `sizes` they only restate a
border that is already drawn. `borderSides` picks the sides a component's border is drawn on:
`input: { borderSides: 'bottom' }` draws fields as underlines, and on a component that rules only
some sides it moves the rule, in the rule's colour, width and style: a blockquote's rule down the
left goes on top with `blockquote: { borderSides: 'top' }` or both sides with `'x'`, and a table
row's divider goes above it with `'top'`. A variant's sides narrow its component's: it cannot bring
back a side the component's own `borderSides` left out.

`divider` is the line between things: a `we-divider`, and the rule a box's `dividers` draws between
its children. `border` is its colour (the `divider` role unless set), `borderWidth` its thickness
(1px) and `borderStyle` its style (`solid`, `dashed`, `dotted`, `double`); a variant entry (`dashed`,
`dotted`, `double`) sets the line a template's `variant` or `dividers: 'double'` asks for, and a
double line is 3px unless `variants.double.borderWidth` says otherwise:
`"divider": { "border": "border-strong", "variants": { "double": { "borderWidth": "4px" } } }`.
A variant the theme names is a box's line too: `dividers: 'hairline'` draws `divider.variants.hairline`.

An avatar's `edgeColor` is a band around the face, drawn as a border with the picture or fill inside
it, so none of the fill shows round the edge; its width takes a stroke step (`'200'`) or a length.
`avatar-stack.gap` is how far each face steps over the one before (a negative length overlaps:
`"avatar-stack": { "gap": "-6px" }`), and a template gives each person their own `bg`, `color` or
`tone` (the ring).

A link's type keys set the line it stands on as well as its words, so
a link in a row is as tall as its own leading, not the text's around it.

A table is three components. `table` is the sheet: its `fill`, its outer `border` and `radius`.
`table-row` is a row: `height` is the least a row is, `border` and `borderWidth` its divider (under
every row, in the divider role, unless `borderSides` moves it), `hover.fill` makes rows answer the
pointer, `selected` is the chosen row and `checked` a row ticked for a bulk action. Its `variants.header` is the header row, whose `fill`,
`border`, `height` and `type` (the label role unless you swap it, `overline` for capitals) its cells
inherit, and `variants.stripe.fill` is every other body row: zebra rows are a theme's to turn on,
and a theme that sets no stripe fill draws none. `table-cell` is a cell: `padding` (a list row's
`itemPaddingX`/`itemPaddingY` unless set) and the type keys, which set the body's cells (a header
cell is set in its row's type and colour); `borderStyle` with `borderSides: 'x'` rules the columns. Its borders collapse as a design's HTML table's do.

```json
{
  "components": {
    "table": { "fill": "surface", "border": "border" },
    "table-row": {
      "height": "32px",
      "hover": { "fill": "item-hover" },
      "variants": { "header": { "fill": "surface-sunken", "height": "28px", "type": "overline" } }
    },
    "table-cell": { "padding": "0 8px" }
  }
}
```

`docked-drawer`, the panel docked beside a page's content, is a surface: `fill`, `border` (on the
edge facing the content), `shadow` (over the content; none when it pushes the content aside),
`radius`, `padding`, `gap` and `glass`, and the theme's surface opacity, image and blur. It slides
on the theme's motion, `motion.durations['300']` and `motion.easings.standard`.

An explicit prop on an element still wins over all of this.

### Naming your own

A design has things WE has no word for: a colour it uses in several places, a kind of text, a kind of
button. Name them in the theme rather than bending a built-in name to mean them.

- **A colour.** A name in `roles` that is not a built-in role is a colour the theme adds:
  `"roles": { "textStrong": "#2e2848", "gutter": "#4d576a", "wash": "accent-50" }`. Its value is a
  colour, a ramp position or another role by name. A template writes the name, dashed, wherever it
  writes a role: `color: 'text-strong'`, `bg: 'wash'`, `border: '1px solid gutter'`, a gradient stop,
  a ring or a shadow. The theme can use it too, in a component's `fill`, a type role's `color` or a
  shadow. Stated as a role, it follows a `tone`. The light, dark and more-contrast blocks can set
  it. A named colour used as text is held to the body-text floor. A name cannot be a CSS colour
  word (`navy`) or a ramp position (`teal-400`), and cannot start with `gradient-`.
- **A type role.** Any other name in `typeStyles` takes the keys a built-in role takes:
  `"typeStyles": { "kicker": { "family": "Fraunces", "weight": 700, "color": "gutter" } }`. A
  template draws it as `we-text` with `variant: 'kicker'`, and a component's `"type": "kicker"` sets
  the component's words in it. A name cannot be a built-in role, one of
  `we-text`'s own variants (`display`, `subheading`, `ingress`, the heading scale), or a built-in role
  followed by a dash (`body-lg`).
- **A variant.** Any name under `components.<name>.variants` works on every component that takes a
  variant: `"button": { "variants": { "pill": { "radius": "pill", "fontWeight": "700" } } }`, and a
  template writes `variant: 'pill'`. A variant starts from the component's default look (a solid
  button, a soft badge, a solid divider, a body row) and overrides only the keys it sets. `we-link`,
  `we-switch`, `we-checkbox` and `we-radio` have no variants of their own and take the theme's, and a
  link's `size` reads `link.sizes`.

A name that no theme around an element declares draws nothing there. A colour is unset, a type role
leaves the text as it was, and a variant draws the component's default look. The template validator
flags a name that no theme in reach declares, and the theme check refuses a name that a template
could not write.

## 9. Only then, CSS

The last tier, for effects no setting should express — a clip-path, keyframes, scanlines. A theme's
`css` is sanitised before it is applied: `@import` and every `url()` that is not a `data:` URL are
removed, `@keyframes` are namespaced, and a space's theme is confined to the space's content.

- **Select by theme:** `[data-we-theme='name']`, never `html[data-we-theme='name']` — a scoped theme
  sets the attribute on a wrapper, not on `<html>`.
- **Target public parts only:** `we-button::part(base)`. `PUBLIC_PARTS` in
  `3-primitives/src/parts.ts` is the list, and it is versioned as API; anything else can change under
  you.
- **Read colours from roles:** `var(--we-role-accent-border)`, not a hex, so the CSS follows the
  theme's settings and a `tone`. The same holds in settings: a component colour or a type role's
  colour named as a role (`"fill": "accent"`) follows a `tone` on the element around it, and one
  written as a colour (`"fill": "#7c3aed"`) does not.
- **Never `!important` on a custom property.** A node's `theme` and a person's display preferences
  are applied inline, and `!important` in a stylesheet defeats them.

## Matching a design

To make WE look like a mockup, write a theme, not a template. Start from a draft:
`pnpm --filter @we/themes theme:from-tokens path/to/tokens.css` reads a stylesheet in WE's variable
names or shadcn's, and a `.json` path reads a DTCG token file. A design with no tokens is measured
into a `tokens.css` first. [Converting a Design](../../../docs/guides/converting-a-design.md) has
every route. The draft holds the design's roles, its type, its fonts and every scale step that
differs from WE's, and stderr lists what it could not take. It reads the tokens only: a length the
design's component CSS writes by hand is still yours to place, by the steps below.

In order:

1. **Colours.** The mockup's surfaces and text become role pins (`roles`), or a preset and a hue if
   they are close to one. Text it draws quieter than the floors can be pinned as drawn: the theme
   list will mark it, and Recommended accessibility will hold it to the floors for whoever needs that.
   Its links' underline (offset, thickness) is `linkUnderlineOffset` and `linkUnderlineThickness`.
   A colour it uses that no role means becomes a colour of the theme's own.
2. **Scales.** Its spacing, type sizes and radii become `scales` steps. Give each value the step a
   template would name for it: the step nearest it, using a half step where two values sit between
   whole ones.
3. **Names.** Its recurring spacing relationships become `linesGap`, `tightGap`, `relatedGap`,
   `peersGap`, `groupGap`, `regionGap`, and its insets `surfacePadding`, `itemPaddingX`/`Y`,
   `barPaddingX`/`Y` and `gutter`.
4. **Type roles.** Its text styles become `typeStyles`: `body`, `title`, `caption`, `label`, `control`,
   per size where its controls differ. A style none of them is becomes a type role of its own, and a
   kind of component the design draws becomes a variant (see [Naming your own](#naming-your-own)).
5. **Components.** Its control heights, paddings and corners become `components.<name>` and `sizes`.

The template then names components, names and steps, and holds lengths only for layout. A value the
template still has to write is a gap in the theme's vocabulary: log it rather than pinning it.

## Built-in themes

A built-in theme is a preset in `src/presets.ts` (`THEME_PRESETS`) and, when it needs effects, a
stylesheet in `src/<name>/index.css` imported by `src/index.css`. List it in `themeRegistry` in
`packages/app-shell/src/shared/registries/themeRegistry.ts` so the pickers offer it, and rebuild
with `pnpm --filter @we/themes build`.

**Pin roles in the preset, not in the CSS.** Everything reads the preset — including a space's theme
scoped to its content — while a `[data-we-theme]` rule only fires where that attribute is set. And
every role's default is written inline when a theme is applied, which outranks an attribute selector,
so a role declared only in CSS is overwritten by its own default. `builtInThemes.sanitise.test.ts`
holds the two in agreement where a preset states a role in both.

`roles` is the one setting that **merges** with a preset's rather than replacing it, so a theme can
pin one role on top of `dark` without losing the two it pins.

## Worked examples

**A quiet theme.** Narrow range, low saturation, no elevation, soft type:

```json
{
  "themeName": "light",
  "lightnessFloor": "8%",
  "lightnessCeiling": "96%",
  "saturation": 40,
  "neutralSaturation": 12,
  "palette": { "saturation": 45, "lightness": 6 },
  "shadowIntensity": "flat",
  "roles": { "surfaceRaised": "var(--we-role-surface)" },
  "typeStyles": { "heading": { "weight": 500 }, "overline": { "letterSpacing": "wide" } }
}
```

**A high-contrast theme.** Full range, heavier strokes, and a `contrast.more` block for the
colours that need it said differently:

```json
{
  "themeName": "black",
  "lightnessFloor": "0%",
  "lightnessCeiling": "100%",
  "borderWidth": "2px",
  "focusRingWidth": "3px",
  "typeStyles": { "body": { "weight": 500 }, "control": { "weight": 700 } },
  "contrast": { "more": { "roles": { "border": "var(--we-role-text)" } } }
}
```

**A glowing theme.** The accent as light: a glow on cards and dots, gradients on the page, a display
face carried in the theme:

```json
{
  "themeName": "dark",
  "accentHue": 300,
  "glowIntensity": "strong",
  "shadowIntensity": "flat",
  "surfaceImages": {
    "page": "radial-gradient(60% 50% at 15% 10%, oklch(70% 0.15 300 / 0.25), transparent), radial-gradient(50% 40% at 90% 80%, oklch(75% 0.12 220 / 0.2), transparent)"
  },
  "typeStyles": { "heading": { "family": "'Bricolage', var(--we-font-family)", "weight": 300 } },
  "components": { "card": { "shadow": "glow" } },
  "fontFaces": [{ "family": "Bricolage", "src": "data:font/woff2;base64,…" }]
}
```

## What a theme cannot do

It cannot fetch anything, reach the app's chrome from a space unless the person lets it, override a
person's display needs, or invent a component key. It can name its own colours, type roles and
variants (see [Naming your own](#naming-your-own)). Each limit is a
decision; the reasons and what to do instead are under "What is not possible" in
[`docs/architecture/theming.md`](../../../docs/architecture/theming.md).
