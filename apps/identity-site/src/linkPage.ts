import '@coasys/identity-portal/style';
import './page.css';

import { indexedDbBrowserKeyVault } from './browserKey';
import { browserName } from './link';
import { indexedDbMasterVault } from './masterVault';
import { runLinkPage } from './screens/link';
import { StoreClient } from './store';

declare const __ENDPOINTS__: { store: string; storeKey: string };

const root = document.getElementById('app');
if (!root) throw new Error('the page has no #app');
void runLinkPage({
  root,
  masterVault: indexedDbMasterVault,
  vault: indexedDbBrowserKeyVault,
  store: new StoreClient(__ENDPOINTS__.store, __ENDPOINTS__.storeKey),
  hint: browserName(navigator.userAgent),
  origin: window.location.origin,
});
