import type { SchemaNode } from '@we/schema-shared';
import { HOW_NAME, RECORD_TYPE_WORD, RECORD_TYPES_WORD, sectionCard } from '@we/template-kit';

import { adminOnly } from './adminOnly.ts';

/**
 * The Models section of space settings: the content models this space defines, and per-space tuning of
 * interpretation hints — for the space's own models and for the core vocabulary (tasks, events) alike.
 * The editors themselves are the template kit's `modelEditorModals`, which the host mounts once and
 * this section opens through the `shell` contract, as the Social DNA page does.
 *
 * Where the interface on screen has a Social DNA page, that page is where models are edited, and this
 * section says so and links to it. Settings are the same for every template, and most have no such
 * page, so the list stays for them — one editor of a space's models at a time, never none.
 */

/** Whether the template on screen has a page at `/dna` — where a space's Social DNA is drawn and edited. */
const HAS_DNA_PAGE = { $: "count(filter(weApp.templates.currentTemplate.routes, { path: '/dna' }))" };

/** One space-defined model in the list. */
const shapeRow: SchemaNode = {
  type: 'Column',
  props: { gap: 'tight', py: 'item' },
  children: [
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', ax: 'between', wrap: true },
      children: [
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center' },
          children: [
            {
              type: 'we-icon',
              props: {
                name: { $: "shape.icon ? shape.icon : 'cube'" },
                color: 'accent-text',
              },
            },
            {
              type: 'Column',
              props: { gap: '0' },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'related', ay: 'center' },
                  children: [
                    { type: 'we-text', props: { fontWeight: 'semibold' }, children: [{ $: 'shape.name' }] },
                    {
                      type: 'we-badge',
                      props: { size: 'xs' },
                      children: [
                        {
                          $: "`${shape.propertyCount} ${plural(shape.propertyCount, 'field', 'fields')} · v${shape.version}`",
                        },
                      ],
                    },
                  ],
                },
                {
                  type: 'we-text',
                  props: { variant: 'footnote', color: 'text-faint' },
                  children: [{ $: 'shape.description' }],
                },
              ],
            },
          ],
        },
        {
          type: 'Row',
          props: { gap: 'tight' },
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'sm',
                onClick: { $invoke: 'shell.openRecordTypeHints', args: [{ $: 'shape.name' }] },
              },
              children: [
                { type: 'we-icon', props: { name: 'sparkle' } },
                { type: 'we-text', children: ['AI hints'] },
              ],
            },
            adminOnly({
              type: 'we-button',
              // Square for the same reason as the wizard's row buttons — an icon with no word
              // beside it should not sit in padding meant for one.
              props: {
                variant: 'ghost',
                size: 'sm',
                square: true,
                label: { $: "'Edit ' + shape.name" },
                onClick: { $invoke: 'shell.openRecordTypeEditor', args: [{ $: 'shape.id' }] },
              },
              children: [{ type: 'we-icon', props: { name: 'pencil-simple' } }],
            }),
            adminOnly({
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'sm',
                square: true,
                /*
                  No `confirmModal`: the host raises its own in front of every destructive store
                  action, from the tier boundary. This one used to be gated on the row's id rather
                  than a boolean, because a list needs to say *which* — a question the host's dialog
                  does not have, since it is handed the arguments of the call it is guarding.
                  See DestructivePrompt.schema.ts.
                */
                onClick: { $invoke: 'shell.deleteRecordType', args: [{ $: 'shape.id' }] },
              },
              children: [{ type: 'we-icon', props: { name: 'trash' } }],
            }),
          ],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'count(shape.problems)' },
        then: {
          type: '$each',
          props: { items: { $: 'shape.problems' }, as: 'problem' },
          children: [{ type: 'we-alert', props: { tone: 'warning' }, children: [{ $: 'problem' }] }],
        },
      },
    },
  ],
};

/** One core entity offering hint tuning. */
const hintEntityRow: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center', ax: 'between', py: '100' },
  children: [
    {
      type: 'Row',
      // Shrinks before the button does: a narrow panel elides the name rather than break it mid-word.
      props: { gap: 'related', ay: 'center', flex: '1 1 auto', minWidth: '0' },
      children: [
        { type: 'we-icon', props: { name: 'package', color: 'text-muted' } },
        // No "Built-in" badge: the list's heading says it, and the name needs the width.
        { type: 'we-text', props: { truncate: true, minWidth: '0' }, children: [{ $: 'entity.entity' }] },
      ],
    },
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        size: 'sm',
        onClick: { $invoke: 'shell.openRecordTypeHints', args: [{ $: 'entity.entity' }] },
      },
      children: [
        { type: 'we-icon', props: { name: 'sparkle' } },
        { type: 'we-text', children: ['AI hints'] },
      ],
    },
  ],
};

