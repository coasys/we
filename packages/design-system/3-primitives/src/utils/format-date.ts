// in milliseconds
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 24 * 60 * 60 * 1000 * 365],
  ['month', (24 * 60 * 60 * 1000 * 365) / 12],
  ['day', 24 * 60 * 60 * 1000],
  ['hour', 60 * 60 * 1000],
  ['minute', 60 * 1000],
];

/**
 * How many dates on from `from` the day of `to` is, in the reader's own time zone.
 *
 * Days are counted as dates because that is how a person counts them: from a morning, an evening
 * three weeks on is 21 days away, though the hours between round to 22.
 */
function calendarDays(from: Date, to: Date): number {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return (day(to) - day(from)) / (24 * 60 * 60 * 1000);
}

/**
 * Return a human-readable relative time string ("3 minutes ago", "in 2 days").
 *
 * Anything under a minute reads as "now" rather than counting seconds, and that is a correctness
 * point rather than a style one. `we-timestamp`, the only consumer, refreshes once a minute — so a
 * rendered "12 seconds ago" was frozen at twelve for the next fifty-eight, saying something false
 * for almost all of the time it was on screen. A formatter cannot claim finer precision than the
 * thing displaying it can refresh at.
 *
 * `numeric: 'auto'` is what turns the zero into "now" (and 1 into "yesterday" rather than "1 day
 * ago") — the whole reason it is set.
 *
 * @param date   The target date
 * @param now    Reference point (default: current time)
 * @param locale BCP 47 locale string (default: 'en')
 */
export function formatRelativeTime(
  date: Date,
  now = new Date(),
  locale = 'en',
  // `long` by default, because that is what every caller read before this was an option at all.
  style: Intl.RelativeTimeFormatStyle = 'long',
): string {
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style });
  const elapsed = date.getTime() - now.getTime();
  for (const [unit, ms] of UNITS) {
    if (Math.abs(elapsed) < ms) continue;
    return rtf.format(unit === 'day' ? calendarDays(now, date) : Math.round(elapsed / ms), unit);
  }
  return rtf.format(0, 'second');
}

/**
 * Format a date using Intl.DateTimeFormat.
 *
 * @param date    The date to format
 * @param options Intl.DateTimeFormatOptions
 * @param locale  BCP 47 locale string (default: 'en')
 */
export function formatDate(
  date: Date,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
  locale = 'en',
): string {
  return new Intl.DateTimeFormat(locale, options).format(date);
}

/**
 * A time as a row of a list shows it at a glance, as short as it can be and still be read: "now",
 * "4m", "3h" today, the weekday within the week ("Tue"), then the date ("12 Dec", with the year
 * when it is another year's).
 *
 * The short forms are `Intl`'s own narrow units, so they are translated rather than sliced. Only the
 * past is meant: a time to come reads as the date.
 *
 * @param date   The time to show
 * @param now    Reference point (default: current time)
 * @param locale BCP 47 locale string (default: 'en')
 */
export function formatGlance(date: Date, now = new Date(), locale = 'en'): string {
  const ago = now.getTime() - date.getTime();
  const days = -calendarDays(now, date);
  if (ago >= 0 && ago < 60 * 1000) return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'second');
  const unit = (value: number, of: 'minute' | 'hour') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: of, unitDisplay: 'narrow' }).format(value).replace(/\s+/g, '');
  if (ago >= 0 && ago < 60 * 60 * 1000) return unit(Math.floor(ago / 60_000), 'minute');
  if (ago >= 0 && days === 0) return unit(Math.floor(ago / 3_600_000), 'hour');
  if (ago >= 0 && days < 7) return formatDate(date, { weekday: 'short' }, locale);
  return formatDate(
    date,
    { day: 'numeric', month: 'short', ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }) },
    locale,
  );
}

/**
 * How long it has been since a time, as something still going is timed: "24 min", "1 hr 5 min",
 * "0 min" in its first minute. In `Intl`'s own short units, so translated rather than spelt here.
 * A time to come reads as no time at all.
 *
 * @param date   When it began
 * @param now    Reference point (default: current time)
 * @param locale BCP 47 locale string (default: 'en')
 */
export function formatElapsed(date: Date, now = new Date(), locale = 'en'): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 60_000));
  const unit = (value: number, of: 'minute' | 'hour') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: of, unitDisplay: 'short' }).format(value);
  if (minutes < 60) return unit(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${unit(hours, 'hour')} ${unit(rest, 'minute')}` : unit(hours, 'hour');
}

/**
 * How long since a time, as a running clock reads it: "4:09", "24:10", "1:02:05". Minutes and
 * seconds, with hours in front once there is one. A time still to come reads as "0:00".
 *
 * @param date The time it started
 * @param now  Reference point (default: current time)
 */
export function formatClock(date: Date, now = new Date()): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/**
 * The day a time fell on, as a line under something says where it came from — "Standup · today":
 * "today", "yesterday", the weekday within the week ("Mon"), "last week", then the date ("12 Dec",
 * with the year when it is another year's). Lower case where the words are the language's own, since
 * it is the end of a line rather than a heading.
 *
 * @param date   The time whose day it is
 * @param now    Reference point (default: current time)
 * @param locale BCP 47 locale string (default: 'en')
 */
export function formatNearDay(date: Date, now = new Date(), locale = 'en'): string {
  const days = calendarDays(now, date);
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (days === 0 || days === -1) return relative.format(days, 'day');
  if (days < 0 && days > -7) return formatDate(date, { weekday: 'short' }, locale);
  if (days <= -7 && days > -14) return relative.format(-1, 'week');
  return formatDate(
    date,
    { day: 'numeric', month: 'short', ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }) },
    locale,
  );
}

/**
 * The day a time falls on, as a heading over that day's part of a conversation: "Today",
 * "Yesterday", the weekday within the week ("Tuesday"), then the date ("12 December", with the year
 * when it is another year's).
 *
 * @param date   The time whose day it is
 * @param now    Reference point (default: current time)
 * @param locale BCP 47 locale string (default: 'en')
 */
export function formatDayLabel(date: Date, now = new Date(), locale = 'en'): string {
  const days = calendarDays(now, date);
  if (days === 0 || days === -1) {
    const word = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(days, 'day');
    return word.charAt(0).toLocaleUpperCase(locale) + word.slice(1);
  }
  if (days < 0 && days > -7) return formatDate(date, { weekday: 'long' }, locale);
  return formatDate(
    date,
    { day: 'numeric', month: 'long', ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }) },
    locale,
  );
}
