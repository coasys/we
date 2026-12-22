import { openRecord, pickerDevices } from '@coasys/identity-wasm';

import { type BrowserKey, type KeyVault, type RecordSeen, underVaultLock, withEnc } from './browserKey';
import type { StoreClient } from './store';
import { ready } from './wasm';

/** The device kinds a record names (`ad4m_identity_core::record::DeviceKind`, kebab-case). */
export type DeviceKind = 'desktop-app' | 'phone-app' | 'browser' | 'server' | 'community-host' | 'coasys-cloud' | 'bot';

/** One of the person's own devices that can answer a sign-in: it runs an executor at an address. */
export interface PickerDevice {
  keyId: string;
  name: string;
  kind: DeviceKind;
  address: string;
}

/** What `openRecord` returns: the record, and the marks it raised. */
interface OpenedRecord {
  record: unknown;
  seen: RecordSeen;
}

/**
 * How long the picker waits for a record sealed to this browser: the holder appends a new
 * device's key to the log first and seals the private record to it afterwards.
 */
const RECORD_RETRY_MS = 500;
const RECORD_TRIES = 20;

/**
 * The devices that run an executor, from the person's private record. The log is replayed first;
 * the record is opened only after the store's receipt, the writer's signature and the log agree
 * (`openRecord` throws otherwise), so a store cannot hand this browser a device list of its own.
 * The browser keeps what it has accepted (`key.seen`, saved in the vault) so that a store cannot
 * later serve it an older record; a first read starts from nothing.
 */
export async function pickerList(
  store: StoreClient,
  key: BrowserKey,
  vault: KeyVault,
  keyId: string,
  scid: string,
): Promise<PickerDevice[]> {
  await ready();
  for (let tries = 1; ; tries++) {
    const chain = await store.log(scid);
    try {
      const answer = await store.privateRecord(key, chain, keyId);
      if (!answer) return [];
      if ((answer.record as { wrapped?: Record<string, unknown> }).wrapped?.[keyId]) {
        // Another tab may have raised the marks since this key was loaded: check against the
        // saved ones, and save the raised marks, as one step no other tab can enter.
        const opened = await underVaultLock(async () => {
          // Another tab may also have dropped this key or linked a new one: then nothing is saved.
          const saved = await vault.load();
          const latest = saved?.keyId === key.keyId ? saved : undefined;
          const result = await withEnc<OpenedRecord>(
            key,
            (enc) =>
              openRecord(
                answer.record,
                answer.receipt,
                chain,
                [store.storeKey],
                (latest ?? key).seen,
                keyId,
                enc,
              ) as OpenedRecord,
          );
          key.seen = result.seen;
          if (latest) await vault.save({ ...latest, seen: result.seen });
          return result;
        });
        return pickerDevices(opened.record) as PickerDevice[];
      }
    } finally {
      chain.free();
    }
    if (tries === RECORD_TRIES) throw new Error("Your other device hasn't finished linking this browser. Try again.");
    await new Promise((r) => setTimeout(r, RECORD_RETRY_MS));
  }
}
