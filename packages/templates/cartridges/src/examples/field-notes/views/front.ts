/**
 * The front page: an issue, laid out as an arrangement of named slots rather than a feed.
 *
 * Three columns of unequal width (2.06 : 0.96 : 1.04) under the masthead, then full-width bands —
 * the week in review, the articles desk, the feature index beside a field file, and the radar. Each
 * slot reads the dispatch the issue names for it; only "Recent soundings" (the newest dispatch per
 * contributor) and "On the radar" (the newest six that are not features) are worked out from all of
 * them.
 */
import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';

import {
  barcode,
  blackbar,
  COLOUR_TONE,
  cols,
  copy,
  cq,
  date,
  fl,
  G,
  goTo,
  headline,
  inkButton,
  micro,
  MONO_FACE,
  MONO_TONE,
  openDispatch,
  panel,
  photo,
  photoStamp,
  pressable,
  readLink,
  stamp,
  tone,
  TOP,
  WIDE,
  withValue,
} from '../marks.ts';

const D = 'local.dispatches';
const ISSUE = 'first(local.issue)';
const slot = (name: string) => `${D}.find(a, a.id == ${ISSUE}.${name})`;
const slots = (name: string) => `${ISSUE}.${name}.map(id, ${D}.find(a, a.id == id)).filter(a, a)`;

export const DISPATCH_QUERY = {
  entity: 'Dispatch',
  include: { plate: true, discipline: true, author: true },
  order: { createdAt: 'desc' },
  limit: 60,
};

/** The newest dispatch by each contributor, three of them. */
export const RECENT = `slice(distinct(${D}.map(a, a.author.id)).map(who, ${D}.find(a, a.author.id == who)), 0, 3)`;
/** The newest six that are not features. */
export const RADAR = `slice(${D}.filter(a, a.kind != 'feature'), 0, 6)`;

/* ---------- primary column ---------- */

const cover: SchemaNode = withValue(
  slot('cover'),
  'c',
  pressable(openDispatch('c'), {
    type: 'Column',
    props: {
      position: 'relative',
      aspectRatio: '2.24',
      r: '6px',
      overflow: 'hidden',
      mdUpProps: { height: TOP, aspectRatio: 'auto' },
    },
    children: [
      photo(
        'c.plate.src',
        { height: '100%' },
        { filter: 'contrast(1.13)', objectPosition: '50% 49%', hoverProps: { filter: 'none' } },
      ),
      withValue(ISSUE, 'issue', {
        type: 'Row',
        props: {
          position: 'absolute',
          top: fl(8, 0.88, 16),
          left: cq(0.85),
          right: cq(0.85),
          ax: 'between',
          ay: 'center',
          gap: '5px',
          px: cq(0.58),
          pt: cq(0.38),
          pb: cq(0.45),
          border: '1.5px solid border-strong',
          r: '7px',
          bg: 'rgba(208, 208, 208, 0.79)',
        },
        children: [
          {
            type: 'we-text',
            props: {
              variant: 'heading-md',
              tag: 'span',
              fontSize: fl(11, 1.78, 32),
              lineHeight: '1.1',
              letterSpacing: '-0.035em',
              whiteSpace: 'nowrap',
              truncate: true,
            },
            children: [{ $: 'issue.tagline' }],
          },
          {
            type: 'we-text',
            props: {
              variant: 'heading-md',
              tag: 'span',
              fontSize: fl(11, 1.78, 32),
              lineHeight: '1.1',
              letterSpacing: '-0.035em',
              whiteSpace: 'nowrap',
            },
            children: [{ $: '`/ Issue ${issue.number} / ${issue.year}`' }],
          },
        ],
      }),
      {
        type: 'Row',
        props: {
          position: 'absolute',
          left: '2%',
          right: '2%',
          bottom: '4%',
          ax: 'between',
          ay: 'end',
          color: 'white',
          pointerEvents: 'none',
        },
        children: [
          micro([date('c.date')], { pl: '5px', borderLeft: '2px solid white' }),
          micro([{ $: '`${c.discipline.name} / Cover plate`' }]),
        ],
      },
    ],
  }),
);

