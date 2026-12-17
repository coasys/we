import type { BaseHost } from '@we/app-shell/shared';
import { createHostSessions } from '@we/app-shell/shared';

import { browserIdentitySource, linkedBrowserHost } from './browserBaseHost';
import { isPhonePlugin } from './browserDeviceKey';
import type { LinkedDeviceKey } from './deviceKey';
import { createHostedConnector } from './hostedConnector';
import { createHostedPort } from './hostedPort';
import { phoneBaseHost } from './phoneBaseHost';
import { webBaseHost } from './webBaseHost';
import { webPlatform } from './webPlatform';

/**
 * The browser's host that signs in with an email and a password, over this page's storage, `fetch`
 * and timers. This is the host of a browser that is not linked.
 *
 * Its connector reads the session the base app's sign-in kept (`hostedConnector`), so the one module
 * is all a browser loads to reach a host. `key` is the browser's device key where it has one: the
 * first run then offers to link this browser.
 */
export function browserBaseHost(key: LinkedDeviceKey | null = null): BaseHost {
  const store = createHostSessions(webPlatform.storage);
  return webBaseHost({
    store,
    port: createHostedPort(),
    connector: createHostedConnector({ store }),
    directory: { fetch: (input, init) => fetch(input, init), timers: webPlatform.timers },
    identity: browserIdentitySource(key),
  });
}

/** Whether a browser's device key belongs to an identity: it was linked, and not removed since. */
export async function isLinked(key: LinkedDeviceKey): Promise<boolean> {
  try {
    const status = await key.identityStatus();
    return Boolean(status.did) && status.revoked === null;
  } catch {
    // No identity (or no keys) is an unlinked browser, as is a store that cannot be read right now.
    return false;
  }
}

/**
 * The host this page runs on, by the device key it has:
 * - the phone's, where the phone's plugin answers (inside the phone app);
 * - a linked browser's, which signs in to hosts with its key;
 * - the email browser's otherwise, with the offer to link this browser when it can keep a key.
 */
export async function chooseHost(parts: { plugin: LinkedDeviceKey | null }): Promise<BaseHost> {
  const { plugin } = parts;
  if (plugin && isPhonePlugin(plugin)) return phoneBaseHost({ plugin });
  if (plugin && (await isLinked(plugin))) return linkedBrowserHost({ plugin });
  return browserBaseHost(plugin);
}
