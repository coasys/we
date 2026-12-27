/**
 * One template's page: its pictures on a stage (desktop or phone, in each of its themes, page by
 * page), what to do with it, what it is labelled, what its designer would say about it, and what is
 * inside it.
 *
 * The example is named in the address (`?id=`), as every record a page is about is; the device, the
 * theme and the page on the stage are too, so a link opens on the same picture.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { gatePrompt } from '@we/template-kit';

import { openPart, templateCard } from './cards';
import { DETAILS, FACET_LABEL, FACETS, familyName, themesOf } from './library';
import { browserFrame, phoneFrame, segment, segmented, shot, swatchDisc, tag, textureBox, themedPage } from './pieces';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

const THEMES = themesOf('example');
/** The theme on the stage: the one chosen, else the example's first. */
const THEME_ID = `(local.theme ? local.theme : first(${THEMES}).id)`;
const firstId = `first(${THEMES}).id`;
/**
 * The pictures of one device in the theme on the stage. A theme with none of its own is drawn, not
 * shown in another theme's photographs: a picture labelled with the wrong theme would mislead.
 */
const screensOf = (device: string) =>
  `example.screens.filter(s, s.device == ${device} && (s.theme ? s.theme : ${firstId}) == ${THEME_ID})`;

/** What the stage shows, bound once below it as `view`. */
const VIEW = `{
  theme: find(${THEMES}, { id: ${THEME_ID} }).overrides,
  pages: ${screensOf('local.device')},
  desktop: ${screensOf("'desktop'")},
  mobile: ${screensOf("'mobile'")}
}`.replace(/\s*\n\s*/g, ' ');

const CURRENT = '(find(view.pages, { route: local.page }) ?? first(view.pages))';

/* ------------------------------------------------------------------------------------------------
   Top bar
   ------------------------------------------------------------------------------------------------ */

export const crumb = (label: SchemaProp, onClick?: SchemaProp): SchemaNode =>
  onClick
    ? {
        type: 'we-button',
        props: { variant: 'ghost', size: 'sm', color: 'text-muted', flexShrink: 0, onClick },
        children: [label as never],
      }
    : text([label as never], { fontSize: '200', color: 'text', truncate: true, px: '200' });

export const caret: SchemaNode = {
  type: 'we-icon',
  props: { name: 'caret-right', size: 'xs', color: 'text-faint', flexShrink: 0 },
};

/** The bar over a page inside the library: the way back, and where the page is. */
export const pageBar = (back: { label: string; onClick: SchemaProp }, crumbs: SchemaNode[]): SchemaNode => ({
  type: 'Row',
  props: {
    position: 'sticky',
    top: '0',
    zIndex: 3,
    bg: 'chrome',
    borderBottom: '1px solid border',
    px: 'bar',
    smUpProps: { px: '600' },
    py: 'bar',
  },
  children: [
    {
      type: 'Row',
      props: { width: '100%', maxWidth: '1200px', mx: 'auto', gap: 'tight', ay: 'center', minWidth: '0' },
      children: [
        {
          type: 'we-button',
          props: { variant: 'soft', size: 'sm', square: true, r: 'full', mr: '300', ...back },
          children: [{ type: 'we-icon', props: { name: 'arrow-left' } }],
        },
        {
          type: 'Row',
          props: { gap: 'tight', ay: 'center', minWidth: '0', overflowX: 'auto', scrollbarWidth: 'none' },
          children: [
            {
              type: 'Row',
              props: { gap: 'tight', ay: 'center', display: 'none', smUpProps: { display: 'flex' } },
              children: [crumb('Library', { $invoke: 'navigation.navigate', args: ['~/'] }), caret],
            },
            crumb('Built in', { $invoke: 'navigation.navigate', args: ['~/examples'] }),
            caret,
            ...crumbs,
          ],
        },
      ],
    },
  ],
});

const topBar = pageBar(
  { label: 'Back to the examples', onClick: { $invoke: 'navigation.navigate', args: ['~/examples'] } },
  [
    crumb('Templates', {
      $invoke: 'navigation.navigate',
      args: ['~/examples', { query: { show: 'templates' } }],
    }),
    caret,
    crumb({ $: 'example.name' }),
  ],
);

