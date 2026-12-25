/**
 * The relationship members' host half, answered by the custody service: where credentials are kept
 * (the identity's private record) and the guardian flows.
 *
 * The record and the 12 words are the custody service's alone. What crosses here is a credential (the
 * object the executor made, public once both people signed it), the sealed text of a vouch message,
 * a change's kind and how it ended: never a word, a key or a share key. The words, the asks and the
 * approvals of a recovery are typed and shown in the identity window the custody service drives.
 *
 * `credentialRecord.notConnected.ts` and `guardianFlows.notConnected.ts` stay for the hosts whose
 * custody has no record to open (the Tauri app, the phone).
 *
 * What the custody service does not answer, and so is not read here: the guardians in force
 * ({@link GuardianFlowsPort.guardians} answers `null`: the service has no read of them yet) and the
 * requests that wait for a guardian (a guardian types an ask in the window instead).
 */
import type { CredentialRecordPort, GuardianFlowsPort, IdentityChange } from '@we/backend-shared';

import type { Ad4mCustodyHost, Ad4mCustodyRecord, Ad4mRelationshipHost } from './identityPort';

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

/** What `keepCredential` answered: the credential, and for a proposal the sealed accept to carry back. */
export function readKept(answer: unknown): { vrc: unknown; reply: string | null } {
  const kept = object(answer);
  return { vrc: kept.vrc, reply: typeof kept.reply === 'string' ? kept.reply : null };
}

/** The private record, as the custody service reads and writes it. */
export function custodyCredentialRecord(record: Ad4mCustodyRecord): CredentialRecordPort {
  return {
    connected: true,
    async held() {
      return (await record.credentials()).map((entry) => entry.credential);
    },
    keep() {
      return Promise.reject(new Error('The record keeps a credential from the sealed message it came in.'));
    },
    async receive(sealed) {
      return readKept(await record.keepCredential(sealed));
    },
  };
}

/** The guardian flows, each a step of the custody service run in the identity window. */
export function custodyGuardianFlows(custody: Ad4mCustodyHost): GuardianFlowsPort {
  const open = (change: IdentityChange) => custody.open(change);
  return {
    connected: true,
    // The service has no read of the guardians in force: nothing is claimed about them.
    guardians: () => Promise.resolve(null),
    openGuardians: () => open({ kind: 'choose-guardians' }),
    // A guardian types the ask the recovering computer shows; no request waits in an inbox.
    openApproveRecovery: () => open({ kind: 'approve-recovery' }),
    openRecover: () => open({ kind: 'recover-with-guardians' }),
    openKeepShare: () => open({ kind: 'accept-share' }),
    async cancelPending(id) {
      // A window closed without the words cancels nothing and is no error.
      if ((await open({ kind: 'cancel-pending', id })) === 'failed') {
        throw new Error("The change wasn't cancelled. Try again.");
      }
    },
    approvalRequests: () => Promise.resolve([]),
  };
}

/** What a host whose custody answers the private record adds for the relationship members. */
export function custodyRelationships(custody: Ad4mCustodyHost & { record: Ad4mCustodyRecord }): Ad4mRelationshipHost {
  return {
    credentials: custodyCredentialRecord(custody.record),
    guardians: custodyGuardianFlows(custody),
  };
}
