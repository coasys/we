/**
 * The small pieces the Built in source is built from: tags, frames a picture of a page sits in, a
 * theme's colours as a disc, a section's heading, and the switch between the library's sources.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { EXAMPLES_TOTAL } from './library';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

/** A label as a quiet pill: `Editorial`, `Dense`. */
export function tag(value: SchemaProp, props: Record<string, SchemaProp> = {}): SchemaNode {
  return {
    type: 'Row',
    props: { bg: 'item-hover', r: 'pill', px: '200', py: '1px', flexShrink: 0, ...props },
    children: [
      text([value as never], {
        variant: 'footnote',
        color: 'text-muted',
        textTransform: 'capitalize',
        whiteSpace: 'nowrap',
      }),
    ],
  };
}

/** Several labels as tags, in a row that wraps. */
export function tags(list: string, props: Record<string, SchemaProp> = {}): SchemaNode {
  return {
    type: 'Row',
    props: { gap: 'related', wrap: true, ...props },
    children: [{ type: '$each', props: { items: { $: list }, as: 'label' }, children: [tag({ $: 'label' })] }],
  };
}

/**
 * A browser window holding a picture of a page, its foot cut off by whatever it sits in. The bar is
 * the browser's own chrome, drawn in the library's colours; the picture is the example's.
 */
export function browserFrame(content: SchemaNode, props: Record<string, SchemaProp> = {}): SchemaNode {
  return {
    type: 'Column',
    props: {
      bg: 'surface-raised',
      border: '1px solid border',
      rt: '400',
      rb: '200',
      overflow: 'hidden',
      shadow: 'lg',
      ...props,
    },
    children: [
      {
        type: 'Row',
        props: {
          height: '22px',
          /* pinned: no family: browser-frame bar inset, fixed height */ px: '300',
          gap: 'tight',
          ay: 'center',
          flexShrink: 0,
        },
        children: [
          ...[0, 1, 2].map(() => ({
            type: 'Column',
            props: { width: '7px', height: '7px', r: 'full', bg: 'border-strong' },
          })),
          {
            type: 'Column',
            props: { ml: '300', height: '8px', width: '46%', r: 'pill', bg: 'surface-sunken' },
          },
        ],
      },
      content,
    ],
  };
}

/** A phone holding a picture of a page. The bezel is hardware: black in either mode, edged as the theme edges things. */
export function phoneFrame(content: SchemaNode, props: Record<string, SchemaProp> = {}): SchemaNode {
  return {
    type: 'Column',
    props: {
      bg: 'black',
      p: '100',
      r: '650',
      shadow: 'xl',
      border: '1px solid border-strong',
      ...props,
    },
    children: [{ type: 'Column', props: { r: '550', overflow: 'hidden', bg: 'black' }, children: [content] }],
  };
}

/** A picture of a page, filling the width it is given from its top down. */
export function shot(src: string, aspect: string, props: Record<string, SchemaProp> = {}): SchemaNode {
  return {
    type: 'we-image',
    props: { src: { $: src }, fit: 'cover', objectPosition: 'top', width: '100%', aspectRatio: aspect, ...props },
  };
}

/**
 * A page drawn in a theme rather than photographed: what a template with no pictures is shown
 * as. Its name in the theme's display face over the theme's page, a few of its surfaces, and its
 * accent — enough to say what it looks like.
 */
export function themedPage(theme: string, name: string, aspect: string, compact = false): SchemaNode {
  return textureBox(themedPageBody(theme, name, aspect, compact), { width: '100%' });
}

/**
 * A box for a node drawn in a theme of its own, so the theme's texture lies over that node alone.
 *
 * The texture layer is placed against the nearest positioned box, and a themed node's theme sits on
 * a wrapper that has no box of its own: without a positioned box around it, a grained theme greys
 * the whole page it is shown on.
 */
export function textureBox(themed: SchemaNode, props: Record<string, unknown> = {}): SchemaNode {
  return { type: 'Column', props: { position: 'relative', overflow: 'hidden', ...props }, children: [themed] };
}

