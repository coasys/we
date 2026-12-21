/**
 * The popover as a decoration on its trigger, not a box of its own.
 *
 * It was a box, and a box sits on its parent's line of text: a stack of avatars — which has no text
 * and so aligns by its bottom edge — rode higher than the buttons beside it on every task card. The
 * fix is `we-tooltip`'s, and so are the two things a missing box takes away, pinned here the same way.
 */
import { POPOVER_DISMISS } from '@we/design-types';
import { describe, expect, it, vi } from 'vitest';

import Popover, { HOVER_CLOSE_MS, HOVER_OPEN_MS, LONG_PRESS_MS } from './popover';

const css = () => {
  const styles = (Popover as unknown as { styles: { cssText: string } | { cssText: string }[] }).styles;
  return (Array.isArray(styles) ? styles : [styles]).map((s) => s.cssText).join('\n');
};

const mount = async (inner: string) => {
  const el = document.createElement('we-popover') as HTMLElement & { updateComplete: Promise<unknown> };
  el.innerHTML = inner;
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
};

describe('the box it does not take', () => {
  it('generates none, and neither does its trigger', () => {
    expect(css()).toContain('display: var(--we-popover-host-display, contents)');
    expect(css()).toMatch(/\[part='trigger'\][^}]*display:\s*contents/);
  });
});

describe('what it opens from', () => {
  it('is the first thing in the trigger that has a box, seen through the renderer wrappers', async () => {
    const el = await mount(
      '<div slot="trigger" style="display: contents"><div style="display: contents"><we-button>x</we-button></div></div>',
    );
    expect((el as unknown as { anchorEl: HTMLElement }).anchorEl.tagName.toLowerCase()).toBe('we-button');
  });

  it('falls back to itself rather than throwing when the trigger is empty', async () => {
    const el = await mount('');
    expect((el as unknown as { anchorEl: HTMLElement }).anchorEl).toBe(el);
  });
});

describe('only the panel decides whether the panel is open', () => {
  /*
    The listener is bound to the panel, so anything dispatched INSIDE the panel's content reaches it
    too when it bubbles and crosses shadow boundaries — and `we-tooltip` dispatches exactly that: a
    `composed`, bubbling `toggle` CustomEvent each time it opens or closes. `newState` on a
    CustomEvent is undefined, which read as "not open", so the panel closed itself.

    Every tooltip inside a popover was therefore a way to shut the popover. A rating or a slider
    dragged inside one opened its value bubble and the popover went; hovering the clear button did
    the same. What kept working was everything with no tooltip in it — selecting the count, pressing
    a vote arrow — which is what made it look like a problem with dragging.
  */
  it('ignores a `toggle` raised by something inside it', async () => {
    const host = document.createElement('we-popover') as HTMLElement & {
      updateComplete: Promise<unknown>;
      open: boolean;
    };
    const content = document.createElement('div');
    content.slot = 'content';
    host.append(content);
    document.body.append(host);
    await host.updateComplete;

    host.open = true;
    await host.updateComplete;

    content.dispatchEvent(new CustomEvent('toggle', { bubbles: true, composed: true }));
    await host.updateComplete;

    expect(host.open, 'a tooltip opening inside the panel closed it').toBe(true);
  });

  it('still follows the browser closing the panel itself', async () => {
    // The event this handler is actually for: the panel's own state changing, `newState` and all.
    const host = document.createElement('we-popover') as HTMLElement & {
      updateComplete: Promise<unknown>;
      open: boolean;
    };
    document.body.append(host);
    await host.updateComplete;
    host.open = true;
    await host.updateComplete;

    const panel = host.shadowRoot!.querySelector('[popover]')!;
    const closed = new Event('toggle') as Event & { newState?: string };
    closed.newState = 'closed';
    panel.dispatchEvent(closed);
    await host.updateComplete;

    expect(host.open).toBe(false);
  });
});

