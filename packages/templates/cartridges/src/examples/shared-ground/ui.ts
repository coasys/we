/**
 * The pieces every page of Shared Ground is drawn from: its type scale, its rules, the flood, and
 * the rail with its wordmark, signet and index.
 *
 * Sizes are fluid against the surface the page is drawn in (`cqi`), so the page sets the same in the
 * app's frame as it would full-window.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { PATTERNS } from './content.ts';

type Props = Record<string, unknown>;
const $ = (source: string) => ({ $: source });

// ── Scale ───────────────────────────────────────────────────────────────────

export const GUTTER = 'clamp(19px, 2cqi, 38px)';
export const DISPLAY = 'clamp(46px, 5.6cqi, 98px)';
export const CHAPTER = 'clamp(40px, 4.5cqi, 78px)';
export const SERIES = 'clamp(30px, 3.4cqi, 56px)';
export const LEDE = 'clamp(22px, 2.15cqi, 38px)';
export const BODY = 'clamp(17px, 1.33cqi, 23px)';
export const SMALL = 'clamp(13px, 1cqi, 16px)';
/**
 * `n` ems of text set at `size`. A width on a we-text is the host's, whose font is the page's, not
 * the size the text is set at, so `16ch` there would be sixteen characters of 16px type.
 */
export const ems = (n: number, size: string) => `calc(${n} * ${size})`;
/** About `n` characters of this face at `size`. */
export const chars = (n: number, size: string) => ems(+(n * 0.52).toFixed(2), size);
/** The reading measure: two-thirds of the column, never wider than a comfortable line. */
export const MEASURE = `min(100%, ${ems(28, BODY)})`;
export const MEASURE_MD = `min(68%, ${ems(28, BODY)})`;

// ── The flood ───────────────────────────────────────────────────────────────

/**
 * Where the reader is: 0 the introduction, 1–n the principles, n+1 the references, n+2 the
 * declaration. Each part of the page sets it as it reaches the reading line.
 */
export const AT = 'local.at';
export const REFERENCES_AT = 'count(local.principles) + 1';
export const DECLARATION_AT = 'count(local.principles) + 2';
/** Once the declaration is reached the page turns to its inverse, the declaration's green. */
export const FLOODED = `${AT} >= ${DECLARATION_AT}`;
export const PAGE_BG = $(`${FLOODED} ? 'surface-inverse' : 'page'`);
export const PAGE_INK = $(`${FLOODED} ? 'on-inverse' : 'text'`);
export const FLOOD_TRANSITION = 'background-color 500 ease-out, color 500 ease-out';

/** A hairline in the ink, so it follows the page when it floods. */
export const RULE = '1px solid color-mix(in oklab, currentColor 15%, transparent)';
export const INK_RULE = '1px solid currentColor';

// ── Text ────────────────────────────────────────────────────────────────────

export const text = (children: unknown[], props: Props = {}): SchemaNode =>
  ({ type: 'we-text', props, children }) as SchemaNode;

/** The mono capitals that label everything: the theme's `overline` role. */
export const label = (children: unknown[], props: Props = {}): SchemaNode =>
  text(children, { variant: 'overline', tag: 'span', whiteSpace: 'nowrap', ...props });

export const display = (children: unknown[], props: Props = {}): SchemaNode =>
  text(children, {
    variant: 'heading-xl',
    tag: 'h1',
    fontSize: DISPLAY,
    fontWeight: '400',
    lineHeight: '1.06',
    letterSpacing: '-0.03em',
    color: 'inherit',
    ...props,
  });

/** Prose that may hold paragraphs, `*emphasis*` and links: a record's long text. */
export const prose = (content: string, props: Props = {}): SchemaNode => ({
  type: 'we-markdown',
  props: {
    content: $(`${content} ?? ''`),
    markdownGap: '1em',
    color: 'inherit',
    fontSize: BODY,
    lineHeight: '1.32',
    ...props,
  },
});

