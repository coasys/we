import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  autoInterpretSection,
  callSettingsSection,
  shareSection,
  spaceAbout,
  spaceLeaveOrDelete,
  spaceMembersSection,
  spaceRulesSection,
} from '@we/template-shell/space-sections';

import { BAR, clearRight, col, icon, iconButton, muted, orb, row, text } from '../parts.ts';
import { barSection } from './views.ts';

/**
 * A space's settings, as a wide panel on the right over its canvas.
 *
 * Settings about a space open over that space (your own Settings stay a full page). A press on the
 * space's name or orb in the path opens a small menu (`spaceMenu`), and its first entry opens this
 * panel. The sections are WE's own space-settings parts, arranged in the order a person looks for them
 * (`@we/template-shell`'s `spaceSections`): none is written again here, so a fix to one reaches every
 * arrangement. The open section is `settings=<key>` in the address, so a link can point at one.
 *
 * Who may start a call is not offered: WE has no setting for it (a call is started by any member), and
 * a switch with nothing behind it would be a lie.
 */

/** The panel is open: `settings=<section>` is in the address. */
export const SETTINGS_OPEN: SchemaProp = { $: "(navigation.params.settings ?? '') != ''" };

export const SECTIONS = [
  { key: 'about', label: 'About' },
  { key: 'people', label: 'People' },
  { key: 'rules', label: 'Rules' },
  { key: 'calls', label: 'Calls' },
  { key: 'bar', label: 'The bar' },
  { key: 'inside', label: 'Inside' },
  { key: 'leave', label: 'Leave or delete' },
] as const;

export type SettingsSection = (typeof SECTIONS)[number]['key'];

/** Open the panel on a section. */
export const openSettings = (section: SettingsSection): SchemaProp => [
  ...clearRight('settings'),
  { $invoke: 'navigation.setParam', args: ['settings', section] },
];

const closeSettings: SchemaProp = { $invoke: 'navigation.setParam', args: ['settings', null] };

/** A section's note: what it is and who it is for, in the words a member uses. */
const note = (words: string): SchemaNode => muted(words, { variant: 'footnote' });

/**
 * The spaces inside this one and the spaces this one is inside, each with "Take out", and a picker to
 * put this space inside another. Read from the holarchy's picture by the row id the space on screen has
 * in `shell.spaces` (`space.id`, from the panel's `$each`); written with `weApp.spaces.takeSpaceOut` and
 * `weApp.spaces.putSpaceInside`, which refuse a loop and say why.
 */
export const HERE = 'find(shell.holarchy.spaces, { id: space.id })';
const NAME_OF = (id: string): string => `find(shell.spaces, { id: ${id} }).name`;

/** One linked space: its name, and the button that cuts the link. `child` and `parent` are expressions for row ids. */
const insideRow = (as: string, child: string, parent: string): SchemaNode =>
  row(
    { gap: '200', px: '300', py: '200', border: '1px solid border', r: '200', bg: 'surface-sunken' },
    icon('stack', { color: 'text-muted' }),
    text({ $: NAME_OF(as) }, { fontWeight: 'semibold', flex: '1', truncate: true }),
    {
      type: 'we-button',
      props: {
        variant: 'outline',
        size: 'sm',
        label: { $: `'Take out ' + ${NAME_OF(as)}` },
        onClick: { $invoke: 'weApp.spaces.takeSpaceOut', args: [{ $: child }, { $: parent }] },
      },
      children: ['Take out'],
    },
  );

const linkList = (heading: string, empty: string, ids: string, as: string, child: string, parent: string) =>
  col(
    { gap: '200' },
    text(heading, { fontWeight: 'semibold' }),
    {
      type: '$if',
      props: {
        condition: { $: `count(${ids}) == 0` },
        then: muted(empty, { variant: 'footnote' }),
      },
    },
    { type: '$each', props: { items: { $: ids }, as }, children: [insideRow(as, child, parent)] },
  );

