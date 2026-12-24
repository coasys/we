/**
 * NOT CONNECTED TO AN EXECUTOR. The guardians and recovery port, answering with fixed test data.
 *
 * The executor has no call for guardians or recovery yet. The client flows that will make them
 * (`ad4m-identity-client/src/flows/`: `guardians`, `approve`, `recover`, `cancel`, and the pending
 * list of `identity.status`) are not in the ad4m snapshot this branch pins. The screens for guardians
 * are built against `GuardianPort` (`@we/backend-shared`, `relationships.ts`), which follows the
 * interfaces in the plan for those flows, and this file is the one place that answers it without an
 * executor.
 *
 * What it does, so the screens can be used and looked at:
 *
 * - It starts with no guardians. `openGuardians` sets three fixed test people and a threshold of two,
 *   and leaves one pending change that takes effect after the delay.
 * - `cancelPending` ends a pending change; nothing else in the world changes.
 * - `approvalRequests` holds one fixed request, for the approve screen.
 *
 * It signs nothing, sends nothing and touches no key log. Connecting the real flows means writing the
 * same port over the executor's calls and passing it to `createAd4mIdentityPort` instead of this one;
 * nothing above the port changes. Delete this file then.
 */
import type { ApprovalRequestView, GuardianPort, GuardiansView, PendingChangeView } from '@we/backend-shared';

/** Seven days: the delay the plan gives a guardian change and a recovery. */
export const GUARDIAN_DELAY_S = 7 * 24 * 60 * 60;

/** Fixed test identifiers, never a real one. */
export const TEST_GUARDIANS = ['did:test:ana', 'did:test:ben', 'did:test:cy'];

export const TEST_APPROVAL_REQUEST: ApprovalRequestView = {
  id: 'request-test-1',
  owner: 'did:test:dana',
  nonce: 'test-nonce-4821',
};

export function createNotConnectedGuardianPort(now: () => number = Date.now): GuardianPort {
  let guardians: GuardiansView | null = null;
  let pending: PendingChangeView[] = [];
  let requests: ApprovalRequestView[] = [TEST_APPROVAL_REQUEST];

  return {
    guardians() {
      return Promise.resolve(guardians && { ...guardians, guardians: [...guardians.guardians] });
    },
    pendingChanges() {
      return Promise.resolve(pending.map((change) => ({ ...change })));
    },
    openGuardians() {
      pending = [{ id: 'pending-test-1', kind: 'guard', dueAtMs: now() + GUARDIAN_DELAY_S * 1000, state: 'pending' }];
      guardians = { guardians: [...TEST_GUARDIANS], threshold: 2, delayS: GUARDIAN_DELAY_S };
      return Promise.resolve('done' as const);
    },
    openApproveRecovery(request) {
      requests = requests.filter((r) => r.id !== request.id);
      return Promise.resolve('done' as const);
    },
    openRecover() {
      pending = [{ id: 'pending-test-2', kind: 'recover', dueAtMs: now() + GUARDIAN_DELAY_S * 1000, state: 'pending' }];
      return Promise.resolve('done' as const);
    },
    cancelPending(id) {
      pending = pending.map((change) => (change.id === id ? { ...change, state: 'cancelled' as const } : change));
      return Promise.resolve();
    },
    approvalRequests() {
      return Promise.resolve(requests.map((r) => ({ ...r })));
    },
  };
}
