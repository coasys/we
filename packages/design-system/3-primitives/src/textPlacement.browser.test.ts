/**
 * `we-text` places its words in its box when asked, `ax` and `ay`, and still truncates.
 *
 * Both props reached the element and set flex alignment on a block, which acts on neither: a text
 * given a height and `ay: 'center'` drew its words at the top. jsdom has no layout, so a real browser
 * is asked where the words are.
 */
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
});

afterAll(async () => {
  await browser?.close();
});

interface Placement {
  boxTop: number;
  boxBottom: number;
  boxLeft: number;
  boxRight: number;
  wordsTop: number;
  wordsBottom: number;
  wordsLeft: number;
  wordsRight: number;
  ellipsis: boolean;
}

/** Draw a `we-text` with these attributes and words, and say where its box and its words are. */
async function place(attrs: Record<string, string | true>, words: string, width = 300): Promise<Placement> {
  return (await page.evaluate(`(async () => {
    document.body.replaceChildren();
    const wrap = document.createElement('div');
    wrap.style.width = '${width}px';
    const t = document.createElement('we-text');
    for (const [k, v] of Object.entries(${JSON.stringify(attrs)})) t.setAttribute(k, v === true ? '' : v);
    t.textContent = ${JSON.stringify(words)};
    wrap.append(t);
    document.body.append(wrap);
    await t.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const base = t.shadowRoot.querySelector('[part=base]');
    const box = base.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(t);
    const w = range.getBoundingClientRect();
    const inner = t.shadowRoot.querySelector('[part=content]') ?? base;
    return {
      boxTop: box.top, boxBottom: box.bottom, boxLeft: box.left, boxRight: box.right,
      wordsTop: w.top, wordsBottom: w.bottom, wordsLeft: w.left, wordsRight: w.right,
      ellipsis: inner.scrollWidth > inner.clientWidth && getComputedStyle(inner).textOverflow === 'ellipsis',
    };
  })()`)) as Placement;
}

const mid = (a: number, b: number) => (a + b) / 2;

describe('we-text placement', () => {
  it('centres its words in a box taller than a line, with ay', async () => {
    const p = await place({ height: '40px', ay: 'center' }, 'centred');
    expect(p.boxBottom - p.boxTop).toBeCloseTo(40, 0);
    expect(Math.abs(mid(p.wordsTop, p.wordsBottom) - mid(p.boxTop, p.boxBottom))).toBeLessThan(1.5);
  });

  it('keeps its words at the top without ay, as before', async () => {
    const p = await place({ height: '40px' }, 'top');
    expect(p.wordsTop - p.boxTop).toBeLessThan(2);
  });

  it('still ends a long line in an ellipsis when centred', async () => {
    const p = await place({ height: '40px', ay: 'center', truncate: true }, 'x'.repeat(200), 120);
    expect(p.ellipsis).toBe(true);
    expect(p.boxRight - p.boxLeft).toBeCloseTo(120, 0);
    expect(Math.abs(mid(p.wordsTop, p.wordsBottom) - mid(p.boxTop, p.boxBottom))).toBeLessThan(1.5);
  });

  it('puts its words at the end of the line with ax', async () => {
    const p = await place({ ax: 'end' }, 'end');
    expect(p.boxRight - p.wordsRight).toBeLessThan(1.5);
  });

  it('centres each wrapped line with ax', async () => {
    const p = await place({ ax: 'center' }, 'short', 300);
    expect(Math.abs(mid(p.wordsLeft, p.wordsRight) - mid(p.boxLeft, p.boxRight))).toBeLessThan(1.5);
  });
});
