import type { DesignSystemProps } from '@we/design-types';
import { type DSLayer, filterProps, getKeysForLayers, mergeProps } from '@we/design-utils';
import {
  componentChain,
  type ComponentChosenState,
  DISABLED_OPACITY,
  FOCUS_RING_INSET,
  typeRoleDeclarations,
} from '@we/tokens';
import { css, html, nothing, type PropertyValues, unsafeCSS } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import { fieldHeight, fieldSurface } from '../shared/field-surface';
import { openFloatingPanel } from '../shared/floating-panel';
import { INVALID_LOOK, isInvalid } from '../shared/invalid';
import { floatingPanel, MENU_OPTION, menuPanelPadding } from '../shared/panel-style';
import sharedStyles from '../shared/styles';
import type { ComponentSize } from '../types';

export interface SelectOption {
  label: string;
  value: string;
  disabled?: boolean;
  /** Phosphor icon shown before the label, in the list and on the chosen value. */
  icon?: string;
  /**
   * Heading this option sits under. Consecutive options sharing one render below a single
   * non-interactive heading row — how a list says "these come from this space, those are blocks"
   * without every label carrying a suffix. Keyboard navigation and filtering see only the options;
   * a group whose options are all filtered out brings no heading with it.
   */
  group?: string;
}

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  display: 'inline-flex',
  direction: 'column',
};

const SIZE_DEFAULTS: Record<ComponentSize, Partial<DesignSystemProps>> = {
  xs: { fontSize: '100' },
  sm: { fontSize: '200' },
  md: { fontSize: '300' },
  lg: { fontSize: '400' },
  xl: { fontSize: '400' },
};

/*
  The field's inset: its own `p`, then the theme's for selects (per size, then every size), then the
  field family's (`inputPadding`), then the inset it has always had — the value's 12px on the left
  and the caret's 8px on the right.

  On the visible box, the input wrapper, as we-input's is on its host: the theme's padding is the
  field's, so it insets the words from the left edge and the caret from the right. It was on the
  base, outside the visible box — so a theme's padding drew a gap around the field rather than room
  inside it — and the trigger's own inset was a fixed 12px no theme reached.

  Never the input's own key: `components.input.padding` is written apart from the family's (see
  `componentThemeVar` in @we/tokens), so a theme padding its inputs leaves selects alone.
*/
const FIELD_PADDING = unsafeCSS(
  `var(--we-select-padding, ${componentChain('select', 'padding', null, 'var(--we-theme-input-padding, 0 var(--we-space-200) 0 var(--we-space-300))')})`,
);

