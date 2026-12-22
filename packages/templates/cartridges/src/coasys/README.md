# Coasys

The Coasys app as a cartridge: WE whitelabelled, with nothing of WE's own code changed. A deployment
builds it in with `seeds/coasys.seed.json`; anybody can install `bundles/coasys.bundle.json` from a
file in Settings. That file is a build output, not checked in: `pnpm build` (or the command below)
writes it.

The bundle's id is `coasys`, but as a Social DNA it is named **Discussions**: that is the name the
create dialog, Space settings › Vocabulary, the tree and the interpretation groups show. The app,
its brand and its themes stay Coasys.

| File                                    | What it is                                                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                              | The cartridge: what it brings, the modules it needs, how it shows spaces                                                     |
| `brand.ts`                              | The name, the mark and the About page                                                                                        |
| `assets/mark.svg`                       | The Coasys logo as the app draws it — the bundle reads it                                                                    |
| `assets/icon.svg`                       | The desktop icon: the logo on Glow's indigo tile — the seed names it, `@we/brand` renders every size                         |
| `boot.ts`                               | The sign-in screen: WE's sign-in form and accounts as parts, in Coasys's frame                                               |
| `themes.ts`                             | Coasys, Josh's theme, with a light and a dark side; Coasys Glow, Nico's, dark only                                           |
| `assets/BricolageGrotesque-latin.woff2` | Glow's typeface (SIL OFL 1.1), carried in its `fontFaces` as a `data:` URL                                                   |
| `app.ts`                                | The chrome around every space: one rail, no module rail                                                                      |
| `firstRun.ts`                           | "Set up Coasys": create, link or restore an identity, or start without one                                                   |
| `base.ts`                               | Before a session: the first run's three doors, where to connect, offline, Devices and Security                               |
| `space/template.ts`                     | A space as one tree and one view, on a home lane                                                                             |
| `space/tree.ts`                         | Three trees: Knowledge, Space (Feed, Calls, placed views), Social DNA (per bundle: Shapes, Flows, Views; + under This space) |
| `space/dna.ts`                          | Social DNA, named once: Shapes (the space's and other apps' classes), flows, the focus, crumbs                               |
| `space/vocabulary.ts`                   | WE's vocabulary classes as Social DNA shows them — labels, glyphs, the store list two of them are read from                  |
| `space/socialDna.ts`                    | The Social DNA page: the graph, a class's records, the policy                                                                |
| `space/dnaGraph.ts`                     | The graph of the space's flows, shapes and templates, and the editor beside it                                               |
| `space/views.ts`                        | The pages: the Feed, the flows (`/workflows?flow=<name>`), the canvas, and a call's own page                                 |
| `space/canvas.ts`                       | The canvas page (`/canvas`): the space's canvas, and the vocabulary map over it                                              |
| `space/bar.ts`                          | The bar over every view, with its trail                                                                                      |
| `lockup.ts`                             | The mark and name, where the rail and the sign-in screen both draw them                                                      |
| `space/person.ts`                       | A person's page in a space                                                                                                   |
| `space/groups.ts`                       | The pages behind the tree's groups: channels and calls                                                                       |
| `about.ts`                              | The About page                                                                                                               |
| `starter.ts`                            | What a space made in Coasys starts with                                                                                      |
| `space/paths.ts`                        | The addresses the tree and the views share                                                                                   |
| `space/marks.ts`                        | The live dot and the count pill the tree and the views share                                                                 |
| `conversation.ts`                       | What a call is read into (agenda, topics, positions, questions, action items) and the flows they move through                |

The **spec map** is one more page: the specs WE and Coasys propose, drawn as a map. `specMap.ts` is the page,
`specFamilies.ts` and `coasysSpecFamily.json` the specs on it, `specProposal.ts` the proposed arrangement,
`specExamples.ts` the short examples in its panel, and `specTopics.ts` its questions. Each question's text is a
file in `topics/`, so those `.md` files are words the app shows, not documentation for developers.

A second bundle, `project-management/` (State of Affairs and planning: shapes, the Work flow and four views of
the `plan` slot), is DNA only and has its own README.

The bundle is a build output (`bundles/coasys.bundle.json`, gitignored). `pnpm build` writes it; after a
change, write it again on its own with:

```bash
pnpm --filter @we/template-cartridges build
```

