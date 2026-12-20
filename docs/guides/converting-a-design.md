# Converting a Design

A design, whether it arrives as HTML and CSS, a token file, a Figma export or a screenshot, becomes
two things in WE: a **theme**, which holds everything about how it looks, and a **template**, which
holds only what goes where. This guide is the route from one to the other, and the checks that tell
you when a value has landed on the wrong side.

## The split

| Goes in the theme                                      | Goes in the template                             |
| ------------------------------------------------------ | ------------------------------------------------ |
| Colours, as role pins                                  | Which components, in what order                  |
| Spacing, type and radius scale steps                   | Rows, columns, grids and their tracks            |
| The families (`peersGap`, `itemPaddingX`, `gutter`, …) | Which family a layout uses (`gap: 'peers'`)      |
| Type styles: `body`, `title`, `caption`, `label`, …    | Which type role a piece of text takes            |
| Component heights, paddings, corners, fills, per size  | Which component size a control takes             |
| Fonts, embedded as `data:` URLs                        | Lengths that only describe layout (a rail width) |

A template that writes a colour, a font size or a padding is drawing the look itself, so the next
theme cannot change it. When a template has to write one because the theme has no word for it, that
is a gap in the theme's vocabulary: log it rather than pinning the value.

## 1. Get a draft theme

Pick the path that matches what the design gives you. Each prints a theme as JSON on stdout and, on
stderr, one line for each thing it could not take and why.

**A `tokens.css` in WE's variable names**, such as one written for WE or exported from a WE theme:

```sh
pnpm -s --filter @we/themes theme:from-tokens path/to/tokens.css > theme.json
```

It reads light and dark blocks (`[data-mode]`, `[data-theme]`, `.dark`/`.light`, and
`prefers-color-scheme`), every theme setting by its variable, the type roles
(`--we-type-<role>-<key>`), and every scale step that differs from WE's.

**A shadcn stylesheet** (`--background`, `--primary`, `--radius`, …). The same command tells it
apart by the names it uses, and maps each shadcn colour to the WE role that plays its part:
`--card` to `surface`, `--muted` to `surface-sunken`, `--ring` to `focus`, and so on. `--radius`
becomes the control and surface corners.

**A DTCG token file** (`.json`, the W3C Design Tokens format, as Figma's Tokens Studio and Style
Dictionary write it). Aliases (`{color.primary}`) are resolved; a second file is the other mode:

```sh
pnpm -s --filter @we/themes theme:from-tokens light.json --dark dark.json > theme.json
```

**A page in HTML and CSS with no tokens at all.** Measure what it draws first, then read that:

```sh
node apps/we-preview/scripts/design-tokens.mjs path/to/design.html --width 1440 --shot design.png > tokens.css
pnpm -s --filter @we/themes theme:from-tokens tokens.css > theme.json
```

It opens the page and counts what it sees: fills by area, text colours by characters, a button's
fill, the faces, the corners, and the room it keeps restating for one job: lines of words, an icon
and its words, a row, a column, a card's inset, a list row's, a header's, the page's sides. Each
becomes the family a template names (`peersGap`, `itemPaddingX`, `gutter`), taken only where the
design shows it twice. Column gaps between groups and regions look alike from outside, so they are
listed, not named. It names each as the WE variable it is used as, and prints what it counted on
stderr, so a wrong guess is one line of `tokens.css` to correct. `--shot` photographs the
page at the size and scale the preview renders at, for the comparison in step 4.

**A screenshot.** Nothing reads one into a theme; measure it instead. `measure.mjs` gives its
palette and its column widths, calibrated to CSS pixels by one width you know:

```sh
node apps/we-preview/scripts/measure.mjs ~/ref/design.png --row 0.5 --calibrate 72
```

**Fonts.** An `@font-face` whose file sits beside the stylesheet is embedded as a `data:` URL, so the
theme carries the design's own type. A face fetched from elsewhere is reported, not fetched: download
it beside the stylesheet and run again.

## 2. Finish the theme by hand

