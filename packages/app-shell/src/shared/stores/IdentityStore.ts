/**
 * IdentityStore — who this computer speaks for, and the log of every change to their keys.
 *
 * The store over the backend's `IdentityPort`, which answers two kinds of question:
 *
 * - **Reads**: the identity this device's key speaks for, and the person's key log, which the
 *   backend checked event by event before answering.
 * - **Changes**: whether this computer can sign one (`custody`), and running one (`change`: make the
 *   identity, add a device, revoke one). Where the master key is kept, and what the person is shown
 *   while a change runs, is the backend's; words, passphrases and keys never reach this store, which
 *   learns only how a change ended and then reads everything again.
 *
 * Chrome tier only (`keys` in `templateSurface.ts`): a space template never sees who the person is
 * beyond their profile, or that a key log exists.
 *
 * **Who this device speaks for is the session's.** The status is the one the session read with `me`
 * (`sessionStore.identityStatus`), never a second read: so the identity Settings shows, the first-run
 * question and every "is this me" are one answer, and `statusLoaded` is true from the read boot
 * waited on. A refresh asks the session to read it again; this store reads the custody state and the
 * key log itself.
 *
 * The first run: on a computer that can sign changes, a session whose device key speaks for nobody is
 * asked to make an identity here — or to start without one, which `startWithoutIdentity` remembers
 * for that account on this computer.
 */
import {
  type BackendPorts,
  type IdentityCapabilities,
  type IdentityChange,
  type IdentityChangeOutcome,
  type IdentityCustodyView,
  type IdentityStatusView,
  isNewerFormatError,
  type KeyLogEvent,
  type KeyLogFork,
} from '@we/backend-shared';
import { latest } from '@we/module-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { custodyDevice, type KeyLogRow, keyLogRows } from '../identityRows';
import type { PlatformPort, PlatformStorage } from '../platform/port';

/**
 * What the identity store reads of the session: its ports, how far boot has got, what they can do, and
 * what it read of who this device speaks for.
 */
export interface IdentitySession {
  backendPorts: Accessor<Pick<BackendPorts, 'identity'> | null>;
  bootState: Accessor<string>;
  identityCapabilities: Accessor<IdentityCapabilities>;
  /** What the backend said of this device's identity, read with `me`. */
  identityStatus: Accessor<IdentityStatusView | null>;
  /** Why the last read of it failed, or ''. */
  identityStatusError: Accessor<string>;
  /**
   * Read who this device speaks for again, the status with it — a device added or removed changes
   * which authors are this person's, and an unlink re-keys the agent, whose DID the shell compares
   * against.
   */
  refreshMe: () => Promise<void>;
}

