/**
 * Cards sized by what they hold: the expressions the pieces share, evaluated by the expression
 * engine the renderer uses, and the card's rules applied to nodes by the graph's own style
 * resolver — so what is checked is what is drawn, not only the shape of the rules. The preference
 * is one `local` read in four places; a spelling error in any one of them is a toggle that looks
 * wired and does nothing.
 */
import { nodeVisual, resolveStyle } from '@we/graph-core';
import { evaluateExpression, listFunctions, parseExpression } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { SIZE_CARD_RULES, TREE_CARD_STYLE, TREE_LOCALS, TREE_REFRAME, TREE_SIZE_BY, treeLayout } from './canvasTree.ts';

/** A graph's node, as the style resolver reads one. */
type GraphNode = Extract<Parameters<typeof resolveStyle>[0], { kind: string }>;

const run = (prop: unknown, roots: Record<string, unknown>) =>
  evaluateExpression(parseExpression((prop as { $: string }).$), {
    root: (name) => ({ bound: name in roots, value: roots[name] }),
    call: (name, args) =>
      name === 'graphTreeSpine'
        ? // Only the layout's selector and the spine read are reached, and only in the tree.
          { selector: { field: 'type', is: 'relation' }, relations: ['children'], offSpine: {} }
        : listFunctions()
            .find((f) => f.name === name)
            ?.impl(args, { context: {}, stores: {} }),
  });

const node = (id: string, data: GraphNode['data'], extra: Partial<GraphNode> = {}): GraphNode => ({
  id,
  kind: 'entity',
  type: 'TaskBlock',
  data,
  ...extra,
});

/** A card's box, with its dot stamped — the four fields the seed's `sizeBy` puts in `data`. */
const sized = { sizeForm: 'card', sizeWidth: 270, sizeHeight: 203, sizeScale: 1.5 };
const dotted = { sizeForm: 'dot', sizeWidth: 24, sizeHeight: 24 };

/** What the rules draw on a card, off the same expressions the canvas feeds `nodeStyle`. */
const visualOf = (card: GraphNode, on: boolean, treeMode = false) =>
  nodeVisual(
    card,
    // `shape: 'card'` first, as the canvas's own CARD_STYLE supplies — a width is only a card's.
    resolveStyle(card, [
      { style: { shape: 'card' } },
      ...(run(SIZE_CARD_RULES, { local: { sizeByContents: on, treeMode } }) as never[]),
    ]) as never,
    new Map(),
  );

describe('the canvas seed’s sizeBy', () => {
  it('asks for a card’s children while the preference holds, and nothing when it does not', () => {
    expect(run(TREE_SIZE_BY, { local: { sizeByContents: true } })).toBe('children');
    expect(run(TREE_SIZE_BY, { local: { sizeByContents: false } })).toBe(null);
  });
});

describe('the layouts’ field reads', () => {
  const options = (on: boolean, treeMode = false) =>
    (
      run(treeLayout(), {
        local: { sizeByContents: on, treeMode, order: 'manual', spine: '', treeSignalTypes: [] },
      }) as {
        options: Record<string, unknown>;
      }
    ).options;

  it('reads a chosen size first, the stamped step beside it, on the freeform canvas', () => {
    expect(options(true).widthField).toEqual(['canvasWidth', 'sizeWidth']);
    expect(options(true).heightField).toEqual(['canvasHeight', 'sizeHeight']);
  });

  it('reads the placement fields alone while the preference is off', () => {
    expect(options(false).widthField).toBe('canvasWidth');
    expect(options(false).heightField).toBe('canvasHeight');
  });

  it('reads the stamped box in the tree, and the uniform one while off', () => {
    expect(options(true, true).widthField).toBe('sizeWidth');
    expect(options(true, true).heightField).toBe('sizeHeight');
    expect(options(true, true).card).toBeDefined();
    expect(options(false, true).widthField).toBe(null);
  });
});

describe('the card rules', () => {
  it('draws a card holding nothing as a dot whose caption waits for a pointer', () => {
    const visual = visualOf(node('a', dotted), true) as { shape: string; size?: number; labelMinZoom?: number };
    expect(visual).toMatchObject({ shape: 'circle', size: 12, labelMinZoom: 1000 });
  });

  it('keeps a card somebody sized on the freeform canvas, and still dots it in the tree', () => {
    // Empty but resized: the stamp says leaf while the placement says a box somebody chose.
    const card = node('a', { ...dotted, canvasWidth: 360, canvasHeight: 240 });
    const free = visualOf(card, true) as { shape: string; labelMinZoom?: number };
    expect(free.shape).toBe('card');
    expect(free.labelMinZoom).toBeUndefined();
    // In the tree a chosen size claims nothing — the leaf dots like any other.
    expect(visualOf(card, true, true)).toMatchObject({ shape: 'circle', size: 12 });
  });

  it('draws a card holding something at the stamped step, content grown by the same step', () => {
    const visual = visualOf(node('a', sized), true) as { width?: number; height?: number; contentScale?: number };
    expect(visual).toMatchObject({ width: 270, height: 203, contentScale: 1.5 });
  });

  it('leaves an unstamped card alone, and everything alone while the preference is off', () => {
    // The visual's own default: nothing the rules offered answered, so nothing was drawn from data.
    const visual = visualOf(node('a', {}), true) as { width?: number };
    expect(visual.width).toBe(160);
    expect(run(SIZE_CARD_RULES, { local: { sizeByContents: false } })).toEqual([]);
  });
});

describe('the tree’s own box', () => {
  /** Each style field's expression answered, as the render layer answers it before the graph sees the rule. */
  const styleFor = (on: boolean, treeMode = true) =>
    Object.fromEntries(
      Object.entries(TREE_CARD_STYLE).map(([k, v]) => [
        k,
        run(v, {
          local: { sizeByContents: on, treeMode, cardSize: 'md', order: 'manual', signalType: '', treeSignalTypes: [] },
        }),
      ]),
    );

  it('reads the stamped step in the tree while sized, and the card size otherwise', () => {
    expect(styleFor(true).width).toEqual({ from: 'data.sizeWidth' });
    expect(styleFor(false).width).toBe(180);
    expect(styleFor(true).contentScale).toEqual({ from: 'data.sizeScale' });
    expect(styleFor(false).contentScale).toBe(1);
  });

  it('reframes on the preference as on the card size — both are a change of size', () => {
    const locals = { treeMode: true, sizeByContents: true, cardSize: 'md' };
    expect(run(TREE_REFRAME, { local: locals })).toBe('md+sized');
    expect(run(TREE_REFRAME, { local: { ...locals, sizeByContents: false } })).toBe('md');
    expect(run(TREE_REFRAME, { local: { ...locals, treeMode: false } })).toBe('');
  });
});

describe('the local', () => {
  it('is a device preference, on by default — not view state a link would carry', () => {
    expect(TREE_LOCALS.sizeByContents).toMatchObject({
      type: 'boolean',
      initial: true,
      persist: 'canvas.view.sizeByContents',
    });
    expect('syncParam' in TREE_LOCALS.sizeByContents).toBe(false);
  });
});
