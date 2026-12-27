/**
 * The component tier's states, in a real browser: a theme's `selected` keys reach the chosen tab,
 * menu item, tree row and toggle, and its resting keys do not; a state's border width and shadow
 * are themeable; and a component-wide state fill, text or shadow adds a change where the component
 * makes none.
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

const SELECTED = 'rgb(10, 20, 30)';
const RESTING = 'rgb(1, 2, 3)';
const CHOSEN = 'rgb(4, 5, 6)';
const BAR = 'rgb(7, 8, 9)';

/** Render `markup` under root variables and read computed styles from each `[selector, part]`. */
async function render(
  markup: string,
  rootVars: Record<string, string>,
  reads: [selector: string, part: string | null][],
  props: string[],
  hover?: string,
  pressed?: string,
): Promise<Record<string, string>[]> {
  await page.mouse.move(799, 599);
  await page.evaluate(`(async () => {
    const root = document.documentElement;
    root.removeAttribute('style');
    root.style.setProperty('--we-role-selected', ${JSON.stringify(SELECTED)});
    for (const [k, v] of Object.entries(${JSON.stringify(rootVars)})) root.style.setProperty(k, v);
    document.body.innerHTML = ${JSON.stringify(markup)};
    const toggle = ${JSON.stringify(pressed ?? null)};
    if (toggle) document.body.querySelector(toggle).pressed = true;
    const all = (el) => [el, ...(el.shadowRoot ? el.shadowRoot.querySelectorAll('*') : [])];
    for (const el of document.body.querySelectorAll('*')) for (const e of all(el)) await e.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  })()`);
  if (hover) {
    await page.hover(hover);
    await page.waitForTimeout(150);
  }
  return (await page.evaluate(`(() => ${JSON.stringify(reads)}.map(([selector, part]) => {
    const el = document.body.querySelector(selector);
    const target = part ? el.shadowRoot.querySelector(part) : el;
    const cs = getComputedStyle(target);
    return Object.fromEntries(${JSON.stringify(props)}.map((p) => [p, cs.getPropertyValue(p)]));
  }))()`)) as Record<string, string>[];
}

describe('the selected state', () => {
  const tabs = '<we-tab id="on" selected>One</we-tab><we-tab id="off">Two</we-tab>';
  const reads: [string, string][] = [
    ['#on', '[part=base]'],
    ['#off', '[part=base]'],
  ];

  it("a theme's resting tab fill stays off the chosen tab", async () => {
    const [on, off] = await render(tabs, { '--we-theme-tab-fill': RESTING }, reads, ['background-color']);
    expect(off['background-color']).toBe(RESTING);
    expect(on['background-color']).toBe(SELECTED);
  });

  it("a theme's selected keys reach only the chosen tab, its underline included", async () => {
    const [on, off] = await render(
      tabs,
      {
        '--we-theme-tab-selected-fill': CHOSEN,
        '--we-theme-tab-selected-border': BAR,
        '--we-theme-tab-selected-border-width': '3px',
      },
      reads,
      ['background-color', 'border-bottom-color', 'border-bottom-width'],
    );
    expect(on).toEqual({ 'background-color': CHOSEN, 'border-bottom-color': BAR, 'border-bottom-width': '3px' });
    expect(off['background-color']).not.toBe(CHOSEN);
    expect(off['border-bottom-width']).toBe('2px');
  });

  it("a theme's selected fill reaches the current menu item and not the others", async () => {
    const [on, off] = await render(
      '<we-menu-item id="on" selected>One</we-menu-item><we-menu-item id="off">Two</we-menu-item>',
      { '--we-theme-menu-item-fill': RESTING, '--we-theme-menu-item-selected-fill': CHOSEN },
      reads,
      ['background-color'],
    );
    expect(on['background-color']).toBe(CHOSEN);
    expect(off['background-color']).toBe(RESTING);
  });

  it("a theme's selected shadow reaches the current menu item, though its selected look sets none", async () => {
    const edge = 'rgb(45, 212, 191) 2px 0px 0px 0px inset';
    const [on, off] = await render(
      '<we-menu-item id="on" selected>One</we-menu-item><we-menu-item id="off">Two</we-menu-item>',
      { '--we-theme-menu-item-selected-shadow': 'inset 2px 0 0 rgb(45, 212, 191)' },
      reads,
      ['box-shadow'],
    );
    expect(on['box-shadow']).toBe(edge);
    expect(off['box-shadow']).toBe('none');
  });

  it("a theme's selected fill reaches a toggle that is on, at rest and under the pointer", async () => {
    const theme = { '--we-theme-button--ghost-fill': RESTING, '--we-theme-button-selected-fill': CHOSEN };
    const [on, off] = await render(
      '<we-button id="on" variant="ghost">On</we-button><we-button id="off" variant="ghost">Off</we-button>',
      theme,
      reads,
      ['background-color'],
      undefined,
      '#on',
    );
    expect(on['background-color']).toBe(CHOSEN);
    expect(off['background-color']).toBe(RESTING);
    const [hovered] = await render(
      '<we-button id="on" variant="ghost">On</we-button>',
      theme,
      [['#on', '[part=base]']],
      ['background-color'],
      '#on',
      '#on',
    );
    expect(hovered['background-color']).toBe(CHOSEN);
  });

  it("a theme's selected text and border reach a toggle that is on, over its variant's resting text", async () => {
    const [on, off] = await render(
      '<we-button id="on" variant="outline">On</we-button><we-button id="off" variant="outline">Off</we-button>',
      {
        '--we-theme-button--outline-text': RESTING,
        '--we-theme-button-selected-text': CHOSEN,
        '--we-theme-button-selected-border': BAR,
      },
      reads,
      ['color', 'border-top-color'],
      undefined,
      '#on',
    );
    expect(on.color).toBe(CHOSEN);
    expect(on['border-top-color']).toBe(BAR);
    expect(off.color).toBe(RESTING);
  });

  it("a theme's selected keys reach the tree row you are on", async () => {
    const [on, off] = await render(
      '<we-tree selected="a"><we-tree-item id="on" value="a" label="A"></we-tree-item><we-tree-item id="off" value="b" label="B"></we-tree-item></we-tree>',
      { '--we-theme-tree-fill': RESTING, '--we-theme-tree-selected-fill': CHOSEN },
      [
        ['#on', '[part=row]'],
        ['#off', '[part=row]'],
      ],
      ['background-color'],
    );
    expect(on['background-color']).toBe(CHOSEN);
    expect(off['background-color']).not.toBe(CHOSEN);
  });
});

