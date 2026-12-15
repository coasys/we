/**
 * Leaving the graph lifts the hover.
 *
 * `hovered` was written by `pointermove` alone, so the last node under the pointer kept everything
 * hover lights up — a label under `labelMinZoom`, an edge's grips — after the pointer was gone:
 * indistinguishable from a live hover, and standing until the next move. `pointerleave` on the root
 * now clears it with the peer report.
 */
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it } from 'vitest';

import { GraphView } from './GraphView.solid';

let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = '';
});

describe('the pointer leaving the graph', () => {
  it('lifts the hover, so a label raised only by pointing falls again', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    dispose = render(
      () => (
        <GraphView
          seeds={{
            literal: true,
            nodes: [{ id: 'card', kind: 'entity', type: 'Thing', label: 'card', data: { x: 100, y: 100 } }],
            edges: [],
          }}
          layout={{ type: 'manual' }}
          // A label this zoom keeps tucked away unless somebody points at the node.
          nodeStyle={[{ style: { labelMinZoom: 2 } }] as never}
        />
      ),
      host,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));

    const label = () => host.querySelector('.we-graph__label');
    expect(label()).toBeNull();

    const surface = host.querySelector('.we-graph__surface') as HTMLElement;
    surface.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 100, clientY: 100 }));
    expect(label()).not.toBeNull();

    // Off the graph entirely, with no move back: the label it raised must come down too.
    const root = host.querySelector('.we-graph') as HTMLElement;
    root.dispatchEvent(new PointerEvent('pointerleave'));
    expect(label()).toBeNull();
  });
});
