/**
 * What a person's relationships do for them, as the identity port offers it: relationship
 * credentials ("people I know"), the rule a space sets for who may join it, and the guardians who
 * can restore the identity.
 *
 * The three have different standing, and the types say so:
 *
 * - **Making a credential and admission** are answered by the executor (`identity.vrc*` and
 *   `neighbourhood.*Admission`). Nothing here is secret: an offer is a public key and a one-use
 *   number, and a sealed reply opens only on the device it is for.
 * - **Holding a credential** is not the executor's. A credential lives only in the identity's private
 *   record, which the executor never opens: the app's identity client reads and writes it with the
 *   vault. {@link CredentialRecordPort} is that seam. The Electron app's custody answers it
 *   (`custodyRelationships.ts` in `@we/backend-ad4m`); on the other hosts
 *   `credentialRecord.notConnected.ts` keeps credentials in memory.
 * - **Guardians and recovery** run in two places. Reading the changes that wait is the executor's
 *   (`identity.status`, field `pending`). Choosing guardians, approving and recovering are the
 *   client flows in ad4m's `ad4m-identity-client/src/flows/` (`guardians`, `approve`, `recover`,
 *   `cancel`): they need the vault, the 12 words or the record, which only the Electron app's custody
 *   reaches yet. {@link GuardianFlowsPort} is that seam, and `guardianFlows.notConnected.ts` answers it
 *   on the other hosts. The 12 words of a recovery are typed and kept in the identity window only: nothing in this
 *   file carries them, and no member of {@link GuardianPort} accepts or returns one.
 */

/** What a person shows as a QR code for another person to answer. Public, single use. */
export interface CredentialOfferView {
  /** The text the QR code holds: the offer, as the executor made it. */
  code: string;
  /** When the offer stops working, unix seconds. */
  expires: number;
}

/** One relationship credential this person holds: two people, one context. */
export interface CredentialView {
  id: string;
  /** The other person's identifier (the credential names both ends). */
  other: string;
  /** What the two of them know each other as: `friend`, `neighbour`, … */
  context: string;
  /** Unix milliseconds. */
  issuedMs: number;
}

/**
 * The credentials in the identity's private record. Answered by the identity client's `vouch`
 * flow (`credentials` reads, `receive` writes); the executor keeps none.
 */
export interface CredentialRecordPort {
  /** True when the record is the identity's own, shared by its devices. False when the credentials only live in this session. */
  readonly connected: boolean;
  /**
   * Every credential the record holds, each exactly as the executor made it. The app passes them
   * back to the executor (to check one, or to ask for admission) and words them for the person.
   */
  held(): Promise<unknown[]>;
  /** Writes a credential the executor made. Resolves when it is kept. */
  keep(vrc: unknown): Promise<void>;
  /**
   * Where the record opens the sealed message itself (the desktop custody service: `keepCredential`
   * opens it through the executor, which spends it once, and writes the credential). The exchange then
   * hands the sealed text here instead of calling the executor and `keep`: a message the executor has
   * opened is spent, so the record could not open it again. `reply` is the sealed accept the other
   * person needs, or `null` when the record's answer carries none. Absent where the executor opens it.
   */
  receive?(sealed: string): Promise<{ vrc: unknown; reply: string | null }>;
}

/** What the executor says of a credential checked against both key logs. */
export type CredentialVerdictView = { valid: true } | { valid: false; code: string; message: string };

/** How one step of the exchange ended. */
export type CredentialStepView =
  /** The proposal is made: hand `reply` to the person who showed the offer. */
  | { ok: true; made: false; reply: string }
  /** The credential is stored; `reply` is what the other person needs to store the same one. */
  | { ok: true; made: true; credential: CredentialView; reply: string | null }
  | { ok: false; code: string; message: string };

/** Who may join a space. */
export type AdmissionRuleView = { kind: 'open' } | { kind: 'vouches'; minCount: number; context: string };

/** How a member answered a request to join. `reason` is the executor's word. */
export interface AdmissionOutcomeView {
  admitted: boolean;
  reason: string;
}

/** One person a space has admitted. */
export interface AdmittedMemberView {
  did: string;
}

