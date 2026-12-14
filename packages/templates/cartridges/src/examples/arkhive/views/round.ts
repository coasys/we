/**
 * A round: a game of turns, played and kept in the tale as one thread. The round's name, when it was
 * played, the seed it answers, who played and who hosted, then the string: every turn in order, each
 * with its player, its length and a player to hear it.
 *
 * `?id=<round id>`.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { chip, goTo, GUTTER, icon, MEASURE, pencil } from '../ui.ts';
import { duration, firstName, shown, Z, ZOMES_QUERY } from '../zomes.ts';

const R = 'round';
const ROUND = 'local.rounds.find(r, r.id == navigation.params.id)';
const TURNS = 'turns';
const TURNS_EXPR = `sortBy(${Z}.filter(z, (z.round.id ?? z.round) == ${R}.id && ${shown('z')}), 'turnNo', 'asc')`;
const SEED = `${Z}.find(z, z.id == (${R}.seed.id ?? ${R}.seed))`;
const PLAYERS = `distinct(${TURNS}.map(t, ${firstName('t.author')}))`;

/** A turn on the string: its number, who and how long, and a player to hear it. */
const turn = (t: string): SchemaNode => ({
  type: 'Column',
  props: { gap: '200', width: '100%' },
  children: [
    {
      type: 'Row',
      props: { gap: '300', ay: 'baseline' },
      children: [
        {
          type: 'we-text',
          props: {
            tag: 'span',
            fontSize: '15px',
            fontWeight: '800',
            color: 'blue',
            fontStretch: '125%',
            width: '1rem',
          },
          children: [{ $: `'' + ${t}.turnNo` }],
        },
        {
          type: 'we-text',
          props: { tag: 'span', fontSize: '16px', fontWeight: '700' },
          children: [{ $: `${firstName(`${t}.author`)} + ', ' + ${duration(`${t}.durationMs ?? 0`)}` }],
        },
      ],
    },
    {
      type: 'Row',
      props: { gap: '300', ay: 'center', width: '100%', pl: 'calc(1rem + 12px)' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'bare',
            label: { $: `local.playing == ${t}.id ? 'Stop' : 'Play'` },
            onClick: { $setLocal: 'playing', value: { $: `local.playing == ${t}.id ? '' : ${t}.id` } },
            width: '48px',
            height: '48px',
            r: 'full',
            bg: 'accent',
            ax: 'center',
            ay: 'center',
            flex: '0 0 auto',
          },
          children: [
            icon('play', { weight: 'fill', color: 'text', name: { $: `local.playing == ${t}.id ? 'stop' : 'play'` } }),
          ],
        },
        {
          type: 'Column',
          props: { flex: '1 1 0', gap: '4px', minWidth: '0' },
          children: [
            {
              type: 'we-shape',
              props: {
                viewBox: '0 0 100 10',
                fit: 'stretch',
                width: '100%',
                height: '40px',
                marks: [
                  { d: 'M0 5H100', stroke: 'text', strokeWidth: 0.25, dash: '0.4 0.4' },
                  {
                    d: 'M19.5 0V10M20.3 0V10M39 1V9M58.5 0V10M59.3 0V10M78 1V9M97.5 0V10M98.3 0V10',
                    stroke: 'text',
                    strokeWidth: 0.35,
                  },
                ],
              },
            },
            pencil([{ $: `'0:00 / ' + ${duration(`${t}.durationMs ?? 0`)}` }], { fontSize: '13px' }),
          ],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: `local.playing == ${t}.id && ${t}.voice.audioUrl` },
        then: { type: 'we-audio', props: { src: { $: `${t}.voice.audioUrl` }, autoplay: true } },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: `local.playing == ${t}.id && ${t}.kind == 'words'` },
        then: pencil([{ $: `${t}.written ?? ''` }], { fontSize: '16px', color: 'text', pl: 'calc(1rem + 12px)' }),
      },
    },
  ],
});

