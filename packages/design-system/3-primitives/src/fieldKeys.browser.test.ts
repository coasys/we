/**
 * Escape and Tab pressed with the cursor in a `we-input`, inside what they are for.
 *
 * `we-input` replaces the browser's `keydown` with one of its own, and each overlay listens for it.
 * In a real browser, since a dialog answers only while it is the topmost thing shown, and jsdom shows
 * nothing.
 */
import path from 'node:path';

import { chromePath } from '@we/e2e/env';
import { build } from 'esbuild';
import { type Browser, chromium, type Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');

const HARNESS = `
window.closes = 0;
window.mount = async (tag) => {
  window.closes = 0;
  document.body.replaceChildren();
  const el = document.createElement(tag);
  el.close = () => { window.closes += 1; };
  el.append(document.createElement('we-input'), document.createElement('we-input'));
  el.lastChild.id = 'last';
  document.body.append(el);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
};
window.focused = () => {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  for (let node = el; node; node = node.parentNode ?? node.host) if (node.parentNode === document.body) return node.localName;
  return null;
};`;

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
  page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  await page.setContent('<!doctype html><html><body></body></html>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.addScriptTag({ content: HARNESS });
});

afterAll(async () => {
  await browser?.close();
});

describe.each(['we-modal', 'we-drawer'])('with the cursor in a field of a %s', (tag) => {
  beforeEach(async () => {
    await page.evaluate(`mount('${tag}')`);
    await page.locator('#last').locator('input').focus();
  });

  it('closes on Escape', async () => {
    await page.keyboard.press('Escape');
    expect(await page.evaluate('closes')).toBe(1);
  });

  it('keeps Tab inside it', async () => {
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate('focused()')).toBe(tag);
    }
  });

  it('still types', async () => {
    await page.keyboard.type('a b');
    expect(await page.locator('#last').locator('input').inputValue()).toBe('a b');
  });
});
