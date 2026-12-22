import '@coasys/identity-portal/style';
import './page.css';

import { indexedDbMasterVault } from './masterVault';
import { pageRecord } from './pageRecord';
import { runBrowsersPage } from './screens/browsers';
import { StoreClient } from './store';

declare const __ENDPOINTS__: { store: string; storeKey: string };

const root = document.getElementById('app');
if (!root) throw new Error('the page has no #app');
const store = new StoreClient(__ENDPOINTS__.store, __ENDPOINTS__.storeKey);
void runBrowsersPage({
  root,
  vault: indexedDbMasterVault,
  store,
  record: pageRecord(store),
});
