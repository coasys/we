/**
 * Runtime administration — the settings that belong to the *backend process*, not to any dataset.
 *
 * Trust, peer networking, and which external apps hold credentials against this agent. The models
 * the backend runs are not here: they are `ModelAdminPort`'s, which is neutral where this is
 * not. These are
 * what a backend's own launcher owns; a host that bundles the backend process has no launcher to
 * open, so without this port those settings are unreachable rather than merely inconvenient.
 *
 * Deliberately not neutral, and shaped for it: the whole port is optional, every member on it is
 * optional, and callers feature-detect. A backend with no notion of peer trust omits
 * `trustedAgents` and the settings UI drops that section — the same degradation presence and
 * `publish`/`join` already use. The alternative, a neutral abstraction
 * over "administer a backend", would have exactly one implementation and would have to invent
 * vocabulary for concepts only one backend has.
 *
 * What is NOT here, on purpose: anything requiring privileged access to the host machine —
 * switching agents between config directories, log levels, data paths. Those are properties of how
 * a *host* launched the backend, not of the backend connection, and a port over a client
 * connection cannot honestly answer them.
 */

import type { HostingAdminPort } from './hosting';

/**
 * Peer-discovery records, in the two forms they are needed in.
 *
 * `records` are exactly what the backend handed out, and exactly what `addPeerInfos` on another
 * node takes back. Opaque, and never to be re-serialized: each one may carry a signature over its
 * own bytes, so a record reformatted on the way through is a record the receiver rejects.
 *
 * `readable` is the same records decoded for a person — indented, with whatever the backend packs
 * inside them unpacked. Display only; nothing reads it back. Separate from `records` rather than
 * derived in the shell because only the backend knows what a record contains.
 */
export interface PeerRecords {
  records: string[];
  readable: string;
}

/** An external app holding a credential against this agent. */
export interface AuthorizedApp {
  /** Stable id for this grant — what revoke/remove take. */
  id: string;
  name: string;
  description: string;
  url: string;
  iconUrl?: string;
  /** Human-readable capability lines, already rendered by the adapter. */
  capabilities: string[];
  revoked: boolean;
}

/**
 * A request awaiting the user's decision, raised by the backend while the app is running.
 *
 * `kind` distinguishes what is being asked: an app wants credentials (`capability`), or an unknown
 * peer wants to be trusted (`trust`). `payload` is the adapter's own token for the request — the
 * shell hands it straight back to `approve`/`deny` without inspecting it.
 */
export interface ConsentRequest {
  kind: 'capability' | 'trust';
  title: string;
  message: string;
  /** Present for `capability`: who is asking and for what. */
  app?: Omit<AuthorizedApp, 'id' | 'revoked'>;
  /** Present for `trust`: the peer's id. */
  peerId?: string;
  payload: string;
}

/**
 * A language plugin installed in this backend.
 *
 * "Language" is the backend's word for the plugin that stores and retrieves a kind of content — what
 * makes an image URL resolvable, or a shared dataset's links syncable. They are addressed by content
 * hash, which is why installing one is a matter of pasting an address rather than picking a package.
 */
export interface InstalledLanguage {
  /** Content address — the identifier install and remove take. */
  address: string;
  name: string;
  /** Part of the backend's own machinery. Removing one breaks the running node, so the UI won't. */
  system: boolean;
}

/**
 * The backend's config file: what its next start reads.
 *
 * Only a backend this connection operates on this machine answers it — the person running their
 * own executor from the desktop app. `file` is null for a backend started without one, which then
 * takes no writes.
 */
export interface ExecutorConfig {
  /** The file's path, or null when the backend was started without a config file. */
  file: string | null;
  /** A write since this start waits for the next one. */
  restartPending: boolean;
  /** Every key the backend lets be written, with what the file holds for it. */
  entries: ExecutorConfigEntry[];
}

