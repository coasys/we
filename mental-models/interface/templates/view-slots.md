# View slots and record pages

A **view slot** (`$viewSlot`) is a place inside a template that draws one view, chosen by the community or the reader. A **record page** is the page of one record, at `/record/:entity`, drawn by a view in the same way.

**Why:** A community can change how one place looks without a fork of the template that holds it. The template says what the place is for and gives a default. A view says what it can draw in `meta.draws`, so the host offers only the views that fit.

**Parent:** [Templates](README.md)

<details><summary>How it works</summary>

1. `{ type: '$viewSlot', props: { id, label, accepts, subject, default, byShape } }` marks the place. `expandViewSlots` rewrites it into ordinary nodes before the tree renders ([Node operators](../schema/operators.md)).
2. The host takes the first choice that it can draw:
   - the reader's, in the query parameter `view-<id>`;
   - the community's, in `Space.slotViews`, which `core.setSlotView` writes;
   - with `byShape`, a view made for the entity of the subject;
   - the slot's `default`.
3. The view reads the record it is given as `subject`.
4. `meta.draws` of a view names what it draws: `subject`, and optionally `entity`, `kind` and `slot`.
5. `Space.placedViews` holds the views that a community put in its navigation list, each as a slot and a view. `core.placeView` and `core.removePlacedView` write it.

**Record pages.** The address is `/record/:entity?id=<id>`, with `kind` for an entity that has kinds, such as `CollectionBlock`. The page is itself a view slot (`RECORD_SLOT`). The reader chooses with `view-record`, and the community with the key `record:<Entity>` in `Space.slotViews`. The default is the view that the template names in `meta.recordViews`, else a view whose `meta.draws` matches, else the generic `RecordPage` (`recordViewCandidates`). A view for one kind is used before a view for the whole entity.

How a view gets a route of its own: [Views](views.md). The `Space` record: [Spaces](../../data/spaces/README.md).

</details>

<details><summary>Where in the code</summary>

- [viewSlots.ts](../../../packages/schema-system/shared/src/viewSlots.ts): `expandViewSlots`.
- [recordViews.ts](../../../packages/schema-system/shared/src/recordViews.ts): `recordViewCandidates`, `recordRouteBody`.
- [recordSlot.ts](../../../packages/app-shell/src/shared/registries/recordSlot.ts): `RECORD_SLOT`, `recordSlot`.
- [packages/templates/views/src/views/](../../../packages/templates/views/src/views): `RecordPage`.
- [docs/architecture/views.md](../../../docs/architecture/views.md): views and view slots in depth.

</details>
