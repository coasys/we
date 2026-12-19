/**
 * `we-icon-tile`: a glyph on a tinted, rounded square, the mark that leads a role, a record type, a
 * module or an area.
 *
 * Designs draw it everywhere a list wants something to scan by, and before it was a component each
 * template built one out of a box and an icon, with the box's size, its corners and the glyph's size
 * written on the nodes as lengths. No theme could reach those, so a template matched one design and
 * no other. As a component it takes its size from `size`, its tint from `tone`, and everything about
 * how it looks from the theme: `components['icon-tile']`, per size if a design wants.
 *
 * The box is square at whatever height the size (or the theme) gives it. The glyph is a little over
 * half of it, as designs draw it, unless a theme sets `iconSize`.
 */
import type { DesignSystemProps } from '@we/design-types';
import { type DSLayer, filterProps, getKeysForLayers, mergeProps } from '@we/design-utils';
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';
import type { ComponentSize } from '../types';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  // Untoned: a quiet well in the colour of the text around it.
  bg: 'item-hover',
  color: 'text-muted',
  r: '30%',
  ax: 'center',
  ay: 'center',
};

/** A tone re-points the accent's roles at its family, so one pair serves every family. */
const TONED: Partial<DesignSystemProps> = { bg: 'accent-soft', color: 'accent-text' };

const SIZE_DEFAULTS: Record<ComponentSize, Partial<DesignSystemProps>> = {
  xs: { height: '1.25rem' },
  sm: { height: '1.5rem' },
  md: { height: '2.125rem' },
  lg: { height: '2.5rem' },
  xl: { height: '3rem' },
};

const styles = css`
  :host {
    --we-icon-tile-host-display: inline-flex;
    flex-shrink: 0;
    aspect-ratio: 1;
  }

  [part='base'] {
    box-sizing: border-box;
    aspect-ratio: 1;
  }

  /*
    The glyph: the theme's size for this size, then for every size, then a little over half the box,
    which is how designs draw it (18px on a 34px tile, 14px on a 24px one).
  */
  [part='base'] {
    --we-context-icon-size: var(
      --we-icon-tile-sized-icon-size,
      var(--we-theme-icon-tile-icon-size, calc(var(--we-icon-tile-height, 2.125rem) * 0.53))
    );
  }
`;

@customElement('we-icon-tile')
export default class IconTile extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  /** The glyph, by its name in the icon set. */
  @property({ type: String, reflect: true }) name = '';
  @property({ type: String, reflect: true }) size: ComponentSize = 'md';
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  override getInstanceProps() {
    const ctor = this.constructor as typeof IconTile & { __dsLayers: readonly DSLayer[] };
    const activeKeys = getKeysForLayers([...ctor.__dsLayers]);
    const usedProps = filterProps(this as unknown as Record<string, unknown>, activeKeys);
    const toned = this.tone && this.tone !== 'neutral' ? TONED : {};
    return mergeProps(
      usedProps,
      mergeProps(toned, mergeProps(SIZE_DEFAULTS[this.size] ?? SIZE_DEFAULTS.md, DEFAULT_PROPS)),
    ) as Partial<DesignSystemProps>;
  }

  render() {
    return html`<span part="base" style=${styleMap(this.styles || {})}>
      <we-icon part="icon" name=${this.name}></we-icon>
    </span>`;
  }
}
