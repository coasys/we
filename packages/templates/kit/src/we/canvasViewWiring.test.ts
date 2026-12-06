/**
 * The canvas view's template half, evaluated by the expression engine the renderer uses and applied by
 * the graph's own style resolver — as `canvasFocus.test.ts` checks the focus — so what is checked is
 * what is drawn, not only the shape of the rules.
 */
import { nodeVisual, resolveStyle } from '@we/graph-core';
import { evaluateExpression, listFunctions, parseExpression } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { FOCUS_DIM } from './canvas.ts';
import {
  CANVAS_VIEW_BADGE,
  CANVAS_VIEW_FOCUS,
  CANVAS_VIEW_SEED,
  CANVAS_VIEW_STYLE,
  canvasViewDoubleClick,
  TOGGLE_COLLAPSED,
} from './canvasViewWiring.ts';

type GraphNode = Extract<Parameters<typeof resolveStyle>[0], { kind: string }>;

const run = (text: string, roots: Record<string, unknown>) =>
  evaluateExpression(parseExpression(text), {
    root: (name) => ({ bound: name in roots, value: roots[name] }),
    call: (name, args) =>
      listFunctions()
        .find((f) => f.name === name)
        ?.impl(args, { context: {}, stores: {} }),
  });

const node = (id: string, data: Record<string, unknown>): GraphNode =>
  ({ id, kind: 'entity', type: 'Note', data }) as GraphNode;

describe('the canvas view, wired', () => {
  it('hands the seed the collapsed list, the focus and the device’s toggles', () => {
    const local = { collapsed: ['call'], within: 'x', sizeByWeight: true, dots: false };
    expect(run((CANVAS_VIEW_SEED as { $: string }).$, { local })).toEqual({
      collapsed: ['call'],
      focus: 'x',
      config: { sizeByWeight: true, dots: false },
    });
  });

  it('never asks for dots in tree mode', () => {
    const seed = (CANVAS_VIEW_SEED as { $: string }).$;
    const local = { collapsed: [], within: '', sizeByWeight: false, dots: true };
    expect(run(seed, { local: { ...local, treeMode: true } })).toMatchObject({ config: { dots: false } });
    expect(run(seed, { local: { ...local, treeMode: false } })).toMatchObject({ config: { dots: true } });
  });

  it('draws a card in the box the seed sized, with the collapse badge; a dot without content', () => {
    const rules = [{ style: { shape: 'card', width: 200, height: 140, content: 'record' } }, ...CANVAS_VIEW_STYLE];
    const draw = (n: GraphNode) => nodeVisual(n, resolveStyle(n, rules as never) as never, {} as never);
    const card = draw(node('a', { viewForm: 'card', viewWidth: 260, viewHeight: 195 }));
    expect(card).toMatchObject({ width: 260, height: 195, badge: 'collapse' });
    const dot = draw(node('b', { viewForm: 'dot', viewWidth: 24, viewHeight: 24 }));
    // The graph's smallest card is 40 — a dot is that, round, with no content mounted.
    expect(dot).toMatchObject({ width: 40, height: 40, cardShape: 'round', contentMinZoom: 1000 });
    expect((dot as { badge?: string }).badge).toBeUndefined();
  });

  it('draws the content of a bigger card at its size factor, and an unsized one at 1', () => {
    const rules = [{ style: { shape: 'card', width: 200, height: 140, content: 'record' } }, ...CANVAS_VIEW_STYLE];
    const draw = (n: GraphNode) => nodeVisual(n, resolveStyle(n, rules as never) as never, {} as never);
    expect(draw(node('a', { viewForm: 'card', viewWidth: 360, viewHeight: 270, viewScale: 2 }))).toMatchObject({
      width: 360,
      contentScale: 2,
    });
    expect(draw(node('b', { viewForm: 'card', viewWidth: 180, viewHeight: 135 }))).toMatchObject({ contentScale: 1 });
  });

  it('folds a card on the badge’s press and unfolds it on the next', () => {
    const event = { recordId: 'call' };
    const once = run(TOGGLE_COLLAPSED, { event, local: { collapsed: ['other'] } });
    expect(once).toEqual(['other', 'call']);
    expect(run(TOGGLE_COLLAPSED, { event, local: { collapsed: once } })).toEqual(['other']);
  });

  it('dims everything outside the card focused into, and nothing without a focus', () => {
    const nodes = [node('in', { inFocus: true }), node('out', {})];
    const opacities = (within: string) => {
      const rule = run((CANVAS_VIEW_FOCUS as { $: string }).$, { local: { within } });
      const rules = [{ style: { opacity: 1 } }, rule];
      return nodes.map((n) => (resolveStyle(n, rules as never) as { opacity?: number }).opacity);
    };
    expect(opacities('in')).toEqual([1, FOCUS_DIM]);
    expect(opacities('')).toEqual([1, 1]);
  });

  it('focuses a double-clicked card that holds others, and opens one that holds nothing', () => {
    const open = { $invoke: 'navigation.navigate', args: ['page'] };
    const click = canvasViewDoubleClick(open) as {
      $if: { condition: { $: string }; then: { value: { $: string } }; else: unknown };
    };
    const holds = { event: { recordId: 'call', data: { childCount: 2 } }, local: { within: '' } };
    expect(run(click.$if.condition.$, holds)).toBe(true);
    expect(run(click.$if.then.value.$, holds)).toBe('call');
    expect(run(click.$if.then.value.$, { ...holds, local: { within: 'call' } })).toBe('');
    expect(run(click.$if.condition.$, { event: { recordId: 'n', data: { childCount: 0 } } })).toBe(false);
    expect(click.$if.else).toBe(open);
  });

  it('puts the collapse badge back after the tree rule names it away, and leaves the tree its own', () => {
    // `TREE_CARD_STYLE` comes after `CANVAS_VIEW_STYLE` in the Coasys canvas and says badge '' off the tree.
    const treeRule = { style: { badge: '' } };
    const badgeFor = (local: Record<string, unknown>) => {
      const badge = run(CANVAS_VIEW_BADGE.style.badge.$, { local });
      const rules = [...CANVAS_VIEW_STYLE, treeRule, { when: CANVAS_VIEW_BADGE.when, style: { badge } }];
      return (resolveStyle(node('a', { viewForm: 'card' }), rules as never) as { badge?: string }).badge;
    };
    expect(badgeFor({ treeMode: false, order: '' })).toBe('collapse');
    expect(badgeFor({ treeMode: true, order: '' })).toBe('');
  });
});
