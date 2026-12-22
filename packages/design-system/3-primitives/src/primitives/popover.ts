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
/** How long a finger rests on a `context` trigger before its menu opens: the platforms' long press. */
export const LONG_PRESS_MS = 500;
/** How far a finger may drift during a long press before it counts as a scroll instead. */
const LONG_PRESS_SLOP = 10;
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
   * - `context`: the trigger's context menu. A right-click, a long press on a touch screen
   *   (`LONG_PRESS_MS`), Shift+F10 or the keyboard's menu key open the panel; a press is left to the
   *   trigger, as with `hover`. Opened from the keyboard, focus moves into the panel.
   */
  @property({ type: String }) trigger: 'click' | 'hover' | 'context' = 'click';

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
      trigger.addEventListener(
        'click',
        (e) => {
          // The press that ended a long press opened the menu, and is not also a press on the trigger.
          if (this.longPressed) {
            this.longPressed = false;
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (this.trigger === 'click') {
            this.open = !this.open;
            return;
          }
          this.stopTimers();
          this.open = false;
        },
        true,
      );
      trigger.addEventListener('contextmenu', this._onContextMenu);
      trigger.addEventListener('keydown', this._onContextKey);
      trigger.addEventListener('pointerdown', this._onPressStart);
      trigger.addEventListener('pointermove', this._onPressMove);
      trigger.addEventListener('pointerup', this._onPressEnd);
      trigger.addEventListener('pointercancel', this._onPressEnd);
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

  /*
    The context trigger. A right-click opens the menu in place of the browser's own; so does the
    keyboard's menu key, which the browser raises as the same event. Shift+F10 is the other key the
    platforms give a context menu, and it opens it too.

    A long press is timed here rather than left to the browser's contextmenu, which only some touch
    browsers raise for one. Whichever arrives first opens the menu; the other finds it open. The press
    that ends a long press is swallowed (`longPressed`), so lifting the finger does not also go
    wherever the trigger goes.
  */
  private pressTimer?: ReturnType<typeof setTimeout>;
  private pressX = 0;
  private pressY = 0;
  private longPressed = false;

  private openAsMenu(fromKeyboard: boolean) {
    this.stopTimers();
    if (fromKeyboard) {
      /*
        Once the panel is showing: before then its rows have no box and cannot take focus. Tried as
        the update lands, and again when the browser says the panel opened, if that was later.
      */
      const panel = this.popoverElement;
      const land = (e: Event) => {
        if (e.target !== panel || (e as ToggleEvent).newState !== 'open') return;
        panel.removeEventListener('toggle', land);
        this.focusFirstInPanel();
      };
      panel?.addEventListener('toggle', land);
      void this.updateComplete.then(() => {
        if (this.focusFirstInPanel()) panel?.removeEventListener('toggle', land);
      });
    }
    this.open = true;
  }

  /**
   * The first thing in the panel that takes focus, so the keyboard lands in the menu it opened.
   * Whether focus is now in the panel.
   */
  private focusFirstInPanel(): boolean {
    const slot = this.renderRoot.querySelector('slot[name="content"]') as HTMLSlotElement | null;
    for (const el of slot?.assignedElements({ flatten: true }) ?? []) {
      // A menu knows its own rows, which sit inside each item's shadow root.
      const menu = el.matches('we-menu') ? el : el.querySelector('we-menu');
      if (menu && (menu as HTMLElement & { focusFirst?: () => boolean }).focusFirst?.()) return true;
      const first =
        (el.matches('we-menu-item, button, [tabindex]') ? el : null) ??
        el.querySelector('we-menu-item:not([disabled]), button, [tabindex]:not([tabindex="-1"])');
      if (first instanceof HTMLElement) {
        first.focus();
        return first.matches(':focus-within');
      }
    }
    return false;
  }

  private _onContextMenu = (e: MouseEvent) => {
    if (this.trigger !== 'context') return;
    e.preventDefault();
    // Already open when the menu key raised this: its keydown opened it, focus and all.
    if (this.open) return;
    /*
      Where the event comes on the button going down (Linux, macOS) the button is still held, and its
      release would land outside the panel just opened and light-dismiss it. So the panel opens once
      the button is up. Where it comes on the release (Windows) there is nothing held, and it opens now.
    */
    if (e.buttons) {
      window.addEventListener('pointerup', () => setTimeout(() => this.openAsMenu(false)), {
        once: true,
        capture: true,
      });
    } else this.openAsMenu(false);
  };

  private _onContextKey = (e: KeyboardEvent) => {
    if (this.trigger !== 'context') return;
    if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') {
      e.preventDefault();
      this.openAsMenu(true);
    }
  };

  private _onPressStart = (e: PointerEvent) => {
    if (this.trigger !== 'context' || e.pointerType !== 'touch') return;
    this.longPressed = false;
    this.pressX = e.clientX;
    this.pressY = e.clientY;
    clearTimeout(this.pressTimer);
    this.pressTimer = setTimeout(() => {
      this.pressTimer = undefined;
      this.longPressed = true;
      this.openAsMenu(false);
    }, LONG_PRESS_MS);
  };

  private _onPressMove = (e: PointerEvent) => {
    if (!this.pressTimer) return;
    if (Math.hypot(e.clientX - this.pressX, e.clientY - this.pressY) > LONG_PRESS_SLOP) this._onPressEnd();
  };

  private _onPressEnd = () => {
    clearTimeout(this.pressTimer);
    this.pressTimer = undefined;
  };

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
    clearTimeout(this.pressTimer);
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
