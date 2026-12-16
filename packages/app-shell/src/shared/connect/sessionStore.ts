/**
 * What WE keeps of the hosts a person signed in to: the hosts used before, and the session on the one
 * in use. One storage key, WE's own; nothing of another app's keys is read, and nothing is migrated.
 *
 * The session is the host's token, so it is kept where the app's storage is (this device). A password
 * is never kept: signing in sends it and forgets it. The one exception is a guest link's throwaway
 * account, which the link made with a random secret so the same guest can be signed in again.
 */
import type { PlatformStorage } from '../platform/port';

export const SESSION_KEY = 'we.hosted.session';

/** What a host said of itself and the account when the person signed in, kept to draw the app's chrome. */
export interface StoredHostInfo {
  name?: string;
}

/** A session on a host. */
export interface HostedSession {
  /** The host's address, as {@link parseHostAddress} gives it. */
  address: string;
  token: string;
  email: string;
  /** A guest account made by a guest link: it is not offered again as "a host used before". */
  guest?: boolean;
  /** A guest account's random secret, to sign it in again when the host ends its session. */
  guestSecret?: string;
  host?: StoredHostInfo;
}

export interface SessionState {
  session: HostedSession | null;
  /** The hosts used before, most recent first. */
  hosts: string[];
}

const EMPTY: SessionState = { session: null, hosts: [] };

const MAX_HOSTS = 20;

function readSession(value: unknown): HostedSession | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.address !== 'string' || typeof v.token !== 'string' || !v.address || !v.token) return null;
  const host = v.host && typeof v.host === 'object' ? (v.host as Record<string, unknown>) : null;
  return {
    address: v.address,
    token: v.token,
    email: typeof v.email === 'string' ? v.email : '',
    ...(v.guest === true ? { guest: true } : {}),
    ...(v.guest === true && typeof v.guestSecret === 'string' && v.guestSecret ? { guestSecret: v.guestSecret } : {}),
    ...(host && typeof host.name === 'string' && host.name ? { host: { name: host.name } } : {}),
  };
}

export interface SessionStore {
  read(): SessionState;
  /** Keeps a session and lists its host as used (a guest's is not listed). */
  save(session: HostedSession): void;
  /** Ends the session; the hosts used before stay. */
  clearSession(): void;
  /** Lists a host as used, with no session. */
  remember(address: string): void;
  forget(address: string): void;
}

export function createSessionStore(storage: PlatformStorage): SessionStore {
  const read = (): SessionState => {
    let raw: string | null;
    try {
      raw = storage.getItem(SESSION_KEY);
    } catch {
      return EMPTY;
    }
    if (!raw) return EMPTY;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) return EMPTY;
      const hosts = Array.isArray(parsed.hosts)
        ? parsed.hosts.filter((h): h is string => typeof h === 'string' && h !== '')
        : [];
      return { session: readSession(parsed.session), hosts };
    } catch {
      return EMPTY;
    }
  };
  const write = (state: SessionState) => {
    try {
      storage.setItem(SESSION_KEY, JSON.stringify({ v: 1, ...state }));
    } catch {
      // A full or blocked storage: the session lasts until the page does.
    }
  };
  const listed = (hosts: string[], address: string) =>
    [address, ...hosts.filter((h) => h !== address)].slice(0, MAX_HOSTS);
  return {
    read,
    save(session) {
      const state = read();
      write({ session, hosts: session.guest ? state.hosts : listed(state.hosts, session.address) });
    },
    clearSession() {
      write({ session: null, hosts: read().hosts });
    },
    remember(address) {
      const state = read();
      write({ session: state.session, hosts: listed(state.hosts, address) });
    },
    forget(address) {
      const state = read();
      write({
        session: state.session?.address === address ? null : state.session,
        hosts: state.hosts.filter((h) => h !== address),
      });
    },
  };
}
