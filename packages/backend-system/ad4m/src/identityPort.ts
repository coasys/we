/**
 * The identity port over AD4M's `identity.*` calls, and over the custody service where a host runs one.
 *
 * The reads are the executor's. It holds this computer's device key and a cache of the person's key
 * log, which it has checked event by event (`fold`) before answering; it never holds the master key.
 *
 * The changes are the custody service's. AD4M leaves the master key to an app: on the desktop it is
 * the `ad4m-custody` sidecar (ad4m's `ad4m-custody` crate), which keeps the key behind the OS unlock, runs each
 * change in a window of its own and calls the executor itself. The one change made from the main
 * window, this computer's unlink of itself, asks the service to delete the master key left behind.
 * The host hands this port a {@link Ad4mCustodyHost} through the connector, so the shell above sees one neutral port and never
 * learns that a custody service, a sidecar or an executor exist. A host without one passes nothing,
 * and the port then offers reads only.
 *
 * An executor that predates the identity calls answers `Unknown type`: the capabilities then stay
 * off, Settings keeps drawing "Coming soon", and the refusal is recorded like any other missing
 * method rather than thrown at whoever asked.
 */
import type { Ad4mClient } from '@coasys/ad4m';
import {
  type AddServerOutcome,
  type CredentialRecordPort,
  type DeviceKeyView,
  type DeviceRequestView,
  executorReason,
  type GuardianFlowsPort,
  type IdentityCapabilities,
  type IdentityChange,
  type IdentityChangeOutcome,
  type IdentityCustodyView,
  type IdentityPort,
  type IdentityStatusView,
  isNewerFormatError,
  type KeyLogEvent,
  type KeyLogHead,
  type KeyLogNewerFormat,
  type KeyLogStoreBehind,
  type KeyLogView,
  MasterKeptError,
  NO_IDENTITY_CAPABILITIES,
  type ServingSessionEnded,
  type ServingView,
  THIS_COMPUTER_ID,
  UnlinkUncertainError,
} from '@we/backend-shared';

import { createNotConnectedCredentialRecord } from './credentialRecord.notConnected';
import { custodyRelationships } from './custodyRelationships';
import { createNotConnectedGuardianFlows } from './guardianFlows.notConnected';
import { createAd4mGuardianPort } from './guardianPort';
import { sharedInFlight } from './inFlight';
import {
  type ConnectRemote,
  type KeySession,
  KeySessionError,
  type KeySessionSigner,
  normalizeServerAddress,
  tryKeyLogin,
} from './keySession';
import { recordMissingMethod } from './missingMethods';
import { type RelationshipClientLike, relationshipMembers } from './relationshipMembers';
import { rpcStatus } from './rpcStatus';

/** Shown when the host's list of servers cannot be read. What went wrong is not for the person. */
export const CANT_LOAD_HOSTS = "Can't load your hosts right now.";

/** The slice of the SDK client this port uses — the whole of it, so a test can stand one in. */
export interface IdentityClientLike {
  identity: {
    status(): Promise<unknown>;
    log(did: string, from?: number, fresh?: boolean): Promise<unknown>;
    devices(): Promise<unknown>;
    unlinkSelf(): Promise<unknown>;
  };
  on?: (type: 'identity-fork', handler: (event: unknown) => void) => () => void;
}

/**
 * The custody service as a desktop host reaches it: open a change in its own window, and read its
 * public state, which changes nothing. What crosses here is a change's kind and how it ended —
 * never a word, a passphrase or a key. The shape is the sidecar's (`publicState` and
 * `forgetUnlinked` in ad4m's `ad4m-custody/src/service.rs`).
 */
