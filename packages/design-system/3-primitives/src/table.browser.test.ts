/**
 * `we-table` lays its rows and cells out as one table through their shadow roots and the renderer's
 * `display: contents` wrappers, reads as a table to assistive technology, and takes its row height,
 * cell padding, header, dividers, stripes, hover and chosen row from the theme.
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

/** Every node wrapped as the schema renderer wraps it: a `display: contents` div. */
const wrap = (html: string) => `<div style="display: contents">${html}</div>`;
const cell = (text: string, attrs = '') => wrap(`<we-table-cell ${attrs}>${text}</we-table-cell>`);
const row = (cells: string, attrs = '') => wrap(`<we-table-row ${attrs}>${cells}</we-table-row>`);

const HEADER = row(cell('Name') + cell('Team') + cell('Logins', 'numeric'), 'variant="header"');
const BODY = ['Amara', 'Jonas', 'Lucía', 'Tran']
  .map((name, i) => row(cell(name) + cell('Design') + cell(String(1000 + i * 7), 'numeric')))
  .join('');

/** Draw a table under root variables and wait for every element in it to settle. */
async function draw(vars: Record<string, string>, tableAttrs = '', rows = HEADER + BODY) {
  await page.mouse.move(799, 599);
  await page.evaluate(`(async () => {
    const root = document.documentElement;
    root.removeAttribute('style');
    for (const [k, v] of Object.entries(${JSON.stringify(vars)})) root.style.setProperty(k, v);
    document.body.innerHTML = ${JSON.stringify(`<we-table label="Users" ${tableAttrs}>${rows}</we-table>`)};
    const all = [...document.querySelectorAll('we-table, we-table-row, we-table-cell')];
    await Promise.all(all.map((el) => el.updateComplete));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    await Promise.all(all.map((el) => el.updateComplete));
  })()`);
}

/** Read computed styles from the base of the `index`th element matching `selector`. */
async function style(selector: string, index: number, props: string[]): Promise<Record<string, string>> {
  return (await page.evaluate(
    ({ selector, index, props }) => {
      const el = document.querySelectorAll(selector)[index] as HTMLElement;
      const base = el.shadowRoot!.querySelector('[part=base]')!;
      const cs = getComputedStyle(base);
      return Object.fromEntries(props.map((p) => [p, cs.getPropertyValue(p)]));
    },
    { selector, index, props },
  )) as Record<string, string>;
}

/** The box of the `index`th match's base. */
async function box(selector: string, index: number) {
  return page.evaluate(
    ({ selector, index }) => {
      const el = document.querySelectorAll(selector)[index] as HTMLElement;
      const r = el.shadowRoot!.querySelector('[part=base]')!.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    },
    { selector, index },
  );
}

const bodyRowFills = async () => {
  const fills: string[] = [];
  for (let i = 1; i <= 4; i++) fills.push((await style('we-table-row', i, ['background-color']))['background-color']);
  return fills;
};

describe('we-table: layout', () => {
  it('lines its cells up in columns through the shadow roots and the wrappers', async () => {
    await draw({});
    const columns: number[][] = [];
    for (let r = 0; r < 5; r++) {
      const row: number[] = [];
      for (let c = 0; c < 3; c++) row.push(Math.round((await box('we-table-cell', r * 3 + c)).x));
      columns.push(row);
    }
    // Every row's cells start where the header's do: one table, not five rows of flex boxes.
    for (const row of columns) expect(row).toEqual(columns[0]);
    expect(columns[0][1]).toBeGreaterThan(columns[0][0]);
    // And the table spans its host.
    expect(Math.round((await box('we-table', 0)).width)).toBe(800);
  });

  it('collapses its borders, as a design table does', async () => {
    await draw({});
    expect((await style('we-table', 0, ['border-collapse']))['border-collapse']).toBe('collapse');
  });

  it('takes column widths from the template', async () => {
    await draw({}, '');
    await page.evaluate(async () => {
      const table = document.querySelector('we-table') as HTMLElement & { columns: string[]; updateComplete: unknown };
      table.columns = ['120px', 'auto', '90px'];
      await table.updateComplete;
    });
    expect(Math.round((await box('we-table-cell', 3)).width)).toBe(120);
    expect(Math.round((await box('we-table-cell', 5)).width)).toBe(90);
  });

  it('sets a numeric column at its end in figures of one width', async () => {
    await draw({});
    const numeric = await style('we-table-cell', 5, ['text-align', 'font-variant-numeric']);
    expect(numeric).toEqual({ 'text-align': 'end', 'font-variant-numeric': 'tabular-nums' });
    expect((await style('we-table-cell', 3, ['text-align']))['text-align']).toBe('start');
  });
});

