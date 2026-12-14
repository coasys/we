/**
 * Today: the date, the one green way to put something in, what is waiting for you, today's hand —
 * nine zomes dealt for this day and this person, the open ask first — the face-down deck to pull
 * three more from, and the way into everything new in the tale (`?new=1`, the same page).
 *
 * The hand is worked out, not stored: asks open to you, answers to your zomes, what is new this
 * week, what happened on this day in an earlier year, and then a deal — the tale's zomes ordered by
 * `hash()` of the zome, the person and the day, so the same person sees the same hand all day and a
 * different one tomorrow, on any screen. Pulls are kept in view state (see the cartridge's notes).
 *
 * Templates have no clock, so "today" is the tale's latest day — the day of the newest zome anybody
 * put in. In a living tale the two are the same day or close to it.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { goTo, page, pencil, sectionHead } from '../ui.ts';
import {
  askLabel,
  askUntil,
  cardItem,
  endLine,
  facedownPile,
  firstName,
  IN_TALE,
  mine,
  standingOf,
  when,
  Z,
  ZOMES_QUERY,
} from '../zomes.ts';

/** The tale's latest day, `YYYY-MM-DD`: a stand-in for today (templates have no clock). */
const TODAY = `first(split(first(sortBy(${Z}, 'createdAt', 'desc')).createdAt ?? '', 'T'))`;
const ME = 'first(identity.ownDids)';
const DAY = 86400000;
const OTHERS = `${IN_TALE}.filter(z, !${mine('z')})`;
const monthDay = (iso: string) => `slice(split(first(split(${iso}, 'T')), '-'), 1, 3)`;

// Each group leaves out the ones before it; `prior` names the ids already taken.
const ASKS = `${OTHERS}.filter(z, z.ask == true && (${askUntil('z')} == '' || time(${askUntil('z')}) >= time(today)))`;
const ANSWERS = (prior: string) =>
  `slice(${OTHERS}.filter(z, !(z.id in ${prior}) && ${Z}.exists(p, ${mine('p')} && z.id in (p.responses ?? []))), 0, 2)`;
const NEW = (prior: string) =>
  `slice(sortBy(${OTHERS}.filter(z, !(z.id in ${prior}) && time(z.createdAt) > time(today) - 7 * ${DAY}), 'createdAt', 'desc'), 0, 3)`;
const THIS_DAY = (prior: string) =>
  `slice(${OTHERS}.filter(z, !(z.id in ${prior}) && ${monthDay(when('z'))} == ${monthDay('today')} && first(split(${when('z')}, '-')) != first(split(today, '-'))), 0, 1)`;
/** The deal: every other zome in the tale, in an order fixed for this person and this day. */
const DEAL = (prior: string) =>
  `sortBy(${OTHERS}.filter(z, !(z.id in ${prior})).map(z, { z: z, k: hash(z.id + ${ME} + today) }), 'k').map(x, x.z)`;

/** A value bound to a name for what is inside, drawn even when it is empty (an empty hand still says so). */
const bind = (expr: string, as: string, ...children: SchemaNode[]): SchemaNode => ({
  type: '$each',
  props: { items: { $: `[${expr}]` }, as },
  children,
});
const withValue = bind;

const HAND_SIZE = 9;
const PULLS_A_DAY = 3;

/** Today's hand, each with the reason it is in it. */
const HAND = [
  `asks.map(z, { z: z, why: 'Asks you' })`,
  `answers.map(z, { z: z, why: 'Answers your zome' })`,
  `fresh.map(z, { z: z, why: 'New in the tale' })`,
  `thisDay.map(z, { z: z, why: 'This day, ' + (round((time(today) - time(${when('z')})) / (365.25 * ${DAY}))) + ' years ago' })`,
].join(', ');
const TAKEN = 'concat(asks.map(z, z.id), answers.map(z, z.id), fresh.map(z, z.id), thisDay.map(z, z.id))';
const DEALT = `concat(${HAND}, slice(deal.filter(z, !(z.id in local.pulled)), 0, max(0, ${HAND_SIZE} - count(${TAKEN}))).map(z, { z: z, why: 'Dealt for today' }), local.pulled.map(id, { z: ${Z}.find(z, z.id == id), why: 'Pulled from the tale' }).filter(x, x.z))`;

