/**
 * An event as an iCalendar file. A comma or semicolon in a text value separates values, so one left
 * bare can cut a title short in the calendar that imports it.
 */
import { calendarFile } from '@shared/sources/calendarFile';
import { describe, expect, it } from 'vitest';

const linesOf = (url: string) => decodeURIComponent(url.slice(url.indexOf(',') + 1)).split('\r\n');

describe('calendarFile', () => {
  it('escapes the characters RFC 5545 gives a meaning in text', () => {
    const lines = linesOf(
      calendarFile({
        title: 'Seed swap; bring jars, and lids',
        start: '2026-12-13T10:30:00Z',
        location: 'Hall; left \\ right',
        description: 'One;\ntwo',
      }),
    );
    expect(lines).toContain('SUMMARY:Seed swap\\; bring jars\\, and lids');
    expect(lines).toContain('LOCATION:Hall\\; left \\\\ right');
    expect(lines).toContain('DESCRIPTION:One\\;\\ntwo');
  });

  it('leaves no line break of any kind in a value, a lone carriage return included', () => {
    const url = calendarFile({ title: 'One\rtwo\r\nthree\nfour', start: '2026-12-13T10:30:00Z' });
    expect(linesOf(url)).toContain('SUMMARY:One\\ntwo\\nthree\\nfour');
  });
});
