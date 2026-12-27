/**
 * A link is told from its words by colour at rest and by a line under the pointer and on focus. A
 * theme places and thickens the line, can turn the hover line off, and can underline links in running
 * text, which reaches a we-link inside a we-text and markdown's links, and never a link elsewhere.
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
  await page.addStyleTag({ content: ':root { --we-theme-state-duration: 0s; }' });
});

afterAll(async () => {
  await browser?.close();
});

interface Line {
  line: string;
  offset: string;
  thickness: string;
}

/** Draw `markup` under root `vars`, and read the line on every link: we-link's inner anchor, and markdown's. */
async function lines(
  markup: string,
  vars: Record<string, string> = {},
  props: Record<string, Record<string, string>> = {},
): Promise<Record<string, Line>> {
  await page.mouse.move(790, 590);
  return (await page.evaluate(`(async () => {
    const root = document.documentElement;
    root.removeAttribute('style');
    for (const [k, v] of Object.entries(${JSON.stringify(vars)})) root.style.setProperty(k, v);
    document.body.innerHTML = ${JSON.stringify(markup)};
    for (const [id, own] of Object.entries(${JSON.stringify(props)})) Object.assign(document.querySelector('[data-id="' + id + '"]'), own);
    for (const el of document.querySelectorAll('*')) await el.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const read = (a) => {
      const cs = getComputedStyle(a);
      return { line: cs.textDecorationLine, offset: cs.textUnderlineOffset, thickness: cs.textDecorationThickness };
    };
    const out = {};
    for (const el of document.querySelectorAll('[data-id]')) {
      out[el.dataset.id] = read(el.shadowRoot.querySelector('a'));
    }
    return out;
  })()`)) as Record<string, Line>;
}

const PROSE = `<we-text>Read <we-link data-id="prose" href="#a">the guide</we-link> first.</we-text>`;
const BARE = `<we-link data-id="bare" href="#b">Settings</we-link>`;
const MD = `<we-markdown data-id="md" content="See [the guide](#c) first."></we-markdown>`;

describe('a link at rest', () => {
  it('is bare unless the theme underlines links in running text, and then only those', async () => {
    const plain = await lines(PROSE + BARE + MD);
    expect([plain.prose.line, plain.bare.line, plain.md.line]).toEqual(['none', 'none', 'none']);

    const held = await lines(PROSE + BARE + MD, { '--we-theme-prose-link-decoration': 'underline' });
    expect([held.prose.line, held.bare.line, held.md.line]).toEqual(['underline', 'none', 'underline']);
  });

  it("takes the theme's own link line ahead of the running-text one, and a node's own ahead of both", async () => {
    const theme = await lines(PROSE + BARE, { '--we-theme-link-text-decoration': 'underline' });
    expect([theme.prose.line, theme.bare.line]).toEqual(['underline', 'underline']);

    const own = await lines(
      `<we-text>Read <we-link data-id="own" href="#a">this</we-link></we-text>`,
      { '--we-theme-prose-link-decoration': 'underline' },
      { own: { textDecoration: 'none' } },
    );
    expect(own.own.line).toBe('none');
  });

  it('sits the line where the theme says, as thick as it says', async () => {
    const set = await lines(BARE + MD, {
      '--we-theme-link-text-decoration': 'underline',
      '--we-theme-link-underline-offset': '5px',
      '--we-theme-link-underline-thickness': '3px',
    });
    expect([set.bare.offset, set.bare.thickness]).toEqual(['5px', '3px']);
    expect([set.md.offset, set.md.thickness]).toEqual(['5px', '3px']);
    const plain = await lines(BARE);
    expect(plain.bare.offset).toBe('2px');
  });
});

describe('a link under the pointer', () => {
  async function hovered(vars: Record<string, string> = {}) {
    await lines(BARE, vars);
    const box = (await page.evaluate(`(() => {
      const r = document.querySelector('we-link').shadowRoot.querySelector('a').getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`)) as { x: number; y: number };
    await page.mouse.move(box.x, box.y);
    await page.waitForTimeout(30);
    return (await page.evaluate(`(() => {
      const cs = getComputedStyle(document.querySelector('we-link').shadowRoot.querySelector('a'));
      return { line: cs.textDecorationLine, thickness: cs.textDecorationThickness };
    })()`)) as { line: string; thickness: string };
  }

  it('is underlined, the cue beside its colour, unless the theme turns that off', async () => {
    expect(await hovered()).toEqual({ line: 'underline', thickness: '2px' });
    expect((await hovered({ '--we-theme-link-hover-decoration': 'none' })).line).toBe('none');
  });
});