/** A small arrow after a label, drawn as the label's own ink. */
const arrow = (name: string, size = '11px'): SchemaNode => ({
  type: 'we-icon',
  props: { name, size, color: 'currentColor', flexShrink: '0' },
});

/** A label that is a link: mono capitals and an arrow, dimming under the pointer. */
export const labelLink = (words: string, icon: string, onClick: SchemaProp, props: Props = {}): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', onClick, color: 'inherit', hoverProps: { opacity: '0.58' }, ...props },
  children: [
    {
      type: 'Row',
      props: { gap: '6px', ay: 'center', py: '6px' },
      children: [label([words]), ...(icon ? [arrow(icon, '10px')] : [])],
    },
  ],
});

export const scrollTo = (id: unknown) => ({ $invoke: 'viewState.scrollToId', args: [id] });
/** The sign-on form's id: every "Sign the declaration" goes to the form itself. */
export const SIGN_ID = 'sign';
export const go = (path: string) => ({ $invoke: 'navigation.navigate', args: [path] });

// ── The rail ────────────────────────────────────────────────────────────────

/** The pattern the n-th principle is drawn in (`index` 0-based), as an expression. */
export const patternOf = (index: string) => `[${PATTERNS.map((p) => `'${p}'`).join(', ')}][(${index}) % 5]`;

/**
 * The signet: a small drawing in the rail in the pattern of the chapter being read, the network
 * before the first and the cycles after the last.
 */
const signet: SchemaNode = {
  type: 'Column',
  props: {
    display: 'none',
    position: 'relative',
    flex: '0 1 275px',
    minHeight: '0',
    overflow: 'hidden',
    mdUpProps: { display: 'flex' },
  },
  children: [
    {
      type: 'we-field',
      props: {
        pattern: $(`${AT} < 1 ? 'network' : ${AT} > count(local.principles) ? 'cycles' : ${patternOf(`${AT} - 1`)}`),
        color: 'inherit',
        position: 'absolute',
        top: '14%',
        right: '18%',
        bottom: '10%',
        left: '18%',
      },
    },
  ],
};

/**
 * Pressing a row of the index also folds it away on a phone, where it is drawn over the page; first,
 * so the page is where it will be when the press scrolls it.
 */
const fromIndex = (onClick: SchemaProp): SchemaProp => [
  { $setLocal: 'indexOpen', value: false },
  ...(Array.isArray(onClick) ? onClick : [onClick]),
];

/** The row's words, with its number before them and whatever comes after. */
const indexWords = (options: { number?: unknown; words: unknown; current: string }): SchemaNode[] => [
  ...(options.number !== undefined
    ? [label([options.number], { width: '26px', fontWeight: $(`${options.current} ? '700' : '400'`) })]
    : []),
  label([options.words], {
    flex: '1',
    minWidth: '0',
    textAlign: 'start',
    fontWeight: $(`${options.current} ? '700' : '400'`),
  }),
];

const caret = (name: SchemaProp, props: Props = {}): SchemaNode => ({
  type: 'we-icon',
  props: { name, size: '14px', color: 'currentColor', flexShrink: '0', ...props },
});

/**
 * One row of the index: a number, a label, and the rule under it that is ink once read.
 *
 * A row heading a group (`folds`) is two presses side by side: its words go to the part, and the
 * caret after them folds the rows under it away and back, saying which it is to a screen reader
 * through `expanded`.
 */
