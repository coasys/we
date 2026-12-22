/**
 * The lifecycle half of the backend contract: how a host manages *which datasets exist* and
 * *whether the agent's session is usable* — as opposed to `dataSource.ts`, which is how the
 * renderer reads data out of a dataset that already exists.
 *
 * Read directly off the app shell's store surfaces (DatasetStore, SpaceStore, SessionStore):
 * everything those stores currently do through a concrete backend client is expressible against
 * these two ports, which is what lets their guts be adapter-filled — and what lets boot, dataset
 * switching, and space create/join run in tests against the in-memory implementation with no
 * executor.
 *
 * `DatasetRef` deliberately pairs a *described* surface (id/name/sharedUri — the fields the shell
 * reads for sidebars, ordering, and routing) with the *opaque* `DatasetHandle` that query and
 * model calls consume. The contract stays honest about both needs: lifecycle UIs need metadata,
 * data access needs the backend's native handle, and only the adapter that minted the handle ever
 * looks inside it.
 */
import type { DatasetHandle } from './dataSource';

export interface DatasetRef {
  /** Backend-local id. Stable within this backend, and meaningless on another agent's machine. */
  id: string;
  name: string;
  /** Global shared URI once published/joined, scheme included. Absent when local. */
  sharedUri?: string;
  /**
   * The scheme-less global id — what shared records store and compare. Minted by the adapter alongside `sharedUri` so no consumer ever parses a URI.
   */
  sharedId?: string;
  /**
   * Where a shared dataset's sync stands, as the backend last reported it. Absent on a backend whose
   * datasets never sync.
   */
  syncState?: DatasetSyncState;
  /** The opaque handle query/model calls consume. See `DatasetHandle`. */
  handle: DatasetHandle;
}

/**
 * Where a dataset's sync stands: `local` is never shared; `creating` and `joining` are on their way
 * to sharing; `syncing` is shared but has not caught up yet; `synced` has; `failed` could not start
 * the code that syncs it.
 */
export type DatasetSyncState = 'local' | 'creating' | 'joining' | 'syncing' | 'synced' | 'failed';

/** How sync of one shared dataset is going, as `DatasetLifecyclePort.status` reports it. Times are Unix ms. */
export interface DatasetStatus {
  id: string;
  state: DatasetSyncState;
  sync: { lastAt?: number; lastErrorAt?: number; lastError?: string; nextAt?: number };
  /** Local changes on their way to the other members. */
  outbound: {
    queuedDiffs: number;
    queuedBytes: number;
    /** Changes set aside after they failed to send. */
    parkedDiffs: number;
    lastCommitAt?: number;
    lastCommitError?: string;
  };
  /** When changes from the other members last arrived. */
  inbound: { lastDiffAt?: number };
  /**
   * The links held, and the links added and removed since the backend started: by local changes and
   * by changes that arrived alike, each counted only when it changed what is held.
   */
  store: { links: number; sharedLinks: number; linksAdded: number; linksRemoved: number };
  /** The code that syncs the dataset. Absent until the backend has one for it. */
  language?: {
    address: string;
    loaded: boolean;
    heap?: { usedBytes: number; limitBytes: number };
    /** Absent when the backend stopped measuring before the answer was due. */
    storageBytes?: number;
    calls: number;
    errors: number;
    inFlight: number;
    meanCallMs: number;
    /** What that code reports of itself, keyed by its own names. */
    report?: Record<string, string | number | boolean>;
  };
  /** Agents on this backend that hold the same dataset. */
  sharedWith: number;
  lastActivityAt?: number;
}

export type DatasetLogLevel = 'error' | 'warn' | 'info' | 'debug' | 'trace';

export interface DatasetLogLine {
  /** Rises by one per line, so `after` can ask for only what is new. */
  seq: number;
  at: number;
  level: DatasetLogLevel;
  text: string;
}

/** Lines the code that syncs a dataset logged, oldest first. */
export interface DatasetLog {
  lines: DatasetLogLine[];
  /** What to pass as `after` to get only lines that come later. */
  next: number;
  /** True when lines were dropped before they could be read. */
  dropped: boolean;
}

export interface DatasetChangeHandlers {
  /** A dataset appeared (created locally or synced in from another client/peer). */
  onAdded?: (ref: DatasetRef) => void;
  /** What a ref says of a dataset changed (a rename, or becoming shared). */
  onUpdated?: (ref: DatasetRef) => void;
  /** A dataset was removed, by any client. */
  onRemoved?: (id: string) => void;
}