## Glow and the space

Glow is Nico's coasys.org look as settings: the site's surfaces pinned, mint and its pastels as colour
settings, tints mixed into the surface as the site's are, light headings and tracked eyebrows as type
roles, the three orbs as the page's image, and a strong glow. The space asks for the effects and the
theme decides how strong they are, so the same templates read quietly under Josh's Coasys theme:

- eyebrows (`overline`) over the tree and the first steps;
- the first thing to do lit with an accent border and `shadow: 'glow'`;
- a glowing dot for a call running, and the Live tag;
- counts as pills;
- a dot grid on the canvas;
- page titles in the heading role, with no weight of their own.

The mint bar on the selected tree row is the tree's `selected` variant, which Glow sets
(`components.tree.variants.selected`). Not reachable yet: the d12 flow diagrams and proposal cards,
which are features of their own rather than a look.

## The canvas

The canvas is a page like the others: the tree's Canvas row opens it, and a dock can hold it. Over the
canvas, a press on a Social DNA row does not leave it: the canvas draws the vocabulary map with that
row lit. The two maps stay apart: the canvas is what the space holds, arranged by people; the
vocabulary is what it has defined, laid out by itself.

Social DNA's page is a graph in three bands, flows, shapes and templates (the `social-dna` seed in the
`bands` layout). A line is drawn only for what the data says: a flow applies to the shapes it names, the
task-state flow changes `status`, a shape refers to the shapes its relations target, and a template renders
what it declares (`meta.recordViews`, `meta.draws`). The shapes band draws the space's own shapes (and
other apps' classes) in full; one of WE's classes is there only where something links to it, as a locked
card with its name, and the others are read from the tree. Pressing a node edits it beside the graph, and
the card at the end of a band makes a new flow or shape. The settings' Shapes section links here when the
template has this page. WE's vocabulary and the policy are edited in the settings, and read from the tree.
The graph is the default of the `dna` view slot, so another view of the space can take its place.

The canvas is a page like the others, at `/canvas`: the tree's Canvas row goes there, and a link to it
opens on it. Its Social DNA focus is the `dna` parameter on that address. The focus
rules and the vocabulary map are the kit's (`focusDim`, `focusDimWhere`, `vocabularyMap`), shared with the
workshop.

Any row of the tree that is a page can be dragged out of it: pressing and moving past a few pixels
opens a `page` panel (`$page`, with an address of its own) under the pointer, and releasing over a
snap point or lane edge locks it there; released anywhere else it stays where it was let go. A plain
click still goes to the page in the main view, and both ask the same mapping (`ROW_PAGE` in
`space/tree.ts`). Rows that go nowhere, such as a template or a theme being worn, do not drag out.

