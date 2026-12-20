/**
 * What a theme names for itself, drawn: its own colours, written as `applyThemeVars` writes an
 * installed theme and read off the elements that name them, so each test covers the writer, the
 * resolver and the component between them.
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
  await page.addStyleTag({ content: ':root { --we-theme-state-duration: 0s; }' });
});

afterAll(async () => {
  await browser?.close();
});

/**
 * Apply `theme` to the document, draw `markup`, and read `props` from the element `select` names, or
 * from its part `part` where it has a shadow root and one is given.
 */
async function read(
  markup: string,
  theme: Record<string, unknown>,
  props: string[],
  select = 'body > :first-child',
  part?: string,
): Promise<Record<string, string>> {
  return (await page.evaluate(`(async () => {
    const root = document.documentElement;
    WE.clearThemeVars(root);
    root.removeAttribute('style');
    WE.applyThemeVars(root, ${JSON.stringify(theme)}, { crossFade: false });
    document.body.innerHTML = ${JSON.stringify(markup)};
    for (const el of document.body.querySelectorAll('*')) await el.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const el = document.querySelector(${JSON.stringify(select)});
    const target = ${JSON.stringify(part ?? null)} ? el.shadowRoot.querySelector('[part=' + ${JSON.stringify(part ?? '')} + ']') : el;
    const cs = getComputedStyle(target);
    return Object.fromEntries(${JSON.stringify(props)}.map((p) => [p, cs.getPropertyValue(p)]));
  })()`)) as Record<string, string>;
}

describe("a theme's own colours", () => {
  const theme = {
    roles: { textStrong: 'rgb(46, 40, 72)', gutter: 'rgb(77, 87, 106)', wash: 'textStrong', tint: 'accent-50' },
  };

  it('draw wherever a template names a colour: words, a fill, a border, a ring, a gradient', async () => {
    const text = await read('<we-text color="text-strong">Words</we-text>', theme, ['color'], 'we-text', 'base');
    expect(text.color).toBe('rgb(46, 40, 72)');
    const fill = await read('<we-text bg="gutter">x</we-text>', theme, ['background-color'], 'we-text', 'base');
    expect(fill['background-color']).toBe('rgb(77, 87, 106)');
    const edge = await read(
      '<we-text border="1px solid gutter">x</we-text>',
      theme,
      ['border-top-color'],
      'we-text',
      'base',
    );
    expect(edge['border-top-color']).toBe('rgb(77, 87, 106)');
    const ring = await read('<we-text ring="0 0 0 2px wash">x</we-text>', theme, ['box-shadow'], 'we-text', 'base');
    expect(ring['box-shadow']).toContain('rgb(46, 40, 72)');
    // A gradient's stops, in the theme's own gradients.
    const wash = await read(
      '<we-text bg="gradient-band">x</we-text>',
      { ...theme, gradients: { band: 'linear-gradient(gutter, wash)' } },
      ['background-image'],
      'we-text',
      'base',
    );
    expect(wash['background-image']).toBe('linear-gradient(rgb(77, 87, 106), rgb(46, 40, 72))');
  });

  it('take a ramp position, and colour a type role and a component', async () => {
    const tint = await read('<we-text bg="tint">x</we-text>', theme, ['background-color'], 'we-text', 'base');
    const step = await read('<we-text bg="accent-50">x</we-text>', theme, ['background-color'], 'we-text', 'base');
    expect(tint['background-color']).toBe(step['background-color']);
    const caption = await read(
      '<we-text variant="caption">x</we-text>',
      { ...theme, typeStyles: { caption: { color: 'gutter' } } },
      ['color'],
      'we-text',
      'base',
    );
    expect(caption.color).toBe('rgb(77, 87, 106)');
    const badge = await read(
      '<we-badge>New</we-badge>',
      { ...theme, components: { badge: { fill: 'wash' } } },
      ['background-color'],
      'we-badge',
      'base',
    );
    expect(badge['background-color']).toBe('rgb(46, 40, 72)');
  });

  it('follow a tone where they are stated as a role', async () => {
    const toned = { roles: { wash: 'accent' } };
    const plain = await read('<we-text bg="accent">x</we-text>', toned, ['background-color'], 'we-text', 'base');
    const inTone = await read(
      '<div tone="danger"><we-text tone="danger" bg="wash">x</we-text></div>',
      toned,
      ['background-color'],
      'we-text',
      'base',
    );
    const danger = await read('<we-text bg="danger">x</we-text>', toned, ['background-color'], 'we-text', 'base');
    expect(inTone['background-color']).toBe(danger['background-color']);
    expect(inTone['background-color']).not.toBe(plain['background-color']);
  });

  it('draw nothing where no theme names them', async () => {
    const none = await read('<we-text bg="gutter">x</we-text>', {}, ['background-color'], 'we-text', 'base');
    expect(none['background-color']).toBe('rgba(0, 0, 0, 0)');
  });
});

