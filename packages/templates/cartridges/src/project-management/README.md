# Project management

State of Affairs and project planning as one bundle of social DNA (`bundles/project-management.bundle.json`,
a build output, gitignored). It is DNA only: shapes, a flow and views, with no shell, theme or app, so it adds
planning to any space without changing how the space looks. The seed lists it (`"bundles": ["coasys",
"project-management"]`), so it is built in, and anybody can install the file. Once a space has its shapes the
bundle gets its own row under Social DNA, and its views sit under that row: Goals, Backlog and Board, with the
page for one goal under Goals and the page for one work item under the Backlog and the Board.

| File                         | Holds                                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| `id.ts`                      | The bundle id, `project-management`                                                                  |
| `model.ts`                   | The two shapes and the Work flow, with an interpretation hint on every class and property            |
| `views.ts`                   | Goals, Backlog and Board, views of the `plan` slot, and the Goal and Work item pages inside them     |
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
  `outcome`), `status`, `confidence`, `priority`, `tags` and `source`, on the `soa://` predicates
  v1 used, and `assignees`, a many-valued relation to members of the space (see Who has it) under
  `soa://assignee`. The tree is the existing containment relation (`children`, predicate `we://child`, read backwards as
  `partOf`), ordered and many-valued, so there is no `rel_parent`.
- **WorkItem** (shown as "Work item") is `title`, `description`, `priority` (urgent, high, medium, low), `rank` (a number, so the
  backlog orders numerically), `size` (S, M, L), `due` and `link`, and `owners` (see Who has it). It sits under a StateOfAffair, in
  its `children`.

## Who has it

`WorkItem.owners` and `StateOfAffair.assignees` refer to **members of the space**, by DID: many-valued, so a
shared item has two people, and never free text. They are the DID bag `WeNode.participants` and `mentions`
are (`target: ''`, not polymorphic), and a value is the DID `identity.memberDids` lists for the person.

- A filter lists the space's human members once each, by profile name (`identity.memberDids` is one DID per
  person however many devices they have; a member whose profile has not arrived is left out of the list until it
  does). A card, the work item page and the goal page draw each owner's name, or "Someone" when no profile has
  arrived, never a DID.
- **A bot is never listed or drawn as an owner.** A bot is an agent whose profile says `kind: 'bot'` (the same
  word the Feed reads for its bot authors).
- **Setting them.** The work item page's Owner field and the goal page's Carried by field each carry a menu
  (`agentRelationPicker` in `@we/template-kit`): the space's human members once each, "(you)" on the viewer,
  no bot, a tick on whoever has it, and a search box. Pressing a member adds or removes their DID with
  `record.update`, which writes the whole list. A person who has left the space and still holds the item stays
  in the menu, ticked, so they can be taken off, as does a member whose profile has not arrived yet ("Someone").
- **Interpretation.** The AI is asked for the name as the transcript gives it ("Alice"; a first name is
  enough), never a group or a bot, and nothing when nobody was named. It is not handed the members' DIDs (the
  executor takes `{ speaker, text }` turns and nothing else), so the host resolves the names when a person
  keeps the suggestion (`@we/app-shell`, `interpretation/agentRelations.ts`): a name is the whole name or the
  first name of exactly one human member, ignoring case. A bot, a name nobody has and a name two members share
  are dropped, and the DIDs of the rest are added, one link each, in place of the staged names. The members
  are those of the suggestion's own space: a suggestion kept after the person has moved to another space is
  refused, and nothing is dropped. A URI property of another shape (one value or many) is not a relation of
  members and keeps its staged value.
- Why not the `Involvement` records: a bundle cannot ship `InvolvementType` kinds (only a starter's records
  do), interpretation writes the fields and relations of a record and cannot propose an `Involvement`, and the
  board and backlog filters would need a second query and a join per card.

## Flow

**Work**: Backlog, Ready, Doing, Review, Done. Moves: Make ready, Start, Ask for review, Finish, and Send back
(Review to Doing). A work item with no step yet reads as Backlog.

## Views

Goals, Backlog and Board draw the space and sit in the `plan` slot (the page `/plan`), under the bundle's row.
Each says `draws: [{ subject: 'space', slot: 'plan' }]`, so no other part that shows the space offers them. The
page's bar shows the icon of the one on screen.

Goal and Work item are pages for one record. Each says `draws: [{ subject: 'record', entity: 'StateOfAffair' }]`
(`'WorkItem'`) and nothing else, and `contexts: ['page', 'panel']`. They read the record as `subject.id`, never the
address. A list opens one with `navigation.navigate('~/record/WorkItem', { query: { id } })`, so the record has an
address to share and Back returns to the list. The record page draws them, and so does the inspector on a canvas.
The sidebar lists each under its shape in Social DNA ("Goal", "Work item"). See `docs/architecture/views.md`,
"A page for one record, opened from a list".

- **Goals** the goals as an outline with progress ("2 of 15 done") rolled up to each goal. **New goal** makes a
  goal at the top; **Add a smaller goal** and **Add work item** on a goal make one under it.
- **Backlog** the work not done, in rank order, each with its link. **New work item** adds one, under no goal.
- **Board** one column for each step, a card for each work item. **New work item** sits in the Backlog column.
  Where nothing exists yet, each page says what to do in one line.
- **Goal** one goal: where it sits, how far it is, the work directly under it and the smaller goals
  it breaks into. Opened from a goal's name at `/record/StateOfAffair?id=<id>`.
- **Work item** one item: its fields, its link and its history. Opened from a row or a card at
  `/record/WorkItem?id=<id>`. It has no back button of its own: the browser's Back returns to the list.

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
