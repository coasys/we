/**
 * A component's own variables reach only that component, not one of its kind nested inside it.
 *
 * A DS prop is written as a custom property on the element (`--we-modal-height`) and read in its
 * own shadow root. Custom properties inherit, so a modal opened inside a sized modal (the discard
 * prompt inside the create-space dialog) read the outer one's height, width and padding for every
 * prop it did not set itself, and stretched to the outer dialog's box.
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

describe('a modal inside a modal', () => {
  it('keeps its own size, not the one around it', async () => {
    const r = await lay<{ outer: number; inner: number; alone: number }>(
      `<we-modal id="outer" ${p({ height: '560px', maxHeight: '560px', size: 'lg' })}>
        <we-text>The dialog behind</we-text>
        <we-modal id="inner" ${p({ size: 'sm' })}><we-text>Discard the changes?</we-text></we-modal>
      </we-modal>
      <we-modal id="alone" ${p({ size: 'sm' })}><we-text>Discard the changes?</we-text></we-modal>`,
      `() => {
        const base = (sel) => document.querySelector(sel).shadowRoot.querySelector('[part=base]').getBoundingClientRect();
        return { outer: base('#outer').height, inner: base('#inner').height, alone: base('#alone').height };
      }`,
    );
    expect(r.outer).toBeGreaterThan(500);
    expect(Math.abs(r.inner - r.alone)).toBeLessThan(1);
  });
});
