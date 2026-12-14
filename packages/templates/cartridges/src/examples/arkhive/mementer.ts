/**
 * The Mementer: a disc of wedges clockwise from a stem, one level of Mementer time at a time — a
 * life of 90 Games, a Game of 13 Spins and the days out of time, a Play of 16 Moves — holding in its
 * centre the level beneath, and at a Play the moment itself as grains that go one by one.
 *
 * Two motions run opposite ways on purpose. The ring fills with play, because play is what you keep;
 * the centre empties over the moment's ninety seconds, because the moment is what you spend. Passed
 * time is sand, play is green, the unit you are in is outlined in blue. Each level has its own light:
 * the sun counts the years of a life, the moon the Spins of a Game, ink the day.
 *
 * It is written as charts, not drawn by code of its own: each disc is a polar `VisChart` whose rows
 * come from the space's calendar (`calendarBoundaries`), with the level beneath placed in its centre
 * slot as another chart, and the stem a `we-shape` above. The calendar is data and the drawing is a
 * spec, so a space with a calendar of its own gets its own Mementer without a line of code.
 *
 * Everything reads from `local.zomes` ({@link ZOMES_QUERY}) and the space's `mementer` calendar.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { when, withValue, Z } from './zomes.ts';

/** The space's own Mementer time. */
export const CAL = 'spaceSettings.currentSpace.calendars.mementer';

/**
 * What time it is. Templates have no wall clock yet, so "now" is the tale's latest moment: when the
 * newest zome was put in. One expression, so a real clock replaces it in one place.
 */
export const NOW = `(first(sortBy(${Z}, 'createdAt', 'desc')).createdAt ?? '')`;

/** Where a moment falls in Mementer time. */
export const placeOf = (at: string) => `calendarPlace({ calendar: ${CAL}, at: ${at} })`;

/** A level of the Mementer. */
export type Level = 'life' | 'game' | 'play';

/** The level a disc holds in its centre. */
export const BENEATH: Record<Level, Level | null> = { life: 'game', game: 'play', play: null };

/** A life's length in Games. */
export const LIFE_GAMES = 90;

/** The life calendar: the space's Mementer time, counted from a birth date rather than genesis. */
export const lifeCalendar = (birth: string) => `put(${CAL}, 'epoch', ${birth})`;

const YEAR_MS = 365.2425 * 864e5;

/**
 * The units of a level about a focus moment, as `calendarBoundaries` rows (`{ index, name, start,
 * end, rest }`, ms): the 16 Moves of its day, the Spins and days out of time of its Game, or the 90
 * Games of a life from `birth`.
 */
export function unitsOf(level: Level, focus: string, birth = "''"): string {
  if (level === 'play') {
    const day = `(${placeOf(focus)}.units.play ?? ${placeOf(focus)}.rest)`;
    return `calendarBoundaries({ calendar: ${CAL}, unit: 'move', from: ${day}.startIso, to: ${day}.endIso })`;
  }
  if (level === 'game') {
    const game = `${placeOf(focus)}.units.game`;
    return `calendarBoundaries({ calendar: ${CAL}, unit: 'spin', from: ${game}.startIso, to: ${game}.endIso })`;
  }
  return `calendarBoundaries({ calendar: ${lifeCalendar(birth)}, unit: 'game', from: ${birth}, to: iso(time(${birth}) + ${Math.round(LIFE_GAMES * YEAR_MS)}) })`;
}

/** The main divisions a level's rim is drawn across: Movements, Wheels and the Festival, Monuments. */
function divisionsOf(level: Level, u: string, birth: string): string {
  if (level === 'play') return `${u}.filter(m, m.index % 4 == 1)`;
  if (level === 'game') return `${u}.filter(s, s.index % 3 == 1 || s.rest)`;
  return `calendarBoundaries({ calendar: ${lifeCalendar(birth)}, unit: 'monument', from: first(${u}).startIso, to: last(${u}).endIso })`;
}

