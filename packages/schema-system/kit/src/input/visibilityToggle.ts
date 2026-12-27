import type { SchemaNode, SchemaProp } from '@we/schema-shared';

export interface VisibilityToggleOptions {
  /** Whether the thing is hidden now, as an expression. */
  hidden: SchemaProp;
  /** What a press does: hide it when shown, show it when hidden. */
  onToggle: SchemaProp;
  /** Whether it can be pressed. */
  disabled?: SchemaProp;
  /** Its name while shown, for what a press does. Defaults to "Hide just for me". */
  hideLabel?: string;
  /** Its name while hidden. Defaults to "Hidden for you — show". */
  showLabel?: string;
  /** The colour it takes while hidden, as a role, so a hidden row stands out. Defaults to `orange-text`. */
  hiddenColor?: string;
}

/**
 * An eye that hides one thing for the person pressing it alone — a page, a module — and a slashed eye,
 * in a warning colour, while it is hidden.
 *
 * Beside a switch that answers for everyone, it is the personal half of the pair: small and quiet
 * while it changes nothing, loud only when it has hidden something, since that is the state a person
 * forgets they chose. A button that says it is pressed while hidden, so a reader hears the state.
 */
export function visibilityToggle(opts: VisibilityToggleOptions): SchemaNode {
  const hidden = valueExpr(opts.hidden);
  const hideLabel = opts.hideLabel ?? 'Hide just for me';
  const showLabel = opts.showLabel ?? 'Hidden for you — show';
  const name: SchemaProp = { $: `(${hidden}) ? ${quote(showLabel)} : ${quote(hideLabel)}` };
  return {
    type: 'we-button',
    props: {
      variant: 'bare',
      pressed: opts.hidden,
      onClick: opts.onToggle,
      ...(opts.disabled !== undefined ? { disabled: opts.disabled } : {}),
      label: name,
      title: name,
      width: '2rem',
      height: '2rem',
      r: '8px',
      ax: 'center',
      ay: 'center',
      flexShrink: '0',
      color: { $: `(${hidden}) ? ${quote(opts.hiddenColor ?? 'orange-text')} : 'text-muted'` },
      hoverProps: { bg: 'item-hover' },
    },
    children: [{ type: 'we-icon', props: { name: { $: `(${hidden}) ? 'eye-slash' : 'eye'` }, size: 'xs' } }],
  };
}

/** An expression's source, or a literal quoted as one. */
function valueExpr(value: SchemaProp): string {
  if (value && typeof value === 'object' && '$' in value) return String((value as { $: unknown }).$);
  return JSON.stringify(value).replace(/"/g, "'");
}

/** A string as an expression's literal; a straight apostrophe becomes the typographic one, as WE writes it. */
function quote(text: string): string {
  return `'${text.replace(/'/g, '’')}'`;
}