/** The tone wedge beside the interview: two stacked gradients, the issue number turned on its side. */
const densityWedge: SchemaNode = {
  type: 'Column',
  props: {
    position: 'absolute',
    top: '0',
    right: '0',
    width: '17%',
    height: '82%',
    rt: '6px',
    bgImage: 'linear-gradient(#343434, transparent), linear-gradient(90deg, #d8d8d8 49%, #efefef 49%)',
    pointerEvents: 'none',
  },
  children: [
    withValue(ISSUE, 'issue', {
      type: 'we-text',
      props: {
        position: 'absolute',
        top: '14px',
        right: '0',
        rotate: 90,
        fontFamily: MONO_FACE,
        fontSize: '9px',
        color: '#b5b5b5',
      },
      children: [{ $: 'round(issue.number)' }],
    }),
  ],
};

const featureSpread: SchemaNode = withValue(slot('portrait'), 'p', {
  type: 'Grid',
  props: { template: '1.07fr 1fr', gap: fl(12, 1.48, 28), mt: G },
  children: [
    pressable(
      openDispatch('p'),
      photo(
        'p.plate.src',
        { aspectRatio: '0.687', r: '6px' },
        MONO_TONE,
        photoStamp([{ $: 'p.discipline.name' }], true),
      ),
    ),
    {
      type: 'Column',
      props: { position: 'relative', minWidth: '0', pt: '4px', pb: '6px' },
      children: [
        densityWedge,
        {
          type: 'Column',
          props: { position: 'relative', zIndex: 1, width: '76%', pr: '5px', gap: '5px' },
          children: [
            micro([{ $: 'p.discipline.name' }]),
            pressable(
              openDispatch('p'),
              headline([{ $: 'p.title' }], fl(21, 2, 38), {
                lineHeight: '0.97',
                letterSpacing: '-0.025em',
                hoverProps: { textDecoration: 'underline' },
              }),
            ),
            {
              type: 'we-text',
              props: {
                variant: 'heading-sm',
                tag: 'p',
                fontSize: fl(12, 1, 18),
                lineHeight: '1',
                letterSpacing: '-0.02em',
                maxWidth: fl(90, 7.5, 135),
                mt: cq(0.4),
              },
              children: [{ $: 'p.dek' }],
            },
            { type: 'Row', props: { mt: cq(1.2) }, children: [readLink('Open feature', openDispatch('p'))] },
          ],
        },
        micro([date('p.date')], { width: '60%', mt: 'auto', pt: cq(1.5) }),
        {
          type: 'Row',
          props: { ax: 'between', ay: 'center', width: '100%', mt: fl(15, 3.3, 60) },
          children: [
            stamp(0),
            { type: 'we-text', props: { fontFamily: MONO_FACE, fontSize: '14px' }, children: ['⌖'] },
          ],
        },
      ],
    },
  ],
});

const essayPair: SchemaNode = {
  type: '$animate',
  props: {
    scrollReveal: -40,
    enterTransition: [
      { type: 'fade', duration: 450 },
      { type: 'slide', direction: 'up', distance: '4px', duration: 450 },
    ],
  },
  children: [
    withValue(slot('essay'), 'e', {
      type: 'Grid',
      props: { template: '1.07fr 1fr', gap: fl(12, 1.48, 28), mt: G },
      children: [
        {
          type: 'Column',
          props: { px: cq(1), py: cq(0.6), gap: cq(0.6) },
          children: [
            micro([{ $: '`${e.discipline.name} / Reading room`' }]),
            pressable(
              openDispatch('e'),
              headline([{ $: 'e.title' }], fl(28, 2.55, 50), {
                lineHeight: '0.95',
                hoverProps: { textDecoration: 'underline' },
              }),
            ),
            copy([{ $: 'e.excerpt' }], fl(16, 1.42, 26), { lineHeight: '1.16', maxWidth: fl(232, 20.6, 377) }),
            { type: 'Row', props: { mt: cq(0.8) }, children: [readLink('Read the file', openDispatch('e'))] },
          ],
        },
        pressable(
          openDispatch('e'),
          photo('e.plate.src', { aspectRatio: '1.13', r: '6px' }, tone('e'), photoStamp([{ $: 'e.discipline.name' }])),
        ),
      ],
    }),
  ],
};

