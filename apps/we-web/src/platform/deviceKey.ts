/**
 * The phone app's `DeviceKey` plugin, as WE's web build reaches it.
 *
 * The plugin is native code in `apps/we-mobile` (Kotlin, over the Rust crate
 * ad4m's `ad4m-phone-custody`): it makes and keeps the phone's device key and enc key, their seeds sealed
 * by the Android Keystore, and signs with the device key. Nothing it returns is secret: public keys,
 * the identity it joined, and signed statements. This module is only its typed surface and the
 * bridge to it; it imports nothing, so WE's web build carries no Capacitor dependency, and in a
 * browser (no native bridge, no plugin) {@link deviceKeyPlugin} answers `null`.
 */

/** The phone's two public keys. */
export interface DevicePublic {
  /** The Ed25519 device key, `z6Mk…`: what signs. */
  sign: string;
  /** The X25519 enc key, `z6LS…`: what a holder seals to. */
  enc: string;
  /** `did:key:` of the device key. */
  didKey: string;
}

/** Where the Keystore keeps the key that seals the seeds. `none` until it has been made. */
export type KeyProtection = 'strongbox' | 'tee' | 'software' | 'unknown' | 'none';

/** The identity whose log lists this phone's device key. */
export interface DeviceIdentity {
  /** The bare scid. */
  scid: string;
  /** `did:scid:coasys:1:<scid>`. */
  did: string;
  /** The log entry that added this phone, when the store said. */
  seq: number | null;
}

/** A claim sent and not answered yet. */
export interface PendingClaim {
  did: string;
  offerId: string;
  store: string;
  /** The code the holder shows too: the person checks the two match. */
  matchCode: string;
}

export interface DeviceKeyStatus {
  keys: DevicePublic | null;
  identity: DeviceIdentity | null;
  pending: PendingClaim | null;
  protection: KeyProtection;
}

/** How a claim stands. */
export type ClaimProgress =
  | { state: 'waiting'; detail: string }
  | { state: 'joined'; did: string; scid: string; seq: number | null }
  | { state: 'ended'; reason: string };

/** What a signed session request asks of the executor. */
export interface SessionSignRequest {
  purpose: 'login' | 'renew';
  /** The executor's DID, from `user.sessionChallenge`. */
  executor: string;
  /** The URL this app dials: the statement's audience is its origin. */
  url: string;
  /** From `user.sessionChallenge`. */
  challenge: string;
  /** The grant a `renew` renews; a `login` names none. */
  grant?: string;
}

/** A `coasys:session` key statement and the device key's signature: `SignedKeyStatement`. */
export interface SignedSessionStatement {
  statement: {
    v: 1;
    purpose: 'login' | 'renew';
    scid: string;
    key: string;
    executor: string;
    audience: string;
    challenge: string;
    client: { kind: 'native' };
    grant?: string;
    issuedAt: number;
  };
  sig: string;
}

/**
 * Why a call was refused: the Rust error's variant (or the plugin's own), as `code`. The ones a
 * caller acts on: `NoKeys`, `KeysExist`, `NoIdentity`, `AlreadyJoined`, `NoClaim`, `Sealer`
 * (the Keystore refused), `Invalid`, `NoBiometrics`, `WeakProtection`, `Ended` (a link is over),
 * `CameraDenied`, `NoCamera`, `Cancelled`, `Mismatch` (the codes were not the same), `NotAllowed`
 * (the page may not call it: only the phone's identity page may link, send the master key, rename
 * or answer).
 */
export interface DeviceKeyError extends Error {
  code?: string;
}

/** The identity as this phone sees it, from the store. */
export interface PhoneIdentityView {
  did: string;
  /** This phone's id in the log (`d3`); `null` before the store lists it. */
  keyId: string | null;
  fingerprint: string;
  /** The log entry that revoked this phone, when one did. */
  revoked: number | null;
  /** The index of the master key this phone keeps, when it keeps one. */
  masterIndex: number | null;
  /** Where the master-key sealer's key is: `strongbox`, `tee`, `software` or `unknown`. */
  protection: string;
  store: string;
  /** The log's head seq. */
  head: number | null;
  /** The phone has a strong biometric enrolled: without one it cannot keep the master key. */
  biometrics: boolean;
}

