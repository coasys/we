import type { DesignSystemProps } from '@we/design-types';
import { type DSLayer, familyVar, filterProps, getKeysForLayers, mergeProps } from '@we/design-utils';
import { FOCUS_OUTLINE, partChain } from '@we/tokens';
import { css, html, nothing, unsafeCSS } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';
import type { ComponentSize } from '../types';

/** A part's key ahead of its own value, for the theme's `checkbox.parts` (see COMPONENT_PARTS). */
const part = (name: 'control' | 'check', key: string, fallback: string, selected = false) =>
  unsafeCSS(partChain('checkbox', name, key, fallback, selected));

/** The box's corner without a part radius: see the note where it is drawn. */
const BOX_RADIUS = `var(--we-theme-checkbox-radius, min(${familyVar('control', 'radius')}, var(--we-radius-200)))`;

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
    [part='control'] {
      position: relative;
    }

    [part='control']::after {
      content: '';
      position: absolute;
      top: 50%;
      left: 50%;
      width: max(100%, 44px);
      height: max(100%, 44px);
      transform: translate(-50%, -50%);
    }
  }

  [part='control'] {
    width: ${part('control', 'width', '18px')};
    height: ${part('control', 'width', '18px')};
    border: ${part('control', 'borderWidth', '2px')} solid ${part('control', 'border', 'var(--we-role-border-strong)')};
    /* The control family's corner, never rounder than the small one it always had: a theme that
       squares its controls squares this, and one that rounds them to a pill does not turn a box
       into a circle that reads as a radio. components.checkbox.radius says otherwise outright. */
    border-radius: ${part('control', 'radius', BOX_RADIUS)};
    background: ${part('control', 'fill', 'transparent')};
    display: flex;
    align-items: center;
    justify-content: center;
    transition:
      background-color var(--we-transition-200, 150ms) var(--we-ease-standard),
      border-color var(--we-transition-200, 150ms) var(--we-ease-standard);
    flex-shrink: 0;
  }

  :host([checked]) [part='control'] {
    background: ${part('control', 'fill', 'var(--we-role-accent)', true)};
    border-color: ${part('control', 'border', 'var(--we-role-accent)', true)};
  }

  :host([disabled]) {
    pointer-events: none;
  }

  [part='check'] {
    display: none;
    width: ${part('check', 'width', '10px')};
    height: ${part('check', 'width', '10px')};
    color: ${part('check', 'text', 'var(--we-role-on-accent)')};
  }

  /* The ring on the box, since the input that takes focus is the hidden one — see FOCUS_OUTLINE. */
  [part='input']:focus-visible ~ [part='control'] {
    ${unsafeCSS(FOCUS_OUTLINE)}
  }

  :host([checked]) [part='check'] {
    display: block;
  }

  [part='input'] {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    clip-path: inset(50%);
    white-space: nowrap;
  }
`;

@customElement('we-checkbox')
export default class Checkbox extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  @property({ type: Boolean, reflect: true }) checked = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property({ type: String, reflect: true }) name = '';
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

  @property({ type: String, reflect: true }) value = '';
  @property({ type: String, reflect: true }) size: ComponentSize = 'md';
  /**
   * A kind of checkbox the theme names: `components.checkbox.variants.<name>` (`'task'`, a to-do
   * list's round box), its keys and its `parts` ahead of every checkbox's. A checkbox has no
   * built-in variants; a name the theme does not give draws the plain checkbox.
   */
  @property({ type: String, reflect: true }) variant = '';
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  override getInstanceProps() {
    const ctor = this.constructor as typeof Checkbox & { __dsLayers: readonly DSLayer[] };
    const activeKeys = getKeysForLayers([...ctor.__dsLayers]);
    const usedProps = filterProps(this as unknown as Record<string, unknown>, activeKeys);
    const sizeDefaults = SIZE_DEFAULTS[this.size] ?? {};
    return mergeProps(usedProps, mergeProps(sizeDefaults, DEFAULT_PROPS)) as Partial<DesignSystemProps>;
  }

  private _toggle(e?: Event) {
    e?.preventDefault();
    if (this.disabled) return;
    this.checked = !this.checked;
    this.dispatchEvent(new CustomEvent('change', { detail: this.checked, bubbles: true, composed: true }));
  }

  private _handleKeyDown(e: KeyboardEvent) {
    if (e.key === ' ') {
      e.preventDefault();
      this._toggle();
    }
  }

  render() {
    const inline = this.styles || {};
    return html`
      <label part="base" style=${styleMap(inline)} @click=${this._toggle} @keydown=${this._handleKeyDown}>
        <input
          part="input"
          type="checkbox"
          .checked=${this.checked}
          ?disabled=${this.disabled}
          tabindex="-1"
          aria-hidden="true"
        />
        <span
          part="control"
          role="checkbox"
          aria-checked=${this.checked ? 'true' : 'false'}
          aria-label=${this.label || nothing}
          tabindex="0"
        >
          <svg part="check" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="2.5 6 5 8.5 9.5 3.5"></polyline>
          </svg>
        </span>
        <span part="label"><slot></slot></span>
      </label>
    `;
  }
}