export const roundView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive-round',
  meta: {
    name: 'A round',
    description: 'A game of turns, kept in the tale as one thread: who played and every turn in order',
    icon: 'arrows-clockwise',
    role: 'view',
    segment: 'round',
    requires: {
      catalogs: { core: '^1' },
      contracts: { navigation: '^0.5', 'view-state': '^0.3', identity: '^0.5', workflows: '^0.3' },
    },
  },
  type: 'Column',
  props: { width: '100%' },
  $queries: {
    zomes: ZOMES_QUERY,
    rounds: { entity: 'Round', include: { seed: true }, limit: 200 },
  },
  $localState: { playing: { type: 'string', initial: '' }, codes: { type: 'boolean', initial: false } },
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
        gap: '500',
      },
      children: [
        {
          type: 'we-button',
          props: { variant: 'bare', onClick: goTo('~/mine'), alignSelf: 'start' },
          children: [pencil(['‹ Mine'], { tag: 'span', fontSize: '17px', fontWeight: '700' })],
        },
        {
          type: '$if',
          props: {
            condition: { $: `!${ROUND}` },
            then: pencil(['This round is not in the tale.'], { fontSize: '17px' }),
          },
        },
        {
          type: '$each',
          props: { items: { $: `[${ROUND}].filter(x, x)` }, as: R },
          children: [
            {
              type: '$each',
              props: { items: { $: `[${TURNS_EXPR}]` }, as: TURNS },
              children: [
                {
                  type: 'Column',
                  props: { gap: '400', width: '100%' },
                  children: [
                    {
                      type: 'Column',
                      props: { gap: '200', width: '100%' },
                      children: [
                        pencil(
                          [
                            'A round, played ',
                            {
                              type: 'we-timestamp',
                              props: {
                                value: { $: `${R}.playedAt ?? ${R}.createdAt` },
                                locale: 'en-GB',
                                weekday: 'long',
                                day: 'numeric',
                                month: 'long',
                                year: 'numeric',
                              },
                            },
                          ],
                          { fontSize: '14px' },
                        ),
                        {
                          type: 'we-text',
                          props: {
                            variant: 'heading-xl',
                            tag: 'h1',
                            fontSize: 'clamp(28px, 6vw, 40px)',
                            fontStretch: '118%',
                            lineHeight: '1.02',
                          },
                          children: [{ $: `${R}.name` }],
                        },
                      ],
                    },
                    {
                      type: '$if',
                      props: {
                        condition: { $: SEED },
                        then: { type: 'we-text', props: { fontSize: '17px' }, children: [{ $: `${SEED}.title` }] },
                      },
                    },
                    {
                      type: 'Row',
                      props: { gap: '200', ay: 'center', wrap: true },
                      children: [
                        pencil([{ $: `join(${PLAYERS}, ', ') + '. Hosted by ' + ${firstName(`${R}.author`)} + '.'` }], {
                          fontSize: '16px',
                        }),
                        chip(['In the tale'], 'done'),
                      ],
                    },
                    {
                      type: 'we-text',
                      props: { fontSize: '16px', fontWeight: '700' },
                      children: ['In the tale, as one thread.'],
                    },
                    {
                      type: 'we-text',
                      props: { tag: 'h2', fontSize: '18px', fontWeight: '700', pt: '500' },
                      children: ['The string'],
                    },
                    {
                      type: 'Column',
                      props: { gap: '500', width: '100%', pl: '300', py: '200', borderLeft: '3px solid accent' },
                      children: [{ type: '$each', props: { items: { $: TURNS }, as: 't' }, children: [turn('t')] }],
                    },
                    {
                      type: 'we-button',
                      props: {
                        variant: 'bare',
                        alignSelf: 'start',
                        onClick: { $setLocal: 'codes', value: { $: '!local.codes' } },
                      },
                      children: [
                        {
                          type: 'we-text',
                          props: { tag: 'span', fontSize: '16px', fontWeight: '700' },
                          children: [{ $: `(local.codes ? '▾ ' : '▸ ') + 'Codes for guests to claim their turns'` }],
                        },
                      ],
                    },
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'local.codes' },
                        then: pencil(['Every turn in this round is claimed: there are no codes waiting.'], {
                          fontSize: '15px',
                        }),
                      },
                    },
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