/** A master key taken from the inbox. `note`: kept, but the record does not say so yet. */
export interface MasterTaken {
  did: string;
  index: number;
  note: string | null;
}

/** A request this phone posted for the master key. */
export interface MasterAsked {
  requestId: string;
  keyId: string;
  fingerprint: string;
  /** The code the answering device shows beside the request. */
  code: string;
}

/** Another device's request, as the holder sees it. */
export interface DeviceRequestView {
  id: string;
  kind: 'send-master' | 'confirm-revoke';
  /** The posting device's key id. */
  by: string;
  /** The posting device's name. */
  device: string;
  fingerprint: string;
  /** The code the posting device shows. */
  code: string;
  /** For `confirm-revoke`: the names of the devices to revoke. */
  targets: string[];
  /** For `confirm-revoke`: their key ids, in the order of `targets`. */
  targetKeys: string[];
  rotate: boolean;
  /** Unix seconds. */
  expires: number;
  /** Why it cannot be answered here; `null` when it can. */
  problem: string | null;
}

/** A request answered. `note`: a later step (the record write) that did not pass. */
export interface RequestAnswered {
  kind: string;
  device: string;
  note: string | null;
}

/** One device of the identity: the log's key with the record's details. */
export interface PhoneDeviceView {
  keyId: string;
  fingerprint: string;
  name: string;
  /** `phone-app`, `desktop-app`, …; `null` when the record does not say. */
  kind: string | null;
  addedSeq: number;
  revokedSeq: number | null;
  thisDevice: boolean;
  holdsMaster: 'yes' | 'offered' | 'no';
  masterIndex: number | null;
  /** The log lets it keep the master key. */
  mayKeepMaster: boolean;
  bot: boolean;
}

/** How a link this phone runs as the holder stands. */
export type LinkStep =
  | { step: 'ticket-sent'; expires: number }
  | { step: 'claimed'; code: string; hint: string | null; canKeepMaster: boolean }
  | { step: 'linked'; keyId: string; seq: number; masterSent: boolean; note: string | null };

/** One device of the identity a restore's words make: ticked to lock out when it may be lost. */
export interface RestoreDeviceView {
  keyId: string;
  /** The record's name; `null` when the record does not name it or could not be read. */
  name: string | null;
  /** `phone-app`, `desktop-app`, …; `null` when the record does not say. */
  kind: string | null;
  lockOut: boolean;
}

/**
 * What a make, restore or rotate shows next (`IdentityStepsJson.kt`, from `PhoneScreen` in
 * ad4m's `ad4m-phone-custody/src/steps.rs`). `show-words` carries the 12 new words: the page shows them
 * with the window secure and keeps no copy past the screen.
 */
