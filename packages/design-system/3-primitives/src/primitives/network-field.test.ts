/**
 * What `we-network-field` promises the page in front of it: that it never takes the pointer, and that
 * it holds still for somebody who asked for less motion. Its look is a canvas, which jsdom cannot
 * draw, so the look is checked by eye in a browser; these are the parts that matter when wrong.
 */
import './network-field';

import { MOTION_ATTRIBUTE } from '@we/tokens';
import { afterEach, describe, expect, it, vi } from 'vitest';

import NetworkField from './network-field';

async function mount(pulse = false) {
  const el = document.createElement('we-network-field') as NetworkField;
  el.pulse = pulse;
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}

/** The component's own stylesheet as text: jsdom does not apply `:host` rules to the host. */
const ownCss = () => (NetworkField.styles as { cssText?: string }[]).map((sheet) => sheet.cssText ?? '').join('\n');

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.removeAttribute(MOTION_ATTRIBUTE);
  vi.restoreAllMocks();
});

describe('we-network-field', () => {
  it('draws on one canvas, hidden from assistive technology', async () => {
    const el = await mount();
    const canvas = el.shadowRoot!.querySelectorAll('canvas');
    expect(canvas).toHaveLength(1);
    expect(canvas[0].getAttribute('aria-hidden')).toBe('true');
  });

  it('never takes the pointer from what is in front of it', () => {
    expect(ownCss()).toMatch(/:host\s*{[^}]*pointer-events:\s*none/);
  });

  it('schedules no animation at all when the app asks for less motion', async () => {
    document.documentElement.setAttribute(MOTION_ATTRIBUTE, 'reduced');
    const frames = vi.spyOn(globalThis, 'requestAnimationFrame');
    const el = await mount(true);
    globalThis.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: 10 }));
    el.pulse = false;
    await el.updateComplete;
    el.pulse = true;
    await el.updateComplete;
    expect(frames).not.toHaveBeenCalled();
  });

  it('stops listening to the window when it leaves the page', async () => {
    const removed = vi.spyOn(globalThis, 'removeEventListener');
    const el = await mount();
    el.remove();
    expect(removed).toHaveBeenCalledWith('pointermove', expect.any(Function));
  });
});
