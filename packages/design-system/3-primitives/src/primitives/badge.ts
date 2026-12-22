import type { DesignSystemProps } from '@we/design-types';
import { type DSLayer, filterProps, getKeysForLayers, mergeProps } from '@we/design-utils';
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';
import type { BadgeVariant, ComponentSize } from '../types';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  bg: 'surface-sunken',
  color: 'text-muted',
  fontSize: '300',
  fontWeight: '400',
  r: '400',
  cursor: 'default',
  ax: 'center',
  ay: 'center',
};

/*
  Two styles of one family — see `BadgeVariant` for why both exist — and the family is the tone.

  `soft` is the tinted panel and the family used *as text*: right for an annotation on something
  else — "Retired", "Not a WE space", "Anna editing". `solid` is the fill and its label measured
  against it: right for a badge that is itself the news, "this call is live".

  A toned badge draws with the accent's roles, which its `tone` has re-pointed at the family, so one
  table serves every family, the palette included. The label is the family's own `on-<family>`,
  corrected at apply time against wherever the fill landed — a yellow fill gets a dark label and a
  red one a light one, in any theme. Pinning white here would fail on the light fills.

  Untoned (or `neutral`) is its own table, because a neutral badge is a quiet chip rather than an
  inverse-surface fill: `control-surface`, not `surface-sunken`, since a sunken row is painted
  `surface-sunken` and a badge in its own background colour disappears — the transcript's `typed`
  mark is where that surfaced. `control-surface` is a step from both.
*/
export const BADGE_VARIANT_DEFAULTS: Record<
  BadgeVariant,
  { neutral: Partial<DesignSystemProps>; toned: Partial<DesignSystemProps> }
> = {
  soft: {
    neutral: { bg: 'control-surface', color: 'text-muted' },
    toned: { bg: 'accent-soft', color: 'accent-text' },
  },
  solid: {
    neutral: { bg: 'control-surface', color: 'text' },
    toned: { bg: 'accent', color: 'on-accent' },
  },
};

/*
  A badge is at least as wide as it is tall: square at its narrowest, wider only when its content
  needs it. Sized by its content alone, a count of 3 came out a squat lozenge beside a 12 that was
  wider — every count a different shape, and none of them the counter a count wants to be. The floor
  is the height's own expression, so a theme's control-height-offset moves both together. Words are
  wider than they are tall already, so a label badge is unchanged.
*/
const sized = (size: ComponentSize, fontSize: string): Partial<DesignSystemProps> => {
  const height = `calc(var(--we-component-height-${size}) + var(--we-theme-control-height-offset, 0px))`;
  // The floor reads the badge's own height variable, which carries the theme's height chain: a theme
  // that makes its badges shorter makes their floor narrower with them.
  return { fontSize, height, minWidth: 'var(--we-badge-height)' };
};

const SIZE_DEFAULTS: Record<ComponentSize, Partial<DesignSystemProps>> = {
  xs: sized('xs', '100'),
  sm: sized('sm', '200'),
  md: sized('md', '300'),
  lg: sized('lg', '500'),
  xl: sized('xl', '500'),
};

