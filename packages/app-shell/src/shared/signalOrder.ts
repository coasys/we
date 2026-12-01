/**
 * The order a record's reactions were settled into on a press, held until the address changes —
 * `viewState.reactionOrders` to a template, and `holdReactionOrder` to keep one.
 *
 * ## Why the host holds it, and the template only passes it on
 *
 * `signalTypesByUse` orders a record's reaction types by how many people used each. Drawn from use
 * alone, the row somebody just pressed moves under their cursor: withdraw a reaction and its type
 * slides down the list before the pointer has left it. So a press first holds the order the row is
 * drawn in, then writes the reaction, and the template passes the held order back as `order`, which
 * the function keeps. The function stays pure — the same options give the same answer — because the
 * memory is state a template reads, not something the function remembers.
 *
 * ## Why the address is its lifetime
 *
 * An order held for longer was the old bug: kept for the session, selecting another card and coming
 * back showed the first card's order from minutes ago — a reaction since given sitting halfway down a
 * list that claims to be sorted by use. Selecting a card changes the address, so emptying every order
 * when the address changes, and when another space is on screen, keeps the order still exactly while
 * somebody is pressing on one page. Before any press the order follows use, live.
 *
 * One per composition, made where the app makes its host state: two compositions in one process draw
 * different records and empty them on different addresses, so neither holds the other's.
 */
import type { ReactivityPort } from '@we/reactivity';

/** The orders held, and how one is held and all are forgotten. */
export type SignalOrder = ReturnType<typeof createSignalOrder>;

export function createSignalOrder(reactivity: Pick<ReactivityPort, 'signal' | 'untrack'>) {
  const [orders, setOrders] = reactivity.signal<Record<string, string[]>>({});
  return {
    /** By record id, the order its reaction types were held in, as type ids. */
    orders,

    /** Hold the order a record's reaction types are drawn in now. Anything but ids is ignored. */
    hold: (record: string, ids: string[]): void => {
      if (typeof record !== 'string' || !record || !Array.isArray(ids)) return;
      const held = ids.filter((id): id is string => typeof id === 'string');
      setOrders({ ...reactivity.untrack(orders), [record]: held });
    },

    /** Forget every order: the address changed, or another space is on screen. */
    reset: (): void => {
      if (Object.keys(reactivity.untrack(orders)).length) setOrders({});
    },
  };
}
