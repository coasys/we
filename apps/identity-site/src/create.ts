import '@coasys/identity-portal/style';
import './page.css';

import { runsHere } from './gate';
import { indexedDbMasterVault } from './masterVault';
import { pageRecord } from './pageRecord';
import { runCreate } from './screens/create';
import { StoreClient } from './store';
import { VouchClient } from './vouch';

declare const __ENDPOINTS__: { store: string; storeKey: string; identityServices: string };

const root = document.getElementById('app');
if (!root) throw new Error('the page has no #app');
if (runsHere(root)) {
  const store = new StoreClient(__ENDPOINTS__.store, __ENDPOINTS__.storeKey);
  void runCreate({
    root,
    vault: indexedDbMasterVault,
    store,
    record: pageRecord(store),
    vouch: new VouchClient(`${__ENDPOINTS__.identityServices}/api/vouch`),
  });
}
