import { MEMENTER } from '@we/calendar';
import { describe as group, expect, it } from 'vitest';

import { describe, emphasisRuns, layout, SEQUENCE_LIMIT, sequenceRows, validateSpec } from './index';
import { bentRule } from './layout';
import { arcPath, linePath } from './paths';
import {
  bandScale,
  calendarTicks,
  formatNumber,
  formatTime,
  gregorianTicks,
  linearScale,
  niceDomain,
  niceTicks,
  tickStep,
} from './scales';
import { applyTransforms, readField } from './transform';
import type { SceneMark, VisSpec } from './types';

const data = (s: ReturnType<typeof layout>, layer?: string) =>
  s.marks.filter((m) => m.role === 'data' && (!layer || m.layer === layer));

group('scales', () => {
  it('steps ticks by 1, 2 or 5 × 10ⁿ', () => {
    expect(tickStep(0, 10, 5)).toBe(2);
    expect(tickStep(0, 1, 5)).toBe(0.2);
    expect(tickStep(0, 1000, 4)).toBe(200);
    expect(niceTicks(0, 10, 5)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(niceTicks(0.1, 0.95, 4)).toEqual([0.2, 0.4, 0.6, 0.8]);
    expect(niceDomain(3, 97, 5)).toEqual([0, 100]);
  });

  it('maps and inverts linearly', () => {
    const s = linearScale([0, 10], [100, 200]);
    expect(s(5)).toBe(150);
    expect(s.invert(175)).toBe(7.5);
    expect(linearScale([0, 10], [0, 1], true)(20)).toBe(1);
  });

  it('lays bands with padding, and inverts a pixel to a band', () => {
    const b = bandScale(['a', 'b', 'c', 'd'], [0, 100], 0);
    expect(b('a')).toBe(0);
    expect(b('c')).toBe(50);
    expect(b.bandwidth).toBe(25);
    expect(b.invert(60)).toBe('c');
    expect(b('zz')).toBeNaN();
    const p = bandScale(['a', 'b'], [0, 100], 0, 'point');
    expect(p('a')).toBe(25);
    expect(p('b')).toBe(75);
  });

  it('picks gregorian ticks on round instants', () => {
    const from = Date.UTC(2026, 0, 1);
    const to = Date.UTC(2026, 11, 31);
    const ticks = gregorianTicks(from, to, 6);
    expect(ticks.map((t) => t.label)).toEqual(['Jan', 'Apr', 'Jul', 'Oct']);
    expect(ticks.every((t) => new Date(t.at).getUTCDate() === 1)).toBe(true);
    const days = gregorianTicks(Date.UTC(2026, 4, 1), Date.UTC(2026, 4, 6), 5);
    expect(days.map((t) => t.label)).toEqual(['1 May', '2 May', '3 May', '4 May', '5 May', '6 May']);
  });

  it('chooses the calendar step nearest the count asked for, and names it by span or pattern', () => {
    // Twelve ticks over a year are the months, though a month is a little longer than a twelfth.
    const year = gregorianTicks(Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31), 12);
    expect(year.map((t) => t.label)).toEqual([
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ]);
    // Across a new year, the turn carries the year; the first tick does not need it.
    const winter = gregorianTicks(Date.UTC(2026, 10, 1), Date.UTC(2027, 4, 31), 7);
    expect(winter.map((t) => t.label)).toEqual(['Nov', 'Dec', "Jan '27", 'Feb', 'Mar', 'Apr', 'May']);
    // A quarter in about six ticks is fortnights, on Mondays, as the pattern names them.
    const quarter = gregorianTicks(Date.UTC(2026, 8, 21), Date.UTC(2026, 11, 13), 6, '%b %e');
    expect(quarter[0].label).toBe('Sep 21');
    expect(quarter.every((t) => new Date(t.at).getUTCDay() === 1)).toBe(true);
    expect(quarter[1].at - quarter[0].at).toBe(14 * 864e5);
    expect(formatTime(Date.UTC(2026, 8, 8, 9, 5), "%a %e %B %Y, %H:%M ('%y) %d%%")).toBe(
      "Tue 8 September 2026, 09:05 ('26) 08%",
    );
  });

  it('names ticks by calendar units, finer as the range narrows', () => {
    const decade = calendarTicks(MEMENTER, ['game', 'spin', 'play'], Date.UTC(2020, 0, 1), Date.UTC(2030, 0, 1), 20);
    const year = calendarTicks(MEMENTER, ['game', 'spin', 'play'], Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1), 20);
    expect(decade.length).toBeGreaterThan(0);
    expect(new Set(decade.map((t) => String(t.unit).split(':')[0]))).toEqual(
      new Set([String(decade[0].unit).split(':')[0]]),
    );
    const unitIndex = (u: string) => ['game', 'spin', 'play'].indexOf(u.split(':')[0]);
    expect(unitIndex(year[0].unit as string)).toBeGreaterThan(unitIndex(decade[0].unit as string));
    expect(year.every((t) => typeof t.label === 'string' && t.label.length > 0)).toBe(true);
  });

  it('formats numbers short', () => {
    expect(formatNumber(12500)).toBe('12.5k');
    expect(formatNumber(0.25, '%')).toBe('25%');
    expect(formatNumber(3.14159, '.2f')).toBe('3.14');
    expect(formatNumber(2.6, 'd')).toBe('3');
  });
});

