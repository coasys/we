/**
 * `we-docked-drawer` is part of the page, not in front of it: no scrim, no top layer, no trapped
 * focus, nothing behind it blocked. It overlays or pushes the content beside it, moves on the
 * theme's motion, and is drawn from the theme's surface keys.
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
  for (const sheet of ['font', 'size', 'space', 'component', 'border', 'color', 'shadow', 'z-index']) {
    await page.addStyleTag({ content: readFileSync(path.join(tokens, `${sheet}.css`), 'utf8') });
  }
});

afterAll(async () => {
  await browser?.close();
});

/**
 * A 600px-wide row: content, then the drawer, its width 200px. `--we-transition-300: 0s` unless the
 * test is about motion, so a drawer is read where it lands.
 */
async function draw(attrs: string, vars: Record<string, string> = { '--we-transition-300': '0s' }) {
  await page.evaluate(
    async ({ attrs, vars }) => {
      const root = document.documentElement;
      root.removeAttribute('style');
      for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
      document.body.innerHTML = `
        <button id="before">Before</button>
        <div id="box" style="position: relative; display: flex; width: 600px; height: 300px">
          <div id="content" style="flex: 1; min-width: 0"><button id="behind">Behind</button></div>
          <we-docked-drawer ${attrs} width="200px" label="Details">
            <button id="inside">Inside</button><button id="last">Last</button>
          </we-docked-drawer>
        </div>
        <button id="after">After</button>`;
      const drawer = document.querySelector('we-docked-drawer') as HTMLElement & { updateComplete: Promise<unknown> };
      await drawer.updateComplete;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
    },
    { attrs, vars },
  );
}

const rect = (selector: string) =>
  page.evaluate((selector) => {
    const el = document.querySelector(selector)!;
    const target = selector === 'we-docked-drawer' ? el.shadowRoot!.querySelector('[part=base]')! : el;
    const r = target.getBoundingClientRect();
    return { x: Math.round(r.x), width: Math.round(r.width) };
  }, selector);

const focused = () => page.evaluate(() => document.activeElement?.id ?? document.activeElement?.tagName);

const setOpen = (open: boolean) =>
  page.evaluate(async (open) => {
    const drawer = document.querySelector('we-docked-drawer') as HTMLElement & {
      open: boolean;
      updateComplete: Promise<unknown>;
    };
    drawer.open = open;
    await drawer.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
  }, open);

describe('we-docked-drawer: not modal', () => {
  it('has no scrim, is not in the top layer and claims no modality', async () => {
    await draw('open');
    const facts = await page.evaluate(() => {
      const drawer = document.querySelector('we-docked-drawer')!;
      const base = drawer.shadowRoot!.querySelector('[part=base]')!;
      return {
        backdrop: drawer.shadowRoot!.querySelector('[part=backdrop]') !== null,
        topLayer: drawer.matches(':popover-open'),
        role: base.getAttribute('role'),
        label: base.getAttribute('aria-label'),
        modal: base.getAttribute('aria-modal'),
      };
    });
    expect(facts).toEqual({ backdrop: false, topLayer: false, role: 'complementary', label: 'Details', modal: null });
  });

  it('leaves the content beside it under the pointer', async () => {
    await draw('open');
    const hit = await page.evaluate(() => {
      const behind = document.getElementById('behind')!.getBoundingClientRect();
      return document.elementFromPoint(behind.x + 2, behind.y + 2)?.id;
    });
    expect(hit).toBe('behind');
  });

  it('lets Tab walk in and out again, rather than holding focus inside', async () => {
    await draw('open');
    await page.focus('#last');
    await page.keyboard.press('Tab');
    expect(await focused()).toBe('after');
    await page.keyboard.press('Shift+Tab');
    expect(await focused()).toBe('last');
  });

  it('takes no focus when it opens', async () => {
    await draw('');
    await page.focus('#behind');
    await setOpen(true);
    expect(await focused()).toBe('behind');
  });

  it('asks to close on Escape from inside it, and hears no Escape from outside', async () => {
    await draw('open');
    await page.evaluate(() => {
      (window as unknown as { closes: number }).closes = 0;
      document.querySelector('we-docked-drawer')!.addEventListener('close', () => {
        (window as unknown as { closes: number }).closes += 1;
      });
    });
    await page.focus('#behind');
    await page.keyboard.press('Escape');
    await page.focus('#inside');
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => (window as unknown as { closes: number }).closes)).toBe(1);
  });

  it('gives focus back to where it came from when it closes on it', async () => {
    await draw('open');
    await page.focus('#behind');
    await page.keyboard.press('Tab');
    expect(await focused()).toBe('inside');
    await setOpen(false);
    expect(await focused()).toBe('behind');
  });

  it('is out of the tab order and under nothing once closed', async () => {
    await draw('');
    await page.focus('#behind');
    await page.keyboard.press('Tab');
    expect(await focused()).toBe('after');
    const hit = await page.evaluate(() => document.elementFromPoint(590, 150)?.id);
    expect(hit).toBe('content');
  });
});

