/**
 * DeviceStore — the device keys that speak for the person, and adding, unlinking or revoking one.
 *
 * Reads `IdentityPort.devices` (the device keys the key log lists). Adding and revoking are changes
 * like any other (`IdentityPort.change`): the backend asks the person wherever it keeps the master
 * key, and signs the change there. The device list is read again when one ends.
 *
 * And which device serves this session (`IdentityPort.serving`): this computer, or a server the
 * person added by its address and logs in to with this computer's device key. Choosing one starts
 * the app over against it; a server that ends the session (the person removed this device) is said
 * in `sessionEnded`, with the way back to this computer.
 *
 * Chrome tier only (`devices` in `templateSurface.ts`): a space template never sees a person's
 * devices.
 */
import {
  type AddServerOutcome,
  type DeviceKeyView,
  type IdentityChangeOutcome,
  type ServingSessionEnded,
  type ServingView,
  THIS_COMPUTER_ID,
} from '@we/backend-shared';
import { latest } from '@we/module-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { type DeviceRow, deviceRows } from '../identityRows';
import type { Toasts } from '../toasts';
import type { IdentitySession, IdentityStore } from './IdentityStore';

/** A device that can serve this session, worded for its row. */
export interface ServingRow {
  /** `this-computer`, or the server's address. */
  id: string;
  name: string;
  /** The server's address, or "Available while this computer is on" for this computer. */
  subtitle: string;
  icon: 'desktop' | 'cloud';
  /** It serves this session now. */
  current: boolean;
  /** Not the one serving now, and a server: it can be forgotten. */
  canRemove: boolean;
}

/** How a server ended this session, with what to say about it. */
export interface SessionEndedView extends ServingSessionEnded {
  message: string;
}

export function servingRows(view: ServingView | null): ServingRow[] {
  return (view?.devices ?? []).map((device) => ({
    id: device.id,
    name: device.name,
    subtitle: device.address ?? 'Available while this computer is on',
    icon: device.id === THIS_COMPUTER_ID ? 'desktop' : 'cloud',
    current: device.current,
    canRemove: device.id !== THIS_COMPUTER_ID && !device.current,
  }));
}

export function sessionEndedMessage(ended: ServingSessionEnded): string {
  return ended.reason === 'revoked'
    ? `You're signed out of ${ended.name} because this device was removed.`
    : `You're signed out of ${ended.name}.`;
}

export interface DeviceStore {
  /** The device keys, valid first, this computer at the top. */
  devices: Accessor<DeviceRow[]>;
  devicesLoaded: Accessor<boolean>;
  /** How many keys are active: neither unlinked nor revoked. */
  validCount: Accessor<number>;
  /** Add, unlink and revoke can be offered: this computer keeps the master key of the identity. */
  canManage: Accessor<boolean>;
  /** Why the last read failed, or empty. */
  error: Accessor<string>;

  refresh: () => Promise<void>;
  /** Adds a device to the identity. */
  addDevice: () => Promise<IdentityChangeOutcome>;
  /** Unlinks the device key `keyId`: it signs nothing new, and what it signed before stays valid. */
  unlink: (keyId: string) => Promise<IdentityChangeOutcome>;
  /** Revokes the device key `keyId`, lost or stolen; the person says since when, where they unlock. */
  revoke: (keyId: string) => Promise<IdentityChangeOutcome>;

  // ── Which device serves this session ──
  /** A server can be added and chosen: the backend logs in to one with this computer's device key. */
  canSwitch: Accessor<boolean>;
  /** This computer and the servers added, the one serving now marked `current`. */
  servers: Accessor<ServingRow[]>;
  /** `operator` on a server this person runs, `agent` on one that serves them; empty on this computer. */
  servingRole: Accessor<string>;
  /** Why the chosen server is not serving this session (this computer serves instead), or empty. */
  servingProblem: Accessor<string>;
  /** The server ended this session, and why; null otherwise. Offer `serveFrom('this-computer')`. */
  sessionEnded: Accessor<SessionEndedView | null>;
  /** The address typed into "Add a server". */
  serverAddress: Accessor<string>;
  /** Why adding or choosing a server did not work, in words a person reads, or empty. */
  serverError: Accessor<string>;
  /** A server is being added, or a device chosen. */
  serverBusy: Accessor<boolean>;

  setServerAddress: (address: string) => void;
  refreshServers: () => Promise<void>;
  /** Logs in to the server at `serverAddress` with this computer's key, and lists it if it lets it in. */
  addServer: () => Promise<AddServerOutcome | null>;
  /** Serves this session from the device `id` from now on; the app starts over against it. */
  serveFrom: (id: string) => Promise<void>;
  /** Forgets the server `id`. Not the one serving now. */
  removeServer: (id: string) => Promise<void>;
}

