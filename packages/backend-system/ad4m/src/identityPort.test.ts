/**
 * The identity port reads what the executor's `identity.*` calls answer, and
 * degrades on an executor that predates them.
 */
import type { DeviceView, IdentityLog, IdentityStatus, SignedHead } from '@coasys/ad4m';
import { isNewerFormatError, MasterKeptError, UnlinkUncertainError } from '@we/backend-shared';
import { describe, expect, it, vi } from 'vitest';

import { type Ad4mCustodyState, createAd4mIdentityPort, readKeyLog } from './identityPort';
import { missingExecutorMethods, resetMissingExecutorMethods } from './missingMethods';

const DID = 'did:scid:coasys:1:QmScid';

const incept = {
  format: 'coasys-kel/1',
  scid: 'QmScid',
  seq: 0,
  prev: null,
  op: 'incept',
  kind: 'human',
  master: 'z6MkMaster',
  next: 'QmNext',
  add: [{ id: 'd1', sign: 'z6MkOne', enc: 'z6LSOne', life: 'standing' }],
  proof: [],
};
const add = {
  format: 'coasys-kel/1',
  scid: 'QmScid',
  seq: 1,
  prev: 'QmHash0',
  op: 'add',
  add: [{ id: 'd2', sign: 'z6MkTwo' }],
  offer: 'o',
  coSig: 's',
};
const revoke = { format: 'coasys-kel/1', scid: 'QmScid', seq: 2, prev: 'QmHash1', op: 'revoke', revoke: ['d2'] };
const unlink = { format: 'coasys-kel/1', scid: 'QmScid', seq: 3, prev: 'QmHash2', op: 'unlink', unlink: 'd3' };
const head: SignedHead = {
  scid: 'QmScid',
  seq: 2,
  hash: 'QmHash2',
  time: 1_760_000_000,
  store: 'did:key:z6MkStore',
  sig: 'x',
};

function client(answers: Partial<Record<'status' | 'log' | 'devices', unknown>>, fail?: Error) {
  const call = (name: 'status' | 'log' | 'devices') =>
    vi.fn(async () => {
      if (fail) throw fail;
      return answers[name];
    });
  return { identity: { status: call('status'), log: call('log'), devices: call('devices') } };
}

