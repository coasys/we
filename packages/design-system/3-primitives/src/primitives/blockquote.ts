import type { DesignSystemProps } from '@we/design-types';
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  display: 'block',
  r: '400',
  px: '400',
  py: '200',
  color: 'text-muted',
  fontSize: '300',
  /*
    Its rule and its slant, as props rather than in the sheet below. There they never showed: the DS
    sheet declares both after it, from variables nobody set. As a prop the rule is the theme's too —
    `blockquote: { border: 'accent', borderWidth: '3px' }`.
  */
  borderLeft: '3px solid border',
  fontStyle: 'italic',
};

const styles = css`
  [part='base'] {
    margin: 0;
  }
`;

@customElement('we-blockquote')
export default class Blockquote extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  render() {
    return html`
      <blockquote part="base" style=${styleMap(this.styles || {})}>
        <slot></slot>
      </blockquote>
    `;
  }
}
