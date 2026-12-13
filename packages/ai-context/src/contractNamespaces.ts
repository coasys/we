import type { StoreEntry } from '@we/schema-shared';
import { HOST_CONTRACTS, WE_APP_CONTRACTS } from '@we/schema-shared';

/**
 * The store entries as a template sees them: each host contract's members moved out of the
 * stores that hold them into an entry for the contract's namespace, which carries the store of each
 * member as `homes`. The namespaces come first, in the contracts' order and each in its contract's
 * member order, so the reference shows what travels before what is WE's.
 *
 * `homes` is the host's own table (`CONTRACT_HOMES` in the template surface), by namespace then
 * member. A member a store does not declare is left out, as the bag would leave it out.
 */
export function contractNamespaces(
  entries: readonly StoreEntry[],
  homes: ReadonlyMap<string, ReadonlyMap<string, string>>,
): StoreEntry[] {
  const stores = new Map(entries.map((entry) => [entry.name, { ...entry, state: { ...entry.state } }]));
  const namespaces: StoreEntry[] = [];

  for (const contract of HOST_CONTRACTS) {
    const byMember = homes.get(contract.namespace);
    if (!byMember) throw new Error(`the host keeps no members of the ${contract.id} contract`);
    const entry: StoreEntry = { name: contract.namespace, state: {}, actions: [], homes: {} };
    for (const { path } of contract.members) {
      const member = path.slice(path.indexOf('.') + 1);
      const home = byMember.get(member);
      const store = home ? stores.get(home) : undefined;
      if (!home || !store) throw new Error(`${path}: the host names no store holding it`);
      if (member in store.state) {
        entry.state[member] = store.state[member];
        delete store.state[member];
      } else if (store.actions.includes(member)) {
        entry.actions.push(member);
        store.actions = store.actions.filter((action) => action !== member);
      } else continue;
      entry.homes![member] = home;
    }
    namespaces.push(entry);
  }

  /*
    WE's own app contracts (`weApp.<area>`), after the neutral ones: their members are whatever the
    host homes there, in the host's order, since no listing names them one by one. A store left
    holding nothing a template may reach is dropped: no template names a store.
  */
  for (const contract of WE_APP_CONTRACTS) {
    const byMember = homes.get(contract.namespace);
    if (!byMember) throw new Error(`the host keeps no members of WE's ${contract.id} contract`);
    const entry: StoreEntry = { name: contract.namespace, state: {}, actions: [], homes: {} };
    for (const [member, home] of byMember) {
      const store = stores.get(home);
      if (!store) throw new Error(`${contract.namespace}.${member}: the host names no store holding it`);
      if (member in store.state) {
        entry.state[member] = store.state[member];
        delete store.state[member];
      } else if (store.actions.includes(member)) {
        entry.actions.push(member);
        store.actions = store.actions.filter((action) => action !== member);
      } else continue;
      entry.homes![member] = home;
    }
    namespaces.push(entry);
  }

  return [...namespaces, ...stores.values()];
}
