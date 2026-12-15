/**
 * Tale: the whole tale, where and when everything happened — the tale's name at display size, its
 * span and how many zomes are in it; a map of the zomes with places; a timeline of all of them under
 * it, drawn in Mementer time, that drags and zooms from a decade to an hour; and at the foot what the
 * tale is and who tells it.
 *
 * The map and the timeline never talk to each other. Both follow one clock, `tale`: the timeline is
 * a chart whose axis is the clock's range in view, and the map draws only the zomes inside that
 * range (`inView`), so dragging the timeline changes what the map shows. "Only what's on the map"
 * goes the other way through the template: the map says what area it shows (`onView`) and the
 * timeline keeps the zomes inside it (`inArea`).
 *
 * `?zome=<id>` opens the tale on that zome: the map centred on it, the timeline on its Spin.
 */
import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';

import { CAL, NOW } from '../mementer.ts';
import { goTo, GUTTER, pencil, sectionHead, WIDE } from '../ui.ts';
import { cardItem, firstName, shown, when, WIDE_SURFACE, Z, ZOMES_QUERY } from '../zomes.ts';

/** The clock the map and the timeline both follow. */
const CLOCK = 'tale';
const VIEW = `viewState.clocks.${CLOCK}`;

/** How many Games the tale runs to: Arkhive's tales are a decade, fixed when the tale is begun. */
export const TALE_GAMES = 11;
const GENESIS = `${CAL}.epoch`;
const END_ISO = `calendarSpan({ calendar: ${CAL}, position: { game: ${TALE_GAMES} } }).endIso`;
const START_MS = `time(${GENESIS} + 'T00:00:00+01:00')`;
const END_MS = `time(${END_ISO})`;
const NOW_MS = `time(${NOW})`;
const DAY = 864e5;

/** What the search box asks for, applied when Search is pressed. */
const ASKED = "lower(trim(local.asked ?? ''))";
const MATCHES = (z: string) =>
  `(${ASKED} == '' || contains(lower(${z}.title + ' ' + (${z}.description ?? '') + ' ' + (${z}.written ?? '') + ' ' + (${z}.transcript ?? '')), ${ASKED}))`;

/** The zomes a person may see, matching the search: worked out once and bound by name. */
const SEEN_EXPR = `${Z}.filter(z, ${shown('z')} && ${MATCHES('z')})`;
const SEEN = 'seen';
const PLACED = `${SEEN}.filter(z, z.latitude != null && z.longitude != null)`;
const onMap = (z: string) =>
  `(local.view ? inArea({ latitude: ${z}.latitude, longitude: ${z}.longitude, area: local.view }) : true)`;
/** What the timeline draws: every zome, or with the box ticked only those placed in the map's area. */
const ON_LINE = `(local.onlyMap ? ${PLACED}.filter(z, ${onMap('z')}) : ${SEEN})`;

const HERE = `${Z}.find(z, z.id == navigation.params.zome)`;

/** The range the timeline opens at: a year around now, or the Spin around the zome asked for. */
const OPEN_AT = `(${HERE} ? { from: time(${when(HERE)}) - ${14 * DAY}, to: time(${when(HERE)}) + ${14 * DAY} } : { from: ${NOW_MS} - ${273 * DAY}, to: ${NOW_MS} + ${92 * DAY} })`;

/** Set the timeline's range: a span (ms) about the middle of what it shows now, or about now. */
const MIDDLE = `(${VIEW}.viewFrom != null ? (${VIEW}.viewFrom + ${VIEW}.viewTo) / 2 : ${NOW_MS})`;
const spanAbout = (centre: string, span: number): SchemaProp => ({
  $invoke: 'viewState.setView',
  args: [CLOCK, { $: `${centre} - ${span / 2}` }, { $: `${centre} + ${span / 2}` }],
});
const SPANS = [
  { key: 'decade', label: 'Decade', span: null as number | null },
  { key: 'year', label: 'Year', span: 365.25 * DAY },
  { key: 'spin', label: 'Spin', span: 28 * DAY },
  { key: 'day', label: 'Day', span: DAY },
];
/** Which span the view is nearest: the one a segmented control shows as chosen. */
const VIEW_SPAN = `(${VIEW}.viewFrom != null ? ${VIEW}.viewTo - ${VIEW}.viewFrom : ${END_MS} - ${START_MS})`;
const nearest = (span: number | null) => {
  const s = span ?? 3652 * DAY;
  return `(${VIEW_SPAN} > ${s * 0.45} && ${VIEW_SPAN} <= ${s * 2.2})`;
};

