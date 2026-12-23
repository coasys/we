/**
 * A sideways row of thumbnails steps: an arrow at each end that has more beyond it, and that edge
 * faded. With its bar hidden and a mouse wheel unable to reach it, the row had no way along it.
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

/** Draw `markup`, then run `read` (an expression over `host`, `base` and `kids`) in the page. */
async function draw<T>(markup: string, read: string): Promise<T> {
  return (await page.evaluate(`(async () => {
    document.body.innerHTML = ${JSON.stringify(markup)};
    const host = document.body.firstElementChild;
    // Props as properties, the way the renderer sets them.
    for (const e of [host, ...host.querySelectorAll('[data-p]')]) if (e.dataset.p) Object.assign(e, JSON.parse(e.dataset.p));
    const all = [host, ...host.querySelectorAll('*')].filter((e) => e.updateComplete);
    await Promise.all(all.map((e) => e.updateComplete));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const base = host.shadowRoot.querySelector('[part=base]');
    const kids = [...host.children];
    const box = (e) => e.getBoundingClientRect();
    return ${read};
  })()`)) as T;
}

describe('a scroll area that steps sideways', () => {
  const STRIP = `<we-scroll-area step="x" style="display:block;width:300px"><div style="display:flex;width:900px;height:40px"></div></we-scroll-area>`;

  it('offers a way on, and none back, at the start', async () => {
    const seen = await draw<Record<string, boolean>>(
      STRIP,
      `({ back: !!host.shadowRoot.querySelector('[part=step-back]'), on: !!host.shadowRoot.querySelector('[part=step-on]'), fadedEnd: host.hasAttribute('data-more-end'), fadedStart: host.hasAttribute('data-more-start') })`,
    );
    expect(seen).toEqual({ back: false, on: true, fadedEnd: true, fadedStart: false });
  });

  it('moves along when its arrow is pressed, and then offers a way back', async () => {
    const seen = await draw<{ left: number; back: boolean }>(
      STRIP,
      `(async () => {
        host.shadowRoot.querySelector('[part=step-on] we-button').click();
        await new Promise((r) => setTimeout(r, 700));
        await host.updateComplete;
        return { left: base.scrollLeft, back: !!host.shadowRoot.querySelector('[part=step-back]') };
      })()`,
    );
    expect(seen.left).toBeGreaterThan(100);
    expect(seen.back).toBe(true);
  });

  it('draws nothing when the row fits', async () => {
    const seen = await draw<boolean>(
      `<we-scroll-area step="x" style="display:block;width:300px"><div style="display:flex;width:200px;height:40px"></div></we-scroll-area>`,
      `!!host.shadowRoot.querySelector('[part=step-on], [part=step-back]')`,
    );
    expect(seen).toBe(false);
  });
});
