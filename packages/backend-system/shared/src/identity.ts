/**
 * An agent's identity, beyond the session it is signed in with: the ways in (a password, a passkey),
 * the key that is them (a master key, recovery words, the log of every key change), the devices that
 * act as them, the bots that act for them, and what their plan allows.
 *
 * ## Why a port with little in it yet
 *
 * Settings shows all of this — the person's account is part of the app, not a site beside it — and the
 * backend that holds it is being built. So the screens come first, against this contract, and say
 * "coming soon" for whatever the backend in use cannot do. Hooking a backend up is then writing an
 * adapter, not reworking the screens, and a backend that never gains these keeps working with them
 * greyed out.
 *
 * Optional, like every port a backend may not have: absent, every capability is off.
 *
 * ## Capabilities first, then the calls a backend answers
 *
 * What a screen needs to decide is whether to offer a control, so the contract starts there. The
 * calls behind each control are added with the backend that answers them — a method nothing implements
 * is a guess at a shape, and the shape is the backend's to settle.
 *
 * ## Reads, and changes the port never sees the inside of
 *
 * `status`, `log` and `devices` are reads. A change — making the identity, adding a device, revoking
 * one — is signed by the master key, and where that key is kept is the backend's business: one
 * backend keeps it in a custody service its desktop host runs, another might keep it in a hardware
 * key or behind a provider's own sign-in. So the port asks for a change by kind (`change`) and learns
 * how it ended; the words, the passphrase and the key never pass through it, and nothing above the
 * port knows what holds them. `custody` says whether this computer can sign changes at all, and why
 * not when it cannot.
 */

import type {
  AdmissionOutcomeView,
  AdmissionRuleView,
  AdmittedMemberView,
  CredentialOfferView,
  CredentialStepView,
  CredentialVerdictView,
  CredentialView,
  GuardianPort,
} from './relationships';

/** What the identity backend can do, one switch per part of Settings. */
export interface IdentityCapabilities {
  /** Change the password the account is unlocked with. */
  password: boolean;
  /** Sign in with a passkey. */
  passkey: boolean;
  /** A master key the person holds, which can be added to another device or rotated. */
  masterKey: boolean;
  /** Twelve recovery words, shown once and asked for to recover. */
  recoveryWords: boolean;
  /** Check an email address, so the shared store keeps a vouch note for the identity (`check-email`). */
  emailCheck: boolean;
  /** The log of every key change, readable and exportable. */
  keyLog: boolean;
  /** Take everything to another provider: the key log and private spaces, as a file. */
  export: boolean;
  /** Sign every device out at once. */
  logOutEverywhere: boolean;
  /** Close the account. */
  deleteAccount: boolean;
  /** List the devices that act as the person, and remove one. */
  devices: boolean;
  /** Link another device by a code or a scan. */
  linkDevice: boolean;
  /** Add a host (Coasys cloud, or one by its address) as a device that serves the person (`add-cloud-device`). */
  cloudDevice: boolean;
  /** Choose which device serves this session. */
  switchDevice: boolean;
  /** What the person's plan includes and how much of it is used. */
  plan: boolean;
  /** Paying for a plan. */
  billing: boolean;
}

export const NO_IDENTITY_CAPABILITIES: IdentityCapabilities = {
  password: false,
  passkey: false,
  masterKey: false,
  recoveryWords: false,
  emailCheck: false,
  keyLog: false,
  export: false,
  logOutEverywhere: false,
  deleteAccount: false,
  devices: false,
  linkDevice: false,
  cloudDevice: false,
  switchDevice: false,
  plan: false,
  billing: false,
};

