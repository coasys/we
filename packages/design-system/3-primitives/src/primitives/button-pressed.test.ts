/**
 * A button that is a switch: `pressed` is `aria-pressed`, and an ordinary button leaves the attribute off
 * (`aria-pressed="false"` on every button would announce each as a toggle that is off).
 *
 * A call's Transcript, Canvas and Interpretation buttons are switches for the panes of its page. Being
 * on also shows: the button rests on its variant's active fill, so the state is not colour of the glyph
 * alone.
 */
import './button';

import { afterEach, describe, expect, it } from 'vitest';

type Mounted = HTMLElement & { updateComplete: Promise<unknown>; pressed?: boolean };

const mount = async (props: Record<string, unknown> = {}): Promise<Mounted> => {
  const el = document.createElement('we-button') as Mounted;
  el.setAttribute('variant', 'ghost');
  Object.assign(el, props);
  el.textContent = 'Canvas';
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
};

const base = (el: Mounted) => el.shadowRoot!.querySelector('[part="base"]') as HTMLElement;

afterEach(() => document.body.replaceChildren());

describe('a button that is a switch', () => {
  it('is an ordinary button until it is given a pressed state', async () => {
    const el = await mount();
    expect(base(el).hasAttribute('aria-pressed')).toBe(false);
  });

  it('says whether it is on, and follows the property', async () => {
    const el = await mount({ pressed: true });
    expect(base(el).getAttribute('aria-pressed')).toBe('true');
    el.pressed = false;
    await el.updateComplete;
    expect(base(el).getAttribute('aria-pressed')).toBe('false');
    el.pressed = undefined;
    await el.updateComplete;
    expect(base(el).hasAttribute('aria-pressed')).toBe(false);
  });

  it('says it on a link-styled button too', async () => {
    const el = await mount({ pressed: true, href: '/space/s1' });
    expect(base(el).tagName).toBe('A');
    expect(base(el).getAttribute('aria-pressed')).toBe('true');
  });

  it('is drawn on the fill a press gives it only while it is on', async () => {
    const off = await mount({ pressed: false });
    const on = await mount({ pressed: true });
    const props = (el: Mounted) =>
      (el as unknown as { getInstanceProps: () => { bg?: string; hoverProps?: { bg?: string } } }).getInstanceProps();
    expect(props(off).bg).toBe('transparent');
    expect(props(on).bg).not.toBe('transparent');
    // And it keeps that fill under the pointer rather than falling back to the hover fill.
    expect(props(on).hoverProps?.bg).toBe(props(on).bg);
  });
});
