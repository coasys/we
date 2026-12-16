# Project management

State of Affairs and project planning as one bundle of social DNA (`bundles/project-management.bundle.json`,
a build output, gitignored). It is DNA only: shapes, a flow and views, with no shell, theme or app, so it adds
planning to any space without changing how the space looks. The seed lists it (`"bundles": ["coasys",
"project-management"]`), so it is built in, and anybody can install the file. Once a space has its shapes the
bundle gets its own row under Social DNA, and its four views sit under that row.

| File                         | Holds                                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| `id.ts`                      | The bundle id, `project-management`                                                                  |
| `model.ts`                   | The two shapes and the Work flow, with an interpretation hint on every class and property            |
| `views.ts`                   | Goals, Backlog, Board and Work item, views of the `plan` slot                                        |
| `sample.ts`                  | Alice, Bob and Carol and a plan of fifteen work items, links under `https://github.com/example/app/` |
| `index.ts`                   | `projectManagementBundle()` and the exports                                                          |
| `project-management.test.ts` | Pins the classes, the flow, and that every view draws the sample data                                |

## Shapes

People see **Goal** and **Work item**: each shape sets `display.label`, the one optional display name a record
type can carry, read by the sidebar, the shape page, pickers and kind labels through `typeLabel`
(`packages/app-shell/src/shared/shapes/recordDisplay.ts`). The stored class names stay `StateOfAffair` and
`WorkItem`, with the `soa://` predicates, so the bundle stays compatible with SoA v1.

- **StateOfAffair** (shown as "Goal") is the goal node. Its fields are `title`, `modality` (kept in the data,
  default `intention`, never shown or asked for by a view; the AI extraction writes `intention` for goals),
  `description` (SoA v1's
  `outcome`), `status`, `confidence`, `priority`, `assignee`, `tags` and `source`, on the `soa://` predicates
  v1 used. The tree is the existing containment relation (`children`, predicate `we://child`, read backwards as
  `partOf`), ordered and many-valued, so there is no `rel_parent`.
- **WorkItem** (shown as "Work item") is `title`, `description`, `priority` (urgent, high, medium, low), `rank` (a number, so the
  backlog orders numerically), `size` (S, M, L), `owner`, `due` and `link`. It sits under a StateOfAffair, in
  its `children`.

## Flow

**Work**: Backlog, Ready, Doing, Review, Done. Moves: Make ready, Start, Ask for review, Finish, and Send back
(Review to Doing). A work item with no step yet reads as Backlog.

## Views

All four draw the space and sit in the `plan` slot (the page `/plan`), under the bundle's row. Each says
`draws: [{ subject: 'space', slot: 'plan' }]`, so no other part that shows the space offers them. The
sidebar names them plainly ("Goals", "Backlog", "Board", "Work item"), and the page's bar shows the icon of the
one on screen.

- **Goals** the goals as an outline with progress ("2 of 15 done") rolled up to each goal. **New goal** makes a
  goal at the top; **Add a smaller goal** and **Add work item** on a goal make one under it.
- **Backlog** the work not done, in rank order, each with its link. **New work item** adds one, under no goal.
- **Board** one column for each step, a card for each work item. **New work item** sits in the Backlog column.
  Where nothing exists yet, each page says what to do in one line.
- **Work item** one item: its fields, its link, a Back to Backlog button. Opened with `?item=<id>`.

## What is not carried from SoA v1, and why

- `soa://` relations other than containment: kept, as eight many-valued relations (`supports`, `contradicts`,
  `similar`, `same`, `requires`, `enables`, `refines`, `blocks`), because the manifest supports many-valued
  relations. Nothing draws them yet.
- `issues` on a StateOfAffair: not carried. `WorkItem.link` replaces it, one link on the item that has it.
- `due` on a StateOfAffair: not carried. No view needs it; add it when one does.
- `rel_parent`: not carried. Containment says it.
- The outline stops at five levels (`DEPTH`), since the expression grammar is closed and cannot recurse.
- A work item made from the Backlog or the Board sits under no goal, so the Goals outline does not show it until
  it is moved under one; nothing moves it yet.
- `ActionItem` (what a call writes down) overlaps with WorkItem; they are separate shapes for now.