/** Each level's light: rims, lines and numbers. */
const INK: Record<Level, string> = { life: 'orange', game: 'purple', play: 'text' };
/** The numbers' colour: the level's light, and pencil for the day. */
const NUMBER: Record<Level, string> = { life: 'orange', game: 'purple', play: 'text-muted' };

export interface DialOptions {
  /** The moment in focus, as an expression; the disc is the unit of `level` around it. */
  focus: string;
  /** The person's birth date, for the life level. */
  birth?: string;
  /**
   * How much is drawn: 3 numbers and every line, 2 without numbers, 1 only the main divisions (the
   * corner). The disc sheds detail as it shrinks.
   */
  detail?: 1 | 2 | 3;
  /** Drawn inside another disc's centre: thin rims, no grains. */
  mini?: boolean;
  /** Pressing a wedge (the unit's row is `event`). Absent, wedges do nothing. */
  onWedge?: SchemaProp;
  /** Pressing the centre, when it holds the level beneath. */
  onCentre?: SchemaProp;
  /** The numbers' size in px. Default 18. */
  numberSize?: number;
}

/** The centre's radius, as a share of the disc's. */
const CENTRE = (detail: number) => (detail === 3 ? 26 : 30);

/** Lengths as shares of the disc's radius. */
const pc = (n: number) => `${+n.toFixed(2)}%`;

/** The person's own zomes: what fills the ring. */
const MINE = `${Z}.filter(z, z.author in identity.ownDids)`;

/** Ninety seconds: one moment. */
export const MOMENT_MS = 90_000;

/**
 * One disc: a polar chart of a level's units about a focus, with the passed part in sand, the unit
 * now in blue, the person's play as green strokes, the numbers, and the level beneath in the centre.
 */
