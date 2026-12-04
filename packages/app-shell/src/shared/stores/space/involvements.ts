/**
 * What is drawn ahead of the data, forgotten with the space, and the reaction orders held on a press.
 * Part of `SpaceStore` — see `../SpaceStore.ts`.
 *
 * The kinds of involvement a space names are the vocabulary part's (`./vocabulary.ts`), read live
 * with its task states. The involvements and reactions themselves are not held at all — they change
 * with every click anybody makes, so a template holds them in a live query, reads them through the
 * `involvement` host function and the record's own `signals`, and writes them straight through
 * `core.setOwnInvolvement`, `core.setInvolvement`, `core.respond`, `core.upsertSignal` and
 * `core.withdrawSignal`, which the host draws before they land. What is drawn is a promise about the
 * space on screen, so it is dropped when that changes.
 */
import type { SignalOrder } from '../../signalOrder';
import type { SpaceStore } from '../SpaceStore';
import type { SpaceContext } from './context';

export interface SpaceInvolvementsDeps extends SpaceContext {
  /** The order each record's reactions were held in on a press — the app's one. */
  signalOrder: SignalOrder;
  /** The address, whose every change empties those orders. */
  routeStore: { currentPath: () => string; params: () => Record<string, string> };
}

export function createSpaceInvolvements(deps: SpaceInvolvementsDeps) {
  const { reactivity, sessionStore: session, datasetStore, signalOrder } = deps;
  const { effect, untrack } = reactivity;

  /*
    Per space on screen: what was drawn for the space being left is forgotten. Followed on the
    dataset, whether it is one of WE's spaces, and the backend.
  */
  effect(() => {
    void datasetStore.currentDataset()?.id;
    void datasetStore.isWeSpace();
    void session.backendPorts();
    untrack(() => {
      // A write drawn before it landed is a promise about the screen being left.
      deps.operations.predictions.clear();
      // The order a record's reactions were held in is a promise about the same screen. See
      // `signalOrder`.
      signalOrder.reset();
    });
  });

  // And per address: another card selected, another page, is a record looked at again, drawn by use.
  effect(() => {
    void deps.routeStore.currentPath();
    void deps.routeStore.params();
    untrack(() => signalOrder.reset());
  });

  const members: Pick<SpaceStore, 'reactionOrders' | 'holdReactionOrder'> = {
    reactionOrders: signalOrder.orders,
    holdReactionOrder: signalOrder.hold,
  };

  return { members };
}

export type SpaceInvolvements = ReturnType<typeof createSpaceInvolvements>;
