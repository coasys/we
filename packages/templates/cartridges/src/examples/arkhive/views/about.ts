/**
 * About (`/story`): what Arkhive is, for anyone who opens the tale, signed in or not. A section for
 * each thing a player meets (zomes, the tale and its tellers, answers and asks, rounds, cards, the
 * Mementer), then Mementer time as a table drawn from the space's own calendar, so a tale kept in
 * another calendar explains that one.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { CAL } from '../mementer.ts';
import { goTo, GUTTER, pencil } from '../ui.ts';
import { TALE_GAMES } from './tale.ts';

const NAME = "(spaceSettings.currentSpace.name ?? 'this tale')";
const MEASURE = '24.5rem';

const SECTIONS: Array<[string, string]> = [
  [
    'Zomes',
    'A zome is one moment you put in: a voice recording, a short film, a photograph or a few words, with when and where it happened and your own description of what it holds. You make it, name it, and offer it to the tale.',
  ],
  [
    'The tale and its tellers',
    'The tale is the shared timeline the zomes make together. Tellers look after it: they take in what is offered, return what does not fit yet, and can take something down if someone withdraws consent. Once a zome is in the tale it is not changed, so the tale stays as it was told; a change somebody asks for goes to a teller first.',
  ],
  [
    'Answers and asks',
    'Some zomes can be answered: your answer is linked to it and shown on its card as a stamp. An ask is a zome that invites answers, on a topic, at a set length, in a given kind, until a date. Answers to an open ask can always be offered to the tale.',
  ],
  [
    'Rounds',
    'A round is a conversation recorded on one phone in the middle of the table, turn by turn, with a bell between turns and a moment of stillness before and after. It goes into the tale as one thread.',
  ],
  [
    'Cards',
    'Cards are physical, DIN-shaped, and each has a job in every corner: where it stands, what it holds, what it answers, who made it. Some are numbered in an edition; some are blank until somebody fills one. Each face opens its own zomes.',
  ],
  [
    'Your Mementer',
    'Your Mementer is your own clock. It fills only with what you actually played: your zomes for their length. Sand is time passed, green is play, and the part you are in now is outlined in blue. Each level holds the one beneath it: your life holds this Game, the Game holds the day, and the day holds this moment.',
  ],
];

const section = ([title, body]: [string, string]): SchemaNode => ({
  type: 'Column',
  props: { gap: '300', width: '100%', maxWidth: MEASURE, pt: '700' },
  children: [
    {
      type: 'we-text',
      props: { tag: 'h2', fontSize: '19px', fontWeight: '800', fontStretch: '110%' },
      children: [title],
    },
    { type: 'we-text', props: { fontSize: '16px', lineHeight: '1.55' }, children: [body] },
  ],
});

const cell = (children: unknown[], props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-text',
  props: { fontSize: '14px', lineHeight: '1.4', py: '10px', borderTop: '1px solid border', ...props },
  children: children as SchemaNode['children'],
});

/** One row of the time table per unit and group of the calendar, each with what it is made of. */
const UNITS = `${CAL}.units`;
const madeOf = (u: string) => {
  const next = `${UNITS}[indexOf(${UNITS}, ${u}) + 1]`;
  return `(${u}.count && ${next} ? ${u}.count + ' ' + ${next}.many + (${u}.rest ? ', then the ' + ${u}.rest.many : '') : '')`;
};

const table: SchemaNode = {
  type: 'Grid',
  props: {
    template: '6.5rem 8.5rem minmax(0, 1fr)',
    width: '100%',
    pt: '400',
    gap: '0',
    borderBottom: '1px solid border',
  },
  children: [
    cell(['Unit'], { fontWeight: '700', borderTop: '0' }),
    cell(['Length'], { fontWeight: '700', borderTop: '0' }),
    cell(['Made of'], { fontWeight: '700', borderTop: '0' }),
    {
      type: '$each',
      props: { items: { $: UNITS }, as: 'u' },
      children: [cell([{ $: 'u.one' }], { fontWeight: '700' }), cell([{ $: 'u.plain' }]), cell([{ $: madeOf('u') }])],
    },
    {
      type: '$each',
      props: { items: { $: `${CAL}.groups ?? []` }, as: 'g' },
      children: [
        cell([{ $: 'g.one' }], { fontWeight: '700' }),
        cell([{ $: 'g.plain' }]),
        cell([{ $: `'A group of ' + g.size + ' ' + (${UNITS}.find(u, u.id == g.of).many ?? g.of)` }]),
      ],
    },
  ],
};

export const aboutView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive-story',
  meta: {
    name: 'About',
    description: 'What Arkhive is: zomes, the tale and its tellers, rounds, cards, the Mementer and its time',
    icon: 'info',
    role: 'view',
    segment: 'story',
    requires: {
      catalogs: { core: '^1' },
      contracts: { navigation: '^0.5', 'view-state': '^0.3', 'space-settings': '^0.5' },
    },
  },
  type: 'Column',
  props: { width: '100%' },
  children: [
    {
      type: 'Column',
      props: {
        width: '100%',
        maxWidth: `calc(34rem + 2 * ${GUTTER})`,
        mx: 'auto',
        px: GUTTER,
        pt: '300',
        pb: '1000',
        gap: '0',
      },
      children: [
        {
          type: 'we-button',
          props: { variant: 'bare', onClick: goTo('~/tale'), alignSelf: 'start' },
          children: [pencil(['‹ Tale'], { tag: 'span', fontSize: '17px', fontWeight: '700' })],
        },
        {
          type: 'we-text',
          props: {
            variant: 'heading-xl',
            tag: 'h1',
            fontSize: 'clamp(30px, 6vw, 40px)',
            fontStretch: '118%',
            pt: '200',
          },
          children: ['What is Arkhive?'],
        },
        pencil(
          [
            {
              $: `'Arkhive holds ' + ${NAME} + ': a shared record of its years, told in moments by the people who lived them.'`,
            },
          ],
          { fontSize: '16px', lineHeight: '1.55', maxWidth: MEASURE, pt: '200' },
        ),
        ...SECTIONS.map(section),
        section([
          'Mementer time',
          'Arkhive counts time in Mementer units, alongside the ordinary calendar. They run on standard time all year.',
        ]),
        table,
        {
          type: 'we-text',
          props: { fontSize: '16px', lineHeight: '1.55', maxWidth: MEASURE, pt: '400' },
          children: [
            { $: `${NAME} + ' has ${TALE_GAMES} Games, the first beginning '` },
            {
              type: 'we-timestamp',
              props: {
                value: { $: `${CAL}.epoch + 'T12:00:00+01:00'` },
                locale: 'en-GB',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              },
            },
            '.',
          ],
        },
      ],
    },
  ],
};
