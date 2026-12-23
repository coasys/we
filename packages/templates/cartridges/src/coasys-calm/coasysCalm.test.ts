/**
 * Coasys calm: one bar across the top, settings as a page of its own, and a space drawn as its canvas
 * with a left panel, a right panel and a page slot over it.
 */
import { describe, expect, it } from 'vitest';

import { cartridgeBundles } from '../bundles.ts';
import { coasysCalmApp } from './app.ts';
import { SHOW_SPACES, spacesHome, ZOOM_MS } from './home.ts';
import { coasysCalm } from './index.ts';
import { newSpaceSheet } from './newSpace.ts';
import { coasysCalmSettings, SETTINGS_VIEW } from './settings.ts';
import { canvasGraph } from './space/canvas.ts';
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

describe('the holarchy', () => {
  const home = json(spacesHome);

  it('draws the person’s spaces from the host’s picture, with a ribbon for each “inside”', () => {
    expect(home).toContain('shell.holarchy.spaces');
    expect(home).toContain('shell.holarchy.lines');
    expect(home).toContain('line.paths[2]');
  });

  it('lights a pressed space with an Open pill and the count of spaces inside, and opens it as a zoom', () => {
    expect(home).toContain('Spaces inside: ');
    expect(home).toContain('"$invoke":"shell.enterSpace"');
    // The picture grows from the orb going in, and the others fade.
    expect(home).toContain('scale(7)');
    expect(home).toContain('"transformOrigin"');
    expect(home).toContain(`${ZOOM_MS}ms`);
  });

  it('keeps the dashed “+ new or join” at the foot, and asks the host for the sheet', () => {
    expect(home).toContain('+ new or join');
    expect(home).toContain('"weApp.chrome.setCreateSpaceOpen"');
  });

  it('has the logo and the path’s first crumb open it, and a crumb for the space this one is inside', () => {
    const app = json(coasysCalmApp);
    expect(app).toContain(`"$setLocal":"${SHOW_SPACES}","value":true`);
    expect(app).toContain('shell.holarchy.current');
    expect(app).toContain('insideOf');
    expect(app).toContain('"navigation.navigateToSpace"');
  });
});

describe('the new-space sheet', () => {
  const sheet = json(newSpaceSheet);

  it('is the cartridge’s create-space dialog', () => {
    expect(coasysCalm.createSpace).toBe(newSpaceSheet);
    expect(newSpaceSheet.type).toBe('we-modal');
  });

  it('has two cards: start a space and join one', () => {
    for (const label of [
      'Start a space',
      'Join a space',
      'Kind of group',
      'Paste the link here',
      'Start space',
      'Join space',
    ])
      expect(sheet).toContain(label);
  });

  it('starts a space with WE’s create, then puts it inside the space on screen unless turned off', () => {
    expect(sheet).toContain('"weApp.spaces.createSpace"');
    expect(sheet).toContain('"weApp.spaces.putSpaceInside"');
    expect(sheet).toContain('local.inside && ');
  });

  it('joins with the host’s join, which asks the person first', () => {
    expect(sheet).toContain('"navigation.joinSpace"');
  });
});
