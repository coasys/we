import { getAd4mConnect } from '@coasys/connect';
import type { BackendConnector, BackendInitResult } from '@we/app-shell/shared';

import { backendFor } from './backendFor';
import { APP_ENDPOINTS, APP_ID } from './endpoints';

export const ad4mConnector: BackendConnector = {
  async initialize(ctx): Promise<BackendInitResult> {
    // `getAd4mConnect` is the advanced API: `core` comes back immediately, so listeners can be
    // attached before the user has finished authenticating, and the client comes back as a promise
    // that settles when they have.
    //
    // Both halves have to be awaited before anything is built over them. Passing the *promise* on
    // as the client is what made every port an object whose `.agent` and `.runtime` were undefined,
    // and reading `core.token` before the connection existed dropped the port/token/url that
    // embedded apps are handed. The first symptom was the whole app stopping on the boot screen
    // with no message, because the resulting TypeError landed in the session's own catch.
    const { core, client: connecting } = getAd4mConnect({
      // The identity site lists this app's origin in its build and answers only that origin. The
      // master key never reaches this page: the library opens the site's `/connect` as a popup (or
      // sends the page there when the popup is blocked), and the site answers with a one-time code.
      appId: APP_ID,
      authDomain: APP_ENDPOINTS.identityOrigin,
      capabilities: [{ with: { domain: '*', pointers: ['*'] }, can: ['*'] }],
    });

    // Resolves when the person has signed in in the identity site's popup and the executor has
    // redeemed the code — the popup is up until then, so this is where a web boot waits. The boot
    // screen is told, so it names the window and offers Start again rather than only spinning.
    ctx.waitingOnPerson?.('Coasys ID');
    try {
      return backendFor(await connecting, core, ctx);
    } finally {
      ctx.waitingOnPerson?.(null);
    }
  },
};
