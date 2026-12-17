/**
 * The pieces of Shared Ground worth taking alone, each drawn against example rows of its own.
 *
 * A part reads what the page would give it: its queries travel with it, and `meta.sample` holds the
 * rows a card draws it with where there is no space behind it.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { QUERIES } from './page.ts';
import { signatories, signFlow } from './sign.ts';
import { BODY, CHAPTER, GUTTER, INK_RULE, label, patternOf, prose, RULE, text } from './ui.ts';

const $ = (source: string) => ({ $: source });

const part = (
  id: string,
  name: string,
  description: string,
  icon: string,
  kinds: string[],
  sample: Record<string, Array<Record<string, unknown>>>,
  node: SchemaNode,
): TemplateSchema & { id: string } => ({
  schemaVersion: 2,
  id: `shared-ground-${id}`,
  meta: { name, description, icon, role: 'part', recordTypes: kinds, sample },
  ...node,
});

const principleRows = [
  {
    id: 'sample-principle-1',
    title: 'Grow space by space',
    description: 'A web of spaces spreads the way trust does: one invitation at a time.',
    textContent:
      'Webs that last are built from many small spaces rather than one big platform. When every space knows a few others, the whole can lose a host and keep going.',
  },
  {
    id: 'sample-principle-2',
    title: 'Tend what we hold',
    description: 'Links rot and people drift away. The pattern can outlast all of them.',
    textContent: 'What keeps a space alive is not any one part but the habit of care.',
  },
  {
    id: 'sample-principle-3',
    title: 'Leave room to play',
    description: 'The tools we love tend to start as experiments nobody asked for.',
    textContent: 'Keep the edges loose enough to play, and connected enough that what works can spread.',
  },
];

/** A principle as a chapter: number and title at the top, words at the foot, a drawing behind. */
const chapter: SchemaNode = {
  type: 'Column',
  props: { width: '100%' },
  $queries: { principles: QUERIES.principles },
  children: [
    {
      type: '$each',
      props: { items: $('local.principles'), as: 'principle' },
      children: [
        {
          type: 'Column',
          props: {
            position: 'relative',
            minHeight: '560px',
            px: GUTTER,
            pt: '26px',
            pb: '40px',
            gap: '48px',
            borderTop: RULE,
            overflow: 'hidden',
          },
          children: [
            {
              type: 'we-field',
              props: {
                pattern: $(patternOf('index')),
                seed: $('index < 5 ? null : hash(principle.id, 100000)'),
                color: 'inherit',
                position: 'absolute',
                top: '0',
                right: '0',
                bottom: '0',
                left: '0',
              },
            },
            {
              type: 'Column',
              props: { position: 'relative', alignSelf: 'start', py: '20px', pr: GUTTER, bg: 'page' },
              children: [
                label([$('`Principle 0${index + 1}`')]),
                text([$('principle.title')], {
                  tag: 'h3',
                  mt: '14px',
                  fontSize: CHAPTER,
                  fontWeight: '400',
                  lineHeight: '1.06',
                  letterSpacing: '-0.03em',
                }),
              ],
            },
            {
              type: 'Column',
              props: {
                position: 'relative',
                mt: 'auto',
                alignSelf: 'end',
                width: 'min(100%, 28em)',
                gap: '1em',
                py: '20px',
                bg: 'page',
              },
              children: [
                text([$('principle.description')], { fontSize: BODY, fontWeight: '480', lineHeight: '1.32' }),
                prose('principle.textContent'),
              ],
            },
          ],
        },
      ],
    },
  ],
};

/** The index that follows the reader, on its own: rows lit and ruled from `local.at`. */
const readingIndex: SchemaNode = {
  type: 'Column',
  props: { width: '100%', maxWidth: '360px', borderTop: RULE },
  $queries: { principles: QUERIES.principles },
  $localState: { at: { type: 'number', initial: 2 } },
  children: [
    {
      type: '$each',
      props: { items: $('local.principles'), as: 'principle' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'bare',
            width: '100%',
            color: 'inherit',
            onClick: { $setLocal: 'at', value: $('index + 1') },
            hoverProps: { opacity: '0.58' },
          },
          children: [
            {
              type: 'Row',
              props: {
                width: '100%',
                minHeight: '34px',
                py: '8px',
                gap: '12px',
                ay: 'center',
                borderBottom: $(`local.at > index + 1 ? '${INK_RULE}' : '${RULE}'`),
              },
              children: [
                label([$('`0${index + 1}`')], {
                  width: '26px',
                  fontWeight: $("local.at == index + 1 ? '700' : '400'"),
                }),
                label([$('principle.title')], {
                  flex: '1',
                  textAlign: 'start',
                  fontWeight: $("local.at == index + 1 ? '700' : '400'"),
                }),
              ],
            },
          ],
        },
      ],
    },
  ],
};