group('transforms', () => {
  const rows = [
    { kind: 'voice', n: 3, who: { name: 'a' } },
    { kind: 'text', n: 5, who: { name: 'b' } },
    { kind: 'voice', n: 4, who: { name: 'a' } },
  ];

  it('reads dotted fields', () => {
    expect(readField(rows[0], 'who.name')).toBe('a');
    expect(readField({ 'a.b': 1 }, 'a.b')).toBe(1);
  });

  it('filters and calculates with WE expressions over datum', () => {
    expect(applyTransforms(rows, [{ filter: "datum.kind == 'voice'" }])).toHaveLength(2);
    expect(applyTransforms(rows, [{ calculate: 'datum.n * 2', as: 'm' }]).map((r) => r.m)).toEqual([6, 10, 8]);
    expect(applyTransforms([{}], [{ calculate: 'now', as: 'at' }], 42)).toEqual([{ at: 42 }]);
    // A broken expression filters everything out rather than throwing into a render.
    expect(applyTransforms(rows, [{ filter: 'datum.n >' }])).toEqual([]);
  });

  it('aggregates by group', () => {
    const out = applyTransforms(rows, [
      {
        aggregate: [
          { op: 'sum', field: 'n', as: 'total' },
          { op: 'count', as: 'c' },
        ],
        groupby: ['kind'],
      },
    ]);
    expect(out).toEqual([
      { kind: 'voice', total: 7, c: 2 },
      { kind: 'text', total: 5, c: 1 },
    ]);
  });
});

group('paths', () => {
  it('draws a quarter ring', () => {
    const d = arcPath(100, 100, 50, 100, 0, Math.PI / 2);
    expect(d).toBe('M100,0A100,100 0 0 1 200,100L150,100A50,50 0 0 0 100,50Z');
  });

  it('draws a whole disc in two halves', () => {
    expect(arcPath(0, 0, 0, 10, 0, Math.PI * 2)).toBe('M0,-10A10,10 0 1 1 0,10A10,10 0 1 1 0,-10Z');
  });

  it('breaks a line at gaps, and steps', () => {
    expect(
      linePath([
        [0, 0],
        [10, 5],
        [NaN, 0],
        [20, 5],
      ]),
    ).toBe('M0,0L10,5M20,5');
    expect(
      linePath(
        [
          [0, 0],
          [10, 5],
        ],
        true,
      ),
    ).toBe('M0,0H10V5');
  });
});

