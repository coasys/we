/**
 * identityStore and deviceStore: what they read from the backend's identity port, which changes
 * they ask it for, and that they never hold anything but public state.
 *
 * Plain store tests, run once under each engine (Solid, the test port, Vue).
 */
import type {
  DeviceKeyView,
  DeviceNameView,
  IdentityChange,
  IdentityChangeOutcome,
  IdentityCustodyView,
  IdentityPort,
  IdentityStatusView,
  KeyLogView,
  ServingSessionEnded,
  ServingView,
} from '@we/backend-shared';
import { MasterKeptError, NO_IDENTITY_CAPABILITIES, UnlinkUncertainError } from '@we/backend-shared';
import type { Accessor, ReactivityPort, Setter } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestPlatform, type TestPlatform } from '../src/shared/platform/testPlatform';
import { createDeviceStore, type DeviceStore } from '../src/shared/stores/DeviceStore';
import {
  createIdentityStore,
  type IdentitySession,
  type IdentityStore,
  START_NOW_HERE_KEY,
  startNowKey,
} from '../src/shared/stores/IdentityStore';
import type { ToastButton } from '../src/shared/toasts';
import { reactivityPorts } from './support/engines';

const DID = 'did:scid:coasys:1:QmScid';
const RETIRED_DID = 'did:key:z6MkRetired';
const NEW_DID = 'did:key:z6MkRekeyed';
/** What `agent.me` answers: the executor's re-key changes it. */
const agent = { did: RETIRED_DID };
/** What the session's `refreshMe` throws, when the test has reading the agent again fail. */
let refreshMeFails: Error | null = null;
const flush = () => new Promise((r) => setTimeout(r, 0));

/** Whether the host runs the email check: the desktop does, the phone does not. Read when a store is mounted. */
let emailCheck = true;

