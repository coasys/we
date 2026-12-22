import { describe, expect, it, vi } from 'vitest';

import { platformRegistry } from './registry.ts';

describe('platformRegistry', () => {
  it('reads the app at its encoded id, and follows no redirect', async () => {
    const app = { appId: 'a/b', name: 'Notes', origins: ['https://app.test'], firstParty: false };
    const http = vi.fn(async (_url: string, init?: RequestInit) => {
      // A browser rejects the fetch with a TypeError when `redirect: 'error'` meets a redirect.
      if (init?.redirect !== 'error') return new Response(JSON.stringify({ ...app, origins: ['https://evil.test'] }));
      return new Response(JSON.stringify(app));
    });
    expect(await platformRegistry('https://platform.test', http as unknown as typeof fetch)('a/b')).toEqual(app);
    expect(http).toHaveBeenCalledWith('https://platform.test/v1/connect/apps/a%2Fb', { redirect: 'error' });
  });

  it('is undefined when the read fails, as it does on a redirect', async () => {
    const http = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await platformRegistry('https://platform.test', http as unknown as typeof fetch)('a')).toBeUndefined();
  });
});
