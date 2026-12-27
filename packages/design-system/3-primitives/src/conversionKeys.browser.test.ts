/**
 * Theme keys and props the second round of design conversions set and the component drew wrongly or
 * not at all, written as a theme and read off the page. The theme goes through `applyThemeVars`, as an
 * installed one does, so each test covers the writer and the component that reads what it wrote.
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
    stdin: {
      contents: [
        "export * from './src/index.ts';",
        "export { applyThemeVars, clearThemeVars } from '../2-themes/src/themeStyles.ts';",
      ].join('\n'),
      resolveDir: ROOT,
      loader: 'ts',
    },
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
  await page.addStyleTag({ content: ':root { --we-theme-state-duration: 0s; --we-transition-200: 0s; }' });
});

afterAll(async () => {
  await browser?.close();
});

/**
 * Apply `theme`, draw `markup`, and run `body` — given `el` (the element `select` names), `part(name)`
 * (a part of it), `style(node, ...props)` and `colour(css)` (any CSS colour as the page computes it) —
 * returning what it returns.
 */
async function measure<T>(markup: string, theme: Record<string, unknown>, select: string, body: string): Promise<T> {
  return (await page.evaluate(`(async () => {
    const root = document.documentElement;
    WE.clearThemeVars(root);
    root.removeAttribute('style');
    WE.applyThemeVars(root, ${JSON.stringify(theme)}, { crossFade: false });
    document.body.innerHTML = ${JSON.stringify(markup)};
    const settle = async () => {
      for (const node of document.body.querySelectorAll('*')) await node.updateComplete;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    };
    await settle();
    const el = document.querySelector(${JSON.stringify(select)});
    const part = (name) => el.shadowRoot.querySelector('[part=' + name + ']');
    const style = (node, ...props) => {
      const cs = getComputedStyle(node);
      return Object.fromEntries(props.map((p) => [p, cs.getPropertyValue(p)]));
    };
    const colour = (css) => {
      const probe = document.createElement('span');
      probe.style.color = css;
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    ${body}
  })()`)) as T;
}

const DISABLED = { fill: 'rgb(250, 0, 0)', text: 'rgb(0, 128, 0)', border: 'rgb(0, 0, 250)' };

describe("a field's disabled keys", () => {
  const read = (box: string) => `return style(${box}, 'background-color', 'color', 'border-top-color');`;
  const expected = {
    'background-color': DISABLED.fill,
    color: DISABLED.text,
    'border-top-color': DISABLED.border,
  };

  it('reach a disabled input, whose base is not the native control', async () => {
    const theme = { components: { input: { disabled: DISABLED } } };
    expect(await measure('<we-input disabled></we-input>', theme, 'we-input', read("part('base')"))).toEqual(expected);
  });

  it('reach a disabled textarea and number input', async () => {
    for (const name of ['textarea', 'number-input']) {
      const theme = { components: { [name]: { disabled: DISABLED } } };
      const got = await measure<Record<string, string>>(
        `<we-${name} disabled></we-${name}>`,
        theme,
        `we-${name}`,
        read("part('base')"),
      );
      expect(got['background-color'], name).toBe(DISABLED.fill);
      expect(got.color, name).toBe(DISABLED.text);
    }
  });

  it("reach a disabled select's and date picker's visible field", async () => {
    for (const name of ['select', 'date-picker']) {
      const theme = { components: { [name]: { disabled: DISABLED } } };
      expect(
        await measure(`<we-${name} disabled></we-${name}>`, theme, `we-${name}`, read("part('input-wrapper')")),
        name,
      ).toEqual(expected);
    }
  });

  it('leave an enabled field as it was', async () => {
    const theme = { components: { input: { disabled: DISABLED } } };
    const got = await measure<Record<string, string>>('<we-input></we-input>', theme, 'we-input', read("part('base')"));
    expect(got['background-color']).not.toBe(DISABLED.fill);
  });

  it('take no hover look while the field is disabled', async () => {
    const theme = { components: { input: { hover: { fill: 'rgb(1, 2, 3)' } } } };
    const [x, y] = await measure<[number, number]>(
      '<we-input disabled></we-input>',
      theme,
      'we-input',
      `const box = part('base').getBoundingClientRect();
       return [box.left + box.width / 2, box.top + box.height / 2];`,
    );
    await page.mouse.move(x, y);
    const hovered = await page.evaluate(
      `getComputedStyle(document.querySelector('we-input').shadowRoot.querySelector('[part=base]')).backgroundColor`,
    );
    await page.mouse.move(799, 599);
    expect(hovered).not.toBe('rgb(1, 2, 3)');
  });
});