describe('we-table: semantics', () => {
  it('is a table of rows, with column headers in the header row and cells in the rest', async () => {
    await draw({});
    const roles = await page.evaluate(() => {
      const roleOf = (el: Element) => el.shadowRoot!.querySelector('[part=base]')!.getAttribute('role');
      const table = document.querySelector('we-table')!;
      return {
        table: roleOf(table),
        label: table.shadowRoot!.querySelector('[part=base]')!.getAttribute('aria-label'),
        rows: [...document.querySelectorAll('we-table-row')].map(roleOf),
        header: [...document.querySelectorAll('we-table-row')[0].querySelectorAll('we-table-cell')].map(roleOf),
        body: [...document.querySelectorAll('we-table-row')[1].querySelectorAll('we-table-cell')].map(roleOf),
      };
    });
    expect(roles).toEqual({
      table: 'table',
      label: 'Users',
      rows: ['row', 'row', 'row', 'row', 'row'],
      header: ['columnheader', 'columnheader', 'columnheader'],
      body: ['cell', 'cell', 'cell'],
    });
  });

  it('says which row is chosen', async () => {
    await draw({}, '', HEADER + row(cell('Amara'), 'selected') + row(cell('Jonas')));
    const selected = await page.evaluate(() =>
      [...document.querySelectorAll('we-table-row')].map((r) =>
        r.shadowRoot!.querySelector('[part=base]')!.getAttribute('aria-selected'),
      ),
    );
    expect(selected).toEqual([null, 'true', null]);
  });
});

