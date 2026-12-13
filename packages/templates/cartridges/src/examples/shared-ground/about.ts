/**
 * About: three stories behind the declaration, as large cards that fill the page, and each story as
 * a page of its own. The rail stays, its index turned to the stories.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import {
  BODY,
  chars,
  DISPLAY,
  display,
  go,
  GUTTER,
  label,
  labelLink,
  MEASURE,
  MEASURE_MD,
  prose,
  rail,
  RULE,
  text,
} from './ui.ts';

const $ = (source: string) => ({ $: source });

const STORY = 'find(local.stories, { id: local.story })';

/** A story as a card: its number, its title set large, its one line, and an arrow in a ring. */
const card: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'bare',
    width: '100%',
    flex: '1',
    color: 'inherit',
    onClick: { $setLocal: 'story', value: $('story.id') },
    // The whole card is the press, so the whole card answers the pointer; the ring inverts as well
    // when the pointer is on it.
    hoverProps: { bg: 'color-mix(in oklab, currentColor 4%, transparent)' },
    transition: 'background-color 300',
  },
  children: [
    {
      type: 'Row',
      props: {
        width: '100%',
        height: '100%',
        px: GUTTER,
        py: 'clamp(16px, 2.1svh, 32px)',
        gap: '18px',
        ay: 'center',
        borderBottom: RULE,
      },
      children: [
        {
          type: 'Column',
          props: { flex: '1', minWidth: '0', gap: '8px' },
          children: [
            label([$('`0${index + 1} / 0${count(local.stories)}`')], { fontSize: '9px', opacity: '0.8' }),
            text([$('story.title')], {
              tag: 'h2',
              fontSize: 'clamp(23px, 4.4cqi, 68px)',
              fontWeight: '450',
              lineHeight: '1.04',
              letterSpacing: '-0.03em',
              color: 'inherit',
              textAlign: 'start',
            }),
            text([$('story.description')], {
              fontSize: 'clamp(12px, 1cqi, 15px)',
              color: 'text-muted',
              textAlign: 'start',
            }),
          ],
        },
        {
          type: 'Column',
          props: {
            width: '32px',
            height: '32px',
            r: 'full',
            flexShrink: '0',
            ax: 'center',
            ay: 'center',
            border: '1px solid color-mix(in oklab, currentColor 34%, transparent)',
            hoverProps: { bg: 'text', color: 'page' },
            transition: 'background-color 300, color 300',
          },
          children: [{ type: 'we-icon', props: { name: 'arrow-up-right', size: '14px', color: 'currentColor' } }],
        },
      ],
    },
  ],
};

const chooser: SchemaNode = {
  type: 'Column',
  props: { flex: '1', mt: '24px', borderTop: RULE },
  children: [{ type: '$each', props: { items: $('local.stories'), as: 'story' }, children: [card] }],
};

const story: SchemaNode = {
  type: 'Column',
  props: { px: GUTTER, pt: 'clamp(56px, 10vh, 110px)', pb: '80px', gap: '42px' },
  children: [
    display([$(`${STORY}.title`)], { maxWidth: chars(16, DISPLAY) }),
    {
      type: 'Column',
      props: {
        width: MEASURE,
        alignSelf: 'end',
        gap: '1em',
        borderTop: RULE,
        pt: '20px',
        mdUpProps: { width: MEASURE_MD },
      },
      children: [
        text([$(`${STORY}.description`)], { fontSize: BODY, fontWeight: '480', color: 'inherit' }),
        prose(`${STORY}.textContent`),
      ],
    },
  ],
};

export const aboutView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'shared-ground-about',
  meta: {
    name: 'About',
    description: 'Why the declaration was written, in three short stories',
    icon: 'book-open',
    role: 'view',
    // Not `about`: the built-in About section holds that segment, and a second view asking for it is
    // given its id instead.
    segment: 'stories',
    requires: {
      catalogs: { core: '^1' },
      contracts: { 'record-types': '^0.6', navigation: '^0.5', 'space-settings': '^0.5', 'view-state': '^0.2' },
    },
  },
  // A wrapping row, as on the declaration: the rail above the page on a phone, beside it from md.
  type: 'Row',
  props: { width: '100%', minHeight: '100%', wrap: true, ay: 'start', bg: 'page', color: 'text' },
  $queries: {
    stories: { entity: 'CollectionBlock', where: { kind: 'story' }, order: { createdAt: 'asc' } },
  },
  $localState: {
    // Kept at the top so the rail is drawn as it is on the declaration, unflooded.
    at: { type: 'number', initial: 0 },
    indexOpen: { type: 'boolean', initial: false },
    story: { type: 'string', initial: '', syncParam: 'story' },
    // The stories under About in the index, open until the reader folds them away.
    storiesOpen: { type: 'boolean', initial: true },
    principles: { type: 'array', initial: [] },
  },
  children: [
    rail('about'),
    {
      type: 'Column',
      props: { flex: '1 1 auto', minWidth: '0', width: '100%', minHeight: '100svh', mdUpProps: { width: '0' } },
      children: [
        {
          type: 'Row',
          props: { ax: 'between', ay: 'center', gap: '15px', pt: '24px', px: GUTTER },
          children: [
            {
              type: '$if',
              props: {
                condition: $("local.story == ''"),
                then: label(['About']),
                else: labelLink('About', 'arrow-left', { $setLocal: 'story', value: '' }),
              },
            },
            labelLink('Back to the declaration', 'arrow-up-left', go('~/declaration')),
          ],
        },
        { type: '$if', props: { condition: $("local.story == ''"), then: chooser, else: story } },
      ],
    },
  ],
};