export function dial(level: Level, opts: DialOptions): SchemaNode {
  const detail = opts.detail ?? 3;
  const mini = opts.mini ?? false;
  const birth = opts.birth ?? "''";
  const u = `mu_${level}${mini ? '_mini' : ''}`;
  const C = mini ? 20 : CENTRE(detail);
  const ink = INK[level];
  const start = `first(${u}).start`;
  const end = `last(${u}).end`;
  const now = `time(${NOW})`;
  const theta = (field: string, field2?: string) => ({
    theta: { field, type: 'quantitative', scale: { domain: [{ $: start }, { $: end }], clamp: true } },
    ...(field2 ? { theta2: { field: field2 } } : {}),
  });
  const rows = (expr: string) => ({ $: expr });
  const many = `count(${u}) > 30`;
  const playR = C + (100 - C) * (mini ? 0.55 : 0.4);
  const playW = mini || detail < 3 ? (mini ? 3 : 2.4) : 3.6;
  // A stroke is never thinner than this share of the circle, so a two-second zome still shows.
  const minTurn = mini ? 8 / 360 : 2.2 / 360;
  const layer: Record<string, unknown>[] = [
    // What has passed: sand from the first unit to now.
    {
      name: 'passed',
      data: rows(`[{ from: ${start}, to: min(max(${now}, ${start}), ${end}) }].filter(p, p.to > p.from)`),
      mark: {
        type: 'arc',
        innerRadius: pc(C),
        outerRadius: '100%',
        fill: 'surface-sunken',
        padAngle: 0,
        decorative: true,
      },
      encoding: theta('from', 'to'),
    },
  ];
  if (!mini) {
    layer.push({
      name: 'here',
      data: rows(`${u}.filter(x, x.start <= ${now} && ${now} < x.end)`),
      mark: {
        type: 'arc',
        innerRadius: pc(C),
        outerRadius: '100%',
        fill: 'blue-soft',
        stroke: 'blue',
        strokeWidth: 2,
        padAngle: 0,
        decorative: true,
      },
      encoding: theta('start', 'end'),
    });
  }
  if (!mini && detail >= 2) {
    // A line at each unit's start; past thirty units, a tick at the rim instead.
    layer.push({
      name: 'units',
      data: rows(`${u}.filter(x, !x.rest)`),
      mark: {
        type: 'rule',
        innerRadius: { $: `${many} ? '94%' : '${pc(C)}'` },
        outerRadius: '100%',
        stroke: ink,
        strokeWidth: 1,
        opacity: 0.4,
        decorative: true,
      },
      encoding: theta('start'),
    });
  }
  if (!mini && detail >= 2 && level === 'game') {
    // The Festival Spin, marked by a dashed arc inside the rim: dashes made from a count.
    const fest = `first(${u}.filter(s, s.index == 13))`;
    layer.push({
      name: 'festival',
      data: { sequence: { start: 0, stop: 24, as: 'k' } },
      transform: [0.2, 0.7].map((at, i) => ({
        // Written out with the Festival's own instants, so the chart's expression reads only datum.
        calculate: {
          $: `'' + (${fest}.start ?? 0) + ' + (datum.k + ${at}) * ' + ((${fest}.end ?? 0) - (${fest}.start ?? 0)) / 24`,
        },
        as: i ? 'to' : 'from',
      })),
      mark: { type: 'arc', innerRadius: '95.6%', outerRadius: '96.4%', fill: ink, padAngle: 0, decorative: true },
      encoding: theta('from', 'to'),
    });
  }
  // The person's play in this disc's span, up to now.
  layer.push({
    name: 'play',
    data: rows(
      `${MINE}.map(z, { title: z.title, from: time(${when('z')}), to: time(${when('z')}) + max(z.durationMs ?? 0, (${end} - ${start}) * ${minTurn}) }).filter(r, r.to > ${start} && r.from < min(${end}, ${now} + 1))`,
    ),
    mark: {
      type: 'arc',
      innerRadius: pc(playR - playW / 2),
      outerRadius: pc(playR + playW / 2),
      fill: 'accent',
      padAngle: 0,
      cornerRadius: 2,
      decorative: true,
    },
    encoding: theta('from', 'to'),
  });
  // The rims: the outside, and round the centre.
  for (const [name, r] of [
    ['rim', 100],
    ['rim-in', C],
  ] as const) {
    layer.push({
      name,
      data: [{}],
      mark: {
        type: 'arc',
        innerRadius: pc(r),
        outerRadius: pc(r),
        fill: 'transparent',
        stroke: ink,
        strokeWidth: mini ? 1 : 1.5,
        decorative: true,
      },
      encoding: {},
    });
  }
  // The main divisions, in the level's light, from the centre to the rim.
  layer.push({
    name: 'divisions',
    data: rows(divisionsOf(level, u, birth)),
    mark: {
      type: 'rule',
      innerRadius: pc(C),
      outerRadius: '100%',
      stroke: ink,
      strokeWidth: mini ? 1 : 1.5,
      decorative: true,
    },
    encoding: theta('start'),
  });
  if (!mini && detail === 3) {
    const size = opts.numberSize ?? 18;
    // Few units: a number in each, mid-wedge. Many (a life): the divisions' first Games, just past the line.
    const labels =
      level === 'life'
        ? `${divisionsOf(level, u, birth)}.map(m, { at: m.start + (${end} - ${start}) * ${4 / 360}, label: '' + ((m.index - 1) * 18 + 1), now: false })`
        : `${u}.filter(x, !x.rest).map(x, { at: (x.start + x.end) / 2, label: '' + x.index, now: x.start <= ${now} && ${now} < x.end })`;
    layer.push(
      {
        name: 'numbers',
        data: rows(`${labels}.filter(l, !l.now)`),
        mark: {
          type: 'text',
          radius: '89%',
          fontSize: { $: `count(${u}) > 20 && count(${u}) <= 30 ? ${Math.round(size * 0.83)} : ${size}` },
          fontWeight: 450,
          color: NUMBER[level],
          decorative: true,
        },
        encoding: { ...theta('at'), text: { field: 'label' } },
      },
      {
        name: 'number-now',
        data: rows(`${labels}.filter(l, l.now)`),
        mark: { type: 'text', radius: '89%', fontSize: size, fontWeight: 800, color: 'blue', decorative: true },
        encoding: { ...theta('at'), text: { field: 'label' } },
      },
    );
  }
  // The wedges themselves, clear, on top: what a press lands on. Their inner edge sizes the centre slot.
  layer.push({
    name: 'wedges',
    data: rows(`${u}.filter(x, x.start <= ${now})`),
    mark: {
      type: 'arc',
      innerRadius: pc(C),
      outerRadius: '100%',
      fill: 'transparent',
      padAngle: 0,
      selectable: !!opts.onWedge,
    },
    encoding: { ...theta('start', 'end'), key: { field: 'index' }, tooltip: { field: 'name' } },
  });
  // The centre's bed: paper, or sand when the day is spent.
  const beneath = BENEATH[level];
  const spent = level === 'play' ? `${end} <= ${now}` : 'false';
  layer.push({
    name: 'bed',
    data: [{}],
    mark: {
      type: 'arc',
      innerRadius: 0,
      outerRadius: pc(C),
      fill: { $: `${spent} ? 'surface-sunken' : 'surface'` },
      stroke: mini ? ink : 'text',
      strokeWidth: mini ? 1 : 1.5,
      decorative: true,
    },
    encoding: {},
  });
  if (!beneath && !mini) {
    // The moment, emptying: each grain that goes is a share of ninety seconds spent. Only today has one.
    const today = `${start} <= ${now} && ${now} < ${end}`;
    const left = `(1 - (now % ${MOMENT_MS}) / ${MOMENT_MS})`;
    if (detail > 1) {
      layer.push({
        name: 'grains',
        data: { sequence: { start: 0, stop: 600, as: 'k' } },
        transform: [
          { filter: { $: `${today} ? 'datum.k < 600 * ${left}' : 'false'` } },
          { calculate: "hash('t' + datum.k, 100000) / 100000", as: 't' },
          // The larger of two even draws is spread as a radius must be for grains to fill a disc evenly.
          { calculate: "max(hash('a' + datum.k, 100000), hash('b' + datum.k, 100000)) / 100000", as: 'r' },
        ],
        mark: { type: 'point', innerRadius: 0, outerRadius: pc(C - 3), size: 4, color: 'text', decorative: true },
        encoding: {
          theta: { field: 't', type: 'quantitative', scale: { domain: [0, 1] } },
          radius: { field: 'r', type: 'quantitative', scale: { domain: [0, 1] } },
        },
      });
    } else {
      layer.push({
        name: 'sweep',
        data: [{ from: 0 }],
        transform: [{ filter: { $: `${today} ? 'true' : 'false'` } }, { calculate: left, as: 'to' }],
        mark: {
          type: 'arc',
          innerRadius: 0,
          outerRadius: pc(C - 4),
          fill: 'color-mix(in srgb, var(--we-role-text) 70%, transparent)',
          padAngle: 0,
          decorative: true,
        },
        encoding: {
          theta: { field: 'from', type: 'quantitative', scale: { domain: [0, 1] } },
          theta2: { field: 'to' },
        },
      });
    }
  }
  if (mini) {
    // The hub of a disc drawn small.
    layer.push({
      name: 'hub',
      data: [{}],
      mark: {
        type: 'arc',
        innerRadius: 0,
        outerRadius: '20%',
        fill: 'surface',
        stroke: 'text',
        strokeWidth: 1,
        decorative: true,
      },
      encoding: {},
    });
  }

  const centre =
    beneath && !mini && detail > 1
      ? (() => {
          const inner = dial(beneath, {
            focus: `(${now} >= ${start} && ${now} < ${end} ? ${NOW} : iso(${start} + 1))`,
            birth,
            mini: true,
          });
          return opts.onCentre
            ? ({
                type: 'we-button',
                props: {
                  variant: 'bare',
                  label: beneath === 'play' ? 'Go into the day' : 'Go into the Game',
                  onClick: opts.onCentre,
                  width: '100%',
                  height: '100%',
                  r: 'full',
                },
                children: [inner],
              } as SchemaNode)
            : inner;
        })()
      : undefined;

  const chart: SchemaNode = {
    type: 'VisChart',
    props: {
      spec: {
        padding: mini ? 1 : 2,
        description: {
          $: `'Mementer, ' + ${JSON.stringify(level === 'play' ? 'the day' : level === 'game' ? 'the Game' : 'your life')} + '. Sand has passed, green was played, the outlined part is now.'`,
        },
        ...(centre ? { slots: [{ at: 'center' }] } : {}),
        layer,
      },
      ...(opts.onWedge ? { onSelect: opts.onWedge } : {}),
    },
    ...(centre ? { children: [centre] } : {}),
  };
  return withValue(unitsOf(level, opts.focus, birth), u, chart);
}