/** One way a shared dataset can sync, as `publish` accepts it. */
export interface SharingOption {
  /** What `publish` is given to choose it. Opaque — only the backend that listed it reads it. */
  id: string;
  /** The backend's own name for it — technical, for a detail line rather than a label. */
  name: string;
  /**
   * How a dataset published with it syncs: directly between members' devices, or through a server.
   * What a person choosing between options actually needs to know, so it is what a picker labels.
   */
  kind: 'peer-to-peer' | 'server';
  /**
   * The servers it can sync through, for `kind: 'server'`, default first. A suggestion rather than
   * a limit: `publish` takes any other http(s) server as well.
   */
  servers?: string[];
}

/**
 * `url` trimmed, when it is an http(s) address `URL` can parse; null otherwise.
 *
 * A server named here is written into what a shared dataset syncs through, so anything else — a
 * typo, a `javascript:` URL, a bare host, an address carrying a username or password — is refused
 * before it is published rather than found out when the dataset never syncs. A bare origin loses
 * its trailing "/", so `https://x/` and `https://x` are one server; a real path is kept as given.
 */
export function parseServerUrl(url: string): string | null {
  const trimmed = url.trim();
  try {
    const { protocol, host, username, password, pathname, search, hash } = new URL(trimmed);
    if ((protocol !== 'https:' && protocol !== 'http:') || !host || username || password) return null;
    return pathname === '/' && !search && !hash && trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
  } catch {
    return null;
  }
}

/**
 * Dataset lifecycle — list/create/remove/share the containers themselves.
 *
 * `publish` and `join` are optional: a backend with no sharing concept (single-user, in-memory
 * test host) simply omits them, and callers degrade the same way they do for `presence`.
 */
export interface DatasetLifecyclePort {
  /**
   * Every dataset this agent holds. A backend may answer from what it keeps current rather than
   * asking again, as long as the answer includes what arrived while its connection was down.
   */
  list(): Promise<DatasetRef[]>;
  get(id: string): Promise<DatasetRef | null>;
  /**
   * The scheme-less shared id a shared dataset's full URI names — the `sharedId` a ref for it
   * carries. For a URI a deployment was configured with before anything is joined, which the shell
   * compares with what records and refs hold; a string that is already a bare id comes back as it is.
   */
  sharedIdOf(uri: string): string;
  create(name: string): Promise<DatasetRef>;
  remove(id: string): Promise<void>;
  /**
   * Publish an existing local dataset for sharing. `sharing` chooses how it syncs, by the id of one
   * of `sharingOptions`; omit it (or pass '') for the first of them. `server` is where an option of
   * `kind: 'server'` syncs — one of its `servers` or any other http(s) address, its first when
   * omitted. A `server` that is not an http(s) address is refused whichever option it comes with;
   * a peer-to-peer option ignores a good one.
   */
  publish?(id: string, options?: { sharing?: string; server?: string }): Promise<{ uri: string; sharedId: string }>;
  /**
   * Join a shared dataset. Accepts the backend's full URI or a bare shared id — normalization is
   * the adapter's dialect, not the caller's.
   */
  join?(idOrUri: string): Promise<DatasetRef>;
  /**
   * Resolves once a dataset holds what it shares — at once for one that has, or is not shared —
   * and rejects when it never can. A join returns before the dataset has synced, so until this
   * resolves it holds nothing of the shared data: read it, or write schema based on what it holds,
   * only after. Absent on a backend whose datasets are complete as soon as they exist.
   */
  whenSynced?(id: string): Promise<void>;
  /** Other agents holding a shared dataset (member roster), by dataset id. */
  members?(id: string): Promise<string[]>;
  /**
   * The ways `publish` can share a dataset, default first — the first is what `publish` picks when
   * given none. An option needing settings this deployment has not supplied is left out.
   */
  sharingOptions?(): Promise<SharingOption[]>;
  /**
   * How sync of a shared dataset is going. Absent on a backend whose datasets never sync. Rejects
   * for a dataset this agent does not hold.
   */
  status?(id: string): Promise<DatasetStatus>;
  /**
   * The log of the code that syncs a shared dataset: lines after `after`, at `minLevel` or more
   * severe. Absent on a backend whose datasets never sync. Null when this agent may not read that log.
   */
  languageLog?(id: string, options?: { after?: number; minLevel?: DatasetLogLevel }): Promise<DatasetLog | null>;
  /**
   * Announce changes to the datasets `list` answers with, those made while the backend's connection
   * was down included. Called before a `list`, no change falls between the two. Returns an
   * unsubscribe function.
   */
  subscribe(handlers: DatasetChangeHandlers): () => void;
}

/** The authenticated identity, by id — richer profile data is the identity directory's concern. */
export interface AgentIdentity {
  id: string;
  [k: string]: unknown;
}

export interface AgentSessionStatus {
  /** An agent exists on this backend (false → first-run/create flow). */
  hasAgent: boolean;
  /** The agent is unlocked and the session is usable. */
  unlocked: boolean;
}

