/**
 * Joining a record's roster, and what is drawn ahead of the data forgotten with the space. Part of
 * `SpaceStore` — see `../SpaceStore.ts`.
 *
 * The kinds of involvement a space names are the vocabulary part's (`./vocabulary.ts`), read live
 * with its task states. The involvements and reactions themselves are not held at all — they change
 * with every click anybody makes, so a template holds them in a live query, reads them through the
 * `involvement` host function and the record's own `signals`, and writes them straight through
 * `core.setOwnInvolvement`, `core.setInvolvement`, `core.respond`, `core.upsertSignal` and
 * `core.withdrawSignal`, which the host draws before they land. What is drawn is a promise about the
 * space on screen, so it is dropped when that changes.
 */
import { CollectionBlock } from '@we/entities';

import { selfDids } from '../../personProfile';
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
  const { reactivity, toasts, sessionStore: session, datasetStore, signalOrder } = deps;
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

  /**
   * Join or leave a node's participant roster — an event RSVP, a document's co-editor list.
   *
   * **Writes only this agent's own entry, ever.** That is not a convenience, it is what keeps
   * `participants` conflict-free: it is a relation with no way to refuse a duplicate, so it behaves
   * as a set exactly as long as each agent writes itself and nobody else. A caller that appended
   * every member it could see is what turned the transcribe module's roster into a multiset that
   * grew each session — see the note on `WeNode.participants`.
   *
   * No read-modify-write for the same reason: `addParticipants` and `removeParticipants` are single
   * relation writes, so two agents RSVPing at the same moment cannot drop each other.
   */
  async function setAttending(nodeId: string, attending: boolean): Promise<void> {
    const p = datasetStore.currentDataset()?.handle;
    const me = session.me()?.did;
    if (!p || !nodeId || !me) return;
    try {
      const node = await CollectionBlock.findOne(p, { where: { id: nodeId } });
      if (!node) return;
      if (attending) await node.addParticipants(me);
      // Leaving takes off the entry each of my devices made, or the one from my laptop keeps me going.
      else for (const did of selfDids(session.me()?.dids ?? me)) await node.removeParticipants(did);
    } catch (error) {
      console.error('SpaceStore: could not update attendance', error);
      toasts.error('Could not update your RSVP');
    }
  }

  const members: Pick<SpaceStore, 'setAttending' | 'reactionOrders' | 'holdReactionOrder'> = {
    setAttending,
    reactionOrders: signalOrder.orders,
    holdReactionOrder: signalOrder.hold,
  };

  return { members };
}

export type SpaceInvolvements = ReturnType<typeof createSpaceInvolvements>;