export interface Ad4mCustodyHost {
  /** Opens the custody service's window on `change`; resolves when the change ends there. */
  open(change: IdentityChange): Promise<IdentityChangeOutcome>;
  publicState(): Promise<Ad4mCustodyState>;
  /**
   * Whether the host takes the 12 words back, to rotate the master key or restore the identity.
   * Absent means it does, as the desktop custody service does; a phone, which takes no words, says
   * `false`, and the screens then offer neither.
   */
  takesWords?: boolean;
  /**
   * Whether the host runs the email check (`check-email`). Absent means it does, as the desktop
   * custody service does; a phone says `false`, and Settings then does not offer it.
   */
  checksEmail?: boolean;
  /**
   * While this computer speaks for an identity, notes its key; deletes the master key of an
   * identity that a noted key has since left. Rejects when it cannot do either. Absent on a host
   * whose device never leaves the identity from WE: a phone, which cannot unlink itself here.
   */
  forgetUnlinked?(): Promise<void>;
  /**
   * Whether the host adds a host as a device (`add-cloud-device`). Absent means it does, as the
   * desktop custody service does; a phone says `false`.
   */
  addsHost?: boolean;
  /**
   * The private record, which only the custody service opens. Present where the service answers
   * `credentials` and `keepCredential` and runs the guardian steps (`choose-guardians`,
   * `approve-recovery`, `recover-with-guardians`, `cancel-pending`): the desktop Electron app. Absent
   * on a host that has neither (the Tauri app, the phone), whose relationship members then keep their
   * stand-ins (`credentialRecord.notConnected.ts`, `guardianFlows.notConnected.ts`). The shape is the
   * sidecar's (`credentials` and `keepCredential` in ad4m's `ad4m-custody/src/sidecar.rs`).
   */
  record?: Ad4mCustodyRecord;
}

/** One credential the private record holds, as the custody service lists it. */
export interface Ad4mCustodyCredential {
  did: string;
  context: string;
  madeAtMs: number;
  /** The credential as the executor made it: what `neighbourhood.requestAdmission` takes in `vrcs`. */
  credential: unknown;
}

/** What the custody service answers with no step open (`busy` while one is). */
export interface Ad4mCustodyRecord {
  credentials(): Promise<Ad4mCustodyCredential[]>;
  /**
   * Takes the sealed text of a vouch proposal or accept, opens it through the executor (which spends
   * it) and writes the credential to the record. Answers the credential, as a service that predates
   * the reply does, or `{ vrc, reply }` where it also hands back the sealed accept.
   */
  keepCredential(sealed: string): Promise<unknown>;
}

/**
 * Whether this computer's custody service runs the guardian steps and answers the private record.
 */
export function custodyKeepsRecord(custody: Ad4mCustodyHost | undefined): custody is Ad4mCustodyHost & {
  record: Ad4mCustodyRecord;
} {
  return !!custody?.record;
}

/**
 * Whether this computer adds a host as a device: it runs custody, and the custody does not say
 * otherwise (a phone says `addsHost: false`). The one rule for the `cloudDevice` capability and the
 * host port.
 */
export function custodyAddsHost(custody: Ad4mCustodyHost | undefined): boolean {
  return !!custody && custody.addsHost !== false;
}

/** The custody service's public state, as it answers `publicState`. */
export interface Ad4mCustodyState {
  did: string | null;
  /**
   * An identity made here whose publish has not gone through yet, by its DID: its master key is
   * kept, and a step the person takes publishes it, never a state read. Absent from a custody
   * service that predates it.
   */
  pending?: string | null;
  /**
   * A master key is held here, with the index its item carries (`null` when the item does not say:
   * one kept before the index was kept with it).
   */
  holdsMaster: { index: number | null } | null;
  unlock: 'os' | 'passphrase' | null;
  /**
   * Why no change can run here: the executor reports no identity store (its network names none),
   * or one it trusts no key for, so it would refuse everything the custody service publishes.
   */
  blocked?: string | null;
  /** The private record's devices; `holdsMaster` is `false`, `true` or `"offered"`. */
  devices?: { keyId: string; name: string; kind: string; holdsMaster: boolean | 'offered' }[];
  requests?: { id: string; kind: string; by: string; keyIds: string[]; expires: number }[];
  /** The revoked keys the key log says may still hold a valid master key. */
  endedHolders?: string[];
  masterWaiting?: boolean;
  /** The device list (the private record's mark for this device) is still owed; no master key waits. */
  recordOwed?: boolean;
  /** Another device proves it holds the current master key. Absent from a custody service that predates it. */
  anotherCopy?: boolean;
  /**
   * The device this custody service answers for, where it is not the executor's: a phone's own key
   * and kind. Absent on the desktop, where the custody service and the executor share a computer.
   */
  thisDevice?: { keyId: string | null; kind: string } | null;
  /**
   * The key log lists an enc key for this computer other than the one the custody service keeps.
   * Absent from a custody service that predates it.
   */
  encMismatch?: boolean;
  /** A master key waits to be sent again. */
  unsent?: boolean;
  /** An unlinked identity's master key is still on this computer. */
  masterLeft?: boolean;
  /** Coasys cloud's address; empty when its setting is not an address. */
  cloudUrl?: string;
}

