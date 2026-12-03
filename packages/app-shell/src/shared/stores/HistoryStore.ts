/**
 * HistoryStore — undo by key, for templates.
 *
 * A template records an act by invoking an operation with `{ history: key }`: the run records what
 * undoes it (`inverse` in `@we/entities`), and an entry is pushed under the key whose undo replays
 * that inverse, all or nothing, through the composition's operations — drawn before it lands, and
 * judged by the write check as the same writes made by hand would be. The stacks are `@we/history`'s,
 * one per key, for the session.
 *
 * ## Whose key
 *
 * A key is held as `dataset \0 owner \0 key`. `owner` is the template that recorded it (or the app,
 * for anything an app draws), so a second template in a space can neither read nor press another's
 * stack; the dataset keeps a canvas's undo in its own space. The bag turns a template's own key into
 * the full one and back (`buildTemplateBag`), so a template only ever names its own.
 *
 * ## What a press does
 *
 * One press, one visible result. When the latest act no longer applies as a whole — a peer moved one
 * of the twelve cards — it is dropped and said so, and nothing older is undone on that press.
 *
 * ## When a stack is forgotten
 *
 * A run that deleted something it cannot put back clears its key: an older entry may name what is
 * gone. Signing out clears every key, and a dataset leaving the list clears its keys. An account
 * switch restarts the process, so nothing crosses accounts.
 */
import { coalesceInverse, datasetKey, type Inverse } from '@we/entities';
import { createHistories, type HistoryState, type KeyedEntry } from '@we/history';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import type { Operations } from '../invokeOperation';
import type { Toasts } from '../toasts';
import type { DatasetStore } from './DatasetStore';
import type { SessionStore } from './SessionStore';

/** What an invocation asked to be remembered under, as the bag passes it on. */
export interface UndoAsked {
  /** The template's (or app's) own name for whose stack this is. */
  owner: string;
  /** The template's key, such as `canvas:<id>`. */
  key: string;
  /** What the act is called in a tooltip or a notice. */
  label?: string;
  /** Acts under the same key and `coalesce`, with nothing undone between, are one. */
  coalesce?: string;
}

export interface HistoryStore {
  /** Every key holding anything, by its full name, and what a press there would do. */
  of: Accessor<Readonly<Record<string, HistoryState>>>;
  /** Undo the latest act under a full key, or say why it could not be. */
  undo: (key: string) => Promise<void>;
  redo: (key: string) => Promise<void>;
  /** The full key a template's `key` is held under, for its owner, in `dataset` or the space on screen. */
  fullKey: (owner: string, key: string, dataset?: unknown) => string;
  /** The prefix every full key of an owner in the space on screen starts with. */
  scope: (owner: string) => string;
  /**
   * Remember a run that just landed under `asked`: what undoes it, and who may replay it. Undefined
   * for an invocation nobody asked to remember.
   */
  recorder: (
    asked: UndoAsked | undefined,
    run: { dataset: unknown; invoker: string; admitChosen?: (entity: string) => boolean },
    name: string,
  ) => ((done: { inverse: Inverse; destroyed: boolean }) => void) | undefined;
  /** Forget every key. */
  clearAll: () => void;
}

export interface HistoryStoreDeps {
  reactivity: ReactivityPort;
  operations: Pick<Operations, 'replay'>;
  toasts: Pick<Toasts, 'info'>;
  datasetStore: Pick<DatasetStore, 'datasets' | 'currentDataset'>;
  sessionStore: Pick<SessionStore, 'me'>;
}

const SEP = '\u0000';

/** A dataset handle's key, as text a full key can hold. */
const datasetText = (dataset: unknown) =>
  dataset === undefined || dataset === null ? '' : String(datasetKey(dataset));