describe("a disabled button's border", () => {
  const read = `return style(part('base'), 'border-top-color')['border-top-color'];`;
  const variants = (border: string) => ({ components: { button: { variants: { outline: { border } } } } });

  it("keeps its variant's themed border, as it is at rest", async () => {
    const theme = variants('rgb(0, 0, 250)');
    const resting = await measure<string>('<we-button variant="outline">x</we-button>', theme, 'we-button', read);
    const disabled = await measure<string>(
      '<we-button variant="outline" disabled>x</we-button>',
      theme,
      'we-button',
      read,
    );
    expect(resting).toBe('rgb(0, 0, 250)');
    expect(disabled).toBe('rgb(0, 0, 250)');
  });

  it("takes the theme's disabled border over it", async () => {
    const theme = {
      components: {
        button: { variants: { outline: { border: 'rgb(0, 0, 250)', disabled: { border: 'rgb(250, 0, 0)' } } } },
      },
    };
    expect(await measure<string>('<we-button variant="outline" disabled>x</we-button>', theme, 'we-button', read)).toBe(
      'rgb(250, 0, 0)',
    );
  });
});

describe("a select's border width", () => {
  const box = `
    const host = el.getBoundingClientRect();
    return {
      height: Math.round(host.height),
      field: style(part('input-wrapper'), 'border-top-width')['border-top-width'],
      around: style(part('base'), 'border-top-width')['border-top-width'],
    };
  `;

  it('is drawn once, on the field, and keeps the field its height', async () => {
    const plain = await measure<{ height: number }>('<we-select></we-select>', {}, 'we-select', box);
    const theme = { components: { select: { borderWidth: '2px' } } };
    expect(await measure('<we-select></we-select>', theme, 'we-select', box)).toEqual({
      height: plain.height,
      field: '2px',
      around: '0px',
    });
  });

  it("puts the select's fill, border colour and corner on the field, not around it", async () => {
    const theme = { components: { select: { fill: 'rgb(9, 9, 90)', border: 'rgb(90, 9, 9)', radius: '3px' } } };
    expect(
      await measure(
        '<we-select></we-select>',
        theme,
        'we-select',
        `return { field: style(part('input-wrapper'), 'background-color', 'border-top-color', 'border-top-left-radius'),
                  around: style(part('base'), 'background-color', 'border-top-style') };`,
      ),
    ).toEqual({
      field: {
        'background-color': 'rgb(9, 9, 90)',
        'border-top-color': 'rgb(90, 9, 9)',
        'border-top-left-radius': '3px',
      },
      around: { 'background-color': 'rgba(0, 0, 0, 0)', 'border-top-style': 'none' },
    });
  });
});

