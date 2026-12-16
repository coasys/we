/**
 * An event as a calendar file a person can open in their own calendar: a `data:` URL of one
 * iCalendar (RFC 5545) event, for a link's `href` with `download` set.
 *
 * ## Why a function and not a store action
 *
 * Nothing is written and nothing is asked of the host: the file is the event's own fields in another
 * notation, so it is a pure reading like the rest of this catalog, and a template draws it as an
 * ordinary link. A host that downloads files differently still only follows a link.
 *
 * ## What it holds
 *
 * The title, the start and end in UTC, where, and the words. `DTSTAMP` is the start rather than the
 * clock, so the same event always answers the same file; `UID` is the record's id when one is given,
 * so a calendar that imports it twice keeps one copy. A start that is not a date answers '' — there
 * is no event to add.
 */
export interface CalendarFileOptions {
  title?: unknown;
  start?: unknown;
  end?: unknown;
  location?: unknown;
  description?: unknown;
  uid?: unknown;
}

const stamp = (value: unknown): string => {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
};

/** Text as a property value: backslash, semicolon, comma and line breaks escaped (RFC 5545 §3.3.11). */
const text = (value: unknown): string =>
  (typeof value === 'string' ? value : '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');

export function calendarFile(options: CalendarFileOptions = {}): string {
  const start = stamp(options?.start);
  if (!start) return '';
  const end = stamp(options.end) || start;
  const uid = typeof options.uid === 'string' && options.uid ? options.uid : `${start}-${text(options.title)}`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//WE//Calendar file//EN',
    'BEGIN:VEVENT',
    `UID:${text(uid)}`,
    `DTSTAMP:${start}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${text(options.title)}`,
    ...(options.location ? [`LOCATION:${text(options.location)}`] : []),
    ...(options.description ? [`DESCRIPTION:${text(options.description)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(lines.join('\r\n'))}`;
}
