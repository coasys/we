# Coasys Core

The Coasys app with one bar across the top and a space drawn as its canvas, with panels over it. It
is built beside `coasys` and `coasys-next` (`seeds/coasys.seed.json`), chosen in the app picker as
"Coasys Core", and changes neither. Its brand, sign-in, first run, base screens, conversation DNA and
record types are `coasys`'s, imported rather than copied, so a space set up by any of them holds one
`ActionItem`. The bundle is `bundles/coasys-core.bundle.json`, a build output.

Open it in the preview with `?fixture=coasys-core&app=coasys-core--app`.

| File                     | What it is                                                                                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`               | The cartridge: Coasys's parts, the Core app, space template, settings page and themes                                                                     |
| `app.ts`                 | The app: the bar (logo, path with the space's orb, DNA, mounted views, Call, search, settings, account) and no other chrome                               |
| `home.ts`                | The holarchy, with no space open or the logo pressed: ringed orbs, striped ribbons for "inside", the lit orb, the zoom                                    |
| `newSpace.ts`            | The "+ new or join" sheet, the cartridge's `createSpace`: two cards, Start a space and Join a space                                                       |
| `settings.ts`            | Settings as a page under the bar: Profile, Appearance, Devices and connection, and a Back control                                                         |
| `themes.ts`              | Glow, dark (the default), and Glow light                                                                                                                  |
| `parts.ts`               | Small pieces the files above share: rows, columns, the space's orb, bar buttons                                                                           |
| `space/template.ts`      | A space: the canvas kept mounted, with a left panel slot, a right panel slot and a page slot over it                                                      |
| `space/canvas.ts`        | The canvas graph (relations on, `force` layout for unplaced cards, Keep and Skip on an interpretation overlay), subject class chips and the tools         |
| `space/cardDisplay.ts`   | What a card carries: each subject class's title alone                                                                                                     |
| `space/call.ts`          | Calls: the Call button, the call panel (start, join, earlier calls), the call on the left, suggestions on the right                                       |
| `space/panels.ts`        | The slots: the DNA panel (left), the card panel (right: where it stands, where it came from, replies), the page slot                                      |
| `space/dna.ts`           | The DNA panel body: the space's subject classes, and one subject class's editor (name, icon, colour, what it is, fields, flow, what a call does with one) |
| `space/views.ts`         | Views on the bar: the buttons and their menu, the mounted view (panel or page), the DNA panel's "Add to the bar", The bar                                 |
| `space/spaceSettings.ts` | The space's settings panel: its sections, and the row the holarchy fills                                                                                  |
| `coasysCore.test.ts`     | Tests for the bar, settings, the canvas and the slots                                                                                                     |

## Views on the bar

The bar draws the space's `placedViews` (`<slot>|<view>`) as buttons after DNA. A press opens the view as a
panel on the left (`left=view`, `mount=<slot>|<view>`); the header's "Open as page" makes it cover the canvas
and "Back to a panel" undoes that. The choice is kept per person per view on this device (the persisted
local `coasys.core.viewPages`). One `$viewSlot` serves both, so a view keeps its state across the switch.
The arrow beside a button is a menu: Move left, Move right, Remove from the bar (`core.placeView` with an
index, `core.removePlacedView`), for people who may change the space. The DNA panel's list of views and The
bar section of the settings both offer "Add to the bar".

A view's first-time hint is not wired: the options a `$viewSlot` lists do not carry `meta.contexts`, so the
bar cannot yet tell a view made for a panel from one made for a page.

## A space's settings

A press on the space's name or orb in the path opens a small menu: Space settings, Invite people, Leave.
Settings opens as a wide panel on the right over the canvas (`settings=<section>` in the address): About,
People, Rules, Calls, The bar, Inside, Leave or delete. Rules reads the space's roles itself (`rulesPart`),
as the rule builder offers them as who a rule is about. The sections are WE's own space-settings parts
(`@we/template-shell/space-sections`), so a fix to one reaches every arrangement. The app draws the panel,
not the space's template, because those parts read `shell.spaces`, which only an app template reaches.
Inside lists the spaces inside this one and the spaces it is inside, each with "Take out", and a "Put this
space inside…" picker of the person's other spaces (see "For the space settings' Inside section" below). WE has no setting for who may start a call, so Calls offers
only what exists (interpreting calls as they happen); a switch with nothing behind it is not added.

## The canvas

**A card** says its subject class in its colour, its title large, and where it has got to in its flow, and
nothing else (`space/cardDisplay.ts` limits each subject class's `display.fields` to its title; the card's own
panel reads the whole record). Each subject class has a box (`CARD_SIZES` in `space/canvas.ts`): topics are the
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
subtree alone. Each card is spaced by its own box (`sizeFrom` on the outline reads `canvasWidth` and `canvasHeight`; a subject class with no box uses the subject class's size), so a resized card is not overlapped. A level of the tree is stepped from the one above by half the tallest card above, the gap and half the tallest card below (cards are placed by their centres), so a tall resized child is cleared as well as a tall parent. It needs the card to be placed (a card in the tray has no place to hang from), so the
panel's button is off until it is.

## The DNA panel

DNA on the bar opens the space's subject classes on the left; the screen calls a subject class a "Type" ("Types" for the list). A press on a Type opens its editor: name, icon,
colour, what it is (the hint Coasys reads when it listens to a call), its fields, the flow it moves
through, and "Call suggestions": Ask me first, Add by itself, or Never. That choice is the subject class's
adoption rule, the `adoption` value (`ask` when absent, `auto`, `never`), written with `shell.updateRecordType`; the AD4M backend keeps it as the shape's `ad4m://adoption` link, none for `ask`
(`docs/spec/records/record-types.md`, `packages/backend-system/ad4m/docs/manifest-to-shacl.md`). WE leaves a `never` subject class out of what a call is
interpreted into; the executor's interpretation pass honours `auto`. A subject class set to Never also leaves the canvas tray and "Link all to space canvas" while its cards are unplaced; placed cards stay, and the others return when the rule changes back. A press on a subject class is a step in the history, and the text being typed stays until the write was kept; with two writes out at once (a blur, more typing, a second blur), only the newest one to come back clears it (`dnaPending`), so the first coming back does not take the second text's draft with it. The DNA button shows only on spaces drawn with this template: `appearance.currentSwitcherId` is one of its ids, `coasys-core-space` (the template alone) or `coasys-core--space` (the bundle's piece, as installing names it), each also with `space::` before it (a space's copy). "More" opens the full editor. The
panel's list of views offers "Add to the bar".

