import type { SchemaNode, SchemaProp } from '@we/schema-shared';

export interface StatusLightOptions {
  /**
   * The light's tone, as a family name — `success`, `warning`, `danger` — or `''` for a light that is
   * off. An expression where the state is live.
   */
  tone: SchemaProp;
  /** `sm` beside a line of words; `lg` where the light leads a card. */
  size?: 'sm' | 'lg';
  /** What the light says, for a reader who cannot see its colour. Leave out where words beside it say it. */
  label?: SchemaProp;
}

/**
 * A small round light in a tone, with a soft halo of the same tone: how something live says it is
 * fine, waiting or failing — a space's sync, a connection.
 *
 * The halo is the tone's tint as a ring around the dot, so the light reads as lit rather than as a
 * bullet. An unlit light (`tone: ''`) is a faint dot with no halo.
 */
export function statusLight(opts: StatusLightOptions): SchemaNode {
  const tone = toneExpr(opts.tone);
  const dot = opts.size === 'lg' ? '12px' : '8px';
  const halo = opts.size === 'lg' ? '18px' : '14px';
  return {
    type: 'Column',
    props: {
      width: halo,
      height: halo,
      r: 'full',
      ax: 'center',
      ay: 'center',
      flexShrink: '0',
      bg: { $: `(${tone}) ? (${tone}) + '-soft' : 'transparent'` },
      ...(opts.label !== undefined ? { role: 'img', 'aria-label': opts.label } : {}),
    },
    children: [
      {
        type: 'Column',
        props: {
          width: dot,
          height: dot,
          r: 'full',
          flexShrink: '0',
          bg: { $: `(${tone}) ? (${tone}) : 'text-faint'` },
        },
      },
    ],
  };
}

/** An expression's source, or a literal quoted as one. */
function toneExpr(value: SchemaProp): string {
  if (value && typeof value === 'object' && '$' in value) return String((value as { $: unknown }).$);
  return JSON.stringify(value ?? '').replace(/"/g, "'");
}
