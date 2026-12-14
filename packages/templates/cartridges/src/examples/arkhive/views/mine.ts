/**
 * Mine: your zomes by what they need — all of them, the ones that need you (unfinished, or sent
 * back), the ones waiting for a teller, the ones in the tale — spread out or stacked; and beside
 * them your rounds, the cards you hold, the cards you made, a teller's work when you are one, and
 * who you are signed in as. On a phone, one column, zomes first.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { goTo, GUTTER, pageTitle, pencil, sectionHead } from '../ui.ts';
import { cardItem, endLine, mine, standingOf, WIDE_SURFACE, Z, ZOMES_QUERY } from '../zomes.ts';

const MINE = `${Z}.filter(z, ${mine('z')} && ${standingOf('z')} != 'gone')`;
const FILTERS = [
  { key: 'all', label: 'All', where: 'true' },
  { key: 'needs', label: 'Needs you', where: `${standingOf('z')} == 'draft' || ${standingOf('z')} == 'returned'` },
  { key: 'waiting', label: 'Waiting for review', where: `${standingOf('z')} == 'offered'` },
  { key: 'intale', label: 'In the tale', where: `${standingOf('z')} == 'intale'` },
] as const;
const FILTERED = `(${FILTERS.map((f) => `local.filter == '${f.key}' ? ${MINE}.filter(z, ${f.where})`).join(' : ')} : ${MINE})`;
const IS_TELLER = 'local.tellers.exists(g, g.agent in identity.ownDids)';

/** Who holds a card now: the newest holding of it. */
const holderOf = (c: string) => `local.holdings.find(h, h.card == ${c}.id).holder`;
const HELD = `local.cards.filter(c, ${holderOf('c')} in identity.ownDids)`;
const MADE = 'local.cards.filter(c, c.author in identity.ownDids)';
/** Rounds you played a turn in or started. */
const ROUNDS = `local.rounds.filter(r, r.author in identity.ownDids || ${Z}.exists(z, z.round == r.id && ${mine('z')}))`;

const filterChip = (f: (typeof FILTERS)[number]): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'bare',
    onClick: { $setLocal: 'filter', value: f.key },
    px: '12px',
    py: '6px',
    r: 'pill',
    border: '1.5px solid',
    borderColor: { $: `local.filter == '${f.key}' ? 'text' : 'border-strong'` },
    bg: { $: `local.filter == '${f.key}' ? 'text' : 'transparent'` },
    'aria-pressed': { $: `local.filter == '${f.key}'` },
  },
  children: [
    {
      type: 'we-text',
      props: {
        tag: 'span',
        fontSize: '14px',
        fontWeight: '500',
        color: { $: `local.filter == '${f.key}' ? 'surface' : 'text'` },
      },
      children: [{ $: `'${f.label}  ' + count(${MINE}.filter(z, ${f.where}))` }],
    },
  ],
});

const linkRight = (label: string, onClick: unknown) => ({ label, onClick: onClick as never });

const zomes: SchemaNode = {
  type: 'Column',
  props: { gap: '300', minWidth: '0', width: '100%' },
  children: [
    sectionHead(['Your zomes'], linkRight('Record', goTo('~/record', "{ kind: 'voice' }"))),
    { type: 'Row', props: { gap: '200', wrap: true }, children: FILTERS.map(filterChip) },
    {
      type: 'we-button',
      props: {
        variant: 'bare',
        alignSelf: 'start',
        onClick: { $setLocal: 'view', value: { $: "local.view == 'stack' ? 'spread' : 'stack'" } },
      },
      children: [
        pencil([{ $: "local.view == 'stack' ? 'Spread them out' : 'Swipe through these'" }], {
          fontSize: '14px',
          textDecoration: 'underline',
        }),
      ],
    },
    {
      type: 'Deck',
      props: {
        id: 'mine-zomes',
        view: { $: 'local.view' },
        showViewToggle: false,
        minItemWidth: '150px',
        stackWidth: '20rem',
        gap: '400',
        label: 'Your zomes',
        endText: {
          $: `count(${FILTERED}) == 0 ? (local.filter == 'all' ? 'Nothing of yours yet. Record something.' : 'Nothing here right now.') : 'That’s everything of yours, so far.'`,
        },
      },
      children: [
        { type: '$each', props: { items: { $: FILTERED }, as: 'mz' }, children: [cardItem('mz', { depth: 2 })] },
      ],
    },
  ],
};

/** A row in the side column: a name, a line under it, and a mark at the right. */
const sideRow = (title: string, line: string, onClick: unknown, mark?: SchemaNode): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', onClick: onClick as never, width: '100%' },
  children: [
    {
      type: 'Row',
      props: { width: '100%', ax: 'between', ay: 'center', gap: '300', py: '300', borderTop: '1px solid border' },
      children: [
        {
          type: 'Column',
          props: { gap: '4px', minWidth: '0' },
          children: [
            { type: 'we-text', props: { fontSize: '15px', fontWeight: '700' }, children: [{ $: title }] },
            pencil([{ $: line }], { fontSize: '13px', fontWeight: '400' }),
          ],
        },
        ...(mark ? [mark] : []),
      ],
    },
  ],
});

const rounds: SchemaNode = {
  type: 'Column',
  props: { gap: '200', width: '100%' },
  children: [
    sectionHead(['Your rounds']),
    {
      type: '$each',
      props: { items: { $: ROUNDS }, as: 'round' },
      children: [
        sideRow(
          'round.name',
          "(round.author in identity.ownDids ? 'You started it' : 'You took a turn') + ' · ' + count(" +
            Z +
            ".filter(z, z.round == round.id)) + ' turns'",
          goTo('~/round', '{ id: round.id }'),
        ),
      ],
    },
    endLine({
      $: `count(${ROUNDS}) == 0 ? 'No rounds yet. A round is a game of turns, ninety seconds each.' : 'That’s every round you played.'`,
    }),
  ],
};