const styles = css`
  :host {
    min-width: 120px;
  }

  /*
    Fitted: the control is as wide as its widest option, and no wider.

    The sizer stacks every label in one grid cell and is hidden without being removed, so it still
    contributes its width — which is the widest of them — while painting nothing and staying out of
    the accessibility tree. Sizing this way rather than from the current value is what keeps the
    control from resizing every time somebody picks something.

    The width is a :host rule reading the design system's own variables, so an explicit width or
    minWidth still wins, a breakpoint's width wins above it, and fit is only the default-sizing
    opinion. It was set inline for a while, because the generated hover rule used to re-declare
    width and a fitted control jumped to full width under the pointer; states now roll back what
    they do not set (see "Cascade layers" in 'shared/helpers.ts'), and an inline width also beat
    every breakpoint.
  */
  :host([fit]) {
    width: var(--we-select-width, fit-content);
    min-width: var(--we-select-min-width, 0);
  }

  [part='sizer'] {
    display: grid;
    height: 0;
    overflow: hidden;
    visibility: hidden;
  }

  [part='sizer'] > span {
    grid-area: 1 / 1;
    display: inline-flex;
    align-items: center;
    gap: var(--we-space-200);
    white-space: nowrap;
    font: inherit;
  }

  [part='input-wrapper'] {
    position: relative;
    display: flex;
    align-items: center;
    box-sizing: border-box;
    padding: ${FIELD_PADDING};
  }

  /*
    The recessed well, the ring, and — new here — a hover that answers with the fill as well as the
    edge. These three rules were written on this control first and copied outward from it, which is
    how the family drifted; they now come from the one definition instead, and this is the last
    control to stop restating them.

    The hover is the half that had gone missing at the source rather than in a copy. we-input's own
    note argues for lifting the fill by pointing at this control ("that variant is what a Select
    trigger is, so an input sitting in a row of them was the one control whose edge did not answer
    the pointer") — and the trigger had no hover rule at all, so after that change it was the only
    field in the family that did not respond to the pointer.

    Focus-within rather than focus-visible: the focusable thing is the native input inside this
    wrapper, and the ring has to follow the caret whether it was reached by click or by Tab.
  */
  ${fieldSurface("[part='input-wrapper']", ':focus-within', 'select')}

  /* The room between the words and the caret. The field's own inset is the wrapper's padding. */
  input[part='native'] {
    all: unset;
    flex: 1;
    padding: 0 var(--we-space-300) 0 0;
    font: inherit;
    color: inherit;
  }

  /* A searchable select's placeholder, as the closed one's (see data-placeholder below). */
  input[part='native']::placeholder {
    color: var(--we-role-placeholder);
  }

  [part='toggle'] {
    all: unset;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    padding: 0 0 0 var(--we-space-200);
    opacity: 0.5;
  }

  [part='native-button'] {
    all: unset;
    flex: 1;
    /*
      Stretched and centred rather than shrink-wrapped around its label.

      The all:unset above leaves the button with no height of its own, so a select with no value
      *and* no placeholder had nothing but the caret to click: the trigger was full width and zero
      height. The :empty::before rule below was meant to cover that and never fired, because
      placeholder is a property on the host and attr() reads attributes — it is mirrored onto the
      button element now.
    */
    align-self: stretch;
    /*
      A one-cell grid, so the value and the width-holding sizer occupy the same space rather than
      sitting side by side — beside each other the button collapsed to nothing and the label was
      clipped by the very thing meant to size it.
    */
    display: grid;
    align-items: center;
    padding: 0 var(--we-space-300) 0 0;
    font: inherit;
    color: inherit;
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  [part='native-button'] > * {
    grid-area: 1 / 1;
  }

  [part='value'] {
    display: flex;
    align-items: center;
    gap: var(--we-space-200);
    overflow: hidden;
  }

  /* Truncation lives on the label span: an icon beside the text must never be what gets clipped. */
  [part='value-label'] {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* A placeholder reads as absent text, not as a value. */
  [part='value'][data-placeholder] {
    color: var(--we-role-placeholder);
  }

  /*
    Positioned by openFloatingPanel, which promotes it into the top layer — so no ancestor's
    overflow can clip it and no z-index has to compete. The width still tracks the trigger, which
    is why that is set from script rather than with a percentage: the panel is no longer laid out
    inside the control.
  */
  [part='listbox'] {
    position: fixed;
    width: max-content;
    z-index: var(--we-z-dropdown);
    max-height: 200px;
    overflow-y: auto;
    /* A floating panel, though the control that opens it is an input — see panel-style.ts. */
    ${floatingPanel()}
    margin-top: var(--we-space-100);
    padding: ${menuPanelPadding('var(--we-space-100) 0')};
  }

  [part='option'] {
    display: flex;
    align-items: center;
    gap: var(--we-space-200);
    padding: ${MENU_OPTION.padding};
    border-radius: ${MENU_OPTION.radius};
    background: ${MENU_OPTION.fill};
    color: ${MENU_OPTION.text};
    cursor: pointer;
    white-space: nowrap;
    transition: background var(--we-transition-200, 150ms) var(--we-ease-standard);
  }

  /* Option icons are wayfinding, not content — tinted toward the accent so they read as a system
     of markers rather than a column of dark glyphs. */
  [part='option'] we-icon,
  [part='value'] we-icon {
    color: var(--we-role-accent-text);
  }

  [part='group-heading'] {
    padding: var(--we-space-200) var(--we-space-300) var(--we-space-100);
    ${unsafeCSS(
      typeRoleDeclarations('overline', {
        size: '0.75em',
        textTransform: 'uppercase',
        letterSpacing: '0.05em',
        color: 'var(--we-role-text-faint)',
      }),
    )}
    pointer-events: none;
  }

  [part='group-heading']:not(:first-child) {
    margin-top: var(--we-space-100);
    border-top: var(--we-border-width, 1px) solid var(--we-role-divider);
  }

  /*
    Pointer feedback, and surfaceHover is the role for precisely that. This shared accentSoft
    with the selected row below, so hovering anything looked like choosing it — three different
    questions (pointer here, keyboard here, this one is chosen) answered in one colour.
  */
  [part='option']:hover {
    background: ${MENU_OPTION.hoverFill};
  }

  [part='option'][aria-selected='true'] {
    background: ${MENU_OPTION.selectedFill};
    color: ${MENU_OPTION.selectedText};
  }

  /*
    Where the keyboard is, which is not the same question as which option is chosen — moving the
    highlight with the arrows must be visible before Enter commits it, or the keys appear to do
    nothing.

    That was the stated intent and the rule then painted accentSoft, the identical value the
    selected row carries. Since the highlight *starts* on the current value, arrowing moved it from
    a tinted row to an identically tinted row: the arrows genuinely did appear to do nothing.

    A ring rather than a fill, so it stacks on the selected tint instead of replacing it and the two
    read apart on the same row — the case the original comment was worried about. Inset, or the
    listbox's own edge would clip it.
  */
  [part='option'][data-active='true'] {
    box-shadow: ${unsafeCSS(FOCUS_RING_INSET)};
  }

  [part='option'][aria-disabled='true'] {
    opacity: ${unsafeCSS(DISABLED_OPACITY)};
    cursor: default;
  }

  [part='empty'] {
    padding: var(--we-space-300);
    color: var(--we-role-text-muted);
    text-align: center;
  }

  :host([disabled]) {
    pointer-events: none;
  }

  /*
    A token: a choice standing inside a sentence — "Only [members] may [delete] [decisions]" — drawn
    as a pill in the selected tint rather than as a field, so the sentence reads as one line of words
    with the parts you can change marked in it. As wide as its widest option, as 'fit' is, since a
    word in a sentence never fills the line.
  */
  :host([variant='token']) {
    display: inline-block;
    vertical-align: middle;
    width: var(--we-select-width, fit-content);
    min-width: var(--we-select-min-width, 0);
  }

  :host([variant='token']) [part='input-wrapper'] {
    background: var(--we-role-selected);
    color: var(--we-role-on-selected);
    border-color: var(--we-role-accent-border);
    border-radius: var(--we-radius-200);
    font-weight: var(--we-font-weight-semibold);
  }

  :host([variant='token']) [part='input-wrapper']:hover:not([disabled]) {
    background: var(--we-role-selected);
    border-color: var(--we-role-accent);
  }

  :host([variant='token']) [part='native-button'] {
    padding: 0 var(--we-space-100) 0 0;
  }

  :host([variant='token']) [part='toggle'] {
    padding: 0;
    opacity: 0.8;
  }
`;

