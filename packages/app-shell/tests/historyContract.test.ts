/**
 * Undo by key, as a template reaches it: its own keys and no other template's, recorded through the
 * operations it invokes, and the replay itself on no surface at all.
 */
import { buildTemplateBag, CHROME_TIER, SPACE_TIER } from '@shared/registries/templateSurface';
import { createHistoryStore, type HistoryStore } from '@shared/stores/HistoryStore';
import { createTestReactivity } from '@we/reactivity/testing';
import { describe, expect, it, vi } from 'vitest';

import { testOperations } from './support/operations';

const reactivity = createTestReactivity();

function historyStore(toast = vi.fn()): HistoryStore {
  const dataset = { id: 'ds-1', handle: 'ds-1' };
  let store!: HistoryStore;
  reactivity.root(() => {
    store = createHistoryStore({
      reactivity,
      operations: testOperations,
      toasts: { info: toast },
      datasetStore: { datasets: () => [dataset] as never, currentDataset: () => dataset as never },
      sessionStore: { me: () => ({ did: 'did:test:me' }) as never },
    });
  });
  return store;
}

/** Every key a value reaches, at any depth, for a search of the whole bag. */
function keysOf(value: unknown, seen = new Set<unknown>()): string[] {
  if (!value || typeof value !== 'object' || seen.has(value)) return [];
  seen.add(value);
  return Object.keys(value).flatMap((key) => {
    let inner: unknown;
    try {
      inner = (value as Record<string, unknown>)[key];
    } catch {
      inner = undefined;
    }
    return [key, ...keysOf(inner, seen)];
  });
}

describe('the history contract', () => {
  it('puts the replay itself in no bag, at any tier', () => {
    const history = historyStore();
    for (const grants of [SPACE_TIER, CHROME_TIER]) {
      const bag = buildTemplateBag({ historyStore: history }, { grants });
      expect(Object.keys(bag.history as object).sort()).toEqual(['of', 'redo', 'undo']);
      expect(keysOf(bag).filter((key) => /revert|inverse|replay|recorder/i.test(key))).toEqual([]);
    }
  });

  it('shows a template its own keys only, by the names it gave them', () => {
    const store = historyStore();
    const record = (owner: string, key: string) =>
      store.recorder(
        { owner, key, label: 'move card' },
        { dataset: 'ds-1', invoker: 'did:test:me' },
        'core.editRecord',
      )!({
        inverse: { groups: [{ writes: [] }] },
        destroyed: false,
      });
    record('template:a', 'canvas:1');
    record('template:b', 'canvas:2');
    const mine = buildTemplateBag({ historyStore: store }, { grants: SPACE_TIER, owner: () => 'template:a' });
    const theirs = buildTemplateBag({ historyStore: store }, { grants: SPACE_TIER, owner: () => 'template:b' });
    const of = (bag: Record<string, unknown>) => (bag.history as { of: () => Record<string, unknown> }).of();
    expect(Object.keys(of(mine))).toEqual(['canvas:1']);
    expect(Object.keys(of(theirs))).toEqual(['canvas:2']);
    expect(of(mine)['canvas:1']).toMatchObject({ canUndo: true, undoLabel: 'move card' });
  });

  it('forgets a key a delete leaves nothing to put back in, and says so when an act no longer applies', async () => {
    const toast = vi.fn();
    const store = historyStore(toast);
    // A run that recorded nothing to put back pushes nothing; one that destroyed something clears the key.
    const done = store.recorder({ owner: 'we', key: 'k' }, { dataset: 'ds-1', invoker: 'did:test:me' }, 'core.x')!;
    done({ inverse: { groups: [{ writes: [] }] }, destroyed: false });
    expect(Object.keys(store.of())).toHaveLength(1);
    done({ inverse: null, destroyed: true });
    expect(store.of()).toEqual({});
    // An entry whose replay finds the world moved is dropped, and the person told.
    done({
      inverse: { groups: [{ writes: [{ set: { entity: 'Nowhere', id: 'x', expect: { a: 1 }, fields: { a: 0 } } }] }] },
      destroyed: false,
    });
    await store.undo(store.fullKey('we', 'k', 'ds-1'));
    expect(store.of()).toEqual({});
    expect(toast).toHaveBeenCalledOnce();
  });
});
