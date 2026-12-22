/**
 * The browser's base host: a browser keeps no identity and runs no backend, so what it offers is the
 * hosts a person reached by their address, each signed in to with an email and a password. The base
 * app draws the choice and the sign-in; this host says which hosts there are, where the hosting index
 * is, and which connector carries the session once one is had.
 *
 * What is kept is WE's own (`hostSessions`, one storage key). The identity comes with the session;
 * Devices and Security are Settings' once it runs.
 */
import {
  addressHost,
  type BackendConnector,
  type BaseConnection,
  type BaseHost,
  createHostedSignIn,
  defaultHostingIndex,
  type HostedPort,
  type HostedSession,
  type HostSessions,
  parseHostAddress,
  problemWords,
  readHostDirectory,
} from '@we/app-shell/shared';

import { isUnreachable } from './deviceKeyConnector';
import { HostedUnreachable, SessionEnded } from './hostedConnector';

/** This browser, signed in with its own key through Connect, in this page. */
export const CONNECT_CONNECTION: BaseConnection = {
  id: 'connect:this-browser',
  kind: 'connect',
  label: 'This browser',
  detail: 'Sign in with one of your devices',
};

/**
 * A sign-in through this browser's key that ended before a session existed: the person cancelled,
 * the link code expired, or no device of theirs answered. The person goes back to the choice, with
 * the reason, and can try again.
 */
export class ConnectStopped extends Error {
  constructor(readonly cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = 'ConnectStopped';
  }
}

/** The id of a host's row: the address it was reached by. */
export const hostConnectionId = (address: string): string => `host:${address}`;

/** One host the person reached by its address, as a row of the choice. */
export function hostConnection(address: string, session: HostedSession | null): BaseConnection {
  const signedIn = session && !session.guest && session.address === address && session.email;
  return {
    id: hostConnectionId(address),
    kind: 'hosted',
    label: addressHost(address),
    detail: signedIn ? `Signed in as ${session.email}` : 'Sign in',
    address,
  };
}

/** A place a sign-in could not reach, told from one that refused. */
export function unreachable(error: unknown, online: () => boolean): boolean {
  return error instanceof HostedUnreachable || isUnreachable(error, online());
}

export interface WebBaseHostDeps {
  store: HostSessions;
  port: HostedPort;
  /** The connector that carries the kept session. */
  connector: BackendConnector;
  /** What a host answers with the index: the page's `fetch` and timers. */
  directory: Parameters<typeof readHostDirectory>[1];
  /** The connector that signs this page in with the browser's own key; absent where Connect is not set up. */
  connect?: BackendConnector;
  /** The hosting index's address. */
  index?: string;
  online?: () => boolean;
}

export function webBaseHost(deps: WebBaseHostDeps): BaseHost {
  const online = deps.online ?? (() => globalThis.navigator?.onLine ?? true);
  const { store } = deps;
  const signIn = createHostedSignIn(deps.port, store);
  return {
    kind: 'browser',
    hosted: {
      directory: () => readHostDirectory(deps.index ?? defaultHostingIndex(), deps.directory),
      addByAddress(typed) {
        const parsed = parseHostAddress(typed);
        if (parsed.problem) return Promise.reject(new Error(problemWords(parsed.problem, typed)));
        store.remember(parsed.address);
        return Promise.resolve(hostConnection(parsed.address, store.read().session));
      },
      signIn,
      needsSignIn: (connection) => {
        if (connection.kind === 'connect') return false;
        const { session } = store.read();
        return !session || session.guest === true || session.address !== connection.address;
      },
    },
    connections() {
      const { session, hosts } = store.read();
      const rows = hosts.map((address) => hostConnection(address, session));
      return Promise.resolve(deps.connect ? [CONNECT_CONNECTION, ...rows] : rows);
    },
    // A browser that kept a session has chosen: it goes on without being asked again. A guest
    // session is the link's own and is not a host the person chose.
    signedInTo() {
      const { session } = store.read();
      return session && !session.guest ? hostConnectionId(session.address) : null;
    },
    // Bound to the chosen host: if the kept session moved to another host (another tab signed in
    // elsewhere), initialization refuses instead of connecting to that other host.
    connector: (connection) =>
      connection?.kind === 'connect' && deps.connect
        ? Promise.resolve(deps.connect)
        : Promise.resolve({
            ...deps.connector,
            initialize: (...args: Parameters<BackendConnector['initialize']>) => {
              const { session } = store.read();
              if (connection?.address && session && session.address !== connection.address) {
                return Promise.reject(new SessionEnded(connection.address));
              }
              return deps.connector.initialize(...args);
            },
          }),
    // A sign-in the person stopped is not an outage, even when the browser went offline meanwhile.
    isUnreachable: (error) => !(error instanceof ConnectStopped) && unreachable(error, online),
    isRefused: (error) => error instanceof SessionEnded || error instanceof ConnectStopped,
    online,
  };
}
