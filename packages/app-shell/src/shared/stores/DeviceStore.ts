/**
 * DeviceStore — the devices that speak for the person: linking one, naming one, unlinking one,
 * revoking one, and who keeps the master key; and the 12 words typed back in, to rotate the master
 * key or restore the identity on a computer of none.
 *
 * Reads `IdentityPort.devices` (the device keys the key log lists) and names them from the private
 * record the custody view carries (`IdentityCustodyView.devices`), with who keeps the master key and
 * what other devices asked. Everything else is a change like any other (`IdentityPort.change`): the
 * backend asks the person wherever it keeps the master key, and signs there. The device list is read
 * again when one ends.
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
  isNewerFormatError,
  MasterKeptError,
  type ServingSessionEnded,
  type ServingView,
  THIS_COMPUTER_ID,
  UnlinkUncertainError,
} from '@we/backend-shared';
import { latest } from '@we/module-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { type DirectoryHost, hostDetail, type HostDirectory } from '../connect/hostDirectory';
import {
  custodyDevice,
  deviceNoun,
  type DeviceRow,
  deviceRows,
  lastRotation,
  type RequestRow,
  requestRows,
  type ServingDevice,
  servingDevice,
} from '../identityRows';
import type { Toasts } from '../toasts';
import type { IdentitySession, IdentityStore } from './IdentityStore';

/** How unlinking this computer ended: `'uncertain'` when it may have happened though no answer said so. */
export type UnlinkOutcome = IdentityChangeOutcome | 'uncertain';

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

/** A host of the hosting index, worded for its row in "Add a hosted device". */
export interface HostRow {
  /** What `addCloudDevice` takes. */
  address: string;
  label: string;
  /** Run by Coasys: listed first. */
  featured: boolean;
  /** Where it is, what it costs and a private-network note, on one line. */
  detail: string;
}

/** The index's list as the store holds it: not asked yet, being read, the hosts, or no answer. */
export interface HostList {
  state: 'idle' | 'loading' | 'listed' | 'offline';
  hosts: HostRow[];
}