function themedPageBody(theme: string, name: string, aspect: string, compact: boolean): SchemaNode {
  const bar = (width: string, role = 'text-faint') => ({
    type: 'Column',
    props: { height: compact ? '3px' : '5px', width, r: 'pill', bg: role, opacity: '500' },
  });
  return {
    type: 'Column',
    theme: { $: theme },
    props: {
      bg: 'page',
      color: 'text',
      aspectRatio: aspect,
      width: '100%',
      p: compact ? '200' : '500',
      gap: compact ? '100' : '300',
      overflow: 'hidden',
    },
    children: [
      {
        type: 'Row',
        props: { gap: 'tight', ay: 'center' },
        children: [bar('18%', 'text'), { type: 'Column', props: { flex: '1' } }, bar('8%'), bar('8%'), bar('8%')],
      },
      text([{ $: name }], {
        variant: compact ? 'heading-sm' : 'heading-lg',
        tag: 'span',
        lines: 2,
        mt: compact ? '100' : '300',
      }),
      bar('70%'),
      bar('54%'),
      {
        type: 'Row',
        props: { gap: compact ? '100' : '300', mt: compact ? '100' : '300', flex: '1', minHeight: '0' },
        children: [0, 1, 2].map((i) => ({
          type: 'Column',
          props: {
            flex: '1',
            bg: 'surface',
            r: 'surface',
            border: '1px solid border',
            p: compact ? '100' : '300',
            gap: 'tight',
          },
          children: [
            {
              type: 'Column',
              props: { height: compact ? '30%' : '40%', r: 'surface', bg: i === 1 ? 'accent' : 'surface-sunken' },
            },
            bar('80%'),
            bar('60%'),
          ],
        })),
      },
    ],
  };
}

/**
 * A theme as a disc split three ways — its page, its ink and its accent — drawn in the theme itself,
 * so it is the theme's colours and not a picture of them.
 */
export function swatchDisc(theme: string, size = '16px'): SchemaNode {
  return textureBox(
    {
      type: 'Row',
      theme: { $: theme },
      props: { width: '100%', height: '100%', r: 'full', overflow: 'hidden', border: '1px solid border' },
      children: [
        { type: 'Column', props: { flex: '2', bg: 'page' } },
        {
          type: 'Column',
          props: { flex: '1' },
          children: [
            { type: 'Column', props: { flex: '1', bg: 'text' } },
            { type: 'Column', props: { flex: '1', bg: 'accent' } },
          ],
        },
      ],
    },
    { width: size, height: size, r: 'full', flexShrink: 0 },
  );
}

/** A section's heading: its icon and name, a line under it, and "See all" where there is more. */
export function sectionHead(opts: {
  icon: string;
  title: string;
  subtitle: string;
  /** Where "See all" goes: the shelf's own tab, by default the page's `show`. */
  seeAll?: { shelf: string; count: string; when: string; onClick?: SchemaProp };
}): SchemaNode {
  return {
    type: 'Row',
    props: { ay: 'end', ax: 'between', gap: 'peers', mb: '400' },
    children: [
      {
        type: 'Column',
        props: { gap: 'tight', minWidth: '0' },
        children: [
          {
            type: 'Row',
            props: { gap: 'related', ay: 'center' },
            children: [
              { type: 'we-icon', props: { name: opts.icon, color: 'text-faint' } },
              text([opts.title], { tag: 'h2', fontSize: '400', fontWeight: 'medium', color: 'text' }),
            ],
          },
          text([opts.subtitle], { variant: 'footnote', color: 'text-muted' }),
        ],
      },
      ...(opts.seeAll
        ? [
            {
              type: '$if',
              props: {
                condition: { $: opts.seeAll.when },
                then: {
                  type: 'we-button',
                  props: {
                    variant: 'ghost',
                    size: 'sm',
                    tone: 'accent',
                    onClick: opts.seeAll.onClick ?? { $setLocal: 'show', value: opts.seeAll.shelf },
                  },
                  children: [
                    { $: `'See all ' + ${opts.seeAll.count}` },
                    { type: 'we-icon', props: { name: 'arrow-right', slot: 'end' } },
                  ],
                },
              },
            } as SchemaNode,
          ]
        : []),
    ],
  };
}

