/**
 * What a person's relationships do for them, as the identity port offers it: relationship
 * credentials ("people I know"), the rule a space sets for who may join it, and the guardians who
 * can restore the identity.
 *
 * The three have different standing, and the types say so:
 *
 * - **Credentials and admission** are answered by the executor (`identity.vrc*` and
 *   `neighbourhood.*Admission`). Nothing here is secret: an offer is a public key and a one-use
 *   number, and a sealed reply opens only on the device it is for.
 * - **Guardians and recovery** are the contract of the client flows in ad4m's
 *   `ad4m-identity-client/src/flows/` (`guardians`, `approve`, `recover`, `cancel`). The executor has
 *   no call for them yet, so {@link GuardianPort} is the shape the screens are built against; the
 *   backend that answers it today is `guardianPort.notConnected.ts` in `@we/backend-ad4m`.
 *   The 12 words of a recovery are typed and kept in the identity window only: nothing in this file
 *   carries them, and no member of {@link GuardianPort} accepts or returns one.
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
 * Guardians and recovery as the main window sees them. Reads, and the cancel the master key makes
 * in custody; every step that touches a key or the 12 words runs in the identity window, and the
 * `open…` members only start it and learn how it ended.
 */
export interface GuardianPort {
  /** The guardians now in force, or `null` while none are set. */
  guardians(): Promise<GuardiansView | null>;
  /** Changes and recoveries that wait out their delay. */
  pendingChanges(): Promise<PendingChangeView[]>;
  /** Opens the identity window to choose guardians; resolves when it ends there. */
  openGuardians(): Promise<'done' | 'cancelled' | 'failed'>;
  /** Opens the identity window for a guardian to approve `request`. */
  openApproveRecovery(request: ApprovalRequestView): Promise<'done' | 'cancelled' | 'failed'>;
  /** Opens the identity window on a new device to recover the identity. */
  openRecover(): Promise<'done' | 'cancelled' | 'failed'>;
  /** Stops a pending change or recovery. Signed by the master key where it is kept. */
  cancelPending(id: string): Promise<void>;
  /** Recovery requests that wait for this person as a guardian. */
  approvalRequests(): Promise<ApprovalRequestView[]>;
}