/**
 * The servers this account can be served by, as the host keeps them: a desktop host keeps them in
 * its account registry, beside the account, so the choice survives a restart and is the account's
 * own. Addresses are origins (`https://host:port`), as {@link normalizeServerAddress} makes them.
 */
export interface Ad4mServerHost {
  list(): Promise<{ servers: { address: string; name: string }[]; serving: string | null }>;
  add(server: { address: string; name: string }): Promise<void>;
  remove(address: string): Promise<void>;
  /** Records that the account is served from `address` (`null`: this computer) from the next start. Rejects when it cannot. */
  choose(address: string | null): Promise<void>;
  /** Starts the app over, so it connects the way `choose` recorded. A renderer that reloads does not resolve. */
  restart(): Promise<void>;
}

/** Which device serves this session, as the connector found it at start. */
export interface Ad4mServing {
  host: Ad4mServerHost;
  /** This computer's executor, which signs logins to a server. */
  signer: KeySessionSigner;
  /** The session on the server serving this one, or `null` when this computer serves it. */
  current: { session: KeySession; name: string } | null;
  /** Why the chosen server does not serve this session, when it does not. */
  problem: string | null;
  /** How a client on a server is opened; the SDK's, outside tests. */
  connect?: ConnectRemote;
}

type Raw = Record<string, unknown>;

const record = (value: unknown): Raw => (value && typeof value === 'object' ? (value as Raw) : {});
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const count = (value: unknown): number | null => (typeof value === 'number' ? value : null);

/** The private record's kind for the phone app's device. */
const PHONE_APP = 'phone-app';

function readHead(value: unknown): KeyLogHead | null {
  if (!value || typeof value !== 'object') return null;
  const head = value as Raw;
  return {
    seq: count(head.seq) ?? 0,
    hash: text(head.hash) ?? '',
    time: count(head.time) ?? 0,
    store: text(head.store) ?? '',
  };
}

function readFork(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const fork = value as Raw;
  return { seq: count(fork.seq) ?? 0, ours: text(fork.ours) ?? '', theirs: text(fork.theirs) ?? '' };
}

function readStoreBehind(value: unknown): KeyLogStoreBehind | null {
  if (!value || typeof value !== 'object') return null;
  const behind = value as Raw;
  return { since: count(behind.since) ?? 0, seq: count(behind.seq) };
}

function readNewerFormat(value: unknown): KeyLogNewerFormat | null {
  if (!value || typeof value !== 'object') return null;
  const newer = value as Raw;
  return { seq: count(newer.seq) ?? 0, format: text(newer.format) ?? '' };
}

/**
 * A key log event as the executor serves it (`did:scid:coasys:1`), read into {@link KeyLogEvent}.
 * Tolerant of fields it does not know, and of a malformed event, which becomes `op: 'unknown'`
 * rather than a thrown error: a key log screen that shows five events of six is still a key log.
 */
export function readKeyLogEvent(raw: unknown, hash: string | null = null): KeyLogEvent {
  const event = record(raw);
  const devices = Array.isArray(event.add) ? event.add : [];
  return {
    seq: count(event.seq) ?? -1,
    op: text(event.op) ?? 'unknown',
    hash,
    added: devices
      .filter((d): d is Raw => !!d && typeof d === 'object')
      .map((d) => ({ id: text(d.id) ?? '', sign: text(d.sign) ?? '' })),
    unlinked: typeof event.unlink === 'string' ? [event.unlink] : [],
    revoked: Array.isArray(event.revoke) ? event.revoke.map(String) : [],
  };
}

