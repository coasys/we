import { describe, expect, it } from 'vitest';

import {
  formatClock,
  formatDayLabel,
  formatElapsed,
  formatGlance,
  formatNearDay,
  formatRelativeTime,
} from './format-date';

/** A fixed reference point, so these assert on formatting rather than on when they ran. */
const NOW = new Date('2026-08-24T12:00:00Z');
const ago = (ms: number) => formatRelativeTime(new Date(NOW.getTime() - ms), NOW);
const ahead = (ms: number) => formatRelativeTime(new Date(NOW.getTime() + ms), NOW);

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('formatRelativeTime', () => {
  it('reads anything under a minute as "now"', () => {
    /*
      The regression this exists for.

      It used to fall through to second granularity, so a moment ago rendered as "12 seconds ago" —
      and `we-timestamp`, its only consumer, refreshes once a minute, leaving that frozen at twelve
      for the next fifty-eight. It said something false for almost all of the time it was on screen.

      A formatter cannot claim finer precision than the thing displaying it can refresh at.
    */
    expect(ago(0)).toBe('now');
    expect(ago(12 * SECOND)).toBe('now');
    expect(ago(59 * SECOND)).toBe('now');
    expect(ahead(30 * SECOND)).toBe('now');
  });

  it('counts in minutes from a minute', () => {
    expect(ago(MINUTE)).toBe('1 minute ago');
    expect(ago(2 * MINUTE)).toBe('2 minutes ago');
    expect(ago(59 * MINUTE)).toBe('59 minutes ago');
  });

  it('steps up through the larger units', () => {
    expect(ago(HOUR)).toBe('1 hour ago');
    expect(ago(3 * HOUR)).toBe('3 hours ago');
    expect(ago(2 * DAY)).toBe('2 days ago');
  });

  it('reads forwards as well as back', () => {
    expect(ahead(5 * MINUTE)).toBe('in 5 minutes');
    expect(ahead(2 * HOUR)).toBe('in 2 hours');
  });

  it('uses the named forms `numeric: "auto"` provides', () => {
    // The reason that option is set: "yesterday" rather than "1 day ago", and "now" rather than
    // "in 0 seconds".
    expect(ago(DAY)).toBe('yesterday');
    expect(ahead(DAY)).toBe('tomorrow');
  });

  it('counts days as dates, not as hours rounded', () => {
    const morning = new Date(2026, 11, 17, 4);
    expect(formatRelativeTime(new Date(2027, 0, 7, 20), morning)).toBe('in 21 days');
    expect(formatRelativeTime(new Date(2026, 11, 15, 3), morning)).toBe('2 days ago');
    expect(formatRelativeTime(new Date(2026, 11, 18, 20), morning)).toBe('tomorrow');
  });
});

/*
  In the reader's own time zone, as the formatters count days: a Monday noon, built from local parts so
  the day boundaries hold wherever the tests run.
*/
const MONDAY_NOON = new Date(2026, 7, 24, 12, 0);
const before = (ms: number) => new Date(MONDAY_NOON.getTime() - ms);

describe('formatGlance', () => {
  it('reads a moment ago as "now", then minutes and hours the same day', () => {
    expect(formatGlance(before(20 * SECOND), MONDAY_NOON)).toBe('now');
    expect(formatGlance(before(2 * MINUTE), MONDAY_NOON)).toBe('2m');
    expect(formatGlance(before(3 * HOUR + 5 * MINUTE), MONDAY_NOON)).toBe('3h');
  });

  it('gives the weekday within the week, then the date, with the year only when it is another', () => {
    expect(formatGlance(new Date(2026, 7, 23, 22, 0), MONDAY_NOON)).toBe('Sun');
    expect(formatGlance(new Date(2026, 7, 18, 9, 0), MONDAY_NOON)).toBe('Tue');
    expect(formatGlance(new Date(2026, 7, 3, 9, 0), MONDAY_NOON)).toBe('Aug 3');
    expect(formatGlance(new Date(2026, 7, 3, 9, 0), MONDAY_NOON, 'en-GB')).toBe('3 Aug');
    expect(formatGlance(new Date(2025, 11, 12, 9, 0), MONDAY_NOON, 'en-GB')).toBe('12 Dec 2025');
  });
});

describe('formatDayLabel', () => {
  it('names today and yesterday, the weekday within the week, then the date', () => {
    expect(formatDayLabel(new Date(2026, 7, 24, 8, 0), MONDAY_NOON)).toBe('Today');
    expect(formatDayLabel(new Date(2026, 7, 23, 23, 30), MONDAY_NOON)).toBe('Yesterday');
    expect(formatDayLabel(new Date(2026, 7, 20, 9, 0), MONDAY_NOON)).toBe('Thursday');
    expect(formatDayLabel(new Date(2026, 6, 14, 9, 0), MONDAY_NOON, 'en-GB')).toBe('14 July');
    expect(formatDayLabel(new Date(2025, 6, 14, 9, 0), MONDAY_NOON, 'en-GB')).toBe('14 July 2025');
  });
});

describe('formatElapsed', () => {
  it('times something still going in minutes, then hours and minutes', () => {
    expect(formatElapsed(before(20 * SECOND), MONDAY_NOON)).toBe('0 min');
    expect(formatElapsed(before(24 * MINUTE + 30 * SECOND), MONDAY_NOON)).toBe('24 min');
    expect(formatElapsed(before(HOUR + 5 * MINUTE), MONDAY_NOON)).toBe('1 hr 5 min');
    expect(formatElapsed(before(2 * HOUR), MONDAY_NOON)).toBe('2 hr');
  });

  it('reads a time to come as no time', () => {
    expect(formatElapsed(new Date(MONDAY_NOON.getTime() + HOUR), MONDAY_NOON)).toBe('0 min');
  });
});

describe('formatClock', () => {
  const since = (ms: number) => formatClock(new Date(NOW.getTime() - ms), NOW);

  it('reads minutes and seconds, the seconds always two digits', () => {
    expect(since(0)).toBe('0:00');
    expect(since(4 * MINUTE + 9 * SECOND)).toBe('4:09');
    expect(since(24 * MINUTE + 10 * SECOND)).toBe('24:10');
  });

  it('puts the hours in front once there is one', () => {
    expect(since(HOUR + 2 * MINUTE + 5 * SECOND)).toBe('1:02:05');
  });

  it('reads a time still to come as nothing elapsed', () => {
    expect(formatClock(new Date(NOW.getTime() + MINUTE), NOW)).toBe('0:00');
  });
});

describe('formatNearDay', () => {
  it('says today and yesterday, the weekday within the week, last week, then the date', () => {
    expect(formatNearDay(new Date(2026, 7, 24, 8, 0), MONDAY_NOON)).toBe('today');
    expect(formatNearDay(new Date(2026, 7, 23, 23, 30), MONDAY_NOON)).toBe('yesterday');
    expect(formatNearDay(new Date(2026, 7, 20, 9, 0), MONDAY_NOON)).toBe('Thu');
    expect(formatNearDay(new Date(2026, 7, 15, 9, 0), MONDAY_NOON)).toBe('last week');
    expect(formatNearDay(new Date(2026, 6, 14, 9, 0), MONDAY_NOON, 'en-GB')).toBe('14 Jul');
  });
});