export type IdentityScreen =
  | { screen: 'show-words'; words: string[] }
  /** Two of the words asked back, at `positions` (from 1); `error` when the last answer did not match. */
  | { screen: 'confirm-words'; positions: [number, number]; error: string | null }
  /** The words are confirmed: the person names this phone. */
  | { screen: 'name-device' }
  /** Type the 12 words; a refused word is named by its place only (`position`, from 1). */
  | { screen: 'enter-words'; purpose: 'restore' | 'rotate'; error: string | null; position: number | null }
  | { screen: 'restore-devices'; did: string; devices: RestoreDeviceView[]; note: string | null }
  /** Made and published: this phone is `keyId` in the log and keeps master #0. The make's last screen. */
  | { screen: 'identity-ready'; did: string; keyId: string; note: string | null }
  /** The make stopped before it was published. `pending`: the phone keeps master #0 and the identity. */
  | { screen: 'make-stopped'; did: string | null; reason: string; pending: boolean }
  /** The restore's last screen. */
  | { screen: 'restored'; did: string; name: string; keyId: string; revoked: string[]; note: string | null }
  /**
   * The restore's rotation is published and the lock-out's revoke is not (`names` are the record's,
   * null where it names none). `try-again` publishes the revoke, from now, with no words asked.
   */
  | {
      screen: 'rotated-not-revoked';
      index: number;
      keyIds: string[];
      names: Array<string | null>;
      reason: string;
      needsWords: false;
    }
  /** The restore's rotation is published and this phone is not in the log yet. */
  | { screen: 'restore-not-linked'; did: string; revoked: string[]; reason: string }
  /** The rotation's last screen: this phone keeps master `index`. */
  | { screen: 'master-rotated'; index: number; revoked: string[]; note: string | null }
  /** Master `index` is current and this phone could not keep it. */
  | { screen: 'master-not-kept'; index: number; revoked: string[]; reason: string; note: string | null };

/** The person's answer to an {@link IdentityScreen}. */
export type IdentityInput =
  | { input: 'words-written' }
  | { input: 'confirm-words'; first: string; second: string }
  | { input: 'name-device'; name?: string }
  | { input: 'twelve-words'; words: string }
  | { input: 'lock-out'; keyIds: string[]; name?: string }
  /** To `make-stopped`, `rotated-not-revoked`, `restore-not-linked` and `master-not-kept`. */
  | { input: 'try-again' };

/** A flow's screen, and whether the flow is over (its last screen, or one it ended on). */
export interface IdentityFlowStep {
  screen: IdentityScreen;
  ended: boolean;
}

/** A flow started: its id, for `identityStep` and `identityCancel`, and its first screen. */
export interface IdentityFlowStart extends IdentityFlowStep {
  flow: string;
}

