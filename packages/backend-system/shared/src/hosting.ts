import type { ExecutorConfig } from './runtimeAdmin';

/**
 * Hosting administration — what the operator of a hosting node sees and sets: whether it hosts other
 * people, the price list, who may use the node for free, each user's credits, and the node's own
 * listener and mail settings. Paid hosting is settled on a ledger the node joins, which is a port of
 * its own ({@link HostingLedgerPort}): a backend that hosts only for free omits it.
 *
 * Reached as `RuntimeAdminPort.hosting`, and offered only to a
 * connection that administers its node, holds the operator credential, and runs on the node's own
 * machine. Anywhere else the member is absent and the shell hides the section, the same way as every
 * other optional member.
 *
 * Values arrive as the shell shows them. A balance stays a string, because a ledger counts in units
 * a float cannot hold exactly. Ledger and history are open JSON on the backend side, so they come
 * as indented text (`readable`) next to the few fields the backend could read out of them. What the
 * ledger is called, its unit and what it bills for are the backend's to say: the shell names none
 * of them itself.
 */

/** One snapshot of the node's place in the ledger's network, read in a single call. */
export interface HostingSnapshot {
  /** A provision from the hosting index is stored. */
  joined: boolean;
  /** Version of the installed wallet component, or null until an install succeeds. */
  installedVersion: string | null;
  /** Version shipped with this backend. */
  bundledVersion: string;
  /** Why the last install failed, or null. */
  installError: string | null;
  /** This node's key in the hosting network, or null before one exists. */
  agentKey: string | null;
  networkSeed: string;
  /** Hash of the installed network, or null. */
  networkHash: string | null;
  /** Hash the stored provision is for; equals `networkHash` once installed. */
  expectedNetworkHash: string | null;
  /** Other members this node knows of, or null when unknown. */
  peers: number | null;
  /** The node's own balance, or null when the ledger cannot be read (`balanceError` says why). */
  balance: HostingBalance | null;
  balanceError: string | null;
}

/** A ledger reading. */
export interface HostingBalance {
  /** The spendable amount when the ledger names one, as a decimal string; otherwise null. */
  amount: string | null;
  /** The unit the reading names, when it names one; otherwise the ledger's own (`HostingLedgerPort.unit`). */
  unit: string | null;
  /** Promised but not yet settled (Unyt `proposed_balance`), as a decimal string; absent or null when none. */
  proposed?: string | null;
  /** Fees the ledger says are owed (Unyt `fees_owed`), as a decimal string; absent or null when none. */
  feesOwed?: string | null;
  /** The whole ledger, indented, for a person. Display only. */
  readable: string;
}

/** What joining answered. Installing continues in the background; read `snapshot()` for the result. */
export interface HostingJoinResult {
  agentKey: string;
  networkSeed: string;
  networkHash: string;
  /** An installed network of another hash is being replaced. */
  reinstalling: boolean;
}

/** Price for one metered operation. */
export interface HostingRate {
  description: string;
  price: number;
}

/** A user of this node with their hosting standing. */
export interface HostingUser {
  /** The email the operator gave the account, or null: an account is keyed by its DID, not its email. */
  email: string | null;
  /** The account's DID: the key of its credits and free access. */
  id: string;
  /** ISO 8601, or null when never seen. */
  lastSeen: string | null;
  /** Decimal string. */
  credits: string;
  freeAccess: boolean;
  walletAddress: string | null;
  /** How many perspectives the account holds on this node; null or absent when the backend does not say. */
  perspectiveCount?: number | null;
}

/** An AI model this node runs, as the rate editor lists it: `kind` is its model type. */
export interface HostingModel {
  name: string;
  kind: string;
}

/** The node's own wallet. */
export interface HostingWallet {
  agentKey: string | null;
  balance: HostingBalance | null;
}

/**
 * Something this node bills for, and what it bills when no rate is saved for it. Rates are saved
 * by `key` (`HostingRate.description`); a key nothing here names is billed by nothing.
 */
export interface HostingMeteredOperation {
  /** The rate's key. */
  key: string;
  /** What a person calls it: "Link writes", or a model's name and kind. */
  label: string;
  /** What one price buys, after the amount: "per link", "per token". */
  per: string;
  /** What the node bills when no rate is saved for `key`. */
  unsetPrice: number;
  /** A starting price the operator can take, in the ledger's unit. */
  suggested: number;
}

