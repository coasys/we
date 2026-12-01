/**
 * The popover as a decoration on its trigger, not a box of its own.
 *
 * It was a box, and a box sits on its parent's line of text: a stack of avatars — which has no text
 * and so aligns by its bottom edge — rode higher than the buttons beside it on every task card. The
 * fix is `we-tooltip`'s, and so are the two things a missing box takes away, pinned here the same way.
 */
import { POPOVER_DISMISS } from '@we/design-types';
import { describe, expect, it } from 'vitest';

import { getStaticDSStyles } from '../shared/helpers';
import Popover from './popover';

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

  it('says so in the variable the design-system sheet reads, whose own fallback is a box', () => {
    // That sheet is adopted after the component's and wins the tie, so a fallback alone loses.
    expect(getStaticDSStyles('popover')).toContain('display: var(--we-popover-host-display, flex)');
    expect(css()).toMatch(/--we-popover-host-display:\s*contents/);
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

describe('open can live outside it', () => {
  /*
    A panel with two openers — its trigger, and a menu line elsewhere that cannot reach the popover —
    keeps `open` in a store. That needs the popover to say when it opened or closed ITSELF, or the
    store goes on saying open over a panel a click outside has already closed, and the next press
    of the × or the menu line does nothing. And it must say nothing when the store set it, or the
    store hears its own write back as a choice.
  */
  const mount = async () => {
    const host = document.createElement('we-popover') as HTMLElement & {
      updateComplete: Promise<unknown>;
      open: boolean;
    };
    const trigger = document.createElement('button');
    trigger.slot = 'trigger';
    host.append(trigger);
    document.body.append(host);
    await host.updateComplete;
    const heard: boolean[] = [];
    host.addEventListener('openchange', (e) => heard.push((e as CustomEvent<{ open: boolean }>).detail.open));
    return { host, trigger, heard };
  };

  it('says so when its trigger opens and closes it', async () => {
    const { host, trigger, heard } = await mount();
    trigger.click();
    await host.updateComplete;
    trigger.click();
    await host.updateComplete;
    expect(heard).toEqual([true, false]);
  });

  it('says so when Escape, the browser or its content closes it', async () => {
    const { host, heard } = await mount();
    const panel = host.shadowRoot!.querySelector('[popover]')!;

    host.open = true;
    await host.updateComplete;
    host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await host.updateComplete;

    host.open = true;
    await host.updateComplete;
    const closed = new Event('toggle') as Event & { newState?: string };
    closed.newState = 'closed';
    panel.dispatchEvent(closed);
    await host.updateComplete;

    host.open = true;
    await host.updateComplete;
    panel.dispatchEvent(new CustomEvent(POPOVER_DISMISS, { bubbles: true, composed: true }));
    await host.updateComplete;

    expect(heard).toEqual([false, false, false]);
  });

  it('says nothing when `open` is set from outside, nor when the browser follows that', async () => {
    const { host, heard } = await mount();
    const panel = host.shadowRoot!.querySelector('[popover]')!;
    host.open = true;
    await host.updateComplete;
    const opened = new Event('toggle') as Event & { newState?: string };
    opened.newState = 'open';
    panel.dispatchEvent(opened);
    host.open = false;
    await host.updateComplete;
    expect(heard).toEqual([]);
  });

  it('does not bubble, so a popover inside another is not mistaken for it', async () => {
    const { host } = await mount();
    const above: Event[] = [];
    host.parentElement!.addEventListener('openchange', (e) => above.push(e));
    host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    host.open = true;
    await host.updateComplete;
    host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(above).toEqual([]);
  });
});
