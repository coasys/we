/**
 * The wrapper that must not exist as a box.
 *
 * `we-tooltip` decorates a child with behaviour; it is not a region of its own. While it took a box
 * it took part in its parent's layout, and every consequence of that had to be paid for at the call
 * site: it became the flex item its child should have been, so a `we-badge` declaring
 * `flex-shrink: 0` was protected and the wrapper around it was not, and a tight row crushed the
 * badge anyway. That is the rule this file pins, along with the two things a missing box takes away
 * — geometry to position against, and the meaning of a geometry prop written on the host.
 *
 * The same decision `we-draggable` made, and the docblock there states the general form.
 */
import './text';

import { describe, expect, it, vi } from 'vitest';

import { boxlessLayoutProps } from '../shared/boxless';
import Tooltip from './tooltip';

const css = () => (Tooltip as unknown as { styles: { cssText: string }[] }).styles.map((s) => s.cssText).join('\n');

const mount = async (props: Record<string, unknown> = {}, inner = '<we-badge>x</we-badge>') => {
  const el = document.createElement('we-tooltip') as HTMLElement & {
    updateComplete: Promise<unknown>;
    open: boolean;
  };
  Object.assign(el, props);
  el.innerHTML = inner;
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
};

/**
 * A tooltip never takes the pointer, which is a fact about the CONTROL it describes.
 *
 * It used to become `pointer-events: auto` once open — the pattern for a bubble holding something
 * to interact with, a link or a button. This one holds a string, so that bought nothing and cost
 * the thing underneath: hover a control, the bubble appears across part of it, and the click that
 * follows lands on the bubble. Found on a comment's fold, where the target is a tall column and the
 * press simply did not arrive.
 */
describe('the box it does not take', () => {
  it('wraps a sentence but never a phrase', () => {
    /*
      A tooltip is usually a phrase and `nowrap` was right for it — folding "Delete this reply" onto
      two lines is worse than being wide. It stopped being right when the bubble started carrying a
      sentence: a signal type says what a community means by it, and unwrapped that is one line as
      wide as the description, which in a 320px panel is a tooltip wider than the app.

      The cap does the deciding rather than a prop: `max-content` still shrink-wraps a phrase, and
      the width only bites past the cap.
    */
    expect(css()).toContain('white-space: normal');
    expect(css()).toContain('width: max-content');
    expect(css()).toMatch(/max-width: var\(--we-tooltip-max-width/);
    // And a single token longer than the column — a URL, a DID — breaks rather than pushing past it.
    expect(css()).toContain('overflow-wrap: anywhere');
  });
  it("rounds its corners no further than 12px under a theme's pill controls", () => {
    // A pill radius made a bubble holding a list of people an oval.
    expect(css()).toContain(
      'border-radius: var(--we-theme-tooltip-radius, min(var(--we-theme-control-radius, 4px), var(--we-radius-500, 12px)))',
    );
  });
  it('never takes the pointer, open or closed', () => {
    expect(css()).toContain('pointer-events: none');
    // The open rule must not undo it. Read as the block rather than as a substring of the whole
    // sheet, since the note explaining this names the value it removed.
    const open = /:host\(\[open\]\) \[part='tooltip'\] \{([^}]*)\}/.exec(css());
    expect(open, 'no :host([open]) rule for the bubble').toBeTruthy();
    expect(open![1]).not.toContain('pointer-events');
  });
  it('generates none, so its child is the flex item', () => {
    expect(css()).toContain('display: var(--we-tooltip-host-display, contents)');
  });

  it('and neither does the trigger, or the box would only move down a level', () => {
    /*
      `display: contents` on the host alone is not enough: the shadow root's trigger span would then
      become the flex item instead, and the child would be laid out against *that*. Both have to go.
    */
    expect(css()).toMatch(/\[part='trigger'\][^}]*display:\s*contents/);
  });
});

