import {
  arrow,
  autoUpdate,
  computePosition,
  flip,
  offset,
  Placement as FloatingPlacement,
  shift,
} from '@floating-ui/dom';
import type { Placement } from '@we/design-types';
import { typeRoleDeclarations } from '@we/tokens';
import { css, html, type PropertyValues, unsafeCSS } from 'lit';
import { customElement, property, query } from 'lit/decorators.js';

import { anchorInSlot, DEV_BUILD, warnAboutBoxlessLayoutProps } from '../shared/boxless';
import { LayoutElement } from '../shared/design-system-element';
import { FLOATING_PANEL_SHADOW } from '../shared/panel-style';
import sharedStyles from '../shared/styles';

let tooltipIdCounter = 0;

const CSS_STYLES = css`
  :host {
    /* The wrapper must not exist as a box — see the class doc.

       This was inline-flex, and every layout fault it caused was fixed by tuning the box rather
       than by removing it: the host used to be inline-block, which stood on the parent's text
       baseline and left room for descenders, so a row of avatars rode high inside it. Flex fixed
       that symptom and left the cause, which is that a decorating wrapper was taking part in its
       parent's layout at all.

       A box here takes the grid track its child should have taken, becomes the flex item its child
       should have been, absorbs stretch alignment, and counts once more in a gap. The flex-item
       case is the one that kept surfacing: a we-badge declaring flex-shrink: 0 says nothing about
       the box around it, so every tooltip in a tight row had to repeat the declaration on the
       wrapper — which is a rule nobody can be expected to remember at 99 call sites. */
    --we-tooltip-host-display: contents;
    display: var(--we-tooltip-host-display, contents);
  }

  /* Boxless for the same reason as the host: with display:contents above and a real box here, the
     box has only moved down a level and the trigger span becomes the flex item instead. */
  [part='trigger'] {
    display: contents;
  }

  [part='tooltip'] {
    display: none;
    position: fixed;
    /* Reset UA [popover] styles when promoted to top layer. width/overflow matter most:
       the UA default (width: fit-content; overflow: auto) sizes from the element's static
       position — which is the trigger's own tiny box before floating-ui repositions it via
       JS. Triggers with little room around them (e.g. the panel rail, flush against the
       viewport edge) get crushed into that sliver, and since text can't wrap (nowrap), the
       UA's overflow:auto then draws a scrollbar on the bubble itself. */
    margin: 0;
    inset: unset;
    border: none;
    width: max-content;
    height: auto;
    overflow: visible;
    /* Component styles */
    z-index: var(--we-z-tooltip);
    /*
      A phrase never breaks; anything longer is allowed to.

      nowrap is right for what a tooltip usually is — "Delete this reply" folding onto two lines
      would be worse than wide. It is wrong the moment the bubble carries a sentence: a signal type
      says what a community means by it, and under nowrap that came out as one line as wide as the
      description, which in a 320px panel is a tooltip wider than the app.

      So the cap does the deciding. width: max-content still shrink-wraps a phrase, and max-width
      only bites once the content is longer than the cap — at which point normal lets it wrap into
      the column the cap defines. Nothing a caller writes changes: a short string is drawn exactly
      as it was.

      280px rather than a layout token, because the layout tokens are page measures: the smallest,
      xs, is 420px, which is most of a docked panel and far too wide for an aside. A variable so a
      caller with a genuinely longer aside can say so, which is cheaper than a prop nobody sets.

      overflow-wrap under it for the one thing a cap cannot handle: a single token longer than the
      column — a URL, a DID — which would otherwise push the bubble past it.

      (No backticks in here: this is a tagged template literal, and one ends the string.)
    */
    max-width: var(--we-tooltip-max-width, 280px);
    white-space: normal;
    overflow-wrap: anywhere;
    font-size: var(--we-font-size-200, 14px);
    ${unsafeCSS(typeRoleDeclarations('label', { weight: '500' }, ['color', 'size']))}
    padding: var(--we-theme-tooltip-padding, var(--we-space-300, 8px));
    /* The inverse pair. Not text/onInverse: those are scale positions, so they flip with the
       theme and a dark tooltip in light mode became a white one in dark. This pair is measured
       from the page instead, so the bubble stays a fixed distance off it in either polarity —
       see surfaceInverse in @we/tokens for the measurements that made that necessary. */
    background: var(--we-theme-tooltip-fill, var(--we-role-surface-inverse));
    color: var(--we-theme-tooltip-text, var(--we-role-on-inverse));
    border: var(--we-theme-tooltip-border-width, 0px) solid var(--we-theme-tooltip-border, transparent);
    /*
      No border unless a theme sets one (components.tooltip.borderWidth) — the fill is the whole separation.

      One was tried while the chip was being moved off the page, on the reasoning that the shadow
      below is built from shadow-color, which is pinned near-black and so invisible on a dark page.
      True, and it does not follow that the bubble needs an outline: once the fill sits nine
      lightness points below whatever is behind it, the edge is already drawn by the fill, and a
      line on top of it reads as a framed object rather than as a shape floating over the page.

      It also had nowhere good to end. The arrow is 8px, rotated 45 degrees and half-buried in the
      bubble, so bordering it draws a seam across the join and leaving it bare stops the outline
      dead at the tail.

      (No backticks in here either: this is the same tagged template literal.)
    */
    /*
      The controls' corner, capped. A theme whose buttons are pills made a bubble that holds a list
      (the members behind a row of faces) an oval; capped, it stays a rounded rectangle at any height.
    */
    border-radius: var(--we-theme-tooltip-radius, min(var(--we-theme-control-radius, 4px), var(--we-radius-500, 12px)));
    /* The floating panels' shadow (panel-style.ts); the inverse fill and the small corner are this
       bubble's own. */
    box-shadow: var(--we-theme-tooltip-shadow, ${unsafeCSS(FLOATING_PANEL_SHADOW)});
    /*
      Never takes the pointer, open or closed.

      It used to become pointer-events: auto once open, which is the pattern for a tooltip holding
      something to interact with — a link, a button. This one holds a string. What it bought was
      nothing and what it cost was the control underneath: hover a thing, the bubble appears over
      part of it, and the click that follows lands on the bubble. Found on a comment's fold, where
      the target is a tall column and the bubble sits across it, and the press simply did not
      arrive.
    */
    pointer-events: none;
  }

  :host([open]) [part='tooltip'] {
    display: block;
  }

  [part='arrow'],
  [part='arrow']::before {
    position: absolute;
    width: 8px;
    height: 8px;
    background: inherit;
  }

  [part='arrow'] {
    visibility: hidden;
  }

  [part='arrow']::before {
    visibility: visible;
    content: '';
    transform: rotate(45deg);
  }
`;

