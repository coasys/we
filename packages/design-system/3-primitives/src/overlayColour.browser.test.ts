/**
 * An overlay's text colour, checked in a real browser.
 *
 * An overlay draws its own surface, so its text has to be that surface's text. It used to inherit
 * from wherever the overlay sat in the page, and a form opened from a dark band came up with light
 * text on a light sheet. jsdom resolves no inherited colours, so this mounts the real `we-modal`
 * from source in Chromium and reads what the browser computed.
 */
import path from 'node:path';

import { chromePath } from '@we/e2e/env';
import { build } from 'esbuild';
import { type Browser, chromium, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');

const TEXT = 'rgb(1, 2, 3)';
const BAND = 'rgb(250, 250, 250)';

const PAGE = `<!doctype html>
<html>
<head><style>:root { --we-role-text: ${TEXT}; } body { margin: 0; }</style></head>
<body><div id="band" style="color: ${BAND}"></div></body>
</html>`;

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
  page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  await page.setContent(PAGE);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
});

afterAll(async () => {
  await browser?.close();
});

it('gives a modal placed inside a coloured band the text of its own surface', async () => {
  const colour = await page.evaluate(async () => {
    const modal = document.createElement('we-modal');
    const words = document.createElement('p');
    words.textContent = 'Add to the programme';
    modal.append(words);
    document.getElementById('band')!.append(modal);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return getComputedStyle(words).color;
  });
  expect(colour).toBe(TEXT);
});