export interface ExecutorConfigEntry {
  key: string;
  /**
   * The type of value the key takes, known whether or not the file holds one: a key left to its
   * default arrives with no value to tell it by. `object` is a nested setting a single control
   * cannot edit, and a key whose type the backend does not say.
   */
  kind: 'boolean' | 'number' | 'text' | 'object';
  /** What the file holds, or undefined when it leaves the key to its default. */
  value: unknown;
  /**
   * Who may change it: `anywhere` (any operator), or `this-machine` (only an operator on the
   * backend's own machine — paths, listeners, ports).
   */
  writableFrom: 'anywhere' | 'this-machine';
  /**
   * A flag or an environment variable of this start sets the key, so the file's value is not what
   * runs, and a write is refused.
   */
  pinned: boolean;
}

/** What a config write did: every key not in `refused` is written. */
export interface ExecutorConfigWrite {
  restartPending: boolean;
  /** `reason` is the backend's own word (`local-only`, `pinned-by-config`, `invalid`, `unknown-key`). */
  refused: { key: string; reason: string; detail?: string }[];
}

/**
 * A restart the backend declined, as opposed to one that failed. `off-machine`: it restarts only for
 * a caller on its own machine, so asking again from here will not change the answer.
 */
export interface ExecutorRestartRefused {
  refused: 'off-machine';
}

/** The executor's live, temporary log override (separate from startup config). */
export interface ExecutorLogFilter {
  startupFilter: string;
  overrideFilter: string | null;
  /** UTC RFC 3339 expiry; null when using startup configuration. */
  revertsAt: string | null;
}

export interface RuntimeAdminPort {
  /**
   * Hosting administration (wallet, rates, free access, user credits). Present only for the
   * operator of a node on this machine. See {@link HostingAdminPort}.
   */
  hosting?: HostingAdminPort;

  // ── Languages ───────────────────────────────────────────────────────────────
  languages?(): Promise<InstalledLanguage[]>;
  /** Install by content address. The backend fetches the bundle itself. */
  installLanguage?(address: string): Promise<void>;
  removeLanguage?(address: string): Promise<void>;

  // ── The whole store ─────────────────────────────────────────────────────────
  /**
   * Write everything this agent holds to a file on the backend's filesystem, and read it back.
   *
   * Paths, not bytes: the backend does the writing, so what it needs is somewhere to write. Getting
   * one is the host's job (see `ExecutorHost.chooseFile`), which is why these are only reachable
   * where the backend runs on the same machine as the app.
   */
  exportDatabase?(path: string): Promise<void>;
  importDatabase?(path: string): Promise<void>;

  // ── Trust ───────────────────────────────────────────────────────────────────
  trustedAgents?(): Promise<string[]>;
  trustAgent?(id: string): Promise<void>;
  untrustAgent?(id: string): Promise<void>;

  // ── Peer network ────────────────────────────────────────────────────────────
  /**
   * A backend-formatted diagnostic blob. Opaque to the shell — displayed, never parsed.
   *
   * Formatted means readable as it stands: indented, with anything only the backend can decode (a
   * hash that arrived as bytes) already decoded. The shell shows it in a JSON viewer, so JSON is
   * what reads best, but text that is not JSON is shown as it is.
   */
  networkMetrics?(): Promise<string>;
  /** Restart the peer-networking layer without restarting the app. */
  restartNetwork?(): Promise<void>;
  /** The peer-discovery records this node holds, for out-of-band exchange when discovery fails. */
  peerInfos?(): Promise<PeerRecords>;
  addPeerInfos?(infos: string[]): Promise<void>;

  // ── The backend's own process ─────────────────────────────────────────────────────────
  /**
   * Whether the backend this port reaches runs on this machine. `false` for a server this computer
   * reached by its address: its `this-machine` config keys are read-only from here, and it may
   * refuse to restart for a caller off its machine. Absent means it runs here.
   */
  onThisMachine?: boolean;
  /**
   * The port the backend's API answers on: the one this app dialled it at. It is the running value;
   * the config file's `port` entry is not (a flag sets it, and the entry is then `pinned`).
   * Present only where the backend runs on this machine and the host knows the port.
   */
  apiPort?: number;
  /** Its config file. See {@link ExecutorConfig}. */
  executorConfig?(): Promise<ExecutorConfig>;
  /**
   * Write keys to the config file (`unset` returns them to their default). They take effect at the
   * next start. Keys the backend will not write come back in `refused`, with why.
   */
  setExecutorConfig?(set: Record<string, unknown>, unset?: string[]): Promise<ExecutorConfigWrite>;
  /**
   * Ask the backend to stop and be started again with the same arguments by whatever supervises it.
   * Only meaningful where something does: a caller offers it only where the host says it starts
   * the backend (`ExecutorHost`). A backend that declines for this caller answers with why
   * ({@link ExecutorRestartRefused}) rather than failing, so the caller can stop offering it.
   */
  restartExecutor?(): Promise<void | ExecutorRestartRefused>;
  /** The newest `lines` lines of this run's log, oldest first. */
  executorLogTail?(lines: number): Promise<string[]>;
  executorLogFilter?(): Promise<ExecutorLogFilter>;
  /** Empty filter reverts immediately; default TTL 1800 seconds, maximum 14400. */
  setExecutorLogFilter?(filter: string, ttlSeconds?: number): Promise<ExecutorLogFilter>;

