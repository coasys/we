/**
 * The browser's base host: a browser keeps no identity, no key and no backend, so it offers one place:
 * Coasys Connect. The person links this browser in the Connect frame on the auth domain, where the
 * master key signs the login and the person picks one of their own devices; the session is that
 * device's, and its token stays in this page's memory.
 *
 * A browser does not sign in to a host by an email and a password, and keeps no list of hosts: a
 * tenant signs in only with a key its key log names. Devices and Security are Settings' once a session
 * runs.
 */
import type { BackendConnector, BaseConnection, BaseHost } from '@we/app-shell/shared';

import { isUnreachable } from './deviceKeyConnector';

/** Coasys Connect's frame: the one place a browser signs in to. */
export const CONNECT: BaseConnection = {
  id: 'connect',
  kind: 'connect',
  label: 'Link this browser',
  detail: 'Always available. You sign in with one of your own devices.',
};

export interface WebBaseHostDeps {
  /** The connector for Coasys Connect. */
  connect: BackendConnector;
  online?: () => boolean;
}

export function webBaseHost(deps: WebBaseHostDeps): BaseHost {
  const online = deps.online ?? (() => globalThis.navigator?.onLine ?? true);
  return {
    kind: 'browser',
    connections: () => Promise.resolve([CONNECT]),
    connector: () => Promise.resolve(deps.connect),
    isUnreachable: (error) => isUnreachable(error, online()),
    online,
  };
}
