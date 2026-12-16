# Boards

How work is arranged in WE, and why the arrangement is a different fact from the work.

This is the reasoning behind `taskBoard` in `@we/template-kit`, `arrangedBoard` in the app shell's
host sources, the board actions on `spaceStore`, and the `Boards` view. Read it before changing any of
them — most of what follows is decisions that look arbitrary from the code alone, and three of them
are the difference between a board that loses work and one that cannot.

## The founding decision

> **State is a fact about the work. Position is a fact about the pair.**

A task's state is read by every surface in WE — the boards, an agent through MCP, a peer's node, a
view written next year. Where that task sits on _one_ board is that board's business alone. The state
is the task's `status`, or, once a workflow governs the task, where its run stands ([below](#when-a-state-asks-for-agreement)).

The scenario that settles it: the same task on a community sprint board and somebody's personal
board. One person drags it to Done. On the other board it sits under "Thursday". Is it done?
Obviously yes — so state cannot be derived from position, because position is plural the moment a
second board exists.

Everything below follows from that one sentence.

## Board and kanban are not two words for one thing

> **A board is the record. Kanban is the arrangement.**

A board is a `CollectionBlock` holding columns — the thing `ops.core.createBoard` makes,
`ops.core.makeSpaceBoard` and `ops.core.openBoardFor` find, `ops.core.addBoardColumn` adds to and `arrangedBoard` works out. Kanban is one way of
_reading_ one: cards in columns standing for states, moved across as the work moves. `KIND.board`
has said so all along, calling it "a kanban board holding columns" — kanban is the adjective and
board is the noun.

So the code says **board**, everywhere and without exception: the predicate `we://board`, the stored
`kind`, every store action, the `taskBoard` fragment, the `boards` view id. Those are records, API
and stored values; renaming any of them is a migration or a silent breakage, and there is nothing to
gain from it, because the two words were never competing.

What readers see is a separate question, answered per surface:

- **The `Boards` view says "Boards".** It lists board _records_ and has a picker, which is what the
  plural noun is for — and nothing sits beside it that the word could be confused with.
- **The Workshop template's tab says "Kanban".** It is the one surface in WE where the freeform
  spatial arrangement and the column-per-state arrangement are _adjacent tabs_, and Miro, Trello and
  Jira all call one or the other a board. "Canvas | Board" asks somebody to tell apart two things
  the word covers equally well; "Canvas | Kanban" does not.

**This is a distinction, not drift — do not "fix" it in either direction.** Renaming the code to
kanban discards a useful noun and costs a data migration; renaming the Workshop's tab to Board
reintroduces the ambiguity it was changed to remove. If a space's sections ever grow a canvas
beside the `Boards` view, that view faces the same question this template already answered.

## The structure

```
Board      CollectionBlock { kind: 'board', gathers? }   children ⇒ its columns, in order (owned)
 │                                                        arranges ⇒ cards it holds in no column
 └─ Column CollectionBlock { kind: 'column', slug? }      arranges ⇒ its cards, in order (positioned)
      ⇢ TaskBlock…                                        (owned by the space, or by a call)
```

Two relations, and the difference between them is the whole design.

**`children` is ownership.** Every walker in the codebase reads it that way: `deleteBlocks` recurses
through it, `reconcileBlocks` diffs against it, the graph's collection expander opens it, an `include`
on a call returns it. A board's columns are its children because that is true of them — delete the
board and the columns should go.

**`arranges` is position.** A column arranges cards it does not own. The cards live wherever they
live — loose in the space, or as a call's children — and the column holds an ordered list of them.
Deleting the column therefore cannot reach a card, by construction rather than by any code being
careful. Before `arranges` existed a column's cards sat in its `children`, and the only thing saying
"these are not owned" was `kind: 'column'`, a free label registered nowhere. A recursive delete of a
call whose board held a card from elsewhere would have deleted that card. A fact that changes what
code may do to a record travels with the record, or the link — the same argument the `mode` field
makes — and this is that fact, on the link.

## What a board gathers

