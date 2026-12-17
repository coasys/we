/**
 * Hosting administration — what the operator of a hosting node sees and sets: the node's own
 * wallet in the hosting network, the price list, who may use the node for free, and each user's
 * credits.
 *
 * Reached as `RuntimeAdminPort.hosting`, and offered only to a
 * connection that administers its node, holds the operator credential, and runs on the node's own
 * machine (the executor additionally requires its actual admin credential for joining). Anywhere else the
 * member is absent and the shell hides the section, the same way as every other optional member.
 *
 * Values arrive as the shell shows them. Amounts stay strings, because a ledger counts in units a
 * float cannot hold exactly. Ledger and history are open JSON on the backend side, so they come
 * as indented text (`readable`) next to the few fields this contract can name.
 */

/** One snapshot of the node's place in the hosting network, read in a single call. */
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
 * An AI model this node can bill. The executor's host rates are keyed by the model's `name`
 * (per token for LLM and embedding models, per word for transcription); `kind` is its model type.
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

export interface HostingAdminPort {
  /**
   * Whether this node hosts other people: the executor's multi-user switch (`user.multiUserEnabled`).
   * Off, nobody but the operator can sign up or log in.
   */
  hostingEnabled(): Promise<boolean>;
  /**
   * Turns hosting on or off (`user.setMultiUserEnabled`). Turning it on is refused by the executor
   * unless it has an admin credential. The owner's custody channel may remain open while hosting;
   * older executors may still refuse this combination, with the reason in the rejection.
   */
  setHostingEnabled(enabled: boolean): Promise<void>;
  snapshot(): Promise<HostingSnapshot>;
  /** Creates the node key if needed, without requiring an installed ledger. */
  agentKey(): Promise<string>;
  /**
   * Join the hosting network with the provision the hosting index answered (opaque, passed on as
   * it came). `replace` removes an installed network of another or unknown hash, losing its local
   * history; without it such a join is refused.
   */
  join(provision: Record<string, unknown>, replace?: boolean): Promise<HostingJoinResult>;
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
  wallet(): Promise<HostingWallet>;
  history(page?: number, perPage?: number): Promise<HostingHistory>;
  /** The node's AI models, for the per-model rate editor. */
  models(): Promise<HostingModel[]>;
  /**
   * Sends HOT from the node's wallet to a Holochain agent key (`uhCAk…`). `amount` is a positive
   * plain decimal. Resolves to the proposal hash. Needs the executor's admin credential.
   */
  sendHot(recipient: string, amount: string): Promise<string>;
}
