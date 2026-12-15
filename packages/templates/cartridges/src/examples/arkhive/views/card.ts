/**
 * A card: its name, when and by whom it was made, which edition it is, its chapter, who holds it
 * now and its notes; a map of where it was made; the card itself, turning over to its back; and
 * what it opens — a zome, somebody's zomes, or a stretch of the tale — the zomes drawn as small cards.
 *
 * `?make=new` is the page for making one: a name, what it invites, and a photograph of its face
 * taken or picked through the capture bar.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { FILES_SUBMIT, LANDED, landedPicture } from '../capture.ts';
import { goTo, MEASURE, page, pageTitle, pencil, pill, sectionHead, textField } from '../ui.ts';
import { cardItem, endLine, firstName, IN_TALE, when, withValue, Z, ZOMES_QUERY } from '../zomes.ts';

const C = 'thisCard';
const CARD = 'local.cards.find(c, c.id == navigation.params.id)';
/** The card this one is a copy of, or itself. */
const MASTER = `(${C}.editionOf ? local.cards.find(c, c.id == ${C}.editionOf) : ${C})`;
const HOLDER = `local.holdings.find(h, h.card == ${C}.id).holder`;
const FEEDS = `local.feeds.filter(f, f.card == ${C}.id || f.card == ${MASTER}.id)`;

const t = (children: unknown[], props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-text',
  props: { fontSize: '17px', ...props },
  children: children as SchemaNode['children'],
});

/** A row of the card's particulars: a label in pencil, the value in ink. */
const fact = (label: string, value: SchemaNode | string): SchemaNode => ({
  type: 'Grid',
  props: { template: '6rem minmax(0, 1fr)', gap: '300', ay: 'baseline' },
  children: [pencil([label], { fontSize: '17px' }), typeof value === 'string' ? t([{ $: value }]) : value],
});

/** When it was made, as precisely as it is known: a day, a month, or a year. */
const madeOn: SchemaNode = {
  type: 'we-timestamp',
  props: {
    value: { $: `${MASTER}.madeOn ?? ${C}.madeOn` },
    locale: 'en-GB',
    day: { $: `(${C}.madePrecision ?? 'day') == 'day' ? 'numeric' : null` },
    month: { $: `(${C}.madePrecision ?? 'day') == 'year' ? null : 'long'` },
    year: 'numeric',
  },
};

const particulars: SchemaNode = {
  type: 'Column',
  props: { gap: '300', width: '100%' },
  children: [
    {
      type: 'we-text',
      props: { fontSize: '17px', color: 'text-muted' },
      children: [
        'Made ',
        {
          type: '$if',
          props: {
            condition: { $: `${C}.madeOn` },
            then: madeOn,
            else: { type: 'span', children: ['at a time not written down'] },
          },
        },
        { $: `${C}.artist ? ' by ' + ${C}.artist + '.' : '.'` },
      ],
    },
    fact(
      'Edition',
      `${C}.editionNo ? ${C}.editionNo + ' of ' + ${C}.editionSize : ${C}.editionSize ? 'An edition of ' + ${C}.editionSize : ${C}.blank ? 'Blank, until somebody fills it' : 'One of one'`,
    ),
    fact('Chapter', `${C}.chapter.title ?? 'None'`),
    fact(
      'Hands',
      `${HOLDER} ? (${HOLDER} in identity.ownDids ? 'You hold it.' : ${firstName(HOLDER)} + ' holds it.') : 'Nobody has collected it yet.'`,
    ),
    { type: '$if', props: { condition: { $: `${C}.invites` }, then: fact('Invites', `${C}.invites`) } },
    {
      type: '$if',
      props: {
        condition: { $: `${MASTER}.notes ?? ${C}.notes` },
        then: fact('Notes', `${C}.notes ?? ${MASTER}.notes`),
      },
    },
  ],
};