/** One item of a segmented control: pressed, it stands up out of the track. */
export function segment(opts: {
  pressed: string;
  onClick: SchemaProp;
  icon: string;
  label: string;
  count?: SchemaProp;
  props?: Record<string, SchemaProp>;
}): SchemaNode {
  return {
    type: 'Row',
    props: {
      role: 'button',
      tabindex: 0,
      'aria-pressed': { $: opts.pressed },
      gap: 'related',
      ay: 'center',
      ax: 'center',
      /* pinned: no family: pill chip inset */ px: '300',
      smUpProps: { /* pinned: no family: pill chip inset */ px: '400' },
      /* pinned: no family: pill chip inset */ py: '200',
      r: 'pill',
      minWidth: '0',
      cursor: 'pointer',
      whiteSpace: 'nowrap',
      bg: { $: `${opts.pressed} ? 'surface-raised' : 'transparent'` },
      shadow: { $: `${opts.pressed} ? 'sm' : 'none'` },
      border: { $: `${opts.pressed} ? '1px solid border' : '1px solid transparent'` },
      color: { $: `${opts.pressed} ? 'text' : 'text-muted'` },
      hoverProps: { color: 'text' },
      transition: 'background-color 150, color 150',
      onClick: opts.onClick,
      ...opts.props,
    },
    children: [
      { type: 'we-icon', props: { name: opts.icon, size: 'sm' } },
      text([opts.label], { fontSize: '200' }),
      ...(opts.count !== undefined
        ? [
            text([opts.count as never], {
              fontSize: '100',
              color: { $: `${opts.pressed} ? 'accent-text' : 'text-faint'` },
            }),
          ]
        : []),
    ],
  };
}

/** The track a segmented control's items sit in. */
export function segmented(children: SchemaNode[], props: Record<string, SchemaProp> = {}): SchemaNode {
  return {
    type: 'Row',
    props: { bg: 'surface', border: '1px solid border', r: 'pill', p: '3px', gap: '0', ay: 'center', ...props },
    children,
  };
}

/**
 * Where the library's things come from: what the app is built with, the person's own, or what other
 * communities share in the Commons. Built in comes first, since it is the one never empty.
 *
 * Mine and the Commons are one browser reading two datasets (`local.shelf`, whose Commons value is
 * still `marketplace`); Built in is a catalog the app ships, with pages of its own (under
 * `~/examples`), so choosing one of the other two from there goes back to them.
 */
export function sourceSwitch(onExamples: boolean): SchemaNode {
  const fill = { flex: '1', smUpProps: { flex: 'none', /* pinned: no family: pill segment inset */ px: '400' } };
  const toShelf = (value: string) =>
    onExamples
      ? { $invoke: 'navigation.navigate', args: ['~/', { query: { shelf: value } }] }
      : { $setLocal: 'shelf', value };
  return segmented(
    [
      segment({
        pressed: onExamples ? 'true' : 'false',
        onClick: { $invoke: 'navigation.navigate', args: ['~/examples'] },
        icon: 'sparkle',
        label: 'Built in',
        count: { $: EXAMPLES_TOTAL },
        props: fill,
      }),
      segment({
        pressed: onExamples ? 'false' : "local.shelf == 'mine'",
        onClick: toShelf('mine'),
        icon: 'archive',
        label: 'Mine',
        props: fill,
      }),
      segment({
        pressed: onExamples ? 'false' : "local.shelf != 'mine'",
        onClick: toShelf('marketplace'),
        icon: 'globe-hemisphere-west',
        label: 'Commons',
        props: fill,
      }),
    ],
    { width: '100%', smUpProps: { width: 'auto' }, alignSelf: 'start' },
  );
}

/* ------------------------------------------------------------------------------------------------
   The Library's header, for every source
   ------------------------------------------------------------------------------------------------ */

/** Narrow first: one row that scrolls sideways, which wraps once there is room. */
export const STRIP = {
  wrap: false,
  overflowX: 'auto',
  scrollbarWidth: 'none',
  smUpProps: { wrap: true, overflowX: 'visible' },
};

/** The page's measure: centred, at most 1200 wide. */
export const MEASURE = { width: '100%', maxWidth: '1200px', mx: 'auto' };

