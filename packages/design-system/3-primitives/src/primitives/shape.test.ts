/**
 * What `we-shape` promises: it draws the marks it is given and nothing else, in the theme's colours,
 * scaled to its box, and it is an image only when it says what it shows.
 */
import './shape';

import { afterEach, describe, expect, it } from 'vitest';

import Shape, { markKind, type ShapeMark } from './shape';

async function mount(props: { marks: ShapeMark[]; viewBox?: string; fit?: Shape['fit']; label?: string }) {
  const el = document.createElement('we-shape') as Shape;
  el.marks = props.marks;
  if (props.viewBox) el.viewBox = props.viewBox;
  if (props.fit) el.fit = props.fit;
  if (props.label) el.label = props.label;
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}

const svgOf = (el: Shape) => el.shadowRoot!.querySelector('svg')!;

afterEach(() => document.body.replaceChildren());

describe('we-shape', () => {
  it('draws a circle, a rectangle and a path from what each carries', async () => {
    const el = await mount({
      marks: [{ cx: 50, cy: 50, r: 48 }, { x: 10, y: 10, width: 20, height: 30, rx: 2 }, { d: 'M0 0 L100 100' }],
    });
    expect([...svgOf(el).children].map((c) => c.tagName.toLowerCase())).toEqual(['circle', 'rect', 'path']);
    expect(svgOf(el).querySelector('circle')!.getAttribute('r')).toBe('48');
    expect(svgOf(el).querySelector('rect')!.getAttribute('height')).toBe('30');
  });

  it('refuses path data that is not path data, and marks that are nothing', async () => {
    const el = await mount({ marks: [{ d: 'M0 0 L10 10"/><script>' }, { fill: 'accent' }, { d: '' }] });
    expect(svgOf(el).children).toHaveLength(0);
    expect(markKind({ d: 'M 1e2,3 l-4 5 z' })).toBe('path');
  });

  it('resolves colours as every colour prop does, and fills with its own colour by default', async () => {
    const el = await mount({
      marks: [
        { r: 4, cx: 50, cy: 50 },
        { r: 48, cx: 50, cy: 50, stroke: 'text', strokeWidth: 4 },
        { r: 2, fill: 'blue-500' },
      ],
    });
    const [plain, ring, scaled] = [...svgOf(el).children];
    // Its own colour, else `text`: not currentColor, which is what it inherits now that it has no colour of its own.
    expect(plain.getAttribute('fill')).toBe(
      'var(--we-shape-color, var(--we-shape-sized-text, var(--we-theme-shape-text, var(--we-role-text))))',
    );
    expect(ring.getAttribute('fill')).toBe('none');
    expect(ring.getAttribute('stroke')).toBe('var(--we-role-text)');
    expect(ring.getAttribute('stroke-width')).toBe('4');
    expect(scaled.getAttribute('fill')).toBe('var(--we-color-blue-500)');
  });

  it('punches holes with evenodd, for a letter with a counter', async () => {
    const el = await mount({ marks: [{ d: 'M0 0H10V10H0Z M3 3H7V7H3Z', fillRule: 'evenodd' }] });
    expect(svgOf(el).querySelector('path')!.getAttribute('fill-rule')).toBe('evenodd');
  });

  it('scales to its box: contain by default, cover and stretch on request', async () => {
    const el = await mount({ marks: [{ r: 1 }], viewBox: '0 0 300 40' });
    expect(svgOf(el).getAttribute('viewBox')).toBe('0 0 300 40');
    expect(svgOf(el).getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
    el.fit = 'stretch';
    await el.updateComplete;
    expect(svgOf(el).getAttribute('preserveAspectRatio')).toBe('none');
    el.viewBox = 'not a box';
    await el.updateComplete;
    expect(svgOf(el).getAttribute('viewBox')).toBe('0 0 100 100');
  });

  it('is an image only when it says what it shows', async () => {
    const decorative = await mount({ marks: [{ r: 1 }] });
    expect(svgOf(decorative).getAttribute('aria-hidden')).toBe('true');
    const named = await mount({ marks: [{ r: 1 }], label: 'Made by Ana' });
    expect(svgOf(named).getAttribute('role')).toBe('img');
    expect(svgOf(named).getAttribute('aria-label')).toBe('Made by Ana');
  });
});
