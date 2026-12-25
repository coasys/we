/**
 * `onTypesChange`: the kinds of node on the graph, for a key drawn beside it.
 *
 * Pinned: it reports the kinds the graph holds, sorted, and says nothing again while they stay the same —
 * a key re-rendered on every redraw would be one more thing churning under a reader.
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

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('onTypesChange', () => {
  it('reports the kinds of node the graph holds, once per change', async () => {
    const reports: string[][] = [];
    const el = document.createElement('div');
    document.body.appendChild(el);
    dispose = render(
      () => (
        <GraphView
          seeds={{
            source: 'static',
            options: {
              nodes: [
                { id: 'a', type: 'Proposal' },
                { id: 'b', type: 'Chore' },
                { id: 'c', type: 'Proposal' },
              ],
              edges: [{ source: 'a', target: 'b' }],
            },
          }}
          onTypesChange={({ types }) => reports.push(types)}
        />
      ),
      el,
    );
    await settle();

    expect(reports.at(-1)).toEqual(['Chore', 'Proposal']);
    expect(reports.filter((types) => types.length === 2)).toHaveLength(1);
  });
});
