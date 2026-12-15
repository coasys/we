# Views — the swappable parts of a space, as their own unit

A **view** is a template that renders one part of a space rather than the whole interface.
A **space template** owns the chrome, the arrangement and the route table, and says where its views
go. Both are `TemplateSchema`; `meta.role` (`'space'` or `'view'`) is the difference, and absent
means a space template.

## Which one do I use?

A **page** is a place: what is drawn at an address. A **view** is a piece of interface that can fill a
place. Ask what should be able to change:

| What you are adding                                                         | Use                                                               | Who decides what is there                                 |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------- |
| A screen that is part of this space template's own design                   | A route the template writes: `{ path: '/board', … }`              | The template's author                                     |
| A list of destinations the community picks and orders, such as tabs         | [`{ path: '$views' }`](#how-a-space-template-places-its-views)    | The community; each member may hide one for themselves    |
| One place whose content can be swapped, such as a flow page or a side panel | [`$viewSlot`](#view-slots-one-place-several-views)                | The community; a reader may choose another for themselves |
| A page for one record: a task, a goal, a call                               | [A view that draws the record](#a-records-own-page), and no route | The template, else any view here that draws the type      |

Every view `$views` lists gets a page, but not every page comes from a view, and a view in a slot has no
page of its own: a slot can sit in a panel. Both markers are expanded before anything is drawn, so the
router sees ordinary routes and the renderer ordinary nodes.

## Why this exists

Views used to be routes hardcoded inside the space template, listed twice — once as a `routes`
array and once as the nav strip beside it. That had two costs, and the first had already happened:

- **The two lists drift.** The default template's header layout listed About and Settings with Flux
  commented out; its sidebar layout listed Flux and neither of the other two. One template, two
  ideas of what a space contains.
- **A view is not forkable.** Wanting a seventh one meant forking the entire space template, and every
  later improvement to it arrived as a merge conflict. The thing people wanted to change was one
  page; the smallest thing they could fork was the whole interface.

[VISION.md](../../VISION.md) claims templates are the highest-volume contribution in the ecosystem.
That only works if the unit of contribution matches the unit of intent, and for most communities the
intent is "we want a different feed", not "we want a different application".

## The three layers

The same shape modules already use, one tier up:

| Layer      | Where                         | Who decides                   | Semantics                                                |
| ---------- | ----------------------------- | ----------------------------- | -------------------------------------------------------- |
| Deployment | `we-seed.json`'s `views` list | whoever builds the app        | which views exist at all; **order is the default order** |
| Community  | `Space.enabledViews`          | whoever administers the space | which views this space _has_, and in what order          |
| Agent      | `SpacePreference.hiddenViews` | each member, privately        | which of those they bother to see                        |

Two rules carry across from modules, and both exist because of what their opposite would do:

- **Unset means "not decided", never "none".** Every space predating views has no stored list, so
  reading empty as "none" would land as every existing space losing every tab.
- **The agent layer holds exclusions, not inclusions.** A view the community adds later shows up,
  because silence about a view is "no opinion" rather than "no".

One rule deliberately does _not_ carry across. `activeModules` intersects an "installed by me" layer;
`spaceViews` has no such layer. A module is a capability an agent chooses to run, while a view is
part of what the space _is_ — and if a missing personal install could remove one, two members
opening the same URL would disagree about whether it exists.

## How a space template places its views

```ts
routes: [{ path: VIEWS_MARKER }]; // '$views'
```

`expandViewRoutes` replaces the marker with one route for each view that could be drawn here, at
`/<segment>`, plus the host's own pages (a record's) and a route for the space's bare address.

**No redirect is written into the table.** Opening a space lands on the first view in the reader's own nav because an
effect in `TemplateProvider` moves the address there, and it moves anyone off a view the community has
turned off the same way. With no view in their nav there is nowhere to go, so the address stays. A redirect would name a view, so the table would change whenever one was switched on or
off, and a changed table remounts the router and everything under it. For the same reason a view that is
turned off keeps its route, and says it is not in this space.

A space template may have no marker at all — the showcase templates don't, and a Discord-shaped space having
channels rather than views is a design rather than an omission. `usesViews` on each row of
`shell.spaces` reports this so the settings page explains instead of offering switches nothing reads.

The expansion happens once in `TemplateProvider`, before `buildRoutes`, so everything downstream —
the router, `keepAlive` stubs, `$nav` base depths — sees an ordinary route tree and knows nothing
about views.

## Segments

`meta.segment` is the view's **suggestion**. The space's view list is what actually pairs a view
with a segment, so two views can offer the same default and a community can put either at `/cards`.

Duplicates resolve first-come; the loser falls back to its id, which is unique by construction.
Renaming silently beats the alternative — a duplicate path makes the router match whichever route it
reaches first, so one of the two views would be unreachable with nothing on screen to say which,
or why.

Segments are in the URL, so changing one breaks every link anyone has shared. Treat them as stable.

## Storage and the marketplace

A view is stored as an ordinary `Template` record: same install flow, same publish path, same
versioning. `Template.role` is a queryable mirror of `meta.role`, written at every save and publish
site the way `Template.themeId` mirrors `meta.themeId` — a marketplace listing cannot filter on a
field it would have to parse every record to read.

**Absent means a space template**, so the templates shelf asks for `role: { not: 'view' }`. Asking for `'space'`
would empty it of everything published before this existed.

They get separate shelves because they answer different questions. "What should this space look
like" and "what should this space have in it" are not alternatives.

## What a view may assume

That it renders somewhere inside a space, and nothing else. Not what surrounds it, not which segment
it was given, not which other views exist. A view that reaches for its neighbours is a space template that
has not admitted it.

Views run at the **space tier** of [`templateSurface.ts`](../../packages/app-shell/src/shared/registries/templateSurface.ts),
the same grant a space template gets. Being compiled into the bundle confers no privilege — which is
what makes the marketplace category honest rather than decorative.

## Two things resolving at runtime cost

Both are paid, and both are the kind of thing that would otherwise fail silently:

- **Static validation.** `we-validate-schemas` walks `.schema.ts` files and descends into their
  imports; nothing statically imports a view any more. `packages/templates/views/src/Views.schema.ts`
  exists solely to give the walk a starting point. A view installed from a marketplace is beyond it
  by definition, and is validated at install instead.
- **Module requirements.** `spaceStore.requiredModules` derives dependencies by walking the schema,
  and now walks the space template _plus_ every resolved view. Missed, `missingModules` would stop reporting a
  real gap and — worse — the guard in `setModuleInstalled` would stop refusing, so uninstalling the
  globe module while a space had the globe view on would succeed and that view would render
  nothing.

## Editing a view where its space template draws it

A view the agent may change — a stored copy, not a built-in or a module's, and, for a space's own,
only for whoever runs the space — is edited in place: the first press in visual mode selects the
view whole, and a second press (or one with the modifier) makes it the editor's **edit target**
(`stores/editTarget.ts`). The session then edits a working copy of the view
(`shared/templateDrafts.ts`, a live document the renderer lends — `shared/liveTemplate.ts`), which the space store's available views (`shared/stores/space/modules.ts`) prefer while it is open, so the space template
draws each edit where it will be seen. One thing is edited at a time: while the view is the
target nothing outside it lights up, and a press outside it only comes back out, selecting nothing.
Escape at its top and Done come back out too. A built-in view is copied first ("Make your own
copy"), and copying goes straight into editing the copy where it is drawn, as forking a template
opens the fork.

## A record's own page

The host mounts a page for one record beside a space template's views, at `/record/:entity?id=…`. It used
to be the generic `RecordPage` for everything, drawn from the model's declaration. Which view draws a
record is now decided in rungs, most specific first (`schema-system/shared/src/recordViews.ts`):

1. **The template's own map**, `meta.recordViews`: `'Entity'` or `'Entity:kind'` to a view node of
   the template's, or to the id of a view available here. These nodes are the template's, judged and
   drawn with it, and never views a space switches on.
2. **Any view available here that says it draws the type**,
   `meta.draws: [{ subject: 'record', entity, kind? }]` — one a module, a bundle or the space brings.
3. **The generic page.**

The page is a [view slot](#view-slots-one-place-several-views) too, so a reader's choice
(`?view-record=<view id>`) and the community's for that type come before all three. The community's is
kept in `Space.slotViews` under `record:<Entity>[:<kind>]`; the space's settings do not offer it yet.

A view for a kind wins over one for the whole entity. The kind is a field of the record, which a
route cannot read before it has loaded the record, so a link to a kinded record carries it in the
address: `?id=…&kind=call`.

**The view says what it draws, never the model.** A model is data every reader of the space carries —
bots, other apps — and a view named from it would only work for views the host already has. The
direction is the polls module's (its card draws `Poll`; `Poll` names nothing), and a type nothing
claims falls back to the generic page.

### A list, and a page for each record in it

A backlog whose rows open a work item, an outline whose goals open a goal. Write two views, joined by the
record's address:

```ts
// The record's page: says what it draws, and reads the record it was handed.
meta: { role: 'view', draws: [{ subject: 'record', entity: 'WorkItem' }], … },
$queries: { item: { entity: 'WorkItem', where: { id: { $: 'subject.id' } }, when: { $: 'subject.id' }, limit: 1 } },

// A row in the list: goes to the record's address.
onClick: {
  $invoke: 'navigation.navigate',
  args: ['~/record/WorkItem', { $: '{ query: { id: item.id } }' }],
}
```

- **The page reads `subject`, never the address.** It then draws the record wherever it is handed one: the
  record page, or a slot that accepts that type. A page that reads a parameter of its own, `?item=`,
  works only where something writes that parameter.
- **The query waits for the id.** A `where` value that is missing is dropped, so without `when` an address
  with no id would draw some other record.
- **The list navigates.** The record gets an address to share, and Back returns to the list. The link
  works anywhere in the space the list, or the page itself, is drawn. Setting `view-<slot>` instead works only while
  that slot is on screen; anywhere else the press does nothing. `setParam` also replaces the history
  entry unless told `{ push: true }`, so Back would skip the list.
- **`draws` says what the view is handed, and nothing else.** A page for one record does not draw the
  space. Saying it does, so that a slot showing the space will offer it, puts a page with no record in
  that slot's switcher.

The kit's `recordLink` is a button with a real `href` to the same page, for a list that is also drawn
outside the space's own router, in Settings. It writes the id into the address as it is, so an id holding
`&`, `+`, `#` or `%` arrives changed; `navigate` encodes it.

## View slots: one place, several views

`$views` gives a space a list of views, each at its own address — a header of tabs. Everything else a
space template draws is one place showing one thing: the page for a channel, a person, a flow, the
canvas beside a tree. A **view slot** makes such a place swappable, so a community wanting a
different flow builder installs a view rather than forking the space template:

```ts
{ type: '$viewSlot', props: {
    id: 'flow', label: 'Flow',
    accepts: { subject: 'record', entity: 'Workflow' },
    subject: { $: "{ type: 'record', entity: 'Workflow', id: navigation.params.flow }" },
    default: { /* the template's own flow page */ } } }
```

**Which view shows**, most specific first: the reader's choice in the address
(`?view-<slot>=<view id>`, so a shared link opens the same view and nobody's default changes), the
community's (`Space.slotViews`, chosen under Settings → a space → Views → Default views, written by
`core.setSlotView`), then the template's `default`.

**Where they are listed.** The Coasys sidebar lists every view under Social DNA. A view a bundle brings
sits under that bundle's row, in its Views list (`InstalledBundleView.views`, the ids as they land,
`<bundle>--<piece>`); every other view sits under "This space", after its Shapes and Flows. Only the
views of the `plan` slot are listed under a bundle: the project-management bundle brings five. A view
that draws the space fits every slot that shows the space, so each says `{ subject: 'space', slot: 'plan' }`
in `draws` and is offered in the switcher of the `plan` slot alone. Pressing one shows it
in its part, and its pencil edits it. An admin drags a row from there into the Space list under the
Feed and Calls, which is the space's own, ordered list of placed views: `Space.placedViews`, a list of
`<slot id>|<view id>` pairs written by `core.placeView` and `core.removePlacedView`. It is not
`enabledViews`, which is the list of routable sections. Placing a view changes nothing about which
view shows in a slot.

**Which views fit.** A view says what it can be handed in `meta.draws`, a list of
`{ subject: 'space' | 'record' | 'agent', entity?, kind?, slot? }`, and a slot offers only views whose
entry matches its `accepts`. An entry with `slot` (a slot id) fits that slot alone; one without it fits every
slot that hands over the subject. A slot that takes any record (the record page, an inspector) checks the
entity and kind against the record it shows. A choice in the address that does not fit falls through
to the next rung, and the host says why in a toast and takes it out of the address.

**The subject** is what the slot hands its view, read as `subject` in the view's expressions: the
space, a record, or a person, always with an `id`. It is a starting point, not a limit — a globe view
handed the space queries whatever it likes. Reading the subject rather than the address is what lets
a view written for one space template work in another, whose addresses are its own.

**Kept parameters.** A space template names the address parameters that say how its reader is
looking rather than what at — a reading mode, say — in `meta.keepParams`, and the host carries
them, and every `view-<slot>` choice, on each navigation inside the space. No link has to.

`expandViewSlots` (`packages/schema-system/shared/src/viewSlots.ts`) turns each slot into ordinary
`$if` and `$each` nodes, at the three places a host expands a template: its routes, its root node and
its panels. The host's record page is a slot too (`registries/recordSlot.ts`).

## A page for one record, opened from a list

Some views are lists of one kind of record: Goals, the Backlog, the Board. Each record in them
deserves a page of its own: a goal, a work item. That page is a view that draws a record. Nothing
about it is a new mechanism, and a list needs to declare nothing to reach it.

```ts
// The Work item view:
meta: {
  role: 'view',
  draws: [{ subject: 'record', entity: 'WorkItem' }],  // what it is handed: the record
  contexts: ['page', 'panel'],                          // it suits a page and the inspector
}
```

The pattern: the page reads `subject`, never the address. The list navigates: the record gets an
address to share, and Back returns to the list. `draws` says what the view is handed, and nothing else.

- **The list opens the record at the address it already has.** A row calls
  `navigation.navigate('~/record/WorkItem', { query: { id: item.id } })`. The record page picks a
  view by the entity it draws (`recordViewCandidates`) and hands it the record as `subject`. Do not
  use `navigation.setParam` for this: it changes a parameter and not the path, so it does nothing on
  a page that has no slot for the view, and it replaces the history entry, so Back skips the list.
- **The page reads `subject.id` only.** It does not read `?item=` or any other parameter, and it
  does not say it draws the space: a page for one record does not draw the space. The same body
  works on the record page and in the inspector.
- **In the inspector.** A `$viewSlot` that takes any record and says `byShape` shows, when nothing is
  chosen, the view that draws the record's entity (and kind) and says `contexts` has `'panel'`. The
  order is the reader's choice in the address, the community's per-type choice, the view of the
  shape, then the slot's own default. A view that does not say `'panel'` (a call's page) is still
  chosen explicitly in the inspector and never takes it over.
- **In the tree.** The sidebar lists the page under its shape in Social DNA: the Goal view under the
  Goal shape, the Work item view under Work item. The row is for finding the view and editing it
  (its pencil), not for opening a page that has no record. The host offers these views to the tree
  as `ViewSlotRow.recordOptions`: on a slot that takes any record, the views that draw one type of
  record, each with its `entity`. They are not in `options`, because they are not choices for the
  slot.

## Where to look

| What                            | Where                                                                                                                                                                      |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The marker and its expansion    | `packages/schema-system/shared/src/viewRoutes.ts`                                                                                                                          |
| Resolution rules (pure, tested) | `packages/app-shell/src/shared/viewResolution.ts`                                                                                                                          |
| The three layers, wired         | `packages/app-shell/src/shared/stores/space/modules.ts` (`spaceStore.spaceViews` / `viewNav`; the community's list written by `core.setViewEnabled` / `core.reorderViews`) |
| Built-in views                  | `packages/templates/views/`                                                                                                                                                |
| Which ones this build ships     | `we-seed.json`'s `views` → `bundledViews.generated.ts`                                                                                                                     |
| View slots (expansion, fit)     | `packages/schema-system/shared/src/viewSlots.ts`                                                                                                                           |
| Configuring them                | Settings → Spaces & data → a space → Views                                                                                                                                 |
