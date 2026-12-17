/**
 * Dates in sample content, written from the day it is looked at.
 *
 * An example's records are fixed, and a fixed date goes stale: a list drawn with three jobs due this
 * week reads as three late ones a fortnight later, and "coming up" comes up empty. So a sample may
 * write a date as `@today`, with days either side (`@today+3`, `@today-1`) and a time of day
 * (`@today+3T18:30`). Read where a sample is taken up, it becomes what a date field holds: a day as
 * `YYYY-MM-DD`, a moment as an ISO date-time, both where the viewer is.
 *
 * `@monday` counts from the Monday of this week in the same way (`@monday+5` is Saturday), for a
 * sample that fills a week view whichever day it is opened on.
 */
const SAMPLE_DATE = /^@(today|monday)([+-]\d{1,4})?(?:T(\d{2}):(\d{2}))?$/;

const two = (n: number) => String(n).padStart(2, '0');

/** One sample date as a date, or undefined when the text is not one. */
export function sampleDate(text: string, now: Date = new Date()): string | undefined {
  const match = SAMPLE_DATE.exec(text);
  if (!match) return undefined;
  const [, from, days, hours, minutes] = match;
  const back = from === 'monday' ? (now.getDay() + 6) % 7 : 0;
  const day = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - back + Number(days ?? 0),
    Number(hours ?? 0),
    Number(minutes ?? 0),
  );
  if (hours !== undefined) return day.toISOString();
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

/** A copy of some sample content with every sample date in it worked out. What has none is itself. */
export function withSampleDates<T>(value: T, now: Date = new Date()): T {
  if (typeof value === 'string') return (sampleDate(value, now) ?? value) as T;
  if (Array.isArray(value)) {
    const next = value.map((entry: unknown) => withSampleDates(entry, now));
    return (next.some((entry, i) => entry !== value[i]) ? next : value) as T;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    const next = entries.map(([key, entry]) => [key, withSampleDates(entry, now)] as const);
    return (next.some(([, entry], i) => entry !== entries[i][1]) ? Object.fromEntries(next) : value) as T;
  }
  return value;
}
