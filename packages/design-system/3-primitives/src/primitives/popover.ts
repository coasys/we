import { type Placement, POPOVER_DISMISS } from '@we/design-types';
import { css, html, type PropertyValues } from 'lit';
import { customElement, property, query } from 'lit/decorators.js';

import { anchorInSlot, warnAboutBoxlessLayoutProps } from '../shared/boxless';
import { LayoutElement } from '../shared/design-system-element';
import { openFloatingPanel } from '../shared/floating-panel';
import { pressedKey } from '../shared/pressed-key';

const CSS_STYLES = css`
  /*
    No box, for the reason we-tooltip has none: a popover decorates its trigger and is not a region
    of its own.

    While it was a box it sat on its parent's line of text, and a line of text aligns by baseline. A
    button's baseline is the label or glyph inside it; a stack of avatars has no text, so its
    baseline is its bottom edge, which then sat on the line with room left beneath it for descenders.
    The faces on a card rode higher than the buttons beside them — the exact fault we-tooltip's
    history records for "a row of avatars", fixed there by removing the box rather than tuning it.
    It also took the flex item and the grid track its trigger should have had.
  */
  :host {
    display: var(--we-popover-host-display, contents);
  }

  /*
    The browser gives a popover overflow: auto, which clipped what it holds to its own box: a
    rounded panel's shadow was cut off at its edges and showed as grey squares at its corners. The
    panel scrolls its own list where it has one.
  */
  [popover] {
    border: none;
    padding: 0;
    margin: 0;
    overflow: visible;
  }

  /* Boxless too, or the box has only moved down a level. cursor still reaches the trigger, since
     inheritance passes through an element that generates no box. */
  [part='trigger'] {
    display: contents;
    cursor: pointer;
  }

  [part='content'] {
    background: none;
  }
`;

/** How long the pointer rests on a hover trigger before its panel opens: long enough to pass over it. */
export const HOVER_OPEN_MS = 250;
/** How long a hover panel stays once the pointer has left it or its trigger: time to cross the gap. */
export const HOVER_CLOSE_MS = 300;

/**
 * Low-level floating panel anchored to a trigger element.
 * Use DropdownMenu component for dropdown menus.
 */