/**
 * The text a node will show, including what its custom elements draw in their own shadow roots.
 *
 * `textContent` alone stops at a shadow boundary, and most of what a schema slots into `content` is
 * primitives drawing their words there: a `we-text` given `text`, a `we-timestamp`. Read that way, a
 * hovercard of a sentence and a time had nothing to say, and never opened.
 */
function shownText(node: Node): string {
  let text = '';
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) text += child.textContent ?? '';
    else if (child.nodeType === Node.ELEMENT_NODE) {
      const root = (child as Element).shadowRoot;
      if (root) text += shownText(root);
      text += shownText(child);
    }
  }
  return text;
}

@customElement('we-tooltip')
export default class Tooltip extends LayoutElement {
  static styles = [sharedStyles, CSS_STYLES];

  private _tooltipId = `we-tooltip-${++tooltipIdCounter}`;

  @property({ type: Boolean, reflect: true }) open = false;
  /**
   * What the tooltip says.
   *
   * ## Why this is not called `title`
   *
   * It was, and that name is a trap rather than a preference. `title` is a **global HTML
   * attribute**, so a component that declares one is sharing a name with a browser feature: the
   * value reflected to the host produced the browser's own native tooltip *as well as* this one —
   * two bubbles for one phrase, ours immediately and the browser's a second later, unstyled.
   *
   * Dropping the reflection was not enough to trust, either. An attribute set directly (which
   * hand-written JSX does for a custom element) brings the native tooltip straight back, and
   * nothing about that failure is visible from the call site. The only fix that cannot recur is to
   * stop squatting on the name.
   *
   * Not reflected: it is prose, and an attribute holding a sentence is noise in the inspector.
   * Slotted `content` overrides it, for a tooltip that is not a phrase — see `render`.
   */
  @property({ type: String }) content = '';
  @property({ type: String, reflect: true }) placement: Placement = 'top';

