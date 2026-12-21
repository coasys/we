import type { DesignSystemProps } from '@we/design-types';
import { componentThemeVar, FOCUS_RING } from '@we/tokens';
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';
import type { ComponentSize } from '../types';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  rt: '400',
  py: '200',
  px: '300',
  cursor: 'pointer',
  borderBottom: '2px solid transparent',
  hoverProps: { bg: 'item-hover' },
  // `all: unset` on the base drops the browser's outline, so the ring is drawn here.
  focusProps: { ring: FOCUS_RING },
};

/*
  The chosen tab. Its fill and words read the theme's `tab.selected` keys (see `getSelectedProps`);
  the underline is a side rather than the border, so it names those keys itself.
*/
const DEFAULT_SELECTED_PROPS: Partial<DesignSystemProps> = {
  bg: 'selected',
  color: 'on-selected',
  borderBottom: `var(${componentThemeVar('tab', 'selected-borderWidth')}, 2px) solid var(${componentThemeVar('tab', 'selected-border')}, var(--we-color-accent))`,
};

const CSS_STYLES = css`
  :host {
    white-space: nowrap;
  }

  [part='base'] {
    all: unset;
    box-sizing: border-box;
    cursor: pointer;
    /* A theme's tab height is the least it is; a label that wraps still fits. */
    min-height: var(--we-tab-sized-height, var(--we-theme-tab-height, auto));
  }

  /*
    Vertical from the tab's own default, horizontal from the control group — the shape we-button
    uses, and for the same reason.

    Tabs used to point at --we-theme-tab-spacing, a variable nothing could set: no theme key mapped
    to it, so the slot was wired at this end and dead at the other. Pointing the whole padding at
    --we-theme-control-padding-x instead would have made it settable and wrong, because that key
    means "breathing room either side of a control's label" — buttons apply it with a hard 0
    vertical precisely because they have a fixed height to sit in. A tab has none, so a spacious
    theme would have tripled its height.

    The two literals mirror py/px in DEFAULT_PROPS above: nativePadding means the generated
    stylesheet emits no padding for this element, so the fallback chain has to restate them. Keep
    them in step.
  */
  [part='base'] {
    padding: var(
      --we-tab-padding,
      var(
        --we-tab-sized-padding,
        var(--we-theme-tab-padding, var(--we-space-200) var(--we-theme-control-padding-x, var(--we-space-300)))
      )
    );
  }
`;

@customElement('we-tab')
export class Tab extends DesignSystemElement {
  static styles = [sharedStyles, CSS_STYLES];

  @property({ type: String, reflect: true }) key = '';
  @property({ type: Boolean, reflect: true }) selected = false;
  /**
   * Which of the theme's sizes it is drawn at: `components.tab.sizes.<size>` (padding, height,
   * type) applies. WE draws every size the same until a theme says otherwise.
   */
  @property({ type: String, reflect: true }) size: ComponentSize = 'md';
  /** Shown but not choosable — faded by the shared disabled rule. */
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property({ type: String }) label?: string;
  @property({ type: Object }) selectedProps?: Partial<DesignSystemProps>;
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  override getInstanceProps() {
    const props = super.getInstanceProps();
    if (this.selected) {
      Object.assign(props, this.selectedProps ?? DEFAULT_SELECTED_PROPS);
    }
    return props;
  }

  /** The look selection gave this tab, when it is its own rather than the template's `selectedProps`. */
  getSelectedProps() {
    return this.selected && !this.selectedProps ? DEFAULT_SELECTED_PROPS : undefined;
  }

  private handleClick() {
    this.dispatchEvent(new CustomEvent('tab-select', { detail: { value: this.key }, bubbles: true, composed: true }));
  }

  /*
    Roving tabindex: the strip is one tab stop and the arrow keys move within it.

    Every tab used to be focusable, so Tab walked through all of them before reaching the panel —
    which is exactly what the tablist pattern exists to prevent, and what `role="tablist"` promised
    a reader was already true. `we-tabs` owns the arrow keys; this owns being reachable.
  */
  render() {
    const inline = this.styles || {};
    return html`
      <button
        part="base"
        role="tab"
        aria-selected=${this.selected}
        ?disabled=${this.disabled}
        tabindex=${this.selected && !this.disabled ? '0' : '-1'}
        @click=${this.handleClick}
        style=${styleMap(inline)}
      >
        ${this.label ? this.label : html`<slot></slot>`}
      </button>
    `;
  }
}

export default Tab;