@customElement('we-popover')
export default class Popover extends LayoutElement {
  static styles = CSS_STYLES;

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ type: String }) placement: Placement = 'bottom';
  /**
   * What opens the panel.
   *
   * - `click` (the default): a press on the trigger opens it, and another press closes it.
   * - `hover`: the pointer resting on the trigger opens it, and keyboard focus on the trigger opens
   *   it too. A press is left to the trigger itself: a button that goes somewhere goes there, and the
   *   panel closes. The panel is a quick look at what the press leads to. A touch has no hover, so on
   *   a touch screen the trigger is a plain button. See `HOVER_OPEN_MS` and `HOVER_CLOSE_MS`.
   */
  @property({ type: String }) trigger: 'click' | 'hover' = 'click';

  @query('[popover]') popoverElement!: HTMLElement;
  @query('[part="trigger"]') triggerElement!: HTMLElement;

  private cleanup?: () => void;
  private openTimer?: ReturnType<typeof setTimeout>;
  private closeTimer?: ReturnType<typeof setTimeout>;

  /**
   * What the panel is positioned against: the first slotted thing that has a box.
   *
   * The trigger wrapper has none now, and a boxless element measures as zero at the origin — every
   * panel would open from the top-left corner. See `anchorInSlot`, which `we-tooltip` shares.
   * Clicks are unaffected: a click on the trigger's content still bubbles through the wrapper.
   */
  private get anchorEl(): HTMLElement {
    return anchorInSlot(this.renderRoot?.querySelector('slot[name="trigger"]') as HTMLSlotElement | null, this);
  }

  firstUpdated() {
    const trigger = this.triggerElement;
    if (trigger) {
      trigger.addEventListener('click', () => {
        if (this.trigger !== 'hover') {
          this.open = !this.open;
          return;
        }
        this.stopTimers();
        this.open = false;
      });
      trigger.addEventListener('pointerenter', this._onHoverIn);
      trigger.addEventListener('pointerleave', this._onHoverOut);
      trigger.addEventListener('focusin', this._onFocusIn);
    }
    this.popoverElement?.addEventListener('pointerenter', this._onHoverIn);
    this.popoverElement?.addEventListener('pointerleave', this._onHoverOut);
    this.addEventListener('focusout', this._onFocusOut);
    this.addEventListener('keydown', this._onKeyDown);
    this.addEventListener(POPOVER_DISMISS, this._onDismiss);
    this.addEventListener('click', this._onPress);
    warnAboutBoxlessLayoutProps(this, 'we-popover');
  }

  private stopTimers() {
    clearTimeout(this.openTimer);
    clearTimeout(this.closeTimer);
    this.openTimer = this.closeTimer = undefined;
  }

  /*
    The pointer arriving: on the trigger it opens the panel once it has rested there a moment, and
    on the panel it keeps it open. A pointer passing over the trigger on its way somewhere else
    opens nothing, and a pointer leaving gets a moment to reach the panel before it closes. That
    moment is the grace area: the path from a rail button to a panel beside it crosses the gap
    between them.
  */
  private _onHoverIn = (e: PointerEvent) => {
    if (this.trigger !== 'hover' || e.pointerType === 'touch') return;
    clearTimeout(this.closeTimer);
    this.closeTimer = undefined;
    if (this.open || this.openTimer) return;
    this.openTimer = setTimeout(() => {
      this.openTimer = undefined;
      this.open = true;
    }, HOVER_OPEN_MS);
  };

  private _onHoverOut = (e: PointerEvent) => {
    if (this.trigger !== 'hover' || e.pointerType === 'touch') return;
    clearTimeout(this.openTimer);
    this.openTimer = undefined;
    if (!this.open || this.closeTimer) return;
    this.closeTimer = setTimeout(() => {
      this.closeTimer = undefined;
      // Not while focus is inside the panel: someone who tabbed in is still reading it.
      if (!this.matches(':focus-within')) this.open = false;
    }, HOVER_CLOSE_MS);
  };

  /** Keyboard focus on the trigger opens the panel at once: the keyboard has no hover to wait for. */
  private _onFocusIn = (e: FocusEvent) => {
    if (this.trigger !== 'hover') return;
    const target = e.composedPath()[0];
    if (target instanceof Element && target.matches(':focus-visible')) {
      this.stopTimers();
      this.open = true;
    }
  };

  /** Focus leaving the trigger and the panel together closes a panel that hover or focus opened. */
  private _onFocusOut = (e: FocusEvent) => {
    if (this.trigger !== 'hover' || !this.open) return;
    const next = e.relatedTarget;
    if (next instanceof Node && (this.contains(next) || this.renderRoot.contains(next))) return;
    if (this.matches(':hover') || this.popoverElement?.matches(':hover')) return;
    this.open = false;
  };

  /**
   * A press inside the panel on something marked `data-popover-dismiss` closes it, after the press
   * has done what it does.
   *
   * `POPOVER_DISMISS` is how a control says it is finished, and `we-menu-item` raises it; a panel
   * that is not a menu — a quick look at a list, whose rows each go somewhere — has buttons that go
   * somewhere and buttons that answer where they are, and only the first kind should take the panel
   * with them. The mark is how a template says which: opt-in, so a panel nobody marks behaves as it
   * always did.
   */
  private _onPress = (e: Event) => {
    if (!this.open) return;
    const path = e.composedPath();
    const inPanel =
      path.includes(this.popoverElement) || path.some((el) => el instanceof Element && el.slot === 'content');
    if (inPanel && path.some((el) => el instanceof Element && el.hasAttribute('data-popover-dismiss')))
      this.open = false;
  };

  /**
   * The browser saying this panel opened or closed — and nothing else that calls itself `toggle`.
   *
   * The listener is on the panel, so anything dispatched inside the panel's CONTENT reaches it too
   * when it bubbles and crosses shadow boundaries. `we-tooltip` dispatches exactly that: a
   * `composed`, bubbling `toggle` CustomEvent whenever it opens or closes. Its `newState` is
   * undefined, which read as "not open", so the panel closed itself — and every tooltip inside a
   * popover became a way to shut the popover. A rating or a slider dragged inside one opened its
   * value bubble and the popover went; so did hovering the clear button beside them. What kept
   * working was everything with no tooltip in it: selecting the count, pressing a vote arrow.
   *
   * Checked by TARGET rather than by `instanceof ToggleEvent`, which is true of a CustomEvent in
   * no browser but is also not the property that matters: this panel's own state is the only thing
   * this handler is about.
   */
  private _onToggle = (e: Event) => {
    if (e.target !== this.popoverElement) return;
    this.open = (e as ToggleEvent).newState === 'open';
  };

  /**
   * Something inside asking to be done with — a control that has finished what it was opened for.
   *
   * A popover owns whether it is open, which is right for the trigger and leaves the CONTENT with no
   * way to say "that is what I was for". The reaction marks are the case: a vote, a rating and a
   * slider each open their real control in one, and a control that has just written should not go
   * on sitting over the row it belongs to while the reader looks for somewhere to click.
   *
   * An explicit event rather than inferring it from `change`, which a text field inside a popover
   * raises on every blur. `stopPropagation` so only the nearest popover closes: a dismiss from a
   * nested one has already been answered by the time it reaches here.
   */
  private _onDismiss = (e: Event) => {
    if (!this.open) return;
    e.stopPropagation();
    this.open = false;
  };

  /**
   * Escape closes this panel, and only this panel.
   *
   * The key went on up past the popover it had closed, so whatever held the popover heard the same
   * Escape as its own: a profile menu opened inside a phone's open menu (`railShell`'s `compact`)
   * shut the whole menu with it, when the key was meant for the nearest layer. Answered here, it
   * goes no further — the same rule `_onDismiss` keeps. A closed popover lets it pass.
   */
  private _onKeyDown = (e: KeyboardEvent) => {
    if (pressedKey(e).key === 'Escape' && this.open) {
      e.stopPropagation();
      this.open = false;
    }
  };

  /*
    The positioning this component pioneered now lives in `openFloatingPanel`, because three other
    components needed it and grew their own versions instead — one of which drifted on scroll and
    two of which were clipped by any overflow. Calling the shared one keeps this the reference
    implementation rather than a fourth variant of it.

    `gap: 8` preserves the offset this element has always used; the markup's `popover="auto"` is
    left alone, so light dismiss still belongs to the popover rather than to the helper.
  */
  private openPopover() {
    this.cleanup = openFloatingPanel(this.anchorEl, this.popoverElement, {
      placement: this.placement,
      gap: 8,
    });
  }

  private closePopover() {
    this.cleanup?.();
    this.cleanup = undefined;
  }

  // `super.updated` first — the design system writes its custom properties there, so an override
  // that skips it silently disables every DS prop on this element. See the note in video.ts, which
  // is where the consequences were finally noticed.
  updated(changed: PropertyValues) {
    super.updated(changed);
    if (changed.has('open')) {
      if (this.open) this.openPopover();
      else this.closePopover();
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.stopTimers();
    this.cleanup?.();
  }

  render() {
    return html`
      <div part="trigger" aria-expanded=${this.open ? 'true' : 'false'}>
        <slot name="trigger"></slot>
      </div>

      <div part="content" popover="auto" @toggle=${this._onToggle}>
        <slot name="content"></slot>
      </div>
    `;
  }
}
