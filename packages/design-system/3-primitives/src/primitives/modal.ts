import type { DesignSystemProps } from '@we/design-types';
import { type DSLayer, filterProps, getKeysForLayers, mergeProps } from '@we/design-utils';
import { partChain } from '@we/tokens';
import { css, html, unsafeCSS } from 'lit';
import { customElement, property } from 'lit/decorators.js';

import { OverlayElement } from '../shared/overlay-element';
import { pressedKey } from '../shared/pressed-key';
import sharedStyles from '../shared/styles';
import type { ModalSize } from '../types';

/*
  `surface`, not `surfaceRaised`. A raised surface is one floating above the page with nothing
  between it and the page — a popover, a floating bar — and it buys that separation with lightness,
  which is the only currency a dark theme has for elevation (a shadow is invisible on a near-black
  page). A modal is not in that situation: the `overlay` scrim sits between it and the page and has
  already done the separating, so the lift is paid for twice and the sheet reads as glowing.
*/
const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  bg: 'var(--we-role-surface)',
  r: '600',
  /*
    The floor, for a modal with no size — 40px. What each size actually uses is below, at
    `--we-modal-size-padding`.

    This figure has swung twice for one reason: it was being asked to be right for a 420px
    confirmation *and* a 900px workspace, and there is no such number. 64px was the padding of a
    full page section, and around a two-line confirmation it was most of the dialog. 32px fixed that
    and overshot — only 8px more than the 24px a card gets, so a sheet floating over the page was
    barely more generous than a card sitting in it. Both readings were correct about the sheet in
    front of whoever made the change.
  */
  p: '700',
  ax: 'stretch',
  /*
    Start, not centre. The base grows with its content, so centring on the main axis does nothing
    until maxHeight clamps it — and at that point it centres the *overflow* too, pushing the first
    field up past the top edge where no amount of scrolling reaches it. The host still centres the
    modal itself in the viewport, which is the centring anybody actually sees.
  */
  ay: 'start',
  gap: '500',
  direction: 'column',
  maxHeight: 'calc(100dvh - 64px)',
  /*
    Scroll rather than spill — but one level in.

    maxHeight lands on [part='base'] (see OverlayElement), and nothing bounded what happened when
    the content exceeded it: a form gaining rows pushed its content off the screen. Scrolling base
    itself was the first fix, and wrong by one element: the close button is anchored to base, so it
    rode away with the content. base clips, and [part='content'] below is what scrolls — the close
    button stays put, and anything slotted as header or footer is pinned outside the scroll.

    A default prop rather than a stylesheet rule, because the generated sheet declares overflow on
    [part='base'] itself and wins there whatever a component writes.
  */
  overflow: 'hidden',
};

/*
  The room a modal keeps between itself and the edge of the screen.

  Folded into `max-width` rather than left to the host's own alignment, because every call site
  that sized itself wrote `width: '100%'` beside its `maxWidth` — and `100%` of a viewport-wide
  host is the viewport, so on a phone all of them ran edge to edge with the sheet's corners under
  the bezel. The two call sites that noticed spelled the fix `min(850px, 92vw)`, which is this
  with the gutter expressed as a percentage of the screen — so it is 30px on a phone and 100px on
  a desktop, exactly backwards from where the room is needed.
*/
const GUTTER = 'var(--we-space-500)';
const measure = (token: string) => `min(var(--we-layout-${token}), calc(100dvw - ${GUTTER} * 2))`;

/*
  Width is the one thing a modal cannot work out for itself, and the one thing nothing was telling
  it. `[part='base']` is a shrink-to-fit flex column, so with no width set its size is whatever its
  widest line of text happens to imply — which makes a short confirmation too narrow and a wordy
  one too wide, from the same rule. Both were being patched at call sites, differently each time.

  The scale is the layout tokens, which already exist for this and are already commented as
  "narrow modals" and "standard modals" — the modal's own names for them differ because a modal's
  size is not a measure: `sm` is the smallest *sheet*, and it happens to hold the narrowest measure.
*/
const SIZE_DEFAULTS: Record<ModalSize, Partial<DesignSystemProps>> = {
  sm: { width: '100%', maxWidth: measure('xs') },
  md: { width: '100%', maxWidth: measure('sm') },
  lg: { width: '100%', maxWidth: measure('md') },
  // No measure at all: the content is the size, and the sheet only stays clear of the edges.
  fullscreen: { width: `calc(100dvw - ${GUTTER} * 2)`, maxWidth: 'none' },
};

