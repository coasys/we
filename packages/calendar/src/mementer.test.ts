/**
 * Mementer time, as a calendar document, against the vectors of the code it was first written in: a
 * calendar that cannot say these exactly is not expressive enough.
 */
import { describe, expect, it } from 'vitest';

import { calendarProblems, label, MEMENTER, type Place, placeOf, unitSpan } from './index';

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

/** A place as the original code reported one. */
function position(at: string, calendar = MEMENTER) {
  const p: Place = placeOf(calendar, at);
  if (p.before) return { kind: 'before-genesis' };
  if (p.rest) return { kind: 'out-of-time', game: p.units.game.index, day: p.rest.index };
  const index = (id: string) => p.units[id]!.index;
  return {
    kind: 'in-game',
    game: index('game'),
    wheel: p.groups.wheel?.index ?? null,
    spin: index('spin'),
    play: index('play'),
    movement: index('movement'),
    move: index('move'),
    point: index('point'),
    moment: index('moment'),
  };
}

describe('genesis', () => {
  it('starts Game 1 at the first instant of 1 January 2020, UTC+1', () => {
    expect(position('2020-01-01T00:00:00+01:00')).toMatchObject({
      game: 1,
      wheel: 1,
      spin: 1,
      play: 1,
      movement: 1,
      move: 1,
      point: 1,
      moment: 1,
    });
  });
  it('is before genesis one second earlier', () => {
    expect(position('2019-12-31T23:59:59+01:00')).toEqual({ kind: 'before-genesis' });
  });
  it('refuses 29 February as a genesis date', () => {
    const leap = { ...MEMENTER, epoch: '2020-02-29' };
    expect(calendarProblems(leap)).toContain(
      'A calendar counted in years cannot start on 29 February: most years have none.',
    );
    expect(placeOf(leap, '2021-01-01T00:00:00Z').before).toBe(true);
  });
});

describe('units within a Play', () => {
  it('counts 90-second moments, 30-minute points, 90-minute moves', () => {
    expect(position('2021-03-10T01:31:30+01:00')).toMatchObject({ move: 2, point: 1, moment: 2, movement: 1 });
  });
  it('ends the Play on move 16, point 3, moment 20', () => {
    expect(position('2021-03-10T23:59:59+01:00')).toMatchObject({ move: 16, point: 3, moment: 20, movement: 4 });
  });
});

describe('Spins, Wheels and the Festival Spin', () => {
  it('maps Spins 1–12 to Wheels 1–4', () => {
    expect(position('2021-03-26T12:00:00+01:00')).toMatchObject({ spin: 4, wheel: 2 });
    expect(position('2021-11-05T12:00:00+01:00')).toMatchObject({ spin: 12, wheel: 4 });
  });
  it('puts the Festival Spin in December with no Wheel', () => {
    expect(position('2021-12-03T12:00:00+01:00')).toMatchObject({ spin: 13, wheel: null, play: 1 });
    expect(position('2021-12-30T23:59:59+01:00')).toMatchObject({ spin: 13, play: 28, moment: 20 });
  });
});

describe('days out of time', () => {
  it("makes New Year's Eve the day out of time in a common year", () => {
    expect(position('2021-12-31T12:00:00+01:00')).toEqual({ kind: 'out-of-time', game: 2, day: 1 });
  });
  it('gives a leap year two days out of time: 30 and 31 December', () => {
    expect(position('2020-12-30T12:00:00+01:00')).toEqual({ kind: 'out-of-time', game: 1, day: 1 });
    expect(position('2020-12-31T12:00:00+01:00')).toEqual({ kind: 'out-of-time', game: 1, day: 2 });
  });
  it('starts the next Game on 1 January without drift', () => {
    expect(position('2025-01-01T00:00:00+01:00')).toMatchObject({ game: 6, spin: 1, play: 1 });
    expect(position('2030-12-30T23:00:00+01:00')).toMatchObject({ game: 11, spin: 13, play: 28 });
  });
  it('gives the start of each Game', () => {
    expect(iso(unitSpan(MEMENTER, { game: 11 })!.start)).toBe('2029-12-31T23:00:00.000Z');
  });
});

describe('daylight saving is ignored', () => {
  it('reads Berlin summer time as standard time', () => {
    expect(position('2026-03-29T03:30:00+02:00')).toMatchObject({ move: 2 });
    expect(position('2026-07-15T00:30:00+02:00')).toMatchObject({ move: 16 });
  });
  it('keeps consecutive Plays exactly one day apart across the switch', () => {
    const a = placeOf(MEMENTER, '2026-03-28T12:00:00+01:00').units.play;
    const b = placeOf(MEMENTER, '2026-03-29T12:00:00+01:00').units.play;
    expect(b.index - a.index).toBe(1);
    expect(b.start - a.start).toBe(DAY);
  });
});

describe('words', () => {
  it('labels positions in plain words', () => {
    expect(label(MEMENTER, '2021-12-05T12:00:00+01:00')).toBe('Game 2, Festival Spin, Play 3');
    expect(label(MEMENTER, '2021-01-01T12:00:00+01:00')).toBe('Game 2, Wheel 1, Spin 1, Play 1');
    expect(label(MEMENTER, '2021-12-31T12:00:00+01:00')).toBe('Game 2, day out of time 1');
    expect(label(MEMENTER, '2019-12-31T12:00:00+01:00')).toBe('Before genesis');
  });
});

describe('spans', () => {
  it('starts Spin 10 of Game 7 on 10 September 2026 (day 252)', () => {
    const spin = unitSpan(MEMENTER, { game: 7, spin: 10 })!;
    expect(iso(spin.start)).toBe('2026-09-09T23:00:00.000Z');
    expect(iso(spin.end)).toBe('2026-10-07T23:00:00.000Z');
  });
  it('ends the current Spin and Wheel', () => {
    const p = placeOf(MEMENTER, '2026-09-23T12:00:00+02:00'); // Spin 10, Wheel 4
    expect(iso(p.units.spin.end)).toBe('2026-10-07T23:00:00.000Z');
    expect(iso(p.groups.wheel.end)).toBe('2026-12-02T23:00:00.000Z');
  });
  it('ends the Festival Spin and the days out of time', () => {
    const festival = placeOf(MEMENTER, '2026-12-20T12:00:00+01:00');
    expect(festival.groups.wheel).toBeUndefined();
    expect(iso(festival.units.spin.end)).toBe('2026-12-30T23:00:00.000Z');
    expect(iso(placeOf(MEMENTER, '2026-12-31T12:00:00+01:00').rest!.end)).toBe('2026-12-31T23:00:00.000Z');
  });
  it('counts days of the Game, out of time included', () => {
    const dayOfGame = (at: string) => {
      const p = placeOf(MEMENTER, at);
      return Math.floor((Date.parse(at) - p.units.game.start) / DAY);
    };
    expect(dayOfGame('2021-01-01T12:00:00+01:00')).toBe(0);
    expect(dayOfGame('2020-12-31T12:00:00+01:00')).toBe(365);
  });
  it('gathers eighteen Games to a Monument', () => {
    expect(placeOf(MEMENTER, '2037-06-01T12:00:00Z').groups.monument).toMatchObject({ index: 1, name: 'Monument 1' });
    expect(placeOf(MEMENTER, '2038-06-01T12:00:00Z').groups.monument).toMatchObject({ index: 2 });
    expect(iso(placeOf(MEMENTER, '2038-06-01T12:00:00Z').groups.monument.start)).toBe('2037-12-31T23:00:00.000Z');
  });
});
