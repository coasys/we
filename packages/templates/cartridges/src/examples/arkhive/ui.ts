/**
 * The small pieces every Arkhive page is made of: going somewhere, a page's title, a section head,
 * a pill button, a chip. Sizes and weights are the design's (see the theme); colours are roles.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/** The id at the top of every page, scrolled to when a place is opened. */
export const TOP_ID = 'arkhive-top';

/** Go to a route in the space, `~/` for its root, with a query when one is given. */
export const goTo = (to: string | { $: string }, query?: string): SchemaProp[] => [
  { $invoke: 'navigation.navigate', args: query ? [to, { $: `{ query: ${query} }` }] : [to] },
  { $invoke: 'viewState.scrollToId', args: [TOP_ID] },
];

/** Open a zome's page. */
export const openZome = (record: string) => goTo('~/zome', `{ id: ${record}.id }`);
/** Open a card's page. */
export const openCard = (record: string) => goTo('~/card', `{ id: ${record}.id }`);

/** The page's segment, for "is this the place I'm on". */
export const SEGMENT = 'navigation.templateSegments[0]';

/** The reading measure (recording and reading pages) and the wide one (overview pages). */
export const MEASURE = '34rem';
export const WIDE = '72rem';
/** The page gutter. */
export const GUTTER = 'clamp(1.25rem, 5vw, 2.5rem)';

export const icon = (name: string, props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-icon',
  props: { name, ...props },
});

/** A page title: 36px, 900, set wide. */
export const pageTitle = (children: unknown[], props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'heading-xl', tag: 'h1', fontSize: '36px', ...props },
  children: children as SchemaNode['children'],
});

/** A section head: 18px, 800 at 108%, with a pencil link to the right when given. */
export const sectionHead = (title: unknown[], link?: { label: string; onClick: SchemaProp }): SchemaNode => ({
  type: 'Row',
  props: { ax: 'between', ay: 'baseline', gap: '300', width: '100%' },
  children: [
    {
      type: 'we-text',
      props: { tag: 'h2', fontSize: '18px', fontWeight: '800', fontStretch: '108%', lineHeight: '1.2' },
      children: title as SchemaNode['children'],
    },
    ...(link
      ? [
          {
            type: 'we-button',
            props: { variant: 'bare', onClick: link.onClick },
            children: [
              {
                type: 'we-text',
                props: { fontSize: '15px', fontWeight: '500', color: 'text-muted', textDecoration: 'underline' },
                children: [link.label],
              },
            ],
          } as SchemaNode,
        ]
      : []),
  ],
});

/** Words in pencil: meta lines, hints, empty states. */
export const pencil = (children: unknown[], props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-text',
  props: { color: 'text-muted', fontSize: '15px', ...props },
  children: children as SchemaNode['children'],
});

/** A pill button: outlined in ink, or green when it is the screen's one main action. */
export const pill = (
  label: unknown,
  onClick: SchemaProp,
  opts: { primary?: boolean; icon?: string } = {},
): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: opts.primary ? 'solid' : 'outline',
    size: 'lg',
    onClick,
    ...(opts.icon ? { icon: opts.icon } : {}),
  },
  children: [label] as SchemaNode['children'],
});

/** A chip: 13px, 700, on a tint — `wait` blue, `act` green, `done` sand, `warn` red, or plain ink. */
export const chip = (label: unknown[], tone: 'plain' | 'act' | 'wait' | 'done' | 'warn' = 'plain'): SchemaNode => ({
  type: 'we-text',
  props: {
    tag: 'span',
    fontSize: '13px',
    fontWeight: '700',
    lineHeight: '1',
    px: '10px',
    py: '6px',
    r: 'pill',
    bg: {
      plain: 'control-surface',
      act: 'accent-soft',
      wait: 'blue-soft',
      done: 'surface-sunken',
      warn: 'danger-soft',
    }[tone],
  },
  children: label as SchemaNode['children'],
});

/** A page's column: the measure or the wide width, centred, in the gutter. */
export const page = (children: SchemaNode[], width: string = WIDE): SchemaNode => ({
  type: 'Column',
  props: { width: '100%', maxWidth: width, mx: 'auto', px: GUTTER, pt: '500', pb: '1000', gap: '600' },
  children,
});

/** A labelled text box writing a local value as it is typed. */
export const textField = (label: string, key: string, props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-form-field',
  props: { label, width: '100%' },
  children: [
    {
      type: 'we-input',
      props: { value: { $: `local.${key}` }, onInput: { $setLocal: key, value: { $: 'event.detail' } }, ...props },
    },
  ],
});
