# Function catalogs

Every function of every catalog, with the options it reads from the one object it is called with and
what it answers. A template names the catalogs it calls in `meta.requires.functions`, by id; a
function is called by its own name, never through its catalog’s
([Host functions](../template/expressions.md#host-functions)). The same data, for tooling, is
[`functions.json`](functions.json).

Two catalogs compute from behaviour specs: `requirements` reads and writes workflows as
[Workflows](../workflows/README.md) defines them, and `permissions` judges an action under a space’s
policy as [Policy](../policy/README.md) does.

| Catalog | Version | Functions |
| --- | --- | --- |
| [Calendar](#calendar) `calendar` | 0.3.2 | `calendarMonth`, `today`, `dayOf`, `calendarWeek`, `calendarMonths`, `monthLabel`, `yearLabel`, `calendarFile`, `calendarPlace`, `calendarBoundaries`, `calendarSpan`, `calendarLabel`, `calendarGloss`, `calendarProblems`, `calendarExamples` |
| [Reactions](#reactions) `reactions` | 0.1.0 | `signalTally`, `reactors`, `signalTypesByUse` |
| [Involvements](#involvements) `involvements` | 0.1.0 | `involvement`, `involvementMenu` |
| [Boards](#boards) `boards` | 0.1.0 | `arrangedBoard`, `entryFor` |
| [Requirements and workflows](#requirements) `requirements` | 0.3.0 | `requirementLabel`, `workflowDraftOpen`, `workflowDraftApply`, `workflowDraftView`, `workflowDefinition`, `workflowLanes` |
| [Permissions](#permissions) `permissions` | 0.6.0 | `can`, `why`, `canAt` |
| [Records](#records) `records` | 0.1.0 | `recordForm`, `recordFormArgs`, `recordFormChanged`, `placedValues`, `placeEntry` |
| [Messages](#messages) `messages` | 0.1.0 | `t` |
| [Places](#places) `places` | 0.1.0 | `inArea` |

## calendar

**Calendar, version 0.3.2.** A month as rows a template draws, and its labels; and a community’s own calendars — where a moment falls in one, its boundaries over a range, and the words for each.

### calendarMonth

The days of a month as rows, padded to whole weeks. `isToday` is read from the clock when it is evaluated.

Answers `{ date, day, inMonth, isToday, weekday }[]`. For example, `calendarMonth({ offset: local.monthOffset, weekStartsOn: 1 })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `month` | `string` | yes | Any day of the month to draw, as YYYY-MM-DD (or a full ISO moment). Defaults to today. |
| `offset` | `number` | yes | Months to step from `month`, or from today: negative for back. |
| `weekStartsOn` | `number` | yes | The weekday a row starts on, 0 Sunday to 6 Saturday. Defaults to 0. |
| `fixedWeeks` | `boolean` | yes | Six rows whatever the month, so the grid does not change height. Defaults to true. |

### today

Today where the viewer is, as YYYY-MM-DD: the form a date field holds, so `row.dueDate < today()` is overdue. A datetime field is compared by its first ten characters.

Answers `string`. For example, `today({ days: 7 })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `days` | `number` | yes | Days from today: negative for back. Defaults to 0. |

### dayOf

The day a moment falls on where the viewer is, as YYYY-MM-DD — the form `today` answers in, so `dayOf({ at: row.createdAt }) == today()` is "today" and a list can name a day where it begins (`prev` in an `$each`). Empty for anything that is not a moment.

Answers `string`. For example, `dayOf({ at: row.createdAt }) != dayOf({ at: prev.createdAt })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `at` | `number \| string` | no | The moment. Milliseconds since 1970, or an ISO date. |

### calendarWeek

The seven days of a week as rows: a week view is an $each over them, each matching the records on its `date`. `label` is the weekday’s short name in the viewer’s language.

Answers `{ date, day, label, isToday, weekday }[]`. For example, `calendarWeek({ offset: local.weekOffset })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `day` | `string` | yes | Any day of the week, as YYYY-MM-DD. Defaults to today. |
| `offset` | `number` | yes | Weeks to step from it: negative for back. |
| `weekStartsOn` | `number` | yes | The weekday it starts on, 0 Sunday to 6 Saturday. Defaults to 1, Monday. |

### calendarMonths

The twelve months of the year an offset lands in, each carrying its own offset from today, for a jump-to-month picker.

Answers `{ label, month, year, offset, isThisMonth, isShown }[]`. For example, `calendarMonths({ offset: local.monthOffset })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `month` | `string` | yes | Any day of the month to draw, as YYYY-MM-DD (or a full ISO moment). Defaults to today. |
| `offset` | `number` | yes | Months to step from `month`, or from today: negative for back. |
| `weekStartsOn` | `number` | yes | The weekday a row starts on, 0 Sunday to 6 Saturday. Defaults to 0. |
| `fixedWeeks` | `boolean` | yes | Six rows whatever the month, so the grid does not change height. Defaults to true. |

### monthLabel

The month a calendar is showing, as "August 2026" in the viewer’s language.

Answers `string`. For example, `monthLabel({ offset: local.monthOffset })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `month` | `string` | yes | Any day of the month to draw, as YYYY-MM-DD (or a full ISO moment). Defaults to today. |
| `offset` | `number` | yes | Months to step from `month`, or from today: negative for back. |
| `weekStartsOn` | `number` | yes | The weekday a row starts on, 0 Sunday to 6 Saturday. Defaults to 0. |
| `fixedWeeks` | `boolean` | yes | Six rows whatever the month, so the grid does not change height. Defaults to true. |

### yearLabel

The year a calendar is showing, on its own.

Answers `string`. For example, `yearLabel({ offset: local.monthOffset })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `month` | `string` | yes | Any day of the month to draw, as YYYY-MM-DD (or a full ISO moment). Defaults to today. |
| `offset` | `number` | yes | Months to step from `month`, or from today: negative for back. |
| `weekStartsOn` | `number` | yes | The weekday a row starts on, 0 Sunday to 6 Saturday. Defaults to 0. |
| `fixedWeeks` | `boolean` | yes | Six rows whatever the month, so the grid does not change height. Defaults to true. |

### calendarFile

An event as an iCalendar file, a `data:` URL for a link with `download` set, so a person can add it to their own calendar. '' when the start is not a date.

Answers `string`. For example, `calendarFile({ title: event.title, start: when.startDate, end: when.endDate, uid: event.id })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `title` | `string` | yes | What the event is called. |
| `start` | `string` | no | When it starts, as an ISO date and time. |
| `end` | `string` | yes | When it ends. Defaults to the start. |
| `location` | `string` | yes | Where, in words. |
| `description` | `string` | yes | The words about it. |
| `uid` | `string` | yes | A stable id — the record’s — so importing twice keeps one copy. |

### calendarPlace

Where a moment falls in a calendar. Each Position is `{ id, index, name, start, end, startIso, endIso }`, `index` counted from 1 and `name` the calendar’s own ("Festival Spin") or "Spin 4". A unit the moment is not in — the months, during days out of time — is absent from `units`, and `rest` says which rest it is in; `before` is true before the epoch, with nothing else set but `spans`. Null for a moment that is not one, or a calendar that does not read.

Answers `{ before, units: Record<id, Position>, groups: Record<id, Position>, rest: Position \| null, spans: Position[], label } \| null`. For example, `calendarPlace({ calendar: spaceSettings.currentSpace.calendars.festival, at: row.createdAt }).units.spin.name`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `calendar` | `Calendar \| string` | no | A calendar document — the space’s own, `spaceSettings.currentSpace.calendars.<id>`, kept with ops.core.setSpaceCalendar — or the id of one the host ships (see `calendarExamples`). A document is `{ format: 1, id, name, epoch: "YYYY-MM-DD", zone?: minutes east of UTC, units, groups?, spans?, label? }`: `units` largest first, each `{ id, one, many, plain?, noun?, count?, length?: { years \| days \| ms }, rest?: { id, one, many, in }, numberedWithin?, names?: { "13": "Festival Spin" } }` — `count` of the next unit, `length.years` only on the first, `rest` naming what is left after `count` children and the unit below it is counted in; `groups` `{ id, one, many, of, size, count? }` gather runs of a unit; `spans` `{ name, from, to, kind? }` are dated stretches no rule gives, such as terms. |
| `at` | `number \| string` | no | The moment to place. Milliseconds since 1970, or an ISO date. |

### calendarBoundaries

The positions of a unit or group across a range, one after another, with the rests that interrupt them (days out of time) between, marked `rest: true` — what a timeline draws as bands. `startFraction`/`endFraction` place each in the range asked for, clipped to 0–1. Positions before the epoch are left out, and a group’s gaps (a month in no season) are skipped. At most 5000.

Answers `{ id, index, name, start, end, startIso, endIso, rest, startFraction, endFraction }[]`. For example, `calendarBoundaries({ calendar: 'mementer', unit: 'spin', from: viewState.clocks.tale.viewFromIso, to: viewState.clocks.tale.viewToIso })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `calendar` | `Calendar \| string` | no | A calendar document — the space’s own, `spaceSettings.currentSpace.calendars.<id>`, kept with ops.core.setSpaceCalendar — or the id of one the host ships (see `calendarExamples`). A document is `{ format: 1, id, name, epoch: "YYYY-MM-DD", zone?: minutes east of UTC, units, groups?, spans?, label? }`: `units` largest first, each `{ id, one, many, plain?, noun?, count?, length?: { years \| days \| ms }, rest?: { id, one, many, in }, numberedWithin?, names?: { "13": "Festival Spin" } }` — `count` of the next unit, `length.years` only on the first, `rest` naming what is left after `count` children and the unit below it is counted in; `groups` `{ id, one, many, of, size, count? }` gather runs of a unit; `spans` `{ name, from, to, kind? }` are dated stretches no rule gives, such as terms. |
| `unit` | `string` | no | The unit or group id: "spin", "wheel". |
| `from` | `number \| string` | no | The start of the range. Milliseconds since 1970, or an ISO date. |
| `to` | `number \| string` | no | The end of the range. Milliseconds since 1970, or an ISO date. |

### calendarSpan

The instants a position spans — to set a clock’s view to one month of a calendar, or link to it. Null for a position the calendar does not have.

Answers `{ start, end, startIso, endIso } \| null`. For example, `calendarSpan({ calendar: 'mementer', position: { game: 7, spin: 10 } })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `calendar` | `Calendar \| string` | no | A calendar document — the space’s own, `spaceSettings.currentSpace.calendars.<id>`, kept with ops.core.setSpaceCalendar — or the id of one the host ships (see `calendarExamples`). A document is `{ format: 1, id, name, epoch: "YYYY-MM-DD", zone?: minutes east of UTC, units, groups?, spans?, label? }`: `units` largest first, each `{ id, one, many, plain?, noun?, count?, length?: { years \| days \| ms }, rest?: { id, one, many, in }, numberedWithin?, names?: { "13": "Festival Spin" } }` — `count` of the next unit, `length.years` only on the first, `rest` naming what is left after `count` children and the unit below it is counted in; `groups` `{ id, one, many, of, size, count? }` gather runs of a unit; `spans` `{ name, from, to, kind? }` are dated stretches no rule gives, such as terms. |
| `position` | `Record<string, number>` | no | Indices from the first unit down: `{ game: 7, spin: 10 }`. A rest by its id: `{ game: 2, "out-of-time": 1 }`. |

### calendarLabel

A moment in a calendar’s words: "Game 2, Wheel 1, Spin 1, Play 1"; in a rest, its name in place of the units it replaces ("Game 2, day out of time 1"); before the epoch, the calendar’s `before`. '' for what does not read.

Answers `string`. For example, `calendarLabel({ calendar: 'mementer', at: viewState.clocks.tale.at })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `calendar` | `Calendar \| string` | no | A calendar document — the space’s own, `spaceSettings.currentSpace.calendars.<id>`, kept with ops.core.setSpaceCalendar — or the id of one the host ships (see `calendarExamples`). A document is `{ format: 1, id, name, epoch: "YYYY-MM-DD", zone?: minutes east of UTC, units, groups?, spans?, label? }`: `units` largest first, each `{ id, one, many, plain?, noun?, count?, length?: { years \| days \| ms }, rest?: { id, one, many, in }, numberedWithin?, names?: { "13": "Festival Spin" } }` — `count` of the next unit, `length.years` only on the first, `rest` naming what is left after `count` children and the unit below it is counted in; `groups` `{ id, one, many, of, size, count? }` gather runs of a unit; `spans` `{ name, from, to, kind? }` are dated stretches no rule gives, such as terms. |
| `at` | `number \| string` | no | The moment to name. Milliseconds since 1970, or an ISO date. |
| `units` | `string[]` | yes | Which unit and group ids to name, in order. Default the calendar’s own `label`. |

### calendarGloss

What a calendar’s name means in ordinary words, for the first time a reader meets it: "Play 11 is the eleventh day of this Spin."; with no index, "A spin is a month of 28 days."

Answers `string`. For example, `calendarGloss({ calendar: 'mementer', unit: 'play', index: 11 })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `calendar` | `Calendar \| string` | no | A calendar document — the space’s own, `spaceSettings.currentSpace.calendars.<id>`, kept with ops.core.setSpaceCalendar — or the id of one the host ships (see `calendarExamples`). A document is `{ format: 1, id, name, epoch: "YYYY-MM-DD", zone?: minutes east of UTC, units, groups?, spans?, label? }`: `units` largest first, each `{ id, one, many, plain?, noun?, count?, length?: { years \| days \| ms }, rest?: { id, one, many, in }, numberedWithin?, names?: { "13": "Festival Spin" } }` — `count` of the next unit, `length.years` only on the first, `rest` naming what is left after `count` children and the unit below it is counted in; `groups` `{ id, one, many, of, size, count? }` gather runs of a unit; `spans` `{ name, from, to, kind? }` are dated stretches no rule gives, such as terms. |
| `unit` | `string` | no | A unit, group or rest id. |
| `index` | `number` | yes | The position, from 1. Absent: what one of the unit is. |

### calendarProblems

Everything wrong with a calendar document, in sentences, for an editor; empty when it reads. A calendar with any problem places nothing anywhere, rather than putting moments in the wrong place.

Answers `string[]`. For example, `calendarProblems({ calendar: local.draft })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `calendar` | `Calendar \| string` | no | A calendar document — the space’s own, `spaceSettings.currentSpace.calendars.<id>`, kept with ops.core.setSpaceCalendar — or the id of one the host ships (see `calendarExamples`). A document is `{ format: 1, id, name, epoch: "YYYY-MM-DD", zone?: minutes east of UTC, units, groups?, spans?, label? }`: `units` largest first, each `{ id, one, many, plain?, noun?, count?, length?: { years \| days \| ms }, rest?: { id, one, many, in }, numberedWithin?, names?: { "13": "Festival Spin" } }` — `count` of the next unit, `length.years` only on the first, `rest` naming what is left after `count` children and the unit below it is counted in; `groups` `{ id, one, many, of, size, count? }` gather runs of a unit; `spans` `{ name, from, to, kind? }` are dated stretches no rule gives, such as terms. |

### calendarExamples

The calendars the host ships, each with its whole document, for a picker or for a community to start its own from. Their ids can be passed as `calendar` anywhere.

Answers `{ id, name, description, calendar }[]`. For example, `calendarExamples({})`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |

## reactions

**Reactions, version 0.1.0.** What a record’s reactions say, who gave them, and the order to draw their types in.

### signalTally

What a record's reactions say, as one number. With `type`, the number that type is read as: a toggle counts, a vote nets out, a rating averages, and a community's own `aggregate` wins unless the mode cannot express it. Without a type, how many people reacted at all: records, never values, since a total summing likes and stars and downvotes is not a number. Retired types still count. Somebody who reacted from two devices counts once, as their newest.

Answers `number`. For example, `signalTally({ signals: row.signals, type: sig })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `signals` | `Signal[]` | no | The record’s `signals`, hydrated. |
| `type` | `SignalType` | yes | The type to read the signals as. |

### reactors

Who reacted with one type and what each gave, the reader first and then by name. `total` counts everybody before any search; `unresolved` says how many a search could not judge because their profile has not arrived. Somebody who reacted from two devices is one row, their newest. The record already carries the signals, so nothing is fetched.

Answers `{ people: { did, name, avatar, value, mine }[], total, unresolved }`. For example, `reactors({ signals: filter(row.signals, { signalTypeId: sig.id }), profiles: identity.profiles, me: identity.ownDids })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `signals` | `Signal[]` | no | One type’s signals, hydrated. |
| `profiles` | `Profile[]` | no | The members’ profiles, to join a DID to a face and a name. |
| `me` | `string \| string[]` | yes | Every DID that is the viewer (`identity.ownDids`), who is listed first; a reaction given on their other device is still `mine`. |
| `search` | `string` | yes | Narrows the people by name. |

### signalTypesByUse

Reaction types ordered by how many people reacted with each, most first, never by what they said. Ties keep the order they arrived in, and muted authors are left out of the count. It orders and nothing else: which types a surface draws is a filter in the template, so an overflow count stays an expression. Pass `order` to keep a settled order while somebody is reading: a reaction withdrawn then does not slide down the list under their cursor.

Answers `SignalType[]`. For example, `signalTypesByUse({ types: local.signalTypes.filter(t, !t.retired), signals: row.signals, muted: identity.mutedDids, limit: 4 })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `types` | `SignalType[]` | no | The rows to order. |
| `signals` | `Signal[]` | no | The record’s `signals`, hydrated. |
| `muted` | `string[]` | yes | DIDs whose reactions are left out of the count. |
| `limit` | `number` | yes | Keep the first N of the order. |
| `order` | `string[]` | yes | Type ids in an order settled earlier. The types it names keep that order; the rest follow it, by use. |

## involvements

**Involvements, version 0.1.0.** Who is on a record, and the menu that puts somebody on one.

### involvement

Who is on each record. `byNode[recordId]` is { people, dids, responsible, reviewing, committed, interested, declined, pairs }: people are { did, person, kind, name, semantic, reflexive, icon, color, tone } (`did` is the key the involvement was written under, `person` who that key speaks for: look a face up by `person`), assignees first then reviewers and so on, and `tone` is the avatar ring the part wears; the five lists are DIDs grouped by what each kind means, so a renamed or added kind still lands in the right one; `pairs` is every "did\|kind" present, for a menu tick with `in`. `answers[recordId]` is the viewer’s own reflexive answer (going, maybe, …); `dids` is everyone not declined.

Answers `{ byNode, answers, dids }`. For example, `involvement({ rows: local.involvements, types: vocabulary.involvementKinds, me: identity.ownDids }).byNode[card.id].responsible`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `rows` | `Involvement[]` | no | The `Involvement` records, from a query: { id, node, agent, kind, createdAt }. `node` is the record’s id, or the record where the query included it; `agent` the DID taking part; `kind` a kind’s slug. |
| `types` | `InvolvementType[]` | no | The space’s involvement kinds (`vocabulary.involvementKinds`): { slug, name?, semantic?, reflexive?, icon?, color? }. `semantic` is what the kind means (responsible, reviewing, committed, interested or declined); `reflexive` marks a person’s own answer. |
| `me` | `string \| string[]` | yes | Every DID that is the viewer (`identity.ownDids`): an answer from any of their devices is theirs, and they lead the top-level `dids`. |
| `nodes` | `string[]` | yes | Record ids the top-level `dids` is limited to. |

### involvementMenu

The entries of a "who is on this" menu for one record: the member a conversation named, "Assign to me" while the viewer is not on it, then a group per kind the entity is offered, all open, each listing members with their faces, current holders ticked and first. Every person’s entry carries `kind`, and those in a group a toggle `checked` (the entries before the groups have none, which reads as not yet on), so one handler serves them all.

Answers `DropdownMenu entries`. For example, `involvementMenu({ node: card.id, entity: 'TaskBlock', rows: local.involvements, types: vocabulary.offeredInvolvementKinds, members: identity.memberDids, profiles: identity.profiles, me: identity.ownDids })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `node` | `string` | no | The record’s id. |
| `entity` | `string` | no | The record’s entity, for the kinds it is offered. |
| `rows` | `Involvement[]` | no | The `Involvement` records, from a query. |
| `types` | `InvolvementType[]` | no | The kinds offered (`vocabulary.offeredInvolvementKinds`), as `involvement` takes them, with `appliesTo` (the entities a kind is for; absent or empty, all) and `retired`. Reflexive and retired kinds get no group. |
| `members` | `string[]` | no | The members’ DIDs. |
| `profiles` | `Profile[]` | no | The members’ profiles; each member is drawn from one. |
| `me` | `string \| string[]` | yes | Every DID that is the viewer (`identity.ownDids`): a member on two devices is one row, ticked whichever device took the part. |
| `said` | `string` | yes | A name somebody said, offered first when it matches exactly one member and nobody is on the record yet. |

## boards

**Boards, version 0.1.0.** A board worked out from its records, and where a task made into a column starts.

### arrangedBoard

A board worked out from its three subscriptions. `columns` are the caller’s own column records in the board’s order; `contents[columnId]` is { label, icon, color, lane, arranged, unarranged, count, shown, matched, order }; `unplaced` is work no column here shows. `choices` are the columns as a picker offers them, { id, label }; `unboundStates` the states still offered that no column here shows, { slug, name }. With rows, `cells[row][columnId]` is { arranged, unarranged, count }. A drag in a column showing only part of itself passes `contents[columnId].order` on, so the hidden cards keep their places. Given `runs`, `workflow[cardId]` is { to, approvers, counted, needs, mine, canApprove, approverKind } for a card waiting on a move, with the rules read from the states’ approvals and approver kinds, and `awaiting` is the cards whose waiting move the viewer’s approval would help.

Answers `{ ready, gathers, columns, contents, unplaced, unplacedStates, available, choices, unboundStates, total, involved, filtering, show, dimmed, cardCount, matchedCount, unplacedTotal, rows, cells, rowCounts, workflow, awaiting, awaitingOnly }`. For example, `arrangedBoard({ board: first(local.board), columns: local.columns, records: local.pool, states: vocabulary.taskStates }).columns`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `board` | `Record` | no | The board record, with its children hydrated. |
| `columns` | `Record[]` | no | Its `kind: "column"` children. |
| `records` | `Record[]` | no | Everything in scope. |
| `states` | `TaskState[]` | no | The space’s task states, in the community’s order. |
| `involvements` | `Involvement[]` | yes | The `Involvement` records, to read the board by who is on the work. |
| `kinds` | `InvolvementType[]` | yes | The space’s involvement kinds. |
| `people` | `string[]` | yes | The chosen DIDs. Empty chooses nobody. |
| `show` | `string` | yes | How cards nobody chosen is on are drawn: "dim" (the default) lists them in `dimmed` and moves nothing; "hide" drops them while `count` stays true and `shown` says how many are drawn; "rows" adds a row per person plus "nobody". |
| `only` | `string[]` | yes | A second narrowing: only these records. |
| `onlyShow` | `string` | yes | How cards outside `only` are drawn: "dim" or "hide". |
| `me` | `string \| string[]` | yes | Every DID that is the viewer (`identity.ownDids`); `involved` leads with them. People, rows and `involved` are persons, so somebody on two devices is one face. |
| `runs` | `WorkflowItem[]` | yes | The runs of the space’s task workflow, where its states ask for agreement. A card with a run is drawn where its run is, and the moves waiting on agreement are read from it. Absent, every card is where its `status` says. |
| `awaitingMe` | `boolean` | yes | Draw only the cards waiting on the viewer’s approval. |

### entryFor

Where a task made straight into a state starts. A state that asks for agreement cannot be the one a task is born in, so `asks` is true and `state` is the first that asks for nothing: make the task there, then ask for the state. Otherwise `asks` is false and `state` is the one given.

Answers `{ asks, state }`. For example, `entryFor({ to: col.slug, states: vocabulary.taskStates, enabled: !!vocabulary.taskFlow }).state`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `to` | `string` | no | The slug of the state the task is made in. |
| `states` | `TaskState[]` | no | The space’s task states. |
| `enabled` | `boolean` | no | Whether the space’s states ask for agreement. |

## requirements

**Requirements and workflows, version 0.3.0.** What a step or a task state asks to be there first, in words; a saved workflow laid out as lanes; and a workflow being written: held by the template, changed one command at a time, drawn, and what saving it writes.

### requirementLabel

What a step or a task state asks to be there first, in the words the app uses for it ("at least 1 comment in response to it"): a requirement a form holds and has not saved yet, or a saved one as `vocabulary.taskStates` lists it, which can be passed whole.

Answers `string`. For example, `requirementLabel({ entity: local.evidenceEntity, via: local.evidenceVia, min: local.evidenceMin })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `entity` | `string` | no | What is asked for: comment, call, task, file, link, image, or an entity name. |
| `where` | `Record<string, string \| number \| boolean>` | yes | Conditions on the entity, as a saved requirement holds them: `entity` is then read as the entity name it is, never as one of the words above. |
| `via` | `string` | yes | "responses" for something in response to the record, or empty for anywhere in the space. |
| `min` | `number` | yes | How many. Defaults to 1. |

### workflowDraftOpen

A workflow being written, for a template to hold in one local and change with `workflowDraftApply`: `draft` is the workflow as lanes (a main line, branches that leave it and rejoin or end, a sequence rule, and moves nothing else covers), `saved` the definition it was opened from (null for a new one), `refused` empty. Nothing is written until the host saves what `workflowDefinition` answers. Null for a definition that does not read back as lanes, which cannot be edited as lanes, and for anything else.

Answers `{ draft, saved, refused } \| null`. For example, `workflowDraftOpen({ preset: 'review', label: local.workflowLabel, entities: ['TaskBlock'] })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `definition` | `WorkflowDefinition` | yes | A saved workflow to edit, as stored: its name, entities, hint, states and transitions. |
| `preset` | `string` | yes | Where a new workflow starts, when there is no `definition`: "proposal" (draft, discussion, vote, adopted or rejected, withdrawn), "review" (draft, review, published, with changes sent back) or "blank" (start and done). |
| `label` | `string` | yes | What a person called the new workflow. Its name is the words capitalised and run together ("Design review" is DesignReview), or NewWorkflow for none. |
| `entities` | `string[]` | yes | The kinds of record a new workflow may be started on; empty for any. Defaults to tasks. |

### workflowDraftApply

The edit with one change made, `refused` empty; or, where the change cannot be made — a step name already used or empty, a step or lane that is not there, a branch left hanging by removing the step it leaves from, the main line’s last step, branches where any step reaches any other, a move to itself or one already covered, a saved workflow’s name — the draft exactly as it was, with `refused` saying why in words for the person who tried. So a form that submits a change closes when `refused` is empty after it. A command it does not know leaves the edit as it was. Null when `edit` is not an edit.

Answers `{ draft, saved, refused } \| null`. For example, `workflowDraftApply({ edit: local.workflowEdit, command: { op: 'removeStep', name: step.name } })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `edit` | `WorkflowEdit` | no | What `workflowDraftOpen` or an earlier apply answered. |
| `command` | `WorkflowCommand` | no | One change, by `op`: setLabel { label } (a new workflow only), setHint { hint }, setEntities { entities }, setRule { rule: next \| next-and-back \| any }, addStep { lane, label, after? } (at the lane’s start without `after`), removeStep { name }, moveStep { name, by: -1 \| 1 }, renameStep { name, label }, setStepHint { name, hint }, updateStep { name, label?, hint?, approvals?, kind? } (as one change, renamed last), addBranch { from, label, rejoins? }, setBranchEnd { lane, rejoins? }, addException { from, to }, removeException { from, to }, addEvidence { name, entity, via?, min? } (`entity` a word such as comment, or an entity name) and removeEvidence { name, index }. |

### workflowDraftView

The workflow being written, drawn as `workflows.details` draws a saved one — lanes of steps, each step with what entering it takes in words, the moves nothing else covers — with every lane and step carrying an `id` by its place, so a list drawn with `$each` keeps every row while one changes, renaming one included. `isNew` says it was never saved; `dirty` that it differs from what was (always, for a new one), for a guard on leaving; `problems` what a backend would refuse, as sentences, saving being refused while there are any; `refused` why the last change was not made; `moves` every move saving it writes (`{ id, from, to, fromLabel, toLabel }`), for drawing it as a diagram. Null when `edit` is not an edit.

Answers `{ name, label, hint, entities, rule, fits, lanes, exceptions, steps, moves, isNew, dirty, problems, refused } \| null`. For example, `workflowDraftView({ edit: local.workflowEdit, workflows: workflows.list, capabilities: workflows.capabilities, labels: vocabulary.involvementKinds }).lanes`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `edit` | `WorkflowEdit` | no | The workflow being written. |
| `workflows` | `{ name }[]` | yes | The space’s workflows (`workflows.list`), so a new one named like another is a problem. |
| `capabilities` | `WorkflowCapabilities` | yes | What the backend can hold (`workflows.capabilities`), so a requirement it cannot is a problem. |
| `labels` | `{ slug, name }[]` | yes | The space’s involvement kinds (`vocabulary.involvementKinds`), whose names an approval rule’s kind reads as. |

### workflowDefinition

What saving the draft writes: its states lane by lane, main line first, each with what entering it takes and its hint, and the moves its lanes, rule and exceptions make. Null when `edit` is not an edit.

Answers `WorkflowDefinition \| null`. For example, `workflowDefinition({ edit: local.workflowEdit })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `edit` | `WorkflowEdit` | no | The workflow being written. |

### workflowLanes

A saved workflow laid out as lanes for drawing: the main line across, each branch saying where it leaves and rejoins or that it ends, with `column` (step widths along from the main line’s first) and `index` (lanes down) so a line can be drawn exactly to the step it joins; the sequence rule; and the moves nothing else covers, each also listed on the step it leads into (`alsoFrom`). `fits` is false for a workflow that does not read back as lanes, drawn as one line with every other move an exception, and not edited as lanes. Lanes and steps carry an `id` by place. Null when `definition` is not one.

Answers `{ rule, fits, lanes: { id, index, main, leaves, leavesLabel, rejoins, rejoinsLabel, ends, column, lastColumn, rejoinsColumn, leavesLane, rejoinsLane, steps }[], exceptions: { from, to, fromLabel, toLabel, name }[] } \| null`. For example, `workflowLanes({ definition: workflows.details[local.flow].definition, steps: workflows.details[local.flow].steps }).lanes`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `definition` | `WorkflowDefinition` | no | A saved workflow, as stored: `workflows.details[name].definition`. |
| `steps` | `Step[]` | yes | Its steps as the host says them, `workflows.details[name].steps`, whose words the lanes’ steps carry; a step not given is drawn by its name. |

## permissions

**Permissions, version 0.6.0.** What the viewer may do: every action on a record, open or closed with why (`canAt`), and one action’s answer (`can`, `why`), which read one entry of it. The host judges, under the policy of the space on screen and from what it has read of the space — its kinds of record, where each record stands in each workflow — with the same judgement the write gets, so another host answers with its own evaluator; the write is judged again when it is made.

### can

Whether the viewer may take an action, for hiding what they may not do. False while the host cannot judge yet (the rules have not arrived): `why` says so. A record’s author is read as the person their key speaks for, as the write check reads it, so a record the viewer wrote on another of their devices is theirs. It decides only what to offer: the write is checked again when it is made, and a refused one ends refused with the reason.

Answers `boolean`. For example, `can({ action: 'CollectionBlock.delete', record: post })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `action` | `string` | no | "Entity.create", "Entity.edit", "Entity.delete", "Entity.relation.add" or ".remove"; for a workflow, "workflow.start", "workflow.state.propose", "workflow.state.vote" or "workflow.complete". |
| `record` | `Record` | yes | The record acted on, for an edit or a delete: the answer often depends on who made it. |
| `policy` | `Policy` | yes | A policy to judge under instead of the space’s, as `spaceSettings.policy` holds one: for showing what a draft of the rules would allow. |

### why

Why the viewer may not take an action, or null when they may. `why` is the policy’s reason (`not-permitted`, `condition`, `frozen`, …, as Policy names its refusals), a kind’s (`append-only`) or a workflow’s (`not-allowed`, `unmet`), or `pending` while the host cannot judge yet; `message` is the sentence for a person. Same judgement as `can`: `can` is true exactly when this is null. Both read one action of `canAt`.

Answers `{ why: string, message: string } \| null`. For example, `why({ action: 'TaskBlock.edit', record: task }).message`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `action` | `string` | no | As `can` takes it. |
| `record` | `Record` | yes | As `can` takes it. |
| `policy` | `Policy` | yes | As `can` takes it. |

### canAt

Every action the viewer could take on a record, each open (`actions`) or closed with why (`closed`), judged exactly as the write would be: editing and deleting it and adding to or removing from each of its relations (`TaskBlock.edit`, `TaskBlock.children.add`), and in each workflow it is going through, one entry per move out of where it stands, named as the policy names it (`review.done.propose` when nobody else has asked for that move, `review.done.vote` when somebody has), a vote against each move somebody has asked for (kind `reject`, named as the vote it is, `review.done.vote`, and sent as `workflows.reject`), completing the run beside an open ask into a final step that calls an operation (kind `complete`, `review.complete`, sent as the ask it rides on — closed, the ask is still recorded but the move waits for somebody who may complete it), or putting it into a workflow it is not in (`review.start`). An operation needing agreement that somebody invoked on the record is listed the same way, under the workflow it is short for (`pollsClose.agreed.vote`, `pollsClose.complete`), one entry per invocation, each carrying `run`: the run that invocation opened, which its `send` names in place of the record. An open action carries `send`: what to invoke and its first arguments, with `params` the caller adds — for an edit, which fields it may change (`rules`) and the changes refused whatever it sends (`refused`: a field only administrators change, a state entered only by asking). An ask carries `counts`: whether the viewer’s ask counts toward the move (`yes`, null where who counts was not passed in `related`), how many counted asks it has, and how many it needs — and, where the step’s rule is more than a count (a ratio, a majority, no objection), whether it holds over the votes so far (`met`, null where who it counts was not passed); and `mine` once the viewer has asked (or, on a vote against, voted against). `why` is the refusal’s reason (`not-permitted`, `condition`, `append-only`, `needs-agreement`, `not-allowed`, `unmet`, …) and `message` its sentence. While the rules or the record’s workflows have not arrived, `status.state` is `loading` and what cannot be judged yet is in `pending` — not a refusal. Live: it is answered again when a vote lands, a role is granted or the rules change. Advice only: the write is judged again when it is made. Who the viewer is, and the agreement the space’s states ask for, are the host’s to supply, from what it has read of the space.

Answers `{ at: string \| null, status: { state: 'loading' \| 'ready', why? }, states: { workflow, state, label }[], actions: Action[], closed: Action[], pending: Action[] } — or, with `records`, one per record by id. Action: { name, kind, label?, relation?, workflow?, to?, send?: { invoke, args, params: { name, type, optional?, rules?, refused? }[] }, counts?: { yes, agreed, need, met? }, mine?, run?, unchecked?, why?, message? }`. For example, `canAt({ record: task, entity: 'TaskBlock' }).actions`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `record` | `Record` | yes | The record asked about, as a query returned it (with its `id` and `author`). |
| `records` | `Record[]` | yes | Several records at once — every card on a board: the answer is then one per record, by id. Judged from what is already read, so a board of hundreds asks nothing more of the backend. |
| `entity` | `string` | yes | The kind of the record (or records), as the query named it. Without it no record write is listed, only workflow actions. |
| `actions` | `string[]` | yes | Only these actions, by name, judged whether or not they would be listed — what `can` and `why` ask. With no record, an action at the space: "Post.create", "Policy.edit". |
| `policy` | `Policy` | yes | As `can` takes it. |
| `related` | `Record<string, Record[]>` | yes | Rows of the kinds a workflow step counts, by kind, as the template’s own queries hold them (involvements, attached documents): with them an ask says whether the viewer’s ask counts, and a move whose step asks for something to be there is judged; without, `counts.yes` is null and the move carries `unchecked: ["evidence"]`. |
| `workflows` | `{ definition, item?, startable?, label?, entersAt? }[]` | yes | The workflows to judge the record’s workflow actions against, instead of the space’s as the host has read them: each definition, where the record stands in it (`item`, as `workflows.runs` holds one; absent, not in it), and whether a record is started on it (default true) or enters it by its first move, at `entersAt`. |
| `recordType` | `{ relations: string[], appendOnly?: boolean }` | yes | What the record’s kind is, instead of the space’s declaration: its relations, and whether it is append-only. |

## records

**Records, version 0.1.0.** A form for making a record of any kind, as data: its rows from the kind’s declaration, and the operation’s arguments from what was typed.

### recordForm

The form for one kind, or null for a kind the declarations do not have (a class the space only holds included), one made only in the composer, or a built-in kind with nothing to fill in. Rows are the fields a person fills in, in order: a built-in kind’s `authoring`, or every field and then every relation of a model the community defined. `control` is text, textarea, url, number, switch, select, date, datetime, color, icon, file or relation: a closed vocabulary is a select, a file is chosen, then the declared control, then the type. `rules` are in the `$localState` vocabulary, for `error(field, key, rules)`: a required row is required, and a typed one also not only whitespace, with the message "<Label> is required.". A relation is a row only where its target can be made (it has rows of its own) or picked (it is not a block); `inline` is "location" for a place and "image" for a kind whose picture is required, and then `imageField` is the target’s field the picture goes in. `initial` holds each field row’s declared default, or false for a switch and "" otherwise. `place` is true when latitude and longitude are both rows. Opened with `values`, a drawn field’s is its `initial`, a drawn relation’s is in `entries`, and one for a declared field that is not drawn is in `kept`, which is written as it is. Rows keep their `id` (the field’s name), so a form drawn with `$each` keeps every row while values change.

Answers `{ entity, label, icon, nameProperty, path: 'form' \| 'composer', place, rows: { id, name, label, control, required, rules, options, placeholder, accept, initial, relation: null \| { target, targetLabel, many, canCreate, canPick, inline, imageField } }[], initial, entries, kept, record } \| null`. For example, `recordForm({ entity: local.recordForm.entity, declared: recordTypes.declared })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `entity` | `string` | no | The kind to make. |
| `declared` | `DeclaredClass[]` | no | The space’s declarations: `recordTypes.declared`. |
| `nested` | `boolean` | yes | A form opened inside another for one of its relations: no relation rows of its own. |
| `only` | `string[]` | yes | The fields to draw, by name and in this order. Absent: all of them. |
| `values` | `Record<string, unknown>` | yes | What the form opens holding, by field: a value, or for a relation the id of a record, the record, or a list of either. |
| `record` | `string` | yes | The id of the record being changed, which `values` is then as it stands. |

### recordFormArgs

What `ops.core.createRecord` is called with. A blank optional field is left out; a number row’s value is written as a number; a `name` row nobody filled takes a chosen file’s name. A relation holding only picked records goes in `fields` as a list of ids; one with a record still to be made goes in `relations` as { name, many, entries }, each entry { id } or { key, entity, fields }. A to-one keeps its first entry. The form’s `kept` values go in too. For a form with a `record`, `fields` holds only what differs from how it opened, a field emptied as null. `label` is what a chip for the record reads: its name, else its file’s, else the kind’s label. Null when `form` is not a form.

Answers `{ entity, fields, relations?, label } \| null`. For example, `recordFormArgs({ form: local.recordFormModel, values: local.recordValues, entries: local.recordEntries })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `form` | `RecordForm` | no | What `recordForm` answered. |
| `values` | `Record<string, unknown>` | no | Each field row’s value, by name. |
| `entries` | `Record<string, { id, label, entity, fields? }[]>` | yes | Each relation row’s records: one picked (its `id`) or one still to be made (with `fields`, and an `id` of the form’s own). |

### recordFormChanged

Whether anything differs from how the form opened: a value other than its row’s `initial` (text compared trimmed), or a relation pointing at other records than it opened with. For a discard question, or a guard on leaving.

Answers `boolean`. For example, `recordFormChanged({ form: local.recordFormModel, values: local.recordValues, entries: local.recordEntries })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `form` | `RecordForm` | no | What `recordForm` answered. |
| `values` | `Record<string, unknown>` | no | Each field row’s value, by name. |
| `entries` | `Record<string, unknown[]>` | yes | Each relation row’s records. |

### placedValues

The values with a picked place written in: whichever of latitude, longitude, address, city, country and countryCode the form has rows for, and `name`, where it is a row nobody filled, from the city or else the address. The values as they were when `detail` is not a place.

Answers `Record<string, unknown>`. For example, `placedValues({ form: local.recordFormModel, values: local.recordValues, detail: event.detail })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `form` | `RecordForm` | no | What `recordForm` answered. |
| `values` | `Record<string, unknown>` | no | The form’s values. |
| `detail` | `Place` | no | What a location picker reported: { latitude, longitude, … }. |

### placeEntry

A picked place as the fields of a record still to be made for a relation, and its chip’s label: the place fields the target declares, over `existing`, and its name from the city or address where it has none. The label is the name, else the coordinate to four places. Null when `detail` is not a place.

Answers `{ fields, label } \| null`. For example, `placeEntry({ declaration: find(recordTypes.declared, { name: 'LocationBlock' }), detail: event.detail })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `declaration` | `DeclaredClass` | no | The relation target’s row of `recordTypes.declared`. |
| `existing` | `Record<string, unknown>` | yes | The fields of the entry being moved, so a name typed for it survives. |
| `detail` | `Place` | no | What a location picker reported. |

## messages

**Messages, version 0.1.0.** A template’s own words in the viewer’s language, from the tables in its `meta.messages`. The host binds the tables of the template a call is written in and the viewer’s languages; see `docs/spec/template/messages.md`.

### t

The message in the first of the viewer’s languages whose table holds it (then its base language, then `meta.language`), its plural form chosen by `args.count`, its placeholders filled. The key itself when no table holds it, and empty text for a key that is not text.

Answers `string`. For example, `t({ key: 'welcome', args: { name: identity.ownProfile.name } })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `key` | `string` | no | The message to draw: a key of the template’s `meta.messages` tables. |
| `args` | `Record<string, unknown>` | yes | Values for its `{name}` placeholders; a numeric `count` picks a plural form. |

## places

**Places, version 0.1.0.** Where a row is on the earth, against an area a map is showing or a template names.

### inArea

Whether a place is inside an area, edges included. False when the place or the area is not one, so a list filtered by a map that has not yet reported its view is empty: write `local.view ? inArea(…) : true` to show every row until it has. Keep a list to the map with `rows.filter(r, inArea({ … }))`.

Answers `boolean`. For example, `inArea({ latitude: r.location.latitude, longitude: r.location.longitude, area: local.view })`.

| Option | Type | Optional | What it is |
| --- | --- | --- | --- |
| `latitude` | `number` | no | The row’s latitude, in degrees. |
| `longitude` | `number` | no | The row’s longitude, in degrees. |
| `area` | `{ west, south, east, north }` | no | An area in degrees — what a globe’s `onView` hands over, kept in local state. `east` less than `west` crosses the antimeridian. |

---

Generated from [`functions.ts`](../../../packages/schema-system/shared/src/catalogs/functions.ts) by
`pnpm --filter @we/schema-shared generate:catalogs`, which the package build runs. Do not edit it by hand.
