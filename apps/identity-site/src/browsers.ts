import { KelChain, signRevoke, signStoreRequest } from '@coasys/identity-wasm';

import { type MasterVault, withMaster } from './masterVault';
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
  /** What the browser called itself, when this phone linked it. */
  name?: string;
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

const NOTES = 'coasys-linked-browsers';
type Notes = Record<string, string>;

/**
 * The names of the browsers this page linked, by signing key: the key log marks a browser's key but holds no
 * name. Nothing in the note is secret, and losing it loses only the names.
 */
function readNotes(storage: Storage | undefined): Notes {
  try {
    const notes: unknown = JSON.parse(storage?.getItem(NOTES) ?? '{}');
    return notes && typeof notes === 'object' ? (notes as Notes) : {};
  } catch {
    return {};
  }
}

export function noteBrowser(storage: Storage | undefined, sign: string, name: string): void {
  try {
    storage?.setItem(NOTES, JSON.stringify({ ...readNotes(storage), [sign]: name }));
  } catch {
    // The browser is linked all the same: the list shows it without its name.
  }
}

/** The identity's live device keys, newest first. */
export async function listKeys(store: StoreClient, scid: string, storage?: Storage): Promise<ListedKey[]> {
  await ready();
  const { events, appendedAt } = await store.datedEvents(scid);
  const chain = KelChain.fold(events);
  const { keys } = chain.state() as {
    keys: Record<string, KeyRecord>;
  };
  chain.free();
  const notes = readNotes(storage);
  return Object.values(keys)
    .filter((key) => key.revoked == null && key.unlinked == null)
    .sort((a, b) => b.added - a.added || b.id.localeCompare(a.id, undefined, { numeric: true }))
    .map(({ id, sign, added, browser }) => ({ id, sign, addedAt: appendedAt[added], browser, name: notes[sign] }));
}

/** Revokes the device key `keyId` for good, signed by the master key. */
export async function removeKey(
  deps: { vault: MasterVault; store: StoreClient; now?: () => number },
  scid: string,
  keyId: string,
): Promise<void> {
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
}