describe('the AD4M identity port', () => {
  it('reads a log, each event with its own hash from the next event and the head', async () => {
    const port = createAd4mIdentityPort(
      client({ log: { did: DID, events: [incept, add, revoke], head, fork: null } satisfies IdentityLog }),
    );
    const log = await port.log!(DID);
    expect(log.events.map((e) => [e.seq, e.op, e.hash])).toEqual([
      [0, 'incept', 'QmHash0'],
      [1, 'add', 'QmHash1'],
      [2, 'revoke', 'QmHash2'],
    ]);
    expect(log.events[0].added).toEqual([{ id: 'd1', sign: 'z6MkOne' }]);
    expect(log.events[2].revoked).toEqual(['d2']);
    expect(log.head).toMatchObject({ seq: 2, store: 'did:key:z6MkStore' });
  });

  it('reads an unlink as the key it retires', async () => {
    const port = createAd4mIdentityPort(
      client({ log: { did: DID, events: [incept, unlink], head, fork: null } satisfies IdentityLog }),
    );
    const log = await port.log!(DID);
    expect(log.events[1]).toMatchObject({ op: 'unlink', unlinked: ['d3'], revoked: [] });
  });

  it('asks the executor to refresh the log from the store', async () => {
    const c = client({ log: { did: DID, events: [], head: null } });
    await createAd4mIdentityPort(c).log!(DID);
    expect(c.identity.log).toHaveBeenCalledWith(DID, 0, true);
  });

  it('reads the status and the devices', async () => {
    const port = createAd4mIdentityPort(
      client({
        // Typed against the SDK, so a field the executor stops sending fails here first.
        status: {
          did: DID,
          deviceKey: 'z6MkOne',
          deviceEnc: 'z6LS',
          keyId: 'd1',
          revoked: null,
          unlinked: null,
          head,
          fork: null,
          storeBehind: { since: 1_700_000_000, seq: 0 },
          store: { url: 'https://store.example', trusted: true, protocol: 1, outdated: false },
          newerFormat: null,
          // `vouched` is the executor's: the pinned SDK type may not list it.
          vouched: true,
        } satisfies IdentityStatus & { vouched: boolean },
        devices: [
          {
            keyId: 'd1',
            sign: 'z6MkOne',
            bot: false,
            addedSeq: 0,
            unlinkedSeq: null,
            revokedSeq: null,
            thisDevice: true,
          },
          {
            keyId: 'd2',
            sign: 'z6MkTwo',
            bot: false,
            addedSeq: 1,
            unlinkedSeq: 2,
            revokedSeq: 3,
            thisDevice: false,
          },
        ] satisfies DeviceView[],
      }),
    );
    expect(await port.status!()).toMatchObject({
      did: DID,
      keyId: 'd1',
      revoked: null,
      storeBehind: { since: 1_700_000_000, seq: 0 },
      vouched: true,
    });
    // An identity the store keeps no vouch note for reads as not vouched.
    expect((await createAd4mIdentityPort(client({ status: { did: DID, vouched: false } })).status!()).vouched).toBe(
      false,
    );
    const devices = await port.devices!();
    expect(devices.map((d) => [d.keyId, d.thisDevice, d.unlinkedSeq, d.revokedSeq])).toEqual([
      ['d1', true, null, null],
      ['d2', false, 2, 3],
    ]);
    // Each device carries the DID its links are authored under, so the shell never builds one.
    expect(devices.map((d) => d.author)).toEqual(['did:key:z6MkOne', 'did:key:z6MkTwo']);
  });

  it('reads the newer format the status names, and null when it names none or is silent', async () => {
    const base = { did: DID, deviceKey: 'z6MkOne', keyId: 'd1', revoked: null, unlinked: null, head, fork: null };
    const newer = createAd4mIdentityPort(client({ status: { ...base, newerFormat: { seq: 3, format: 'v2' } } }));
    expect((await newer.status!()).newerFormat).toEqual({ seq: 3, format: 'v2' });
    const explicit = createAd4mIdentityPort(client({ status: { ...base, newerFormat: null } }));
    expect((await explicit.status!()).newerFormat).toBeNull();
    // An executor that does not know the field says nothing of it.
    const silent = createAd4mIdentityPort(client({ status: base }));
    expect((await silent.status!()).newerFormat).toBeNull();
  });

  it('keeps the bot mark the key log gives a key', async () => {
    const key = { addedSeq: 0, unlinkedSeq: null, revokedSeq: null, thisDevice: false };
    const port = createAd4mIdentityPort(
      client({
        devices: [
          { ...key, keyId: 'd1', sign: 'z6MkOne', bot: false },
          { ...key, keyId: 'd2', sign: 'z6MkBot', bot: true },
        ] satisfies DeviceView[],
      }),
    );
    expect((await port.devices!()).map((d) => [d.keyId, d.bot])).toEqual([
      ['d1', false],
      ['d2', true],
    ]);
  });

  it('turns the key log and devices on against an executor that answers', async () => {
    const port = createAd4mIdentityPort(client({ status: { did: null, deviceKey: 'z6Mk' } }));
    const caps = await port.capabilities();
    expect(caps.keyLog).toBe(true);
    expect(caps.devices).toBe(true);
    // Changing the identity is the custody service's, never the backend's.
    expect(caps.linkDevice).toBe(false);
  });

  it('leaves every capability off on an executor that predates the identity calls, and records why', async () => {
    resetMissingExecutorMethods();
    const port = createAd4mIdentityPort(client({}, new Error('Unknown type: identity.status')));
    const caps = await port.capabilities();
    expect(Object.values(caps).every((on) => on === false)).toBe(true);
    expect(missingExecutorMethods().map((m) => m.method)).toContain('identity.status');
  });

  it('keeps a malformed event as an unknown one rather than failing the log', () => {
    const log = readKeyLog({ did: DID, events: [incept, 'nonsense'], head: null });
    expect(log.events.map((e) => e.op)).toEqual(['incept', 'unknown']);
  });

  it('unlinks this computer through the executor, with no custody service', async () => {
    const c = client({});
    const unlinkSelf = vi.fn(async () => head);
    const port = createAd4mIdentityPort({ identity: { ...c.identity, unlinkSelf } });
    await expect(port.unlinkSelf()).resolves.toBeUndefined();
    expect(unlinkSelf).toHaveBeenCalledTimes(1);
  });

  it.each([
    [Object.assign(new Error('no-identity: this agent has none'), { status: 409 }), /not linked to an identity/],
    [Object.assign(new Error('not-listed: d9'), { status: 409 }), /doesn't list this computer/],
    [Object.assign(new Error('key-dead: d1'), { status: 409 }), /already unlinked/],
    [
      Object.assign(new Error('cannot-retire-key: the wallet said no'), { status: 409 }),
      /could not be taken out of use/,
    ],
    [Object.assign(new Error('forbidden'), { status: 403 }), /not allowed/],
  ])('says why the executor refused to unlink this computer (%#)', async (refusal, words) => {
    const c = client({});
    const port = createAd4mIdentityPort({
      identity: {
        ...c.identity,
        unlinkSelf: async () => {
          throw refusal;
        },
      },
    });
    await expect(port.unlinkSelf()).rejects.toThrow(words);
  });

  it.each([
    [new Error('socket closed')],
    [Object.assign(new Error('the key is unlinked but still in the wallet'), { status: 500 })],
  ])('says an unlink with no definite answer may have happened (%#)', async (failure) => {
    const c = client({});
    const port = createAd4mIdentityPort({
      identity: {
        ...c.identity,
        unlinkSelf: async () => {
          throw failure;
        },
      },
    });
    const error = await port.unlinkSelf().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnlinkUncertainError);
    expect((error as Error).message).toBe('This computer may already be unlinked. Check again, or try again.');
  });

  it('says a newer-format refusal as it is, never as an unlink that may have happened', async () => {
    const forgetUnlinked = vi.fn(async () => {});
    const c = client({});
    const port = createAd4mIdentityPort(
      {
        identity: {
          ...c.identity,
          unlinkSelf: async () => {
            // As the SDK's `RpcError` words it: its status before the executor's text.
            throw Object.assign(new Error('RPC error 409: newer-format: event 3 of this identity uses coasys/2'), {
              status: 409,
            });
          },
        },
      },
      { forgetUnlinked } as never,
    );
    const error = await port.unlinkSelf().catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(UnlinkUncertainError);
    expect((error as Error).message).toBe('newer-format: event 3 of this identity uses coasys/2');
    expect(isNewerFormatError((error as Error).message)).toBe(true);
    // Asked once before the call, not again after it: nothing was unlinked.
    expect(forgetUnlinked).toHaveBeenCalledTimes(1);
  });

  it('says a newer-format refusal whose message carries 403 as newer-format, not as an app refusal', async () => {
    const c = client({});
    const port = createAd4mIdentityPort({
      identity: {
        ...c.identity,
        unlinkSelf: async () => {
          throw new Error('RPC error 409: newer-format: event 403 of this identity uses coasys/2');
        },
      },
    });
    const error = await port.unlinkSelf().catch((e: unknown) => e);
    expect((error as Error).message).toBe('newer-format: event 403 of this identity uses coasys/2');
    expect((error as Error).message).not.toMatch(/not allowed/);
  });

  it('reads a newer-format reason with or without the SDK status prefix', () => {
    expect(isNewerFormatError('newer-format: event 3')).toBe(true);
    expect(isNewerFormatError('RPC error 409: newer-format: event 3')).toBe(true);
    expect(isNewerFormatError('RPC error 409: conflict: head moved')).toBe(false);
  });

  it('passes forks on', () => {
    let handler: ((event: unknown) => void) | undefined;
    const c = { ...client({}), on: (_type: 'identity-fork', h: (event: unknown) => void) => ((handler = h), () => {}) };
    const seen: unknown[] = [];
    createAd4mIdentityPort(c).onFork!((fork) => seen.push(fork));
    handler!({ did: DID, seq: 3, ours: 'QmA', theirs: 'QmB' });
    expect(seen).toEqual([{ seq: 3, ours: 'QmA', theirs: 'QmB' }]);
  });
});

