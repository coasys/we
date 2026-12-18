# Host contracts

**Spec version 1.2.** Each contract carries its own semantic version, and every contract is still a
draft at `0.x` ([Versioning](#versioning)).

A template reads and changes records through neutral surfaces every host provides: `$query`,
`record.*` and declared operations ([Template format](../template/README.md),
[Operations](../operations/README.md)). Some of what a template needs is not records: where the person
is, what they are looking at and how it is arranged, who else is here, who people are, the space the
template is drawn in, which template and theme are on screen, the words the space has for its work,
the kinds of record it holds, the workflows its records go through ([Workflows](../workflows/README.md)),
and — for an app that draws its own chrome — the host's views and dialogs. A **host contract** is a named, versioned description of that host state: a
list of members, each a piece of state a template reads or an action it calls, and the change events
that say when the state moves.

A host provides contracts. How it holds the state behind them, and how it notices a change, is the
host's own: a signal graph, a struct updated each frame, a server round trip. This spec says what a
template can rely on, never how a host is built.

> **Why contracts.** Without them a template can name anything its first host happens to hold, and
> every member becomes part of the contract by accident. A dozen or so coarse contracts are few enough for
> another host to implement on purpose and to test against, and coarse enough that a template's
> needs are a short list. A read over records joins a contract only where the host adds meaning
> every template would otherwise repeat — an order, a normalising, the subset still offered, how a
> kind is drawn — never where a `$query` already answers it.

## Reuses, restricts, adds

**Reuses:** [JSON](https://www.rfc-editor.org/rfc/rfc8259), for the values a member answers. From the
family: how a template reads a value and calls an action is [Templates](../template/README.md)', and a
member over data another spec defines means what that spec says ([Members](#members)).

**Restricts:** nothing.

**Adds:** the contracts themselves, their members' read status and change events, what providing one
requires, and how a host offers contracts of its own.

## Contents

| File                               | What it holds                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| [This file](#the-contracts)        | What a contract is, its members and events, grants, providing one, a host's own contracts, versioning, conformance. |
| [Members](members.md)              | Every member of every contract: shape, arguments, group, events. Generated from the definitions.                    |
| [`contracts.json`](contracts.json) | The same, as data, for tooling and for a host checking itself. Generated.                                           |
| [Session](session.md)              | Signing in, met at three depths: the host's part, the current step described as data, or the step alone.            |

## The contracts

| Contract                                      | What it covers                                                                                                                                                                                                                               |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`navigation`](members.md#navigation)         | The address and moving around it: the path, its query, the person's spaces, the sections of the one on screen.                                                                                                                               |
| [`view-state`](members.md#view-state)         | What is on screen and never stored in a space: the panels a template declared and their instances, scrolling to something, named clocks. Every host that draws has these.                                                                    |
| [`session`](session.md)                       | Signing in at the depth a template chooses: the state, the current step described as data, and answering it. Never a secret.                                                                                                                 |
| [`layout`](members.md#layout)                 | How declared panels are arranged where a host docks them in lanes: folded lanes, whether anything moved, putting it all back.                                                                                                                |
| [`presence`](members.md#presence)             | Who else is in the space right now, and what this person says about themselves to them.                                                                                                                                                      |
| [`identity`](members.md#identity)             | Who people are, as their profiles say: the person viewing, the people of the space, anybody named by a DID, and whom the person viewing has muted and what they have read.                                                                   |
| [`space-settings`](members.md#space-settings) | The space a template is drawn in, what this person sees of it and their own settings for it. The space's own record changes through its operations.                                                                                          |
| [`appearance`](members.md#appearance)         | Which template and theme this person sees and may choose between: those on offer, those on screen, switching, and their own choice for the space on screen.                                                                                  |
| [`vocabulary`](members.md#vocabulary)         | The space's task states and kinds of involvement, ordered and normalised by one set of rules, with the ones still offered, and the workflow kept from the states.                                                                            |
| [`record-types`](members.md#record-types)     | The kinds of record the space knows of, and how each is drawn, made and named: built-in, a module's, the community's own, and classes another app brought. Read-only.                                                                        |
| [`workflows`](members.md#workflows)           | The space's workflows and the records going through them: where each stands, what is waiting on it, a workflow drawn, a record's moves; starting, asking or agreeing, taking an ask back.                                                    |
| [`history`](members.md#history)               | Undo and redo by key, of this person's own acts: what each key would undo or redo, and the presses. An act is recorded by an operation invoked with `{ history: key }`, replayed whole or not at all, and a template sees only its own keys. |
| [`shell`](members.md#shell)                   | An app's own chrome, where a host draws one: the person's spaces in their order, the views it opens above everything, the space's settings panel, the dialogs for a new space, the module launchers.                                         |

The listing in [Members](members.md) and [`contracts.json`](contracts.json) is normative; the
descriptions in it are part of each member's meaning.

> **A judgement over members is a host function, not a member.** What the viewer may do to a record
> depends on the record, which a member — read with no arguments — cannot be given. So it is
> `canAt({ record })` in the `permissions` catalog ([Function catalogs](../host-functions/catalogs.md#permissions)),
> answered by the host from what its members already hold: the rules (`spaceSettings.policy`), where
> the record stands in each workflow (`workflows.runs`), the kinds of record (`recordTypes.declared`).
> A host providing those members and that catalog answers every template that asks; one that judges
> writes itself answers with its own judgement.

## Members

A member has a **name**, a **kind**, a **capability group**, and either a **shape** or **arguments**.

- **The name** is what a template writes: the contract's **namespace** and the member, read as
  `{ "$": "navigation.params.id" }` or called as `{ "$invoke": "navigation.navigate" }`. Each contract
  has one namespace, the camelCase of its id where they differ: `navigation`, `viewState`, `session`,
  `layout`, `presence`, `identity`, `spaceSettings`, `appearance`, `vocabulary`, `recordTypes`, `workflows`, `history`,
  `shell`.
  A member's name is
  unique across the contracts, and the definitions' tests fail on a repeat. The namespace says nothing about how the host holds the value; another host provides
  `navigation.params` by that name whatever it keeps behind it.
- A host MUST provide a contract member under its namespace and MUST NOT provide it under any other
  name. A template that names one some other way — under a store its first host happened to keep it
  in — names nothing, and a validator SHOULD say which name to write. So the first segment of a name
  tells a reader whether it travels: a neutral contract's namespace does, and a host's own root
  ([A host's own contracts](#a-hosts-own-contracts)) says the template needs that host.
- **State** is read in expressions. Its **shape** is written as a type expression (`string`,
  `string[]`, `Record<string, string>`, `{ id: string, … }[]`); a capitalised name such as `Space` is
  the record of that entity, with the fields its model declares. A host MUST answer a read with a
  value of that shape, or with no value where the description says it may be absent. Reading a member
  never changes anything.
- **A row carries exactly its shape.** Where a shape is a record, or a list of rows, a host MUST NOT
  add fields of its own to it. A template written against one host would read such a field as if the
  contract promised it, and break on the next host; a validator counts the members a template names,
  not the fields it reads off a row, so it cannot say so. What a host keeps beside a contract's rows
  is a member of one of its own contracts, keyed by the row's id. A `Space` record (a shape
  naming an entity) carries the fields its model declares, which the model, not the host, decides.
- **An action** is called through `$invoke` with its **arguments**, in order. A host MUST accept every
  argument listed and MUST ignore arguments beyond them: a template-tier call passes no more, and a
  host that read extra arguments could be steered by a template past what the contract promises. What
  an action answers is not part of the contract unless its description says so.
- **Ambient** actions change only what this person is looking at and MAY run with nobody asking; every
  other action runs only during a gesture ([Gestures](../template/safety.md#gestures)).
- **Defined by.** A contract over data another spec defines (record types, workflows, a space's
  vocabulary) names that spec, and each of its members names the section that defines what it holds
  or does (`definedBy` in the listing). A host provides such a member by implementing that section; the
  contract adds only how a template reads it: its name, shape, group, events and freshness. A contract
  over what only the host knows (the address, what is on screen, who is around) is its own definition.

### Read status

Every state member has a **read status** beside it, read by the member's name with `Status` after it:
`recordTypes.declaredStatus`, `workflows.listStatus`. It is how a template tells an empty list from one
not yet arrived, and it is the same shape as a hoisted query's
([Template: queries](../template/query.md#hoisted-queries-queries)):

```
{ "state": "loading" | "ready" | "stale" | "error", "why"?: text }
```

| `state`   | The member's value                                                                                 |
| --------- | -------------------------------------------------------------------------------------------------- |
| `loading` | No answer yet; the value reads as its empty default.                                               |
| `ready`   | The latest answer.                                                                                 |
| `stale`   | An earlier answer: the host is asking again, or a later read failed and the earlier answer stands. |
| `error`   | No answer: the first read failed. `why` says why, in words for a person.                           |

- A member the listing marks **`loads`** is one the host answers later than a template first draws.
  Its status reads `loading` until it has answered for the space on screen, and MAY read `loading`
  again while the space on screen changes. A member not marked `loads` reads `ready` always.
- A host MUST answer every state member's status with exactly this shape, and MUST NOT add a state.
  Detail goes in `why`.
- A name ending in `Status` is never a member of its own, so a member's status cannot collide with
  another member, and no member says only that another has answered.
- The renderer's `answered(status)` is true for any state but `loading`
  ([Functions](../template/expressions.md#functions)): `answered(workflows.listStatus) && !count(workflows.list)`
  is "there are none".

## Change events

Each contract lists its **events**: the changes a template can observe, each naming the state members
whose values it moves. A member's listing names the events that change it (for state) or that it may
cause (for an action).

- When an event happens, a host MUST make every member it names read its new value before anything
  drawn from them is drawn again. A template never sees half an event: after a navigation,
  `navigation.currentPath` and `navigation.params` describe the same address.
- A state member changes only through an event that names it. An action changes only state its
  events name, and the events of other contracts its description names (showing a section changes
  the sections `navigation` lists).
- How a host delivers an event (a notification, a re-read, a frame) is its own; only what reads
  return before and after is specified.

## Freshness

A state member MAY say how soon a change reaches it, as two minimums (`freshness`, the `Own` and
`Peers` columns of [Members](members.md)). A member that says nothing promises no timing.

- **`own`: this person's own change.** `held`: the member reads the change in the same update as the
  call that made it, from what the host already holds — before the backend has answered anything.
  `landed`: it reads the change once the write has landed.
- **`peers`: somebody else's change.** `live`: the change arrives with nobody here doing anything,
  as soon as the backend tells the host. `on-visit`: it arrives at the latest when its subject next
  comes on screen — for a list of spaces, when that space does.

Both are floors. A host MAY be fresher than either, and neither is ever a promise that a value
stays old: a host whose backend answers every space's changes live provides an `on-visit` member
by being live. A vector therefore never asserts that a value is still old ([Conformance](#conformance)).

## Grants

Every member carries the [capability group](../template/safety.md#capability-grants) that grants it.
A contract says what a host provides; the group still decides whether a template may have it, exactly
as for anything else in the bag. A template granted some of a contract's groups sees those members
and not the others, which are absent rather than blocked.

A contract groups members by what they are, not by the group that grants them, so one contract can hold
members of several groups and one group can grant members of several contracts: `currentSpace` is in
`space-settings` and `mutedDids` and `readMarkers` are in `identity`, and all three grant as `content`;
the address is in `navigation` and grants as `view-state`. Which contract a member is in says what a
host must provide alongside it; which group it is in says whether a template may have it.

Actions in `space-settings` and `appearance` are pinned to the space on screen: none takes an argument
naming another space, and a host MUST NOT let one reach another.

## Providing a contract

A host that **provides** a contract at a version MUST provide every member that version lists, with
the shapes, arguments and events it gives. A host MAY provide several contracts, all of them, or none. A
host that does not provide a contract answers its members as it answers any name outside the bag: no
value, and an action that does nothing ([Degradation](../template/degradation-and-versioning.md#degradation)).
Reading a contract's namespace whole, `{ "$": "shell" }`, says which: `true` where the host provides
the contract, no value where it does not ([Reach](../template/expressions.md#reach)). A template that
lists a contract in `meta.requires.optionalContracts` gates the parts it draws from it on that.

`shell` is for a host that draws app chrome around its spaces. A host that draws only spaces, or
draws them inside chrome that is not a template's, does not provide it.

A host SHOULD say which contracts, at which versions, it provides.

A contract MAY bring **elements**: node types a template places for what only the host can draw,
such as sign-in's credential field, whose value must never reach the template. A host providing the
contract draws each of its elements with the props it lists ([`members.md`](members.md), "Elements").
Placing one names the contract as writing a member does, and an element a contract brings belongs
to no element catalog.

A host that provides `layout` provides `view-state` too: the panels a layout arranges are the ones
`view-state` declares and opens. The other way round does not hold. A host that shows one panel at a
time, a phone, or a host that renders a page once and sends it MAY provide `view-state` alone: closing
a declared panel and opening an instance still mean what they say, and nothing in `view-state` reads
how panels are arranged.

A host shows it provides a contract by passing that contract's vectors ([Conformance](#conformance)).

`layout` is the contract, not how WE arranges its docks. What a template may ask of a host is the
contract's members and what its vectors say they do; WE's dock kernel
(`packages/app-shell/src/shared/kernels/dockLayout.ts`, with its recorded scenarios) is how WE
computes its own chrome, and a host uses it only if it wants WE's arrangement. A host that docks
panels some other way, or not at all, conforms to `layout` without it. Two of WE's kernels are
different: board arrangement and tree ranks answer with data other members of a space see — which
card a column shows and where a card sits — so a host that draws boards or trees MUST give their
answers.

A template names the contracts it needs, by id, in `meta.requires.contracts`
([Declaring what a template requires](../template/catalogs.md#declaring-what-a-template-requires)),
so a host can say what it lacks before drawing. With the list written, a validator errs on a contract
the template names but does not list.

## A host's own contracts

Everything a host offers templates is in a contract. The contracts above are **neutral**: any host
may provide them, and a template that needs only these, records, queries and operations runs on any
host that does. A host MAY also offer contracts of **its own**, for what only it has: its account and
runtime settings, its library and editor, the chrome only it draws.

- A host's own contract is a contract like the neutral ones: members with kinds, shapes, groups and
  events, and a semantic version. Its **id** is globally unique, an IRI under a name the host controls
  (WE's are `we://app/<area>`: `we://app/session`, `we://app/themes`), so two hosts' contracts never
  collide and a template names exactly one.
- Its members are written under the host's **root** and the contract's **area**, one segment deeper
  than a neutral namespace: WE's root is `weApp`, so `{ "$": "weApp.session.bootState" }` and
  `{ "$invoke": "weApp.chrome.setCreateSpaceOpen" }`. A neutral namespace MUST NOT be the same as any
  host's root.
- A template lists one in `meta.requires.contracts` (or `optionalContracts`) by its id, as it lists a
  neutral contract, and a validator holds it to the list in the same way. Listing one says the
  template **needs that host**: a host that does not provide the contract refuses an install that
  requires it, and a catalog of templates SHOULD label such a template as needing that host.
- A host MUST NOT offer a template anything outside a contract. A name a template writes is a neutral
  namespace, a host's root, a renderer binding, `record`, `ops` or `modules`: never the name of a
  store or other object the host happens to keep behind it. A validator MUST report such a name as an
  error and SHOULD say which name to write instead.
- A member moves from a host's own contract to a neutral one only in a new version of each, never by
  a template writing it under another name.

WE's own contracts are listed in [`weApp.ts`](../../../packages/schema-system/shared/src/contracts/weApp.ts),
and where WE keeps each member in `WE_APP_HOMES` in
[`templateSurface.ts`](../../../packages/app-shell/src/shared/registries/templateSurface.ts).

## Versioning

Each contract carries a semantic version, `major.minor.patch`.

**Every contract is a draft, `0.x`, until a second host implements it.** While WE is the only host
providing a contract, the contract MAY change in place: a member added, removed, renamed or reshaped,
an event dropped, with the minor version raised (`0.1.0` to `0.2.0`) and the vectors re-recorded. A
template written against a draft relies on it at its own risk, and a host providing a draft provides
the version its vectors were recorded against, not an earlier one.

> **Why drafts.** A contract with one implementation is a description of that implementation. The
> contracts took members and lost them while the first host was being reshaped around them; calling
> each of those states `1.0.0` claimed a stability nobody had tested. The version says what is true:
> nothing outside WE depends on a contract yet.

**A contract freezes at `1.0.0`** when a second host implements it and passes its vectors. From then
on it changes under the rules the operations borrow from AT Protocol Lexicon
([Changing an operation](../operations/versioning.md#changing-an-operation)): a change that could
make an existing template wrong is never made under the same major version.

- **Minor** adds, and only optionally: a member, an event, an optional trailing argument, a member to
  an event's list where the member already changed then.
- **Major** is anything else: a member removed or renamed, a shape or an argument retyped, a required
  argument added, an action that newly needs a gesture, a member moved to a different group. A
  removal is always a new major version, never a minor one.
- **Patch** changes descriptions without changing meaning.

From `1.0.0` on, a host providing a contract at `1.2` provides everything `1.0` and `1.1` did, and a
template written against `1.0` runs on any `1.x` host. No such promise holds between two `0.x`
versions.

This spec's own version is the format of the listing and the vectors. **1.1** added a state
member's [freshness](#freshness), and to a vector a held backend (`backend`, `during`), somebody
else's write (`peer`) and a declared operation as a case's action. **1.2** put everything a host offers
templates in a contract, adding [a host's own contracts](#a-hosts-own-contracts) and ending host-only
members, and let a contract or member name the spec that defines its data (`definedBy`).

## Conformance

The contracts' suite is a set of **vectors**: language-neutral JSON cases, each a world a host starts
with, an address, and one action of a contract with its arguments, and what a conforming host's state
reads before and after the action, with the change events it caused. A case with no action records
what the host reads out of its world. A host runs every vector of the contracts it provides and
compares; it conforms to a contract when every vector of that contract matches. A host providing
`layout` runs `view-state`'s vectors too, as it provides that contract as well.

The vectors name only contract members and plain values. They do not say how a host holds its state,
and running them needs nothing of the reference implementation but the file.

### The file

One JSON file:

```json
{ "version": 1, "contracts": { … }, "worlds": { … }, "entities": { … }, "cases": [ … ] }
```

`version` is the vector file's own format version. `contracts` names each contract at the version the
cases were recorded against. `entities` lists the record types the worlds hold records of, each as
`{ "properties": { name: { "type", "default"? } } }`: what a record reads back with is its fields, or
the default where it has none.

`worlds` holds what a case's host starts with, by name. A world is:

| Key                    | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `me`                   | The viewing person's DID.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `profiles`             | Profiles people have published, the viewing person's included: `{ "did", "firstName"?, "lastName"?, "handle"?, "bio"? }`. Anybody else named is somebody who published nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `spaces`               | The spaces the viewing person holds: `{ "id", "name", "shared"?, "members"?, "records"?, "models"?, "workflows"? }`. `id` is what the space's address names (`/space/<id>`) and what records name the space by. A `shared` space has `members` besides the viewing person, and presence; a personal one has neither. `records` are the records it holds, in the operations vectors' shape (`{ "entity", "id", "fields", "relations"? }`); its `Space` record is the one describing the space itself, and a `Template` record's `schema` is the template's JSON, as text. `models` are the kinds of record the community defined for itself, `{ "name", "icon"?, "description"?, "manifest" }`, each declared by an entity manifest, held however the host keeps a space's own models. `workflows` are the workflows the space runs, `{ "definition", "runs"? }`: `definition` is `{ "name", "entities", "states", "transitions", "hint"? }`, each state `{ "name", "requires"?, "hint"? }` with what entering it requires (`{ "kind": "approvals", "count" }`, or `{ "kind": "evidence", … }`); each run `{ "record", "asks"? }` is a record started at the first step, then each ask `{ "as", "to" }` made in order, as the person `as` names. |
| `own`                  | Records the viewing person holds for themselves, in the same shape: they follow the person into every space and nobody else sees them (whom they muted, what they read, what they hid in a space).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `peers`                | Other people present: `{ "did", "availability", "focus": { "space", "path" }, "activities"? }`, each in the space and on the page `focus` names, saying what `availability` and `activities` say.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `modules`              | Capabilities the host offers, by their declaration alone, running wherever the person is: `{ "id", "name", "settings"?, "panels"?, "launchers"? }`, `settings` as a module declares them (`key`, `label`, `type`, `options`, `default`, `levels`); `panels` each `{ "name", "title", "icon" }`, a panel that asks a launcher for itself, its launcher's id `<id>:<name>`; `launchers` each `{ "key", "icon", "label" }`, one of the module's own, its id `<id>:<key>`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `panels`               | The panels the template on screen declares, as its `meta.panels` does ([Panels](../template/README.md)). Each one's `home` is its lane.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `followSpaceTemplates` | `true`: the host shows each space with the template the space names (a `Space` record's `defaultTemplateId`, a template's JSON `id`) wherever this person has chosen none. Without it a host MAY draw every space its own way first, as WE's app does, so a case about a space's own template on screen sets it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `app`                  | The app the host draws around its spaces, where it has pages of its own or offers the space's assistant: `{ "pages", "offersAssistant" }`, each page by the id it opens at. Without `offersAssistant: true` a host MAY draw an app that declines the assistant, so a case about the assistant sets it. Held however the host keeps an app's pages.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `prompts`              | How the person answers every prompt the host puts to them before something a template asked for: `"accept"` or `"decline"`. A host answers its join prompt (`navigation.joinSpace`) so; a case that raises a prompt without one fails.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

Each case:

| Key               | Value                                                                                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`              | The case's name, unique in the file: the contract it is about, a dot, then what it shows.                                                                                               |
| `contract`        | The contract the case is about.                                                                                                                                                         |
| `note`            | One sentence saying what the case shows.                                                                                                                                                |
| `world`           | The name of the world in `worlds` the host starts with.                                                                                                                                 |
| `address`         | The address the host is at when the case begins.                                                                                                                                        |
| `history`         | Optional. Addresses visited before it, oldest first, so going back has somewhere to go.                                                                                                 |
| `setup`           | Optional. Actions taken before anything is read, each `{ "action", "args" }`, to reach the state the case starts from.                                                                  |
| `peer`            | Optional. Somebody else acting after the setup: `{ "as", "space", "action", "args" }`, a declared operation run as the person `as` names in the space `space` names.                    |
| `observe`         | The state members the case reads.                                                                                                                                                       |
| `backend`         | Optional. `"held"`: from the action on, the backend answers no read of records until the host has done what it can without it.                                                          |
| `action`, `args`  | Optional. The action called, by its member name or as a declared operation (`ops.<namespace>.<name>`), and its arguments in order.                                                      |
| `state`           | For a case with no action: what each member in `observe` reads.                                                                                                                         |
| `before`, `after` | For a case with an action: what each member in `observe` reads before the call, and once the host has finished answering it.                                                            |
| `during`          | For a case whose `backend` is `"held"`: what each member in `observe` whose `own` freshness is `held` reads while the backend is held.                                                  |
| `answer`          | For a case whose action's description says what it answers (`workflows.move`, what the ask came to): what the call answered, compared as a value read is.                               |
| `events`          | For a case with an action: per contract, the events the call caused, in the order the contract lists them. A contract with none is left out, so `{}` is an action that changed nothing. |

Two kinds of argument are not plain JSON. `{ "$file": { "name", "type", "base64" } }` is a file the
person chose, its bytes base64-encoded. `{ "$read": [member, key, …] }` is a value read from the
host's own state at the moment of the call, following the keys into it: an argument only the host can
know, such as the id it gave a panel instance it opened (`["viewState.panelInstances", 0, "id"]`).

### Running a vector

For each case, on a host that starts with nothing but the case's world:

1. **Build the world.** The viewing person is `me`, signed in. Publish each profile, make each space
   with its records and members, hold `own` as the viewing person's own records, make each peer
   present where its `focus` says, offer each module with its settings, panels and launchers, draw
   the `app` with its pages, and have the template on screen declare `panels`.
2. **Open.** Visit each address in `history`, then `address`. Wait until the host has finished
   answering: the peers the world puts in the space on screen are present, and nothing any contract
   reads is changing.
3. **Set up.** Call each action in `setup`, in order, waiting after each as in step 2. Then, with a
   `peer`, run its operation as that person in that space, straight against the backend rather than
   through this host, and wait as in step 2: this host hears of it only as it hears of anybody else's
   write.
4. **Read.** Read each member in `observe`, as a space template reads it — or, for a member a space
   template is not granted (`shell.spaces`, granted as `spaces`), as the host's own chrome does: the
   case pins the value, and who may read it is its group. With no `action`, this is `state`, and the
   case is done.
   Otherwise it is `before`. After a `peer`, `before` holds only the members whose `peers` freshness
   is `live`: any other may read the peer's change already or not yet.
5. **Act.** Call `action` with `args`, and wait until the host has finished answering it. While it
   does, note each state member of every contract whose value a reader sees change. With a `"held"`
   backend, hold every read of records first; wait until nothing any contract reads is changing; read
   each member in `observe` whose `own` freshness is `held`, as `during`; then let the reads go and
   wait as before.
6. **Read again**, as `after`. The case's `events` are, for each contract, every event naming a member
   noted in step 5. One change can be two events: a member named by two events of a contract puts both
   in the list. After a `peer`, an event every member of which has a `peers` freshness other than
   `live` is left out: it may have come with the peer's write, before the action.
7. **Compare** `state`, or `before`, `after`, `answer` and `events`, with the case, as JSON values: equal keys,
   equal values, lists in the same order — `events` for the contracts this host provides. A case
   records what its action did to every contract WE provides, so a host without `layout` leaves
   `layout`'s entry out of the comparison, and one without `navigation` leaves that out. `during`
   is compared as `after` is.

A declared operation in `action` or `setup` is called as the host's own surfaces call it, as the
person signed in and in the space on screen: what the case shows is what the operation does, and
whether a template may call it is the operation's own grant ([Operations](../operations/README.md)).
A case's operation never names another space. Its second argument may name the dataset it runs in
the way `record.create` names one (`{ "dataset": "weApp.spaces.rootDataset" }`, the person's own
records), as a template's call may.

**Time does not pass in a case.** A clock that starts playing is read before it has moved, so a
case's clock reads are exact.

**A value as compared.** Every value read is compared as the contract's shape describes it, and no
more:

- An object's keys compare as a set. A key with no value is left out, and so are the backend's own
  write stamps (`createdAt`, `updatedAt`), which each backend makes its own.
- A record or row compares by the fields its member's shape names: `presence.*` rows by `did`,
  `name`, `avatar`, `tone`, `activities`, `availability` and `focus.path`; a clock by everything its
  shape names but `atLabel`; a `viewNav` row by `id`, `segment` and `path`; `currentSpace` by `id`,
  `name`, `description`, `avatar`, `coverImage`, `defaultTemplateId`, `defaultThemeId`,
  `enabledModules`, `enabledViews`, `moduleSettings` and `root` (the collection's id, whether the
  read included the record or not); a `readMarkers` row by `nodeId` and `lastReadAt`; a
  `myModuleSettings` row by `group`, `key`,
  `type`, `value`, `source`, `set`, `locked` and `lockedBy`; a panel instance by `panel`, `inputs`
  and `title`; a profile by the fields `ownProfile`'s shape names.
- `profiles` compares sorted by `did`, in code-point order: the contract promises no order.
- `record-types` compares the kinds by `value` and `group`, what can be made by `value`, `group` and
  `via`, and the declared classes by `name`, `source` and `plumbing`. `displays` compares the kinds the
  world's spaces defined and `TaskBlock`, each by `entity`, `title`, `summary`, `media` and its fields'
  `name`, `role`, `options` and `vocabulary`: how every built-in kind is drawn is the record
  catalog's to pin, in the reference host's own vectors (`recordCatalog.json`).
- `vocabulary.taskFlow` is `{ "$workflow": true }` where it has a value and `null` where it has none.
  Which name a host gives the workflow it keeps is its own; that there is one is the contract. In
  `workflows`, a workflow the world did not write is that one: its name reads as `{ "$workflow": true }`,
  and a map keyed by workflow holds it under `"$workflow"`.
- `workflows` compares a workflow in the list by `name`, `editable`, `records`, `running`,
  `archived`, `entities`, its steps' `name` and `final`, and `moves`; a run by `record`, `state`,
  `stalled` and what is waiting (`to`, `approvers`, `note`); a record's workflows by `workflow`,
  `state`, `waiting`, `stalled`, the names in `next` and each ask's `to`, `approvers`, `needs`, `note`
  and `mine`, in workflow-name order; a workflow drawn by `editable`, `archived`, `entities`, `rule`,
  `fits`, `recordsStatus`, its steps' `name`, `final`, `approvals` and `approverKind`, and each record's
  `record`, `state`, `stalled`, walk (`name`, `at`), `next` and waiting asks; a move in `history` by
  `from`, `to`, `approvers`, `evidence` and `note`. Labels are the host's words for names, and when
  something happened is the backend's stamp, so neither is compared.
- A moment the host stamped while the case ran — when a node was read (a read marker's
  `lastReadAt`) — is `{ "$stamp": true }`. Every run stamps its own; that there is one is what the
  file can say. A moment the world wrote compares as written.
- A row of `shell.spaces` compares by the fields its shape names; a host's rows may carry more. Any
  other field holding the space's `spaceId` — a way into the space, which the contract says a row
  never carries — is listed by name under `$links`, which no vector holds. A `joinable` row's `name`
  is the host's own words for a space whose record it has not read, and reads `{ "$host": true }`.
- An image the host stored is `{ "$image": true }`. What a host keeps for a picture is its own
  encoding of it; that one is set is what the contract promises.
- **Template and theme ids are opaque.** Which templates and themes a host brings itself, what it
  calls them and the ids it gives them are its own, so a vector names only those the world made — its
  `Template` and `Theme` records, by their ids, and a template by the `id` its own JSON gives it. An
  id naming one the host brought reads as `{ "$host": true }`; a list of templates or themes leaves
  the host's own out (a theme compares by `id` and `name`); an override option list compares the
  options naming what the world made, by `label` and `value`, leaving out the host's two that follow
  the space and follow the person's own default. A switcher row's `id` is the host's key for that
  choice and compares as the id of the template it offers; its group compares by its rows, its label
  being the host's words for it.

A section's label and icon, a moment's label, and an instance's id are a host's own words and names
for them, and are not compared.

### The cases

| Contract         | What its cases show                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `navigation`     | The address read apart, inside a space and out; each form of path `navigate` resolves (`~/`, `?`, `..`, absolute, a query of record ids); `setParam` writing, removing, pushing and writing what is there; Back; going to another space with and without the section on screen, or to one named; following a reference to a record, a space and a person; a space somebody else renamed reaching the list once it is visited; this person's own rename read in the list before the backend answers. Asking to join a space, refused at the host's prompt, which changes nothing; and agreed to, which goes to it.                                                                                                          |
| `view-state`     | Declared panels closed and put back, opened again with inputs, brought forward and closed by instance; a scroll that is no state; a clock configured, played with and without a range, paused, toggled, sought by milliseconds, by date, to everything and by fraction, and its speed and loop set; a range in view set by dates in either order, cleared, zoomed from the playing range and around a moment, and panned by a span. A record's reaction order held; every held order gone when the address changes.                                                                                                                                                                                                        |
| `layout`         | The arrangement as declared; a declared panel closed and put back; lanes toggled, folded, unfolded and folded again; a reset, and a reset of nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `presence`       | The roster of a shared space and of a personal one; availability, and invisible; activities said, replaced and withdrawn by id and by type; moving page.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `identity`       | Profiles, members, mutes and read markers as the world gives them; an unnamed person's assembled name; members and read markers following the space on screen while the mute list stays; this person's own read marker moved before the backend answers. A node read, through the contract; this person's own words, picture set and taken away, and where they are, each changed.                                                                                                                                                                                                                                                                                                                                         |
| `space-settings` | The space on screen and outside one, with its defaults; a picture made ready for the record, which changes nothing; a section hidden and shown again; a module hidden; this person's own setting set and cleared, and read before the backend answers. The policy as this person reads it.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `appearance`     | What is on offer in a space and outside one, and the theme on screen in each; a space's own template on screen on arrival, where the host follows the space; switching to the space's template; choosing it over the default; a theme chosen for the space, the one that shows anyway, withdrawn, chosen by option, and following the person's own default; a theme the space holds renamed by this person, read before the backend answers. The host's own brand where no app brings one; the dark side of themes chosen.                                                                                                                                                                                                 |
| `vocabulary`     | States arranged in part, then by what each counts as; states never arranged, tied by slug; a state withdrawn, listed and not offered; kinds by what each means, one stored as a comma-separated string, one made for a list of kinds; this person's own arrangement read before the backend answers; somebody else's rename arriving with nobody here doing anything; a workflow kept where a state asks for agreement, and none where none does.                                                                                                                                                                                                                                                                          |
| `record-types`   | The kinds of a space that defined nothing, every class from where it is declared; a kind the community defined, made first, drawn from its own declaration and offered to a pass; a state named by the community offered by a task's status at once. The community's own models listed with their versions and what is wrong with them, and the built-in entities whose AI hints a space may tune.                                                                                                                                                                                                                                                                                                                         |
| `workflows`      | The workflows a space has, one put away, with the records going through each and what is waiting on them; what the backend can enforce; a record started; a move made, a move left waiting on a second person, and agreeing as asking for the same move, each answering what it came to; this person's ask taken back; a record's moves read; a task asked into a state that asks for agreement, through the workflow the host keeps from the states.                                                                                                                                                                                                                                                                      |
| `history`        | A move undone, so it can be redone; an act of two cards somebody has disturbed since dropped whole, the act before it left as it was; a redo after an undo; a delete nothing can put back forgetting the key; and another template on screen reading none of the first one's keys.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `shell`          | A host view opened, one of the app's own pages opened, a view closed, and an id nothing answers to opening nothing; the space's settings opened at a section, at one the host does not have, and closed; the dialogs for a new space asked for, which change nothing a template reads; the dialogs for a model and its AI hints asked for, which change nothing a template reads, and a model deleted, past the host's prompt; the launchers of a module's panel and of its own, and a panel opened from its launcher. The person's spaces in their stored order, then the one it does not name; a space everybody may join first, beside shared, personal and not-yet-a-space rows; no row carrying a way into its space. |

Every action of every contract is called by at least one case, and every state member is read by at
least one.

### What a vector does not carry

- **The host's own templates and themes**, nor which of them is on screen when the world chose none
  (above).
- **The sections outside a space.** No case reads `navigation.viewNav` with no space on screen.
- **Going back from the first entry.** Back at the start of the session's history does nothing;
  the vectors start each case inside a history that already has entries.
- **How a playing clock moves**, since time does not pass in a case.

---

Implemented by: [`contractHost.ts`](../../../packages/app-shell/tests/support/contractHost.ts) (WE's
host for a case: its stores composed by `composeStores` on the in-memory backend, with the world
written in, on the test reactivity port and test platform or, through
[`contractHostSolid.ts`](../../../packages/app-shell/tests/support/contractHostSolid.ts), on Solid and the
browser platform),
[`cases/contracts.ts`](../../../packages/schema-system/conformance/src/cases/contracts.ts) (the cases and
worlds), [`record-contracts.test.tsx`](../../../packages/schema-system/conformance/tests/record-contracts.test.tsx)
(recording, `pnpm --filter @we/template-conformance record`). The vectors:
[`vectors/contracts.json`](../../../packages/schema-system/conformance/vectors/contracts.json). Pinned by:
[`contracts.test.tsx`](../../../packages/schema-system/conformance/tests/contracts.test.tsx) and its parts
`contracts-2` to `contracts-4` (every vector run again from the file on WE's stores, under Solid),
[`contractsNeutral.test.ts`](../../../packages/schema-system/conformance/tests/contractsNeutral.test.ts)
(the same with no framework and no DOM) and
[`contractsCoverage.test.ts`](../../../packages/schema-system/conformance/tests/contractsCoverage.test.ts)
(every action called, every state member read).

---

Implemented by: [`contracts.ts`](../../../packages/schema-system/shared/src/contracts/contracts.ts)
(the definitions), [`templateSurface.ts`](../../../packages/app-shell/src/shared/registries/templateSurface.ts)
(WE's bag, whose groups each member keeps), [`weApp.ts`](../../../packages/schema-system/shared/src/contracts/weApp.ts)
and [`weAppUses.ts`](../../../packages/schema-system/shared/src/contracts/weAppUses.ts) (WE's own
contracts, and the count of a template's uses of them). Pinned by: [`contracts.test.ts`](../../../packages/schema-system/shared/tests/contracts.test.ts),
[`contractSpec.test.ts`](../../../packages/schema-system/shared/tests/contractSpec.test.ts) (the listing is
current), [`hostContracts.test.ts`](../../../packages/app-shell/tests/hostContracts.test.ts)
(every member is classified as the bag classifies it, and every member a template reaches is in
exactly one contract).
