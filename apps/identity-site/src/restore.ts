import '@coasys/identity-portal/style';
import './page.css';

import { runsHere } from './gate';
import { indexedDbMasterVault } from './masterVault';
import { pageRecord } from './pageRecord';
import { runRestore } from './screens/restore';
import { StoreClient } from './store';

declare const __ENDPOINTS__: { store: string; storeKey: string };

const root = document.getElementById('app');
if (!root) throw new Error('the page has no #app');
if (runsHere(root)) {
  const store = new StoreClient(__ENDPOINTS__.store, __ENDPOINTS__.storeKey);
  void runRestore({
    root,
    vault: indexedDbMasterVault,
    store,
    record: pageRecord(store),
  });
}
