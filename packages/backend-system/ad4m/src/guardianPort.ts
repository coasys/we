/**
 * The guardian port over AD4M.
 *
 * ## What is connected
 *
 * - `pendingChanges` reads `identity.status`, whose `pending` field lists the events that wait in
 *   the identity store (a `guard`, a `recover`) with the time the store appends each. Those are the
 *   executor's own answers.
 *
 * ## What is not
 *
 * Everything else needs the vault, the 12 words or the private record: choosing guardians,
 * approving a recovery, recovering, reading the policy and cancelling. Those are the client flows
 * of `ad4m-identity-client`, and WE has no host that runs them for a real identity yet. They come
 * from a {@link GuardianFlowsPort}, which is `guardianFlows.notConnected.ts` until one exists.
 *
 * The SDK's `IdentityClient` (ad4m `cfcc19795`) has no method for `identity.pending`,
 * `identity.postPending`, `identity.cancelPending` or `identity.approveRecovery`. The executor
 * serves them, but only the `pending` field of `identity.status` is reachable from this package.
 */
import type { GuardianFlowsPort, GuardianPort, PendingChangeView } from '@we/backend-shared';

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const STATES = ['pending', 'appended', 'cancelled', 'failed'] as const;

/** The changes that wait, from the `pending` field of `identity.status`. Anything unreadable is left out. */
export function readPendingChanges(status: unknown, canCancel: boolean): PendingChangeView[] {
  const list = record(status).pending;
  const changes: PendingChangeView[] = [];
  for (const item of Array.isArray(list) ? list : []) {
    const change = record(item);
    const kind = change.kind;
    const state = STATES.find((s) => s === change.state);
    if (typeof change.id !== 'string' || (kind !== 'guard' && kind !== 'recover') || !state) continue;
    changes.push({
      id: change.id,
      kind,
      dueAtMs: Number(change.dueAtMs) || 0,
      state,
      reason: typeof change.reason === 'string' ? change.reason : null,
      canCancel: canCancel && state === 'pending',
    });
  }
  return changes;
}

/** `readStatus` answers `identity.status`; `flows` answers the parts that need the vault. */
export function createAd4mGuardianPort(readStatus: () => Promise<unknown>, flows: GuardianFlowsPort): GuardianPort {
  // Only a host whose flows take a guardian's code offers keeping one.
  const keepShare = flows.openKeepShare?.bind(flows);
  return {
    connected: flows.connected,
    guardians: () => flows.guardians(),
    async pendingChanges() {
      return readPendingChanges(await readStatus(), flows.connected);
    },
    openGuardians: () => flows.openGuardians(),
    openApproveRecovery: (request) => flows.openApproveRecovery(request),
    openRecover: () => flows.openRecover(),
    ...(keepShare ? { openKeepShare: () => keepShare() } : {}),
    cancelPending: (id) => flows.cancelPending(id),
    approvalRequests: () => flows.approvalRequests(),
  };
}
