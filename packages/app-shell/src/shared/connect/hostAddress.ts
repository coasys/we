/**
 * The address of a host a person types or pastes (from an invite link, or into "Add a host by address").
 *
 * One normalised form: `https` (plain `http` only for this computer), no executor path, no query, no
 * credentials. This module never decides whether a host can be reached, only whether what was typed is an
 * address WE would take.
 *
 * Neutral: no network and no clock.
 */

/** Why an address was not taken, for the words a person reads. */
export type AddressProblem = 'empty' | 'not-an-address' | 'no-tls';

/** What each address problem says, for the person who typed the address. */
export function addressProblemWords(problem: AddressProblem): string {
  switch (problem) {
    case 'empty':
      return 'Enter a host address.';
    case 'not-an-address':
      return "That doesn't look like an address.";
    case 'no-tls':
      return 'Use an address that starts with https://.';
  }
}

export type ParsedAddress = { address: string; problem?: undefined } | { address?: undefined; problem: AddressProblem };

/** The path suffixes an executor's address carries that are not part of where it lives. */
const EXECUTOR_PATHS = /\/(graphql|api\/v1\/ws)\/*$/i;

function isLoopback(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127\.\d+\.\d+\.\d+$/.test(h);
}

/**
 * The address of an executor from what a person typed, or why it is not one.
 *
 * "host.example", "https://host.example/" and "wss://host.example/graphql" are all
 * "https://host.example". Over the network a host is reached with TLS only (`https`, `wss`); plain
 * `http` is taken only for this computer itself (`localhost`, `127.x`, `::1`), where nothing on the
 * way can read it. A path stays (a host behind a reverse proxy lives under one); a query, a fragment
 * and credentials do not.
 */
export function parseHostAddress(input: string): ParsedAddress {
  const typed = input.trim();
  if (!typed) return { problem: 'empty' };
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `${bareScheme(typed)}${typed}`);
  } catch {
    return { problem: 'not-an-address' };
  }
  // 253 characters is the longest name DNS allows. A longer one is never a real host, and it can hide
  // its registrable domain behind a trusted-looking start.
  if (!url.hostname || url.hostname.length > 253 || url.username || url.password) return { problem: 'not-an-address' };
  let secure: boolean;
  if (url.protocol === 'https:' || url.protocol === 'wss:') secure = true;
  else if (url.protocol === 'http:' || url.protocol === 'ws:') secure = false;
  else return { problem: 'not-an-address' };
  if (!secure && !isLoopback(url.hostname)) return { problem: 'no-tls' };
  const path = url.pathname.replace(EXECUTOR_PATHS, '').replace(/\/+$/, '');
  return { address: `${secure ? 'https' : 'http'}://${url.host}${path}` };
}

/** What a bare address gets in front of it: `https`, but a name that is this computer's stays plain. */
function bareScheme(typed: string): string {
  const host = typed.split(/[/?#]/)[0]?.replace(/:\d+$/, '') ?? '';
  return isLoopback(host) ? 'http://' : 'https://';
}

/** The host part of an address, for a host with no name. */
export function addressHost(address: string): string {
  try {
    const url = new URL(address);
    return url.host + url.pathname.replace(/\/+$/, '');
  } catch {
    return address;
  }
}
