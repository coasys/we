/**
 * A Spin: one Spin of a Game as a table of its 28 days, each a small pile of what was put in that
 * day, and under it the chosen day's zomes as cards. The Days out of time are a Spin of their own
 * here (`spin=out`). Earlier and Later step to the Spin either side, across Games.
 *
 * `?game=6&spin=13`. The day shown first is the last one with anything in it.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { CAL } from '../mementer.ts';
import { bind, pile, SEEN, SEEN_EXPR, stretches, tableHead, zomesIn } from '../piles.ts';
import { goTo, GUTTER, MEASURE, pencil } from '../ui.ts';
import { cardItem, endLine, when, WIDE_SURFACE, withValue, ZOMES_QUERY } from '../zomes.ts';

const G = '(navigation.params.game ? navigation.params.game * 1 : 1)';
const OUT = "navigation.params.spin == 'out'";
const GAME_SPAN = `calendarSpan({ calendar: ${CAL}, position: { game: ${G} } })`;
const S = 'stretch';
const STRETCH = `${stretches('spin', `${GAME_SPAN}.startIso`, `${GAME_SPAN}.endIso`)}.find(s, ${OUT} ? s.rest : !s.rest && s.index == navigation.params.spin * 1)`;
const DAYS = 'days';
const LIT = 'lit';
const CHOSEN = `(local.day ?? (last(${LIT}) ?? { index: 0 }).index)`;
const DAY = 'day';

/** The Spin either side, as the address of its page. */
const stepTo = (at: string) => {
  const p = `calendarPlace({ calendar: ${CAL}, at: iso(${at}) })`;
  return goTo('~/spin', `{ game: ${p}.units.game.index, spin: ${p}.rest ? 'out' : ${p}.units.spin.index }`);
};

const dayPile = (d: string): SchemaNode =>
  pile({
    unit: d,
    compact: true,
    chosen: `${d}.index == ${CHOSEN}`,
    onClick: [{ $setLocal: 'day', value: { $: `${d}.index` } }],
    label: [{ $: `'' + ${d}.index` }],
  });

export const spinView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive-spin',
  meta: {
    name: 'A Spin',
    description: 'One Spin as a table of its days, each a pile, and the chosen day’s zomes',
    icon: 'circle-dashed',
    role: 'view',
    segment: 'spin',
    requires: {
      catalogs: { core: '^1' },
      functions: ['calendar'],
      contracts: {
        navigation: '^0.5',
        'view-state': '^0.3',
        'space-settings': '^0.5',
        identity: '^0.5',
        workflows: '^0.3',
      },
    },
  },
  type: 'Column',
  props: { width: '100%' },
  $queries: { zomes: ZOMES_QUERY },
  $localState: { day: { type: 'number', initial: null } },
  children: [
    {
      type: 'Column',
      props: {
        width: '100%',
        maxWidth: `calc(${MEASURE} + 2 * ${GUTTER})`,
        mx: 'auto',
        px: GUTTER,
        pt: '300',
        pb: '1000',
        gap: '600',
      },
      children: [
        bind(
          SEEN_EXPR,
          SEEN,
          withValue(
            STRETCH,
            S,
            bind(
              stretches('play', `${S}.startIso`, `${S}.endIso`),
              DAYS,
              bind(`${DAYS}.filter(d, count(${zomesIn('d')}) > 0)`, LIT, {
                type: 'Column',
                props: { gap: '600', width: '100%' },
                children: [
                  tableHead({
                    back: {
                      label: { $: `'Game ' + ${G}` },
                      onClick: goTo('~/game', `{ year: first(split(iso(${S}.start + 864e5), '-')) * 1 }`),
                    },
                    size: 'l',
                    title: [{ $: `'Game ' + ${G} + ', ' + (${S}.rest ? 'Days out of time' : ${S}.name)` }],
                    links: [
                      {
                        label: 'Earlier',
                        onClick: stepTo(`${S}.start - 43200000`),
                        when: `!(${G} == 1 && ${S}.index == 1 && !${S}.rest)`,
                      },
                      { label: 'Later', onClick: stepTo(`${S}.end + 43200000`) },
                    ],
                  }),
                  {
                    type: 'Grid',
                    props: {
                      template: 'repeat(7, minmax(0, 1fr))',
                      gap: { $: `${WIDE_SURFACE} ? '20px 16px' : '16px 10px'` },
                      width: '100%',
                      pt: '200',
                    },
                    children: [{ type: '$each', props: { items: { $: DAYS }, as: 'd' }, children: [dayPile('d')] }],
                  },
                  withValue(`${DAYS}.find(d, d.index == ${CHOSEN})`, DAY, {
                    type: 'Column',
                    props: { gap: '300', width: '100%', pt: '500' },
                    children: [
                      pencil(
                        [
                          { $: `(${S}.rest ? 'Day out of time ' : 'Play ') + ${DAY}.index + ', '` },
                          {
                            type: 'we-timestamp',
                            props: {
                              value: { $: `iso(${DAY}.start + 43200000)` },
                              locale: 'en-GB',
                              weekday: 'long',
                              day: 'numeric',
                              month: 'long',
                              year: 'numeric',
                            },
                          },
                        ],
                        { fontSize: '15px', fontWeight: '700' },
                      ),
                      {
                        type: 'Grid',
                        props: {
                          template: {
                            $: `${WIDE_SURFACE} ? 'repeat(3, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))'`,
                          },
                          gap: '400',
                          width: '100%',
                        },
                        children: [
                          {
                            type: '$each',
                            props: { items: { $: zomesIn(DAY) }, as: 'z' },
                            children: [
                              cardItem('z', {
                                why: `'Move ' + calendarPlace({ calendar: ${CAL}, at: ${when('z')} }).units.move.index`,
                              }),
                            ],
                          },
                        ],
                      },
                      {
                        type: '$if',
                        props: {
                          condition: { $: `count(${zomesIn(DAY)}) == 0` },
                          then: pencil(['Nothing was put in on this day.'], { fontSize: '17px' }),
                        },
                      },
                    ],
                  }),
                  endLine('That’s everything from this stretch of the tale.'),
                ],
              }),
            ),
          ),
        ),
      ],
    },
  ],
};