A reader takes the tokens, not the component CSS. Lengths the design's components write by hand are
still yours to place. Work through them in the order
[Matching a design](../../packages/design-system/2-themes/THEME_AUTHORING.md#matching-a-design)
gives: colours, scales, names, type roles, then components and sizes.

### Naming your own

When the design has something WE has no name for, name it in the theme. Do not stretch the nearest
built-in name to cover it. Three kinds of thing can be named
([Naming your own](../../packages/design-system/2-themes/THEME_AUTHORING.md#naming-your-own) has the
rules):

- **A colour the design reuses** goes in `roles` under a name of its own, such as
  `"roles": { "textStrong": "#2e2848", "gutter": "#4d576a" }`. The template then writes
  `color: 'text-strong'` and `border: '1px solid gutter'`. Without a name, the colour would have to
  borrow a built-in role that means something else, or be written as a hex value in every place.
- **A kind of text** goes in `typeStyles`, such as
  `"typeStyles": { "kicker": { "weight": 700, "textTransform": "uppercase" } }`. The template writes
  `we-text` with `variant: 'kicker'`. Keep a built-in role for text that really is that role.
- **A kind of component** goes under `components.<name>.variants`, on any component that takes a
  variant. For example, `"button": { "variants": { "pill": { "radius": "pill" } } }` is written as
  `variant: 'pill'`. A variant starts from the component's default look, so give it only the keys
  that differ.

The validator warns when a template uses a name that no theme in reach declares, so a name added to
the template but forgotten in the theme gets flagged.

## 3. Write the template

Lay the page out with design-system components and props, naming steps, named gaps, type roles and
component sizes. Leave the look out of it; if the result looks wrong, the fix is almost always in the
theme.

A design that leaves `line-height` at `normal` (most do, for headings and buttons) means the face's
own leading. Write it `lineHeight: 'font'`: WE's token `'normal'` is 1.5, and a measured pixel leading
holds only for the face it was measured in.

Things that surprise a first conversion:

- **Spacing that comes with a component.** A `Card` takes its padding, its corners and the gap
  between its children from the theme (`surfacePadding`, `surfaceRadius`, `surfaceGap`). Set those
  to the design's card rather than wrapping the card's children in a `Column` with its own gap, or
  the two add up. A `we-text` set as a `p` keeps `paragraphSpacing` under it, so a gapped column of
  paragraphs spaces them twice: let either the gap or `paragraphSpacing` do it, not both.
- **Which borders go where.** A border that belongs to a component's look (a card's edge, a field's
  outline, a table's row rules) is a theme key on that component. A rule that divides the page's own
  regions (a sidebar's edge, a line between two columns of a layout) is layout, and goes on the box
  in the template, with a colour role (`borderColor: 'border'`) and the theme's border width.
- **Slots.** A component with named slots takes a child that says which slot it fills:
  `{ "type": "…", "slot": "actions" }` on the child, not a prop on the parent.
- **Inline SVG.** An icon or SVG sitting in a line of text rests on the baseline and leaves the
  descender's room under it, a few pixels the design did not have. Put it in a `Row` with
  `alignItems: 'center'` beside its words, so it sits in a box of its own height.
- **Charts and drawn shapes.** A chart with data is a `VisChart`. A fixed drawing (a sparkline, a
  logo mark, a decorative blob) is a `we-shape`, whose marks are paths, circles and rectangles in
  the shape's own coordinates with colours taken from roles. Copy the design's path data into the
  marks; keep its colours as roles so a theme can recolour it.
- **Tables.** A `<table>` is a `we-table` of `we-table-row`s of `we-table-cell`s, not a column of
  grids: its borders collapse as the design's do and its columns line up by themselves. The header
  row is `variant: 'header'`, a number's cell `numeric: true`, the chosen row `selected`, and the
  body rows one `$each` whose child is a row. Column widths are the template's
  (`columns: ['30px', 'auto', '120px']`); the row height, the cell padding, the header's fill and
  type, the row rules, stripes and hover are the theme's, under `table`, `table-row` and
  `table-cell`. A cell spans one column, so a message across the whole table goes outside it.
- **Side panels.** An inspector or details panel docked to an edge of the page, with nothing dimmed
  behind it, is a `we-docked-drawer`, not an absolutely placed `Column`: `side`, `open`, and
  `mode: 'overlay'` over the content's edge (in a `position: 'relative'` box) or `mode: 'push'`
  beside it (in a `Row`), its width the template's. Its fill, inner border and shadow are the
  theme's.
- **A line between every row.** A list with a rule between its items is `dividers: true` on the
  `Row`, `Column` or `Card` holding them, not a `we-divider` between each pair or a `borderBottom`
  on each child, which a `$each` cannot leave off the last. The line is the theme's
  `components.divider`; `dividers: 'dashed'`, `'dotted'` or `'double'` draws it that way, a divider
  variant the theme names (`dividers: 'hairline'`) draws that one, and a design's double rule
  (`border-bottom: 3px double`) is `we-divider variant: 'double'` or a theme's
  `borderStyle: 'double'`.
- **Rows in a list or a nav.** A row with rounded corners that holds words and an icon, not a
  button, is `r: 'item'`, with the design's corner as the theme's `itemRadius`. `r: 'control'` is
  for a box holding something to press, and the validator warns on a row that holds nothing.
- **Kinds of toggle.** A round to-do checkbox or a compact switch is `variant: '<name>'` on the
  `we-checkbox`, `we-radio` or `we-switch`, and the theme's `components.<name>.variants.<name>`
  carries its keys and its `parts` (`"parts": { "control": { "radius": "50%" } }`).
- **Faces in a row.** An `AvatarStack` overlaps its faces by the theme's `avatar-stack.gap` (a
  negative length), and each person in `avatars` may carry their own `bg`, `color` and `tone`.
- **Kinds of card, or of any component.** A design with a stat tile, a feature card and a plain card
  has three looks for one component. Name them in the theme under `components.card.variants` and
  write `{ "type": "Card", "props": { "variant": "stat" } }`. Sizes go under `components.card.sizes`,
  and a variant's own sizes under `components.card.variants.<name>.sizes`.
  A pill button, a quiet link and a ruled divider work the same way under their own component.
- **An invalid field.** A field showing an error is `invalid` (or `aria-invalid="true"`), or sits in
  a `we-form-field` with an `error`. How it looks is the theme's to say, under
  `components.input.invalid` and the same key on textarea, number input and select.
- **Checked rows apart from the open one.** Rows ticked for a bulk action are `checked` on a
  `we-table-row`, drawn in the `checked` and `onChecked` roles (and `components.table-row.checked`);
  the one open beside the table is `selected`.
- **Dark bands.** Secondary words on a `bg: 'surface-inverse'` box are `color: 'on-inverse-muted'`;
  a field inside one is drawn from the theme's `fieldInverse` roles without a prop.
- **Words the vocabulary now has.** Italic is `fontStyle: 'italic'` on a type role or a component;
  a second kind of label or meta line is the `eyebrow` and `footnote` roles (`we-text variant:
'eyebrow'`), and any further kind is a type role of the theme's own; a shadow cast off one side is `shadow: 'left'`, `'right'`, `'top'` or `'bottom'`, and
  `xs` and `xxl` sit either end of the steps; a design's own gradient is named in the theme's
  `gradients` (`"headline": "linear-gradient(100deg, teal-400, purple-600)"`) and drawn by
  `bg: 'gradient-headline'`; a blockquote ruled on top is `blockquote: { borderSides: 'top' }`; a
  struck-through title is a type role's `textDecoration: 'line-through'`; a field's placeholder is
  the `placeholder` role; a count badge's least width is `components.badge.minWidth`; a dot under
  10px is a `we-shape` or `we-icon` size step (`'200'` is 8px).
  A theme colour given as a role (`"fill": "accent"`) follows a `tone` on the box around it.

## 4. Compare, and repeat

A fixture names the template, carries the theme and fills the space with sample content (see
[`packages/templates/fixtures/src/types.ts`](../../packages/templates/fixtures/src/types.ts)). Render
it beside the design:

```sh
pnpm --filter @we/app-preview shoot -- --fixture <name> --target path/to/design.png
```

`--target` composites the design beside the render in one image and samples both palettes to hex.

When the fixture carries the design's own content, the two should match pixel for pixel, so add
`--diff`. It needs a target captured at the same width and scale (`design-tokens.mjs --shot` makes
one), prints how many pixels differ and where, and writes the render with each differing pixel in
magenta. Change the theme, shoot again, until the count stops falling; what remains is either
content or something the theme cannot yet say, and the second is worth logging.

A screen that is not a space, such as a landing page, an account page or a single dashboard, needs
no fixture. Build the preview first (`pnpm --filter @we/app-preview build`), since `we-render` serves
its build. Put the theme on the template's root node (`"theme": { … }`) and render the template
alone, then diff the two pictures:

```sh
node packages/cli/dist/we-render.js path/to/template.json --bare -o render.png
node apps/we-preview/scripts/diff-shots.mjs render.png design.png
```

`diff-shots.mjs` exits 1 while any pixel differs, so a script can stop on a regression.

## Worked conversions

[`apps/we-preview/conversions/`](../../apps/we-preview/conversions/) holds designs converted this
way, one folder each: `design.html` as it arrived, `theme.json` with its whole look, `template.json`
with its layout alone, and `conversion.json` recording the viewport, how many pixels still differ,
the region they fall in and why each one remains. A new kind of design is worth adding there; read
one of them first for the shape of a finished conversion.

```sh
pnpm --filter @we/app-preview build
pnpm --filter @we/app-preview check:conversions [name…]
```

The check photographs each design, renders its template under its theme and diffs the two. An animated design is photographed at rest, its animations off, since the render is photographed once its motion has settled. It fails
when a conversion differs by more pixels than it was recorded at, or anywhere outside the recorded
region, so a change to the design system that moves a converted design shows up. Run it after a
change to a primitive, the theme engine or the tokens. Fonts rasterise differently between machines,
so it is a local check, not a CI one.

## The checks

These fail when a value is on the wrong side, so a converted design stays convertible:

- **The theme validator** (`themeProblems`, run on every saved theme) reports a value it would drop:
  a colour that is not one, a length that is not a step, a `url()` that would fetch.
- **`pnpm audit:literals`** counts colours, font sizes and paddings written in templates. It gates
  CI, so a template that adds one fails until the value moves to the theme.
- **`pnpm audit:families`** reports a step where a family names the job (`gap: '300'` where
  `peers` fits). Use the name, or pin the step with `/* pinned: reason */` before the prop.
- **`pnpm audit:roles`** reports a template colour that names a scale position where a role belongs,
  since a scale position cannot follow a theme's pinned roles.
- **`pnpm audit:surfaces`** reports a sunken surface placed on a ground it cannot be seen against.
- **Accessibility.** A theme may draw text quieter than the recommended floors, or mark links by a
  colour under 3:1 against their words. The theme list marks one that does, and the Recommended
  accessibility preference holds it to the floors and underlines links in running text.
