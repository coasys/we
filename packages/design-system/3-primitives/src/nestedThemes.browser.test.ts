/**
 * A theme drawn inside another: a card in the Look section, a library preview, any `theme:` node.
 * What it draws must be its own and nothing of the theme around it, so a card looks the same in any
 * space. Each test reads a theme drawn alone, then the same theme drawn inside another, and asks
 * that they match.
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
  await page.addStyleTag({ content: ':root { --we-theme-state-duration: 0s; }' });
});

afterAll(async () => {
  await browser?.close();
});

/** Colours of `props` on a `we-text` drawn in `inner`, itself inside `outer` on the document (or none). */
async function colours(inner: Record<string, unknown>, outer: Record<string, unknown> | null): Promise<string[]> {
  return (await page.evaluate(`(async () => {
    const root = document.documentElement;
    WE.clearThemeVars(root);
    root.removeAttribute('style');
    const outer = ${JSON.stringify(outer)};
    if (outer) WE.applyThemeVars(root, outer, { crossFade: false });
    document.body.innerHTML = '<div id="card"><we-text bg="page" color="text-muted" border="1px solid border">Aa</we-text><we-text bg="accent">x</we-text><we-text bg="surface">x</we-text></div>';
    WE.applyThemeVars(document.getElementById('card'), ${JSON.stringify(inner)}, { crossFade: false });
    for (const el of document.body.querySelectorAll('*')) await el.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const parts = [...document.querySelectorAll('we-text')].map((el) => getComputedStyle(el.shadowRoot.querySelector('[part=base]')));
    return [parts[0].backgroundColor, parts[0].color, parts[0].borderTopColor, parts[1].backgroundColor, parts[2].backgroundColor];
  })()`)) as string[];
}

describe('a theme inside another', () => {
  const inners: Record<string, Record<string, unknown>> = {
    'a named theme': { themeName: 'retro' },
    'a light theme with only a hue': { polarity: 'light', accentHue: 150 },
    'a theme that states almost nothing': { accentHue: 30 },
  };
  for (const [name, inner] of Object.entries(inners))
    for (const outer of ['slate', 'cyberpunk', 'dark'])
      it(`draws ${name} the same inside ${outer} as alone`, async () => {
        const alone = await colours(inner, null);
        expect(await colours(inner, { themeName: outer })).toEqual(alone);
      });
});
