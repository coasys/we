import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import type { Content } from '../types.ts';

export interface StepPathOptions {
  /** The steps, in order: an expression answering a list, or a list. */
  items: SchemaProp;
  /** The name each step is bound to, for `label` and `tone` to read. Default `step`. */
  as?: string;
  /** A step's words, as an expression over `as`: `{ $: 'step.label' }`. */
  label: Content;
  /**
   * A step's tone, as an expression over `as` answering a palette hue or family — `'success'` for
   * where work ends, `'orange'` for a step that asks for something, `'accent'` for one in hand — or
   * `''` for a plain step. Absent, every step is plain.
   */
  tone?: SchemaProp;
}

/**
 * Where work goes, as a line: each step a pill, joined by chevrons — "Proposal › Advice › Decided".
 *
 * For a flow read at a glance (a summary of its steps, a record's walk through them), not for
 * editing one: the pills are words, not buttons. A step's tone is the theme's tint for its hue and
 * its text colour, so a theme decides how "done" looks here as it does everywhere else.
 *
 * Each chevron travels with the pill after it, so a narrow column wraps the line between steps and
 * never leaves a chevron at the end of a line with nothing after it.
 */
export function stepPath(opts: StepPathOptions): SchemaNode {
  const as = opts.as ?? 'step';
  const tone = opts.tone === undefined ? "''" : toneExpr(opts.tone);
  return {
    type: 'Row',
    props: { gap: '100', ay: 'center', wrap: true, minWidth: '0' },
    children: [
      {
        type: '$each',
        props: { items: opts.items, as },
        children: [
          {
            type: 'Row',
            props: { gap: '100', ay: 'center', flexShrink: '0' },
            children: [
              {
                type: '$if',
                props: {
                  condition: { $: 'index > 0' },
                  then: { type: 'we-icon', props: { name: 'caret-right', size: '0.75rem', color: 'text-faint' } },
                },
              },
              {
                type: 'we-text',
                props: {
                  fontSize: '100',
                  lineHeight: '1.4',
                  px: '0.625rem',
                  py: '0.25rem',
                  r: 'full',
                  whiteSpace: 'nowrap',
                  bg: { $: `(${tone}) ? (${tone}) + '-soft' : 'item-hover'` },
                  color: { $: `(${tone}) ? (${tone}) + '-text' : 'text'` },
                },
                children: [opts.label],
              },
            ],
          },
        ],
      },
    ],
  };
}

/** An expression's source, or a literal quoted as one. */
function toneExpr(value: SchemaProp): string {
  if (value && typeof value === 'object' && '$' in value) return String((value as { $: unknown }).$);
  return JSON.stringify(value).replace(/"/g, "'");
}
