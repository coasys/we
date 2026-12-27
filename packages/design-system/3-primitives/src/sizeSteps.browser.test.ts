/**
 * An icon's and an avatar's `size` may be a name, a numeric step of the shared size scale (100 is
 * 4px, so `450` is 18px), `text` (an icon the size of the words around it) or a CSS length, and a
 * theme's `scales.size` reaches the steps and the names that stand for them.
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
  for (const sheet of ['font', 'size', 'space', 'component', 'border']) {
    await page.addStyleTag({ content: readFileSync(path.join(tokens, `${sheet}.css`), 'utf8') });
  }
});

afterAll(async () => {
  await browser?.close();
});

/** The drawn size of one element: an icon's glyph box, an avatar's face. */
async function drawn(markup: string, rootVars: Record<string, string> = {}, then?: string): Promise<number> {
  return (await page.evaluate(`(async () => {
    const root = document.documentElement;
    root.removeAttribute('style');
    for (const [k, v] of Object.entries(${JSON.stringify(rootVars)})) root.style.setProperty(k, v);
    document.body.innerHTML = ${JSON.stringify(markup)};
    const el = document.body.querySelector('we-icon, we-avatar');
    await el.updateComplete;
    ${then ?? ''}
    await el.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const box = el.localName === 'we-icon' ? el.shadowRoot.querySelector('[role=img]') : el;
    return Math.round(box.getBoundingClientRect().height * 10) / 10;
  })()`)) as number;
}

describe('size steps', () => {
  it('sizes an icon by name, by step and by CSS length', async () => {
    expect(await drawn('<we-icon size="sm"></we-icon>')).toBe(24);
    expect(await drawn('<we-icon size="450"></we-icon>')).toBe(18);
    expect(await drawn('<we-icon size="325"></we-icon>')).toBe(13);
    expect(await drawn('<we-icon size="1050"></we-icon>')).toBe(42);
    expect(await drawn('<we-icon size="20px"></we-icon>')).toBe(20);
  });

  it('drops a length it set inline when the size goes back to a name', async () => {
    expect(await drawn('<we-icon size="20px"></we-icon>', {}, "el.size = 'sm';")).toBe(24);
    expect(await drawn('<we-icon size="450"></we-icon>', {}, "el.size = 'xs';")).toBe(16);
  });

  it('sizes an icon to the words around it with text', async () => {
    // 1.2 times the text by default: a glyph is drawn inside its box.
    expect(await drawn('<span style="font-size:15px"><we-icon size="text"></we-icon></span>')).toBe(18);
    expect(await drawn('<span style="font-size:20px"><we-icon size="text"></we-icon></span>')).toBe(24);
    // The theme's ratio.
    expect(
      await drawn('<span style="font-size:15px"><we-icon size="text"></we-icon></span>', {
        '--we-theme-icon-text-scale': '1',
      }),
    ).toBe(15);
  });

  it('sizes an avatar by name and by step', async () => {
    expect(await drawn('<we-avatar size="md" initials="A B"></we-avatar>')).toBe(40);
    expect(await drawn('<we-avatar size="850" initials="A B"></we-avatar>')).toBe(34);
    expect(await drawn('<we-avatar size="38px" initials="A B"></we-avatar>')).toBe(38);
  });

  it('takes a step and a name from the theme', async () => {
    // The step: every name standing for it follows, the icon's sm and the avatar's xs (both 600).
    expect(await drawn('<we-icon size="sm"></we-icon>', { '--we-theme-size-600': '26px' })).toBe(26);
    expect(await drawn('<we-avatar size="xs" initials="A"></we-avatar>', { '--we-theme-size-600': '26px' })).toBe(26);
    // One name alone, its step left as it was.
    expect(await drawn('<we-icon size="sm"></we-icon>', { '--we-theme-size-sm': '21px' })).toBe(21);
    expect(await drawn('<we-icon size="600"></we-icon>', { '--we-theme-size-sm': '21px' })).toBe(24);
    expect(await drawn('<we-avatar size="md" initials="A"></we-avatar>', { '--we-theme-avatar-size-md': '36px' })).toBe(
      36,
    );
  });
});