const registerStrip: SchemaNode = {
  type: 'Row',
  props: { ax: 'between', ay: 'center', mt: G, p: cq(1.1), r: '5px', bg: 'surface-sunken', gap: '300' },
  children: [
    {
      type: 'we-text',
      props: {
        fontFamily: MONO_FACE,
        fontWeight: '700',
        fontSize: fl(17, 1.8, 26),
        lineHeight: '1',
        letterSpacing: '-0.1em',
      },
      children: ['Scale 1:25'],
    },
    barcode({ width: '25%', height: '18px' }),
    {
      type: 'we-button',
      props: { variant: 'bare', onClick: goTo('~/archive') },
      children: [micro(['Open the archive ↗'], { hoverProps: { textDecoration: 'underline' } })],
    },
  ],
};

const primary: SchemaNode = {
  type: 'Column',
  props: { minWidth: '0' },
  children: [cover, featureSpread, essayPair, registerStrip],
};

/* ---------- middle column ---------- */

/** Bar heights for a waveform: a sine envelope the design draws, with each record's own noise in it. */
const WAVE = Array.from({ length: 64 }, (_, i) => ({ i, m: +Math.abs(Math.sin(i / 6)).toFixed(2) }));

export const waveform = (seed: string, height: string): SchemaNode => ({
  type: 'Row',
  props: {
    ay: 'center',
    gap: '1.5px',
    height,
    my: '8px',
    overflow: 'hidden',
    bgImage: 'linear-gradient(transparent 49%, #888888 50%, transparent 51%)',
  },
  children: [
    {
      type: '$each',
      props: { items: WAVE, as: 'bar' },
      children: [
        {
          type: 'Row',
          props: {
            flex: '1',
            minWidth: '1px',
            bg: '#333333',
            opacity: 0.9,
            height: { $: `\`\${round(18 + hash(${seed} + bar.i, 100) * 0.82 * bar.m)}%\`` },
          },
        },
      ],
    },
  ],
});

/** The cover story's kicker and headline. */
const leadTitle: SchemaNode = {
  type: 'Column',
  props: { position: 'relative', gap: '6px', pr: '14px' },
  children: [
    micro([{ $: '`Cover story / ${c.discipline.name}`' }]),
    pressable(
      openDispatch('c'),
      headline(
        [{ $: 'c.title' }],
        fl(28, 2.8, 56),
        { lineHeight: '0.93', letterSpacing: '-0.045em', hoverProps: { textDecoration: 'underline' } },
        'h1',
      ),
    ),
    {
      type: 'we-text',
      props: {
        position: 'absolute',
        top: '0',
        right: '0',
        fontFamily: 'Arial, sans-serif',
        fontWeight: '700',
        fontSize: '13px',
      },
      children: ['®'],
    },
  ],
};

/** Its date, the way in, and the field recording to play. */
const leadMeta: SchemaNode[] = [
  micro([date('c.date')], { mt: fl(10, 1.25, 22) }),
  {
    type: 'we-button',
    props: { variant: 'bare', onClick: openDispatch('c'), alignSelf: 'start', mt: '8px' },
    children: [
      {
        type: 'we-text',
        props: {
          fontFamily: MONO_FACE,
          fontSize: fl(10, 0.8, 14),
          lineHeight: '1.2',
          textTransform: 'uppercase',
          hoverProps: { textDecoration: 'underline' },
        },
        children: ['Read the feature ↗'],
      },
    ],
  },
  withValue(
    slot('signal'),
    's',
    pressable(
      // Opens the reader already playing the first recording, at the player.
      goTo('~/read', '{ id: s.id, play: 0 }', 'fn-media'),
      {
        type: 'Column',
        props: {
          gap: '5px',
          p: '10px',
          r: '4px',
          bg: 'surface-inverse',
          color: 'on-inverse',
          hoverProps: { bg: '#303030' },
        },
        children: [
          micro(['Field recording']),
          headline(
            ['Play the selection ▸'],
            fl(17, 1.48, 29),
            { lineHeight: '1.05', letterSpacing: '-0.02em' },
            'span',
          ),
        ],
      },
      { mt: 'auto' },
    ),
  ),
];

const leadStory: SchemaNode = withValue(slot('cover'), 'c', {
  type: 'Column',
  props: { height: TOP, minHeight: '0' },
  children: [leadTitle, ...leadMeta],
});

