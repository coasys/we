import { browserName } from './link';
import { indexedDbMasterVault } from './masterVault';
import { indexedDbRecordVault, PhoneRecord } from './record';
import type { StoreClient } from './store';

/** The record of the page that holds the master key, over this browser's own storage. */
export const pageRecord = (store: StoreClient): PhoneRecord =>
  new PhoneRecord({
    vault: indexedDbMasterVault,
    state: indexedDbRecordVault,
    store,
    name: browserName(navigator.userAgent),
  });
