/**
 * Defects the theme audit found where a theme reached a component wrongly or not at all, each held
 * here by the case that showed it.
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

/** Computed styles of a part of an element, under root variables. */
async function styleOf(
  markup: string,
  selector: string,
  part: string | null,
  props: string[],
  rootVars: Record<string, string> = {},
): Promise<Record<string, string>> {
  return (await page.evaluate(`(async () => {
    const root = document.documentElement;
    root.removeAttribute('style');
    for (const [k, v] of Object.entries(${JSON.stringify(rootVars)})) root.style.setProperty(k, v);
    document.body.innerHTML = ${JSON.stringify(markup)};
    const el = document.body.querySelector(${JSON.stringify(selector)});
    await el.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => r()));
    const target = ${JSON.stringify(part)} ? el.shadowRoot.querySelector(${JSON.stringify(part)}) : el;
    const cs = getComputedStyle(target);
    return Object.fromEntries(${JSON.stringify(props)}.map((p) => [p, cs.getPropertyValue(p)]));
  })()`)) as Record<string, string>;
}

describe('theme reach defects', () => {
  it("a theme's control padding widens a menu item's sides, not its top and bottom", async () => {
    const pad = await styleOf(
      '<we-menu-item>Rename</we-menu-item>',
      'we-menu-item',
      '[part=base]',
      ['padding-top', 'padding-left'],
      { '--we-theme-control-padding-x': '16px' },
    );
    expect(pad).toEqual({ 'padding-top': '8px', 'padding-left': '16px' });
  });

  it("a theme's tree height reaches its rows", async () => {
    const row = await styleOf(
      '<we-tree-item label="Notes"></we-tree-item>',
      'we-tree-item',
      '[part=row]',
      ['min-height'],
      { '--we-theme-tree-height': '28px' },
    );
    expect(row['min-height']).toBe('28px');
  });

  it("a theme sets a tile avatar's corner without moving a person's", async () => {
    const theme = { '--we-theme-avatar--tile-radius': '8px', '--we-theme-avatar-radius': '50%' };
    const tile = await styleOf(
      '<we-avatar shape="tile" size="md" initials="L H"></we-avatar>',
      'we-avatar',
      '[part=base]',
      ['border-top-left-radius'],
      theme,
    );
    const face = await styleOf(
      '<we-avatar size="md" initials="L H"></we-avatar>',
      'we-avatar',
      '[part=base]',
      ['border-top-left-radius'],
      theme,
    );
    expect(tile['border-top-left-radius']).toBe('8px');
    expect(face['border-top-left-radius']).toBe('50%');
  });
});
