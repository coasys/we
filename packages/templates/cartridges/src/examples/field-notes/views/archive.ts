/**
 * The archive: every dispatch, newest first, narrowed by discipline and by a search, as plates or as
 * a list. The discipline, the search and the way it is laid out all ride the address, so a link to
 * "everything filed under Water, as a list" is a link.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import {
  barcode,
  cols,
  cq,
  date,
  fl,
  G,
  glyph,
  goTo,
  headline,
  inkButton,
  micro,
  MONO_FACE,
  openDispatch,
  photo,
  photoStamp,
  pressable,
  tone,
} from '../marks.ts';
import { rubric, rubricLink, rubricText } from '../space.ts';
import { DISPATCH_QUERY } from './front.ts';

const D = 'local.dispatches';
/** What the reader is looking for, in every field a person would think to search. */
const MATCHES = `(local.discipline == '' || a.discipline.name == local.discipline) && (local.q == '' || contains(join([a.title, a.dek, a.excerpt, a.discipline.name, a.author.name, join(a.tags, ' ')], ' '), local.q))`;
export const RESULTS = `${D}.filter(a, ${MATCHES})`;

/** One button of the discipline filter: pressed is printed in ink. */
const filterButton = (label: unknown[], value: string, mark?: SchemaNode): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'bare',
    onClick: { $setLocal: 'discipline', value: { $: value } },
  },
  children: [
    {
      type: 'Row',
      props: {
        ay: 'center',
        gap: '0.55em',
        px: fl(6, 0.7, 10),
        py: '5px',
        r: '2px',
        border: '1px solid transparent',
        bg: { $: `local.discipline == ${value} ? 'text' : 'transparent'` },
        color: { $: `local.discipline == ${value} ? 'page' : 'text'` },
        hoverProps: { borderColor: 'text' },
      },
      children: [
        ...(mark ? [mark] : []),
        {
          type: 'we-text',
          props: { variant: 'label', fontSize: fl(14, 1.2, 22), lineHeight: '1.1' },
          children: label as SchemaNode['children'],
        },
      ],
    },
  ],
});

const tools: SchemaNode = {
  type: 'Row',
  props: {
    id: 'fn-archive-tools',
    ax: 'between',
    ay: 'center',
    gap: '12px',
    wrap: true,
    p: fl(7, 0.65, 12),
    border: '1.5px solid border-strong',
    r: '5px',
    bg: 'surface',
  },
  children: [
    {
      type: 'Row',
      props: { wrap: true, gap: '4px' },
      children: [
        filterButton(['All'], "''"),
        {
          type: '$each',
          props: { items: { $: 'local.disciplines' }, as: 'd' },
          children: [filterButton([{ $: 'd.name' }], 'd.name', glyph('d', "'currentColor'"))],
        },
      ],
    },
    {
      type: 'Row',
      props: { ay: 'center', gap: '4px', flex: '1 1 220px', minWidth: '0', mdUpProps: { flex: '0 1 17em' } },
      children: [
        { type: 'we-text', props: { fontSize: '22px', lineHeight: '1' }, children: ['⌕'] },
        {
          type: 'we-input',
          props: {
            type: 'search',
            size: 'sm',
            fontFamily: MONO_FACE,
            flex: '1',
            placeholder: 'Search the archive',
            label: 'Search the archive',
            value: { $: 'local.q' },
            onInput: { $setLocal: 'q', value: { $: 'event.detail' } },
          },
        },
      ],
    },
  ],
};

const viewSwitch = (label: string, value: string): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', onClick: { $setLocal: 'view', value } },
  children: [
    micro([label], {
      textDecoration: { $: `local.view == '${value}' ? 'underline' : 'none'` },
      hoverProps: { textDecoration: 'underline' },
    }),
  ],
});

const viewBar: SchemaNode = {
  type: 'Row',
  props: { ax: 'between', ay: 'center', py: '15px' },
  children: [
    micro([{ $: `\`\${count(${RESULTS})} records\`` }], { textTransform: 'none' }),
    {
      type: 'Row',
      props: { gap: '0.4em', ay: 'center' },
      children: [viewSwitch('Plates', 'plates'), micro(['/']), viewSwitch('List', 'list')],
    },
  ],
};

/** The discipline, with its mark, and what kind of piece it is. */
const recordMeta = (r: string, spread = true): SchemaNode => ({
  type: spread ? 'Row' : 'Column',
  props: spread ? { ax: 'between', ay: 'center', gap: '8px' } : { gap: '4px' },
  children: [
    {
      type: 'Row',
      props: { ay: 'center', gap: '0.55em' },
      children: [glyph(`${r}.discipline`), micro([{ $: `${r}.discipline.name` }], { fontSize: fl(7, 0.6, 11) })],
    },
    micro([{ $: `${r}.kind == 'feature' ? 'Feature' : 'Article'` }], { fontSize: fl(7, 0.6, 11) }),
  ],
});

