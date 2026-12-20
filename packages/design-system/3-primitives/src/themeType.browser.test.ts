/**
 * Type a theme sets that used to stop short, in a real browser: each heading level its own, the type
 * keys on one component, and text variants that read no role.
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

/** Draw `markup` under root variables, optionally hover its first element, and read its base's styles. */
async function base(markup: string, vars: Record<string, string>, props: string[], hover = false, part = 'base') {
  await page.mouse.move(799, 599);
  await page.evaluate(`(async () => {
    const root = document.documentElement;
    root.removeAttribute('style');
    for (const [k, v] of Object.entries(${JSON.stringify(vars)})) root.style.setProperty(k, v);
    document.body.innerHTML = ${JSON.stringify(markup)};
    const el = document.body.firstElementChild;
    await el.updateComplete;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  })()`);
  if (hover) {
    await page.hover('body > :first-child');
    await page.waitForTimeout(100);
  }
  return (await page.evaluate(`(() => {
    const el = document.body.firstElementChild;
    const target = el.shadowRoot.querySelector(${JSON.stringify(`[part=${part}]`)}) ?? el;
    const cs = getComputedStyle(target);
    return Object.fromEntries(${JSON.stringify(props)}.map((p) => [p, cs.getPropertyValue(p)]));
  })()`)) as Record<string, string>;
}