/** On a phone the headline and the rest stand side by side. */
const leadPhone: SchemaNode = withValue(slot('cover'), 'c', {
  type: 'Grid',
  props: { template: 'minmax(0, 1.1fr) minmax(0, 1fr)', gap: G, ay: 'start' },
  children: [leadTitle, { type: 'Column', props: { gap: '6px' }, children: leadMeta }],
});

const signalSheet: SchemaNode = withValue(
  slot('signal'),
  's',
  pressable(
    openDispatch('s'),
    {
      type: 'Column',
      props: { ay: 'between', minHeight: fl(153, 13.6, 245), pt: cq(0.35), px: cq(0.45), pb: cq(0.8) },
      children: [
        micro([{ $: '`${s.discipline.name} / Listening notes`' }]),
        waveform('s.id', fl(28, 3.2, 58)),
        headline([{ $: 's.title' }], fl(19, 1.85, 35), {
          lineHeight: '0.98',
          hoverProps: { textDecoration: 'underline' },
        }),
        micro([date('s.date')], { mt: '8px' }),
      ],
    },
    { mt: G },
  ),
);

const spatialStudies: SchemaNode = withValue(slot('spatial'), 'sp', {
  type: 'Column',
  children: [
    pressable(
      openDispatch('sp'),
      panel(
        [
          blackbar(['Spatial studies'], [], { px: cq(1), py: cq(0.78) }),
          photo('sp.plate.src', { aspectRatio: '0.75' }, MONO_TONE, photoStamp([date('sp.date')])),
        ],
        { bg: 'transparent' },
      ),
      { mt: G },
    ),
    pressable(
      openDispatch('sp'),
      {
        type: 'we-text',
        props: {
          variant: 'heading-sm',
          tag: 'p',
          fontSize: fl(17, 1.6, 29),
          lineHeight: '1.05',
          letterSpacing: '-0.02em',
          hoverProps: { textDecoration: 'underline' },
        },
        children: [{ $: 'sp.title' }],
      },
      { mt: cq(1.55), px: cq(0.25) },
    ),
  ],
});

const sideEditorial: SchemaNode = {
  type: 'Column',
  props: { mt: cq(3.1), gap: '10px' },
  children: [
    stamp(1),
    headline(['Week\nin review'], fl(28, 2.55, 50), { lineHeight: '0.95', whiteSpace: 'pre-line' }),
    readLink('Read the weekly roundup', { $invoke: 'viewState.scrollToId', args: ['fn-week'] }),
  ],
};

const middle: SchemaNode = {
  type: 'Column',
  props: { minWidth: '0' },
  children: [leadStory, signalSheet, spatialStudies, sideEditorial],
};

/* ---------- right column ---------- */

const mapTable: SchemaNode = pressable(
  goTo('~/archive'),
  panel([
    blackbar(['Map table'], [stamp(1, '#e0e0e0', '17px')]),
    {
      type: 'Grid',
      props: { template: '0.7fr 1.54fr', height: fl(163, 16.2, 300), minHeight: '0', p: '5px' },
      children: [
        {
          type: 'Column',
          props: { ay: 'between', ax: 'start', px: '3px', py: '6px' },
          children: [
            withValue(ISSUE, 'issue', micro([{ $: '`MT–${issue.number}`' }])),
            {
              type: 'we-text',
              props: { variant: 'label', fontSize: fl(12, 1.25, 24), lineHeight: '0.96', whiteSpace: 'pre-line' },
              children: ['Visual\narchive'],
            },
            micro(['Open board ↗'], { width: '91%', pt: '6px', borderTop: '1px solid text' }),
          ],
        },
        withValue(`${ISSUE}.boardPlate`, 'board', {
          type: 'we-image',
          props: {
            src: { $: 'board.src' },
            alt: '',
            fit: 'cover',
            width: '100%',
            height: '100%',
            minHeight: '0',
            blend: 'multiply',
            filter: 'grayscale(1)',
            hoverProps: { filter: 'none' },
          },
        }),
      ],
    },
  ]),
);