const heading = (children: unknown[]): SchemaNode => ({
  type: 'Column',
  props: { gap: '0', width: '100%' },
  children: [
    {
      type: 'we-text',
      props: {
        tag: 'h1',
        fontSize: { $: "({ md: true, lg: true }[surface.tier] ?? false) ? '32px' : '28px'" },
        fontWeight: '900',
        fontStretch: '125%',
        lineHeight: '1.15',
        pb: '200',
      },
      children: children as SchemaNode['children'],
    },
    { type: 'Column', props: { width: '100%', height: '3px', bg: 'border' } },
  ],
});

/** Things waiting for you: answers to your zomes, ones sent back, and offers for a teller. */
const waiting: SchemaNode = withValue(
  `concat(${Z}.filter(z, !${mine('z')} && ${standingOf('z')} == 'intale' && time(z.createdAt) > time(today) - 7 * ${DAY} && ${Z}.exists(p, ${mine('p')} && z.id in (p.responses ?? []))).map(z, { z: z, line: ${firstName('z.author')} + ' answered your zome' }), ${Z}.filter(z, ${mine('z')} && ${standingOf('z')} == 'returned').map(z, { z: z, line: 'A teller sent this back to you' }), local.tellers.exists(g, g.agent in identity.ownDids) ? ${Z}.filter(z, ${standingOf('z')} == 'offered').map(z, { z: z, line: 'Offered to the tale, for you to take in or return' }) : [])`,
  'waitingRows',
  {
    type: '$if',
    props: {
      condition: { $: 'count(waitingRows) > 0' },
      then: {
        type: 'Column',
        props: { gap: '200', width: '100%' },
        children: [
          sectionHead(['Waiting for you']),
          {
            type: '$each',
            props: { items: { $: 'waitingRows' }, as: 'row' },
            children: [
              {
                type: 'we-button',
                props: { variant: 'bare', onClick: goTo('~/zome', '{ id: row.z.id }'), width: '100%' },
                children: [
                  {
                    type: 'Row',
                    props: {
                      gap: '300',
                      ay: 'center',
                      ax: 'between',
                      width: '100%',
                      py: '200',
                      borderBottom: '1px solid border',
                    },
                    children: [
                      {
                        type: 'Column',
                        props: { gap: '4px', minWidth: '0' },
                        children: [
                          {
                            type: 'we-text',
                            props: { fontSize: '15px', fontWeight: '700' },
                            children: [{ $: 'row.z.title' }],
                          },
                          pencil([{ $: 'row.line' }], { fontSize: '13px' }),
                        ],
                      },
                      pencil(['›'], { fontSize: '20px' }),
                    ],
                  },
                ],
              },
            ],
          },
          endLine('That’s everything waiting for you.'),
        ],
      },
    },
  },
);

const hand: SchemaNode = {
  type: 'Column',
  props: { gap: '300', width: '100%' },
  children: [
    sectionHead(["Today's hand"]),
    pencil([{ $: `count(dealt) + ' cards, dealt for today. Tomorrow, another hand.'` }]),
    {
      type: 'we-button',
      props: {
        variant: 'bare',
        alignSelf: 'start',
        onClick: { $setLocal: 'view', value: { $: "local.view == 'stack' ? 'spread' : 'stack'" } },
      },
      children: [
        pencil([{ $: "local.view == 'stack' ? 'Spread them out' : 'Swipe through these'" }], {
          textDecoration: 'underline',
        }),
      ],
    },
    {
      type: 'Deck',
      props: {
        id: 'today-hand',
        view: { $: 'local.view' },
        showViewToggle: false,
        minItemWidth: '140px',
        stackWidth: '18rem',
        gap: '300',
        label: "Today's hand",
        endText: 'That’s today’s hand. Tomorrow, another.',
      },
      children: [
        {
          type: '$each',
          props: { items: { $: 'dealt' }, as: 'dealtOne' },
          children: [
            withValue(
              'dealtOne.z',
              'handZ',
              cardItem('handZ', { depth: 2, why: 'dealtOne.why', above: askLabel('handZ') }),
            ),
          ],
        },
      ],
    },
  ],
};

