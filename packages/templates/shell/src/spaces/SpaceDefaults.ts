import type { ExpressionToken, SchemaNode, SchemaProp } from '@we/schema-shared';
import { expr, ref } from '@we/schema-shared';
import { sectionLabel } from '@we/template-kit';

import { marketplaceBrowser } from './vocabulary/MarketplaceBrowser.ts';
import { themeMarketplaceBrowser } from './vocabulary/ThemeMarketplaceBrowser.ts';

/**
 * What members get when they first open this space — its default template and theme.
 *
 * Moved here from the default template's own `/settings` route, where it had a problem it could not
 * fix from the inside: a space whose template does not provide a settings page had no way to change
 * its template. The escape hatch has to live outside the thing it rescues, and this page is already
 * outside every template.
 *
 * The row generator is shared between templates and themes because they had drifted apart when they
 * were written out twice — one compared `$template.id` against the space default, the other compared
 * `$template.slug`, and only one of them was right.
 */
const defaultPickerRow = (opts: {
  as: string;
  icon: SchemaProp;
  name: string | ExpressionToken;
  /** The path, inside an expression, of the id this row compares itself against. */
  currentDefault: string;
  /** The operation that sets the default, and the name of its param holding the id. */
  operation: string;
  param: string;
}): SchemaNode => {
  const isDefault = expr`${ref(opts.as, 'id')} == ${{ $: opts.currentDefault }}`;

  return {
    type: 'Row',
    props: {
      ay: 'center',
      ax: 'between',
      p: '300',
      r: '300',
      bg: expr`${isDefault} ? 'surface-active' : 'page'`,
    },
    children: [
      {
        type: 'Row',
        props: { ay: 'center', gap: '300' },
        children: [
          { type: 'we-icon', props: { name: opts.icon } },
          { type: 'we-text', props: { fontWeight: 'semibold' }, children: [opts.name] },
        ],
      },
      {
        type: '$if',
        props: {
          condition: isDefault,
          /*
            The current default states itself with a badge rather than a disabled button: there is
            nothing to press on the row you are already using, and a greyed-out "Set as default"
            invites the press anyway.
          */
          then: { type: 'we-badge', props: { tone: 'accent', size: 'sm' }, children: ['Default'] },
          else: {
            type: '$if',
            props: {
              condition: { $: 'space.canAdminister' },
              then: {
                type: 'we-button',
                props: {
                  variant: 'soft',
                  size: 'sm',
                  /*
                    The space is named explicitly: here the row being configured is usually not the
                    one on screen. Its record is the operation's subject, and its dataset where the
                    operation runs — which only a surface holding every space may name.
                  */
                  onClick: {
                    $invoke: opts.operation,
                    args: [
                      { $: `{ space: space.recordId, ${opts.param}: ${opts.as}.id }` },
                      { $: '{ space: space.id }' },
                    ],
                  },
                },
                children: ['Set as default'],
              },
            },
          },
        },
      },
    ],
  };
};

const templateRow = defaultPickerRow({
  as: 'template',
  icon: { $: 'template.meta.icon' },
  name: { $: 'template.meta.name' },
  // The row's own space, not `spaceSettings.currentSpace.defaultTemplateId` — that reads the space on screen,
  // which would mark the wrong row as default on every other space's page.
  currentDefault: 'space.defaultTemplateId',
  operation: 'ops.core.setSpaceDefaultTemplate',
  param: 'template',
});

const themeRow = defaultPickerRow({
  as: 'theme',
  icon: { $: 'theme.icon' },
  name: { $: 'theme.name' },
  currentDefault: 'space.defaultThemeId',
  operation: 'ops.core.setSpaceDefaultTheme',
  param: 'theme',
});