/* ------------------------------------------------------------------------------------------------
   Stage
   ------------------------------------------------------------------------------------------------ */

const themeSwatch: SchemaNode = {
  type: '$each',
  props: { items: { $: THEMES }, as: 'swatch' },
  children: [
    {
      type: 'Row',
      props: {
        role: 'button',
        tabindex: 0,
        'aria-pressed': { $: `swatch.id == ${THEME_ID}` },
        gap: 'related',
        ay: 'center',
        pl: '100',
        /* pinned: no family: pill swatch inset */ pr: '300',
        py: '100',
        r: 'pill',
        flexShrink: 0,
        cursor: 'pointer',
        bg: { $: `swatch.id == ${THEME_ID} ? 'selected' : 'transparent'` },
        color: { $: `swatch.id == ${THEME_ID} ? 'on-selected' : 'text-muted'` },
        border: { $: `swatch.id == ${THEME_ID} ? '1px solid accent' : '1px solid border'` },
        hoverProps: { color: 'text' },
        onClick: { $setLocal: 'theme', value: { $: 'swatch.id' } },
      },
      children: [
        swatchDisc('swatch.overrides', '20px'),
        text([{ $: 'swatch.name' }], { fontSize: '200', whiteSpace: 'nowrap' }),
      ],
    },
  ],
};

const stageBar: SchemaNode = {
  type: 'Row',
  props: {
    bg: 'surface',
    borderBottom: '1px solid border',
    p: '300',
    gap: 'peers',
    ay: 'center',
    ax: 'between',
    wrap: true,
  },
  children: [
    segmented([
      segment({
        pressed: "local.device == 'desktop'",
        onClick: { $setLocal: 'device', value: 'desktop' },
        icon: 'desktop',
        label: 'Desktop',
      }),
      segment({
        pressed: "local.device == 'mobile'",
        onClick: { $setLocal: 'device', value: 'mobile' },
        icon: 'device-mobile',
        label: 'Mobile',
      }),
    ]),
    // The chips wrap onto a second line rather than scroll: a hidden sideways scroll gave no sign
    // that more themes were there.
    {
      type: 'Row',
      props: { gap: 'related', ay: 'start', minWidth: '0', flex: '1', ax: 'end' },
      children: [
        text(['Theme'], { variant: 'overline', color: 'text-faint', mr: '100', flexShrink: 0, pt: 'item' }),
        { type: 'Row', props: { gap: 'related', wrap: true, ax: 'end', minWidth: '0' }, children: [themeSwatch] },
      ],
    },
  ],
};

/** As large as the stage allows: four fit across a wide one, fewer are drawn larger. */
const PHONE_WIDTH = `surface.tier == 'base' ? '150px' : count(view.mobile) <= 2 ? '230px' : count(view.mobile) == 3 ? '200px' : '170px'`;

/** The phone shown larger, by its place among the template's phones. */
const ZOOM_AT = 'indexOf(view.mobile.map(z, z.route), local.zoom)';
const ZOOMED = `view.mobile[${ZOOM_AT}]`;
const stepZoom = (by: 1 | -1): SchemaProp => ({
  $setLocal: 'zoom',
  value: {
    $:
      by === 1
        ? `${ZOOM_AT} + 1 < count(view.mobile) ? view.mobile[${ZOOM_AT} + 1].route : first(view.mobile).route`
        : `${ZOOM_AT} > 0 ? view.mobile[${ZOOM_AT} - 1].route : last(view.mobile).route`,
  },
});
const zoomArrow = (by: 1 | -1): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'outline',
    square: true,
    r: 'full',
    shadow: 'lg',
    label: by === 1 ? 'Next screen' : 'Previous screen',
    onClick: stepZoom(by),
  },
  children: [{ type: 'we-icon', props: { name: by === 1 ? 'caret-right' : 'caret-left' } }],
});

/**
 * A phone screen larger, over the page: arrows and the arrow keys step between the screens, Escape
 * closes it. Opened by pressing a phone in the row.
 */
