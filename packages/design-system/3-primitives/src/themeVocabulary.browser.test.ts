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
        "export { dividersSheet, dividersValue } from '../utils/src/dividers.ts';",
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

describe("the theme's divider, a double line, and rules between a box's children", () => {
  const line = ['border-top-width', 'border-top-style', 'border-top-color'];

  it('draws a we-divider as it always did where the theme says nothing', async () => {
    const plain = await read('<we-divider></we-divider>', {}, line, 'we-divider', 'base');
    expect(plain['border-top-width']).toBe('1px');
    expect(plain['border-top-style']).toBe('solid');
    const role = await read('<span style="color: var(--we-role-divider)">x</span>', {}, ['color']);
    expect(plain['border-top-color']).toBe(role.color);
  });

  it("draws a we-divider in the theme's divider keys, and a double one in two lines", async () => {
    const theme = { components: { divider: { border: '#ff0000', borderWidth: '2px', borderStyle: 'dashed' } } };
    const themed = await read('<we-divider></we-divider>', theme, line, 'we-divider', 'base');
    expect(themed).toEqual({
      'border-top-width': '2px',
      'border-top-style': 'dashed',
      'border-top-color': 'rgb(255, 0, 0)',
    });
    // The line only: the keys draw no box round the divider.
    const box = ['border-bottom-width', 'border-left-width', 'border-right-width'];
    expect(await read('<we-divider></we-divider>', theme, box, 'we-divider', 'base')).toEqual({
      'border-bottom-width': '0px',
      'border-left-width': '0px',
      'border-right-width': '0px',
    });
    expect(await read('<we-divider></we-divider>', theme, box, 'we-divider')).toEqual({
      'border-bottom-width': '0px',
      'border-left-width': '0px',
      'border-right-width': '0px',
    });
    const double = await read('<we-divider variant="double"></we-divider>', {}, line, 'we-divider', 'base');
    expect(double['border-top-width']).toBe('3px');
    expect(double['border-top-style']).toBe('double');
    // A thickness the element gives itself goes ahead of the theme's.
    const own = await read('<we-divider thickness="5px"></we-divider>', theme, line, 'we-divider', 'base');
    expect(own['border-top-width']).toBe('5px');
  });

  it('rules between the children of a box, not before the first, in the theme divider', async () => {
    await page.evaluate(`(() => {
      const sheet = document.createElement('style');
      sheet.textContent = WE.dividersSheet();
      document.head.append(sheet);
    })()`);
    const box = (attr: string) => `<div ${attr}><div id="a">A</div><div id="b">B</div><div id="c">C</div></div>`;
    const top = `data-we-dividers="${await page.evaluate(`WE.dividersValue(true, 'column')`)}"`;
    const theme = { components: { divider: { border: '#00ff00' } } };
    const first = await read(box(top), theme, ['border-top-width'], '#a');
    const second = await read(box(top), theme, ['border-top-width', 'border-top-style', 'border-top-color'], '#b');
    expect(first['border-top-width']).toBe('0px');
    expect(second).toEqual({
      'border-top-width': '1px',
      'border-top-style': 'solid',
      'border-top-color': 'rgb(0, 255, 0)',
    });
    const left = `data-we-dividers="${await page.evaluate(`WE.dividersValue('double', 'row')`)}"`;
    const row = await read(box(left), {}, ['border-left-width', 'border-left-style', 'border-top-width'], '#c');
    expect(row).toEqual({ 'border-left-width': '3px', 'border-left-style': 'double', 'border-top-width': '0px' });
    const reversed = await page.evaluate(`WE.dividersValue('dashed', 'column', true)`);
    expect(reversed).toBe('bottom dashed');
  });

  it('rules between children the template renderer has wrapped in box-less elements', async () => {
    // Each node in its own `display: contents` wrapper, and a `$each`'s items in one more.
    const wrap = (inner: string) => `<div style="display: contents" data-we-boxless>${inner}</div>`;
    const top = `data-we-dividers="${await page.evaluate(`WE.dividersValue(true, 'column')`)}"`;
    const box = `<div ${top}>${wrap('<div id="a">A</div>')}${wrap('<div id="b">B</div>')}${wrap(
      wrap('<div id="c">C</div>') + wrap('<div id="d">D</div>'),
    )}</div>`;
    const width = async (id: string) => (await read(box, {}, ['border-top-width'], `#${id}`))['border-top-width'];
    expect(await width('a')).toBe('0px');
    expect(await width('b')).toBe('1px');
    expect(await width('c')).toBe('1px');
    expect(await width('d')).toBe('1px');
    // A list's first item, when the list is the box's only child, has nothing before it.
    const list = `<div ${top}>${wrap(wrap('<div id="e">E</div>') + wrap('<div id="f">F</div>'))}</div>`;
    expect((await read(list, {}, ['border-top-width'], '#e'))['border-top-width']).toBe('0px');
    expect((await read(list, {}, ['border-top-width'], '#f'))['border-top-width']).toBe('1px');
  });
});

