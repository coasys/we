import '@coasys/identity-portal/style';
import './page.css';

import { indexedDbBrowserKeyVault } from './browserKey';
import { browserSigner, pageSigner } from './browserSigner';
import { offersIdentityPages } from './device';
import { type LoginAsk, requestFromQuery, startFrame } from './frame';
import { linkedHosts, PhoneHosts } from './hosts';
import { indexedDbMasterVault } from './masterVault';
import { pageRecord } from './pageRecord';
import { indexedDbRecordVault } from './record';
import { staticRegistry } from './registry';
import { showComputerGuidance } from './screens/computer';
import { ad4mExecutor } from './session';
import { StoreClient } from './store';
import { Screen } from './ui';
import { lastHost, rememberHost, usedHosts } from './usedHosts';
import { masterSigner } from './webSigner';

declare const __ENDPOINTS__: { store: string; storeKey: string; apps: Record<string, string> };

const root = document.getElementById('app');
if (!root) throw new Error('the page has no #app');
const screen = new Screen(root);
// `/connect` runs top level, never in a frame: a popup of the app (it answers by message to its opener),
// or, when the browser blocked the popup, the page the app sent the person to (it answers by going back
// to the app's `return` address). With neither there is nobody to answer.
const store = new StoreClient(__ENDPOINTS__.store, __ENDPOINTS__.storeKey);
const phoneHosts = new PhoneHosts(pageRecord(store), store, async () => (await indexedDbMasterVault.load())?.scid);
const signer = pageSigner(
  indexedDbMasterVault,
  masterSigner({ vault: indexedDbMasterVault, store, executor: ad4mExecutor, hosts: phoneHosts }),
  browserSigner({ vault: indexedDbBrowserKeyVault, store, executor: ad4mExecutor }),
);
const deps = {
  self: window,
  screen,
  registry: staticRegistry(__ENDPOINTS__.apps),
  signer: {
    ...signer,
    login: async (ask: LoginAsk) => {
      const answer = await signer.login(ask);
      rememberHost(window.localStorage, answer.executor);
      return answer;
    },
  },
  hosts: async () =>
    (await indexedDbMasterVault.load())
      ? phoneHosts.list(usedHosts(window.localStorage))
      : linkedHosts(
          { vault: indexedDbBrowserKeyVault, state: indexedDbRecordVault, store },
          usedHosts(window.localStorage),
        ),
  lastHost: lastHost(window.localStorage),
};
const redirect = window.opener ? undefined : requestFromQuery(window.location.search);
// A computer with neither the master key nor a key of its own has nothing to sign with: it is told to use
// the phone, or to link this computer, instead of failing at the click. Guidance only (`device.ts`).
const holdsKey =
  (await indexedDbMasterVault.load().catch(() => undefined)) ??
  (await indexedDbBrowserKeyVault.load().catch(() => undefined));
if (!holdsKey && !offersIdentityPages()) {
  showComputerGuidance(root, `${window.location.origin}/`);
} else if (window.top !== window) {
  screen.message(
    'Open from an app',
    'This page is opened by an app that wants to connect. Go back to the app and connect from there.',
  );
} else if (window.opener) {
  startFrame({ ...deps, host: window.opener as Window });
} else if (redirect) {
  startFrame({ ...deps, redirect: { ...redirect, go: (url) => window.location.assign(url) } });
} else {
  screen.message(
    'Open from an app',
    'This page is opened by an app that wants to connect. Go back to the app and connect from there.',
  );
}
