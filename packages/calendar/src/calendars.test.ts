/** The other shipped calendars as check cases, plus boundaries, words and reading. */
import { describe, expect, it } from 'vitest';

import {
  ACADEMIC_TERMS,
  boundaries,
  calendarProblems,
  EXAMPLE_CALENDARS,
  gloss,
  label,
  MAX_STRETCHES,
  MEMENTER,
  ordinal,
  placeOf,
  readCalendar,
  SPRINTS,
  THIRTEEN_MOON,
  unitSpan,
} from './index';

const t = (value: string) => Date.parse(value);
const iso = (ms: number) => new Date(ms).toISOString();

describe('every shipped calendar reads', () => {
  it.each(Object.values(EXAMPLE_CALENDARS))('$id', (calendar) => {
    expect(calendarProblems(calendar)).toEqual([]);
    expect(readCalendar(calendar)).toBe(calendar);
  });
});

describe('a thirteen-moon year', () => {
  it('runs thirteen moons of 28 days from 26 July, days numbered through the moon', () => {
    expect(label(THIRTEEN_MOON, t('2025-07-26T00:00:00Z'))).toBe('Year 1, Moon 1, Day 1');
    expect(label(THIRTEEN_MOON, t('2025-08-23T00:00:00Z'))).toBe('Year 1, Moon 2, Day 1');
    const p = placeOf(THIRTEEN_MOON, t('2025-08-10T12:00:00Z'));
    expect(p.units.week.index).toBe(3);
    expect(p.units.day.index).toBe(16);
  });
  it('gives 25 July to the day out of time, and a leap year two of them', () => {
    expect(label(THIRTEEN_MOON, t('2026-07-25T12:00:00Z'))).toBe('Year 1, Day out of time 1');
    expect(placeOf(THIRTEEN_MOON, t('2026-07-26T00:00:00Z')).units.year.index).toBe(2);
    // The year from 26 July 2027 holds 29 February 2028.
    expect(placeOf(THIRTEEN_MOON, t('2028-07-24T12:00:00Z')).rest).toMatchObject({ index: 1 });
    expect(placeOf(THIRTEEN_MOON, t('2028-07-25T12:00:00Z')).rest).toMatchObject({ index: 2 });
  });
});

describe('two-week sprints', () => {
  it('counts sprints on from the first, weeks within and days through the sprint', () => {
    expect(label(SPRINTS, t('2026-01-05T09:00:00Z'))).toBe('Sprint 1, Week 1');
    expect(label(SPRINTS, t('2026-01-14T09:00:00Z'))).toBe('Sprint 1, Week 2');
    const p = placeOf(SPRINTS, t('2026-12-14T09:00:00Z'));
    expect(p.units.sprint.index).toBe(25);
    expect(p.units.day.index).toBe(8);
  });
  it('lists the sprints over a quarter', () => {
    const sprints = boundaries(SPRINTS, 'sprint', t('2026-01-01T00:00:00Z'), t('2026-04-01T00:00:00Z'));
    expect(sprints.map((s) => s.name)).toEqual([
      'Sprint 1',
      'Sprint 2',
      'Sprint 3',
      'Sprint 4',
      'Sprint 5',
      'Sprint 6',
      'Sprint 7',
    ]);
    expect(iso(sprints[1].start)).toBe('2026-01-19T00:00:00.000Z');
    expect(sprints.every((s, i) => i === 0 || s.start === sprints[i - 1].end)).toBe(true);
  });
});

describe('academic terms, as dated spans', () => {
  it('puts a day in its term, a break in its break', () => {
    expect(placeOf(ACADEMIC_TERMS, t('2026-10-01T12:00:00Z')).spans).toMatchObject([
      { id: 'autumn', name: 'Autumn term', kind: 'term' },
    ]);
    expect(placeOf(ACADEMIC_TERMS, t('2026-12-25T12:00:00Z')).spans).toMatchObject([
      { id: 'winter-break', kind: 'break' },
    ]);
    expect(placeOf(ACADEMIC_TERMS, t('2027-08-01T12:00:00Z')).spans).toEqual([]);
  });
  it('includes the last day of a span', () => {
    const [autumn] = placeOf(ACADEMIC_TERMS, t('2026-12-18T23:59:59Z')).spans;
    expect(autumn.id).toBe('autumn');
    expect(iso(autumn.end)).toBe('2026-12-19T00:00:00.000Z');
  });
  it('counts the weeks of the year regardless', () => {
    expect(placeOf(ACADEMIC_TERMS, t('2026-09-21T12:00:00Z')).units.week.index).toBe(3);
  });
});