export function createDeviceStore({
  reactivity,
  toasts,
  sessionStore: session,
  identityStore: identity,
}: {
  reactivity: ReactivityPort;
  /** Where a server ending this session is said, wherever the person is. */
  toasts: Pick<Toasts, 'error' | 'remove'>;
  sessionStore: IdentitySession;
  identityStore: IdentityStore;
}): DeviceStore {
  const { signal, memo, effect, untrack, batch, onCleanup } = reactivity;
  const port = () => session.backendPorts()?.identity ?? null;

  const [raw, setRaw] = signal<DeviceKeyView[]>([]);
  const [devicesLoaded, setDevicesLoaded] = signal(false);
  const [error, setError] = signal('');

  // As in the identity store: a reply belongs to the port it was asked of and to the latest read.
  const reads = latest();
  function forget() {
    reads.cancel();
    batch(() => {
      setRaw([]);
      setDevicesLoaded(false);
      setError('');
    });
  }

  async function refresh(): Promise<void> {
    const p = port();
    if (!p?.devices) return;
    const isLatest = reads.begin();
    const current = () => isLatest() && port() === p;
    try {
      // A device speaking for nobody has no log, so no devices; asking would only be refused.
      const next = identity.did() ? await p.devices() : [];
      if (!current()) return;
      batch(() => {
        setRaw(next);
        setDevicesLoaded(true);
        setError('');
      });
    } catch (e) {
      if (!current()) return;
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  /*
    The device list follows the key log: read it whenever the identity store has read the log again,
    after forgetting another backend's in the same effect — as the identity store does, and for its
    reason: the port promises no order between sibling effects, and forgetting cancels the read.
  */
  let seen: ReturnType<typeof port> | undefined;
  effect(() => {
    const p = port();
    if (p !== seen) {
      seen = p;
      untrack(forget);
    }
    if (identity.keyLogLoaded()) {
      identity.keyLog();
      void refresh();
    }
  });

  async function step(run: () => Promise<IdentityChangeOutcome>): Promise<IdentityChangeOutcome> {
    const outcome = await run();
    await refresh();
    return outcome;
  }

  // ── Which device serves this session ──
  const canSwitch = memo(() => session.identityCapabilities().switchDevice && !!port()?.serving);
  const [serving, setServing] = signal<ServingView | null>(null);
  const [sessionEnded, setSessionEnded] = signal<SessionEndedView | null>(null);
  const [serverAddress, setServerAddress] = signal('');
  const [serverError, setServerError] = signal('');
  // How many add/choose/remove steps are running: busy until the last of them ends.
  const [serverSteps, setServerSteps] = signal(0);
  const serverBusy = () => serverSteps() > 0;
  // Which `serving()` question is the newest, so an older answer arriving late is dropped.
  let servingAsked = 0;

  async function refreshServers(): Promise<void> {
    const p = port();
    if (!canSwitch() || !p?.serving) return;
    const asked = ++servingAsked;
    try {
      const next = await p.serving();
      if (port() === p && asked === servingAsked) setServing(next);
    } catch (e) {
      if (port() === p && asked === servingAsked) setServerError(e instanceof Error ? e.message : String(e));
    }
  }

  effect(() => {
    const p = port();
    let endedToast: unknown = null;
    const off = untrack(() => {
      servingAsked++;
      setServing(null);
      setSessionEnded(null);
      setServerError('');
      if (!p?.onSessionEnded) return undefined;
      // The port keeps an end that came before anyone listened, so subscribing late still hears it.
      return p.onSessionEnded((ended) => {
        const message = sessionEndedMessage(ended);
        setSessionEnded({ ...ended, message });
        // Said wherever the person is, not only on the Devices page, and kept until they act on it:
        // nothing they do on that server works any more.
        endedToast = toasts.error(message, 0, {
          label: 'Switch to this computer',
          // Acts for the port that ended, never for whichever one is current by the time it is pressed.
          run: () => {
            if (port() === p) void serveFrom(THIS_COMPUTER_ID);
          },
        });
      });
    });
    // It is about this port's session: gone when the port is, not left to act on the next account.
    onCleanup(() => {
      off?.();
      if (endedToast) toasts.remove?.(endedToast);
    });
  });
  effect(() => {
    if (canSwitch()) void untrack(refreshServers);
  });

  async function serverStep(run: () => Promise<void>): Promise<void> {
    const started = port();
    setServerSteps(untrack(serverSteps) + 1);
    setServerError('');
    try {
      await run();
    } catch (e) {
      // A failure of the port this began on is not said on the one that replaced it.
      if (port() === started) setServerError(e instanceof Error ? e.message : String(e));
    } finally {
      setServerSteps(untrack(serverSteps) - 1);
    }
  }

  async function addServer(): Promise<AddServerOutcome | null> {
    const p = port();
    const address = serverAddress().trim();
    if (!p?.addServer || !address) return null;
    let outcome: AddServerOutcome | null = null;
    await serverStep(async () => {
      outcome = await p.addServer!(address);
      // The provider changed while the server was added: this answer is for the old one.
      if (port() !== p) return;
      if (outcome.ok) {
        setServerAddress('');
        await refreshServers();
      } else setServerError(outcome.message);
    });
    return outcome;
  }

  async function serveFrom(id: string): Promise<void> {
    const p = port();
    if (!p?.serveFrom) return;
    await serverStep(() => p.serveFrom!(id));
  }

  async function removeServer(id: string): Promise<void> {
    const p = port();
    if (!p?.removeServer) return;
    await serverStep(async () => {
      await p.removeServer!(id);
      await refreshServers();
    });
  }

  const servers = memo(() => servingRows(serving()));

  const rows = memo(() => deviceRows(raw()));
  const store: DeviceStore = {
    devices: rows,
    devicesLoaded,
    validCount: () => rows().filter((d) => !d.revoked && !d.unlinked).length,
    canManage: () =>
      session.identityCapabilities().linkDevice &&
      identity.canChange() &&
      !!identity.did() &&
      !!identity.custody()?.holdsMaster,
    error,
    refresh,
    addDevice: () => step(() => identity.open({ kind: 'add-device' })),
    unlink: (keyId: string) => step(() => identity.open({ kind: 'unlink', keyId })),
    revoke: (keyId: string) => step(() => identity.open({ kind: 'revoke', keyId })),
    canSwitch,
    servers,
    servingRole: () => serving()?.role ?? '',
    servingProblem: () => serving()?.problem ?? '',
    sessionEnded,
    serverAddress,
    serverError,
    serverBusy,
    setServerAddress: (address: string) => setServerAddress(typeof address === 'string' ? address : ''),
    refreshServers,
    addServer,
    serveFrom,
    removeServer,
  };

  return store;
}