const CSS_STYLES = css`
  :host {
    align-items: center;
    justify-content: center;
  }

  /*
    Padding grows with the sheet, because one figure cannot serve both ends of the scale: the same
    40px that frames a 420px confirmation generously leaves a 640px form looking crowded against the
    edge, and a 900px workspace more so. As a fraction of the sheet these run 9.5%, 7.5% and 7.1% —
    close enough to read as one decision rather than three.

    A size-aware default inside the cascade chain, exactly as we-button does its radius, and NOT a
    per-size entry in SIZE_DEFAULTS. Those are applied as instance props, which sit above the theme
    in the chain — so spelling it there would take modals out of --we-theme-surface-padding's reach
    and quietly remove a theme's ability to set their padding at all. Here it is the last resort
    instead: an explicit prop wins, then the theme, then this.

    Fullscreen is deliberately not the widest of these. The content is the size — it is a lightbox —
    so padding there is room taken from the thing somebody opened it to look at.
  */
  :host([size='sm']) {
    --we-modal-size-padding: var(--we-space-700);
  }
  :host([size='md']) {
    --we-modal-size-padding: var(--we-space-800);
  }
  /*
    lg holds at 48px rather than stepping up again.

    It was 64px, extrapolated from the sm → md step on the reasoning that padding should stay a
    constant fraction of the sheet. The arithmetic was fine and the result was not: a composer at
    64px reads as a lot of empty sheet, and 64px is the figure this file already calls the padding
    of a full page section. The step that matters is confirmation → form; a workspace is already
    260px wider than a form, so it does not need a second one.
  */
  :host([size='lg']) {
    --we-modal-size-padding: var(--we-space-800);
  }
  :host([size='fullscreen']) {
    --we-modal-size-padding: var(--we-space-800);
  }

  [part='backdrop'] {
    position: absolute;
    width: 100%;
    height: 100%;
    background: ${unsafeCSS(partChain('modal', 'backdrop', 'fill', 'var(--we-role-overlay)'))};
  }

  [part='base'] {
    position: relative;
  }

  /*
    The scroll region: the default slot only. Named header/footer slots are left as slots — an
    unfilled slot is display: contents and costs the layout nothing, and a filled one makes the
    slotted node a flex row of base itself, pinned above or below the scroll and sharing its gap.

    Safe to style directly: the generated sheet touches :host and [part='base'] only.
  */
  [part='content'] {
    display: flex;
    flex-direction: column;
    /* base's own gap and alignment, so nodes inside and outside the scroller line up the same. */
    gap: inherit;
    align-items: inherit;
    /*
      The scroller spans the modal whatever base aligns its children to. It is structure, not one of
      the slotted nodes: ax is the author saying where their *content* sits, and inheriting it here
      would apply it twice — once collapsing the scroll region, once positioning inside it.

      Left to align-items, ax: 'center' shrink-wraps this box to its content, and every child sized
      width: '100%' then measures 100% of that. That is what happened to the composer modal — the
      only one in the codebase that centres — which came out as wide as its longest line of text,
      with its own overflow: auto turned into a horizontal scrollbar. Children still centre, because
      align-items above still reaches them.
    */
    align-self: stretch;
    /*
      And down the modal, for a sheet given a height. Base is a column and this is its one growing
      row, so header and footer slots keep their own height and the content takes the rest. Without
      it the content stopped at its own height, and a modal sized to the screen drew its footer
      partway down with an empty strip of sheet below it. A modal that sizes to its content is
      unchanged: there is no spare height to take.
    */
    flex: 1 1 auto;
    overflow: auto;
    /* A flex item's automatic minimum size is its content — without this nothing ever shrinks,
       so nothing ever scrolls. */
    min-height: 0;
    /*
      Hold the scrollbar's room whether or not it is showing, so crossing the threshold is not also
      a relayout: expanding one section of a form used to take the bar's width out of the content
      box, and every control in the modal narrowed to make way for it.

      Nearly free here. The gutter is the app's own --we-scrollbar-width, a fraction of a native
      bar's, and the track paints transparent — so on a modal short enough never to scroll it
      reserves a strip with nothing in it to see.
    */
    scrollbar-gutter: stable;
    /*
      Room for focus rings. A field stretches to this box's full width, and its ring paints just
      outside itself — which the overflow clipping kills dead. The padding is the ring's room and the
      negative margin gives it back, so nothing else moves: content stays aligned with the header
      and footer, and the ring has 4px of scroller to paint into (the widest ring is 2px).

      Across, the room is the theme's paint room as well (--we-paint-room: how far anything the theme
      draws paints past its box): a chosen card in a grid that fills the width glows past its sides,
      and 4px cut that halo off flat at both edges. Capped at 20px, inside the sheet's own padding, so the scroller never
      reaches past the sheet and has its gutter clipped. Down, the same room, capped at the sheet's
      gap: there the scroller meets the header and footer, and reaching only into the gap between
      them keeps it off their buttons. A field glowing at the foot of the body was cut flat at 4px.
    */
    --we-modal-ring-room: clamp(var(--we-space-100), var(--we-paint-room, 0px), var(--we-space-450));
    --we-modal-ring-room-y: clamp(
      var(--we-space-100),
      var(--we-paint-room, 0px),
      min(var(--we-space-450), var(--we-theme-modal-gap, var(--we-space-500)))
    );
    padding: var(--we-modal-ring-room-y) var(--we-modal-ring-room);
    margin: calc(-1 * var(--we-modal-ring-room-y)) calc(-1 * var(--we-modal-ring-room));
  }

  /*
    Flush: the content fills the sheet edge to edge and scrolls its own parts — a form beside a pane,
    each scrolling on its own, with a footer drawn across the whole width. The scroller above would
    put its gutter and its ring room around them, a strip down the side that belongs to neither, so
    here it is a plain box and whatever is slotted keeps its own padding and its own overflow.
  */
  :host([flush]) [part='content'] {
    /*
      Clipped as tightly as before for content, with the theme's paint room past the edge for what
      paints outside a box (a field's halo at the foot of a pane was cut flat). clip, not hidden, is
      what lets it take a margin; the sheet's own base still clips at the sheet. min-height: 0 above
      is what lets the panes scroll, not the overflow.
    */
    overflow: clip;
    overflow-clip-margin: var(--we-paint-room, 0px);
    scrollbar-gutter: auto;
    padding: 0;
    margin: 0;
  }

  [part='close-button-wrapper'] {
    position: absolute;
    top: 10px;
    right: 10px;
  }

  /*
    The close button's mirror: a control that leaves this modal for the one it came from — Back.
    Top left, at the same inset, so the two ways out sit at the two corners of one line and neither
    is mistaken for part of the title.
  */
  [part='start-button-wrapper'] {
    position: absolute;
    top: 10px;
    left: 10px;
  }
`;

