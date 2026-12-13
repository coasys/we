/**
 * The reader: one dispatch, named by the address (`?id=`), or the newest when none is.
 *
 * A heading set huge beside its deck, the opening plate with the contributor's note on it, the
 * recordings a listening piece carries, then the chapters — text and plate, the plate swapping sides
 * from one chapter to the next — and three more to read alongside: the same discipline first.
 */
import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';

import {
  blackbar,
  cols,
  copy,
  cq,
  date,
  fl,
  G,
  goTo,
  headline,
  micro,
  MONO_FACE,
  openDispatch,
  photo,
  pressable,
  tone,
  WIDE,
  withValue,
} from '../marks.ts';
import { rubric, rubricLink, rubricText } from '../space.ts';
import { DISPATCH_QUERY, waveform } from './front.ts';

const D = 'local.dispatches';
const READING = 'navigation.params.id ? first(local.article) : first(local.latest)';
/** Three more: the same discipline first, then the newest of the rest. */
const ALONGSIDE = `slice(concat(${D}.filter(x, x.id != a.id && x.discipline.id == a.discipline.id), ${D}.filter(x, x.id != a.id && x.discipline.id != a.discipline.id)), 0, 3)`;

const FULL_INCLUDE = {
  plate: true,
  discipline: true,
  author: true,
  chapters: true,
  recordings: true,
};

/** Mono small print: a caption, a dateline, a tag. */
const small = (children: unknown[], props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-text',
  props: { fontFamily: MONO_FACE, fontSize: fl(11, 0.85, 15), lineHeight: '1.38', textTransform: 'none', ...props },
  children: children as SchemaNode['children'],
});

const heading: SchemaNode = {
  type: 'Grid',
  props: {
    template: cols('1.65fr 1fr'),
    ay: 'end',
    gap: fl(14, 4.5, 90),
    px: cq(0.36),
    pt: fl(22, 2.8, 56),
    pb: fl(22, 2.3, 44),
    borderBottom: '1px solid text',
  },
  children: [
    {
      type: 'Column',
      props: { gap: cq(1.1), minWidth: '0' },
      children: [
        micro([{ $: 'a.discipline.name' }]),
        headline([{ $: 'a.title' }], fl(40, 6.85, 134), { lineHeight: '0.88', letterSpacing: '-0.063em' }, 'h1'),
      ],
    },
    {
      type: 'Column',
      props: { ay: 'end', ax: 'start', gap: '8px' },
      children: [
        copy([{ $: 'a.dek' }], fl(19, 1.65, 32), { lineHeight: '1.2', maxWidth: fl(437, 38, 736) }),
        {
          type: 'we-text',
          props: { variant: 'label', fontSize: '16px', textTransform: 'none', mt: '6px' },
          children: [date('a.date')],
        },
        small([{ $: 'a.author.name' }], {
          fontSize: fl(11, 0.89, 16),
          letterSpacing: '-0.045em',
          borderBottom: '1px solid text',
        }),
      ],
    },
  ],
};

/** How the opening splits between plate and note: wider for plates, narrower for a listening piece. */
const OPENING = `${WIDE} ? (a.layout == 'listening' ? 'minmax(0, 0.72fr) 1fr' : a.layout == 'spatial' ? '0.93fr 1fr' : '1.35fr 0.74fr') : '1fr'`;

