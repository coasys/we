/**
 * A community's own calendars, as the catalog functions answer them and as a template draws them.
 *
 * The calendar maths is `@we/calendar`'s and tested there. What is tested here is what this host adds
 * — a shipped calendar named by id, ISO forms, where a stretch sits in a range — and that a template
 * reaches all of it through an expression: a space's calendar read off the space record, bounded by a
 * clock's range in view.
 */
import { hostSourceBag } from '@shared/sources';
import {
  calendarBoundaries,
  calendarExamples,
  calendarGloss,
  calendarLabel,
  calendarPlace,
  calendarProblems,
  calendarSpan,
} from '@shared/sources/calendarSystem';
import { componentRegistry } from '@solid/registries/componentRegistry';
import { cleanup, render } from '@solidjs/testing-library';
import { MEMENTER } from '@we/calendar';
import type { SchemaNode } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

describe('the calendar functions', () => {
  it('place a moment in a shipped calendar named by id, or a document', () => {
    const place = calendarPlace({ calendar: 'mementer', at: '2021-12-05T12:00:00+01:00' })!;
    expect(place.label).toBe('Game 2, Festival Spin, Play 3');
    expect(place.units.spin).toMatchObject({ index: 13, name: 'Festival Spin', startIso: '2021-12-02T23:00:00.000Z' });
    expect(place.groups.wheel).toBeUndefined();
    expect(calendarPlace({ calendar: MEMENTER, at: Date.parse('2021-12-31T12:00:00Z') })!.rest).toMatchObject({
      name: 'day out of time 1',
    });
  });

  it('answer the empty value of their kind for what does not read', () => {
    expect(calendarPlace({ calendar: 'no-such', at: 0 })).toBeNull();
    expect(calendarPlace({ calendar: 'mementer', at: 'not a date' })).toBeNull();
    expect(calendarBoundaries({ calendar: 'mementer', unit: 'spin', from: 'x', to: 'y' })).toEqual([]);
    expect(calendarSpan({ calendar: 'mementer', position: 'game 1' })).toBeNull();
    expect(calendarLabel({ calendar: {}, at: 0 })).toBe('');
    expect(calendarGloss({ calendar: 'mementer', unit: 3 })).toBe('');
    expect(calendarProblems({})).toEqual(['A calendar is an object.']);
  });

  it('place each stretch within the range asked for', () => {
    const spins = calendarBoundaries({
      calendar: 'mementer',
      unit: 'spin',
      from: '2026-09-23T00:00:00.000Z',
      to: '2026-11-04T23:00:00.000Z',
    });
    expect(spins.map((s) => s.name)).toEqual(['Spin 10', 'Spin 11']);
    expect(spins[0]).toMatchObject({ startFraction: 0, rest: false, endIso: '2026-10-07T23:00:00.000Z' });
    expect(spins[1].startFraction).toBeCloseTo(spins[0].endFraction);
    expect(spins[1].endFraction).toBeCloseTo(1);
  });

  it('span a position, label a moment by chosen units, gloss a name, and list the shipped calendars', () => {
    expect(calendarSpan({ calendar: 'mementer', position: { game: 7, spin: 10 } })).toMatchObject({
      startIso: '2026-09-09T23:00:00.000Z',
      endIso: '2026-10-07T23:00:00.000Z',
    });
    expect(calendarLabel({ calendar: 'mementer', at: '2021-01-01T12:00:00+01:00', units: ['spin', 'play'] })).toBe(
      'Spin 1, Play 1',
    );
    expect(calendarGloss({ calendar: 'mementer', unit: 'play', index: 11 })).toBe(
      'Play 11 is the eleventh day of this Spin.',
    );
    expect(calendarExamples().map((c) => c.id)).toEqual(['mementer', 'thirteen-moon', 'sprints', 'academic-terms']);
    expect(calendarExamples().every((c) => calendarProblems({ calendar: c.calendar }).length === 0)).toBe(true);
  });
});

describe('a template drawing a space’s calendar', () => {
  it('reads the calendar off the space and bounds it by a clock’s range in view', () => {
    const calendar = { ...MEMENTER, id: 'tale' };
    const node: SchemaNode = {
      type: 'Column',
      children: [
        {
          type: 'we-text',
          props: { id: 'now' },
          children: [
            {
              $: 'calendarLabel({ calendar: spaceSettings.currentSpace.calendars.tale, at: viewState.clocks.tale.at })',
            },
          ],
        },
        {
          type: '$each',
          props: {
            items: {
              $: "calendarBoundaries({ calendar: spaceSettings.currentSpace.calendars.tale, unit: 'spin', from: viewState.clocks.tale.viewFrom, to: viewState.clocks.tale.viewTo })",
            },
            as: 'band',
          },
          children: [{ type: 'we-text', children: [{ $: 'band.name' }] }],
        },
      ],
    };
    const stores = {
      $sources: hostSourceBag(),
      spaceSettings: { currentSpace: { id: 'space', calendars: { tale: calendar } } },
      viewState: {
        clocks: {
          tale: {
            at: Date.parse('2026-12-31T12:00:00Z'),
            viewFrom: Date.parse('2026-11-01T00:00:00Z'),
            viewTo: Date.parse('2027-01-10T00:00:00Z'),
          },
        },
      },
    };
    const { container } = render(() => (
      <RenderSchema node={node} stores={stores as never} registry={componentRegistry as never} />
    ));
    expect(container.querySelector('#now')?.textContent).toBe('Game 7, day out of time 1');
    const bands = [...container.querySelectorAll('we-text')].filter((el) => el.id !== 'now');
    expect(bands.map((el) => el.textContent)).toEqual([
      'Spin 11',
      'Spin 12',
      'Festival Spin',
      'day out of time 1',
      'Spin 1',
    ]);
  });
});