/** The plugin's methods. Every one runs off the phone's main thread. */
export interface DeviceKeyPlugin {
  /**
   * Whether the loaded document may make the calls that are the identity page's alone: false while
   * that page is still loading.
   */
  pageReady(): Promise<{ ready: boolean }>;
  status(): Promise<DeviceKeyStatus>;
  /** Makes the two keys. Refuses (`KeysExist`) when the phone has them already. */
  create(): Promise<DevicePublic & { protection: KeyProtection }>;
  /**
   * Claims the offer in `link` (an offer link a custody holder showed, or the `coasys:offer:1:`
   * string) with this phone's keys, and posts the claim to the offer's store. `hint` is the name
   * the phone suggests for itself.
   */
  join(options: { link: string; hint?: string }): Promise<{
    did: string;
    matchCode: string;
    progress: ClaimProgress;
  }>;
  /** Asks the store how the pending claim stands, for up to `seconds` (60 by default). */
  waitJoined(options?: { seconds?: number }): Promise<{ progress: ClaimProgress }>;
  /**
   * Drops the pending claim: the person gave up on the join, or the store never answered. Nothing
   * pending is no error, and a joined identity is never touched.
   */
  cancelJoin(): Promise<Record<string, never>>;
  /**
   * A key statement for one executor, signed by the device key once the person has confirmed the
   * address in a prompt.
   */
  signSession(request: SessionSignRequest): Promise<SignedSessionStatement>;
  /**
   * The identity as the store has it now. Refused with `NoIdentity` when the phone is in none, and
   * with `Unavailable` when that cannot be told: the key file names none, the person chose one here
   * and the store does not answer for its log.
   */
  identityStatus(): Promise<PhoneIdentityView>;
  /**
   * Takes the master key waiting in this phone's inbox and seals it behind the biometric; `null`
   * when none is waiting. Refused with `NoBiometrics` on a phone without one, and with
   * `WeakProtection` when the Keystore is not secure hardware and the person declined.
   */
  takeMaster(): Promise<{ taken: MasterTaken | null }>;
  /** Asks the devices that hold the master key to send it here. */
  askForMaster(): Promise<MasterAsked>;
  /**
   * Without taking anything (no prompt): `waiting`, a master key another device sent waits here;
   * `owed`, this phone keeps the master key but its mark in the private record is still owed (false
   * when that cannot be read, so it never hides a waiting key). Two independent facts (coasys/ad4m
   * `mental-models/agents/identity/person-identity/README.md`).
   */
  masterWaiting(): Promise<{ waiting: boolean; owed: boolean }>;
  /** Requests of other devices this phone can answer. */
  requests(): Promise<{ requests: DeviceRequestView[] }>;
  /** Answers a request; asks for the biometric to use the master key. */
  answer(options: { id: string }): Promise<RequestAnswered>;
  devices(): Promise<{ devices: PhoneDeviceView[] }>;
  /** Renames a device, after the person has confirmed the new name in a prompt. */
  rename(options: { keyId: string; name: string }): Promise<Record<string, never>>;
  revoke(options: { keyIds: string[] }): Promise<{ note: string | null }>;
  /**
   * Opens the camera on the new device's `coasys:device:1:` code and starts linking it; the link's
   * id. The code is read natively and never handed in: a page that could name one could enrol a
   * device of its own. Refused with `CameraDenied`, `NoCamera` or `Cancelled`.
   */
  scanDevice(): Promise<{ link: string }>;
  /** Waits for the link's next step. */
  linkNext(options: { link: string }): Promise<LinkStep>;
  /**
   * Adds the device, with its name, and sends it the master key or not. The phone asks the person
   * for the code the other device shows and compares it itself (`Mismatch` ends the link), and asks
   * for a biometric of its own before it sends the master key.
   */
  linkConfirm(options: { link: string; name?: string; keepMaster?: boolean }): Promise<Record<string, never>>;
  linkCancel(options: { link: string }): Promise<Record<string, never>>;
  /**
   * Opens the camera on a QR code whose text starts with `prefix`. Refused with `CameraDenied`,
   * `NoCamera` or `Cancelled`.
   */
  scanCode(options: { prefix: string; title?: string }): Promise<{ text: string }>;
  /**
   * Makes an identity on this phone: the 12 new words first (`show-words`), or `make-stopped` when
   * one made here before is not published yet (its try again publishes it). Refused with `NoKeys`, `AlreadyJoined`, `NoBiometrics`,
   * `WeakProtection` (the person declined to keep the master key without secure hardware) and
   * `Unavailable` (the store did not answer: nothing was kept).
   */
  startMake(): Promise<IdentityFlowStart>;
  /** Restores an identity from its 12 words (`enter-words`, `restore`). Refused as `startMake` is. */
  startRestore(): Promise<IdentityFlowStart>;
  /**
   * Rotates the master key with the 12 words (`enter-words`, `rotate`). Refused with `NoIdentity`
   * on a phone that is no device of one, and as `startMake` is.
   */
  startRotate(): Promise<IdentityFlowStart>;
  /**
   * Answers the flow's screen. Refused with `WrongInput` when `input` does not answer it (the flow
   * stays where it was), `Ended` when the flow is over, and `Invalid` for an input the plugin cannot
   * read; any other refusal ends the flow.
   */
  identityStep(options: { flow: string; input: IdentityInput }): Promise<IdentityFlowStep>;
  /**
   * Ends the flow; it wipes the words it holds. It may be called while a step runs: that step stops
   * at its next request to the store, and then refuses.
   */
  identityCancel(options: { flow: string }): Promise<Record<string, never>>;
  /** An identity made here and not published yet, by its DID; asks no network. */
  pendingIdentity(): Promise<{ did: string | null }>;
  /** Publishes it: its DID, or `null` when none was pending. `Unavailable` while the store does not answer. */
  finishPending(): Promise<{ did: string | null }>;
  /** Sends the new master key again to the apps a rotate or restore did not reach: what is left, or `null`. */
  retryMasterPushes(): Promise<{ note: string | null }>;
  /** Marks the window secure (no screenshots, no recent-apps thumbnail) or clears it; answered once set. */
  setSecure(options: { on: boolean }): Promise<Record<string, never>>;
}

