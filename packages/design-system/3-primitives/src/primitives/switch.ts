import type { DesignSystemProps } from '@we/design-types';
import { type DSLayer, filterProps, getKeysForLayers, mergeProps } from '@we/design-utils';
import { FOCUS_OUTLINE_OFFSET, FOCUS_OUTLINE_WIDTH, partChain } from '@we/tokens';
import { css, html, nothing, unsafeCSS } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';
import type { ComponentSize } from '../types';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  display: 'inline-flex',
  ay: 'center',
  gap: '200',
  cursor: 'pointer',
  fontSize: '300',
  color: 'text',
};

const SIZE_DEFAULTS: Record<ComponentSize, Partial<DesignSystemProps>> = {
  xs: { fontSize: '100', gap: '100' },
  sm: { fontSize: '200', gap: '100' },
  md: { fontSize: '300', gap: '200' },
  lg: { fontSize: '400', gap: '300' },
  xl: { fontSize: '400', gap: '400' },
};

const TRACK_SIZES: Record<ComponentSize, { width: string; height: string; thumb: string }> = {
  xs: { width: '24px', height: '14px', thumb: '10px' },
  sm: { width: '28px', height: '16px', thumb: '12px' },
  md: { width: '36px', height: '20px', thumb: '16px' },
  lg: { width: '44px', height: '24px', thumb: '20px' },
  xl: { width: '52px', height: '28px', thumb: '24px' },
};

/** A part's key ahead of its own value, for the theme's `switch.parts` (see COMPONENT_PARTS). */
const part = (name: 'track' | 'thumb', key: string, fallback: string, selected = false) =>
  unsafeCSS(partChain('switch', name, key, fallback, selected));

/*
  The geometry, from four lengths: the track's width and height, the thumb's size and the track's
  border. The thumb sits centred in the track's height and travels to the far end, so a theme that
  sets any of them — a long track, a small thumb, an outlined track — still draws a switch.
*/
const SIZE_VARS = unsafeCSS(
  (Object.keys(TRACK_SIZES) as ComponentSize[])
    .map((size) => {
      const { width, height, thumb } = TRACK_SIZES[size];
      return `:host([size='${size}']) { --_size-w: ${width}; --_size-h: ${height}; --_size-thumb: ${thumb}; }`;
    })
    .join('\n'),
);

const styles = css`
  /*
    A 44px tap target on a touchscreen, without changing what is drawn.

    The visual size is a design decision and a finger is 44 CSS pixels wide whatever that decision
    was — so the hit area grows and the box does not. WCAG 2.5.5 asks for 44; 2.5.8 settles for 24;
    this control is well under both, and nothing in the set enlarged for touch.

    A centred pseudo-element rather than padding, because padding would move everything around it.
    pointer:coarse rather than a width query: this is about the input device, and a tablet with a
    mouse should keep the compact target it can hit.
  */
  @media (pointer: coarse) {
    [part='track'] {
      position: relative;
    }

    [part='track']::after {
      content: '';
      position: absolute;
      top: 50%;
      left: 50%;
      width: max(100%, 44px);
      height: max(100%, 44px);
      transform: translate(-50%, -50%);
    }
  }

  ${SIZE_VARS}

  :host {
    --_track-w: ${part('track', 'width', 'var(--_size-w)')};
    --_track-h: ${part('track', 'height', 'var(--_size-h)')};
    --_track-border: ${part('track', 'borderWidth', '0px')};
    --_thumb: ${part('thumb', 'width', 'var(--_size-thumb)')};
    --_inset: calc((var(--_track-h) - 2 * var(--_track-border) - var(--_thumb)) / 2);
  }

  [part='track'] {
    position: relative;
    width: var(--_track-w);
    height: var(--_track-h);
    border: var(--_track-border) solid ${part('track', 'border', 'transparent')};
    /* A capsule by nature; a theme with square switches says so with components.switch.radius. */
    border-radius: ${part('track', 'radius', 'var(--we-theme-switch-radius, var(--we-radius-pill))')};
    background: ${part('track', 'fill', 'var(--we-role-control-surface)')};
    transition:
      background var(--we-transition-200, 150ms) var(--we-ease-standard),
      border-color var(--we-transition-200, 150ms) var(--we-ease-standard);
    flex-shrink: 0;
  }

  :host([checked]) [part='track'] {
    background: ${part('track', 'fill', 'var(--we-role-accent)', true)};
    border-color: ${part('track', 'border', partChain('switch', 'track', 'border', 'transparent'), true)};
  }

  [part='thumb'] {
    position: absolute;
    top: var(--_inset);
    left: var(--_inset);
    width: var(--_thumb);
    height: var(--_thumb);
    border-radius: ${part('thumb', 'radius', 'var(--we-theme-switch-radius, var(--we-radius-full))')};
    /*
      The label on the accent the track turns when on, so it is measured against that fill. A theme
      whose label on the accent is dark, but which wants a light knob, says so with
      components.switch.text: the thumb is the switch's one piece of "text".
    */
    background: ${part('thumb', 'fill', 'var(--we-theme-switch-text, var(--we-role-on-accent))')};
    transition:
      transform var(--we-transition-200, 150ms) var(--we-ease-standard),
      background var(--we-transition-200, 150ms) var(--we-ease-standard);
    box-shadow: ${part('thumb', 'shadow', '0 1px 3px color-mix(in srgb, var(--we-role-shadow-color) 20%, transparent)')};
  }

  :host([checked]) [part='thumb'] {
    background: ${part('thumb', 'fill', partChain('switch', 'thumb', 'fill', 'var(--we-theme-switch-text, var(--we-role-on-accent))'), true)};
    transform: translateX(calc(var(--_track-w) - 2 * var(--_track-border) - var(--_thumb) - 2 * var(--_inset)));
  }

  :host([disabled]) {
    pointer-events: none;
  }

  /*
    The hidden input below is placed in this box. Without it the input belongs to the nearest
    positioned box outside the switch, and focusing the switch scrolls that box (in Space settings,
    the dock frame, which cannot scroll back) instead of the scroll area the switch is drawn in.
  */
  [part='base'] {
    position: relative;
  }

  input[part='native'] {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
    padding: 0;
    margin: -1px;
  }

  /*
    A focus ring on the track, since the input that takes focus is the hidden one.

    The switch had none at all. Every other control in the set draws one — a button, an input, a
    checkbox — so a keyboard user tabbing through a settings page watched the ring appear, vanish
    across each switch, and reappear, with no way to tell which switch they were on. WCAG 2.4.7,
    and the kind of gap that only shows up if somebody tabs through a form on purpose.

    Drawn from the visually-hidden input's own focus, which is what actually receives it, and only
    on :focus-visible so a click does not paint one.
  */
  input[part='native']:focus-visible ~ [part='track'] {
    outline: ${unsafeCSS(FOCUS_OUTLINE_WIDTH)} solid var(--we-ring-color);
    outline-offset: ${unsafeCSS(FOCUS_OUTLINE_OFFSET)};
  }

  [part='off-label'],
  [part='on-label'] {
    transition: opacity var(--we-transition-200, 150ms) var(--we-ease-standard);
    cursor: pointer;
    user-select: none;
    font-size: var(--we-font-size-200);
  }

  [part='off-label'] {
    opacity: 1;
  }

  :host([checked]) [part='off-label'] {
    opacity: 0.4;
  }

  [part='on-label'] {
    opacity: 0.4;
  }

  :host([checked]) [part='on-label'] {
    opacity: 1;
  }
`;

