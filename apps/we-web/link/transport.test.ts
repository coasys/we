import { describe, expect, it, vi } from 'vitest';

import type { LinkedDeviceKey } from '../src/platform/deviceKey';
import { browserTransport, DEFAULT_NAME } from './transport';

function fakeKey(over: Record<string, unknown> = {}) {
  return {
    status: vi.fn(async () => ({ keys: null, identity: null, pending: null, protection: 'software' })),
    create: vi.fn(async () => ({ protection: 'software' })),
    join: vi.fn(async () => ({ did: 'did:x', matchCode: '1234', progress: { state: 'waiting' } })),
    waitJoined: vi.fn(async () => ({ progress: { state: 'joined', did: 'did:x' } })),
    identityStatus: vi.fn(async () => ({ keyId: 'k9' })),
    cancelJoin: vi.fn(async () => ({})),
    ...over,
  };
}
const make = (key: ReturnType<typeof fakeKey>, extra = {}) => {
  const leave = vi.fn();
  return { leave, t: browserTransport({ key: key as unknown as LinkedDeviceKey, leave, ...extra }) };
};

describe('browserTransport', () => {
  it('is a browser, and offers the camera only when given one', () => {
    expect(make(fakeKey()).t.deviceNoun).toBe('browser');
    expect(make(fakeKey()).t.scan).toBeUndefined();
    expect(make(fakeKey(), { scan: async () => null }).t.scan).toBeTypeOf('function');
  });
  it('asks for the offer, then the name, then shows the code, waits and is joined', async () => {
    const key = fakeKey();
    const { t, leave } = make(key);
    expect((await t.start()).screen).toBe('enter-offer');
    expect(await t.step({ kind: 'offer', link: 'ad4m://offer' } as never)).toEqual({
      screen: 'name-device',
      name: DEFAULT_NAME,
    });
    expect(key.join).not.toHaveBeenCalled();
    const match = await t.step({ kind: 'name-device', name: ' Work laptop ' } as never);
    expect(key.join).toHaveBeenCalledWith({ link: 'ad4m://offer', hint: 'Work laptop' });
    expect(match).toMatchObject({ screen: 'device-match', code: '1234' });
    expect(await t.step({ kind: 'wait-join' } as never)).toMatchObject({ screen: 'joined', did: 'did:x', keyId: 'k9' });
    await t.finish(Promise.resolve());
    expect(leave).toHaveBeenCalledWith('done');
  });
  it('shows a refused offer again with the reason', async () => {
    const key = fakeKey({ join: vi.fn(async () => Promise.reject(new Error('That offer ended.'))) });
    const { t } = make(key);
    await t.start();
    await t.step({ kind: 'offer', link: 'bad' } as never);
    expect(await t.step({ kind: 'name-device', name: '' } as never)).toEqual({
      screen: 'enter-offer',
      error: 'That offer ended.',
      link: 'bad',
    });
  });
  it('refuses a step a browser does not have', async () => {
    const screen = await make(fakeKey()).t.step({ kind: 'create' } as never);
    expect(screen).toMatchObject({ screen: 'failed' });
  });
  it('drops the claim on cancel and leaves as cancelled', async () => {
    const key = fakeKey();
    const { t, leave } = make(key);
    await t.cancel(Promise.resolve());
    expect(key.cancelJoin).toHaveBeenCalled();
    expect(leave).toHaveBeenCalledWith('cancelled');
  });
  it('leaves as failed after a failed screen', async () => {
    const { t, leave } = make(
      fakeKey({ status: vi.fn(async () => ({ keys: {}, identity: {}, pending: null, protection: 'software' })) }),
    );
    expect((await t.start()).screen).toBe('failed');
    await t.finish(Promise.resolve());
    expect(leave).toHaveBeenCalledWith('failed');
  });
});
