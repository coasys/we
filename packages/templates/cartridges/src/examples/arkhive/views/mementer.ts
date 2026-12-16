/**
 * Mementer: where today sits in Mementer time — the day's Moves, the Game's Spins, a life's Games —
 * as the disc beside what it means in words: the name, the date, what the name means, how much was
 * played, and the day's play as runs of unbroken play.
 *
 * Which level and moment are in view are in the address (`?level=game&at=2026-12-13T21:00`), so a
 * level can be linked to and the back button steps out again. Press the centre to go in, a wedge
 * to open it, the stem to come back to now.
 */
import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';

import { BENEATH, CAL, type Level, lifeCalendar, mementer, MOMENT_MS, NOW, placeOf } from '../mementer.ts';
import { goTo, GUTTER, MEASURE, pageTitle, pencil, WIDE } from '../ui.ts';
import { when, WIDE_SURFACE, withValue, Z, ZOMES_QUERY } from '../zomes.ts';

const LEVEL = "(navigation.params.level ?? 'play')";
const FOCUS = `(navigation.params.at ? navigation.params.at : ${NOW})`;
const BIRTH = 'local.birth';
const NOW_MS = `time(${NOW})`;

/** Names bound once for the page: the place in focus, and now's. */
const P = 'mp';
const N = 'mn';
const DAY = `(${P}.units.play ?? ${P}.rest)`;
const GAME = `${P}.units.game`;
const LIFE_INDEX = `calendarPlace({ calendar: ${lifeCalendar(BIRTH)}, at: ${NOW} }).units.game.index`;
const MINE = `${Z}.filter(z, z.author in identity.ownDids)`;
/** The person's zomes between two instants (ms), oldest first. */
const mineIn = (from: string, to: string) =>
  `sortBy(${MINE}.filter(z, time(${when('z')}) >= ${from} && time(${when('z')}) < ${to}), 'eventAt')`;
const TODAY_IN_VIEW = `(time(${DAY}.startIso) <= ${NOW_MS} && ${NOW_MS} < time(${DAY}.endIso))`;

/** Go to a level at a moment (an expression), or to now with neither. */
const toLevel = (level: Level | null, at?: string): SchemaProp[] =>
  level ? goTo('~/mementer', `{ level: '${level}'${at ? `, at: ${at}` : ''} }`) : goTo('~/mementer');

const text = (children: unknown[], props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-text',
  props: { fontSize: '17px', lineHeight: '1.45', ...props },
  children: children as SchemaNode['children'],
});

/** The way up: a single step out, named, with an arrow. */
const upLink = (label: string, onClick: SchemaProp[]): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', onClick, alignSelf: 'start' },
  children: [
    {
      type: 'Row',
      props: { gap: '4px', ay: 'center' },
      children: [
        { type: 'we-icon', props: { name: 'arrow-up', size: 'sm' } },
        text([{ $: label }], { fontWeight: '700', textDecoration: 'underline' }),
      ],
    },
  ],
});

/** passed · played · now. */
const legend: SchemaNode = {
  type: 'Row',
  props: { gap: '400', ay: 'center', wrap: true },
  children: (
    [
      ['passed', { bg: 'surface-sunken' }],
      ['played', { bg: 'accent' }],
      ['now', { border: '2px solid blue' }],
    ] as const
  ).map(([label, swatch]) => ({
    type: 'Row',
    props: { gap: '6px', ay: 'center' },
    children: [
      { type: 'Column', props: { width: '12px', height: '12px', ...swatch } },
      pencil([label], { fontSize: '15px' }),
    ],
  })),
};

const EXPLAINER =
  'Each level holds the one beneath it: your life holds this Game, the Game holds the day, and the day holds this moment. The rings fill with what you played, because play is what you keep. The moment at the centre empties, grain by grain, because the moment is what you spend. Tap the centre to go in, a part to open it, the stem to come back to now.';

/** A clock time, as people's clocks read it. */
const clockTime = (value: string): SchemaNode => ({
  type: 'we-timestamp',
  props: {
    value: { $: value },
    locale: 'en-GB',
    hour: '2-digit',
    minute: '2-digit',
    fontSize: '17px',
    fontWeight: '400',
    color: 'text-muted',
  },
});

/**
 * The day's play as runs of unbroken play: recordings joined where they meet, a pause under a moment
 * not breaking a run. A run is named by the largest boundary it carries across, as the playbook
 * does: a Movementum across a Movement, a Movement across a Move, a Momentum for two moments or
 * more, otherwise Play.
 */
