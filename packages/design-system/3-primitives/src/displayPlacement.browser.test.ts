/**
 * A primitive's `display` prop places the element itself, not only the box inside it.
 *
 * It went to `[part=base]` alone, and the element around it stayed `block`: a table of `we-text`
 * cells (`display: 'table-cell'` in rows of `display: 'table-row'`) drew as a stack of lines, and a
 * `we-text` given `display: 'inline'` still broke the line it sat in. The outer kinds (`inline*`,
 * `table*`, `contents`, `none`) belong to the element; the inner ones (`flex`, `grid`, `block`) stay
 * on base, where `lineClamp`'s `-webkit-box` also lives. jsdom has no layout, so a real browser is asked.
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

/** Props as properties, the way the renderer sets them, carried in a `data-p` attribute. */
const p = (props: Record<string, unknown>) => `data-p='${JSON.stringify(props)}'`;

/** Lay `html` out in the page, wait for every primitive in it to render, then run `measure`. */
async function lay<T>(html: string, measure: string): Promise<T> {
  return (await page.evaluate(`(async () => {
    document.body.innerHTML = ${JSON.stringify(html)};
    // Props as properties, the way the renderer sets them.
    for (const e of document.querySelectorAll('[data-p]')) Object.assign(e, JSON.parse(e.dataset.p));
    await Promise.all([...document.querySelectorAll('*')].map((el) => el.updateComplete));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const rect = (sel) => document.querySelector(sel).getBoundingClientRect();
    return (${measure})();
  })()`)) as T;
}

describe('a primitive’s display prop', () => {
  it('lays we-text cells out as a table', async () => {
    const cells = await lay<{ a: DOMRect; b: DOMRect; c: DOMRect; d: DOMRect }>(
      `<div style="display:table">
        <we-text ${p({ display: 'table-row' })}><we-text id="a" ${p({ display: 'table-cell' })}>Name</we-text><we-text id="b" ${p({ display: 'table-cell' })}>A much longer heading</we-text></we-text>
        <we-text ${p({ display: 'table-row' })}><we-text id="c" ${p({ display: 'table-cell' })}>Iris Okafor</we-text><we-text id="d" ${p({ display: 'table-cell' })}>x</we-text></we-text>
      </div>`,
      `() => ({ a: rect('#a').toJSON(), b: rect('#b').toJSON(), c: rect('#c').toJSON(), d: rect('#d').toJSON() })`,
    );
    // A row's cells sit side by side, and a column's cells share a left edge and a width.
    expect(Math.abs(cells.a.top - cells.b.top)).toBeLessThan(1);
    expect(cells.b.left).toBeGreaterThan(cells.a.right - 1);
    expect(cells.c.top).toBeGreaterThan(cells.a.top + 1);
    expect(Math.abs(cells.b.left - cells.d.left)).toBeLessThan(1);
    expect(Math.abs(cells.a.width - cells.c.width)).toBeLessThan(1);
  });

  it('keeps an inline we-text on the line it sits in', async () => {
    const r = await lay<{ before: DOMRect; text: DOMRect; after: DOMRect }>(
      `<p style="width:600px"><span id="before">Before</span> <we-text id="t" ${p({ display: 'inline' })}>in the middle</we-text> <span id="after">after</span></p>`,
      `() => ({ before: rect('#before').toJSON(), text: rect('#t').toJSON(), after: rect('#after').toJSON() })`,
    );
    expect(Math.abs(r.before.top - r.text.top)).toBeLessThan(3);
    expect(Math.abs(r.after.top - r.text.top)).toBeLessThan(3);
    expect(r.text.left).toBeGreaterThan(r.before.right - 1);
    expect(r.after.left).toBeGreaterThan(r.text.right - 1);
  });

  it('takes an element out of the layout with none', async () => {
    const h = await lay<number>(
      `<div id="wrap" style="display:flex;flex-direction:column;gap:20px"><we-text>one</we-text><we-text ${p({ display: 'none' })}>gone</we-text><we-text>two</we-text></div>`,
      `() => rect('#wrap').height`,
    );
    const shown = await lay<number>(
      `<div id="wrap" style="display:flex;flex-direction:column;gap:20px"><we-text>one</we-text><we-text>two</we-text></div>`,
      `() => rect('#wrap').height`,
    );
    // A hidden child takes no gap of its own.
    expect(Math.abs(h - shown)).toBeLessThan(1);
  });

  it('still clamps lines with lineClamp', async () => {
    const h = await lay<{ one: number; three: number }>(
      `<div style="width:120px"><we-text id="one" ${p({ lineClamp: 1 })}>${'word '.repeat(40)}</we-text><we-text id="three" ${p({ lineClamp: 3 })}>${'word '.repeat(40)}</we-text></div>`,
      `() => ({ one: rect('#one').height, three: rect('#three').height })`,
    );
    expect(h.three).toBeGreaterThan(h.one * 2.5);
    expect(h.three).toBeLessThan(h.one * 3.5);
  });
});