export const recentPanel = (items: string): SchemaNode =>
  panel([
    blackbar(['Recent soundings'], [micro(['Latest entries'], { color: 'surface-sunken', fontSize: fl(8, 0.57, 11) })]),
    {
      type: 'Column',
      props: { px: cq(0.9), pt: cq(0.8), pb: cq(0.6) },
      children: [
        {
          type: '$each',
          props: { items: { $: items }, as: 'r' },
          children: [
            pressable(openDispatch('r'), {
              type: 'Column',
              props: { gap: '3px', pt: '7px', pb: '8px', borderBottom: '1px solid border' },
              children: [
                {
                  type: 'Row',
                  props: { gap: '0.5em', ay: 'center' },
                  children: [micro([{ $: '`${r.discipline.name} ·`' }]), micro([date('r.date', true)])],
                },
                {
                  type: 'we-text',
                  props: {
                    variant: 'heading-sm',
                    tag: 'h3',
                    fontSize: fl(16, 1.24, 24),
                    fontWeight: '600',
                    lineHeight: '1.04',
                    letterSpacing: '-0.024em',
                    textTransform: 'none',
                    hoverProps: { textDecoration: 'underline' },
                  },
                  children: [{ $: 'r.title' }],
                },
              ],
            }),
          ],
        },
        {
          type: 'we-button',
          props: {
            variant: 'bare',
            alignSelf: 'start',
            // The radar is the last band of the front page; from a part drawn elsewhere, it goes there.
            onClick: goTo('~/issue', undefined, 'fn-radar'),
          },
          children: [micro(['Open the radar ↗'], { textDecoration: 'underline', pt: '10px', pb: '3px' })],
        },
      ],
    },
  ]);

const chromaLink: SchemaNode = withValue(
  slot('chroma'),
  'ch',
  pressable(openDispatch('ch'), {
    type: 'Grid',
    props: { template: '1.18fr 0.85fr', gap: cq(1.4), px: cq(0.65), pt: cq(0.28), pb: cq(0.45) },
    children: [
      photo('ch.plate.src', { aspectRatio: '1.36' }, COLOUR_TONE),
      {
        type: 'Column',
        props: { ay: 'between', minWidth: '0', pt: '2px', pb: cq(0.4) },
        children: [
          micro([{ $: 'ch.discipline.name' }]),
          headline(
            [{ $: 'ch.title' }],
            fl(12, 1.08, 23),
            { lineHeight: '1', hoverProps: { textDecoration: 'underline' } },
            'h3',
          ),
        ],
      },
    ],
  }),
);

const surveyFile: SchemaNode = withValue(
  slot('survey'),
  'st',
  pressable(openDispatch('st'), {
    type: 'Column',
    props: { p: cq(0.8), r: '6px', bg: 'surface' },
    children: [
      headline(['Survey file'], fl(18, 1.55, 29), { lineHeight: '1' }),
      {
        type: 'we-text',
        props: {
          variant: 'heading-sm',
          tag: 'p',
          fontSize: fl(14, 1.18, 22),
          lineHeight: '1',
          letterSpacing: '-0.02em',
        },
        children: [{ $: 'st.title' }],
      },
      photo('st.plate.src', { aspectRatio: '1.22', my: cq(0.65) }, tone('st')),
      micro([date('st.date')]),
    ],
  }),
);

/** A ruled box on the submission form: a real input, drawn as the design's outlined slot. */
const field = (label: string, key: string, flex = '1'): SchemaNode => ({
  type: 'we-input',
  props: {
    size: 'sm',
    flex,
    minWidth: '0',
    placeholder: label,
    label,
    value: { $: `local.${key}` },
    onInput: { $setLocal: key, value: { $: 'event.detail' } },
    ...(key === 'email' ? { type: 'email' } : {}),
    fontFamily: MONO_FACE,
    fontSize: '13px',
    bg: 'transparent',
    border: '1px solid text',
    r: '2px',
  },
});

const PITCH_FIELDS = ['name', 'email', 'note'];

/**
 * The submission form: a pitch for the editors, filed as a `Pitch` record. Only the place or field
 * note is needed; once it is sent the form empties and says so.
 */
