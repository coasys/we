import { describe, expect, it, vi } from 'vitest';

import type { BrowserKey, KeyVault } from './browserKey';
import { FakeExecutor, fixtureKey, world } from './fakes.testing';
import type { PickerDevice } from './record';
import { createBrowserSigner } from './signer';

const ORIGIN = 'https://dev.coasys.app';
const EXEC_ORIGIN = 'http://127.0.0.1:4403';
const NOW = world.now * 1000;
const CAPS = [{ with: { domain: '*', pointers: ['*'] }, can: ['*'] }];
const APP = { appId: 'coasys-app', name: 'WE', description: 'WE' };
const DEVICE: PickerDevice = { keyId: 'd1', name: 'Laptop', kind: 'desktop-app', address: world.executorAddress };

const vaultOf = (key: BrowserKey | undefined): KeyVault => {
  let kept = key;
  return {
    load: async () => kept,
    save: async (next) => {
      kept = next;
    },
    clear: async () => {
      kept = undefined;
    },
  };
};

const linkedKey = async (): Promise<BrowserKey> => ({
  ...(await fixtureKey(NOW)),
  scid: world.scid,
  keyId: world.browser.keyId,
});

async function setup(options: { key?: BrowserKey | null; devices?: PickerDevice[] } = {}) {
  const key = options.key === null ? undefined : (options.key ?? (await linkedKey()));
  const executor = new FakeExecutor(EXEC_ORIGIN);
  const pick = vi.fn(async (devices: PickerDevice[]) => devices[0]);
  const reached: string[] = [];
  const vault = vaultOf(key);
  const listed = { devices: options.devices ?? [DEVICE] };
  const signer = createBrowserSigner({
    vault,
    devices: async () => listed.devices,
    pick,
    origin: ORIGIN,
    now: () => NOW,
    executor: (address) => {
      reached.push(address);
      return {
        sessionChallenge: async () => executor.sessionChallenge(),
        loginWithKeyForWeb: async (proof) => {
          const answer = executor.login(proof as never);
          if (typeof answer === 'string') throw new Error(answer);
          return answer;
        },
        close() {},
      };
    },
  });
  const request = (signal = new AbortController().signal) => ({
    app: APP,
    origin: ORIGIN,
    capabilities: CAPS,
    codeChallenge: 'pkce-challenge',
    signal,
  });
  return { signer, executor, pick, reached, request, vault, listed };
}

