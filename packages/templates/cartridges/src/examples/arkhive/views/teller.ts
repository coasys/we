/**
 * Teller: the page a teller looks after the tale from. What the tale is (the words at its foot),
 * the actions only a teller takes, what waits for their review (zomes offered, edits asked for),
 * what came in on trust, and the asks open now. Each row opens the zome, where the teller decides.
 */
import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';

import { NOW } from '../mementer.ts';
import { chip, goTo, GUTTER, MEASURE, openZome, pencil, pill } from '../ui.ts';
import { askUntil, firstName, lengthWord, standingOf, when, Z, ZOMES_QUERY } from '../zomes.ts';

/** What the tale says it is, as kept, and as the box has it. */
const TOLD = "(spaceSettings.currentSpace.description ?? '')";
const ABOUT = `(local.about ?? ${TOLD})`;

const IS_TELLER = 'local.tellers.exists(g, g.agent in identity.ownDids)';
const EDIT_STATE = (e: string) =>
  `(first((workflows.byRecord[${e}.id] ?? []).filter(c, c.workflow == 'Edit')).state ?? 'proposed')`;
const OFFERED = `${Z}.filter(z, ${standingOf('z')} == 'offered')`;
const EDITS = `local.edits.filter(e, ${EDIT_STATE('e')} == 'proposed')`;
const ASKING = `${Z}.filter(z, z.ask == true && ${standingOf('z')} == 'intale' && (${askUntil('z')} == '' || time(${askUntil('z')}) >= time(${NOW})))`;

const SHORT = { locale: 'en-GB', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' } as const;

const heading = (text: string, link?: { label: string; onClick: SchemaProp[] }): SchemaNode => ({
  type: 'Row',
  props: { ax: 'between', ay: 'baseline', width: '100%', pt: '600', pb: '300' },
  children: [
    {
      type: 'we-text',
      props: { tag: 'h2', fontSize: '19px', fontWeight: '800', fontStretch: '110%' },
      children: [text],
    },
    ...(link
      ? [
          {
            type: 'we-button',
            props: { variant: 'bare', onClick: link.onClick },
            children: [pencil([link.label], { tag: 'span', textDecoration: 'underline', fontSize: '15px' })],
          } as SchemaNode,
        ]
      : []),
  ],
});

/** A row of a list: a title, a meta line, a chip at the right; pressing it opens `onClick`. */
const row = (title: unknown[], meta: unknown[], right: SchemaNode, onClick: SchemaProp[]): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', onClick, width: '100%', ax: 'stretch', fontWeight: '400', label: { $: "''" } },
  children: [
    {
      type: 'Row',
      props: { gap: '300', ay: 'center', width: '100%', py: '300', borderTop: '1px solid border' },
      children: [
        {
          type: 'Column',
          props: { gap: '4px', flex: '1 1 0', minWidth: '0' },
          children: [
            {
              type: 'we-text',
              props: { fontSize: '16px', fontWeight: '700' },
              children: title as SchemaNode['children'],
            },
            pencil(meta, { fontSize: '14px' }),
          ],
        },
        right,
      ],
    },
  ],
});

/** Rows over a list, ruled off below when it stands alone (`empty` set) and has any. */
const list = (items: string, as: string, draw: (x: string) => SchemaNode, empty: string): SchemaNode => ({
  type: 'Column',
  props: {
    width: '100%',
    gap: '0',
    ...(empty ? { borderBottom: { $: `count(${items}) > 0 ? '1px solid border' : '0'` } } : {}),
  },
  children: [
    { type: '$each', props: { items: { $: items }, as }, children: [draw(as)] },
    ...(empty
      ? [
          {
            type: '$if',
            props: {
              condition: { $: `count(${items}) == 0` },
              then: pencil([empty], { fontSize: '16px', lineHeight: '1.55' }),
            },
          } as SchemaNode,
        ]
      : []),
  ],
});