const submissionMini: SchemaNode = {
  type: 'Column',
  $localState: {
    ...Object.fromEntries(PITCH_FIELDS.map((key) => [key, { type: 'string', initial: '' }])),
    sent: { type: 'boolean', initial: false },
    missing: { type: 'boolean', initial: false },
  },
  children: [
    panel([
      blackbar(
        ['Submission form'],
        [{ type: 'we-text', props: { variant: 'heading-sm', fontSize: '24px' }, children: ['+'] }],
        {},
      ),
      {
        type: 'Column',
        props: { gap: '5px', px: '8px', pt: '8px', pb: '6px' },
        children: [
          { type: 'Row', props: { gap: '5px' }, children: [field('Name', 'name'), field('Email', 'email')] },
          field('Place / field note', 'note', 'none'),
        ],
      },
      {
        type: 'Row',
        props: { ax: 'between', ay: 'center', gap: '8px', px: '8px', pb: '7px' },
        children: [
          micro(
            [
              {
                $: "local.missing ? 'Name a place or a field note first' : local.sent ? 'Sent to the desk. Thank you' : ''",
              },
            ],
            { textTransform: 'none' },
          ),
          inkButton('Send to the pitch desk ↗', {
            $if: {
              condition: { $: "trim(local.note) != ''" },
              then: [
                {
                  $invoke: 'record.create',
                  args: [
                    'Pitch',
                    {
                      name: { $: 'trim(local.name)' },
                      email: { $: 'trim(local.email)' },
                      note: { $: 'trim(local.note)' },
                    },
                  ],
                },
                ...PITCH_FIELDS.map((key) => ({ $setLocal: key, value: '' })),
                { $setLocal: 'missing', value: false },
                { $setLocal: 'sent', value: true },
              ],
              else: [
                { $setLocal: 'missing', value: true },
                { $setLocal: 'sent', value: false },
              ],
            },
          }),
        ],
      },
    ]),
  ],
};

const right: SchemaNode = {
  type: 'Column',
  props: { minWidth: '0', gap: G },
  children: [mapTable, recentPanel(RECENT), chromaLink, surveyFile, submissionMini],
};

/**
 * On a phone the three columns are dealt into one sequence, some of it in pairs — the cover, the
 * lead, the interview, then the signal beside the map table — rather than stacked column by column,
 * which would put the map table under a screenful of the middle column.
 */
const pair = (...children: SchemaNode[]): SchemaNode => ({
  type: 'Grid',
  props: { template: 'minmax(0, 1fr) minmax(0, 1fr)', gap: G, ay: 'start' },
  children,
});

const phone: SchemaNode = {
  type: 'Column',
  props: { gap: G },
  children: [
    cover,
    leadPhone,
    featureSpread,
    pair(signalSheet, mapTable),
    pair(spatialStudies, { type: 'Column', props: { gap: G }, children: [chromaLink, surveyFile] }),
    essayPair,
    registerStrip,
    recentPanel(RECENT),
    sideEditorial,
    submissionMini,
  ],
};

/* ---------- full-width bands ---------- */

const deskHeading = (title: string, end: SchemaNode): SchemaNode => ({
  type: 'Row',
  props: { ax: 'between', ay: 'end', px: cq(0.5), pb: '10px', borderBottom: '1px solid text', gap: '300' },
  children: [headline([title], fl(36, 4.3, 78), { lineHeight: '0.94', letterSpacing: '-0.055em' }), end],
});

const bandLink = (children: unknown[], onClick: SchemaProp): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', onClick, mb: '4px' },
  children: [
    {
      type: 'Row',
      props: { gap: '0.4em', hoverProps: { textDecoration: 'underline' } },
      children: [micro(children)],
    },
  ],
});

