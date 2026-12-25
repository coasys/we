import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import type { Content } from '../types.ts';

/** One choice of a `segmented` control. */
export interface SegmentOption {
  /** What choosing it sets: a word, or a number such as a count of steps. */
  value: string | number;
  /** Its words. A segment with only a glyph needs `hint`, so it has a name to a reader. */
  label?: string;
  /** A Phosphor glyph, before the words or in place of them. */
  icon?: string;
  /** What a pointer resting on it says; the segment's accessible name where it has no words. */
  hint?: string;
}

export interface SegmentedOptions {
  /** The value chosen now, as an expression. */
  value: SchemaProp;
  options: SegmentOption[];
  /** The handler that chooses one, given its value — `(v) => ({ $setLocal: 'view', value: v })`. */
  onChoose: (value: string | number) => SchemaProp;
  /**
   * `sm` for a toolbar beside a search field; `xs` for one inside a line of words, such as a filter's
   * readout; the default suits a form.
   */
  size?: 'xs' | 'sm' | 'md';
}

/**
 * A few mutually exclusive ways to see the same thing — tree or list, one step or two — side by side
 * in one sunken track, the chosen one raised out of it.
 *
 * For a choice of *view*, not of a setting: what it switches is on screen beside it, so nothing is
 * asked to be saved. Each segment is a button that says it is pressed, since a reader hears a row of
 * toggles where a sighted person sees one control.
 */
/**
 * The small track's inset: what is left of one `sm` control's height round an `xs` segment, inside
 * its border. 3px by default, and it follows a theme that changes either height.
 */
const SMALL_INSET =
  'calc((var(--we-component-height-sm) - var(--we-component-height-xs)) / 2 - var(--we-border-width))';
/** The item corners a segment has, which the track's corners stand concentric round. */
const ITEM_RADIUS = 'var(--we-theme-item-radius, var(--we-radius-300))';

/** The extra-small track's inset, a step under the small one's. */
const XS_INSET = 'var(--we-space-50)';

/*
  What a theme can set, as two components: `components.segmented`, the track — `fill`, `radius`,
  `padding` (its inset) and `gap` — and `components.segment`, one choice in it — `height`,
  `paddingX`, `radius`, `fontSize`, `fontWeight`, and `selected.fill`, `selected.text` and
  `selected.shadow` for the chosen one. Each may be said for one size (`sizes.sm.height`). Each falls
  back to the control's own look, so a theme that sets none draws it as it was.
*/
/** One key of the track or a segment, for one size: the size's own, else the component's, else `fallback`. */
const themedKey = (part: 'segmented' | 'segment', size: string, key: string, fallback?: string): string =>
  `var(--we-theme-${part}-size-${size}-${key}, var(--we-theme-${part}-${key}${fallback ? `, ${fallback}` : ''}))`;

export function segmented(opts: SegmentedOptions): SchemaNode {
  const size = opts.size ?? 'md';
  const small = size !== 'md';
  const inset = size === 'xs' ? XS_INSET : small ? SMALL_INSET : '3px';
  const track = (key: string, fallback: string) => themedKey('segmented', size, key, fallback);
  const segment = (key: string, fallback?: string) => themedKey('segment', size, key, fallback);
  const height = size === 'xs' ? '1.25rem' : small ? 'var(--we-component-height-xs)' : '1.75rem';
  return {
    type: 'Row',
    props: {
      gap: track('gap', 'var(--we-space-50)'),
      p: track('padding', inset),
      r: track('radius', small ? `calc(${ITEM_RADIUS} + ${inset})` : '9px'),
      bg: track('fill', 'var(--we-role-field)'),
      border: '1px solid border',
      ay: 'center',
      flexShrink: '0',
      role: 'group',
    },
    children: opts.options.map((option): SchemaNode => {
      const literal = typeof option.value === 'number' ? String(option.value) : `'${option.value}'`;
      const on = `(${valueExpr(opts.value)}) == ${literal}`;
      return {
        type: 'we-button',
        props: {
          variant: 'bare',
          pressed: { $: on },
          onClick: opts.onChoose(option.value),
          ...(option.hint ? { title: option.hint, label: option.hint } : {}),
          // The small one is a step of the component heights, so the track round it is one `sm` control tall.
          height: segment('height', height),
          px: segment('padding-x', small ? 'var(--we-space-200)' : '0.625rem'),
          gap: '100',
          r: segment('radius', ITEM_RADIUS),
          fontSize: segment('font-size', 'var(--we-font-size-100)'),
          // No weight of its own unless a theme gives it one: the button's stays.
          fontWeight: segment('font-weight'),
          ay: 'center',
          bg: { $: `(${on}) ? '${segment('selected-fill', 'var(--we-role-surface-raised)')}' : 'transparent'` },
          color: { $: `(${on}) ? '${segment('selected-text', 'var(--we-role-text)')}' : 'text-muted'` },
          shadow: { $: `(${on}) ? '${segment('selected-shadow', 'var(--we-shadow-sm)')}' : ''` },
        },
        children: [
          ...(option.icon ? [{ type: 'we-icon', props: { name: option.icon, size: 'xs' } } as SchemaNode] : []),
          ...(option.label ? [option.label] : []),
        ],
      };
    }),
  };
}

export interface ToggleChipOptions {
  label: Content;
  /** Whether it is on, as an expression. */
  on: SchemaProp;
  onClick: SchemaProp;
  /** A Phosphor glyph before the words. */
  icon?: SchemaProp;
  /**
   * A tick before the words while on, in place of `icon`: for a row of chips that each answer yes or
   * no for themselves — what to look for — rather than narrowing a list to one.
   */
  checked?: boolean;
  /** Whether it can be pressed: a setting only some people may change. */
  disabled?: SchemaProp;
}

/**
 * A pill that narrows what is listed beside it — one kind of record, one state — and reads as chosen
 * while on. A row of these is a filter, not a form: pressing one shows the change at once.
 */
export function toggleChip(opts: ToggleChipOptions): SchemaNode {
  const on = valueExpr(opts.on);
  return {
    type: 'we-button',
    props: {
      variant: 'bare',
      pressed: opts.on,
      onClick: opts.onClick,
      ...(opts.disabled !== undefined ? { disabled: opts.disabled } : {}),
      height: '1.875rem',
      px: '0.6875rem',
      gap: '100',
      r: 'pill',
      fontSize: '100',
      ay: 'center',
      flexShrink: '0',
      bg: { $: `(${on}) ? 'selected' : 'transparent'` },
      color: { $: `(${on}) ? 'on-selected' : 'text-muted'` },
      border: { $: `(${on}) ? '1px solid accent-border' : '1px solid border'` },
    },
    children: [
      ...(opts.checked
        ? [
            {
              type: '$if',
              props: { condition: { $: on }, then: { type: 'we-icon', props: { name: 'check', size: 'xs' } } },
            } as SchemaNode,
          ]
        : opts.icon
          ? [{ type: 'we-icon', props: { name: opts.icon, size: 'xs' } } as SchemaNode]
          : []),
      opts.label,
    ],
  };
}

/** An expression's source, or a literal quoted as one. */
function valueExpr(value: SchemaProp): string {
  if (value && typeof value === 'object' && '$' in value) return String((value as { $: unknown }).$);
  return JSON.stringify(value).replace(/"/g, "'");
}
