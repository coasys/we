import type { BaseHost } from '@we/app-shell/shared';
import { createSessionStore } from '@we/app-shell/shared';

import type { DeviceKeyPlugin } from './deviceKey';
import { createHostedConnector } from './hostedConnector';
import { createHostedPort } from './hostedPort';
import { phoneBaseHost } from './phoneBaseHost';
import { webBaseHost } from './webBaseHost';
import { webPlatform } from './webPlatform';

/**
 * The browser's host, over this page's storage, `fetch` and timers.
 *
 * Its connector reads the session the base app's sign-in kept (`hostedConnector`), so the one module
 * is all a browser loads to reach a host.
 */
export function browserBaseHost(): BaseHost {
  const store = createSessionStore(webPlatform.storage);
  return webBaseHost({
    store,
    port: createHostedPort(),
    connector: createHostedConnector({ store }),
    directory: { fetch: (input, init) => fetch(input, init), timers: webPlatform.timers },
  });
}

/**
 * The host this page runs on: the phone's, where the `DeviceKey` plugin answers (inside the phone
 * app), and the browser's everywhere else.
 */
export function chooseHost(parts: { plugin: DeviceKeyPlugin | null }): Promise<BaseHost> {
  return Promise.resolve(parts.plugin ? phoneBaseHost({ plugin: parts.plugin }) : browserBaseHost());
}
