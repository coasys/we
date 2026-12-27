/**
 * Theme keys and props the third round of design conversions set and the component drew wrongly or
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
        "export { dividersSheet, dividersStyle, dividersValue } from '../utils/src/dividers.ts';",
        "export { Card, AvatarStack, Row } from '../4-components/dist/solid/index.js';",
        "export { render } from 'solid-js/web';",
        "export { createComponent } from 'solid-js';",
        // The sheet the app puts in the document for a layout component's states and tiers.
        "export { injectDSInteropStyles } from '../../app-shell/src/frameworks/solid/dsInterop.ts';",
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

describe("a variant's icon size", () => {
  it("reaches a shape inside a button, ahead of the size's", async () => {
    const theme = {
      components: { button: { sizes: { sm: { iconSize: '20px' } }, variants: { solid: { iconSize: '13px' } } } },
    };
    const got = await measure<number[]>(
      '<we-button variant="solid" size="sm"><we-shape></we-shape>Go</we-button>',
      theme,
      'we-shape',
      'const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)];',
    );
    expect(got).toEqual([13, 13]);
  });

  it('does not reach a button of another variant inside it', async () => {
    const theme = { components: { button: { variants: { solid: { iconSize: '13px' } } } } };
    const got = await measure<number[]>(
      '<we-button variant="solid"><we-button variant="ghost" size="md"><we-shape></we-shape></we-button></we-button>',
      theme,
      'we-shape',
      'const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)];',
    );
    expect(got[0]).not.toBe(13);
  });
});

/** The pixels `selector` draws, as the screen shows them: its width, height and RGBA bytes. */
async function pixels(selector: string): Promise<{ w: number; h: number; data: number[] }> {
  const shot = await page.locator(selector).screenshot();
  return (await page.evaluate(`(async () => {
    const img = new Image();
    img.src = 'data:image/png;base64,${shot.toString('base64')}';
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return { w: img.width, h: img.height, data: Array.from(ctx.getImageData(0, 0, img.width, img.height).data) };
  })()`)) as { w: number; h: number; data: number[] };
}

describe("an avatar's edge", () => {
  it('clips the fill inside it, so none shows around the band', async () => {
    await measure(
      '<div id="frame" style="background: rgb(255, 255, 255); padding: 10px; width: 40px; height: 40px"><we-avatar initials="AB" bg="rgb(255, 0, 0)" size="40px" edgeColor="rgb(255, 255, 255)" edgeWidth="4px"></we-avatar></div>',
      {},
      'we-avatar',
      'return null;',
    );
    const { w, h, data } = await pixels('#frame');
    // Every pixel further out than a pixel past the band's inner edge (radius 16) is the band or the
    // page, both white: a red tint there is the fill showing round the band.
    let tinted = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2);
        const i = (y * w + x) * 4;
        if (d >= 17 && data[i] - data[i + 1] > 12) tinted++;
      }
    expect(tinted).toBe(0);
  });

  it('takes a border-width step as its width', async () => {
    const got = await measure<string>(
      '<we-avatar initials="AB" edgeColor="page" edgeWidth="300"></we-avatar>',
      {},
      'we-avatar',
      "return style(part('base'), 'border-top-width')['border-top-width'];",
    );
    expect(got).toBe('3px');
  });
});

describe("a glyph's size step", () => {
  const box = 'const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)];';

  it('draws a shape and an icon at a step below 10px, as a dot is', async () => {
    expect(await measure('<div><we-shape size="200"></we-shape></div>', {}, 'we-shape', box)).toEqual([8, 8]);
    // The icon's glyph is drawn at its --icon-size, the step's length.
    const icon = "return getComputedStyle(el).getPropertyValue('--icon-size');";
    expect(await measure('<div><we-icon name="circle" size="200"></we-icon></div>', {}, 'we-icon', icon)).toBe(
      '0.5rem',
    );
  });
});