describe('type a theme sets', () => {
  it('sets each heading level on its own, ahead of the heading role', async () => {
    const vars = {
      '--we-type-heading-weight': '600',
      '--we-type-heading-xl-size': '48px',
      '--we-type-heading-xl-weight': '800',
      '--we-type-heading-xl-letter-spacing': '-1px',
      '--we-type-heading-sm-size': '19px',
    };
    const props = ['font-size', 'font-weight', 'letter-spacing'];
    expect(await base('<we-text variant="heading-xl">Title</we-text>', vars, props)).toEqual({
      'font-size': '48px',
      'font-weight': '800',
      'letter-spacing': '-1px',
    });
    const sm = await base('<we-text variant="heading-sm">Section</we-text>', vars, props);
    expect(sm['font-size']).toBe('19px');
    expect(sm['font-weight']).toBe('600');
    // The hero line is a level of its own, on the heading role, at 56px until the theme says.
    const hero = (v: Record<string, string>) => base('<we-text variant="display">Hello</we-text>', v, props);
    expect((await hero({ ...vars, '--we-type-heading-display-size': '88px' }))['font-size']).toBe('88px');
    expect(await hero(vars)).toEqual({ 'font-size': '56px', 'font-weight': '600', 'letter-spacing': 'normal' });
  });

  // A document's markdown headings are a page's headings: each level reads the theme's scale.
  it("draws a markdown document's headings at the theme's heading levels", async () => {
    const heading = async (vars: Record<string, string>) =>
      (await page.evaluate(`(async () => {
        const root = document.documentElement;
        root.removeAttribute('style');
        for (const [k, v] of Object.entries(${JSON.stringify(vars)})) root.style.setProperty(k, v);
        document.body.innerHTML = '<we-markdown headings="document"></we-markdown>';
        const el = document.body.firstElementChild;
        el.content = ${JSON.stringify('# One\n\n## Two\n\n#### Four')};
        await el.updateComplete;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        return ['h1', 'h2', 'h4'].map((h) => {
          const cs = getComputedStyle(el.shadowRoot.querySelector(h));
          return [cs.fontSize, cs.fontWeight, cs.letterSpacing].join(' ');
        });
      })()`)) as string[];
    expect(
      await heading({
        '--we-type-heading-xl-size': '40px',
        '--we-type-heading-xl-weight': '800',
        '--we-type-heading-lg-letter-spacing': '-1px',
        '--we-type-heading-sm-size': '17px',
      }),
    ).toEqual(['40px 800 normal', '23.2px 600 -1px', '17px 600 normal']);
    // Unstated, a level keeps the document's own step (1.7em of 16px for the h1).
    expect((await heading({}))[0]).toBe('27.2px 600 normal');
  });

  it("sets one component's words with the type keys", async () => {
    const vars = {
      '--we-theme-badge-font-size': '11px',
      '--we-theme-badge-font-weight': '700',
      '--we-theme-badge-letter-spacing': '0.5px',
      '--we-theme-badge-text-transform': 'uppercase',
    };
    expect(
      await base('<we-badge>New</we-badge>', vars, ['font-size', 'font-weight', 'letter-spacing', 'text-transform']),
    ).toEqual({
      'font-size': '11px',
      'font-weight': '700',
      'letter-spacing': '0.5px',
      'text-transform': 'uppercase',
    });
  });

  it('reaches a text variant with no role through the component tier, and body and footnote through theirs', async () => {
    const ingress = await base(
      '<we-text variant="ingress">Lead</we-text>',
      { '--we-theme-text--ingress-font-size': '21px' },
      ['font-size'],
    );
    expect(ingress['font-size']).toBe('21px');
    const body = await base('<we-text variant="body">Words</we-text>', { '--we-type-body-size': '15px' }, [
      'font-size',
    ]);
    expect(body['font-size']).toBe('15px');
    const footnote = await base('<we-text variant="footnote">Small</we-text>', { '--we-type-caption-size': '11px' }, [
      'font-size',
    ]);
    expect(footnote['font-size']).toBe('11px');
  });
  it("spaces prose paragraphs by the theme's paragraph spacing, else by 1em", async () => {
    const markup = '<we-text tag="p" style="font-size:20px">Words</we-text>';
    const themed = await base(markup, { '--we-theme-paragraph-spacing': '24px' }, ['margin-bottom']);
    expect(themed['margin-bottom']).toBe('24px');
    const unthemed = await base(markup, {}, ['margin-bottom']);
    expect(unthemed['margin-bottom']).toBe('20px');
  });
  it("draws a blockquote's rule and slant, in the theme's colour and width, and a link's line from the theme", async () => {
    const props = ['border-left-width', 'border-left-style', 'border-left-color', 'border-top-width', 'font-style'];
    const plain = await base('<we-blockquote>Q</we-blockquote>', {}, props);
    expect(plain['border-left-width']).toBe('3px');
    expect(plain['border-left-style']).toBe('solid');
    expect(plain['border-top-width']).toBe('0px');
    expect(plain['font-style']).toBe('italic');
    const themed = await base(
      '<we-blockquote>Q</we-blockquote>',
      { '--we-theme-blockquote-border': 'rgb(162, 70, 46)', '--we-theme-blockquote-border-width': '5px' },
      props,
    );
    expect(themed['border-left-color']).toBe('rgb(162, 70, 46)');
    expect(themed['border-left-width']).toBe('5px');
    expect(themed['border-top-width']).toBe('0px');
    const link = await base('<we-link href="#">L</we-link>', { '--we-theme-link-text-decoration': 'underline' }, [
      'text-decoration-line',
    ]);
    expect(link['text-decoration-line']).toBe('underline');
    const plainLink = await base('<we-link href="#">L</we-link>', {}, ['text-decoration-line']);
    expect(plainLink['text-decoration-line']).toBe('none');
  });
  it('draws a border the theme gives a component, or a variant, that draws none, and none without one', async () => {
    const props = ['border-top-width', 'border-top-style', 'border-left-color', 'border-bottom-width'];
    const plain = await base('<we-button variant="solid">Go</we-button>', {}, props);
    expect(plain['border-top-width']).toBe('0px');
    const solid = await base(
      '<we-button variant="solid">Go</we-button>',
      { '--we-theme-button--solid-border-style': 'solid', '--we-theme-button--solid-border': 'rgb(162, 70, 46)' },
      props,
    );
    expect(solid['border-top-width']).toBe('1px');
    expect(solid['border-top-style']).toBe('solid');
    expect(solid['border-left-color']).toBe('rgb(162, 70, 46)');
    // The resting button's key does not reach another variant's.
    const ghost = await base(
      '<we-button variant="ghost">Go</we-button>',
      { '--we-theme-button--solid-border-style': 'solid' },
      props,
    );
    expect(ghost['border-top-style']).not.toBe('solid');
    const text = await base(
      '<we-text>Ruled</we-text>',
      { '--we-theme-text-border-style': 'dashed', '--we-theme-text-border-top-width': '0px' },
      props,
    );
    expect(text['border-bottom-width']).toBe('1px');
    expect(text['border-top-width']).toBe('0px');
    expect((await base('<we-text>Plain</we-text>', {}, props))['border-bottom-width']).toBe('0px');
  });
  it('draws a border-width step, alone and in a shorthand, which the theme restates', async () => {
    const props = ['border-top-width', 'border-left-width'];
    const step = await base('<we-text border="200 solid accent">B</we-text>', {}, props);
    expect(step['border-top-width']).toBe('2px');
    const restated = await base(
      '<we-text border="200 solid accent">B</we-text>',
      { '--we-theme-border-width-200': '3px' },
      props,
    );
    expect(restated['border-top-width']).toBe('3px');
    const alone = await base('<we-text border="1px solid accent" borderWidth="300">B</we-text>', {}, props);
    expect(alone['border-left-width']).toBe('3px');
    const hairline = await base(
      '<we-text border="100 solid accent">B</we-text>',
      { '--we-theme-border-width': '2px' },
      props,
    );
    expect(hairline['border-top-width']).toBe('2px');
  });
  it('fades an element by an opacity step, which the theme restates', async () => {
    const plain = await base('<we-text opacity="500">Faded</we-text>', {}, ['opacity'], false, 'base');
    expect(plain.opacity).toBe('0.5');
    const themed = await base('<we-text opacity="500">Faded</we-text>', { '--we-theme-opacity-500': '0.6' }, [
      'opacity',
    ]);
    expect(themed.opacity).toBe('0.6');
  });
});