  @query('[part="tooltip"]') tooltipEl!: HTMLElement;
  @query('[part="arrow"]') arrowEl!: HTMLElement;

  /**
   * What the bubble is positioned against: the first slotted thing that actually has a box.
   *
   * Neither the host nor `[part='trigger']` generates one any more, and a boxless element has no
   * rectangle to measure — `getBoundingClientRect` on one is zero at the origin, which puts the
   * bubble in the top-left corner of the screen. So the anchor has to be found rather than assumed.
   *
   * ## Why the slotted element is not enough
   *
   * The schema renderer wraps every node in a `display: contents` div, so `assignedElements` hands
   * back wrappers rather than what an author wrote — and a wrapper is boxless for the same reason
   * this element now is. Taking the assigned element at face value therefore worked in a test that
   * mounted the child directly and put every tooltip in the corner in the real app.
   * `we-sortable._resolveItem` sees through the same wrappers for the same reason, one concept
   * along, where it costs a drag its geometry instead of a bubble its position.
   *
   * So: descend until something generates a box. Through the light DOM first, then the shadow root,
   * which is where a boxless custom element keeps its own drawing — `we-icon` is `display: contents`
   * and renders an `svg` inside, so a tooltip on a bare icon is anchored on that svg.
   */
  private get anchorEl(): HTMLElement {
    return anchorInSlot(this.renderRoot?.querySelector('slot:not([name])') as HTMLSlotElement | null, this);
  }

  /**
   * Stops following the trigger. A plain field, not `@state`: nothing renders from it, and it is set
   * inside `updated()` when the tooltip opens, where a reactive field schedules a second update.
   */
  private cleanup?: () => void;

  firstUpdated() {
    /*
      `mouseover`/`mouseout`, not `mouseenter`/`mouseleave`, now that the host has no box.

      Enter and leave do not bubble: they are dispatched along the ancestor chain the pointer
      crossed, and whether a `display: contents` element counts as part of that chain is a corner
      of the spec no consumer of this should have to bet on. Over and out bubble, so the host is on
      the composed path by construction — the only cost is the containment check below, which is
      the well-worn way of ignoring the crossings *between* a trigger's own descendants.

      `focusin`/`focusout` are already the bubbling pair, which is why they are untouched.
    */
    this.addEventListener('mouseover', this._onOver);
    this.addEventListener('mouseout', this._onOut);
    this.addEventListener('focusin', this.show);
    this.addEventListener('focusout', this.hide);
    /*
      A press answers the question the bubble was there for, so it goes. Without this a trigger that
      opens a dialog or an editor on press left its bubble on screen over the new thing: the
      pointer never "leaves" an element that was covered or replaced under it, so `mouseout` is not
      sent, and focus may not have moved off it either. `click` as well, for Enter on a focused trigger.
    */
    this.addEventListener('pointerdown', this.hide);
    this.addEventListener('click', this.hide);
    // A context menu opening on the trigger answers it too, and the bubble would stand beside the menu.
    this.addEventListener('contextmenu', this.hide);
    this._warnAboutTitle();
    warnAboutBoxlessLayoutProps(this, 'we-tooltip');
  }

  /** Entering from outside — a move within the trigger is not an entry. */
  private _onOver = (event: MouseEvent) => {
    if (this._within(event.relatedTarget)) return;
    this.show();
  };

  /** Leaving for somewhere outside — a move between the trigger's own children is not a departure. */
  private _onOut = (event: MouseEvent) => {
    if (this._within(event.relatedTarget)) return;
    this.hide();
  };

  private _within(node: EventTarget | null): boolean {
    return node instanceof Node && this.contains(node);
  }

  /**
   * Say so when somebody writes `title` here, rather than quietly showing two tooltips.
   *
   * The rename stops this element from *producing* a native tooltip. It cannot stop a consumer
   * asking for one by hand, and that mistake is invisible from the call site: the styled bubble
   * still appears, so nothing looks broken until the browser's own arrives a second later — which
   * is how this survived long enough to be reported three times.
   *
   * A diagnostic rather than a silent fix: removing the attribute would also swallow the one case
   * where somebody genuinely meant a native tooltip, and leave them wondering where it went. The
   * same shape as `warnAboutSmil` in `we-html`, and for the same reason — the failure was never the
   * behaviour, it was that nothing said anything.
   */
  private _warnAboutTitle() {
    if (!DEV_BUILD) return;
    if (!this.hasAttribute('title')) return;
    console.warn(
      `we-tooltip: a \`title\` attribute here gives the browser's own tooltip as well as this one. ` +
        `Use \`content\` for what the tooltip says; if the trigger needs an accessible name, put it ` +
        `on the trigger (\`label\` on a we-button) rather than out here.`,
      this,
    );
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.cleanup?.();
  }

