import { currentKey, indexedDbVault, type KeyVault } from './browserKey';
import type { ConnectConfig } from './connectConnector';

/**
 * Whether this browser holds a linked key: a person who signed in through Connect before. It reads
 * only the vault. The sign-in itself checks the identity's log, and links a new key when the log no
 * longer lists this one.
 */
export async function isLinkedBrowser(
  config: ConnectConfig | null,
  vault: KeyVault = indexedDbVault,
): Promise<boolean> {
  if (!config) return false;
  const key = await currentKey(vault).catch(() => undefined);
  return Boolean(key?.scid && key.keyId);
}
