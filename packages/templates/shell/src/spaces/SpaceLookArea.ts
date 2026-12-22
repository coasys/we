/**
 * A space's Look area: the template and theme everybody gets, and what you see instead, just for you.
 *
 * ## Cards you can see, not rows you have to read
 *
 * Each choice is a card drawn as what it gives: a template as a sketch of how it lays a space out
 * (`meta.thumbnail`), in the theme it suggests; a theme as its own page colour, its type and its
 * accent, drawn by the theme itself on the card's box (a node's `theme`), so nothing here copies a
 * colour by hand. The space's choice has an accent ring and "In use".
 *
 * ## A handful here, the rest in the library
 *
 * The grids show what this space is likely to pick between: the one in use, then the theme its
 * template comes with, then the space's own, then the built-ins, six templates and seven themes with "Follow system" last. Library opens every
 * one of them, with what is in your own library and a way to the whole library page.
 *
 * ## What it reuses
 *
 * The writes are Space settings' (`SpaceDefaults.ts`): the same operations set the space's default,
 * the same library calls bring a copy in, the same overrides make a choice just for you
 * (`personalAppearanceSection`'s). Only how they are drawn is this file's.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { textureBox } from '../marketplace/examples/pieces.ts';
import { cardRow, headButton, panelCard, pill, words } from './panelParts.ts';
import { hiddenThemeNote, LIBRARY_TEMPLATES, LIBRARY_THEMES, setDefault, whole } from './SpaceDefaults.ts';

/** "Follow system"'s id: it carries no parameters, and is drawn as the two themes it picks between. */
const SYSTEM_THEME = 'system';

const SPACE_TEMPLATES = whole('weApp.templates.spaceTemplates');
const BUILT_IN_TEMPLATES = whole('weApp.templates.builtInTemplates');
const SPACE_THEMES = 'appearance.spaceThemes';
const BUILT_IN_THEMES = 'appearance.builtInThemes';
const ALL_THEMES = `concat(${SPACE_THEMES}, ${BUILT_IN_THEMES}, appearance.installedThemes)`;

/**
 * The likely set, `n` of them: the one in use first, then `next` where it is given, then the space's
 * own, then what is in your library, then the built-ins.
 */
function likely(lists: string[], current: string, n: number, next?: string): string {
  const all = `concat(${lists.join(', ')})`;
  const ahead = [`${all}.filter(t, t.id == ${current})`, ...(next ? [`${all}.filter(t, ${next})`] : [])];
  return `slice(distinct(${ahead.join(', ')}, ${all}), 0, ${n})`;
}
const TEMPLATE_SET = likely([SPACE_TEMPLATES, LIBRARY_TEMPLATES, BUILT_IN_TEMPLATES], 'space.defaultTemplateId', 6);

/** The space's template, wherever it comes from. */
const SPACE_TEMPLATE = `first(concat(${SPACE_TEMPLATES}, ${LIBRARY_TEMPLATES}, ${BUILT_IN_TEMPLATES}).filter(t, t.id == space.defaultTemplateId))`;
/** The theme the space's template comes with, by the id or slug it names (see `suggestedTheme`). */
const TEMPLATE_THEME = `(first(${SPACE_TEMPLATE}.meta.themeIds ?? []) ?? ${SPACE_TEMPLATE}.meta.themeId)`;
/**
 * After the one in use, the theme the template comes with: switching away from it should not hide
 * it in the library.
 */
const THEME_SET = `concat(${likely(
  [SPACE_THEMES, LIBRARY_THEMES, BUILT_IN_THEMES],
  'space.defaultThemeId',
  7,
  `${TEMPLATE_THEME} && (t.id == ${TEMPLATE_THEME} || t.slug == ${TEMPLATE_THEME})`,
)}, weApp.themes.automaticThemes)`;

/** A theme by its id or its slug (a template names one by the id it had where it was made). */
export function themeById(id: string): string {
  return `first(${ALL_THEMES}.filter(x, x.id == (${id}) || x.slug == (${id})))`;
}

/**
 * The parameters a template's sketch is drawn in: the theme it suggests (`themeIds` wins over
 * `themeId`), or, for the space's own choice when it suggests none, the space's theme, which is how
 * everybody sees it. Otherwise none, and it is drawn in the theme around it.
 */
function suggestedTheme(t: string): string {
  const named = `first(${t}.meta.themeIds ?? []) ?? ${t}.meta.themeId`;
  return `(${named}) ? ${themeById(named)}.overrides : ${t}.id == space.defaultTemplateId ? ${themeById('space.defaultThemeId')}.overrides : null`;
}