export interface IdentityPort {
  /** What this backend can do. Asked once a session is usable; a backend may answer asynchronously. */
  capabilities(): IdentityCapabilities | Promise<IdentityCapabilities>;
  /**
   * What this session's device key speaks for: the person's `did:scid`, or `null` while it speaks
   * for nobody yet. Absent on a backend with no key log.
   */
  status?(): Promise<IdentityStatusView>;
  /** The person's key log, oldest first, every event already checked by the backend. */
  log?(did: string): Promise<KeyLogView>;
  /** The device keys the log lists, revoked ones included. */
  devices?(): Promise<DeviceKeyView[]>;
  /**
   * Called when the backend finds two different logs for one identity (a fork). Returns its
   * unsubscribe.
   */
  onFork?(listener: (fork: KeyLogFork) => void): () => void;
  /**
   * Whether this computer can sign changes to the identity, as public facts. Absent on a backend
   * that cannot change an identity from here; the screens then offer no change.
   */
  custody?(): Promise<IdentityCustodyView>;
  /**
   * Runs a change wherever the master key is kept, and resolves with how it ended. The person is
   * asked there, not here: whatever the backend shows them (its own window, a device prompt) is its
   * own confirmation. Rejects only when the change could not be started at all.
   */
  change?(change: IdentityChange): Promise<IdentityChangeOutcome>;
  /**
   * This computer's device key leaves the identity, signed by the key itself: no master key is
   * needed, so no custody window opens. The key is dead here from then on and the agent is signed
   * out. Resolves when it is done; rejects with an `Error` whose message is a plain sentence a
   * person can read (no identity, not listed, already unlinked, not allowed). A backend that cannot
   * do this rejects the same way. When the answer was lost or the backend cannot say whether it
   * happened, it rejects with an `UnlinkUncertainError`: the unlink may have been done.
   *
   * A master key kept on this computer is deleted once the unlink lands: an unlinked computer keeps
   * nothing that can act as the person. When the unlink was done and only that delete failed, it
   * rejects with a `MasterKeptError`; {@link forgetUnlinked} tries the delete again. Where the key's
   * keeper cannot be asked first, nothing is unlinked.
   */
  unlinkSelf(): Promise<void>;
  /**
   * Deletes the master key of an identity this computer has left, wherever
   * {@link IdentityCustodyView.masterLeft} says one is still here. Takes nothing from an identity
   * this computer still speaks for. Rejects with a plain sentence when it cannot. Present with
   * {@link custody}.
   */
  forgetUnlinked?(): Promise<void>;

  /*
    Which device serves this session: this computer, or a server the person reached by its address.
    A server lets this computer in with its device key, so a device the person revokes is let in
    nowhere any more. Present where the backend can sign that login (`switchDevice`).
  */
  /** The devices this account can be served by, and which one serves it now. */
  serving?(): Promise<ServingView>;
  /**
   * Logs in to the server at `address` with this computer's device key, and keeps it in the list
   * once it lets this computer in. Resolves with why not when it does not; never rejects.
   */
  addServer?(address: string): Promise<AddServerOutcome>;
  /** Forgets a server. Not the one serving this session. */
  removeServer?(id: string): Promise<void>;
  /**
   * Serves this account from the device `id` ({@link THIS_COMPUTER_ID}, or a server's id) from now
   * on, and starts the app over against it. Ends this session's login on a server it leaves.
   */
  serveFrom?(id: string): Promise<void>;
  /** Called when the server serving this session ends it. Returns its unsubscribe. */
  onSessionEnded?(listener: (ended: ServingSessionEnded) => void): () => void;

  /*
    Relationships (see `relationships.ts`). Credentials and admission are the executor's: a backend
    that has no such calls leaves them out, and the screens then offer nothing for them. Guardians
    are a contract the client flows will answer; `guardians` is absent where nothing answers it.
  */
  /** Opens an offer to show as a QR code. Good for 5 minutes and one proposal. */
  credentialOffer?(): Promise<CredentialOfferView>;
  /** Answers another person's offer (`offerCode`, as scanned or pasted) for `context`. */
  credentialPropose?(offerCode: string, context: string): Promise<CredentialStepView>;
  /** Opens a sealed proposal or reply the other person handed over, and stores the credential. */
  credentialReceive?(sealed: string): Promise<CredentialStepView>;
  /** The credentials this person holds. */
  credentials?(): Promise<CredentialView[]>;
  /** Checks the credential `id` against both key logs. */
  credentialCheck?(id: string): Promise<CredentialVerdictView>;
  /** The rule of space `spaceId` for who may join, or `null` while it sets none. */
  admissionRule?(spaceId: string): Promise<AdmissionRuleView | null>;
  /** Sets the rule of space `spaceId`. Only the person who made the space may; resolves `false` if refused. */
  setAdmissionRule?(spaceId: string, rule: AdmissionRuleView): Promise<boolean>;
  /** Asks the members of space `spaceId` to admit this person, showing the credentials the rule counts. */
  requestAdmission?(spaceId: string): Promise<AdmissionOutcomeView>;
  /** The people whose join a member of space `spaceId` has accepted. */
  admittedMembers?(spaceId: string): Promise<AdmittedMemberView[]>;
  /** Guardians and recovery. */
  guardians?: GuardianPort;
}

/** The id of this computer among the devices that can serve the account. */
export const THIS_COMPUTER_ID = 'this-computer';

