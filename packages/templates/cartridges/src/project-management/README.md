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

- **StateOfAffair** is the goal node. Its fields are `title`, `modality` (kept), `description` (SoA v1's
  `outcome`), `status`, `confidence`, `priority`, `assignee`, `tags` and `source`, on the `soa://` predicates
  v1 used. The tree is the existing containment relation (`children`, predicate `we://child`, read backwards as
  `partOf`), ordered and many-valued, so there is no `rel_parent`.
- **WorkItem** is `title`, `description`, `priority` (urgent, high, medium, low), `rank` (a number, so the
  backlog orders numerically), `size` (S, M, L), `owner`, `due` and `link`. It sits under a StateOfAffair, in
  its `children`.

## Flow

**Work**: Backlog, Ready, Doing, Review, Done. Moves: Make ready, Start, Ask for review, Finish, and Send back
(Review to Doing). A work item with no step yet reads as Backlog.

## Views

All four draw the space and sit in the `plan` slot (the page `/plan`), under the bundle's row.

- **Goals** the goals as an outline with progress ("2 of 15 done") rolled up to each goal.
- **Backlog** the work not done, in rank order, each with its link.
- **Board** one column for each step, a card for each work item.
- **Work item** one item: its fields, its link, a Back to Backlog button. Opened with `?item=<id>`.

## What is not carried from SoA v1, and why

- `soa://` relations other than containment: kept, as eight many-valued relations (`supports`, `contradicts`,
  `similar`, `same`, `requires`, `enables`, `refines`, `blocks`), because the manifest supports many-valued
  relations. Nothing draws them yet.
- `issues` on a StateOfAffair: not carried. `WorkItem.link` replaces it, one link on the item that has it.
- `due` on a StateOfAffair: not carried. No view needs it; add it when one does.
- `rel_parent`: not carried. Containment says it.
- The outline stops at five levels (`DEPTH`), since the expression grammar is closed and cannot recurse.
- A view that draws the space fits every slot that shows the space, so these views are also offered in those
  slots' switchers. A new `draws` subject for the plan would narrow that.
- `ActionItem` (what a call writes down) overlaps with WorkItem; they are separate shapes for now.