function indexRow(options: {
  number?: unknown;
  words: unknown;
  current: string;
  read: string;
  onClick: SchemaProp;
  /** A caret after the words, pressed with them: where the row goes is a page of its own. */
  after?: string;
  /** The local flag that holds the rows under this one open. */
  folds?: string;
}): SchemaNode {
  const rule = $(`${options.read} ? '${INK_RULE}' : '${RULE}'`);
  const press = (onClick: SchemaProp, props: Props, children: SchemaNode[]): SchemaNode => ({
    type: 'we-button',
    props: { variant: 'bare', onClick, color: 'inherit', hoverProps: { opacity: '0.58' }, ...props },
    children,
  });
  const row = (props: Props, children: SchemaNode[]): SchemaNode => ({
    type: 'Row',
    props: {
      width: '100%',
      minHeight: '44px',
      py: '8px',
      gap: '12px',
      ay: 'center',
      ...props,
      mdUpProps: { minHeight: '34px' },
    },
    children,
  });
  if (options.folds) {
    const open = `local.${options.folds}`;
    return row({ py: '0', gap: '0', borderBottom: rule }, [
      press(fromIndex(options.onClick), { flex: '1', minWidth: '0' }, [row({ gap: '12px' }, indexWords(options))]),
      press(
        { $toggleLocal: options.folds },
        {
          label: $(`${open} ? 'Fold the list away' : 'Open the list'`),
          expanded: $(open),
          alignSelf: 'stretch',
          px: '10px',
        },
        [caret($(`${open} ? 'caret-down' : 'caret-right'`))],
      ),
    ]);
  }
  return press(fromIndex(options.onClick), { width: '100%' }, [
    row({ borderBottom: rule }, [
      ...indexWords(options),
      ...(options.after ? [caret(options.after, { mr: '10px' })] : []),
    ]),
  ]);
}

/** The rows under a heading, folding away and back as the heading's caret is pressed. */
const folding = (open: string, children: SchemaNode[]): SchemaNode => ({
  type: '$animate',
  props: {
    condition: $(`local.${open}`),
    enterTransition: { type: 'reveal', duration: 220 },
    exitTransition: { type: 'reveal', duration: 180 },
  },
  children: [{ type: 'Column', props: { width: '100%' }, children }],
});

/** The home page's index: the introduction and its principles, signing, and the About page. */
const homeIndex: SchemaNode[] = [
  indexRow({
    words: 'Introduction',
    current: `${AT} == 0`,
    read: `${AT} > 0`,
    onClick: scrollTo('introduction'),
    folds: 'chaptersOpen',
  }),
  folding('chaptersOpen', [
    {
      type: '$each',
      props: { items: $('local.principles'), as: 'principle' },
      children: [
        indexRow({
          number: $('index < 9 ? `0${index + 1}` : `${index + 1}`'),
          words: $('principle.title'),
          current: `${AT} == index + 1`,
          read: `${AT} > index + 1`,
          onClick: scrollTo($('principle.id')),
        }),
      ],
    },
  ]),
  indexRow({
    words: 'Sign the declaration',
    current: `${AT} >= ${DECLARATION_AT}`,
    read: 'false',
    onClick: scrollTo(SIGN_ID),
  }),
  indexRow({ words: 'About', current: 'false', read: 'false', onClick: go('~/stories'), after: 'caret-right' }),
];

/** The About page's index: back to the declaration, and each story. */
const aboutIndex: SchemaNode[] = [
  indexRow({
    words: 'Introduction',
    current: 'false',
    read: 'false',
    onClick: go('~/declaration'),
    after: 'caret-right',
  }),
  indexRow({
    words: 'Sign the declaration',
    current: 'false',
    read: 'false',
    onClick: [go('~/declaration'), scrollTo(SIGN_ID)],
  }),
  indexRow({
    words: 'About',
    current: "local.story == ''",
    read: 'false',
    onClick: { $setLocal: 'story', value: '' },
    folds: 'storiesOpen',
  }),
  folding('storiesOpen', [
    {
      type: '$each',
      props: { items: $('local.stories'), as: 'story' },
      children: [
        indexRow({
          number: $('`0${index + 1}`'),
          words: $('story.title'),
          current: 'local.story == story.id',
          read: 'false',
          onClick: { $setLocal: 'story', value: $('story.id') },
        }),
      ],
    },
  ]),
];

/**
 * The rail: on a wide page a sticky column down the left, the wordmark, the signet and the index; on
 * a narrow one a sticky bar across the top, with the index folded behind "Index".
 */