export interface IdentityStore {
  /** The backend can say who this device speaks for (it has a key log). */
  available: Accessor<boolean>;
  /** This computer can sign changes to the identity, and nothing blocks them (an unknown identity does). */
  canChange: Accessor<boolean>;
  /**
   * Why the identity cannot be made or changed here although this computer could sign changes (the
   * backend has nowhere to publish them, say, or the identity cannot be read: `identityUnknown`), in
   * words a person reads; empty when it can.
   */
  changeBlocked: Accessor<string>;
  /**
   * Who this computer speaks for cannot be told: it can change an identity and the status or the custody
   * state is not read, yet or because the read failed, or the last status read failed. `changeBlocked`
   * then holds the reason (the read's
   * error, else "Reading your identity…") and nothing opens; `refresh` reads again.
   */
  identityUnknown: Accessor<boolean>;
  status: Accessor<IdentityStatusView | null>;
  /** The backend has answered `status` once. */
  statusLoaded: Accessor<boolean>;
  /** The person's identifier, or empty while this device speaks for nobody. */
  did: Accessor<string>;
  /** This device's id in the log (`d1`), or empty. */
  keyId: Accessor<string>;
  /** The shared store keeps a vouch note for the identity: its email is checked. */
  vouched: Accessor<boolean>;
  /**
   * The email check is worth offering: the app's custody offers it, this computer can sign changes and
   * speaks for an identity, the log does not list this device's key as revoked, and the identity has
   * no vouch note yet. Nothing is refused without one; the check is offered only.
   */
  canCheckEmail: Accessor<boolean>;
  /** The log names this computer's key revoked. */
  thisDeviceRevoked: Accessor<boolean>;
  /** The log names this computer's key unlinked, here or from another device: it no longer speaks for the person. */
  thisDeviceUnlinked: Accessor<boolean>;
  /** The key log, newest first, as Settings → Security → Key log draws it. */
  keyLog: Accessor<KeyLogRow[]>;
  keyLogLoaded: Accessor<boolean>;
  /** The backend found two logs for this identity. */
  forked: Accessor<boolean>;
  fork: Accessor<KeyLogFork | null>;
  /**
   * This identity uses a newer version of Coasys than this build: the status says so, or a change was
   * refused for it. Show one notice to update; `error` stays empty for that refusal.
   */
  newerFormat: Accessor<boolean>;
  /** Whether this computer can sign changes, public facts only; null where the backend says nothing. */
  custody: Accessor<IdentityCustodyView | null>;
  /** An identity was made here and is not published yet: `makeIdentity` finishes it. */
  pending: Accessor<boolean>;
  /**
   * The first-run question is due: a computer that can sign changes, a device not known to speak
   * for anybody, no "Continue as guest". An identity that cannot be read (custody or status) counts
   * as not known (`identityUnknown`): the question stays, its doors closed with `changeBlocked` saying
   * why, and "Try again" (`refresh`) and "Continue as guest" are the ways on. Not asked while the
   * first reads are still out. Asked even where
   * `changeBlocked` says the identity cannot be made yet, so the person learns why.
   */
  needsFirstRun: Accessor<boolean>;
  /** A change is running. */
  busy: Accessor<boolean>;
  /** The change that is running, or `null`: a button that starts one shows it is busy by its `kind`. */
  running: Accessor<IdentityChange | null>;
  /** How the last change ended, or empty. */
  lastOutcome: Accessor<IdentityChangeOutcome | ''>;
  /** Why the last read or change failed, in words a person reads, or empty. */
  error: Accessor<string>;

  /** Reads the status, the log and the custody state again. */
  refresh: () => Promise<void>;
  /**
   * Runs a change, waits for it to end, then reads everything again. Never rejects: a change that
   * cannot start or fails on the way resolves `'failed'`, with the reason in `error`.
   */
  open: (change: IdentityChange) => Promise<IdentityChangeOutcome>;
  /** "Create new identity", or finish publishing one made here (`pending`). */
  makeIdentity: () => Promise<IdentityChangeOutcome>;
  /** "Check my email": opens the email check, which keeps a vouch note for the identity. */
  checkEmail: () => Promise<IdentityChangeOutcome>;
  /**
   * "Link to another device": this computer shows a code that a device holding the master key scans
   * (`show-code`); the identity window runs it and the person is told there when it is linked.
   */
  linkToDevice: () => Promise<IdentityChangeOutcome>;
  /** "Restore with recovery phrase": the identity window asks for the 12 words (`restore`). */
  restoreIdentity: () => Promise<IdentityChangeOutcome>;
  /**
   * "Continue as guest": use this account without an identity on this computer; remembered for it, and
   * offered again from Settings. The only way past the first run without one.
   */
  startWithoutIdentity: () => void;
}

/**
 * Where "Continue as guest" is remembered for one account on this computer. Keyed by the account's own
 * device key, so choosing it in one account does not put the question away in another.
 */
export const startNowKey = (deviceKey: string) => `we.identity.startNow:${deviceKey}`;

/**
 * Where the base app's "Continue as guest" is remembered for this whole device, before any account: the base app asks the
 * first-run question once for the computer (its custody service is the computer's, not an account's),
 * and an answer given there is not asked again inside each session.
 */
