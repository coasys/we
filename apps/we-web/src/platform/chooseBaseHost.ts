import type { BackendConnector, BaseHost } from '@we/app-shell/shared';
import { createHostSessions } from '@we/app-shell/shared';

import { connectConfig } from '../connect/config';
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
export function browserBaseHost(connect?: BackendConnector): BaseHost {
  const store = createHostSessions(webPlatform.storage);
  return webBaseHost({
    store,
    port: createHostedPort(),
    connector: createHostedConnector({ store }),
    ...(connect ? { connect } : {}),
    directory: { fetch: (input, init) => fetch(input, init), timers: webPlatform.timers },
  });
}

/**
 * The host this page runs on: the phone's, where the `DeviceKey` plugin answers (inside the phone
 * app), and the browser's everywhere else.
 */
export async function chooseHost(parts: { plugin: DeviceKeyPlugin | null }): Promise<BaseHost> {
  if (parts.plugin) return phoneBaseHost({ plugin: parts.plugin });
  // Connect loads only where the build has an identity store and a browser: its code and the
  // identity core's WebAssembly are not part of a start that will not use them.
  const config = connectConfig();
  if (!config) return browserBaseHost();
  const { createConnectConnector } = await import('../connect/connectConnector');
  return browserBaseHost(createConnectConnector({ config }));
}