const page: SchemaNode = {
  type: 'Column',
  props: { gap: '300', width: '100%' },
  children: [
    {
      type: 'Column',
      props: { gap: '200', width: '100%' },
      children: [
        {
          type: 'we-text',
          props: { variant: 'heading-xl', tag: 'h1', fontSize: '40px', fontStretch: '118%' },
          children: ['Teller'],
        },
        pencil(['Review what is offered to the tale, look at what came in on trust, ask, and look after its cards.'], {
          fontSize: '16px',
          maxWidth: '25rem',
          lineHeight: '1.55',
        }),
      ],
    },
    heading('What this tale is'),
    pencil(
      [
        'Stands at the foot of the tale, for everyone, signed in or not. Say what it is in a paragraph or two: what is being gathered, over what span, and why.',
      ],
      { fontSize: '16px', lineHeight: '1.55' },
    ),
    {
      type: 'we-textarea',
      props: {
        width: '100%',
        rows: 5,
        value: { $: ABOUT },
        onInput: { $setLocal: 'about', value: { $: 'event.detail' } },
      },
    },
    {
      type: 'Row',
      props: { gap: '300', ay: 'center' },
      children: [
        pill('Save what this tale is', {
          $invoke: 'ops.core.updateSpaceMeta',
          args: [{ $: `{ space: spaceSettings.currentSpace.id, description: ${ABOUT} }` }],
        }),
        // Told from the tale itself: a save draws this page again, and a note kept on it would go.
        { type: '$if', props: { condition: { $: `${ABOUT} == ${TOLD}` }, then: pencil(['Saved.']) } },
      ],
    },
    {
      type: 'Row',
      props: { gap: '300', wrap: true, pt: '500' },
      children: [pill('Ask something', goTo('~/record'), { primary: true }), pill('Cards', goTo('~/mine'))],
    },
    heading('Waiting for your review'),
    {
      type: 'Column',
      props: {
        width: '100%',
        gap: '0',
        borderBottom: { $: `count(${OFFERED}) + count(${EDITS}) > 0 ? '1px solid border' : '0'` },
      },
      children: [
        list(
          OFFERED,
          'z',
          (z) =>
            row(
              [{ $: `${z}.title` }],
              [
                { $: `${firstName(`${z}.author`)} + ' · '` },
                { type: 'we-timestamp', props: { value: { $: when(z) }, ...SHORT } },
                { $: `' · ' + ${lengthWord(z)}` },
              ],
              chip(['Review'], 'wait'),
              openZome(z),
            ),
          '',
        ),
        list(
          EDITS,
          'e',
          (e) =>
            row(
              [{ $: `${Z}.find(z, z.id == (${e}.zome.id ?? ${e}.zome)).title ?? 'A zome'` }],
              [
                {
                  $: `${firstName(`${e}.author`)} + ' asks to change its ' + ({ placeName: 'place', eventAt: 'date', written: 'words' }[${e}.field] ?? ${e}.field) + (${e}.note ? ': ' + ${e}.note : '')`,
                },
              ],
              chip(['Edit asked'], 'act'),
              goTo('~/zome', `{ id: ${e}.zome.id ?? ${e}.zome }`),
            ),
          '',
        ),
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: `count(${OFFERED}) + count(${EDITS}) == 0` },
        then: pencil(['Nothing is waiting: everything offered has been taken in or returned.'], { fontSize: '16px' }),
      },
    },
    heading('Cards earned by tending'),
    pencil(
      ['The box is empty. Make more cards, print them, sticker them, and mark them as reward stock on their own page.'],
      { fontSize: '16px', lineHeight: '1.55' },
    ),
    heading('Came in on trust'),
    pencil(['Nothing has come in on a card’s trust yet.'], { fontSize: '16px', lineHeight: '1.55' }),
    heading('Asking now', { label: 'Ask something', onClick: goTo('~/record') }),
    list(
      ASKING,
      'z',
      (z) =>
        row(
          [{ $: `${z}.title` }],
          [
            { $: `${firstName(`${z}.author`)} + (${askUntil(z)} != '' ? ' · until ' : '')` },
            {
              type: '$if',
              props: {
                condition: { $: `${askUntil(z)} != ''` },
                then: { type: 'we-timestamp', props: { value: { $: askUntil(z) }, ...SHORT } },
              },
            },
          ],
          chip([{ $: `count(${z}.responses ?? []) + (count(${z}.responses ?? []) == 1 ? ' answer' : ' answers')` }]),
          openZome(z),
        ),
      'No asks are open.',
    ),
  ],
};

export const tellerView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive-teller',
  meta: {
    name: 'Teller',
    description: 'Where a teller looks after the tale: what it is, what waits for review, the asks open now',
    icon: 'seal-check',
    role: 'view',
    segment: 'teller',
    requires: {
      catalogs: { core: '^1' },
      contracts: {
        navigation: '^0.5',
        'view-state': '^0.4',
        'space-settings': '^0.6',
        identity: '^0.5',
        workflows: '^0.6',
      },
    },
  },
  type: 'Column',
  props: { width: '100%' },
  $queries: {
    zomes: ZOMES_QUERY,
    edits: { entity: 'ZomeEdit', order: { createdAt: 'desc' }, limit: 200 },
    tellers: { entity: 'RoleGrant', where: { role: 'teller' }, limit: 50 },
  },
  $localState: { about: { type: 'string', initial: null } },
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
        gap: '300',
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
            condition: { $: IS_TELLER },
            then: page,
            else: pencil(['This page is for the tale’s tellers.'], { fontSize: '17px', pt: '500' }),
          },
        },
      ],
    },
  ],
};