export function hostRow(host: DirectoryHost): HostRow {
  return { address: host.address, label: host.label, featured: host.featured, detail: hostDetail(host) };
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
  /**
   * The device serving this session, for the top of Devices: "This computer" on the desktop; on a
   * phone, the host it signs in to, by its name in the record or "Your host".
   */
  serving: Accessor<ServingDevice>;
  /** What this device is, for the sentences about it: "phone" on a phone, "computer" on the desktop. */
  deviceNoun: Accessor<'phone' | 'computer'>;
  /**
   * Linking, naming, unlinking, revoking and answering requests can be offered: this computer keeps the master
   * key of the identity.
   */
  canManage: Accessor<boolean>;
  /** "Add cloud device" can be offered: this computer manages the identity and its custody can join a host. */
  canAddCloudDevice: Accessor<boolean>;
  /** "Show code" can be offered: this computer can join an identity, and speaks for none yet. */
  canShowCode: Accessor<boolean>;
  /**
   * "Ask for master key": a device of the identity that does not keep it, nor has it waiting, and
   * could open it if it came (not `encMismatch`).
   */
  canAskMaster: Accessor<boolean>;
  /**
   * "Rotate master key" can be offered: a device of the identity, where the custody service takes
   * the 12 words. It need not keep the master key: rotating it is how a lost holder is shut out.
   * Offered under `encMismatch` too: the words sign the rotation and the new key is kept here, so
   * nothing sent to this computer is needed.
   */
  canRotateMaster: Accessor<boolean>;
  /**
   * "Restore with recovery phrase" can be offered: this computer can take the words, and speaks for
   * no identity.
   */
  canRestore: Accessor<boolean>;
  /**
   * "Remove master key from this computer?" can be asked on sign out: it keeps one, and another
   * active device is recorded as keeping it too. The custody service refuses to remove the only
   * copy, so where no other device keeps it, sign out does not ask.
   */
  canRemoveMaster: Accessor<boolean>;
  /**
   * A master key another device sent waits here: "Accept master key". False while `encMismatch`
   * holds, since this computer cannot open it then.
   */
  masterWaiting: Accessor<boolean>;
  /**
   * This device keeps the master key but the device list was not saved: "Finish setting up this
   * computer" ("this phone" on a phone; the take makes the mark). Never while `masterWaiting`,
   * whose card shows first and whose take makes the mark too.
   */
  recordOwed: Accessor<boolean>;
  /**
   * This computer lost the key that opens what is sent to it: no master key and no device names reach
   * it until it is revoked from a device that holds the master key and linked again.
   */
  encMismatch: Accessor<boolean>;
  /** A master key meant for another device has not been sent: "Send master key". */
  masterUnsent: Accessor<boolean>;
  /** This computer was unlinked and still keeps that identity's master key: "Delete master key". */
  masterLeft: Accessor<boolean>;
  /** That delete is running. */
  deletingMaster: Accessor<boolean>;
  /** What other devices asked, waiting for an answer from a device that keeps the master key. */
  requests: Accessor<RequestRow[]>;
  /** Why the last read failed, or empty. */
  error: Accessor<string>;
  /** The last change was refused because the identity uses a newer version of Coasys; `error` is empty then. */
  newerFormat: Accessor<boolean>;

  refresh: () => Promise<void>;
  /** Adds a server to the identity, by an offer link it is given. */
  addDevice: () => Promise<IdentityChangeOutcome>;
  /**
   * Adds a cloud device: a host this computer joins under the person's own identity, Coasys cloud when
   * `address` is empty, or the host at `address`. The Settings card sends no empty address on the beta;
   * the empty path stays until the custody follow-up removes it.
   */
  addCloudDevice: (address?: string) => Promise<IdentityChangeOutcome>;
  /**
   * The hosting index's hosts, for picking one in "Add a hosted device" instead of typing its address:
   * `idle` until `findHosts` is called, `offline` when the index does not answer (the typed address
   * still works). Only what the index lists, in `hostDirectory.ts`'s order (hosts it marks `runByCoasys`, `featured`, first).
   */
  hostDirectory: Accessor<HostList>;
  /** Reads the index's list, again after it failed. Does nothing while a read runs. */
  findHosts: () => Promise<void>;
  /** Adds a bot to the identity, by an offer link it is given: `addDevice` with the bot mark. */
  addBot: () => Promise<IdentityChangeOutcome>;
  /** Adds a device by the code it shows ("Enter code"). */
  scanDevice: () => Promise<IdentityChangeOutcome>;
  /** Shows this computer's code, for a device of the identity to add it. */
  showCode: () => Promise<IdentityChangeOutcome>;
  /** Keeps the master key waiting here. */
  takeMaster: () => Promise<IdentityChangeOutcome>;
  /** Asks a device that keeps the master key to send it here. */
  askMaster: () => Promise<IdentityChangeOutcome>;
  /** Sends again the master key that did not go. */
  sendMaster: () => Promise<IdentityChangeOutcome>;
  /**
   * Deletes the master key left on this unlinked computer. A failure is said in `error` and answers
   * `'failed'`; a second call while one runs does nothing and answers `'cancelled'`.
   */
  deleteMasterKey: () => Promise<IdentityChangeOutcome>;
  /** Answers the request `id` of another device. */
  answerRequest: (id: string) => Promise<IdentityChangeOutcome>;
  /** Names the device `keyId`. */
  rename: (keyId: string) => Promise<IdentityChangeOutcome>;
  /**
   * Unlinks the device key `keyId`: it signs nothing new, and what it signed before stays valid.
   * Another device's key opens the custody window, where the master key signs it. This computer's own
   * key needs no master key: this only raises the confirm (`confirmingUnlink`) and answers
   * `'cancelled'`; `unlinkThisComputer` does it.
   */
  unlink: (keyId: string) => Promise<IdentityChangeOutcome>;
  /** The confirm for unlinking this computer is up. */
  confirmingUnlink: Accessor<boolean>;
  /**
   * That confirm also warns that the identity's other devices would have no master key to use: this
   * computer keeps it, and no other active device proves it keeps it (`IdentityCustodyView.anotherCopy`).
   * One that was only sent it, or whose record entry alone says it keeps it, does not count.
   */
  unlinkLeavesNoMaster: Accessor<boolean>;
  /** Unlinking this computer is running: the confirm stays up, and nothing else on the page should be pressed. */
  unlinking: Accessor<boolean>;
  /** Dismisses the confirm; nothing is unlinked. Does nothing once the unlink has been sent. */
  cancelUnlink: () => void;
  /**
   * Unlinks this computer: its key leaves the identity, signed by itself, and this computer is signed
   * out. A master key kept here is deleted; if only that fails this still answers `'done'`, says so
   * in `error`, and `masterLeft` offers it again. The session's own identity and the identity are
   * read again after, so they show the new state. A refusal is said in `error` and answers
   * `'failed'`; an answer that never came, or a failure that may have come after the unlink was
   * recorded, is said in `error` as one that may have happened, answers `'uncertain'`, and the
   * status is read again to show which. A second call while one runs does nothing and answers
   * `'cancelled'`.
   */
  unlinkThisComputer: () => Promise<UnlinkOutcome>;
  /**
   * Revokes the device key `keyId`, lost or stolen; the person says since when, where they unlock.
   * The window offers to rotate the master key too.
   */
  revoke: (keyId: string) => Promise<IdentityChangeOutcome>;
  /** Rotates the master key from the 12 words; this computer keeps the new one. */
  rotateMaster: () => Promise<IdentityChangeOutcome>;
  /** Restores the identity of the 12 words on this computer, locking out the devices picked. */
  restore: () => Promise<IdentityChangeOutcome>;
  /** Stops keeping the master key on this computer; refused when it is the only copy. */
  removeMaster: () => Promise<IdentityChangeOutcome>;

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
  readHosts,
}: {
  reactivity: ReactivityPort;
  /** Where a server ending this session is said, wherever the person is. */
  toasts: Pick<Toasts, 'error' | 'remove'>;
  sessionStore: IdentitySession;
  identityStore: IdentityStore;
  /** Reads the hosting index; absent where the app names none, which lists nobody. */
  readHosts?: () => Promise<HostDirectory>;
}): DeviceStore {
  const { signal, memo, effect, untrack, batch, onCleanup } = reactivity;
  const port = () => session.backendPorts()?.identity ?? null;

  const [raw, setRaw] = signal<DeviceKeyView[]>([]);
  const [devicesLoaded, setDevicesLoaded] = signal(false);
  const [rawError, setError] = signal('');
  // A newer-format refusal is said by the identity's notice (`identity.newerFormat`), not as a raw reason.
  const error = memo(() => (isNewerFormatError(rawError()) ? '' : rawError()));
  const newerFormat = memo(() => isNewerFormatError(rawError()));
  const [confirmingUnlink, setConfirmingUnlink] = signal(false);
  const [unlinking, setUnlinking] = signal(false);
  const [deletingMaster, setDeletingMaster] = signal(false);

  // As in the identity store: a reply belongs to the port it was asked of and to the latest read.
  const reads = latest();
  function forget() {
    reads.cancel();
    batch(() => {
      setRaw([]);
      setDevicesLoaded(false);
      setError('');
      setConfirmingUnlink(false);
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
    // One change at a time: while this computer is being unlinked, the key log is moving under every other step.
    if (unlinking()) return 'cancelled';
    const outcome = await run();
    await refresh();
    return outcome;
  }

  const encMismatch = () => !!identity.custody()?.encMismatch;
  // The record's names cannot have been read here then: whatever came is not this computer's to show.
  const names = () => (encMismatch() ? [] : (identity.custody()?.devices ?? []));
  // A phone's custody service answers for the phone, not for the computer it reaches.
  const here = memo(() => custodyDevice(identity.custody()));
  const rows = memo(() =>
    deviceRows(raw(), names(), identity.custody()?.endedHolders ?? [], lastRotation(identity.keyLog()), here()),
  );
  // The words go to the custody service, which the `recoveryWords` capability says is here.
  const words = () => session.identityCapabilities().recoveryWords && identity.canChange();
  const linking = () => session.identityCapabilities().linkDevice && identity.canChange();
  const canManage = () => linking() && !!identity.did() && !!identity.custody()?.holdsMaster;
  const masterWaiting = () => !!identity.custody()?.masterWaiting && !encMismatch();
  const recordOwed = () => !!identity.custody()?.recordOwed && !masterWaiting() && !encMismatch();
  // This computer keeps the master key and no other active device does, so once it leaves, nothing
  // that is still linked could use that key. Not read from the rows: their `holdsMaster` is any linked
  // device's to write, so a device in the wrong hands could say it keeps the key and hide that this
  // computer has the only copy. The custody service counts another copy as "Remove master key" does:
  // the record, that device's own holder fact and the key log must all say so. A device only sent
  // the key (`offered`) never counts.
  const unlinkLeavesNoMaster = () => !!identity.custody()?.holdsMaster && !identity.custody()?.anotherCopy;

  // Another active device is recorded as keeping the master key, not only being sent it: the custody
  // service removes this computer's copy only then.
  const anotherKeepsMaster = () =>
    rows().some((d) => !d.thisDevice && !d.revoked && !d.unlinked && d.holdsMaster === 'yes');

  async function unlinkThisComputer(): Promise<UnlinkOutcome> {
    const p = port();
    if (!p) {
      setConfirmingUnlink(false);
      return 'failed';
    }
    if (unlinking()) return 'cancelled';
    // `unlinkSelf` retires the key of the backend reached, which on a phone is another device's.
    if (here()) {
      setConfirmingUnlink(false);
      setError("This phone can't unlink itself from here.");
      return 'failed';
    }
    setUnlinking(true);
    setError('');
    let outcome: UnlinkOutcome = 'done';
    let reason = '';
    try {
      await p.unlinkSelf();
    } catch (e) {
      // A `MasterKeptError` is an unlink that happened: only the delete after it did not.
      outcome = e instanceof MasterKeptError ? 'done' : e instanceof UnlinkUncertainError ? 'uncertain' : 'failed';
      reason = e instanceof Error ? e.message : String(e);
    }
    // The reads are the truth about what this computer is now; nothing is guessed here. The identity
    // store's refresh has the session read its own agent again too: the agent has a new DID, and the
    // shell compares against it.
    // An unlink that may have happened is read again for the same reason, and the person tries again
    // from the row, which stays while the status still lists this computer.
    // A read that throws must not leave the flag set, or every device button stays disabled.
    try {
      // A session that moved to another backend meanwhile has nothing here to read or to blame.
      if (outcome !== 'failed' && port() === p) {
        await identity.refresh();
        await refresh();
      }
    } finally {
      // After the reads, which clear `error` when they succeed: why it failed outlives them.
      if (reason && port() === p) setError(reason);
      setUnlinking(false);
      setConfirmingUnlink(false);
    }
    return outcome;
  }

  async function deleteMasterKey(): Promise<IdentityChangeOutcome> {
    const p = port();
    if (!p?.forgetUnlinked) return 'failed';
    if (deletingMaster()) return 'cancelled';
    setDeletingMaster(true);
    setError('');
    let reason = '';
    try {
      await p.forgetUnlinked();
    } catch (e) {
      reason = e instanceof Error ? e.message : String(e);
    }
    try {
      await identity.refresh();
      await refresh();
    } finally {
      if (reason) setError(reason);
      setDeletingMaster(false);
    }
    return reason ? 'failed' : 'done';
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
  const [hostDirectory, setHostDirectory] = signal<HostList>({ state: 'idle', hosts: [] });
  async function findHosts(): Promise<void> {
    if (untrack(hostDirectory).state === 'loading') return;
    setHostDirectory({ state: 'loading', hosts: [] });
    let read: HostDirectory = { state: 'listed', hosts: [] };
    try {
      if (readHosts) read = await readHosts();
    } catch {
      read = { state: 'offline' };
    }
    setHostDirectory(
      read.state === 'listed' ? { state: 'listed', hosts: read.hosts.map(hostRow) } : { state: 'offline', hosts: [] },
    );
  }

  const store: DeviceStore = {
    devices: rows,
    devicesLoaded,
    serving: memo(() => servingDevice(raw(), names(), here())),
    deviceNoun: () => deviceNoun(here()),
    canManage,
    canAddCloudDevice: () => canManage() && session.identityCapabilities().cloudDevice,
    canShowCode: () => linking() && identity.statusLoaded() && !identity.did() && !identity.custody()?.holdsMaster,
    canAskMaster: () =>
      linking() &&
      !!identity.did() &&
      !!identity.keyId() &&
      !identity.thisDeviceRevoked() &&
      !identity.thisDeviceUnlinked() &&
      !identity.custody()?.holdsMaster &&
      !masterWaiting() &&
      !encMismatch(),
    canRotateMaster: () => words() && !!identity.did() && !!identity.keyId() && !identity.thisDeviceRevoked(),
    canRestore: () => words() && identity.statusLoaded() && !identity.did() && !identity.custody()?.holdsMaster,
    canRemoveMaster: () => linking() && !!identity.did() && !!identity.custody()?.holdsMaster && anotherKeepsMaster(),
    masterWaiting,
    recordOwed,
    encMismatch,
    requests: memo(() =>
      canManage()
        ? requestRows(
            identity.custody()?.requests ?? [],
            names(),
            here() ? here()!.keyId : identity.keyId() || null,
            here()?.label,
          )
        : [],
    ),
    error,
    newerFormat,
    refresh,
    addDevice: () => step(() => identity.open({ kind: 'add-device' })),
    addBot: () => step(() => identity.open({ kind: 'add-bot' })),
    addCloudDevice: (address?: string) => {
      const typed = address?.trim();
      return step(() =>
        identity.open({
          kind: 'add-cloud-device',
          host: typed ? { kind: 'address', url: typed } : { kind: 'coasys' },
        }),
      );
    },
    hostDirectory,
    findHosts,
    scanDevice: () => step(() => identity.open({ kind: 'scan-device' })),
    showCode: () => step(() => identity.open({ kind: 'show-code' })),
    takeMaster: () => step(() => identity.open({ kind: 'take-master' })),
    sendMaster: () => step(() => identity.open({ kind: 'retry-send' })),
    masterUnsent: () => !!identity.custody()?.unsent,
    masterLeft: () => !!identity.custody()?.masterLeft,
    deletingMaster,
    deleteMasterKey,
    askMaster: () => step(() => identity.open({ kind: 'ask-master' })),
    answerRequest: (id: string) => step(() => identity.open({ kind: 'answer-request', id })),
    rename: (keyId: string) => step(() => identity.open({ kind: 'rename', keyId })),
    unlink: async (keyId: string) => {
      if (!here() && rows().some((d) => d.keyId === keyId && d.thisDevice)) {
        // Not again while it runs: the confirm is already up, and one unlink is all there is.
        if (!unlinking()) setConfirmingUnlink(true);
        return 'cancelled';
      }
      return step(() => identity.open({ kind: 'unlink', keyId }));
    },
    confirmingUnlink,
    unlinkLeavesNoMaster,
    unlinking,
    cancelUnlink: () => {
      if (!unlinking()) setConfirmingUnlink(false);
    },
    unlinkThisComputer,
    revoke: (keyId: string) => step(() => identity.open({ kind: 'revoke', keyId })),
    rotateMaster: () => step(() => identity.open({ kind: 'rotate-master' })),
    restore: () => step(() => identity.open({ kind: 'restore' })),
    removeMaster: () => step(() => identity.open({ kind: 'remove-master' })),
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
