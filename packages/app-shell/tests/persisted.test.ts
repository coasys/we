/**
 * createPersisted: one value under one key of a platform storage — read back through its decoder,
 * nothing stored or unreadable read as nothing, a refused write costing the value and nothing else,
 * and an equal write writing nothing.
 */
import { describe, expect, it } from 'vitest';

import { createPersisted, storedRecord } from '../src/shared/persisted';
import type { PlatformStorage } from '../src/shared/platform/port';

function memory(): PlatformStorage & { items: Map<string, string>; writes: number } {
  const items = new Map<string, string>();
  const store = {
    items,
    writes: 0,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.writes += 1;
      items.set(key, value);
    },
    removeItem: (key: string) => void items.delete(key),
  };
  return store;
}

describe('a persisted value', () => {
  it('writes JSON under its key and reads it back', () => {
    const storage = memory();
    const kept = createPersisted(storage, 'k', storedRecord<number>);
    expect(kept.read()).toEqual({});
    expect(kept.write({ a: 1 })).toBe(true);
    expect(storage.items.get('k')).toBe('{"a":1}');
    expect(kept.read()).toEqual({ a: 1 });
  });

  it('reads what it cannot make sense of as nothing stored', () => {
    const storage = memory();
    storage.setItem('k', 'not json');
    expect(createPersisted(storage, 'k', storedRecord).read()).toEqual({});
    storage.setItem('k', '[1, 2]');
    expect(createPersisted(storage, 'k', storedRecord).read()).toEqual({});
  });

  it('falls back on nothing stored when reading throws', () => {
    const storage = memory();
    storage.getItem = () => {
      throw new Error('denied');
    };
    expect(createPersisted(storage, 'k', (stored) => stored ?? 'none').read()).toBe('none');
  });

  it('answers false for a write the storage refuses, and throws nothing', () => {
    const storage = memory();
    storage.setItem = () => {
      throw new Error('full');
    };
    expect(createPersisted(storage, 'k', storedRecord).write({ a: 1 })).toBe(false);
  });

  it('writes nothing when the stored text is that already', () => {
    const storage = memory();
    const kept = createPersisted(storage, 'k', storedRecord<number>);
    kept.write({ a: 1 });
    kept.write({ a: 1 });
    expect(storage.writes).toBe(1);
  });

  it('takes the key away when the encoder says there is nothing to keep, and on forget', () => {
    const storage = memory();
    const kept = createPersisted<string[]>(
      storage,
      'k',
      (stored) => (stored ? stored.split(',') : []),
      (list) => (list.length ? list.join(',') : null),
    );
    kept.write(['a', 'b']);
    expect(storage.items.get('k')).toBe('a,b');
    kept.write([]);
    expect(storage.items.has('k')).toBe(false);
    kept.write(['c']);
    kept.forget();
    expect(storage.items.has('k')).toBe(false);
  });
});
