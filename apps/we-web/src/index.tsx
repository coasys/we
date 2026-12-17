/* @refresh reload */

/*
  WE in a browser, and in the phone app (apps/we-mobile): the seed's app before a session first
  (`BaseBoot`), then WE's app in the same page once a connection is chosen.

  Which host it is decides what the app before a session can ask. Inside the phone app the `DeviceKey`
  plugin is there, so the identity is the phone's and a session is had with its device key from a host
  the person added in Settings (never through AD4M Connect); anywhere else it is a browser, which keeps
  no identity and connects through AD4M Connect. Which app
  it draws, if any, is the seed's (`WE_SEED`): a deployment whose app brings no `base` goes straight
  to the session. See "Before a session" in docs/architecture/apps-as-data.md.
*/

// First, so it is in place before anything that might reach for it. See the module's own note on
// why this cannot be written inline here.
import './platform/randomUuidPolyfill';
// Import global styles from app-shell
import '@we/app-shell/shared/index.scss';

import { writeGuestBootTarget } from '@we/app-shell/shared';
import { App, BaseBoot, PlatformProvider, registerHostChromeReserve } from '@we/app-shell/solid';
import weSeed from '@we/seed-file';
import { render } from 'solid-js/web';

import { chooseHost } from './platform/chooseBaseHost';
import { deviceKeyPlugin } from './platform/deviceKey';
import { createGuestConnector, hasStoredSession, parseGuestParams } from './platform/guestConnector';
import { webPlatform } from './platform/webPlatform';

// Detect a guest invite URL before anything renders.
// `/join/<spaceId>?host=<hostUrl>` → guest connector, auto-join after auth.
const guestTarget = parseGuestParams();

/*
  A guest link is for somebody who has no account, and it is only allowed to act like one for them.

  `connectAsGuest` writes the same localStorage keys every boot reads, so following it with a
  session already stored would swap that identity for a throwaway one — silently, from a link
  anybody can paste, with the original unreachable from inside the app afterwards. So an agent who
  already has a session keeps their own connector; the link then behaves as the ordinary share link
  does, taking them to the space's join gate to decide for themselves.
*/
const storedSession = hasStoredSession();

// The boot controller reads this to reach the target space once auth completes. Stored on the
// global rather than in a store because it must survive the entire provider tree mounting.
if (guestTarget) writeGuestBootTarget({ spaceId: guestTarget.spaceId, autoJoin: !storedSession });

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

if (guestTarget && !storedSession) {
  // A guest has nothing to be asked first: straight to the session.
  const guest = createGuestConnector(guestTarget.hostUrl);
  render(
    () => (
      <PlatformProvider seed={weSeed} platform={webPlatform} backend={guest}>
        <App />
      </PlatformProvider>
    ),
    root!,
  );
} else {
  const plugin = deviceKeyPlugin();
  /*
    `ad4m-connect` pins its settings button to the window's bottom-right corner (fixed, 34px at 10px
    in), and it is the only thing down there that no template declared. A floating panel knows
    nothing of it and resolves its bottom edge into the button's band, which is how a composer's send
    control ended up under the watermark. The corner is this host's own chrome, so the host publishes
    the reserve: the button's band plus a gap's worth of air around it. Only the full connector draws
    the button, which is the browser's: a guest connects headless, and the phone logs in with its
    key. Registered here rather than in `ad4mConnector`, which stays free of the Solid shell so it
    can be tested without a DOM.
  */
  if (!plugin) registerHostChromeReserve('ad4m-connect', { bottom: 54 });
  // AD4M Connect is loaded here, for a browser only: the phone's path never imports it.
  chooseHost({ plugin, webConnector: () => import('./platform/ad4mConnector').then((m) => m.ad4mConnector) }).then(
    (host) => render(() => <BaseBoot host={host} platform={webPlatform} seed={weSeed} />, root!),
    // The connector's chunk did not load (offline, a deploy in between): say so, and offer a reload.
    (error) => {
      console.error('[WE] Could not load the sign-in:', error);
      showLoadFailure(root);
    },
  );
}