/** The two sides "Follow system" picks between: an unset side is the built-in of its polarity. */
const SYSTEM_SIDE = (side: 'light' | 'dark') =>
  `(weApp.themes.systemThemes.${side} ? weApp.themes.systemThemes.${side} : '${side}')`;

/**
 * The sketch a template without one is drawn as: a sidebar, a header of two boxes and a main column,
 * in the 150 × 100 frame of `meta.thumbnail`.
 */
const DEFAULT_SKETCH = [
  { x: 8, y: 9, width: 29, height: 82, rx: 4 },
  { x: 42, y: 9, width: 48, height: 26, rx: 4 },
  { x: 95, y: 9, width: 47, height: 26, rx: 4 },
  { x: 42, y: 40, width: 48, height: 51, rx: 4 },
];

/** The box every card's picture sits in: the height and corners the cards share. */
const PICTURE = { width: '100%', height: '70px', r: '400', overflow: 'hidden', flexShrink: '0' };

/** A template's sketch, on its suggested theme's page. */
function templatePicture(t: string): SchemaNode {
  const shape = (marks: SchemaProp): SchemaNode => ({
    type: 'we-shape',
    props: { marks, viewBox: '0 0 150 100', fit: 'stretch', width: '100%', height: '100%', color: 'accent-soft' },
  });
  return textureBox(
    {
      type: 'Column',
      theme: { $: suggestedTheme(t) },
      props: {
        width: '100%',
        height: '100%',
        r: '400',
        bg: 'page',
        // An empty sketch is a blank page, and shows its edge so it reads as one.
        border: { $: `${t}.meta.thumbnail && !count(${t}.meta.thumbnail) ? '1px dashed border' : '0'` },
      },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: `${t}.meta.thumbnail` },
            then: shape({ $: `${t}.meta.thumbnail` }),
            else: shape(DEFAULT_SKETCH),
          },
        },
      ],
    },
    PICTURE,
  );
}

/**
 * A theme's swatch, in the theme itself: a small window of it. A `chrome` sidebar with three items,
 * the first the accent; "Aa" in its heading type on its page; and a `surface` card in its border and
 * corners, holding two lines of text and an accent button. In a box of its own (`textureBox`), so a
 * grained theme's texture lies over the swatch alone.
 *
 * Sized to show whole in the 70px picture in every built-in, pill corners included.
 */
export function themeSwatch(overrides: string, props: Record<string, SchemaProp> = {}): SchemaNode {
  const box = (boxProps: Record<string, SchemaProp>, children: SchemaNode[] = []): SchemaNode => ({
    type: 'Column',
    props: boxProps,
    children,
  });
  const dot = (bg: string): SchemaNode => box({ width: '8px', height: '8px', r: 'pill', bg, flexShrink: '0' });
  const line = (width: string, bg: string): SchemaNode => box({ width, height: '4px', r: 'pill', bg, flexShrink: '0' });
  return textureBox(
    {
      type: 'Row',
      theme: { $: overrides },
      props: { width: '100%', height: '100%', bg: 'page', color: 'text' },
      children: [
        box(
          {
            width: '20px',
            height: '100%',
            bg: 'chrome',
            borderRight: '1px solid border',
            ax: 'center',
            /* pinned: a miniature sized to fit its 70px picture, not the theme's spacing */
            pt: '200',
            gap: '150',
            flexShrink: '0',
          },
          [dot('accent'), dot('text-faint'), dot('text-faint')],
        ),
        box(
          {
            flex: '1',
            minWidth: '0',
            px: '200',
            py: '150',
            /* pinned: a miniature sized to fit its 70px picture, not the theme's spacing */
            gap: '100',
            overflow: 'hidden',
          },
          [
            words(['Aa'], {
              variant: 'heading-sm',
              fontSize: '350',
              fontWeight: 'semibold',
              lineHeight: '1',
              color: 'text',
            }),
            box(
              {
                width: '100%',
                p: '100',
                px: '150',
                /* pinned: a miniature sized to fit its 70px picture, not the theme's spacing */
                gap: '100',
                bg: 'surface',
                border: '1px solid border',
                r: 'surface',
                // What the harness measures to see the card shows whole.
                'data-swatch': 'card',
              },
              [
                line('80%', 'text'),
                line('55%', 'text-muted'),
                {
                  type: 'Row',
                  props: { ax: 'end', width: '100%' },
                  children: [
                    box({
                      width: '28px',
                      height: '10px',
                      r: 'control',
                      bg: 'accent',
                      flexShrink: '0',
                      // A picture of a button, in the theme's control shape: nothing to press or announce.
                      'aria-hidden': 'true',
                    }),
                  ],
                },
              ],
            ),
          ],
        ),
      ],
    },
    { ...PICTURE, ...props },
  );
}