/*
  A badge is one atomic word, so it never gives up room and never breaks.

  The same rule `we-timestamp` carries, for the same reason: a flex item's automatic minimum size is
  its content, so a short label is the thing a tight row squeezes — and a wrapped badge is simply
  broken. Consumers were patching this by hand a row at a time.
*/
const styles = css`
  :host {
    --we-badge-host-display: inline-flex;
    flex-shrink: 0;
    white-space: nowrap;
  }

  /*
    Provide icon sizing context and size-specific padding/gap for slotted we-icon children.

    Every size sets a gap. Only xs and sm did, and the rest fell back to none, so an md badge put its
    icon or dot flush against its label.
  */
  /*
    The glyph beside the words: the theme's size for this size, then for every size, then the step
    for the size. A design's 11px glyph in an 18px badge is a theme setting, not a template's.
  */
  :host([size='xs']) {
    --we-context-icon-size: var(
      --we-badge-variant-icon-size,
      var(--we-badge-sized-icon-size, var(--we-theme-badge-icon-size, var(--we-size-xxs)))
    );
    --we-badge-size-padding-x: var(--we-space-200);
    --we-badge-size-gap: var(--we-space-100);
  }
  :host([size='sm']) {
    --we-context-icon-size: var(
      --we-badge-variant-icon-size,
      var(--we-badge-sized-icon-size, var(--we-theme-badge-icon-size, var(--we-size-xs)))
    );
    --we-badge-size-padding-x: var(--we-space-300);
    --we-badge-size-gap: var(--we-space-200);
  }
  :host([size='md']) {
    --we-context-icon-size: var(
      --we-badge-variant-icon-size,
      var(--we-badge-sized-icon-size, var(--we-theme-badge-icon-size, var(--we-size-sm)))
    );
    --we-badge-size-padding-x: var(--we-space-400);
    --we-badge-size-gap: var(--we-space-200);
  }
  :host([size='lg']) {
    --we-context-icon-size: var(
      --we-badge-variant-icon-size,
      var(--we-badge-sized-icon-size, var(--we-theme-badge-icon-size, var(--we-size-md)))
    );
    --we-badge-size-padding-x: var(--we-space-500);
    --we-badge-size-gap: var(--we-space-300);
  }
  :host([size='xl']) {
    --we-context-icon-size: var(
      --we-badge-variant-icon-size,
      var(--we-badge-sized-icon-size, var(--we-theme-badge-icon-size, var(--we-size-lg)))
    );
    --we-badge-size-padding-x: var(--we-space-500);
    --we-badge-size-gap: var(--we-space-300);
  }

  [part='base'] {
    /*
      Explicit prop (full shorthand) → the theme's padding for this variant, then for this size →
      its padding for this component (a shorthand, as components.<name>.padding is written) → group
      density (x only) → size default. The per-component step read a --we-theme-badge-padding-x that
      nothing wrote, while the theme wrote --we-theme-badge-padding, so components.badge.padding
      never arrived.
    */
    padding: var(
      --we-badge-padding,
      var(
        --we-badge-variant-padding,
        var(
          --we-badge-sized-padding,
          var(
            --we-theme-badge-padding,
            0 var(--we-theme-control-padding-x, var(--we-badge-size-padding-x, var(--we-space-400)))
          )
        )
      )
    );
  }

  /*
    A count of one or two characters ("3", "12") is as wide as it is tall: the side padding gives way
    to the floor above, so r: full draws a circle rather than a lozenge, and every count beside it the
    same shape. An author's own padding still wins; the size's and the theme's give way.
  */
  :host([data-short]) [part='base'] {
    padding: var(--we-badge-padding, var(--we-badge-variant-padding, var(--we-badge-sized-padding, 0)));
  }
`;

@customElement('we-badge')
export default class Badge extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  @property({ type: String, reflect: true }) variant: BadgeVariant = 'soft';
  @property({ type: String, reflect: true }) size: ComponentSize = 'md';
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  /** Watches the words, which a template changes in place: a count going from 9 to 10 fires no slotchange. */
  private words?: MutationObserver;

  override connectedCallback() {
    super.connectedCallback();
    this.words = new MutationObserver(() => this.markShort());
    this.words.observe(this, { childList: true, characterData: true, subtree: true });
    this.markShort();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this.words?.disconnect();
  }

  /** Marks a badge that is only one or two characters of text, such as a count. */
  private markShort() {
    const onlyText = Array.from(this.childNodes).every(
      (n) => n.nodeType === Node.TEXT_NODE || n.nodeType === Node.COMMENT_NODE,
    );
    const length = (this.textContent ?? '').trim().length;
    this.toggleAttribute('data-short', onlyText && length > 0 && length <= 2);
  }

  override getInstanceProps() {
    const ctor = this.constructor as typeof Badge & { __dsLayers: readonly DSLayer[] };
    const activeKeys = getKeysForLayers([...ctor.__dsLayers]);
    const usedProps = filterProps(this as unknown as Record<string, unknown>, activeKeys);
    const style = BADGE_VARIANT_DEFAULTS[this.variant] ?? BADGE_VARIANT_DEFAULTS.soft;
    const variantDefaults = this.tone && this.tone !== 'neutral' ? style.toned : style.neutral;
    const sizeDefaults = SIZE_DEFAULTS[this.size] ?? {};
    return mergeProps(
      usedProps,
      mergeProps(variantDefaults, mergeProps(sizeDefaults, DEFAULT_PROPS)),
    ) as Partial<DesignSystemProps>;
  }

  render() {
    const inline = this.styles || {};
    return html`<span part="base" style=${styleMap(inline)}>
      <slot></slot>
    </span>`;
  }
}
