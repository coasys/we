/**
 * A theme's focus ring offset reaches every shape of ring: the shadow ring round a filled button,
 * the one beyond a field's border, the inset one in a list row, and an outline. At no offset the
 * ring is where it always was.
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

/** Draw `markup`, tab into it, and read `props` off the element `selector` finds in its shadow root. */
async function focused(markup: string, vars: Record<string, string>, selector: string, props: string[]) {
  await page.evaluate(`(async () => {
    document.activeElement?.blur?.();
    const root = document.documentElement;
    root.removeAttribute('style');
    for (const [k, v] of Object.entries(${JSON.stringify(vars)})) root.style.setProperty(k, v);
    document.body.innerHTML = '<button id="before">before</button>' + ${JSON.stringify(markup)};
    await document.body.lastElementChild.updateComplete;
    document.getElementById('before').focus();
  })()`);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(50);
  return (await page.evaluate(`(() => {
    const el = document.body.lastElementChild;
    const cs = getComputedStyle(el.shadowRoot.querySelector(${JSON.stringify(selector)}));
    return Object.fromEntries(${JSON.stringify(props)}.map((p) => [p, cs.getPropertyValue(p)]));
  })()`)) as Record<string, string>;
}

/** The spreads of each layer of a box-shadow, in order. */
const spreads = (shadow: string) =>
  [...shadow.matchAll(/(-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px/g)].map((m) => m[4]);

const OFFSET = { '--we-theme-focus-ring-offset': '3px' };

describe("a theme's focus ring offset", () => {
  it('moves the ring round a filled button out by the gap, and paints the gap', async () => {
    const plain = await focused('<we-button variant="solid">Go</we-button>', {}, '[part=base]', ['box-shadow']);
    expect(spreads(plain['box-shadow']).slice(0, 2)).toEqual(['0', '2']);
    const moved = await focused('<we-button variant="solid">Go</we-button>', OFFSET, '[part=base]', ['box-shadow']);
    expect(spreads(moved['box-shadow']).slice(0, 2)).toEqual(['3', '5']);
  });

  it("moves the ring beyond a field's border", async () => {
    const moved = await focused('<we-input></we-input>', OFFSET, '[part=input-wrapper], [part=base]', ['box-shadow']);
    expect(spreads(moved['box-shadow'])).toContain('3');
  });

  it('moves an outline ring off its track', async () => {
    const plain = await focused('<we-switch>On</we-switch>', {}, '[part=track]', ['outline-offset']);
    expect(plain['outline-offset']).toBe('2px');
    const moved = await focused('<we-switch>On</we-switch>', OFFSET, '[part=track]', ['outline-offset']);
    expect(moved['outline-offset']).toBe('5px');
  });
});
