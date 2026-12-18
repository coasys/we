/**
 * What every part of the policy store is built over: the ports, the session's one answer to who I am,
 * the datasets, and the spaces the space store holds. See `../PolicyStore.ts`.
 */
import type { DatasetProxy, Space } from '@we/entities';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import type { PlatformPort } from '../../platform/port';
import type { Toasts } from '../../toasts';
import type { DatasetStore } from '../DatasetStore';
import type { SessionStore } from '../SessionStore';

export type PolicySession = Pick<SessionStore, 'me' | 'ownDids' | 'backendPorts'>;

/**
 * Whether people are held to a space's rules here — see `BackendPorts.enforcesSpaceRules`. With no
 * backend connected there is nobody to say they are not, so they are.
 */
export const rulesHeld = (session: Pick<PolicySession, 'backendPorts'>): boolean => {
  const ports = session.backendPorts();
  return !ports || ports.enforcesSpaceRules === true;
};

/**
 * The operation errors whose checks are passed over here: the space operations restate who administers
 * a space in their own steps, so where nobody is held to that, those steps are not judged either.
 */
export const waivedErrors = (session: Pick<PolicySession, 'backendPorts'>): readonly string[] =>
  rulesHeld(session) ? [] : ['notAdmin'];

export type PolicyDatasets = Pick<
  DatasetStore,
  | 'currentDataset'
  | 'datasets'
  | 'isWeSpace'
  | 'rootDataset'
  | 'personalDataset'
  | 'testDataset'
  | 'globalDataset'
  | 'marketplaceDataset'
  | 'systemDatasetUuids'
>;

export interface PolicyContext {
  reactivity: ReactivityPort;
  platform: Pick<PlatformPort, 'now'>;
  toasts: Pick<Toasts, 'error'>;
  sessionStore: PolicySession;
  datasetStore: PolicyDatasets;
  /** Every space the agent holds, the space store's. */
  mySpaces: Accessor<Space[]>;
  /** The space on screen's record, the space store's. */
  currentSpace: Accessor<Space | null>;
  /** The space on screen, when it is one of WE's — the one the roles and the policy are read from. */
  weSpaceOnScreen: Accessor<{ id: string; handle: DatasetProxy } | undefined>;
}

/** The context, from what the composition hands the store. */
export function createPolicyContext(deps: Omit<PolicyContext, 'weSpaceOnScreen'>): PolicyContext {
  const { datasetStore } = deps;
  return {
    ...deps,
    weSpaceOnScreen: () => {
      const dataset = datasetStore.currentDataset();
      return dataset?.handle && datasetStore.isWeSpace() ? { id: dataset.id, handle: dataset.handle } : undefined;
    },
  };
}