describe("a box's dividers", () => {
  const box = (dividers: string) =>
    `(() => {
      if (!document.querySelector('style[data-test-dividers]')) {
        const sheet = document.createElement('style');
        sheet.dataset.testDividers = '';
        sheet.textContent = WE.dividersSheet();
        document.head.append(sheet);
      }
      const box = document.createElement('div');
      box.setAttribute('data-we-dividers', WE.dividersValue(${JSON.stringify(dividers)}, 'column'));
      for (const [k, v] of Object.entries(WE.dividersStyle(${JSON.stringify(dividers)}) ?? {})) box.style.setProperty(k, v);
      box.innerHTML = '<div>A</div><div id="b">B</div>';
      document.body.append(box);
      return getComputedStyle(document.getElementById('b'));
    })()`;
  const line = (dividers: string) =>
    `const cs = ${box(dividers)}; return { width: cs.borderTopWidth, style: cs.borderTopStyle, color: cs.borderTopColor };`;

  it('draw a divider variant the theme names, with its keys', async () => {
    const theme = {
      components: {
        divider: {
          border: 'rgb(9, 9, 9)',
          variants: { strong: { border: 'rgb(200, 0, 0)', borderWidth: '2px', borderStyle: 'dotted' } },
        },
      },
    };
    expect(await measure('<div></div>', theme, 'div', line('strong'))).toEqual({
      width: '2px',
      style: 'dotted',
      color: 'rgb(200, 0, 0)',
    });
  });

  it("draw a variant the theme leaves out as the theme's divider", async () => {
    const theme = { components: { divider: { border: 'rgb(9, 9, 9)' } } };
    expect(await measure('<div></div>', theme, 'div', line('strong'))).toEqual({
      width: '1px',
      style: 'solid',
      color: 'rgb(9, 9, 9)',
    });
  });

  it("draw a style word in its own variant's colour, keeping its style", async () => {
    const theme = { components: { divider: { variants: { dashed: { border: 'rgb(0, 0, 200)' } } } } };
    expect(await measure('<div></div>', theme, 'div', line('dashed'))).toEqual({
      width: '1px',
      style: 'dashed',
      color: 'rgb(0, 0, 200)',
    });
  });
});

/**
 * Draw a Solid component from @we/components (its built bundle) under `theme`, and run `body` with
 * `el`, the component's first element, `style` and `colour` as `measure` gives them.
 */
async function drawSolid<T>(
  component: string,
  props: Record<string, unknown>,
  theme: Record<string, unknown>,
  body: string,
): Promise<T> {
  return measure<T>(
    '<div id="solid-host"></div>',
    theme,
    '#solid-host',
    `const host = el;
     WE.injectDSInteropStyles();
     WE.render(() => WE.createComponent(WE.${component}, { ...${JSON.stringify(props)}, children: 'x' }), host);
     await settle();
     for (const node of host.querySelectorAll('*')) await node.updateComplete;
     await settle();
     const first = host.firstElementChild;
     return (() => { const el = first; ${body} })();`,
  );
}

describe('a current card of a variant', () => {
  it("draws its selected edge in the variant's selected border", async () => {
    const theme = {
      components: {
        card: {
          variants: {
            today: {
              border: 'rgb(0, 0, 0)',
              borderWidth: '2px',
              selected: { fill: 'rgb(1, 2, 3)', border: 'rgb(200, 0, 0)' },
            },
          },
        },
      },
    };
    const got = await drawSolid<Record<string, string>>(
      'Card',
      { variant: 'today', current: true },
      theme,
      "return style(el, 'background-color', 'border-top-color', 'border-top-width', 'border-top-style');",
    );
    expect(got).toEqual({
      'background-color': 'rgb(1, 2, 3)',
      'border-top-color': 'rgb(200, 0, 0)',
      'border-top-width': '2px',
      'border-top-style': 'solid',
    });
  });
});

describe("a dismissible tag's gap", () => {
  // The shop conversion's tag, as its theme draws it, with a gap of its own.
  const shopTag = {
    fill: 'surface-sunken',
    text: 'text',
    radius: '999px',
    padding: '3px 12px',
    fontSize: '12.5px',
    fontWeight: '700',
    lineHeight: '1.45',
  };
  const room =
    "const r = document.createRange(); r.selectNodeContents(el); return Math.round(part('dismiss').getBoundingClientRect().left - r.getBoundingClientRect().right);";

  it('moves the dismiss button, as a length and as a step', async () => {
    for (const [gap, px] of [
      ['0px', 0],
      ['20px', 20],
      ['300', 12],
    ] as const) {
      const theme = { components: { tag: { ...shopTag, gap } } };
      expect(await measure('<we-tag dismissible>Daypacks</we-tag>', theme, 'we-tag', room), gap).toBe(px);
    }
  });
});