/** Two themes in one picture, the light one over the dark one, cut along the diagonal. */
export function splitPicture(light: string, dark: string, props: Record<string, SchemaProp> = {}): SchemaNode {
  return {
    type: 'Column',
    props: { ...PICTURE, position: 'relative', ...props },
    children: [
      themeSwatch(dark, { height: '100%' }),
      themeSwatch(light, {
        height: '100%',
        position: 'absolute',
        top: '0',
        left: '0',
        clip: 'polygon(0 0, 83% 0, 17% 100%, 0 100%)',
      }),
    ],
  };
}

/**
 * A theme's picture. One with a light and a dark side is drawn as both, cut along the diagonal, so
 * both can be seen before it is chosen; which one a person wears is theirs to say ("Light or dark",
 * below the grid). "Follow system" is no theme of its own: it is drawn the same way, as the two it
 * picks between.
 */
export function themePicture(t: string, props: Record<string, SchemaProp> = {}): SchemaNode {
  const sides = `themeSides(${t}.overrides)`;
  return {
    type: '$if',
    props: {
      condition: { $: `${t}.id == '${SYSTEM_THEME}'` },
      then: splitPicture(
        `${themeById(SYSTEM_SIDE('light'))}.overrides`,
        `${themeById(SYSTEM_SIDE('dark'))}.overrides`,
        props,
      ),
      else: {
        type: '$if',
        props: {
          condition: { $: `${sides}.dark` },
          then: splitPicture(`${sides}.light`, `${sides}.dark`, props),
          else: themeSwatch(`${t}.overrides`, props),
        },
      },
    },
  };
}

/** "✓ In use", over the corner of the chosen card's picture. */
const inUse: SchemaNode = (() => {
  const base = pill('In use', { icon: 'check', tone: 'success' });
  return {
    ...base,
    props: { ...base.props, bg: 'page', shadow: 'sm', position: 'absolute', top: '250', right: '250' },
  };
})();

/**
 * One card of a grid: its picture and its name, ringed in the accent while it is the space's choice.
 * Pressing it makes it the space's choice, for whoever may.
 */
function choiceCard(opts: {
  as: string;
  picture: SchemaNode;
  name: string;
  chosen: string;
  onSet: SchemaProp;
}): SchemaNode {
  return {
    type: 'we-button',
    props: {
      variant: 'bare',
      direction: 'column',
      ax: 'stretch',
      gap: '150',
      // The ring is a border a pixel wider, and the padding a pixel less, so nothing moves.
      p: { $: `(${opts.chosen}) ? '5px' : '6px'` },
      pb: { $: `(${opts.chosen}) ? '7px' : '8px'` },
      r: '500',
      border: { $: `(${opts.chosen}) ? '200 solid accent' : '1px solid border'` },
      bg: 'page',
      position: 'relative',
      width: '100%',
      minWidth: '0',
      textAlign: 'start',
      'aria-pressed': { $: `${opts.chosen}` },
      disabled: { $: `!space.canAdminister || weApp.bundles.busy` },
      onClick: opts.onSet,
    },
    children: [
      opts.picture,
      words([{ $: opts.name }], { fontSize: '0.78125rem', fontWeight: 'medium', px: '50', truncate: true }),
      { type: '$if', props: { condition: { $: opts.chosen }, then: inUse } },
    ],
  };
}

const grid = (items: string, as: string, card: SchemaNode): SchemaNode => ({
  type: 'Grid',
  props: { minChildWidth: '118px', gap: '250', width: '100%' },
  children: [{ type: '$each', props: { items: { $: items }, as }, children: [card] }],
});

const templateCard = (onSet: SchemaProp): SchemaNode =>
  choiceCard({
    as: 'template',
    picture: templatePicture('template'),
    name: 'template.meta.name',
    chosen: 'template.id == space.defaultTemplateId',
    onSet,
  });

const themeCard = (onSet: SchemaProp): SchemaNode =>
  choiceCard({
    as: 'theme',
    picture: themePicture('theme'),
    name: 'theme.name',
    chosen: 'theme.id == space.defaultThemeId',
    onSet,
  });