/** The face-down deck: pull a zome, three a day. */
const pull: SchemaNode = {
  type: 'Row',
  props: { gap: '400', ay: 'center' },
  children: [
    facedownPile('72px'),
    {
      type: 'Column',
      props: { gap: '4px' },
      children: [
        {
          type: '$if',
          props: {
            condition: {
              $: `count(local.pulled) < ${PULLS_A_DAY} && count(deal.filter(z, !(z.id in local.pulled))) > ${HAND_SIZE}`,
            },
            then: {
              type: 'we-button',
              props: {
                variant: 'bare',
                alignSelf: 'start',
                onClick: {
                  $setLocal: 'pulled',
                  value: {
                    $: `concat(local.pulled, slice(deal.filter(z, !(z.id in local.pulled)).map(z, z.id), max(0, ${HAND_SIZE} - count(${TAKEN})), max(0, ${HAND_SIZE} - count(${TAKEN})) + 1))`,
                  },
                },
              },
              children: [
                { type: 'we-text', props: { fontSize: '17px', fontWeight: '800' }, children: ['Pull a zome'] },
              ],
            },
            else: {
              type: 'we-text',
              props: { fontSize: '17px', fontWeight: '800', color: 'text-muted' },
              children: ['No more today'],
            },
          },
        },
        pencil(
          [
            {
              $: `${PULLS_A_DAY} - count(local.pulled) == 1 ? 'One left today' : ${PULLS_A_DAY} - count(local.pulled) == 0 ? 'Three more tomorrow' : (${PULLS_A_DAY} - count(local.pulled)) + ' left today'`,
            },
          ],
          { fontSize: '15px' },
        ),
      ],
    },
  ],
};

const NEW_THIS_WEEK = `sortBy(${IN_TALE}.filter(z, time(z.createdAt) > time(today) - 7 * ${DAY}), 'createdAt', 'desc')`;

const newLink: SchemaNode = {
  type: 'Row',
  props: { gap: '100', ay: 'baseline', wrap: true },
  children: [
    {
      type: 'we-button',
      props: { variant: 'bare', onClick: goTo('~/today', "{ new: '1' }") },
      children: [
        {
          type: 'we-text',
          props: { fontSize: '17px', fontWeight: '800', textDecoration: 'underline' },
          children: ['Everything new in the tale'],
        },
      ],
    },
    pencil([{ $: `' · ' + count(${NEW_THIS_WEEK}) + ' this week'` }], { fontSize: '17px' }),
  ],
};

