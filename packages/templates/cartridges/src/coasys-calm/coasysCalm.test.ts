/**
 * Coasys calm: one bar across the top, settings as a page of its own, and a space drawn as its canvas
 * with a left panel, a right panel and a page slot over it.
 */
import { describe, expect, it } from 'vitest';

import { cartridgeBundles } from '../bundles.ts';
import { coasysCalmApp } from './app.ts';
import { coasysCalm } from './index.ts';
import { coasysCalmSettings, SETTINGS_VIEW } from './settings.ts';
import { canvasGraph, CARD_SIZES } from './space/canvas.ts';
import { cardDisplay } from './space/cardDisplay.ts';
import { coasysCalmSpace } from './space/template.ts';

type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[] };

/** Every node in a template, each with the nodes it sits inside, outermost first. */
function* walk(node: unknown, above: Node[] = []): Generator<{ node: Node; above: Node[] }> {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) yield* walk(child, above);
    return;
  }
  const here = node as Node;
  if (typeof here.type === 'string') yield { node: here, above };
  for (const value of Object.values(here)) yield* walk(value, typeof here.type === 'string' ? [...above, here] : above);
}

const json = (value: unknown) => JSON.stringify(value);

describe('the Coasys calm app', () => {
  it('is the app bar alone: a band across the top, no rail of WE’s own', () => {
    expect(coasysCalmApp.meta?.role).toBe('app');
    expect(coasysCalmApp.meta?.frame).toMatchObject({ top: expect.any(Number) });
    expect(json(coasysCalmApp)).not.toContain('"railLeft"');
  });

  it('has the logo, search, settings and the account on the bar', () => {
    const text = json(coasysCalmApp);
    expect(text).toContain('"args":["search"]');
    expect(text).toContain(`"args":["${SETTINGS_VIEW}"]`);
    expect([...walk(coasysCalmApp)].some(({ node }) => node.type === 'DropdownMenu')).toBe(true);
  });

  it('opens the left panel slot from its DNA button', () => {
    expect(json(coasysCalmApp)).toContain('"args":["left"');
  });
});

describe('the Coasys calm settings page', () => {
  it('is a page, and the id the bar opens', () => {
    expect(coasysCalmSettings.meta.role).toBe('page');
    expect(SETTINGS_VIEW).toBe(`${coasysCalm.id}--${coasysCalmSettings.id}`);
    expect(coasysCalm.pages?.some((page) => page.id === coasysCalmSettings.id)).toBe(true);
  });

  it('lists Profile, Appearance and Devices and connection, with a way back', () => {
    const text = json(coasysCalmSettings);
    for (const label of ['Profile', 'Appearance', 'Devices and connection', 'Back']) expect(text).toContain(label);
    expect(text).toContain('shell.closeView');
    expect(coasysCalmSettings.routes?.length).toBeGreaterThanOrEqual(3);
  });
});

describe('the Coasys calm space', () => {
  // The kit's modals hold graphs of their own (the chooser's pickers); the canvas is the one the space mounts first.
  it('keeps one canvas mounted, with relations on and unplaced cards laid out by force', () => {
    expect(coasysCalmSpace.children).toContain(canvasGraph);
    const props = canvasGraph.props as unknown as {
      seeds: { source: string; options: Record<string, unknown> };
      layout: { type: string; options: { placedBy: unknown } };
    };
    expect(props.seeds.source).toBe('canvas');
    expect(props.seeds.options.relations).toBeTruthy();
    expect(props.layout.type).toBe('force');
    expect(props.layout.options.placedBy).toEqual({ x: 'x', y: 'y' });
  });

  it('puts the panels and the page over the canvas, absolutely placed', () => {
    const absolute = (node: Node) => node.props?.position === 'absolute';
    const sides = [...walk(coasysCalmSpace)].filter(({ node }) => absolute(node));
    const placed = (side: string) => sides.filter(({ node }) => node.props?.[side] === '12px');
    expect(placed('left').length).toBeGreaterThan(0);
    expect(placed('right').length).toBeGreaterThan(0);
    // The page slot covers the canvas.
    expect(sides.some(({ node }) => node.props?.top === '0' && node.props?.bottom === '0')).toBe(true);
  });

  it('reads Keep and Skip on a suggested card through the kit’s accept and reject', () => {
    const actions = (canvasGraph.props as unknown as { nodeActions: Array<{ id: string; title: string }> }).nodeActions;
    expect(actions.find((a) => a.id === 'accept')?.title).toBe('Keep');
    expect(actions.find((a) => a.id === 'reject')?.title).toBe('Skip');
  });

  it('draws each card as its kind, its title and its state, in a box by kind: topics larger than questions than actions', () => {
    expect(CARD_SIZES.topic.width).toBeGreaterThan(CARD_SIZES.question.width);
    expect(CARD_SIZES.question.width).toBeGreaterThan(CARD_SIZES.action.width);
    expect(json(canvasGraph.props)).toContain('"content":"record-states"');
    // Only the title is a card's own words: the rest is in the card's panel.
    expect(cardDisplay('Question', { label: 'Question' })).toEqual({ label: 'Question', fields: ['text'] });
    expect(cardDisplay('DiscussionTopic', undefined)).toEqual({ fields: ['title'] });
    expect(cardDisplay('Poll', { label: 'Poll' })).toEqual({ label: 'Poll' });
    const shape = coasysCalm.shapes?.flatMap((s) => Object.entries(s.manifest.entities)) ?? [];
    for (const [, entity] of shape.filter(([n]) => ['DiscussionTopic', 'Question', 'ActionItem'].includes(n)))
      expect((entity as { display?: { fields?: string[] } }).display?.fields).toHaveLength(1);
  });

  it('offers Arrange children on a card’s menu and in its panel, writing through core.placeCards', () => {
    const props = canvasGraph.props as unknown as {
      nodeActions: Array<{ id: string; title: string }>;
      onNodeAction: unknown;
      onOutline: unknown;
    };
    expect(props.nodeActions.find((a) => a.id === 'arrange')?.title).toBe('Arrange children');
    expect(json(props.onNodeAction)).toContain("event.action == 'arrange'");
    expect(json(props.onOutline)).toContain('outlineRows');
    const panel = json(coasysCalmSpace);
    expect(panel).toContain('Arrange children');
    expect(panel).toContain('graphArrangeChildren');
    expect(panel).toContain('ops.core.placeCards');
  });

  it('moves a card through its flow with workflows.move, and offers Connect and Open', () => {
    const text = json(coasysCalmSpace);
    expect(text).toContain('workflows.move');
    for (const label of ['Where it stands', 'Replies', 'Connect', 'Open']) expect(text).toContain(label);
  });
});

describe('the Coasys calm cartridge', () => {
  it('is built into a bundle of its own beside the others', () => {
    const bundle = cartridgeBundles().find((b) => b.id === 'coasys-calm');
    expect(bundle).toBeDefined();
    expect(cartridgeBundles().map((b) => b.id)).toEqual(expect.arrayContaining(['coasys', 'coasys-next']));
  });

  it('carries Glow in both looks, dark first', () => {
    expect(coasysCalm.theme?.id).toBeDefined();
    expect(coasysCalm.themes?.map((t) => t.id)).toContain('coasys-glow-light');
  });

  it('shares Coasys’s record types under Coasys’s namespace', () => {
    for (const shape of coasysCalm.shapes) {
      expect((shape.manifest as { namespace?: string }).namespace).toBeTruthy();
    }
  });
});
