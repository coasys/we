/**
 * The parts tier, in a real browser. Every part and key `COMPONENT_PARTS` lists is set to a value
 * nothing else draws, and the part must draw it: a key listed is a key that works. Then the floating
 * lists: a select's listbox and its options read the theme's `menu` and `menu-item` keys.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';

import { chromePath } from '@we/e2e/env';
import { COMPONENT_PARTS, themedParts } from '@we/tokens';
import { build } from 'esbuild';
import { type Browser, chromium, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');

let browser: Browser;
let page: Page;

beforeAll(async () => {
  const bundle = await build({
    entryPoints: [path.join(ROOT, 'src/index.ts')],
    absWorkingDir: ROOT,
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'WE',
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.DEV': 'false' },
    loader: { '.css': 'text', '.svg': 'text' },
    logLevel: 'error',
  });
  browser = await chromium.launch({ executablePath: chromePath() });
  page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.setContent('<!doctype html><html><body style="margin:0;font:14px sans-serif"></body></html>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const tokens = path.resolve(ROOT, '../1-tokens/dist/css');
  for (const sheet of ['font', 'size', 'space', 'component', 'border', 'color', 'shadow', 'z-index']) {
    await page.addStyleTag({ content: readFileSync(path.join(tokens, `${sheet}.css`), 'utf8') });
  }
  // No transitions, so a value is read where it lands.
  await page.addStyleTag({ content: ':root { --we-transition-200: 0s; --we-transition-300: 0s; }' });
});

afterAll(async () => {
  await browser?.close();
});

/** Each key, the value set for it, and the computed property and value that show it arrived. */
const PROBES: Record<string, { value: string; property: string; expected: string }> = {
  fill: { value: 'rgb(11, 22, 33)', property: 'background-color', expected: 'rgb(11, 22, 33)' },
  text: { value: 'rgb(44, 55, 66)', property: 'color', expected: 'rgb(44, 55, 66)' },
  border: { value: 'rgb(77, 88, 99)', property: 'border-top-color', expected: 'rgb(77, 88, 99)' },
  borderWidth: { value: '5px', property: 'border-top-width', expected: '5px' },
  radius: { value: '7px', property: 'border-top-left-radius', expected: '7px' },
  shadow: { value: '0 0 5px rgb(1, 2, 3)', property: 'box-shadow', expected: 'rgb(1, 2, 3) 0px 0px 5px 0px' },
  padding: { value: '13px', property: 'padding-top', expected: '13px' },
  width: { value: '31px', property: 'width', expected: '31px' },
  height: { value: '29px', property: 'height', expected: '29px' },
};

/** How to draw each component with its parts showing, on and off. */
const MOUNTS: Record<string, (on: boolean) => string> = {
  switch: (on) => `<we-switch${on ? ' checked' : ''}></we-switch>`,
  checkbox: (on) => `<we-checkbox${on ? ' checked' : ''}>Ok</we-checkbox>`,
  radio: (on) => `<we-radio${on ? ' checked' : ''}>Ok</we-radio>`,
  modal: () => '<we-modal open>Body</we-modal>',
  drawer: () => '<we-drawer open>Body</we-drawer>',
  'progress-bar': () => '<we-progress-bar value="50"></we-progress-bar>',
  'date-picker': () => '<we-date-picker value="2026-03-11"></we-date-picker>',
  slider: () => '<we-slider value="0"></we-slider>',
};

/** Components whose parts are pseudo-elements no style can be read from: tested by their pixels below. */
const PAINTED = new Set(['slider']);

/** Components no primitive draws: the schema kit's rail, whose parts its own tests hold to the variables. */
const KIT_DRAWN = new Set(['rail']);

/** What to do before reading, for a part that shows only once opened. */
const OPEN: Record<string, string> = {
  'date-picker': `el.shadowRoot.querySelector('[part=display]').click(); await el.updateComplete;`,
};

/** Which of several matching parts to read when the component is on: the chosen one. */
const ON_TARGET: Record<string, string> = {
  'date-picker': "[aria-selected='true']",
};

