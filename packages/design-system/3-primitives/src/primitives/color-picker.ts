import type { DesignSystemProps } from '@we/design-types';
import { type ColorFormat, formatColor, hsvToRgb, parseColor, type Rgba, rgbToHsv } from '@we/design-utils';
import { FOCUS_OUTLINE, PALETTE_HUES } from '@we/tokens';
import { css, html, unsafeCSS } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import { openFloatingPanel } from '../shared/floating-panel';
import { floatingPanel } from '../shared/panel-style';
import { pressedKey } from '../shared/pressed-key';
import sharedStyles from '../shared/styles';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  display: 'inline-flex',
  direction: 'column',
  gap: '200',
  /*
    The host is the popover's containing block, and it has to be declared *here* to be one.

    The popover is absolutely positioned and is a direct child of the shadow root, so whatever
    positions the host decides where it can be placed and — the part that actually bit — which
    scrolling box it belongs to. Left static, its containing block escaped the component entirely:
    inside a we-scroll-area the panel scrolled and the popover did not, so a swatch two thirds of
    the way down a scrolled list opened its picker several hundred pixels away from itself.

    Declared as a default *prop* rather than as a :host rule in this file's styles, because a
    :host rule loses. The generated design-system stylesheet emits `position: var(--we-<name>-position)`
    for every element that takes layout props, with no fallback, which computes to the initial value
    when nothing sets it — and it comes later in the cascade, so it silently beat a hand-written
    :host { position: relative } sitting right above it. Setting the prop populates that variable
    instead of fighting it, and a consumer passing `position` still wins, as it should.
  */
  position: 'relative',
};

/**
 * The design-token grid, as hue families by shade.
 *
 * The point of offering tokens at all is that a token stays inside the parametric system: a role
 * pinned to `var(--we-color-neutral-200)` still follows the theme's hue, saturation and light/dark
 * polarity, where the same colour pinned as `#e4e4e7` follows nothing. So the grid is not a
 * convenience over the colour area — it is the option that keeps a theme a theme, which is why it
 * is what the picker opens on when tokens are enabled.
 */
const TOKEN_HUES = ['neutral', 'accent', 'success', 'warning', 'danger'] as const;

/**
 * The theme's palette, offered first: a community colouring a task state, a topic or a kind of
 * connection is naming a category, and the palette is the set of hues a theme designs to stay apart
 * as categories. Stored as the hue's name (`teal`), which every colour prop resolves to the theme's
 * own teal — so a pastel theme draws pastel categories and a dark one keeps them readable, where a
 * hex chosen against one theme is a hole in the next.
 */
const PALETTE_NAMES = [...PALETTE_HUES, 'accent', 'neutral'] as const;

/** What a value paints: a palette name as its role, anything else as the CSS it is. */
const painted = (value: string): string =>
  (PALETTE_NAMES as readonly string[]).includes(value) ? `var(--we-role-${value})` : value;
const TOKEN_SHADES = ['0', '25', '50', '75', '100', '200', '300', '400', '500', '600', '700', '800', '900', '1000'];

/*
  A grey chequerboard, so a translucent colour reads as translucent rather than as a pale one.

  Kept as an *image* with its size applied separately, because the colour has to sit on top of it as
  another image layer: `background: <colour>, <image>` is invalid CSS — a colour is only legal in the
  final layer — and the whole declaration is dropped, which is why the swatch painted nothing at all.
  `linear-gradient(c, c)` is the standard way to spell "this colour, as a layer".
*/
const CHECKER_IMAGE = 'repeating-conic-gradient(var(--we-role-surface-active) 0% 25%, var(--we-role-surface) 0% 50%)';

/** A colour as a background layer, over the chequerboard. */
function swatchLayers(color: string) {
  return {
    'background-image': `linear-gradient(${color}, ${color}), ${CHECKER_IMAGE}`,
    'background-size': 'auto, 12px 12px',
  };
}

