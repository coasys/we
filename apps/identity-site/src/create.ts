import './page.css';

import { indexedDbMasterVault } from './masterVault';
import { runCreate } from './screens/create';
import { StoreClient } from './store';
import { VouchClient } from './vouch';

declare const __ENDPOINTS__: { store: string; storeKey: string; identityServices: string };

const root = document.getElementById('app');
if (!root) throw new Error('the page has no #app');
void runCreate({
  root,
  vault: indexedDbMasterVault,
  store: new StoreClient(__ENDPOINTS__.store, __ENDPOINTS__.storeKey),
  vouch: new VouchClient(`${__ENDPOINTS__.identityServices}/api/vouch`),
});
