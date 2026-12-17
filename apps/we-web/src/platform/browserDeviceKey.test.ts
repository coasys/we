import { describe, expect, it, vi } from 'vitest';

import { browserKeyProblem, createLinkedDeviceKey, isPhonePlugin } from './browserDeviceKey';
import type { DeviceKeyPlugin, LinkedDeviceKey } from './deviceKey';

const store = { url: 'https://store.example', keys: ['z6MkKey'] };
const secure = { isSecureContext: true, indexedDB: {}, crypto: { subtle: {} }, WebAssembly: {} };
const fake = { signSession: vi.fn() } as unknown as LinkedDeviceKey;

describe('browserKeyProblem', () => {
  it('has none where the page can keep a key', () => {
    expect(browserKeyProblem(store, secure)).toBeNull();
  });
  it('says a build without store keys cannot link', () => {
    expect(browserKeyProblem(null, secure)).toMatch(/can’t link a browser yet/);
  });
  it.each([
    ['insecure', { ...secure, isSecureContext: false }],
    ['no IndexedDB', { ...secure, indexedDB: undefined }],
    ['no WebCrypto', { ...secure, crypto: {} }],
    ['no WebAssembly', { ...secure, WebAssembly: undefined }],
  ])('says a page that is %s cannot keep a key', (_, env) => {
    expect(browserKeyProblem(store, env)).toMatch(/can’t keep a device key/);
  });
});

describe('createLinkedDeviceKey', () => {
  it('answers with the native plugin and never loads the package', async () => {
    const load = vi.fn();
    const native = { takeMaster: () => {} } as unknown as DeviceKeyPlugin;
    expect(await createLinkedDeviceKey({ native: () => native, store, env: secure, load })).toBe(native);
    expect(load).not.toHaveBeenCalled();
  });
  it('loads nothing without a store or a secure page', async () => {
    const load = vi.fn();
    expect(await createLinkedDeviceKey({ native: () => null, store: null, env: secure, load })).toBeNull();
    expect(await createLinkedDeviceKey({ native: () => null, store, env: {}, load })).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });
  it('opens the package with the build’s store', async () => {
    const openDeviceKey = vi.fn(async () => fake);
    const key = await createLinkedDeviceKey({
      native: () => null,
      store,
      env: secure,
      load: async () => ({ openDeviceKey }) as never,
    });
    expect(key).toBe(fake);
    expect(openDeviceKey).toHaveBeenCalledWith({ storeUrl: store.url, storeKeys: store.keys });
  });
  it('answers null when the key file cannot be opened', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const key = await createLinkedDeviceKey({
      native: () => null,
      store,
      env: secure,
      load: async () => ({ openDeviceKey: async () => Promise.reject(new Error('blocked')) }) as never,
    });
    expect(key).toBeNull();
  });
});

describe('isPhonePlugin', () => {
  it('tells the phone by its master-key calls', () => {
    expect(isPhonePlugin({ takeMaster: () => {} } as unknown as LinkedDeviceKey)).toBe(true);
    expect(isPhonePlugin(fake)).toBe(false);
  });
});