  // `super.updated` first — the design system writes its custom properties there, so an override
  // that skips it silently disables every DS prop on this element. See the note in video.ts, which
  // is where the consequences were finally noticed.
  /*
    Shown, then left with nothing to say: the words were bound to something that emptied them while
    the bubble was up (a rail tile's name, which it gives up as the rail opens with the name beside
    it). It closes, as hovering it now would not open it; an empty bubble left hanging reads as a
    glitch. Only on a change of words, so a caller that sets `open` itself is still taken at its word.
  */
  willUpdate(changed: PropertyValues) {
    super.willUpdate(changed);
    if (changed.has('content') && this.open && !this._hasSomethingToSay()) this.open = false;
  }

  updated(changed: PropertyValues) {
    super.updated(changed);
    // A tooltip whose text is bound to a signal would otherwise keep describing the trigger with
    // whatever it said first.
    if (changed.has('content')) this._describeTrigger();
    if (changed.has('open')) {
      if (this.open) this.openTooltip();
      else this.closeTooltip();
      this.dispatchEvent(new CustomEvent('toggle', { bubbles: true, composed: true }));
    }
  }

  /**
   * Draw the bubble at the page's own scale, however far an ancestor is zoomed.
   *
   * Floating UI answers in viewport pixels, and the bubble takes them as `left` and `top`. A CSS
   * `zoom` on an ancestor (the Coasys sidebar is drawn at 77%) scales those two numbers as it scales
   * everything under it, top layer or not, so the bubble landed at 77% of where it was asked to be:
   * further from its trigger the further the trigger was from the page's origin, with its arrow
   * pointing at nothing. Setting the reciprocal on the bubble brings its effective zoom back to 1,
   * which is the scale Floating UI measured it at. A hint then also reads at the size every other
   * hint does, rather than at the sidebar's.
   *
   * Computed zoom is each element's own value (it does not accumulate), so the effective one is the
   * product up the composed tree — through the slot a slotted element is assigned to, and out of a shadow
   * root by its host. The bubble's own is cleared first so it is not counted.
   */
  private neutraliseZoom() {
    this.tooltipEl.style.zoom = '';
    let zoom = 1;
    let node: Node | null = this.tooltipEl.parentNode;
    while (node) {
      if (node instanceof Element) {
        const value = getComputedStyle(node).getPropertyValue('zoom').trim();
        const own = value.endsWith('%') ? parseFloat(value) / 100 : parseFloat(value);
        if (own > 0) zoom *= own;
      }
      // Composed ancestry: a slotted element is drawn inside its slot, so what zooms the slot zooms it.
      node =
        (node instanceof Element ? node.assignedSlot : null) ??
        node.parentNode ??
        (node instanceof ShadowRoot ? node.host : null);
    }
    if (Math.abs(zoom - 1) > 0.001) this.tooltipEl.style.zoom = String(1 / zoom);
  }

  private async updatePosition() {
    if (!this.tooltipEl || !this.arrowEl) return;

    this.neutraliseZoom();

    // Convert 'auto' to 'top' for Floating UI compatibility
    const floatingPlacement = this.placement.startsWith('auto') ? 'top' : (this.placement as FloatingPlacement);

    const { x, y, placement, middlewareData } = await computePosition(this.anchorEl, this.tooltipEl, {
      strategy: 'fixed',
      placement: floatingPlacement,
      middleware: [offset(10), flip(), shift({ padding: 8 }), arrow({ element: this.arrowEl })],
    });

    // Position tooltip
    Object.assign(this.tooltipEl.style, { left: `${x}px`, top: `${y}px` });

    // Position arrow
    if (middlewareData.arrow) {
      const { x: arrowX, y: arrowY } = middlewareData.arrow;
      const staticSide = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' }[placement.split('-')[0]]!;

      Object.assign(this.arrowEl.style, {
        left: arrowX != null ? `${arrowX}px` : '',
        top: arrowY != null ? `${arrowY}px` : '',
        right: '',
        bottom: '',
        [staticSide]: '-4px',
      });
    }
  }