const DAY_RUNS = `runs(${mineIn(`time(${DAY}.startIso)`, `time(${DAY}.endIso)`)}.map(z, { start: time(${when('z')}), end: time(${when('z')}) + (z.durationMs ?? 0), id: z.id }), 'start', 'end', ${MOMENT_MS})`;
const runPlace = (edge: string) => placeOf(`iso(${edge})`);
const crosses = (unit: string) =>
  `${runPlace('run.start')}.units.${unit}.index != ${runPlace('max(run.start, run.end - 1)')}.units.${unit}.index`;
const FLOW = `${crosses('movement')} ? 'Movementum' : ${crosses('move')} ? 'Movement' : run.end - run.start >= ${2 * MOMENT_MS} ? 'Momentum' : 'Play'`;
const RUN_LENGTH = `run.end - run.start >= 60000 ? round((run.end - run.start) / 60000) + ' min' : max(1, round((run.end - run.start) / 1000)) + ' s'`;

const dayPlay: SchemaNode = {
  type: 'Column',
  props: { gap: '0', width: '100%', borderTop: '1px solid border' },
  children: [
    {
      type: '$each',
      props: { items: { $: DAY_RUNS }, as: 'run' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'bare',
            width: '100%',
            ax: 'stretch',
            onClick: goTo('~/zome', '{ id: first(run.items).id }'),
            label: { $: `(${FLOW}) + ', ' + count(run.items) + ' zomes'` },
          },
          children: [
            {
              type: 'Column',
              props: { gap: '2px', py: '200', px: '300', my: '6px', borderLeft: '4px solid accent', width: '100%' },
              children: [
                // Words and pictures have no length: a run of only them is put in, not played.
                text([{ $: `run.end > run.start ? (${FLOW}) + ' · ' + (${RUN_LENGTH}) : 'Put in, no length'` }], {
                  fontWeight: '700',
                }),
                {
                  type: 'Row',
                  props: { gap: '4px', ay: 'baseline', wrap: true },
                  children: [
                    clockTime('iso(run.start)'),
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'run.end > run.start' },
                        then: {
                          type: 'Row',
                          props: { gap: '4px', ay: 'baseline' },
                          children: [
                            pencil([' to '], { fontSize: '17px', fontWeight: '400' }),
                            clockTime('iso(run.end)'),
                          ],
                        },
                      },
                    },
                    pencil([{ $: "' · ' + count(run.items) + (count(run.items) == 1 ? ' zome' : ' zomes')" }], {
                      fontSize: '17px',
                      fontWeight: '400',
                    }),
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

/** The words beside the disc, for each level. */
function words(level: Level): SchemaNode[] {
  const dayZomes = mineIn(`time(${DAY}.startIso)`, `time(${DAY}.endIso)`);
  const moments = `round(sum(${dayZomes}.map(z, z.durationMs ?? 0)) / ${MOMENT_MS}, 1)`;
  // Play is counted by length; words and pictures have none, so a day of them says so.
  const summary = `${moments} > 0 ? ${moments} + ' moments played.' : count(${dayZomes}) > 0 ? count(${dayZomes}) + (count(${dayZomes}) == 1 ? ' zome' : ' zomes') + ' put in, nothing with a length.' : 'No play on this day.'`;
  if (level === 'play') {
    return [
      upLink(`${GAME}.name`, toLevel('game', FOCUS)),
      pageTitle([{ $: `${P}.units.play.name ?? 'Day out of time'` }], { fontSize: '44px' }),
      {
        type: 'Row',
        props: { gap: '4px', ay: 'baseline', wrap: true },
        children: [
          {
            type: 'we-timestamp',
            props: {
              // The day's middle, so it is named the same day wherever the page is read.
              value: { $: `iso(time(${DAY}.startIso) + 43200000)` },
              locale: 'en-GB',
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
              fontSize: '17px',
              color: 'text-muted',
            },
          },
          {
            type: '$if',
            props: {
              condition: { $: TODAY_IN_VIEW },
              then: {
                type: 'Row',
                props: { gap: '4px', ay: 'baseline' },
                children: [
                  pencil([{ $: `' · ' + (${N}.units.move.name ?? '') + ' · '` }], { fontSize: '17px' }),
                  clockTime(NOW),
                ],
              },
            },
          },
        ],
      },
      pencil([{ $: `calendarGloss({ calendar: ${CAL}, unit: 'play', index: ${P}.units.play.index })` }]),
      text([{ $: summary }], { fontWeight: '700' }),
      dayPlay,
    ];
  }
  if (level === 'game') {
    const spins = `calendarBoundaries({ calendar: ${CAL}, unit: 'spin', from: ${GAME}.startIso, to: ${GAME}.endIso }).filter(s, !s.rest && s.start <= ${NOW_MS})`;
    const played = `${spins}.filter(s, count(${mineIn('s.start', 's.end')}) > 0)`;
    return [
      upLink("'Your life'", toLevel('life')),
      pageTitle([{ $: `${GAME}.name` }], { fontSize: '44px' }),
      {
        type: 'Row',
        props: { gap: '4px', ay: 'baseline', wrap: true },
        children: [
          {
            type: 'we-timestamp',
            props: {
              value: { $: `iso(time(${GAME}.startIso) + 864e7)` },
              locale: 'en-GB',
              year: 'numeric',
              fontSize: '17px',
              color: 'text-muted',
            },
          },
          {
            type: '$if',
            props: {
              condition: { $: `${N}.units.game.index == ${GAME}.index` },
              then: pencil([{ $: `' · ' + ${N}.units.spin.name + ' · ' + ${N}.units.play.name` }], {
                fontSize: '17px',
              }),
            },
          },
        ],
      },
      pencil([{ $: `calendarGloss({ calendar: ${CAL}, unit: 'game', index: ${GAME}.index })` }]),
      text([{ $: `'Play in ' + count(${played}) + ' of ' + count(${spins}) + ' Spins. Tap a Spin for its days.'` }], {
        fontWeight: '700',
      }),
    ];
  }
  const games = `calendarBoundaries({ calendar: ${lifeCalendar(BIRTH)}, unit: 'game', from: ${BIRTH}, to: ${NOW} })`;
  const played = `${games}.filter(g, count(${mineIn('g.start', 'g.end')}) > 0)`;
  return [
    pencil(['The whole of it'], { fontSize: '17px' }),
    pageTitle(['Your life'], { fontSize: '44px' }),
    pencil([{ $: `'Game ' + ${LIFE_INDEX} + ' of 90'` }], { fontSize: '17px' }),
    pencil(['A Game is a year of the tale; a life is 90 of them.']),
    text(
      [{ $: `'Play in ' + count(${played}) + (count(${played}) == 1 ? ' Game' : ' Games') + ' of your life so far.'` }],
      {
        fontWeight: '700',
      },
    ),
    {
      type: 'we-button',
      props: { variant: 'bare', alignSelf: 'start', onClick: { $setLocal: 'birth', value: '' } },
      children: [text(['Forget my birth date'], { textDecoration: 'underline', fontWeight: '400' })],
    },
  ];
}

/** Asked before the life level is drawn: a date kept on this page only. */
const askBirth: SchemaNode = {
  type: 'Column',
  props: { gap: '300', maxWidth: MEASURE },
  children: [
    pageTitle(['Your life']),
    pencil(['Your life is ninety Games from the day you were born. Say when that was; it stays on this page.'], {
      fontSize: '17px',
    }),
    {
      type: 'we-form-field',
      props: { label: 'Born on', width: '16rem' },
      children: [
        {
          type: 'we-input',
          props: {
            type: 'date',
            value: { $: 'local.birthDraft' },
            onInput: { $setLocal: 'birthDraft', value: { $: 'event.detail' } },
          },
        },
      ],
    },
    {
      type: 'we-button',
      props: {
        variant: 'outline',
        size: 'lg',
        alignSelf: 'start',
        onClick: { $setLocal: 'birth', value: { $: 'local.birthDraft' } },
      },
      children: ['Show my life'],
    },
  ],
};

/** ‹ [Play 11] › — the level's name between a step back and a step on, the step on gone in the future. */
function pager(level: Level): SchemaNode | null {
  if (level === 'life') return null;
  const unit = level === 'play' ? DAY : GAME;
  const halfway = level === 'play' ? 43_200_000 : 864e5 * 10;
  const label = level === 'play' ? `${P}.units.play.name ?? 'Day out of time'` : `${GAME}.name`;
  const round = (glyph: string, onClick: SchemaProp[], disabled: string, label: string): SchemaNode => ({
    type: 'we-button',
    props: {
      variant: 'outline',
      size: 'sm',
      label,
      onClick,
      disabled: { $: disabled },
      width: '40px',
      height: '40px',
      p: '0',
    },
    children: [glyph],
  });
  return {
    type: 'Row',
    props: { gap: '200', ax: 'center', ay: 'center', width: '100%' },
    children: [
      round(
        '‹',
        toLevel(level, `iso(time(${unit}.startIso) - ${halfway})`),
        level === 'game' ? `${GAME}.index <= 1` : 'false',
        'Earlier',
      ),
      {
        type: 'we-text',
        props: { fontSize: '15px', fontWeight: '800', px: '18px', py: '9px', r: 'pill', border: '2px dashed text' },
        children: [{ $: label }],
      },
      round('›', toLevel(level, `iso(time(${unit}.endIso) + ${halfway})`), `time(${unit}.endIso) > ${NOW_MS}`, 'Later'),
    ],
  };
}

/** One level's page: the disc and its pager, the words beside. */
function levelPage(level: Level): SchemaNode {
  const beneath = BENEATH[level];
  const disc = mementer(level, {
    focus: FOCUS,
    birth: BIRTH,
    onStem: toLevel(null),
    ...(beneath
      ? {
          onCentre: toLevel(
            beneath,
            level === 'life'
              ? NOW
              : `(${N}.units.game.index == ${GAME}.index ? ${NOW} : iso(time(${GAME}.startIso) + 1))`,
          ),
        }
      : {}),
    ...(level === 'game'
      ? { onWedge: goTo('~/spin', `{ game: '' + ${GAME}.index, spin: event.rest ? 'out' : '' + event.index }`) }
      : level === 'life'
        ? { onWedge: { $setLocal: 'picked', value: { $: 'event' } } }
        : { onWedge: { $setLocal: 'picked', value: { $: 'event' } } }),
  });
  const picked: SchemaNode = withValue('local.picked', 'pk', {
    type: 'Column',
    props: { gap: '200', width: '100%', pt: '200', borderTop: '1px solid border' },
    children: [
      text([{ $: level === 'life' ? "pk.name + ' of your life'" : 'pk.name' }], { fontWeight: '700' }),
      {
        type: '$each',
        props: { items: { $: mineIn('pk.start', 'pk.end') }, as: 'kz' },
        children: [
          {
            type: 'we-button',
            props: { variant: 'bare', alignSelf: 'start', onClick: goTo('~/zome', '{ id: kz.id }') },
            children: [text([{ $: 'kz.title' }], { textDecoration: 'underline' })],
          },
        ],
      },
      {
        type: '$if',
        props: { condition: { $: `count(${mineIn('pk.start', 'pk.end')}) == 0` }, then: pencil(['No play in it.']) },
      },
    ],
  });
  // The first four lines of each level are its heading: the way up, its name, its date, its gloss.
  const said = words(level);
  const head: SchemaNode = {
    type: 'Column',
    props: { gap: '300', minWidth: '0', width: '100%' },
    children: said.slice(0, 4),
  };
  return {
    type: 'Grid',
    props: {
      template: { $: `${WIDE_SURFACE} ? 'minmax(0, 1.1fr) minmax(0, 1fr)' : '1fr'` },
      gap: { $: `${WIDE_SURFACE} ? '4rem' : '1.5rem'` },
      ay: 'start',
      width: '100%',
    },
    children: [
      // On a phone the page's name and date come before the disc, as a heading should.
      { type: '$if', props: { condition: { $: `!${WIDE_SURFACE}` }, then: head } },
      {
        type: 'Column',
        props: { gap: '300', ax: 'center', width: '100%', maxWidth: '36rem', mx: 'auto' },
        children: [disc, ...(pager(level) ? [pager(level) as SchemaNode] : [])],
      },
      {
        type: 'Column',
        props: { gap: '300', minWidth: '0', maxWidth: '31rem' },
        children: [
          { type: '$if', props: { condition: { $: WIDE_SURFACE }, then: head } },
          ...said.slice(4),
          picked,
          legend,
          pencil([EXPLAINER], { maxWidth: '20rem', lineHeight: '1.45' }),
        ],
      },
    ],
  };
}

export const mementerView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive-mementer',
  meta: {
    name: 'Mementer',
    description: 'Where today sits in Mementer time: the day, the Game and your life as rings that fill with play',
    icon: 'clock-countdown',
    role: 'view',
    segment: 'mementer',
    requires: {
      catalogs: { core: '^1' },
      functions: ['calendar'],
      modules: ['vis'],
      contracts: { navigation: '^0.5', 'view-state': '^0.4', 'space-settings': '^0.6', identity: '^0.5' },
    },
  },
  type: 'Column',
  props: { width: '100%' },
  $queries: { zomes: ZOMES_QUERY },
  $localState: {
    // The life level counts from a birth date. Kept on this page only, never written to the space;
    // the sample starts with one so the level can be seen.
    birth: { type: 'string', initial: '1988-02-11' },
    birthDraft: { type: 'string', initial: '' },
    picked: { type: 'object', initial: null },
  },
  children: [
    {
      type: 'Column',
      props: { width: '100%', maxWidth: WIDE, mx: 'auto', px: GUTTER, pt: '300', pb: '1000' },
      children: [
        withValue(
          placeOf(FOCUS),
          P,
          withValue(placeOf(NOW), N, {
            type: '$if',
            props: {
              condition: { $: `${LEVEL} == 'life'` },
              then: { type: '$if', props: { condition: { $: BIRTH }, then: levelPage('life'), else: askBirth } },
              else: {
                type: '$if',
                props: { condition: { $: `${LEVEL} == 'game'` }, then: levelPage('game'), else: levelPage('play') },
              },
            },
          }),
        ),
      ],
    },
  ],
};