/** A device that can serve this account. */
export interface ServingDeviceView {
  /** {@link THIS_COMPUTER_ID}, or the server's address. */
  id: string;
  /** "This computer", or the name the server was saved under (its host). */
  name: string;
  /** The server's address; `null` for this computer. */
  address: string | null;
  /** It serves this session now. */
  current: boolean;
}

export interface ServingView {
  devices: ServingDeviceView[];
  /**
   * What this session is on the server serving it: `operator` runs the server, `agent` is served by
   * it as one of its agents. `null` on this computer.
   */
  role: 'operator' | 'agent' | null;
  /**
   * Why the chosen server does not serve this session, in words a person reads: it was chosen, and
   * this start could not log in there, so this computer serves instead. `null` otherwise.
   */
  problem: string | null;
}

/** How adding a server ended. `reason` is the backend's word for a refusal; `message` says it. */
export type AddServerOutcome = { ok: true; id: string } | { ok: false; reason: string; message: string };

/**
 * How a server ended this session: `revoked` when this computer's device key is no longer one of the
 * person's (the person removed this device), `ended` for anything else (logged out from elsewhere,
 * expired while the app could not renew it).
 */
export interface ServingSessionEnded {
  reason: 'revoked' | 'ended';
  /** The server's id. */
  id: string;
  name: string;
}

/**
 * A change to the identity, or a step toward one, run where the master key is kept.
 *
 * - `create`: make the identity, or finish publishing one made here
 *   ({@link IdentityCustodyView.pending}).
 * - `add-device`: give a server an offer link.
 * - `scan-device`: add a device by the code it shows.
 * - `show-code`: on a computer of no identity yet, show its code for a device of the identity to add.
 * - `take-master`: keep the master key another device sent here.
 * - `retry-send`: send again a master key that did not go ({@link IdentityCustodyView.unsent}).
 * - `ask-master`: ask a device that keeps the master key to send it here.
 * - `answer-request`: answer what another device asked (send the master key, revoke devices).
 * - `rename`: name a device, in the private record only its devices read.
 * - `unlink`: retire a device key: it signs nothing new, and what it signed before stays valid.
 * - `revoke`: revoke a device that was lost or stolen; the time it stops being trusted from is asked
 *   where the master key is kept. The person may rotate the master key in the same step.
 * - `rotate-master`: rotate the master key from the 12 words, so every copy kept until now stops.
 * - `restore`: on a computer of no identity yet, bring the identity back from the 12 words, locking
 *   out the devices the person picks.
 * - `remove-master`: stop keeping the master key on this computer; refused for the only copy.
 * - `add-bot`: `add-device` for a bot, which claims the offer itself. Its key joins the log with the
 *   bot mark.
 * - `add-cloud-device`: add a host as a device: the host's managed agent claims an offer the person
 *   opens, and the person confirms the match code. `host` is Coasys cloud, or an address the person
 *   typed (a host chosen in the cascade hands its address here).
 * - `check-email`: check an email address with the platform, and keep the vouch note it gives
 *   beside the identity's log, so `IdentityStatusView.vouched` turns `true`.
 * - `choose-guardians`, `approve-recovery`, `recover-with-guardians`, `cancel-pending`: the guardian
 *   steps of the custody service (a guardian choice, a guardian's approval, a recovery on a computer of
 *   no identity, and the cancel of a change that waits; `id` names the change). Only a custody service
 *   that runs them accepts them ({@link GuardianPort}).
 * - `accept-share`: a guardian keeps the share an owner handed over. The window takes the code and
 *   gives it to the custody service itself; no step of the service is open.
 */
export type IdentityChange =
  | { kind: 'create' }
  | { kind: 'add-device' }
  | { kind: 'scan-device' }
  | { kind: 'show-code' }
  | { kind: 'take-master' }
  | { kind: 'retry-send' }
  | { kind: 'ask-master' }
  | { kind: 'answer-request'; id: string }
  | { kind: 'rename'; keyId: string }
  | { kind: 'unlink'; keyId: string }
  | { kind: 'revoke'; keyId: string }
  | { kind: 'rotate-master' }
  | { kind: 'restore' }
  | { kind: 'remove-master' }
  | { kind: 'add-bot' }
  | { kind: 'add-cloud-device'; host: CloudHost }
  | { kind: 'check-email' }
  | { kind: 'choose-guardians' }
  | { kind: 'approve-recovery' }
  | { kind: 'recover-with-guardians' }
  | { kind: 'cancel-pending'; id: string }
  | { kind: 'accept-share' };

/** The host `add-cloud-device` adds. */
export type CloudHost = { kind: 'coasys' } | { kind: 'address'; url: string };