describe('the browser signer: connect', () => {
  it('signs the login and answers the executor, its one-time code and the person’s DID', async () => {
    const { signer, executor, pick, reached, request } = await setup();
    const grant = await signer.connect(request());
    expect(grant).toEqual({
      executor: world.executorAddress,
      code: 'code-1',
      did: `did:scid:coasys:1:${world.scid}`,
    });
    expect(pick).toHaveBeenCalledWith([DEVICE], expect.any(AbortSignal));
    expect(reached).toEqual([world.executorAddress]);
    // The executor checked the key, the signature, the challenge, the audience and the web client.
    expect(executor.logins).toHaveLength(1);
    const { statement } = executor.logins[0].proof;
    expect(statement).toMatchObject({
      purpose: 'login',
      client: { kind: 'web', origin: ORIGIN },
      codeChallenge: 'pkce-challenge',
      app: { appId: 'coasys-app', capabilities: CAPS },
    });
  });

  it('asks the person to choose among their devices, and signs for the one they chose', async () => {
    const other: PickerDevice = { ...DEVICE, keyId: 'd2', name: 'Server', address: 'ws://127.0.0.1:4404' };
    const { signer, reached, pick, request } = await setup({ devices: [DEVICE, other] });
    pick.mockImplementation(async (devices) => devices[1]);
    // The fake executor serves the first device's audience only, so it refuses a login signed for
    // the other: the statement is signed for the device that was chosen.
    await expect(signer.connect(request())).rejects.toThrow('audience');
    expect(reached).toEqual(['ws://127.0.0.1:4404']);
  });

  it('signs in again to the device it last signed in to, without asking the person', async () => {
    const { signer, executor, pick, reached, request } = await setup();
    await signer.connect(request());
    // A page load: the token is gone, the key and its remembered device are not.
    await signer.connect(request());
    expect(pick).toHaveBeenCalledTimes(1);
    expect(reached).toEqual([world.executorAddress, world.executorAddress]);
    expect(executor.logins).toHaveLength(2);
  });

  it('asks again when the remembered device is no longer among the person’s devices', async () => {
    const { signer, pick, request, listed } = await setup();
    await signer.connect(request());
    const other: PickerDevice = { ...DEVICE, keyId: 'd2', name: 'Phone' };
    listed.devices = [other];
    await signer.connect(request());
    expect(pick).toHaveBeenCalledTimes(2);
    expect(pick).toHaveBeenLastCalledWith([other], expect.any(AbortSignal));
  });

  it('forgets the remembered device when signing in to it fails, so the next sign-in asks', async () => {
    const { signer, executor, pick, request } = await setup();
    await signer.connect(request());
    const challenge = executor.sessionChallenge.bind(executor);
    executor.sessionChallenge = () => {
      throw new Error('unreachable');
    };
    await expect(signer.connect(request())).rejects.toThrow('unreachable');
    executor.sessionChallenge = challenge;
    await signer.connect(request());
    expect(pick).toHaveBeenCalledTimes(2);
  });

  it('does not remember a device from a sign-in that was cancelled while the executor answered', async () => {
    const { signer, executor, vault, request } = await setup();
    const abort = new AbortController();
    const login = executor.login.bind(executor);
    // The person cancels while the executor is still answering the login.
    executor.login = (proof) => {
      abort.abort();
      return login(proof);
    };
    await expect(signer.connect(request(abort.signal))).rejects.toThrow('cancelled');
    expect((await vault.load())?.device).toBeUndefined();
  });

  it('refuses when no device runs an executor, and signs nothing', async () => {
    const { signer, executor, pick, request } = await setup({ devices: [] });
    await expect(signer.connect(request())).rejects.toThrow('None of your devices can sign you in');
    expect(pick).not.toHaveBeenCalled();
    expect(executor.logins).toEqual([]);
  });

  it('stops when the signal aborts while the person is choosing, and signs nothing', async () => {
    const { signer, executor, reached, pick, request } = await setup();
    pick.mockImplementation(() => new Promise<PickerDevice>(() => {}));
    const abort = new AbortController();
    const pending = signer.connect(request(abort.signal));
    await vi.waitFor(() => expect(pick).toHaveBeenCalled());
    abort.abort();
    await expect(pending).rejects.toThrow('cancelled');
    expect(reached).toEqual([]);
    expect(executor.logins).toEqual([]);
  });

  it('stops when the signal was aborted before it began', async () => {
    const { signer, executor, pick, request } = await setup();
    const abort = new AbortController();
    abort.abort();
    await expect(signer.connect(request(abort.signal))).rejects.toThrow('cancelled');
    expect(pick).not.toHaveBeenCalled();
    expect(executor.logins).toEqual([]);
  });

  it('stops when the signal aborts after the choice, before the executor is asked', async () => {
    const { signer, executor, pick, request } = await setup();
    const abort = new AbortController();
    pick.mockImplementation(async (devices) => {
      abort.abort();
      return devices[0];
    });
    await expect(signer.connect(request(abort.signal))).rejects.toThrow('cancelled');
    expect(executor.logins).toEqual([]);
  });

  it('rejects when this browser holds no key', async () => {
    const { signer, pick, request } = await setup({ key: null });
    await expect(signer.connect(request())).rejects.toThrow('not linked');
    expect(pick).not.toHaveBeenCalled();
  });

  it('rejects when the key is not linked to an identity yet', async () => {
    const { signer, request } = await setup({ key: await fixtureKey(NOW) });
    await expect(signer.connect(request())).rejects.toThrow('not linked');
  });

  it('refuses a request for another origin than this page', async () => {
    const { signer, executor, request } = await setup();
    await expect(signer.connect({ ...request(), origin: 'https://evil.test' })).rejects.toThrow('this page');
    expect(executor.logins).toEqual([]);
  });
});

describe('the browser signer: renew', () => {
  const challenge = { challenge: 'c1', executor: 'did:key:z6MkFakeExecutorSigningKey', expiresAt: world.now + 60 };

  it('signs the renewal for the grant and this page, without asking the person', async () => {
    const { signer, pick } = await setup();
    const { proof } = await signer.renew({
      executor: world.executorAddress,
      challenge: challenge as never,
      grantId: 'g1',
    });
    expect(proof.statement).toMatchObject({
      purpose: 'renew',
      grant: 'g1',
      client: { kind: 'web', origin: ORIGIN },
      key: world.browser.signMultikey,
    });
    expect(proof.statement).not.toHaveProperty('app');
    expect(pick).not.toHaveBeenCalled();
  });

  it('rejects when this browser holds no key', async () => {
    const { signer } = await setup({ key: null });
    await expect(
      signer.renew({ executor: world.executorAddress, challenge: challenge as never, grantId: 'g1' }),
    ).rejects.toThrow('not linked');
  });
});
