# Template format: routing

A template routes itself: it declares which screens it has, by path, and marks where the matched one
is drawn. The host owns the address above the template's root and hands the template everything
below it.

## Routes

A node MAY carry `routes`, a list of routes. A route is a node (its `type`, `props`, `children` and
the rest are what it draws) with three more keys:

| Key         | Value                                                                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| `path`      | REQUIRED. The route's pattern, relative to the route it is in ([Patterns](#patterns)).                                     |
| `redirect`  | A path the route sends the address to instead of drawing anything ([`keepAlive` and `redirect`](#keepalive-and-redirect)). |
| `keepAlive` | `true`: the route stays mounted, hidden, while a sibling is shown.                                                         |

A route with `routes` of its own is a **layout**: it stays drawn while the address moves among its
child routes, and draws the matched child at its own `$routes` outlet. Two routes of one list MUST
NOT have the same `path`.

---

Implemented by: [`types.ts`](../../../packages/schema-system/shared/src/types.ts) (`RouteSchema`),
[`buildRoutes.tsx`](../../../packages/app-shell/src/frameworks/solid/utils/buildRoutes.tsx),
[`semanticValidation.ts`](../../../packages/schema-system/shared/src/semanticValidation.ts) (duplicate
paths).
Pinned by: render vectors `render.routes.outlet`, `render.routes.start`, `render.routes.nested`.

## The `$routes` outlet

`{ "type": "$routes" }` marks where the matched route is drawn. A node with `routes` MUST have an
outlet in its drawn tree, and SHOULD have one only (its children, slots and node props, to any depth, but not
inside another node's `routes`); an outlet with no `routes` on any node above it is invalid. An
outlet behind a `$if` draws the route once the `$if` draws it. An address matching no route draws
nothing at the outlet.

---

Implemented by: [`SchemaRenderer.tsx`](../../../packages/schema-system/frameworks/solid/src/SchemaRenderer.tsx)
(`$routes`), [`semanticValidation.ts`](../../../packages/schema-system/shared/src/semanticValidation.ts)
(`hasRoutesOutlet`).
Pinned by: render vectors `render.routes.outlet`, `render.routes.outlet-in-if`, `render.routes.no-match`.

## Patterns

A `path` is segments separated by `/`. A segment is literal text, `:name` (any one segment, its text
bound as the param `name`), or `*` or `*name` (the rest of the address, at the end only). `/` and an
empty path are the route's parent itself.

When more than one route of a list matches, the more specific wins: a literal segment over a param, a
param over the rest of the address.

**Params** are readable by expressions through the
[navigation contract](../host-contracts/members.md#navigation) (`navigation.params.<name>`), with the
address's query parameters beside them, as text.

**A record's id belongs in the query, not the path.** A writer SHOULD put a record's id in a query
parameter (`?id=…`), never in a path segment: an id may itself contain `/` and `:`, and a path
segment holding one would not match the route meant.

---

Implemented by: [`buildRoutes.tsx`](../../../packages/app-shell/src/frameworks/solid/utils/buildRoutes.tsx),
[`routeMatching.ts`](../../../packages/schema-system/shared/src/routeMatching.ts).
Pinned by: render vector `render.routes.params`; [`routeMatching.test.ts`](../../../packages/schema-system/shared/src/routeMatching.test.ts).

## `keepAlive` and `redirect`

A route with `redirect` draws nothing: arriving at it sends the address to `redirect`, which is
resolved relative to the route's parent when it starts `./` or `../`, and joined to the parent's path
otherwise.

A route with `keepAlive` that has no `routes` and no `redirect` is mounted once and kept, hidden,
while its siblings are shown, so whatever it holds (a scene, a map) is not rebuilt on return. A
`view` template's `meta.keepAlive` becomes its route's `keepAlive`.

---

Implemented by: [`buildRoutes.tsx`](../../../packages/app-shell/src/frameworks/solid/utils/buildRoutes.tsx).

Pinned by: render vectors `render.routes.redirect-bare` and `render.routes.keep-alive`.

> **Not yet in WE.** A `redirect` starting `./` or `../` is resolved against the redirecting route
> itself rather than its parent, so it misses the page meant. No vector pins it yet. A bare one works.

## The space's views

```json
{ "path": "$views" }
```

A route whose `path` is `$views` is a marker in a `space` template: where the space's own list of
views is routed. The host puts in its place one route per view the space could show, at `/` and the
view's segment, drawing the view template's root. The segment is the space's choice, the view's
`meta.segment` being only a suggestion. The marker MAY stand at any depth of the template's `routes`,
and nothing else on it is read.

- A view the space does not offer is not drawn at its address: the host says so there instead.
- A host MAY add routes of its own at the marker, such as a record's own page.
- A template without the marker has only the routes it declares.

Which views a space has is the [space settings contract](../host-contracts/members.md#space-settings)'s,
which is what a template's navigation strip reads.

---

Implemented by: [`viewRoutes.ts`](../../../packages/schema-system/shared/src/viewRoutes.ts).

Pinned by: render vector `render.routes.views-marker`.

> **Planned.** A vector for a view the space does not offer.

## A route's scope

A route body is drawn where its parent's `$routes` outlet is, but its scope is where it is written:
it sees the `$localState` and `$queries` of the node that lists it and of every node above that one,
the template's root first, and draws the root's shared shapes
([Scope across passes](handlers.md#scope-across-passes)). It does not see what is declared or bound
between that node and its outlet, which it is not inside. What a route receives from the host besides
is the [surface](blocks.md#surface) it is drawn in and its own position in the address, for
[relative paths](#relative-paths). A validator warns when a route reads a local declared on the way to its
outlet, and says to move it to the node with `routes` ([Scope is where a body is
written](values.md#scope-is-where-a-body-is-written)).

---

Implemented by: [`SchemaRenderer.tsx`](../../../packages/schema-system/frameworks/solid/src/SchemaRenderer.tsx)
(`RenderSchema`, `PassScope`), [`buildRoutes.tsx`](../../../packages/app-shell/src/frameworks/solid/utils/buildRoutes.tsx),
[`semanticValidation.ts`](../../../packages/schema-system/shared/src/semanticValidation.ts) (`checkRoutes`).
Pinned by: [`semanticValidation.test.ts`](../../../packages/schema-system/shared/src/semanticValidation.test.ts)
(local scope across a route boundary); render vectors `render.routes.root-local`,
`render.routes.nested-local`, `render.routes.outlet-scope-not-lexical`, `render.routes.ref`,
`render.routes.ref-missing`; validate vector `validate.scope.route-not-outlet-advice`.

## The template's root

The host mounts a template under an address of its own choosing (in WE, `/space/<id>`). A template
MUST NOT depend on what that prefix is: its routes are relative to its root, positions in the address
are read relative to its root, and its links are written relative or from `~/`.

---

Implemented by: [`buildRoutes.tsx`](../../../packages/app-shell/src/frameworks/solid/utils/buildRoutes.tsx).
Pinned by: render vectors `render.routes.start`, `render.routes.nested`.

## A space not held

A host draws a space's template at the space's address only once the space can be drawn. Two kinds
of space cannot be: one whose dataset the person does not hold, and a dataset held that the host's
own records are not in (in WE, one another app made). For those the host draws a **gate** of its own
in place of the template, and decides which by what it knows, in this order:

1. The address is not a space's: the template is drawn.
2. A dataset is on screen: the template is drawn if it is the host's kind of space, and the gate
   (to set it up) if not.
3. The datasets the person holds are known and none answers to the address's space: the gate (to
   join it).
4. Otherwise nothing is settled, and nothing is drawn: neither the gate nor the template.

While the gate stands, or nothing is drawn, **no part of the template is mounted**: not its root,
not its routes and not its panels, so none of its queries is asked of a dataset that is not there or
not the host's. A template therefore never needs a gate of its own, and MUST NOT rely on being
mounted at a space's address before the space can be drawn.

What the gate draws is the host's.

---

Implemented by: [`spaceGate.ts`](../../../packages/schema-system/shared/src/spaceGate.ts) (`spaceGateFor`),
[`TemplateProvider.tsx`](../../../packages/app-shell/src/frameworks/solid/providers/TemplateProvider.tsx).
In WE the gate is the slot `core:spaceGate`, which an app or a deployment may redraw
([Apps as data](../../architecture/apps-as-data.md)).
Pinned by: render vectors `render.space-gate.unjoined`, `render.space-gate.not-we-space`,
`render.space-gate.unknown-draws-nothing`, `render.space-gate.no-space-template-mounts`,
`render.space-gate.we-space-draws-template`.

## Leaving with unsaved work

A node MAY carry `leaveGuard`, an object with two keys:

| Key       | Value                                                                                                                        |
| --------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `when`    | REQUIRED. An expression in the node's scope, its own `$localState` included. Truthy: the node holds work a leave would lose. |
| `message` | Text: what is at stake, in the template's words. Absent, the host words the question itself.                                 |

While a node with a truthy `when` is mounted, a host MUST ask the person before an in-app navigation
or Back leaves the address, and navigate only if they agree; declining leaves the address, the page
and what was typed in it as they were. The rule is the simple one: a guard asks whatever the
navigation, including one that would leave its node mounted (a change of a layout's child route).
The question is the host's own, drawn and answered by the host: a template cannot restyle it, read
whether it is up, or answer it. A host SHOULD ask too when the window is closed or reloaded, where
the platform lets it. `when` is read at the moment somebody navigates, so it holds whatever the work
is by then. Writing view state into the address's query (`syncParam`) is not a navigation, and is
not asked about.

> **Why.** Local state is created when its node mounts and destroyed when it unmounts
> ([Local state](handlers.md#local-state)), so a form's draft goes with its route, silently, the
> moment somebody follows a link. Only the template knows when there is work to lose; only the host
> sees every navigation, and only a question the host asks cannot be made to disappear by the page it
> is about.

---

Implemented by: [`types.ts`](../../../packages/schema-system/shared/src/types.ts) (`LeaveGuard`,
`LeaveGuardsBinding`), [`SchemaRenderer.tsx`](../../../packages/schema-system/frameworks/solid/src/SchemaRenderer.tsx),
[`leaveGuards.ts`](../../../packages/app-shell/src/shared/leaveGuards.ts),
[`askBeforeLeaving.ts`](../../../packages/app-shell/src/frameworks/solid/layouts/askBeforeLeaving.ts),
[`LeavePrompt.schema.ts`](../../../packages/templates/shell/src/LeavePrompt.schema.ts).
Pinned by: render vector `render.routes.leave-guard`; browser case
[`leaveGuard.mjs`](../../../packages/app-shell/tests/browser/cases/leaveGuard.mjs);
[`leaveGuards.test.ts`](../../../packages/app-shell/tests/leaveGuards.test.ts),
[`zodSchemas.test.ts`](../../../packages/schema-system/shared/tests/zodSchemas.test.ts),
[`semanticValidation.test.ts`](../../../packages/schema-system/shared/src/semanticValidation.test.ts).

## Relative paths

One rule decides where every path a template writes leads, for a navigation and a link's `href`
alike:

- **Relative to the route the node is drawn in.** `.` (or nothing) is that route itself, `..` the
  route above it, `./board` a page below it.
- **`~/board`** is from the template's root, from anywhere in it; `~/` is the root.
- **`?sort=new`** is the page on screen, with that query.
- **An absolute path or a URL** is left as written: it leaves the template.
- **Template chrome**, drawn outside every route, counts as the root. **`..` never climbs above the
  root**: it stops there.

**A link is the renderer's to resolve.** A relative `href` on any element (`we-link`, `we-button`, an
`a`) is drawn as the address the rule above gives, so a link and a press on it lead to the same
place. The renderer computes it itself, from the path, the depth of the route the node is drawn in,
and three members of the [navigation contract](../host-contracts/members.md#navigation): `currentPath`,
`segments` and `templateSegments`. The template's root is the segments on screen less the template's
own; a node outside every route resolves from that root. Nothing of the host's router is asked, so a
host that provides the navigation contract draws a template's links as WE does. A renderer with no
navigation contract draws the `href` as written. While `currentPath` is empty — the host's router has
not told the profile where it is yet — a host MAY give the renderer its own address and template
root (`$routeParams.address()`), and the link resolves from those, as a press would; without them it
resolves from `/`.

A validator SHOULD warn about `.` inside a route (a control that goes to the page it is on), and
about more `..` than the route is deep.

A query value a navigation writes is encoded so that it reads back exactly, `:` and `/` left
readable. A path's query parameters are remembered per path for a session: navigating back to a path
without a `?` restores them, and an explicit `?` wins.

> **Why relative.** A section is mounted wherever a space puts it. Links to its own pages, written
> relative, are right wherever that is; `~/` means the same in a header as inside a page, so a
> fragment can move between them without its links changing meaning.

---

Implemented by: [`navigationPaths.ts`](../../../packages/schema-system/shared/src/navigationPaths.ts)
(`resolvePath`, `isRelativePath`, `resolveHref`),
[`SchemaRenderer.tsx`](../../../packages/schema-system/frameworks/solid/src/SchemaRenderer.tsx) (`href`).
Pinned by: `paths.json`; `navigation.json` (`nav.link-*`, `nav.relative-*`, `nav.template-root`, `nav.query-only`,
`nav.absolute`, `nav.query-encoding`, `nav.remembered-query`, `nav.explicit-query-wins`);
[`navigationPaths.test.ts`](../../../packages/schema-system/shared/src/navigationPaths.test.ts).
