/**
 * The Coasys app's rail. The spec map is a page for the people working on the specs, so its button is
 * there only while developer tools are on, and is drawn by an `$if` rather than hidden, so nobody can
 * reach it by keyboard while it is off.
 */
import { describe, expect, it } from 'vitest';

import { coasysApp } from './app.ts';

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

describe('the Coasys rail', () => {
  it('shows the spec map only while developer tools are on', () => {
    const opensSpecs = (n: Node) => JSON.stringify(n.props?.onClick ?? '').includes('"args":["specs"]');
    const buttons = [...walk(coasysApp)].filter(({ node }) => opensSpecs(node));
    expect(buttons.length).toBeGreaterThan(0);
    for (const { above } of buttons) {
      const gated = above.some(
        (n) => n.type === '$if' && JSON.stringify(n.props?.condition) === '{"$":"weApp.session.devTools"}',
      );
      expect(gated).toBe(true);
    }
  });
});