const styles = css`
  [part='preview'] {
    all: unset;
    display: block;
    /* Square by construction and settable, so a caller wanting a 28px row swatch asks for one
       instead of squeezing the host and getting a rectangle. */
    width: var(--we-color-picker-swatch, 48px);
    height: var(--we-color-picker-swatch, 48px);
    /* Settable like the size, for a caller wanting a disc rather than a rounded square. */
    border-radius: var(--we-color-picker-radius, var(--we-radius-400));
    border: 2px solid var(--we-role-border);
    cursor: pointer;
    box-sizing: border-box;
    transition: border-color var(--we-transition-200, 150ms) var(--we-ease-standard);
  }

  [part='preview']:hover {
    border-color: var(--we-role-accent);
  }

  [part='preview']:focus-visible {
    ${unsafeCSS(FOCUS_OUTLINE)}
  }

  [part='popover'] {
    position: absolute;
    z-index: var(--we-z-dropdown);
    width: max-content;
    ${floatingPanel()}
    padding: var(--we-space-400);
    display: flex;
    flex-direction: column;
    gap: var(--we-space-300);
  }

  [part='tabs'] {
    display: flex;
    gap: var(--we-space-100);
  }

  [part='tab'] {
    all: unset;
    flex: 1;
    text-align: center;
    cursor: pointer;
    padding: var(--we-space-100) var(--we-space-200);
    border-radius: var(--we-radius-300);
    font-size: var(--we-font-size-200);
    color: var(--we-role-text-muted);
  }

  [part='tab'][aria-selected='true'] {
    background: var(--we-role-accent-soft);
    color: var(--we-role-accent-text);
  }

  /* The way back to no colour — a quiet full-width row under the swatches, styled as a tab is. */
  [part='clear'] {
    all: unset;
    cursor: pointer;
    text-align: center;
    padding: var(--we-space-100) var(--we-space-200);
    border-radius: var(--we-radius-300);
    font-size: var(--we-font-size-200);
    color: var(--we-role-text-muted);
    border: var(--we-border-width, 1px) dashed var(--we-role-border);
  }

  [part='clear']:hover {
    background: var(--we-role-surface-hover);
    color: var(--we-role-text);
  }

  /* The decision row, where the picker confirms rather than committing as you browse. */
  [part='footer'] {
    display: flex;
    gap: var(--we-space-200);
    justify-content: flex-end;
    padding-top: var(--we-space-100);
    border-top: var(--we-border-width, 1px) solid var(--we-role-border);
  }

  [part='cancel'],
  [part='apply'] {
    all: unset;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: var(--we-space-100);
    padding: var(--we-space-100) var(--we-space-300);
    border-radius: var(--we-radius-300);
    font-size: var(--we-font-size-200);
  }

  [part='cancel'] {
    color: var(--we-role-text-muted);
  }

  [part='cancel']:hover {
    background: var(--we-role-surface-hover);
    color: var(--we-role-text);
  }

  /* The affirmative one carries the accent, so the pair reads at a glance rather than by reading. */
  [part='apply'] {
    background: var(--we-role-accent);
    color: var(--we-role-on-accent);
  }

  [part='apply']:hover {
    background: var(--we-role-accent-hover);
  }

  [part='tokens'] {
    display: grid;
    grid-template-columns: repeat(14, 1fr);
    gap: 3px;
  }

  [part='palette'] {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 4px;
  }

  /* The palette above the scale's grid, apart from it: names of categories, then shades. */
  [part='palette'] + [part='tokens'] {
    margin-top: var(--we-space-300);
  }

  [part~='swatch'] {
    all: unset;
    /* all:unset makes a button display:inline, which ignores width and height. Grid blockifies its
       children so this is belt-and-braces — but it is the difference between a swatch and a 4px
       sliver the moment one is rendered outside a grid. */
    display: block;
    width: 24px;
    height: 24px;
    border-radius: var(--we-radius-300);
    cursor: pointer;
    border: 2px solid transparent;
    box-sizing: border-box;
    transition: border-color var(--we-transition-200, 150ms) var(--we-ease-standard);
  }

  [part~='token'] {
    width: 18px;
    height: 18px;
    border-radius: var(--we-radius-200);
  }

  [part~='swatch']:hover,
  [part~='token']:hover {
    border-color: var(--we-role-border-strong);
  }

  [part~='swatch'][aria-selected='true'],
  [part~='token'][aria-selected='true'] {
    border-color: var(--we-role-accent);
  }

  /* The saturation/value area: white left→right over black bottom→top, on the pure hue. */
  [part='area'] {
    position: relative;
    width: 100%;
    height: 132px;
    border-radius: var(--we-radius-300);
    cursor: crosshair;
    touch-action: none;
  }

  [part='area-thumb'],
  [part='slider-thumb'] {
    position: absolute;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 2px solid #fff;
    box-shadow: 0 0 0 1px rgb(0 0 0 / 40%);
    transform: translate(-50%, -50%);
    pointer-events: none;
  }

  [part='slider'] {
    position: relative;
    height: 12px;
    border-radius: var(--we-radius-pill);
    cursor: pointer;
    touch-action: none;
  }

  [part='slider-thumb'] {
    top: 50%;
  }

  [part='fields'] {
    display: flex;
    align-items: center;
    gap: var(--we-space-200);
  }

  [part='fields'] input {
    all: unset;
    box-sizing: border-box;
    border: var(--we-border-width, 1px) solid var(--we-role-border);
    border-radius: var(--we-radius-400);
    padding: var(--we-space-100) var(--we-space-200);
    font-size: 0.875em;
    color: var(--we-role-text);
    flex: 1;
    min-width: 0;
    font-family: monospace;
  }

  /*
    A segmented control rather than a <select>.

    A native select renders its list with the user agent's own colours, which take the platform
    scheme rather than the theme's — in a dark theme it came out white-on-white and the current
    option was unreadable until you highlighted it. Nothing inside that popup is reachable from CSS,
    so the only fix that actually themes it is not to use one.
  */
  [part='formats'] {
    display: flex;
    border: var(--we-border-width, 1px) solid var(--we-role-border);
    border-radius: var(--we-radius-400);
    overflow: hidden;
  }

  [part='format'] {
    all: unset;
    display: block;
    cursor: pointer;
    padding: var(--we-space-100) var(--we-space-200);
    font-size: 0.75em;
    color: var(--we-role-text-muted);
  }

  [part='format'][aria-pressed='true'] {
    background: var(--we-role-accent-soft);
    color: var(--we-role-accent-text);
  }

  [part='dropper'] {
    all: unset;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    flex: 0 0 auto;
    border: var(--we-border-width, 1px) solid var(--we-role-border);
    border-radius: var(--we-radius-400);
    cursor: pointer;
    color: var(--we-role-text-muted);
  }

  [part='dropper']:hover {
    color: var(--we-role-accent-text);
    border-color: var(--we-role-accent);
  }

  :host([disabled]) {
    pointer-events: none;
  }
`;

