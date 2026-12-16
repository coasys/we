/**
 * The person's spaces in the order they keep them: which rows a list of spaces has, and in what order.
 * Data in, data out — no stores, no reactivity, no imports — so a second host can implement it against
 * the recorded vectors beside this file (`vectors/spaceOrder.json`) or run it as is. Every list of
 * spaces the host offers (`shell.spaces`) is in this order, so a template only filters it or sorts it
 * again; it never has to rebuild the person's arrangement.
 *
 * - **The stored order first.** The person's order is a list of dataset ids, as their own settings keep
 *   it. A dataset it names comes in that order; an id naming nothing held is skipped, and an id named
 *   twice counts where it is first named. A stored order that is not a list of strings is no order.
 * - **Then the rest, as the backend lists them.** A dataset the order does not name — one joined on
 *   another device, or since the order was written — follows the ones it does, in the order the
 *   backend listed them, so a new space appears without anybody arranging the list first.
 * - **Never the host's own datasets** (`system`: where the host keeps the person's settings, say),
 *   and never the deployment's marketplace, which is a library to browse rather than a space.
 * - **A space to join first.** Where the deployment has a global space the person has not joined, a
 *   row for joining it leads the list. It has no dataset, so it is known by the space's id alone. Once
 *   any held dataset is that space, the row goes and the dataset takes its place in the order.
 *
 * Each row names its dataset (`id`) and the space's id (`spaceId`): the shared id a space is reached
 * at by anybody, or the dataset's own id for a space nobody else can reach.
 */

/** A dataset the person holds, as the backend lists it. */
export interface SpaceOrderDataset {
  id: string;
  /** The id a shared space is reached at by anybody; absent for a personal one. */
  sharedId?: string;
  /** One of the host's own datasets, which is never a row. */
  system?: boolean;
}

export interface SpaceOrderInput {
  /** Every dataset the person holds, in the order the backend lists them. */
  datasets: readonly SpaceOrderDataset[];
  /** The person's stored order: dataset ids. */
  order?: unknown;
  /** The deployment's global space by its shared id, or empty for none. */
  globalSpace?: string;
  /** The deployment's marketplace by its shared id, or empty for none. */
  marketplace?: string;
}

/** One row of the list: a held dataset, or the global space to join. */
export interface SpaceOrderRow {
  /** The dataset's id — or, for a space to join, which has none, the space's id. */
  id: string;
  spaceId: string;
  /** Not held: a row for joining the deployment's global space. */
  joinable: boolean;
}

/** `items` in the stored `order`, then the ones it does not name in the order they came. */
export function inStoredOrder<T extends { id: string }>(items: readonly T[], order: unknown): T[] {
  const ids = Array.isArray(order) ? order.filter((id): id is string => typeof id === 'string') : [];
  if (!ids.length) return [...items];
  const byId = new Map(items.map((item) => [item.id, item]));
  const placed = new Set<string>();
  const ordered: T[] = [];
  for (const id of ids) {
    const item = byId.get(id);
    if (!item || placed.has(id)) continue;
    placed.add(id);
    ordered.push(item);
  }
  return [...ordered, ...items.filter((item) => !placed.has(item.id))];
}

/** The rows of the person's list of spaces, in their order. */
export function spaceOrder(input: SpaceOrderInput): SpaceOrderRow[] {
  const held = inStoredOrder(
    input.datasets.filter((dataset) => !dataset.system),
    input.order,
  );
  const rows = held
    .filter((dataset) => !input.marketplace || dataset.sharedId !== input.marketplace)
    .map((dataset) => ({ id: dataset.id, spaceId: dataset.sharedId || dataset.id, joinable: false }));
  const global = input.globalSpace;
  if (global && !held.some((dataset) => dataset.sharedId === global))
    rows.unshift({ id: global, spaceId: global, joinable: true });
  return rows;
}