describe("a theme's own type roles", () => {
  const theme = {
    roles: { gutter: 'rgb(77, 87, 106)' },
    typeStyles: {
      kicker: { weight: 800, size: '19px', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'gutter' },
      pullQuote: { fontStyle: 'italic', size: '23px' },
    },
  };
  const KEYS = ['font-weight', 'font-size', 'letter-spacing', 'text-transform', 'color', 'font-style'];

  it("draw as we-text's variant, by either spelling", async () => {
    const kicker = await read('<we-text variant="kicker">x</we-text>', theme, KEYS, 'we-text', 'base');
    expect(kicker).toMatchObject({
      'font-weight': '800',
      'font-size': '19px',
      'text-transform': 'uppercase',
      color: 'rgb(77, 87, 106)',
    });
    const quote = await read('<we-text variant="pull-quote">x</we-text>', theme, KEYS, 'we-text', 'base');
    expect(quote).toMatchObject({ 'font-style': 'italic', 'font-size': '23px' });
  });

  it("set a component's words where the theme names one as its type", async () => {
    const button = await read(
      '<we-button>Go</we-button>',
      { ...theme, components: { button: { type: 'kicker' } } },
      ['font-weight', 'text-transform'],
      'we-button',
      'base',
    );
    expect(button).toMatchObject({ 'font-weight': '800', 'text-transform': 'uppercase' });
  });

  it('leave the built-in roles as they were', async () => {
    const styled = { ...theme, typeStyles: { ...theme.typeStyles, caption: { weight: 300 } } };
    const caption = await read('<we-text variant="caption">x</we-text>', styled, ['font-weight'], 'we-text', 'base');
    expect(caption['font-weight']).toBe('300');
  });

  it('draw plain text where no theme names them', async () => {
    const plain = await read('<we-text>x</we-text>', {}, KEYS, 'we-text', 'base');
    const kicker = await read('<we-text variant="kicker">x</we-text>', {}, KEYS, 'we-text', 'base');
    expect(kicker).toEqual(plain);
  });
});

describe("a theme's own variants", () => {
  /** The colour a role computes to, read off words drawn in it. */
  const roleColour = async (role: string) =>
    (await read(`<we-text color="${role}">x</we-text>`, {}, ['color'], 'we-text', 'base')).color;

  it("draw a button from its default look, with the variant's keys over it", async () => {
    const theme = { components: { button: { variants: { pill: { radius: '999px', fontWeight: '800' } } } } };
    const solid = await read('<we-button>Go</we-button>', theme, ['background-color', 'color'], 'we-button', 'base');
    const pill = await read(
      '<we-button variant="pill">Go</we-button>',
      theme,
      ['background-color', 'color', 'border-top-left-radius', 'font-weight'],
      'we-button',
      'base',
    );
    expect(pill).toMatchObject({ ...solid, 'border-top-left-radius': '999px', 'font-weight': '800' });
    // A solid button's gradient, which a variant drawn from the solid look keeps.
    const gradient = await read(
      '<we-button variant="pill" gradient>Go</we-button>',
      theme,
      ['--we-button-gradient'],
      'we-button',
    );
    expect(gradient['--we-button-gradient']).toContain('linear-gradient');
  });

  it('draw a badge, a tag and an alert from their default looks', async () => {
    const danger = await roleColour('danger');
    for (const tag of ['we-badge', 'we-tag', 'we-alert']) {
      const name = tag.slice(3);
      const theme = { components: { [name]: { variants: { loud: { text: 'danger' } } } } };
      const plain = await read(`<${tag}>x</${tag}>`, theme, ['background-color'], tag, 'base');
      const loud = await read(`<${tag} variant="loud">x</${tag}>`, theme, ['background-color', 'color'], tag, 'base');
      expect(loud.color, tag).toBe(danger);
      expect(loud['background-color'], tag).toBe(plain['background-color']);
    }
  });

  it("draw a divider's line from the solid one", async () => {
    const theme = { components: { divider: { variants: { rule: { borderWidth: '3px', border: 'danger' } } } } };
    const rule = await read(
      '<we-divider variant="rule"></we-divider>',
      theme,
      ['border-top-width', 'border-top-style', 'border-top-color'],
      'we-divider',
      'base',
    );
    expect(rule).toEqual({
      'border-top-width': '3px',
      'border-top-style': 'solid',
      'border-top-color': await roleColour('danger'),
    });
    // Its own colour takes a role or a theme's colour, as every colour prop does.
    const own = await read(
      '<we-divider color="gutter"></we-divider>',
      { roles: { gutter: 'rgb(77, 87, 106)' } },
      ['border-top-color'],
      'we-divider',
      'base',
    );
    expect(own['border-top-color']).toBe('rgb(77, 87, 106)');
  });

  it("keep a table row's name, and paint a select's field", async () => {
    const accent = (await read('<we-text bg="accent">x</we-text>', {}, ['background-color'], 'we-text', 'base'))[
      'background-color'
    ];
    const row = await read(
      '<we-table><we-table-row variant="total"><we-table-cell>Sum</we-table-cell></we-table-row></we-table>',
      { components: { 'table-row': { variants: { total: { fill: 'accent' } } } } },
      ['background-color'],
      'we-table-row',
      'base',
    );
    expect(row['background-color']).toBe(accent);
    const select = await read(
      '<we-select variant="quiet"></we-select>',
      { components: { select: { variants: { quiet: { fill: 'accent', borderWidth: '0px' } } } } },
      ['background-color', 'border-top-width'],
      'we-select',
      'input-wrapper',
    );
    expect(select).toEqual({ 'background-color': accent, 'border-top-width': '0px' });
  });

  it('give a link variants and sizes', async () => {
    const theme = {
      components: { link: { variants: { quiet: { text: 'danger' } }, sizes: { lg: { fontSize: '22px' } } } },
    };
    const quiet = await read('<we-link variant="quiet" href="#">x</we-link>', theme, ['color'], 'we-link', 'base');
    expect(quiet.color).toBe(await roleColour('danger'));
    const large = await read('<we-link size="lg" href="#">x</we-link>', theme, ['font-size'], 'we-link');
    expect(large['font-size']).toBe('22px');
  });
});

