/**
 * Calendars that ship with the platform, as worked examples and as ones a space can use by id. Each
 * is an ordinary document: a space's own calendars are written the same way.
 */
import type { Calendar } from './types';

/**
 * Mementer time, the Regenaissance's: a year (Game) from each anniversary of genesis, thirteen
 * months (Spins) of 28 days, then a day or two out of time. Twelve Spins go three to a Wheel; the
 * thirteenth is the Festival Spin. A day (Play) is four Movements of six hours, sixteen Moves of an
 * hour and a half, each three Points of thirty minutes, each twenty moments of ninety seconds.
 * Eighteen Games make a Monument. Kept in UTC+1 all year.
 */
export const MEMENTER: Calendar = {
  format: 1,
  id: 'mementer',
  name: 'Mementer time',
  description: 'A solar year of thirteen lunar Spins of 28 days, then the days out of time.',
  epoch: '2020-01-01',
  zone: 60,
  whole: 'the tale',
  before: 'Before genesis',
  units: [
    {
      id: 'game',
      one: 'Game',
      many: 'Games',
      plain: 'a year of the tale',
      noun: 'year',
      length: { years: 1 },
      count: 13,
      rest: { id: 'out-of-time', one: 'day out of time', many: 'Days out of time', in: 'play' },
    },
    {
      id: 'spin',
      one: 'Spin',
      many: 'Spins',
      plain: 'a month of 28 days',
      noun: 'month',
      count: 28,
      names: { '13': 'Festival Spin' },
    },
    { id: 'play', one: 'Play', many: 'Plays', plain: 'a day', noun: 'day', count: 4 },
    { id: 'movement', one: 'Movement', many: 'Movements', plain: 'six hours', noun: 'quarter', count: 4 },
    {
      id: 'move',
      one: 'Move',
      many: 'Moves',
      plain: 'an hour and a half',
      noun: 'stretch',
      count: 3,
      numberedWithin: 'play',
    },
    { id: 'point', one: 'Point', many: 'Points', plain: 'half an hour', count: 20 },
    { id: 'moment', one: 'moment', many: 'moments', plain: 'ninety seconds', length: { ms: 90_000 } },
  ],
  groups: [
    { id: 'wheel', one: 'Wheel', many: 'Wheels', plain: 'three Spins', of: 'spin', size: 3, count: 4 },
    { id: 'monument', one: 'Monument', many: 'Monuments', plain: 'eighteen Games', of: 'game', size: 18 },
  ],
  label: ['game', 'wheel', 'spin', 'play'],
};

/**
 * A thirteen-moon year: thirteen moons of four seven-day weeks from 26 July, then a day out of time
 * (two after a leap day). Days are numbered through the moon, 1 to 28.
 */
export const THIRTEEN_MOON: Calendar = {
  format: 1,
  id: 'thirteen-moon',
  name: 'Thirteen moons',
  description: 'Thirteen moons of 28 days from 26 July, then the day out of time.',
  epoch: '2025-07-26',
  units: [
    {
      id: 'year',
      one: 'Year',
      many: 'Years',
      length: { years: 1 },
      count: 13,
      rest: { id: 'day-out-of-time', one: 'Day out of time', many: 'Days out of time', in: 'day' },
    },
    { id: 'moon', one: 'Moon', many: 'Moons', plain: 'twenty-eight days', count: 4 },
    { id: 'week', one: 'Week', many: 'Weeks', count: 7 },
    { id: 'day', one: 'Day', many: 'Days', length: { days: 1 }, numberedWithin: 'moon' },
  ],
  label: ['year', 'moon', 'day'],
};

/** Two-week sprints from a Monday, counted on: Sprint 1, Sprint 2, … each of two weeks. */
export const SPRINTS: Calendar = {
  format: 1,
  id: 'sprints',
  name: 'Two-week sprints',
  description: 'Sprints of two weeks, counted from the first.',
  epoch: '2026-01-05',
  units: [
    { id: 'sprint', one: 'Sprint', many: 'Sprints', plain: 'two weeks', count: 2 },
    { id: 'week', one: 'Week', many: 'Weeks', count: 7 },
    { id: 'day', one: 'Day', many: 'Days', length: { days: 1 }, numberedWithin: 'sprint' },
  ],
  label: ['sprint', 'week'],
};

/**
 * An academic year by its terms: the weeks run on regardless, and the terms are dated spans, since
 * no rule gives their dates — a school sets them.
 */
export const ACADEMIC_TERMS: Calendar = {
  format: 1,
  id: 'academic-terms',
  name: 'Academic year 2026–27',
  description: 'Three terms, dated, over weeks counted from the start of the year.',
  epoch: '2026-09-07',
  units: [
    { id: 'week', one: 'Week', many: 'Weeks', count: 7 },
    { id: 'day', one: 'Day', many: 'Days', length: { days: 1 } },
  ],
  spans: [
    { id: 'autumn', name: 'Autumn term', from: '2026-09-07', to: '2026-12-18', kind: 'term' },
    { id: 'winter-break', name: 'Winter break', from: '2026-12-19', to: '2027-01-04', kind: 'break' },
    { id: 'spring', name: 'Spring term', from: '2027-01-05', to: '2027-03-26', kind: 'term' },
    { id: 'spring-break', name: 'Spring break', from: '2027-03-27', to: '2027-04-11', kind: 'break' },
    { id: 'summer', name: 'Summer term', from: '2027-04-12', to: '2027-07-16', kind: 'term' },
  ],
  label: ['week', 'day'],
};

/** The shipped calendars by id. */
export const EXAMPLE_CALENDARS: Readonly<Record<string, Calendar>> = Object.freeze({
  [MEMENTER.id]: MEMENTER,
  [THIRTEEN_MOON.id]: THIRTEEN_MOON,
  [SPRINTS.id]: SPRINTS,
  [ACADEMIC_TERMS.id]: ACADEMIC_TERMS,
});