const phoneZoom: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `local.zoom != '' && ${ZOOM_AT} >= 0` },
    then: {
      type: 'we-modal',
      props: { size: 'lg', close: { $setLocal: 'zoom', value: '' } },
      children: [
        {
          type: 'we-text',
          slot: 'header',
          props: { variant: 'heading-sm', tag: 'h2' },
          children: [{ $: `${ZOOMED}.page` }],
        },
        {
          type: 'Row',
          props: {
            gap: 'region',
            ax: 'center',
            ay: 'center',
            onKeyDown: {
              $if: {
                condition: { $: "event.key == 'ArrowRight'" },
                then: stepZoom(1),
                else: { $if: { condition: { $: "event.key == 'ArrowLeft'" }, then: stepZoom(-1) } },
              },
            },
          },
          children: [
            zoomArrow(-1),
            {
              type: 'Column',
              props: { width: '300px', flexShrink: 0 },
              children: [phoneFrame(shot(`${ZOOMED}.src`, '390 / 844'), { width: '100%' })],
            },
            zoomArrow(1),
          ],
        },
        text([{ $: `(${ZOOM_AT} + 1) + ' of ' + count(view.mobile) + ' · ← → to step'` }], {
          variant: 'footnote',
          color: 'text-muted',
          textAlign: 'center',
        }),
      ],
    },
  },
};

/**
 * Every page's phone, side by side, the one on the stage ringed. More than fit step sideways, with
 * arrows and faded edges rather than a bar; pressing one shows it larger. The inner row centres
 * itself with auto margins, which give way when it is wider than the stage, so the first phone is
 * never cut off the way a centred overflowing row cuts it.
 */
