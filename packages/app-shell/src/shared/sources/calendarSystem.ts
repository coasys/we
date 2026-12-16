/**
 * A community's own calendars, as a template reads them: where a moment falls in one, the stretches
 * between its boundaries over a range, the span of a position, and the words for each.
 *
 * ## The calendar is an option, not something looked up
 *
 * Each function takes `calendar`: a calendar document — usually the space's own, read as
 * `spaceSettings.currentSpace.calendars.<id>` — or the id of one the platform ships
 * (`"mementer"`, `"thirteen-moon"`, `"sprints"`, `"academic-terms"`). Keeping the lookup in the
 * expression keeps each function pure, and lets a template preview a calendar nobody has saved.
 * A document that does not read answers the empty value of its kind; `calendarProblems` says why.
 *
 * ## Presentation lives here
 *
 * `@we/calendar` answers instants. A schema has no dates, so what a template needs to draw — ISO
 * strings for a `we-timestamp`, where a stretch sits as a fraction of the range it was asked for —
 * is added here, as `ClockStore` adds it to a clock.
 */
import {
  boundaries,
  calendarProblems as problemsOf,
  EXAMPLE_CALENDARS,
  gloss,
  label,
  type Place,
  placeOf,
  type PlacePart,
  readCalendar,
  unitSpan,
} from '@we/calendar';
import { toIso, toTime } from '@we/clock';

/** The calendar an option names: a document as given, or a shipped one by id. */
function calendarOf(value: unknown): unknown {
  return typeof value === 'string' ? EXAMPLE_CALENDARS[value] : value;
}

const momentOf = (value: unknown): number | undefined => (value === null ? undefined : toTime(value));

/** A position with its instants also as ISO dates. */
const withIso = <T extends PlacePart>(part: T) => ({ ...part, startIso: toIso(part.start), endIso: toIso(part.end) });

const byId = (parts: Record<string, PlacePart>) =>
  Object.fromEntries(Object.entries(parts).map(([id, part]) => [id, withIso(part)]));

export interface CalendarPlaceOptions {
  calendar?: unknown;
  at?: unknown;
}

/**
 * Where a moment falls: `{ before, units, groups, rest, spans, label }`, each position
 * `{ id, index, name, start, end, startIso, endIso }` and keyed by its id. Null for a moment that is
 * not one or a calendar that does not read.
 */
export function calendarPlace({ calendar, at }: CalendarPlaceOptions = {}) {
  const document = calendarOf(calendar);
  const moment = momentOf(at);
  if (moment === undefined || !readCalendar(document)) return null;
  const place: Place = placeOf(document, moment);
  return {
    before: place.before,
    units: byId(place.units),
    groups: byId(place.groups),
    rest: place.rest ? withIso(place.rest) : null,
    spans: place.spans.map(withIso),
    label: label(document, place),
  };
}

export interface CalendarBoundariesOptions {
  calendar?: unknown;
  unit?: unknown;
  from?: unknown;
  to?: unknown;
}

/**
 * The positions of a unit or group from `from` to `to`, in order, with the rests between them marked
 * `rest: true`. Each also says where it sits in the range asked for, `startFraction` to
 * `endFraction`, clipped to 0–1, for a band across a timeline. Empty for anything that does not read.
 */
export function calendarBoundaries({ calendar, unit, from, to }: CalendarBoundariesOptions = {}) {
  const start = momentOf(from);
  const end = momentOf(to);
  if (typeof unit !== 'string' || start === undefined || end === undefined || end <= start) return [];
  const span = end - start;
  const fraction = (at: number) => Math.min(1, Math.max(0, (at - start) / span));
  return boundaries(calendarOf(calendar), unit, start, end).map((stretch) => ({
    ...withIso(stretch),
    startFraction: fraction(stretch.start),
    endFraction: fraction(stretch.end),
  }));
}

export interface CalendarSpanOptions {
  calendar?: unknown;
  position?: unknown;
}

/**
 * The instants a position spans, `{ start, end, startIso, endIso }`, the position named by index
 * from the first unit down: `{ game: 7, spin: 10 }`. Null for a position the calendar does not have.
 */
export function calendarSpan({ calendar, position }: CalendarSpanOptions = {}) {
  if (!position || typeof position !== 'object') return null;
  const span = unitSpan(calendarOf(calendar), position as Record<string, number>);
  return span ? { ...span, startIso: toIso(span.start), endIso: toIso(span.end) } : null;
}

export interface CalendarLabelOptions {
  calendar?: unknown;
  at?: unknown;
  units?: unknown;
}

/** A moment in a calendar's words: "Game 2, Wheel 1, Spin 1, Play 1". `units` picks which ids it names. */
export function calendarLabel({ calendar, at, units }: CalendarLabelOptions = {}): string {
  const moment = momentOf(at);
  if (moment === undefined) return '';
  const ids = Array.isArray(units) ? units.filter((id): id is string => typeof id === 'string') : undefined;
  return label(calendarOf(calendar), moment, ids);
}

export interface CalendarGlossOptions {
  calendar?: unknown;
  unit?: unknown;
  index?: unknown;
}

/** What a position means in ordinary words: "Play 11 is the eleventh day of this Spin." */
export function calendarGloss({ calendar, unit, index }: CalendarGlossOptions = {}): string {
  if (typeof unit !== 'string') return '';
  return gloss(calendarOf(calendar), unit, typeof index === 'number' ? index : undefined);
}

/** Everything wrong with a calendar document, as sentences; empty when it reads. For an editor. */
export function calendarProblems({ calendar }: { calendar?: unknown } = {}): string[] {
  return problemsOf(calendarOf(calendar));
}

/** The calendars the platform ships, `{ id, name, description, calendar }`, for a picker or to start from. */
export function calendarExamples(): { id: string; name: string; description: string; calendar: unknown }[] {
  return Object.values(EXAMPLE_CALENDARS).map((calendar) => ({
    id: calendar.id,
    name: calendar.name,
    description: calendar.description ?? '',
    calendar,
  }));
}