describe('boundaries', () => {
  it('lists the days out of time as rests between Spins', () => {
    const spins = boundaries(MEMENTER, 'spin', t('2026-11-01T00:00:00Z'), t('2027-01-10T00:00:00Z'));
    expect(spins.map((s) => [s.name, s.rest])).toEqual([
      ['Spin 11', false],
      ['Spin 12', false],
      ['Festival Spin', false],
      ['day out of time 1', true],
      ['Spin 1', false],
    ]);
    expect(spins[3].end).toBe(spins[4].start);
  });
  it('lists each day out of time as a Play-length rest', () => {
    const plays = boundaries(MEMENTER, 'play', t('2020-12-29T12:00:00Z'), t('2021-01-01T12:00:00Z'));
    expect(plays.map((s) => [s.name, s.rest])).toEqual([
      ['Play 28', false],
      ['Play 1', true],
      ['Play 2', true],
      ['Play 1', false],
    ]);
  });
  it('skips the stretches outside a group', () => {
    const wheels = boundaries(MEMENTER, 'wheel', t('2026-06-01T00:00:00Z'), t('2027-04-01T00:00:00Z'));
    expect(wheels.map((w) => w.name)).toEqual(['Wheel 2', 'Wheel 3', 'Wheel 4', 'Wheel 1', 'Wheel 2']);
  });
  it('starts no earlier than the epoch, and stops at the cap', () => {
    expect(
      boundaries(MEMENTER, 'game', t('2010-01-01T00:00:00Z'), t('2021-06-01T00:00:00Z')).map((g) => g.index),
    ).toEqual([1, 2]);
    expect(boundaries(MEMENTER, 'moment', t('2026-01-01T00:00:00Z'), t('2027-01-01T00:00:00Z'))).toHaveLength(
      MAX_STRETCHES,
    );
  });
  it('gives nothing for a unit the calendar lacks or a backwards range', () => {
    expect(boundaries(MEMENTER, 'fortnight', 0, t('2030-01-01T00:00:00Z'))).toEqual([]);
    expect(boundaries(MEMENTER, 'spin', t('2030-01-01T00:00:00Z'), t('2029-01-01T00:00:00Z'))).toEqual([]);
  });
});

describe('unitSpan', () => {
  it('spans a rest, and refuses positions the calendar does not have', () => {
    const rest = unitSpan(MEMENTER, { game: 1, 'out-of-time': 2 })!;
    expect(iso(rest.start)).toBe('2020-12-30T23:00:00.000Z');
    expect(unitSpan(MEMENTER, { game: 2, 'out-of-time': 2 })).toBeNull(); // 2021 has one
    expect(unitSpan(MEMENTER, { game: 2, spin: 14 })).toBeNull();
    expect(unitSpan(MEMENTER, { game: 0 })).toBeNull();
  });
  it('numbers a Move through the Play', () => {
    const move = unitSpan(MEMENTER, { game: 2, spin: 1, play: 1, movement: 4, move: 16 })!;
    expect(iso(move.start)).toBe('2021-01-01T21:30:00.000Z');
    expect(unitSpan(MEMENTER, { game: 2, spin: 1, play: 1, movement: 1, move: 16 })).toBeNull();
  });
});

describe('words', () => {
  it('glosses a position in ordinary words', () => {
    expect(gloss(MEMENTER, 'play', 11)).toBe('Play 11 is the eleventh day of this Spin.');
    expect(gloss(MEMENTER, 'game', 7)).toBe('Game 7 is the seventh year of the tale.');
    expect(gloss(MEMENTER, 'spin', 13)).toBe('Festival Spin is the thirteenth month of this Game.');
    expect(gloss(MEMENTER, 'move', 16)).toBe('Move 16 is the sixteenth stretch of this Play.');
    expect(gloss(MEMENTER, 'moment')).toBe('A moment is ninety seconds.');
    expect(gloss(MEMENTER, 'wheel')).toBe('A wheel is three Spins.');
    expect(gloss(MEMENTER, 'nothing', 1)).toBe('');
  });
  it('writes ordinals in words', () => {
    expect([1, 2, 3, 12, 20, 21, 28, 99, 101, 112, 364].map(ordinal)).toEqual([
      'first',
      'second',
      'third',
      'twelfth',
      'twentieth',
      'twenty-first',
      'twenty-eighth',
      'ninety-ninth',
      '101st',
      '112th',
      '364th',
    ]);
  });
});

describe('reading', () => {
  it('reads nothing as a calendar, and places nothing in one', () => {
    expect(calendarProblems(null)).toEqual(['A calendar is an object.']);
    expect(placeOf({ id: 'x' }, 0).before).toBe(true);
    expect(label('nope', 0)).toBe('');
  });
  it('says what is wrong in sentences', () => {
    const problems = calendarProblems({
      format: 1,
      id: 'bad',
      name: 'Bad',
      epoch: '2026-02-30',
      units: [
        { id: 'year', one: 'Year', many: 'Years', length: { years: 1 }, count: 12 },
        { id: 'month', one: 'Month', many: 'Months', length: { years: 1 }, count: 30 },
        { id: 'day', one: 'Day', many: 'Days' },
      ],
      label: ['week'],
    });
    expect(problems).toEqual(
      expect.arrayContaining([
        '`epoch` is a real day, written YYYY-MM-DD.',
        'Unit 1 (year) holds 12 of the next unit, which leaves a remainder: name it in `rest`.',
        'Unit 2 (month): only the first unit is counted in years.',
        'Unit 3 (day) is the smallest unit, so it has a fixed length in days or ms.',
        '`label` names "week", which the calendar does not have.',
      ]),
    );
  });
  it('refuses a length it does not know, rather than misreading it', () => {
    const lunar = {
      ...THIRTEEN_MOON,
      units: [{ ...THIRTEEN_MOON.units[0], length: { lunations: 1 } }, ...THIRTEEN_MOON.units.slice(1)],
    };
    expect(calendarProblems(lunar)).toContain('Unit 1 (year): this host does not read a length in `lunations`.');
    expect(placeOf(lunar, Date.parse('2026-01-01T00:00:00Z')).before).toBe(true);
  });
  it('refuses a newer format by name', () => {
    expect(calendarProblems({ ...SPRINTS, format: 2 })[0]).toMatch(/newer format \(2\)/);
  });
  it('refuses children longer than their unit', () => {
    const tight = { ...SPRINTS, units: [{ ...SPRINTS.units[0], length: { days: 10 } }, ...SPRINTS.units.slice(1)] };
    expect(calendarProblems(tight)).toContain('Unit 1 (sprint) is shorter than the 2 it holds.');
  });
});