/** A card you hold, small: its face, name and edition. */
const heldCard: SchemaNode = {
  type: 'we-button',
  props: { variant: 'bare', onClick: goTo('~/card', '{ id: held.id }'), width: '100%' },
  children: [
    {
      type: 'Row',
      props: { gap: '300', ay: 'center', width: '100%', py: '200', borderTop: '1px solid border' },
      children: [
        {
          type: 'Column',
          props: {
            width: '56px',
            flex: '0 0 auto',
            aspectRatio: '1 / 1.4142',
            border: '2px solid text',
            bg: 'surface',
            overflow: 'hidden',
          },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: 'held.front.src' },
                then: {
                  type: 'we-image',
                  props: { src: { $: 'held.front.src' }, alt: '', fit: 'cover', width: '100%', height: '100%' },
                },
              },
            },
          ],
        },
        {
          type: 'Column',
          props: { gap: '4px', minWidth: '0' },
          children: [
            { type: 'we-text', props: { fontSize: '15px', fontWeight: '700' }, children: [{ $: 'held.name' }] },
            pencil(
              [{ $: "held.serial + (held.editionNo ? ' · ' + held.editionNo + ' of ' + held.editionSize : '')" }],
              { fontSize: '13px', fontWeight: '400' },
            ),
          ],
        },
      ],
    },
  ],
};

const cards: SchemaNode = {
  type: 'Column',
  props: { gap: '200', width: '100%' },
  children: [
    sectionHead(['Your cards'], linkRight('Make a card', goTo('~/card', "{ make: 'new' }"))),
    { type: '$each', props: { items: { $: HELD }, as: 'held' }, children: [heldCard] },
    endLine({
      $: `count(${HELD}) == 0 ? 'You hold no cards. Somebody can pass you one.' : 'Those are the cards in your hands.'`,
    }),
    sectionHead(['Cards you made']),
    { type: '$each', props: { items: { $: MADE }, as: 'held' }, children: [heldCard] },
    endLine({ $: `count(${MADE}) == 0 ? 'None yet.' : 'That’s every card you made.'` }),
  ],
};

const teller: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: IS_TELLER },
    then: {
      type: 'Column',
      props: { gap: '200', width: '100%' },
      children: [
        sectionHead(['Teller']),
        sideRow("'Review offers'", "'Take in or return what was offered to the tale'", goTo('~/teller'), {
          type: 'we-text',
          props: {
            tag: 'span',
            fontSize: '12px',
            fontWeight: '700',
            px: '8px',
            py: '4px',
            r: 'pill',
            bg: 'accent-soft',
          },
          children: [{ $: `count(${Z}.filter(z, ${standingOf('z')} == 'offered')) + ' waiting'` }],
        }),
        sideRow(
          "'Cards and chapters'",
          "'Every card made in the tale, and the chapters cards belong to'",
          goTo('~/teller'),
        ),
      ],
    },
  },
};

const you: SchemaNode = {
  type: 'Column',
  props: { gap: '200', width: '100%' },
  children: [
    sectionHead(['You']),
    pencil(
      [{ $: "'Signed in as ' + (find(identity.profiles, { did: first(identity.ownDids) }).name ?? 'you') + '.'" }],
      {
        fontSize: '15px',
        color: 'text',
      },
    ),
    {
      type: 'we-button',
      props: { variant: 'bare', alignSelf: 'start', onClick: goTo('~/story') },
      children: [pencil(['What is Arkhive?'], { textDecoration: 'underline' })],
    },
  ],
};

export const mineView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive-mine',
  meta: {
    name: 'Mine',
    description: 'Your zomes by what they need, your rounds, the cards you hold and the cards you made',
    icon: 'user-circle',
    role: 'view',
    segment: 'mine',
    requires: {
      catalogs: { core: '^1' },
      contracts: { navigation: '^0.5', 'view-state': '^0.3', identity: '^0.5', workflows: '^0.3' },
    },
  },
  type: 'Column',
  props: { width: '100%' },
  $queries: {
    zomes: ZOMES_QUERY,
    cards: { entity: 'Card', include: { front: true }, order: { serial: 'asc' }, limit: 500 },
    holdings: { entity: 'Holding', order: { createdAt: 'desc' }, limit: 2000 },
    rounds: { entity: 'Round', order: { playedAt: 'desc' }, limit: 200 },
    tellers: { entity: 'RoleGrant', where: { role: 'teller' }, limit: 50 },
  },
  $localState: {
    filter: { type: 'string', initial: 'all', syncParam: 'show' },
    view: { type: 'string', initial: 'spread', syncParam: 'view' },
  },
  children: [
    {
      type: 'Column',
      props: { width: '100%', maxWidth: '75rem', mx: 'auto', px: GUTTER, pt: '300', pb: '1000', gap: '600' },
      children: [
        {
          type: 'Column',
          props: { gap: '200' },
          children: [pageTitle(['Mine']), pencil(['Your zomes and your cards.'], { fontSize: '17px' })],
        },
        {
          type: 'Grid',
          props: {
            template: { $: `${WIDE_SURFACE} ? 'minmax(0, 1fr) minmax(16rem, 20rem)' : '1fr'` },
            gap: { $: `${WIDE_SURFACE} ? '3rem' : '2.5rem'` },
            ay: 'start',
            width: '100%',
          },
          children: [
            zomes,
            { type: 'Column', props: { gap: '600', minWidth: '0' }, children: [rounds, cards, teller, you] },
          ],
        },
      ],
    },
  ],
};