describe("a variant's corner and room", () => {
  const box = "return style(part('base'), 'padding-left', 'border-top-left-radius');";

  it('reach inline and block code, ahead of the code keys every mode shares', async () => {
    const theme = {
      components: {
        code: {
          padding: '0 2px',
          radius: '1px',
          variants: { inline: { padding: '0 9px', radius: '7px' }, block: { padding: '11px', radius: '5px' } },
        },
      },
    };
    expect(await measure('<we-code>x</we-code>', theme, 'we-code', box)).toEqual({
      'padding-left': '9px',
      'border-top-left-radius': '7px',
    });
    expect(await measure('<we-code block>x</we-code>', theme, 'we-code', box)).toEqual({
      'padding-left': '11px',
      'border-top-left-radius': '5px',
    });
  });

  it('does not reach an element of the same kind inside one that has the variant', async () => {
    const theme = { components: { text: { variants: { caption: { padding: '0 13px' } } } } };
    const inner = await measure<string>(
      '<we-text variant="caption">a <we-text id="in">b</we-text></we-text>',
      theme,
      '#in',
      "return style(part('base'), 'padding-left')['padding-left'];",
    );
    expect(inner).toBe('0px');
  });

  it("goes ahead of the size's on a button, a badge and a tag", async () => {
    for (const [name, variant] of [
      ['button', 'ghost'],
      ['badge', 'soft'],
      ['tag', 'soft'],
    ]) {
      const theme = {
        components: {
          [name]: { sizes: { md: { padding: '0 3px' } }, variants: { [variant]: { padding: '0 15px' } } },
        },
      };
      const got = await measure<string>(
        `<we-${name} variant="${variant}" size="md">Go</we-${name}>`,
        theme,
        `we-${name}`,
        "return style(part('base'), 'padding-left')['padding-left'];",
      );
      expect(got, name).toBe('15px');
    }
  });
});

describe('block code', () => {
  it('keeps its filled box inside its own, with no paragraph margin', async () => {
    const read = await measure<Record<string, string>>(
      '<div style="padding:1px"><we-code block>x</we-code></div>',
      {},
      'we-code',
      `const host = el.getBoundingClientRect();
       const box = part('base').getBoundingClientRect();
       return { margin: style(part('base'), 'margin-top')['margin-top'], inset: String(Math.round(box.top - host.top)) };`,
    );
    expect(read).toEqual({ margin: '0px', inset: '0' });
  });
});

describe("a button's type size", () => {
  const PAIR = '<we-button size="sm">Go</we-button><we-text>Go</we-text>';
  const sizes = `
    const text = document.querySelector('we-text');
    return {
      button: style(part('base'), 'font-size')['font-size'],
      text: getComputedStyle(text.shadowRoot.querySelector('[part=base]')).fontSize,
    };
  `;

  it("takes the button's own size over the size's step", async () => {
    const got = await measure<{ button: string }>(
      PAIR,
      { components: { button: { fontSize: '12px' } } },
      'we-button',
      sizes,
    );
    expect(got.button).toBe('12px');
  });

  it("takes a size's own, at the same size as text of that size", async () => {
    const theme = {
      components: { button: { sizes: { sm: { fontSize: '12px' } } }, text: { fontSize: '12px' } },
    };
    const got = await measure<{ button: string; text: string }>(PAIR, theme, 'we-button', sizes);
    expect(got.button).toBe(got.text);
  });
});

describe('being current', () => {
  it("draws a variant's selected keys, ahead of the selected role", async () => {
    const theme = {
      components: { badge: { variants: { soft: { selected: { fill: 'rgb(12, 34, 56)', text: 'rgb(200, 1, 1)' } } } } },
    };
    const got = await measure(
      '<we-badge variant="soft">New</we-badge>',
      theme,
      'we-badge',
      `el.current = true; await el.updateComplete; await settle();
       return style(part('base'), 'background-color', 'color');`,
    );
    expect(got).toEqual({ 'background-color': 'rgb(12, 34, 56)', color: 'rgb(200, 1, 1)' });
  });

  it('is drawn in the selected roles where the theme says nothing', async () => {
    const got = await measure<Record<string, string>>(
      '<we-badge variant="soft">New</we-badge>',
      { roles: { selected: 'rgb(1, 99, 1)' } },
      'we-badge',
      `el.current = true; await el.updateComplete; await settle();
       return style(part('base'), 'background-color');`,
    );
    expect(got['background-color']).toBe('rgb(1, 99, 1)');
  });
});