const madeHere: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${MASTER}.latitude != null` },
    then: withValue(MASTER, 'made', {
      type: 'Column',
      props: { gap: '300', width: '100%' },
      children: [
        sectionHead(['Made here']),
        {
          type: 'Column',
          props: { width: '100%', height: '210px', r: '8px', overflow: 'hidden', border: '1px solid border' },
          children: [
            {
              type: 'CesiumGlobe',
              props: {
                base: 'streets',
                controls: { zoom: true },
                view: {
                  $: '{ longitude: made.longitude, latitude: made.latitude, zoom: (made.placePrecision ?? 0) > 500 ? 13 : 15 }',
                },
                planetLayers: [
                  {
                    factory: 'areasLayer',
                    id: 'card-area',
                    options: {
                      data: { $: '(made.placePrecision ?? 0) > 0 ? [made] : []' },
                      radius: 'placePrecision',
                      style: [{ style: { color: 'accent', opacity: 0.18 } }],
                    },
                  },
                  {
                    factory: 'pointsLayer',
                    id: 'card-spot',
                    options: {
                      data: { $: '[made]' },
                      latitude: 'latitude',
                      longitude: 'longitude',
                      style: [{ style: { color: 'accent', size: 14, borderColor: 'text' } }],
                    },
                  },
                ],
              },
            },
          ],
        },
        pencil(
          [
            {
              $: "(made.placePrecision ?? 0) > 0 ? 'The area, to about ' + made.placePrecision + ' m' + (made.placeName ? ', ' + made.placeName : '') + '.' : 'The spot' + (made.placeName ? ', ' + made.placeName : '') + '.'",
            },
          ],
          { fontSize: '17px' },
        ),
      ],
    }),
  },
};

const face = (src: string, alt: string): SchemaNode => ({
  type: 'Column',
  props: {
    width: '100%',
    height: '100%',
    bg: 'surface',
    border: '2px solid text',
    overflow: 'hidden',
    shadow: '0 2px 12px rgb(0 0 0 / 0.12)',
  },
  children: [{ type: 'we-image', props: { src: { $: src }, alt, fit: 'cover', width: '100%', height: '100%' } }],
});

/** The card, front and back, turning over when pressed. */
const theCard: SchemaNode = {
  type: 'Column',
  props: { gap: '200', ax: 'center', width: '260px', flex: '0 0 auto', alignSelf: 'start' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: `${C}.front.src ?? ${MASTER}.front.src` },
        then: {
          type: 'FlipCard',
          props: {
            width: '260px',
            height: '368px',
            wobbleOnHover: false,
            front: face(`${C}.front.src ?? ${MASTER}.front.src`, 'The card’s front'),
            back: face(`${C}.back.src ?? ${MASTER}.back.src`, 'The card’s back'),
          },
        },
        else: {
          type: 'Column',
          props: {
            width: '260px',
            height: '368px',
            bg: 'surface',
            border: '2px dashed border-strong',
            ax: 'center',
            ay: 'center',
            gap: '200',
          },
          children: [
            t([{ $: `${C}.serial` }], { fontWeight: '900', fontStretch: '125%', fontSize: '22px' }),
            pencil(['Blank, so far']),
          ],
        },
      },
    },
    pencil(['Press it to turn it over'], { fontSize: '13px' }),
  ],
};

/** How many zomes a feed opens, and how it reads. */
const FEED_ZOMES = (f: string) =>
  `(${f}.kind == 'person' ? ${IN_TALE}.filter(z, z.author == ${f}.person) : ${f}.kind == 'span' ? ${IN_TALE}.filter(z, time(${when('z')}) >= time(${f}.spanFrom) && time(${when('z')}) <= time(${f}.spanTo)) : [])`;

const opens: SchemaNode = {
  type: 'Column',
  props: { gap: '300', minWidth: '0', flex: '1 1 12rem' },
  children: [
    {
      type: 'Row',
      props: { gap: '300', ay: 'baseline', wrap: true },
      children: [
        t([{ $: `${C}.serial` }], { fontWeight: '900', fontStretch: '125%', fontSize: '20px' }),
        pencil([{ $: `${C}.chapter.title ?? ''` }]),
      ],
    },
    sectionHead(['It opens']),
    {
      type: '$each',
      props: { items: { $: `${FEEDS}.filter(f, f.kind != 'zome')` }, as: 'feed' },
      children: [
        {
          type: 'Column',
          props: { gap: '4px', py: '300', borderTop: '1px solid border' },
          children: [
            t([{ $: `feed.kind == 'person' ? 'Everything by ' + ${firstName('feed.person')} : 'Everything from '` }], {
              fontWeight: '700',
            }),
            {
              type: '$if',
              props: {
                condition: { $: "feed.kind == 'span'" },
                then: {
                  type: 'we-text',
                  props: { fontSize: '15px', fontWeight: '700' },
                  children: [
                    {
                      type: 'we-timestamp',
                      props: {
                        value: { $: 'feed.spanFrom' },
                        locale: 'en-GB',
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      },
                    },
                    ' to ',
                    {
                      type: 'we-timestamp',
                      props: {
                        value: { $: 'feed.spanTo' },
                        locale: 'en-GB',
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      },
                    },
                  ],
                },
              },
            },
            pencil(
              [
                {
                  $: `count(${FEED_ZOMES('feed')}) + plural(count(${FEED_ZOMES('feed')}), ' zome', ' zomes') + ' so far, and any added later'`,
                },
              ],
              { fontSize: '13px' },
            ),
          ],
        },
      ],
    },
    {
      type: 'Grid',
      props: { template: 'repeat(2, minmax(0, 1fr))', gap: '300', width: '100%' },
      children: [
        {
          type: '$each',
          props: {
            items: { $: `${FEEDS}.filter(f, f.kind == 'zome').map(f, ${Z}.find(z, z.id == f.zome)).filter(z, z)` },
            as: 'opened',
          },
          children: [cardItem('opened', { depth: 1 })],
        },
      ],
    },
    endLine({ $: `count(${FEEDS}) == 0 ? 'It opens nothing yet.' : 'That’s everything it opens.'` }),
    pencil(['Yours to keep for as long as you hold it.'], { fontSize: '15px' }),
  ],
};

const cardPage: SchemaNode = page(
  [
    {
      type: 'we-button',
      props: { variant: 'bare', alignSelf: 'start', onClick: goTo('~/mine') },
      children: [pencil(['‹ Mine'], { fontWeight: '700' })],
    },
    {
      type: 'Column',
      props: { gap: '100' },
      children: [pencil([{ $: `'Card ' + ${C}.serial` }], { fontSize: '15px' }), pageTitle([{ $: `${C}.name` }])],
    },
    particulars,
    madeHere,
    { type: 'Row', props: { gap: '500', wrap: true, ay: 'start', width: '100%' }, children: [theCard, opens] },
  ],
  '42rem',
);

/** `?make=new`: name it, say what it invites, and give it a face. */
const makePage: SchemaNode = page(
  [
    {
      type: 'we-button',
      props: { variant: 'bare', alignSelf: 'start', onClick: goTo('~/mine') },
      children: [pencil(['‹ Mine'], { fontWeight: '700' })],
    },
    pageTitle(['Make a card']),
    pencil(
      [
        'A card is DIN-shaped, with a face on each side. Give it a name and a picture for its face; a teller can number it into an edition later.',
      ],
      { fontSize: '17px' },
    ),
    textField('Its name', 'name'),
    textField('What it invites (optional)', 'invites'),
    {
      type: '$each',
      props: { items: { $: `${LANDED}.filter(i, i.kind == 'photo')` }, as: 'landed' },
      children: [
        {
          type: 'Row',
          props: {
            gap: '300',
            ay: 'center',
            ax: 'between',
            width: '100%',
            p: '300',
            border: '2px solid text',
            bg: 'surface',
          },
          children: [
            landedPicture(),
            t(['Your picture is ready for its face.'], { flex: '1' }),
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                disabled: { $: "trim(local.name ?? '') == ''" },
                onClick: {
                  $invoke: 'record.create',
                  args: [
                    'Card',
                    {
                      $: "{ serial: 'C' + hash(local.name + landed.recordId, 1000000), name: trim(local.name), invites: trim(local.invites ?? ''), front: landed.recordId, blank: false }",
                    },
                  ],
                  onSuccess: [
                    { $invoke: 'modules.capture.discard', args: [{ $: 'landed.id' }] },
                    {
                      $invoke: 'navigation.navigate',
                      args: ['~/card', { $: '{ query: { id: result.id ?? result } }' }],
                    },
                  ],
                },
              },
              children: ['Make it'],
            },
          ],
        },
      ],
    },
    pencil([
      { $: `count(${LANDED}) == 0 ? 'Take a photo of its face, or pick one you have, with the bar below.' : ''` },
    ]),
    {
      type: 'CaptureBar',
      props: {
        label: 'The card’s face',
        kinds: ['photo', 'file'],
        placeholder: 'A photo of its face',
        onFiles: {
          $invoke: 'modules.capture.attach',
          args: [{ $: 'event' }, { $: `{ submit: ${FILES_SUBMIT}, kind: 'photo' }` }],
        },
        notice: { $: 'modules.capture.error' },
      },
    },
  ],
  MEASURE,
);

export const cardView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive-card',
  meta: {
    name: 'A card',
    description: 'One card: front and back, its edition, who holds it and what it opens',
    icon: 'cards',
    role: 'view',
    segment: 'card',
    requires: {
      catalogs: { core: '^1' },
      contracts: { navigation: '^0.5', 'view-state': '^0.3', identity: '^0.5', workflows: '^0.3' },
      modules: ['capture'],
    },
  },
  type: 'Column',
  props: { width: '100%' },
  $queries: {
    zomes: ZOMES_QUERY,
    cards: { entity: 'Card', include: { front: true, back: true, chapter: true }, limit: 500 },
    holdings: { entity: 'Holding', order: { createdAt: 'desc' }, limit: 2000 },
    feeds: { entity: 'CardFeed', limit: 500 },
  },
  $localState: {
    name: { type: 'string', initial: '' },
    invites: { type: 'string', initial: '' },
  },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: "navigation.params.make == 'new'" },
        then: makePage,
        else: {
          type: '$if',
          props: {
            condition: { $: CARD },
            then: withValue(CARD, C, cardPage),
            else: {
              type: '$if',
              props: {
                condition: { $: 'count(local.cards) > 0' },
                then: page(
                  [
                    pageTitle(['Not here']),
                    pencil(['This card is not in the tale.'], { fontSize: '17px' }),
                    pill('Back to Mine', goTo('~/mine')),
                  ],
                  MEASURE,
                ),
              },
            },
          },
        },
      },
    },
  ],
};