type Tab = 'tokens' | 'custom';

/**
 * A colour, chosen from the theme's tokens or picked by hand.
 *
 * @fires change - detail: the colour as a CSS string. A decision — a swatch clicked, a drag
 *   released, text left, the eyedropper's answer, Default (which emits `''`). Store this one.
 * @fires preview - detail: the same, while a thumb is moving or a value is being typed. Show it;
 *   write nothing. See `_dispatch` for what happened when there was only one of these.
 *
 * With `confirm`, every interaction is a `preview` and `change` comes only from Apply — see the
 * property for why a consumer would want that.
 */
@customElement('we-color-picker')
export default class ColorPicker extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  @property({ type: String }) value = '#000000';
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property({ type: String }) name = '';
  /** The swatches offered when `tokens` is off: the theme's palette by default, or any colours. */
  @property({ type: Array }) palette: string[] = [...PALETTE_NAMES];
  /**
   * Offer the design tokens, and open on them.
   *
   * Off by default so existing callers keep the swatch list they had. On for anything choosing a
   * colour *for the interface* — a theme role, a component default — where a token is the answer
   * that survives a change of theme.
   */
  @property({ type: Boolean }) tokens = false;
  /** Allow a transparency. Off by default; a role that carries alpha (the scrim) turns it on. */
  @property({ type: Boolean }) alpha = false;
  /**
   * Offer a way back to no colour at all — a "Default" at the foot of the popover that emits an
   * empty value and closes.
   *
   * A picker has no notion of none: every swatch is a colour, and a value that means "let the rule
   * decide" cannot be picked from a grid of them. Where the value is an *override* — a card's own
   * colour in front of its kind's, a state's in front of its semantic's — the way back belongs in
   * the same popover the way in is, not as a second control beside the swatch.
   */
  @property({ type: Boolean }) clearable = false;
  /**
   * Decide on a button rather than on every touch.
   *
   * Off, every swatch clicked and every drag released is a `change` — a decision — which is right
   * where storing one is cheap and where the popover is the only thing on screen that moved.
   *
   * On, the popover grows a footer: everything inside it is a `preview` until **Apply**, and
   * dismissing it any other way emits a final `preview` putting the value back to what it was when
   * the popover opened. For a consumer whose commit is expensive — a canvas writing a record per
   * selected card, each a round trip — browsing five colours is otherwise five commits per card,
   * and five entries in an undo history, for one decision. It also gives the reader a moment where
   * the change is visibly *not yet made*, which is the thing a picker that commits as you browse
   * cannot offer.
   */
  @property({ type: Boolean }) confirm = false;
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  @state() private _open = false;
  /** What the value was when the popover opened, so `confirm` has something to put back. */
  private _opened = '';
  @state() private _tab: Tab = 'custom';
  @state() private _format: ColorFormat = 'hex';
  /** The colour being dragged, in HSV — the area's own coordinates, so a drag does not round-trip. */
  @state() private _hsv = { h: 0, s: 0, v: 0 };
  @state() private _alpha = 1;
  /** What is in the text field while it is being typed, so a half-typed value is not reformatted. */
  @state() private _draft: string | null = null;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  /**
   * Whether the browser will let us sample a pixel from anywhere on screen.
   *
   * `EyeDropper` is a real platform API — it opens the OS-level magnifier and returns the pixel the
   * user clicks, from *any* window, which is the whole point: the colour somebody wants is usually
   * in a screenshot or another app, not already in this document. Chromium-only for now, so the
   * button is absent rather than present-and-broken where it is not.
   */
  private static get _canDrop(): boolean {
    return typeof window !== 'undefined' && 'EyeDropper' in window;
  }

  private async _pickFromScreen() {
    type Dropper = { open: () => Promise<{ sRGBHex: string }> };
    const Ctor = (window as unknown as { EyeDropper: new () => Dropper }).EyeDropper;
    try {
      const { sRGBHex } = await new Ctor().open();
      const parsed = parseColor(sRGBHex);
      if (!parsed) return;
      this._hsv = rgbToHsv(parsed);
      // The API samples what is on screen, which is always opaque; keep whatever alpha was set
      // rather than silently making a translucent role solid.
      this._draft = null;
      this._emitCurrent();
    } catch {
      // The user pressed Escape out of the magnifier. Not an error, and nothing to report.
    }
  }

  /*
    Close on a click anywhere else, and on Escape.

    The listener is on the document because the click that should close this lands on something
    else entirely; `composedPath` rather than `contains` because the popover is inside a shadow root
    and a plain target check sees only the host. Bound while open and dropped when not, so a page
    with forty swatch pickers is not forty live listeners.
  */
  private _onDocPointer = (e: Event) => {
    if (!e.composedPath().includes(this)) this._cancelChoice();
  };

  private _onKey = (e: KeyboardEvent) => {
    if (pressedKey(e).key === 'Escape' && this._open) {
      this._cancelChoice();
      this.shadowRoot?.querySelector<HTMLElement>('[part="preview"]')?.focus();
    }
  };

  /** Teardown for the floating anchor while the panel is up. See `openFloatingPanel`. */
  private _closeFloating?: () => void;

  updated(changed: Map<PropertyKey, unknown>) {
    super.updated(changed);
    if (!changed.has('_open')) return;
    if (this._open) {
      document.addEventListener('pointerdown', this._onDocPointer);
      document.addEventListener('keydown', this._onKey);
      /*
        Into the top layer, anchored to the swatch — the same treatment as the select, the date
        picker and the icon picker.

        Absolutely positioned, it was laid out inside whatever box it happened to be in, and the
        theme panel is a scroll area: a swatch two thirds of the way down opened a picker that was
        clipped by the panel's edge, so choosing a colour meant scrolling the panel to bring the
        picker into view — while the swatch you were matching against scrolled out of it.
      */
      requestAnimationFrame(() => {
        this._closeFloating = openFloatingPanel(
          this.renderRoot.querySelector<HTMLElement>('[part="preview"]'),
          this.renderRoot.querySelector<HTMLElement>('[part="popover"]'),
        );
      });
    } else {
      document.removeEventListener('pointerdown', this._onDocPointer);
      document.removeEventListener('keydown', this._onKey);
      this._closeFloating?.();
      this._closeFloating = undefined;
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener('pointerdown', this._onDocPointer);
    document.removeEventListener('keydown', this._onKey);
    this._closeFloating?.();
    this._closeFloating = undefined;
  }

  /** The token this value names, if it names one — which is also what selects the Tokens tab. */
  private get _token(): string | null {
    const m = /^var\(--we-color-([a-z]+-\d+)\)$/.exec(this.value?.trim() ?? '');
    return m ? m[1] : null;
  }

  /** The palette hue this value names, if it names one. */
  private get _paletteName(): string | null {
    return (PALETTE_NAMES as readonly string[]).includes(this.value) ? this.value : null;
  }

  private _syncFromValue() {
    const parsed = this._paletteName ? null : parseColor(this.value ?? '');
    if (parsed) {
      this._hsv = rgbToHsv(parsed);
      this._alpha = parsed.a;
    }
    this._tab = this.tokens && (this._token || this._paletteName || !parsed) ? 'tokens' : 'custom';
  }

  private _openPopover() {
    this._syncFromValue();
    this._draft = null;
    this._opened = this.value;
    this._open = true;
  }

  /**
   * The two things this element says, and why there are two.
   *
   * `change` is a **decision**: a swatch clicked, a drag released, a value typed and left, the
   * eyedropper's answer, Default. `preview` is the colour **under a moving thumb** — the same
   * split a slider makes, and the one `NodeControl.onPreview` in the graph already expects.
   *
   * It was one event, fired on every `pointermove` of a drag, and consumers write on it. So
   * dragging the saturation area wrote the colour tens of times a second — and where the row being
   * recoloured comes from that data, as the workshop key's states do, each write handed back a new
   * row object, `<For>` rebuilt it, and the picker was destroyed under the pointer that was using
   * it. The popup "closed" halfway through a drag; what actually happened is that the element
   * dragging it had been unmounted.
   *
   * A consumer that wants live feedback listens to `preview` and writes nothing; one that stores a
   * value listens to `change` and gets exactly one per decision. A consumer that only ever listened
   * to `change` is unaffected except by no longer being called forty times.
   */
  private _dispatch(kind: 'change' | 'preview', color: string) {
    this.value = color;
    // Nothing is a decision until Apply — see `confirm`. Everything else about the interaction is
    // unchanged, which is what keeps this one property rather than a second component.
    const spoken = kind === 'change' && this.confirm ? 'preview' : kind;
    this.dispatchEvent(new CustomEvent(spoken, { detail: color, bubbles: true, composed: true }));
  }

  /** Apply: the one place a confirming picker says `change`, and the only way out that commits. */
  private _confirmChoice() {
    const color = this.value;
    this._open = false;
    this.dispatchEvent(new CustomEvent('change', { detail: color, bubbles: true, composed: true }));
  }

  /**
   * Every other way out of a confirming popover: Cancel, Escape, a press elsewhere.
   *
   * A final `preview` carrying the value the popover opened on, because the consumer has been
   * drawing each one as it arrived and has no other way to learn the last one was withdrawn.
   * Silent when nothing moved, so dismissing a popover somebody only looked at says nothing.
   */
  private _cancelChoice() {
    this._open = false;
    if (!this.confirm || this.value === this._opened) return;
    this.value = this._opened;
    this._syncFromValue();
    this.dispatchEvent(new CustomEvent('preview', { detail: this.value, bubbles: true, composed: true }));
  }

  private _emit(color: string) {
    this._dispatch('change', color);
  }

  /** The current HSV + alpha as the string this component emits. */
  private _emitCurrent(kind: 'change' | 'preview' = 'change') {
    const rgba: Rgba = { ...hsvToRgb(this._hsv.h, this._hsv.s, this._hsv.v), a: this.alpha ? this._alpha : 1 };
    this._dispatch(kind, formatColor(rgba, this._format));
  }

  /*
    Typing is a preview until it is left alone.

    A hex is seven characters and only the last one makes it a colour, so `#ff0000` parsed as `#ff0`
    on the way through and committed a colour nobody asked for. The field previews while it is being
    typed and commits on blur or Enter — which is also what a native text input means by `change`.
  */
  private _onText(e: Event) {
    const raw = (e.target as HTMLInputElement).value;
    this._draft = raw;
    const parsed = parseColor(raw);
    if (!parsed) return;
    this._hsv = rgbToHsv(parsed);
    this._alpha = parsed.a;
    this._dispatch('preview', formatColor(parsed, this._format));
  }

  /** The typed value, settled. Invalid text leaves the last good colour alone, as it always did. */
  private _commitText() {
    if (this._draft === null) return;
    const parsed = parseColor(this._draft);
    this._draft = null;
    if (parsed) this._emit(formatColor(parsed, this._format));
  }

  /**
   * Track a pointer across an area or slider until it is released.
   *
   * Pointer events rather than mouse, and capture rather than a document listener: a drag that
   * leaves the swatch still belongs to the swatch, and on a touchscreen there is no mouse at all.
   */
  private _track(e: PointerEvent, onMove: (fx: number, fy: number) => void) {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const rect = el.getBoundingClientRect();
    const apply = (ev: PointerEvent) => {
      onMove(
        Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width)),
        Math.min(1, Math.max(0, (ev.clientY - rect.top) / rect.height)),
      );
      this._draft = null;
      // Moving, so nothing is decided yet — see `_dispatch`. The thumb and the swatch follow this;
      // only the release below is a value anybody should store.
      this._emitCurrent('preview');
    };
    apply(e);
    const move = (ev: PointerEvent) => apply(ev);
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      this._emitCurrent('change');
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }

  private _renderTokens() {
    const swatch = (token: string) => {
      const value = `var(--we-color-${token})`;
      return html`<button
        part="swatch token"
        style=${styleMap({ background: value })}
        aria-selected=${this._token === token ? 'true' : 'false'}
        aria-label=${token}
        title=${token}
        @click=${() => this._emit(value)}
      ></button>`;
    };
    const hue = (name: string) =>
      html`<button
        part="swatch token"
        style=${styleMap({ background: painted(name) })}
        aria-selected=${this._paletteName === name ? 'true' : 'false'}
        aria-label=${name}
        title=${name}
        @click=${() => this._emit(name)}
      ></button>`;
    return html`<div part="palette">${PALETTE_NAMES.map(hue)}</div>
      <div part="tokens">
        ${TOKEN_HUES.map((family) => TOKEN_SHADES.map((shade) => swatch(`${family}-${shade}`)))}
      </div>`;
  }

  private _renderCustom() {
    const { h, s, v } = this._hsv;
    const rgb = hsvToRgb(h, s, v);
    const hex = formatColor({ ...rgb, a: 1 }, 'hex');
    const shown = this._draft ?? formatColor({ ...rgb, a: this.alpha ? this._alpha : 1 }, this._format);
    return html`
      <div
        part="area"
        style=${styleMap({
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), hsl(${h} 100% 50%)`,
        })}
        @pointerdown=${(e: PointerEvent) =>
          this._track(e, (fx, fy) => {
            this._hsv = { ...this._hsv, s: fx, v: 1 - fy };
          })}
      >
        <div
          part="area-thumb"
          style=${styleMap({ left: `${s * 100}%`, top: `${(1 - v) * 100}%`, background: hex })}
        ></div>
      </div>

      <div
        part="slider"
        style="background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)"
        @pointerdown=${(e: PointerEvent) =>
          this._track(e, (fx) => {
            this._hsv = { ...this._hsv, h: fx * 360 };
          })}
      >
        <div
          part="slider-thumb"
          style=${styleMap({ left: `${(h / 360) * 100}%`, background: `hsl(${h} 100% 50%)` })}
        ></div>
      </div>

      ${
        this.alpha
          ? html`<div
              part="slider"
              style=${styleMap({
                'background-image': `linear-gradient(to right, transparent, ${hex}), ${CHECKER_IMAGE}`,
                'background-size': 'auto, 12px 12px',
              })}
              @pointerdown=${(e: PointerEvent) =>
                this._track(e, (fx) => {
                  this._alpha = Math.round(fx * 100) / 100;
                })}
            >
              <div part="slider-thumb" style=${styleMap({ left: `${this._alpha * 100}%`, background: hex })}></div>
            </div>`
          : ''
      }

      <div part="fields">
        <div part="formats" role="group" aria-label="Colour format">
          ${(['hex', 'rgb', 'hsl', 'oklch'] as const).map(
            (f) =>
              html`<button
                part="format"
                aria-pressed=${this._format === f ? 'true' : 'false'}
                @click=${() => {
                  this._format = f;
                  this._draft = null;
                  this._emitCurrent();
                }}
              >
                ${f.toUpperCase()}
              </button>`,
          )}
        </div>
        <input
          aria-label="Colour value"
          spellcheck="false"
          .value=${shown}
          @input=${(e: Event) => this._onText(e)}
          @change=${() => this._commitText()}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === 'Enter') this._commitText();
          }}
          @blur=${() => this._commitText()}
        />
        ${
          ColorPicker._canDrop
            ? html`<button part="dropper" title="Pick a colour from the screen" @click=${() => this._pickFromScreen()}>
                <we-icon name="eyedropper" size="xs"></we-icon>
              </button>`
            : ''
        }
      </div>
    `;
  }

  render() {
    const showTabs = this.tokens;
    return html`
      <button
        part="preview"
        aria-haspopup="dialog"
        aria-expanded=${this._open ? 'true' : 'false'}
        aria-label=${`Colour: ${this.value}`}
        style=${styleMap(swatchLayers(painted(this.value) || 'transparent'))}
        ?disabled=${this.disabled}
        @click=${() => (this._open ? this._cancelChoice() : this._openPopover())}
      ></button>

      ${
        this._open
          ? html`<div part="popover" role="dialog" aria-label="Choose a colour">
              ${
                showTabs
                  ? html`<div part="tabs">
                      <button
                        part="tab"
                        aria-selected=${this._tab === 'tokens' ? 'true' : 'false'}
                        @click=${() => (this._tab = 'tokens')}
                      >
                        Tokens
                      </button>
                      <button
                        part="tab"
                        aria-selected=${this._tab === 'custom' ? 'true' : 'false'}
                        @click=${() => (this._tab = 'custom')}
                      >
                        Custom
                      </button>
                    </div>`
                  : ''
              }
              ${
                showTabs && this._tab === 'tokens'
                  ? this._renderTokens()
                  : showTabs
                    ? this._renderCustom()
                    : html`<div part="palette">
                          ${this.palette.map(
                            (color) =>
                              html`<button
                                part="swatch"
                                style=${styleMap({ background: painted(color) })}
                                aria-selected=${color === this.value ? 'true' : 'false'}
                                aria-label=${color}
                                @click=${() => this._emit(color)}
                              ></button>`,
                          )}
                        </div>
                        ${this._renderCustom()}`
              }
              ${
                this.clearable
                  ? html`<button
                      part="clear"
                      @click=${() => {
                        this._emit('');
                        // A choice like any other while confirming, so it waits for Apply with the
                        // rest; without one it is the decision and the popover has done its job.
                        if (!this.confirm) this._open = false;
                      }}
                    >
                      Default
                    </button>`
                  : ''
              }
              ${
                this.confirm
                  ? html`<div part="footer">
                      <button part="cancel" @click=${() => this._cancelChoice()}>Cancel</button>
                      <button part="apply" @click=${() => this._confirmChoice()}>
                        <we-icon name="check" size="xs"></we-icon>
                        Apply
                      </button>
                    </div>`
                  : ''
              }
            </div>`
          : ''
      }
    `;
  }
}
