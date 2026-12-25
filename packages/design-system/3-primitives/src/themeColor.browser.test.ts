/**
 * Colours a design states itself reach what draws them: a literal colour in a component key, the
 * selected text's colour and the text cursor, the accent gradient, and how far a hover moves a fill.
 *
 * The variables are the ones the theme writer produces for those settings (pinned in its own tests);
 * these prove the components read them.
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
async function base(
  markup: string,
  vars: Record<string, string>,
  props: string[],
  hover = false,
  part = 'base',
  pseudo: string | null = null,
) {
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
    const cs = getComputedStyle(target, ${JSON.stringify(pseudo)});
    return Object.fromEntries(${JSON.stringify(props)}.map((p) => [p, cs.getPropertyValue(p)]));
  })()`)) as Record<string, string>;
}

describe("a design's own colours", () => {
  it('paints a literal colour a component key carries', async () => {
    const s = await base(
      '<we-button variant="outline">Go</we-button>',
      { '--we-theme-button-fill': '#123456', '--we-theme-button-text': 'rgb(1 2 3)' },
      ['background-color', 'color'],
    );
    expect(s['background-color']).toBe('rgb(18, 52, 86)');
    expect(s.color).toBe('rgb(1, 2, 3)');
  });

  it("colours selected text, and keeps the text's own colour unless told", async () => {
    const read = (vars: Record<string, string>) =>
      base('<we-text color="rgb(200 0 0)">Words</we-text>', vars, ['color'], false, 'base', '::selection');
    expect((await read({})).color).toBe('rgb(200, 0, 0)');
    expect((await read({ '--we-role-text-selection-text': 'rgb(255 255 255)' })).color).toBe('rgb(255, 255, 255)');
  });

  it("draws a field's cursor in the caret colour, the text's own unless told", async () => {
    const read = async (vars: Record<string, string>) =>
      (await page.evaluate(`(async () => {
          const root = document.documentElement;
          root.removeAttribute('style');
          for (const [k, v] of Object.entries(${JSON.stringify(vars)})) root.style.setProperty(k, v);
          document.body.innerHTML = '<we-input></we-input>';
          const el = document.body.firstElementChild;
          await el.updateComplete;
          const input = el.shadowRoot.querySelector('input');
          return { caret: getComputedStyle(input).caretColor, text: getComputedStyle(input).color };
        })()`)) as { caret: string; text: string };
    const plain = await read({});
    expect(plain.caret).toBe(plain.text);
    expect((await read({ '--we-role-caret': 'rgb(0 128 255)' })).caret).toBe('rgb(0, 128, 255)');
  });

  it('draws the accent gradient a theme gives', async () => {
    const gradient = 'linear-gradient(90deg, rgb(124, 58, 237), rgb(219, 39, 119))';
    const s = await base(
      '<we-button variant="solid" gradient>Go</we-button>',
      { '--we-gradient-accent': gradient },
      ['background-image'],
      false,
      'base',
      '::before',
    );
    expect(s['background-image']).toBe(gradient);
    // And on any primitive whose fill names it, which used to read it as a colour and paint nothing.
    const text = await base('<we-text bg="gradient-accent">Go</we-text>', { '--we-gradient-accent': gradient }, [
      'background-image',
    ]);
    expect(text['background-image']).toBe(gradient);
  });

  it("moves a solid button's fill under the pointer by the theme's step, and not at all at zero", async () => {
    const fill = async (step: string | null, hover: boolean) =>
      (
        await base(
          '<we-button variant="solid">Go</we-button>',
          step === null ? {} : { '--we-state-hover': step },
          ['background-color'],
          hover,
        )
      )['background-color'];
    const rest = await fill(null, false);
    expect(await fill(null, true)).not.toBe(rest);
    expect(await fill('0', true)).toBe(rest);
  });
});
