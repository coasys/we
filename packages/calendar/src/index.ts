/**
 * `@we/calendar` — calendar systems as data.
 *
 * A calendar is a JSON document: an epoch, a fixed zone, units nested largest first, the rests that
 * interrupt them, groups of runs, dated spans and the names of it all. Given one, this package says
 * where a moment falls ({@link placeOf}), what instants a position spans ({@link unitSpan}), the
 * stretches between boundaries over a range ({@link boundaries}), and the words for any of it
 * ({@link label}, {@link gloss}). Pure and neutral: no host, no clock, no zone database.
 *
 * The Gregorian calendar is not one of these: the platform's (`Intl`, `Temporal`) already is it.
 */
export { CALENDAR_FORMAT } from './types';
export type {
  Calendar,
  CalendarGroup,
  CalendarName,
  CalendarSpan,
  CalendarStretch,
  CalendarUnit,
  Place,
  PlacePart,
} from './types';
export { calendarProblems, readCalendar } from './read';
export { MAX_STRETCHES, boundaries, placeOf, unitSpan } from './place';
export { gloss, label, ordinal } from './label';
export { ACADEMIC_TERMS, EXAMPLE_CALENDARS, MEMENTER, SPRINTS, THIRTEEN_MOON } from './examples';
