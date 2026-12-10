/**
 * `pressableCards` — cards a keyboard and a screen reader can press.
 *
 * The canvas answers a pointer from its own geometry, so a card is nothing but a drawn box to anything
 * that is not a pointer. Where the cards are the page and open something, each has to be a button.
 */
import { entityAddress } from '@we/graph-protocol';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it } from 'vitest';

import { GraphView } from './GraphView.solid';
import type { GraphViewProps } from './GraphView.types';

let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = '';
});

async function mount(props: GraphViewProps) {
  const host = document.createElement('div');
  document.body.append(host);
  dispose = render(
    () => (
      <GraphView
        seeds={{
          literal: true,
          nodes: [
            {
              id: entityAddress('ds', 'Note', 'n1'),
              kind: 'entity',
              type: 'Note',
              label: 'First note',
              data: { x: 100, y: 100 },
            },
          ],
          edges: [],
        }}
        layout={{ type: 'manual' }}
        nodeStyle={[{ style: { shape: 'card', width: 180, height: 100 } }]}
        behaviours={['select', 'pan-zoom']}
        {...props}
      />
    ),
    host,
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  return host;
}

const key = (name: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });

describe('pressable cards', () => {
  it('is a tab stop with the button role, named by what it draws', async () => {
    const host = await mount({ pressableCards: true });
    const card = host.querySelector('[role="button"].we-graph__card-shape') as HTMLElement;

    expect(card).not.toBeNull();
    expect(card.tabIndex).toBe(0);
    expect(card.textContent).toContain('First note');
  });

  it.each(['Enter', ' '])('reports the click on %j, with the node selected', async (name) => {
    const clicks: string[] = [];
    const selections: string[][] = [];
    const host = await mount({
      pressableCards: true,
      onNodeClick: (node) => clicks.push(node.label ?? ''),
      onSelectionChange: (ids) => selections.push(ids),
    });
    const card = host.querySelector('[role="button"]') as HTMLElement;

    const press = key(name);
    card.dispatchEvent(press);
    card.dispatchEvent(key(name, { repeat: true }));

    expect(clicks).toEqual(['First note']);
    expect(selections.at(-1)).toEqual([entityAddress('ds', 'Note', 'n1')]);
    // Space would scroll the page.
    expect(press.defaultPrevented).toBe(true);
  });

  it('reports the click a screen reader makes, which has no pointer behind it', async () => {
    const clicks: string[] = [];
    const host = await mount({ pressableCards: true, onNodeClick: (node) => clicks.push(node.label ?? '') });

    (host.querySelector('[role="button"]') as HTMLElement).click();

    expect(clicks).toEqual(['First note']);
  });

  it('leaves cards as they were where it is not asked for', async () => {
    const clicks: string[] = [];
    const host = await mount({ onNodeClick: (node) => clicks.push(node.label ?? '') });
    const card = host.querySelector('.we-graph__card-shape') as HTMLElement;

    card.click();
    card.dispatchEvent(key('Enter'));

    expect(card.getAttribute('role')).toBeNull();
    expect(card.hasAttribute('tabindex')).toBe(false);
    expect(clicks).toEqual([]);
  });
});
