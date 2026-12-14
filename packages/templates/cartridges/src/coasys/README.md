# Coasys

The Coasys app as a cartridge: WE whitelabelled, with nothing of WE's own code changed. A deployment
builds it in with `seeds/coasys.seed.json`; anybody can install `bundles/coasys.bundle.json` from a
file in Settings.

| File                                    | What it is                                                                                                                          |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                              | The cartridge: what it brings, the modules it needs, how it shows spaces                                                            |
| `brand.ts`                              | The name, the mark and the About page                                                                                               |
| `assets/mark.svg`                       | The Coasys logo as the app draws it — the bundle reads it                                                                           |
| `assets/icon.svg`                       | The desktop icon: the logo on Glow's indigo tile — the seed names it, `@we/brand` renders every size                                |
| `boot.ts`                               | The sign-in screen: WE's sign-in form and accounts as parts, in Coasys's frame                                                      |
| `themes.ts`                             | Coasys, Josh's theme, with a light and a dark side; Coasys Glow, Nico's, dark only                                                  |
| `assets/BricolageGrotesque-latin.woff2` | Glow's typeface (SIL OFL 1.1), carried in its `fontFaces` as a `data:` URL                                                          |
| `app.ts`                                | The chrome around every space: one rail, no module rail                                                                             |
| `firstRun.ts`                           | "Set up Coasys": create, link or restore an identity, or start without one                                                          |
| `base.ts`                               | Before a session: the first run's three doors, where to connect, offline, Devices and Security                                      |
| `space/template.ts`                     | A space as one tree and one view, on a home lane                                                                                    |
| `space/tree.ts`                         | The tree, five groups: the Feed, Calls, Flows (running), People, Social DNA (Record types, Flows, Templates: Themes, Views, Blocks) |
| `space/dna.ts`                          | Social DNA, named once: Record types (the space's and other apps' classes), flows, the focus, crumbs                                |
| `space/vocabulary.ts`                   | WE's vocabulary classes as Social DNA shows them — labels, glyphs, the store list two of them are read from                         |
| `space/socialDna.ts`                    | The Social DNA page: the graph, a class's records, the policy                                                                       |
| `space/dnaGraph.ts`                     | The graph of the space's flows, models and templates, and the editor beside it                                                      |
| `space/views.ts`                        | The pages: the Feed, the flows, the canvas, and a call's own page                                                                   |
| `space/canvas.ts`                       | The canvas page (`/canvas`): the space's canvas, and the vocabulary map over it                                                     |
| `space/bar.ts`                          | The bar over every view, with its trail                                                                                             |
| `space/lockup.ts`                       | The mark and name, where the rail and the sign-in screen both draw them                                                             |
| `space/paths.ts`                        | The addresses the tree and the views share                                                                                          |
| `space/marks.ts`                        | The live dot and the count pill the tree and the views share                                                                        |
| `conversation.ts`                       | What a call is read into (agenda, topics, positions, questions, action items) and the flows they move through                       |

After any change, write the bundle again and check it in:

```bash
pnpm --filter @we/template-cartridges bundle
```

`cartridges.test.ts` fails when the checked-in bundle has drifted from this source.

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

## Page and Canvas

The tree chooses what is in focus; the switch at the end of every bar says where to see it. Page opens
the chosen thing's page. Canvas shows the space's canvas with that focus applied — a call dims what
was not found in it, a person what they did not make, a flow what is not in use —
or, for anything of Social DNA, the vocabulary map with that lit. The two maps stay apart: the canvas
is what the space holds, arranged by people; the vocabulary is what it has defined, laid out by itself.

Social DNA's page is a graph in three bands, flows, models and templates (the `social-dna` seed in the
`bands` layout). A line is drawn only for what the data says: a flow applies to the models it names, the
task-state flow changes `status`, a model refers to the models its relations target, and a template renders
what it declares (`meta.recordViews`, `meta.draws`). The models band draws the space's own models (and
other apps' classes) in full; one of WE's classes is there only where something links to it, as a locked
card with its name, and the others are read from the tree. Pressing a node edits it beside the graph, and
the card at the end of a band makes a new flow or model. The settings' Models section links here when the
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

On the space's canvas each interpreted call is one closed node saying what was found in it. What was
found is drawn in a view of its own, a second graph in a frame over the canvas, where the call is the
canvas: its cards are placed under the call record. The view opens from the node's corner button, or by
itself for the call in focus, and the space's canvas does not move when it opens, closes or grows.
While a call's node is filtered out (a lens hiding what is outside the focus, say), what was found in
it is loose on the space's canvas and arranged there. So where a card was found does not say which
canvas it is on: a delete in the inspector forgets the undo of the canvas the card was opened from,
which the address names (`cardOn`), and the space's where it was opened any other way.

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