describe('what the missing box takes away', () => {
  it('positions against the slotted child, which is the thing on screen', async () => {
    /*
      A boxless element has no rectangle: `getBoundingClientRect` collapses to zero at the origin,
      which would put every tooltip in the top-left corner. The child is what a reader is pointing
      at, so the child is what the bubble points at.
    */
    const el = await mount({ content: 'hello' });
    const anchor = (el as unknown as { anchorEl: HTMLElement }).anchorEl;
    expect(anchor.tagName.toLowerCase()).toBe('we-badge');
  });

  it('sees through the renderer wrapper, which is boxless for the same reason this is', async () => {
    /*
      THE regression, and the one the first version of this file could not have caught: it mounted
      the child directly, and the app does not. The schema renderer wraps every node in a
      `display: contents` div, so `assignedElements` hands back a wrapper with no box — and taking
      it at face value put every tooltip in the app's top-left corner while this suite stayed green.

      `we-sortable._resolveItem` sees through the same wrappers, and its docblock is where the
      behaviour is written down.
    */
    const el = await mount({ content: 'hello' }, '<div style="display: contents"><we-badge>x</we-badge></div>');
    const anchor = (el as unknown as { anchorEl: HTMLElement }).anchorEl;
    expect(anchor.tagName.toLowerCase()).toBe('we-badge');
  });

  it('descends more than one wrapper deep', async () => {
    // Nothing says the renderer wraps exactly once — a node with `styles` gets another.
    const el = await mount(
      { content: 'hello' },
      '<div style="display: contents"><div style="display: contents"><we-badge>x</we-badge></div></div>',
    );
    expect((el as unknown as { anchorEl: HTMLElement }).anchorEl.tagName.toLowerCase()).toBe('we-badge');
  });

  it('falls back to itself rather than throwing when it wraps nothing', async () => {
    const el = await mount({ content: 'hello' }, '');
    expect((el as unknown as { anchorEl: HTMLElement }).anchorEl).toBe(el);
  });

  it('says so when somebody writes a geometry prop on it', async () => {
    /*
      The one silent failure the change introduces, and the reason it does not stay silent. Before
      this was boxless the wrapper *was* the flex item, so putting a width on it was correct — the
      sidebar header did exactly that. Anything written in that period is now inert, and nothing
      else would report it.
    */
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount({ content: 'hello', width: '80px', flex: '0 0 auto' });
    expect(warn).toHaveBeenCalled();
    const said = warn.mock.calls.flat().join(' ');
    expect(said).toContain('width');
    expect(said).toContain('flex');
    warn.mockRestore();
  });

  it('stays quiet about props that still work through the child', async () => {
    // Behaviour, not geometry: a click reaches the child either way, and `content` is the API.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount({ content: 'hello', placement: 'right' });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('which props need a box', () => {
  it('counts geometry and painting, not behaviour', () => {
    expect(boxlessLayoutProps({ width: '10px', flexShrink: '0', bg: 'surface' })).toEqual([
      'width',
      'flexShrink',
      'bg',
    ]);
    expect(boxlessLayoutProps({ placement: 'top', content: 'hi', cursor: 'pointer' })).toEqual([]);
  });

  it('ignores a prop that is present but empty, which is how an unset one arrives', () => {
    expect(boxlessLayoutProps({ width: '', height: undefined, flex: null })).toEqual([]);
  });
});

describe('hover', () => {
  it('listens on the pair that bubbles, since the host is not on an enter/leave path it can rely on', async () => {
    const el = await mount({ content: 'hello' });
    const badge = el.querySelector('we-badge')!;

    // Over the child, from outside — the host sees it because mouseover bubbles.
    badge.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));
    expect(el.open).toBe(true);

    badge.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    expect(el.open).toBe(false);
  });

  it('stays shut, without throwing, while its words have not arrived', async () => {
    // A template binds content to a value that may be missing; the property then holds undefined.
    const el = (await mount({ content: undefined }, '<we-badge></we-badge>')) as Awaited<ReturnType<typeof mount>> & {
      show: () => void;
    };
    // Called directly: an error in an event listener is reported, not thrown to the dispatcher.
    expect(() => el.show()).not.toThrow();
    expect(el.open).toBe(false);
  });

  it('closes when its words empty while it is shown, and stays shut on the next hover', async () => {
    // A rail tile's name, given up as the rail opens with the name beside it, under the pointer.
    const el = (await mount({ content: 'Cartography Club' })) as Awaited<ReturnType<typeof mount>> & {
      content: string;
    };
    const badge = el.querySelector('we-badge')!;
    badge.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));
    expect(el.open).toBe(true);

    el.content = '';
    await el.updateComplete;
    expect(el.open).toBe(false);

    badge.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    badge.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));
    expect(el.open).toBe(false);
  });

  it('ignores a crossing between the trigger own children', async () => {
    /*
      The cost of bubbling events, and the well-worn answer: moving from a label to an icon inside
      the same trigger fires `mouseout` then `mouseover`, which would flicker the bubble closed and
      open again on every internal boundary.
    */
    const el = await mount({ content: 'hello' }, '<we-badge><span id="a">a</span><span id="b">b</span></we-badge>');
    const a = el.querySelector('#a')!;
    const b = el.querySelector('#b')!;

    a.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));
    expect(el.open).toBe(true);

    a.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: b }));
    expect(el.open).toBe(true);
  });
});

