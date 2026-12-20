/**
 * OPACITY — how much of an element shows, as steps a theme restates (`scales.opacity`).
 *
 * A step is the opacity in thousandths, every 0.05: `'500'` is half, `'850'` lets a little through.
 * A template fades a label or a placeholder by naming a step, so a design that fades less, or a
 * theme on a busy ground that needs more, says so once instead of every template carrying a number.
 */
export const opacity = {
  '50': '0.05',
  '100': '0.1',
  '150': '0.15',
  '200': '0.2',
  '250': '0.25',
  '300': '0.3',
  '350': '0.35',
  '400': '0.4',
  '450': '0.45',
  '500': '0.5',
  '550': '0.55',
  '600': '0.6',
  '650': '0.65',
  '700': '0.7',
  '750': '0.75',
  '800': '0.8',
  '850': '0.85',
  '900': '0.9',
  '950': '0.95',
} as const;

export type OpacityStep = keyof typeof opacity;
