# Time and calendars

Two neutral packages carry time through the app. `@we/clock` holds a moment that things are showing
and the controls that move it. `@we/calendar` turns a community's own way of counting time (its
festival year, its sprints, its school terms) into data that a template can read. They do not
depend on each other. A template joins them in an expression.

## Clocks

A clock has a name. Everything that follows the clock of that name shows the same moment by
construction: a globe given `clock: "events"`, a scrubber reading `viewState.clocks.events`, and a
module reaching `clocks.clock('events')` through its kernel. It holds three separate things.

| What              | State                | Moved by                                      | Means                                                                                             |
| ----------------- | -------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| The moment        | `at`                 | `play`, `seek`, `seekProgress`, a driver      | What is shown now. `null` until somebody sets it, which shows everything.                         |
| The playing range | `from`, `to`         | `configure`, or what followers contribute     | What playing crosses. Usually the union of the spans the followers' data covers.                  |
| The range in view | `viewFrom`, `viewTo` | `setView`, `zoomView`, `panView`, `configure` | What a timeline is scrolled to, and what layers that follow the view draw. `null` until narrowed. |

The range in view is kept apart from the playing range because the two answer different questions.
Zooming a timeline into September must not change what pressing play crosses. Zooming out past the
data shows empty time on either side rather than snapping back. The view does not move the moment,
and the moment does not move the view. A timeline that wants to scroll with playback pans its own
view when the moment leaves it.

Listeners hear why the clock changed. The cause `tick` means time passed, `view` means the range in
view moved, and `change` covers everything else. `throttle` delivers `change` at once and paces
`tick` and `view`, since both arrive once per frame: a drag or a wheel sends a view change every
frame. The `ClockStore` publishes each clock to templates through `throttle`. Something that draws
directly, such as a globe layer, follows the raw clock.

### Charts and the view

A `VisChart` whose spec has `time: { clock }` draws the clock's range in view as its x axis and moves
it when dragged or zoomed, so it is a timeline any other follower of the clock scrolls with. With
`time.calendar`, its ticks are the calendar's units. See [`visualisation.md`](visualisation.md).

### Globe layers and the view

A globe data layer that names a `time` field draws the rows up to the moment. With `window` set, it
draws only the recent rows. With `inView: true`, it also draws only the rows whose moment lies inside
the range in view. These are separate cuts, and all of them apply:

- `window` is **relative**. It moves with the moment: "the last week, wherever playback is".
- The view is **absolute**. It moves when somebody scrolls: "September, whatever is playing".

A layer without `inView` ignores the view. So does any layer while no view is set. Neither draws
anything differently from before the view existed. Rows with no readable moment are drawn
throughout.

## Calendars as data

The Gregorian calendar belongs to the platform (`Intl`, `Temporal`), and nothing here replaces it.
A **calendar** is anything else a community counts time by: Mementer's thirteen 28-day Spins with
days out of time, a thirteen-moon year, two-week sprints, an academic year. Each is a JSON document:

```json
{
  "format": 1,
  "id": "sprints",
  "name": "Two-week sprints",
  "epoch": "2026-01-05",
  "units": [
    { "id": "sprint", "one": "Sprint", "many": "Sprints", "count": 2 },
    { "id": "week", "one": "Week", "many": "Weeks", "count": 7 },
    { "id": "day", "one": "Day", "many": "Days", "length": { "days": 1 }, "numberedWithin": "sprint" }
  ],
  "label": ["sprint", "week"]
}
```

- **Units** are listed largest first. Each holds a `count` of the next unit, and may give its own
  `length`. Only the first unit may be counted in `years`: each of its positions runs from one
  anniversary of the epoch to the next, so a leap year is a day longer. Every other unit has a fixed
  length in `days` or `ms`. Each calendar has one fixed zone (`zone`, in minutes east of UTC), so no
  day is longer than another.
- **A rest** is what is left of a unit after its children: the one or two days after thirteen Spins.
  It names the unit below that it is counted in (`in: "play"`). While a moment is in a rest, the
  units between that unit and the rest are absent from its place, and the rest stands in for them.
- **`numberedWithin`** counts a unit from an ancestor above its parent. A day's sixteen Moves are
  numbered through the day, not within each quarter of it.