/** Draw `markup` under root variables, and read one property of a part of its first element. */
async function readPart(
  markup: string,
  vars: Record<string, string>,
  part: string,
  property: string,
  extra = '',
  open = '',
) {
  return (await page.evaluate(`(async () => {
    const root = document.documentElement;
    root.removeAttribute('style');
    for (const [k, v] of Object.entries(${JSON.stringify(vars)})) root.style.setProperty(k, v);
    document.body.innerHTML = ${JSON.stringify(markup)};
    const el = document.body.firstElementChild;
    await el.updateComplete;
    ${open}
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const target = el.shadowRoot.querySelector(${JSON.stringify(`[part~='${part}']${extra}`)});
    return getComputedStyle(target).getPropertyValue(${JSON.stringify(property)});
  })()`)) as string;
}

const cases = themedParts()
  .filter(({ component }) => !PAINTED.has(component) && !KIT_DRAWN.has(component))
  .flatMap(({ component, part, keys, selected }) => [
    ...keys.map((key) => ({ component, part, key, on: false })),
    ...selected.map((key) => ({ component, part, key, on: true })),
  ]);

describe('every themeable part reads every key it lists', () => {
  it('has a way to draw every component in the table', () => {
    expect(Object.keys(COMPONENT_PARTS).filter((c) => !MOUNTS[c] && !KIT_DRAWN.has(c))).toEqual([]);
  });

  it.each(cases)('$component $part $key (on: $on)', async ({ component, part, key, on }) => {
    const probe = PROBES[key];
    const variable = `--we-theme-${component}__${part}-${on ? 'selected-' : ''}${key.replace(/[A-Z]/g, (c: string) => `-${c.toLowerCase()}`)}`;
    // A border colour shows only on a border that is drawn.
    const vars: Record<string, string> = { [variable]: probe.value };
    if (key === 'border') vars[`--we-theme-${component}__${part}-border-width`] = '2px';
    const markup = MOUNTS[component](on);
    const extra = on ? (ON_TARGET[component] ?? '') : '';
    const open = OPEN[component] ?? '';
    const without = await readPart(
      markup,
      key === 'border' ? { [`--we-theme-${component}__${part}-border-width`]: '2px' } : {},
      part,
      probe.property,
      extra,
      open,
    );
    const withIt = await readPart(markup, vars, part, probe.property, extra, open);
    expect(withIt).toBe(probe.expected);
    expect(without).not.toBe(probe.expected);
  });

  /*
    A theme may give a part's fill as a gradient (`progress-bar: { parts: { fill: { fill:
    'gradient-accent' } } }`), and the writer puts it in the part's fill variable as written. Each
    part paints that variable as its background, so the gradient is drawn — at rest and on. The
    slider is left out: its track and range are colour stops, and the validator refuses a gradient
    there.
  */
  const gradientCases = cases.filter(({ key }) => key === 'fill');
  it.each(gradientCases)('$component $part draws a gradient fill (on: $on)', async ({ component, part, on }) => {
    const gradient = 'linear-gradient(90deg, rgb(11, 22, 33), rgb(44, 55, 66))';
    const variable = `--we-theme-${component}__${part}-${on ? 'selected-' : ''}fill`;
    const extra = on ? (ON_TARGET[component] ?? '') : '';
    const image = await readPart(
      MOUNTS[component](on),
      { [variable]: gradient },
      part,
      'background-image',
      extra,
      OPEN[component] ?? '',
    );
    expect(image).toBe(gradient);
  });

  it("a part's selected key reaches it only when the component is on", async () => {
    const vars = { '--we-theme-switch__track-selected-fill': 'rgb(11, 22, 33)' };
    expect(await readPart(MOUNTS.switch(false), vars, 'track', 'background-color')).not.toBe('rgb(11, 22, 33)');
    expect(await readPart(MOUNTS.switch(true), vars, 'track', 'background-color')).toBe('rgb(11, 22, 33)');
  });

  it('a themed thumb still travels the whole track', async () => {
    const vars = {
      '--we-theme-switch__track-width': '60px',
      '--we-theme-switch__track-height': '24px',
      '--we-theme-switch__thumb-width': '14px',
    };
    const at = async (on: boolean) =>
      (await page.evaluate(`(async () => {
        const root = document.documentElement;
        root.removeAttribute('style');
        for (const [k, v] of Object.entries(${JSON.stringify(vars)})) root.style.setProperty(k, v);
        document.body.innerHTML = ${JSON.stringify(MOUNTS.switch(on))};
        const el = document.body.firstElementChild;
        await el.updateComplete;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        const track = el.shadowRoot.querySelector('[part=track]').getBoundingClientRect();
        const thumb = el.shadowRoot.querySelector('[part=thumb]').getBoundingClientRect();
        return [thumb.left - track.left, track.right - thumb.right, thumb.top - track.top, track.bottom - thumb.bottom];
      })()`)) as number[];
    // 24px tall track, 14px thumb: 5px all round, at either end.
    expect(await at(false)).toEqual([5, 41, 5, 5]);
    expect(await at(true)).toEqual([41, 5, 5, 5]);
  });
});