const phoneRow: SchemaNode = {
  type: 'Column',
  props: { width: '100%' },
  children: [
    {
      type: 'we-scroll-area',
      props: { step: 'x', width: '100%' },
      children: [
        {
          type: 'Row',
          props: { width: 'max-content', minWidth: '100%', /* pinned: no family: room for the ring */ py: '100' },
          children: [
            {
              type: 'Row',
              props: { gap: 'region', mx: 'auto', flexShrink: 0, ay: 'start' },
              children: [
                {
                  type: '$each',
                  props: { items: { $: 'view.mobile' }, as: 'phone' },
                  children: [
                    {
                      type: 'Column',
                      props: {
                        role: 'button',
                        tabindex: 0,
                        'aria-pressed': { $: `phone.route == ${CURRENT}.route` },
                        'aria-label': { $: "'Show ' + phone.page" },
                        gap: 'peers',
                        ax: 'center',
                        flexShrink: 0,
                        width: { $: PHONE_WIDTH },
                        cursor: 'pointer',
                        hoverProps: { opacity: '850' },
                        onClick: [
                          { $setLocal: 'page', value: { $: 'phone.route' } },
                          { $setLocal: 'zoom', value: { $: 'phone.route' } },
                        ],
                      },
                      children: [
                        {
                          type: 'Column',
                          props: {
                            width: '100%',
                            p: '50',
                            r: '700',
                            border: {
                              $: `phone.route == ${CURRENT}.route ? '200 solid accent' : '200 solid transparent'`,
                            },
                          },
                          children: [phoneFrame(shot('phone.src', '390 / 844'), { width: '100%' })],
                        },
                        text([{ $: 'phone.page' }], {
                          variant: 'footnote',
                          truncate: true,
                          maxWidth: '100%',
                          color: { $: `phone.route == ${CURRENT}.route ? 'accent-text' : 'text-muted'` },
                        }),
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    phoneZoom,
  ],
};

/** The picture on the stage, or the template drawn in its theme where there is none. */
const stageView: SchemaNode = {
  type: 'Column',
  props: {
    /* pinned: no family: stage vertical inset */ py: '500',
    px: 'gutter',
    smUpProps: { py: '700', px: '600', minHeight: '320px' },
    ax: 'center',
    ay: 'center',
  },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: "local.device == 'mobile'" },
        then: {
          type: '$if',
          props: {
            condition: { $: 'count(view.mobile) > 0' },
            then: phoneRow,
            else: phoneFrame(themedPage('view.theme', 'example.name', '390 / 844'), {
              width: '34%',
              maxWidth: '260px',
            }),
          },
        },
        else: browserFrame(
          {
            type: '$if',
            props: {
              condition: { $: `${CURRENT}.src` },
              then: shot(`${CURRENT}.src`, { $: `${CURRENT}.width + ' / ' + ${CURRENT}.height` } as never),
              else: themedPage('view.theme', 'example.name', '16 / 10'),
            },
          },
          { width: '100%', rb: 'control' },
        ),
      },
    },
  ],
};

/** The pages, small, under the desktop stage: pressing one puts it on the stage. The phones are their own row. */
const thumbnails: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "local.device != 'mobile' && count(view.pages) > 1" },
    /*
      A row that steps: arrows at each end with more beyond it, and that edge faded. It scrolled
      before, but with its bar hidden, and a mouse wheel cannot reach a sideways scroller, so with a
      mouse there was no way along it and no sign there was more.
    */
    then: {
      type: 'we-scroll-area',
      props: { step: 'x', bg: 'surface', borderTop: '1px solid border' },
      children: [
        {
          type: 'Row',
          props: { gap: 'peers', p: '400', width: 'max-content' },
          children: [
            {
              type: '$each',
              props: { items: { $: 'view.pages' }, as: 'thumb' },
              children: [
                {
                  type: 'Column',
                  props: {
                    role: 'button',
                    tabindex: 0,
                    'aria-pressed': { $: `thumb.route == ${CURRENT}.route` },
                    gap: 'tight',
                    p: '100',
                    r: 'control',
                    flexShrink: 0,
                    width: '142px',
                    cursor: 'pointer',
                    bg: { $: `thumb.route == ${CURRENT}.route ? 'selected' : 'transparent'` },
                    border: { $: `thumb.route == ${CURRENT}.route ? '1px solid accent' : '1px solid transparent'` },
                    hoverProps: { borderColor: 'border-hover' },
                    onClick: { $setLocal: 'page', value: { $: 'thumb.route' } },
                  },
                  children: [
                    shot('thumb.src', '16 / 10', {
                      r: '200',
                      border: '1px solid border',
                    }),
                    text([{ $: 'thumb.page' }], {
                      variant: 'footnote',
                      truncate: true,
                      color: { $: `thumb.route == ${CURRENT}.route ? 'accent-text' : 'text-muted'` },
                    }),
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

const stage: SchemaNode = {
  type: 'Column',
  props: { bg: 'surface', border: '1px solid border', r: '800', overflow: 'hidden', minWidth: '0' },
  children: [stageBar, stageView, thumbnails],
};

/* ------------------------------------------------------------------------------------------------
   Side
   ------------------------------------------------------------------------------------------------ */

const installing = "weApp.bundles.marketplaceLoading == 'example-install:' + example.id";

const installIt = (props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'solid',
    size: 'lg',
    loading: { $: installing },
    onClick: { $invoke: 'weApp.bundles.installExample', args: [{ $: 'example.id' }] },
    ...props,
  },
  children: [{ type: 'we-icon', props: { name: 'download-simple', slot: 'start' } }, 'Install'],
});

export const askToAdapt = (
  props: Record<string, SchemaProp> = {},
  label = 'Ask the assistant to adapt it',
): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: 'shell' },
    then: {
      type: 'we-button',
      props: { variant: 'soft', tone: 'accent', onClick: { $invoke: 'shell.openAssistant' }, ...props },
      children: [{ type: 'we-icon', props: { name: 'sparkle', slot: 'start' } }, label],
    },
  },
});

const actions: SchemaNode = {
  type: 'Column',
  props: { bg: 'surface', border: '1px solid border', r: '700', p: '400', gap: 'peers' },
  children: [
    installIt({ width: '100%' }),
    text(
      [
        'Keep it in your library, add it to a space, or start a new one from it. The sample people and posts stay here.',
      ],
      {
        variant: 'footnote',
        color: 'text-faint',
        textAlign: 'center',
      },
    ),
    { type: 'we-divider', props: { my: '100' } },
    askToAdapt({ width: '100%' }),
  ],
};

const labelRow = (facet: (typeof FACETS)[number]): SchemaNode => ({
  type: 'Grid',
  props: { template: '110px 1fr', gap: 'peers', ay: 'start' },
  children: [
    text([FACET_LABEL[facet]], { fontSize: '200', color: 'text-muted', pt: '1px' }),
    {
      type: 'Row',
      props: { gap: 'related', wrap: true },
      children: [
        {
          type: '$each',
          props: {
            items: { $: facet === 'density' ? '[example.labels.density]' : `example.labels.${facet}` },
            as: 'label',
          },
          children: [
            {
              type: 'Column',
              props: {
                cursor: 'pointer',
                r: 'pill',
                hoverProps: { opacity: '800' },
                // Browse everything labelled the same way.
                onClick: {
                  $invoke: 'navigation.navigate',
                  args: ['~/examples', { $: `{ query: { ${facet}: [label] } }` }],
                },
              },
              children: [tag({ $: 'label' })],
            },
          ],
        },
      ],
    },
  ],
});

const side: SchemaNode = {
  type: 'Column',
  props: { gap: 'region', minWidth: '0', mdUpProps: { position: 'sticky', top: '76px' } },
  children: [
    {
      type: 'Column',
      props: { gap: 'related' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center', color: 'accent-text' },
          children: [
            { type: 'we-icon', props: { name: 'layout', size: 'sm' } },
            text(['Template · Example'], { variant: 'overline' }),
          ],
        },
        text([{ $: 'example.name' }], {
          tag: 'h1',
          fontSize: '700',
          fontWeight: 'medium',
          letterSpacing: 'tight',
          lineHeight: 'tight',
        }),
        text([{ $: 'example.description' }], { fontSize: '300', color: 'text-muted', lineHeight: 'relaxed' }),
      ],
    },
    { type: 'Column', props: { display: 'none', smUpProps: { display: 'flex' } }, children: [actions] },
    { type: 'Column', props: { gap: 'peers' }, children: FACETS.map(labelRow) },
    {
      type: '$if',
      props: {
        condition: { $: 'example.credit' },
        then: {
          type: 'Row',
          props: { gap: 'related', ay: 'start', color: 'text-faint' },
          children: [
            { type: 'we-icon', props: { name: 'info', size: 'sm', flexShrink: 0 } },
            text([{ $: 'example.credit' }], { variant: 'footnote' }),
          ],
        },
      },
    },
  ],
};

/* ------------------------------------------------------------------------------------------------
   Lower: the note, and what is inside
   ------------------------------------------------------------------------------------------------ */

const designNote: SchemaNode = {
  type: 'Column',
  props: { gap: 'group', minWidth: '0' },
  children: [
    text(['Design note'], { tag: 'h2', fontSize: '500', fontWeight: 'medium' }),
    {
      type: '$each',
      props: { items: { $: "split(example.note, '\\n\\n')" }, as: 'paragraph' },
      children: [
        text([{ $: 'paragraph' }], {
          tag: 'p',
          maxWidth: '68ch',
          lineHeight: 'relaxed',
          fontSize: { $: "index == 0 ? '400' : '300'" },
          color: { $: "index == 0 ? 'text' : 'text-muted'" },
        }),
      ],
    },
  ],
};

export const groupHead = (icon: string, label: string, count: string): SchemaNode => ({
  type: 'Row',
  props: { gap: 'related', ay: 'center', color: 'text-muted', mb: '200', mt: '400' },
  children: [
    { type: 'we-icon', props: { name: icon, size: 'sm' } },
    text([label], { variant: 'overline' }),
    text([{ $: count }], { variant: 'overline', color: 'text-faint' }),
  ],
});

const miniRow = (thumb: SchemaNode, title: string, sub: string, onClick: SchemaProp): SchemaNode => ({
  type: 'Row',
  props: {
    role: 'button',
    tabindex: 0,
    gap: 'group',
    ay: 'center',
    p: '300',
    cursor: 'pointer',
    borderTop: { $: "index > 0 ? '1px solid border' : 'none'" },
    hoverProps: { bg: 'surface-hover' },
    onClick,
  },
  children: [
    textureBox(thumb, { r: 'input', flexShrink: 0 }),
    {
      type: 'Column',
      props: { gap: '0', flex: '1', minWidth: '0' },
      children: [
        text([{ $: title }], { fontSize: '200', truncate: true }),
        text([{ $: sub }], { variant: 'footnote', color: 'text-muted', truncate: true }),
      ],
    },
    { type: 'we-icon', props: { name: 'caret-right', size: 'sm', color: 'text-faint' } },
  ],
});

const listBox = (items: string, as: string, row: SchemaNode): SchemaNode => ({
  type: 'Column',
  props: { bg: 'surface', border: '1px solid border', r: '600', overflow: 'hidden' },
  children: [{ type: '$each', props: { items: { $: items }, as }, children: [row] }],
});

const inside: SchemaNode = {
  type: 'Column',
  props: { gap: '0', minWidth: '0' },
  children: [
    text(["What's inside"], { tag: 'h2', fontSize: '500', fontWeight: 'medium' }),
    groupHead('palette', 'Themes', `count(${THEMES})`),
    listBox(
      THEMES,
      'insideTheme',
      miniRow(
        {
          type: 'Column',
          theme: { $: 'insideTheme.overrides' },
          props: {
            width: '56px',
            height: '44px',
            r: 'input',
            bg: 'page',
            color: 'text',
            border: '1px solid border',
            ax: 'center',
            ay: 'center',
            flexShrink: 0,
          },
          children: [text(['Aa'], { variant: 'heading-sm', tag: 'span' })],
        },
        'insideTheme.name',
        `${familyName('insideTheme.overrides.headingFontFamily ?? insideTheme.overrides.fontFamily')} + ' · ' + ${familyName('insideTheme.overrides.fontFamily')} + ' · ' + (insideTheme.overrides.polarity == 'dark' ? 'dark' : 'light')`,
        { $setLocal: 'theme', value: { $: 'insideTheme.id' } },
      ),
    ),
    {
      type: '$if',
      props: {
        condition: { $: 'count(example.parts) > 0' },
        then: {
          type: 'Column',
          children: [
            groupHead('puzzle-piece', 'Parts', 'count(example.parts)'),
            listBox(
              'example.parts',
              'insidePart',
              miniRow(
                {
                  type: 'Column',
                  theme: { $: 'view.theme' },
                  props: {
                    width: '56px',
                    height: '44px',
                    r: 'input',
                    bg: 'page',
                    border: '1px solid border',
                    overflow: 'hidden',
                    flexShrink: 0,
                    pointerEvents: 'none',
                  },
                  children: [
                    {
                      type: 'TemplateRecordPreview',
                      props: { schema: { $: 'insidePart' }, maxHeight: 44, fitContent: true, samplesOnly: true },
                    },
                  ],
                },
                'insidePart.meta.name',
                'insidePart.meta.description',
                openPart("example.id + '/' + insidePart.id"),
              ),
            ),
          ],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: 'count(example.bundle.recordTypes) > 0' },
        then: {
          type: 'Column',
          children: [
            groupHead('database', 'Kinds of record', 'count(example.bundle.recordTypes)'),
            {
              type: 'Row',
              props: { gap: 'related', wrap: true },
              children: [
                {
                  type: '$each',
                  props: { items: { $: 'example.bundle.recordTypes' }, as: 'insideKind' },
                  children: [
                    {
                      type: 'Row',
                      props: {
                        gap: 'related',
                        ay: 'center',
                        pl: '100',
                        /* pinned: no family: pill inset */ pr: '300',
                        py: '100',
                        r: 'pill',
                        bg: 'surface',
                        border: '1px solid border',
                      },
                      children: [
                        {
                          type: 'Column',
                          props: {
                            tone: { $: "['accent', 'purple', 'teal', 'green', 'orange'][hash(insideKind.name, 5)]" },
                            bg: 'accent-soft',
                            color: 'accent-text',
                            width: '24px',
                            height: '24px',
                            r: 'full',
                            ax: 'center',
                            ay: 'center',
                          },
                          children: [
                            { type: 'we-icon', props: { name: { $: "insideKind.icon ?? 'database'" }, size: 'xs' } },
                          ],
                        },
                        text([{ $: 'insideKind.name' }], { fontSize: '200' }),
                        text(
                          [{ $: "count(keys(insideKind.manifest.entities[insideKind.name].properties)) + ' fields'" }],
                          {
                            variant: 'footnote',
                            color: 'text-faint',
                          },
                        ),
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    },
  ],
};

const moreTemplates: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${DETAILS}) > 1` },
    then: {
      type: 'Column',
      props: { gap: 'group', mt: '800' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center' },
          children: [
            { type: 'we-icon', props: { name: 'layout', color: 'text-faint' } },
            text(['More templates'], { tag: 'h2', fontSize: '400', fontWeight: 'medium' }),
          ],
        },
        {
          type: 'Grid',
          props: { columns: { $: "surface.tier == 'lg' ? 3 : surface.tier == 'base' ? 1 : 2" }, gap: 'region' },
          children: [
            {
              type: '$each',
              props: { items: { $: `${DETAILS}.filter(other, other.id != example.id)` }, as: 'other' },
              children: [templateCard('other')],
            },
          ],
        },
      ],
    },
  },
};

/** On a phone the main actions stay in reach, at the foot of the screen. */
const narrowActions: SchemaNode = {
  type: 'Row',
  props: {
    position: 'sticky',
    bottom: '0',
    zIndex: 3,
    gap: 'related',
    p: '300',
    bg: 'chrome',
    borderTop: '1px solid border',
    smUpProps: { display: 'none' },
  },
  children: [
    installIt({ flex: '1', size: 'md' }),
    askToAdapt({ square: true, 'aria-label': 'Ask the assistant to adapt it' }, ''),
  ],
};

const page: SchemaNode = {
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'chrome' },
  children: [
    topBar,
    {
      type: 'Column',
      props: {
        px: 'gutter',
        /* pinned: no family: page body vertical inset */ py: '500',
        smUpProps: { px: '600', py: '700' },
        flex: '1',
      },
      children: [
        {
          type: 'Column',
          props: { width: '100%', maxWidth: '1200px', mx: 'auto', gap: '0' },
          children: [
            {
              type: '$single',
              props: { item: { $: VIEW }, as: 'view' },
              children: [
                {
                  type: 'Grid',
                  props: {
                    template: { $: "surface.tier == 'lg' ? 'minmax(0, 1fr) 360px' : 'minmax(0, 1fr)'" },
                    gap: '600',
                    ay: 'start',
                  },
                  children: [stage, side],
                },
                {
                  type: 'Grid',
                  props: {
                    template: {
                      $: "surface.tier == 'lg' || surface.tier == 'md' ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)'",
                    },
                    gap: '700',
                    mt: '700',
                    ay: 'start',
                  },
                  children: [designNote, inside],
                },
              ],
            },
            moreTemplates,
          ],
        },
      ],
    },
    narrowActions,
  ],
};

const notFound = gatePrompt({
  icon: 'magnifying-glass',
  iconColor: 'text-faint',
  title: 'That example is not here',
  body: 'It may have been taken out of this version of the app.',
  fill: false,
  gap: 'peers',
  bodyWidth: '360px',
  children: [
    {
      type: 'we-button',
      props: { variant: 'soft', onClick: { $invoke: 'navigation.navigate', args: ['~/examples'] } },
      children: ['See what is built in'],
    },
  ],
});

export const exampleDetailRoute: SchemaNode = {
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'chrome' },
  $localState: {
    device: { type: 'string', initial: 'desktop', syncParam: 'device' },
    theme: { type: 'string', initial: '', syncParam: 'theme' },
    page: { type: 'string', initial: '', syncParam: 'page' },
    // The phone screen shown larger, by its route; none while empty.
    zoom: { type: 'string', initial: '' },
  },
  children: [
    {
      type: '$single',
      props: { item: { $: `find(${DETAILS}, { id: navigation.params.id })` }, as: 'example' },
      children: [page],
    },
    {
      // Read, and nothing by that id: say so rather than show a blank page.
      type: '$if',
      props: {
        condition: { $: `count(${DETAILS}) > 0 && !find(${DETAILS}, { id: navigation.params.id })` },
        then: { type: 'Column', props: { p: '700' }, children: [notFound] },
      },
    },
  ],
};
