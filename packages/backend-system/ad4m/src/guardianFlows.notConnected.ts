/**
 * NOT CONNECTED TO AN IDENTITY CLIENT. The guardian flows, answered with fixed test data.
 *
 * Choosing guardians, approving a recovery, recovering and cancelling a change that waits are the
 * client flows of ad4m (`ad4m-identity-client/src/flows/`: `guardians`, `approve`, `recover`,
 * `cancel`). They need the vault, the 12 words and the private record. In WE those live in a host's
 * custody service (the identity window's Rust side). The Electron app's custody runs them
 * (`custodyRelationships.ts`); the Tauri app, the phone and the web do not yet. So the part of
 * {@link GuardianPort} that needs them is answered here, with test people, on those hosts.
 *
 * What is real next to this file: `createAd4mGuardianPort` (`guardianPort.ts`) reads the changes
 * that wait from the executor (`identity.status`, field `pending`). This file does not touch that.
 *
 * What this file does, so the screens can be used and looked at:
 *
 * - It starts with no guardians. `openGuardians` sets three fixed test people and a threshold of two.
 * - `approvalRequests` holds one fixed request, for the approve screen.
 * - `cancelPending` refuses a change it does not hold: it needs a master key that nothing here
 *   reaches. The fixed port ({@link createNotConnectedGuardianPort}, for the browser harness and
 *   tests) cancels its own fixed changes.
 *
 * It signs nothing, sends nothing and touches no key log. Delete this file once a host answers
 * {@link GuardianFlowsPort}.
 */
import type {
  ApprovalRequestView,
  GuardianFlowsPort,
  GuardianPort,
  GuardiansView,
  PendingChangeView,
} from '@we/backend-shared';

/** Seven days: the delay the identity store gives a guardian change and a recovery by default. */
export const GUARDIAN_DELAY_S = 7 * 24 * 60 * 60;

/** Fixed test identifiers, never a real one. */
export const TEST_GUARDIANS = ['did:test:eli', 'did:test:ben', 'did:test:cy'];

export const TEST_APPROVAL_REQUEST: ApprovalRequestView = {
  id: 'request-test-1',
  owner: 'did:test:dana',
  nonce: 'test-nonce-4821',
};

export const NOT_CONNECTED_CANCEL =
  'This computer can’t cancel a change yet. Cancel it from the device that holds your master key.';

/** The flows, and the fixed changes that wait that a whole fixed port reports. */
export interface NotConnectedGuardianFlows extends GuardianFlowsPort {
  fixedPending(): PendingChangeView[];
}

export function createNotConnectedGuardianFlows(now: () => number = Date.now): NotConnectedGuardianFlows {
  let guardians: GuardiansView | null = null;
  let pending: PendingChangeView[] = [];
  let requests: ApprovalRequestView[] = [TEST_APPROVAL_REQUEST];

  return {
    connected: false,
    guardians() {
      return Promise.resolve(guardians && { ...guardians, guardians: [...guardians.guardians] });
    },
    fixedPending() {
      return pending.map((change) => ({ ...change }));
    },
    openGuardians() {
      pending = [
        {
          id: 'pending-test-1',
          kind: 'guard',
          dueAtMs: now() + GUARDIAN_DELAY_S * 1000,
          state: 'pending',
          canCancel: true,
        },
      ];
      guardians = { guardians: [...TEST_GUARDIANS], threshold: 2, delayS: GUARDIAN_DELAY_S };
      return Promise.resolve('done' as const);
    },
    openApproveRecovery(request) {
      requests = requests.filter((r) => r.id !== request?.id);
      return Promise.resolve('done' as const);
    },
    openRecover() {
      pending = [
        {
          id: 'pending-test-2',
          kind: 'recover',
          dueAtMs: now() + GUARDIAN_DELAY_S * 1000,
          state: 'pending',
          canCancel: true,
        },
      ];
      return Promise.resolve('done' as const);
    },
    cancelPending(id) {
      if (!pending.some((change) => change.id === id)) return Promise.reject(new Error(NOT_CONNECTED_CANCEL));
      pending = pending.map((change) =>
        change.id === id ? { ...change, state: 'cancelled' as const, canCancel: false } : change,
      );
      return Promise.resolve();
    },
    approvalRequests() {
      return Promise.resolve(requests.map((request) => ({ ...request })));
    },
  };
}

/** The whole port on fixed data, for the browser harness and tests: no executor at all. */
export function createNotConnectedGuardianPort(now: () => number = Date.now): GuardianPort {
  const flows = createNotConnectedGuardianFlows(now);
  return {
    connected: false,
    guardians: () => flows.guardians(),
    pendingChanges: () => Promise.resolve(flows.fixedPending()),
    openGuardians: () => flows.openGuardians(),
    openApproveRecovery: (request) => flows.openApproveRecovery(request),
    openRecover: () => flows.openRecover(),
    cancelPending: (id) => flows.cancelPending(id),
    approvalRequests: () => flows.approvalRequests(),
  };
}
