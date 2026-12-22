import '@coasys/identity-portal/style';
import './page.css';

import { indexedDbMasterVault } from './masterVault';
import { pageRecord } from './pageRecord';
import { runApprovePage } from './screens/approve';
import { StoreClient } from './store';

declare const __ENDPOINTS__: { store: string; storeKey: string };

const root = document.getElementById('app');
if (!root) throw new Error('the page has no #app');
// The phone's own camera opens the QR code here, with the device string in the fragment. It is taken out of
// the address first, so a reload or the history does not start the same link again.
const opened = window.location.hash.length > 1 ? window.location.href : undefined;
if (opened) history.replaceState(null, '', window.location.pathname);
// A second scan can open in this same tab, which only changes the fragment.
window.addEventListener('hashchange', () => {
  if (window.location.hash.length > 1) window.location.reload();
});
const store = new StoreClient(__ENDPOINTS__.store, __ENDPOINTS__.storeKey);
void runApprovePage({
  root,
  vault: indexedDbMasterVault,
  store,
  record: pageRecord(store),
  opened,
});