const todayPage: SchemaNode = page(
  [
    heading([
      {
        type: 'we-timestamp',
        props: {
          value: { $: "today + 'T12:00:00Z'" },
          whiteSpace: 'normal',
          locale: 'en-GB',
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        },
      },
    ]),
    {
      type: 'Column',
      props: { gap: '200', width: '100%', ax: 'center' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            size: 'lg',
            width: '100%',
            onClick: goTo('~/record', "{ kind: 'voice' }"),
            py: '400',
          },
          children: [
            {
              type: 'Row',
              props: { gap: '300', ay: 'center', ax: 'center' },
              children: [
                {
                  type: 'Column',
                  props: { width: '30px' },
                  children: [
                    {
                      type: 'we-shape',
                      props: {
                        width: '100%',
                        aspectRatio: '1',
                        marks: [
                          { cx: 50, cy: 50, r: 46, stroke: 'text', strokeWidth: 4 },
                          { cx: 50, cy: 50, r: 5, fill: 'text' },
                        ],
                      },
                    },
                  ],
                },
                { type: 'we-text', props: { fontSize: '20px', fontWeight: '800' }, children: ['Record a zome'] },
              ],
            },
          ],
        },
        {
          type: 'Row',
          props: { gap: '100', ay: 'baseline' },
          children: [
            {
              type: 'we-button',
              props: { variant: 'bare', onClick: goTo('~/record', "{ kind: 'photo' }") },
              children: [pencil(['A photo'], { textDecoration: 'underline' })],
            },
            pencil(['·']),
            {
              type: 'we-button',
              props: { variant: 'bare', onClick: goTo('~/record', "{ kind: 'file' }") },
              children: [pencil(['What you already have'], { textDecoration: 'underline' })],
            },
          ],
        },
      ],
    },
    waiting,
    hand,
    pull,
    newLink,
    {
      type: 'we-button',
      props: { variant: 'bare', alignSelf: 'start', onClick: goTo('~/story') },
      children: [pencil(['What is Arkhive?'], { textDecoration: 'underline' })],
    },
  ],
  '38rem',
);

/** `?new=1`: everything new in the tale, by when it arrived. */
const newPage: SchemaNode = page(
  [
    {
      type: 'we-button',
      props: { variant: 'bare', alignSelf: 'start', onClick: goTo('~/today') },
      children: [pencil(['‹ Today'], { fontWeight: '700' })],
    },
    heading(['New in the tale']),
    pencil(['Newest first by when it arrived. The tale itself runs by when things happened.'], { fontSize: '17px' }),
    {
      type: 'Grid',
      props: {
        template: {
          $: "({ md: true, lg: true }[surface.tier] ?? false) ? 'repeat(3, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))'",
        },
        gap: '300',
        ay: 'start',
        width: '100%',
      },
      children: [
        {
          type: '$each',
          props: { items: { $: NEW_THIS_WEEK }, as: 'newOne' },
          children: [cardItem('newOne', { depth: 2, why: "'arrived ' + first(split(newOne.createdAt, 'T'))" })],
        },
      ],
    },
    endLine({
      $: `count(${NEW_THIS_WEEK}) == 0 ? 'Nothing new this week yet.' : 'That’s everything new this week. Older zomes are on the tale.'`,
    }),
  ],
  '38rem',
);

export const todayView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive-today',
  meta: {
    name: 'Today',
    description: 'Today’s hand of zomes, what is waiting for you, the open ask, and what is new in the tale',
    icon: 'sun-horizon',
    role: 'view',
    segment: 'today',
    requires: {
      catalogs: { core: '^1' },
      contracts: { navigation: '^0.5', 'view-state': '^0.3', identity: '^0.5', workflows: '^0.3' },
    },
  },
  type: 'Column',
  props: { width: '100%' },
  $queries: {
    zomes: ZOMES_QUERY,
    tellers: { entity: 'RoleGrant', where: { role: 'teller' }, limit: 50 },
  },
  $localState: {
    view: { type: 'string', initial: 'spread' },
    pulled: { type: 'array', initial: [] },
  },
  children: [
    withValue(
      TODAY,
      'today',
      withValue(
        ASKS,
        'asks',
        withValue(
          ANSWERS('asks.map(z, z.id)'),
          'answers',
          withValue(
            NEW('concat(asks.map(z, z.id), answers.map(z, z.id))'),
            'fresh',
            withValue(
              THIS_DAY('concat(asks.map(z, z.id), answers.map(z, z.id), fresh.map(z, z.id))'),
              'thisDay',
              withValue(
                DEAL(TAKEN),
                'deal',
                withValue(DEALT, 'dealt', {
                  type: '$if',
                  props: { condition: { $: 'navigation.params.new' }, then: newPage, else: todayPage },
                }),
              ),
            ),
          ),
        ),
      ),
    ),
  ],
};
