import { describe, expect, it, vi } from 'vitest';

import { browserIdentitySource, MAKE_ON_THE_APP } from './browserBaseHost';
import type { LinkedDeviceKey } from './deviceKey';

const nav = () => ({ here: () => '/space', assign: vi.fn() });
const key = {
  identityStatus: async () => Promise.reject({ code: 'NoIdentity', message: '' }),
  devices: async () => ({ devices: [] }),
} as unknown as LinkedDeviceKey;

describe('browserIdentitySource', () => {
  it('closes make and the recovery phrase with where to do it', () => {
    const { doors } = browserIdentitySource(key, { nav: nav(), problem: null });
    expect(doors.make).toEqual({ step: null, note: MAKE_ON_THE_APP });
    expect(doors.words).toEqual({ step: null, note: MAKE_ON_THE_APP });
    expect(MAKE_ON_THE_APP).toMatch(/phone or computer/);
  });
  it('opens the link door for a browser that can keep a key', () => {
    expect(browserIdentitySource(key, { nav: nav(), problem: null }).doors.link).toEqual({ step: { kind: 'join' } });
  });
  it('closes the link door with the reason when it cannot', () => {
    expect(browserIdentitySource(key, { nav: nav(), problem: 'Open over https.' }).doors.link).toEqual({
      step: null,
      note: 'Open over https.',
    });
    expect(browserIdentitySource(null, { nav: nav(), problem: null }).doors.link).toMatchObject({ step: null });
  });
  it('goes to the link page for the join, and refuses every other step', async () => {
    const n = nav();
    const source = browserIdentitySource(key, { nav: n, problem: null });
    void source.open({ kind: 'join' });
    expect(n.assign).toHaveBeenCalledOnce();
    expect(String(n.assign.mock.calls[0][0])).toMatch(/^\/link\/\?join=&back=%2Fspace$/);
    await expect(source.open({ kind: 'create' } as never)).rejects.toThrow(MAKE_ON_THE_APP);
  });
  it('reads no identity for a browser with no key', async () => {
    const state = await browserIdentitySource(null, { nav: nav(), problem: null }).state();
    expect(state.did ?? null).toBeNull();
  });
  it('skips as the link page says', () => {
    expect(browserIdentitySource(key, { nav: nav(), problem: null, joinDeclined: () => true }).skipped?.()).toBe(true);
  });
});