/** A change of guardians or a recovery that waits out its delay. */
export interface PendingChangeView {
  id: string;
  kind: 'guard' | 'recover';
  /** When the change takes effect unless cancelled, unix milliseconds. */
  dueAtMs: number;
  state: 'pending' | 'appended' | 'cancelled' | 'failed';
  /** Why a `failed` change failed, in the store's words. */
  reason?: string | null;
  /** Whether this device can cancel it: the master key must be reachable. */
  canCancel: boolean;
}

/** The guardians a person has set, as the person's own devices may read them. */
export interface GuardiansView {
  /** The people who are guardians, by identifier. Empty until set. */
  guardians: string[];
  /** How many of them must agree to a recovery. 0 until set. */
  threshold: number;
  /** The wait before a change or a recovery takes effect, in seconds. */
  delayS: number;
}

/** A guardian's request to approve a recovery, as it reaches the guardian's device. */
export interface ApprovalRequestView {
  id: string;
  /** The person asking to be recovered, by identifier. */
  owner: string;
  /** One-use number the guardian checks in person. */
  nonce: string;
}

/** Where a recovery is, as the person recovering sees it on the new device. */
export type RecoveryProgressView =
  | { stage: 'start' }
  | { stage: 'approvals'; have: number; need: number }
  | { stage: 'delay'; dueAtMs: number; cancelableBy: 'old-device' }
  | { stage: 'recovered' }
  | { stage: 'cancelled' };

/**
 * The parts of {@link GuardianPort} that need the vault, the record or a master key: the client
 * flows. Nothing in WE answers them for a real identity yet.
 */
export interface GuardianFlowsPort {
  /** True when a host answers these from the identity's own record and keys. */
  readonly connected: boolean;
  /** The guardians now in force, read from the private record, or `null` while none are set. */
  guardians(): Promise<GuardiansView | null>;
  /** Opens the identity window to choose guardians; resolves when it ends there. */
  openGuardians(): Promise<'done' | 'cancelled' | 'failed'>;
  /** Opens the identity window for a guardian to approve a recovery. */
  openApproveRecovery(request?: ApprovalRequestView): Promise<'done' | 'cancelled' | 'failed'>;
  /** Opens the identity window on a new device to recover the identity. */
  openRecover(): Promise<'done' | 'cancelled' | 'failed'>;
  /** Stops a pending change or recovery. Signed by the master key where it is kept. */
  cancelPending(id: string): Promise<void>;
  /** Recovery requests that wait for this person as a guardian. */
  approvalRequests(): Promise<ApprovalRequestView[]>;
  /**
   * Opens the identity window for a guardian to keep the share an owner handed over (the handover
   * code of `choose-guardians`). Absent where the host keeps no share.
   */
  openKeepShare?(): Promise<'done' | 'cancelled' | 'failed'>;
}

/**
 * Guardians and recovery as the main window sees them. Reads, and the cancel the master key makes
 * in custody; every step that touches a key or the 12 words runs in the identity window, and the
 * `open…` members only start it and learn how it ended.
 */
export interface GuardianPort {
  /** Whether the flows behind this port are the identity's own ({@link GuardianFlowsPort.connected}). */
  readonly connected: boolean;
  /** The guardians now in force, or `null` while none are set. */
  guardians(): Promise<GuardiansView | null>;
  /** Changes and recoveries that wait out their delay. */
  pendingChanges(): Promise<PendingChangeView[]>;
  /** Opens the identity window to choose guardians; resolves when it ends there. */
  openGuardians(): Promise<'done' | 'cancelled' | 'failed'>;
  /** Opens the identity window for a guardian to approve a recovery. */
  openApproveRecovery(request?: ApprovalRequestView): Promise<'done' | 'cancelled' | 'failed'>;
  /** Opens the identity window on a new device to recover the identity. */
  openRecover(): Promise<'done' | 'cancelled' | 'failed'>;
  /** Stops a pending change or recovery. Signed by the master key where it is kept. */
  cancelPending(id: string): Promise<void>;
  /** Recovery requests that wait for this person as a guardian. */
  approvalRequests(): Promise<ApprovalRequestView[]>;
  /** As {@link GuardianFlowsPort.openKeepShare}. */
  openKeepShare?(): Promise<'done' | 'cancelled' | 'failed'>;
}