const SET_TEMPLATE = setDefault('ops.core.setSpaceDefaultTemplate', 'template', 'template');
const SET_THEME = setDefault('ops.core.setSpaceDefaultTheme', 'theme', 'theme');
/* From this person's own library: choosing it gives the space a copy. See `SpaceDefaults.ts`. */
const USE_TEMPLATE = { $invoke: 'weApp.bundles.useTemplateInSpace', args: [{ $: 'template.id' }, { $: 'space.id' }] };
const USE_THEME = { $invoke: 'weApp.bundles.useThemeInSpace', args: [{ $: 'theme.id' }, { $: 'space.id' }] };
/* The likely set mixes the two: a card from the library brings a copy, any other is set. */
const CHOOSE_TEMPLATE = {
  $if: { condition: { $: `template.id in ${LIBRARY_TEMPLATES}.map(t, t.id)` }, then: USE_TEMPLATE, else: SET_TEMPLATE },
};
const CHOOSE_THEME = {
  $if: { condition: { $: `theme.id in ${LIBRARY_THEMES}.map(t, t.id)` }, then: USE_THEME, else: SET_THEME },
};

/** "Library" at a card's head: opens every choice there is, under `local.lookLibrary`. */
const libraryButton = (shelf: string): SchemaNode =>
  headButton('Library', 'book-open', { $setLocal: 'lookLibrary', value: shelf }, 'outline');

/** A titled grid in the library, left out while it has nothing. */
const shelfGroup = (label: string, items: string, as: string, card: SchemaNode, when = 'true'): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `(${when}) && count(${items}) > 0` },
    then: {
      type: 'Column',
      props: { gap: 'related', width: '100%' },
      children: [
        words([label], { fontSize: '100', fontWeight: 'semibold', color: 'text-muted' }),
        grid(items, as, card),
      ],
    },
  },
});

/** Every template or theme there is to choose, in a dialog, with the way to the whole library page. */
const libraryDialog = (shelf: 'templates' | 'themes', title: string, groups: SchemaNode[]): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `local.lookLibrary == '${shelf}'` },
    then: {
      type: 'we-modal',
      props: { size: 'md', close: { $setLocal: 'lookLibrary', value: '' } },
      children: [
        { type: 'we-text', props: { variant: 'heading-sm' }, children: [title] },
        {
          type: 'Column',
          props: { gap: 'group', maxHeight: '60vh', overflowY: 'auto', width: '100%' },
          children: groups,
        },
        {
          type: 'Row',
          props: {
            ax: 'between',
            ay: 'center',
            gap: 'peers',
            /* pinned: no family: space above an action row */ pt: '300',
          },
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'sm',
                onClick: [
                  { $setLocal: 'lookLibrary', value: '' },
                  { $invoke: 'shell.closeSpaceSettings' },
                  { $invoke: 'navigation.navigate', args: ['~/examples', { query: { show: shelf } }] },
                ],
              },
              children: [
                { type: 'we-text', children: ['Browse the whole library'] },
                { type: 'we-icon', props: { name: 'arrow-right' } },
              ],
            },
            {
              type: 'we-button',
              props: { variant: 'solid', size: 'sm', onClick: { $setLocal: 'lookLibrary', value: '' } },
              children: ['Done'],
            },
          ],
        },
      ],
    },
  },
});

const templatesCard = panelCard({
  title: 'Template',
  sub: 'How this space is laid out for everyone.',
  action: libraryButton('templates'),
  children: [
    grid(TEMPLATE_SET, 'template', templateCard(CHOOSE_TEMPLATE)),
    libraryDialog('templates', 'Templates', [
      shelfGroup('In this space', SPACE_TEMPLATES, 'template', templateCard(SET_TEMPLATE)),
      shelfGroup('Built-in', BUILT_IN_TEMPLATES, 'template', templateCard(SET_TEMPLATE)),
      shelfGroup('In your library', LIBRARY_TEMPLATES, 'template', templateCard(USE_TEMPLATE), 'space.canAdminister'),
    ]),
  ],
});

/**
 * Light or dark, under the grid while the space's theme comes in both. Each member's own, not the
 * space's: it writes the same setting as App settings → Appearance, and every two-sided theme follows
 * it, here and everywhere else.
 */
const sideSwitch: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `themeSides(${themeById('space.defaultThemeId')}.overrides).dark` },
    then: {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', ax: 'between', wrap: true },
      children: [
        {
          type: 'Column',
          props: { gap: 'tight', flex: '1', minWidth: '0' },
          children: [
            words(['Light or dark'], { fontSize: '200', fontWeight: 'semibold' }),
            words(['This theme comes in both. Your choice, for you alone.'], {
              fontSize: '100',
              color: 'text-muted',
            }),
          ],
        },
        {
          type: 'we-select',
          props: {
            fit: true,
            value: { $: 'appearance.themeMode' },
            options: [
              { label: 'Follow system', value: 'system' },
              { label: 'Light', value: 'light' },
              { label: 'Dark', value: 'dark' },
            ],
            onChange: { $invoke: 'appearance.setThemeMode', args: [{ $: 'event.detail' }] },
          },
        },
      ],
    },
  },
};

