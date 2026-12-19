/**
 * The parts tier, in a real browser. Every part and key `COMPONENT_PARTS` lists is set to a value
 * nothing else draws, and the part must draw it: a key listed is a key that works. Then the floating
 * lists: a select's listbox and its options read the theme's `menu` and `menu-item` keys.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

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
};

/** Draw `markup` under root variables, and read one property of a part of its first element. */
async function readPart(markup: string, vars: Record<string, string>, part: string, property: string, extra = '') {
  return (await page.evaluate(`(async () => {
    const root = document.documentElement;
    root.removeAttribute('style');
    for (const [k, v] of Object.entries(${JSON.stringify(vars)})) root.style.setProperty(k, v);
    document.body.innerHTML = ${JSON.stringify(markup)};
    const el = document.body.firstElementChild;
    await el.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const target = el.shadowRoot.querySelector(${JSON.stringify(`[part~='${part}']${extra}`)});
    return getComputedStyle(target).getPropertyValue(${JSON.stringify(property)});
  })()`)) as string;
}

const cases = themedParts().flatMap(({ component, part, keys, selected }) => [
  ...keys.map((key) => ({ component, part, key, on: false })),
  ...selected.map((key) => ({ component, part, key, on: true })),
]);

describe('every themeable part reads every key it lists', () => {
  it('has a way to draw every component in the table', () => {
    expect(Object.keys(COMPONENT_PARTS).filter((c) => !MOUNTS[c])).toEqual([]);
  });

  it.each(cases)('$component $part $key (on: $on)', async ({ component, part, key, on }) => {
    const probe = PROBES[key];
    const variable = `--we-theme-${component}__${part}-${on ? 'selected-' : ''}${key.replace(/[A-Z]/g, (c: string) => `-${c.toLowerCase()}`)}`;
    // A border colour shows only on a border that is drawn.
    const vars: Record<string, string> = { [variable]: probe.value };
    if (key === 'border') vars[`--we-theme-${component}__${part}-border-width`] = '2px';
    const markup = MOUNTS[component](on);
    const without = await readPart(
      markup,
      key === 'border' ? { [`--we-theme-${component}__${part}-border-width`]: '2px' } : {},
      part,
      probe.property,
    );
    const withIt = await readPart(markup, vars, part, probe.property);
    expect(withIt).toBe(probe.expected);
    expect(without).not.toBe(probe.expected);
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
