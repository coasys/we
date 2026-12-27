/**
 * A menu item's named size draws what the dropdown used to write onto each item by hand: the same
 * padding, gap, type and glyph at every size. Measured against the hand-written form, so moving the
 * table into the item changed nothing anybody can see. An item given no size keeps inheriting its
 * type from where it sits.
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
});

afterAll(async () => {
  await browser?.close();
});

type Metrics = { padding: string; gap: string; fontSize: string; text: string; icon: number };

/** Draw one item inside a menu and read its box, its words' size and its glyph's width. */
async function measure(item: string): Promise<Metrics> {
  return (await page.evaluate(`(async () => {
    document.body.innerHTML = ${JSON.stringify(`<we-menu>${item}</we-menu>`)};
    const host = document.querySelector('we-menu-item');
    for (const e of document.querySelectorAll('[data-p]')) Object.assign(e, JSON.parse(e.dataset.p));
    const all = [...document.querySelectorAll('*')].filter((e) => e.updateComplete);
    await Promise.all(all.map((e) => e.updateComplete));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const base = getComputedStyle(host.shadowRoot.querySelector('[part=base]'));
    const text = host.querySelector('we-text');
    const icon = host.querySelector('we-icon');
    return {
      padding: base.padding,
      gap: base.columnGap,
      fontSize: getComputedStyle(host).fontSize,
      text: getComputedStyle(text).fontSize,
      icon: icon.getBoundingClientRect().width,
    };
  })()`)) as Metrics;
}

const p = (props: Record<string, unknown>) => `data-p='${JSON.stringify(props)}'`;

// What the dropdown wrote on each item before the item had sizes of its own.
const BY_HAND = {
  xs: { fontSize: '100', icon: 'xs', px: '200', py: '100', gap: '200' },
  sm: { fontSize: '200', icon: 'sm', px: '300', py: '100', gap: '200' },
  md: { fontSize: '300', icon: 'md', px: '300', py: '200', gap: '300' },
  lg: { fontSize: '400', icon: 'md', px: '400', py: '300', gap: '300' },
  xl: { fontSize: '500', icon: 'lg', px: '400', py: '300', gap: '400' },
} as const;

describe('a menu item at a named size', () => {
  for (const [size, { icon, ...look }] of Object.entries(BY_HAND)) {
    it(`draws ${size} as the dropdown drew it by hand`, async () => {
      const byHand = await measure(
        `<we-menu-item ${p(look)}><we-icon name="copy" size="${icon}"></we-icon><we-text ${p({ fontSize: look.fontSize })}>Copy</we-text></we-menu-item>`,
      );
      const sized = await measure(
        `<we-menu-item size="${size}"><we-icon name="copy"></we-icon><we-text>Copy</we-text></we-menu-item>`,
      );
      expect(sized).toEqual(byHand);
    });
  }

  it("reads a theme's padding for its size, and its padding for every size ahead of the table", async () => {
    const forSize = await measure(
      `<div style="--we-theme-menu-item-size-xs-padding: 3px 5px"><we-menu-item size="xs"><we-icon name="copy"></we-icon><we-text>Copy</we-text></we-menu-item></div>`,
    );
    expect(forSize.padding).toBe('3px 5px');
    const forAll = await measure(
      `<div style="--we-theme-menu-item-padding: 7px 9px; --we-theme-menu-item-gap: 11px"><we-menu-item size="xs"><we-icon name="copy"></we-icon><we-text>Copy</we-text></we-menu-item></div>`,
    );
    expect([forAll.padding, forAll.gap]).toEqual(['7px 9px', '11px']);
  });

  it('inherits its type where it is given no size', async () => {
    const unsized = await measure(
      `<div style="font-size: 11px"><we-menu-item><we-icon name="copy"></we-icon><we-text>Copy</we-text></we-menu-item></div>`,
    );
    expect(unsized.text).toBe('11px');
  });
});
