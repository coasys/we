/* @refresh reload */

/*
  WE in a browser, and in the phone app (apps/we-mobile): the seed's app before a session first
  (`BaseBoot`), then WE's app in the same page once a connection is chosen.

  Which host it is decides what the app before a session can ask. Inside the phone app the `DeviceKey`
  plugin is there, so the identity is the phone's and a session is had with its device key from a host
  the person added in Settings (never through Coasys Connect); anywhere else it is a browser, which keeps
  no identity and links itself through Coasys Connect, where the person's own key signs in. Which app
  it draws, if any, is the seed's (`WE_SEED`): a deployment whose app brings no `base` goes straight
  to the session. See "Before a session" in docs/architecture/apps-as-data.md.
*/

// First, so it is in place before anything that might reach for it. See the module's own note on
// why this cannot be written inline here.
import './platform/randomUuidPolyfill';
// Import global styles from app-shell
import '@we/app-shell/shared/index.scss';

import { parseGuestLink, writeGuestBootTarget } from '@we/app-shell/shared';
import { App, BaseBoot, PlatformProvider } from '@we/app-shell/solid';
import weSeed from '@we/seed-file';
import { render } from 'solid-js/web';

import { createSessionConnector, takeBootSession } from './platform/bootSession';
import { chooseHost } from './platform/chooseBaseHost';
import { deviceKeyPlugin } from './platform/deviceKey';
import { webPlatform } from './platform/webPlatform';

/*
  Two ways in, in this order.

  1. A host that embeds WE hands it a session (`window.__WE_AD4M_SESSION`, see `bootSession.ts`): the
     person is already signed in there.
  2. Otherwise the base app: the browser links itself through Coasys Connect (the frame on the auth
     domain, where the person's master key signs the login; the token stays in this page's memory).

  A tenant never signs in to a host with an email and a password: only with a key its key log names.
  The phone app's key login is the base app's (`phoneBaseHost`), not this entry's.
*/
const bootSession = takeBootSession();

// A guest invite link (`/join/<spaceId>?host=<hostUrl>`) makes no account: it names the space, and the
// person reaches its join gate once they are in. The boot controller reads this to open the space after
// auth. Stored on the global rather than in a store because it must survive the entire provider tree
// mounting.
const guestTarget = parseGuestLink(window.location.href);
if (guestTarget) writeGuestBootTarget({ spaceId: guestTarget.spaceId, autoJoin: false });

const root = document.getElementById('root');

/** Plain page for a start that could not finish, with a way to try again. */
function showLoadFailure(into: HTMLElement | null): void {
  const page = document.createElement('div');
  page.setAttribute('role', 'alert');
  page.style.cssText = 'font-family:system-ui,sans-serif;padding:24px;max-width:28rem;margin:auto';
  const text = document.createElement('p');
  text.textContent = 'Couldn’t load the sign-in. Check your connection and try again.';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = 'Try again';
  retry.addEventListener('click', () => location.reload());
  page.append(text, retry);
  (into ?? document.body).replaceChildren(page);
}

if (import.meta.env.DEV && !(root instanceof HTMLElement)) {
  console.error('Root element not found. Did you forget to add it to your index.html?');
}

if (bootSession) {
  // A host's session has nothing to be asked first: straight to the session.
  const connector = createSessionConnector(bootSession);
  render(
    () => (
      <PlatformProvider seed={weSeed} platform={webPlatform} backend={connector}>
        <App />
      </PlatformProvider>
    ),
    root!,
  );
} else {
  const plugin = deviceKeyPlugin();
  // Coasys Connect is loaded here, for a browser only: the phone's path never imports it.
  chooseHost({ plugin, webConnector: () => import('./platform/ad4mConnector').then((m) => m.ad4mConnector) }).then(
    (host) => render(() => <BaseBoot host={host} platform={webPlatform} seed={weSeed} />, root!),
    // The host did not start: say so, and offer a reload.
    (error) => {
      console.error('[WE] Could not load the sign-in:', error);
      showLoadFailure(root);
    },
  );
}
