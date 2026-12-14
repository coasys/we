import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { decodeLocalParam, localWriteMirror } from './localStateSync';

describe('localWriteMirror', () => {
  const g = globalThis as { localStorage?: unknown };
  let had: boolean;
  beforeEach(() => {
    had = 'localStorage' in g;
    if (!had) g.localStorage = {};
  });
  afterEach(() => {
    if (!had) delete g.localStorage;
  });

  it('skips the persist mirror for a value JSON cannot encode, and does not throw', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const mirror = localWriteMirror({ type: 'object', persist: 'filters' }, cyclic, {});
    expect(mirror.store).toBeUndefined();
  });

  it('persists an encodable value', () => {
    const mirror = localWriteMirror({ type: 'object', persist: 'filters' }, { a: 1 }, {});
    expect(mirror.store).toEqual({ key: 'we-local:filters', json: '{"a":1}' });
  });
});

describe('decodeLocalParam', () => {
  it('reads a list param written as JSON or comma-joined, the form a navigate query writes', () => {
    expect(decodeLocalParam('array', '["calm","quiet"]')).toEqual(['calm', 'quiet']);
    expect(decodeLocalParam('array', 'calm,quiet')).toEqual(['calm', 'quiet']);
    expect(decodeLocalParam('array', 'calm')).toEqual(['calm']);
    expect(decodeLocalParam('array', '')).toEqual([]);
  });

  it('keeps the raw text for a string field and when JSON does not parse', () => {
    expect(decodeLocalParam('string', '42')).toBe('42');
    expect(decodeLocalParam('number', '42')).toBe(42);
    expect(decodeLocalParam('object', 'not json')).toBe('not json');
  });
});