const status = (did: string | null, vouched = false) => ({
  did,
  deviceKey: 'z6MkOne',
  keyId: did ? 'd1' : null,
  revoked: null,
  unlinked: null,
  head: null,
  fork: null,
  storeBehind: null,
  newerFormat: null as { seq: number; format: string } | null,
  vouched,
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
function backend(state: {
  did: string | null;
  events: KeyLogView['events'];
  devices: DeviceKeyView[];
  vouched?: boolean;
  /** What `unlinkSelf` rejects with, when the test has the executor refuse. */
  refuse?: Error;
  /** `unlinkSelf` answers once this settles, when the test holds it in flight. */
  gate?: Promise<void>;
}) {
  const calls: string[] = [];
  const port: IdentityPort = {
    capabilities: () => ({ ...NO_IDENTITY_CAPABILITIES, keyLog: true, devices: true }),
    async status() {
      calls.push('status');
      return status(state.did, state.vouched ?? false);
    },
    async log(did) {
      calls.push(`log:${did}`);
      return { did, events: state.events, head: null, fork: null };
    },
    async devices() {
      calls.push('devices');
      return state.devices;
    },
    async unlinkSelf() {
      calls.push('unlinkSelf');
      await state.gate;
      if (state.refuse) throw state.refuse;
      // The executor re-keys the agent: this computer speaks for no identity from then on, and
      // `agent.me` answers the new DID.
      state.did = null;
      agent.did = NEW_DID;
    },
  };
  return { port, calls, state };
}

const NO_CUSTODY: IdentityCustodyView = {
  did: null,
  holdsMaster: false,
  unlock: 'passphrase',
  blocked: null,
  devices: [],
  endedHolders: [],
  requests: [],
  masterWaiting: false,
  recordOwed: false,
  anotherCopy: false,
  encMismatch: false,
  pending: null,
  unsent: false,
  masterLeft: false,
};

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

/** The toasts a store raised and has not taken down, as the person would see them. */
function recordToasts() {
  const shown: { id: number; message: string; tone: string; duration?: number; action?: ToastButton }[] = [];
  let next = 0;
  return {
    shown,
    error: (message: string, duration?: number, action?: ToastButton) => {
      const id = ++next;
      shown.push({ id, message, tone: 'danger', duration, action });
      return id;
    },
    remove: (id: unknown) => {
      const at = shown.findIndex((t) => t.id === id);
      if (at !== -1) shown.splice(at, 1);
    },
  };
}

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  let setPorts: Setter<{ identity?: IdentityPort } | null>;
  let setBootState: Setter<string>;
  /** Whether the backend can sign this identity in to a host as a device: the desktop can, the phone cannot. */
  let cloudDevice: Accessor<boolean>;
  let setCloudDevice: Setter<boolean>;
  let me: Accessor<{ did: string }>;
  let setMe: Setter<{ did: string }>;
  let sessionStub: IdentitySession;
  let refreshMe: ReturnType<typeof vi.fn<() => Promise<void>>>;
  /** What the session does on its own: reads who this device speaks for once it can, and forgets it on another backend. */
  let sessionReads: () => void;
  let platform: TestPlatform;
  let toasts: ReturnType<typeof recordToasts>;
  const disposers: (() => void)[] = [];

  /** Both stores, built inside a root of their own in the order the host builds them. */
  function mount(): { identity: IdentityStore; devices: DeviceStore } {
    let identity!: IdentityStore;
    let deviceStore!: DeviceStore;
    disposers.push(
      reactivity.root(() => {
        sessionReads();
        identity = createIdentityStore({ reactivity, platform, sessionStore: sessionStub });
        deviceStore = createDeviceStore({ reactivity, toasts, sessionStore: sessionStub, identityStore: identity });
      }),
    );
    return { identity, devices: deviceStore };
  }

  beforeEach(() => {
    reactivity = makePort();
    const [ports, writePorts] = reactivity.signal<{ identity?: IdentityPort } | null>(null);
    const [bootState, writeBootState] = reactivity.signal('ready');
    [me, setMe] = reactivity.signal<{ did: string }>({ did: RETIRED_DID });
    setPorts = writePorts;
    setBootState = writeBootState;
    [cloudDevice, setCloudDevice] = reactivity.signal(false);
    /*
      The session's half, as `SessionStore` does it: the status is read with `me` (boot's `refreshMe`,
      before anything is drawn, and every `refreshMe` after), kept, and forgotten on another backend.
      A reply from a backend the session has left is dropped. `me` is read again too, since an unlink
      re-keys the agent.
    */
    const [identityStatus, setIdentityStatus] = reactivity.signal<IdentityStatusView | null>(null);
    const [identityStatusError, setIdentityStatusError] = reactivity.signal('');
    refreshMe = vi.fn(async () => {
      if (refreshMeFails) throw refreshMeFails;
      setMe({ did: agent.did });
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
        recoveryWords: !!ports()?.identity?.change,
        emailCheck: !!ports()?.identity?.change && emailCheck,
        switchDevice: !!ports()?.identity?.serving,
        cloudDevice: !!ports()?.identity?.change && cloudDevice(),
      }),
    };
    toasts = recordToasts();
    platform = createTestPlatform();
    agent.did = RETIRED_DID;
    refreshMeFails = null;
    emailCheck = true;
  });
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  describe('identityStore', () => {
    it('takes "Continue as guest" given before any account, in the app before a session, as this account\'s too', async () => {
      platform.storage.setItem(START_NOW_HERE_KEY, '1');
      setPorts({ identity: custody(backend({ did: null, events: [], devices: [] }).port, () => {}).identity });
      const { identity } = mount();
      await flush();
      await flush();
      expect(identity.needsFirstRun()).toBe(false);
    });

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

    it('offers the email check while the identity is not vouched, and reads it vouched once checked', async () => {
      const b = backend({ did: DID, events: [incept], devices: [devices[1]] });
      const c = custody(
        b.port,
        (change) => {
          if (change.kind === 'check-email') b.state.vouched = true;
        },
        true,
      );
      setPorts({ identity: c.identity });
      const { identity } = mount();
      await flush();
      await flush();
      expect(identity.vouched()).toBe(false);
      expect(identity.canCheckEmail()).toBe(true);
      expect(await identity.checkEmail()).toBe('done');
      await flush();
      expect(c.changes).toEqual([{ kind: 'check-email' }]);
      expect(identity.vouched()).toBe(true);
      expect(identity.canCheckEmail()).toBe(false);
    });

    it('offers no email check where it cannot run: no identity, no custody, or a host that runs none', async () => {
      // No identity yet: nothing to check.
      let b = backend({ did: null, events: [], devices: [] });
      setPorts({ identity: custody(b.port, () => {}).identity });
      let stores = mount();
      await flush();
      await flush();
      expect(stores.identity.canCheckEmail()).toBe(false);

      // The web: the identity is read, and nothing here can change it.
      b = backend({ did: DID, events: [incept], devices: [devices[1]] });
      setPorts({ identity: b.port });
      stores = mount();
      await flush();
      await flush();
      expect(stores.identity.vouched()).toBe(false);
      expect(stores.identity.canCheckEmail()).toBe(false);

      // A phone: it signs changes, and runs no email check.
      emailCheck = false;
      setPorts({ identity: custody(b.port, () => {}, true).identity });
      stores = mount();
      await flush();
      await flush();
      expect(stores.identity.canChange()).toBe(true);
      expect(stores.identity.canCheckEmail()).toBe(false);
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

    it('"Link to another device" asks for show-code and "Restore with recovery phrase" for restore', async () => {
      const b = backend({ did: null, events: [], devices: [] });
      const c = custody(b.port, () => {});
      setPorts({ identity: c.identity });
      const { identity } = mount();
      await flush();
      await flush();
      expect(await identity.linkToDevice()).toBe('done');
      expect(await identity.restoreIdentity()).toBe('done');
      expect(c.changes).toEqual([{ kind: 'show-code' }, { kind: 'restore' }]);
    });

    it('does not open the link or restore flows where changes are blocked, and says why', async () => {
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
      const { identity } = mount();
      await flush();
      await flush();
      expect(await identity.linkToDevice()).toBe('failed');
      expect(await identity.restoreIdentity()).toBe('failed');
      expect(opened).toEqual([]);
      expect(identity.error()).toBe(why);
    });

    it('"Create new identity" asks for create, then reads the new identity', async () => {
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
      // The first run still comes up, so the person learns why; "Create new identity" is off.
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

    it('names the change that runs, so only the button that started it spins, and none once it ends', async () => {
      let end: (outcome: 'done') => void = () => {};
      setPorts({
        identity: signing(backend({ did: null, events: [], devices: [] }).port, {
          custody: async () => NO_CUSTODY,
          change: () => new Promise((resolve) => (end = resolve)),
        }),
      });
      const { identity } = mount();
      await flush();
      expect(identity.running()).toBeNull();
      const opened = identity.open({ kind: 'scan-device' });
      expect(identity.running()).toEqual({ kind: 'scan-device' });
      expect(identity.busy()).toBe(true);
      end('done');
      expect(await opened).toBe('done');
      expect(identity.running()).toBeNull();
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
      // Unknown is not "no identity": the question stays, and says why.
      expect(identity.needsFirstRun()).toBe(true);
      expect(identity.error()).toContain('the custody service is not running');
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
        unlinkSelf: async () => {},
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
        unlinkSelf: async () => {},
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

    describe('newer format', () => {
      const newerStatus = { ...status(DID), newerFormat: { seq: 3, format: 'v2' } };

      it('is set while the status says the log is in a newer format, and not otherwise', async () => {
        let newer = true;
        const b = backend({ did: DID, events: [incept], devices });
        setPorts({
          identity: {
            ...b.port,
            async status() {
              return newer ? newerStatus : status(DID);
            },
          },
        });
        const { identity } = mount();
        await flush();
        await flush();
        expect(identity.newerFormat()).toBe(true);
        newer = false;
        await identity.refresh();
        expect(identity.newerFormat()).toBe(false);
      });

      it('is set by a change refused with a newer-format reason, which `error` does not repeat', async () => {
        const b = backend({ did: DID, events: [incept], devices });
        setPorts({
          identity: signing(b.port, {
            custody: async () => NO_CUSTODY,
            change: async () => {
              throw new Error('newer-format: the log uses format v2 at seq 3');
            },
          }),
        });
        const { identity } = mount();
        await flush();
        await flush();
        expect(identity.newerFormat()).toBe(false);
        expect(await identity.open({ kind: 'add-device' })).toBe('failed');
        expect(identity.newerFormat()).toBe(true);
        expect(identity.error()).toBe('');
      });

      it('drops a refusal that comes back after the session moved to another backend', async () => {
        let refuse!: (e: Error) => void;
        const b = backend({ did: DID, events: [incept], devices });
        setPorts({
          identity: signing(b.port, {
            custody: async () => NO_CUSTODY,
            change: () => new Promise((_, reject) => (refuse = reject)),
          }),
        });
        const { identity } = mount();
        await flush();
        await flush();
        const opened = identity.open({ kind: 'add-device' });
        await flush();
        setPorts({ identity: backend({ did: 'did:scid:coasys:1:QmOther', events: [incept], devices }).port });
        await flush();
        await flush();
        refuse(new Error('newer-format: the log uses format v2 at seq 3'));
        expect(await opened).toBe('failed');
        await flush();
        expect(identity.newerFormat()).toBe(false);
        expect(identity.lastOutcome()).toBe('');
        expect(identity.error()).toBe('');
      });

      it('drops a refusal whose read-after comes back after the session moved to another backend', async () => {
        let release!: () => void;
        let hold = false;
        const b = backend({ did: DID, events: [incept], devices });
        const refusing = signing(b.port, {
          custody: async () => NO_CUSTODY,
          change: async () => {
            throw new Error('newer-format: the log uses format v2 at seq 3');
          },
        });
        setPorts({
          identity: {
            ...refusing,
            async custody() {
              if (hold) await new Promise<void>((resolve) => (release = resolve));
              return NO_CUSTODY;
            },
          },
        });
        const { identity } = mount();
        await flush();
        await flush();
        hold = true;
        const opened = identity.open({ kind: 'add-device' });
        await flush();
        setPorts({ identity: backend({ did: 'did:scid:coasys:1:QmOther', events: [incept], devices }).port });
        await flush();
        await flush();
        release();
        expect(await opened).toBe('failed');
        await flush();
        expect(identity.newerFormat()).toBe(false);
        expect(identity.error()).toBe('');
      });

      it('still shows the session’s status-read error beside a newer-format refusal, never the refusal’s text', async () => {
        const b = backend({ did: DID, events: [incept], devices });
        let statusFails = false;
        setPorts({
          identity: {
            ...signing(b.port, {
              custody: async () => NO_CUSTODY,
              change: async () => {
                throw new Error('newer-format: the log uses format v2 at seq 3');
              },
            }),
            status: async () => {
              if (statusFails) throw new Error('status read failed');
              return b.port.status!();
            },
          },
        });
        const { identity } = mount();
        await flush();
        await flush();
        expect(await identity.open({ kind: 'add-device' })).toBe('failed');
        expect(identity.newerFormat()).toBe(true);
        statusFails = true;
        await refreshMe();
        await flush();
        expect(identity.error()).toBe('status read failed');
        expect(identity.error()).not.toContain('newer-format');
      });

      it('keeps a failed log read on screen beside a newer-format refusal', async () => {
        const b = backend({ did: DID, events: [incept], devices });
        setPorts({
          identity: {
            ...signing(b.port, {
              custody: async () => NO_CUSTODY,
              change: async () => {
                throw new Error('newer-format: the log uses format v2 at seq 3');
              },
            }),
            log: async () => {
              throw new Error('log read failed');
            },
          },
        });
        const { identity } = mount();
        await flush();
        await flush();
        expect(await identity.open({ kind: 'add-device' })).toBe('failed');
        expect(identity.newerFormat()).toBe(true);
        expect(identity.error()).toBe('log read failed');
      });

      it('is not set by a plain conflict', async () => {
        const b = backend({ did: DID, events: [incept], devices });
        setPorts({
          identity: signing(b.port, {
            custody: async () => NO_CUSTODY,
            change: async () => {
              throw new Error('409 Conflict: the log moved on');
            },
          }),
        });
        const { identity } = mount();
        await flush();
        await flush();
        expect(await identity.open({ kind: 'add-device' })).toBe('failed');
        expect(identity.newerFormat()).toBe(false);
        expect(identity.error()).toBe('409 Conflict: the log moved on');
      });

      it('is set on the device store by a refused unlink, and not by a plain refusal', async () => {
        const b = backend({ did: DID, events: [incept], devices });
        setPorts({ identity: b.port });
        const { devices: deviceStore } = mount();
        await flush();
        await flush();
        b.state.refuse = new Error('newer-format: the log uses format v2 at seq 3');
        expect(await deviceStore.unlinkThisComputer()).toBe('failed');
        expect(deviceStore.newerFormat()).toBe(true);
        expect(deviceStore.error()).toBe('');
        b.state.refuse = new Error('This computer is already unlinked.');
        expect(await deviceStore.unlinkThisComputer()).toBe('failed');
        expect(deviceStore.newerFormat()).toBe(false);
        expect(deviceStore.error()).toBe('This computer is already unlinked.');
      });

      it('drops an unlink refusal that comes back after the session moved to another backend', async () => {
        let refuse!: (e: Error) => void;
        const b = backend({ did: DID, events: [incept], devices });
        setPorts({
          identity: { ...b.port, unlinkSelf: () => new Promise<void>((_, reject) => (refuse = reject)) },
        });
        const { devices: deviceStore } = mount();
        await flush();
        await flush();
        const unlinked = deviceStore.unlinkThisComputer();
        await flush();
        setPorts({ identity: backend({ did: 'did:scid:coasys:1:QmOther', events: [incept], devices }).port });
        await flush();
        await flush();
        refuse(new Error('newer-format: the log uses format v2 at seq 3'));
        expect(await unlinked).toBe('failed');
        await flush();
        expect(deviceStore.newerFormat()).toBe(false);
        expect(deviceStore.error()).toBe('');
      });
    });

    it('"Continue as guest" puts the question away on this computer', async () => {
      setPorts({ identity: custody(backend({ did: null, events: [], devices: [] }).port, () => {}).identity });
      const { identity } = mount();
      await flush();
      await flush();
      identity.startWithoutIdentity();
      expect(identity.needsFirstRun()).toBe(false);
      expect(platform.storage.getItem(startNowKey('z6MkOne'))).toBe('1');
    });

    it('remembers "Continue as guest" for the account it was chosen in, not every account here', async () => {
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

    describe('a cancelled identity step inside the session', () => {
      /** A custody service that answers, then fails or stalls from `breakCustody` on. */
      function cancellable(mode: 'reads' | 'fails' | 'status-fails') {
        const b = backend({ did: null, events: [], devices: [] });
        let broken = false;
        const port = signing(b.port, {
          custody: async () => {
            if (broken && mode === 'fails') throw new Error('the custody service is not running');
            return NO_CUSTODY;
          },
          change: async () => {
            broken = true;
            return 'cancelled';
          },
        });
        if (mode === 'status-fails') {
          const read = b.port.status!;
          port.status = async () => {
            if (broken) throw new Error('the backend is busy');
            return read();
          };
        }
        return port;
      }

      it('stays on the first run when the step is cancelled and everything reads again', async () => {
        setPorts({ identity: cancellable('reads') });
        const { identity } = mount();
        await flush();
        await flush();
        expect(identity.needsFirstRun()).toBe(true);
        expect(await identity.restoreIdentity()).toBe('cancelled');
        await flush();
        expect(identity.needsFirstRun()).toBe(true);
      });

      it('stays on the first run, with the reason, when the custody read fails after the step is cancelled', async () => {
        setPorts({ identity: cancellable('fails') });
        const { identity } = mount();
        await flush();
        await flush();
        expect(identity.needsFirstRun()).toBe(true);
        expect(await identity.restoreIdentity()).toBe('cancelled');
        await flush();
        expect(identity.custody()).toBeNull();
        expect(identity.needsFirstRun()).toBe(true);
        expect(identity.error()).toContain('the custody service is not running');
      });

      it('stays on the first run while the identity cannot be read, and goes once it is read and there is one', async () => {
        const b = backend({ did: null, events: [], devices: [] });
        let down = true;
        const port = signing(b.port, {
          custody: async () => {
            if (down) throw new Error('the custody service is not running');
            return { ...NO_CUSTODY, did: DID, holdsMaster: true };
          },
          change: async () => 'cancelled',
        });
        setPorts({ identity: port });
        const { identity } = mount();
        await flush();
        await flush();
        expect(identity.needsFirstRun()).toBe(true);
        down = false;
        b.state.did = DID;
        await identity.refresh();
        await flush();
        expect(identity.needsFirstRun()).toBe(false);
      });

      it('stays on the first run when the status cannot be read after the step is cancelled', async () => {
        setPorts({ identity: cancellable('status-fails') });
        const { identity } = mount();
        await flush();
        await flush();
        expect(await identity.restoreIdentity()).toBe('cancelled');
        await flush();
        expect(identity.needsFirstRun()).toBe(true);
      });

      it('lets the explicit guest choice through, with the custody unreadable', async () => {
        setPorts({ identity: cancellable('fails') });
        const { identity } = mount();
        await flush();
        await flush();
        await identity.restoreIdentity();
        identity.startWithoutIdentity();
        expect(identity.needsFirstRun()).toBe(false);
      });

      describe('while who this computer speaks for is unknown', () => {
        /** A port whose custody and status reads fail while `down.custody` / `down.status` hold. */
        function flaky(state: { did: string | null }) {
          const b = backend({ did: state.did, events: [], devices: [] });
          const down = { custody: false, status: false };
          const changes: IdentityChange[] = [];
          const read = b.port.status!;
          const port = signing(b.port, {
            custody: async () => {
              if (down.custody) throw new Error('the custody service is not running');
              return { ...NO_CUSTODY, did: state.did, holdsMaster: false };
            },
            change: async (change) => {
              changes.push(change);
              return 'done';
            },
          });
          port.status = async () => {
            if (down.status) throw new Error('the backend is busy');
            return read();
          };
          return { port, down, changes, b };
        }

        it("keeps the question, says the custody read's reason in changeBlocked and refuses every change", async () => {
          const f = flaky({ did: null });
          f.down.custody = true;
          setPorts({ identity: f.port });
          const { identity } = mount();
          await flush();
          await flush();
          expect(identity.needsFirstRun()).toBe(true);
          expect(identity.identityUnknown()).toBe(true);
          expect(identity.changeBlocked()).toBe("Couldn't read your identity: the custody service is not running");
          expect(identity.canChange()).toBe(false);
          expect(await identity.makeIdentity()).toBe('failed');
          expect(await identity.linkToDevice()).toBe('failed');
          expect(await identity.restoreIdentity()).toBe('failed');
          expect(f.changes).toEqual([]);
        });

        it("says the status read's reason when only the status cannot be read", async () => {
          const f = flaky({ did: null });
          f.down.status = true;
          setPorts({ identity: f.port });
          const { identity } = mount();
          await flush();
          await flush();
          expect(identity.statusLoaded()).toBe(false);
          expect(identity.needsFirstRun()).toBe(true);
          expect(identity.identityUnknown()).toBe(true);
          expect(identity.changeBlocked()).toBe('the backend is busy');
          expect(await identity.makeIdentity()).toBe('failed');
          expect(f.changes).toEqual([]);
        });

        it('says "Reading your identity…" while the first read is in flight, nothing opens, and the question waits for the answer', async () => {
          const f = flaky({ did: null });
          let release!: () => void;
          const held = new Promise<void>((resolve) => (release = resolve));
          const read = f.port.status!;
          f.port.status = async () => {
            await held;
            return read();
          };
          setPorts({ identity: f.port });
          const { identity } = mount();
          await flush();
          expect(identity.identityUnknown()).toBe(true);
          expect(identity.changeBlocked()).toBe('Reading your identity…');
          // Every session starts here: the question would cover the window of a person who has an identity.
          expect(identity.needsFirstRun()).toBe(false);
          expect(await identity.makeIdentity()).toBe('failed');
          expect(f.changes).toEqual([]);
          release();
          await flush();
          await flush();
          expect(identity.identityUnknown()).toBe(false);
          expect(identity.changeBlocked()).toBe('');
          expect(identity.needsFirstRun()).toBe(true);
        });

        it('is lifted by `refresh` once the reads succeed', async () => {
          const f = flaky({ did: null });
          f.down.custody = true;
          f.down.status = true;
          setPorts({ identity: f.port });
          const { identity } = mount();
          await flush();
          await flush();
          expect(identity.identityUnknown()).toBe(true);
          f.down.custody = false;
          f.down.status = false;
          await identity.refresh();
          await flush();
          expect(identity.identityUnknown()).toBe(false);
          expect(identity.changeBlocked()).toBe('');
          expect(identity.canChange()).toBe(true);
          expect(identity.needsFirstRun()).toBe(true);
          expect(await identity.makeIdentity()).toBe('done');
          expect(f.changes).toEqual([{ kind: 'create' }]);
        });

        it('never runs a door on a linked computer whose status read failed first, and has no question once read', async () => {
          const f = flaky({ did: DID });
          f.down.status = true;
          setPorts({ identity: f.port });
          const { identity } = mount();
          await flush();
          await flush();
          expect(identity.did()).toBe('');
          expect(identity.needsFirstRun()).toBe(true);
          expect(await identity.makeIdentity()).toBe('failed');
          expect(f.changes).toEqual([]);
          f.down.status = false;
          await identity.refresh();
          await flush();
          expect(identity.did()).toBe(DID);
          expect(identity.needsFirstRun()).toBe(false);
          expect(identity.identityUnknown()).toBe(false);
          expect(f.changes).toEqual([]);
        });

        it('refuses every change when a later status read fails, though the status read before is kept', async () => {
          const f = flaky({ did: null });
          setPorts({ identity: f.port });
          const { identity } = mount();
          await flush();
          await flush();
          expect(identity.canChange()).toBe(true);
          f.down.status = true;
          await identity.refresh();
          await flush();
          expect(identity.statusLoaded()).toBe(true);
          expect(identity.identityUnknown()).toBe(true);
          expect(identity.changeBlocked()).toBe('the backend is busy');
          expect(await identity.makeIdentity()).toBe('failed');
          expect(f.changes).toEqual([]);
        });

        it('keeps the newer custody answer when an older "Try again" fails after it', async () => {
          const f = flaky({ did: null });
          f.down.custody = true;
          setPorts({ identity: f.port });
          const { identity } = mount();
          await flush();
          await flush();
          expect(identity.identityUnknown()).toBe(true);
          const custody = f.port.custody!;
          let failOlder!: () => void;
          const older = new Promise<never>((_, reject) => (failOlder = () => reject(new Error('timed out'))));
          f.port.custody = () => older;
          const first = identity.refresh();
          f.down.custody = false;
          f.port.custody = custody;
          await identity.refresh();
          await flush();
          expect(identity.identityUnknown()).toBe(false);
          failOlder();
          await first;
          await flush();
          expect(identity.identityUnknown()).toBe(false);
          expect(identity.changeBlocked()).toBe('');
        });

        it("keeps the custody service's own reason first when it blocks a change that is known", async () => {
          const b = backend({ did: null, events: [], devices: [] });
          const port = signing(b.port, {
            custody: async () => ({ ...NO_CUSTODY, blocked: 'Nowhere to publish yet.' }),
            change: async () => 'done',
          });
          setPorts({ identity: port });
          const { identity } = mount();
          await flush();
          await flush();
          expect(identity.identityUnknown()).toBe(false);
          expect(identity.changeBlocked()).toBe('Nowhere to publish yet.');
        });
      });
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
        ['Unnamed device', true],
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
        status: 'Removed',
      });
      expect(identity.keyLog()[0].title).toBe('Locked out d2');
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
        status: 'Removed',
        canUnlink: false,
        canRevoke: true,
      });
      expect(identity.keyLog()[0].title).toBe('Removed d2');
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

    it('unlink asks for that key and the device reads Unlinked', async () => {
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
        status: 'Removed',
      });
      expect(identity.keyLog()[0].title).toBe('Removed d2');
    });

    describe('unlinking this computer', () => {
      const named = (d2Master: 'yes' | 'no' | 'offered') => [
        { keyId: 'd1', name: '', kind: 'desktop-app', holdsMaster: 'yes' as const },
        { keyId: 'd2', name: '', kind: 'server', holdsMaster: d2Master },
      ];
      /**
       * This computer's own port: no master key needed, `unlinkSelf` answered by the backend. The
       * custody service proves another copy (`anotherCopy`) when the record says `d2` keeps the key,
       * unless the test says otherwise.
       */
      function setup(holds: boolean, d2Master: 'yes' | 'no' | 'offered' = 'no', anotherCopy = d2Master === 'yes') {
        const b = backend({ did: DID, events: [incept, add], devices });
        const c = custody(b.port, () => {}, holds);
        const view = c.identity.custody!;
        c.identity.custody = async () => ({
          ...(await view()),
          holdsMaster: holds,
          devices: named(d2Master),
          anotherCopy,
        });
        setPorts({ identity: c.identity });
        return { b, c, ...mount() };
      }

      it('confirms in the app first: no custody window, no call, until the person agrees', async () => {
        const { b, c, devices: deviceStore } = setup(false);
        await flush();
        await flush();
        expect(deviceStore.canManage()).toBe(false);
        expect(deviceStore.devices().map((d) => [d.keyId, d.thisDevice, d.canUnlink])).toEqual([
          ['d1', true, true],
          ['d2', false, true],
        ]);
        expect(deviceStore.confirmingUnlink()).toBe(false);
        expect(await deviceStore.unlink('d1')).toBe('cancelled');
        expect(deviceStore.confirmingUnlink()).toBe(true);
        expect(c.changes).toEqual([]);
        expect(b.calls).not.toContain('unlinkSelf');
        deviceStore.cancelUnlink();
        expect(deviceStore.confirmingUnlink()).toBe(false);
        expect(b.calls).not.toContain('unlinkSelf');
      });

      it('calls the port on confirm, with no custody window, then reads the status again, which shows no identity here', async () => {
        const { b, c, identity, devices: deviceStore } = setup(false);
        await flush();
        await flush();
        await deviceStore.unlink('d1');
        const reads = b.calls.filter((call) => call === 'status').length;
        expect(await deviceStore.unlinkThisComputer()).toBe('done');
        await flush();
        expect(b.calls.filter((call) => call === 'unlinkSelf')).toHaveLength(1);
        expect(c.changes).toEqual([]);
        expect(deviceStore.confirmingUnlink()).toBe(false);
        expect(b.calls.filter((call) => call === 'status').length).toBeGreaterThan(reads);
        expect(identity.did()).toBe('');
        expect(identity.keyId()).toBe('');
        expect(deviceStore.devices()).toEqual([]);
        expect(deviceStore.error()).toBe('');
      });

      it("reads the session's own agent again, so the shell holds the new DID and not the retired one", async () => {
        const { devices: deviceStore } = setup(false);
        await flush();
        await flush();
        expect(me().did).toBe(RETIRED_DID);
        await deviceStore.unlink('d1');
        expect(await deviceStore.unlinkThisComputer()).toBe('done');
        expect(me().did).toBe(NEW_DID);
      });

      it('warns that no master key is left when this computer keeps it and no other active device does', async () => {
        const { devices: deviceStore } = setup(true, 'no');
        await flush();
        await flush();
        expect(deviceStore.unlinkLeavesNoMaster()).toBe(true);
      });

      // The record says `offered` from the send until the other device accepts, and goes on saying it
      // after an unaccepted offer expires: either way that device may hold nothing.
      it.each(['is still waiting to be accepted', 'expired unaccepted'])(
        'warns when the master key sent to the other device %s',
        async () => {
          const { devices: deviceStore } = setup(true, 'offered');
          await flush();
          await flush();
          expect(deviceStore.unlinkLeavesNoMaster()).toBe(true);
        },
      );

      it.each([
        ['another device keeps it', true, 'yes'],
        ['this computer does not keep it', false, 'no'],
      ] as const)('does not warn about the master key when %s', async (_why, holds, d2) => {
        const { devices: deviceStore } = setup(holds, d2);
        await flush();
        await flush();
        expect(deviceStore.unlinkLeavesNoMaster()).toBe(false);
      });

      // The record's `holdsMaster` is any linked device's to write: a device in the wrong hands can say it
      // keeps the key. Only the custody service's proven count (record, holder fact, key log) stops the
      // warning; it also leaves out a device that is unlinked or revoked.
      it('warns when the record says another device keeps the master key but the custody service cannot prove it', async () => {
        const { devices: deviceStore } = setup(true, 'yes', false);
        await flush();
        await flush();
        expect(deviceStore.unlinkLeavesNoMaster()).toBe(true);
      });

      it('says why the executor refused, in the error slot, and stays linked', async () => {
        const { b, identity, devices: deviceStore } = setup(false);
        b.state.refuse = new Error('This computer is already unlinked.');
        await flush();
        await flush();
        await deviceStore.unlink('d1');
        expect(await deviceStore.unlinkThisComputer()).toBe('failed');
        expect(deviceStore.error()).toBe('This computer is already unlinked.');
        expect(deviceStore.confirmingUnlink()).toBe(false);
        expect(identity.did()).toBe(DID);
        expect(me().did).toBe(RETIRED_DID);
      });

      it('says an unlink with no definite answer may have happened, reads the status again, and can be tried again', async () => {
        const { b, identity, devices: deviceStore } = setup(false);
        b.state.refuse = new UnlinkUncertainError('This computer may already be unlinked. Check again, or try again.');
        await flush();
        await flush();
        await deviceStore.unlink('d1');
        const reads = b.calls.filter((call) => call === 'status').length;
        expect(await deviceStore.unlinkThisComputer()).toBe('uncertain');
        expect(deviceStore.error()).toBe('This computer may already be unlinked. Check again, or try again.');
        expect(b.calls.filter((call) => call === 'status').length).toBeGreaterThan(reads);
        expect(deviceStore.unlinking()).toBe(false);
        // The status still lists this computer: the row offers the unlink again.
        expect(identity.did()).toBe(DID);
        expect(deviceStore.devices().find((d) => d.thisDevice)?.canUnlink).toBe(true);
        await deviceStore.unlink('d1');
        expect(deviceStore.confirmingUnlink()).toBe(true);
        b.state.refuse = undefined;
        expect(await deviceStore.unlinkThisComputer()).toBe('done');
        expect(b.calls.filter((call) => call === 'unlinkSelf')).toHaveLength(2);
      });

      it('is done, and says so, when only deleting the master key failed after the unlink', async () => {
        const { b, c, identity, devices: deviceStore } = setup(true);
        const view = c.identity.custody!;
        let left = false;
        c.identity.custody = async () => ({ ...(await view()), masterLeft: left });
        c.identity.unlinkSelf = async () => {
          b.state.did = null;
          left = true;
          throw new MasterKeptError("This computer is unlinked, but its master key couldn't be deleted.");
        };
        await flush();
        await flush();
        await deviceStore.unlink('d1');
        expect(await deviceStore.unlinkThisComputer()).toBe('done');
        await flush();
        expect(identity.did()).toBe('');
        expect(deviceStore.masterLeft()).toBe(true);
        expect(deviceStore.error()).toBe("This computer is unlinked, but its master key couldn't be deleted.");
      });

      it('frees the device buttons when reading again after the unlink throws', async () => {
        const { devices: deviceStore } = setup(false);
        await flush();
        await flush();
        await deviceStore.unlink('d1');
        refreshMeFails = new Error('the agent could not be read');
        await expect(deviceStore.unlinkThisComputer()).rejects.toThrow('the agent could not be read');
        expect(deviceStore.unlinking()).toBe(false);
        expect(deviceStore.confirmingUnlink()).toBe(false);
      });

      describe('while the unlink is in flight', () => {
        function inFlight() {
          const s = setup(false);
          let release!: () => void;
          s.b.state.gate = new Promise<void>((resolve) => (release = resolve));
          return { ...s, release };
        }

        it('sends one call for a repeated confirm, and keeps the confirm up until it settles', async () => {
          const { b, devices: deviceStore, release } = inFlight();
          await flush();
          await flush();
          await deviceStore.unlink('d1');
          const first = deviceStore.unlinkThisComputer();
          expect(deviceStore.unlinking()).toBe(true);
          expect(deviceStore.confirmingUnlink()).toBe(true);
          expect(await deviceStore.unlinkThisComputer()).toBe('cancelled');
          await flush();
          expect(b.calls.filter((call) => call === 'unlinkSelf')).toHaveLength(1);
          release();
          expect(await first).toBe('done');
          expect(deviceStore.unlinking()).toBe(false);
          expect(deviceStore.confirmingUnlink()).toBe(false);
          expect(b.calls.filter((call) => call === 'unlinkSelf')).toHaveLength(1);
        });

        it('opens no identity step (rotate the master key, restore, remove it) until it settles', async () => {
          const { devices: deviceStore, release } = inFlight();
          await flush();
          await flush();
          await deviceStore.unlink('d1');
          const first = deviceStore.unlinkThisComputer();
          expect(await deviceStore.rotateMaster()).toBe('cancelled');
          expect(await deviceStore.restore()).toBe('cancelled');
          expect(await deviceStore.removeMaster()).toBe('cancelled');
          release();
          expect(await first).toBe('done');
        });

        it('cannot be raised again, and cancelling after the submit does nothing', async () => {
          const { b, devices: deviceStore, release } = inFlight();
          await flush();
          await flush();
          await deviceStore.unlink('d1');
          const first = deviceStore.unlinkThisComputer();
          deviceStore.cancelUnlink();
          expect(deviceStore.confirmingUnlink()).toBe(true);
          expect(await deviceStore.unlink('d1')).toBe('cancelled');
          expect(deviceStore.confirmingUnlink()).toBe(true);
          release();
          await first;
          expect(b.calls.filter((call) => call === 'unlinkSelf')).toHaveLength(1);
        });
      });
    });

    describe('what waits for the person', () => {
      /** A computer whose custody view is `waiting`, with a recorded delete of the left master key. */
      function waiting(view: Partial<IdentityCustodyView>, fails: Error[] = []) {
        const b = backend({ did: null, events: [], devices: [] });
        const c = custody(b.port, () => {});
        let state = { ...NO_CUSTODY, ...view };
        const deletes: number[] = [];
        c.identity.custody = async () => state;
        c.identity.forgetUnlinked = async () => {
          deletes.push(deletes.length);
          await flush();
          const failure = fails.shift();
          if (failure) throw failure;
          state = { ...state, masterLeft: false };
        };
        setPorts({ identity: c.identity });
        return { c, deletes, ...mount() };
      }

      it('says an identity made here is not published, and finishes it only when asked', async () => {
        const { c, identity } = waiting({ pending: DID, holdsMaster: true });
        await flush();
        await flush();
        expect(identity.pending()).toBe(true);
        await identity.refresh();
        expect(c.changes).toEqual([]);
        await identity.makeIdentity();
        expect(c.changes).toEqual([{ kind: 'create' }]);
      });

      it('says a master key was not sent, and sends it only when asked', async () => {
        const { c, devices: deviceStore } = waiting({ unsent: true });
        await flush();
        await flush();
        expect(deviceStore.masterUnsent()).toBe(true);
        await deviceStore.refresh();
        expect(c.changes).toEqual([]);
        expect(await deviceStore.sendMaster()).toBe('done');
        expect(c.changes).toEqual([{ kind: 'retry-send' }]);
      });

      it('deletes a master key left behind when asked, once for a repeated press, and reads again', async () => {
        const { c, deletes, devices: deviceStore } = waiting({ masterLeft: true });
        await flush();
        await flush();
        expect(deviceStore.masterLeft()).toBe(true);
        expect(deletes).toHaveLength(0);
        const first = deviceStore.deleteMasterKey();
        expect(deviceStore.deletingMaster()).toBe(true);
        expect(await deviceStore.deleteMasterKey()).toBe('cancelled');
        expect(await first).toBe('done');
        expect(deletes).toHaveLength(1);
        expect(deviceStore.deletingMaster()).toBe(false);
        expect(deviceStore.masterLeft()).toBe(false);
        expect(c.changes).toEqual([]);
      });

      it('says why the delete failed, and keeps offering it', async () => {
        const { devices: deviceStore } = waiting({ masterLeft: true }, [
          new Error("The master key couldn't be deleted. Try again."),
        ]);
        await flush();
        await flush();
        expect(await deviceStore.deleteMasterKey()).toBe('failed');
        expect(deviceStore.error()).toBe("The master key couldn't be deleted. Try again.");
        expect(deviceStore.masterLeft()).toBe(true);
        expect(deviceStore.deletingMaster()).toBe(false);
        expect(await deviceStore.deleteMasterKey()).toBe('done');
        expect(deviceStore.error()).toBe('');
      });
    });

    it('reads this computer unlinked from the status, as it reads it revoked, and offers no master key request then', async () => {
      const b = backend({ did: DID, events: [incept, add], devices });
      const linked = b.port.status!;
      b.port.status = async () => ({ ...(await linked()), unlinked: 2 });
      setPorts({ identity: custody(b.port, () => {}, false).identity });
      const { identity, devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(identity.thisDeviceUnlinked()).toBe(true);
      expect(identity.thisDeviceRevoked()).toBe(false);
      expect(deviceStore.canAskMaster()).toBe(false);
    });

    it('unlinking another device leaves this computer linked', async () => {
      const b = backend({ did: DID, events: [incept, add], devices });
      const c = custody(b.port, () => {}, true);
      setPorts({ identity: c.identity });
      const { identity, devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(await deviceStore.unlink('d2')).toBe('done');
      await flush();
      await flush();
      expect(identity.did()).toBe(DID);
      expect(identity.keyId()).toBe('d1');
    });

    it('offers a cloud device only with the master key here and a backend that can sign in to a host', async () => {
      const b = backend({ did: DID, events: [incept], devices: [devices[1]] });
      setPorts({ identity: custody(b.port, () => {}, true).identity });
      let stores = mount();
      await flush();
      await flush();
      // The master key is here, the backend cannot sign in to a host.
      expect(stores.devices.canManage()).toBe(true);
      expect(stores.devices.canAddCloudDevice()).toBe(false);

      setCloudDevice(true);
      expect(stores.devices.canAddCloudDevice()).toBe(true);

      // A backend that can, with no master key here.
      setPorts({ identity: custody(b.port, () => {}, false).identity });
      stores = mount();
      await flush();
      await flush();
      expect(stores.devices.canAddCloudDevice()).toBe(false);
    });

    it('adds Coasys cloud when no address is typed, and the host at the address when one is', async () => {
      setCloudDevice(true);
      const c = custody(backend({ did: DID, events: [incept], devices: [devices[1]] }).port, () => {}, true);
      setPorts({ identity: c.identity });
      const { devices: deviceStore } = mount();
      await flush();
      await deviceStore.addCloudDevice();
      await deviceStore.addCloudDevice('  cloud.example.org ');
      expect(c.changes).toEqual([
        { kind: 'add-cloud-device', host: { kind: 'coasys' } },
        { kind: 'add-cloud-device', host: { kind: 'address', url: 'cloud.example.org' } },
      ]);
    });

    it('names each device from the private record, says who keeps the master key, and lists requests', async () => {
      const b = backend({ did: DID, events: [incept, add], devices });
      const state: IdentityCustodyView = {
        ...NO_CUSTODY,
        did: DID,
        holdsMaster: true,
        unlock: 'os',
        devices: [
          { keyId: 'd1', name: 'Desktop', kind: 'desktop-app', holdsMaster: 'yes' },
          { keyId: 'd2', name: 'Laptop', kind: 'desktop-app', holdsMaster: 'offered' },
        ],
        requests: [{ id: 'r1', kind: 'send-master', by: 'd2', keyIds: [], expires: 99 }],
      };
      const changes: IdentityChange[] = [];
      setPorts({
        identity: signing(b.port, {
          custody: async () => state,
          async change(change) {
            changes.push(change);
            return 'done';
          },
        }),
      });
      const { devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(deviceStore.devices().map((d) => [d.label, d.master])).toEqual([
        ['Desktop', 'Has master key'],
        ['Laptop', 'Master key sent'],
      ]);
      expect(deviceStore.requests()).toEqual([
        {
          id: 'r1',
          kind: 'send-master',
          title: 'Laptop asks for the master key',
          detail: 'It could then add and remove devices.',
        },
      ]);
      expect(deviceStore.canAskMaster()).toBe(false);

      await deviceStore.answerRequest('r1');
      await deviceStore.rename('d2');
      await deviceStore.scanDevice();
      expect(changes).toEqual([
        { kind: 'answer-request', id: 'r1' },
        { kind: 'rename', keyId: 'd2' },
        { kind: 'scan-device' },
      ]);
    });

    it('on a linked device without the master key: no requests, ask for the key, and take it once sent', async () => {
      const b = backend({ did: DID, events: [incept, add], devices });
      let state: IdentityCustodyView = {
        ...NO_CUSTODY,
        did: null,
        unlock: 'os',
        // Requests are the holder's to answer; a device without the key does not list them.
        requests: [{ id: 'r1', kind: 'send-master', by: 'd2', keyIds: [], expires: 99 }],
      };
      const changes: IdentityChange[] = [];
      setPorts({
        identity: signing(b.port, {
          custody: async () => state,
          async change(change) {
            changes.push(change);
            if (change.kind === 'ask-master') state = { ...state, masterWaiting: true };
            if (change.kind === 'take-master') state = { ...state, did: DID, holdsMaster: true, masterWaiting: false };
            return 'done';
          },
        }),
      });
      const { devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(deviceStore.canManage()).toBe(false);
      expect(deviceStore.requests()).toEqual([]);
      expect(deviceStore.canShowCode()).toBe(false);
      expect(deviceStore.canAskMaster()).toBe(true);

      await deviceStore.askMaster();
      expect(deviceStore.masterWaiting()).toBe(true);
      expect(deviceStore.canAskMaster()).toBe(false);
      await deviceStore.takeMaster();
      expect(changes).toEqual([{ kind: 'ask-master' }, { kind: 'take-master' }]);
      expect(deviceStore.masterWaiting()).toBe(false);
      expect(deviceStore.canManage()).toBe(true);
      expect(deviceStore.requests().map((r) => r.id)).toEqual(['r1']);
    });

    it('a device list still owed is its own step, not "Accept master key"', async () => {
      const b = backend({ did: DID, events: [incept, add], devices });
      let state: IdentityCustodyView = { ...NO_CUSTODY, did: DID, holdsMaster: true, unlock: 'os', recordOwed: true };
      const changes: { kind: string }[] = [];
      setPorts({
        identity: signing(b.port, {
          custody: async () => state,
          async change(change) {
            changes.push(change);
            if (change.kind === 'take-master') state = { ...state, recordOwed: false };
            return 'done';
          },
        }),
      });
      const { devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(deviceStore.recordOwed()).toBe(true);
      expect(deviceStore.masterWaiting()).toBe(false);

      await deviceStore.takeMaster();
      await flush();
      expect(changes.map((c) => c.kind)).toContain('take-master');
      expect(deviceStore.recordOwed()).toBe(false);
    });

    it('a key waiting and a mark owed together offer only the waiting key, whose take makes the mark', async () => {
      const b = backend({ did: DID, events: [incept, add], devices });
      const state: IdentityCustodyView = {
        ...NO_CUSTODY,
        did: DID,
        holdsMaster: true,
        unlock: 'os',
        masterWaiting: true,
        recordOwed: true,
      };
      setPorts({ identity: signing(b.port, { custody: async () => state, change: async () => 'done' }) });
      const { devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(deviceStore.masterWaiting()).toBe(true);
      expect(deviceStore.recordOwed()).toBe(false);
    });

    it('on a phone, a mark still owed is its own step ("Finish setting up this phone"), not "Accept master key"', async () => {
      const phone = { keyId: 'd2', kind: 'phone-app', form: 'phone' } as const;
      const b = backend({ did: DID, events: [incept, add], devices });
      let state: IdentityCustodyView = {
        ...NO_CUSTODY,
        did: DID,
        holdsMaster: true,
        unlock: 'os',
        thisDevice: phone,
        recordOwed: true,
      };
      const changes: { kind: string }[] = [];
      setPorts({
        identity: signing(b.port, {
          custody: async () => state,
          async change(change) {
            changes.push(change);
            if (change.kind === 'take-master') state = { ...state, recordOwed: false };
            return 'done';
          },
        }),
      });
      const { devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(deviceStore.deviceNoun()).toBe('phone');
      expect(deviceStore.recordOwed()).toBe(true);
      expect(deviceStore.masterWaiting()).toBe(false);

      await deviceStore.takeMaster();
      await flush();
      expect(changes.map((c) => c.kind)).toEqual(['take-master']);
      expect(deviceStore.recordOwed()).toBe(false);
      expect(deviceStore.masterWaiting()).toBe(false);
    });

    it('on a computer that lost its enc key: says so, offers no master key step, and claims no names', async () => {
      const b = backend({ did: DID, events: [incept, add], devices });
      const state: IdentityCustodyView = {
        ...NO_CUSTODY,
        did: DID,
        unlock: 'os',
        // Neither can open here; a stale record or a waiting master key must not be offered as if it could.
        devices: [{ keyId: 'd2', name: 'Laptop', kind: 'desktop-app', holdsMaster: 'yes' }],
        masterWaiting: true,
        encMismatch: true,
      };
      setPorts({
        identity: signing(b.port, { custody: async () => state, change: async () => 'done' }),
      });
      const { devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(deviceStore.encMismatch()).toBe(true);
      expect(deviceStore.masterWaiting()).toBe(false);
      expect(deviceStore.canAskMaster()).toBe(false);
      expect(deviceStore.devices().map((d) => [d.label, d.master])).toEqual([
        ['This computer', ''],
        ['Unnamed device', ''],
      ]);
    });

    it('on a computer that lost its enc key: still warns of a revoked holder from the key log, and offers the words', async () => {
      const revokedD2 = devices.map((d) => (d.keyId === 'd2' ? { ...d, revokedSeq: 2 } : d));
      const revoke = { seq: 2, op: 'revoke', hash: 'QmHash2', added: [], unlinked: [], revoked: ['d2'] };
      const b = backend({ did: DID, events: [incept, add, revoke], devices: revokedD2 });
      const state: IdentityCustodyView = {
        ...NO_CUSTODY,
        did: DID,
        unlock: 'os',
        // The record's word that d2 took the master key cannot be read here; the key log's can.
        devices: [{ keyId: 'd2', name: 'Laptop', kind: 'desktop-app', holdsMaster: 'yes' }],
        endedHolders: ['d2'],
        encMismatch: true,
      };
      setPorts({ identity: signing(b.port, { custody: async () => state, change: async () => 'done' }) });
      const { devices: deviceStore } = mount();
      await flush();
      await flush();
      const d2 = deviceStore.devices().find((d) => d.keyId === 'd2')!;
      expect(d2.label).toBe('Unnamed device');
      expect(d2.master).toBe('May still have your master key. Replace your master key to lock this device out.');
      expect(d2.rotateMaster).toBe(true);
      // The words sign a rotation, and the new key is kept here: nothing sent to this computer is needed.
      expect(deviceStore.canRotateMaster()).toBe(true);
      expect(deviceStore.canAskMaster()).toBe(false);
    });

    it('offers "Show code" on a computer of no identity, and reads the identity once it joined', async () => {
      const b = backend({ did: null, events: [], devices: [] });
      const changes: IdentityChange[] = [];
      setPorts({
        identity: signing(b.port, {
          custody: async () => ({ ...NO_CUSTODY, unlock: 'os' }),
          async change(change) {
            changes.push(change);
            b.state.did = DID;
            b.state.events = [incept, add];
            b.state.devices = devices;
            return 'done';
          },
        }),
      });
      const { identity, devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(deviceStore.canShowCode()).toBe(true);
      expect(await deviceStore.showCode()).toBe('done');
      await flush();
      expect(changes).toEqual([{ kind: 'show-code' }]);
      expect(identity.did()).toBe(DID);
      expect(deviceStore.canShowCode()).toBe(false);
    });

    it('offers "Restore with recovery phrase" beside "Show code", and reads the identity it restored', async () => {
      const b = backend({ did: null, events: [], devices: [] });
      const changes: IdentityChange[] = [];
      let state: IdentityCustodyView = { ...NO_CUSTODY, unlock: 'os' };
      setPorts({
        identity: signing(b.port, {
          custody: async () => state,
          async change(change) {
            changes.push(change);
            b.state.did = DID;
            b.state.events = [incept, add];
            b.state.devices = devices;
            state = { ...state, did: DID, holdsMaster: true };
            return 'done';
          },
        }),
      });
      const { identity, devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(deviceStore.canRestore()).toBe(true);
      expect(deviceStore.canShowCode()).toBe(true);
      // Nothing to rotate or remove before there is an identity here.
      expect(deviceStore.canRotateMaster()).toBe(false);
      expect(deviceStore.canRemoveMaster()).toBe(false);
      expect(await deviceStore.restore()).toBe('done');
      await flush();
      expect(changes).toEqual([{ kind: 'restore' }]);
      expect(identity.did()).toBe(DID);
      expect(deviceStore.canRestore()).toBe(false);
      // The only copy of the master key is here: sign out does not offer to remove it.
      expect(deviceStore.canRemoveMaster()).toBe(false);
    });

    it('offers to remove the master key on sign out only where another active device keeps it', async () => {
      const b = backend({ did: DID, events: [incept, add], devices });
      let laptop: DeviceNameView['holdsMaster'] = 'offered';
      setPorts({
        identity: signing(b.port, {
          custody: async () => ({
            ...NO_CUSTODY,
            did: DID,
            holdsMaster: true,
            unlock: 'os',
            devices: [{ keyId: 'd2', name: 'Laptop', kind: 'desktop-app', holdsMaster: laptop }],
          }),
          change: async () => 'done',
        }),
      });
      const { identity, devices: deviceStore } = mount();
      await flush();
      await flush();
      // Sent and not yet taken: this is still the only copy the custody service counts.
      expect(deviceStore.canRemoveMaster()).toBe(false);
      laptop = 'yes';
      await identity.refresh();
      expect(deviceStore.canRemoveMaster()).toBe(true);
      // A holder that is no longer linked keeps no copy the identity can use.
      b.state.devices = devices.map((d) => (d.keyId === 'd2' ? { ...d, unlinkedSeq: 2 } : d));
      await deviceStore.refresh();
      await identity.refresh();
      expect(deviceStore.canRemoveMaster()).toBe(false);
    });

    it('offers no words without a custody service to take them', async () => {
      setPorts({ identity: backend({ did: null, events: [], devices: [] }).port });
      const { devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(deviceStore.canRestore()).toBe(false);
      expect(deviceStore.canRotateMaster()).toBe(false);
    });

    it('rotates the master key on a device that does not keep it, and the revoked holder stops warning', async () => {
      const revokedD2 = devices.map((d) => (d.keyId === 'd2' ? { ...d, revokedSeq: 2 } : d));
      const revoke = { seq: 2, op: 'revoke', hash: 'QmHash2', added: [], unlinked: [], revoked: ['d2'] };
      const b = backend({ did: DID, events: [incept, add, revoke], devices: revokedD2 });
      let state: IdentityCustodyView = { ...NO_CUSTODY, did: DID, unlock: 'os', endedHolders: ['d2'] };
      const changes: IdentityChange[] = [];
      setPorts({
        identity: signing(b.port, {
          custody: async () => state,
          async change(change) {
            changes.push(change);
            if (change.kind === 'rotate-master') {
              b.state.events = [
                ...b.state.events,
                { seq: 3, op: 'rotate', hash: 'QmHash3', added: [], unlinked: [], revoked: [] },
              ];
              // The record may still list the old holder: the rotation, not the record, settles it.
              state = {
                ...state,
                holdsMaster: true,
                endedHolders: [],
                devices: [{ keyId: 'd2', name: 'Laptop', kind: 'desktop-app', holdsMaster: 'yes' }],
              };
            }
            if (change.kind === 'remove-master') state = { ...state, holdsMaster: false };
            return 'done';
          },
        }),
      });
      const { devices: deviceStore } = mount();
      await flush();
      await flush();
      const d2 = () => deviceStore.devices().find((d) => d.keyId === 'd2')!;
      expect(d2().master).toContain('Replace your master key to lock this device out');
      expect(d2().rotateMaster).toBe(true);
      // Not keeping the master key is the point: the lost device kept it.
      expect(deviceStore.canManage()).toBe(false);
      expect(deviceStore.canRotateMaster()).toBe(true);
      expect(deviceStore.canRemoveMaster()).toBe(false);

      expect(await deviceStore.rotateMaster()).toBe('done');
      await flush();
      await flush();
      expect(d2()).toMatchObject({ master: '', rotateMaster: false });
      // The revoked laptop keeps no copy the identity can use, so the new key here is the only one.
      expect(deviceStore.canRemoveMaster()).toBe(false);
      expect(await deviceStore.removeMaster()).toBe('done');
      await flush();
      expect(changes).toEqual([{ kind: 'rotate-master' }, { kind: 'remove-master' }]);
    });

    it('adds a bot in the identity window, and lists its key marked as a bot', async () => {
      const botKey: DeviceKeyView = {
        keyId: 'd3',
        sign: 'z6MkBot',
        author: 'did:key:z6MkBot',
        thisDevice: false,
        addedSeq: 2,
        unlinkedSeq: null,
        revokedSeq: null,
        bot: true,
      };
      const { port } = backend({ did: DID, events: [incept, add], devices: [...devices, botKey] });
      const { identity, changes } = custody(port, () => {}, true);
      setPorts({ identity });
      const { devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(deviceStore.devices().map((d) => [d.keyId, d.bot])).toEqual([
        ['d1', false],
        ['d2', false],
        ['d3', true],
      ]);

      expect(await deviceStore.addBot()).toBe('done');
      expect(changes).toEqual([{ kind: 'add-bot' }]);
    });

    it('on a phone, marks the phone’s key and not the key of the computer it reaches', async () => {
      // The backend is the computer's (d1, which it marks as its own); the phone's custody is d2.
      const b = backend({ did: DID, events: [incept, add], devices });
      const state: IdentityCustodyView = {
        ...NO_CUSTODY,
        did: DID,
        holdsMaster: true,
        unlock: 'os',
        devices: [{ keyId: 'd1', name: 'Desktop', kind: 'desktop-app', holdsMaster: 'no' }],
        requests: [{ id: 'r1', kind: 'confirm-revoke', by: 'd1', keyIds: ['d2'], expires: 99 }],
        thisDevice: { keyId: 'd2', kind: 'phone-app', form: 'phone' },
      };
      setPorts({ identity: signing(b.port, { custody: async () => state, change: async () => 'done' }) });
      const { identity, devices: deviceStore } = mount();
      await flush();
      await flush();
      expect(deviceStore.devices().map((d) => [d.keyId, d.label, d.icon, d.thisDevice, d.canRevoke])).toEqual([
        ['d2', 'This phone', 'device-mobile', true, false],
        ['d1', 'Desktop', 'laptop', false, true],
      ]);
      expect(identity.keyLog().map((r) => [r.title, r.detail])).toEqual([
        ['Added this phone', 'd2 · This phone'],
        ['Created identity', 'with d1'],
      ]);
      expect(deviceStore.requests()[0].title).toBe('Desktop asks to lock out This phone');
      // The phone's identity page cannot unlink a key, so no row offers it. `unlinkSelf` would also retire
      // the backend's key (d1), not the phone's: neither the confirm nor the call can be reached.
      expect(deviceStore.devices().map((d) => [d.keyId, d.canUnlink])).toEqual([
        ['d2', false],
        ['d1', false],
      ]);
      expect(await deviceStore.unlinkThisComputer()).toBe('failed');
      expect(b.calls).not.toContain('unlinkSelf');
      expect(deviceStore.confirmingUnlink()).toBe(false);
      expect(deviceStore.error()).toContain("can't remove itself");
    });
  });

  describe('which device serves you', () => {
    /** A backend that can log in to servers: they are whatever the test lists, and refuse what it says. */
    function servingBackend(refuse: Record<string, { reason: string; message: string }> = {}) {
      const b = backend({ did: DID, events: [incept], devices: [devices[1]] });
      const calls: string[] = [];
      let servers: { id: string; name: string }[] = [];
      let current = 'this-computer';
      let end: ((ended: ServingSessionEnded) => void) | null = null;
      const view = (): ServingView => ({
        devices: [
          { id: 'this-computer', name: 'This computer', address: null, current: current === 'this-computer' },
          ...servers.map((s) => ({ id: s.id, name: s.name, address: s.id, current: current === s.id })),
        ],
        role: current === 'this-computer' ? null : 'operator',
        problem: null,
      });
      const port: IdentityPort = {
        ...b.port,
        serving: async () => view(),
        async addServer(address) {
          calls.push(`add:${address}`);
          if (refuse[address]) return { ok: false, ...refuse[address] };
          servers = [...servers, { id: address, name: new URL(address).host }];
          return { ok: true, id: address };
        },
        async removeServer(id) {
          calls.push(`remove:${id}`);
          servers = servers.filter((s) => s.id !== id);
        },
        async serveFrom(id) {
          calls.push(`serve:${id}`);
          current = id;
        },
        onSessionEnded(listener) {
          end = listener;
          return () => {
            end = null;
          };
        },
      };
      return {
        port,
        calls,
        end: (ended: ServingSessionEnded) => end?.(ended),
        serveHere: (id: string) => (current = id),
      };
    }

    it('is not offered where the backend cannot log in to a server', async () => {
      setPorts({ identity: backend({ did: DID, events: [incept], devices }).port });
      const { devices: deviceStore } = mount();
      await flush();
      expect(deviceStore.canSwitch()).toBe(false);
      expect(deviceStore.servers()).toEqual([]);
    });

    it('lists this computer, adds a server by its address and switches to it', async () => {
      const s = servingBackend();
      setPorts({ identity: s.port });
      const { devices: deviceStore } = mount();
      await flush();
      expect(deviceStore.canSwitch()).toBe(true);
      expect(deviceStore.servers()).toEqual([
        {
          id: 'this-computer',
          name: 'This computer',
          subtitle: 'Available while this computer is on',
          icon: 'desktop',
          current: true,
          canRemove: false,
        },
      ]);

      deviceStore.setServerAddress('  https://server.example:12000 ');
      const outcome = await deviceStore.addServer();
      expect(outcome).toEqual({ ok: true, id: 'https://server.example:12000' });
      expect(s.calls).toEqual(['add:https://server.example:12000']);
      expect(deviceStore.serverAddress()).toBe('');
      expect(deviceStore.servers()[1]).toMatchObject({
        name: 'server.example:12000',
        subtitle: 'https://server.example:12000',
        icon: 'cloud',
        current: false,
        canRemove: true,
      });

      await deviceStore.serveFrom('https://server.example:12000');
      expect(s.calls.at(-1)).toBe('serve:https://server.example:12000');
    });

    it('says why a server would not let this computer in, and lists nothing', async () => {
      const s = servingBackend({
        'https://other.example': { reason: 'not-known', message: "You don't have access to this host." },
      });
      setPorts({ identity: s.port });
      const { devices: deviceStore } = mount();
      await flush();
      deviceStore.setServerAddress('https://other.example');
      expect(await deviceStore.addServer()).toMatchObject({ ok: false, reason: 'not-known' });
      expect(deviceStore.serverError()).toBe("You don't have access to this host.");
      expect(deviceStore.servers()).toHaveLength(1);
      // The address stays, to be corrected.
      expect(deviceStore.serverAddress()).toBe('https://other.example');
    });

    it('drops an add answered by the backend it replaced', async () => {
      const s = servingBackend({
        'https://other.example': { reason: 'not-known', message: "You don't have access to this host." },
      });
      let answer!: () => void;
      const add = s.port.addServer!;
      s.port.addServer = (address) => new Promise((resolve) => (answer = () => resolve(add(address))));
      setPorts({ identity: s.port });
      const { devices: deviceStore } = mount();
      await flush();
      deviceStore.setServerAddress('https://other.example');
      const adding = deviceStore.addServer();
      await flush();

      // The backend changes while the old one decides.
      setPorts({ identity: servingBackend().port });
      await flush();
      answer();
      await adding;

      expect(deviceStore.serverError()).toBe('');
    });

    it('drops a switch or a removal that fails on the backend it replaced', async () => {
      for (const act of ['serveFrom', 'removeServer'] as const) {
        const s = servingBackend();
        let fail!: () => void;
        s.port[act] = () => new Promise<void>((_, reject) => (fail = () => reject(new Error('old backend failed'))));
        setPorts({ identity: s.port });
        const { devices: deviceStore } = mount();
        await flush();
        const running = deviceStore[act]('https://a.example');
        await flush();

        // The backend changes while the old one is still working; then the old one fails.
        setPorts({ identity: servingBackend().port });
        await flush();
        fail();
        await running;

        expect(deviceStore.serverError()).toBe('');
        expect(deviceStore.serverBusy()).toBe(false);
      }
    });

    it('marks the server serving now, its role, and forgets another', async () => {
      const s = servingBackend();
      setPorts({ identity: s.port });
      const { devices: deviceStore } = mount();
      await flush();
      for (const address of ['https://a.example', 'https://b.example']) {
        deviceStore.setServerAddress(address);
        await deviceStore.addServer();
      }
      s.serveHere('https://a.example');
      await deviceStore.refreshServers();
      expect(deviceStore.servingRole()).toBe('operator');
      expect(deviceStore.servers().map((r) => [r.id, r.current, r.canRemove])).toEqual([
        ['this-computer', false, false],
        ['https://a.example', true, false],
        ['https://b.example', false, true],
      ]);

      await deviceStore.removeServer('https://b.example');
      expect(deviceStore.servers()).toHaveLength(2);
    });

    it('says a revoked device was removed, wherever the person is, and goes back to this computer', async () => {
      const s = servingBackend();
      setPorts({ identity: s.port });
      const { devices: deviceStore } = mount();
      await flush();

      s.end({ reason: 'revoked', id: 'https://a.example', name: 'a.example' });
      expect(deviceStore.sessionEnded()).toMatchObject({
        reason: 'revoked',
        message: "You're signed out of a.example because this device was removed.",
      });
      const toast = toasts.shown.find((t) => t.message === deviceStore.sessionEnded()?.message);
      expect(toast).toMatchObject({ tone: 'danger', duration: 0, action: { label: 'Switch to this computer' } });

      toast?.action?.run();
      await flush();
      expect(s.calls.at(-1)).toBe('serve:this-computer');
    });

    it('keeps the newest answer to which device serves, when an older one arrives after it', async () => {
      const s = servingBackend();
      setPorts({ identity: s.port });
      const { devices: deviceStore } = mount();
      await flush();

      const answers: ((view: ServingView) => void)[] = [];
      s.port.serving = () => new Promise<ServingView>((resolve) => answers.push(resolve));
      const older = deviceStore.refreshServers();
      const newer = deviceStore.refreshServers();
      const view = (name: string): ServingView => ({
        devices: [{ id: 'this-computer', name, address: null, current: true }],
        role: null,
        problem: null,
      });
      answers[1](view('newer'));
      await newer;
      answers[0](view('older'));
      await older;
      expect(deviceStore.servers()[0].name).toBe('newer');
    });

    it('drops the session-ended toast with its port, and its action never acts on the next one', async () => {
      const first = servingBackend();
      setPorts({ identity: first.port });
      const { devices: deviceStore } = mount();
      await flush();
      first.end({ reason: 'ended', id: 'https://a.example', name: 'a.example' });
      const toast = toasts.shown.find((t) => t.message === "You're signed out of a.example.");
      expect(toast).toBeDefined();

      const second = servingBackend();
      setPorts({ identity: second.port });
      await flush();
      expect(toasts.shown.some((t) => t.id === toast!.id)).toBe(false);
      // Pressed anyway (a stale reference): it must not switch the new account.
      toast!.action?.run();
      await flush();
      expect(second.calls).toEqual([]);
      expect(deviceStore.sessionEnded()).toBeNull();
    });

    it('stays busy until the last of overlapping server steps ends', async () => {
      const s = servingBackend();
      setPorts({ identity: s.port });
      const { devices: deviceStore } = mount();
      await flush();
      const releases: (() => void)[] = [];
      s.port.removeServer = () => new Promise<void>((resolve) => releases.push(resolve));
      const one = deviceStore.removeServer('https://a.example');
      const two = deviceStore.removeServer('https://b.example');
      expect(deviceStore.serverBusy()).toBe(true);
      releases[0]();
      await one;
      expect(deviceStore.serverBusy()).toBe(true);
      releases[1]();
      await two;
      expect(deviceStore.serverBusy()).toBe(false);
    });

    it('says an ended session in plain words', async () => {
      const s = servingBackend();
      setPorts({ identity: s.port });
      const { devices: deviceStore } = mount();
      await flush();
      s.end({ reason: 'ended', id: 'https://a.example', name: 'a.example' });
      expect(deviceStore.sessionEnded()?.message).toBe("You're signed out of a.example.");
      for (const t of toasts.shown) toasts.remove(t.id);
    });
  });
});
