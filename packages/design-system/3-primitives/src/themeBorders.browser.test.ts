/**
 * Borders a theme can shape, in a real browser: a component's border style and sides, held through
 * its states, and the `divider` and `fieldBorder` roles.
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
  // Instant states, so a hover is read where it lands rather than part way there.
  await page.addStyleTag({ content: ':root { --we-theme-state-duration: 0s; }' });
});

afterAll(async () => {
  await browser?.close();
});

/** Draw `markup` under root variables, optionally hover its first element, and read its base's styles. */
async function base(markup: string, vars: Record<string, string>, props: string[], hover = false, part = 'base') {
  await page.mouse.move(799, 599);
  await page.evaluate(`(async () => {
    const root = document.documentElement;
    root.removeAttribute('style');
    for (const [k, v] of Object.entries(${JSON.stringify(vars)})) root.style.setProperty(k, v);
    document.body.innerHTML = ${JSON.stringify(markup)};
    const el = document.body.firstElementChild;
    await el.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  })()`);
  if (hover) {
    await page.hover('body > :first-child');
    await page.waitForTimeout(100);
  }
  return (await page.evaluate(`(() => {
    const el = document.body.firstElementChild;
    const target = el.shadowRoot.querySelector(${JSON.stringify(`[part=${part}]`)}) ?? el;
    const cs = getComputedStyle(target);
    return Object.fromEntries(${JSON.stringify(props)}.map((p) => [p, cs.getPropertyValue(p)]));
  })()`)) as Record<string, string>;
}

const SIDES = ['border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width'];
const UNDERLINE = {
  '--we-theme-input-border-top-width': '0px',
  '--we-theme-input-border-right-width': '0px',
  '--we-theme-input-border-left-width': '0px',
};

describe('a component border a theme shapes', () => {
  it('draws a field as an underline, at rest and under the pointer', async () => {
    const markup = '<we-input placeholder="Name"></we-input>';
    expect(await base(markup, UNDERLINE, SIDES)).toEqual({
      'border-top-width': '0px',
      'border-right-width': '0px',
      'border-bottom-width': '1px',
      'border-left-width': '0px',
    });
    expect(await base(markup, UNDERLINE, SIDES, true)).toEqual({
      'border-top-width': '0px',
      'border-right-width': '0px',
      'border-bottom-width': '1px',
      'border-left-width': '0px',
    });
  });

  it('leaves a border the author wrote alone', async () => {
    const markup = '<we-input placeholder="Name" border="2px solid accent"></we-input>';
    const sides = await base(markup, UNDERLINE, SIDES);
    expect(sides['border-top-width']).toBe('2px');
  });

  it("draws the component's border in the theme's style", async () => {
    const markup = '<we-button variant="outline">Edit</we-button>';
    expect(
      (await base(markup, { '--we-theme-button-border-style': 'dashed' }, ['border-top-style']))['border-top-style'],
    ).toBe('dashed');
    expect((await base(markup, {}, ['border-top-style']))['border-top-style']).toBe('solid');
  });
});

describe('the divider and field border roles', () => {
  it("a field's edge is the field border, not every border", async () => {
    const vars = { '--we-role-field-border': 'rgb(11, 22, 33)', '--we-role-border': 'rgb(1, 2, 3)' };
    expect((await base('<we-input></we-input>', vars, ['border-top-color']))['border-top-color']).toBe(
      'rgb(11, 22, 33)',
    );
    expect(
      (await base('<we-select></we-select>', vars, ['border-top-color'], false, 'input-wrapper'))['border-top-color'],
    ).toBe('rgb(11, 22, 33)');
  });

  it('a divider is the divider role', async () => {
    const vars = { '--we-role-divider': 'rgb(44, 55, 66)', '--we-role-border': 'rgb(1, 2, 3)' };
    expect((await base('<we-divider></we-divider>', vars, ['border-top-color']))['border-top-color']).toBe(
      'rgb(44, 55, 66)',
    );
  });
});