export function readCustody(value: Ad4mCustodyState): IdentityCustodyView {
  const devices = (Array.isArray(value.devices) ? value.devices : []).map((item) => {
    const device = record(item);
    const holds = device.holdsMaster;
    return {
      keyId: text(device.keyId) ?? '',
      name: text(device.name) ?? '',
      kind: text(device.kind) ?? '',
      holdsMaster: holds === true ? ('yes' as const) : holds === 'offered' ? ('offered' as const) : ('no' as const),
    };
  });
  const requests = (Array.isArray(value.requests) ? value.requests : []).flatMap((item): DeviceRequestView[] => {
    const request = record(item);
    const kind = request.kind;
    // A kind this app cannot answer is left for one that can.
    if (kind !== 'send-master' && kind !== 'confirm-revoke') return [];
    return [
      {
        id: text(request.id) ?? '',
        kind,
        by: text(request.by) ?? '',
        keyIds: Array.isArray(request.keyIds) ? request.keyIds.map(String) : [],
        expires: count(request.expires) ?? 0,
      },
    ];
  });
  return {
    did: value.did ?? null,
    holdsMaster: !!value.holdsMaster,
    unlock: value.unlock ?? null,
    blocked: value.blocked || null,
    devices,
    endedHolders: Array.isArray(value.endedHolders) ? value.endedHolders.map(String) : [],
    requests,
    masterWaiting: value.masterWaiting === true,
    recordOwed: value.recordOwed === true,
    thisDevice: readCustodyDevice(value.thisDevice),
    anotherCopy: value.anotherCopy === true,
    encMismatch: value.encMismatch === true,
    pending: text(value.pending),
    unsent: value.unsent === true,
    masterLeft: value.masterLeft === true,
    cloudUrl: text(value.cloudUrl) || null,
  };
}

function readCustodyDevice(value: unknown): IdentityCustodyView['thisDevice'] {
  if (!value || typeof value !== 'object') return null;
  const device = record(value);
  const kind = text(device.kind) ?? '';
  return { keyId: text(device.keyId), kind, form: kind === PHONE_APP ? 'phone' : 'computer' };
}

export function readIdentityStatus(value: unknown): IdentityStatusView {
  const status = record(value);
  return {
    did: text(status.did),
    deviceKey: text(status.deviceKey) ?? '',
    keyId: text(status.keyId),
    revoked: count(status.revoked),
    unlinked: count(status.unlinked),
    head: readHead(status.head),
    fork: readFork(status.fork),
    storeBehind: readStoreBehind(status.storeBehind),
    newerFormat: readNewerFormat(status.newerFormat),
    vouched: status.vouched === true,
  };
}

/**
 * A log as the executor serves it. Each event's hash is the next event's `prev`, and the last one's
 * is the head's: the events carry their predecessor's hash, never their own.
 */
export function readKeyLog(value: unknown): KeyLogView {
  const log = record(value);
  const raw: unknown[] = Array.isArray(log.events) ? log.events : [];
  const head = readHead(log.head);
  const events = raw.map((event, i) => {
    const next = raw[i + 1];
    const hash = next ? text(record(next).prev) : head && head.seq === record(event).seq ? head.hash : null;
    return readKeyLogEvent(event, hash);
  });
  return { did: text(log.did) ?? '', events, head, fork: readFork(log.fork) };
}

/**
 * The DID a device's links carry in `author`: the key log lists the key as a bare multikey, and the
 * executor signs as that key's `did:key`.
 */
export function deviceAuthor(sign: string): string {
  if (!sign) return '';
  return sign.startsWith('did:') ? sign : `did:key:${sign}`;
}

export function readDevices(value: unknown): DeviceKeyView[] {
  return (Array.isArray(value) ? value : []).map((item) => {
    const device = record(item);
    const sign = text(device.sign) ?? '';
    return {
      keyId: text(device.keyId) ?? '',
      sign,
      author: deviceAuthor(sign),
      thisDevice: device.thisDevice === true,
      addedSeq: count(device.addedSeq) ?? 0,
      unlinkedSeq: count(device.unlinkedSeq),
      revokedSeq: count(device.revokedSeq),
      bot: device.bot === true,
    };
  });
}

/**
 * What the executor's refusal of `identity.unlinkSelf` says, in words a person reads. The executor
 * names the reason first in the message (`no-identity`, `not-listed`, `key-dead`) with a 409, and
 * answers 403 for an app.
 */
export function unlinkSelfRefusal(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  const status = rpcStatus(error);
  // A log in a newer format is refused (its message can carry a number such as 403) before anything is written: nothing was unlinked.
  if (isNewerFormatError(message)) return new Error(executorReason(message));
  if (status === 403 || /\b403\b/.test(message)) return new Error('This app is not allowed to unlink this computer.');
  if (message.includes('no-identity')) {
    return new Error('This computer is not linked to an identity, so there is nothing to unlink.');
  }
  if (message.includes('not-listed')) {
    return new Error("Your key log doesn't list this computer, so there is nothing to unlink.");
  }
  if (message.includes('key-dead')) return new Error('This computer is already unlinked.');
  if (message.includes('cannot-retire-key')) {
    return new Error("This computer's key could not be taken out of use, so it was not unlinked.");
  }
  // Anything else (a failed write, a lost reply, a closed socket) may have come after the unlink
  // was recorded, which the executor finishes later on its own.
  return new UnlinkUncertainError('This computer may already be unlinked. Check again, or try again.');
}

