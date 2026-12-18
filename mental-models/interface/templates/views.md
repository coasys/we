# Views

A **view** is a template with `meta.role: 'view'` that renders one page of a space, at one URL segment (`meta.segment`). A space template marks where its views go with a `$views` route. The host expands that marker into one route per view. Which views a space shows comes from three lists: the seed's `views` (the deployment), `Space.enabledViews` (the community) and `SpacePreference.hiddenViews` (each agent).

**Why:** The route table holds a route for every view that can render here, and a gate in each route body asks if the space offers that view. A view that is switched on or off then changes only what renders, and the router is not rebuilt (`viewResolution.ts`). Segments are assigned over all available views in a stable order, so a shared link keeps its address when the community changes its views.

**Parent:** [Templates](README.md)

<details><summary>How it works</summary>

1. The seed's `views` list selects the views that the build includes: `about`, `cards`, `graph`, `globe`, `boards` and `calendar` in WE's own seed. `generate-views` writes the registry file `bundledViews.generated.ts` from it and from the `CATALOGUE` in `generateViewRegistry.mjs`.
2. `resolveRoutableViews` gives a `ResolvedView` (id, segment, schema) for each available view.
3. `expandViewRoutes(routes, views, gate)` replaces each `$views` marker, also inside nested `routes`, with:
   - one route per view at `/<segment>`. Its body is a node operator `$if`: the view while its id is in `gate.activeIds`, else `gate.notInSpace`;
   - the `gate.extraRoutes`, for example the record page;
   - an index route at `/` that names no view;
   - a catch-all `/*` that draws `gate.notHere`, only if the template has no catch-all at that level.
4. When a space is open, the host redirects its bare address to its first view.
5. `resolveSpaceViews` reads the community's list with `resolveEnabledViews`, then removes the agent's hidden views. An unset list means "not decided", not "none", and the seed's order applies. The stored order is the navigation order. An id that this build does not have is left out of the resolved list but kept in the stored list.
6. A space template reads `navigation.viewNav` for its navigation, which is the same resolved list.
7. Each view root gets `data-we-view` and `data-we-view-name`, so the editor can find the boundary of a view.

A view can give a place inside it to another view, and a record has a page of its own: [View slots and record pages](view-slots.md). The `Space` and `SpacePreference` records: [Spaces](../../data/spaces/README.md).

</details>

<details><summary>Where in the code</summary>

- [viewRoutes.ts](../../../packages/schema-system/shared/src/viewRoutes.ts): `VIEWS_MARKER`, `SPACE_ROUTE_PATH`, `ResolvedView`, `ViewGate`, `expandViewRoutes`, `hasViewsMarker`.
- [viewResolution.ts](../../../packages/app-shell/src/shared/viewResolution.ts): `resolveEnabledViews`, `preserveUnknownViews`, `idListOf`, `resolveRoutableViews`, `resolveSpaceViews`, `viewSettings`.
- [packages/templates/views/src/views/](../../../packages/templates/views/src/views): `AboutView`, `BoardsView`, `CalendarView`, `CardsView`, `FluxView`, `GlobeView`, `GraphView`, `RecordPage`.
- [viewRegistry.ts](../../../packages/app-shell/src/shared/registries/viewRegistry.ts), [packages/app-shell/scripts/generateViewRegistry.mjs](../../../packages/app-shell/scripts/generateViewRegistry.mjs).
- [docs/architecture/views.md](../../../docs/architecture/views.md): views in depth.

</details>