  private openTooltip() {
    if (!this.tooltipEl) return;

    // Promote to browser top layer so position:fixed resolves to the viewport
    // instead of an ancestor backdrop-filter containing block.
    if ('showPopover' in this.tooltipEl) {
      this.tooltipEl.setAttribute('popover', 'manual');
      try {
        (this.tooltipEl as HTMLElement & { showPopover(): void }).showPopover();
      } catch {}
    }

    this.cleanup = autoUpdate(this.anchorEl, this.tooltipEl, () => this.updatePosition());
  }

  private closeTooltip() {
    if (this.cleanup) {
      this.cleanup();
      this.cleanup = undefined;
    }
    if (this.tooltipEl && 'hidePopover' in this.tooltipEl) {
      try {
        (this.tooltipEl as HTMLElement & { hidePopover(): void }).hidePopover();
      } catch {}
      this.tooltipEl.removeAttribute('popover');
    }
  }

  /**
   * Open — unless there is nothing to say.
   *
   * A tooltip with no text and nothing slotted paints an empty bubble, which is never what anybody
   * wanted and reads as a glitch. It is not hypothetical: a control that shows its reading only
   * while it is being dragged has empty content the rest of the time, and hovering it produced a
   * blank card hanging off a slider.
   *
   * Only the HOVER and FOCUS paths ask. Setting `open` directly is a caller saying "show this now",
   * and a caller that does so with nothing to show has made a different mistake — one this should
   * not paper over, since silently ignoring the instruction is harder to find than an empty box.
   */
  private show = () => {
    if (!this._hasSomethingToSay()) return;
    this.open = true;
  };

  /** Text, or anything slotted into `content` — the two ways a bubble is given something to show. */
  private _hasSomethingToSay(): boolean {
    // A bound value that has not arrived reaches the property as undefined, whatever its declared type.
    if ((this.content ?? '').trim()) return true;
    const slotted = this.querySelector('[slot="content"]');
    return Boolean(slotted && shownText(slotted).trim());
  }

  private hide = () => {
    this.open = false;
  };

  /**
   * Point `aria-describedby` at the tooltip from the element that is actually focused.
   *
   * It was on the wrapper `<span part="trigger">`, which is not focusable and is not what a screen
   * reader is on when the tooltip appears — so the description was never read out, for any tooltip
   * in the app. The focusable thing is whatever the consumer slotted (a `we-button`, an avatar), so
   * the attribute has to go there.
   *
   * The id lives in this shadow root and the slotted element in the light DOM, so they are in
   * different trees and `aria-describedby` cannot cross that. The description is copied onto the
   * trigger with `aria-description` instead — the text rather than a reference, which is exactly
   * what that attribute is for and the one thing that does work across a shadow boundary.
   */
  private _describeTrigger = () => {
    const slot = this.renderRoot?.querySelector('slot:not([name])') as HTMLSlotElement | null;
    const text = this.content || (this.textContent ?? '').trim();
    for (const el of slot?.assignedElements({ flatten: true }) ?? []) {
      if (text) el.setAttribute('aria-description', text);
      else el.removeAttribute('aria-description');
    }
  };

  render() {
    return html`
      <span part="trigger"><slot @slotchange=${this._describeTrigger}></slot></span>
      <span part="tooltip" id=${this._tooltipId} role="tooltip">
        <!--
          Slotted content, falling back to \`title\`.

          A tooltip is usually a phrase, and a string prop is the right shape for a phrase. But some
          of what a tooltip is *for* does not fit in one — an avatar stack capped at five faces has
          to be able to say who the other seven are, and a list of faces and names is not a string.
          Reaching for \`we-popover\` instead would mean re-implementing hover and focus timing that
          already works here.

          Named, so it cannot collide with the trigger's default slot, and defaulting to \`title\` so
          every existing caller is untouched. Keep slotted content non-interactive: this lives in a
          \`role="tooltip"\`, which promises the reader there is nothing in here to operate.
        -->
        <slot name="content">${this.content}</slot>
        <span part="arrow"></span>
      </span>
    `;
  }
}
