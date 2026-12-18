/**
 * `$agent` across a change of person: a page about one member that becomes a page about another
 * keeps its nodes mounted, so what is drawn has to follow the `did` and not the last profile read.
 */
import { render } from '@solidjs/testing-library';
import type { RendererStores } from '@we/backend-shared';
import type { SchemaNode } from '@we/schema-shared';
import { createSignal } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';

import { RenderSchema } from '../src/SchemaRenderer';

const ANN = { did: 'did:ann', name: 'Ann' };
const BOB = { did: 'did:bob', name: 'Bob' };

function mountAgent() {
  const [did, setDid] = createSignal<string | null>('did:ann');
  const [profiles, setProfiles] = createSignal<Record<string, object>>({ 'did:ann': ANN });
  const fetch = vi.fn();
  const stores = {
    navigation: {
      get did() {
        return did();
      },
    },
    $identities: { get: (of: string) => profiles()[of], fetch },
  } as unknown as RendererStores;
  const node = {
    type: '$agent',
    props: { did: { $: 'navigation.did' }, as: 'who' },
    children: [{ type: 'span', children: [{ $: 'who.name' }] }],
  } as unknown as SchemaNode;
  const { container } = render(() => <RenderSchema node={node} stores={stores} registry={{}} />);
  return { shown: () => container.textContent, setDid, setProfiles, fetch };
}

describe('$agent when its did changes', () => {
  it('stops drawing the previous person while the next profile is on its way', () => {
    const { shown, setDid, setProfiles, fetch } = mountAgent();
    expect(shown()).toBe('Ann');

    // Not held yet, and a fetch that fails never holds it: nobody is drawn rather than Ann.
    setDid('did:bob');
    expect(fetch).toHaveBeenCalledWith('did:bob');
    expect(shown()).toBe('');

    setProfiles({ 'did:ann': ANN, 'did:bob': BOB });
    expect(shown()).toBe('Bob');
  });

  it('draws nobody once the did names nobody', () => {
    const { shown, setDid } = mountAgent();
    expect(shown()).toBe('Ann');

    setDid(null);
    expect(shown()).toBe('');
  });
});
