import type { BackendConnector, BaseHost } from '@we/app-shell/shared';
import { createHostSessions } from '@we/app-shell/shared';

import type { DeviceKeyPlugin } from './deviceKey';
import { createHostedConnector } from './hostedConnector';
import { createHostedPort } from './hostedPort';
import { phoneBaseHost } from './phoneBaseHost';
import { webBaseHost } from './webBaseHost';
import { webPlatform } from './webPlatform';

/**
 * The browser's host, over this page's storage, `fetch` and timers.
 *
 * Its hosted connector reads the session the base app's sign-in kept (`hostedConnector`); `connect`
 * is the one for Coasys Connect.
 */
export function browserBaseHost(connect: BackendConnector): BaseHost {
  const store = createHostSessions(webPlatform.storage);
  return webBaseHost({
    store,
    port: createHostedPort(),
    connect,
    connector: createHostedConnector({ store }),
    directory: { fetch: (input, init) => fetch(input, init), timers: webPlatform.timers },
  });
}

/**
 * The host this page runs on: the phone's, where the `DeviceKey` plugin answers (inside the phone
 * app), and the browser's everywhere else.
 *
 * The browser's Coasys Connect connector is asked for only when the browser's host is the one chosen.
 * The phone never calls `webConnector`, so nothing on its path loads Coasys Connect (the connector
 * module, which imports the whole connect UI, is a chunk of its own the phone does not fetch).
 */
export async function chooseHost(parts: {
  plugin: DeviceKeyPlugin | null;
  webConnector: () => Promise<BackendConnector>;
}): Promise<BaseHost> {
  return parts.plugin ? phoneBaseHost({ plugin: parts.plugin }) : browserBaseHost(await parts.webConnector());
}
