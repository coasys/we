/**
 * The pieces of Arkhive worth taking on their own, each published as a part (`meta.role: 'part'`)
 * with the records it reads and a few rows to be drawn against before anything is installed.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { circumpunct } from './marks.ts';
import { mementer, NOW } from './mementer.ts';
import { withValue, Z, zomeCard, ZOMES_QUERY } from './zomes.ts';

/** A few zomes of the person looking, around one evening, for the Mementer parts to fill with. */
const PLAY_SAMPLE = {
  zomes: [
    { at: '2026-12-13T17:20:00.000Z', ms: 42_000, title: 'Kitchen table, before the show' },
    { at: '2026-12-13T18:05:00.000Z', ms: 150_000, title: 'The courtyard sang' },
    { at: '2026-12-02T20:10:00.000Z', ms: 30_000, title: 'Snow on the canal' },
  ].map((z, i) => ({
    id: `sample-zome-${i}`,
    author: 'did:preview:me',
    kind: 'voice',
    title: z.title,
    eventAt: z.at,
    createdAt: z.at,
    durationMs: z.ms,
  })),
};

/** Two words zomes, one answering the other, for the card part to draw with its answer as a stamp. */
const CARD_SAMPLE = {
  zomes: [
    {
      id: 'sample-card-1',
      author: 'did:preview:me',
      kind: 'words',
      title: 'The courtyard sang',
      written: 'The courtyard sang until the lights came back, and then a little longer.',
      eventAt: '2026-12-13T18:05:00.000Z',
      createdAt: '2026-12-13T18:05:00.000Z',
      responses: ['sample-card-2'],
    },
    {
      id: 'sample-card-2',
      author: 'did:preview:jonas',
      kind: 'words',
      title: 'From the third floor',
      written: 'We heard it from the third floor and opened every window.',
      eventAt: '2026-12-13T19:00:00.000Z',
      createdAt: '2026-12-13T19:00:00.000Z',
    },
  ],
};

const part = (
  id: string,
  name: string,
  description: string,
  kinds: string[],
  sample: Record<string, unknown>,
  node: SchemaNode,
): TemplateSchema & { id: string } =>
  ({
    schemaVersion: 2,
    id: `arkhive-${id}`,
    meta: { name, description, icon: 'puzzle-piece', role: 'part', recordTypes: kinds, sample },
    ...node,
  }) as TemplateSchema & { id: string };

export const arkhiveParts: Array<TemplateSchema & { id: string }> = [
  part(
    'zome-sign',
    'Circumpunct',
    'A ring with a dot at its centre, drawn in the theme’s ink at any size: the sign for putting something in',
    [],
    {},
    { type: 'Column', props: { width: '96px' }, children: [circumpunct()] },
  ),
  part(
    'zome-card',
    'Zome card',
    'The newest zome that answers nothing, drawn as its card: a DIN-shaped face with a job in each corner — where it stands, what it holds, who made it — and its answers nested as stamps, three deep.',
    ['Zome'],
    CARD_SAMPLE,
    {
      type: 'Column',
      props: { width: '100%', maxWidth: '16rem' },
      $queries: { zomes: ZOMES_QUERY },
      children: [
        withValue(
          `first(sortBy(${Z}.filter(z, count(${Z}.filter(o, z.id in (o.responses ?? []))) == 0), 'createdAt', 'desc'))`,
          'zc',
          zomeCard('zc'),
        ),
      ],
    },
  ),
  part(
    'mementer',
    'Mementer',
    'Today in Mementer time: the day’s sixteen Moves as a disc that fills with your play, what has passed in sand, the Move you are in outlined, and the moment at the centre emptying grain by grain. Drawn from the space’s mementer calendar, so a space with a calendar of its own gets its own.',
    ['Zome'],
    PLAY_SAMPLE,
    {
      type: 'Column',
      props: { width: '100%', maxWidth: '28rem' },
      $queries: { zomes: ZOMES_QUERY },
      children: [mementer('play', { focus: NOW })],
    },
  ),
  part(
    'mementer-game',
    'Mementer: the Game',
    'A year of Mementer time: thirteen Spins and the days out of time round today’s disc, the Spins you played in marked green, the one you are in outlined.',
    ['Zome'],
    PLAY_SAMPLE,
    {
      type: 'Column',
      props: { width: '100%', maxWidth: '28rem' },
      $queries: { zomes: ZOMES_QUERY },
      children: [mementer('game', { focus: NOW })],
    },
  ),
  part(
    'corner-mementer',
    'Corner Mementer',
    'The Mementer at its least detail, small enough for a corner: the day’s Movements, what has passed, your play and the Move you are in.',
    ['Zome'],
    PLAY_SAMPLE,
    {
      type: 'Column',
      props: { width: '64px' },
      $queries: { zomes: ZOMES_QUERY },
      children: [mementer('play', { focus: NOW, detail: 1 })],
    },
  ),
];