/**
 * The backend did not finish an agent-session call in time.
 *
 * Distinct from a refusal, and the reason it is its own type: a timed-out unlock says nothing about
 * the password. Reporting it as "Incorrect password" sent people to retype a password that was
 * right, against a backend that was still starting. Adapters throw this so the shell can tell the
 * two apart without knowing the backend's transport or its error codes.
 */
export class SessionTimeoutError extends Error {
  constructor(message = 'The backend did not finish in time') {
    super(message);
    this.name = 'SessionTimeoutError';
  }
}

/** By name as well as by class, so a second copy of this package in a bundle still matches. */
export function isSessionTimeout(err: unknown): err is SessionTimeoutError {
  return err instanceof SessionTimeoutError || (err instanceof Error && err.name === 'SessionTimeoutError');
}

/**
 * The backend checked the credentials and they do not open this agent.
 *
 * Its own type because it is the only failure that says anything about the password. A dropped
 * connection, a backend that is not ready or a fault inside it reject `signIn` too, and saying
 * "Incorrect password" for those sends people to retype a password that is right. Each adapter
 * translates its backend's own signal into this, and throws it for nothing else.
 */
export class CredentialsRefusedError extends Error {
  constructor(message = 'The credentials do not open this agent') {
    super(message);
    this.name = 'CredentialsRefusedError';
  }
}

/** By name as well as by class, so a second copy of this package in a bundle still matches. */
export function isCredentialsRefused(err: unknown): err is CredentialsRefusedError {
  return err instanceof CredentialsRefusedError || (err instanceof Error && err.name === 'CredentialsRefusedError');
}

/**
 * The backend that was reached is not one this build can be used with, and its adapter has handed out
 * no dataset. The message says why, in words for whoever is signing in.
 *
 * Its own type because every other failure to read the datasets is survived: the app opens on what it
 * has. Here there is nothing to open, and an app that opened empty would not say why.
 */
export class BackendUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackendUnsupportedError';
  }
}

/** By name as well as by class, so a second copy of this package in a bundle still matches. */
export function isBackendUnsupported(err: unknown): err is BackendUnsupportedError {
  return err instanceof BackendUnsupportedError || (err instanceof Error && err.name === 'BackendUnsupportedError');
}

/**
 * Signing up was refused because this backend already has an agent.
 *
 * Its own type so the shell can send the person to sign in, rather than show a refusal they cannot
 * act on. A backend must never make a new agent over one that exists: that would replace its keys.
 * Each adapter translates its backend's own signal for it (an HTTP-style conflict, say) into this.
 */
export class AgentExistsError extends Error {
  constructor(message = 'An agent already exists on this backend') {
    super(message);
    this.name = 'AgentExistsError';
  }
}

/** By name as well as by class, so a second copy of this package in a bundle still matches. */
export function isAgentExists(err: unknown): err is AgentExistsError {
  return err instanceof AgentExistsError || (err instanceof Error && err.name === 'AgentExistsError');
}

/**
 * The agent session — whether the backend's identity is present and usable, and signing up, in
 * and out around it. Connection *establishment* stays with the host-supplied connector (it
 * is platform-specific); this port is what the shell needs once a connection exists.
 *
 * `signUp` and `signIn` reject with {@link SessionTimeoutError} when the backend is still working
 * after the adapter has waited as long as it will. `signIn` rejects with {@link CredentialsRefusedError}
 * when the credentials are wrong, and only then. `signUp` rejects with {@link AgentExistsError} when an
 * agent already exists, and changes nothing. Any other error is a failure that says nothing about the
 * credentials.
 */
export interface AgentSessionPort {
  status(): Promise<AgentSessionStatus>;
  /**
   * Create this backend's identity from `credentials`, and leave the session signed in.
   *
   * The other half of `status().hasAgent === false`: without it the shell can detect a first run
   * but not resolve one, which is what left the desktop hosts stranded on a boot screen with no
   * way forward once the launcher stopped being in the picture. Every backend has some notion of
   * "no identity yet, make one", so it belongs beside signing in rather than in an adapter-specific
   * side channel.
   */
  signUp(credentials: AgentCredentials): Promise<void>;
  /** Sign in as the identity that exists. Rejects with {@link CredentialsRefusedError} when the credentials are wrong. */
  signIn(credentials: AgentCredentials): Promise<void>;
  /**
   * End the session this port began.
   *
   * Takes nothing, so the shell need not keep a password after signing in: a backend that needs one
   * to end a session keeps what `signIn` or `signUp` was given. Answers false when there was nothing
   * here to end — the session was already open when the app arrived, so nothing this port was given
   * can close it, and the caller ends the connection instead.
   */
  signOut(): Promise<boolean>;
  me(): Promise<AgentIdentity>;
}

/**
 * What proves who an agent is. A tagged union so a backend can take a kind of credential other than
 * a password without the shell's sign-in path changing shape — today every backend takes one.
 */
export type AgentCredentials = { kind: 'password'; password: string };
