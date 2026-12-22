import '@coasys/identity-portal/style';
import './page.css';

import { runsHere } from './gate';
import { indexedDbMasterVault } from './masterVault';
import { runRestore } from './screens/restore';
import { StoreClient } from './store';

declare const __ENDPOINTS__: { store: string; storeKey: string };

const root = document.getElementById('app');
if (!root) throw new Error('the page has no #app');
if (runsHere(root)) {
  void runRestore({
    root,
    vault: indexedDbMasterVault,
    store: new StoreClient(__ENDPOINTS__.store, __ENDPOINTS__.storeKey),
  });
}