export function rail(page: 'home' | 'about'): SchemaNode {
  return {
    type: 'Column',
    props: {
      position: 'sticky',
      top: '0',
      zIndex: '5',
      flexShrink: '0',
      width: '100%',
      px: GUTTER,
      bg: PAGE_BG,
      transition: FLOOD_TRANSITION,
      borderBottom: RULE,
      mdUpProps: {
        width: '28%',
        minWidth: '224px',
        height: '100svh',
        alignSelf: 'start',
        borderBottom: 'none',
        borderRight: RULE,
      },
    },
    children: [
      {
        type: 'Row',
        props: { ax: 'between', ay: 'center', gap: '10px', height: '54px', mdUpProps: { ay: 'start', height: '77px' } },
        children: [
          {
            type: 'we-button',
            props: {
              variant: 'bare',
              color: 'inherit',
              label: 'Shared Ground, to the top',
              onClick: fromIndex(page === 'home' ? scrollTo('introduction') : go('~/declaration')),
              mdUpProps: { mt: '19px' },
            },
            children: [
              text([$('spaceSettings.currentSpace.name')], {
                tag: 'span',
                fontSize: 'clamp(20px, 2.3cqi, 36px)',
                fontWeight: '600',
                lineHeight: '1.1',
                letterSpacing: '-0.045em',
                whiteSpace: 'nowrap',
                color: 'inherit',
              }),
            ],
          },
          {
            type: 'Row',
            props: { gap: '14px', ay: 'center', flexShrink: '0', mdUpProps: { gap: '18px', mt: '24px' } },
            children: [
              {
                type: 'we-button',
                props: {
                  variant: 'bare',
                  color: 'inherit',
                  display: 'flex',
                  mdUpProps: { display: 'none' },
                  expanded: $('local.indexOpen'),
                  onClick: { $toggleLocal: 'indexOpen' },
                },
                children: [
                  text([$("local.indexOpen ? 'Index −' : 'Index +'")], {
                    tag: 'span',
                    fontFamily: 'var(--we-font-mono)',
                    fontSize: '12px',
                    whiteSpace: 'nowrap',
                    color: 'inherit',
                  }),
                ],
              },
              // On the About page it is the page you are on, so it is not offered there.
              ...(page === 'home' ? [labelLink('Learn more', '', go('~/stories'))] : []),
            ],
          },
        ],
      },
      signet,
      {
        type: 'Column',
        props: {
          display: $("local.indexOpen ? 'flex' : 'none'"),
          borderTop: RULE,
          pb: '10px',
          mdUpProps: { display: 'flex', pb: '0' },
        },
        children: page === 'home' ? homeIndex : aboutIndex,
      },
    ],
  };
}

/** The button that floats bottom right until the reader reaches the declaration. */
export const signButton: SchemaNode = {
  type: '$animate',
  props: {
    condition: $(`${AT} < ${REFERENCES_AT}`),
    enterTransition: { type: 'fade', duration: 180 },
    exitTransition: { type: 'fade', duration: 180 },
  },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'solid',
        color: 'on-accent',
        position: 'fixed',
        right: '18px',
        bottom: '18px',
        zIndex: '6',
        minWidth: '218px',
        height: '60px',
        px: '18px',
        r: '0',
        ax: 'between',
        gap: '28px',
        pointerEvents: $(`${AT} < ${REFERENCES_AT} ? 'auto' : 'none'`),
        onClick: scrollTo(SIGN_ID),
        hoverProps: { shadow: '0 8px 28px rgb(21 58 25 / 0.12)' },
        transition: 'box-shadow 200 ease',
      },
      children: [
        text(['Sign the declaration'], { tag: 'span', fontSize: '15px', fontWeight: '450' }),
        { type: 'we-icon', props: { name: 'arrow-up-right', size: '12px' } },
      ],
    },
  ],
};