/**
 * What a host adds for the relationship members: where credentials are kept, and the guardian flows.
 * A host that has neither leaves them out, and the port then says so in its names
 * (`credentialRecord.notConnected.ts`, `guardianFlows.notConnected.ts`).
 */
export interface Ad4mRelationshipHost {
  /** The identity's private record, as the identity client reads and writes its credentials. */
  credentials?: CredentialRecordPort;
  /** The client flows for guardians and recovery. */
  guardians?: GuardianFlowsPort;
}

export function createAd4mIdentityPort(
  backendClient: unknown,
  custody?: Ad4mCustodyHost,
  serving?: Ad4mServing,
  relationships: Ad4mRelationshipHost = {},
): IdentityPort {
  const client = backendClient as IdentityClientLike & Partial<Ad4mClient>;
  const fromCustody = custodyKeepsRecord(custody) ? custodyRelationships(custody) : {};

  // `capabilities` and `status` both read `identity.status`, and the shell asks both at startup.
  const readStatus = () => sharedInFlight(client, 'identity.status', () => client.identity.status());

  const port: IdentityPort = {
    async capabilities(): Promise<IdentityCapabilities> {
      let status: IdentityStatusView;
      try {
        status = readIdentityStatus(await readStatus());
      } catch (error) {
        recordMissingMethod(error);
        return NO_IDENTITY_CAPABILITIES;
      }
      // The log and the device list come from the executor. Changing either needs the master key,
      // which only the custody service holds: without one, this computer reads and changes nothing.
      // The custody service also takes the 12 words back, to rotate the master key or restore.
      return {
        ...NO_IDENTITY_CAPABILITIES,
        keyLog: true,
        devices: true,
        masterKey: !!custody,
        recoveryWords: !!custody && custody.takesWords !== false,
        emailCheck: !!custody && custody.checksEmail !== false,
        linkDevice: !!custody,
        // A server lets this computer in by its device key speaking for an identity: a key that
        // speaks for nobody yet logs in nowhere.
        switchDevice: !!serving && status.did !== null,
        cloudDevice: custodyAddsHost(custody),
      };
    },

    async status() {
      return readIdentityStatus(await readStatus());
    },

    async log(did: string) {
      // `fresh`: refresh from the store first, so a change made on another device shows here.
      return readKeyLog(await client.identity.log(did, 0, true));
    },

    async devices() {
      return readDevices(await client.identity.devices());
    },

    async unlinkSelf() {
      // Asked while this computer still speaks for the identity: the custody service notes which
      // key is leaving, and nothing can tell it which afterwards.
      try {
        await custody?.forgetUnlinked?.();
      } catch {
        throw new Error("This computer wasn't unlinked. Close the identity window if it's open, then try again.");
      }
      try {
        await client.identity.unlinkSelf();
      } catch (error) {
        const refusal = unlinkSelfRefusal(error);
        // It may have happened, so the delete is asked for: the key log decides. What the person is
        // told is that the unlink is not certain, whatever the delete does.
        if (refusal instanceof UnlinkUncertainError) await custody?.forgetUnlinked?.().catch(() => {});
        throw refusal;
      }
      try {
        await custody?.forgetUnlinked?.();
      } catch {
        throw new MasterKeptError("This computer is unlinked, but its master key couldn't be deleted.");
      }
    },

    onFork(listener) {
      if (!client.on) return () => {};
      return client.on('identity-fork', (event) => {
        const fork = readFork(event);
        if (fork) listener(fork);
      });
    },
  };

  if (custody) {
    port.custody = async () => readCustody(await custody.publicState());
    port.change = (change) => custody.open(change);
    if (custody.forgetUnlinked) {
      port.forgetUnlinked = async () => {
        try {
          await custody.forgetUnlinked?.();
        } catch {
          throw new Error("The master key couldn't be deleted. Try again.");
        }
      };
    }
  }
  if (serving) Object.assign(port, servingMembers(serving));
  // Making a credential and admission are the executor's calls. Where the credential is kept is the
  // record's: without a host that answers it, this session keeps them in memory (not connected).
  Object.assign(
    port,
    relationshipMembers(
      client as unknown as RelationshipClientLike,
      relationships.credentials ?? fromCustody.credentials ?? createNotConnectedCredentialRecord(),
    ),
  );
  // The changes that wait are the executor's (`identity.status`). The flows that need the vault are a
  // host's; without one, they are the fixed test data of `guardianFlows.notConnected.ts`.
  port.guardians = createAd4mGuardianPort(
    readStatus,
    relationships.guardians ?? fromCustody.guardians ?? createNotConnectedGuardianFlows(),
  );
  return port;
}

