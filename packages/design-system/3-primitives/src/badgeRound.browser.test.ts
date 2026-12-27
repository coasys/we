/**
 * A count badge is round: one or two characters are as wide as the badge is tall, so `r: full` draws
 * a circle, and a 3 beside a 12 is the same shape. Longer words keep their padding, and so does an
 * author's own.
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

/** A `data-p` attribute holding props as JSON. */
const p = (props: Record<string, unknown>) => `data-p='${JSON.stringify(props)}'`;
describe('a count badge', () => {
  const size = (label: string, props: Record<string, unknown> = {}) =>
    draw<[number, number]>(
      `<we-badge size="sm" ${p({ r: 'full', ...props })}>${label}</we-badge>`,
      '[box(base).width, box(base).height]',
    );

  it('is as wide as it is tall for one or two characters', async () => {
    for (const label of ['3', '12']) {
      const [w, h] = await size(label);
      expect(Math.abs(w - h), `${label}: ${w}×${h}`).toBeLessThan(0.5);
    }
  });

  it('keeps its padding for a longer label', async () => {
    const [w, h] = await size('190');
    expect(w).toBeGreaterThan(h + 8);
  });

  it('keeps an author’s own padding', async () => {
    const [w, h] = await size('3', { px: '400' });
    expect(w).toBeGreaterThan(h);
  });

  it('stays round when its count changes in place', async () => {
    const [w, h] = await draw<[number, number]>(
      `<we-badge size="sm" ${p({ r: 'full' })}>9</we-badge>`,
      `(async () => {
        host.firstChild.data = '10';
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const b = box(base);
        return [b.width, b.height];
      })()`,
    );
    expect(Math.abs(w - h)).toBeLessThan(0.5);
  });
});
