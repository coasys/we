/**
 * Words a theme can say that a converted design needed and the vocabulary once lacked, written as a
 * theme and read off the page: the theme goes through `applyThemeVars`, as an installed one does, so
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
  await page.addStyleTag({ content: ':root { --we-theme-state-duration: 0s; }' });
});

afterAll(async () => {
  await browser?.close();
});

/**
 * Apply `theme` to the document, draw `markup`, and read `props` from the element `select` names
 * (`we-text`, `#row`), or from its base part where it has a shadow root and `part` is given.
 */
async function read(
  markup: string,
  theme: Record<string, unknown>,
  props: string[],
  select = 'body > :first-child',
  part?: string,
): Promise<Record<string, string>> {
  return (await page.evaluate(`(async () => {
    const root = document.documentElement;
    WE.clearThemeVars(root);
    root.removeAttribute('style');
    WE.applyThemeVars(root, ${JSON.stringify(theme)}, { crossFade: false });
    document.body.innerHTML = ${JSON.stringify(markup)};
    for (const el of document.body.querySelectorAll('*')) await el.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const el = document.querySelector(${JSON.stringify(select)});
    const target = ${JSON.stringify(part ?? null)} ? el.shadowRoot.querySelector('[part=' + ${JSON.stringify(part ?? '')} + ']') : el;
    const cs = getComputedStyle(target);
    return Object.fromEntries(${JSON.stringify(props)}.map((p) => [p, cs.getPropertyValue(p)]));
  })()`)) as Record<string, string>;
}

describe('the slant of a type role or a component', () => {
  it("sets a role's words in italic, and leaves them upright where the theme says nothing", async () => {
    const ingress = '<we-text variant="body">Lead</we-text>';
    expect((await read(ingress, {}, ['font-style'], 'we-text', 'base'))['font-style']).toBe('normal');
    const italic = await read(
      ingress,
      { typeStyles: { body: { fontStyle: 'italic' } } },
      ['font-style'],
      'we-text',
      'base',
    );
    expect(italic['font-style']).toBe('italic');
  });

  it('slants one heading level and not the others', async () => {
    const theme = { typeStyles: { heading: { levels: { lg: { fontStyle: 'italic' } } } } };
    const lg = await read('<we-text variant="heading-lg">Masthead</we-text>', theme, ['font-style'], 'we-text', 'base');
    expect(lg['font-style']).toBe('italic');
    const md = await read('<we-text variant="heading-md">Section</we-text>', theme, ['font-style'], 'we-text', 'base');
    expect(md['font-style']).toBe('normal');
  });

  it("slants one component, or one variant of it, through the component's type keys", async () => {
    const theme = { components: { text: { variants: { ingress: { fontStyle: 'italic' } } } } };
    const ingress = await read('<we-text variant="ingress">Lead</we-text>', theme, ['font-style'], 'we-text', 'base');
    expect(ingress['font-style']).toBe('italic');
    const body = await read('<we-text variant="body">Words</we-text>', theme, ['font-style'], 'we-text', 'base');
    expect(body['font-style']).toBe('normal');
    const badge = await read(
      '<we-badge>New</we-badge>',
      { components: { badge: { fontStyle: 'italic' } } },
      ['font-style'],
      'we-badge',
      'base',
    );
    expect(badge['font-style']).toBe('italic');
  });
});
