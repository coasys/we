/**
 * Who a signing key speaks for.
 *
 * A write is signed by a key, and the key belongs to one device. The person behind it may speak from
 * several devices, add one next month, and revoke one that was lost. Anything that grants a person a
 * standing — a role, a permission — has to compare people, not keys: a role granted to somebody covers
 * every device they speak from, and a device they have revoked stops speaking for them.
 *
 * So comparisons go through {@link PersonPort.personOf}, which answers one question: which person does
 * this key belong to. It does not ask when. A key keeps mapping to its person after it is revoked, so
 * what a device wrote while it spoke for somebody stays theirs.
 *
 * Whether a write signed *after* a revocation counts is not decided here. The backend judges each write
 * against the signer's key log and its own receipt and order evidence: AD4M's executor counts only
 * the links that judgement accepts when a model is queried (the log position a link names, when it
 * first received the link, a revoke's `since`), and marks a reference whose author it cannot confirm
 * with an `AuthorVerdict` (`cantCheck` or `flagged`; see `Referrer`). WE's role and policy judgement
 * (`spacePolicy.ts`, `spaceRoles.ts`), at the write and at the read, takes a record's person from here
 * and does not read that verdict: it relies on the executor's filtering of queried records, and a
 * flagged reference is only drawn with a quiet mark.
 *
 * A backend that cannot tell a person from the key that signs for them leaves the port out, and every
 * key is its own person ({@link SELF_PERSONS}). That is correct, not a fallback: there, a person *is*
 * one key.
 *
 * **One answer for this device.** Who this device speaks for is `IdentityPort.status().did`, which a
 * host reads once and answers its own keys from; it asks this port about other keys. So a backend
 * offering both ports answers `personOf(this device's key) === status().did` wherever `status().did`
 * is set. Where it is not set (no key log, or a device speaking for nobody), `personOf` answers the
 * key itself.
 */
export interface PersonPort {
  /**
   * The person the signing identifier `did` belongs to: the person its key log lists it under, or `did`
   * itself when no log does. Revocation is not consulted — a revoked key still answers its person.
   * Returns `null` only for an empty id.
   */
  personOf(did: string): Promise<string | null>;
  /**
   * Whether `did` is a bot's key — one the person's key log lists with a bot mark — rather than one of
   * their devices. A record a bot wrote has no time its judge can trust (the bot sets its own
   * `createdAt`), so WE judges it by the person's standing now. A bot's key stays one after it is
   * unlinked or revoked, including to a caller that first asks then. A backend with no bots answers
   * `false`. Rejects when the answer could not be had (a lookup that failed): that is not "no", and the
   * caller holds the record until it can ask again.
   */
  isBot(did: string): Promise<boolean>;
}

/** Every key its own person: the answer for a backend that has no notion of a person beyond a key. */
export const SELF_PERSONS: PersonPort = {
  personOf: (did) => Promise.resolve(did || null),
  isBot: () => Promise.resolve(false),
};