export const START_NOW_HERE_KEY = 'we.identity.startNow';

function readStartNow(storage: PlatformStorage, deviceKey: string): boolean {
  try {
    if (storage.getItem(START_NOW_HERE_KEY) === '1') return true;
    if (!deviceKey) return false;
    return storage.getItem(startNowKey(deviceKey)) === '1';
  } catch {
    return false;
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createIdentityStore({
  reactivity,
  platform,
  sessionStore: session,
}: {
  reactivity: ReactivityPort;
  /** Where "start without an identity" is remembered for this device. */
  /** Its storage, and the window's focus: what another device did meanwhile is read on coming back. */
  platform: Pick<PlatformPort, 'storage' | 'listen'>;
  sessionStore: IdentitySession;
}): IdentityStore {
  const { signal, memo, effect, untrack, batch, onCleanup } = reactivity;

  const port = () => session.backendPorts()?.identity ?? null;
  const ready = () => session.bootState() === 'ready' || session.bootState() === 'finishing';

  // The session's read, not one of this store's: see the file's note.
  const status = session.identityStatus;
  const statusLoaded = memo(() => status() !== null);
  const [events, setEvents] = signal<KeyLogEvent[]>([]);
  const [keyLogLoaded, setKeyLogLoaded] = signal(false);
  const [fork, setFork] = signal<KeyLogFork | null>(null);
  const [custody, setCustody] = signal<IdentityCustodyView | null>(null);
  const [running, setRunning] = signal<IdentityChange | null>(null);
  const busy = () => running() !== null;
  const [lastOutcome, setLastOutcome] = signal<IdentityChangeOutcome | ''>('');
  // Why a change was refused or failed, apart from why the log could not be read: a change ends with a
  // read of the log, and neither may hide the other.
  const [refusal, setRefusal] = signal('');
  const [readError, setReadError] = signal('');
  // This store's own failures, else the session's failure to read the status.
  // A newer-format refusal is said by `newerFormat`'s notice, not as the backend's raw reason; the
  // log's and the session's failures to read are different failures and still show.
  const [custodyError, setCustodyError] = signal('');
  const error = memo(
    () =>
      (isNewerFormatError(refusal()) ? '' : refusal()) ||
      readError() ||
      custodyError() ||
      session.identityStatusError(),
  );
  // The log is in a format this build cannot read: the backend says so in the status, or refused a change for it.
  const newerFormat = memo(() => status()?.newerFormat != null || isNewerFormatError(refusal()));
  const [startNowChosen, setStartNowChosen] = signal(false);

  const deviceKey = memo(() => status()?.deviceKey ?? '');
  const startNow = memo(() => startNowChosen() || readStartNow(platform.storage, deviceKey()));
  // What the backend said it can do (`sessionStore.identityCapabilities`), not merely what methods exist.
  const available = memo(() => session.identityCapabilities().keyLog && !!port()?.status);
  const did = memo(() => status()?.did ?? '');
  const keyId = memo(() => status()?.keyId ?? '');
  /*
    Who this computer speaks for is not known: it can change an identity, and the status or the custody
    state is not read (yet, or the read failed), or the last status read failed (the status kept from
    before may be out of date). Nothing may make or link an identity then — a linked
    computer whose status read failed would look like one with none, and "Create new identity" would
    make it a second one.
  */
  const identityUnknown = memo(
    () => !!port()?.change && available() && (!statusLoaded() || custody() === null || !!session.identityStatusError()),
  );
  const changeBlocked = memo(
    () =>
      custody()?.blocked ||
      (identityUnknown() ? custodyError() || session.identityStatusError() || 'Reading your identity…' : ''),
  );
  // Not until the backend has said this computer can sign changes: a custody service that has not
  // answered is one nothing is known about, and a door offered then would only fail.
  const canChange = memo(() => !!port()?.change && custody() !== null && !changeBlocked());

  /*
    Every read belongs to the port it was asked of. A reply that comes back after the session moved to
    another backend (another account, a reconnect) is dropped rather than drawn as the new one's, and
    so is one overtaken by a later read of the same port.
  */
  const reads = latest();
  // The custody reads have their own order: "Try again" twice must not let the older answer win.
  const custodyReads = latest();

  // Another backend is another person, or the same one reached afresh: nothing read before carries over.
  function forget() {
    reads.cancel();
    custodyReads.cancel();
    batch(() => {
      setEvents([]);
      setKeyLogLoaded(false);
      setFork(null);
      setCustody(null);
      setLastOutcome('');
      setRefusal('');
      setReadError('');
      setCustodyError('');
      setStartNowChosen(false);
    });
  }

  /** The custody state: whether this computer can sign changes. */
  async function readCustody(identity: NonNullable<ReturnType<typeof port>>): Promise<void> {
    if (!identity.custody) return;
    const isLatest = custodyReads.begin();
    const current = () => isLatest() && port() === identity;
    try {
      const state = await identity.custody();
      if (!current()) return;
      batch(() => {
        setCustody(state);
        setCustodyError('');
      });
    } catch (e) {
      if (!current()) return;
      // Unknown again, so nothing offers a change the backend has not said it can sign. Not "no
      // identity" either: `needsFirstRun` keeps asking, `changeBlocked` saying this, until it is read.
      batch(() => {
        setCustody(null);
        setCustodyError(`Couldn't read your identity: ${message(e)}`);
      });
      console.warn('IdentityStore: the backend did not say whether this computer can sign changes', e);
    }
  }

  /** The key log of the person the session's status names; none while it names nobody. */
  async function readLog(identity: NonNullable<ReturnType<typeof port>>, person: string | null): Promise<void> {
    const isLatest = reads.begin();
    const current = () => isLatest() && port() === identity;
    try {
      const log = person && identity.log ? await identity.log(person) : null;
      if (!current()) return;
      // One update, so nothing reading the identity sees one log beside another's fork.
      batch(() => {
        setEvents(log?.events ?? []);
        // The backend's own answer, a fork it no longer reports included: a banner stays only while true.
        setFork(log?.fork ?? untrack(status)?.fork ?? null);
        setKeyLogLoaded(true);
        setRefusal('');
        setReadError('');
      });
    } catch (e) {
      if (!current()) return;
      setReadError(message(e));
    }
  }

  async function refresh(): Promise<void> {
    const identity = port();
    if (!identity) return;
    await readCustody(identity);
    // Who this device speaks for is read by the session, the status with it; the log follows it.
    await session.refreshMe();
    if (port() !== identity || !untrack(status)) return;
    await readLog(identity, untrack(status)?.did ?? null);
  }

  /*
    Read once the session can answer, and again whenever it reconnects to another backend — after
    forgetting the last one's, in the same effect. Two effects, one forgetting on a new port and one
    reading, worked only because Solid ran them in the order they were made; the port promises no
    order between siblings, and the other one cancels the read.
  */
  let seen: ReturnType<typeof port> | undefined;
  effect(() => {
    const identity = port();
    if (identity !== seen) {
      seen = identity;
      untrack(forget);
    }
    // The status is the session's, already read by the time boot is ready: only the custody state is
    // this store's to read here.
    if (ready() && identity) void readCustody(identity);
  });

  // The log of whoever the session's status names, read again when that changes.
  effect(() => {
    const identity = port();
    const read = status();
    if (!ready() || !identity || !read) return;
    const person = read.did;
    untrack(() => void readLog(identity, person));
  });

  /*
    And when the person comes back to the app: what another device did meanwhile (asked for the master
    key, sent it here, named a device) reaches this computer only by reading again. Not while a
    change runs, whose own end reads everything.
  */
  effect(() => {
    if (!ready() || !port()) return;
    const again = () => {
      if (!untrack(busy)) void refresh();
    };
    onCleanup(platform.listen('focus', again));
  });

  effect(() => {
    const identity = port();
    if (!identity?.onFork) return;
    const off = identity.onFork((f) => setFork(f));
    onCleanup(off);
  });

  /*
    A change never rejects. It is called from a press in a template, where a rejection reaches only the
    console; so whatever stops it — no way to sign here, a reason the backend gave, a failure on the
    way — becomes `lastOutcome: 'failed'` with the reason in `error`, which the screens draw.
  */
  async function open(change: IdentityChange): Promise<IdentityChangeOutcome> {
    const identity = port();
    const refused = !identity?.change
      ? "This computer can't change your identity."
      : // Refused here as well as by the backend, so nothing opens on a change that cannot run.
        changeBlocked();
    if (refused || !identity?.change) {
      setLastOutcome('failed');
      setRefusal(refused);
      return 'failed';
    }
    setRunning(change);
    setRefusal('');
    setReadError('');
    let outcome: IdentityChangeOutcome;
    let reason = '';
    try {
      outcome = await identity.change(change);
    } catch (e) {
      outcome = 'failed';
      reason = message(e);
    } finally {
      setRunning(null);
    }
    // A change that ends after the session moved to another backend is that backend's no longer.
    if (port() !== identity) return outcome;
    setLastOutcome(outcome);
    // The session reads the status again with `me`: a device added or removed changes which authors
    // are this person's (`identity.ownDids`).
    await refresh();
    // After the read, which clears `error` when it succeeds: why the change failed outlives it,
    // unless the session moved to another backend during the read.
    if (reason && port() === identity) setRefusal(reason);
    return outcome;
  }

  const store: IdentityStore = {
    available,
    canChange,
    changeBlocked,
    identityUnknown,
    status,
    statusLoaded,
    did,
    keyId,
    vouched: () => status()?.vouched === true,
    canCheckEmail: memo(
      () =>
        session.identityCapabilities().emailCheck &&
        canChange() &&
        !!did() &&
        status()?.revoked == null &&
        status()?.vouched === false,
    ),
    thisDeviceRevoked: () => status()?.revoked != null,
    thisDeviceUnlinked: () => status()?.unlinked != null,
    keyLog: memo(() => {
      // A phone's custody service answers for the phone: its key is the one the log marks as here.
      const here = custodyDevice(custody());
      return here ? keyLogRows(events(), here.keyId, here.label) : keyLogRows(events(), keyId() || null);
    }),
    keyLogLoaded,
    forked: () => fork() !== null,
    fork,
    newerFormat,
    custody,
    pending: () => !!custody()?.pending,
    /*
      Fails closed: a custody or status that cannot be read is an identity nobody knows, not "none",
      so it keeps the question up (`identityUnknown`: the doors closed, `changeBlocked` the reason)
      rather than letting the person in as a guest they did not choose to be. Not while the first reads
      are still out: every session starts so, and the question would cover the window of a person who
      has an identity until the reads answer.
    */
    needsFirstRun: memo(
      () =>
        !!port()?.change &&
        available() &&
        // Read, or a read failed; not while the first reads are still out.
        (!identityUnknown() || !!custodyError() || !!session.identityStatusError()) &&
        !did() &&
        !startNow() &&
        !custody()?.holdsMaster,
    ),
    busy,
    running,
    lastOutcome,
    error,
    refresh,
    open,
    makeIdentity: () => open({ kind: 'create' }),
    checkEmail: () => open({ kind: 'check-email' }),
    linkToDevice: () => open({ kind: 'show-code' }),
    restoreIdentity: () => open({ kind: 'restore' }),
    startWithoutIdentity: () => {
      const key = deviceKey();
      try {
        if (key) platform.storage.setItem(startNowKey(key), '1');
      } catch {
        // Not remembered past this run; the question comes back next time, which is harmless.
      }
      setStartNowChosen(true);
    },
  };

  return store;
}
