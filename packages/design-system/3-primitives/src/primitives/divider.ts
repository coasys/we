import type { DesignSystemProps } from '@we/design-types';
import { tokenVar } from '@we/design-utils';
import { componentChain } from '@we/tokens';
import { css, html, unsafeCSS } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { LayoutElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {};

/*
  The line is the theme's divider: `components.divider` (and its variant's) `border`, `borderWidth` and
  `borderStyle`, ahead of the divider role at 1px, solid unless the variant names a style. A double
  line is 3px, the least that shows two. A box's `dividers` read the same keys. The element's own
  `thickness` and `color` go ahead of all of it.
*/
const lineChains = (variant: string, style: string, width = '1px') => ({
  '--_w': componentChain('divider', 'borderWidth', variant, width),
  '--_s': componentChain('divider', 'borderStyle', variant, style),
  '--_k': componentChain('divider', 'border', variant, 'var(--we-role-divider)'),
});
const line = (variant: string, style: string, width = '1px') =>
  unsafeCSS(
    Object.entries(lineChains(variant, style, width))
      .map(([name, value]) => `${name}: ${value};`)
      .join(' '),
  );

/*
  A variant the theme names for itself (`components.divider.variants.hairline`) starts from the solid
  line: its keys, then the divider's, then solid at 1px in the divider role. Set on the line itself,
  where no attribute selector can name it.
*/
const BUILT_IN_VARIANTS = new Set(['solid', 'dashed', 'dotted', 'double']);

const styles = css`
  [part='base'] {
    border: none;
    margin: 0;
    ${line('solid', 'solid')}
  }

  :host([variant='dashed']) [part='base'] {
    ${line('dashed', 'dashed')}
  }

  :host([variant='dotted']) [part='base'] {
    ${line('dotted', 'dotted')}
  }

  :host([variant='double']) [part='base'] {
    ${line('double', 'double', '3px')}
  }

  :host([orientation='horizontal']) [part='base'],
  :host(:not([orientation])) [part='base'],
  :host([orientation='']) [part='base'] {
    width: 100%;
    border-top: var(--_t, var(--_w)) var(--_s) var(--_c, var(--_k));
  }

  :host([orientation='vertical']) [part='base'] {
    height: 100%;
    border-left: var(--_t, var(--_w)) var(--_s) var(--_c, var(--_k));
  }
`;

/** A colour as every colour prop takes it: a role, a ramp position, a colour the theme names, or CSS. */
function resolveColor(value: string): string {
  if (!value || value.includes('(') || value.startsWith('#') || value.startsWith('rgb')) return value;
  return tokenVar('color', value);
}

@customElement('we-divider')
export default class Divider extends LayoutElement {
  static styles = [sharedStyles, styles];

  @property({ type: String, reflect: true }) orientation: 'horizontal' | 'vertical' = 'horizontal';
  /** A line style, or a variant the theme names for itself (see `lineChains`). */
  @property({ type: String, reflect: true }) variant: 'solid' | 'dashed' | 'dotted' | 'double' = 'solid';
  @property({ type: String }) color?: string;
  @property({ type: String }) thickness?: string;
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  render() {
    const hrStyle: Record<string, string | undefined> = {
      ...(this.variant && !BUILT_IN_VARIANTS.has(this.variant) ? lineChains(this.variant, 'solid') : {}),
      ...(this.color ? { '--_c': resolveColor(this.color) } : {}),
      ...(this.thickness ? { '--_t': this.thickness } : {}),
      ...(this.styles || {}),
    };
    return html` <hr part="base" role="separator" aria-orientation=${this.orientation} style=${styleMap(hrStyle)} /> `;
  }
}