  // ── External apps holding credentials ───────────────────────────────────────
  authorizedApps?(): Promise<AuthorizedApp[]>;
  /** Invalidate an app's token but keep the grant listed, so the user can see what was revoked. */
  revokeApp?(id: string): Promise<void>;
  /** Forget the grant entirely. */
  removeApp?(id: string): Promise<void>;

  // ── Consent ─────────────────────────────────────────────────────────────────
  /**
   * Subscribe to requests raised while the app runs. Returns an unsubscribe function.
   *
   * Without a subscriber these requests are simply never answered: on a host that bundles the
   * backend there is no launcher listening, so an embedded app asking for credentials waits until
   * it times out. That is the failure this member exists to prevent.
   */
  onConsentRequest?(handler: (request: ConsentRequest) => void): () => void;
  /** Grant a pending request. Returns a secret to relay back to the asker, when there is one. */
  approve?(request: ConsentRequest): Promise<string | void>;
  deny?(request: ConsentRequest): Promise<void>;

  // ── What this backend turned out not to have ────────────────────────────────
  /**
   * Capabilities WE asked this backend for and it does not have.
   *
   * ## Why the shell is told at all
   *
   * An adapter degrades rather than failing where a backend predates a feature — a review list
   * without model names beats no review list — and until this existed it degraded *silently*, so
   * the symptom reached a person as a cosmetic bug with nothing anywhere connecting it to a stale
   * node. Somebody has to be able to find out; this is how they do.
   *
   * ## Why it reports names rather than consequences
   *
   * An adapter knows exactly what it asked for and refuses to guess at what breaks. What a caller
   * does with the answer differs — a settings page lists it, a diagnostic bundle attaches it — and
   * a sentence written for one of those would be wrong in the other. Names also survive: a new gap
   * appears here with no change to this contract, which is the whole point of reporting the
   * question rather than an interpretation of it.
   *
   * ## Synchronous, and why
   *
   * Every other member here is a round trip; this one is a local reading of what earlier round
   * trips already discovered. Returning a Promise would say a call goes out, which would be a lie
   * about both the cost and the meaning — there is nothing to ask, and nothing to fail.
   *
   * **An empty list is not a clean bill of health.** Nothing is recorded until something asks for
   * it, so this says "nothing has been refused yet", never "this backend is current". A caller
   * rendering it should say as much.
   */
  unsupported?(): UnsupportedCapability[];
  /**
   * Be told when {@link unsupported} gains an entry. Returns an unsubscribe function.
   *
   * Needed because a gap is discovered by whichever call needed it, which is never the surface that
   * shows them. Without it a settings page renders whatever was known when it mounted, and for the
   * first gap of a session that is an empty list — the one case somebody is looking for.
   */
  onUnsupported?(handler: () => void): () => void;
}

/**
 * One capability a backend turned out not to have.
 *
 * `name` is the backend's own word for it, unmodified — its RPC method name — so it can be
 * searched for in that backend's source and matched against its history. Translating it into
 * something friendlier would take away the only part that is actionable.
 */
export interface UnsupportedCapability {
  name: string;
  /**
   * When it was first refused, ISO 8601 — the same shape as every other timestamp in the contract,
   * so a caller can render it without knowing where it came from. When, not how often: a capability
   * gap does not heal, so a second refusal says nothing a first did not.
   */
  firstSeen: string;
}
