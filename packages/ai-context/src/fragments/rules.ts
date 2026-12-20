/**
 * Rules fragment — constraints and best practices for schema generation.
 *
 * Hand-maintained: update when new rules are established.
 */
export const rules = `
## Rules & Best Practices

- Always use the correct prop names and value types for each component.
- Never use null as a value in any children array. Only use valid schema nodes or strings.
- Each item in a children array must be either a valid schema node object or a string.
- **The theme owns the look; a template owns the layout.** For any size, space, corner or type value, take the first of these that fits:
  1. **A component** that already draws the thing, sized with its \`size\` prop: a read-only \`we-input\` for a value shown as a field, \`we-icon-tile\` for a glyph on a tinted square, \`we-badge\` for a pill, \`we-avatar\`. Never pin a component's \`height\` or \`width\`: a theme sizes each component per size.
  2. **A name** that says what the value is for: \`gap: 'lines' | 'tight' | 'related' | 'peers' | 'group' | 'region'\` (how closely things belong, in a row or a column alike: lines of one text block; the parts of one thing, an icon and its words; things read together, a row's avatar, name and time; the members of a set, a list's rows or a toolbar's buttons; groups of those; a page's major blocks), \`p: 'surface' | 'item' | 'bar'\` (inside a card or panel; a list row or menu item; a toolbar or header strip), \`px: 'gutter'\` (a page's side margins), \`r: 'control' | 'surface' | 'item'\` (a box holding something to press; a sheet or anything inset in one; a list or nav row), and \`we-text\` variants (\`title\`, \`caption\`, \`label\`, \`overline\`, \`code\`).
  3. **A scale step**, only where no name says the job: \`gap: '250'\`, \`fontSize: '150'\`, \`r: '350'\`. Each theme gives each step its own value, so a step is not a fixed number of pixels. There are half steps for values between the whole ones: space 50 to 950, type 50 to 350. An icon's or avatar's \`size\` is a name (\`xs\`…\`xxl\`) or a step of the size scale, where 100 is 4px by default: \`size: '450'\` (18px), \`'1050'\` (42px), every pixel from \`'250'\` to \`'600'\`. \`we-icon size: 'text'\` is the size of the words around it. A weight is a step too (\`fontWeight: '600'\` or \`'semibold'\`, never a number), and a face is the theme's: \`fontFamily: 'base' | 'heading' | 'mono'\`. Opacity, borders wider than a hairline, shadows and transition durations are the theme's as well: use a role colour, \`shadow: 'md'\`, a component's own states.
  4. **A literal length**, only for layout: a pane's width, a percentage, \`fr\`, an aspect ratio.
  A look value written out (a length on padding, margin, gap, corners or type; a weight off the scale; a font stack; an opacity; a thick border; a shadow; a duration; the same in \`styles\`) is a piece of one design that no theme can reach; \`pnpm audit:literals\` reports it. A step a name fits (\`gap: '300'\` where it is \`stack\`) is reported by \`pnpm audit:families\`; a step that must stay one carries its reason, \`/* pinned: centres the glyph */ gap: '100'\`. To match a mockup, put its values in a theme (see \`THEME_AUTHORING.md\`, "Matching a design"), not on the nodes.
- Use the styles prop only for CSS no prop covers.
- Use hoverProps for hover state overrides, activeProps for pressed state, focusProps for keyboard-focus state. To show or change something when its row or card is hovered (not itself), mark the row \`hoverGroup: true\` and give the thing \`groupHoverProps\`. For the chosen item of a list or nav, set \`current\` (an expression) rather than switching \`bg\`/\`color\` in ternaries: the theme draws chosen. Supported on @we/primitives (we-text, we-button, etc.) and layout components (Column, Row). focusProps fires on \`:focus-visible\` (keyboard), not on mouse click. Do not add a focus ring by hand — \`we-button\` and \`we-input\` already have one, in the \`focus\` role, which a \`tone\` re-points and a theme's \`focusRingWidth\` thickens.
- Use expressions ({ "$": "…" }) for anything computed and handler tokens ($invoke, $setLocal, …) for anything that happens on an event; a plain string is always text.
- Nest components using children or slots as needed.
- For routes, use the routes array with path and child nodes.
- Do not invent new components or props — use only those listed in the component registry.
- Do not set props to their default/inherited values — omit them. fontSize and fontWeight inherit from parents (~16px / normal), so only set them when you need a different value.
- Omit empty \`props\` and \`children\` — both are optional. Do not write \`props: {}\` or \`children: []\`.
- Do not use \`as const\` on schema node \`type\` fields — \`SchemaNode.type\` is \`string\`, so it is never needed.
- For icon-only buttons, nest a \`we-icon\` child inside \`we-button\` rather than using a \`text\` prop with a Unicode character. **Omit the \`size\` prop on \`we-icon\` when nesting inside sized primitives** (\`we-button\`, \`we-input\`, \`we-badge\`, \`we-textarea\`) — these components auto-size nested icons via \`--we-context-icon-size\` (xs→12px, sm→16px, md→24px, lg→32px, xl→40px). Only set an explicit icon \`size\` if you need to override the automatic sizing. Example: \`{ type: 'we-button', props: { variant: 'ghost', size: 'sm' }, children: [{ type: 'we-icon', props: { name: 'x' } }] }\`.
- NEVER pass a bare pixel count like "16" as a size or dimension prop: on a scale prop it names a step that does not exist, and on a size it is not valid CSS. Always check the component's declared prop type: if it's a string union, use one of the listed values; for a spacing, corner or type prop use a name or a step (above); a literal with a unit (\`'240px'\`, \`'40%'\`) is for layout only.
- For interactive list items and selectable options, use \`we-button\` with variant switching (e.g., \`soft\` when selected, \`ghost\` when not) instead of manually styling \`Row\` with cursor, bg, and onClick. Buttons provide hover, focus, and active states for free.
- To make a block of content clickable **without any button appearance**, use \`we-button\` with \`variant: 'bare'\` — never a \`Column\`/\`Row\` with an \`onClick\`. \`bare\` is the appearance-free variant: no background, no hover, no padding, no radius, inherited colour — but still a real \`<button>\`, so it keeps keyboard activation, the \`disabled\` prop, and the accessibility role that a clickable \`Column\` silently loses. Do not use \`ghost\` for this: ghost's hover background is deliberate, and it paints a rectangle over content that supplies its own affordance. Example: \`{ type: 'we-button', props: { variant: 'bare', disabled: { $: 'someStore.busy' }, onClick }, children: [{ type: 'Column', props: { gap: '100', ax: 'center' }, children: [...] }] }\`.
- For card-like layouts, compose from \`Column\` with DS props, using names for the theme to size: \`{ bg: 'surface', r: 'surface', p: 'surface', gap: 'peers', border: '1px solid border' }\`.
- When rendering lists of similar items (posts, cards, users, etc.), ALWAYS use \`$each\` with a single template child — never duplicate the same node structure multiple times. Use literal arrays in \`items\` for static data, or a store read/\`$query\` for dynamic data.
- Records compared field by field (users, accounts, invoices) are a table: \`we-table\` > \`we-table-row\` > \`we-table-cell\`, never a \`Column\` of \`Grid\` rows. The first row takes \`variant: 'header'\`; the body rows are one \`$each\` whose single child is a \`we-table-row\` (mark the chosen one \`selected\`); a cell holding a number takes \`numeric: true\`. Column widths go on the table (\`columns: ['32px', 'auto', '120px']\`); row height, cell padding, the header's look, row rules, stripes and hover are the theme's, so set none of them on the nodes.
- A details or inspector panel docked to an edge of a page, with nothing dimmed behind it, is a \`we-docked-drawer\` (\`side\`, \`open\`, \`width\`, \`label\`, and \`onClose\` to close it), not an absolutely placed \`Column\`. \`mode: 'overlay'\` lays it over the content's edge inside a \`position: 'relative'\` box; \`mode: 'push'\` puts it beside the content in a \`Row\`. A dialog that must be answered before anything else is \`we-modal\`.
- All schemas must be valid JSON with property names and string values in double quotes.
- The meta property at the root is required: { "meta": { "name": "...", "description": "...", "icon": "..." } }
- Always set \`bg: 'page'\` on root-level schema nodes (templates, pages). Without a background, dark mode renders white. Use the role, not \`neutral-50\`: the role is what a theme redefines, and a theme that wants a page darker than its cards cannot say so through a scale position.
- Colour every \`bg\`, \`color\` and border with a **semantic role** — \`surface\`, \`text-muted\`, \`border\`, \`accent-text\`, \`danger-text\` — rather than a scale position. See "Semantic Colour Roles" in the Design System Props section for the full table and what each is for. Scale positions are for palettes (a graph's node colours by category, a chart series), not for meanings.
- Use \`we-text\`'s \`loading\` prop for text bound to data that has not arrived — never a hand-authored \`$if\` + \`we-skeleton\` beside it. A separate placeholder needs a height nobody can derive from the schema, and any value you measure drifts the moment a theme changes \`fontScale\` or the type scale. \`we-text\` sizes its own placeholder from the line it would occupy, so it stays right. Set \`loadingWidth\` (default \`'100%'\`) for the one thing the element cannot infer: how wide the absent text would have been.
- An empty \`we-text\` already reserves one line, so text that simply arrives late does not shift the layout even without \`loading\`. Only \`inline\` text still collapses, which is correct for a run inside a sentence.
- Distinguish "not loaded yet" from "loaded and empty" when the difference is visible. A condition like \`{ $: 'spaceSettings.currentSpace.description' }\` is falsy in both cases, so an \`else\` branch saying "No description" asserts it about a space that has not arrived. Test the container first (\`currentSpace\`), then its field.
- Prefer intrinsic sizing to a fixed pixel width. A wrapping \`Row\` whose children carry \`flex: '1'\` and \`minWidth: '0'\`, or a \`Grid\` with \`minChildWidth\`, adapts at every width rather than at three thresholds and cannot overflow a narrow surface. An unconditional \`minWidth: '500px'\` inside a non-wrapping row pushes the whole route sideways on a phone or in a docked panel. Where the layout must genuinely change its mind rather than merely stretch, reach for \`mdUpProps\` — and write the narrow value at base, since every tier is min-width.
- A set of same-shaped things filling a box — video tiles, a photo wall, a board of cards — wants \`Grid\` with \`childAspect: '16 / 9'\`, which solves for the arrangement that makes them largest in the box it is given. \`columns\` is fixed and letterboxes; \`minChildWidth\` uses width alone and gives columns of postage stamps in a tall box.
- Size a template root with \`minHeight\`, never \`height\`. \`height: '100%'\` makes the root exactly as tall as the viewport, so a route with more content than that overflows the *box* — and the root's background stops at the fold while the content keeps scrolling. \`minHeight: '100%'\` fills the viewport when a route is short and grows when it is long, which is what a page background needs. The same applies to \`'100vh'\` — and prefer \`'100dvh'\` to \`'100vh'\` anywhere a full-viewport height is meant: on a phone the address bar makes \`vh\` taller than what is actually visible, so the last rows of the page sit under the browser chrome. Identical on a desktop.

Most @we/primitives inherit all Design System Props (layout, visual, flex, typography, state).
Some layout-only primitives (we-avatar, we-icon, we-image, we-animated-icon, etc.) only accept Layout props — see the Design System Props section for the full list.

Native HTML elements (lowercase tags render directly without registry entries):
- Layout: div, section, article, aside, main, nav, header, footer
- Text: p, span, h1-h6, pre, code, blockquote
- Lists: ul, ol, li
- Forms: form, input, button, label, select, textarea
- Media: img, video, audio, canvas, figure, figcaption
- Other: a, table, tr, td, th, details, summary, dialog

A we- name is the design system's: one it does not define draws a dashed "Unknown element" box in
its place, as an unknown component does, and the validator reports it. Copy primitive names from the
Component Registry rather than guessing one. A custom element under any other prefix is a library's,
which a deployment adds to its seed's elements list.

Only elements that display, group or take input may be mounted; the full list is
TEMPLATE_HTML_ELEMENTS in @we/schema-shared. Anything else renders nothing and the validator reports
it — script, style, link, meta, base, iframe, object, embed, template, svg among them, because each
runs code, loads something into the page or makes a document of its own. For an embedded page use
we-iframe; for formatted markup use we-html or we-markdown.

A URL prop (href, src, action, poster and the like) may not hold a javascript: URL, or a data: URL
other than an image, audio or video — it is dropped, whether written out or built by an expression.
srcdoc is dropped everywhere, and a lowercase on… prop such as onerror is dropped from a native
element: handlers are written onError and hold a handler token, never a string.

### Icon Names (Phosphor Icons)

we-icon uses **Phosphor Icons** (v2.1). Do NOT use Heroicons, Material, or FontAwesome names.
Phosphor names are lowercase-kebab-case. The \`weight\` prop controls style: "regular" (default), "bold", "fill", "light", "thin", "duotone".

Common Phosphor icon names (use these, NOT Heroicons equivalents):
- Navigation: house, arrow-left, arrow-right, caret-left, caret-right, caret-down, caret-up, arrows-clockwise
- Actions: plus, minus, x, check, pencil-simple, trash, copy, download, upload, share, link, magnifying-glass, funnel, sliders-horizontal
- Communication: chat-circle, chat-dots, envelope-simple, paper-plane-tilt, bell, megaphone
- Social: heart, thumbs-up, thumbs-down, star, share-network, users, user, user-plus
- Media: image, camera, play, pause, stop, microphone, speaker-high, video-camera
- Files: file, file-text, folder, folder-open, clipboard-text, note
- UI: list, squares-four, gear, dots-three, dots-three-vertical, warning, info, question, check-circle, x-circle, eye, eye-slash
- Misc: lightning, rocket, globe, map-pin, calendar, clock, tag, bookmark, flag, lock, shield-check

WRONG icon names (Heroicons/Material — do NOT use):
- "chat-bubble-left" → use "chat-circle"
- "chevron-right" → use "caret-right"
- "cog" / "settings" → use "gear"
- "trash-can" → use "trash"
- "magnifying-glass-circle" → use "magnifying-glass"
- "home" → use "house"
- "favorite" → use "heart"
- "delete" → use "trash"
- "search" → use "magnifying-glass"
- "close" → use "x"
- "menu" → use "list"

## Schema Validation

Validation catches:
- Unknown component types (typos, missing registry entries)
- A \`$ref\` naming no definition in the root's \`$defs\`, or a definition that contains itself
- Children on \`$if\` (it draws \`then\` or \`else\`), and a \`$slot\` in a template (it is module chrome only)
- Invalid or misspelled props (with "did you mean?" suggestions)
- Prop type mismatches (e.g., number where string expected)
- Missing required \`meta\` field on root TemplateSchema nodes
- \`$routes\` outlet without a \`routes\` array on an ancestor
- Orphan \`local.*\` reads / \`$setLocal\` writes without a \`$localState\` ancestor, and references in the old string spelling (\`'$item.name'\`)
- DS layer consistency (mixing props from layers the component doesn't support)
`;