describe('what counts as something to say', () => {
  const hover = (el: HTMLElement) =>
    el
      .querySelector('we-badge')!
      .dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));

  it('opens on slotted content whose words a primitive draws in its own shadow root', async () => {
    /*
      A sentence given to `we-text` as `text` is drawn in its shadow root, so the light DOM holds no
      text at all. This is the shape a schema hovercard has, and it read as empty.
    */
    const el = await mount({}, '<we-badge>x</we-badge><div slot="content"><we-text></we-text></div>');
    const text = el.querySelector('we-text') as HTMLElement & { text: string; updateComplete: Promise<unknown> };
    text.text = 'Interpreted from the conversation';
    await text.updateComplete;

    hover(el);
    expect(el.open).toBe(true);
  });

  it('still stays shut over slotted content that shows nothing', async () => {
    const el = await mount({}, '<we-badge>x</we-badge><div slot="content"><we-text></we-text></div>');
    await (el.querySelector('we-text') as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;

    hover(el);
    expect(el.open).toBe(false);
  });
});

describe('pressing the trigger', () => {
  const hover = (el: HTMLElement) =>
    el
      .querySelector('we-badge')!
      .dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));

  it('closes the bubble, so a dialog the press opens is not left under it', async () => {
    const el = await mount({ content: 'New shape' });
    hover(el);
    expect(el.open).toBe(true);
    el.querySelector('we-badge')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(el.open).toBe(false);
  });

  it('closes on the press itself, before any click', async () => {
    const el = await mount({ content: 'Edit this view' });
    hover(el);
    el.querySelector('we-badge')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(el.open).toBe(false);
  });
});

/**
 * Floating UI answers in viewport pixels and the bubble takes them as `left`/`top`; a CSS `zoom` on an
 * ancestor scales both, so inside the Coasys sidebar (77%) every bubble landed short of its trigger.
 * The bubble carries the reciprocal so its effective zoom is 1.
 */
describe('under a zoomed ancestor', () => {
  const bubble = (el: HTMLElement) => el.shadowRoot!.querySelector<HTMLElement>("[part='tooltip']")!;
  const inside = async (zoom: string[]) => {
    // The first entry is the outermost ancestor.
    let parent: HTMLElement = document.body;
    for (const value of zoom) {
      const wrap = document.createElement('div');
      wrap.style.setProperty('zoom', value);
      parent.appendChild(wrap);
      parent = wrap;
    }
    const el = document.createElement('we-tooltip') as HTMLElement & {
      updateComplete: Promise<unknown>;
      open: boolean;
    };
    el.setAttribute('content', 'Edit Social DNA');
    el.innerHTML = '<we-badge>x</we-badge>';
    parent.appendChild(el);
    await el.updateComplete;
    el.open = true;
    await el.updateComplete;
    return el;
  };

  it('draws the bubble at the reciprocal, so its effective zoom is 1', async () => {
    const el = await inside(['0.77']);
    expect(parseFloat(bubble(el).style.zoom)).toBeCloseTo(1 / 0.77, 3);
  });

  it('multiplies nested zooms, and reads a percentage', async () => {
    const el = await inside(['50%', '0.5']);
    expect(parseFloat(bubble(el).style.zoom)).toBeCloseTo(4, 3);
  });

  it('sets nothing where nothing is zoomed', async () => {
    const el = await inside([]);
    expect(bubble(el).style.zoom).toBe('');
  });

  it('follows the slot a tooltip is assigned to, so a zoom inside the host counts too', async () => {
    // Zoom 2 on the outer host and 0.5 on the container around its slot: the tooltip draws at 1, so
    // its bubble needs no compensation. Walking light-tree parents alone counted only the 2.
    const host = document.createElement('div');
    host.style.setProperty('zoom', '2');
    const root = host.attachShadow({ mode: 'open' });
    const container = document.createElement('div');
    container.style.setProperty('zoom', '0.5');
    container.appendChild(document.createElement('slot'));
    root.appendChild(container);
    document.body.appendChild(host);
    const el = document.createElement('we-tooltip') as HTMLElement & {
      updateComplete: Promise<unknown>;
      open: boolean;
    };
    el.setAttribute('content', 'Edit Social DNA');
    el.innerHTML = '<we-badge>x</we-badge>';
    host.appendChild(el);
    await el.updateComplete;
    el.open = true;
    await el.updateComplete;
    expect(bubble(el).style.zoom).toBe('');
  });
});
