/**
 * One watch per workflow, for every reader in the composition. Part of `WorkflowStore` — see
 * `../WorkflowStore.ts`.
 *
 * Two jobs follow a space's workflows as they run: the board, through the task-state workflow, and the
 * Workflows route, a record's inspector and a card, through every workflow a record can be started on
 * and the one open on the route. They used to watch separately, so the task-state workflow, open on the
 * route, was watched twice — two subscriptions to the backend for the one list of runs. Each reader now
 * holds a workflow here, and the first to hold one starts its watch and the last to let go ends it.
 *
 * **Built before the space store**, by the composition: the space's task-state workflow is a part the
 * space store builds (it reads the task states, and the board reads it), and the workflow store is
 * built after both. Both are handed this one registry, so neither reaches the other.
 *
 * **A generation, for a reader that has to know what a view was watched under.** The board draws a
 * view of the task-state workflow beside the rules it was compiled from, and a view of the last
 * definition drawn beside the rules of the next would show agreement nobody asked for. So a reader may
 * hold a workflow under a generation of its own (the board's is the definition it installed): holding
 * under a different one than the watch began under starts it again, and each view carries the
 * generation its watch began under. A reader holding without one takes whichever watch is running.
 */
import type { DatasetHandle, WorkflowPort, WorkflowView } from '@we/backend-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import type { DatasetStore } from '../DatasetStore';
import type { SessionStore } from '../SessionStore';

/** What a watched workflow last said, and the generation its watch began under. */
export interface WatchedWorkflow {
  view: WorkflowView;
  generation: string;
}

/** Where a workflow is watched: the backend's workflow port, and the dataset on screen. */
export interface WorkflowSource {
  port: WorkflowPort;
  datasetId: string;
  dataset: DatasetHandle;
}

export interface WorkflowWatches {
  /** The port and dataset a workflow on screen is watched through, or `null` where there are none. */
  source: Accessor<WorkflowSource | null>;
  /**
   * Hold one workflow's watch until the returned release is called. Under `generation`, a watch begun
   * under another is started again; without one, whichever watch is running is shared.
   */
  hold: (name: string, source: WorkflowSource, generation?: string) => () => void;
  /** Hold these workflows of the space on screen, and only these, for as long as the caller's owner lives. */
  follow: (names: Accessor<string[]>) => void;
  /** What each workflow held in the space on screen last said, by name. Absent until its first answer. */
  views: Accessor<Record<string, WatchedWorkflow>>;
}

export interface WorkflowWatchesDeps {
  reactivity: ReactivityPort;
  sessionStore: Pick<SessionStore, 'backendPorts'>;
  datasetStore: Pick<DatasetStore, 'isWeSpace' | 'currentDataset'>;
}

interface Subscription {
  generation: string;
  port: WorkflowPort;
  closed: boolean;
  stop?: () => void;
}

interface Entry {
  holders: number;
  subscription: Subscription;
}

export function createWorkflowWatches({
  reactivity,
  sessionStore,
  datasetStore,
}: WorkflowWatchesDeps): WorkflowWatches {
  const { signal, memo, effect, untrack, onCleanup } = reactivity;

  const source = memo<WorkflowSource | null>(() => {
    const port = datasetStore.isWeSpace() ? sessionStore.backendPorts()?.workflows : undefined;
    const ds = datasetStore.currentDataset();
    return port && ds?.handle ? { port, datasetId: ds.id, dataset: ds.handle } : null;
  });

  /** Each held watch, by dataset and name: one per workflow, however many hold it. */
  const entries = new Map<string, Entry>();
  /** What each held watch last said, by the same key. */
  const [held, setHeld] = signal<Record<string, WatchedWorkflow>>({});
  const keyOf = (datasetId: string, name: string) => `${datasetId}\u0000${name}`;

  function subscribe(key: string, name: string, from: WorkflowSource, generation: string): Subscription {
    const subscription: Subscription = { generation, port: from.port, closed: false };
    void from.port
      .watch(from.dataset, name, (view) => {
        if (!subscription.closed) setHeld({ ...untrack(held), [key]: { view, generation } });
      })
      .then(
        (stop) => (subscription.closed ? stop() : (subscription.stop = stop)),
        (error: unknown) => console.warn('WorkflowStore: could not watch', name, error),
      );
    return subscription;
  }

  const close = (subscription: Subscription) => {
    subscription.closed = true;
    subscription.stop?.();
  };

  function hold(name: string, from: WorkflowSource, generation?: string): () => void {
    const key = keyOf(from.datasetId, name);
    let entry = entries.get(key);
    if (!entry) {
      entry = { holders: 0, subscription: subscribe(key, name, from, generation ?? '') };
      entries.set(key, entry);
    } else if (
      entry.subscription.port !== from.port ||
      (generation !== undefined && generation !== entry.subscription.generation)
    ) {
      // Started again under what this reader asks for. What the last watch said stays until the new
      // one answers; the generation on it says which watch it came from. A reader that names none —
      // one following the list, re-holding for a backend reached again — keeps the generation it
      // was under, so the reader that named one still finds its own on what comes back.
      close(entry.subscription);
      entry.subscription = subscribe(key, name, from, generation ?? entry.subscription.generation);
    }
    entry.holders += 1;
    const holding = entry;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      holding.holders -= 1;
      if (holding.holders > 0 || entries.get(key) !== holding) return;
      close(holding.subscription);
      entries.delete(key);
      const { [key]: _dropped, ...rest } = untrack(held);
      setHeld(rest);
    };
  }

  function follow(names: Accessor<string[]>): void {
    // This reader's holds, by key, so a list that changes lets go of only what left it.
    const mine = new Map<string, () => void>();
    let heldThrough: WorkflowPort | undefined;
    effect(() => {
      const list = names();
      const from = source();
      const wanted = new Map(from ? list.map((name) => [keyOf(from.datasetId, name), name] as const) : []);
      // A backend reached again is a different port: what was held through the last one is let go.
      const samePort = from?.port === heldThrough;
      heldThrough = from?.port;
      untrack(() => {
        for (const [key, release] of mine) {
          if (samePort && wanted.has(key)) continue;
          mine.delete(key);
          release();
        }
        if (!from) return;
        for (const [key, name] of wanted) if (!mine.has(key)) mine.set(key, hold(name, from));
      });
    });
    onCleanup(() => {
      for (const release of mine.values()) release();
      mine.clear();
    });
  }

  const views = memo<Record<string, WatchedWorkflow>>(() => {
    const from = source();
    const all = held();
    if (!from) return {};
    const prefix = keyOf(from.datasetId, '');
    const here: Record<string, WatchedWorkflow> = {};
    for (const [key, watched] of Object.entries(all)) {
      if (key.startsWith(prefix)) here[key.slice(prefix.length)] = watched;
    }
    return here;
  });

  return { source, hold, follow, views };
}