## Calls and the right-hand side

The template sets `meta.callsInPlace`, so starting or joining a call keeps the person on the canvas with the
call panel (left) and suggestions (right), and the call module draws no floating window over the Core
right panel. Without the flag a call still goes to its record page. Only one thing sits on the right at a
time: the call panel (`right=call`), a card's panel (`card=`) and the settings panel (`settings=`) each clear
the other two when they open. While a call is active, suggestions open by default on a wide screen and stay shut on a phone; closing them is remembered in the `suggest` address param (`open` or `shut`) until the call is left, and the Call button brings them back. The left panel (the call) gives way to a card, a page or the DNA/view panel, and on a phone to the suggestions; then the call's dock (`callDock`: its title, Leave and the controls) stays over the canvas and above page-mode views. While the holarchy is over the space (the logo), the bar's Call button is covered with the space, so a second dock (`callDockOverSpaces`, mounted by the app above the holarchy) shows Leave and the controls for a call this agent is in. "kept" counts the interpretation overlays of this call that this window kept (`modules.transcribe.keptIds`, added when the accept was written, so a Keep cancelled at a tied-decision question counts nothing and one confirmed later counts once); the rest of what the call wrote reads "Added: N", since a record kept by another participant or window cannot be told from one the pass added itself. A suggestion with no speaker reads "Heard … ago" with no leading "·"; the
proposal does not carry its source transcript line, so "From <name> at <time>" cannot be shown yet. The
slot helper `panel(side, ...children)` lives in `parts.ts` and is shared by `space/call.ts` and
`space/panels.ts`.

**A card's flow state** is a plain muted line (the `record-state-line` content of the shared graph host,
sized by the `graph-card-state` token in `themes.ts`), not a badge. `coasys-next` keeps `record-states`.

The preview fixture (`apps/we-preview/src/platform/coreFixture.ts`) places some child cards, so edges
between placed cards show, and carries the project-management plan's goals and work items, so the mounted
plan view has data.

## The holarchy

Spaces inside spaces, with no root and no tiers. A space is inside another when the parent's dataset
holds a `Space` record for it (`putInside` in `packages/app-shell/src/shared/holarchy.ts`, which is
`syncSpaceToParent` with that parent's dataset instead of the global one; the global copy stays). A space may be inside any number of others. The
host follows each held space's `Space` records only once something reads `shell.holarchy` (the first read starts it, so the picture
fills a tick after it first draws); an app that never reads it opens none of those reads at boot. The
picture is `shell.holarchy`: `spaces` (each with `id`, `x`, `y`, `r`, `insideOf`, `inside`), `lines`
(the ribbons' paths), `current` (the row id of the space on screen) and `entering` (the space being
zoomed into), `arriving` (the space on screen for a moment after the logo shows the holarchy, so the zoom can
play back). Where the orbs sit is a force layout the host works out, the same every time.

