import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  decodeLocalParam,
  localPersistKey,
  localPersistScope,
  localWriteMirror,
  resolveLocalInitial,
} from './localStateSync';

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

  it('keys a persisted value by the signed-in agent, so two accounts on one device keep their own', () => {
    const field = { type: 'array', persist: 'coasys.tree.open' } as const;
    expect(localPersistKey(field, 'did:key:alice')).toBe('we-local:did:key:alice:coasys.tree.open');
    expect(localPersistKey(field)).toBe('we-local:coasys.tree.open');
    expect(localWriteMirror(field, ['a'], [], 'did:key:alice').store?.key).toBe(
      'we-local:did:key:alice:coasys.tree.open',
    );
    const stored: Record<string, string> = {
      'we-local:did:key:alice:coasys.tree.open': '["a"]',
      'we-local:did:key:bob:coasys.tree.open': '["b"]',
      'we-local:coasys.tree.open': '["device"]',
    };
    const storage = { getItem: (key: string) => stored[key] ?? null };
    expect(resolveLocalInitial(field, [], { storage, scope: 'did:key:alice' })).toEqual(['a']);
    expect(resolveLocalInitial(field, [], { storage, scope: 'did:key:bob' })).toEqual(['b']);
    expect(resolveLocalInitial(field, [], { storage, scope: 'did:key:carol' })).toEqual([]);
  });
});

describe('localPersistScope', () => {
  it('reads the DID of $me, as a value or an accessor, and is undefined before sign-in', () => {
    expect(localPersistScope({ $me: { did: 'did:key:alice' } })).toBe('did:key:alice');
    expect(localPersistScope({ $me: () => ({ did: 'did:key:bob' }) })).toBe('did:key:bob');
    expect(localPersistScope({ $me: () => undefined })).toBeUndefined();
    expect(localPersistScope({ $me: { did: '' } })).toBeUndefined();
    expect(localPersistScope({})).toBeUndefined();
    expect(localPersistScope(undefined)).toBeUndefined();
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