group('layout: cartesian', () => {
  const activity = [
    { day: 'Mon', posts: 3, kind: 'text' },
    { day: 'Mon', posts: 2, kind: 'voice' },
    { day: 'Tue', posts: 5, kind: 'text' },
    { day: 'Wed', posts: 1, kind: 'text' },
  ];

  it('draws bars on a band axis from zero', () => {
    const scene = layout(
      {
        width: 300,
        height: 200,
        padding: 0,
        mark: 'bar',
        encoding: {
          x: { field: 'day', type: 'nominal' },
          y: { field: 'posts', type: 'quantitative', aggregate: 'sum' },
        },
      },
      { data: activity },
    );
    const bars = data(scene);
    expect(bars).toHaveLength(3);
    expect(scene.scales.find((s) => s.channel === 'y')?.domain).toEqual([0, 5]);
    const tue = bars.find((b) => b.datum?.day === 'Tue') as SceneMark;
    expect(tue.y).toBeCloseTo(0);
    expect(tue.y! + tue.height!).toBeCloseTo(200);
    expect(tue.title).toBe('day: Tue, sum of posts: 5');
  });

  it('stacks bars by colour', () => {
    const scene = layout(
      {
        width: 300,
        height: 200,
        padding: 0,
        mark: 'bar',
        encoding: { x: { field: 'day' }, y: { field: 'posts' }, color: { field: 'kind' } },
      },
      { data: activity, resolveColour: (n) => `var(--${n})` },
    );
    const mon = data(scene).filter((b) => b.datum?.day === 'Mon');
    expect(mon).toHaveLength(2);
    // The second segment sits on top of the first.
    expect(mon[1].y! + mon[1].height!).toBeCloseTo(mon[0].y!);
    expect(mon[0].fill).toBe('var(--accent)');
    expect(mon[1].fill).not.toBe(mon[0].fill);
  });

  it('draws a line through points sorted along x, with hit targets', () => {
    const scene = layout(
      {
        width: 200,
        height: 100,
        padding: 0,
        mark: 'line',
        encoding: { x: { field: 't', type: 'quantitative' }, y: { field: 'v', type: 'quantitative' } },
      },
      {
        data: [
          { t: 2, v: 1 },
          { t: 0, v: 0 },
          { t: 1, v: 2 },
        ],
      },
    );
    const [line, ...points] = data(scene);
    expect(line.kind).toBe('path');
    expect(line.d).toBe('M0,100L100,0L200,50');
    expect(points.map((p) => p.cx)).toEqual([0, 100, 200]);
  });

  it('lays a time axis to the clock view when there is one', () => {
    const view: [number, number] = [Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1)];
    const spec: VisSpec = {
      width: 400,
      height: 120,
      time: { clock: 'main' },
      mark: 'point',
      encoding: { x: { field: 'at', type: 'temporal' } },
    };
    const scene = layout(spec, { view, data: [{ at: '2026-07-02' }, { at: '2030-01-01' }] });
    expect(scene.timeDomain).toEqual(view);
    const [mid] = data(scene);
    expect(mid.cx).toBeCloseTo(scene.plot.x + scene.plot.width * 0.5, -1);
    expect(scene.marks.some((m) => m.role === 'axis' && m.text === 'Jul')).toBe(true);
  });
});