/*
  Why the default just set is not what you are looking at. Your own choice for this space outranks
  the space's default, which is the point of making one — but an administrator setting the default
  sees nothing change, and that reads as the setting not saving. Shown here rather than only as a
  toast when it is set, because the same question comes back on the next visit.
*/
const hiddenThemeNote: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "weApp.themes.spaceThemeHiddenBy != ''" },
    then: {
      type: 'we-alert',
      children: [
        {
          // Button under the text, as in a toast: beside it, it squeezes the sentence into a column.
          type: 'Column',
          props: { ax: 'start', gap: '200' },
          children: [
            {
              type: 'we-text',
              props: { variant: 'footnote' },
              children: [
                {
                  $: [
                    "weApp.themes.spaceThemeHiddenBy == 'template'",
                    "? `This template brings its own theme, ${weApp.themes.currentTheme.name}, so you won't see changes here until you switch to the space's default template. Members still get the default.`",
                    ": weApp.themes.spaceThemeHiddenBy == 'pin'",
                    "? `You're overriding the space's default theme with ${weApp.themes.currentTheme.name}, so you won't see changes here while it's applied. Members still get the default.`",
                    ": `You're using your own default theme, ${weApp.themes.currentTheme.name}, in this space, so you won't see changes here. Members still get the default.`",
                  ].join(' '),
                },
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: "weApp.themes.spaceThemeHiddenBy != 'template'" },
                then: {
                  type: 'we-button',
                  props: {
                    variant: 'soft',
                    size: 'sm',
                    onClick: { $invoke: 'appearance.clearSpaceThemePin' },
                  },
                  children: ["Use the space's theme"],
                },
              },
            },
          ],
        },
      ],
    },
  },
};

const sectionBox = (title: string, description: string, children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: { gap: '300', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children: [
    {
      type: 'Column',
      props: { gap: '100' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: [title] },
        { type: 'we-text', props: { variant: 'footnote', color: 'text-faint' }, children: [description] },
      ],
    },
    ...children,
  ],
});

const group = (label: string, items: SchemaProp, as: string, row: SchemaNode): SchemaNode => ({
  type: 'Column',
  props: { gap: '200' },
  children: [sectionLabel({ label }), { type: '$each', props: { items, as }, children: [row] }],
});

/**
 * Browse-and-install, shown only to whoever may change what everyone sees, and only where the seed
 * names a marketplace — without one the browser queries a dataset that does not exist.
 */
const browseToggle = (localFlag: string, browser: SchemaNode): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: 'space.canAdminister && weApp.spaces.marketplaceConfigured' },
    then: {
      type: 'Column',
      props: { gap: '200' },
      children: [
        {
          type: 'we-button',
          props: { variant: 'soft', size: 'sm', onClick: { $toggleLocal: localFlag } },
          children: [{ $: `local.${localFlag} ? 'Hide' : 'Browse the marketplace'` }],
        },
        { type: '$if', props: { condition: { $: `local.${localFlag}` }, then: browser } },
      ],
    },
  },
});

export const spaceDefaultsSection: SchemaNode = {
  type: 'Column',
  props: { gap: '400' },
  $localState: {
    showMarketplace: { type: 'boolean', initial: false },
    showThemeMarketplace: { type: 'boolean', initial: false },
  },
  children: [
    sectionBox('Default template', 'The interface members get when they open this space.', [
      group('Built-in', { $: 'weApp.templates.builtInTemplates' }, 'template', templateRow),
      {
        type: '$if',
        props: {
          condition: { $: 'count(weApp.templates.spaceTemplates)' },
          then: group('In this space', { $: 'weApp.templates.spaceTemplates' }, 'template', templateRow),
        },
      },
      browseToggle('showMarketplace', marketplaceBrowser),
    ]),
    sectionBox('Default theme', 'The look members get when they open this space.', [
      hiddenThemeNote,
      group('Built-in', { $: 'appearance.builtInThemes' }, 'theme', themeRow),
      /*
        "Follow system" is not a built-in theme — it resolves to one rather than being one, which is
        why `themeStore` keeps it in a list of its own — but it is a choice made in the same place,
        so it is offered here under its own heading rather than dropped.

        Here it means "this space's default is: follow each member's own system". *Which two themes*
        that picks between is each member's own setting and lives in the shell's picker; a control
        for it in a space's settings would let a community repoint what "Follow system" means for
        everybody who opened their template.
      */
      group('Automatic', { $: 'weApp.themes.automaticThemes' }, 'theme', themeRow),
      {
        type: '$if',
        props: {
          condition: { $: 'count(appearance.spaceThemes)' },
          then: group('In this space', { $: 'appearance.spaceThemes' }, 'theme', themeRow),
        },
      },
      browseToggle('showThemeMarketplace', themeMarketplaceBrowser),
    ]),
  ],
};
