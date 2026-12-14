/**
 * A Game: one Mementer Game (a year) as a table of piles, its twelve Spins laid out by Wheel and the
 * Festival after them: the Festival Spin and the Days out of time. Each pile holds the zomes put in
 * during that stretch; pressing one opens the Spin (`/spin?game=&spin=`).
 *
 * `?year=2025` picks the Game the middle of that year falls in; without it, the Game of now.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { CAL, NOW } from '../mementer.ts';
import { bind, dayRange, pile, PILE_META, SEEN, SEEN_EXPR, stretches, tableHead } from '../piles.ts';
import { goTo, GUTTER, pencil, WIDE } from '../ui.ts';
import { WIDE_SURFACE, ZOMES_QUERY } from '../zomes.ts';

/** The year asked for, as a number: the one in the address, else now's. */
export const YEAR = `(navigation.params.year ? navigation.params.year * 1 : first(split(${NOW}, '-')) * 1)`;
const GAME_OF_YEAR = `calendarPlace({ calendar: ${CAL}, at: ${YEAR} + '-07-01T12:00:00+01:00' }).units.game`;
const G = 'game';
const ROWS = 'spins';

const pileOf = (s: string): SchemaNode =>
  pile({
    unit: s,
    onClick: goTo('~/spin', `{ game: ${G}.index, spin: ${s}.rest ? 'out' : ${s}.index }`),
    label: [{ $: `${s}.rest ? 'Days out of time' : ${s}.name` }],
    sub: {
      type: '$if',
      props: {
        condition: { $: `${s}.end - ${s}.start > 90000000` },
        then: pencil(dayRange(s), PILE_META),
        else: pencil(
          [
            {
              type: 'we-timestamp',
              props: { value: { $: `iso(${s}.start + 43200000)` }, locale: 'en-GB', day: 'numeric', month: 'long' },
            },
          ],
          PILE_META,
        ),
      },
    },
  });

const table = (items: string, label: SchemaNode): SchemaNode => ({
  type: 'Column',
  props: { gap: '300', width: '100%' },
  children: [
    label,
    {
      type: 'Grid',
      props: {
        template: { $: `${WIDE_SURFACE} ? 'repeat(3, 72px)' : 'repeat(3, minmax(0, 1fr))'` },
        gap: '18px',
        width: '100%',
      },
      children: [{ type: '$each', props: { items: { $: items }, as: 's' }, children: [pileOf('s')] }],
    },
  ],
});

const wheel = (w: number): SchemaNode =>
  table(
    `${ROWS}.filter(s, !s.rest && s.index > ${3 * (w - 1)} && s.index <= ${3 * w})`,
    pencil([`Wheel ${w}`], { fontSize: '15px', fontWeight: '700' }),
  );

export const gameView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive-game',
  meta: {
    name: 'A Game',
    description: 'One Mementer Game as a table of piles: its Spins by Wheel, then the Festival',
    icon: 'circles-three',
    role: 'view',
    segment: 'game',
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
  children: [
    {
      type: 'Column',
      props: { width: '100%', maxWidth: WIDE, mx: 'auto', px: GUTTER, pt: '300', pb: '1000', gap: '700' },
      children: [
        bind(
          SEEN_EXPR,
          SEEN,
          bind(
            GAME_OF_YEAR,
            G,
            bind(stretches('spin', `${G}.startIso`, `${G}.endIso`), ROWS, {
              type: 'Column',
              props: { gap: '700', width: '100%' },
              children: [
                tableHead({
                  back: { label: 'Years', onClick: goTo('~/years') },
                  title: [{ $: `${G}.name ?? 'Game'` }],
                  note: [{ $: `'' + ${YEAR}` }],
                  links: [
                    {
                      label: { $: `'Game ' + (${G}.index - 1)` },
                      onClick: goTo('~/game', `{ year: ${YEAR} - 1 }`),
                      when: `${G}.index > 1`,
                    },
                    { label: { $: `'Game ' + (${G}.index + 1)` }, onClick: goTo('~/game', `{ year: ${YEAR} + 1 }`) },
                  ],
                }),
                {
                  type: 'Grid',
                  props: {
                    template: { $: `${WIDE_SURFACE} ? 'repeat(4, minmax(0, 1fr))' : '1fr'` },
                    gap: { $: `${WIDE_SURFACE} ? '2rem' : '3rem'` },
                    width: '100%',
                  },
                  children: [1, 2, 3, 4].map(wheel),
                },
                table(`${ROWS}.filter(s, s.rest || s.index == 13)`, {
                  type: 'we-text',
                  props: { fontSize: '15px', fontWeight: '700' },
                  children: ['The Festival'],
                }),
              ],
            }),
          ),
        ),
      ],
    },
  ],
};