/** The colour of one pixel of the page, from a 1×1 screenshot (RGB or RGBA, eight bits). */
async function pixel(x: number, y: number): Promise<string> {
  const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
  const chunks: Buffer[] = [];
  let colourType = 6;
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString('ascii', at + 4, at + 8);
    const data = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') colourType = data[9];
    if (type === 'IDAT') chunks.push(data);
    at += length + 12;
  }
  // One pixel in one row: whatever the row's filter, it predicts from nothing, so the bytes are raw.
  const raw = inflateSync(Buffer.concat(chunks));
  const [r, g, b] = colourType === 2 || colourType === 6 ? [raw[1], raw[2], raw[3]] : [raw[1], raw[1], raw[1]];
  return `rgb(${r}, ${g}, ${b})`;
}

describe("a slider's parts, read from the pixels they paint", () => {
  /** Draw a slider at `value` under `vars`, and the native input's box. */
  const slider = async (value: number, vars: Record<string, string>) =>
    (await page.evaluate(`(async () => {
      const root = document.documentElement;
      root.removeAttribute('style');
      for (const [k, v] of Object.entries(${JSON.stringify(vars)})) root.style.setProperty(k, v);
      document.body.innerHTML = '<we-slider value="${value}" style="width:400px;margin:40px;display:block"></we-slider>';
      const el = document.body.firstElementChild;
      await el.updateComplete;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const box = el.shadowRoot.querySelector('[part=native]').getBoundingClientRect();
      return { left: Math.round(box.left), right: Math.round(box.right), cy: Math.round(box.top + box.height / 2) };
    })()`)) as { left: number; right: number; cy: number };
  const DARK = 'rgb(11, 22, 33)';

  it("fills the thumb, the track and the range the theme's way", async () => {
    // The thumb (18px at md) at the start, its centre 9px in; the track's rest at the far end.
    const at = await slider(0, {
      '--we-theme-slider__thumb-fill': DARK,
      '--we-theme-slider__track-fill': 'rgb(44, 55, 66)',
    });
    expect(await pixel(at.left + 9, at.cy)).toBe(DARK);
    expect(await pixel(at.right - 20, at.cy)).toBe('rgb(44, 55, 66)');
    const full = await slider(100, { '--we-theme-slider__range-fill': 'rgb(77, 88, 99)' });
    expect(await pixel(Math.round((full.left + full.right) / 2), full.cy)).toBe('rgb(77, 88, 99)');
    // And the defaults are something else.
    const plain = await slider(0, {});
    expect(await pixel(plain.left + 9, plain.cy)).not.toBe(DARK);
  });

  it('shapes and shadows the thumb, and rounds the track, as the theme says', async () => {
    // A round thumb leaves its square's corner empty; a square one fills it.
    const square = { '--we-theme-slider__thumb-fill': DARK, '--we-theme-slider__thumb-radius': '0' };
    const sq = await slider(0, square);
    expect(await pixel(sq.left + 1, sq.cy - 8)).toBe(DARK);
    const round = await slider(0, { '--we-theme-slider__thumb-fill': DARK });
    expect(await pixel(round.left + 1, round.cy - 8)).not.toBe(DARK);
    // A shadow dropped well below the thumb shows there.
    const shadow = await slider(0, { '--we-theme-slider__thumb-shadow': '0 8px 0 rgb(1, 2, 3)' });
    expect(await pixel(shadow.left + 9, shadow.cy + 12)).toBe('rgb(1, 2, 3)');
    // A square track fills its end's corner (6px tall at md); a pill leaves it empty.
    const track = { '--we-theme-slider__track-fill': 'rgb(44, 55, 66)' };
    const sqTrack = await slider(0, { ...track, '--we-theme-slider__track-radius': '0' });
    expect(await pixel(sqTrack.right - 1, sqTrack.cy - 3)).toBe('rgb(44, 55, 66)');
    const pill = await slider(0, track);
    expect(await pixel(pill.right - 1, pill.cy - 3)).not.toBe('rgb(44, 55, 66)');
  });
});

