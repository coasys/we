/**
 * A code block's look is the theme's to restate: its fill, words and room, for every code element
 * and for block or inline alone. It used to pass its mode's look as if the author had written it,
 * which outranks any theme, so `components.code` reached nothing. Unthemed, it draws as it did.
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

/** Draw `markup` and read the code element's fill, words and padding. */
async function read(markup: string): Promise<string[]> {
  return (await page.evaluate(`(async () => {
    document.body.innerHTML = ${JSON.stringify(markup)};
    const host = document.querySelector('we-code');
    await host.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const base = getComputedStyle(host.shadowRoot.querySelector('[part=base]'));
    return [base.backgroundColor, base.color, base.padding, getComputedStyle(host).display];
  })()`)) as string[];
}

describe('a code element under a theme', () => {
  it('draws block and inline as before when the theme says nothing', async () => {
    const [blockFill, , blockPadding, blockDisplay] = await read('<we-code block>x</we-code>');
    expect(blockFill).toMatch(/^oklch\(0\.14 /);
    expect([blockPadding, blockDisplay]).toEqual(['12px 16px', 'block']);
    const [, , inlinePadding, inlineDisplay] = await read('<we-code>x</we-code>');
    expect([inlinePadding, inlineDisplay]).toEqual(['0px 4px', 'inline']);
  });

  it('sits inline in a sentence', async () => {
    const lines = await page.evaluate(`(async () => {
      document.body.innerHTML = '<p style="width: 400px; line-height: 20px; margin: 0">before <we-code>x()</we-code> after</p>';
      await document.querySelector('we-code').updateComplete;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return Math.round(document.querySelector('p').getBoundingClientRect().height / 20);
    })()`);
    expect(lines).toBe(1);
  });

  it("takes the theme's fill, words and padding for code", async () => {
    const [fill, text, padding] = await read(
      '<div style="--we-theme-code-fill: rgb(1, 2, 3); --we-theme-code-text: rgb(4, 5, 6); --we-theme-code-padding: 5px"><we-code block>x</we-code></div>',
    );
    expect([fill, text, padding]).toEqual(['rgb(1, 2, 3)', 'rgb(4, 5, 6)', '5px']);
  });

  it("takes the theme's block look for a block alone", async () => {
    const theme = '--we-theme-code--block-fill: rgb(7, 8, 9)';
    const [block] = await read(`<div style="${theme}"><we-code block>x</we-code></div>`);
    const [inline] = await read(`<div style="${theme}"><we-code>x</we-code></div>`);
    expect(block).toBe('rgb(7, 8, 9)');
    expect(inline).not.toBe('rgb(7, 8, 9)');
  });
});
