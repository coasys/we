/**
 * Platform signer — the person's own executor signs a login for the Coasys platform.
 *
 * Reached as `BackendPorts.platformSigner`. The platform asks the person to prove their identity
 * with a key statement: the same statement an executor key login uses, with the platform's own
 * address as its audience. The executor on this computer holds the device key and signs it. The
 * key never leaves the executor and the app never sees it.
 *
 * Optional: a backend with no executor of the person's own on this computer (a phone) omits it,
 * and the platform screens then have nothing to sign with.
 */

/** A signed key statement, as the platform takes it in `proof`. Sent as it is, never read or changed. */
export type PlatformProof = Readonly<Record<string, unknown>>;

/** What the platform's challenge says, for the signer to put into the statement. */
export interface PlatformSignRequest {
  /** The executor's DID, from the platform's challenge. */
  executor: string;
  /** The platform's address: the statement's audience is its origin, which the app chooses. */
  url: string;
  /** The platform's nonce. */
  challenge: string;
}

export interface PlatformSignerPort {
  /** Signs a login statement for the platform. Any action (login, signup, delete) is proved the same way. */
  sign(request: PlatformSignRequest): Promise<PlatformProof>;
}