describe('the interaction states', () => {
  it('a component-wide hover fill adds a change to a component that makes none', async () => {
    const [rest] = await render(
      '<we-badge id="b">New</we-badge>',
      { '--we-theme-badge-hover-fill': CHOSEN },
      [['#b', '[part=base]']],
      ['background-color'],
    );
    expect(rest['background-color']).not.toBe(CHOSEN);
    const [hovered] = await render(
      '<we-badge id="b">New</we-badge>',
      { '--we-theme-badge-hover-fill': CHOSEN },
      [['#b', '[part=base]']],
      ['background-color'],
      '#b',
    );
    expect(hovered['background-color']).toBe(CHOSEN);
  });

  it("a state's border width is themeable, and the resting width still follows without one", async () => {
    const markup = '<we-button id="b" variant="outline">Edit</we-button>';
    const reads: [string, string][] = [['#b', '[part=base]']];
    const [own] = await render(
      markup,
      { '--we-theme-button-hover-border-width': '3px' },
      reads,
      ['border-top-width'],
      '#b',
    );
    expect(own['border-top-width']).toBe('3px');
    const [followed] = await render(
      markup,
      { '--we-theme-button--outline-border-width': '2px' },
      reads,
      ['border-top-width'],
      '#b',
    );
    expect(followed['border-top-width']).toBe('2px');
  });
});

describe('an avatar under a theme', () => {
  const avatar = '<we-avatar id="a" initials="Maya Okafor"></we-avatar>';
  const reads: [string, string][] = [['#a', '[part=base]']];
  const initials: [string, string][] = [['#a', '[part=initials]']];

  it("draws its letters on the theme's fill and in the theme's text, over the colour it would generate", async () => {
    const [plain] = await render(avatar, {}, reads, ['background-color']);
    const [themed] = await render(avatar, { '--we-theme-avatar-fill': CHOSEN, '--we-theme-avatar-text': BAR }, reads, [
      'background-color',
      'color',
    ]);
    // Unthemed, a generated colour of its own; themed, the theme's.
    expect(plain['background-color']).not.toBe(CHOSEN);
    expect(plain['background-color']).not.toBe('rgba(0, 0, 0, 0)');
    expect(themed['background-color']).toBe(CHOSEN);
    expect(themed.color).toBe(BAR);
  });

  it("sets its letters at the theme's size and weight", async () => {
    const [letters] = await render(
      avatar,
      { '--we-theme-avatar-font-size': '15px', '--we-theme-avatar-font-weight': '700' },
      initials,
      ['font-size', 'font-weight'],
    );
    expect(letters).toEqual({ 'font-size': '15px', 'font-weight': '700' });
  });

  it('keeps a fill the template gave it over the theme', async () => {
    const [own] = await render(
      '<we-avatar id="a" initials="Maya Okafor" bg="rgb(9, 9, 9)"></we-avatar>',
      { '--we-theme-avatar-fill': CHOSEN },
      reads,
      ['background-color'],
    );
    expect(own['background-color']).toBe('rgb(9, 9, 9)');
  });
});