// ─── Pieces ───────────────────────────────────────────────────────────────────────────────────────

/** A segmented control: one ink-framed pill, the chosen part filled in ink with paper words. */
const segmented = (
  items: Array<{ label: string; chosen: string; onClick: SchemaProp | SchemaProp[] }>,
): SchemaNode => ({
  type: 'Row',
  props: { border: '2px solid text', r: 'pill', overflow: 'hidden', flex: '0 0 auto', role: 'group' },
  children: items.map((item, i) => ({
    type: 'we-button',
    props: {
      variant: 'bare',
      onClick: item.onClick,
      px: '14px',
      py: '9px',
      bg: { $: `${item.chosen} ? 'selected' : 'transparent'` },
      borderLeft: i ? '1.5px solid text' : undefined,
      'aria-pressed': { $: item.chosen },
      r: '0',
    },
    children: [
      {
        type: 'we-text',
        props: {
          tag: 'span',
          fontSize: '15px',
          fontWeight: '800',
          fontStretch: '108%',
          color: { $: `${item.chosen} ? 'on-selected' : 'text'` },
        },
        children: [item.label],
      },
    ],
  })),
});

/** A small round outlined button: Now, − and +. */
const smallPill = (label: string, onClick: SchemaProp, props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', onClick, px: '12px', py: '6px', r: 'pill', border: '2px solid text', ...props },
  children: [{ type: 'we-text', props: { tag: 'span', fontSize: '15px', fontWeight: '800' }, children: [label] }],
});

