import type { DesignSystemProps } from '@we/design-types';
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
const line = (variant: string, style: string, width = '1px') =>
  unsafeCSS(
    [
      `--_w: ${componentChain('divider', 'borderWidth', variant, width)};`,
      `--_s: ${componentChain('divider', 'borderStyle', variant, style)};`,
      `--_k: ${componentChain('divider', 'border', variant, 'var(--we-role-divider)')};`,
    ].join(' '),
  );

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

function resolveColor(value: string): string {
  if (!value || value.includes('(') || value.startsWith('#') || value.startsWith('rgb')) return value;
  return `var(--we-color-${value})`;
}

@customElement('we-divider')
export default class Divider extends LayoutElement {
  static styles = [sharedStyles, styles];

  @property({ type: String, reflect: true }) orientation: 'horizontal' | 'vertical' = 'horizontal';
  @property({ type: String, reflect: true }) variant: 'solid' | 'dashed' | 'dotted' | 'double' = 'solid';
  @property({ type: String }) color?: string;
  @property({ type: String }) thickness?: string;
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  render() {
    const hrStyle: Record<string, string | undefined> = {
      ...(this.color ? { '--_c': resolveColor(this.color) } : {}),
      ...(this.thickness ? { '--_t': this.thickness } : {}),
      ...(this.styles || {}),
    };
    return html` <hr part="base" role="separator" aria-orientation=${this.orientation} style=${styleMap(hrStyle)} /> `;
  }
}
