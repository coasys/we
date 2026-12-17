import { describe, expect, it } from 'vitest';

import { browserCustodyHost, CHANGE_ON_THE_APP, linkPageUrl } from './browserCustody';
import type { LinkedDeviceKey } from './deviceKey';

const status = { did: 'did:scid:coasys:1:Q', keyId: 'k1', revoked: null };
const key = (over: Record<string, unknown>) =>
  ({ devices: async () => ({ devices: [] }), ...over }) as unknown as LinkedDeviceKey;

describe('linkPageUrl', () => {
  it('opens the join and says where to come back to', () => {
    const url = new URL(linkPageUrl('/space?a=1'), 'https://we.example');
    expect(url.pathname).toBe('/link/');
    expect(url.searchParams.has('join')).toBe(true);
    expect(url.searchParams.get('back')).toBe('/space?a=1');
  });
});

describe('browserCustodyHost', () => {
  it('takes no words and changes nothing', async () => {
    const host = browserCustodyHost(key({}));
    expect(host.takesWords).toBe(false);
    await expect(host.open({ kind: 'join' } as never)).rejects.toThrow(CHANGE_ON_THE_APP);
  });
  it('reads a browser with no identity as the first run, not a fault', async () => {
    const host = browserCustodyHost(
      key({ identityStatus: async () => Promise.reject({ code: 'NoIdentity', message: 'x' }) }),
    );
    const state = await host.publicState();
    expect(state.did).toBeNull();
    expect(state.blocked).toBeUndefined();
  });
  it('blocks, with the reason, when the key cannot be read', async () => {
    const host = browserCustodyHost(key({ identityStatus: async () => Promise.reject(new Error('disk')) }));
    expect((await host.publicState()).blocked).toMatch(/Can’t load your devices.*disk/);
  });
  it('says a removed browser was removed', async () => {
    const host = browserCustodyHost(key({ identityStatus: async () => ({ ...status, revoked: 4 }) }));
    const state = await host.publicState();
    expect(state.blocked).toMatch(/removed from your identity/);
    expect(state.thisDevice).toEqual({ keyId: 'k1', kind: 'browser' });
  });
  it('lists the identity’s devices for a linked browser', async () => {
    const host = browserCustodyHost(key({ identityStatus: async () => status }));
    const state = await host.publicState();
    expect(state).toMatchObject({ did: status.did, holdsMaster: null, devices: [], thisDevice: { kind: 'browser' } });
  });
});