group('check cases', () => {
  it('a seasons wheel: nested rings with a centre slot', () => {
    const spec: VisSpec = {
      width: 400,
      height: 400,
      slots: [{ at: 'center' }, { at: { each: 'months' } }],
      layer: [
        {
          name: 'seasons',
          data: [{ season: 'Spring' }, { season: 'Summer' }, { season: 'Autumn' }, { season: 'Winter' }],
          mark: { type: 'arc', innerRadius: '70%', outerRadius: '100%', padAngle: 0.01 },
          encoding: {
            theta: { field: 'season', type: 'nominal' },
            color: { field: 'season', scale: { range: ['green-500', 'yellow-500', 'orange-500', 'blue-500'] } },
          },
        },
        {
          name: 'months',
          data: ['Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb'].map((m) => ({
            m,
          })),
          mark: { type: 'arc', innerRadius: '45%', outerRadius: '68%' },
          encoding: { theta: { field: 'm', type: 'ordinal' }, color: { value: 'surface-raised' } },
        },
        {
          name: 'labels',
          data: [{ season: 'Spring' }, { season: 'Summer' }, { season: 'Autumn' }, { season: 'Winter' }],
          mark: { type: 'text', radius: '85%' },
          encoding: { theta: { field: 'season', type: 'nominal' }, text: { field: 'season' } },
        },
      ],
    };
    const scene = layout(spec);
    expect(data(scene, 'seasons')).toHaveLength(4);
    expect(data(scene, 'months')).toHaveLength(12);
    expect(scene.polar).toMatchObject({ cx: 200, cy: 200, radius: 196 });
    expect(scene.polar?.free).toBeCloseTo(196 * 0.45);
    // The centre slot fills the free disc; the months each get a slot at their middle.
    expect(scene.slots[0]).toMatchObject({ child: 0, x: 200, y: 200, centred: true });
    expect(scene.slots[0].width).toBeCloseTo(196 * 0.45 * 2 * 0.92);
    expect(scene.slots).toHaveLength(13);
    expect(scene.slots[1].child).toBe(1);
    // Spring is the first quarter, from twelve o'clock clockwise: its label sits up and to the right.
    const spring = data(scene, 'labels')[0];
    expect(spring.text).toBe('Spring');
    expect(spring.x!).toBeGreaterThan(200);
    expect(spring.y!).toBeLessThan(200);
    expect(data(scene, 'seasons')[2].fill).toBe('orange-500');
  });

  it('a sequence makes the rows: ticks round a dial', () => {
    const s = layout(
      {
        width: 200,
        height: 200,
        data: { sequence: { start: 0, stop: 90, as: 'year' } },
        mark: { type: 'rule', innerRadius: '94%', outerRadius: '100%' },
        encoding: { theta: { field: 'year', type: 'quantitative', scale: { domain: [0, 90] } } },
      },
      {},
    );
    expect(data(s)).toHaveLength(90);
    expect(data(s)[0].datum).toEqual({ year: 0 });
    expect(sequenceRows({ start: 1, stop: 0 })).toEqual([]);
    expect(sequenceRows({ start: 0, stop: 1, step: 0.25, as: 't' })).toEqual([
      { t: 0 },
      { t: 0.25 },
      { t: 0.5 },
      { t: 0.75 },
    ]);
    expect(sequenceRows({ start: 0, stop: 1e9 })).toHaveLength(SEQUENCE_LIMIT);
  });

  it('a pie stacks theta by share', () => {
    const scene = layout(
      { width: 100, height: 100, padding: 0, mark: 'arc', encoding: { theta: { field: 'n', type: 'quantitative' } } },
      { data: [{ n: 1 }, { n: 3 }] },
    );
    const [a, b] = data(scene);
    expect(a.d).toContain('A50,50 0 0 1 100,50'); // a quarter
    expect(b.d).toContain('A50,50 0 1 1'); // three quarters: the large arc
    expect(scene.polar?.free).toBe(0);
  });

  it('a bar-and-line chart of activity', () => {
    const rows = Array.from({ length: 14 }, (_, i) => ({
      day: `2026-05-${String(i + 1).padStart(2, '0')}`,
      posts: (i * 7) % 11,
      avg: 5,
    }));
    const scene = layout({
      width: 500,
      height: 240,
      title: 'Activity',
      data: rows,
      encoding: { x: { field: 'day', type: 'temporal' } },
      layer: [
        {
          name: 'posts',
          mark: { type: 'bar', thickness: 20 },
          encoding: { y: { field: 'posts', type: 'quantitative' } },
        },
        {
          name: 'average',
          mark: { type: 'line', color: 'orange-500' },
          encoding: { y: { field: 'avg', type: 'quantitative' } },
        },
      ],
    });
    expect(data(scene, 'posts').filter((m) => m.kind === 'rect')).toHaveLength(14);
    expect(data(scene, 'average')[0].stroke).toBe('orange-500');
    expect(scene.marks.find((m) => m.layer === 'title')?.text).toBe('Activity');
    // Bars on a time axis still start at zero.
    const y = scene.scales.find((s) => s.channel === 'y');
    expect((y?.domain as number[])[0]).toBe(0);
  });

  it('an events timeline: lived band, spans, events and a now rule over a calendar axis', () => {
    const view: [number, number] = [Date.UTC(2025, 0, 1), Date.UTC(2028, 0, 1)];
    const now = Date.UTC(2026, 11, 13);
    const spec: VisSpec = {
      height: 160,
      width: 600,
      time: { clock: 'main', calendar: 'mementer', units: ['game', 'spin', 'play'] },
      encoding: { x: { field: 'start', type: 'temporal' }, y: { field: 'lane', type: 'nominal' } },
      layer: [
        {
          name: 'lived',
          data: [{ start: Date.UTC(1990, 0, 1), end: now }],
          mark: { type: 'rect', color: 'accent-100', decorative: true },
          encoding: { x2: { field: 'end' }, y: { value: 0 } },
        },
        {
          name: 'spans',
          data: [{ start: '2025-06-01', end: '2026-03-01', lane: 'Projects', title: 'Build' }],
          mark: 'bar',
          encoding: { x2: { field: 'end' }, tooltip: { field: 'title' } },
        },
        {
          name: 'events',
          data: [{ start: '2026-05-01', lane: 'Moments', title: 'Launch' }],
          mark: { type: 'point', size: 80 },
        },
        { name: 'now', data: [{ start: now }], mark: { type: 'rule', color: 'red-500' }, encoding: { y: undefined } },
      ],
    };
    const scene = layout(spec, { view });
    expect(scene.timeDomain).toEqual(view);
    const lived = data(scene, 'lived')[0];
    // The lived band runs from before the view to now: it starts at the left edge and is not selectable.
    expect(lived.selectable).toBe(false);
    expect(lived.title).toBeUndefined();
    const nowRule = data(scene, 'now')[0];
    expect(lived.x! + lived.width!).toBeCloseTo(nowRule.x1!);
    expect(nowRule.y1).toBe(scene.plot.y);
    expect(nowRule.y2).toBe(scene.plot.y + scene.plot.height);
    const span = data(scene, 'spans')[0];
    expect(span.title).toBe('Build');
    expect(span.width).toBeGreaterThan(0);
    // Calendar ticks name the axis.
    expect(scene.marks.filter((m) => m.role === 'axis' && m.kind === 'text').length).toBeGreaterThan(1);
  });

  it('a project roadmap: spans in lanes on a gregorian axis, with a node at each', () => {
    const tasks = [
      { task: 'Design', lane: 'Product', from: '2027-01-01', to: '2027-02-15', state: 'done' },
      { task: 'Build', lane: 'Engineering', from: '2027-02-01', to: '2027-05-01', state: 'doing' },
      { task: 'Launch', lane: 'Product', from: '2027-05-01', to: '2027-05-15', state: 'todo' },
    ];
    const scene = layout(
      {
        width: 600,
        height: 200,
        slots: [{ at: { each: 'tasks' } }],
        layer: [
          {
            name: 'tasks',
            mark: { type: 'bar', cornerRadius: 4 },
            encoding: {
              x: { field: 'from', type: 'temporal' },
              x2: { field: 'to' },
              y: { field: 'lane', type: 'nominal' },
              color: {
                field: 'state',
                scale: { domain: ['done', 'doing', 'todo'], range: ['green-500', 'accent', 'gray-500'] },
              },
              opacity: { condition: { test: "datum.state == 'todo'", value: 0.5 }, value: 1 },
            },
          },
        ],
      },
      { data: tasks },
    );
    const bars = data(scene, 'tasks');
    expect(bars.map((b) => b.fill)).toEqual(['green-500', 'accent', 'gray-500']);
    expect(bars.map((b) => b.opacity)).toEqual([1, 1, 0.5]);
    expect(bars[0].y).toBe(bars[2].y);
    expect(bars[1].y).not.toBe(bars[0].y);
    expect(bars[1].width!).toBeGreaterThan(bars[0].width!);
    expect(scene.slots.map((s) => s.child)).toEqual([0, 1, 2]);
    expect(scene.slots[1].x).toBeCloseTo(bars[1].centre.x);
  });
});