const weekBand: SchemaNode = {
  type: 'Column',
  props: { id: 'fn-week', borderTop: '2px solid text', pt: '12px' },
  children: [
    deskHeading(
      'Week in review',
      withValue(ISSUE, 'issue', {
        type: 'Row',
        props: { gap: '0.4em', mb: '4px' },
        children: [
          micro([
            {
              type: 'we-timestamp',
              props: {
                value: { $: 'issue.weekStart' },
                locale: 'en-GB',
                day: 'numeric',
                month: 'short',
                timeZone: 'UTC',
              },
            },
          ]),
          micro(['—']),
          micro([
            {
              type: 'we-timestamp',
              props: {
                value: { $: 'issue.weekEnd' },
                locale: 'en-GB',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                timeZone: 'UTC',
              },
            },
          ]),
          micro(['↗']),
        ],
      }),
    ),
    {
      type: 'Grid',
      props: { template: cols('1.4fr 1fr 1fr 1fr', '1fr 1fr'), gap: G, pt: G },
      children: [
        {
          type: '$each',
          props: { items: { $: slots('week') }, as: 'r' },
          children: [
            pressable(openDispatch('r'), {
              type: 'Column',
              props: { gap: '4px' },
              children: [
                photo(
                  'r.plate.src',
                  { aspectRatio: '1.65', mb: '4px' },
                  {
                    filter: { $: "index % 3 == 1 ? 'grayscale(1) contrast(1.035)' : 'none'" },
                    hoverProps: { filter: 'none' },
                  },
                ),
                micro([{ $: 'r.discipline.name' }]),
                headline(
                  [{ $: 'r.title' }],
                  fl(19, 1.8, 36),
                  { lineHeight: '1.02', hoverProps: { textDecoration: 'underline' } },
                  'h3',
                ),
              ],
            }),
          ],
        },
      ],
    },
  ],
};

const articlesDesk: SchemaNode = {
  type: 'Column',
  props: { borderTop: '2px solid text', pt: '10px' },
  children: [
    deskHeading('Articles', bandLink(['Browse records ↗'], goTo('~/archive'))),
    {
      type: 'Grid',
      props: { template: cols('1.15fr 1fr'), gap: G, py: G },
      children: [
        withValue(
          slot('deskLead'),
          'lead',
          pressable(openDispatch('lead'), {
            type: 'Grid',
            props: { template: cols('1.1fr 0.84fr'), ay: 'center', gap: cq(1.3) },
            children: [
              photo(
                'lead.plate.src',
                { height: '100%', minHeight: '220px', r: '4px' },
                { filter: 'grayscale(1) contrast(1.035)', hoverProps: { filter: 'none' } },
              ),
              {
                type: 'Column',
                props: { gap: '8px' },
                children: [
                  {
                    type: 'Row',
                    props: { gap: '0.4em' },
                    children: [micro([{ $: '`${lead.discipline.name} /`' }]), micro([date('lead.date')])],
                  },
                  headline(
                    [{ $: 'lead.title' }],
                    fl(32, 3.3, 60),
                    { hoverProps: { textDecoration: 'underline' } },
                    'h3',
                  ),
                  copy([{ $: 'lead.dek' }], fl(16, 1.35, 23), { lineHeight: '1.35' }),
                ],
              },
            ],
          }),
        ),
        {
          type: 'Column',
          children: [
            {
              type: '$each',
              props: { items: { $: slots('desk') }, as: 'r' },
              children: [
                pressable(openDispatch('r'), {
                  type: 'Grid',
                  props: {
                    template: 'clamp(54px, 5cqi, 80px) 1fr auto',
                    ay: 'center',
                    gap: '12px',
                    py: '6px',
                    borderBottom: '1px solid border',
                  },
                  children: [
                    photo('r.plate.src', { aspectRatio: '1.7', r: '2px' }, tone('r')),
                    {
                      type: 'Column',
                      props: { gap: '4px', minWidth: '0' },
                      children: [
                        micro([{ $: 'r.discipline.name' }]),
                        headline(
                          [{ $: 'r.title' }],
                          fl(20, 1.76, 34),
                          { hoverProps: { textDecoration: 'underline' } },
                          'h3',
                        ),
                      ],
                    },
                    micro(['↗']),
                  ],
                }),
              ],
            },
          ],
        },
      ],
    },
  ],
};

export const featureIndex = (items: string): SchemaNode =>
  panel(
    [
      blackbar(['Feature index'], [stamp(0, '#e0e0e0', '17px')]),
      {
        type: 'Column',
        props: { px: cq(0.8) },
        children: [
          {
            type: '$each',
            props: { items: { $: items }, as: 'r' },
            children: [
              pressable(openDispatch('r'), {
                type: 'Grid',
                props: {
                  template: '4.9em 1fr auto',
                  ay: 'center',
                  gap: '8px',
                  py: cq(0.63),
                  px: cq(0.15),
                  borderBottom: '1px solid border',
                  hoverProps: { bg: 'page' },
                },
                children: [
                  micro([{ $: 'index < 9 ? `0${index + 1}` : `${index + 1}`' }]),
                  {
                    type: 'we-text',
                    props: { variant: 'label', fontSize: fl(16, 1.25, 22), lineHeight: '1.1', letterSpacing: '0' },
                    children: [{ $: 'r.title' }],
                  },
                  micro([{ $: 'r.discipline.name' }]),
                ],
              }),
            ],
          },
        ],
      },
    ],
    { bg: 'surface' },
  );

