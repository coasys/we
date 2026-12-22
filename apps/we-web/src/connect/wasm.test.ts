import { beforeEach, describe, expect, it, vi } from 'vitest';

const init = vi.hoisted(() => vi.fn());
vi.mock('@coasys/identity-wasm', () => ({ default: init }));

beforeEach(() => {
  vi.resetModules();
  init.mockReset();
});

describe('loading the identity WASM', () => {
  it('loads once and shares the promise', async () => {
    init.mockResolvedValue(undefined);
    const { ready } = await import('./wasm');
    await Promise.all([ready(), ready()]);
    await ready();
    expect(init).toHaveBeenCalledTimes(1);
  });

  it('tries again after a failed load, without a reload of the page', async () => {
    init.mockRejectedValueOnce(new Error('network down')).mockResolvedValue(undefined);
    const { ready } = await import('./wasm');
    await expect(ready()).rejects.toThrow('network down');
    await expect(ready()).resolves.toBeUndefined();
    expect(init).toHaveBeenCalledTimes(2);
  });
});
