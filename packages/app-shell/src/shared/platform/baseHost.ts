/**
 * The host before a session: what the app can do on this device while no backend is connected.
 *
 * WE used to boot by connecting first — `SessionStore` awaits the connector, and nothing renders until
 * it answers. A deployment that wants to ask something before that (who you are, where your data is)
 * had nowhere to ask it. The base host is that place: a {@link BaseHost} says what this device can
 * reach with no session at all, the base app (`BaseApp`, drawing a bundle's `base` template against
 * `baseStore`) asks the person, and the connection they choose is handed to WE's `App` in the same
 * page.
 *
 * Framework-neutral, and backend-neutral: a host implements it over whatever it has — the desktop's
 * custody service and executor, the phone's device key, the browser's Coasys Connect and its email
 * sign-in to a host — and the store
 * above learns none of those names. Words, passphrases and keys never cross it: a step that needs one
 * opens the host's own identity window, and what comes back is how the step ended.
 */
import type { IdentityChange, IdentityChangeOutcome, IdentityCustodyView } from '@we/backend-shared';

import type { BackendConnector } from '../backend';
import type { HostDirectory } from '../connect/hostDirectory';
import type { HostedSignIn } from '../connect/hostedSignIn';

/**
 * A step of the host's identity window: one of WE's identity changes, or `join` — a device of no
 * identity yet joining one by the offer another device shows (the phone's page, `?join`).
 */
export type BaseIdentityStep = IdentityChange | { kind: 'join' };

/** One of the three ways in, as this host offers it: the step it opens, or why it has none. */
export type BaseDoor = { step: BaseIdentityStep } | { step: null; note: string };

/** What a device's backend needs before an identity step can run: an account made, or signed in to. */
export type BaseSignIn = 'create-account' | 'sign-in';

/** The identity as this device keeps it, read with no session. */
export interface BaseIdentitySource {
  /**
   * The public facts: which identity this device's custody speaks for, whether it keeps a master key,
   * its devices. Rejects while the source cannot answer yet (a custody service still starting).
   */
  state(): Promise<IdentityCustodyView>;
  /** "Create new identity", "Link to another device" and "Restore with recovery phrase", as this host offers each. */
  doors: { make: BaseDoor; link: BaseDoor; words: BaseDoor };
  /**
   * Opens the host's identity window on a step and resolves with how it ended. A host whose window is
   * a page of its own (the phone's) leaves this page, and the promise never settles.
   */
  open(step: BaseIdentityStep): Promise<IdentityChangeOutcome>;
  /**
   * Where the doors run against an account on this device's backend, which only a session makes or
   * unlocks (the desktop): what it needs first, or null once the doors can run. Absent where they need
   * none. Waits for a backend still starting, and rejects once it gives up.
   */
  signInFirst?(): Promise<BaseSignIn | null>;
  /** Whether the person already said "Not now" here in the host's own words (the phone's join page). */
  skipped?(): boolean;
}

/** Where a session can be had, as the connection choice lists it. */
export interface BaseConnection {
  /** Stable for this host: what the choice is remembered by. */
  id: string;
  /**
   * `this-device` — a backend this device runs itself. `server` — one the person added by its address.
   * `key-host` — the executor this device's key logs in to. `connect` — Coasys Connect's frame, where
   * the person picks one of their own devices. `hosted` — a host reached by its address that takes an
   * email and a password.
   */
  kind: 'this-device' | 'server' | 'key-host' | 'connect' | 'hosted';
  label: string;
  detail: string;
  /** Where a host is reached, for a connection to one by its address (`hosted`, `server`, `key-host`). */
  address?: string;
}

/**
 * The backend this device runs, where it runs one: starting, up, or failed to start and why. Failed
 * with `stopped`, it ran and then stopped (outside the app, or from the tray) rather than failing to
 * start: the base takes the window back from a session to say so.
 */
export type BaseExecutorState =
  { phase: 'starting' } | { phase: 'ready' } | { phase: 'failed'; reason: string; stopped?: boolean };