const themesCard = panelCard({
  title: 'Theme',
  sub: 'Colours and type.',
  action: libraryButton('themes'),
  children: [
    // The note and the switch read as their own groups, apart from the grid of cards above them.
    {
      type: 'Column',
      props: { gap: 'group', width: '100%' },
      children: [grid(THEME_SET, 'theme', themeCard(CHOOSE_THEME)), hiddenThemeNote, sideSwitch],
    },
    libraryDialog('themes', 'Themes', [
      shelfGroup('In this space', SPACE_THEMES, 'theme', themeCard(SET_THEME)),
      shelfGroup('Built-in', BUILT_IN_THEMES, 'theme', themeCard(SET_THEME)),
      shelfGroup('Automatic', 'weApp.themes.automaticThemes', 'theme', themeCard(SET_THEME)),
      shelfGroup('In your library', LIBRARY_THEMES, 'theme', themeCard(USE_THEME), 'space.canAdminister'),
    ]),
  ],
});

/*
  Just for you: what this person sees here in place of the space's choice. The choices are the
  override pickers' (`personalAppearanceSection`), offered in a menu under "Change".
*/
const FOLLOW_SPACE = 'space-default';

function personalRow(opts: {
  label: string;
  override: string;
  options: string;
  spaceName: string;
  set: string;
  first: boolean;
}): SchemaNode {
  const ov = `(${opts.override} ? ${opts.override} : '${FOLLOW_SPACE}')`;
  const chosenLabel = `find(${opts.options}, { value: ${ov} }).label`;
  return cardRow(
    [
      {
        type: 'Column',
        props: { gap: 'lines', flex: '1', minWidth: '0' },
        children: [
          words([opts.label], { fontSize: '200', fontWeight: 'semibold' }),
          words(
            [
              {
                $: `${ov} == '${FOLLOW_SPACE}' ? 'The space’s choice — ' + (${opts.spaceName} ?? '') : ${ov} == 'agent-default' ? ${chosenLabel} : 'Your choice — ' + ${chosenLabel}`,
              },
            ],
            { fontSize: '100', color: 'text-muted', lineHeight: '1.4', truncate: true },
          ),
        ],
      },
      {
        type: 'we-popover',
        props: { placement: 'bottom-end' },
        children: [
          {
            type: 'we-button',
            slot: 'trigger',
            props: { variant: 'outline', size: 'sm', flexShrink: '0' },
            children: ['Change'],
          },
          {
            type: 'div',
            slot: 'content',
            children: [
              {
                type: 'we-menu',
                props: { maxHeight: '320px', overflowY: 'auto' },
                children: [
                  {
                    type: '$each',
                    props: { items: { $: opts.options }, as: 'opt' },
                    children: [
                      {
                        type: 'we-menu-item',
                        props: {
                          selected: { $: `opt.value == ${ov}` },
                          dismiss: true,
                          onClick: { $invoke: opts.set, args: [{ $: 'opt.value' }, { $: 'space.id' }] },
                        },
                        children: [{ $: 'opt.label' }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    {},
    !opts.first,
  );
}

const justForYouCard = panelCard({
  title: 'Just for you',
  sub: 'Only you see these.',
  children: [
    personalRow({
      label: 'Template',
      override: 'weApp.spaces.spaceFeatures[space.id].templateOverride',
      options: 'appearance.templateOverrideOptions',
      spaceName: `find(concat(weApp.templates.spaceTemplates, weApp.templates.builtInTemplates), { id: space.defaultTemplateId }).meta.name`,
      set: 'appearance.setSpaceTemplateOverride',
      first: true,
    }),
    personalRow({
      label: 'Theme',
      override: 'weApp.spaces.spaceFeatures[space.id].themeOverride',
      options: 'appearance.themeOverrideOptions',
      spaceName: `${themeById('space.defaultThemeId')}.name`,
      set: 'appearance.setSpaceThemeOverride',
      first: false,
    }),
  ],
});

/** The Look area's body. */
export const spaceLookArea: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', width: '100%' },
  $localState: { lookLibrary: { type: 'string', initial: '' } },
  children: [templatesCard, themesCard, justForYouCard],
};
