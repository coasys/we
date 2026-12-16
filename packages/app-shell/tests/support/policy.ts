/**
 * The policy store beside a space store built by hand, as `composeStores` builds the two: the space
 * store is handed a slot for the admin answer, and the policy store, built after it over its spaces,
 * fills the slot. What a test that composes the space store itself needs to compose the same way.
 */
import type { EntityWriteCheck } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';

import { composeWriteCheck } from '../../src/shared/stores/policy/writeCheck';
import {
  createPolicyStore,
  type PolicyStore,
  type PolicyStoreDeps,
  type SpaceAdministration,
} from '../../src/shared/stores/PolicyStore';
import type { SpaceStore } from '../../src/shared/stores/SpaceStore';

/** The slot a space store reads the admin answer from, and how a test fills it. */
export function administrationSlot(reactivity: Pick<ReactivityPort, 'signal'>) {
  const [administration, provide] = reactivity.signal<SpaceAdministration | undefined>(undefined);
  return { administration, provide };
}

/**
 * The policy store over a built space store, lent back to it through `slot`, and the write check the
 * composition registers: the policy, then the space's agreement rule.
 */
export function policyBeside(
  deps: Omit<PolicyStoreDeps, 'mySpaces' | 'currentSpace'>,
  spaceStore: Pick<SpaceStore, 'mySpaces' | 'currentSpace'>,
  slot: ReturnType<typeof administrationSlot>,
  agreementCheck?: EntityWriteCheck,
): { policyStore: PolicyStore; writeCheck: EntityWriteCheck } {
  const { store: policyStore, policyCheck } = createPolicyStore({
    ...deps,
    mySpaces: spaceStore.mySpaces,
    currentSpace: spaceStore.currentSpace,
  });
  slot.provide(policyStore);
  const writeCheck = composeWriteCheck(deps.toasts, agreementCheck ? [policyCheck, agreementCheck] : [policyCheck]);
  return { policyStore, writeCheck };
}
