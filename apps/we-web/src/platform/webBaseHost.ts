/**
 * The browser's base host: a browser keeps no identity and runs no backend, so what it offers is two
 * kinds of place.
 *
 * - Coasys Connect: the person links this browser (or signs in with the key it holds) in the Connect
 *   frame on the auth domain and picks one of their own devices there; the session is that device's,
 *   and its token stays in this page's memory.
 * - The hosts a person reached by their address, each signed in to with an email and a password. The
 *   base app draws the choice and the sign-in; this host says which hosts there are, where the hosting
 *   index is, and which connector carries the session once one is had.
 *
 * What is kept of a host is WE's own (`hostSessions`, one storage key). Devices and Security are
 * Settings' once a session runs.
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

/** Coasys Connect's frame: always offered, and the one place that is not a host's address. */
export const CONNECT: BaseConnection = {
  id: 'connect',
  kind: 'connect',
  label: 'Link this browser',
  detail: 'Always available. You sign in with one of your own devices.',
};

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
  /** The connector for Coasys Connect. */
  connect: BackendConnector;
  /** The connector that carries the kept session on a host. */
  connector: BackendConnector;
  /** What a host answers with the index: the page's `fetch` and timers. */
  directory: Parameters<typeof readHostDirectory>[1];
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
      // Connect signs in inside its own frame: only a host's row asks for an email and a password.
      needsSignIn: (connection) => {
        if (connection.kind !== 'hosted') return false;
        const { session } = store.read();
        return !session || session.guest === true || session.address !== connection.address;
      },
    },
    connections() {
      const { session, hosts } = store.read();
      return Promise.resolve([CONNECT, ...hosts.map((address) => hostConnection(address, session))]);
    },
    // A browser that kept a session on a host has chosen: it goes on without being asked again. A
    // guest session is the link's own and is not a host the person chose. Connect keeps nothing in
    // storage, so it is never resumed from here.
    signedInTo() {
      const { session } = store.read();
      return session && !session.guest ? hostConnectionId(session.address) : null;
    },
    connector: (connection) => {
      if (connection?.kind === 'connect') return Promise.resolve(deps.connect);
      // Bound to the chosen host: if the kept session moved to another host (another tab signed in
      // elsewhere), initialization refuses instead of connecting to that other host.
      return Promise.resolve({
        ...deps.connector,
        initialize: (...args: Parameters<BackendConnector['initialize']>) => {
          const { session } = store.read();
          if (connection?.address && session && session.address !== connection.address) {
            return Promise.reject(new SessionEnded(connection.address));
          }
          return deps.connector.initialize(...args);
        },
      });
    },
    isUnreachable: (error) => unreachable(error, online),
    isRefused: (error) => error instanceof SessionEnded,
    online,
  };
}
