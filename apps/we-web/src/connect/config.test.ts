import { describe, expect, it } from 'vitest';

import { connectConfig } from './config';

describe('connectConfig', () => {
  it('offers no Connect when the build sets neither value', () => {
    expect(connectConfig({})).toBeNull();
  });

  it('reads the store and its key, without a trailing slash', () => {
    expect(
      connectConfig({ VITE_COASYS_STORE: 'https://store.example/', VITE_COASYS_STORE_KEY: 'did:key:z6Mk' }),
    ).toEqual({
      store: 'https://store.example',
      storeKey: 'did:key:z6Mk',
    });
  });

  it('refuses one value without the other, and a key that is not a did:key', () => {
    expect(() => connectConfig({ VITE_COASYS_STORE: 'https://store.example' })).toThrow('both');
    expect(() => connectConfig({ VITE_COASYS_STORE_KEY: 'did:key:z6Mk' })).toThrow('both');
    expect(() => connectConfig({ VITE_COASYS_STORE: 'https://s', VITE_COASYS_STORE_KEY: 'nope' })).toThrow('did:key');
  });
});