A board's **candidate cards** and a column's **membership** are different questions, and conflating
them was a real bug: every board showed the whole space, so a hiring pipeline and a content calendar
were one card set with different column headings.

| Board                   | `gathers`                           | Its cards                                       |
| ----------------------- | ----------------------------------- | ----------------------------------------------- |
| **Everything**          | the space collection (`Space.root`) | all top-level work in the space — the catch-all |
| **A container's board** | that container                      | that container's own work                       |
| **One somebody made**   | nothing                             | only what somebody put on it                    |

Interpretation files what every call finds into the space collection, with the call as its provenance
(`extractedFrom`), so a call's finds are on **Everything** and a call needs no board of its own. A
view that wants one call's work picks it out of Everything by provenance rather than by board. A space
made before spaces had a collection keeps an Everything that gathers from the `Space` record, which a
board reads as the whole space.

`gathers` is **on the board**, and it used to be inferred. Which board was canonical for a container
was a fact the container held (the space's `board` role, `CollectionBlock.board`), and every surface that
rendered a board compared the open board against that link to decide whether it gathered: the Boards
view computed it, the Workshop passed a literal, and a third surface — an agent, a record page, a
mobile view — would have had to learn the rule or silently show everything or nothing. The two facts
are separable. **Canonical-ness stays on the container**, as a single-valued link, because two boards
claiming to be _the_ one is a race that has to converge. **What a board draws from is the board's own
fact**, because two boards both gathering from a call is merely two boards showing the same work. A
board that knows what it gathers can be rendered by anything that has its id.

A made board's **membership is the union of its columns' `arranges` and its own** — no separate
relation to keep in step. Placing a card anywhere on the board makes it a member; which _column_ shows
it is still its `status`, so a member marked done elsewhere moves to that board's done column rather
than falling off it, and one whose state no column here names drops to Unplaced. The board arranging
cards **directly** is how a made board keeps work that is on it but in no column — what a deleted
column leaves behind.

**Curating is safe only because Everything exists.** It gathers, it is unanchored, and nothing in the
space can hide from it — so a card nobody has triaged is always somewhere, and every other board is
free to hold only what it is about. That is the whole reason the catch-all is a _board_ rather than a
fallback inside every board. It is also why a board with no record shows **nothing** rather than
everything: the view gates on `boardLoaded`, so that state reads as loading, and an empty made board
stays distinguishable from a broken one.

## Two kinds of column

A column carries a **`slug`**: the `status` value it stands for. That single field is what makes a
column one of two quite different things.

|                   | **Bound column** (`slug` set)                        | **Local lane** (`slug` empty)                       |
| ----------------- | ---------------------------------------------------- | --------------------------------------------------- |
| What is in it     | every task whose state matches, plus its arrangement | only what somebody put there                        |
| Dropping a card   | changes the state — **every board follows**          | writes one link — this board only                   |
| New matching work | arrives on its own                                   | never arrives on its own                            |
| On other boards   | their column for that slug shows it                  | invisible there; the card sits in its status column |

A lane is how somebody organises without imposing: "Thursday", "Waiting on Ana", "Discuss at
standup". Never filling itself is the price of claiming no shared meaning, and it is the right
price — a lane called "Thursday" has no business collecting interpreted work. A lane that turns out to
matter is **promoted** by naming it in Settings → Vocabulary, which makes it a slug and gives it a
`semantic`; from then on it behaves like any other bound column, on every board.

A card placed in a lane is excluded from the status columns **on that board only**, or it would
appear twice.

**A board of lanes is the containment kanban.** The showcase's Boards template — columns of composed
posts, where a card's column is simply where it sits — is the same `taskBoard` fragment over another
entity with `lanesOnly` set. There used to be a second fragment for it in the portable kit; it was the
special case of this one where nothing binds, and two things called kanban with different membership
rules was a trap for anybody authoring a template.

**A bound column stores no title of its own** unless somebody renames it on that board. Its heading
reads the state's _current_ name, so a state renamed in the vocabulary renames its column on every
board. Storing the name at creation froze the vocabulary as of the day each board was made.

## Why a _gathering_ board's membership is a query and not containment

The obvious design is pure containment: a card is in To-do because To-do's list holds a link to it.
It is rejected, and not because the link is hard to write — an interpretation pass knows which call it
ran on and could write it in a few lines. It is rejected for four reasons that all follow from
membership _being_ the link:

1. **Membership would have to be maintained per board, forever.** A board created tomorrow is empty
   of yesterday's work unless creating a board backfills links from every existing task. Every new
   board is a backfill; every new task is a fan-out across every board that should show it.
2. **The fan-out is one member's node writing into everybody's containers.** Interpretation runs
   wherever the election lands. That node would write into boards it has not synced, or that were
   made while it was offline.
3. **The failure modes are opposite, and this is what decides it.** When containment goes wrong the
   task is _invisible_ — "in the space but on no board" is a negative over link sets and no query
   finds it. When the query design goes wrong the task shows up somewhere obvious: its status
   column, or the unplaced column. **Silently gone versus visibly misfiled** is not a close call for
   a system whose point is that a community's work survives.
4. **The common case costs nothing.** A pass writes N tasks and zero board writes.

So: **a column is a saved query with an arrangement.** Keep that sentence in mind whenever the
design looks like an awkward hybrid — a smart playlist you can also hand-order is the same shape,
and it is well understood.

The same rule decides how a **new state** reaches boards. Fanning a column out to every board when a
state is named is the write pattern above. Instead the space's own board gains the column when the
state is named — one write, by the one person who acted, on the one board whose job is to show all
the work — and every other board offers "add a column for this state" from its Unplaced column the
first time work in that state turns up there. A board somebody made is theirs to shape.

The column is the naming's own: `core.createTaskState` finds the board the space's `board` landmark
names and calls `core.addStateColumn` for it in the same transaction, so whoever names a state —
Settings, an agent, a template — gets the column, and a space with no board landmark gets none. It hands
the column the states in the community's order (`Space.taskStates`), then any it has not placed, with
withdrawn ones left out and the new one last, which is what decides whether the column stores a title
of its own. The nested call joins no queue of its own, so a column added at the same moment for the same
state can make a second one, which the board tolerates like any duplicate.

## Why this survives a partition

The property worth stating on its own, because it is what the design buys:

> The link state can be inconsistent and the board still renders exactly one answer.

Two people drag the same card to different columns while partitioned. The `status` scalar converges
(last write wins). The links may end up saying the card is in **both** columns or in **neither** —
and either way it displays in exactly one place, because status decides which column shows it and
hints are advisory. A stale hint in a column whose slug no longer matches is ignored, and cleaned up
the next time anything writes that column.

Containment has no such fallback: inconsistent links there mean a card that is genuinely nowhere.

## Ordering

Card order within a column is `arranges` on an ordered relation:

```ts
arranges: { target: '', cardinality: 'many', predicate: 'we://arranges', ordered: true }
```

That is an RGA in the executor (`rust-executor/src/perspectives/ordering/linked_list.rs`): each
entry is `{item, after, pid}`, one winner per item by highest pid, concurrent inserts fork and
linearise deterministically. Three things follow that this design depends on:

- Two people arranging the same column converge, **to the same answer on every peer** — the pid
  tiebreak exists so that link arrival order, which peers do not share, cannot decide it.
- The executor **diffs** before writing, so assigning the whole array emits entries only for what
  actually moved. Writing a column's full order does not stomp a concurrent move of a card you did
  not touch.
- Nothing is deleted; superseded entries are never selected. So a partition merges on rejoin.

**A `position` scalar was refused for the obvious reason**: two people reordering write the same
number and one answer is lost. So was holding the order in a JSON blob on the board — that is a
read-modify-write on one field, so two people arranging _different_ columns would clobber each
other. Conflict-free ordering is why each column needs its own identity, which is why columns are
records rather than configuration.

**The strategy is not baked into WE.** `RelationSchema.ordered` is a boolean in the neutral manifest
and the AD4M generator turns it into `linkedList`. When ad4m gains other strategies, widening that to
name one is two files — the manifest type and the generator — and nothing else in WE reads it. WE's
contract with the ordering is only _assign an array, read an array_.

When writing an order, write **the column's whole order** and let the executor's diff decide what
actually moved. Ids still in `arranges` that the column no longer shows (stale hints for cards whose
state changed elsewhere) follow after it; where they sit cannot matter, since nothing displays them.
What to avoid is writing an order that moves cards nobody touched, which claims positions and can
overwrite somebody else's concurrent drag.

**The whole order is not always what `we-sortable` hands over.** A column showing all of itself
hands over all of itself, and that used to be the only case. A column showing _part_ of itself —
the people filter hiding cards, or one person's row — hands over only the part, and "that, then
everything else" sends every card the reader could not see to the bottom of the column, for
everyone, with nothing on screen to say so. So every drag also passes the column's order as the
board draws it unfiltered (`contents[column].order`), and `spliceSubsetOrder` puts the moved cards
back into the slots they occupied: hidden cards keep theirs, and a card arriving from another column
is seated beside the visible neighbour it was dropped next to. A column showing everything hands
over the same list either way, so the splice changes nothing there.

**A move is one transaction.** Leaving one column, joining another and — for a bound column — the
status write land as a batch, so no reader catches the card in two columns or in none. Removing a
column hands its cards to the board and deletes the column in the same batch, for the same reason.

## Where the working out happens

Which cards a column shows, in what order, what is left over and what a heading says are one call:
`arrangedBoard({ board, columns, records, states })`, a function the host registers and the fragment
reads everywhere it needs a list. It answers with the caller's own column and card objects — never
copies — because the renderer keys `$each` rows by reference, and a fresh object per push would
remount every column and the sortable inside it on every change anywhere.

It was expressions first — a nested comprehension per column, the same string inlined in a heading's
count and an `$each`'s items — and twice it computed the wrong thing where nothing could see. The
routing table sends computation the library lacks to a host function; the tests moved with the
rules and gained types (`app-shell/tests/arrangedBoard.test.ts`).

The fragment feeds it **three subscriptions**: the board (its `children` hydrated, for the column
order), the columns as records of their own (for their contents), and everything in scope (the pool).
Two for the structure rather than one because a card moving between columns changes a _column's_
links and not the board's, so a subscription on the board alone is not obliged to re-run and a card
hydrated through it could stay as it was. That is the client library's invalidation behaviour; the
function's docblock records it so the fragment need not.

**The pool is unbounded.** A limit on it was the one place this design broke its own rule: the card
past it did not land in Unplaced, it vanished. A board that outgrows one subscription wants paging,
which is a different feature.

## Who is on the work

A board with `people` also reads the `Involvement` records — one person's part in one record, see
`docs/architecture/relations.md` — and draws it three ways, all worked out in `arrangedBoard`:

- **Faces on each card** — assignees, then reviewers, as one stack of three and a count, at the
  card's right edge. By what a kind _means_ rather than its slug, so "Assigned" renamed to "Owner"
  still draws as the assignee. A reviewer is ringed in red (`TONE_BY_SEMANTIC`), which is the whole
  of how the two are told apart. The stack is the picker's trigger; a card with nobody on it shows a
  dashed empty face in the same place. Hovering a stack names the people in that stack and their
  part — each stack has its own hovercard.
- **A filter above the board**: a row of faces for the people on a card here, you first — press to
  narrow, press again to let go — ending in a chip that opens every member, searchable. How the rest
  are drawn is its own small control beside it:
  - **Dim**, the default. Nothing moves, so a filtered board keeps its shape and every column still
    says how loaded it is — which is the reason it is the default rather than a nicety.
  - **Hide.** The others leave the columns; a heading reads "2/5", matched of total.
  - **A row per person.** The headings once, then a band per chosen person — or, with nobody chosen,
    per person on any card here — plus one for work nobody is on. A card two people are on is in
    both rows, which is true.

The decisions that look arbitrary from the code:

**The creator is not on a card.** Every board that has settled this puts only whoever is on the work
on a card's face; who made it is history, and lives on the interpreted mark's tooltip and at the foot of the
inspector. On an
interpreted card the author is whichever member's node ran the pass, not who proposed the work, so the
name was false as well as prominent — an interpreted mark says what is true.

**Declined is not being on it.** A "not going" never matches a filter, and never puts somebody in a
row.

**A drag in a row changes state and never person.** Each band's cells trade cards only with each
other. Moving a card from Ana's row into Ben's would have to mean reassigning it, which is a claim
somebody makes about another member — the card's menu makes that claim, deliberately, and a gesture
aimed at a column should not make it as a side effect.

**The chosen people are in the address and the mode is not.** `?who=` is view state a link should
carry — "look at what Ana is on". Dim or hide is a way of reading, remembered per device, and a link
should not impose it.

**`participants` is not this.** A call's roster is membership a machine observed; an involvement is
intent a person stated. The board, the calendar and anything else asking "who is on this" read
involvements.

## When a state asks for agreement

A task state can ask for agreement before work enters it: `TaskState.approvals` (how many distinct
people) and `TaskState.approverKind` (an involvement kind whose holders on the task are the only ones
who count — its reviewers, say). The first state that asks for any turns the space's states into a
**workflow**, and the rest of this section is what changes when it does. The mechanism is the backend's
workflow port (`WorkflowPort` in `@we/backend-shared`; see [workflows.md](./workflows.md)); what task states mean as a
workflow is `packages/app-shell/src/shared/taskWorkflow.ts`.

**A state can also ask for something to be there, and the states can have a rule.** `TaskState.evidence`
says what must exist before a task enters the state — "a document in response to it" — and a drop
into it is refused until it does. `Space.taskWorkflowRule` says how a card may move between the states in
their order: anywhere (the default), on to the next, or on and back one. A move the rule does not allow
is refused on the board before anything is sent, since every member holds the rule and the answer
would be the same after a round trip. Both are edited in the space's Vocabulary settings with the
fields a workflow's step uses in the Workflows editor (`stepRequirementFields` in the template kit), and both
compile through the same lanes compiler a written workflow does, so "on and back one" means the same thing
on a board and in a workflow.

**A drop asks rather than writes.** Into a state that asks for nothing, it moves the card as before,
drawn ahead of the round trip. Into a state that asks for agreement, nothing is written and nothing
is drawn ahead: the card stays in its column and gains a line saying where it asked to go, how many
of the approvals it has and whose they are. Somebody whose approval would count sees Approve;
somebody who asked sees Withdraw. When enough people have asked, the move happens on every device.

**A task's state is its run's, once it has one.** A task enters the workflow the first time anybody moves
it, and from then on its state is where its run stands, and nothing writes it to the task: `status` is
no longer written after a move. Where no workflow governs a task (no state asks for agreement, or the
task has never moved since one did), `status` is a plain field, written as before. So the read rule is
one line, `recordState` in `packages/app-shell/src/shared/runStates.ts`: the run's state where the task
has one, otherwise the field's. Every read a template makes gets it already applied: the host lays each
governed task's run state over its `status` in every row a read answers (`withRunStateReads`, beside
the predictions over the same bindings), so a card, a filter, a list of open work or a canvas colour
that reads `status` reads the task's state without knowing workflows exist. A read whose `where` names
`status` at its top level is asked of the backend without that condition, and judged on the filled
rows. `arrangedBoard` reads the run first itself. Turning agreement on needs nothing done to the tasks
already there: each keeps the state its field says until its next move puts it into the workflow there.
Turning it off hands each governed task's state back to its field, written by whoever administers the
space, so no task steps back to where it stood before its first move.

