/**
 * Where this build's Connect finds the identity store: two values of the deployment, set when the
 * app is built (`VITE_COASYS_STORE`, the store's address, and `VITE_COASYS_STORE_KEY`, its head key
 * as a `did:key`). A build that sets neither offers no Connect; one that sets only one is a mistake
 * and says so.
 */
import type { ConnectConfig } from './connectConnector';

export function connectConfig(
  env: { VITE_COASYS_STORE?: string; VITE_COASYS_STORE_KEY?: string } = import.meta.env,
): ConnectConfig | null {
  const store = env.VITE_COASYS_STORE?.trim().replace(/\/+$/, '');
  const storeKey = env.VITE_COASYS_STORE_KEY?.trim();
  if (!store && !storeKey) return null;
  if (!store || !storeKey) throw new Error('Set both VITE_COASYS_STORE and VITE_COASYS_STORE_KEY, or neither.');
  if (!storeKey.startsWith('did:key:')) throw new Error('VITE_COASYS_STORE_KEY must be a did:key.');
  return { store, storeKey };
}
