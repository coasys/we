/**
 * Who "me" is across every computer a person speaks from.
 *
 * A record's `author` is the device that signed it, so a post written on my other
 * computer has an author that is not `me.did`. A person with a key log is every device key that log
 * has listed, and the person's own DID besides, so one test answers "is this me" for anything that
 * names an agent: `X in identity.ownDids`, for a record a device signed and for a member, who is
 * listed under the person.
 *
 * Revoked devices stay in `dids`: what a device wrote while it spoke for the person stays theirs. The
 * backend flags a revoked key's record unless it already held that record before the revocation.
 */
import type { IdentityPort, IdentityStatusView } from '@we/backend-shared';

export interface SelfAcrossDevices {
  /** The person this device speaks for, or this device's own DID when it speaks for nobody. */
  person: string;
  /**
   * Every DID that is this agent: this device first, then the person's other devices, then the person
   * itself where it is not this device. `[did]` without a key log.
   */
  dids: string[];
}

/**
 * What one read of who this device speaks for found: the answer, and what the backend said of this
 * device's identity, which the identity store draws (`sessionStore.identityStatus`). Read once, so the
 * person every comparison uses and the identity Settings shows can never come from two reads.
 */
export interface SelfRead extends SelfAcrossDevices {
  /** What the backend said, or null where it has no key log, nobody is signed in, or the read failed. */
  status: IdentityStatusView | null;
  /** Why the read failed, or ''. The answer is then the last known one, and `status` is null. */
  error: string;
}

/**
 * Reads the person and their devices from the identity port. Never rejects: a backend without a key
 * log leaves this device as its own person, as it was before key logs. One that cannot answer right
 * now answers `lastKnown` where there is one — a passing store error is not news that this device
 * stopped speaking for its person, and answering it as such would make my other devices' posts
 * "not mine" until the next read — and this device alone otherwise.
 *
 * Every key the log lists is in `dids`, whatever kind of key it is: whether a key acting for the
 * person rather than a device of theirs is them is decided in one place for every reader, and until
 * it is decided otherwise (we#626) it is.
 */
export async function selfAcrossDevices(
  did: string,
  identity: Pick<IdentityPort, 'status' | 'devices'> | null | undefined,
  lastKnown?: SelfAcrossDevices,
): Promise<SelfRead> {
  const alone: SelfAcrossDevices = { person: did, dids: did ? [did] : [] };
  if (!did || !identity?.status) return { ...alone, status: null, error: '' };
  let status: IdentityStatusView | null = null;
  try {
    status = await identity.status();
    if (!status.did) return { ...alone, status, error: '' };
    const person = status.did;
    const devices = identity.devices ? await identity.devices() : [];
    const others = devices.map((d) => d.author).filter((d) => d && d !== did && d !== person);
    const dids = [...new Set([did, ...others, person])];
    return { person, dids, status, error: '' };
  } catch (error) {
    console.warn('selfAcrossDevices: could not read who this device speaks for', error);
    const known = lastKnown?.dids.includes(did) ? lastKnown : alone;
    return {
      person: known.person,
      dids: known.dids,
      status,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