describe('the AD4M identity port with a custody service', () => {
  const custody = (state: Partial<Ad4mCustodyState> = {}) => ({
    open: vi.fn(async () => 'done' as const),
    forgetUnlinked: vi.fn(async () => {}),
    publicState: vi.fn(
      async () =>
        ({ did: DID, holdsMaster: { index: 0 }, unlock: 'os', encMismatch: false, ...state }) as Ad4mCustodyState,
    ),
  });

  it('offers no change without one', async () => {
    const port = createAd4mIdentityPort(client({ status: {} }));
    expect(port.change).toBeUndefined();
    expect(port.custody).toBeUndefined();
    expect(await port.capabilities()).toMatchObject({
      keyLog: true,
      masterKey: false,
      recoveryWords: false,
      emailCheck: false,
      linkDevice: false,
    });
  });

  it('keeps the capabilities on when the status read fails for another reason, so the first run still asks', async () => {
    const port = createAd4mIdentityPort(client({}, new Error('the key log is unreadable')), custody());
    const caps = await port.capabilities();
    expect(caps.keyLog).toBe(true);
    expect(caps.masterKey).toBe(true);
    expect(caps.linkDevice).toBe(true);
  });

  it('runs a change through it, and reads its state in neutral terms', async () => {
    const host = custody({ blocked: '' });
    const port = createAd4mIdentityPort(client({ status: {} }), host);
    // The custody service takes the 12 words back too: rotating the master key, restoring.
    expect(await port.capabilities()).toMatchObject({
      masterKey: true,
      recoveryWords: true,
      emailCheck: true,
      linkDevice: true,
    });
    // A host that takes no words and runs no email check keeps the master key and links devices, and
    // offers neither rotating the master key, restoring nor the email check.
    const noEmail = createAd4mIdentityPort(client({ status: {} }), {
      ...custody({}),
      takesWords: false,
      checksEmail: false,
    });
    expect(await noEmail.capabilities()).toMatchObject({
      masterKey: true,
      recoveryWords: false,
      emailCheck: false,
      linkDevice: true,
    });
    expect(await port.change!({ kind: 'check-email' })).toBe('done');
    expect(host.open).toHaveBeenCalledWith({ kind: 'check-email' });
    expect(await port.change!({ kind: 'rotate-master' })).toBe('done');
    expect(host.open).toHaveBeenCalledWith({ kind: 'rotate-master' });
    expect(await port.change!({ kind: 'revoke', keyId: 'd2' })).toBe('done');
    expect(host.open).toHaveBeenCalledWith({ kind: 'revoke', keyId: 'd2' });
    // An empty reason is no reason: nothing blocks the change.
    expect(await port.custody!()).toEqual({
      did: DID,
      holdsMaster: true,
      unlock: 'os',
      blocked: null,
      devices: [],
      endedHolders: [],
      requests: [],
      masterWaiting: false,
      recordOwed: false,
      // The desktop's custody service runs beside the executor, so it names no device of its own.
      thisDevice: null,
      anotherCopy: false,
      encMismatch: false,
      pending: null,
      unsent: false,
      masterLeft: false,
      cloudUrl: null,
    });
  });

  it('turns adding a cloud device on for a custody service that adds hosts, off for a phone', async () => {
    expect((await createAd4mIdentityPort(client({ status: {} }), custody()).capabilities()).cloudDevice).toBe(true);
    const phone = createAd4mIdentityPort(client({ status: {} }), { ...custody(), addsHost: false });
    expect((await phone.capabilities()).cloudDevice).toBe(false);
    // With no custody service there is nothing to add it through.
    expect((await createAd4mIdentityPort(client({ status: {} })).capabilities()).cloudDevice).toBe(false);
  });
  it('carries Coasys cloud’s address from the custody service, and none when it names none', async () => {
    const named = createAd4mIdentityPort(client({ status: {} }), custody({ cloudUrl: 'https://cloud.example.org' }));
    expect((await named.custody!()).cloudUrl).toBe('https://cloud.example.org');
    // An empty address (a setting that is not one) is no address.
    const empty = createAd4mIdentityPort(client({ status: {} }), custody({ cloudUrl: '' }));
    expect((await empty.custody!()).cloudUrl).toBeNull();
  });

  it('names an identity made here whose publish has not gone through yet', async () => {
    const made = createAd4mIdentityPort(
      client({ status: {} }),
      custody({ did: null, holdsMaster: null, pending: DID }),
    );
    expect(await made.custody!()).toMatchObject({ did: null, pending: DID });
    // A custody service that predates it, or says something else, names none.
    const older = createAd4mIdentityPort(
      client({ status: {} }),
      custody({ did: null, pending: 7 as unknown as string }),
    );
    expect((await older.custody!()).pending).toBeNull();
  });

  it('reads the device a custody service answers for apart from the executor’s', async () => {
    const port = createAd4mIdentityPort(
      client({ status: {} }),
      custody({ thisDevice: { keyId: 'd2', kind: 'phone-app' } }),
    );
    expect((await port.custody!()).thisDevice).toEqual({ keyId: 'd2', kind: 'phone-app', form: 'phone' });
    // Before the log lists the phone, it is still the device here, with no key id yet.
    const unlisted = createAd4mIdentityPort(
      client({ status: {} }),
      custody({ thisDevice: { keyId: null, kind: 'phone-app' } }),
    );
    expect((await unlisted.custody!()).thisDevice).toEqual({ keyId: null, kind: 'phone-app', form: 'phone' });
    // Any other kind is a computer's.
    const laptop = createAd4mIdentityPort(
      client({ status: {} }),
      custody({ thisDevice: { keyId: 'd3', kind: 'desktop-app' } }),
    );
    expect((await laptop.custody!()).thisDevice?.form).toBe('computer');
  });

  it('carries the custody service’s word that another device proves it holds the master key', async () => {
    const port = createAd4mIdentityPort(client({ status: {} }), custody({ anotherCopy: true }));
    expect((await port.custody!()).anotherCopy).toBe(true);
  });

  it('reads what waits for the person: an unfinished identity, an unsent master key, a key left behind', async () => {
    const port = createAd4mIdentityPort(
      client({ status: {} }),
      custody({ pending: DID, unsent: true, masterLeft: true }),
    );
    expect(await port.custody!()).toMatchObject({ pending: DID, unsent: true, masterLeft: true });
  });

  it('carries the custody service’s word that this computer lost its enc key', async () => {
    const port = createAd4mIdentityPort(client({ status: {} }), custody({ holdsMaster: null, encMismatch: true }));
    const view = await port.custody!();
    expect(view.encMismatch).toBe(true);
    expect(view.holdsMaster).toBe(false);
  });

  it('reads a custody service that predates the enc-key check as no mismatch', async () => {
    const older = custody();
    older.publicState.mockResolvedValue({ did: DID, holdsMaster: { index: 0 }, unlock: 'os' } as Ad4mCustodyState);
    const view = await createAd4mIdentityPort(client({ status: {} }), older).custody!();
    expect(view.encMismatch).toBe(false);
  });

  it('reads the private record’s names, the waiting requests and a master key waiting here', async () => {
    const port = createAd4mIdentityPort(
      client({ status: {} }),
      custody({
        devices: [
          { keyId: 'd1', name: 'Desktop', kind: 'desktop-app', holdsMaster: true },
          { keyId: 'd2', name: 'Laptop', kind: 'desktop-app', holdsMaster: 'offered' },
          { keyId: 'd3', name: 'Box', kind: 'server', holdsMaster: false },
        ],
        requests: [
          { id: 'r1', kind: 'send-master', by: 'd2', keyIds: [], expires: 99 },
          { id: 'r2', kind: 'confirm-revoke', by: 'd2', keyIds: ['d3'], expires: 99 },
          // A kind this app cannot answer is left for one that can.
          { id: 'r3', kind: 'rotate-everything', by: 'd2', keyIds: [], expires: 99 },
        ],
        endedHolders: ['d4'],
        masterWaiting: true,
        recordOwed: true,
      }),
    );
    const view = await port.custody!();
    expect(view.devices.map((d) => [d.name, d.kind, d.holdsMaster])).toEqual([
      ['Desktop', 'desktop-app', 'yes'],
      ['Laptop', 'desktop-app', 'offered'],
      ['Box', 'server', 'no'],
    ]);
    expect(view.requests).toEqual([
      { id: 'r1', kind: 'send-master', by: 'd2', keyIds: [], expires: 99 },
      { id: 'r2', kind: 'confirm-revoke', by: 'd2', keyIds: ['d3'], expires: 99 },
    ]);
    expect(view.masterWaiting).toBe(true);
    expect(view.recordOwed).toBe(true);
    expect(view.endedHolders).toEqual(['d4']);
  });

  it('opens each device step in the custody service as asked', async () => {
    const host = custody();
    const port = createAd4mIdentityPort(client({ status: {} }), host);
    for (const change of [
      { kind: 'scan-device' },
      { kind: 'show-code' },
      { kind: 'take-master' },
      { kind: 'retry-send' },
      { kind: 'ask-master' },
      { kind: 'answer-request', id: 'r1' },
      { kind: 'rename', keyId: 'd2' },
    ] as const) {
      await port.change!(change);
      expect(host.open).toHaveBeenLastCalledWith(change);
    }
  });

  /** A port whose unlink and custody calls are recorded in the order they happen. */
  function leaving({ unlink, forget }: { unlink?: Error; forget?: (Error | null)[] } = {}) {
    const order: string[] = [];
    const failures = [...(forget ?? [])];
    const host = custody();
    host.forgetUnlinked.mockImplementation(async () => {
      order.push('forget');
      const failure = failures.shift();
      if (failure) throw failure;
    });
    const unlinkSelf = async () => {
      order.push('unlink');
      if (unlink) throw unlink;
      return head;
    };
    const c = client({ status: {} });
    return { order, port: createAd4mIdentityPort({ identity: { ...c.identity, unlinkSelf } }, host) };
  }

  it('has custody note the key before an unlink and delete the master key after it', async () => {
    const { order, port } = leaving();
    await port.unlinkSelf();
    expect(order).toEqual(['forget', 'unlink', 'forget']);
  });

  it('does not unlink when custody cannot note the key first', async () => {
    const { order, port } = leaving({ forget: [new Error('a step is already open')] });
    await expect(port.unlinkSelf()).rejects.toThrow(
      "This computer wasn't unlinked. Close the identity window if it's open, then try again.",
    );
    expect(order).toEqual(['forget']);
  });

  it('says the computer is unlinked when only deleting its master key failed', async () => {
    const { port } = leaving({ forget: [null, new Error('the keychain said no')] });
    const error = await port.unlinkSelf().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MasterKeptError);
    expect((error as Error).message).toBe("This computer is unlinked, but its master key couldn't be deleted.");
  });

  it('still asks for the delete when the unlink may have happened, and says that', async () => {
    const { order, port } = leaving({ unlink: new Error('socket closed'), forget: [null, new Error('offline')] });
    await expect(port.unlinkSelf()).rejects.toBeInstanceOf(UnlinkUncertainError);
    expect(order).toEqual(['forget', 'unlink', 'forget']);
  });

  it('asks for no delete after an unlink the executor refused', async () => {
    const { order, port } = leaving({ unlink: Object.assign(new Error('not-listed: d9'), { status: 409 }) });
    await expect(port.unlinkSelf()).rejects.toThrow(/doesn't list this computer/);
    expect(order).toEqual(['forget', 'unlink']);
  });

  it('deletes the master key again on asking, and says when it cannot', async () => {
    const { order, port } = leaving({ forget: [new Error('the keychain said no'), null] });
    await expect(port.forgetUnlinked!()).rejects.toThrow("The master key couldn't be deleted. Try again.");
    await expect(port.forgetUnlinked!()).resolves.toBeUndefined();
    expect(order).toEqual(['forget', 'forget']);
  });

  it('offers no delete on a host whose device never leaves from here, as a phone', () => {
    const { forgetUnlinked: _, ...phone } = custody();
    expect(createAd4mIdentityPort(client({ status: {} }), phone).forgetUnlinked).toBeUndefined();
  });

  it('says why changes are blocked', async () => {
    const port = createAd4mIdentityPort(client({ status: {} }), custody({ holdsMaster: null, blocked: 'No store.' }));
    expect(await port.custody!()).toMatchObject({ holdsMaster: false, blocked: 'No store.' });
  });
});
