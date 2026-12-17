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
 * Values arrive as the shell shows them. Amounts stay strings, because a ledger counts in units a
 * float cannot hold exactly. Ledger and history are open JSON on the backend side, so they come
 * as indented text (`readable`) next to the few fields this contract can name.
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
}

/**
 * An AI model this node can bill. A rate for a model is keyed by its `name` (per token for language
 * and embedding models, per word for transcription); `kind` is its model type.
 */
export interface HostingModel {
  name: string;
  kind: string;
}

/** The node's own wallet. */
export interface HostingWallet {
  agentKey: string | null;
  balance: HostingBalance | null;
}

/** One page of the node's wallet history. */
export interface HostingHistory {
  /** Entries when the history is a list; each as indented text. Empty when it is not a list. */
  entries: string[];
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

export interface HostingAdminPort {
  /** Whether this node hosts other people. Off, nobody but the operator can sign up or log in. */
  hostingEnabled(): Promise<boolean>;
  /**
   * Turns hosting on or off. A backend may refuse, with the reason in the rejection: one that needs
   * an admin credential to host refuses without it.
   */
  setHostingEnabled(enabled: boolean): Promise<void>;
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
   * The ledger paid hosting is settled on. Absent: this node hosts for free and cannot charge.
   * See {@link HostingLedgerPort}.
   */
  ledger?: HostingLedgerPort;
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
}

/**
 * The ledger a paid host is settled on, as a network the node joins with a provision from the
 * hosting index: the node's key and wallet there, its history, and transfers out of it.
 */
export interface HostingLedgerPort {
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