/** One entry of the node's wallet history, as far as the backend could read it. */
export interface HostingLedgerEntry {
  /** The amount, without its sign; null when the entry names none. */
  amount: number | null;
  /** Into or out of the node's wallet; null when the entry does not say. */
  direction: 'incoming' | 'outgoing' | null;
  /** The unit the entry names, when it names one; otherwise null for the ledger's own. */
  unit: string | null;
  /** When it happened, ISO 8601 where the backend could read a time; otherwise as the ledger wrote it. */
  date: string | null;
  /** The other side's address on the ledger, when the entry names one. */
  counterparty: string | null;
  /**
   * Where the transfer stands: settled, offered and waiting for the other side, or refused. Absent
   * or null when the entry does not say.
   */
  status?: 'completed' | 'pending' | 'rejected' | null;
  /** The ledger's own name for the entry (Unyt `tx_type`: `Accept`, `Proposal`, …), for details. */
  kind?: string | null;
  /** The ledger's id of the entry, for details. */
  id?: string | null;
  /** The fee the entry names, without its sign; absent or null when none. */
  fee?: number | null;
  /** The entry, indented. Display only. */
  readable: string;
}

/** One page of the node's wallet history. */
export interface HostingHistory {
  /** Entries when the history is a list. Empty when it is not a list. */
  entries: HostingLedgerEntry[];
  /** The whole page, indented. Display only. */
  readable: string;
}

/**
 * The node's own HTTPS/WSS listener and outgoing mail, as the operator sets them, applied by a
 * restart. Ports and paths are as a person typed them; the backend checks them when it writes.
 */
export interface HostingServerSettings {
  tlsEnabled: boolean;
  tlsCertPath: string;
  tlsKeyPath: string;
  tlsPort: string;
  smtpEnabled: boolean;
  smtpHost: string;
  smtpPort: string;
  smtpUser: string;
  smtpFrom: string;
  /** A file holding the mail password: the password itself never enters the settings. */
  smtpPasswordFile: string;
}

/** A refusal the backend can explain: why the node said no, and what the operator can do about it. */
export interface HostingRefusal {
  reason: string;
  remedy: string;
}

/** A public address of this node, as the operator gave it, in the form the hosting index lists. */
export interface HostingEndpoint {
  /** The HTTPS origin. */
  https: string;
  /**
   * `private` for loopback, private-network and local-only names: such an address can be checked,
   * so a host can be tried on a private network, but is never published to the public index. A
   * statement about the name, not about where it points.
   */
  reach: 'private' | 'public';
}

/** What a reachability check needs from the host. */
export interface HostingProbeOptions {
  timers: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(id: unknown): void };
  timeoutMs?: number;
}

/** Facts a setup guide may name. Never a credential, a key or a config object. */
export interface HostingSetupFacts {
  platform?: 'electron' | 'tauri' | 'web';
  tlsPort?: string;
  publicUrl?: string;
  certificateSet: boolean;
  privateKeySet: boolean;
}

export interface HostingAdminPort {
  /** Whether this node hosts other people. Off, nobody but the operator can sign up or log in. */
  hostingEnabled(): Promise<boolean>;
  /**
   * Turns hosting on or off. A backend may refuse, with the reason in the rejection: one that needs
   * an admin credential to host refuses without it.
   */
  setHostingEnabled(enabled: boolean): Promise<void>;
  /**
   * A refusal from `setHostingEnabled` this backend can explain, such as a node too old to host
   * beside the operator's own custody; null for any other error. An explained refusal blocks the
   * switch until the connection changes. Absent: every refusal is shown as it came.
   */
  explainRefusal?(error: unknown): HostingRefusal | null;
  /** Whether every user of this node is hosted for free. */
  freeAccess(): Promise<boolean>;
  setFreeAccess(enabled: boolean): Promise<void>;
  rates(): Promise<HostingRate[]>;
  setRates(rates: HostingRate[]): Promise<void>;
  users(): Promise<HostingUser[]>;
  /** Sets the credits of the account with this DID (`HostingUser.id`). */
  setUserCredits(did: string, amount: number): Promise<void>;
  /** Sets free access for the account with this DID (`HostingUser.id`). */
  setUserFreeAccess(did: string, enabled: boolean): Promise<void>;
  /** The node's AI models, for the per-model rate editor. */
  models(): Promise<HostingModel[]>;
  /**
   * What this node bills for, given its models (from `models()`): one entry per key it reads a
   * rate from. The rate editor offers these and nothing else.
   */
  meteredOperations(models: HostingModel[]): HostingMeteredOperation[];
  /**
   * The ledger paid hosting is settled on. Absent: this node hosts for free and cannot charge.
   * See {@link HostingLedgerPort}.
   */
  ledger?: HostingLedgerPort;
  /**
   * Automatic payout of the node's earnings to the operator's own address. Absent, or `supported()`
   * false: the node does not offer it, and the app says so and offers a transfer by hand.
   */
  payout?: HostingPayoutPort;
  /**
   * The listener and mail settings, as this backend's config file holds them (read with
   * `RuntimeAdminPort.executorConfig`); defaults where it says nothing. Absent with the next member:
   * the operator sets these outside the app.
   */
  serverSettingsFrom?(config: ExecutorConfig): HostingServerSettings;
  /**
   * The config entries that write `settings` over `config`, keeping everything else it holds, for
   * `RuntimeAdminPort.setExecutorConfig`. Throws a reason a person can read for settings it cannot
   * write, such as a port out of range or TLS without its files.
   */
  serverSettingsWrite?(config: ExecutorConfig, settings: HostingServerSettings): Record<string, unknown>;
  /**
   * The address a person typed, as this node is reached at it. Throws a reason a person can read for
   * one it cannot be reached at, such as a non-HTTPS address or one with credentials in it.
   */
  publicEndpoint(input: string): HostingEndpoint;
  /**
   * Checks from here, sending no credential, that this node answers at `input` the way its clients
   * reach it. Rejects with what failed. This browser's view, not a check from the internet.
   */
  checkReachable(input: string, options: HostingProbeOptions): Promise<HostingEndpoint>;
  /**
   * Instructions a person can paste to an AI agent to make this node reachable from the internet,
   * from facts that are never secrets. Absent: the backend has none to offer.
   */
  setupGuide?(facts: HostingSetupFacts): string;
}