- **Groups** gather runs of a unit: three Spins to a Wheel, eighteen Games to a Monument. With a
  `count`, the positions after the last group belong to none, as the Festival Spin belongs to no
  Wheel.
- **Spans** are dated stretches that no rule gives, such as a school's terms. Each runs from its
  `from` day through its `to` day, inclusive.
- **Names**: each unit has `one` and `many`, and optionally `plain` ("a month of 28 days") and `noun`
  ("month"), which the gloss uses. `names` gives particular positions their own names
  (`{ "13": "Festival Spin" }`). `label` lists the ids a label names, in order. `before` says what
  a label shows before the epoch.

`@we/calendar` is pure and has no dependencies:

- `placeOf(calendar, at)` says where a moment falls.
- `unitSpan(calendar, { game: 7, spin: 10 })` gives the instants a position spans.
- `boundaries(calendar, unit, from, to)` lists the stretches across a range, with rests marked.
- `label` and `gloss` give the words for a place or a position.
- `calendarProblems(document)` says in sentences what is wrong with a document.

A document with any problem places nothing. One unit misread would put every moment in the wrong
place, and a template that draws nothing is easier to notice than one that draws the wrong date.

Four calendars ship as worked examples and can be named by id: `mementer`, `thirteen-moon`,
`sprints` and `academic-terms`. The Mementer calendar is checked against the full set of test
vectors from the code it was first written in.

### Where a space keeps its calendars

`Space.calendars` maps a calendar id to its document. It is a value rather than records, because a
calendar is read whole, by everyone, every time, and is changed rarely and as one thing.
`ops.core.setSpaceCalendar(space, id, calendar)` keeps a calendar, replaces it, or (with no calendar)
removes it. A Space edit is judged by the space's policy, where the backend enforces it
([space-policy.md](./space-policy.md)).

### What templates call

The `calendar` function catalog (0.3.0) lends `calendarPlace`, `calendarBoundaries`,
`calendarSpan`, `calendarLabel`, `calendarGloss`, `calendarProblems` and `calendarExamples`
([Function catalogs](../spec/host-functions/catalogs.md)). Each takes the calendar as an option:
either a document, usually `spaceSettings.currentSpace.calendars.<id>`, or the id of a shipped
calendar. The lookup stays in the expression, so the functions stay pure and a template can preview a
calendar nobody has saved yet.

A timeline drawing one calendar's months under a scrollable view looks like this:

```json
{
  "type": "$each",
  "props": {
    "items": {
      "$": "calendarBoundaries({ calendar: spaceSettings.currentSpace.calendars.tale, unit: 'spin', from: viewState.clocks.tale.viewFrom, to: viewState.clocks.tale.viewTo })"
    },
    "as": "band"
  },
  "children": [{ "type": "we-text", "children": [{ "$": "band.name" }] }]
}
```

Each band carries `startFraction` and `endFraction` within the range it was asked for, so a template
can place it without arithmetic. To show one month, set the view to its span:
`viewState.setView('tale', span.startIso, span.endIso)`, with `span` taken from `calendarSpan`.

### Not yet: astronomical anchors

Calendars that follow the sky, such as lunar months from new moon to new moon or a year from one
solstice to the next, are out of scope for format 1. Their extension point is a new kind of
`length`: `length: { lunations: 1 }` or `length: { from: "solstice" }`, resolved by a pluggable
ephemeris. A reader that does not know the key reports it as a problem and places nothing. Such a
calendar would raise `format`, so an older host says it cannot read the document rather than
reading it wrongly. Nothing else in the model changes: units below an anchored one stay fixed, and
a rest takes up whatever is left over, as it already does for years.

---

Implemented by: [`clock.ts`](../../packages/clock/src/clock.ts), [`ClockStore.ts`](../../packages/app-shell/src/shared/stores/ClockStore.ts),
[`time.ts`](../../packages/module-system/globe/core/src/time.ts) (`inView`), [`@we/calendar`](../../packages/calendar/src/index.ts),
[`calendarSystem.ts`](../../packages/app-shell/src/shared/sources/calendarSystem.ts), [`Space.ts`](../../packages/entities/src/manifest/Space.ts) (`calendars`).
