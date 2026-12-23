import type { BackendConnector, BaseHost } from '@we/app-shell/shared';

import type { DeviceKeyPlugin } from './deviceKey';
import { phoneBaseHost } from './phoneBaseHost';
import { webBaseHost } from './webBaseHost';

/**
 * The browser's host: Coasys Connect, whose connector is `connect`.
 */
export function browserBaseHost(connect: BackendConnector): BaseHost {
  return webBaseHost({ connect });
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