/** Every id in an inverse that a replay has made again, followed to the id it has now. */
function renamed(inverse: Inverse, ids: Readonly<Record<string, string>>): Inverse {
  if (!inverse) return inverse;
  const swap = (value: unknown): unknown => {
    if (typeof value === 'string') return ids[value] ?? value;
    if (Array.isArray(value)) return value.map(swap);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, swap(entry)]));
    return value;
  };
  return swap(inverse) as Inverse;
}

export function createHistoryStore(deps: HistoryStoreDeps): HistoryStore {
  const { reactivity, operations, toasts, datasetStore, sessionStore } = deps;
  const histories = createHistories(reactivity.signal);

  const fullKey = (owner: string, key: string, dataset?: unknown) =>
    [datasetText(dataset ?? datasetStore.currentDataset()?.handle), owner, key].join(SEP);
  const scope = (owner: string) => [datasetText(datasetStore.currentDataset()?.handle), owner, ''].join(SEP);

  // Signing out forgets every key; a dataset leaving the list forgets its own.
  reactivity.effect(() => {
    if (!sessionStore.me()) histories.clearAll();
  });
  reactivity.effect(() => {
    const held = new Set(datasetStore.datasets().map((dataset) => datasetText(dataset.handle)));
    for (const key of Object.keys(histories.all())) if (!held.has(key.slice(0, key.indexOf(SEP)))) histories.clear(key);
  });

  function recorder(
    asked: UndoAsked | undefined,
    run: { dataset: unknown; invoker: string; admitChosen?: (entity: string) => boolean },
    name: string,
  ) {
    if (!asked?.key) return undefined;
    const key = fullKey(asked.owner, asked.key, run.dataset);
    const label = asked.label || name.slice(name.indexOf('.') + 1);
    return ({ inverse, destroyed }: { inverse: Inverse; destroyed: boolean }) => {
      if (!inverse) {
        // Something is gone that an older entry may name; a run that only made what it cannot take back leaves the stack.
        if (destroyed) histories.clear(key);
        return;
      }
      histories.push(key, entryFor(inverse, label, asked.coalesce, run));
    };
  }

  /** An entry replaying `inverse`, which then holds what replays the replay. */
  function entryFor(
    inverse: Inverse,
    label: string,
    coalesce: string | undefined,
    run: { dataset: unknown; invoker: string; admitChosen?: (entity: string) => boolean },
  ): KeyedEntry {
    const held = { undo: inverse, redo: null as Inverse };
    const replay = async (direction: 'undo' | 'redo') => {
      const result = await operations.replay(held[direction], run);
      if (!result.applied) return false;
      held[direction === 'undo' ? 'redo' : 'undo'] = result.inverse;
      return { applied: true, ids: result.ids };
    };
    const entry: KeyedEntry & { held: typeof held } = {
      label,
      held,
      size: JSON.stringify(inverse).length,
      undo: () => replay('undo'),
      redo: () => replay('redo'),
      rename: (ids) => {
        held.undo = renamed(held.undo, ids);
        held.redo = renamed(held.redo, ids);
      },
      ...(coalesce !== undefined
        ? {
            coalesce,
            absorb: (later) => {
              const next = (later as typeof entry).held?.undo;
              const merged = coalesceInverse(held.undo, next ?? null);
              if (!merged) return false;
              held.undo = merged;
              entry.size = JSON.stringify(merged).length;
              return true;
            },
          }
        : {}),
    };
    return entry;
  }

  async function press(key: string, direction: 'undo' | 'redo'): Promise<void> {
    const outcome = await (direction === 'undo' ? histories.undo(key) : histories.redo(key));
    if (outcome.done === 'skipped')
      toasts.info(`Couldn’t ${direction} “${outcome.label}”: it has changed since. Nothing else was ${direction}ne.`);
  }

  return {
    of: () => histories.all(),
    undo: (key) => press(key, 'undo'),
    redo: (key) => press(key, 'redo'),
    fullKey,
    scope,
    recorder,
    clearAll: () => histories.clearAll(),
  };
}
