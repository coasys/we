/**
 * Panels — what a template can say about them, and when something should be one at all.
 *
 * Written down here because the capability does not exist until it reaches the generated context.
 * The globe was the cautionary case in this repo: a good layer protocol, no catalogue of layer names
 * in the context, and so no LLM could author a globe template until the catalogue was written.
 */
export const panels = `## Panels

A **panel** is a floating or docked surface the host places over a template's content: it can be
moved, resized, closed, and it survives navigation. A template declares which panels its interface
has and where each one starts, in \`meta.panels\`.

### When something should be a panel

**A region is a panel if any of these is true:**

- it must float over other content
- the reader must be able to move or resize it, and have that remembered
- it must be closable
- it must survive navigation
- it competes with other panels for a screen edge

**Otherwise it is ordinary layout** — \`Column\` / \`Row\` / \`Grid\`, in flow, inside the route,
arranged by its parent.

This matters more than it looks. A dashboard where nothing overlaps, nothing is dragged and nothing
persists position is a \`Grid\` of cards, and building it from panels instead gives something
busier, harder to read and worse on a phone. **Do not reach for a panel because somebody said the
word "panel"** — reach for one when a region needs to move, close, float or outlive the route.

### Declaring them

\`\`\`json
{
  "meta": {
    "name": "Workshop",
    "description": "…",
    "icon": "…",
    "panels": [
      { "id": "transcript", "module": "transcribe", "dock": "transcript", "snap": "left", "order": 0, "size": "sm", "grow": 1 },
      { "id": "notes", "node": { "type": "Column", "children": ["…"] }, "title": "Notes", "snap": "left", "order": 1, "grow": 0 },
      { "id": "inspector", "node": { "…": "…" }, "snap": "right", "size": "md" }
    ]
  }
}
\`\`\`

Two kinds of entry, one list:

- **\`module\`** places a panel a feature module already contributes, and opens it. The module still
  owns what is inside it.
- **\`node\`** supplies the content itself. Use \`title\` to name it in the titlebar.

| Field      | What it means                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------------- |
| \`id\`       | **Stable, and yours to choose.** Where the reader drags a panel is remembered per id.          |
| \`snap\`     | One of \`top-left\` \`top\` \`top-right\` \`left\` \`right\` \`bottom-left\` \`bottom\` \`bottom-right\`. |
| \`order\`    | Position *along* the edge among the panels sharing its lane — lower is nearer the start.       |
| \`band\`     | Which lane, counting inward from the edge. \`displace\` only. Absent means a lane of its own.    |
| \`size\`     | \`sm\` \`md\` \`lg\` \`full\`. The default way to size a panel — see "Sizes" below.                  |
| \`box\`      | \`{ width?, height? }\` in pixels — the box it opens at, when no named size is the right shape. |
| \`grow\`     | Share of the *spare* room in a lane, relative to lane-mates. Absent means 1; 0 pins a size.    |
| \`displace\` | Push the content aside instead of covering it. Edge snaps only — ignored on a corner.          |
| \`tab\`      | Position in a seat shared with others — entries with the same lane and \`order\` are tabs.      |
| \`home\`     | Start **in the template**, at the \`$panels\` outlet of this name. See "Home lanes" below.        |
| \`fixed\`    | Not promotable: no break-out grip, no drop can move it. For a section with no standalone value. |
| \`min\`      | \`{ width?, height? }\` in pixels — the smallest box the content is usable in. A fact, not a size.  |
| \`route\`    | Only while one of these segments is in the path — a segment or a list. Absent means every route. |
| \`open\`     | Whether to open it as well as place it. Absent means yes — see the warning below.               |

**\`open: false\` when a panel should wait for its moment.** Placing a \`module\` panel opens it as
well — through the host's own flag, or through the \`show\` action a module named when it owns
its panel's openness. That is not always wanted on entering a space: the call module's stage is
open while there is a call to watch, and declaring it without \`open: false\` would put an empty
stage over the content until somebody started one. The declaration still says where it lands.

### Sizes

**Positions are always named.** A template cannot see the viewport, and a coordinate it guessed is
wrong on a display it never ran on — that is what \`snap\`, \`order\` and \`grow\` are for.

**Reach for \`size\` first.** A named size is a card whose width comes from the host's table and
whose height is 16:9 of that, which is the right shape for most panels on every screen.

**\`box\` is for a panel with a shape of its own** — a legend that is tall and narrow, a strip of
faces that is wide and low. It is an opening bid in pixels, not a size the panel is held to:

- **The host clamps it** to the room there is, exactly as it does a named size, so a box too big
  for a laptop is capped rather than hung off the edge. A drag still beats it.
- **It is the whole panel**, titlebar and frame included — the same box \`min\` is measured against.
  Content that needs a given area adds the host's chrome (a 33px titlebar, a 1px border each side).
- **Either side may be left out.** A width alone keeps the 16:9 height derived from it; a height
  alone keeps the width \`size\` gives.
- **In a lane, \`grow\` still has the last word** along the edge: a box's height on a side edge is
  the base the lane divides, not a height the panel keeps.

\`\`\`json
{ "id": "key", "node": { "…": "…" }, "title": "Key", "snap": "top-right", "box": { "width": 252, "height": 545 } }
\`\`\`

### An edge is two axes

**\`band\` is how far inboard, \`order\` is how far along.** A **lane** is a band across the edge;
the panels sharing one divide it along its length. Between them the two numbers say everything an
edge can hold:

\`\`\`
 lanes of one panel each          one lane of two            a lane of one, then a lane of two
 ┌────┬────┬──────────┐    ┌─────────┬──────────┐     ┌────┬─────┬──────────┐
 │    │    │          │    │    A    │          │     │    │  B  │          │
 │ A  │ B  │ content  │    ├─────────┤ content  │     │ A  ├─────┤ content  │
 │    │    │          │    │    B    │          │     │    │  C  │          │
 └────┴────┴──────────┘    └─────────┴──────────┘     └────┴─────┴──────────┘
   band 0  band 1              band 0, order 0/1        band 0    band 1, order 0/1
\`\`\`

- **\`band\` is for panels that \`displace\`.** Two that name the same band are one sidebar cut into
  pieces: they share a width, meet flush, and cost the content that width **once**. Two that name
  different bands stack inward and cost it both.
- **Absent \`band\` means a lane of its own**, after every lane that named one. So a declaration that
  says nothing about lanes gets the old behaviour — panels stacking inward — rather than silently
  halving each other.
- **A floating panel has no band.** It takes no room, so there is nothing to be inboard of: every
  float on an edge already shares one lane, and \`order\` divides it. Two panels snapped \`left\`
  share the height, one above the other.

A lane divides by base size and \`grow\`: spare room goes out by grow ratio. "The transcript takes
most of the height and the panel under it keeps its own" is a large panel with \`grow\` and a small
one with \`grow: 0\`.

**Seats.** Two entries in one lane with the same explicit \`order\` share a seat: one shows, the rest
stack behind it as tabs, and the one showing carries a strip naming them all. \`tab\` orders the
strip. Absent \`order\` is a seat of its own, so nothing that never said \`order\` starts sharing.
A seat has **one size**: joining one means taking it, and resizing one member resizes all of them, so
reading along the strip never reshapes the panel.

A stack the reader drags into open space, or into a corner, stays a stack — it just stops being a
place and starts being a name, since there is no lane left to imply membership from. That is a
reader's doing and not something a template can declare: **declare seats with \`order\`, in a lane.**

Below 900px of window width nothing displaces and a floating lane becomes one seat — every member a
full-bleed sheet, tabbed, since two narrow cards over content leave nothing of either.

### Home lanes — sections that start in the template

Picture-in-picture, for any region of a page. A **home lane** is a lane in the template's own flow:
an outlet in the tree says where it is, and \`meta.panels\` entries say which sections start there.

\`\`\`json
{
  "meta": {
    "panels": [
      { "id": "feed",     "node": { "…": "…" }, "home": "main",  "order": 0, "fixed": true },
      { "id": "trending", "node": { "…": "…" }, "home": "right", "order": 0, "title": "Trending" },
      { "id": "people",   "node": { "…": "…" }, "home": "right", "order": 1, "title": "Who to follow" }
    ]
  },
  "type": "Row",
  "children": [
    { "type": "$panels", "props": { "lane": "left", "width": "280px" } },
    { "type": "$panels", "props": { "lane": "main", "flex": "1" } },
    { "type": "$panels", "props": { "lane": "right", "width": "320px", "accepts": "trending,people" } }
  ]
}
\`\`\`

A section renders inline, with no frame, indistinguishable from the layout around it — until the
reader hovers it, when a grip appears in its corner. Dragging the grip breaks the section out into
a panel under the pointer; clicking it breaks it out to its declared \`snap\`. It is then an
ordinary panel: it can be docked, folded, stacked, saved in a layout — and its position menu offers
"Return to page". While it is away the outlet shows a placeholder in its place with the same offer.

- **\`$panels\` is a layout node.** It takes \`lane\` (required), \`direction\` (\`column\` by default, or
  \`row\`), \`accepts\` (section ids it will take, comma-separated; empty means any), and the ordinary
  layout props — \`width\`, \`flex\`, \`minWidth\` — which is how a template holds room for an empty lane.
  \`resize: 'start'\` or \`'end'\` puts a drag handle on that edge — dragged as wide as the reader likes,
  short of leaving the rest of the row less than 360px; give \`maxWidth\` only where a lane must stay
  narrow — and \`foldEmpty: true\` folds the lane
  away while nothing in it is open — a lane that is only there while something is chosen.
  \`bg\` (a colour role) and \`borderLeft\` / \`borderRight\` paint the lane itself, behind whatever is in
  it — a sidebar as \`bg: 'chrome'\` with \`borderRight: '1px solid border'\`. Paint the lane rather
  than a section: a lane can hold panels the template does not draw, and a flush one paints nothing.
- **Any panel can live in a lane, not only one the template draws.** A \`module\` entry with \`home\`
  puts that module's panel there, and the host's own panels are named the same way —
  \`{ "id": "settings", "module": "shell", "home": "right" }\` places the space's settings, which the
  gear then opens beside the page rather than as a window on the edge. In a lane a panel is flush by
  default: no titlebar, no frame. One that does not draw its own heading gets a slim header with its
  name and its close; a template's own section draws its own.
- **How a panel is framed is a choice, wherever it is.** \`frame\` on an entry — \`'window'\` (a
  titlebar with its grip, menu and close), \`'flush'\` (part of the page, a grip and close in its corner
  on hover), or \`'none'\` — holds in a lane, on an edge and floating alike. \`frame\` on a \`$panels\`
  outlet sets that lane's default. An app template sets its window edges' default with
  \`meta.edges\`: \`{ "right": { "frame": "flush" } }\` makes the panels pushing the content aside on
  the right part of the app, as a sidebar is; it does not reach a card floating over the content.
- **A panel can be opened more than once.** \`viewState.openPanel('inspector', { recordId: … })\`
  opens another instance of a panel the template supplies, with its own inputs — an inspector per
  record, side by side or as tabs. Inside the node, \`panel.inputs\` is what it was opened with and
  \`panel.id\` which instance it is (for the declared panel itself the inputs are empty). It starts
  where the declaration says, so with an \`order\` it joins that place as a tab; opening the same
  inputs again brings that instance forward, and its close is \`viewState.closePanel(panel.id)\`.
- **Two sections with the same explicit \`order\` share one place, as tabs** — as panels in an edge's
  seat do. One shows, the one most recently opened or chosen, with a strip naming them all; \`tab\`
  orders the strip, else the order they are declared in. An inspector and the space's settings taking
  turns in one column is the case.
- **A section the template draws can start closed.** \`open: false\` on a \`node\` entry leaves it closed
  until \`viewState.openTemplatePanel(id)\` opens it — an inspector, opened when something is chosen
  and closed again with \`closeTemplatePanel\`. With \`foldEmpty\`, its lane folds while it is closed.
- **Reordering within a lane is arrangement, not editing.** Dragging one section above another
  rewrites \`order\` on the reader's placement; nothing touches the tree, and "Reset layout" restores
  the author's order. Dragging a section to another lane changes \`home\`; to an edge, \`snap\`.
- **A lane holds sections; a section does not hold a lane.** A \`$panels\` inside a panel's node is
  refused. Fixed depth is what keeps every position a few integers, which is what keeps a
  template's declaration a suggestion a drag can overrule.
- **Not every region should be a section.** The test is standalone value: would somebody want it
  beside a *different* page? Trending, yes; the compose box, no — say \`fixed: true\`, or leave it as
  ordinary layout. A template where every region grows a corner grip reads as a widget grid. And
  \`$each\` over collections is content, never lanes: a kanban's columns are data.
- **A lane is not a Column.** Reach for one when a region should be movable by the reader. Two
  Columns side by side that nobody will ever rearrange are two Columns.

### A page of the template, in a panel

\`$page\` draws the template's own routes at \`path\` (and \`query\`, an object of address parameters), under an address of its own, and belongs in a
panel's node (refused elsewhere — the template's own flow draws its routes with \`$routes\`). Inside
it \`navigation.params\`, \`segments\`, \`templateSegments\`, \`navigate\` and \`setParam\` are the page's:
a link moves the page and leaves the main view where it was, so several pages can sit open side by
side. \`navigation.spacePath\` is still the space's. The page opens at \`path\` each time its panel is
opened; where it had got to is not kept.

\`\`\`json
{ "id": "page", "closable": true, "snap": "right",
  "node": { "type": "$page", "props": { "path": { "$": "panel.inputs.path" } } }, "title": { "$": "panel.inputs.title" } }
\`\`\`

\`viewState.dragPanel(panelId, inputs, pointer)\` takes such a panel out by the live pointer. Nothing is
opened while the pointer is held: the snap guides and an outline of the panel show where it would go,
as when a tab is torn out of a stack, and the instance is opened at the snap point or lane edge under
the pointer when it is released there. A release over none, or a cancelled pointer, opens nothing. An
instance already open with the same inputs is moved instead, never opened a second time. It is for the
drag of something in the page — \`we-tree\`'s \`onRowDrag\`, whose \`event.detail\` has \`clientX\`,
\`clientY\` and \`pointerId\` — and works only inside the gesture that began it. It answers once the
pointer is let go, with the instance's dock id, or '' where nothing opened; \`onSuccess\` can act on that.
\`viewState.revealPanel(panelId, inputs)\` brings forward the instance open with those inputs and answers
its id, or answers '' and does nothing where there is none: one page in one place.

### Placing a module's own pieces

A module publishes **named parts** and composes its own panel out of them, so an interface that
wants them arranged differently places the pieces rather than copying them:

\`\`\`json
{ "type": "$part", "props": { "id": "transcribe.transcriptFeed" } }
\`\`\`

\`subject\` points a part at a different record from the one its module is about — a transcript feed
over a call somebody opened from a link rather than the one being recorded:

\`\`\`json
{ "type": "$part", "props": { "id": "transcribe.transcriptFeed", "subject": { "$": "navigation.params.call" } } }
\`\`\`

Some parts draw one thing out of a list — a call tile draws one participant, a poll card one poll —
and read it under a name the list binds. The module lists those as what a part **needs** (see Feature
Modules). Place such a part inside an \`$each\` that binds the name, or give it with \`inputs\`:

\`\`\`json
{ "type": "$part", "props": { "id": "call.tile", "inputs": { "tile": { "$": "first(modules.call.tiles)" } } } }
\`\`\`

A part whose module is not here — not in this build, turned off by the person, or off in the space —
draws a small marker in its place, which says why and links to the setting that turns it back on. Do
not leave room for it or design around it: it is the size of a control, whatever the part would have
been. Declare the modules a template places
parts from in \`meta.requires.modules\`. Placing the module's *whole* panel is still
\`{ "module": "<id>" }\` in \`meta.panels\`; parts are for building something else out of it.

**Supplying a module's panel yourself.** A \`meta.panels\` entry carrying **both** \`module\` and
\`node\` means "that module's panel, arranged here": the module goes on deciding whether the surface
is up and how big it is, and the entry decides what is inside. Without it, an interface that wrote
its own version got *two* panels — the module opens its own when its state says so, and it had no
way to know somebody else was already showing it.

### It is a suggestion, not a setting

\`meta.panels\` is the middle rung of three. Whatever the reader last dragged a panel to wins; then
the template's declaration; then the module's own opening bid. The declaration is resolved live and
never written, so switching template or section is non-destructive.

A shell that routes itself — every showcase template does — scopes a declaration with \`route\`
instead, since it has no sections to hang one on. \`route\` says **whether**, never **where**: a
panel that changed position from one page to the next would work until the reader dragged it once,
since a stored placement is keyed by template and panel rather than by route and outranks every
declaration. A page that genuinely needs its own arrangement wants to be a view.

A **section** (\`meta.role: 'view'\`) may declare panels too, and should when the layout is about
that section rather than the whole interface — a graph wants a transcript beside it and an inbox
does not. The shell's declaration wins on a collision of \`id\`.

### Fixed chrome

If a shell pins its own bar or nav strip over the content, declare the band it occupies so floating
panels clear it:

\`\`\`json
{ "meta": { "chromeReserve": { "top": 56, "width": 420 } } }
\`\`\`

Report the height it has when **collapsed**. Chrome that grows as somebody opens a disclosure would
otherwise shove a floating panel down the screen mid-read.`;