const opening: SchemaNode = {
  type: 'Grid',
  props: { template: { $: OPENING }, ay: 'center', gap: fl(17, 5, 100), mt: G, mb: cq(3) },
  children: [
    {
      type: 'Column',
      props: { gap: '8px', minWidth: '0' },
      children: [
        {
          type: 'Column',
          props: { r: '3px', overflow: 'hidden', bg: 'surface-sunken', ax: 'center' },
          children: [
            {
              type: 'we-image',
              props: {
                src: { $: 'a.plate.src' },
                alt: { $: 'a.caption' },
                fit: 'contain',
                width: '100%',
                maxHeight: { $: "a.layout == 'listening' ? '51vh' : '76vh'" },
              },
            },
          ],
        },
        {
          type: 'Row',
          props: { ax: 'between', gap: '15px' },
          children: [small(['Plate 01']), small([{ $: 'a.caption' }])],
        },
      ],
    },
    {
      type: 'Column',
      props: {
        alignSelf: 'center',
        gap: '22px',
        px: cq(1),
        py: fl(14, 2, 44),
        borderTop: '1px solid text',
        borderBottom: '1px solid text',
      },
      children: [
        micro([{ $: "`${a.discipline.name} / ${a.kind == 'feature' ? 'Plate notes' : 'Field note'}`" }]),
        {
          type: 'Column',
          props: { gap: '6px' },
          children: [
            copy([{ $: 'a.excerpt' }], fl(18, 1.52, 27), { lineHeight: '1.46', maxWidth: fl(522, 44, 783) }),
            {
              type: 'we-text',
              props: { variant: 'label', fontSize: fl(14, 1.1, 18), textTransform: 'none' },
              children: [{ $: '`${a.author.name} — ${a.author.role}`' }],
            },
          ],
        },
        {
          type: 'Row',
          props: { wrap: true, gap: '7px 18px' },
          children: [
            {
              type: '$each',
              props: { items: { $: 'a.tags' }, as: 'tag' },
              children: [
                {
                  type: 'we-button',
                  props: { variant: 'bare', onClick: goTo('~/archive', '{ q: tag }') },
                  children: [small([{ $: 'tag' }], { textDecoration: 'underline' })],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

/**
 * The recordings a piece carries, each with its trace and a way to play it. Which one is playing
 * rides the address (`?play=` its place in the list), so "Play the selection" on the front page opens
 * the reader already playing. A playing recording is a `we-audio` drawn for as long as it plays, and
 * looped, as a field recording is listened to: pressing again stops it.
 */
const playback: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(a.recordings) > 0' },
    then: {
      type: 'Column',
      props: { id: 'fn-media', width: '100%', maxWidth: '930px', mx: 'auto', my: '28px', border: '1px solid text' },
      children: [
        blackbar(
          ['Playback'],
          [micro([{ $: "`${count(a.recordings)} source${count(a.recordings) > 1 ? 's' : ''}`" }])],
        ),
        {
          type: '$each',
          props: { items: { $: 'a.recordings' }, as: 'm' },
          children: [
            {
              type: 'Column',
              props: { p: '16px', borderTop: '1px solid border' },
              children: [
                {
                  type: 'Row',
                  props: { gap: '14px' },
                  children: [
                    small([{ $: "local.playing == index ? 'Playing' : 'Audio'" }], {
                      fontSize: '14px',
                      fontWeight: '700',
                    }),
                    small([{ $: 'm.title' }], { fontSize: '14px' }),
                  ],
                },
                {
                  type: 'Column',
                  props: {
                    opacity: { $: 'local.playing == index ? 1 : 0.45' },
                    transition: 'opacity 300 ease',
                  },
                  children: [waveform('a.id + m.title', '46px')],
                },
                {
                  type: 'we-button',
                  props: {
                    variant: 'outline',
                    alignSelf: 'start',
                    onClick: { $setLocal: 'playing', value: { $: 'local.playing == index ? -1 : index' } },
                  },
                  children: [{ $: "local.playing == index ? '■ Stop' : '▶ Listen'" }],
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: 'local.playing == index' },
                    then: { type: 'we-audio', props: { src: { $: 'm.audioUrl' }, autoplay: true, loop: true } },
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

/** A chapter's plate and its caption. */
const figure: SchemaNode = {
  type: 'Column',
  props: { gap: '8px', minWidth: '0' },
  children: [
    photo('ch.figure.src', { aspectRatio: '1.3', r: '3px' }, tone('ch')),
    small([{ $: 'ch.caption' }], { fontSize: fl(10, 0.82, 13), lineHeight: '1.45' }),
  ],
};

/** Whether this chapter's plate goes on the left: every other one, where there is room for two. */
const PLATE_LEFT = `${WIDE} && ch.figure && index % 2 == 1`;
/*
  Every other chapter of a spatial piece is set on a grey sheet. Written as a lookup by layout rather
  than a comparison with it, so no layout name stands where the validator reads a space or a colour.
*/

/** One chapter: its words beside its plate; without a plate, a single narrower column. */
const chapters: SchemaNode = {
  type: '$each',
  props: { items: { $: 'a.chapters.map(c, local.chapters.find(x, x.id == c.id)).filter(c, c)' }, as: 'ch' },
  children: [
    {
      type: 'Grid',
      props: {
        template: { $: `${WIDE} && ch.figure ? (index % 2 == 1 ? '1.1fr 1fr' : '1fr 1.1fr') : '1fr'` },
        ay: 'center',
        gap: fl(17, 5, 100),
        width: { $: `${WIDE} && ch.figure ? 'calc(100% - ${cq(4)})' : '100%'` },
        maxWidth: { $: "ch.figure ? 'none' : '760px'" },
        mx: 'auto',
        my: fl(32, 5, 90),
        p: { $: `index % 2 == 1 ? { spatial: '${G}', plates: '0', listening: '0' }[a.layout] : '0'` },
        bg: {
          $: "index % 2 == 1 ? { spatial: 'surface-sunken', plates: 'transparent', listening: 'transparent' }[a.layout] : 'transparent'",
        },
      },
      children: [
        { type: '$if', props: { condition: { $: PLATE_LEFT }, then: figure } },
        {
          type: 'Column',
          props: { gap: '0.85em', minWidth: '0' },
          children: [
            micro([{ $: "`${index < 9 ? '0' : ''}${index + 1} / ${a.discipline.name}`" }]),
            headline([{ $: 'ch.heading' }], fl(26, 3.1, 60), { lineHeight: '0.95', mt: '8px', mb: '8px' }),
            {
              type: '$each',
              props: { items: { $: 'ch.paragraphs' }, as: 'para' },
              children: [copy([{ $: 'para' }], fl(18, 1.52, 27), { lineHeight: '1.46', maxWidth: fl(522, 44, 783) })],
            },
          ],
        },
        { type: '$if', props: { condition: { $: `ch.figure && !(${PLATE_LEFT})` }, then: figure } },
      ],
    },
  ],
};

const alongside: SchemaNode = {
  type: 'Column',
  children: [
    blackbar(['Read alongside']),
    {
      type: 'Grid',
      props: { template: cols('repeat(3, minmax(0, 1fr))', '1fr 1fr'), ay: 'start', gap: G, py: G },
      children: [
        {
          type: '$each',
          props: { items: { $: ALONGSIDE }, as: 'r' },
          children: [
            pressable(
              // The next piece opens silent: what was playing belongs to the one being left.
              [{ $setLocal: 'playing', value: -1 }, ...openDispatch('r')],
              {
                type: 'Column',
                props: { gap: '3px' },
                children: [
                  photo('r.plate.src', { aspectRatio: '1.9', mb: '8px' }, tone('r')),
                  {
                    type: 'Row',
                    props: { gap: '0.4em' },
                    children: [micro([{ $: '`${r.discipline.name} /`' }]), micro([date('r.date')])],
                  },
                  headline(
                    [{ $: 'r.title' }],
                    fl(19, 1.8, 35),
                    { lineHeight: '1', hoverProps: { textDecoration: 'underline' } },
                    'h3',
                  ),
                ],
              },
              { display: { $: `index == 2 && !(${WIDE}) ? 'none' : 'block'` } },
            ),
          ],
        },
      ],
    },
  ],
};

const tailLink = (label: string, onClick: SchemaProp): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', onClick },
  children: [small([label], { fontSize: '12px', borderBottom: '1px solid text', hoverProps: { color: 'text-muted' } })],
});

export const readView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'field-notes-read',
  meta: {
    name: 'Read',
    description: 'One dispatch, opened: heading, plates, chapters and what to read alongside',
    icon: 'book-open-text',
    role: 'view',
    segment: 'read',
    requires: { catalogs: { core: '^1' }, contracts: { navigation: '^0.5', 'view-state': '^0.2' } },
  },
  type: 'Column',
  props: { width: '100%' },
  $queries: {
    article: {
      entity: 'Dispatch',
      where: { id: { $: 'navigation.params.id' } },
      include: FULL_INCLUDE,
      limit: 1,
      when: { $: 'navigation.params.id' },
    },
    latest: {
      entity: 'Dispatch',
      include: FULL_INCLUDE,
      order: { createdAt: 'desc' },
      limit: 1,
      when: { $: '!navigation.params.id' },
    },
    // Chapters with their plates, matched to the dispatch's own by id: a plate two relations away
    // is read here rather than through a nested include.
    chapters: { entity: 'Chapter', include: { figure: true }, order: { position: 'asc' }, limit: 200 },
    dispatches: DISPATCH_QUERY,
    issue: { entity: 'Issue', order: { number: 'desc' }, limit: 1 },
  },
  $localState: { playing: { type: 'number', initial: -1, syncParam: 'play' } },
  children: [
    withValue(
      READING,
      'a',
      rubric([
        withValue(
          'first(local.issue)',
          'issue',
          rubricLink([{ $: '`Field Notes / Issue ${issue.number}`' }], goTo('~/issue')),
        ),
        rubricText([{ $: "a.kind == 'feature' ? 'Featured selection' : 'Archive article'" }]),
        rubricLink([{ $: 'a.discipline.name' }], goTo('~/archive', '{ discipline: a.discipline.name }')),
      ]),
      heading,
      opening,
      playback,
      chapters,
      alongside,
      {
        type: 'Row',
        props: { ax: 'between', pt: cq(1.5), pb: cq(2.2) },
        children: [
          tailLink('All archive records', goTo('~/archive')),
          tailLink('Week in review', goTo('~/issue', undefined, 'fn-week')),
        ],
      },
    ),
  ],
};
