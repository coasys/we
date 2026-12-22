import './page.css';

import { requestFromQuery, startFrame } from './frame';
import { indexedDbMasterVault } from './masterVault';
import { staticRegistry } from './registry';
import { ad4mExecutor } from './session';
import { StoreClient } from './store';
import { Screen } from './ui';
import { masterSigner } from './webSigner';

declare const __ENDPOINTS__: { store: string; storeKey: string; apps: Record<string, string> };

const root = document.getElementById('app');
if (!root) throw new Error('the page has no #app');
const screen = new Screen(root);
// `/connect` runs top level, never in a frame: a popup of the app (it answers by message to its opener),
// or, when the browser blocked the popup, the page the app sent the person to (it answers by going back
// to the app's `return` address). With neither there is nobody to answer.
const deps = {
  self: window,
  screen,
  registry: staticRegistry(__ENDPOINTS__.apps),
  signer: masterSigner({
    vault: indexedDbMasterVault,
    store: new StoreClient(__ENDPOINTS__.store, __ENDPOINTS__.storeKey),
    executor: ad4mExecutor,
  }),
};
const redirect = window.opener ? undefined : requestFromQuery(window.location.search);
if (window.top !== window) {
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
