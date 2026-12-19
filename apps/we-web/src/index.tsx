/* @refresh reload */

/*
  WE in a browser, and in the phone app (apps/we-mobile): the seed's app before a session first
  (`BaseBoot`), then WE's app in the same page once a connection is chosen.

  Which host it is decides what the app before a session can ask. Inside the phone app the `DeviceKey`
  plugin is there, so the identity is the phone's and a session is had with its device key from a host
  the person added in Settings (never through Coasys Connect); anywhere else it is a browser, which keeps
  no identity and either links itself through Coasys Connect or signs in to a host by its address with
  an email and a password. Which app
  it draws, if any, is the seed's (`WE_SEED`): a deployment whose app brings no `base` goes straight
  to the session. See "Before a session" in docs/architecture/apps-as-data.md.
*/

// First, so it is in place before anything that might reach for it. See the module's own note on
// why this cannot be written inline here.
import './platform/randomUuidPolyfill';
// Import global styles from app-shell
import '@we/app-shell/shared/index.scss';

import { writeGuestBootTarget } from '@we/app-shell/shared';
import { App, BaseBoot, PlatformProvider } from '@we/app-shell/solid';
import weSeed from '@we/seed-file';
import { render } from 'solid-js/web';

import { createSessionConnector, takeBootSession } from './platform/bootSession';
import { chooseHost } from './platform/chooseBaseHost';
import { deviceKeyPlugin } from './platform/deviceKey';
import { createGuestConnector, hasStoredSession, parseGuestParams, storedGuestHost } from './platform/guestConnector';
import { webPlatform } from './platform/webPlatform';

// Detect a guest invite URL before anything renders.
// `/join/<spaceId>?host=<hostUrl>` → guest connector, auto-join after auth.
const guestTarget = parseGuestParams();

/*
  Three ways in, in this order.

  1. A host that embeds WE hands it a session (`window.__WE_AD4M_SESSION`, see `bootSession.ts`), or
     this browser holds the person's own session on a host: they are already signed in there, and a
     guest link in the same page does not replace it — it takes them to the space's join gate, as an
     ordinary share link does. (A throwaway guest would swap that identity for one made by a link
     anybody can paste.)
  2. A guest link, or a tab that came in by one and was reloaded: the guest connector, with an
     account made for the link. A guest link is for somebody who has no account.
  3. Otherwise the base app: the browser links itself through Coasys Connect (the frame on the auth
     domain, where the person picks one of their own devices; the token stays in this page's memory)
     or signs in to a host by its address.

  The phone app's key login is the base app's (`phoneBaseHost`), not this entry's.
*/
const bootSession = takeBootSession();
const keepsSession = bootSession !== null || hasStoredSession();
const guestHost = keepsSession ? null : (guestTarget?.hostUrl ?? storedGuestHost());

// The boot controller reads this to reach the target space once auth completes. Stored on the
// global rather than in a store because it must survive the entire provider tree mounting.
if (guestTarget) writeGuestBootTarget({ spaceId: guestTarget.spaceId, autoJoin: !keepsSession });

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

if (bootSession || guestHost) {
  // A host's session or a guest has nothing to be asked first: straight to the session.
  const connector = bootSession ? createSessionConnector(bootSession) : createGuestConnector(guestHost!);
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