Calls, channels and boards are places, never cards on a canvas, and the space's canvas does not draw
them. A call's page holds one main view and up to two side panes. The main view is the call's media (the stage:
everyone's video and the call controls) or its canvas, one at a time, never both; the Transcript is on its left
and the Interpretation on its right, whichever main view shows. The main view is the address's `view`
parameter (`?view=media` or `?view=canvas`): one button in the bar ("Show canvas" / "Show call") and the
Canvas row under the call in the tree (`callpart|<id>|canvas`, lit while the canvas shows) swap it, and nothing
else holds that state. Only somebody in the call has media, so for a call nobody here is in, live or ended,
the main view is the canvas and the switch is not drawn (a plainer choice than a disabled button that could
only say why); in the call, with no `view` given, the media shows first. With the canvas up the page does not
place the stage, so the call's own floating, dockable stage (with its mute and leave) is up in its corner and you still
see people; switching back puts the stage in the page's middle and the floating one closes, never two copies. The
floating stage follows what the page draws (the `call.stage` part's `whileShown`), not the address. The side panes are switches too: the bar's
Transcript and Interpretation buttons (`aria-pressed`) and the tree's rows (`callpart|<id>|<part>`, lit while
their pane is on) turn the pane on and off on that page. Which are on is the `panes` parameter of the address
(`?panes=transcript,interpretation`, in that order; `none` for neither), and the last choice is kept on the
device for a call opened without one. With none given, the Interpretation is on, and the Transcript too while
the call is live. The tree reads the address only, so a choice kept on the device but not in the address is
not lit there until the page writes it. The side panes keep a width of their own (a handle on the edge; kept
on the device) and the main view takes the rest. Each open column has a floor (the main view 340px, a side
pane 280px) and the page is a row only where the open columns' floors fit in its own width; otherwise, and on
a phone, the side panes stack under the main view, each 480px tall, and the page scrolls; they have no resize
handles. A pane's heading stays on one line.

The tree starts closed: every row (the space's own in Knowledge, a card, Calls, a call, a bundle, a class)
is open only when its value is in `local.openRows`, which starts empty. The section titles (Knowledge,
Space, Social DNA, Look) are not rows and always show their first rows. Opening a row writes the list to
the device under `we-local:<did>:coasys.tree.open`, so the tree is as the signed-in person left it, and
another account on the same device starts closed. Pressing a call row opens that call's row too, as it
opens the call's page. There is no second list of rows closed, and the pane rows under a call are
switches, not folds, so a pane is turned on or off whether or not the call's row is open.

The canvas is the call's, so a call that has ended has one too: what was found in it is drawn as cards
placed under the call record. Finds that nobody has placed yet are drawn on it too, in rows below the placed
cards (the graph's `manual` layout with `unplacedBelow`, a view-level layout that writes nothing, so every
person sees the same spots), as suggestions in the pending styling, with the Interpretation pane beside the
canvas to accept or reject them: an accepted card turns from a suggestion to an agreed one where it is, and a
rejected one goes. The space's canvas does not draw them: an interpretation files its finds under the space,
where that canvas reads its cards, so it leaves off every card that names a call it came from (`data.canvasExtracted`, set
from the `extractedFrom` relation) and has no placement (`data.canvasPlaced`, set by a placement), by `hideWhere` (`UNPLACED_FROM_A_CALL` in `space/canvas.ts`). It holds what
a person put there by hand or linked. On the
call's canvas the people in the call show as pointers (`we-live-cursor` with a `badge`), and the floating
call window stays over it until you hide it.

The canvas of a call is headed "Canvas", with its shapes filter, undo and redo and Link all to space canvas.
A made canvas's bar says its title, and the space's own says "Space canvas" with a "root" badge, the wording
its row in the tree uses.

A card, a selection, or the whole call canvas (Link all to space canvas) can be linked to the
space's canvas: a placement is added there at the next free spot (`linkToSpaceCanvas`; Link all hands the
write the call, `linkCallToSpaceCanvas`, which reads the whole call), the call's canvas keeps its own, and
a record already on the space's canvas stays where it is. Linking is what puts a call's find on the space's
canvas: it has a placement there, so it is no longer left off. A record that is still an unaccepted suggestion
is never linked: the write checks that when it runs, in the space the canvas belongs to, and the toast says
how many wait for review. A record deleted since it was selected is neither linked nor counted, and a space with
no canvas gets a toast saying so.

Records filed in the space by an interpretation need no placement to show in the tree: the Knowledge
tree draws them (`knowledgeFiled`) as well as the cards placed on the space's canvas.

Which canvas the canvas page shows is the `canvas` parameter on the address: `space`, or the id of a made
canvas (a `CollectionBlock` of kind `canvas`, listed under Knowledge in the tree). Cards are written to
the canvas the address names, so where a card was found does not say which canvas it is on: a delete in
the inspector forgets the undo of the canvas the card was opened from (`cardOn`, or the made canvas
for a card opened from one), and the space's where it was opened any other way.

## What is drawn and what waits

The identity pages in Settings (security, devices, bots, plan) are WE's own, drawn as "Coming soon"
until a backend reports it can do them. Lit up so far: the key log (Security → Key log) and the
device list, read from the executor's `identity.*` calls, and — on the desktop app, whose shell
keeps the master key — Link a device and Remove, which open the shell's identity window.

Two screens come before a space. WE's sign-in form, which `boot.ts` places, gets a session. Then,
once the session is ready, the first run (`firstRun.ts`) sits over the rail while
`weApp.keys.needsFirstRun`. Its doors are "Create new identity", "Link to another device" (the
identity window on `show-code`) and "Restore with recovery phrase" (on `restore`), each opening that
window through `identityStore`; the last two are drawn off where `identityCapabilities` says the
backend cannot. There is no Coasys-account login row: no flow exists for it.
