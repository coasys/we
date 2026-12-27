/**
 * A primitive's own look survives the DS sheet, in a real browser.
 *
 * Both sheets sit in `we-base`, and the DS sheet is adopted after the component's own, so at equal
 * specificity it decides. Its base rule reads each prop's variable with no fallback — `border-left:
 * var(--we-blockquote-border-left)` — and a variable nobody set makes that declaration invalid at
 * computed-value time, which puts the property back to its initial value. So a primitive that drew
 * something in its own `[part='base']` rule, on a property the DS sheet also declares, drew nothing:
 * every blockquote lost its rule and every link its underline, with no warning anywhere.
 *
 * The check is end to end: each primitive is drawn as it comes, and every property the DS sheet
 * declares from an unset variable is read with that sheet and without it. A difference is a look the
 * primitive asked for and never got. The fix is to say it as a default prop, where the theme reaches
 * it too, or in a rule specific enough to mean it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { chromePath } from '@we/e2e/env';
import { build } from 'esbuild';
import { type Browser, chromium, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');

/** Every element the primitives register, read from their sources. */
const TAGS = readdirSync(path.join(ROOT, 'src/primitives'))
  .filter((file) => file.endsWith('.ts'))
  .flatMap((file) =>
    [
      ...readFileSync(path.join(ROOT, 'src/primitives', file), 'utf8').matchAll(/@customElement\('(we-[a-z-]+)'\)/g),
    ].map((match) => match[1]),
  );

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
});

afterAll(async () => {
  await browser?.close();
});

/** The properties of `tag`'s base that the DS sheet reset from an unset variable, with both values. */
async function lost(tag: string): Promise<string[]> {
  return page.evaluate(
    `(async () => {
      document.body.innerHTML = '';
      const el = document.createElement(${JSON.stringify(tag)});
      el.textContent = 'Words';
      document.body.append(el);
      await el.updateComplete;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const root = el.shadowRoot;
      const base = root && root.querySelector('[part=base]');
      if (!base) return [];
      const sheets = root.adoptedStyleSheets;
      const ds = sheets[sheets.length - 1];
      const unset = [];
      // Resolved from the box's size, which the DS sheet's other props change: never a look of its own.
      const SKIP = new Set(['transform-origin']);
      const host = getComputedStyle(el);
      const visit = (rules) => {
        for (const rule of rules) {
          if (rule.cssRules && !rule.selectorText) visit(rule.cssRules);
          if (rule.selectorText !== "[part='base']" && rule.selectorText !== '[part="base"]') continue;
          // From the rule's text: a shorthand reads back from the style as its longhands, empty.
          for (const [, property, variable] of rule.style.cssText.matchAll(/([a-z-]+): var\\((--[\\w-]+)\\);/g)) {
            if (SKIP.has(property)) continue;
            if (host.getPropertyValue(variable) === '' && getComputedStyle(base).getPropertyValue(variable) === '')
              unset.push(property);
          }
        }
      };
      visit(ds.cssRules);
      const read = () => Object.fromEntries(unset.map((p) => [p, getComputedStyle(base).getPropertyValue(p)]));
      const withDs = read();
      root.adoptedStyleSheets = sheets.slice(0, -1);
      const without = read();
      root.adoptedStyleSheets = sheets;
      return unset
        // A border that draws nothing either way differs only in the colour it would have drawn in.
        .filter((p) => withDs[p] !== without[p] && !(withDs[p].startsWith('0px none') && without[p].startsWith('0px none')))
        .map((p) => ${JSON.stringify(tag)} + ' ' + p + ': ' + JSON.stringify(without[p]) + ' became ' + JSON.stringify(withDs[p]));
    })()`,
  );
}

describe("a primitive's own look", () => {
  it('finds the elements to check', () => {
    expect(TAGS.length).toBeGreaterThan(40);
    expect(TAGS).toContain('we-blockquote');
  });

  it("is not reset by the DS sheet's unset variables", async () => {
    const found: string[] = [];
    for (const tag of TAGS) found.push(...(await lost(tag)));
    expect(found).toEqual([]);
  });
});