export const insideSection: SchemaNode = {
  type: 'Column',
  props: { gap: '400', p: '400', bg: 'surface', border: '1px solid border', r: '300' },
  $localState: { picking: { type: 'boolean', initial: false } },
  children: [
    row({ gap: '200' }, icon('stack'), text('Inside', { fontWeight: 'semibold' })),
    linkList(
      'Spaces inside this one',
      'Nothing is inside this space yet.',
      `${HERE}.inside`,
      'inner',
      'inner',
      'space.id',
    ),
    linkList(
      'Spaces this one is inside',
      'This space is not inside another.',
      `${HERE}.insideOf`,
      'outer',
      'space.id',
      'outer',
    ),
    row(
      { gap: '200' },
      {
        type: 'we-button',
        props: {
          variant: 'soft',
          size: 'sm',
          pressed: { $: 'local.picking' },
          onClick: { $setLocal: 'picking', value: { $: '!local.picking' } },
        },
        children: [icon('arrows-in'), 'Put this space inside…'],
      },
    ),
    {
      type: '$if',
      props: {
        condition: { $: 'local.picking' },
        then: col(
          { gap: '200' },
          // What is shared is what the parent's members read: the copy of this space's record. Only a
          // shared space has an address to join by, so only it says people can join.
          {
            type: '$if',
            props: {
              condition: { $: "space.kind == 'shared'" },
              then: muted(
                "Everyone in the space you pick will see this space's name, picture and description, and can join it.",
                { variant: 'footnote' },
              ),
              else: muted("Everyone in the space you pick will see this space's name, picture and description.", {
                variant: 'footnote',
              }),
            },
          },
          // A row of buttons that wraps in the panel, not a column of wide ones.
          {
            type: 'Row',
            props: { gap: '200', wrap: true },
            children: [
              {
                type: '$each',
                props: {
                  items: { $: "filter(shell.spaces, { kind: ['personal', 'shared'] })" },
                  as: 'candidate',
                },
                children: [
                  {
                    type: '$if',
                    props: {
                      // Not itself, not one it is already inside, and not one inside it (a direct loop); a deeper
                      // loop is refused by `putSpaceInside`, which says why.
                      condition: {
                        $: `candidate.id != space.id && indexOf(${HERE}.insideOf, candidate.id) < 0 && indexOf(${HERE}.inside, candidate.id) < 0`,
                      },
                      then: {
                        type: 'we-button',
                        props: {
                          variant: 'outline',
                          size: 'sm',
                          label: { $: "'Put inside ' + candidate.name" },
                          onClick: [
                            {
                              $invoke: 'weApp.spaces.putSpaceInside',
                              args: [{ $: 'space.id' }, { $: 'candidate.id' }],
                              onSuccess: [{ $setLocal: 'picking', value: false }],
                            },
                          ],
                        },
                        children: [{ $: 'candidate.name' }],
                      },
                    },
                  },
                ],
              },
            ],
          },
        ),
      },
    },
  ],
};

const sections: Record<SettingsSection, SchemaNode[]> = {
  about: [note('What everyone sees when they find this space.'), spaceAbout],
  people: [
    note('Who is in this space and what each of them can do. Share the link to bring someone in.'),
    shareSection,
    spaceMembersSection,
  ],
  rules: [note('Who may do what in this space.'), spaceRulesSection],
  calls: [note('What happens during calls in this space.'), autoInterpretSection, callSettingsSection],
  bar: [barSection],
  inside: [insideSection],
  leave: [spaceLeaveOrDelete],
};

const sectionFor = (key: SettingsSection): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `navigation.params.settings == '${key}'` },
    then: col({ gap: '300', width: '100%' }, ...sections[key]),
  },
});

/** The panel: over the canvas at the right, above whatever card is open there. Not drawn while closed. */
export const settingsPanel: SchemaNode = {
  type: '$if',
  props: {
    condition: SETTINGS_OPEN,
    then: {
      type: 'Column',
      props: {
        position: 'fixed',
        top: `${BAR + 12}px`,
        bottom: '12px',
        right: '12px',
        // Above a view opened as a page (8), so settings can be reached from anywhere in the space.
        zIndex: 9,
        bg: 'surface',
        border: '1px solid border',
        r: 'surface',
        shadow: 'lg',
        overflow: 'hidden',
        styles: { width: 'min(720px, calc(100% - 24px))' },
      },
      children: [
        row(
          { gap: '300', px: '500', py: '300', borderBottom: '1px solid border', flexShrink: 0 },
          orb(
            {
              src: { $: 'spaceSettings.currentSpace.avatar' },
              name: { $: 'spaceSettings.currentSpace.name' },
              hash: { $: 'spaceSettings.currentSpace.id' },
            },
            'sm',
            2,
          ),
          col(
            { gap: '0', minWidth: '0', flex: '1' },
            text({ $: 'spaceSettings.currentSpace.name' }, { variant: 'heading', tag: 'h2', truncate: true }),
            muted('Space settings', { variant: 'footnote' }),
          ),
          iconButton('x', 'Close', closeSettings),
        ),
        {
          type: 'we-tabs',
          props: {
            selectedKey: { $: "navigation.params.settings ?? ''" },
            px: '400',
            flex: '0 0 auto',
            minWidth: '0',
            overflowX: 'auto',
          },
          children: SECTIONS.map((section) => ({
            type: 'we-tab',
            props: {
              key: section.key,
              label: section.label,
              onClick: { $invoke: 'navigation.setParam', args: ['settings', section.key] },
            },
          })),
        },
        {
          type: 'Column',
          props: { flex: '1', minHeight: '0', overflowY: 'auto', p: '500' },
          children: [
            {
              type: '$each',
              props: {
                items: {
                  $: "filter(shell.spaces, { id: weApp.spaces.currentDataset.id, kind: ['personal', 'shared', 'foreign'] })",
                },
                as: 'space',
              },
              children: [col({ gap: '300', width: '100%' }, ...SECTIONS.map((s) => sectionFor(s.key)))],
            },
          ],
        },
      ],
    },
  },
};
