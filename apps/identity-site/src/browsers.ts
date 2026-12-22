import { KelChain, signRevoke, signStoreRequest } from '@coasys/identity-wasm';

import { type MasterVault, withMaster } from './masterVault';
import { type HostKind, type Listed, shownName } from './record';
import { appendBody, appendPath, type StoreClient } from './store';
import { ready } from './wasm';

/** One live device key of the identity, as the key log lists it. */
export interface ListedKey {
  id: string;
  sign: string;
  /** Unix seconds when the store took it, if the store says so. */
  addedAt?: number;
  /** The key log marks it as a browser's key. */
  browser: boolean;
}

/** The fields this page reads of a device key in the folded key log. */
interface KeyRecord {
  id: string;
  sign: string;
  added: number;
  revoked: number | null;
  unlinked: number | null;
  browser: boolean;
}

/** The identity's live device keys, newest first. */
export async function liveKeys(store: StoreClient, scid: string): Promise<ListedKey[]> {
  const { events, appendedAt } = await store.datedEvents(scid);
  return (await liveKeysOf(events, appendedAt)).keys;
}

/** The live device keys of a log, newest first, and how many master keys it has had. */
export async function liveKeysOf(
  events: unknown[],
  appendedAt: number[],
): Promise<{ keys: ListedKey[]; masters: number }> {
  await ready();
  const chain = KelChain.fold(events);
  const { keys, masters } = chain.state() as {
    keys: Record<string, KeyRecord>;
    masters: unknown[];
  };
  chain.free();
  const live = Object.values(keys)
    .filter((key) => key.revoked == null && key.unlinked == null)
    .sort((a, b) => b.added - a.added || b.id.localeCompare(a.id, undefined, { numeric: true }))
    .map(({ id, sign, added, browser }) => ({ id, sign, addedAt: appendedAt[added], browser }));
  return { keys: live, masters: masters.length };
}

/** One device on a person's own page. */
export interface Device extends ListedKey {
  /** Somebody's word: text only. Absent where the list has none. */
  name?: string;
  /** A host's address, checked. */
  url?: string;
  /** What sort of host it is, where the list says so. */
  kind?: HostKind;
  /** The list does not say where this host is: the person can. */
  needsAddress: boolean;
  /** This browser itself. */
  own: boolean;
}

export interface Devices {
  hosts: Device[];
  browsers: Device[];
  /** Keys that are neither, or that the list has no address for. */
  others: Device[];
}

/** The keys of the log with what the record says of them. Without a record they are listed all the same. */
export function devicesOf(keys: ListedKey[], listed: Listed | undefined, ownSign: string | undefined): Devices {
  const groups: Devices = { hosts: [], browsers: [], others: [] };
  for (const key of keys) {
    const host = listed?.hosts.find((h) => h.keyId === key.id);
    const name = shownName(host?.name ?? listed?.record.devices[key.id]?.name ?? '') || undefined;
    const needsAddress = !key.browser && !host && !!listed?.unlisted.includes(key.id);
    const group = host ? groups.hosts : key.browser ? groups.browsers : groups.others;
    group.push({ ...key, name, url: host?.url, kind: host?.kind, needsAddress, own: key.sign === ownSign });
  }
  return groups;
}

/** Revokes the device key `keyId` for good, signed by the master key. Answers the log with the revoke in it. */
export async function removeKey(
  deps: { vault: MasterVault; store: StoreClient; now?: () => number },
  scid: string,
  keyId: string,
): Promise<unknown[]> {
  await ready();
  const { vault, store } = deps;
  const events = await store.events(scid);
  if (!events) throw new Error('The identity store has no log for this identity.');
  const { revoke, header } = await withMaster(vault, (master) => {
    const revoke: unknown = signRevoke(master, events, [keyId]);
    const header = signStoreRequest(
      master,
      events,
      store.storeKey,
      'POST',
      appendPath(scid),
      new TextEncoder().encode(appendBody([revoke])),
      Math.floor((deps.now ?? Date.now)() / 1000),
    );
    return { revoke, header };
  });
  await store.appendEvents(scid, [revoke], undefined, header);
  return [...events, revoke];
}