describe('we-table: the theme', () => {
  it('sets the row height and the cell padding, the item inset family by default', async () => {
    await draw({ '--we-theme-item-padding-x': '11px' });
    expect((await style('we-table-cell', 3, ['padding-left']))['padding-left']).toBe('11px');
    await draw({ '--we-theme-table-row-height': '44px', '--we-theme-table-cell-padding': '0px 20px' });
    expect(Math.round((await box('we-table-row', 1)).height)).toBe(44);
    expect(await style('we-table-cell', 3, ['padding-left', 'padding-top'])).toEqual({
      'padding-left': '20px',
      'padding-top': '0px',
    });
  });

  it('draws the header row: its fill, its divider, its height and its type, which its cells inherit', async () => {
    await draw({
      '--we-theme-table-row--header-fill': 'rgb(1, 2, 3)',
      '--we-theme-table-row--header-border': 'rgb(4, 5, 6)',
      '--we-theme-table-row--header-height': '30px',
      '--we-type-label-size': '9px',
      '--we-type-label-text-transform': 'uppercase',
    });
    const header = await style('we-table-row', 0, ['background-color', 'border-bottom-color']);
    expect(header).toEqual({ 'background-color': 'rgb(1, 2, 3)', 'border-bottom-color': 'rgb(4, 5, 6)' });
    expect(Math.round((await box('we-table-row', 0)).height)).toBe(30);
    expect(await style('we-table-cell', 0, ['font-size', 'text-transform'])).toEqual({
      'font-size': '9px',
      'text-transform': 'uppercase',
    });
    // The body rows keep the text around the table.
    expect((await style('we-table-cell', 3, ['font-size']))['font-size']).toBe('14px');
  });

  it('rules the rows with a divider whose colour and width are its own', async () => {
    await draw({ '--we-theme-table-row-border': 'rgb(7, 8, 9)', '--we-theme-table-row-border-width': '2px' });
    expect(await style('we-table-row', 2, ['border-bottom-color', 'border-bottom-width'])).toEqual({
      'border-bottom-color': 'rgb(7, 8, 9)',
      'border-bottom-width': '2px',
    });
  });

  it('stripes every other body row only where the theme gives stripes a fill', async () => {
    await draw({});
    expect(new Set(await bodyRowFills())).toEqual(new Set(['rgba(0, 0, 0, 0)']));
    await draw({ '--we-theme-table-row--stripe-fill': 'rgb(10, 20, 30)' });
    expect(await bodyRowFills()).toEqual([
      'rgba(0, 0, 0, 0)',
      'rgb(10, 20, 30)',
      'rgba(0, 0, 0, 0)',
      'rgb(10, 20, 30)',
    ]);
  });

  it('restripes as rows come and go', async () => {
    await draw({ '--we-theme-table-row--stripe-fill': 'rgb(10, 20, 30)' });
    await page.evaluate(async () => {
      document.querySelectorAll('we-table-row')[1].parentElement!.remove();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
    });
    const fills: string[] = [];
    for (let i = 1; i <= 3; i++) fills.push((await style('we-table-row', i, ['background-color']))['background-color']);
    expect(fills).toEqual(['rgba(0, 0, 0, 0)', 'rgb(10, 20, 30)', 'rgba(0, 0, 0, 0)']);
  });

  it('fills a row under the pointer where the theme says rows answer it', async () => {
    await draw({ '--we-theme-table-row-hover-fill': 'rgb(40, 50, 60)' });
    const b = await box('we-table-row', 2);
    await page.mouse.move(b.x + 5, b.y + b.height / 2);
    await page.waitForTimeout(50);
    expect((await style('we-table-row', 2, ['background-color']))['background-color']).toBe('rgb(40, 50, 60)');
    expect((await style('we-table-row', 3, ['background-color']))['background-color']).toBe('rgba(0, 0, 0, 0)');
  });

  it('draws the chosen row in the selected pair, and in the theme’s selected keys', async () => {
    const rows = HEADER + row(cell('Amara'), 'selected') + row(cell('Jonas'));
    await draw({ '--we-role-selected': 'rgb(70, 80, 90)' }, '', rows);
    expect((await style('we-table-row', 1, ['background-color']))['background-color']).toBe('rgb(70, 80, 90)');
    await draw({ '--we-theme-table-row-selected-fill': 'rgb(91, 92, 93)' }, '', rows);
    expect((await style('we-table-row', 1, ['background-color']))['background-color']).toBe('rgb(91, 92, 93)');
    expect((await style('we-table-row', 2, ['background-color']))['background-color']).toBe('rgba(0, 0, 0, 0)');
  });

  it('draws a checked row in the checked pair and the theme’s checked keys, apart from the chosen one', async () => {
    const rows =
      HEADER + row(cell('Amara'), 'checked') + row(cell('Jonas'), 'selected') + row(cell('Lucía'), 'selected checked');
    const fill = async (i: number) => (await style('we-table-row', i, ['background-color']))['background-color'];
    const words = async (i: number) => (await style('we-table-row', i, ['color']))['color'];
    // Unset, the checked pair is the selected pair.
    await draw({ '--we-role-selected': 'rgb(70, 80, 90)' }, '', rows);
    expect(await fill(1)).toBe('rgb(70, 80, 90)');
    await draw(
      {
        '--we-role-selected': 'rgb(70, 80, 90)',
        '--we-role-checked': 'rgb(1, 100, 1)',
        '--we-role-on-checked': 'rgb(2, 3, 4)',
      },
      '',
      rows,
    );
    expect([await fill(1), await words(1)]).toEqual(['rgb(1, 100, 1)', 'rgb(2, 3, 4)']);
    expect(await fill(2)).toBe('rgb(70, 80, 90)');
    // Chosen and checked is drawn chosen.
    expect(await fill(3)).toBe('rgb(70, 80, 90)');
    await draw(
      {
        '--we-theme-table-row-checked-fill': 'rgb(11, 12, 13)',
        '--we-theme-table-row-checked-text': 'rgb(14, 15, 16)',
        '--we-theme-table-row-selected-fill': 'rgb(91, 92, 93)',
      },
      '',
      rows,
    );
    expect([await fill(1), await words(1)]).toEqual(['rgb(11, 12, 13)', 'rgb(14, 15, 16)']);
    expect(await fill(2)).toBe('rgb(91, 92, 93)');
    expect(await fill(3)).toBe('rgb(91, 92, 93)');
    // A resting fill the theme gives every row does not reach a checked one.
    await draw({ '--we-theme-table-row-fill': 'rgb(200, 0, 0)', '--we-role-checked': 'rgb(1, 100, 1)' }, '', rows);
    expect(await fill(1)).toBe('rgb(1, 100, 1)');
  });

  it('leaves a checked row’s state to its checkbox: a table row takes no checked state in ARIA', async () => {
    await draw({}, '', HEADER + row(cell('Amara'), 'checked') + row(cell('Jonas')));
    const attrs = await page.evaluate(() =>
      [...document.querySelectorAll('we-table-row')].map((r) => {
        const base = r.shadowRoot!.querySelector('[part=base]')!;
        return [base.getAttribute('aria-checked'), base.getAttribute('aria-selected')];
      }),
    );
    expect(attrs).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
  });

  it('gives the table a sheet and an outer edge', async () => {
    await draw({
      '--we-theme-table-fill': 'rgb(100, 110, 120)',
      '--we-theme-table-border-style': 'solid',
      '--we-theme-table-border': 'rgb(130, 140, 150)',
    });
    expect(await style('we-table', 0, ['background-color', 'border-top-style', 'border-left-color'])).toEqual({
      'background-color': 'rgb(100, 110, 120)',
      'border-top-style': 'solid',
      'border-left-color': 'rgb(130, 140, 150)',
    });
  });
});