/** A record as a plate: the picture with its date on it, then its discipline and title. */
export const plateCard = (r: string): SchemaNode =>
  pressable(openDispatch(r), {
    type: 'Column',
    children: [
      photo(`${r}.plate.src`, { aspectRatio: '1.18', r: '5px' }, tone(r), photoStamp([date(`${r}.date`)])),
      {
        type: 'Column',
        props: { py: '10px', gap: '8px' },
        children: [
          recordMeta(r),
          headline([{ $: `${r}.title` }], fl(23, 2.3, 46), {
            lineHeight: '0.98',
            hoverProps: { textDecoration: 'underline' },
          }),
        ],
      },
    ],
  });

/** A record as a line of the index: a thumbnail, its discipline, its title, its date. */
const listRow = (r: string): SchemaNode =>
  pressable(openDispatch(r), {
    type: 'Grid',
    props: {
      template: cols('90px 1fr', '55px 1fr'),
      ay: 'center',
      gap: fl(10, 1.25, 18),
      p: '7px',
      borderTop: '1px solid border',
      hoverProps: { bg: 'surface' },
    },
    children: [
      photo(`${r}.plate.src`, { height: '64px', r: '2px' }, tone(r)),
      {
        type: 'Grid',
        props: { template: cols('145px minmax(0, 1fr) 12%', '1fr'), ay: 'center', gap: cq(1.6) },
        children: [
          recordMeta(r, false),
          headline([{ $: `${r}.title` }], fl(22, 2.3, 46), {
            lineHeight: '0.98',
            hoverProps: { textDecoration: 'underline' },
          }),
          {
            type: 'Row',
            props: { display: 'none', mdUpProps: { display: 'flex' } },
            children: [micro([date(`${r}.date`)])],
          },
        ],
      },
    ],
  });

const empty: SchemaNode = {
  type: 'Column',
  props: { ay: 'start', gap: '20px', py: cq(9) },
  children: [
    headline(['No matching records.'], '48px', { lineHeight: '1' }),
    inkButton(
      'Reset filters',
      [
        { $setLocal: 'q', value: '' },
        { $setLocal: 'discipline', value: '' },
      ],
      '18px',
    ),
  ],
};

const results: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${RESULTS}) == 0 && answered(local.dispatchesStatus)` },
    then: empty,
    else: {
      type: '$if',
      props: {
        condition: { $: "local.view == 'list'" },
        then: {
          type: 'Column',
          props: { borderBottom: '1px solid border' },
          children: [{ type: '$each', props: { items: { $: RESULTS }, as: 'r' }, children: [listRow('r')] }],
        },
        else: {
          type: 'Grid',
          props: {
            template: cols('repeat(4, minmax(0, 1fr))', 'repeat(2, minmax(0, 1fr))'),
            ay: 'start',
            gap: `${cq(2.4)} ${G}`,
          },
          children: [{ type: '$each', props: { items: { $: RESULTS }, as: 'r' }, children: [plateCard('r')] }],
        },
      },
    },
  },
};

export const archiveView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'field-notes-archive',
  meta: {
    name: 'Archives',
    description: 'Every dispatch, by discipline and by search, as plates or a list',
    icon: 'archive',
    role: 'view',
    segment: 'archive',
    requires: { catalogs: { core: '^1' }, contracts: { navigation: '^0.5', 'view-state': '^0.3' } },
  },
  type: 'Column',
  props: { width: '100%' },
  $queries: {
    dispatches: DISPATCH_QUERY,
    disciplines: { entity: 'Discipline', order: { position: 'asc' } },
  },
  $localState: {
    discipline: { type: 'string', initial: '', syncParam: 'discipline' },
    q: { type: 'string', initial: '', syncParam: 'q' },
    view: { type: 'string', initial: 'plates', syncParam: 'view' },
  },
  children: [
    rubric([rubricLink(['Field Notes / Current issue'], goTo('~/issue')), rubricText(['Permanent index'])]),
    {
      type: 'Row',
      props: { ax: 'between', ay: 'center', gap: G, pt: cq(2.3), pb: cq(2) },
      children: [
        headline(['Archives'], fl(57, 8.5, 160), { lineHeight: '0.88', letterSpacing: '-0.065em' }, 'h1'),
        barcode({ width: '15%', minWidth: '80px', height: fl(40, 4.9, 100) }),
      ],
    },
    tools,
    viewBar,
    results,
  ],
};