function librarySearch(placeholder: string, props: Record<string, SchemaProp> = {}): SchemaNode {
  return {
    type: 'Search',
    props: {
      placeholder,
      value: { $: 'local.q' },
      onSearch: { $setLocal: 'q', value: { $: 'arg' } },
      width: '100%',
      ...props,
    },
  };
}

/** One of a source's shelves, as a tab: its name, and how many it holds where that is known. */
export function shelfTab(opts: { label: string; count?: string; selected: string; onClick: SchemaProp }): SchemaNode {
  const { selected } = opts;
  return {
    type: 'Row',
    props: {
      role: 'tab',
      tabindex: 0,
      'aria-selected': { $: selected },
      gap: 'related',
      ay: 'center',
      py: 'bar',
      flexShrink: 0,
      cursor: 'pointer',
      color: { $: `${selected} ? 'text' : 'text-muted'` },
      borderBottom: { $: `${selected} ? '200 solid accent' : '200 solid transparent'` },
      hoverProps: { color: 'text', borderColor: 'border-hover' },
      onClick: opts.onClick,
    },
    children: [
      text([opts.label], { fontSize: '200', whiteSpace: 'nowrap' }),
      ...(opts.count
        ? [
            // A count badge: round for one or two figures, so the tabs' counts are one shape.
            {
              type: 'we-badge',
              props: { size: 'xs', r: 'full', tone: { $: `${selected} ? 'accent' : 'neutral'` } },
              children: [{ $: opts.count }],
            } as SchemaNode,
          ]
        : []),
    ],
  };
}

/**
 * The top of the Library, whichever source is open: its name, the search, the assistant, the
 * switch between sources, and the source's shelves as tabs. The search is `local.q` on every source.
 */
export function libraryHeader(opts: {
  subtitle: SchemaProp;
  placeholder: string;
  onExamples: boolean;
  tabs: SchemaNode[];
}): SchemaNode {
  return {
    type: 'Column',
    props: {
      bg: 'chrome',
      borderBottom: '1px solid border',
      px: 'gutter',
      /* pinned: no family: page header top inset */ pt: '500',
      smUpProps: { px: '600', pt: '700' },
    },
    children: [
      {
        type: 'Column',
        props: { ...MEASURE, gap: 'group' },
        children: [
          {
            type: 'Row',
            props: { gap: 'group', ay: 'center' },
            children: [
              {
                type: 'Column',
                props: {
                  width: '44px',
                  height: '44px',
                  r: '500',
                  bg: 'accent-soft',
                  color: 'accent-text',
                  ax: 'center',
                  ay: 'center',
                  flexShrink: 0,
                },
                children: [{ type: 'we-icon', props: { name: 'book-open', size: 'lg' } }],
              },
              {
                type: 'Column',
                props: { gap: '0', flex: '1', minWidth: '0' },
                children: [
                  text(['Library'], { tag: 'h1', fontSize: '600', fontWeight: 'medium', letterSpacing: 'tight' }),
                  text([opts.subtitle as never], {
                    fontSize: '200',
                    color: 'text-muted',
                    display: 'none',
                    smUpProps: { display: 'block' },
                  }),
                ],
              },
              {
                type: 'Column',
                props: { width: '320px', display: 'none', mdUpProps: { display: 'flex' } },
                children: [librarySearch(opts.placeholder)],
              },
              {
                type: '$if',
                props: {
                  condition: { $: 'shell' },
                  then: {
                    type: 'we-button',
                    props: {
                      variant: 'soft',
                      tone: 'accent',
                      display: 'none',
                      smUpProps: { display: 'inline-flex' },
                      onClick: { $invoke: 'shell.openAssistant' },
                    },
                    children: [{ type: 'we-icon', props: { name: 'sparkle', slot: 'start' } }, 'Ask the assistant'],
                  },
                },
              },
            ],
          },
          sourceSwitch(opts.onExamples),
          { type: 'Column', props: { mdUpProps: { display: 'none' } }, children: [librarySearch(opts.placeholder)] },
          {
            type: 'Row',
            props: { role: 'tablist', gap: 'region', ...STRIP, smUpProps: { wrap: true, gap: '600' } },
            children: opts.tabs,
          },
        ],
      },
    ],
  };
}