const cabin: SchemaNode = withValue(
  slot('cabin'),
  'cab',
  pressable(
    openDispatch('cab'),
    panel(
      [
        {
          type: 'Grid',
          props: { template: '0.9fr 1.8fr', height: '100%' },
          children: [
            {
              type: 'Column',
              props: { ay: 'start', gap: cq(1), px: cq(0.7), py: cq(1) },
              children: [
                micro([{ $: '`${cab.discipline.name} / Field file`' }]),
                headline([{ $: 'cab.title' }], fl(28, 2.55, 50), { lineHeight: '0.95', mt: 'auto' }),
                micro([date('cab.date')], { width: '100%', pt: '8px', borderTop: '1px solid text' }),
              ],
            },
            photo('cab.plate.src', { height: '100%', minHeight: '220px' }, tone('cab')),
          ],
        },
      ],
      { bg: 'page', height: '100%' },
    ),
    { height: '100%', alignSelf: 'stretch' },
  ),
);

const bottomBand: SchemaNode = {
  type: 'Grid',
  props: { template: cols('1fr 1fr'), gap: G },
  children: [featureIndex(slots('features')), cabin],
};

export const radarSix = (items: string): SchemaNode => ({
  type: 'Grid',
  props: { template: cols('repeat(3, minmax(0, 1fr))'), gap: `0 ${G}` },
  children: [
    {
      type: '$each',
      props: { items: { $: items }, as: 'r' },
      children: [
        pressable(
          openDispatch('r'),
          {
            type: 'Column',
            props: { gap: '8px', height: '100%', px: '5px', pt: '15px', pb: '17px', borderBottom: '1px solid border' },
            children: [
              {
                type: 'Row',
                props: { gap: '0.4em' },
                children: [micro([{ $: '`${r.discipline.name} /`' }]), micro([date('r.date', true)])],
              },
              headline(
                [{ $: 'r.title' }],
                fl(24, 2.1, 44),
                { lineHeight: '1.01', hoverProps: { textDecoration: 'underline' } },
                'h3',
              ),
              {
                type: 'we-text',
                props: { fontFamily: MONO_FACE, fontSize: fl(12, 0.9, 16), lineHeight: '1.3', mt: 'auto' },
                children: [{ $: 'r.author.name' }],
              },
            ],
          },
          { height: '100%', alignSelf: 'stretch' },
        ),
      ],
    },
  ],
});

const radarBand: SchemaNode = {
  type: 'Column',
  props: { id: 'fn-radar', borderTop: '2px solid text', pt: '13px', pb: '1px' },
  children: [deskHeading('On the radar', bandLink(['All dispatches ↗'], goTo('~/archive'))), radarSix(RADAR)],
};

export const frontView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'field-notes-issue',
  meta: {
    name: 'Issue',
    description: 'This issue’s front page, slot by slot',
    icon: 'newspaper',
    role: 'view',
    segment: 'issue',
    requires: { catalogs: { core: '^1' }, contracts: { navigation: '^0.5', 'view-state': '^0.2' } },
  },
  type: 'Column',
  props: { width: '100%', gap: G },
  $queries: {
    dispatches: DISPATCH_QUERY,
    issue: { entity: 'Issue', include: { boardPlate: true }, order: { number: 'desc' }, limit: 1 },
  },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: WIDE },
        then: {
          type: 'Grid',
          props: { template: 'minmax(0, 2.06fr) minmax(0, 0.96fr) minmax(0, 1.04fr)', gap: G, ay: 'start' },
          children: [primary, middle, right],
        },
        else: phone,
      },
    },
    weekBand,
    articlesDesk,
    bottomBand,
    radarBand,
  ],
};
