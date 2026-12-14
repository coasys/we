/**
 * Years: the whole tale as a table of piles, one per Game (a Mementer year), each holding the zomes
 * put in during it. Pressing a pile opens the Game (`/game?year=`).
 */
import type { TemplateSchema } from '@we/schema-shared';

import { CAL } from '../mementer.ts';
import { bind, pile, SEEN, SEEN_EXPR, stretches } from '../piles.ts';
import { goTo, GUTTER, pageTitle, pencil, WIDE } from '../ui.ts';
import { WIDE_SURFACE, ZOMES_QUERY } from '../zomes.ts';
import { TALE_GAMES } from './tale.ts';

const END_ISO = `calendarSpan({ calendar: ${CAL}, position: { game: ${TALE_GAMES} } }).endIso`;
const YEAR_OF = (g: string) => `first(split(iso(${g}.start + 15552000000), '-'))`;

export const yearsView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive-years',
  meta: {
    name: 'Years',
    description: 'The tale as a table of piles, one per Game',
    icon: 'squares-four',
    role: 'view',
    segment: 'years',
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
      props: { width: '100%', maxWidth: WIDE, mx: 'auto', px: GUTTER, pt: '300', pb: '1000', gap: '600' },
      children: [
        {
          type: 'we-button',
          props: { variant: 'bare', onClick: goTo('~/tale'), alignSelf: 'start' },
          children: [pencil(['‹ Tale'], { tag: 'span', fontSize: '17px', fontWeight: '700' })],
        },
        pageTitle(['Years']),
        bind(SEEN_EXPR, SEEN, {
          type: 'Grid',
          props: {
            template: { $: `${WIDE_SURFACE} ? 'repeat(6, minmax(0, 1fr))' : 'repeat(3, minmax(0, 1fr))'` },
            gap: { $: `${WIDE_SURFACE} ? '2.5rem 2rem' : '2rem 1.25rem'` },
            width: '100%',
            maxWidth: '60rem',
          },
          children: [
            {
              type: '$each',
              props: {
                items: { $: stretches('game', `${CAL}.epoch + 'T00:00:00+01:00'`, END_ISO) + '.filter(g, !g.rest)' },
                as: 'g',
              },
              children: [
                pile({
                  unit: 'g',
                  onClick: goTo('~/game', `{ year: ${YEAR_OF('g')} * 1 }`),
                  label: [{ $: 'g.name' }],
                  sub: [{ $: YEAR_OF('g') }],
                }),
              ],
            },
          ],
        }),
      ],
    },
  ],
};