// ─── The stem ─────────────────────────────────────────────────────────────────────────────────────

/** The drawing's box, in the units the disc is drawn in (radius 100): the stem and leaves above it. */
export const STEM_BOX = { x: -116, y: -142, width: 232, height: 254 } as const;

/** The stem and its two leaves, above the disc. */
export const stemMarks = (ink = 'text'): SchemaProp[] => [
  { d: 'M0 -100 L0 -109', stroke: ink, strokeWidth: 1.5, cap: 'round' },
  {
    d: 'M0 -109 C -6 -117 -15 -124 -25 -127 C -25 -117 -15 -109 0 -109Z',
    stroke: ink,
    strokeWidth: 1.5,
    join: 'round',
  },
  { d: 'M0 -109 C 4 -118 10 -125 18 -130 C 20 -119 13 -111 0 -109Z', stroke: ink, strokeWidth: 1.5, join: 'round' },
];

export interface MementerOptions extends DialOptions {
  /** Pressing the stem: back to now. Absent, it is drawn and does nothing. */
  onStem?: SchemaProp;
  /** How wide. Default `100%`. */
  width?: string;
}

const share = (n: number, of: number) => `${+((n / of) * 100).toFixed(3)}%`;

/** A level of the Mementer with its stem: the disc placed in the box the stem is drawn in. */
export function mementer(level: Level, opts: MementerOptions): SchemaNode {
  const { x, y, width, height } = STEM_BOX;
  const stem: SchemaNode = {
    type: 'we-shape',
    props: {
      viewBox: `${x} ${y} ${width} ${height}`,
      marks: stemMarks(),
      position: 'absolute',
      top: '0',
      left: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
    },
  };
  // The disc is the circle of radius 100 about the drawing's origin.
  const disc: SchemaNode = {
    type: 'Column',
    props: {
      position: 'absolute',
      left: share(-100 - x, width),
      top: share(-100 - y, height),
      width: share(200, width),
      height: share(200, height),
    },
    children: [dial(level, opts)],
  };
  const children: SchemaNode[] = [stem, disc];
  if (opts.onStem) {
    children.push({
      type: 'we-button',
      props: {
        variant: 'bare',
        label: 'Back to now',
        onClick: opts.onStem,
        position: 'absolute',
        left: share(-30 - x, width),
        top: share(-138 - y, height),
        width: share(56, width),
        height: share(40, height),
      },
    });
  }
  return {
    type: 'Column',
    props: { position: 'relative', width: opts.width ?? '100%', aspectRatio: `${width} / ${height}`, flex: '0 0 auto' },
    children,
  };
}