describe("a type role's line on the words", () => {
  it('strikes a former price set as a role of its own, in we-text and in a component that names it', async () => {
    const theme = {
      typeStyles: { wasPrice: { textDecoration: 'line-through', color: 'text-muted' } },
      components: { badge: { type: 'was-price' } },
    };
    const line = "return getComputedStyle(part('base')).textDecorationLine;";
    expect(await measure('<we-text variant="was-price">$120</we-text>', theme, 'we-text', line)).toBe('line-through');
    expect(await measure('<we-badge>$120</we-badge>', theme, 'we-badge', line)).toBe('line-through');
    // A role that says nothing of it draws none.
    expect(await measure('<we-text variant="caption">$120</we-text>', theme, 'we-text', line)).toBe('none');
  });
});

describe("a field's placeholder", () => {
  const read = `return {
    input: getComputedStyle(part('input'), '::placeholder').color,
    faint: colour('var(--we-role-text-faint)'),
  };`;

  it('is the faint text where the theme says nothing', async () => {
    const got = await measure<{ input: string; faint: string }>(
      '<we-input placeholder="Search"></we-input>',
      {},
      'we-input',
      read,
    );
    expect(got.input).toBe(got.faint);
  });

  it("is the theme's placeholder role in every field", async () => {
    const theme = { roles: { placeholder: 'rgb(1, 99, 2)' } };
    const pseudo = (name: string, partName: string) =>
      `return getComputedStyle(el.shadowRoot.querySelector('[part=${partName}]'), '::placeholder').color;`;
    expect(await measure('<we-input placeholder="a"></we-input>', theme, 'we-input', pseudo('input', 'input'))).toBe(
      'rgb(1, 99, 2)',
    );
    expect(
      await measure(
        '<we-textarea placeholder="a"></we-textarea>',
        theme,
        'we-textarea',
        pseudo('textarea', 'textarea'),
      ),
    ).toBe('rgb(1, 99, 2)');
    expect(
      await measure(
        '<we-number-input placeholder="a"></we-number-input>',
        theme,
        'we-number-input',
        pseudo('n', 'native'),
      ),
    ).toBe('rgb(1, 99, 2)');
    expect(await measure('<we-date-picker></we-date-picker>', theme, 'we-date-picker', pseudo('d', 'display'))).toBe(
      'rgb(1, 99, 2)',
    );
    expect(
      await measure(
        '<we-select placeholder="Pick one"></we-select>',
        theme,
        'we-select',
        "return getComputedStyle(part('value')).color;",
      ),
    ).toBe('rgb(1, 99, 2)');
  });
});

describe('an avatar stack', () => {
  it("overlaps its faces by the theme's gap for it, and colours each person's disc", async () => {
    const theme = { roles: { personRose: 'rgb(250, 200, 200)' }, components: { 'avatar-stack': { gap: '-9px' } } };
    const got = await drawSolid<{ overlap: number; disc: string }>(
      'AvatarStack',
      { avatars: [{ initials: 'AK', bg: 'person-rose' }, { initials: 'LM' }], size: 'md' },
      theme,
      `const [a, b] = el.querySelectorAll('we-avatar');
       return {
         overlap: Math.round(a.getBoundingClientRect().right - b.getBoundingClientRect().left),
         disc: getComputedStyle(a.shadowRoot.querySelector('[part=base]')).backgroundColor,
       };`,
    );
    expect(got).toEqual({ overlap: 9, disc: 'rgb(250, 200, 200)' });
  });
});

describe("a badge's least width", () => {
  const minWidth = 'return getComputedStyle(el).minWidth;';

  it('is its height unless the theme sets one, for every badge, a variant or a size', async () => {
    const height = await measure<string>(
      '<we-badge>3</we-badge>',
      {},
      'we-badge',
      'return getComputedStyle(el).height;',
    );
    expect(await measure('<we-badge>3</we-badge>', {}, 'we-badge', minWidth)).toBe(height);
    expect(
      await measure('<we-badge>3</we-badge>', { components: { badge: { minWidth: '30px' } } }, 'we-badge', minWidth),
    ).toBe('30px');
    const theme = {
      components: {
        badge: { minWidth: '30px', sizes: { sm: { minWidth: '24px' } }, variants: { count: { minWidth: '40px' } } },
      },
    };
    expect(await measure('<we-badge size="sm">3</we-badge>', theme, 'we-badge', minWidth)).toBe('24px');
    expect(await measure('<we-badge variant="count" size="sm">3</we-badge>', theme, 'we-badge', minWidth)).toBe('40px');
  });
});

