import { indexedDbBrowserKeyVault } from './browserKey';
import { Captcha } from './captcha';
import { browserName } from './link';
import type { Stage } from './look/parts';
import { indexedDbMasterVault } from './masterVault';
import { indexedDbRecordVault, PhoneRecord } from './record';
import type { WordsDeps } from './rotation';
import { type GoOn, runCreate } from './screens/create';
import { runLinkPage } from './screens/link';
import { type RestoreFor, runRestore } from './screens/restore';
import { StoreClient } from './store';
import { VouchClient } from './vouch';

declare const __ENDPOINTS__: { store: string; storeKey: string; identityServices: string; captchaPage: string };

/** What the entries share: the flows over this browser's own storage and this build's servers. */
export const store = new StoreClient(__ENDPOINTS__.store, __ENDPOINTS__.storeKey);

/** The record of the page that holds the master key. */
export const record = new PhoneRecord({
  vault: indexedDbMasterVault,
  state: indexedDbRecordVault,
  store,
  name: browserName(navigator.userAgent),
});

export const words: WordsDeps = { vault: indexedDbMasterVault, state: indexedDbRecordVault, store, record };

export const createOn = (stage: Stage, goOn?: GoOn, onRestore?: () => void): Promise<void> =>
  runCreate({
    stage,
    vault: indexedDbMasterVault,
    store,
    record,
    vouch: new VouchClient(`${__ENDPOINTS__.identityServices}/api/vouch`),
    captcha: (did) => new Captcha(__ENDPOINTS__.captchaPage, did),
    goOn,
    onRestore,
  });

export const restoreOn = (stage: Stage, goOn?: GoOn, wants?: RestoreFor): Promise<void> =>
  runRestore({ ...words, stage, goOn, wants });

export const linkOn = (stage: Stage, onLinked?: () => void): Promise<void> =>
  runLinkPage({
    stage,
    masterVault: indexedDbMasterVault,
    vault: indexedDbBrowserKeyVault,
    store,
    hint: browserName(navigator.userAgent),
    origin: window.location.origin,
    onLinked,
  });
