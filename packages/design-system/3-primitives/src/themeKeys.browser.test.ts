/**
 * The smaller theme keys reach what they are for: the corner factor moves every default corner, the
 * scrollbar setting draws every scroll region's bar, and a surface image the theme carries as a
 * `data:` URL is drawn however large it is (up to the cap).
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
  // Headless Chrome hides scrollbars unless told not to, and one of these tests measures them.
  browser = await chromium.launch({ executablePath: chromePath(), ignoreDefaultArgs: ['--hide-scrollbars'] });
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

describe('the smaller theme keys', () => {
  // Glass per kind of surface: a theme frosts a component that has none, or changes a panel's own.
  it('frosts a component the theme gives glass', async () => {
    const filter = async (markup: string, vars: Record<string, string>) =>
      (await base(markup, vars, ['backdrop-filter']))['backdrop-filter'];
    expect(await filter('<we-badge>New</we-badge>', { '--we-theme-badge-glass': 'blur(10px)' })).toBe('blur(10px)');
    expect(await filter('<we-badge>New</we-badge>', {})).toBe('none');
    expect(await filter('<we-menu>x</we-menu>', { '--we-theme-menu-glass': 'blur(3px)' })).toBe('blur(3px)');
  });

  // A gradient is an image: a theme fills a component or one variant with it, and an element's own
  // bg keeps its colour.
  it('fills a component or a variant with the theme’s gradient', async () => {
    const image = async (markup: string, vars: Record<string, string>) =>
      (await base(markup, vars, ['background-image']))['background-image'];
    const grad = 'linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))';
    expect(await image('<we-badge>New</we-badge>', { '--we-theme-badge-fill-image': grad })).toBe(grad);
    expect(await image('<we-badge>New</we-badge>', {})).toBe('none');
    const solid = { '--we-theme-button--solid-fill-image': grad };
    expect(await image('<we-button variant="solid">Go</we-button>', solid)).toBe(grad);
    expect(await image('<we-button variant="ghost">Go</we-button>', solid)).toBe('none');
    expect(await image('<we-badge bg="danger">New</we-badge>', { '--we-theme-badge-fill-image': grad })).toBe('none');
  });

  it('moves every default corner by radiusScale, and leaves a pill a pill', async () => {
    const card = async (vars: Record<string, string>) =>
      (await base('<we-menu>x</we-menu>', vars, ['border-top-left-radius']))['border-top-left-radius'];
    const plain = parseFloat(await card({}));
    expect(plain).toBeGreaterThan(0);
    expect(parseFloat(await card({ '--we-theme-radius-scale': '2' }))).toBeCloseTo(plain * 2);
    expect(parseFloat(await card({ '--we-theme-radius-scale': '0' }))).toBe(0);
    const pill = await base('<we-button variant="solid" r="pill">Go</we-button>', { '--we-theme-radius-scale': '0' }, [
      'border-top-left-radius',
    ]);
    expect(parseFloat(pill['border-top-left-radius'])).toBeGreaterThan(100);
  });

  it("draws every scroll region's bar the theme's way", async () => {
    const read = async (vars: Record<string, string>) =>
      (await page.evaluate(`(async () => {
        const root = document.documentElement;
        root.removeAttribute('style');
        for (const [k, v] of Object.entries(${JSON.stringify(vars)})) root.style.setProperty(k, v);
        document.body.innerHTML = '<we-scroll-area height="50px"><div style="height:400px">x</div></we-scroll-area>';
        const el = document.body.firstElementChild;
        await el.updateComplete;
        const scroller = el.shadowRoot.querySelector('[part=base]') ?? el;
        return { width: scroller.offsetWidth - scroller.clientWidth, thumb: getComputedStyle(scroller, '::-webkit-scrollbar-thumb').backgroundColor };
      })()`)) as { width: number; thumb: string };
    const plain = await read({});
    const themed = await read({ '--we-scrollbar-width': '16px', '--we-scrollbar-thumb-background': 'rgb(255, 0, 0)' });
    expect(themed.width).toBe(16);
    expect(themed.width).not.toBe(plain.width);
    expect(themed.thumb).toBe('rgb(255, 0, 0)');
  });

  it('draws a large surface image the theme carries', async () => {
    // A ~150 KB PNG: one row of noise, base64'd, well over the size a short var would be.
    const bytes = new Uint8Array(110_000).map((_, i) => (i * 2654435761) % 251);
    const image = `url(data:image/png;base64,${Buffer.from(bytes).toString('base64')})`;
    const s = await base('<we-menu>x</we-menu>', { '--we-surface-image-surface-raised': image }, ['background-image']);
    expect(s['background-image'].startsWith('url("data:image/png;base64,')).toBe(true);
    expect(s['background-image'].length).toBeGreaterThan(140_000);
  });
});