/** A drawing with a title over it: the hero of any page, its pattern a stable choice per record. */
const fieldHero: SchemaNode = {
  type: 'Column',
  props: { width: '100%' },
  $queries: { principles: QUERIES.principles },
  children: [
    {
      type: '$each',
      props: { items: $('slice(local.principles, 0, 1)'), as: 'principle' },
      children: [
        {
          type: 'Column',
          props: { position: 'relative', minHeight: '420px', p: GUTTER, ay: 'end', overflow: 'hidden' },
          children: [
            {
              type: 'we-field',
              props: {
                pattern: $(patternOf('hash(principle.id, 5)')),
                interactive: true,
                label: 'Play with the drawing',
                color: 'inherit',
                position: 'absolute',
                top: '0',
                right: '0',
                bottom: '0',
                left: '0',
              },
            },
            text([$('principle.title')], {
              tag: 'h2',
              position: 'relative',
              pointerEvents: 'none',
              fontSize: 'clamp(40px, 6cqi, 88px)',
              fontWeight: '400',
              lineHeight: '1',
              letterSpacing: '-0.035em',
            }),
          ],
        },
      ],
    },
  ],
};

const topicRows = [
  { id: 'sample-topic-1', name: 'Hosting a space', color: '#7da267' },
  { id: 'sample-topic-2', name: 'Building tools', color: '#9b89bd' },
  { id: 'sample-topic-3', name: 'Moderation & care', color: '#c38f9e' },
  { id: 'sample-topic-4', name: 'Research', color: '#b9aa64' },
];

const signatureRows = [
  {
    id: 'sample-signature-1',
    name: 'Noor Haddad',
    listed: true,
    location: 'Leeds',
    author: '',
    interests: [topicRows[0], topicRows[2]],
  },
  {
    id: 'sample-signature-2',
    name: 'Valle Mesh',
    listed: true,
    location: 'Oaxaca',
    author: '',
    interests: [topicRows[1]],
  },
  {
    id: 'sample-signature-3',
    name: 'Ada Lindgren',
    listed: true,
    location: 'Malmö',
    author: '',
    interests: [topicRows[3]],
  },
  { id: 'sample-signature-4', name: 'Kwame Asante', listed: false, location: '', author: '', interests: [] },
];

export const parts: Array<TemplateSchema & { id: string }> = [
  part(
    'principle-chapter',
    'Principle chapter',
    'A principle as a whole section: its number and title at the top, its summary and words at the foot, and a living drawing behind, the n-th in the n-th pattern.',
    'scroll',
    ['CollectionBlock'],
    { principles: principleRows },
    chapter,
  ),
  part(
    'reading-index',
    'Reading index',
    'An index of chapters that lights the one being read and inks the rule under each one already read. On a page, each chapter sets `local.at` with onInView.',
    'list-numbers',
    ['CollectionBlock'],
    { principles: principleRows },
    readingIndex,
  ),
  part(
    'field-hero',
    'Living hero',
    'A title over a living drawing you can play with, the pattern chosen per record with hash().',
    'sparkle',
    ['CollectionBlock'],
    { principles: principleRows.slice(0, 1) },
    fieldHero,
  ),
  part(
    'sign-on-form',
    'Sign-on form',
    'Sign a declaration one question at a time; each answer folds into a row you can go back to, and steps appear only when an earlier answer calls for them.',
    'signature',
    ['Signature', 'Topic'],
    { topics: topicRows, signatures: [] },
    { ...signFlow, $queries: { topics: QUERIES.topics, signatures: QUERIES.signatures } },
  ),
  part(
    'signatories',
    'Signatories',
    'Who has signed: a count of everyone, the ones who asked to be listed with where they are and what they do, and how many signed privately.',
    'users-three',
    ['Signature', 'Topic'],
    { signatures: signatureRows },
    { ...signatories, $queries: { signatures: QUERIES.signatures } },
  ),
  part(
    'principle-copy',
    'Summary and words',
    'A bold first line and the paragraphs under it, at a reading measure: the foot of a chapter.',
    'text-align-left',
    ['CollectionBlock'],
    { principles: principleRows.slice(0, 1) },
    {
      type: 'Column',
      props: { width: '100%' },
      $queries: { principles: QUERIES.principles },
      children: [
        {
          type: '$each',
          props: { items: $('slice(local.principles, 0, 1)'), as: 'principle' },
          children: [
            {
              type: 'Column',
              props: { width: 'min(100%, 28em)', gap: '1em', p: GUTTER },
              children: [
                text([$('principle.description')], { fontSize: BODY, fontWeight: '480', lineHeight: '1.32' }),
                prose('principle.textContent'),
              ],
            },
          ],
        },
      ],
    },
  ),
];
