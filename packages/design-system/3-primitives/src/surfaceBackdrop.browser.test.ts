/**
 * A translucent surface's backdrop is the theme's blur, and nothing at all where the theme has none:
 * `blur(0px)` still makes the element a compositing layer, which greys its text's antialiasing.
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
  for (const sheet of ['font', 'size', 'space', 'component', 'border', 'color', 'shadow']) {
    await page.addStyleTag({ content: readFileSync(path.join(tokens, `${sheet}.css`), 'utf8') });
  }
  await page.addStyleTag({ content: ':root { --we-theme-state-duration: 0s; }' });
});

afterAll(async () => {
  await browser?.close();
});

/** The computed backdrop filter on a menu's panel, under a scope that may set the theme's blur. */
async function menuBackdrop(scopeStyle: string): Promise<string> {
  return page.evaluate(async (style) => {
    document.body.innerHTML = `<div style="${style}"><we-menu><we-menu-item>One</we-menu-item></we-menu></div>`;
    const menu = document.querySelector('we-menu') as HTMLElement & { updateComplete: Promise<unknown> };
    await menu.updateComplete;
    const host = getComputedStyle(menu).backdropFilter;
    const base = menu.shadowRoot?.querySelector('[part="base"]');
    return host !== 'none' ? host : base ? getComputedStyle(base).backdropFilter : host;
  }, scopeStyle);
}

describe('surface backdrop', () => {
  it('draws no filter where the theme has no blur, since blur(0px) still makes a layer', async () => {
    expect(await menuBackdrop('')).toBe('none');
  });

  it("draws the theme's blur where a scope sets one", async () => {
    expect(await menuBackdrop('--we-theme-surface-blur: 8px')).toBe('blur(8px)');
  });
});