**A task enters the workflow where it already stands.** By the time anybody moves a task it already has a
state, so every move passes it as `from`, and a task the workflow has not seen enters there rather than
restarting in the first column. How a backend does that is its own: the AD4M adapter keeps an entry
state no board shows and places the run out of it. A task made straight into a column that asks for
agreement starts in the first column that does not, and asks: the template makes it with
`ops.core.addTaskToColumn` in the state the `entryFor` host function names, arranged into the column
it was made in, and asks for the column's state once it exists. Until the move happens that
arrangement is a stale hint the board passes over, so the card is drawn in its entry state's column;
once it happens the card is in the column it was made in, where it was put.

**A task's state changes through one ask.** The drop, the Approve and Withdraw on a card, an agent
acting for somebody, and Keep on a suggestion all call `workflows.move(vocabulary.taskFlow, task, to)`. It runs one move of one card at a time,
in the order they were asked for (`stores/workflow/taskStateWorkflow.ts`): it waits while the space's
states have not been read, refuses a move the rule forbids before sending anything, settles a staged
suggestion for the task's state, and asks the workflow. Once the move has happened the task's state is
its run's, and every read has it at once: the move this agent's ask made is believed until the watch
reports it. A board then chains `core.moveCard` on `moved` with `keepState`, with the column the card
joins, the column it leaves and where it was dropped, which places it and writes no state. Where the space's states ask for
no agreement there is no workflow to ask (`vocabulary.taskFlow` has no value), and a drop is
`core.moveCard` alone: the state and the arrangement in one write. A move that is waiting writes nothing, so nothing is drawn ahead
of it. The outcome is said once, there.

