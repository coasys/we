/**
 * identityStore and deviceStore: what they read from the backend's identity port, which changes
 * they ask it for, and that they never hold anything but public state.
 *
 * Plain store tests, run once under each engine (Solid, the test port, Vue).
 */
import type {
  DeviceKeyView,
  IdentityChange,
  IdentityChangeOutcome,
  IdentityCustodyView,
  IdentityPort,
  IdentityStatusView,
  KeyLogView,
} from '@we/backend-shared';
import { NO_IDENTITY_CAPABILITIES } from '@we/backend-shared';
import type { Accessor, ReactivityPort, Setter } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestPlatform, type TestPlatform } from '../src/shared/platform/testPlatform';
import { createDeviceStore, type DeviceStore } from '../src/shared/stores/DeviceStore';
import {
  createIdentityStore,
  type IdentitySession,
  type IdentityStore,
  startNowKey,
} from '../src/shared/stores/IdentityStore';
import { reactivityPorts } from './support/engines';

const DID = 'did:scid:coasys:1:QmScid';
const flush = () => new Promise((r) => setTimeout(r, 0));

const status = (did: string | null) => ({
  did,
  deviceKey: 'z6MkOne',
  keyId: did ? 'd1' : null,
  revoked: null,
  head: null,
  fork: null,
  storeBehind: null,
});

const incept: KeyLogView['events'][number] = {
  seq: 0,
  op: 'incept',
  hash: 'QmHash0',
  added: [{ id: 'd1', sign: 'z6MkOne' }],
  unlinked: [],
  revoked: [],
};
const add: KeyLogView['events'][number] = {
  seq: 1,
  op: 'add',
  hash: 'QmHash1',
  added: [{ id: 'd2', sign: 'z6MkTwo' }],
  unlinked: [],
  revoked: [],
};
const devices: DeviceKeyView[] = [
  {
    keyId: 'd2',
    sign: 'z6MkTwo',
    author: 'did:key:z6MkTwo',
    thisDevice: false,
    addedSeq: 1,
    unlinkedSeq: null,
    revokedSeq: null,
  },
  {
    keyId: 'd1',
    sign: 'z6MkOne',
    author: 'did:key:z6MkOne',
    thisDevice: true,
    addedSeq: 0,
    unlinkedSeq: null,
    revokedSeq: null,
  },
];

/** A backend whose identity is whatever the test says, and which counts what it was asked. */
function backend(state: { did: string | null; events: KeyLogView['events']; devices: DeviceKeyView[] }) {
  const calls: string[] = [];
  const port: IdentityPort = {
    capabilities: () => ({ ...NO_IDENTITY_CAPABILITIES, keyLog: true, devices: true }),
    async status() {
      calls.push('status');
      return status(state.did);
    },
    async log(did) {
      calls.push(`log:${did}`);
      return { did, events: state.events, head: null, fork: null };
    },
    async devices() {
      calls.push('devices');
      return state.devices;
    },
  };
  return { port, calls, state };
}

const NO_CUSTODY: IdentityCustodyView = { did: null, holdsMaster: false, unlock: 'passphrase', blocked: null };

/** The port able to sign changes: `custody` and `change` answered by the test. */
function signing(
  port: IdentityPort,
  options: {
    custody: () => Promise<IdentityCustodyView>;
    change: (change: IdentityChange) => Promise<IdentityChangeOutcome>;
  },
): IdentityPort {
  return { ...port, custody: options.custody, change: options.change };
}