group('describe', () => {
  it('says what the chart shows and tables its data', () => {
    const d = describe(
      {
        description: 'Posts per day',
        layer: [
          { name: 'bg', mark: { type: 'rect', decorative: true } },
          { name: 'posts', mark: 'bar', encoding: { x: { field: 'day' }, y: { field: 'n', title: 'Posts' } } },
        ],
      },
      [
        { day: 'Mon', n: 3 },
        { day: 'Tue', n: 5 },
      ],
    );
    expect(d.summary).toBe('Posts per day (2 in posts).');
    expect(d.tables).toEqual([
      {
        layer: 'posts',
        caption: 'posts: 2 bars',
        columns: ['day', 'Posts'],
        rows: [
          ['Mon', '3'],
          ['Tue', '5'],
        ],
      },
    ]);
  });
});

group('validateSpec', () => {
  it('accepts what it draws', () => {
    expect(
      validateSpec({
        mark: 'bar',
        encoding: { x: { field: 'a', type: 'nominal' }, y: { field: 'b', aggregate: 'sum' } },
        transform: [{ filter: 'datum.b > 1' }],
      }),
    ).toEqual([]);
  });

  it('names what a full-grammar spec used that this one lacks', () => {
    const problems = validateSpec({
      data: { url: 'x.csv' },
      mark: 'geoshape',
      facet: { field: 'a' },
      encoding: { x: { field: 'a', bin: true }, shape: { field: 'b' }, y: { field: 'c', scale: { type: 'pow' } } },
      transform: [{ window: [] }, { filter: 'datum.a >' }],
      params: [],
    });
    const paths = problems.map((p) => p.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'spec.facet',
        'spec.params',
        'spec.data.url',
        'spec.mark',
        'spec.encoding.shape',
        'spec.encoding.x.bin',
        'spec.encoding.y.scale.type',
        'spec.transform[0]',
        'spec.transform[1].filter',
      ]),
    );
    expect(problems.find((p) => p.path === 'spec.mark')?.message).toMatch(/globe/);
    expect(problems.find((p) => p.path === 'spec.transform[0]')?.message).toMatch(/window/);
  });

  it('checks a sequence: numbers, a step towards stop, a field name', () => {
    expect(validateSpec({ data: { sequence: { start: 0, stop: 90 } }, mark: 'point' })).toEqual([]);
    const paths = validateSpec({
      data: { sequence: { start: 0, stop: 10, step: -1, as: 3, extra: true } as never },
      mark: 'point',
    }).map((p) => p.path);
    expect(paths).toEqual(
      expect.arrayContaining(['spec.data.sequence.extra', 'spec.data.sequence', 'spec.data.sequence.as']),
    );
  });

  it('checks time.view: a from and a to', () => {
    expect(validateSpec({ time: { clock: 'tale', view: { from: '2026-01-01', to: 1e12 } }, mark: 'point' })).toEqual(
      [],
    );
    expect(validateSpec({ time: { view: { from: 1 } as never }, mark: 'point' }).map((p) => p.path)).toEqual([
      'spec.time.view',
    ]);
  });

  it('says a line has no polar form', () => {
    expect(validateSpec({ mark: 'line', encoding: { theta: { field: 'a' } } }).map((p) => p.message)).toEqual([
      expect.stringMatching(/no polar form/),
    ]);
  });
});