**A write of a task's state settles a staged suggestion for it first**, whoever makes it: the host's
own work around `core.setTaskState`, and around `core.moveCard` into a column bound to a state, drops
an interpretation pass's staged value for the state before the write, so a later Keep cannot put the
older suggestion back over a person's decision. A drop into a lane says nothing about the state and
leaves the suggestion.

The board fragment (`taskBoard` in `@we/template-kit`) asks this way for a drop into a column bound to a
state. A drop into a lane writes the card's place alone, with `ops.core.moveCard`: from another column
the card leaves it as a move (an `unlink` with `moveTo`), so the host does not ask about the drag, and
from Unplaced or a picker it is only placed. Where the column shows only part of itself — people
hidden, or one person's row — the fragment seats the card in the column's whole order
(`arrangedBoard`'s `contents[column].order`) beside the card it was dropped next to, so the cards the
reader could not see keep their places.

**The write check refuses the rest.** Beside the space's policy, the one write check every backend asks
before a write holds a rule of its own (`taskStatusWrite`, a kernel with recorded vectors): a create or an
edit that sets a task's state into a state asking for agreement, past the workflow, is refused with
"Moving this to Review needs agreement. Ask for the move instead." It matches the field whose declaration
names the `taskState` vocabulary, not the entity's name, so a model a community defines with such a
field is held to it too. It reads only what the host holds — never the workflow port — so it answers
the same while an operation is worked out ahead of its run as in the run. It believes a move happened
where the workflow's watch has the task in that state, or where this agent's own ask just made it
happen and the watch has not reported on the task since; any later report about the task is believed
instead, so somebody else's move cannot leave a stale "agreed" behind. While the space's states have not
been read, or could not be, a write changing a task's state is refused as unreadable, as the policy
refuses what it cannot judge: a read that has not answered must not count as "nothing asks".

**What moving into a state asks for is changed only by whoever administers the space.** Otherwise, where
the policy lets every member edit anything, a member could lower a state's approvals, write the state,
and put them back. So `core.updateTaskState` (when it is given approvals, an approver kind or evidence),
`core.addTaskStateEvidence`, `core.removeTaskStateEvidence` and `core.setTaskWorkflowRule` (which
moves between states the space allows) read the invoker's admin grant inside the operation and fail
with `notAdmin` without one. The gate is in the operation, so it holds under every
preset and for every caller of it; a rename or a colour needs no admin. The grant names a person and the
invoker is the key they write with, so this holds where a person is one key, as the policy does.

**A suggestion is kept by asking.** A pass's writes and a backend's own `accept` of a staged suggestion are
made by the backend, and on a backend whose accept commits the staged values itself they never reach the
write check. So the host's one wrapper of `accept` (`interpretation.accept` in `moduleHostServices`) is the
only guard there: where the staged values put a task into a state asking for agreement, it keeps the
other values, asks for the move as whoever pressed Keep, and drops the staged state only once the ask has
answered, so a failed ask leaves the suggestion where it was. A record the suggestion makes is kept
property by property, standing where it would have started until the move happens. And the hint a pass
is given offers only the states that ask for nothing. This covers this app's Keep and its passes; another
app's accept is unguarded, as `peers` enforcement says.

**A suggestion to remove a record is answered with the same two calls.** A pass may suggest deleting a record
that exists (`kind: 'remove'`, with the model's reason). It deletes nothing by itself: Remove is the
backend's `accept`, which deletes the record and its links, and Keep is `reject`, which leaves the record.
Neither is asked property by property, and it stages no values, so the move guard above has nothing to
guard. The Interpretation panel, the inspector and a canvas card each say "Suggested: remove", give the
reason and offer Remove and Keep; on a canvas the card stays whole with a red edge rather than fading, as
it is still the record.

**A move a conversation suggests waits on the card.** A card whose workflow has a waiting move that nobody
asked for (no `approvers`; see `workflows.md`) says "Suggested: move to …" with the reason, and offers
Accept (the same `workflows.move` the drop makes) and Dismiss (`workflows.reject`, the viewer's vote against
it, after which that card stops offering it to them). The project-management Board does this on its cards.

**Undoing a move is a move.** A task's move is undone by asking for the move back through `workflows.move`,
never by writing the old state: a raw write of `status` back into a state that asks for agreement is
refused like any other, and one into a state that asks for nothing changes a field nobody reads while
the task has a run.

**What this does and does not protect.** A move nobody agreed to is one nobody's board shows. How far
a rule holds beyond that is the backend's to say, and it says so in `WorkflowCapabilities.enforcement`.
On a peer-to-peer backend (`peers`) the rules are data in the space like everything else, and a member
with a modified client can still rewrite them, or write `status` directly — which WE's reads pass over
for a task with a run, and show for one without: a board a group moves forward together, not
enforcement. A backend with one authority
(`server`) can refuse such a write outright. The write check holds for every writer in this app; a write
made by other software is judged by nothing but that software.

A move is one act. Nothing is written to the task after it, so there is no second write to fail and
no field to lag behind the run; `status` on a governed task says where it stood before its first move
through the workflow, and no reader takes it for its state.

## Rules that are easy to break

**Deleting a column must never delete its cards.** `arranges` makes this true by construction — no
walker follows it — but only so long as a column's cards stay _there_. Never put a card in a column's
`children`.

**And on a made board the cards must be handed up to the board first.** On a gathering board deleting
a column loses nothing on its own, because the board draws from everything in scope. On a made board
membership _is_ arrangement, so the column being deleted held the only record that its cards were on
the board at all. `core.removeBoardColumn` moves them to the board's own `arranges` in the same batch that
removes the column. Nothing decides which column they belong in, because nothing has to: a column
bound to their state gathers them back as unarranged, and Unplaced catches the rest.

**Reads must tolerate a dangling child.** A board's `children` can name a column another agent
deleted. `arrangedBoard` renders nothing for it rather than a hole.

**Where new state goes**, so the entity does not accrete a scalar per feature:

| The state            | Where it lives                                     |
| -------------------- | -------------------------------------------------- |
| Queryable identity   | a scalar field (`kind`, `type`, `slug`)            |
| Concurrently edited  | an ordered relation (`children`, `arranges`)       |
| What a board reads   | a relation (`gathers`)                             |
| Single-setter config | one JSON bag, added when the first consumer exists |

`slug` earns a scalar because it is queried and compared. A WIP limit, a per-board colour override, a
collapsed-by-default flag are all single-setter config and belong in a bag — not in three more
columns on `CollectionBlock`, which its own docstring warns against.

**And `type` is not the place for any of it.** It is the _structural_ node type that the serializer
round-trips; semantic values there are the mistake its own documentation names, citing the transcribe
module writing `tag: 'transcript'` into `TextBlock.style`. Which board is canonical was briefly
`type: 'space'` / `type: 'anchor'` and is a relation now, which is both correct and convergent.

## What is not built, and how it fits

- **Swimlanes other than by person.** A row per person is built, and was exactly the client-side
  partition this entry predicted: no data, a second argument to `arrangedBoard`. Rows by priority are
  the same move over a scalar. Arbitrary named rows ("Design", "Backend") still need row records and
  a second binding on the group — additive, not a restructure.
- **WIP limits, per-board filters, saved arrangements.** Single-setter config; see the table above. A
  saved arrangement is where `gathers` is heading: a board whose pool is a query rather than a
  container.
- **Moving cards between boards in bulk.** The add-card modal pulls one card in at a time. The Pocket
  is the right surface for several, and is closed to a template on purpose: `modules.pocket.gather`
  is chrome-only because the Pocket writes to the agent's own root dataset, and a space template
  arriving from a stranger must not file things there or enumerate what somebody keeps. The
  interaction it leaves open — a button that opens the panel, and the person drags the card in —
  needs drag arbitration `we-draggable` and `we-sortable` do not have, since both claim
  `pointerdown`.
- **"On no board yet".** Everything shows all the work but cannot distinguish a card nobody has
  triaged from one already on three boards. That filter is a cross-board question; it wants a store
  accessor, and is worth building when somebody feels the lack.
- **Paging.** The pool is unbounded and one subscription. Past a few thousand cards a board wants
  to page, and `arrangedBoard.total` is where a surface would learn it should.
- **Sub-tasks.** `TaskBlock` has no `children`; it would need one, or a parent link. Nothing about
  the board changes.

## Where the pieces are

| Piece              | File                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The board fragment | `packages/templates/kit/src/we/taskBoard.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| The working out    | `packages/app-shell/src/shared/kernels/boardArrangement.ts` (the pure kernel, with recorded vectors) and `packages/app-shell/src/shared/sources/arrangedBoard.ts` (people, workflow, vocabulary)                                                                                                                                                                                                                                                                                                                                                                  |
| The view           | `packages/templates/views/src/views/BoardsView/index.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| The writes         | Declared operations in `packages/entities/src/manifest/operations/boards.ts` (`core.createBoard`, `core.makeSpaceBoard`, `core.openBoardFor`, `core.moveCard` …), which a template invokes itself; a task's move into a state that asks for agreement through `workflows.move` (`stores/workflow/taskStateWorkflow.ts`). The board write nobody asks for — a board for a container once extraction leaves work in it — is the host's, in `packages/app-shell/src/shared/boards.ts`; a column on the space's board for a new state is `core.createTaskState`'s own |
| The vocabulary     | `packages/entities/src/manifest/TaskState.ts`, and Settings → Vocabulary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Who is on the work | `packages/entities/src/manifest/Involvement.ts` and `InvolvementType.ts`; the writes in `packages/app-shell/src/shared/involvements.ts`; the read in `sources/involvement.ts`; the filter in `packages/templates/kit/src/we/peopleFilter.ts`                                                                                                                                                                                                                                                                                                                      |
| Agreement          | `packages/app-shell/src/shared/taskWorkflow.ts` (what task states mean as a workflow), `packages/app-shell/src/shared/stores/workflow/taskStateWorkflow.ts` (the one ask, and the rule beside the policy in the write check), `packages/app-shell/src/shared/kernels/taskStatusWrite.ts` (the rule, with recorded vectors), and the workflow port in `packages/backend-system/shared/src/workflows.ts` with its implementations                                                                                                                                   |
| The order splice   | `packages/app-shell/src/shared/shapes/subsetOrder.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| The anchor         | `packages/templates/kit/src/we/anchor.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| The showcase       | `packages/templates/showcase/src/TrelloTemplate.schema.ts` — the same fragment, over posts, as lanes                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
