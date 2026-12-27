import type { DesignSystemProps } from '@we/design-types';
import { type DSLayer, filterProps, getKeysForLayers, mergeProps } from '@we/design-utils';
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  fontFamily: 'var(--we-font-mono)',
  fontSize: '200',
  r: '300',
};

/*
  Each mode's look, as defaults: under the theme's `components.code` (and its `block` or `inline`
  variant), never over it. They used to be passed as though the author had written them, which
  outranks every theme, so a design's code block could not be restyled at all. The room is in the
  :host rules below, at the end of the padding cascade, for the same reason.
*/
const MODE_DEFAULTS: Record<'inline' | 'block', Partial<DesignSystemProps>> = {
  inline: { bg: 'surface-sunken', color: 'text' },
  block: {
    // A block of code reads as a terminal: dark in every theme. Scale tokens can't say
    // that — the parametric lightness ramp inverts with the theme, so `neutral-900`
    // rendered this near-white in dark mode. Pinning the lightness and keeping only
    // hue/saturation parametric holds the terminal look while still tinting with the
    // theme (same move as the dark theme's tooltip inversion).
    bg: 'oklch(14% calc(min(var(--we-color-neutral-saturation) * 0.0035, 0.18) * 0.28) var(--we-color-neutral-hue))',
    color: 'oklch(92% calc(min(var(--we-color-neutral-saturation) * 0.0035, 0.18) * 0.16) var(--we-color-neutral-hue))',
  },
};

const styles = css`
  /* Inline code sits in its sentence; the shared default (flex) put it on a line of its own. */
  :host {
    --we-code-host-display: inline;
    --we-code-display: inline;
  }

  :host([block]) {
    --we-code-host-display: block;
    --we-code-display: block;
    --we-code-mode-padding: var(--we-space-300) var(--we-space-400);
  }

  [part='base'] code {
    font-family: inherit;
  }

  /*
    A pre's own margin, the browser's, is dropped: it sat inside the host and collapsed out through
    it, so the filled block hung below its box and any gap a template gave it grew by 1em.
  */
  :host([block]) [part='base'] {
    margin: 0;
    overflow-x: auto;
    white-space: pre;
  }
`;

@customElement('we-code')
export default class Code extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  @property({ type: Boolean, reflect: true }) block = false;
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  /**
   * Block or inline as the theme names them: `components.code.variants.block`. Read by the theme's
   * writer, not set: `block` says which.
   * @internal
   */
  get variant(): 'block' | 'inline' {
    return this.block ? 'block' : 'inline';
  }

  override getInstanceProps() {
    const ctor = this.constructor as typeof Code & { __dsLayers: readonly DSLayer[] };
    const activeKeys = getKeysForLayers([...ctor.__dsLayers]);
    const usedProps = filterProps(this as unknown as Record<string, unknown>, activeKeys);
    const modeDefaults = MODE_DEFAULTS[this.block ? 'block' : 'inline'];
    return mergeProps(usedProps, mergeProps(modeDefaults, DEFAULT_PROPS)) as Partial<DesignSystemProps>;
  }

  render() {
    if (this.block) {
      return html` <pre part="base" style=${styleMap(this.styles || {})}><code><slot></slot></code></pre> `;
    }
    return html` <code part="base" style=${styleMap(this.styles || {})}><slot></slot></code> `;
  }
}