describe("a component's type keys and its type role", () => {
  it('draws the component key over the role', async () => {
    const theme = {
      typeStyles: { caption: { weight: 400, size: '11px' } },
      components: { tag: { type: 'caption', fontWeight: '600' } },
    };
    expect(
      await measure('<we-tag>Tag</we-tag>', theme, 'we-tag', "return style(part('base'), 'font-weight', 'font-size');"),
    ).toEqual({ 'font-weight': '600', 'font-size': '11px' });
  });
});

describe('a corner shorthand', () => {
  it('rounds a blockquote on the side away from its rule', async () => {
    const theme = { components: { blockquote: { radius: '0 8px 8px 0' } } };
    expect(
      await measure(
        '<we-blockquote>Said</we-blockquote>',
        theme,
        'we-blockquote',
        "return style(part('base'), 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius');",
      ),
    ).toEqual({
      'border-top-left-radius': '0px',
      'border-top-right-radius': '8px',
      'border-bottom-left-radius': '0px',
    });
  });
});

describe('a heading level', () => {
  const theme = {
    typeStyles: {
      heading: { levels: { xl: { family: 'monospace', textTransform: 'uppercase', color: 'rgb(140, 20, 20)' } } },
    },
  };

  it("sets a we-text heading's face, case and colour", async () => {
    expect(
      await measure(
        '<we-text variant="heading-xl">Title</we-text>',
        theme,
        'we-text',
        "return style(part('base'), 'font-family', 'text-transform', 'color');",
      ),
    ).toEqual({ 'font-family': 'monospace', 'text-transform': 'uppercase', color: 'rgb(140, 20, 20)' });
  });

  it("sets a markdown document's top heading the same way, and leaves the rest muted", async () => {
    const got = await measure<{ h1: Record<string, string>; h2: string; muted: string }>(
      '<we-markdown headings="document"></we-markdown>',
      theme,
      'we-markdown',
      `el.content = '# One\\n\\n## Two'; await el.updateComplete; await settle();
       const h = (tag) => el.shadowRoot.querySelector(tag);
       return { h1: style(h('h1'), 'font-family', 'text-transform', 'color'), h2: style(h('h2'), 'color').color, muted: colour('var(--we-role-text-muted)') };`,
    );
    expect(got.h1).toEqual({ 'font-family': 'monospace', 'text-transform': 'uppercase', color: 'rgb(140, 20, 20)' });
    expect(got.h2).toBe(got.muted);
  });
});

describe('an avatar', () => {
  it("sets its letters at a size's own type keys", async () => {
    const theme = { components: { avatar: { sizes: { xs: { fontSize: '9px', fontWeight: '700' } } } } };
    expect(
      await measure(
        '<we-avatar size="xs" initials="Ada Lovelace"></we-avatar>',
        theme,
        'we-avatar',
        "return style(part('initials'), 'font-size', 'font-weight');",
      ),
    ).toEqual({ 'font-size': '9px', 'font-weight': '700' });
  });

  it('draws an edge in a role by name, at a width of its own', async () => {
    const { edge, page: pageColour } = await measure<{ edge: Record<string, string>; page: string }>(
      '<we-avatar initials="AB" edgeColor="page" edgeWidth="3px"></we-avatar>',
      {},
      'we-avatar',
      "return { edge: style(part('base'), 'border-top-color', 'border-top-width'), page: colour('var(--we-role-page)') };",
    );
    expect(edge).toEqual({ 'border-top-color': pageColour, 'border-top-width': '3px' });
  });
});

describe("a tag's gap", () => {
  it('sets the room between its words and its dismiss button', async () => {
    const theme = { components: { tag: { gap: '20px' } } };
    expect(
      await measure(
        '<we-tag dismissible>Design</we-tag>',
        theme,
        'we-tag',
        "return { gap: style(part('base'), 'column-gap')['column-gap'], room: Math.round(part('dismiss').getBoundingClientRect().left - (() => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().right; })()) };",
      ),
    ).toEqual({ gap: '20px', room: 20 });
  });
});

