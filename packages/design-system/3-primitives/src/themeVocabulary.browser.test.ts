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

describe('a second eyebrow and a second meta line', () => {
  const size = (variant: string, theme: Record<string, unknown>) =>
    read(`<we-text variant="${variant}">Words</we-text>`, theme, ['font-size', 'letter-spacing'], 'we-text', 'base');

  it('draws a footnote as the caption and an eyebrow as the overline until the theme sets them apart', async () => {
    const theme = { typeStyles: { caption: { size: '13px' }, overline: { letterSpacing: '0.5px' } } };
    expect((await size('footnote', theme))['font-size']).toBe('13px');
    expect((await size('eyebrow', theme))['letter-spacing']).toBe('0.5px');
  });

  it('sets each apart from its parent where the theme gives it its own', async () => {
    const theme = {
      typeStyles: {
        caption: { size: '13px' },
        footnote: { size: '11px' },
        overline: { letterSpacing: '0.5px' },
        eyebrow: { letterSpacing: '1.5px' },
      },
    };
    expect((await size('caption', theme))['font-size']).toBe('13px');
    expect((await size('footnote', theme))['font-size']).toBe('11px');
    expect((await size('overline', theme))['letter-spacing']).toBe('0.5px');
    expect((await size('eyebrow', theme))['letter-spacing']).toBe('1.5px');
  });

  it("is a role a component's type can name", async () => {
    const theme = { typeStyles: { overline: { size: '9px' } }, components: { badge: { type: 'eyebrow' } } };
    const badge = await read('<we-badge>New</we-badge>', theme, ['font-size'], 'we-badge', 'base');
    expect(badge['font-size']).toBe('9px');
  });
});

describe('shadow steps beyond four, and a shadow cast off one side', () => {
  const shadowOf = (shadow: string, theme: Record<string, unknown> = {}) =>
    read(`<we-text shadow="${shadow}">Panel</we-text>`, theme, ['box-shadow'], 'we-text', 'base');

  it('draws a step below sm and one above xl', async () => {
    const xs = (await shadowOf('xs'))['box-shadow'];
    const xxl = (await shadowOf('xxl'))['box-shadow'];
    expect(xs).toMatch(/ 0px 1px 0px 0px$/);
    expect(xxl).toMatch(/ 0px 25px 50px -12px$/);
  });

  it('casts a side shadow off that side only, and takes the theme’s own', async () => {
    expect((await shadowOf('left'))['box-shadow']).toMatch(/ -10px 0px 15px -3px$/);
    expect((await shadowOf('top'))['box-shadow']).toMatch(/ 0px -10px 15px -3px$/);
    const own = await shadowOf('left', { shadows: { left: '-6px 0 14px rgb(0 0 0 / 0.08)' } });
    expect(own['box-shadow']).toBe('rgba(0, 0, 0, 0.08) -6px 0px 14px 0px');
  });
});

describe('gradients a theme names', () => {
  it('draws a gradient by any name the theme gives, with ramp positions and roles inside as its colours', async () => {
    const theme = {
      accentHue: 263,
      gradients: { headline: 'linear-gradient(90deg, teal-400 45%, accent 90%)' },
    };
    const css = await read(
      '<we-text bg="gradient-headline">Words</we-text>',
      theme,
      ['background-image'],
      'we-text',
      'base',
    );
    const teal = (await read('<we-text bg="teal-400">x</we-text>', theme, ['background-color'], 'we-text', 'base'))[
      'background-color'
    ];
    const accent = (await read('<we-text bg="accent">x</we-text>', theme, ['background-color'], 'we-text', 'base'))[
      'background-color'
    ];
    expect(css['background-image']).toBe(`linear-gradient(90deg, ${teal} 45%, ${accent} 90%)`);
  });

  it('fills a component with one, through its fill key', async () => {
    const theme = {
      gradients: { brand: 'linear-gradient(90deg, rgb(1, 2, 3), rgb(4, 5, 6))' },
      components: { badge: { fill: 'gradient-brand' } },
    };
    const badge = await read('<we-badge>New</we-badge>', theme, ['background-image'], 'we-badge', 'base');
    expect(badge['background-image']).toBe('linear-gradient(90deg, rgb(1, 2, 3), rgb(4, 5, 6))');
  });
});

describe('a rule on a side the component never drew', () => {
  const sides = ['border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width'];

  it("moves a blockquote's rule to the side the theme names, in the rule's look", async () => {
    const theme = { components: { blockquote: { borderSides: 'top', border: 'accent', borderWidth: '4px' } } };
    const top = await read(
      '<we-blockquote>Quoted</we-blockquote>',
      theme,
      [...sides, 'border-top-style'],
      'we-blockquote',
      'base',
    );
    expect(top).toEqual({
      'border-top-width': '4px',
      'border-right-width': '0px',
      'border-bottom-width': '0px',
      'border-left-width': '0px',
      'border-top-style': 'solid',
    });
    const x = await read(
      '<we-blockquote>Quoted</we-blockquote>',
      { components: { blockquote: { borderSides: 'x' } } },
      sides,
      'we-blockquote',
      'base',
    );
    expect(x).toEqual({
      'border-top-width': '0px',
      'border-right-width': '3px',
      'border-bottom-width': '0px',
      'border-left-width': '3px',
    });
  });

  it('keeps the rule down the left where the theme names no side', async () => {
    const plain = await read('<we-blockquote>Quoted</we-blockquote>', {}, sides, 'we-blockquote', 'base');
    expect(plain).toEqual({
      'border-top-width': '0px',
      'border-right-width': '0px',
      'border-bottom-width': '0px',
      'border-left-width': '3px',
    });
  });

  it("moves a table row's divider to the top, in a variant too", async () => {
    // The header variant names its sides on its own: a variant naming a side its component zeroed
    // still reads the component's zero, as it did before sides could be added.
    const theme = { components: { 'table-row': { variants: { header: { borderSides: 'y' } } } } };
    const moved = { components: { 'table-row': { borderSides: 'top' } } };
    const markup =
      '<we-table><we-table-row id="h" variant="header"><we-table-cell>A</we-table-cell></we-table-row><we-table-row id="r"><we-table-cell>B</we-table-cell></we-table-row></we-table>';
    const row = await read(markup, moved, ['border-top-width', 'border-bottom-width'], '#r', 'base');
    expect(row).toEqual({ 'border-top-width': '1px', 'border-bottom-width': '0px' });
    const header = await read(markup, theme, ['border-top-width', 'border-bottom-width'], '#h', 'base');
    expect(header).toEqual({ 'border-top-width': '1px', 'border-bottom-width': '1px' });
  });
});