group('bent rules', () => {
  it('a rule from x to x2 with a bend is an arc over the chord, bowing up', () => {
    const scene = layout(
      {
        width: 200,
        height: 100,
        padding: 0,
        data: { values: [{ from: 0, to: 10, lane: 'a' }] },
        mark: { type: 'rule', bend: 0.5 },
        encoding: {
          x: { field: 'from', type: 'quantitative', scale: { domain: [0, 10], nice: false, zero: false } },
          x2: { field: 'to' },
          y: { value: 100 },
        },
      },
      {},
    );
    const [arc] = scene.marks.filter((m) => m.role === 'data');
    expect(arc.kind).toBe('path');
    expect(arc.fill).toBe('none');
    // Chord 0→200 on y 100; the control point is lifted half the chord (100px) above its middle.
    expect(arc.d).toBe('M0,100Q100,0 200,100');
    expect(arc.centre).toEqual({ x: 100, y: 50 });
  });

  it('bends an upright rule to the right, and a negative bend the other way', () => {
    expect(bentRule(0, 0, 0, 100, 0.2)?.d).toBe('M0,0Q20,50 0,100');
    expect(bentRule(0, 100, 0, 0, 0.2)?.d).toBe('M0,100Q20,50 0,0');
    expect(bentRule(0, 0, 100, 0, -0.2)?.d).toBe('M0,0Q50,20 100,0');
  });

  it('no bend, or a rule of no length, stays a straight line', () => {
    expect(bentRule(0, 0, 100, 0, 0)).toBeNull();
    expect(bentRule(5, 5, 5, 5, 0.5)).toBeNull();
    expect(validateSpec({ mark: { type: 'rule', bend: 0.3 } })).toEqual([]);
  });
});