The stage is a plane of `stage.width` x `stage.height` units, scaled as one (`aspectRatio`, `containerUnits`).
Orbs, halo and pills are sized in `cqw` of that plane, so a ribbon (an SVG path in the same units) ends exactly
at a ring's edge (`ribbon()` in `holarchy.ts` leaves no gap). `styles` keys are kebab-case CSS names; camelCase
keys are ignored.

- The logo, and the path's first crumb, show the holarchy over the space on screen. Pressing an orb
  lights it, with an "Open" pill and "Spaces inside: N"; pressing it again, or "Open", is
  `shell.enterSpace`: the lit orb grows to fill the stage (a `transform` transition on the stage, origin on
  the orb) for `ZOOM_MS` (650 ms) while the others fade, then the address changes and the picture fades out
  over the canvas that is now mounted (`HANDOVER_MS`, 400 ms), so there is no cut. `enterSpace` must run before
  the picture is hidden: hiding it first unmounts the stage and nothing is left to animate. The logo's way
  back is `shell.showHolarchy`, which names the space on screen as `arriving` for a moment: the stage
  starts zoomed on that orb and settles, the zoom in reverse. The path gains a crumb for the space the one
  on screen is inside. The app's `showSpaces` flag holds the row id of the space the picture was pulled up
  over, and the picture is over a space only while that space is still the one on screen (`SPACES_OVER`): the
  new-space sheet is mounted by the host outside the app, cannot write the flag, and a space made or joined
  there is gone to by address, which puts the picture away.
- The lit orb is a little larger, with a halo of concentric soft rings; its Open pill and "Spaces inside: N"
  sit under the name. A "Live" pill shows beside the orb of the space on screen while a call runs in it.
- The new-space sheet sits over the holarchy, which shows faded behind it (a light wash of the page, not a
  dark scrim); its two cards float with no frame.
- "+ new or join" opens `newSpace.ts`. Start uses `weApp.spaces.createSpace`, then
  `weApp.spaces.putSpaceInside` when the person is in a space and turns "Inside" on. It starts off: the sheet
  makes a hidden space, and being inside shows its name, picture and description to everyone in the parent
  and lets them join it, so a footnote under the toggle says that while it is on. Join uses
  `navigation.joinSpace`. Escape and a click on the backdrop ask "Discard this?" (WE's `discardGuard`, as
  WE's own create form does) when a name, a description or a link the person changed is in the sheet, and
  close at once when nothing is.

### For the space settings' "Inside" section

What the section reads and does, all by the row id a space has in `shell.spaces` (`shell.holarchy.current`
is the one on screen; `spaceSettings.currentSpace.id` is the Space _record's_ id, not this):

| Need                        | Member                                                                          |
| --------------------------- | ------------------------------------------------------------------------------- |
| Spaces inside this one      | `spaceStore.spacesInside(id)` or `find(shell.holarchy.spaces, {id}).inside`     |
| Spaces this one is inside   | `spaceStore.spacesInsideOf(id)` or `find(shell.holarchy.spaces, {id}).insideOf` |
| Put a space inside another  | `weApp.spaces.putSpaceInside(childId, parentId)`; refuses a loop and a repeat   |
| Take a space out of another | `weApp.spaces.takeSpaceOut(childId, parentId)`                                  |

The picker's footnote says what is shared: everyone in the space picked will see this space's name, picture
and description, and (for a shared space, `space.kind == 'shared'`) can join it. The copy in the parent carries only those (no place, though the space has one) and follows
the space's own record, so a rename or a new picture reaches it, and making the space hidden does not take it out. A follow updates a copy that is still there when it writes and never makes one, so a "Take out" that finishes while a refresh is under way stays out.

The names of the rows come from `find(shell.spaces, { id: x }).name`. The picker offers personal and shared
spaces other than this one and those already linked to it either way; `putSpaceInside` refuses a deeper loop
and says why.

### What it does not do yet

- The orbs show the space's avatar, not a small canvas preview, member faces, or a live dot on other
  spaces. A `shell.spaces` row carries only its id, name, description, avatar, hue, kind, location and
  defaults: no members, no call flag, no card counts. `spaceStore.memberDids` and `modules.call.liveCalls`
  describe the space on screen only (the call module filters by the current dataset), so only that
  space's orb can say "Live". Faces and previews of the others need a host source that reads each space's
  members, calls and cards without opening it.
- "Scan a code" is not offered: no host reads one. Paste the link.
- A space is in the picture once the person holds its dataset and its Space record. A space known
  only as a joinable neighbourhood is not drawn.
