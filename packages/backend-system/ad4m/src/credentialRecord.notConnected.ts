/**
 * NOT CONNECTED TO THE PRIVATE RECORD. Credentials kept in memory, for this session only.
 *
 * A relationship credential lives in the identity's private record (`PrivateRecord::credentials`),
 * which the executor never opens. The identity client reads and writes it with the vault
 * (`ad4m-identity-client`, `flows/vouch.rs`: `receive` writes, `credentials` reads). In WE the vault
 * is in a host's custody service. The Electron app's custody answers those two calls
 * (`custodyRelationships.ts`); the Tauri app, the phone and the web do not yet. So the credentials a
 * person makes in this session on those hosts are kept here, and are gone when the app closes. They
 * do not reach the person's other devices.
 *
 * What is real next to this: the credential itself. The executor made it, signed by both people,
 * and checks it against both key logs (`identity.vrcCheck`) and for admission
 * (`neighbourhood.requestAdmission`). Only where it is kept is not connected.
 *
 * Delete this file once a host answers {@link CredentialRecordPort} from the record.
 */
import type { CredentialRecordPort } from '@we/backend-shared';

/** The id of a credential as the executor made it, or `null` when the value has none. */
function idOf(vrc: unknown): string | null {
  const id = vrc && typeof vrc === 'object' ? (vrc as Record<string, unknown>).id : undefined;
  return typeof id === 'string' ? id : null;
}

export function createNotConnectedCredentialRecord(): CredentialRecordPort {
  const kept = new Map<string, unknown>();
  return {
    connected: false,
    held() {
      return Promise.resolve([...kept.values()]);
    },
    keep(vrc) {
      const id = idOf(vrc);
      if (!id) return Promise.reject(new Error('This is not a credential from Coasys.'));
      // Both people write the same credential: the second write changes nothing.
      kept.set(id, vrc);
      return Promise.resolve();
    },
  };
}
