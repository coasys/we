/**
 * The `social-dna` graph is drawn from a space's list of flows, which names each flow before its definition —
 * the models it is for — has been read. The lines have to arrive with the definition, on the graph already drawn.
 */
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GraphView } from './GraphView.solid';

let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = '';
});

describe('flow definitions that arrive after the graph is drawn', () => {
  it('draws the line from the flow to its model', async () => {
    const [entities, setEntities] = createSignal<string[]>([]);
    const host = document.createElement('div');
    document.body.append(host);
    dispose = render(
      () => (
        <GraphView
          seeds={{
            source: 'social-dna',
            options: { flows: [{ name: 'review', entities: entities() }], models: [{ name: 'Post' }] },
          }}
          layout={{ type: 'bands', options: { bands: [{ id: 'flows' }, { id: 'models' }], anchor: 'models' } }}
        />
      ),
      host,
    );
    const lines = () => host.querySelectorAll('.we-graph__edges g').length;
    await vi.waitFor(() => expect(host.textContent).toContain('Post'));
    expect(lines()).toBe(0);

    setEntities(['Post']);

    await vi.waitFor(() => expect(lines()).toBe(1));
  });
});