/** `IdentityPort.unlinkSelf` could not tell whether the unlink happened: ask the status again. */
export class UnlinkUncertainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnlinkUncertainError';
  }
}

/** `IdentityPort.unlinkSelf` unlinked this computer, and its master key is still here. */
export class MasterKeptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MasterKeptError';
  }
}

/** How a change ended: made, abandoned by the person, or refused along the way. */
export type IdentityChangeOutcome = 'done' | 'cancelled' | 'failed';

/** Whether this computer can sign changes to the identity: public facts, never a secret. */
export interface IdentityCustodyView {
  /** The identity whose master key this computer keeps, or `null`. */
  did: string | null;
  /** This computer keeps a master key of `did`. */
  holdsMaster: boolean;
  /** How the key is unlocked here: the operating system's own prompt, or a passphrase. */
  unlock: 'os' | 'passphrase' | null;
  /** Why no change can be made here, in words a person reads; `null` when one can. */
  blocked: string | null;
  /**
   * The devices the identity's private record names, which only its devices can read. Empty before
   * the first one is named, and where the record cannot be read now.
   */
  devices: DeviceNameView[];
  /**
   * The revoked or unlinked keys that may still hold a valid master key, as the key log says: it let
   * them keep the master key, and none has rotated it since. A revoke or an unlink leaves a copy of
   * the master key valid, and the private record drops an ended key's entry, so only the log keeps
   * this.
   */
  endedHolders: string[];
  /** What other devices asked and is waiting for an answer from a device that keeps the master key. */
  requests: DeviceRequestView[];
  /**
   * A master key another device sent waits in this device's inbox for it to take. A computer and a
   * phone both report it, apart from `recordOwed` (coasys/ad4m
   * `mental-models/agents/identity/person-identity/README.md` owns both facts).
   */
  masterWaiting: boolean;
  /**
   * The private record is still owed this device's mark for the key it keeps (a make or take whose
   * record write was cancelled or failed). The take makes the mark. A computer and a phone both
   * report it, apart from `masterWaiting`: both can be true, and the Devices page then shows the
   * waiting key, whose take makes the mark too.
   */
  recordOwed: boolean;
  /**
   * The device the custody service answers for, where it is not the backend's own: a phone that
   * reaches a computer's node keeps its own key, so that key, not the node's, is this device. `null` where
   * the custody service runs beside the backend (the desktop), whose own key `IdentityStatusView.keyId` and `DeviceKeyView.thisDevice` already name.
   */
  thisDevice?: CustodyDeviceView | null;
  /**
   * Another active device provably holds the current master key: the private record says so, that
   * device's own signed holder fact says so, and the key log let it keep the key. The record's
   * `holdsMaster` alone is any linked device's to write, so a warning that this computer keeps the
   * only copy reads this, not the rows. `false` when the record or the log cannot be read now.
   */
  anotherCopy: boolean;
  /**
   * The key log lets this computer keep the master key but lists an encryption key for it that this
   * computer no longer has. Nothing sent to it opens any more — no master key, no device list (so
   * `devices` is empty) — until it is revoked from a device that holds the master key and linked
   * again.
   */
  encMismatch: boolean;
  /**
   * An identity made here and not published yet, or `null`. Nothing publishes it on its own: the
   * `create` change does.
   */
  pending: string | null;
  /** A master key meant for another device has not been sent: the `retry-send` change sends it. */
  unsent: boolean;
  /**
   * This computer was unlinked and still keeps that identity's master key:
   * {@link IdentityPort.forgetUnlinked} deletes it.
   */
  masterLeft: boolean;
  /**
   * Coasys cloud's address, as the custody service has it (one value, set once there). `null` (or
   * absent) where there is none, so no view of Coasys cloud is offered.
   */
  cloudUrl?: string | null;
}

/** The device a custody service answers for, set apart from the backend it reaches. */
export interface CustodyDeviceView {
  /** Its id in the key log (`d3`); `null` before the log lists it. */
  keyId: string | null;
  /** `phone-app`, … as the private record's kinds go. */
  kind: string;
  /** What sort of device it is, for the words about it: "No master key on this phone". */
  form: 'phone' | 'computer';
}

/** A device as the private record names it. */
export interface DeviceNameView {
  keyId: string;
  name: string;
  /** `desktop-app`, `server`, … as the record says. */
  kind: string;
  /** Whether it keeps the master key: yes, no, or sent and not yet taken. */
  holdsMaster: 'yes' | 'no' | 'offered';
}