/**
 * The ledger a paid host is settled on, as a network the node joins with a provision from the
 * hosting index: the node's key and wallet there, its history, and transfers out of it.
 */
export interface HostingLedgerPort {
  /** What the ledger is called, as a person reads it: the name of its currency. */
  readonly currency: string;
  /** The unit amounts are in, as written after a number. */
  readonly unit: string;
  /** What an address on the ledger looks like, for a hint after "Enter a recipient:". */
  readonly addressHint: string;
  /** Whether `text` is an address the ledger can send to. */
  isAddress(text: string): boolean;
  snapshot(): Promise<HostingSnapshot>;
  /** Creates the node key if needed, without requiring an installed ledger. */
  agentKey(): Promise<string>;
  /**
   * Join the ledger's network with the provision the hosting index answered (opaque, passed on as
   * it came). `replace` removes an installed network of another or unknown hash, losing its local
   * history; without it such a join is refused.
   */
  join(provision: Record<string, unknown>, replace?: boolean): Promise<HostingJoinResult>;
  wallet(): Promise<HostingWallet>;
  history(page?: number, perPage?: number): Promise<HostingHistory>;
  /**
   * Sends `amount`, a positive plain decimal, from the node's wallet to another key on the ledger.
   * Resolves to the transfer's id. A backend may require an admin credential.
   */
  send(recipient: string, amount: string): Promise<string>;
}

/** The node's automatic-payout settings. Amounts are decimal strings in the ledger's unit. */
export interface HostingPayoutConfig {
  enabled: boolean;
  /** The operator's own ledger address; null until set. */
  address: string | null;
  /** Daily payout times, `HH:MM` in UTC. */
  timesUtc: string[];
  /** Left on the node after a payout. */
  keepBalance: string;
  /** A scheduled payout smaller than this is skipped. */
  minAmount: string;
  /** A scheduled payout larger than this waits for a payout by hand. */
  maxAmount: string;
  /** False after the address changed, until one payout by hand to it succeeded. */
  addressConfirmed: boolean;
}

/** What `setConfig` changes; an omitted field keeps its value, an empty address clears it. */
export type HostingPayoutConfigPatch = Partial<Omit<HostingPayoutConfig, 'addressConfirmed' | 'address'>> & {
  address?: string;
};

export type HostingPayoutPhase = 'disabled' | 'noAddress' | 'awaitingConfirmation' | 'armed' | 'running' | 'failed';

/** One payout attempt. */
export interface HostingPayoutRun {
  id: string;
  /** Unix seconds. */
  at: number;
  /** What started it, as the node says (`schedule`, `manual`, …). */
  trigger: string;
  outcome: 'sent' | 'skipped' | 'failed' | 'interrupted';
  amount: string | null;
  address: string | null;
  /** The transfer's id on the ledger, for a sent payout. */
  tx: string | null;
  /** Why it failed or was skipped. */
  reason: string | null;
}

export interface HostingPayoutStatus {
  phase: HostingPayoutPhase;
  /** Unix seconds of the next automatic attempt; null when none is planned. */
  nextRunAt: number | null;
  consecutiveFailures: number;
  pausedReason: string | null;
  lastRun: HostingPayoutRun | null;
}

/**
 * Automatic payout of a host's earnings to the operator's own address, run by the node on a daily
 * schedule (it has to run with the app closed). Writes need the node's admin credential and are
 * refused from anywhere but this computer. Nothing is pushed: read `status` again to follow it.
 */
export interface HostingPayoutPort {
  /**
   * Whether the node offers it. False is a definitive answer, kept; a rejection means the check
   * itself could not be answered and is worth trying again.
   */
  supported(): Promise<boolean>;
  config(): Promise<HostingPayoutConfig>;
  setConfig(patch: HostingPayoutConfigPatch): Promise<HostingPayoutConfig>;
  status(): Promise<HostingPayoutStatus>;
  /** Attempts, newest first. */
  log(offset?: number, limit?: number): Promise<HostingPayoutRun[]>;
  /** Pays out now, past the threshold and the cap; confirms a new address when it succeeds. */
  payNow(): Promise<HostingPayoutRun>;
}
