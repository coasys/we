/**
 * What `we-field` promises: the same pattern, size and seed draw the same picture; it holds still for
 * somebody who asked for less motion; it does no work while nobody can see it; and it only takes the
 * pointer when it is asked to. How it looks is checked by eye in a browser against the reference
 * screens — jsdom lays nothing out, so the field's box is stubbed here.
 */
import './field';

import { MOTION_ATTRIBUTE } from '@we/tokens';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Field, { FIELD_PATTERNS, type FieldPatternName, paintFor } from './field';

const PATTERNS = Object.keys(FIELD_PATTERNS) as FieldPatternName[];
const BOX = { x: 0, y: 0, left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400 };

async function mount(attrs: { pattern: FieldPatternName; seed?: number; interactive?: boolean }) {
  const parent = document.createElement('section');
  const el = document.createElement('we-field') as Field;
  el.pattern = attrs.pattern;
  if (attrs.seed !== undefined) el.seed = attrs.seed;
  el.interactive = attrs.interactive ?? false;
  parent.appendChild(el);
  document.body.appendChild(parent);
  await el.updateComplete;
  return el;
}

const paths = (el: Field) =>
  [...el.shadowRoot!.querySelectorAll('path')].map((p) => p.getAttribute('d') ?? '').join('|');

/** The component's own stylesheet as text: jsdom does not apply `:host` rules to the host. */
const ownCss = () => (Field.styles as { cssText?: string }[]).map((sheet) => sheet.cssText ?? '').join('\n');

let frames: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ ...BOX, toJSON: () => BOX } as DOMRect);
  // Frames are counted, never run: a test steps nothing it does not mean to.
  frames = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 1);
});

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.removeAttribute(MOTION_ATTRIBUTE);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('we-field', () => {
  it.each(PATTERNS)('draws %s the same way every time for the same size and seed', async (pattern) => {
    const a = await mount({ pattern });
    const b = await mount({ pattern });
    expect(paths(a).replace(/\|/g, '').length).toBeGreaterThan(0);
    expect(paths(a)).toBe(paths(b));
    const other = await mount({ pattern, seed: 4242 });
    expect(paths(other)).not.toBe(paths(a));
  });

  it('draws in an SVG hidden from assistive technology, its strokes the same width at any scale', async () => {
    const el = await mount({ pattern: 'filings' });
    const svg = el.shadowRoot!.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('viewBox')).toBe('0 0 600 400');
    for (const path of svg.querySelectorAll('path'))
      expect(path.getAttribute('vector-effect')).toBe('non-scaling-stroke');
  });

  it('paints from the field colour and the theme accent, never a fixed colour', () => {
    expect(paintFor({ tone: 1 })).toBe('currentColor');
    expect(paintFor({ tone: 1, accent: 1 })).toBe('var(--we-role-accent, currentColor)');
    expect(paintFor({ tone: 0.26 })).toBe('color-mix(in oklab, currentColor 26.0%, transparent)');
    expect(paintFor({ tone: 0.5, accent: 0.5 })).toContain('var(--we-role-accent, currentColor) 50.0%, currentColor');
  });

  it('under reduced motion draws one still frame, starts no loop, and redraws once per input', async () => {
    document.documentElement.setAttribute(MOTION_ATTRIBUTE, 'reduced');
    const el = await mount({ pattern: 'cycles', interactive: true });
    const still = paths(el);
    expect(still.replace(/\|/g, '').length).toBeGreaterThan(0);
    el.parentElement!.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 200 }));
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(paths(el)).not.toBe(still);
    expect(frames).not.toHaveBeenCalled();
  });

  it('does nothing while off-screen, and stops again when it leaves', async () => {
    let report: (visible: boolean) => void = () => {};
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
          report = (visible) => callback([{ isIntersecting: visible }]);
        }
        observe() {}
        disconnect() {}
      },
    );
    const cancelled = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {});
    const el = await mount({ pattern: 'network' });
    // Built and drawn at once, so a capture shows it, but not stepped.
    expect(paths(el).length).toBeGreaterThan(0);
    expect(frames).not.toHaveBeenCalled();
    report(true);
    expect(frames).toHaveBeenCalledTimes(1);
    report(false);
    expect(cancelled).toHaveBeenCalled();
    expect(el.hasAttribute('data-paused')).toBe(true);
  });

  it('takes no pointer events unless interactive, and is a labelled button when it is', async () => {
    expect(ownCss()).toMatch(/:host\s*{[^}]*pointer-events:\s*none/);
    expect(ownCss()).toMatch(/:host\(\[interactive\]\)\s*{[^}]*pointer-events:\s*auto/);
    const el = await mount({ pattern: 'play' });
    expect(el.hasAttribute('role')).toBe(false);
    expect(el.hasAttribute('tabindex')).toBe(false);
    el.interactive = true;
    await el.updateComplete;
    expect(el.hasAttribute('interactive')).toBe(true);
    expect(el.getAttribute('role')).toBe('button');
    expect(el.getAttribute('tabindex')).toBe('0');
    expect(el.getAttribute('aria-label')).toBe(FIELD_PATTERNS.play.label);
    el.interactive = false;
    await el.updateComplete;
    expect(el.hasAttribute('role')).toBe(false);
    expect(el.hasAttribute('aria-label')).toBe(false);
  });

  it('ignores clicks and keys while it is a backdrop', async () => {
    document.documentElement.setAttribute(MOTION_ATTRIBUTE, 'reduced');
    const el = await mount({ pattern: 'cycles' });
    const before = paths(el);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    el.dispatchEvent(new MouseEvent('click', { clientX: 300, clientY: 200, detail: 1 }));
    expect(paths(el)).toBe(before);
  });

  it('stops listening when it leaves the page', async () => {
    const removed = vi.spyOn(globalThis, 'removeEventListener');
    const el = await mount({ pattern: 'mend' });
    const surface = el.parentElement!;
    const fromSurface = vi.spyOn(surface, 'removeEventListener');
    el.remove();
    expect(removed).toHaveBeenCalledWith('pointerup', expect.any(Function));
    expect(fromSurface).toHaveBeenCalledWith('pointermove', expect.any(Function));
  });
});