group('labels, headers and titles', () => {
  const texts = (scene: { marks: SceneMark[] }, layer?: string) =>
    scene.marks.filter((m) => m.kind === 'text' && (!layer || m.layer === layer));

  it('groups a band axis under header rows, with a gap after each group', () => {
    const scene = layout({
      width: 300,
      height: 108,
      padding: { top: 0, right: 0, bottom: 0, left: 100 },
      data: {
        values: [
          { task: 'Inventory', stream: 'Space', n: 1 },
          { task: 'Lending', stream: 'Space', n: 2 },
          { task: 'Market', stream: 'Events', n: 3 },
        ],
      },
      mark: 'bar',
      encoding: {
        x: { field: 'n', type: 'quantitative' },
        y: {
          field: 'task',
          type: 'nominal',
          group: { field: 'stream', header: 20, gap: 8 },
          scale: { padding: 0 },
          axis: { labelAlign: 'left' },
        },
      },
    });
    // 108 = two 20px headers + one 8px gap + three 20px rows.
    const bars = scene.marks.filter((m) => m.role === 'data' && m.kind === 'rect');
    expect(bars.map((b) => b.y)).toEqual([20, 40, 88]);
    expect(bars.every((b) => b.height === 20)).toBe(true);
    const axis = texts(scene).filter((t) => t.role === 'axis' && t.anchor === 'start');
    expect(axis.map((t) => t.text)).toEqual(['SPACE', 'EVENTS', 'Inventory', 'Lending', 'Market']);
    expect(axis.find((t) => t.text === 'EVENTS')?.y).toBe(78);
    expect(axis.every((t) => t.x === 0 && t.anchor === 'start')).toBe(true);
  });

  it('keeps a label inside the plot by flipping it to the other side of its anchor', () => {
    const spec: VisSpec = {
      width: 200,
      height: 40,
      padding: 0,
      data: {
        values: [
          { x: 10, t: 'Early' },
          { x: 195, t: 'Spring fair' },
        ],
      },
      mark: { type: 'text', align: 'left', dx: 8, contain: true },
      encoding: {
        x: { field: 'x', type: 'quantitative', scale: { domain: [0, 200], nice: false } },
        text: { field: 't' },
      },
    };
    const [early, late] = texts(layout(spec), 'layer-0');
    expect(early).toMatchObject({ x: 18, anchor: 'start' });
    expect(late).toMatchObject({ x: 187, anchor: 'end' });
  });

  it('drops labels to the first tier where they clear their neighbours, with a stem and a second line', () => {
    const spec: VisSpec = {
      width: 400,
      height: 200,
      padding: 0,
      data: {
        values: [
          { x: 10, t: 'Seed swap', d: 'Feb 21' },
          { x: 30, t: 'Bike clinic', d: 'Apr 18' },
          { x: 300, t: 'Fair', d: 'Sep 26' },
        ],
      },
      mark: { type: 'text', align: 'left', baseline: 'top', dx: 3, avoid: { tiers: [30, 58], leader: true } },
      encoding: {
        x: { field: 'x', type: 'quantitative', scale: { domain: [0, 400], nice: false } },
        y: { value: 20 },
        text: { field: 't' },
        text2: { field: 'd' },
      },
    };
    const scene = layout(spec);
    const names = texts(scene).filter((t) => t.role === 'data');
    expect(names.map((t) => t.y)).toEqual([50, 78, 50]);
    const subs = texts(scene).filter((t) => t.role === 'label');
    expect(subs.map((t) => t.text)).toEqual(['Feb 21', 'Apr 18', 'Sep 26']);
    expect(subs[0].y).toBeGreaterThan(50);
    const stems = scene.marks.filter((m) => m.kind === 'line' && m.role === 'label');
    expect(stems.map((s) => [s.x1, s.y1])).toEqual([
      [10, 20],
      [30, 20],
      [300, 20],
    ]);
  });

  it('draws a badge behind a label, and a solid edge along a soft bar', () => {
    const scene = layout({
      width: 200,
      height: 100,
      padding: 0,
      data: { values: [{ a: 20, b: 120 }] },
      layer: [
        {
          mark: { type: 'bar', opacity: 0.2, thickness: 16, edge: { width: 3 } },
          encoding: {
            x: { field: 'a', type: 'quantitative', scale: { domain: [0, 200], nice: false } },
            x2: { field: 'b' },
          },
        },
        {
          mark: { type: 'text', text: 'Today', color: 'on-accent', background: 'accent' },
          encoding: { x: { field: 'a', type: 'quantitative' }, y: { value: 90 } },
        },
      ],
    });
    const [bar, edge, pill] = scene.marks.filter((m) => m.kind === 'rect');
    expect(bar).toMatchObject({ x: 20, width: 100, opacity: 0.2 });
    expect(edge).toMatchObject({ x: 20, width: 3, height: 16, fill: 'accent' });
    expect(edge.opacity).toBeUndefined();
    expect(pill.fill).toBe('accent');
    expect(pill.rx).toBe((pill.height as number) / 2);
    expect(scene.marks.indexOf(pill)).toBeLessThan(scene.marks.findIndex((m) => m.text === 'Today'));
  });

  it('labels each stream at its thickest point, and only where it fits', () => {
    const values = [0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap((w) => [
      { w, k: 'Big', v: 10 + (w === 4 ? 20 : 0) },
      { w, k: 'Thin', v: 0.5 },
    ]);
    const scene = layout({
      width: 400,
      height: 200,
      padding: 0,
      data: { values },
      mark: { type: 'area', label: { minSize: 16, inset: 1, color: { Big: 'text' } } },
      encoding: {
        x: { field: 'w', type: 'quantitative', scale: { nice: false } },
        y: { field: 'v', type: 'quantitative', stack: 'zero' },
        color: { field: 'k' },
      },
    });
    const labels = texts(scene).filter((t) => t.role === 'label');
    expect(labels.map((t) => t.text)).toEqual(['Big']);
    expect(labels[0]).toMatchObject({ x: 200, fill: 'text', anchor: 'middle' });
  });

  it('titles axes without rotating text, and overrides a tick label', () => {
    const scene = layout({
      width: 300,
      height: 200,
      data: {
        values: [
          { d: 0, n: 1 },
          { d: 40, n: 5 },
        ],
      },
      mark: 'point',
      encoding: {
        x: {
          field: 'd',
          type: 'quantitative',
          axis: { title: 'Days to close', labelOverrides: { '40': '40+' } },
          scale: { domain: [0, 40], nice: false },
        },
        y: { field: 'n', type: 'quantitative', axis: { title: 'Tasks' } },
      },
    });
    const axis = texts(scene).filter((t) => t.role === 'axis');
    expect(axis.map((t) => t.text)).toContain('40+');
    expect(axis.find((t) => t.text === 'Days to close →')).toMatchObject({ anchor: 'end' });
    expect(axis.find((t) => t.text === '↑ Tasks')).toMatchObject({ anchor: 'start', baseline: 'hanging' });
  });

  it('names an instant by pattern inside a chart’s transforms', () => {
    const rows = applyTransforms(
      [{ date: '2026-02-21', n: 46 }],
      [{ calculate: "timeFormat(datum.date, '%b %e') + ' · ' + datum.n", as: 'when' }],
    );
    expect(rows[0].when).toBe('Feb 21 · 46');
  });

  it('carries emphasis from the description into the text alternative', () => {
    const d = describe({
      description: 'Posts grew from **59** to **89**.',
      data: { values: [{ a: 1 }] },
      mark: 'point',
      encoding: { x: { field: 'a', type: 'quantitative' } },
    });
    expect(d.summary).toBe('Posts grew from 59 to 89. Drawn from 1 in layer-0.');
    expect(d.runs.filter((r) => r.strong).map((r) => r.text)).toEqual(['59', '89']);
    expect(emphasisRuns('no ** partner')).toEqual([{ text: 'no ** partner' }]);
  });
});
