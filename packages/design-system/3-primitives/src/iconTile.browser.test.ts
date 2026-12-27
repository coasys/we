/**
 * `we-icon-tile` is square at its size, its glyph a little over half of it, and the theme reaches
 * its size, corners and glyph per size.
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

async function tile(
  vars: Record<string, string>,
  attrs: string,
): Promise<{ w: number; h: number; glyph: number; r: string }> {
  return (await page.evaluate(`(async () => {
    document.body.replaceChildren();
    const wrap = document.createElement('div');
    for (const [k, v] of Object.entries(${JSON.stringify(vars)})) wrap.style.setProperty(k, v);
    wrap.innerHTML = '<we-icon-tile ${attrs}></we-icon-tile>';
    document.body.append(wrap);
    const t = wrap.firstElementChild;
    await t.updateComplete;
    await t.shadowRoot.querySelector('we-icon').updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const box = t.getBoundingClientRect();
    const icon = t.shadowRoot.querySelector('we-icon').getBoundingClientRect();
    const base = t.shadowRoot.querySelector('[part=base]');
    return { w: box.width, h: box.height, glyph: Math.round(icon.height), r: getComputedStyle(base).borderTopLeftRadius };
  })()`)) as { w: number; h: number; glyph: number; r: string };
}

describe('we-icon-tile', () => {
  it('is square at its size, with its glyph a little over half of it', async () => {
    expect(Object.values(await tile({}, 'name="users" size="sm"')).slice(0, 3)).toEqual([24, 24, 14]);
    expect(Object.values(await tile({}, 'name="users" size="md"')).slice(0, 3)).toEqual([28, 28, 16]);
    expect(Object.values(await tile({}, 'name="users" size="lg"')).slice(0, 3)).toEqual([34, 34, 18]);
  });

  it('takes its height, corners and glyph from the theme for one size', async () => {
    const t = await tile(
      {
        '--we-theme-icon-tile-size-sm-height': '28px',
        '--we-theme-icon-tile-size-sm-radius': '8px',
        '--we-theme-icon-tile-size-sm-icon-size': '16px',
      },
      'name="users" size="sm"',
    );
    expect([t.w, t.h, t.glyph, t.r]).toEqual([28, 28, 16, '8px']);
  });
});
