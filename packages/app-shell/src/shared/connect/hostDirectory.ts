/**
 * The hosts a person can pick from, and the address of one they type.
 *
 * The list is the hosting index's (`GET {index}/hosts`; the index the seed names for the build's universe,
 * `defaultHostingIndex()`). It is a public read: it
 * needs no backend and no identity, so a person with nothing connected yet can read it. When the index
 * does not answer, the list says so ({@link HostDirectory} `offline`) and the address a person types
 * still works: this module never decides whether a host can be reached, only what to show of it.
 *
 * The ordering and the address reader follow WE #455's `hostIndex.ts` (the index's own hosts first, then by
 * name; one normalised form of an address), over the beta's index instead of the platform API.
 *
 * Neutral: the network and the clock are passed in (`fetch`, `timers`), like the stores'.
 */
import { hostingIndexUnit } from '../hosting/universe';
import type { PlatformTimers } from '../platform/port';

/** One rate a host charges, in the index's unit (the seed's `hostingIndexUnit`). */
export interface DirectoryRate {
  description: string;
  price: number;
}

/** A host the index lists, as the connection choice draws it. */
export interface DirectoryHost {
  /** The index's id for it. */
  id: string;
  /** What the list calls it: its name, or, with none, the host part of its address. */
  label: string;
  /** The index gave it a name. */
  named: boolean;
  description: string;
  location: string;
  /** Where it is reached: `https://host.example:12001`, in the form {@link parseHostAddress} gives. */
  address: string;
  /** An absolute `http(s)` image URL, when the host has one. */
  imageUrl?: string;
  /** "Free", "From 0.5 HF" (in the index's unit), or empty when the host lists no rates. */
  price: string;
  /** Every listed rate is zero. */
  free: boolean;
  /** The address is on a private network: it can be reached from there only. */
  privateNetwork: boolean;
  /** Run by whoever runs the index (its `runByCoasys`): listed first. */
  featured: boolean;
  computeSpecs?: string;
  aiModels: string[];
  rates: DirectoryRate[];
}

/** What reading the index gave: the hosts, or that it did not answer. */
export type HostDirectory = { state: 'listed'; hosts: DirectoryHost[] } | { state: 'offline' };

/** What {@link readHostDirectory} reaches with. */
export interface DirectoryDeps {
  fetch: typeof fetch;
  timers: Pick<PlatformTimers, 'setTimeout' | 'clearTimeout'>;
  /** How long the index has to answer. */
  timeoutMs?: number;
}

export const DIRECTORY_TIMEOUT_MS = 8000;

type Raw = Record<string, unknown>;
const record = (value: unknown): Raw =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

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

/** Whether an address can be reached from a private network only (a LAN, a tailnet, this computer). */
export function isPrivateAddress(address: string): boolean {
  let host: string;
  try {
    host = new URL(address).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return false;
  }
  if (isLoopback(host)) return true;
  if (!host.includes('.') && !host.includes(':')) return true;
  if (/\.(local|lan|internal|home|ts\.net)$/.test(host)) return true;
  const ipv4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host)?.slice(1).map(Number);
  if (ipv4) {
    const [a = 0, b = 0] = ipv4;
    return (
      a === 0 ||
      a === 10 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  return host.includes(':') && /^(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(host);
}

/** A price as a person reads it, in `unit`: "0.5 HF", or "0.5" with no unit. */
export function formatIndexPrice(amount: number, unit: string): string {
  const rounded = Number(amount.toFixed(4));
  return unit ? `${rounded} ${unit}` : String(rounded);
}

/** What the rates come to, in one line: "Free", "From 0.01 HF", or empty with none listed. */
export function priceLine(rates: DirectoryRate[], unit: string): string {
  if (rates.length === 0) return '';
  const paid = rates.map((r) => r.price).filter((p) => p > 0);
  if (paid.length === 0) return 'Free';
  return `From ${formatIndexPrice(Math.min(...paid), unit)}`;
}

function absoluteImage(value: string, index: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, `${index.replace(/\/+$/, '')}/`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** One entry of the index's list; `null` for one with no address a person could reach. */
export function readDirectoryHost(value: unknown, index: string): DirectoryHost | null {
  const raw = record(value);
  const parsed = parseHostAddress(text(raw.url));
  const id = text(raw.id);
  if (!parsed.address || !id) return null;
  const name = text(raw.name);
  const rates = (Array.isArray(raw.rates) ? raw.rates : []).map((item): DirectoryRate => {
    const rate = record(item);
    return { description: text(rate.description), price: typeof rate.priceInHOT === 'number' ? rate.priceInHOT : 0 };
  });
  const imageUrl = absoluteImage(text(raw.profilePicUrl), index);
  const specs = text(raw.computeSpecs);
  return {
    id,
    label: name || addressHost(parsed.address),
    named: name !== '',
    description: text(raw.description),
    location: text(raw.location),
    address: parsed.address,
    ...(imageUrl ? { imageUrl } : {}),
    price: priceLine(rates, hostingIndexUnit()),
    free: rates.length > 0 && rates.every((r) => r.price <= 0),
    privateNetwork: isPrivateAddress(parsed.address),
    featured: raw.runByCoasys === true,
    ...(specs ? { computeSpecs: specs } : {}),
    aiModels: (Array.isArray(raw.aiModels) ? raw.aiModels : []).flatMap((m) => (typeof m === 'string' && m ? [m] : [])),
    rates,
  };
}

/** The line under a listed host's name: where it is, what it costs, and that only a private network reaches it. */
export function hostDetail(host: Pick<DirectoryHost, 'location' | 'price' | 'privateNetwork'>): string {
  return [host.location, host.price, host.privateNetwork ? 'Private network only' : '']
    .filter((p) => p !== '')
    .join(' · ');
}

/** The index's own hosts first, then named hosts by name, then the ones with no name by address. */
export function orderHosts(hosts: DirectoryHost[]): DirectoryHost[] {
  return [...hosts].sort(
    (a, b) =>
      Number(b.featured) - Number(a.featured) ||
      Number(b.named) - Number(a.named) ||
      a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }),
  );
}

/**
 * Reads the index's list. Never rejects: an index that does not answer in time, answers with an
 * error, or answers something that is not a list is `offline`, and the address a person types is still
 * the way in.
 */
export async function readHostDirectory(index: string | null, deps: DirectoryDeps): Promise<HostDirectory> {
  // An app that names no index lists nobody; a host typed by its address still works.
  if (!index) return { state: 'listed', hosts: [] };
  const base = index.replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = deps.timers.setTimeout(() => controller.abort(), deps.timeoutMs ?? DIRECTORY_TIMEOUT_MS);
  try {
    const response = await deps.fetch(`${base}/hosts`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) return { state: 'offline' };
    const body: unknown = await response.json();
    if (!Array.isArray(body)) return { state: 'offline' };
    return { state: 'listed', hosts: orderHosts(body.flatMap((item) => readDirectoryHost(item, base) ?? [])) };
  } catch {
    return { state: 'offline' };
  } finally {
    deps.timers.clearTimeout(timer);
  }
}
