import { describe, expect, it } from 'vitest';

import { sampleDate, withSampleDates } from './sampleDates';

// A Thursday, in the viewer's own time.
const now = new Date(2026, 11, 17, 9, 30);

describe('sampleDate', () => {
  it('counts days from today, across a month', () => {
    expect(sampleDate('@today', now)).toBe('2026-12-17');
    expect(sampleDate('@today-1', now)).toBe('2026-12-16');
    expect(sampleDate('@today+15', now)).toBe('2027-01-01');
  });

  it('counts from the Monday of this week, on a Sunday too', () => {
    expect(sampleDate('@monday', now)).toBe('2026-12-14');
    expect(sampleDate('@monday+5', now)).toBe('2026-12-19');
    expect(sampleDate('@monday', new Date(2026, 11, 20, 12))).toBe('2026-12-14');
  });

  it('writes a moment as an ISO date-time', () => {
    expect(sampleDate('@today+2T18:30', now)).toBe(new Date(2026, 11, 19, 18, 30).toISOString());
  });

  it('leaves every other text alone', () => {
    for (const text of ['today', '@todayish', 'see @today', '@iris', '2026-12-17']) {
      expect(sampleDate(text, now), text).toBeUndefined();
    }
  });
});

it('works out the dates inside rows, and hands back what has none', () => {
  const rows = [{ title: 'Bins', due: '@today' }, { title: 'No date' }];
  const read = withSampleDates(rows, now);
  expect(read).toEqual([{ title: 'Bins', due: '2026-12-17' }, { title: 'No date' }]);
  expect(read[1]).toBe(rows[1]);
  const plain = { a: [1, 'two'] };
  expect(withSampleDates(plain, now)).toBe(plain);
});
