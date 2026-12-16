# @we/template-views

WE's built-in **views**: the parts a space is made of, each a template of its own. A community turns them
on, orders them, or copies one and changes it, without touching the space template around them.

[Views](../../../docs/architecture/views.md) explains the idea, and how a space template says where its
views go.

## What it exports

`BUILT_IN_VIEWS` holds each view under the id a space's list names it with:

| Id         | Export         | Shows                                     |
| ---------- | -------------- | ----------------------------------------- |
| `about`    | `aboutView`    | The space's description, people and place |
| `cards`    | `cardsView`    | Posts, people, calls and more, as a feed  |
| `graph`    | `graphView`    | The space's records as a map              |
| `globe`    | `globeView`    | People and spaces on the earth            |
| `boards`   | `boardsView`   | The space's work, arranged on boards      |
| `calendar` | `calendarView` | Events by date                            |
| `flux`     | `fluxView`     | Flux channels and conversations           |

`recordPage` and `RECORD_ROUTE_PATH` are the page for one record. The host adds that page itself, so it is
not in the list.

Being here does not put a view in a deployment. The seed's `views` list does that, and its order is the
default order.

## Changing one

- **An id is permanent.** It is stored in spaces and in people's settings. Moving a file is fine; renaming
  an id loses the view for everyone who had chosen it.
- **A view knows only that it is inside a space.** It must not assume what surrounds it, which address it
  was given, or which other views exist.
- **Set `meta.role: 'view'`.** Without it the template counts as a whole space template.
- Everything here is data and plain functions, with no framework import. Shared pieces come from
  [`@we/template-kit`](../kit/README.md).

To add a view, follow [Views](../../../docs/contributing/surfaces.md#views) in the contribution guide. Also
export it from `src/Views.schema.ts`, which is where the schema validator starts.

## Testing

```bash
pnpm --filter @we/template-views test
pnpm validate:schemas
```

The tests fail when a view is here but missing from the shell's catalogue, or the reverse.