describe('we-docked-drawer: where it goes', () => {
  it('overlays the content’s edge, leaving its width alone', async () => {
    await draw('open mode="overlay"');
    expect(await rect('#content')).toEqual({ x: 0, width: 600 });
    expect(await rect('we-docked-drawer')).toEqual({ x: 400, width: 200 });
  });

  it('pushes the content aside by its width', async () => {
    await draw('open mode="push"');
    expect(await rect('#content')).toEqual({ x: 0, width: 400 });
    expect(await rect('we-docked-drawer')).toEqual({ x: 400, width: 200 });
    await setOpen(false);
    expect((await rect('#content')).width).toBe(600);
  });

  it('docks to the left', async () => {
    await draw('open mode="overlay" side="left"');
    expect(await rect('we-docked-drawer')).toEqual({ x: 0, width: 200 });
  });
});

describe('we-docked-drawer: the theme', () => {
  it('moves on the theme’s duration and easing', async () => {
    await draw('mode="overlay"', { '--we-transition-300': '321ms', '--we-ease-standard': 'linear' });
    const motion = await page.evaluate(() => {
      const frame = document.querySelector('we-docked-drawer')!.shadowRoot!.querySelector('.frame')!;
      const cs = getComputedStyle(frame);
      return { property: cs.transitionProperty, duration: cs.transitionDuration, easing: cs.transitionTimingFunction };
    });
    expect(motion.property.split(', ')[0]).toBe('translate');
    expect(motion.duration.split(', ')[0]).toBe('0.321s');
    expect(motion.easing.split(', ')[0]).toBe('linear');
  });

  it('is drawn from its component keys: fill, the border on its inner edge, its shadow', async () => {
    await draw('open mode="overlay"', {
      '--we-transition-300': '0s',
      '--we-theme-docked-drawer-fill': 'rgb(1, 2, 3)',
      '--we-theme-docked-drawer-border': 'rgb(4, 5, 6)',
      '--we-theme-docked-drawer-shadow': 'rgb(7, 8, 9) 0px 0px 0px 3px',
    });
    const look = await page.evaluate(() => {
      const base = document.querySelector('we-docked-drawer')!.shadowRoot!.querySelector('[part=base]')!;
      const cs = getComputedStyle(base);
      return {
        fill: cs.backgroundColor,
        inner: cs.borderLeftColor,
        innerWidth: cs.borderLeftWidth,
        outerWidth: cs.borderRightWidth,
        shadow: cs.boxShadow,
      };
    });
    expect(look).toEqual({
      fill: 'rgb(1, 2, 3)',
      inner: 'rgb(4, 5, 6)',
      innerWidth: '1px',
      outerWidth: '0px',
      shadow: 'rgb(7, 8, 9) 0px 0px 0px 3px',
    });
  });

  it('frosts through the theme’s surface blur', async () => {
    await draw('open', { '--we-transition-300': '0s', '--we-theme-surface-blur': '6px' });
    const filter = await page.evaluate(
      () =>
        getComputedStyle(document.querySelector('we-docked-drawer')!.shadowRoot!.querySelector('[part=base]')!)
          .backdropFilter,
    );
    expect(filter).toBe('blur(6px)');
  });
});