describe('a shape', () => {
  const marks = JSON.stringify([{ d: 'M0 0H10V10H0Z', fill: 'currentColor' }, { r: 5 }]).replace(/"/g, '&quot;');
  const fills =
    "const [own, unfilled] = el.shadowRoot.querySelectorAll('path, circle'); return { own: getComputedStyle(own).fill, unfilled: getComputedStyle(unfilled).fill, text: colour('var(--we-role-text)') };";

  it('draws currentColor in the colour of the words around it', async () => {
    const got = await measure<{ own: string; unfilled: string; text: string }>(
      `<div style="color: rgb(200, 30, 30)"><we-shape marks="${marks}"></we-shape></div>`,
      {},
      'we-shape',
      fills,
    );
    expect(got.own).toBe('rgb(200, 30, 30)');
    // A mark with no fill keeps the shape's default colour.
    expect(got.unfilled).toBe(got.text);
  });

  it('draws currentColor in its own colour where it has one', async () => {
    const got = await measure<{ own: string; accent: string }>(
      `<div style="color: rgb(200, 30, 30)"><we-shape color="accent" marks="${marks}"></we-shape></div>`,
      {},
      'we-shape',
      "const [own] = el.shadowRoot.querySelectorAll('path'); return { own: getComputedStyle(own).fill, accent: colour('var(--we-role-accent)') };",
    );
    expect(got.own).toBe(got.accent);
  });

  const box = 'const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)];';

  it('takes the icon size its container publishes, given no width or height', async () => {
    expect(
      await measure('<div style="--we-context-icon-size: 22px"><we-shape></we-shape></div>', {}, 'we-shape', box),
    ).toEqual([22, 22]);
  });

  it('takes a size of its own: a name, text, or a length', async () => {
    const md = await measure<number[]>('<div><we-shape></we-shape></div>', {}, 'we-shape', box);
    const lg = await measure<number[]>('<div><we-shape size="lg"></we-shape></div>', {}, 'we-shape', box);
    const sizeLg = await measure<number[]>('<div style="width: var(--we-size-lg); height: 1px"></div>', {}, 'div', box);
    expect(md[0]).toBeGreaterThan(0);
    expect(lg).toEqual([sizeLg[0], sizeLg[0]]);
    expect(
      await measure('<div style="font-size: 20px"><we-shape size="text"></we-shape></div>', {}, 'we-shape', box),
    ).toEqual([24, 24]);
    expect(await measure('<div><we-shape size="30px"></we-shape></div>', {}, 'we-shape', box)).toEqual([30, 30]);
  });

  it('keeps the box it is given', async () => {
    expect(
      await measure(
        '<div style="--we-context-icon-size: 22px"><we-shape width="40px" height="10px"></we-shape></div>',
        {},
        'we-shape',
        box,
      ),
    ).toEqual([40, 10]);
  });

  it('fills the edges it is stretched between, and the proportion it is given', async () => {
    const layer =
      '<div style="position: relative; width: 120px; height: 80px"><we-shape position="absolute" top="0" right="0" bottom="0" left="0" fit="stretch"></we-shape></div>';
    expect(await measure(layer, {}, 'we-shape', box)).toEqual([120, 80]);
    const proportioned = '<div style="width: 120px"><we-shape aspectRatio="2 / 1"></we-shape></div>';
    expect(await measure(proportioned, {}, 'we-shape', box)).toEqual([120, 60]);
    // A glyph kept from shrinking is still a glyph.
    expect(
      await measure(
        '<div style="--we-context-icon-size: 22px"><we-shape flex="none"></we-shape></div>',
        {},
        'we-shape',
        box,
      ),
    ).toEqual([22, 22]);
  });
});

describe("a table's header row", () => {
  const table =
    '<we-table columns="auto auto"><we-table-row variant="header"><we-table-cell>Name</we-table-cell><we-table-cell>Owner</we-table-cell></we-table-row><we-table-row><we-table-cell>A</we-table-cell><we-table-cell>B</we-table-cell></we-table-row></we-table>';
  const cell =
    "const c = document.querySelector('we-table-cell'); const b = c.shadowRoot.querySelector('[part=base]'); return style(b, 'font-size', 'font-weight', 'text-transform', 'letter-spacing');";

  it('sets its cells in the type role its variant names', async () => {
    const theme = {
      typeStyles: { eyebrow: { size: '9px', weight: 800, textTransform: 'uppercase', letterSpacing: '2px' } },
      components: { 'table-row': { variants: { header: { type: 'eyebrow' } } } },
    };
    expect(await measure(table, theme, 'we-table', cell)).toEqual({
      'font-size': '9px',
      'font-weight': '800',
      'text-transform': 'uppercase',
      'letter-spacing': '2px',
    });
  });

  it('reaches words set in we-text inside its cells', async () => {
    const theme = {
      typeStyles: { eyebrow: { size: '9px', weight: 800, textTransform: 'uppercase', letterSpacing: '2px' } },
      components: { 'table-row': { variants: { header: { type: 'eyebrow', text: 'accent' } } } },
    };
    const markup = table.replace(
      '<we-table-cell>Name</we-table-cell>',
      '<we-table-cell><we-text>Name</we-text></we-table-cell>',
    );
    expect(
      await measure(
        markup,
        theme,
        'we-table',
        "const t = document.querySelector('we-text'); const b = t.shadowRoot.querySelector('[part=base]'); return { ...style(b, 'font-size', 'font-weight', 'text-transform', 'letter-spacing', 'color'), accent: colour('var(--we-role-accent)') };",
      ),
    ).toMatchObject({
      'font-size': '9px',
      'font-weight': '800',
      'text-transform': 'uppercase',
      'letter-spacing': '2px',
    });
  });

  it('sets its cells in its type over the type keys a theme gives every cell', async () => {
    const theme = {
      typeStyles: { eyebrow: { size: '9px', weight: 800, textTransform: 'uppercase', letterSpacing: '2px' } },
      components: {
        'table-row': { variants: { header: { type: 'eyebrow', text: 'accent' } } },
        'table-cell': { fontSize: '11.5px', fontWeight: '400', text: '#3a362f' },
      },
    };
    const got = await measure<Record<string, string>>(
      table,
      theme,
      'we-table',
      "const [h] = document.querySelectorAll('we-table-cell'); const b = (c) => c.shadowRoot.querySelector('[part=base]'); const body = document.querySelectorAll('we-table-cell')[2]; return { ...style(b(h), 'font-size', 'font-weight', 'text-transform', 'letter-spacing', 'color'), accent: colour('var(--we-role-accent)'), bodySize: style(b(body), 'font-size')['font-size'], bodyColour: style(b(body), 'color').color };",
    );
    expect(got).toMatchObject({
      'font-size': '9px',
      'font-weight': '800',
      'text-transform': 'uppercase',
      'letter-spacing': '2px',
    });
    expect(got.color).toBe(got.accent);
    // A body cell keeps the theme's keys for cells.
    expect(got.bodySize).toBe('11.5px');
    expect(got.bodyColour).toBe('rgb(58, 54, 47)');
  });

  it("sets its cells in its variant's own type keys", async () => {
    const theme = {
      components: {
        'table-row': { variants: { header: { fontSize: '10px', fontWeight: '700', textTransform: 'uppercase' } } },
      },
    };
    expect(await measure(table, theme, 'we-table', cell)).toMatchObject({
      'font-size': '10px',
      'font-weight': '700',
      'text-transform': 'uppercase',
    });
  });
});
