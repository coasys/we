/**
 * What every part of the space store is built from: the port, the toasts, who is writing and where.
 *
 * The space store is several jobs over one surface — the spaces the agent holds, going to one, what a
 * space runs and shows, what it extracts, its task states, involvements, roles and policy, and what is
 * unread in it. Each is a factory of its own in this directory, composed into the one `spaceStore`
 * templates read; this is what they share.
 */
import type { DatasetProxy } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';

import type { FirstScreen } from '../../firstScreen';
import type { Operations } from '../../invokeOperation';
import { operationFailureMessage } from '../../operationFailure';
import type { PlatformPort } from '../../platform/port';
import { withOwnFields } from '../../recordCopy';
import type { Toasts } from '../../toasts';
import type { AppDataset, DatasetStore } from '../DatasetStore';
import type { SessionStore } from '../SessionStore';

/** What the space store reads of the session: who is signed in, and the backend it reached. */
export type SpaceSession = Pick<SessionStore, 'me' | 'lifecycle' | 'backendPorts' | 'bootState' | 'serverUrl'>;

/** What the space store reads and asks of the datasets. */
export type SpaceDatasets = Pick<
  DatasetStore,
  | 'currentDataset'
  | 'datasets'
  | 'orderedDatasets'
  | 'datasetsLoaded'
  | 'isWeSpace'
  | 'currentDatasetEntities'
  | 'rootDataset'
  | 'personalDataset'
  | 'testDataset'
  | 'globalDataset'
  | 'marketplaceDataset'
  | 'globalSpaceId'
  | 'marketplaceId'
  | 'systemDatasetUuids'
  | 'agentSettings'
  | 'updateAgentSettings'
  | 'switchDataset'
  | 'trackDataset'
  | 'removeDataset'
  | 'clearCurrentDataset'
  | 'onDatasetRemoved'
>;

export interface SpaceContext {
  reactivity: ReactivityPort;
  /**
   * The address links are built from, the document embedded apps are told through, how a picture
   * is encoded before it is stored, the clipboard a link is copied to, and the parts' timers and
   * clocks.
   */
  platform: Pick<PlatformPort, 'location' | 'document' | 'images' | 'timers' | 'now' | 'elapsed' | 'copyText'>;
  toasts: Toasts;
  /** Whether work the first screen does not need may start yet. */
  firstScreen: Pick<FirstScreen, 'open' | 'whenOpen'>;
  sessionStore: SpaceSession;
  datasetStore: SpaceDatasets;
  /** How the composition runs declared operations, and the predictions its reads hold. */
  operations: Operations;
  /**
   * Run one of WE's own declared operations as this agent — in the dataset given, else the space on
   * screen — the way the host runs every one (`operations.invoke`): drawn before it lands and queued by
   * its `serial` key. What the write means lives in the operation; the action around it keeps what
   * only the host does (what is said, what is read again).
   */
  runCore: <T = unknown>(name: string, args: Record<string, unknown>, dataset?: DatasetProxy) => Promise<T>;
  /**
   * Say why an operation did nothing: its own words for a precondition it refused on (a name the
   * space already has), the given words for anything else. A policy refusal is already said by the
   * write check, once, for every write.
   */
  reportOperation: (what: string, fallback: string, error: unknown) => void;
  /**
   * The dataset a space-scoped write targets: a named space, or the one being viewed.
   *
   * Space settings are reached from the spaces list, so the space being configured is usually not
   * the one you are standing in — navigating to it would close the settings overlay
   * (`navigateToSpace` closes the shell view), which is the whole reason the list carries the
   * settings entry point rather than a "current space" page doing it.
   *
   * Omitting the argument keeps the previous meaning, so in-space callers are unchanged.
   */
  targetDataset: (spaceUuid?: string) => AppDataset | null;
  /** Whether a write is aimed at the space currently on screen — live UI switches only apply then. */
  isCurrent: (ds: AppDataset) => boolean;
  /**
   * The dataset an operation ran in, from the handle it was invoked with — for the host's work after
   * it, which keeps the spaces list by dataset. Null for a dataset this agent does not hold.
   */
  heldDataset: (handle: unknown) => AppDataset | null;
}

export function createSpaceContext(deps: {
  reactivity: ReactivityPort;
  platform: SpaceContext['platform'];
  toasts: Toasts;
  firstScreen: SpaceContext['firstScreen'];
  sessionStore: SpaceSession;
  datasetStore: SpaceDatasets;
  operations: Operations;
}): SpaceContext {
  const { toasts, sessionStore: session, datasetStore } = deps;
  return {
    ...deps,
    runCore: <T>(name: string, args: Record<string, unknown>, dataset?: DatasetProxy): Promise<T> => {
      const p = dataset ?? datasetStore.currentDataset()?.handle;
      const invoker = session.me()?.did;
      if (!p || !invoker) return Promise.reject(new Error('No space is open'));
      return deps.operations.invoke(`core.${name}`, args, { dataset: p, invoker }) as Promise<T>;
    },
    reportOperation: (what, fallback, error) => {
      const message = operationFailureMessage(error, fallback);
      if (!message) return;
      console.error(`SpaceStore: could not ${what}`, error);
      toasts.error(message);
    },
    targetDataset: (spaceUuid) => {
      if (!spaceUuid) return datasetStore.currentDataset();
      return datasetStore.datasets().find((d) => d.id === spaceUuid) ?? null;
    },
    isCurrent: (ds) => datasetStore.currentDataset()?.id === ds.id,
    heldDataset: (handle) => (handle ? (datasetStore.datasets().find((d) => d.handle === handle) ?? null) : null),
  };
}

/**
 * Records with what an operation wrote to one of them laid over it, or that one added — held without
 * reading every record of the kind again. A record laid over is a new object of its own class, so a
 * reader keyed on identity sees the change.
 */
export function withRow<T extends { id: string }>(rows: readonly T[], written: Partial<T> | undefined): T[] {
  const id = written?.id;
  if (!id) return [...rows];
  if (!rows.some((r) => r.id === id)) return [...rows, written as T];
  return rows.map((r) => (r.id === id ? withOwnFields(r, written) : r));
}