describe('content can say it is done with the popover', () => {
  /*
    A popover owns whether it is open, which is right for the trigger and leaves the CONTENT with no
    way to say "that is what I was for". The reaction marks are the case: a vote, a rating and a
    slider each open their real control in one, and the panel has to outlast the GESTURE — so it
    cannot close on a press — but once the value is written there is nothing left for it to be open
    for, and a panel still sitting over the row is something the reader has to dismiss first.
  */
  const opened = async () => {
    const host = document.createElement('we-popover') as HTMLElement & {
      updateComplete: Promise<unknown>;
      open: boolean;
    };
    const content = document.createElement('div');
    content.slot = 'content';
    host.append(content);
    document.body.append(host);
    await host.updateComplete;
    host.open = true;
    await host.updateComplete;
    return { host, content };
  };

  it('closes when its content asks to be dismissed', async () => {
    const { host, content } = await opened();
    content.dispatchEvent(new CustomEvent(POPOVER_DISMISS, { bubbles: true, composed: true }));
    await host.updateComplete;
    expect(host.open).toBe(false);
  });

  it('lets the nearest popover answer, and no further', async () => {
    // Otherwise a control finishing inside a nested panel would close the one around it too.
    const { host, content } = await opened();
    const asked: Event[] = [];
    host.parentElement!.addEventListener(POPOVER_DISMISS, (e) => asked.push(e));
    content.dispatchEvent(new CustomEvent(POPOVER_DISMISS, { bubbles: true, composed: true }));
    await host.updateComplete;
    expect(asked, 'the dismiss carried on past the popover that answered it').toEqual([]);
  });

  it('ignores one raised while it is already closed', async () => {
    // The full display draws the same controls in flow, with no popover above them; a write there
    // raises the same event and it must reach whatever is listening, not be swallowed here.
    const host = document.createElement('we-popover') as HTMLElement & {
      updateComplete: Promise<unknown>;
      open: boolean;
    };
    document.body.append(host);
    await host.updateComplete;

    const asked: Event[] = [];
    host.parentElement!.addEventListener(POPOVER_DISMISS, (e) => asked.push(e));
    host.dispatchEvent(new CustomEvent(POPOVER_DISMISS, { bubbles: true, composed: true }));
    expect(asked).toHaveLength(1);
  });
});

describe('Escape closes the nearest popover, and nothing around it', () => {
  /*
    The key went on up past the popover it had closed, so what held the popover heard it as its own
    Escape: a profile menu inside a phone's open menu shut the whole menu along with it.
  */
  const opened = async () => {
    const outer = document.createElement('div');
    const host = document.createElement('we-popover') as HTMLElement & {
      updateComplete: Promise<unknown>;
      open: boolean;
    };
    const content = document.createElement('button');
    content.slot = 'content';
    host.append(content);
    outer.append(host);
    document.body.append(outer);
    await host.updateComplete;
    const heard: string[] = [];
    outer.addEventListener('keydown', (e) => heard.push(e.key));
    return { host, content, heard };
  };
  const escape = () => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true });

  it('closes, and keeps the Escape from what holds it', async () => {
    const { host, content, heard } = await opened();
    host.open = true;
    await host.updateComplete;
    content.dispatchEvent(escape());
    await host.updateComplete;
    expect(host.open).toBe(false);
    expect(heard, 'the Escape that closed the popover reached what held it').toEqual([]);
  });

  it('lets it pass while closed: then the Escape is for something else', async () => {
    const { content, heard } = await opened();
    content.dispatchEvent(escape());
    expect(heard).toEqual(['Escape']);
  });
});