@customElement('we-modal')
export default class Modal extends OverlayElement {
  static styles = [sharedStyles, CSS_STYLES];

  @property({ type: String, reflect: true }) size: ModalSize = 'md';
  @property({ type: Boolean }) hideclosebutton = false;
  /**
   * The content fills the sheet edge to edge and scrolls its own parts: no scroller around it, so no
   * gutter or ring room. For a sheet laid out as panes, each with its own padding and overflow.
   */
  @property({ type: Boolean, reflect: true }) flush = false;
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;
  @property({ attribute: false }) close: () => void = () => {};

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  /*
    Explicit props > size > component defaults, the house merge chain.

    An explicit `width`/`maxWidth` still wins, so the escape hatch survives for the modal that
    genuinely needs a number nobody else needs — but it is now the exception it should be, rather
    than the only way to have a width at all.
  */
  override getInstanceProps() {
    const ctor = this.constructor as typeof Modal & { __dsLayers: readonly DSLayer[] };
    const activeKeys = getKeysForLayers([...ctor.__dsLayers]);
    const usedProps = filterProps(this as unknown as Record<string, unknown>, activeKeys);
    const sizeDefaults = SIZE_DEFAULTS[this.size] ?? SIZE_DEFAULTS.md;
    return mergeProps(usedProps, mergeProps(sizeDefaults, DEFAULT_PROPS)) as Partial<DesignSystemProps>;
  }

  connectedCallback() {
    super.connectedCallback();
    this._onKeyDown = this._onKeyDown.bind(this);
    document.addEventListener('keydown', this._onKeyDown);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener('keydown', this._onKeyDown);
  }

  private _onKeyDown(e: KeyboardEvent) {
    // Only the overlay on top answers the keyboard. A modal that raises a confirmation over itself
    // is still mounted and still listening, so without this one Escape reached both: it dismissed
    // the question and re-ran the close that had asked it.
    if (!this.isTopmostOverlay()) return;
    const { key } = pressedKey(e);
    if (key === 'Escape') {
      this.close();
    } else if (key === 'Tab') {
      // The base class's, which walks the composed tree. The one that lived here queried
      // `[part=base]`'s shadow subtree — where a modal's slotted content is not — so it found
      // nothing and returned on every keypress. See `OverlayElement.trapFocus`.
      this.trapFocus(e);
    }
  }

  /**
   * Move focus into the dialog once its content exists.
   *
   * `firstUpdated` rather than `connectedCallback`: the slots are empty until the first render, so
   * capturing earlier finds nothing to focus and leaves focus behind the scrim — which is the state
   * this whole trap exists to prevent, arrived at from the other end.
   */
  firstUpdated() {
    this.captureFocus();
  }

  render() {
    return html`
      <div part="backdrop" @click=${this.close}></div>
      <!--
        Named by its own header.

        \`aria-modal="true"\` says "this is a dialog and focus is inside it"; without a name, a screen
        reader announces "dialog" and stops, which tells somebody they are trapped and not what in.
        The header slot is where every consumer already puts the title, so pointing at it costs a
        caller nothing — and \`aria-labelledby\` on a shadow id resolves, since it is same-root.
      -->
      <div part="base" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        ${
          !this.hideclosebutton
            ? html`
                <div part="close-button-wrapper">
                  <slot name="close-button">
                    <we-button part="close-button" variant="ghost" size="sm" square @click=${this.close}>
                      <we-icon name="x"></we-icon>
                    </we-button>
                  </slot>
                </div>
              `
            : null
        }
        <div part="start-button-wrapper"><slot name="start-button"></slot></div>
        <slot name="header" id="modal-title"></slot>
        <div part="content"><slot></slot></div>
        <slot name="footer"></slot>
      </div>
    `;
  }
}
