/**
 * Component keys a converted design set and the component drew wrongly or not at all, written as a
 * theme and read off the page. The theme goes through `applyThemeVars`, as an installed one does, so
 * each test covers the writer and the component that reads what it wrote.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { chromePath } from '@we/e2e/env';
import { build } from 'esbuild';
import { type Browser, chromium, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');

let browser: Browser;
let page: Page;

beforeAll(async () => {
  const bundle = await build({
    stdin: {
      contents: [
        "export * from './src/index.ts';",
        "export { applyThemeVars, clearThemeVars } from '../2-themes/src/themeStyles.ts';",
      ].join('\n'),
      resolveDir: ROOT,
      loader: 'ts',
    },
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
  for (const sheet of ['font', 'size', 'space', 'component', 'border', 'color', 'shadow']) {
    await page.addStyleTag({ content: readFileSync(path.join(tokens, `${sheet}.css`), 'utf8') });
  }
  await page.addStyleTag({ content: ':root { --we-theme-state-duration: 0s; --we-transition-200: 0s; }' });
});

afterAll(async () => {
  await browser?.close();
});

/**
 * Apply `theme`, draw `markup`, and run `measure` — a function body given `el` (the element `select`
 * names) and `part(name)` (a part of it) — returning what it returns.
 */
async function measure<T>(markup: string, theme: Record<string, unknown>, select: string, body: string): Promise<T> {
  return (await page.evaluate(`(async () => {
    const root = document.documentElement;
    WE.clearThemeVars(root);
    root.removeAttribute('style');
    WE.applyThemeVars(root, ${JSON.stringify(theme)}, { crossFade: false });
    document.body.innerHTML = ${JSON.stringify(markup)};
    for (const el of document.body.querySelectorAll('*')) await el.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const el = document.querySelector(${JSON.stringify(select)});
    const part = (name) => el.shadowRoot.querySelector('[part=' + name + ']');
    const style = (node, ...props) => {
      const cs = getComputedStyle(node);
      return Object.fromEntries(props.map((p) => [p, cs.getPropertyValue(p)]));
    };
    ${body}
  })()`)) as T;
}

describe("a link's type", () => {
  const ROW =
    '<div id="row" style="display:flex;align-items:center;font-size:16px;line-height:24px"><we-link href="#">Docs</we-link></div>';

  it("sets the height of the row it stands in, not only the anchor's words", async () => {
    const theme = { components: { link: { fontSize: '12px', lineHeight: '16px' } } };
    const height = await measure<number>(ROW, theme, '#row', 'return el.getBoundingClientRect().height;');
    expect(height).toBe(16);
  });

  it('applies an em size once, not to the host and again to the anchor', async () => {
    const theme = { components: { link: { fontSize: '0.75em' } } };
    const size = await measure<string>(ROW, theme, 'we-link', "return style(part('base'), 'font-size')['font-size'];");
    expect(size).toBe('12px');
  });

  it('is the surrounding type where the theme says nothing', async () => {
    const read = await measure<Record<string, string>>(
      ROW,
      {},
      'we-link',
      "return { ...style(part('base'), 'font-size', 'line-height'), row: String(document.querySelector('#row').getBoundingClientRect().height) };",
    );
    expect(read).toEqual({ 'font-size': '16px', 'line-height': '24px', row: '24' });
  });
});

describe('a border a theme gives a component that draws none', () => {
  const edge = "return style(part('base'), 'border-top-style', 'border-top-width', 'border-top-color');";

  it('draws from a colour alone, solid, at the hairline', async () => {
    const theme = { components: { badge: { border: 'rgb(162, 70, 46)' } } };
    expect(await measure('<we-badge>New</we-badge>', theme, 'we-badge', edge)).toEqual({
      'border-top-style': 'solid',
      'border-top-width': '1px',
      'border-top-color': 'rgb(162, 70, 46)',
    });
  });

  it('draws from a width alone', async () => {
    const theme = { components: { badge: { borderWidth: '2px' } } };
    const read = await measure<Record<string, string>>('<we-badge>New</we-badge>', theme, 'we-badge', edge);
    expect(read['border-top-style']).toBe('solid');
    expect(read['border-top-width']).toBe('2px');
  });

  it("takes the theme's style where it gives one, and draws nothing where it says nothing", async () => {
    const dashed = { components: { badge: { border: 'rgb(162, 70, 46)', borderStyle: 'dashed' } } };
    expect(
      (await measure<Record<string, string>>('<we-badge>New</we-badge>', dashed, 'we-badge', edge))['border-top-style'],
    ).toBe('dashed');
    expect(
      (await measure<Record<string, string>>('<we-badge>New</we-badge>', {}, 'we-badge', edge))['border-top-width'],
    ).toBe('0px');
  });

  it('does not reach a variant through a size', async () => {
    // A size says how thick a border is, not whether there is one.
    const theme = { components: { button: { sizes: { md: { borderWidth: '3px' } } } } };
    const read = await measure<Record<string, string>>(
      '<we-button variant="solid">Go</we-button>',
      theme,
      'we-button',
      edge,
    );
    expect(read['border-top-width']).toBe('0px');
  });
});

