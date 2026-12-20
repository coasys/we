/**
 * Theme keys and props the second round of design conversions set and the component drew wrongly or
 * not at all, written as a theme and read off the page. The theme goes through `applyThemeVars`, as an
 * installed one does, so each test covers the writer and the component that reads what it wrote.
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
 * Apply `theme`, draw `markup`, and run `body` — given `el` (the element `select` names), `part(name)`
 * (a part of it), `style(node, ...props)` and `colour(css)` (any CSS colour as the page computes it) —
 * returning what it returns.
 */
async function measure<T>(markup: string, theme: Record<string, unknown>, select: string, body: string): Promise<T> {
  return (await page.evaluate(`(async () => {
    const root = document.documentElement;
    WE.clearThemeVars(root);
    root.removeAttribute('style');
    WE.applyThemeVars(root, ${JSON.stringify(theme)}, { crossFade: false });
    document.body.innerHTML = ${JSON.stringify(markup)};
    const settle = async () => {
      for (const node of document.body.querySelectorAll('*')) await node.updateComplete;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    };
    await settle();
    const el = document.querySelector(${JSON.stringify(select)});
    const part = (name) => el.shadowRoot.querySelector('[part=' + name + ']');
    const style = (node, ...props) => {
      const cs = getComputedStyle(node);
      return Object.fromEntries(props.map((p) => [p, cs.getPropertyValue(p)]));
    };
    const colour = (css) => {
      const probe = document.createElement('span');
      probe.style.color = css;
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    ${body}
  })()`)) as T;
}

const DISABLED = { fill: 'rgb(250, 0, 0)', text: 'rgb(0, 128, 0)', border: 'rgb(0, 0, 250)' };

describe("a field's disabled keys", () => {
  const read = (box: string) => `return style(${box}, 'background-color', 'color', 'border-top-color');`;
  const expected = {
    'background-color': DISABLED.fill,
    color: DISABLED.text,
    'border-top-color': DISABLED.border,
  };

  it('reach a disabled input, whose base is not the native control', async () => {
    const theme = { components: { input: { disabled: DISABLED } } };
    expect(await measure('<we-input disabled></we-input>', theme, 'we-input', read("part('base')"))).toEqual(expected);
  });

  it('reach a disabled textarea and number input', async () => {
    for (const name of ['textarea', 'number-input']) {
      const theme = { components: { [name]: { disabled: DISABLED } } };
      const got = await measure<Record<string, string>>(
        `<we-${name} disabled></we-${name}>`,
        theme,
        `we-${name}`,
        read("part('base')"),
      );
      expect(got['background-color'], name).toBe(DISABLED.fill);
      expect(got.color, name).toBe(DISABLED.text);
    }
  });

  it("reach a disabled select's and date picker's visible field", async () => {
    for (const name of ['select', 'date-picker']) {
      const theme = { components: { [name]: { disabled: DISABLED } } };
      expect(
        await measure(`<we-${name} disabled></we-${name}>`, theme, `we-${name}`, read("part('input-wrapper')")),
        name,
      ).toEqual(expected);
    }
  });

  it('leave an enabled field as it was', async () => {
    const theme = { components: { input: { disabled: DISABLED } } };
    const got = await measure<Record<string, string>>('<we-input></we-input>', theme, 'we-input', read("part('base')"));
    expect(got['background-color']).not.toBe(DISABLED.fill);
  });

  it('take no hover look while the field is disabled', async () => {
    const theme = { components: { input: { hover: { fill: 'rgb(1, 2, 3)' } } } };
    const [x, y] = await measure<[number, number]>(
      '<we-input disabled></we-input>',
      theme,
      'we-input',
      `const box = part('base').getBoundingClientRect();
       return [box.left + box.width / 2, box.top + box.height / 2];`,
    );
    await page.mouse.move(x, y);
    const hovered = await page.evaluate(
      `getComputedStyle(document.querySelector('we-input').shadowRoot.querySelector('[part=base]')).backgroundColor`,
    );
    await page.mouse.move(799, 599);
    expect(hovered).not.toBe('rgb(1, 2, 3)');
  });
});

describe("a select's border width", () => {
  const box = `
    const host = el.getBoundingClientRect();
    return {
      height: Math.round(host.height),
      field: style(part('input-wrapper'), 'border-top-width')['border-top-width'],
      around: style(part('base'), 'border-top-width')['border-top-width'],
    };
  `;

  it('is drawn once, on the field, and keeps the field its height', async () => {
    const plain = await measure<{ height: number }>('<we-select></we-select>', {}, 'we-select', box);
    const theme = { components: { select: { borderWidth: '2px' } } };
    expect(await measure('<we-select></we-select>', theme, 'we-select', box)).toEqual({
      height: plain.height,
      field: '2px',
      around: '0px',
    });
  });

  it("puts the select's fill, border colour and corner on the field, not around it", async () => {
    const theme = { components: { select: { fill: 'rgb(9, 9, 90)', border: 'rgb(90, 9, 9)', radius: '3px' } } };
    expect(
      await measure(
        '<we-select></we-select>',
        theme,
        'we-select',
        `return { field: style(part('input-wrapper'), 'background-color', 'border-top-color', 'border-top-left-radius'),
                  around: style(part('base'), 'background-color', 'border-top-style') };`,
      ),
    ).toEqual({
      field: {
        'background-color': 'rgb(9, 9, 90)',
        'border-top-color': 'rgb(90, 9, 9)',
        'border-top-left-radius': '3px',
      },
      around: { 'background-color': 'rgba(0, 0, 0, 0)', 'border-top-style': 'none' },
    });
  });
});
