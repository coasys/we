/**
 * A weight a template names (`fontWeight: '600'`, `'semibold'`) is a step of the weight scale, which a
 * theme restates (`scales.fontWeight`), and `fontFamily: 'heading'` is the theme's display face.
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
  const tokens = path.resolve(ROOT, '../1-tokens/dist/css');
  for (const sheet of ['font', 'size', 'space', 'component', 'border']) {
    await page.addStyleTag({ content: readFileSync(path.join(tokens, `${sheet}.css`), 'utf8') });
  }
});

afterAll(async () => {
  await browser?.close();
});

/** The computed font of a `we-text` given these props, under these root variables. */
async function font(props: Record<string, string>, rootVars: Record<string, string> = {}) {
  return (await page.evaluate(`(async () => {
    const root = document.documentElement;
    root.removeAttribute('style');
    for (const [k, v] of Object.entries(${JSON.stringify(rootVars)})) root.style.setProperty(k, v);
    document.body.innerHTML = '<we-text>Words</we-text>';
    const el = document.body.firstElementChild;
    Object.assign(el, ${JSON.stringify(props)});
    await el.updateComplete;
    const cs = getComputedStyle(el.shadowRoot.querySelector('[part=base]'));
    return { weight: cs.fontWeight, family: cs.fontFamily };
  })()`)) as { weight: string; family: string };
}

describe('weight steps and the theme faces', () => {
  it('draws a weight step and a weight name at their defaults', async () => {
    expect((await font({ fontWeight: '600' })).weight).toBe('600');
    expect((await font({ fontWeight: 'semibold' })).weight).toBe('600');
  });

  it('takes a step from the theme, and the names standing for it follow', async () => {
    const theme = { '--we-theme-font-weight-600': '560' };
    expect((await font({ fontWeight: '600' }, theme)).weight).toBe('560');
    expect((await font({ fontWeight: 'semibold' }, theme)).weight).toBe('560');
  });

  it('takes one name from the theme, its step left as it was', async () => {
    const theme = { '--we-theme-font-weight-semibold': '520' };
    expect((await font({ fontWeight: 'semibold' }, theme)).weight).toBe('520');
    expect((await font({ fontWeight: '600' }, theme)).weight).toBe('600');
  });

  it("names the theme's display face as heading, else the body face", async () => {
    expect((await font({ fontFamily: 'heading' }, { '--we-theme-heading-font-family': 'Georgia, serif' })).family).toBe(
      'Georgia, serif',
    );
    expect((await font({ fontFamily: 'heading' }, { '--we-font-family': 'Verdana, sans-serif' })).family).toBe(
      'Verdana, sans-serif',
    );
  });
});