/** The name a server is listed under: its host, which is what a person typed. */
function serverName(address: string): string {
  return new URL(address).host;
}

/** `serving`, `addServer`, `removeServer`, `serveFrom` and `onSessionEnded`, over the host's list. */
function servingMembers(
  serving: Ad4mServing,
): Required<Pick<IdentityPort, 'serving' | 'addServer' | 'removeServer' | 'serveFrom' | 'onSessionEnded'>> {
  const { host, signer, current } = serving;
  const servedBy = current?.session.address ?? null;

  // The end is kept, so a listener that arrives after it (a settings page opened later) hears it.
  let ended: ServingSessionEnded | null = null;
  const listeners = new Set<(ended: ServingSessionEnded) => void>();
  current?.session.onEnded((reason) => {
    ended = { reason, id: current.session.address, name: current.name };
    for (const listener of [...listeners]) listener(ended);
  });

  return {
    async serving(): Promise<ServingView> {
      let servers: { address: string; name: string }[];
      try {
        ({ servers } = await host.list());
      } catch {
        // The list cannot be read (the connector said so at start, and still cannot): this computer
        // serves the session, and the page shows why rather than an error in place of the problem.
        return {
          devices: [{ id: THIS_COMPUTER_ID, name: 'This computer', address: null, current: servedBy === null }],
          role: current?.session.role ?? null,
          problem: serving.problem ?? CANT_LOAD_HOSTS,
        };
      }
      return {
        devices: [
          { id: THIS_COMPUTER_ID, name: 'This computer', address: null, current: servedBy === null },
          ...servers.map((server) => ({
            id: server.address,
            name: server.name,
            address: server.address,
            current: server.address === servedBy,
          })),
        ],
        role: current?.session.role ?? null,
        problem: serving.problem,
      };
    },

    async addServer(address: string): Promise<AddServerOutcome> {
      let origin: string;
      try {
        origin = normalizeServerAddress(address);
      } catch (error) {
        const refusal = error as KeySessionError;
        return { ok: false, reason: refusal.reason, message: refusal.message };
      }
      // Never rejects: whatever goes wrong, from the host's list to its store, is an outcome.
      try {
        const { servers } = await host.list();
        if (servers.some((server) => server.address === origin)) return { ok: true, id: origin };
        // Kept only once it lets this computer in: a server that does not is not one of the person's.
        await tryKeyLogin(signer, origin, serving.connect ? { connect: serving.connect } : {});
        await host.add({ address: origin, name: serverName(origin) });
        return { ok: true, id: origin };
      } catch (error) {
        // A refusal's message is written for the person (`describeRefusal`); anything else is not.
        if (error instanceof KeySessionError) return { ok: false, reason: error.reason, message: error.message };
        return { ok: false, reason: 'unavailable', message: "Couldn't add that host. Try again." };
      }
    },

    async removeServer(id: string) {
      if (id === servedBy) throw new Error('This host is in use. Switch to another device first.');
      await host.remove(id);
    },

    async serveFrom(id: string) {
      const address = id === THIS_COMPUTER_ID ? null : id;
      if (address !== null) {
        const { servers } = await host.list();
        if (!servers.some((server) => server.address === address)) throw new Error(`Can't find the host ${id}.`);
      }
      // Already served from there, and nothing went wrong getting there: nothing to start over.
      if (address === servedBy && serving.problem === null && ended === null) return;
      // Recorded before anything is closed: a choice that cannot be kept must leave this session
      // connected, or the app has nothing to talk to until it restarts.
      await host.choose(address);
      await current?.session.close();
      await host.restart();
    },

    onSessionEnded(listener) {
      listeners.add(listener);
      if (ended) listener(ended);
      return () => listeners.delete(listener);
    },
  };
}