describe("the input's keys and the field family", () => {
  const wrapper = "return style(part('input-wrapper'), 'padding-left', 'padding-top', 'border-top-left-radius');";

  it("an input's padding and corner reach the input and not a select", async () => {
    const theme = { components: { input: { padding: '0 20px', radius: '2px' } } };
    const input = await measure<Record<string, string>>(
      '<we-input></we-input>',
      theme,
      'we-input',
      "return style(part('base'), 'padding-left', 'border-top-left-radius');",
    );
    expect(input).toEqual({ 'padding-left': '20px', 'border-top-left-radius': '2px' });
    const select = await measure<Record<string, string>>('<we-select></we-select>', theme, 'we-select', wrapper);
    const plain = await measure<Record<string, string>>('<we-select></we-select>', {}, 'we-select', wrapper);
    expect(select).toEqual(plain);
  });

  it("the family's padding and corner still reach both", async () => {
    const theme = { inputPadding: '0 14px', inputRadius: '3px' };
    const input = await measure<Record<string, string>>(
      '<we-input></we-input>',
      theme,
      'we-input',
      "return style(part('base'), 'padding-left', 'border-top-left-radius');",
    );
    expect(input).toEqual({ 'padding-left': '14px', 'border-top-left-radius': '3px' });
    const select = await measure<Record<string, string>>('<we-select></we-select>', theme, 'we-select', wrapper);
    expect(select).toEqual({ 'padding-left': '14px', 'padding-top': '0px', 'border-top-left-radius': '3px' });
  });
});

describe("a select's trigger", () => {
  /** Where the words and the caret sit inside the visible field, and what pads around it. */
  const insets = `
    const box = part('input-wrapper').getBoundingClientRect();
    const words = part('value').getBoundingClientRect();
    const caret = part('toggle').querySelector('we-icon').getBoundingClientRect();
    return {
      words: Math.round(words.left - box.left),
      caret: Math.round(box.right - caret.right),
      around: style(part('base'), 'padding-left')['padding-left'],
    };
  `;
  const SELECT = '<we-select value="a" style="width:240px"></we-select>';
  const options = (theme: Record<string, unknown>) =>
    measure<{ words: number; caret: number; around: string }>(
      SELECT,
      theme,
      'we-select',
      `el.options = [{ label: 'Alpha', value: 'a' }]; await el.updateComplete; ${insets}`,
    );

  it('is inset as it always was where the theme says nothing: the words 12px in, the caret 8px', async () => {
    // One pixel of border, then the inset.
    expect(await options({})).toEqual({ words: 13, caret: 9, around: '0px' });
  });

  it("follows the select's own padding", async () => {
    expect(await options({ components: { select: { padding: '0 16px' } } })).toEqual({
      words: 17,
      caret: 17,
      around: '0px',
    });
  });

  it("follows the select's padding for its size", async () => {
    expect(await options({ components: { select: { sizes: { md: { padding: '0 6px' } } } } })).toEqual({
      words: 7,
      caret: 7,
      around: '0px',
    });
  });

  it("follows the field family's padding, inside the field rather than around it", async () => {
    expect(await options({ inputPadding: '0 10px' })).toEqual({ words: 11, caret: 11, around: '0px' });
  });

  it('opens from a press on its inset, as it did when the inset was the trigger', async () => {
    const opened = await measure<boolean>(
      SELECT,
      {},
      'we-select',
      `el.options = [{ label: 'Alpha', value: 'a' }];
       await el.updateComplete;
       const box = part('input-wrapper').getBoundingClientRect();
       part('input-wrapper').dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, clientX: box.left + 4, clientY: box.top + box.height / 2 }));
       await el.updateComplete;
       return Boolean(part('listbox'));`,
    );
    expect(opened).toBe(true);
  });
});

describe("a textarea's height and leading", () => {
  const box = `
    const field = part('textarea');
    return {
      height: Math.round(part('base').getBoundingClientRect().height),
      lineHeight: getComputedStyle(field).lineHeight,
    };
  `;

  it("takes the theme's height as one row's, and its line height", async () => {
    const theme = { components: { textarea: { height: '60px', lineHeight: '20px' } } };
    expect(await measure('<we-textarea rows="1"></we-textarea>', theme, 'we-textarea', box)).toEqual({
      height: 60,
      lineHeight: '20px',
    });
  });

  it('takes a height per size', async () => {
    const theme = { components: { textarea: { sizes: { sm: { height: '44px' } } } } };
    expect(
      (await measure<{ height: number }>('<we-textarea rows="1" size="sm"></we-textarea>', theme, 'we-textarea', box))
        .height,
    ).toBe(44);
  });

  it('is one control tall at one row where the theme says nothing', async () => {
    const read = await measure<{ height: number; lineHeight: string }>(
      '<we-textarea rows="1"></we-textarea>',
      {},
      'we-textarea',
      box,
    );
    const control = await measure<number>(
      '<we-input></we-input>',
      {},
      'we-input',
      'return Math.round(el.getBoundingClientRect().height);',
    );
    expect(read.height).toBe(control);
  });
});
