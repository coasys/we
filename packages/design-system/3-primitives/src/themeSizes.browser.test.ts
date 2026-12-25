/**
 * What a theme says per size, and per step, reaches what is drawn.
 *
 * The variables are set as the theme writer sets them (its own tests cover that it does), on a
 * wrapper, the way a theme applied to a space is. Then a real browser is asked what came out.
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
  // The step variables, from the token sheets the app loads.
  const tokens = path.resolve(ROOT, '../1-tokens/dist/css');
  for (const sheet of ['font', 'size', 'space', 'component', 'border']) {
    await page.addStyleTag({ content: readFileSync(path.join(tokens, `${sheet}.css`), 'utf8') });
  }
});

afterAll(async () => {
  await browser?.close();
});

/** Draw elements inside a wrapper carrying these variables, and read computed styles off them. */
async function draw(vars: Record<string, string>, html: string, read: string): Promise<unknown> {
  return page.evaluate(`(async () => {
    document.body.replaceChildren();
    const wrap = document.createElement('div');
    for (const [k, v] of Object.entries(${JSON.stringify(vars)})) wrap.style.setProperty(k, v);
    wrap.innerHTML = ${JSON.stringify(html)};
    document.body.append(wrap);
    for (const el of wrap.querySelectorAll('*')) await el.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const base = (sel) => wrap.querySelector(sel).shadowRoot.querySelector('[part=base]');
    const cs = (sel) => getComputedStyle(base(sel));
    return ${read};
  })()`);
}

describe('a theme, per size', () => {
  it('sizes a role per size, so small and medium buttons differ', async () => {
    const sizes = await draw(
      {
        '--we-type-control-size-sm': 'var(--we-font-size-150)',
        '--we-type-control-size-md': 'var(--we-font-size-250)',
      },
      '<we-button id="s" size="sm">Small</we-button><we-button id="m" size="md">Medium</we-button>',
      '[cs("#s").fontSize, cs("#m").fontSize]',
    );
    expect(sizes).toEqual(['13px', '15px']);
  });

  it('pads one size as the theme says, and leaves the others', async () => {
    const pads = await draw(
      { '--we-theme-button-size-sm-padding': '0 10px' },
      '<we-button id="s" size="sm">Small</we-button><we-button id="m" size="md">Medium</we-button>',
      '[cs("#s").paddingLeft, cs("#m").paddingLeft]',
    );
    expect(pads).toEqual(['10px', '16px']);
  });

  it("reaches a button's padding for every size, as components.button.padding writes it", async () => {
    const pad = await draw(
      { '--we-theme-button-padding': '0 13px' },
      '<we-button id="b">B</we-button>',
      'cs("#b").paddingLeft',
    );
    expect(pad).toBe('13px');
  });

  it('sets one size of a component to its own height', async () => {
    const h = await draw(
      { '--we-theme-badge-size-xs-height': '18px' },
      '<we-badge id="p" size="xs">Admin</we-badge><we-button id="b" size="xs">B</we-button>',
      '[wrap.querySelector("#p").getBoundingClientRect().height, wrap.querySelector("#b").getBoundingClientRect().height]',
    );
    expect(h).toEqual([18, 24]);
  });

  it("sizes a badge's and a button's glyph for one size, and leaves the others", async () => {
    const glyphs = await draw(
      { '--we-theme-badge-size-xs-icon-size': '11px', '--we-theme-button-icon-size': '15px' },
      '<we-badge id="p" size="xs"><we-icon name="check"></we-icon>In use</we-badge>' +
        '<we-badge id="q" size="sm"><we-icon name="check"></we-icon>In use</we-badge>' +
        '<we-button id="b" size="sm"><we-icon name="plus"></we-icon>Add</we-button>',
      '["#p", "#q", "#b"].map((id) => wrap.querySelector(id + " we-icon").getBoundingClientRect().height)',
    );
    expect(glyphs).toEqual([11, 16, 15]);
  });

  it('rounds one size as the theme says', async () => {
    const r = await draw(
      { '--we-theme-button-size-sm-radius': '3px' },
      '<we-button id="s" size="sm">S</we-button>',
      'cs("#s").borderTopLeftRadius',
    );
    expect(r).toBe('3px');
  });
});

describe('a theme, per step', () => {
  // At the document, where the step is declared. Below it, a theme restates the step variables
  // wherever it applies (THEME_DERIVED_VARIABLES), which the themes package's scoping test covers.
  it("draws a step at the theme's length", async () => {
    await page.evaluate(`document.documentElement.style.setProperty('--we-theme-space-250', '0.6875rem')`);
    const gap = await draw({}, '<we-text id="t" p="250">x</we-text>', 'cs("#t").paddingTop');
    await page.evaluate(`document.documentElement.style.removeProperty('--we-theme-space-250')`);
    const fallback = await draw({}, '<we-text id="t" p="250">x</we-text>', 'cs("#t").paddingTop');
    expect([gap, fallback]).toEqual(['11px', '10px']);
  });
});