/** A request of another device, waiting for an answer. */
export interface DeviceRequestView {
  id: string;
  kind: 'send-master' | 'confirm-revoke';
  /** The key id of the device that asked. */
  by: string;
  /** For `confirm-revoke`: the keys it asks to revoke. */
  keyIds: string[];
  /** Unix seconds. */
  expires: number;
}

/** Two different events at one place in a log, as the backend recorded them. */
export interface KeyLogFork {
  seq: number;
  ours: string;
  theirs: string;
}

/** The head of a log, as the shared store signed it. */
export interface KeyLogHead {
  seq: number;
  hash: string;
  /** Unix seconds. */
  time: number;
  /** The store that signed it, as a `did:key`. */
  store: string;
}

/** What this session's device key speaks for. */
export interface IdentityStatusView {
  /** The person's `did:scid`, or `null` while this device speaks for nobody. */
  did: string | null;
  /** This device's key, a multikey. */
  deviceKey: string;
  /** This device's id in the log (`d1`), once the log lists it. */
  keyId: string | null;
  /** The seq of the event that revoked this device, if one did. */
  revoked: number | null;
  /**
   * The seq of the event that unlinked this device, if one did. A key the log shows unlinked no
   * longer speaks for the person: the executor signs the agent out of it.
   */
  unlinked: number | null;
  head: KeyLogHead | null;
  fork: KeyLogFork | null;
  /**
   * Set while the shared store answers this log behind what the backend has already checked (a
   * store restored from a backup, or not caught up): the backend answers from what it holds
   * meanwhile. `null` once the store catches up, and on a backend that does not say.
   */
  storeBehind: KeyLogStoreBehind | null;
  /**
   * Set while this identity's log uses a newer format than this build reads (`seq` is the event that
   * does, `format` what it names): nothing here can change the identity until Coasys is updated.
   * `null` when it does not, and on a backend that does not say.
   */
  newerFormat: KeyLogNewerFormat | null;
  /**
   * The shared store keeps a vouch note for `did`: an email check (`check-email`) showed that a
   * person made it. `false` while it keeps none, and while this device speaks for nobody.
   */
  vouched: boolean;
}

/** The log event this build cannot read, and the format it names. */
export interface KeyLogNewerFormat {
  seq: number;
  format: string;
}

/** The start of the reason an identity change is refused for a log in a newer format. */
export const NEWER_FORMAT_PREFIX = 'newer-format:';

/** The executor's own text of a refusal: the SDK's `RpcError` puts `RPC error <status>: ` before it. */
export const executorReason = (message: string): string => message.replace(/^RPC error \d+: /, '');

/** Whether a change failed because the identity's log is in a newer format than this build reads. */
export const isNewerFormatError = (reason: string): boolean => executorReason(reason).startsWith(NEWER_FORMAT_PREFIX);

/** The shared store answering a log behind the backend's own copy. */
export interface KeyLogStoreBehind {
  /** When the backend first saw it behind, in unix seconds. */
  since: number;
  /** The seq of the store's head at its last answer; `null` when it answered no log. */
  seq: number | null;
}

/** One device key a log event names. */
export interface KeyLogDevice {
  id: string;
  sign: string;
}

/** One event of a key log, in the words a screen needs. */
export interface KeyLogEvent {
  seq: number;
  /** `incept`, `add`, `unlink`, `revoke`, `rotate`, or whatever a later format adds. */
  op: string;
  /** The event's hash in the log, the next event's `prev`, where the backend reports one. */
  hash: string | null;
  /** The device keys this event adds. */
  added: KeyLogDevice[];
  /** The device key ids this event unlinks. */
  unlinked: string[];
  /** The device key ids this event revokes. */
  revoked: string[];
}

export interface KeyLogView {
  did: string;
  events: KeyLogEvent[];
  head: KeyLogHead | null;
  fork: KeyLogFork | null;
}

/** One key of the person's key log: a device's, or a bot's (`bot` set). */
export interface DeviceKeyView {
  keyId: string;
  /** The key, a multikey. */
  sign: string;
  /**
   * The id a record this device signs carries as its `author` — what `identity.ownDids` lists and an author
   * filter matches. The backend derives it from the key; neutral code never builds one.
   */
  author: string;
  /** Whether it is this session's own device key. */
  thisDevice: boolean;
  /** The seq of the event that added it. */
  addedSeq: number;
  /** The seq of the event that unlinked it, or `null` while it is not. */
  unlinkedSeq: number | null;
  /** The seq of the event that revoked it, or `null` while it is valid. */
  revokedSeq: number | null;
  /**
   * The key log's bot mark: the key is a bot's. This is the one trusted source for that; the private
   * record's `kind` is the person's own label and never decides it.
   */
  bot?: boolean;
}