@customElement('we-switch')
export default class Switch extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  @property({ type: Boolean, reflect: true }) checked = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property({ type: String }) name = '';
  /**
   * What this control is called, for anybody who cannot see the label beside it.
   *
   * Rendered as `aria-label` on the **inner control**, which is the whole point. `we-form-field`
   * puts `aria-labelledby` on its own `role="group"` wrapper, and naming a group does not name the
   * widget inside it — so a screen reader announced these as "edit text", "checkbox, not checked",
   * "slider", with nothing to say which one. `aria-label` on the host does not help either: the
   * host is not the focusable thing.
   *
   * `we-form-field` sets this from its own label when the control does not already carry one, so an
   * existing field gets a name with no change at its call site. Set it directly for a control that
   * has no visible label at all.
   */
  @property({ type: String }) label = '';

  @property({ type: String }) value = '';
  @property({ type: String, reflect: true }) size: ComponentSize = 'md';
  /**
   * A kind of switch the theme names: `components.switch.variants.<name>` (`'compact'`, a settings
   * row's small switch), its keys and its `parts` ahead of every switch's. A switch has no built-in
   * variants; a name the theme does not give draws the plain switch.
   */
  @property({ type: String, reflect: true }) variant = '';
  @property({ type: String }) labelOff = '';
  @property({ type: String }) labelOn = '';
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  override getInstanceProps() {
    const ctor = this.constructor as typeof Switch & { __dsLayers: readonly DSLayer[] };
    const activeKeys = getKeysForLayers([...ctor.__dsLayers]);
    const usedProps = filterProps(this as unknown as Record<string, unknown>, activeKeys);
    const sizeDefaults = SIZE_DEFAULTS[this.size] ?? {};
    return mergeProps(usedProps, mergeProps(sizeDefaults, DEFAULT_PROPS)) as Partial<DesignSystemProps>;
  }

  private _toggle() {
    if (this.disabled) return;
    this.checked = !this.checked;
    this.dispatchEvent(new CustomEvent('change', { detail: this.checked, bubbles: true, composed: true }));
  }

  render() {
    return html`
      <div part="base" style=${styleMap(this.styles || {})} @click=${this._toggle}>
        <input
          part="native"
          type="checkbox"
          role="switch"
          aria-label=${this.label || nothing}
          .checked=${this.checked}
          ?disabled=${this.disabled}
          aria-checked=${this.checked ? 'true' : 'false'}
        />
        ${this.labelOff ? html`<span part="off-label">${this.labelOff}</span>` : ''}
        <div part="track">
          <div part="thumb"></div>
        </div>
        ${this.labelOn ? html`<span part="on-label">${this.labelOn}</span>` : ''}
      </div>
    `;
  }
}