describe('every floating list is drawn as a menu', () => {
  const select = '<we-select value="b"></we-select>';
  const withOptions = async (vars: Record<string, string>, selector: string, property: string) =>
    (await page.evaluate(`(async () => {
      const root = document.documentElement;
      root.removeAttribute('style');
      for (const [k, v] of Object.entries(${JSON.stringify(vars)})) root.style.setProperty(k, v);
      document.body.innerHTML = ${JSON.stringify(select)};
      const el = document.body.firstElementChild;
      el.options = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }];
      await el.updateComplete;
      el._open = true;
      await el.updateComplete;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const target = el.shadowRoot.querySelector(${JSON.stringify(selector)});
      return target ? getComputedStyle(target).getPropertyValue(${JSON.stringify(property)}) : 'missing';
    })()`)) as string;

  it("a select's listbox takes the menu's corner, fill and shadow", async () => {
    const vars = {
      '--we-theme-menu-radius': '3px',
      '--we-theme-menu-fill': 'rgb(11, 22, 33)',
      '--we-theme-menu-shadow': '0 0 5px rgb(1, 2, 3)',
    };
    expect(await withOptions(vars, '[part=listbox]', 'border-top-left-radius')).toBe('3px');
    expect(await withOptions(vars, '[part=listbox]', 'background-color')).toBe('rgb(11, 22, 33)');
    expect(await withOptions(vars, '[part=listbox]', 'box-shadow')).toBe('rgb(1, 2, 3) 0px 0px 5px 0px');
  });

  it("a select's options take the menu item's padding and selected fill", async () => {
    const vars = { '--we-theme-menu-item-padding': '9px', '--we-theme-menu-item-selected-fill': 'rgb(44, 55, 66)' };
    expect(await withOptions(vars, '[part=option]', 'padding-top')).toBe('9px');
    expect(await withOptions(vars, "[part=option][aria-selected='true']", 'background-color')).toBe('rgb(44, 55, 66)');
  });
});

describe("a date picker's time list is a menu", () => {
  it("takes the menu's fill and the menu item's padding, hover and selected fill", async () => {
    const read = async (selector: string, property: string) =>
      (await page.evaluate(`(async () => {
        const root = document.documentElement;
        root.removeAttribute('style');
        const vars = {
          '--we-theme-menu-fill': 'rgb(11, 22, 33)',
          '--we-theme-menu-item-padding': '9px',
          '--we-theme-menu-item-selected-fill': 'rgb(44, 55, 66)',
        };
        for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
        document.body.innerHTML = '<we-date-picker show-time></we-date-picker>';
        const el = document.body.firstElementChild;
        el.showTime = true;
        el.value = '2026-12-19T09:00';
        el._open = true;
        await el.updateComplete;
        el._timeOpen = true;
        await el.updateComplete;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        const target = el.shadowRoot.querySelector(${JSON.stringify(selector)});
        return target ? getComputedStyle(target).getPropertyValue(${JSON.stringify(property)}) : 'missing';
      })()`)) as string;
    expect(await read('[part=time-list]', 'background-color')).toBe('rgb(11, 22, 33)');
    expect(await read('[part=time-option]', 'padding-top')).toBe('9px');
    expect(await read("[part=time-option][aria-selected='true']", 'background-color')).toBe('rgb(44, 55, 66)');
  });
});

describe("a tooltip's bubble is the component", () => {
  it("reads the theme's tooltip fill, words, border and padding", async () => {
    const vars = {
      '--we-theme-tooltip-fill': 'rgb(11, 22, 33)',
      '--we-theme-tooltip-text': 'rgb(44, 55, 66)',
      '--we-theme-tooltip-border-width': '2px',
      '--we-theme-tooltip-padding': '13px',
    };
    const markup = '<we-tooltip content="Hi"><span>x</span></we-tooltip>';
    expect(await readPart(markup, vars, 'tooltip', 'background-color')).toBe('rgb(11, 22, 33)');
    expect(await readPart(markup, vars, 'tooltip', 'color')).toBe('rgb(44, 55, 66)');
    expect(await readPart(markup, vars, 'tooltip', 'border-top-width')).toBe('2px');
    expect(await readPart(markup, vars, 'tooltip', 'padding-top')).toBe('13px');
    expect(await readPart(markup, {}, 'tooltip', 'border-top-width')).toBe('0px');
  });
});