describe('states decided by attributes', () => {
  /** Draw a hover group holding a member, set its props as properties, and read the member's base. */
  async function memberColour(action: 'none' | 'hover' | 'focus' | 'away') {
    if (action === 'none') {
      await page.mouse.move(799, 599);
      await page.evaluate(`(async () => {
        document.documentElement.removeAttribute('style');
        document.body.innerHTML = '<we-text id="group" style="display:block;padding:40px"><we-text id="member">M</we-text><button id="b">b</button></we-text><we-text id="outside">O</we-text>';
        const group = document.getElementById('group');
        group.hoverGroup = true;
        const member = document.getElementById('member');
        member.color = 'rgb(10, 20, 30)';
        member.groupHoverProps = { color: 'rgb(162, 70, 46)' };
        await member.updateComplete;
        await group.updateComplete;
      })()`);
    }
    if (action === 'hover') await page.hover('#group', { position: { x: 5, y: 5 } });
    if (action === 'away') await page.mouse.move(799, 599);
    if (action === 'focus') await page.evaluate(`document.getElementById('b').focus()`);
    await page.waitForTimeout(50);
    return page.evaluate(
      `getComputedStyle(document.getElementById('member').shadowRoot.querySelector('[part=base]')).color`,
    );
  }

  it('lights a member while its group is under the pointer or holds focus, not only while it is', async () => {
    expect(await memberColour('none')).toBe('rgb(10, 20, 30)');
    // On the group's padding, nowhere near the member itself.
    expect(await memberColour('hover')).toBe('rgb(162, 70, 46)');
    expect(await memberColour('away')).toBe('rgb(10, 20, 30)');
    expect(await memberColour('focus')).toBe('rgb(162, 70, 46)');
  });

  it("draws the current item in the theme's selected roles, or its own current bag, and says so", async () => {
    const read = (setup: string) =>
      page.evaluate(`(async () => {
        document.documentElement.style.setProperty('--we-role-selected', 'rgb(1, 2, 3)');
        document.documentElement.style.setProperty('--we-role-on-selected', 'rgb(4, 5, 6)');
        document.body.innerHTML = '<we-text id="c">C</we-text>';
        const el = document.getElementById('c');
        ${setup}
        await el.updateComplete;
        const cs = getComputedStyle(el.shadowRoot.querySelector('[part=base]'));
        return { bg: cs.backgroundColor, color: cs.color, aria: el.getAttribute('aria-current') };
      })()`);
    expect(await read('el.current = true;')).toEqual({ bg: 'rgb(1, 2, 3)', color: 'rgb(4, 5, 6)', aria: 'true' });
    expect(await read("el.current = true; el.currentProps = { bg: 'rgb(7, 8, 9)' };")).toMatchObject({
      bg: 'rgb(7, 8, 9)',
    });
    expect(await read('')).toMatchObject({ aria: null });
  });
});
