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
 * The box is square at whatever height the size (or the theme) gives it. The glyph has a step per
 * size, a little over half the tile, unless a theme sets `iconSize`.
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

/*
  The steps the designs draw: 24px inside a list, 28px in a row of cards, 34px leading a card. md is
  the middle one, so a tile with no size sits in a card row.
*/
const SIZE_DEFAULTS: Record<ComponentSize, Partial<DesignSystemProps>> = {
  xs: { height: '1.25rem' },
  sm: { height: '1.5rem' },
  md: { height: '1.75rem' },
  lg: { height: '2.125rem' },
  xl: { height: '2.5rem' },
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
    The glyph: the theme's size for this size, then for every size, then the design's step for the
    size. A little over half the tile, and a little more on a small one, as designs draw it: 18px on
    the 34px tile, 16px on 28px, 14px on 24px.
  */
  :host {
    --we-icon-tile-glyph: 1rem;
  }
  :host([size='xs']) {
    --we-icon-tile-glyph: 0.75rem;
  }
  :host([size='sm']) {
    --we-icon-tile-glyph: 0.875rem;
  }
  :host([size='lg']) {
    --we-icon-tile-glyph: 1.125rem;
  }
  :host([size='xl']) {
    --we-icon-tile-glyph: 1.25rem;
  }
  [part='base'] {
    --we-context-icon-size: var(
      --we-icon-tile-variant-icon-size,
      var(--we-icon-tile-sized-icon-size, var(--we-theme-icon-tile-icon-size, var(--we-icon-tile-glyph)))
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