/** Changes that run by changing the backend's state, as the backend's own window would. */
function custody(port: IdentityPort, onChange: (change: IdentityChange) => void, holds = false) {
  const changes: IdentityChange[] = [];
  let state: IdentityCustodyView = { ...NO_CUSTODY, holdsMaster: holds };
  const identity = signing(port, {
    custody: async () => state,
    async change(change) {
      changes.push(change);
      onChange(change);
      state = { ...state, did: DID, holdsMaster: true };
      return 'done';
    },
  });
  return { identity, changes };
}

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  let setPorts: Setter<{ identity?: IdentityPort } | null>;
  let setBootState: Setter<string>;
  let sessionStub: IdentitySession;
  let refreshMe: ReturnType<typeof vi.fn<() => Promise<void>>>;
  /** What the session does on its own: reads who this device speaks for once it can, and forgets it on another backend. */
  let sessionReads: () => void;
  let platform: TestPlatform;
  const disposers: (() => void)[] = [];

  /** Both stores, built inside a root of their own in the order the host builds them. */
  function mount(): { identity: IdentityStore; devices: DeviceStore } {
    let identity!: IdentityStore;
    let deviceStore!: DeviceStore;
    disposers.push(
      reactivity.root(() => {
        sessionReads();
        identity = createIdentityStore({ reactivity, platform, sessionStore: sessionStub });
        deviceStore = createDeviceStore({ reactivity, sessionStore: sessionStub, identityStore: identity });
      }),
    );
    return { identity, devices: deviceStore };
  }

  beforeEach(() => {
    reactivity = makePort();
    const [ports, writePorts] = reactivity.signal<{ identity?: IdentityPort } | null>(null);
    const [bootState, writeBootState] = reactivity.signal('ready');
    setPorts = writePorts;
    setBootState = writeBootState;
    /*
      The session's half, as `SessionStore` does it: the status is read with `me` (boot's `refreshMe`,
      before anything is drawn, and every `refreshMe` after), kept, and forgotten on another backend.
      A reply from a backend the session has left is dropped.
    */
    const [identityStatus, setIdentityStatus] = reactivity.signal<IdentityStatusView | null>(null);
    const [identityStatusError, setIdentityStatusError] = reactivity.signal('');
    refreshMe = vi.fn(async () => {
      const identity = reactivity.untrack(ports)?.identity;
      if (!identity?.status) return;
      try {
        const read = await identity.status();
        if (reactivity.untrack(ports)?.identity !== identity) return;
        setIdentityStatus(read);
        setIdentityStatusError('');
      } catch (e) {
        if (reactivity.untrack(ports)?.identity !== identity) return;
        setIdentityStatusError(e instanceof Error ? e.message : String(e));
      }
    });
    let seen: unknown;
    sessionReads = () =>
      reactivity.effect(() => {
        const identity = ports()?.identity;
        if (identity !== seen) {
          seen = identity;
          setIdentityStatus(null);
          setIdentityStatusError('');
        }
        if (bootState() === 'ready' && identity) void reactivity.untrack(() => refreshMe());
      });
    sessionStub = {
      backendPorts: ports,
      bootState,
      identityStatus: identityStatus as Accessor<IdentityStatusView | null>,
      identityStatusError,
      refreshMe,
      // As the session reads them from the port: linking a device needs a way to sign changes.
      identityCapabilities: () => ({
        ...NO_IDENTITY_CAPABILITIES,
        keyLog: true,
        devices: true,
        linkDevice: !!ports()?.identity?.change,
      }),
    };
    platform = createTestPlatform();
  });
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  describe('identityStore', () => {
    it('shows the did:scid and the key log, newest first, d1 marked This computer', async () => {
      const b = backend({ did: DID, events: [incept, add], devices });
      setPorts({ identity: b.port });
      const { identity } = mount();
      await flush();
      await flush();
      expect(identity.did()).toBe(DID);
      expect(identity.keyId()).toBe('d1');
      expect(identity.keyLog().map((r) => r.title)).toEqual(['Added d2', 'Created identity']);
      expect(identity.keyLog()[1].detail).toBe('with d1 · This computer');
      expect(identity.keyLog()[1].thisComputer).toBe(true);
      expect(b.calls).toContain(`log:${DID}`);
    });

    it('waits for the session before asking anything', async () => {
      setBootState('login');
      const b = backend({ did: DID, events: [incept], devices });
      setPorts({ identity: b.port });
      const { identity } = mount();
      await flush();
      expect(b.calls).toEqual([]);
      expect(identity.statusLoaded()).toBe(false);
      setBootState('ready');
      await flush();
      await flush();
      expect(identity.statusLoaded()).toBe(true);
    });

    it('asks the first-run question only where this computer can sign changes', async () => {
      const b = backend({ did: null, events: [], devices: [] });
      setPorts({ identity: b.port });
      // The web, or Windows: no custody, no question, no way to change the identity.
      let stores = mount();
      await flush();
      await flush();
      expect(stores.identity.needsFirstRun()).toBe(false);
      expect(stores.identity.canChange()).toBe(false);
      expect(await stores.identity.makeIdentity()).toBe('failed');

      setPorts({ identity: custody(b.port, () => {}).identity });
      stores = mount();
      await flush();
      await flush();
      expect(stores.identity.needsFirstRun()).toBe(true);
    });

    it('"Make my identity here" asks for create, then reads the new identity', async () => {
      const b = backend({ did: null, events: [], devices: [] });
      const c = custody(b.port, (change) => {
        if (change.kind === 'create') {
          b.state.did = DID;
          b.state.events = [incept];
          b.state.devices = [devices[1]];
        }
      });
      setPorts({ identity: c.identity });
      const { identity, devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(identity.needsFirstRun()).toBe(true);
      expect(await identity.makeIdentity()).toBe('done');
      await flush();
      await flush();
      expect(c.changes).toEqual([{ kind: 'create' }]);
      expect(identity.did()).toBe(DID);
      expect(identity.needsFirstRun()).toBe(false);
      expect(identity.keyLog().map((r) => r.title)).toEqual(['Created identity']);
      expect(identity.custody()?.holdsMaster).toBe(true);
      expect(deviceStore.devices().map((d) => d.label)).toEqual(['This computer']);
    });

    it('where changes are blocked, asks the question but starts no change, and says why', async () => {
      const why = 'This network has no identity store, so this computer cannot make or change an identity.';
      const opened: IdentityChange[] = [];
      setPorts({
        identity: signing(backend({ did: null, events: [], devices: [] }).port, {
          custody: async () => ({ ...NO_CUSTODY, blocked: why }),
          async change(change) {
            opened.push(change);
            return 'done';
          },
        }),
      });
      const { identity, devices: deviceStore } = mount();
      await flush();
      await flush();
      // The first run still comes up, so the person learns why; "Make my identity here" is off.
      expect(identity.needsFirstRun()).toBe(true);
      expect(identity.changeBlocked()).toBe(why);
      expect(identity.canChange()).toBe(false);
      expect(deviceStore.canManage()).toBe(false);
      // Refused without starting anything, and said where the screen can show it.
      expect(await identity.makeIdentity()).toBe('failed');
      expect(identity.error()).toBe(why);
      expect(await identity.open({ kind: 'add-device' })).toBe('failed');
      expect(opened).toEqual([]);
      expect(identity.busy()).toBe(false);
    });

    it('offers no change while the backend has not said this computer can sign one', async () => {
      const b = backend({ did: null, events: [], devices: [] });
      setPorts({
        identity: signing(b.port, {
          custody: async () => {
            throw new Error('the custody service is not running');
          },
          change: async () => 'done',
        }),
      });
      const { identity } = mount();
      await flush();
      await flush();
      expect(identity.custody()).toBeNull();
      expect(identity.canChange()).toBe(false);
      expect(identity.needsFirstRun()).toBe(false);
    });

    it('says why a change failed, after reading everything again', async () => {
      const b = backend({ did: null, events: [], devices: [] });
      setPorts({
        identity: signing(b.port, {
          custody: async () => NO_CUSTODY,
          change: async () => {
            throw new Error('the custody service stopped');
          },
        }),
      });
      const { identity } = mount();
      await flush();
      await flush();
      const before = b.calls.length;
      expect(await identity.makeIdentity()).toBe('failed');
      expect(identity.lastOutcome()).toBe('failed');
      expect(identity.error()).toBe('the custody service stopped');
      expect(identity.busy()).toBe(false);
      expect(b.calls.length).toBeGreaterThan(before);
    });

    it('draws nothing of one account after switching to another whose backend fails', async () => {
      setPorts({ identity: backend({ did: DID, events: [incept, add], devices }).port });
      const { identity, devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(identity.did()).toBe(DID);
      expect(deviceStore.devices()).toHaveLength(2);

      const broken: IdentityPort = {
        capabilities: () => NO_IDENTITY_CAPABILITIES,
        status: async () => {
          throw new Error('no answer');
        },
      };
      setPorts({ identity: broken });
      await flush();
      await flush();
      expect(identity.did()).toBe('');
      expect(identity.keyLog()).toEqual([]);
      expect(identity.statusLoaded()).toBe(false);
      expect(identity.error()).toBe('no answer');
      expect(deviceStore.devices()).toEqual([]);
    });

    it('drops a reply from a backend the session has already left', async () => {
      let answer!: (value: ReturnType<typeof status>) => void;
      const slow: IdentityPort = {
        capabilities: () => NO_IDENTITY_CAPABILITIES,
        status: () => new Promise((resolve) => (answer = resolve)),
      };
      setPorts({ identity: slow });
      const { identity } = mount();
      await flush();
      setPorts({ identity: backend({ did: null, events: [], devices: [] }).port });
      await flush();
      await flush();
      answer(status(DID));
      await flush();
      expect(identity.did()).toBe('');
    });

    it('takes the fork banner down once the backend no longer reports one', async () => {
      let forked = true;
      const b = backend({ did: DID, events: [incept], devices });
      setPorts({
        identity: {
          ...b.port,
          async status() {
            return { ...status(DID), fork: forked ? { seq: 1, ours: 'QmA', theirs: 'QmB' } : null };
          },
        },
      });
      const { identity } = mount();
      await flush();
      await flush();
      expect(identity.forked()).toBe(true);
      forked = false;
      await identity.refresh();
      expect(identity.forked()).toBe(false);
    });

    it('"Start now" puts the question away on this computer', async () => {
      setPorts({ identity: custody(backend({ did: null, events: [], devices: [] }).port, () => {}).identity });
      const { identity } = mount();
      await flush();
      await flush();
      identity.startWithoutIdentity();
      expect(identity.needsFirstRun()).toBe(false);
      expect(platform.storage.getItem(startNowKey('z6MkOne'))).toBe('1');
    });

    it('remembers "Start now" for the account it was chosen in, not every account here', async () => {
      platform.storage.setItem(startNowKey('z6MkSomeoneElse'), '1');
      setPorts({ identity: custody(backend({ did: null, events: [], devices: [] }).port, () => {}).identity });
      const { identity } = mount();
      await flush();
      await flush();
      expect(identity.needsFirstRun()).toBe(true);
    });

    it('reports a change the person cancelled, and reads again all the same', async () => {
      const b = backend({ did: null, events: [], devices: [] });
      setPorts({
        identity: signing(b.port, { custody: async () => NO_CUSTODY, change: async () => 'cancelled' }),
      });
      const { identity } = mount();
      await flush();
      await flush();
      const before = b.calls.length;
      expect(await identity.makeIdentity()).toBe('cancelled');
      expect(identity.lastOutcome()).toBe('cancelled');
      expect(identity.busy()).toBe(false);
      expect(b.calls.length).toBeGreaterThan(before);
      expect(identity.needsFirstRun()).toBe(true);
    });
  });

  describe('deviceStore', () => {
    it('lists the devices, this computer first, and offers add and revoke only with the master key here', async () => {
      const b = backend({ did: DID, events: [incept, add], devices });
      setPorts({ identity: b.port });
      let stores = mount();
      await flush();
      await flush();
      expect(stores.devices.devices().map((d) => [d.label, d.canRevoke])).toEqual([
        ['This computer', false],
        ['Device d2', true],
      ]);
      expect(stores.devices.canManage()).toBe(false);

      setPorts({ identity: custody(b.port, () => {}, true).identity });
      stores = mount();
      await flush();
      await flush();
      expect(stores.devices.canManage()).toBe(true);
    });

    it('revoke asks for that key and reads the list again', async () => {
      const b = backend({ did: DID, events: [incept, add], devices });
      const c = custody(
        b.port,
        (change) => {
          if (change.kind === 'revoke') {
            b.state.events = [
              ...b.state.events,
              { seq: 2, op: 'revoke', hash: 'QmHash2', added: [], unlinked: [], revoked: [change.keyId] },
            ];
            b.state.devices = b.state.devices.map((d) => (d.keyId === change.keyId ? { ...d, revokedSeq: 2 } : d));
          }
        },
        true,
      );
      setPorts({ identity: c.identity });
      const { identity, devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(await deviceStore.revoke('d2')).toBe('done');
      await flush();
      await flush();
      expect(c.changes).toEqual([{ kind: 'revoke', keyId: 'd2' }]);
      expect(deviceStore.devices().find((d) => d.keyId === 'd2')).toMatchObject({
        revoked: true,
        status: 'Revoked',
      });
      expect(deviceStore.validCount()).toBe(1);
      expect(identity.keyLog()[0].title).toBe('Revoked d2');
    });

    it('unlink asks for that key, keeps it listed as Unlinked, and offers a revoke after it', async () => {
      const b = backend({ did: DID, events: [incept, add], devices });
      const c = custody(
        b.port,
        (change) => {
          if (change.kind === 'unlink') {
            b.state.events = [
              ...b.state.events,
              { seq: 2, op: 'unlink', hash: 'QmHash2', added: [], unlinked: [change.keyId], revoked: [] },
            ];
            b.state.devices = b.state.devices.map((d) => (d.keyId === change.keyId ? { ...d, unlinkedSeq: 2 } : d));
          }
        },
        true,
      );
      setPorts({ identity: c.identity });
      const { identity, devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(await deviceStore.unlink('d2')).toBe('done');
      await flush();
      await flush();
      expect(c.changes).toEqual([{ kind: 'unlink', keyId: 'd2' }]);
      expect(deviceStore.devices().find((d) => d.keyId === 'd2')).toMatchObject({
        unlinked: true,
        revoked: false,
        status: 'Unlinked',
        canUnlink: false,
        canRevoke: true,
      });
      expect(deviceStore.validCount()).toBe(1);
      expect(identity.keyLog()[0].title).toBe('Unlinked d2');
    });

    it('add asks for add-device', async () => {
      const c = custody(backend({ did: DID, events: [incept], devices: [devices[1]] }).port, () => {}, true);
      setPorts({ identity: c.identity });
      const { devices: deviceStore } = mount();
      await flush();
      refreshMe.mockClear();
      await deviceStore.addDevice();
      expect(c.changes).toEqual([{ kind: 'add-device' }]);
      // A new device is a new key that writes as this person: the session reads who it is again, so
      // a post from it is "mine" without a restart.
      expect(refreshMe).toHaveBeenCalledTimes(1);
    });
  });

  describe('a backend reached afresh', () => {
    it('forgets the last one and reads the new one, both in one move', async () => {
      // Forgetting cancels the read in flight; done after the read, the new backend was never read.
      setPorts({ identity: backend({ did: DID, events: [incept], devices: [devices[1]] }).port });
      const { identity, devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(identity.did()).toBe(DID);

      const other = 'did:scid:coasys:1:QmOther';
      setPorts({ identity: backend({ did: other, events: [incept, add], devices }).port });
      await flush();
      await flush();
      expect(identity.did()).toBe(other);
      expect(identity.keyLog()).toHaveLength(2);
      expect(deviceStore.devices()).toHaveLength(2);
    });
  });
});
