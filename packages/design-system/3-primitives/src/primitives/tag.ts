import type { DesignSystemProps } from '@we/design-types';
import { type DSLayer, filterProps, getKeysForLayers, mergeProps } from '@we/design-utils';
import { css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';
import type { ComponentSize, TagVariant } from '../types';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  display: 'inline-flex',
  ay: 'center',
  gap: '100',
  px: '200',
  py: '100',
  r: 'pill',
  fontSize: '100',
};

/*
  The family is the tone; `variant` is only how loud. Untoned (or `neutral`) is the quiet chip this
  has always painted; a toned tag draws with the accent's roles, which its `tone` has re-pointed, so
  one table serves every family, the palette included.
*/
export const TAG_VARIANT_DEFAULTS: Record<
  TagVariant,
  { neutral: Partial<DesignSystemProps>; toned: Partial<DesignSystemProps> }
> = {
  soft: {
    neutral: { bg: 'surface-sunken', color: 'text' },
    toned: { bg: 'accent-soft', color: 'accent-text' },
  },
  solid: {
    neutral: { bg: 'control-surface', color: 'text' },
    toned: { bg: 'accent', color: 'on-accent' },
  },
};

const styles = css`
  [part='base'] {
    /*
      Explicit prop (full shorthand) → the theme's padding for this variant, then for this size →
      its padding for this component (a shorthand, as components.<name>.padding is written) → group
      density (x only) → size default. The per-component step read a --we-theme-tag-padding-x that
      nothing wrote, while the theme wrote --we-theme-tag-padding, so components.tag.padding never
      arrived.
    */
    padding: var(
      --we-tag-padding,
      var(
        --we-tag-variant-padding,
        var(
          --we-tag-sized-padding,
          var(--we-theme-tag-padding, var(--we-space-100) var(--we-theme-control-padding-x, var(--we-space-200)))
        )
      )
    );
  }

  [part='dismiss'] {
    all: unset;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    border-radius: var(--we-radius-full);
    width: 16px;
    height: 16px;
    opacity: 0.6;
    transition: opacity var(--we-transition-200, 150ms) var(--we-ease-standard);
  }

  [part='dismiss']:hover {
    opacity: 1;
  }
`;

@customElement('we-tag')
export default class Tag extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  @property({ type: String, reflect: true }) variant: TagVariant = 'soft';
  /**
   * Which of the theme's sizes it is drawn at: `components.tag.sizes.<size>` (padding, height,
   * type) applies. WE draws every size the same until a theme says otherwise.
   */
  @property({ type: String, reflect: true }) size: ComponentSize = 'md';
  @property({ type: Boolean }) dismissible = false;
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  override getInstanceProps() {
    const ctor = this.constructor as typeof Tag & { __dsLayers: readonly DSLayer[] };
    const activeKeys = getKeysForLayers([...ctor.__dsLayers]);
    const usedProps = filterProps(this as unknown as Record<string, unknown>, activeKeys);
    const table = TAG_VARIANT_DEFAULTS[this.variant] ?? TAG_VARIANT_DEFAULTS.soft;
    const variantDefaults = this.tone && this.tone !== 'neutral' ? table.toned : table.neutral;
    return mergeProps(usedProps, mergeProps(variantDefaults, DEFAULT_PROPS)) as Partial<DesignSystemProps>;
  }

  private _dismiss() {
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  }

  render() {
    return html`
      <span part="base" style=${styleMap(this.styles || {})}>
        <slot></slot>
        ${
          this.dismissible
            ? html`<button part="dismiss" aria-label="Dismiss" @click=${this._dismiss}>
                <we-icon name="x" size="12px"></we-icon>
              </button>`
            : nothing
        }
      </span>
    `;
  }
}