export interface BaseExecutor {
  state(): BaseExecutorState;
  /** Called on every change of state; returns the unsubscribe. */
  subscribe(listener: (state: BaseExecutorState) => void): () => void;
  /** Starts it again after a failure. Resolves once the attempt is under way; the state says how it went. */
  start(): Promise<void>;
}

/** How a connection came to be handed off. */
export interface BaseHandOff {
  /**
   * The person picked it, and this is the first hand-off to carry that pick: at once, or later where it
   * could not be made then (the device offline, the hand-off failed), by "Try again", coming online or
   * the next boot. Absent for a resume of a place already handed off.
   */
  chosen?: boolean;
}

/** A host the person added by its address: an executor this device signs in to. */
export interface BaseHostEntry {
  /** The origin it was added by, as the list keeps it (`https://host.example:12000`). */
  address: string;
  /** What the list calls it: its host, which is what a person typed. */
  name: string;
}

/**
 * The hosts a device keeps for the person to add and forget, where adding one is the one way to reach
 * an executor (the phone). Each listed host is one of the host's `connections`.
 */
export interface BaseHostList {
  list(): Promise<BaseHostEntry[]>;
  /** Adds the host at `address` (and lists it once). Rejects with words a person reads for one it will not take. */
  add(address: string): Promise<BaseHostEntry>;
  /** Forgets the host at `address`. */
  remove(address: string): Promise<void>;
}

/**
 * How a device reaches a host by its address, and finds one in the hosting index. Every device has it:
 * the connection choice's "Add a host by address" and "Find a host" are the same there; what differs is
 * how a session is had once a host is picked (`signIn`).
 */
export interface BaseHosted {
  /** The hosting index's list; never rejects (an index that does not answer is `offline`). */
  directory(): Promise<HostDirectory>;
  /**
   * Takes an address (one typed, or one the index lists) and makes it one of the connections.
   * Rejects with words a person reads for one it will not take.
   */
  addByAddress(address: string): Promise<BaseConnection>;
  /**
   * Where a session is had by email and password in the base app (the browser): its flow. Absent
   * where the device signs in to a host with its key.
   */
  signIn?: HostedSignIn;
  /** Whether picking this connection needs the person to sign in first (no session kept for it). */
  needsSignIn?(connection: BaseConnection): boolean;
}

export interface BaseHost {
  /** What this device is, for the sentences about it. */
  kind: 'computer' | 'phone' | 'browser';
  /** The hosts the person adds here; absent where the device reaches its places another way. */
  hosts?: BaseHostList;
  /** Hosts by address and the hosting index; every device sets it. */
  hosted?: BaseHosted;
  /** The identity this device keeps without a session; absent where it keeps none (a browser). */
  identity?: BaseIdentitySource;
  /** The backend this device runs itself; absent where it runs none. */
  executor?: BaseExecutor;
  /** The places a session can be had from here. */
  connections(): Promise<BaseConnection[]>;
  /**
   * The id of the connection this device is already signed in to, or null: a browser keeping a
   * session from before has chosen, whether or not the base app was asked. Read only when nothing
   * chosen here is remembered. Absent where a host keeps no such session of its own.
   */
  signedInTo?(): string | null;
  /**
   * The connector for one of them, handed to WE's `App` once it is chosen. `chosen` for the person's
   * pick ({@link BaseHandOff.chosen}), rather than the app resuming a remembered place: a host that
   * checks a remembered place before resuming it skips that check for a choice, and one that records
   * where the account is served from writes that record only for a choice.
   */
  connector(connection: BaseConnection, how?: BaseHandOff): Promise<BackendConnector>;
  /**
   * Whether a connector's failure means the place could not be reached — the device offline, the
   * server down — rather than a refusal. Such a failure comes back to the base app's offline state,
   * with a way to try again, instead of ending on the session's error screen.
   */
  isUnreachable?(error: unknown): boolean;
  /**
   * Whether a connector's failure is the place refusing this device's sign-in, where another place
   * may still take it: a key that executor does not know, say. Such a failure comes back to the base
   * app's connection choice with the reason, instead of ending on the session's error screen.
   */
  isRefused?(error: unknown): boolean;
  /** Whether the device has a network at all; absent means it is not known, and assumed. */
  online?(): boolean;
}
