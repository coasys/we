/**
 * Sizes a theme sets that used to stop short, in a real browser: fields drawn with an inline height,
 * a square button's width and a badge's floor, components that had no \`size\`, and a row's height.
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
    const target = ${JSON.stringify(part)} === 'host' ? el : (el.shadowRoot.querySelector(${JSON.stringify(`[part=${part}]`)}) ?? el);
    const cs = getComputedStyle(target);
    return Object.fromEntries(${JSON.stringify(props)}.map((p) => [p, cs.getPropertyValue(p)]));
  })()`)) as Record<string, string>;
}

describe('sizes a theme sets reach every component', () => {
  it("a select and a date picker take the input's height for their size, and their own over it", async () => {
    const input = { '--we-theme-input-size-md-height': '44px' };
    expect((await base('<we-select></we-select>', input, ['height'], false, 'input-wrapper')).height).toBe('44px');
    expect((await base('<we-date-picker></we-date-picker>', input, ['height'], false, 'input-wrapper')).height).toBe(
      '44px',
    );
    const own = { ...input, '--we-theme-select-size-md-height': '40px' };
    expect((await base('<we-select></we-select>', own, ['height'], false, 'input-wrapper')).height).toBe('40px');
  });

  it("a select's height for every size goes ahead of the input's for one size", async () => {
    const vars = { '--we-theme-input-size-md-height': '36px', '--we-theme-select-height': '38px' };
    expect((await base('<we-select></we-select>', vars, ['height'], false, 'input-wrapper')).height).toBe('38px');
  });

  it('a square button stays square at a themed height', async () => {
    const box = await base(
      '<we-button square icon="x" aria-label="Close"></we-button>',
      { '--we-theme-button-size-md-height': '30px' },
      ['width', 'height'],
    );
    expect(box).toEqual({ width: '30px', height: '30px' });
  });

  it("a badge's floor follows a themed height", async () => {
    const badge = await base(
      '<we-badge>3</we-badge>',
      { '--we-theme-badge-size-md-height': '16px' },
      ['min-width'],
      false,
      'host',
    );
    expect(badge['min-width']).toBe('16px');
  });

  it('a tag, a tab and a menu item take the theme for the size they are drawn at', async () => {
    expect(
      (await base('<we-tag size="sm">New</we-tag>', { '--we-theme-tag-size-sm-padding': '9px' }, ['padding-top']))[
        'padding-top'
      ],
    ).toBe('9px');
    expect(
      (await base('<we-tab size="lg">One</we-tab>', { '--we-theme-tab-size-lg-height': '48px' }, ['min-height']))[
        'min-height'
      ],
    ).toBe('48px');
    expect(
      (
        await base('<we-menu-item size="sm">Rename</we-menu-item>', { '--we-theme-menu-item-size-sm-height': '26px' }, [
          'min-height',
        ])
      )['min-height'],
    ).toBe('26px');
  });

  it("a row's height is its least, so a row whose words wrap still fits", async () => {
    const row = await base(
      '<we-menu-item style="width:80px">A label long enough to wrap onto lines</we-menu-item>',
      { '--we-theme-menu-item-height': '20px' },
      ['height'],
    );
    expect(parseFloat(row.height)).toBeGreaterThan(20);
  });
});
