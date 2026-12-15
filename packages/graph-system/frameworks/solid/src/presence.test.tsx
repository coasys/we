/**
 * People on a card: small faces drawn from `presence`, by record id.
 *
 * What matters is that they follow the data without the graph being rebuilt: a person moving to
 * another record changes two cards' faces, and the card elements stay the same elements.
 */
import { entityAddress } from '@we/graph-protocol';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it } from 'vitest';

import { GraphView } from './GraphView.solid';
import type { GraphPresence } from './GraphView.types';

let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = '';
});

const person = (n: number): GraphPresence => ({ did: `did:p${n}`, name: `Person ${n}`, image: '' });
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('people on a card', () => {
  it('draws up to three faces and a count on the card of their record, and follows them', async () => {
    const [presence, setPresence] = createSignal<Record<string, GraphPresence[]>>({
      n1: [person(1), person(2), person(3), person(4), person(5)],
    });
    const host = document.createElement('div');
    document.body.append(host);
    dispose = render(
      () => (
        <GraphView
          seeds={{
            literal: true,
            nodes: ['n1', 'n2'].map((id, i) => ({
              id: entityAddress('ds', 'Note', id),
              kind: 'entity' as const,
              type: 'Note',
              label: id,
              data: { x: 100 + i * 300, y: 100 },
            })),
            edges: [],
          }}
          layout={{ type: 'manual' }}
          nodeStyle={[{ style: { shape: 'card', width: 180, height: 100 } }] as never}
          presence={presence()}
        />
      ),
      host,
    );
    await tick();

    const cards = () => [...host.querySelectorAll('.we-graph__node--card')] as HTMLElement[];
    const first = cards().find((card) => card.querySelector('.we-graph__presence'));
    expect(first).toBeDefined();
    expect(first!.querySelectorAll('.we-graph__presence-face')).toHaveLength(3);
    expect(first!.querySelector('.we-graph__presence-count')?.textContent).toBe('+2');
    expect(host.querySelectorAll('.we-graph__presence')).toHaveLength(1);

    const before = cards();
    setPresence({ n2: [person(1)] });
    await tick();

    expect(host.querySelectorAll('.we-graph__presence')).toHaveLength(1);
    expect(host.querySelector('.we-graph__presence-face')?.getAttribute('title')).toBe('Person 1');
    expect(cards()).toEqual(before);
  });
});