describe('muted words and fields on an inverse surface', () => {
  const band = '<we-text bg="surface-inverse"><we-input id="in"></we-input></we-text><we-input id="out"></we-input>';
  const look = ['background-color', 'border-top-color'];

  it("draws a field inside an inverse surface from the theme's inverse field roles", async () => {
    const theme = { roles: { fieldInverse: '#112233', fieldInverseBorder: '#445566' } };
    expect(await read(band, theme, look, '#in', 'base')).toEqual({
      'background-color': 'rgb(17, 34, 51)',
      'border-top-color': 'rgb(68, 85, 102)',
    });
    // Outside it, a field is the page's.
    const out = await read(band, theme, look, '#out', 'base');
    expect(out['background-color']).not.toBe('rgb(17, 34, 51)');
  });

  it('draws it as any other field where the theme sets no inverse field roles', async () => {
    const inside = await read(band, {}, look, '#in', 'base');
    const outside = await read(band, {}, look, '#out', 'base');
    expect(inside).toEqual(outside);
  });

  it('draws muted words on an inverse surface as its words, thinned', async () => {
    const words = await read(
      '<span id="m" style="color: var(--we-role-on-inverse-muted)">x</span><span id="w" style="color: var(--we-role-on-inverse)">x</span>',
      { roles: { onInverse: '#ffffff' } },
      ['color'],
      '#m',
    );
    // A white has no hue: some Chrome builds write it `none`, others a number.
    expect(words.color).toMatch(/^oklch\(0\.99\d* [\d.e-]+ (?:[\d.]+|none) \/ 0\.75\)$/);
  });
});

describe('a tone, and an inverse surface, reach a theme colour stated as a role', () => {
  const bg = ['background-color'];

  it('draws a component the theme fills with the accent in the tone around it', async () => {
    const theme = { components: { blockquote: { fill: 'accent' } } };
    const markup =
      '<we-text tone="teal"><we-blockquote id="toned">x</we-blockquote></we-text><we-blockquote id="plain">x</we-blockquote><span id="teal" style="color: var(--we-role-teal)">t</span><span id="accent" style="color: var(--we-role-accent)">a</span>';
    const toned = await read(markup, theme, bg, '#toned', 'base');
    const plain = await read(markup, theme, bg, '#plain', 'base');
    const teal = (await read(markup, theme, ['color'], '#teal')).color;
    const accent = (await read(markup, theme, ['color'], '#accent')).color;
    expect(teal).not.toBe(accent);
    expect(toned['background-color']).toBe(teal);
    expect(plain['background-color']).toBe(accent);
  });

  it("draws a type role's colour stated as a role in the tone too", async () => {
    const theme = { typeStyles: { heading: { color: 'accent-text' } } };
    const markup =
      '<we-text tone="teal"><we-text id="toned" variant="heading-md">x</we-text></we-text><span id="teal" style="color: var(--we-role-teal-text)">t</span>';
    const toned = (await read(markup, theme, ['color'], '#toned', 'base')).color;
    expect(toned).toBe((await read(markup, theme, ['color'], '#teal')).color);
  });

  it('draws a field the theme fills with the field role in the inverse field role, inside an inverse surface', async () => {
    const theme = { components: { input: { fill: 'field' } }, roles: { fieldInverse: '#112233' } };
    const markup = '<we-text bg="surface-inverse"><we-input id="in"></we-input></we-text>';
    expect(await read(markup, theme, bg, '#in', 'base')).toEqual({ 'background-color': 'rgb(17, 34, 51)' });
  });
});
