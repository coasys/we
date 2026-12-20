/**
 * The layout and text props a design reaches for draw what they say on a primitive: a grid's
 * columns, areas and gaps and a child's place in them, scale and its origin, a backdrop, italic and
 * tabular figures, a clamp to lines, and a snapping scroller.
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
describe('layout and text props on a primitive', () => {
  it('places a child across grid columns and in a named area, with gaps on each axis', async () => {
    const [spanned, named, second] = await draw<number[][]>(
      `<we-text ${p({ display: 'grid', gridColumns: '50px 70px 90px', rowGap: '10px', columnGap: '0px' })}>
         <we-text ${p({ gridColumn: '2 / 4' })}>a</we-text><we-text>b</we-text>
       </we-text>`,
      `kids.map((k) => [box(k).left - box(base).left, box(k).width, box(k).top - box(base).top])`,
    ).then(async (cells) => [
      cells[0],
      (
        await draw<number[][]>(
          `<we-text ${p({ display: 'grid', gridColumns: '50px 70px', gridAreas: ['side main'] })}><we-text ${p({ gridArea: 'main' })}>m</we-text></we-text>`,
          `kids.map((k) => [box(k).left - box(base).left, box(k).width])`,
        )
      )[0],
      cells[1],
    ]);
    expect(spanned.slice(0, 2)).toEqual([50, 160]);
    expect(named).toEqual([50, 70]);
    // The second child wraps to the next row, a row gap below the first.
    expect(second[2] - spanned[2]).toBeGreaterThanOrEqual(10);
  });

  it('keeps a plain gap on both axes when no axis is given its own', async () => {
    const [first, second] = await draw<number[][]>(
      `<we-text ${p({ display: 'grid', gridColumns: '50px 50px', gap: '12px' })}><we-text>a</we-text><we-text>b</we-text><we-text>c</we-text></we-text>`,
      `kids.map((k) => [box(k).left - box(base).left, box(k).top - box(base).top])`,
    );
    expect(second[0] - first[0]).toBe(62);
  });

  it('scales from the origin it is given, and draws a backdrop', async () => {
    const s = await draw<Record<string, string>>(
      `<we-text ${p({ scale: 1.5, transformOrigin: 'top left', backdropFilter: 'blur(8px)', bg: 'rgb(255 255 255 / 0.5)' })}>x</we-text>`,
      `({ t: getComputedStyle(base).transform, o: getComputedStyle(base).transformOrigin, b: getComputedStyle(base).backdropFilter })`,
    );
    expect(s.t).toBe('matrix(1.5, 0, 0, 1.5, 0, 0)');
    expect(s.o).toBe('0px 0px');
    expect(s.b).toBe('blur(8px)');
  });

  it('sets italic, tabular figures and unselectable text', async () => {
    const s = await draw<Record<string, string>>(
      `<we-text ${p({ fontStyle: 'italic', fontVariantNumeric: 'tabular-nums', userSelect: 'none' })}>12:30</we-text>`,
      `({ s: getComputedStyle(base).fontStyle, n: getComputedStyle(base).fontVariantNumeric, u: getComputedStyle(base).userSelect })`,
    );
    expect(s).toEqual({ s: 'italic', n: 'tabular-nums', u: 'none' });
  });

  it('clamps any text element to a number of lines', async () => {
    const words = 'lorem ipsum dolor sit amet '.repeat(40);
    const [one, clamped] = await draw<number[]>(
      `<we-text ${p({ width: '200px', lineHeight: '20px' })}>${words}</we-text>`,
      `[box(base).height]`,
    ).then(async ([full]) => [
      full,
      ...(await draw<number[]>(
        `<we-text ${p({ width: '200px', lineHeight: '20px', lineClamp: 2 })}>${words}</we-text>`,
        `[box(base).height]`,
      )),
    ]);
    expect(one).toBeGreaterThan(100);
    expect(clamped).toBe(40);
  });

  it('snaps a scroller to its children', async () => {
    const s = await draw<Record<string, string>>(
      `<we-text ${p({ scrollSnap: 'x mandatory', overflowX: 'auto' })}><we-text ${p({ scrollSnapAlign: 'start' })}>a</we-text></we-text>`,
      `({ t: getComputedStyle(base).scrollSnapType, a: getComputedStyle(kids[0]).scrollSnapAlign })`,
    );
    expect(s.t).toBe('x mandatory');
    expect(s.a).toBe('start');
  });

  // An inline badge sits on its line's baseline unless it says otherwise; `top` lifts it to the top
  // of a line box taller than it is. (A table cell's is the same property; Column, Row and Grid
  // carry `display: 'table-cell'` on their own element, where it centres the cell's content.)
  it('places an inline element on its line', async () => {
    const offset = (extra: Record<string, string>) =>
      draw<number>(
        `<we-text ${p({ lineHeight: '60px' })}>x<we-badge ${p(extra)}>b</we-badge></we-text>`,
        `box(kids[0]).top - box(base).top`,
      );
    // One after the other: each draw replaces the page.
    const plain = await offset({});
    const top = await offset({ verticalAlign: 'top' });
    expect(plain).toBeGreaterThan(5);
    expect(top).toBeLessThan(2);
  });

  // A design's pixel type grows with the reader's text size, as the steps do.
  it('grows a pixel font size and leading with the text size', async () => {
    const read = `[parseFloat(getComputedStyle(base).fontSize), parseFloat(getComputedStyle(base).lineHeight)]`;
    const markup = `<we-text ${p({ fontSize: '16px', lineHeight: '24px' })}>a</we-text>`;
    const atDefault = await draw<number[]>(markup, read);
    await page.evaluate(`document.documentElement.style.fontSize = '20px'`);
    try {
      expect(await draw<number[]>(markup, read)).toEqual([20, 30]);
    } finally {
      await page.evaluate(`document.documentElement.style.fontSize = ''`);
    }
    expect(atDefault).toEqual([16, 24]);
  });
});