/**
 * Pick a single value from a list of options. Custom-rendered dropdown.
 * Use for form fields, settings, filters. Set searchable=true for type-to-filter.
 */
@customElement('we-select')
export default class Select extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  @property({ type: Array }) options: SelectOption[] = [];
  @property({ type: String }) value = '';
  @property({ type: String }) placeholder = '';
  @property({ type: Boolean, reflect: true }) disabled = false;
  /**
   * Whether the value is wrong. Drawn in the theme's `select.invalid` keys, and rendered as
   * `aria-invalid` on the inner control, for anybody who cannot see it: a group's `aria-invalid` (as
   * `we-form-field` sets) says nothing about the control inside it. `we-form-field` sets this while it
   * has an error. `aria-invalid="true"` written on the field does the same.
   */
  @property({ type: Boolean, reflect: true }) invalid = false;
  /** `aria-invalid` as written on the field, which marks it invalid as `invalid` does. */
  @property({ attribute: 'aria-invalid' }) _ariaInvalid: string | null = null;
  @property({ type: Boolean, reflect: true }) searchable = false;
  /**
   * Size the control to its widest option instead of filling its container.
   *
   * Opt-in, and measured against the *widest* option rather than the current one: a control that
   * resized as the selection changed would shift everything beside it on every pick. Right where the
   * options are short and known — true/false, a handful of declared values — and wrong where they
   * carry user text, which is why filling the container stays the default.
   */
  @property({ type: Boolean, reflect: true }) fit = false;
  /**
   * How it is drawn: a form's field (empty, the default), or `token`, a pill in the selected tint
   * for a choice inside running text. A token is sized as `fit` sizes a field.
   */
  @property({ type: String, reflect: true }) variant: '' | 'token' = '';
  @property({ type: String }) name = '';
  /**
   * What this control is called, for anybody who cannot see the label beside it. Rendered as
   * `aria-label` on the combobox itself — see `we-input`'s `label` for why the wrapper's name is
   * not enough.
   */
  @property({ type: String }) label = '';

  @property({ type: String, reflect: true }) size: ComponentSize = 'md';
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  @state() private _open = false;

  /** Teardown for the open panel: stops the position watcher and leaves the top layer. */
  private _closeFloating?: () => void;
  @state() private _filter = '';
  /**
   * Which option the keyboard is on, as an index into the *filtered* list. `-1` is "none yet".
   *
   * Tracked rather than moving DOM focus, because the focused element must stay the combobox: a
   * searchable select is typed into while the highlight moves, and moving focus into the listbox
   * would take the caret with it. That is what `aria-activedescendant` is for, and why every option
   * carries an id.
   */
  @state() private _active = -1;
  /**
   * Whether the keyboard has been used since the listbox opened — what decides if the highlight is
   * drawn.
   *
   * The highlight starts on the current value so that opening and pressing Enter changes nothing,
   * and it was drawn from that first frame however the list opened. Opened with a click, that put a
   * focus-coloured ring on the chosen row that nothing the person did had asked for — it read as a
   * stray focus ring, or as a second selection. It is the keyboard's cursor, so it appears once the
   * keyboard is in use, the same distinction `:focus-visible` makes for focus. `_active` itself is
   * unchanged, so `aria-activedescendant` still tells a screen reader where it is.
   */
  @state() private _keyboard = false;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  /** An invalid field's look: the theme's `invalid` keys and nothing of its own (see `INVALID_LOOK`). */
  getSelectedProps() {
    return isInvalid(this) ? INVALID_LOOK : undefined;
  }

  getChosenState(): ComponentChosenState {
    return 'invalid';
  }

  override getInstanceProps() {
    const ctor = this.constructor as typeof Select & { __dsLayers: readonly DSLayer[] };
    const activeKeys = getKeysForLayers([...ctor.__dsLayers]);
    const usedProps = filterProps(this as unknown as Record<string, unknown>, activeKeys);
    const sizeDefaults = SIZE_DEFAULTS[this.size] ?? {};
    return mergeProps(usedProps, mergeProps(sizeDefaults, DEFAULT_PROPS)) as Partial<DesignSystemProps>;
  }

  connectedCallback() {
    super.connectedCallback();
    this._onDocClick = this._onDocClick.bind(this);
    document.addEventListener('click', this._onDocClick);
  }

  /**
   * Float the listbox while it is open.
   *
   * `updated` rather than the click handlers, because every path that opens this — pointer,
   * keyboard, focus on a searchable select — runs through `_open`, and one of them would otherwise
   * be forgotten.
   */
  updated(changed: PropertyValues) {
    super.updated(changed);

    if (changed.has('_open')) {
      if (this._open) {
        const trigger = this.shadowRoot?.querySelector('[part="input-wrapper"]') as HTMLElement | null;
        const listbox = this.shadowRoot?.querySelector('[part="listbox"]') as HTMLElement | null;
        // Matching the trigger's width is what keeps it looking like part of the control now that it
        // is no longer inside it.
        if (trigger && listbox) listbox.style.minWidth = `${trigger.getBoundingClientRect().width}px`;
        this._closeFloating = openFloatingPanel(trigger, listbox);
      } else {
        this._closeFloating?.();
        this._closeFloating = undefined;
      }
    }

    /*
      Keep the highlight where it can be seen.

      `_move` only changes an index. On any list taller than the panel — the content-type select is
      a dozen options across three groups — the arrows then walked the highlight off the bottom,
      which from the outside is indistinguishable from the arrows doing nothing at all.

      After the `_open` block, not before it: on the frame that opens the listbox both flags change,
      and until `openFloatingPanel` has promoted and positioned the panel there is nothing
      meaningful to scroll within. `nearest` moves the listbox and leaves the page alone.
    */
    if (this._open && this._active >= 0 && (changed.has('_active') || changed.has('_open'))) {
      const active = this.shadowRoot?.querySelector(`#${this._optionId(this._active)}`);
      // Called optionally although the DOM types promise it: the implementation the tests run
      // against has no layout and omits scrollIntoView entirely, and a highlight that cannot be
      // scrolled into view is not worth throwing out of a render for.
      active?.scrollIntoView?.({ block: 'nearest' });
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._closeFloating?.();
    document.removeEventListener('click', this._onDocClick);
  }

  private _onDocClick(e: Event) {
    if (!this.contains(e.target as Node)) this._open = false;
  }

  private get _filtered() {
    if (!this._filter) return this.options;
    const q = this._filter.toLowerCase();
    return this.options.filter((o) => o.label.toLowerCase().includes(q));
  }

  private get _displayValue() {
    return this.options.find((o) => o.value === this.value)?.label ?? '';
  }

  private get _selectedIcon() {
    return this.options.find((o) => o.value === this.value)?.icon;
  }

  private _onInput(e: Event) {
    e.stopPropagation();
    this._filter = (e.target as HTMLInputElement).value;
    this._open = true;
  }

  private _select(opt: SelectOption) {
    if (opt.disabled) return;
    this.value = opt.value;
    this._filter = '';
    this._open = false;
    this._active = -1;
    this.dispatchEvent(new CustomEvent('change', { detail: opt.value, bubbles: true, composed: true }));
  }

  /*
    A press on the field's own inset — the wrapper's padding, around the words and the caret — acts as
    a press on the field, as it did when that inset was the trigger's own padding.
  */
  private _onWrapperClick(e: MouseEvent) {
    if (e.target !== e.currentTarget || this.disabled) return;
    this.renderRoot.querySelector<HTMLElement>('[part="native"], [part="native-button"]')?.focus();
    if (!this.searchable) this._toggle();
  }

  private _toggle() {
    this._keyboard = false;
    this._open = !this._open;
    if (this._open) this._syncActive();
    else this._active = -1;
  }

  /** Start the highlight on the current value, so opening and pressing Enter is a no-op. */
  private _syncActive() {
    const filtered = this._filtered;
    const current = filtered.findIndex((o) => o.value === this.value && !o.disabled);
    this._active = current >= 0 ? current : filtered.findIndex((o) => !o.disabled);
  }

  /** Move the highlight, skipping disabled options and stopping at the ends rather than wrapping. */
  private _move(delta: number) {
    const filtered = this._filtered;
    if (!filtered.length) return;
    let next = this._active;
    for (let step = 0; step < filtered.length; step += 1) {
      next += delta;
      if (next < 0 || next >= filtered.length) return;
      if (!filtered[next].disabled) {
        this._active = next;
        return;
      }
    }
  }

  /**
   * The whole keyboard contract for a listbox, per the ARIA authoring practices.
   *
   * There was none at all: options were click-only non-focusable divs, so a keyboard user could open
   * the listbox and was then stranded in it with no way to choose or to leave. This is the primary
   * single-choice control — Settings, the marketplace, and every schema-authored form — so "stranded"
   * meant those pages could not be completed without a mouse.
   */
  private _onKeyDown(e: KeyboardEvent) {
    if (this.disabled) return;
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(e.key)) this._keyboard = true;

    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault();
        if (!this._open) {
          this._open = true;
          this._syncActive();
          return;
        }
        this._move(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      case 'Home':
      case 'End': {
        if (!this._open) return;
        e.preventDefault();
        this._active = e.key === 'Home' ? -1 : this._filtered.length;
        this._move(e.key === 'Home' ? 1 : -1);
        return;
      }
      case 'Enter': {
        if (!this._open) {
          e.preventDefault();
          this._open = true;
          this._syncActive();
          return;
        }
        const option = this._filtered[this._active];
        if (option) {
          e.preventDefault();
          this._select(option);
        }
        return;
      }
      case ' ': {
        // Only when not typing: a space is a character in a search box, and swallowing it would make
        // the searchable variant unable to match anything with two words in it.
        if (this.searchable && this._open) return;
        e.preventDefault();
        if (!this._open) {
          this._open = true;
          this._syncActive();
        } else {
          const option = this._filtered[this._active];
          if (option) this._select(option);
        }
        return;
      }
      case 'Escape': {
        if (!this._open) return;
        e.preventDefault();
        this._open = false;
        this._active = -1;
        this._filter = '';
        return;
      }
      case 'Tab': {
        // Leaving closes, without choosing. Not prevented — Tab must still move on.
        this._open = false;
        this._active = -1;
        return;
      }
      default:
    }
  }

  /** Stable per option so `aria-activedescendant` can name one. */
  private _optionId(index: number) {
    return `we-select-option-${index}`;
  }

  render() {
    const h = fieldHeight('select', this.size);
    const filtered = this._filtered;
    const displayVal = this._open ? this._filter : this._displayValue;
    const activeId = this._open && filtered[this._active] ? this._optionId(this._active) : nothing;

    return html`
      <div part="base" style=${styleMap({ position: 'relative', ...this.styles })}>
        <div part="input-wrapper" style=${styleMap({ height: h })} @click=${this._onWrapperClick}>
          ${
            this.searchable
              ? html`
                  <input
                    part="native"
                    type="text"
                    .value=${displayVal}
                    placeholder=${this.placeholder || nothing}
                    ?disabled=${this.disabled}
                    role="combobox"
                    aria-label=${this.label || nothing}
                    aria-invalid=${isInvalid(this) ? 'true' : nothing}
                    aria-expanded=${this._open ? 'true' : 'false'}
                    aria-autocomplete="list"
                    aria-controls="listbox"
                    aria-activedescendant=${activeId}
                    @input=${this._onInput}
                    @focus=${() => {
                      this._keyboard = false;
                      this._open = true;
                    }}
                    @keydown=${this._onKeyDown}
                  />
                `
              : html`
                  <button
                    part="native-button"
                    placeholder=${this.placeholder}
                    ?disabled=${this.disabled}
                    role="combobox"
                    aria-label=${this.label || nothing}
                    aria-invalid=${isInvalid(this) ? 'true' : nothing}
                    aria-expanded=${this._open ? 'true' : 'false'}
                    aria-controls="listbox"
                    aria-activedescendant=${activeId}
                    @click=${this._toggle}
                    @keydown=${this._onKeyDown}
                  >
                    <span part="value" ?data-placeholder=${!this._displayValue}>
                      ${this._selectedIcon ? html`<we-icon name=${this._selectedIcon} size="16px"></we-icon>` : nothing}
                      <span part="value-label">${this._displayValue || this.placeholder || nothing}</span>
                    </span>
                    ${
                      this.fit || this.variant === 'token'
                        ? html`
                            <span part="sizer" aria-hidden="true">
                              ${this.options.map(
                                // Markup kept tight: this span is a measurement, and stray template
                                // whitespace inside it would be part of what gets measured.
                                (o) =>
                                  html`<span
                                    >${o.icon ? html`<we-icon name=${o.icon} size="16px"></we-icon>` : nothing}${o.label}</span
                                  >`,
                              )}
                              <span>${this.placeholder}</span>
                            </span>
                          `
                        : nothing
                    }
                  </button>
                `
          }
          <button part="toggle" tabindex="-1" @click=${this._toggle} aria-label="Toggle options">
            <we-icon name=${this._open ? 'caret-up' : 'caret-down'} size="16px"></we-icon>
          </button>
        </div>
        ${
          this._open
            ? html`
                <div part="listbox" role="listbox" id="listbox">
                  ${
                    filtered.length > 0
                      ? filtered.map(
                          (opt, index) => html`
                            ${
                              opt.group && opt.group !== filtered[index - 1]?.group
                                ? html`
                                    <div part="group-heading" role="presentation" aria-hidden="true">${opt.group}</div>
                                  `
                                : nothing
                            }
                            <div
                              part="option"
                              role="option"
                              id=${this._optionId(index)}
                              data-active=${this._keyboard && index === this._active ? 'true' : nothing}
                              aria-selected=${opt.value === this.value ? 'true' : 'false'}
                              aria-disabled=${opt.disabled ? 'true' : nothing}
                              @click=${() => this._select(opt)}
                            >
                              ${opt.icon ? html`<we-icon name=${opt.icon} size="16px"></we-icon>` : nothing}
                              ${opt.label}
                            </div>
                          `,
                        )
                      : html`<div part="empty">No results</div>`
                  }
                </div>
              `
            : nothing
        }
      </div>
    `;
  }
}
