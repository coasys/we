import './look/tokens.css';
import './look/base.css';
import './look/flow.css';

import { indexedDbBrowserKeyVault } from './browserKey';
import { browserSigner, pageSigner } from './browserSigner';
import { offersIdentityPages } from './device';
import { type LoginAsk, requestFromQuery, startFrame } from './frame';
import { holds } from './holder';
import { linkedHosts, PhoneHosts } from './hosts';
import { Stage } from './look/parts';
import { indexedDbMasterVault } from './masterVault';
import { createOn, followRemoval, linkOn, record, restoreOn, store, words } from './page';
import { indexedDbRecordVault } from './record';
import { type AppEntry, type RegisteredApp, staticRegistry } from './registry';
import { arrive } from './screens/arrive';
import { Screen } from './screens/connect';
import { resumeChange } from './screens/resume';
import { ad4mExecutor } from './session';
import { approvedHosts, lastHost, rememberHost, usedHosts } from './usedHosts';
import { masterSigner } from './webSigner';

declare const __ENDPOINTS__: { apps: Record<string, AppEntry> };

const stage = Stage.ofPage();
const screen = new Screen(stage);
// `/connect` runs top level, never in a frame: a popup of the app (it answers by message to its opener),
// or, when the browser blocked the popup, the page the app sent the person to (it answers by going back
// to the app's `return` address). With neither there is nobody to answer.
const phoneHosts = new PhoneHosts(record, store, async () => (await indexedDbMasterVault.load())?.scid);
const signer = pageSigner(
  indexedDbMasterVault,
  masterSigner({ vault: indexedDbMasterVault, store, executor: ad4mExecutor, hosts: phoneHosts }),
  browserSigner({ vault: indexedDbBrowserKeyVault, store, executor: ad4mExecutor }),
);

/**
 * This browser holds no key: the person gets one in this window, under the name of the app that asked. The app's
 * request stays in this page's memory, and its window stays the opener, so they go straight back to it. A phone
 * creates an ID or brings one back; a computer is linked from the phone.
 */
async function onboard(app: RegisteredApp, again = false): Promise<void> {
  await resumeChange(stage, words);
  if (!again && (await holds({ master: indexedDbMasterVault, linked: indexedDbBrowserKeyVault })) !== 'nothing') return;
  if (!offersIdentityPages()) return new Promise((resolve) => void linkOn(stage, resolve));
  await arrive({
    stage,
    title: 'Sign in with your Coasys ID',
    text: 'There is none on this phone yet. After this you go back to the app.',
    create: (goOn, onRestore) => void createOn(stage, goOn, onRestore),
    restore: (goOn) => void restoreOn(stage, goOn),
    back: `Go on to ${app.name}`,
  });
}

/** Another tab removed the ID: nothing here can sign any more. The app hears it from its own closed window. */
const removed = () => screen.message('This ID was removed', 'Go back to the app and try again.');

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
  onboard: async (app: RegisteredApp, again?: boolean) => {
    await onboard(app, again);
    await followRemoval(removed);
  },
  lastHost: lastHost(window.localStorage),
  approved: approvedHosts(window.localStorage),
};
const redirect = window.opener ? undefined : requestFromQuery(window.location.search);
const nobody = () => screen.message('Open this from an app', 'Go back to the app and start there.');
if (window.top !== window) nobody();
else if (window.opener) startFrame({ ...deps, host: window.opener as Window });
else if (redirect) startFrame({ ...deps, redirect: { ...redirect, go: (url) => window.location.assign(url) } });
else nobody();