/** A date written out, inline in a sentence: 1 January 2020. */
const longDate = (value: string): SchemaNode => ({
  type: 'we-timestamp',
  props: { value: { $: value }, locale: 'en-GB', day: 'numeric', month: 'long', year: 'numeric' },
});
/** A date with its weekday, short: Sun, 15 Mar 2026. */
const shortDate = (value: string): SchemaNode => ({
  type: 'we-timestamp',
  props: { value: { $: value }, locale: 'en-GB', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' },
});

const header: SchemaNode = {
  type: 'Column',
  props: { gap: '200', width: '100%' },
  children: [
    {
      type: 'we-text',
      props: {
        variant: 'heading-xl',
        tag: 'h1',
        fontSize: 'clamp(30px, 8vw, 68px)',
        fontStretch: '118%',
        lineHeight: '1',
      },
      children: [{ $: "spaceSettings.currentSpace.name ?? 'The tale'" }],
    },
    pencil(
      [
        longDate(`${GENESIS} + 'T12:00:00Z'`),
        ' to ',
        longDate(`iso(${END_MS} - ${DAY / 2})`),
        { $: `'. ' + count(${Z}.filter(z, ${shown('z')})) + ' zomes so far.'` },
      ],
      { fontSize: '17px' },
    ),
  ],
};

const controls: SchemaNode = {
  type: 'Row',
  props: { gap: '400', ay: 'center', ax: 'between', wrap: true, width: '100%', pt: '200' },
  children: [
    segmented([
      { label: 'Time and place', chosen: 'true', onClick: [] },
      { label: 'Years', chosen: 'false', onClick: goTo('~/years') },
    ]),
    {
      type: 'Row',
      props: { gap: '200', ay: 'center', flex: '1 1 18rem', maxWidth: '36rem', minWidth: '0' },
      children: [
        {
          type: 'we-input',
          props: {
            value: { $: 'local.search' },
            placeholder: 'Search what zomes are about and what’s said',
            'aria-label': 'Search the tale',
            onInput: { $setLocal: 'search', value: { $: 'event.detail' } },
            onKeyDown: {
              $if: {
                condition: { $: "arg.detail.key == 'Enter'" },
                then: { $setLocal: 'asked', value: { $: 'local.search' } },
              },
            },
            flex: '1 1 0',
            minWidth: '0',
          },
        },
        {
          type: 'we-button',
          props: { variant: 'outline', size: 'lg', onClick: { $setLocal: 'asked', value: { $: 'local.search' } } },
          children: ['Search'],
        },
      ],
    },
  ],
};

/** Shown while a search is asked: what matched, as cards, and the way back. */
const results: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${ASKED} != ''` },
    then: {
      type: 'Column',
      props: { gap: '300', width: '100%' },
      children: [
        sectionHead(
          [{ $: `count(${SEEN}) + (count(${SEEN}) == 1 ? ' zome' : ' zomes') + ' about “' + local.asked + '”'` }],
          {
            label: 'Clear the search',
            onClick: [
              { $setLocal: 'asked', value: '' },
              { $setLocal: 'search', value: '' },
            ] as never,
          },
        ),
        {
          type: 'Grid',
          props: { template: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '400', width: '100%' },
          children: [
            { type: '$each', props: { items: { $: `slice(${SEEN}, 0, 12)` }, as: 'sz' }, children: [cardItem('sz')] },
          ],
        },
      ],
    },
  },
};

// ─── The map ──────────────────────────────────────────────────────────────────────────────────────

const map: SchemaNode = {
  type: 'Column',
  props: {
    width: '100%',
    height: { $: `${WIDE_SURFACE} ? '378px' : '300px'` },
    r: '8px',
    overflow: 'hidden',
    border: '1px solid border',
  },
  children: [
    {
      type: 'CesiumGlobe',
      props: {
        base: 'streets',
        controls: { zoom: true },
        clock: CLOCK,
        view: {
          $: `${HERE} && ${HERE}.latitude != null ? { longitude: ${HERE}.longitude, latitude: ${HERE}.latitude, zoom: 15 } : { longitude: 13.41, latitude: 52.52, zoom: 13.6 }`,
        },
        onView: { $setLocal: 'view', value: { $: 'event' } },
        planetLayers: [
          {
            factory: 'pointsLayer',
            id: 'tale-zomes',
            options: {
              data: {
                $: `${PLACED}.map(z, { id: z.id, title: z.title, latitude: z.latitude, longitude: z.longitude, at: ${when('z')} })`,
              },
              latitude: 'latitude',
              longitude: 'longitude',
              label: '',
              time: 'at',
              inView: true,
              cluster: { radius: 28, color: 'accent' },
              style: [{ style: { color: 'accent', size: 14, borderColor: 'text', borderWidth: 1.5 } }],
              onSelect: goTo('~/zome', '{ id: event.id }'),
            },
          },
        ],
      },
    },
  ],
};

/** How many zomes with a place the timeline's range holds: what the map is drawing. */
const IN_VIEW_COUNT = `(${VIEW}.viewFrom != null ? count(${PLACED}.filter(z, time(${when('z')}) >= ${VIEW}.viewFrom && time(${when('z')}) <= ${VIEW}.viewTo)) : count(${PLACED}))`;

/** "One zome with a place from … to …", and the box that narrows the timeline to the map. */
const mapCaption: SchemaNode = {
  type: 'Row',
  props: { gap: '300', ax: 'between', ay: 'center', wrap: true, width: '100%' },
  children: [
    pencil(
      [
        { $: `${IN_VIEW_COUNT} == 1 ? 'One zome with a place' : '' + ${IN_VIEW_COUNT} + ' zomes with a place'` },
        // The timeline always has a range once it has opened (it opens on one), so this reads whole.
        ' from ',
        shortDate(`${VIEW}.viewFromIso`),
        ' to ',
        shortDate(`${VIEW}.viewToIso`),
        '.',
      ],
      { fontSize: '15px' },
    ),
    {
      type: 'we-checkbox',
      props: {
        checked: { $: 'local.onlyMap' },
        onChange: { $setLocal: 'onlyMap', value: { $: '!local.onlyMap' } },
      },
      children: [
        {
          type: 'we-text',
          props: { tag: 'span', fontSize: '15px', fontWeight: '700' },
          children: ['Only what’s on the map'],
        },
      ],
    },
  ],
};

// ─── The timeline ─────────────────────────────────────────────────────────────────────────────────

const timeControls: SchemaNode = {
  type: 'Row',
  props: { gap: '300', ay: 'center', ax: 'between', wrap: true, width: '100%' },
  children: [
    {
      type: 'Row',
      props: { gap: '300', ay: 'center', wrap: true },
      children: [
        segmented(
          SPANS.map((s) => ({
            label: s.label,
            chosen: nearest(s.span),
            onClick:
              s.span === null
                ? { $invoke: 'viewState.setView', args: [CLOCK, { $: START_MS }, { $: END_MS }] }
                : spanAbout(MIDDLE, s.span),
          })),
        ),
        smallPill('Now', spanAbout(NOW_MS, 365.25 * DAY), { borderColor: 'blue', color: 'blue' }),
        {
          type: 'Row',
          props: { border: '2px solid text', r: 'pill', overflow: 'hidden' },
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'bare',
                label: 'Zoom out',
                px: '12px',
                py: '4px',
                onClick: { $invoke: 'viewState.zoomView', args: [CLOCK, 2] },
              },
              children: [
                { type: 'we-text', props: { tag: 'span', fontSize: '17px', fontWeight: '800' }, children: ['−'] },
              ],
            },
            {
              type: 'we-button',
              props: {
                variant: 'bare',
                label: 'Zoom in',
                px: '12px',
                py: '4px',
                borderLeft: '1.5px solid text',
                onClick: { $invoke: 'viewState.zoomView', args: [CLOCK, 0.5] },
              },
              children: [
                { type: 'we-text', props: { tag: 'span', fontSize: '17px', fontWeight: '800' }, children: ['+'] },
              ],
            },
          ],
        },
      ],
    },
    pencil(['Drag to move · scroll or pinch to zoom'], { fontSize: '13px' }),
  ],
};

/** The Games and Spins of the whole tale, as rows: where the timeline's lines and names go. */
const boundaries = (unit: string) =>
  `calendarBoundaries({ calendar: ${CAL}, unit: '${unit}', from: ${GENESIS} + 'T00:00:00+01:00', to: ${END_ISO} })`;
/** A Game's gregorian year, read at its middle so no time zone moves it. */
const yearOf = (g: string) => `first(split(iso((${g}.start + ${g}.end) / 2), '-'))`;

/** The window of the timeline: the width of a stack, so marks closer than this stand on each other. */
const STACK_WINDOW = `(${VIEW_SPAN} / 110)`;
const EVENTS_EXPR = `sortBy(${ON_LINE}.map(z, { id: z.id, title: z.title, at: time(${when('z')}), answers: z.responses ?? [] }), 'at')`;
const EVENTS = 'lineEvents';
/** Each zome with how many stand under it: zomes within a stack's width earlier on the line. */
const STACKED = `${EVENTS}.map(e, put(e, 'k', min(count(${EVENTS}.filter(o, o.at < e.at && e.at - o.at < ${STACK_WINDOW})), 8)))`;

/** A value worked out once and named for what is inside, drawn even when it is empty. */
const bind = (expr: string, as: string, ...children: SchemaNode[]): SchemaNode => ({
  type: '$each',
  props: { items: { $: `[${expr}]` }, as },
  children,
});

const t = (field: string, extra: Record<string, unknown> = {}) => ({ field, type: 'temporal', ...extra });

const strip: SchemaNode = {
  type: 'VisChart',
  props: {
    onSelect: {
      $if: {
        condition: { $: 'event && event.card' },
        then: goTo('~/card', '{ id: event.card }'),
        else: { $if: { condition: { $: 'event && event.id' }, then: goTo('~/zome', '{ id: event.id }') } },
      },
    },
    spec: {
      height: 190,
      padding: { top: 0, right: 0, bottom: 22, left: 0 },
      description: 'The tale’s timeline: every zome on a line of Mementer time, sand for the time lived.',
      time: {
        clock: CLOCK,
        calendar: { $: CAL },
        units: ['game', 'spin', 'play', 'movement'],
        minSpan: 6 * 3600_000,
        maxSpan: 4000 * DAY,
        view: { $: OPEN_AT },
      },
      layer: [
        // Ahead: paper, a shade darker than the page. Lived: sand, from the tale's first day to now.
        {
          name: 'ahead',
          data: { $: `[{ from: ${START_MS}, to: ${END_MS} }]` },
          mark: { type: 'rect', color: 'control-surface', opacity: 0.5, decorative: true },
          encoding: { x: t('from'), x2: { field: 'to' } },
        },
        {
          name: 'lived',
          data: { $: `[{ from: ${START_MS}, to: min(${NOW_MS}, ${END_MS}) }]` },
          mark: { type: 'rect', color: 'surface-sunken', decorative: true },
          encoding: { x: t('from'), x2: { field: 'to' } },
        },
        {
          name: 'spins',
          data: { $: `${boundaries('spin')}.filter(s, !s.rest)` },
          mark: { type: 'rule', color: 'text-muted', strokeWidth: 1, opacity: 0.55, decorative: true },
          encoding: { x: t('start') },
        },
        {
          name: 'out-of-time',
          data: { $: `${boundaries('spin')}.filter(s, s.rest)` },
          mark: { type: 'rule', color: 'text', strokeWidth: 1.5, strokeDash: [3, 3], decorative: true },
          encoding: { x: t('start') },
        },
        {
          name: 'games',
          data: { $: boundaries('game') },
          mark: { type: 'rule', color: 'text', strokeWidth: 1.5, decorative: true },
          encoding: { x: t('start') },
        },
        {
          name: 'game-names',
          data: {
            // Each Game's name at its start, or held at the left edge while it runs on from before the view.
            $: `${boundaries('game')}.filter(g, g.end > (${VIEW}.viewFrom ?? 0) + ${VIEW_SPAN} / 9).map(g, { start: max(g.start, ${VIEW}.viewFrom ?? g.start), y: 9.55, label: g.name + ' · ' + ${yearOf('g')} })`,
          },
          mark: {
            type: 'text',
            align: 'left',
            baseline: 'middle',
            dx: 5,
            fontSize: 13,
            fontWeight: 800,
            color: 'text',
            decorative: true,
          },
          encoding: {
            x: t('start'),
            y: { field: 'y', type: 'quantitative', scale: { domain: [0, 10] }, axis: null },
            text: { field: 'label' },
          },
        },
        // The open asks, as a blue stretch from when each was asked to when it closes.
        {
          name: 'calls',
          data: {
            $: `${SEEN}.filter(z, z.ask == true).map(z, { id: z.id, title: z.title, from: time(z.createdAt), to: time(z.askUntil ?? iso(time(z.createdAt) + (z.askForMs ?? ${28 * DAY}))), y: 8.3 })`,
          },
          mark: { type: 'bar', color: 'blue-soft', stroke: 'text', strokeWidth: 1.5, cornerRadius: 7, thickness: 12 },
          encoding: {
            x: t('from'),
            x2: { field: 'to' },
            y: { field: 'y', type: 'quantitative', scale: { domain: [0, 10] }, axis: null },
            tooltip: { field: 'title' },
          },
        },
        // Each answer joined to what it answers, by an arc over the line.
        {
          name: 'answers',
          data: {
            $: `flat(${EVENTS}.map(e, e.answers.map(r, { from: e.at, to: ${EVENTS}.find(o, o.id == r).at, y: 0.75 }))).filter(a, a.to != null)`,
          },
          mark: { type: 'rule', bend: 0.22, color: 'text', strokeWidth: 1.25, opacity: 0.7, decorative: true },
          encoding: {
            x: t('from'),
            x2: { field: 'to' },
            y: { field: 'y', type: 'quantitative', scale: { domain: [0, 10] }, axis: null },
          },
        },
        // A card at the day it was made: an upright outline, the card's shape. An edition is drawn once.
        {
          name: 'cards',
          data: {
            $: `(local.cards ?? []).filter(c, c.madeOn && !c.editionOf).map(c, { card: c.id, title: c.name, at: time(c.madeOn), y: 6.3, y2: 7.7 })`,
          },
          mark: { type: 'bar', color: 'surface', stroke: 'text', strokeWidth: 1.5, thickness: 9 },
          encoding: {
            x: t('at'),
            y: { field: 'y', type: 'quantitative', scale: { domain: [0, 10] }, axis: null },
            y2: { field: 'y2' },
            tooltip: { field: 'title' },
          },
        },
        {
          name: 'zomes',
          data: { $: `${STACKED}.map(e, put(e, 'y', 0.75 + e.k * 0.95))` },
          mark: { type: 'point', size: 110, color: 'accent', stroke: 'text', strokeWidth: 1.5 },
          encoding: {
            x: t('at'),
            y: { field: 'y', type: 'quantitative', scale: { domain: [0, 10] }, axis: null },
            tooltip: { field: 'title' },
            key: { field: 'id' },
          },
        },
        {
          name: 'now',
          data: { $: `[{ at: ${NOW_MS} }]` },
          mark: { type: 'rule', color: 'blue', strokeWidth: 2, decorative: true },
          encoding: { x: t('at') },
        },
        {
          name: 'now-word',
          data: { $: `[{ at: ${NOW_MS}, y: 0.15 }]` },
          mark: {
            type: 'text',
            text: 'now',
            align: 'left',
            dx: 4,
            fontSize: 12,
            fontWeight: 700,
            color: 'blue',
            decorative: true,
          },
          encoding: { x: t('at'), y: { field: 'y', type: 'quantitative', scale: { domain: [0, 10] }, axis: null } },
        },
      ],
    },
  },
};

/** The decade at a glance: its years, a tick per zome, and the stretch the timeline shows. */
const overview: SchemaNode = {
  type: 'VisChart',
  props: {
    onSelect: {
      $if: {
        condition: { $: 'event && event.end' },
        then: { $invoke: 'viewState.setView', args: [CLOCK, { $: 'event.start' }, { $: 'event.end' }] },
      },
    },
    spec: {
      height: 28,
      padding: 0,
      description: 'The decade: a year a cell, a tick per zome, and the stretch the timeline below shows.',
      encoding: {
        x: { field: 'start', type: 'temporal', scale: { domain: [{ $: START_MS }, { $: END_MS }] }, axis: null },
        y: { field: 'y', type: 'quantitative', scale: { domain: [0, 1] }, axis: null },
      },
      layer: [
        {
          name: 'years',
          data: {
            $: `${boundaries('game')}.map(g, { start: g.start, end: g.end, name: ${yearOf('g')}, lived: g.end <= ${NOW_MS} })`,
          },
          mark: { type: 'rect', stroke: 'text-muted', strokeWidth: 0.5 },
          encoding: {
            x2: { field: 'end' },
            color: { field: 'lived', scale: { domain: [true, false], range: ['surface-sunken', 'control-surface'] } },
            tooltip: { field: 'name' },
          },
        },
        {
          name: 'year-names',
          data: { $: `${boundaries('game')}.map(g, { start: g.start, y: 0.72, name: ${yearOf('g')} })` },
          mark: {
            type: 'text',
            align: 'left',
            dx: 4,
            fontSize: 11,
            fontWeight: 600,
            color: 'text-muted',
            decorative: true,
          },
          encoding: { text: { field: 'name' } },
        },
        {
          name: 'ticks',
          data: { $: `${ON_LINE}.map(z, { start: time(${when('z')}), y: 0, y2: 0.32 })` },
          mark: { type: 'rule', color: 'accent-text', strokeWidth: 1.5, decorative: true },
          encoding: { y2: { field: 'y2' } },
        },
        {
          name: 'window',
          data: {
            $: `${VIEW}.viewFrom != null ? [{ start: ${VIEW}.viewFrom, end: ${VIEW}.viewTo, y: 0, y2: 1 }] : []`,
          },
          mark: { type: 'rect', color: 'blue-soft', stroke: 'blue', strokeWidth: 2, cornerRadius: 3, decorative: true },
          encoding: { x2: { field: 'end' }, y2: { field: 'y2' } },
        },
      ],
    },
  },
};

const LEGEND: Array<[string, SchemaNode]> = [
  [
    'a zome',
    { type: 'Column', props: { width: '12px', height: '12px', r: 'full', bg: 'accent', border: '1.5px solid text' } },
  ],
  [
    'a call',
    {
      type: 'Column',
      props: { width: '24px', height: '11px', r: 'pill', bg: 'blue-soft', border: '1.5px solid text' },
    },
  ],
  [
    'an answer',
    {
      type: 'Column',
      props: {
        width: '22px',
        height: '9px',
        borderTop: '1.5px solid text',
        borderLeft: '1.5px solid text',
        borderRight: '1.5px solid text',
        rt: '11px',
      },
    },
  ],
  [
    'a card, when it was made',
    { type: 'Column', props: { width: '9px', height: '14px', bg: 'surface', border: '1.5px solid text' } },
  ],
  [
    'lived',
    { type: 'Column', props: { width: '14px', height: '14px', bg: 'surface-sunken', border: '1px solid text-muted' } },
  ],
  ['now', { type: 'Column', props: { width: '2px', height: '14px', bg: 'blue' } }],
];

const legend: SchemaNode = {
  type: 'Row',
  props: { gap: '400', ay: 'center', wrap: true, pt: '200' },
  children: LEGEND.map(([label, swatch]) => ({
    type: 'Row',
    props: { gap: '6px', ay: 'center' },
    children: [swatch, pencil([label], { fontSize: '15px' })],
  })),
};

/** At the foot: what the tale is, its span, who tells it. */
const about: SchemaNode = {
  type: 'Column',
  props: { gap: '300', maxWidth: '44rem', pt: '800', mt: '600', borderTop: '2px solid text', width: '100%' },
  children: [
    {
      type: 'we-text',
      props: { tag: 'h2', fontSize: '28px', fontWeight: '900', fontStretch: '118%', lineHeight: '1.1' },
      children: [{ $: "spaceSettings.currentSpace.name ?? 'The tale'" }],
    },
    {
      type: '$each',
      props: {
        items: { $: "split(spaceSettings.currentSpace.description ?? '', '\\n').filter(p, trim(p) != '')" },
        as: 'para',
      },
      children: [{ type: 'we-text', props: { fontSize: '17px' }, children: [{ $: 'para' }] }],
    },
    {
      type: 'Column',
      props: { gap: '4px' },
      children: [
        pencil([longDate(`${GENESIS} + 'T12:00:00Z'`), ' to ', longDate(`iso(${END_MS} - ${DAY / 2})`)], {
          fontSize: '15px',
        }),
        pencil([{ $: `'Told by ' + join(local.tellers.map(g, ${firstName('g.agent')}), ', ')` }], { fontSize: '15px' }),
        {
          type: 'we-button',
          props: { variant: 'bare', alignSelf: 'start', onClick: goTo('~/story') },
          children: [
            pencil(['What is Arkhive?'], { fontSize: '15px', textDecoration: 'underline', fontWeight: '400' }),
          ],
        },
      ],
    },
  ],
};

export const taleView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive-tale',
  meta: {
    name: 'Tale',
    description: 'The whole tale: where and when everything happened, on a map and a timeline that move together',
    icon: 'map-trifold',
    role: 'view',
    segment: 'tale',
    requires: {
      catalogs: { core: '^1' },
      functions: ['calendar', 'places'],
      modules: ['globe', 'vis'],
      contracts: {
        navigation: '^0.5',
        'view-state': '^0.4',
        'space-settings': '^0.6',
        identity: '^0.5',
        workflows: '^0.6',
      },
    },
  },
  type: 'Column',
  props: { width: '100%' },
  $queries: {
    zomes: ZOMES_QUERY,
    tellers: { entity: 'RoleGrant', where: { role: 'teller' }, limit: 50 },
    cards: { entity: 'Card', limit: 500 },
  },
  $localState: {
    search: { type: 'string', initial: '' },
    asked: { type: 'string', initial: '' },
    view: { type: 'object', initial: null },
    onlyMap: { type: 'boolean', initial: false },
  },
  children: [
    {
      type: 'Column',
      props: { width: '100%', maxWidth: WIDE, mx: 'auto', px: GUTTER, pt: '300', pb: '1000', gap: '400' },
      children: [
        bind(SEEN_EXPR, SEEN, {
          type: 'Column',
          props: { width: '100%', gap: '400' },
          children: [
            header,
            controls,
            results,
            map,
            mapCaption,
            {
              type: 'Column',
              props: { gap: '300', width: '100%', pt: '300' },
              children: [timeControls, overview, bind(EVENTS_EXPR, EVENTS, strip), legend],
            },
            about,
          ],
        }),
      ],
    },
  ],
};