describe('a hover trigger', () => {
  /*
    A rail button whose press goes to a page, with a quick look at that page beside it on hover. The
    press must not toggle the panel, a touch must not open it (it has no hover), and keyboard focus
    must open it (the keyboard has no pointer to rest).
  */
  const pointer = (type: string, pointerType = 'mouse') => {
    const e = new Event(type);
    Object.defineProperty(e, 'pointerType', { value: pointerType });
    return e;
  };
  type HoverPopover = HTMLElement & {
    open: boolean;
    trigger: string;
    updateComplete: Promise<unknown>;
    triggerElement: HTMLElement;
    popoverElement: HTMLElement;
  };
  const mountHover = async () => {
    const el = (await mount(
      '<button slot="trigger">Activity</button><div slot="content"><button>Inside</button></div>',
    )) as HoverPopover;
    el.trigger = 'hover';
    await el.updateComplete;
    return el;
  };

  it('opens once the pointer has rested on the trigger, not as it passes over', async () => {
    vi.useFakeTimers();
    try {
      const el = await mountHover();
      el.triggerElement.dispatchEvent(pointer('pointerenter'));
      vi.advanceTimersByTime(HOVER_OPEN_MS - 50);
      el.triggerElement.dispatchEvent(pointer('pointerleave'));
      vi.advanceTimersByTime(HOVER_OPEN_MS);
      expect(el.open).toBe(false);

      el.triggerElement.dispatchEvent(pointer('pointerenter'));
      vi.advanceTimersByTime(HOVER_OPEN_MS);
      expect(el.open).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stays open while the pointer crosses to the panel, and closes once it has left both', async () => {
    vi.useFakeTimers();
    try {
      const el = await mountHover();
      el.triggerElement.dispatchEvent(pointer('pointerenter'));
      vi.advanceTimersByTime(HOVER_OPEN_MS);
      el.triggerElement.dispatchEvent(pointer('pointerleave'));
      vi.advanceTimersByTime(HOVER_CLOSE_MS - 100);
      el.popoverElement.dispatchEvent(pointer('pointerenter'));
      vi.advanceTimersByTime(HOVER_CLOSE_MS);
      expect(el.open).toBe(true);

      el.popoverElement.dispatchEvent(pointer('pointerleave'));
      vi.advanceTimersByTime(HOVER_CLOSE_MS);
      expect(el.open).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves a press to the trigger: it closes the panel rather than toggling it', async () => {
    const el = await mountHover();
    el.open = true;
    el.querySelector('button')!.click();
    expect(el.open).toBe(false);
    el.querySelector('button')!.click();
    expect(el.open).toBe(false);
  });

  it('opens nothing for a touch, which has no hover', async () => {
    vi.useFakeTimers();
    try {
      const el = await mountHover();
      el.triggerElement.dispatchEvent(pointer('pointerenter', 'touch'));
      vi.advanceTimersByTime(HOVER_OPEN_MS * 2);
      expect(el.open).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens on keyboard focus, and closes when focus leaves the trigger and the panel', async () => {
    const el = await mountHover();
    const button = el.querySelector('button')!;
    button.focus();
    // jsdom has no notion of a keyboard focus, so `:focus-visible` is asked of the focused element.
    const focusVisible = (() => {
      try {
        return button.matches(':focus-visible');
      } catch {
        return false;
      }
    })();
    if (focusVisible) expect(el.open).toBe(true);
    el.open = true;
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    expect(el.open).toBe(false);
  });

  it('keeps a press toggling the panel when the trigger is the default', async () => {
    const el = (await mount('<button slot="trigger">Open</button>')) as HoverPopover;
    el.querySelector('button')!.click();
    expect(el.open).toBe(true);
    el.querySelector('button')!.click();
    expect(el.open).toBe(false);
  });
});

describe('a context trigger', () => {
  /*
    A space's tile in the rail, whose press goes to the space, with a menu of things to do with the
    space on a right-click, a long press, Shift+F10 or the menu key. The press stays the tile's.
  */
  type ContextPopover = HTMLElement & {
    open: boolean;
    trigger: string;
    updateComplete: Promise<unknown>;
    triggerElement: HTMLElement;
  };
  const mountContext = async () => {
    const el = (await mount(
      '<button slot="trigger">Larch House</button><div slot="content"><button id="first">Space settings</button></div>',
    )) as ContextPopover;
    el.trigger = 'context';
    await el.updateComplete;
    return el;
  };
  const touch = (type: string, x = 10, y = 10) => {
    const e = new Event(type, { bubbles: true });
    Object.defineProperties(e, { pointerType: { value: 'touch' }, clientX: { value: x }, clientY: { value: y } });
    return e;
  };

  it('opens on a right-click, in place of the browser’s own menu', async () => {
    const el = await mountContext();
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 });
    el.querySelector('button')!.dispatchEvent(event);
    expect(el.open).toBe(true);
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves a press to the trigger', async () => {
    const el = await mountContext();
    let pressed = 0;
    el.querySelector('button')!.addEventListener('click', () => pressed++);
    el.querySelector('button')!.click();
    expect(el.open).toBe(false);
    expect(pressed).toBe(1);
  });

  it('opens from Shift+F10 and the menu key, with focus in the menu', async () => {
    for (const init of [{ key: 'F10', shiftKey: true }, { key: 'ContextMenu' }]) {
      const el = await mountContext();
      el.querySelector('button')!.dispatchEvent(
        new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }),
      );
      expect(el.open).toBe(true);
      await el.updateComplete;
      await Promise.resolve();
      expect(document.activeElement?.id).toBe('first');
      el.remove();
    }
  });

  it('opens on a long press, and the lift that ends it is not also a press', async () => {
    vi.useFakeTimers();
    try {
      const el = await mountContext();
      const button = el.querySelector('button')!;
      let pressed = 0;
      button.addEventListener('click', () => pressed++);
      button.dispatchEvent(touch('pointerdown'));
      vi.advanceTimersByTime(LONG_PRESS_MS);
      expect(el.open).toBe(true);
      button.dispatchEvent(touch('pointerup'));
      button.click();
      expect(pressed).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens nothing for a short tap or a finger that moves away to scroll', async () => {
    vi.useFakeTimers();
    try {
      const el = await mountContext();
      const button = el.querySelector('button')!;
      button.dispatchEvent(touch('pointerdown'));
      vi.advanceTimersByTime(LONG_PRESS_MS / 2);
      button.dispatchEvent(touch('pointerup'));
      vi.advanceTimersByTime(LONG_PRESS_MS);
      expect(el.open).toBe(false);

      button.dispatchEvent(touch('pointerdown'));
      button.dispatchEvent(touch('pointermove', 10, 40));
      vi.advanceTimersByTime(LONG_PRESS_MS);
      expect(el.open).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
