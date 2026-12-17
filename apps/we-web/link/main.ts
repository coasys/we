/**
 * The browser's link page, `/link/`: the shared identity window over this browser's device key (see
 * `./transport.ts`). WE opens it from the first run and from Settings to link this browser to an
 * identity made in the Coasys app, and it goes back to WE (`?back=`) when the person is done or
 * leaves. Its own page, built apart from WE's, so no template, module or store code runs beside
 * the screens that join an identity.
 */
import { runIdentityWindow } from '@we/identity-window';
import { backPath } from '@we/identity-window/back';

import { buildIdentityStore, createLinkedDeviceKey } from '../src/platform/browserDeviceKey';
import { JOIN_DECLINED_KEY } from '../src/platform/keyHost';
import { canScan, scanWithCamera } from './camera';
import { browserTransport } from './transport';

const back = backPath(location.search, location.origin);

async function main(): Promise<void> {
  // The key is this browser's own, never the phone's: this page is only ever a browser's.
  const key = await createLinkedDeviceKey({ native: () => null });
  if (!key || !new URLSearchParams(location.search).has('join')) {
    location.replace(back);
    return;
  }
  const transport = browserTransport({
    key,
    ...(canScan(globalThis) ? { scan: scanWithCamera } : {}),
    leave(outcome) {
      // "Not now": WE's own sign-in, until the person asks to link again.
      if (outcome === 'cancelled') {
        try {
          localStorage.setItem(JOIN_DECLINED_KEY, String(Date.now()));
        } catch {
          // No storage: WE asks again next time, which is no harm.
        }
      }
      location.replace(back);
    },
  });
  runIdentityWindow(transport);
  addEventListener('pagehide', () => {
    document.body.replaceChildren();
    void transport.gone();
  });
  // The same page brought back from the back-forward cache is empty, and its flow is over.
  addEventListener('pageshow', (event) => {
    if (event.persisted) location.replace(back);
  });
}

if (buildIdentityStore()) void main();
else location.replace(back);