/** The list of models, with every action on one. */
const modelList: SchemaNode[] = [
  {
    type: '$if',
    props: {
      condition: { $: 'answered(weApp.recordTypes.spaceDefinedStatus)' },
      then: {
        type: '$if',
        props: {
          condition: { $: 'count(weApp.recordTypes.spaceDefined)' },
          then: {
            type: 'Column',
            props: { gap: 'tight' },
            children: [
              {
                type: '$each',
                props: { items: { $: 'weApp.recordTypes.spaceDefined' }, as: 'shape' },
                children: [shapeRow],
              },
            ],
          },
          else: {
            type: 'Column',
            props: { ax: 'center', gap: 'related', p: '400' },
            children: [
              { type: 'we-icon', props: { name: 'cube', size: 'lg', color: 'text-faint' } },
              {
                type: 'we-text',
                props: { color: 'text-faint', textAlign: 'center' },
                children: [{ $: `'This space has no ' + lower(${RECORD_TYPES_WORD}) + ' of its own yet.'` }],
              },
            ],
          },
        },
      },
      else: { type: 'we-skeleton', props: { height: '48px' } },
    },
  },
  { type: 'we-divider' },
];

/**
 * The built-in models' AI hints. Kept in settings beside the Social DNA page: the graph draws a
 * built-in class only when something links to it, so most of them have no card there.
 */
const builtInHints: SchemaNode[] = [
  {
    type: 'Column',
    props: { gap: 'tight' },
    children: [
      { type: 'we-text', props: { variant: 'label' }, children: [{ $: `'Built-in ' + lower(${RECORD_TYPES_WORD})` }] },
      {
        type: 'we-text',
        props: { variant: 'footnote', color: 'text-faint' },
        children: [
          {
            $: '`Ship with ${appearance.brand.name}. Their structure is fixed, but how AI interprets them here is yours to tune.`',
          },
        ],
      },
      {
        type: '$each',
        props: {
          items: { $: "filter(weApp.recordTypes.hintableTypes, { source: 'core' })" },
          as: 'entity',
        },
        children: [hintEntityRow],
      },
    ],
  },
];

export const modelsSection: SchemaNode = sectionCard({
  title: { $: RECORD_TYPES_WORD },
  description: {
    $: `'The kinds of content this space defines — its own ' + lower(${RECORD_TYPES_WORD}) + ', and how AI interprets them.'`,
  },
  aside: {
    type: '$if',
    props: {
      condition: HAS_DNA_PAGE,
      then: {
        type: 'we-button',
        props: {
          variant: 'soft',
          size: 'sm',
          onClick: [
            { $invoke: 'shell.closeSpaceSettings' },
            {
              $invoke: 'navigation.navigate',
              args: [{ $: "navigation.spacePath + '/dna'" }, { query: { dna: 'all' } }],
            },
          ],
        },
        children: [
          { type: 'we-text', children: [{ $: `'Open ' + ${HOW_NAME}` }] },
          { type: 'we-icon', props: { name: 'arrow-right' } },
        ],
      },
      else: adminOnly({
        type: 'we-button',
        props: { variant: 'soft', size: 'sm', onClick: { $invoke: 'shell.openRecordTypeEditor' } },
        children: [
          { type: 'we-icon', props: { name: 'plus' } },
          { type: 'we-text', children: [{ $: `'New ' + ${RECORD_TYPE_WORD}` }] },
        ],
      }),
    },
  },
  children: [
    {
      type: '$if',
      props: {
        condition: HAS_DNA_PAGE,
        then: {
          type: 'Column',
          props: { gap: 'group' },
          children: [
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-muted' },
              children: [
                {
                  $: `'Add, edit and remove ' + lower(${RECORD_TYPES_WORD}) + ' on the ' + ${HOW_NAME} + ' page, beside the flows and views that use them.'`,
                },
              ],
            },
            { type: 'we-divider' },
            ...builtInHints,
          ],
        },
        else: { type: 'Column', props: { gap: 'group' }, children: [...modelList, ...builtInHints] },
      },
    },
  ],
});
