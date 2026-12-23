# Coasys calm

The Coasys app with one bar across the top and a space drawn as its canvas, with panels over it. It
is built beside `coasys` and `coasys-next` (`seeds/coasys.seed.json`), chosen in the app picker as
"Coasys calm", and changes neither. Its brand, sign-in, first run, base screens, conversation DNA and
record types are `coasys`'s, imported rather than copied, so a space set up by any of them holds one
`ActionItem`. The bundle is `bundles/coasys-calm.bundle.json`, a build output.

Open it in the preview with `?fixture=coasys-calm&app=coasys-calm--app`.

| File                     | What it is                                                                                                                             |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`               | The cartridge: Coasys's parts, the calm app, space template, settings page and themes                                                  |
| `app.ts`                 | The app: the bar (logo, path with the space's orb, DNA, mounted views, Call, search, settings, account) and no other chrome            |
| `home.ts`                | With no space open (or the logo pressed): the spaces as ringed orbs, "New space" and "Join with a link"                                |
| `settings.ts`            | Settings as a page under the bar: Profile, Appearance, Devices and connection, and a Back control                                      |
| `themes.ts`              | Glow, dark (the default), and Glow light                                                                                               |
| `parts.ts`               | Small pieces the files above share: rows, columns, the space's orb, bar buttons                                                        |
| `space/template.ts`      | A space: the canvas kept mounted, with a left panel slot, a right panel slot and a page slot over it                                   |
| `space/canvas.ts`        | The canvas graph (relations on, `force` layout for unplaced cards, Keep and Skip on a suggestion), kind chips and the tools            |
| `space/cardDisplay.ts`   | What a card carries: each kind's title alone                                                                                           |
| `space/call.ts`          | Calls: the Call button, the call panel (start, join, earlier calls), the call on the left, suggestions on the right                    |
| `space/panels.ts`        | The slots: the DNA panel (left), the card panel (right: where it stands, where it came from, replies), the page slot                   |
| `space/dna.ts`           | The DNA panel body: the space's kinds, and one kind's editor (name, icon, colour, what it is, fields, flow, what a call does with one) |
| `space/views.ts`         | Views on the bar: the buttons and their menu, the mounted view (panel or page), the DNA panel's "Add to the bar", The bar              |
| `space/spaceSettings.ts` | The space's settings panel: its sections, and the row the holarchy fills                                                               |
| `coasysCalm.test.ts`     | Tests for the bar, settings, the canvas and the slots                                                                                  |

## Views on the bar

The bar draws the space's `placedViews` (`<slot>|<view>`) as buttons after DNA. A press opens the view as a
panel on the left (`left=view`, `mount=<slot>|<view>`); the header's "Open as page" makes it cover the canvas
and "Back to a panel" undoes that. The choice is kept per person per view on this device (the persisted
local `coasys.calm.viewPages`). One `$viewSlot` serves both, so a view keeps its state across the switch.
The arrow beside a button is a menu: Move left, Move right, Remove from the bar (`core.placeView` with an
index, `core.removePlacedView`), for people who may change the space. The DNA panel's list of views and The
bar section of the settings both offer "Add to the bar".

A view's first-time hint is not wired: the options a `$viewSlot` lists do not carry `meta.contexts`, so the
bar cannot yet tell a view made for a panel from one made for a page.

## A space's settings

A press on the space's name or orb in the path opens a small menu: Space settings, Invite people, Leave.
Settings opens as a wide panel on the right over the canvas (`settings=<section>` in the address): About,
People, Rules, Calls, The bar, Inside, Leave or delete. The sections are WE's own space-settings parts
(`@we/template-shell/space-sections`), so a fix to one reaches every arrangement. The app draws the panel,
not the space's template, because those parts read `shell.spaces`, which only an app template reaches.
Inside is a placeholder row for the holarchy. WE has no setting for who may start a call, so Calls offers
only what exists (interpreting calls as they happen); a switch with nothing behind it is not added.

## The canvas

**A card** says its kind in its colour, its title large, and where it has got to in its flow, and
nothing else (`space/cardDisplay.ts` limits each kind's `display.fields` to its title; the card's own
panel reads the whole record). Each kind has a box (`CARD_SIZES` in `space/canvas.ts`): topics are the
largest, questions smaller, action items the smallest, and a topic's words grow a little with the lines
it holds. The card's type is the cartridge's (`graph-card*` tokens in `themes.ts`); WE's shared card is
not changed. A suggested card keeps its dashed border, with Keep and Skip.

**The shape** comes from what each card is about. Placed cards stay where they were put; the rest are
laid out by `force`, with a declared relation (`about`) kept short and a drawn connection longer, so a
topic's questions and action items cluster round it, and boxes kept apart by their size. Unplaced
cards gather round the placed ones, not round the middle of the window (`force`'s `placedBy`).

**Arrange children** (a card's menu, and a button in its panel) lays the cards under one card out as a
tree below it, with the card staying where it is, and writes where each now stands with
`ops.core.placeCards`, as one undo. What is "under" a card is the canvas read as an outline along the
lines each card is about (`onOutline` into `local.outlineRows`). The layout is the graph module's
`graphArrangeChildren` (`packages/module-system/graph/src/arrange.ts`), which runs `treeLayout` on that
subtree alone. It needs the card to be placed (a card in the tray has no place to hang from), so the
panel's button is off until it is.

## The DNA panel

DNA on the bar opens the space's kinds on the left. A press on a kind opens its editor: name, icon,
colour, what it is (the hint Coasys reads when it listens to a call), its fields, the flow it moves
through, and "When a call finds one": Ask me first, Add by itself, or Never. That choice is the kind's
`adoption` (`ask` when absent, `auto`, `never`), written with `shell.updateRecordType` into the shape's
annotations (`docs/spec/records/record-types.md`). WE leaves a `never` kind out of what a call is
interpreted into; the executor's interpretation pass honours `auto`. "More" opens the full editor. The
panel's list of views offers "Add to the bar".

## Calls and the right-hand side

The template sets `meta.callsInPlace`, so starting or joining a call keeps the person on the canvas with the
call panel (left) and suggestions (right), and the call module draws no floating window over the calm
right panel. Without the flag a call still goes to its record page. Only one thing sits on the right at a
time: the call panel (`right=call`), a card's panel (`card=`) and the settings panel (`settings=`) each clear
the other two when they open. A suggestion with no speaker reads "Heard … ago" with no leading "·"; the
proposal does not carry its source transcript line, so "From <name> at <time>" cannot be shown yet. The
slot helper `panel(side, ...children)` lives in `parts.ts` and is shared by `space/call.ts` and
`space/panels.ts`.

**A card's flow state** is a plain muted line (the `record-state-line` content of the shared graph host,
sized by the `graph-card-state` token in `themes.ts`), not a badge. `coasys-next` keeps `record-states`.

The preview fixture (`apps/we-preview/src/platform/calmFixture.ts`) places some child cards, so edges
between placed cards show, and carries the project-management plan's goals and work items, so the mounted
plan view has data.

## Left for later steps

Parent spaces (the first crumb is "Spaces") go into one of these slots.