describe("a row's corners", () => {
  const corner = 'return getComputedStyle(el).borderTopLeftRadius;';

  it("are the item family's, step 300 unless the theme sets them", async () => {
    const step = await measure<string>(
      '<div id="probe" style="border-radius: var(--we-radius-300)"></div>',
      {},
      '#probe',
      corner,
    );
    expect(await drawSolid('Row', { r: 'item' }, {}, corner)).toBe(step);
    expect(await drawSolid('Row', { r: 'item' }, { itemRadius: '7px' }, corner)).toBe('7px');
    // Pill-shaped buttons leave a row alone.
    expect(await drawSolid('Row', { r: 'item' }, { itemRadius: '7px', controlRadius: '999px' }, corner)).toBe('7px');
  });

  it("may be named as a component's corner in a theme", async () => {
    const theme = { itemRadius: '5px', components: { card: { radius: 'item' } } };
    expect(await drawSolid('Card', {}, theme, corner)).toBe('5px');
  });
});

describe("a card variant's sizes", () => {
  it("are read ahead of the variant's own and the size's", async () => {
    const theme = {
      components: {
        card: {
          sizes: { sm: { padding: '9px' } },
          variants: { today: { padding: '7px', sizes: { sm: { padding: '5px' } } } },
        },
      },
    };
    const padding = 'return getComputedStyle(el).paddingTop;';
    expect(await drawSolid('Card', { variant: 'today', size: 'sm' }, theme, padding)).toBe('5px');
    expect(await drawSolid('Card', { variant: 'today', size: 'md' }, theme, padding)).toBe('7px');
    expect(await drawSolid('Card', { size: 'sm' }, theme, padding)).toBe('9px');
  });
});

describe('a toggle of a variant', () => {
  const theme = {
    components: {
      switch: { parts: { thumb: { width: '14px' } }, variants: { compact: { parts: { thumb: { width: '10px' } } } } },
      checkbox: {
        variants: { task: { parts: { control: { radius: '50%' } }, gap: '20px' } },
      },
      radio: { variants: { tile: { parts: { dot: { fill: 'rgb(200, 0, 0)' } } } } },
    },
  };

  it("draws the variant's parts ahead of every one's, and only on that variant", async () => {
    const thumb = "return Math.round(part('thumb').getBoundingClientRect().width);";
    expect(await measure('<we-switch variant="compact"></we-switch>', theme, 'we-switch', thumb)).toBe(10);
    expect(await measure('<we-switch></we-switch>', theme, 'we-switch', thumb)).toBe(14);
    const corner = "return getComputedStyle(part('control')).borderTopLeftRadius;";
    expect(await measure('<we-checkbox variant="task">Do</we-checkbox>', theme, 'we-checkbox', corner)).toBe('50%');
    expect(await measure('<we-checkbox>Do</we-checkbox>', theme, 'we-checkbox', corner)).not.toBe('50%');
    const dot = "return getComputedStyle(part('dot')).backgroundColor;";
    expect(await measure('<we-radio variant="tile" checked>A</we-radio>', theme, 'we-radio', dot)).toBe(
      'rgb(200, 0, 0)',
    );
  });

  it("takes the variant's own keys, as every themed component does", async () => {
    const gap = "return getComputedStyle(part('base')).gap;";
    expect(await measure('<we-checkbox variant="task">Do</we-checkbox>', theme, 'we-checkbox', gap)).toBe('20px');
  });

  it('keeps a variant to itself, past a toggle of the same kind around it', async () => {
    const corner = "return getComputedStyle(el.shadowRoot.querySelector('[part=control]')).borderTopLeftRadius;";
    expect(
      await measure(
        '<we-checkbox variant="task"><we-checkbox id="inner">Do</we-checkbox></we-checkbox>',
        theme,
        '#inner',
        corner,
      ),
    ).not.toBe('50%');
  });
});