/**
 * What a device that only *links* to an identity has: the part of the plugin a browser's has too
 * (`@coasys/browser-custody`). It keeps a device key and an enc key and no master key, so it joins
 * an identity by an offer, signs a key login, and reads the identity and its devices. It never
 * makes, restores or rotates an identity, and never takes, asks for or sends the master key: those
 * calls are the {@link DeviceKeyPlugin}'s alone (the phone's), so TypeScript refuses a browser that
 * reaches for one. Every {@link DeviceKeyPlugin} is a `LinkedDeviceKey`.
 */
export type LinkedDeviceKey = Pick<
  DeviceKeyPlugin,
  | 'pageReady'
  | 'status'
  | 'create'
  | 'join'
  | 'waitJoined'
  | 'cancelJoin'
  | 'signSession'
  | 'identityStatus'
  | 'devices'
>;

/** The part of Capacitor's native bridge this uses: present only inside the phone app. */
interface NativeBridge {
  isPluginAvailable?(name: string): boolean;
  nativePromise?(plugin: string, method: string, options?: unknown): Promise<unknown>;
}

const PLUGIN = 'DeviceKey';

/** Where a document keeps its mark: `CallerDelivery` in the native plugins reads the same name. */
const DOCUMENT_MARK = '__weDeviceKeyDocument';

/**
 * This document's mark, made on first use. It goes with every call, and the plugin hands the answer
 * only to a window that still holds it, so a page that replaces this one never receives it.
 */
function documentMark(): string {
  const held = globalThis as { [DOCUMENT_MARK]?: string };
  return (held[DOCUMENT_MARK] ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join(''));
}

/**
 * The plugin, when this page runs in the phone app; `null` in a browser or a desktop shell.
 * `bridge` is for the tests; the app passes nothing and the global is read.
 */
export function deviceKeyPlugin(
  bridge: NativeBridge | undefined = (globalThis as { Capacitor?: NativeBridge }).Capacitor,
): DeviceKeyPlugin | null {
  if (!bridge?.nativePromise || !bridge.isPluginAvailable?.(PLUGIN)) return null;
  const call = <T>(method: string, options?: object): Promise<T> =>
    bridge.nativePromise!(PLUGIN, method, { ...options, document: documentMark() }) as Promise<T>;
  return {
    pageReady: () => call('pageReady'),
    status: () => call('status'),
    create: () => call('create'),
    join: (options) => call('join', options),
    waitJoined: (options) => call('waitJoined', options),
    cancelJoin: () => call('cancelJoin'),
    signSession: (request) => call('signSession', request),
    identityStatus: () => call('identityStatus'),
    takeMaster: () => call('takeMaster'),
    askForMaster: () => call('askForMaster'),
    masterWaiting: () => call('masterWaiting'),
    requests: () => call('requests'),
    answer: (options) => call('answer', options),
    devices: () => call('devices'),
    rename: (options) => call('rename', options),
    revoke: (options) => call('revoke', options),
    scanDevice: () => call('scanDevice'),
    linkNext: (options) => call('linkNext', options),
    linkConfirm: (options) => call('linkConfirm', options),
    linkCancel: (options) => call('linkCancel', options),
    scanCode: (options) => call('scanCode', options),
    startMake: () => call('startMake'),
    startRestore: () => call('startRestore'),
    startRotate: () => call('startRotate'),
    identityStep: (options) => call('identityStep', options),
    identityCancel: (options) => call('identityCancel', options),
    pendingIdentity: () => call('pendingIdentity'),
    finishPending: () => call('finishPending'),
    retryMasterPushes: () => call('retryMasterPushes'),
    setSecure: (options) => call('setSecure', options),
  };
}