describe("a field's invalid state", () => {
  const theme = {
    roles: { alarm: 'rgb(190, 30, 45)', alarmWash: 'rgb(253, 236, 238)' },
    components: Object.fromEntries(
      ['input', 'textarea', 'number-input', 'select'].map((field) => [
        field,
        { invalid: { border: 'alarm', fill: 'alarm-wash', text: 'alarm' } },
      ]),
    ),
  };
  const KEYS = ['border-top-color', 'background-color', 'color'];
  const DRAWN = { 'border-top-color': 'rgb(190, 30, 45)', 'background-color': 'rgb(253, 236, 238)' };

  it("draws a field in the theme's invalid keys, by its property or aria-invalid", async () => {
    for (const markup of ['<we-input invalid></we-input>', '<we-input aria-invalid="true"></we-input>']) {
      expect(await read(markup, theme, KEYS, 'we-input', 'base'), markup).toEqual({
        ...DRAWN,
        color: 'rgb(190, 30, 45)',
      });
    }
    for (const tag of ['we-textarea', 'we-number-input']) {
      expect(await read(`<${tag} invalid></${tag}>`, theme, KEYS, tag, 'base'), tag).toMatchObject(DRAWN);
    }
    const select = await read('<we-select invalid></we-select>', theme, KEYS, 'we-select', 'input-wrapper');
    expect(select).toMatchObject(DRAWN);
  });

  it('stays invalid under the pointer', async () => {
    for (const [tag, part] of [
      ['we-input', 'base'],
      ['we-select', 'input-wrapper'],
    ]) {
      await read(`<${tag} invalid></${tag}>`, theme, [], tag);
      await page.hover(tag);
      const hovered = (await page.evaluate(`(() => {
        const cs = getComputedStyle(document.querySelector('${tag}').shadowRoot.querySelector('[part=${part}]'));
        return { border: cs.borderTopColor, fill: cs.backgroundColor };
      })()`)) as { border: string; fill: string };
      await page.mouse.move(799, 599);
      expect(hovered, tag).toEqual({ border: DRAWN['border-top-color'], fill: DRAWN['background-color'] });
    }
  });

  it('follows the property as it changes', async () => {
    await read('<we-input></we-input>', theme, [], 'we-input');
    const after = (await page.evaluate(`(async () => {
      const el = document.querySelector('we-input');
      el.invalid = true;
      await el.updateComplete;
      return getComputedStyle(el.shadowRoot.querySelector('[part=base]')).borderTopColor;
    })()`)) as string;
    expect(after).toBe(DRAWN['border-top-color']);
  });

  it('draws as a valid field where the theme sets no invalid keys', async () => {
    for (const [tag, part] of [
      ['we-input', 'base'],
      ['we-textarea', 'base'],
      ['we-select', 'input-wrapper'],
    ]) {
      const valid = await read(`<${tag}></${tag}>`, {}, KEYS, tag, part);
      expect(await read(`<${tag} invalid></${tag}>`, {}, KEYS, tag, part), tag).toEqual(valid);
    }
  });
});
