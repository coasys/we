/**
 * HTTP client for the Unyt hosting index (coasys/adam-executor-index).
 * Mirrors ad4m `cli/src/unyt.rs` IndexClient (origin/dev). Holds no state:
 * passwords and auth tokens are passed per call and never persisted here.
 */

import type { HostingEndpoint } from '@we/backend-shared';

import { BUILD_NETWORK, hostingIndexOf } from './network';

/** The hosting index the seed names for this build's network, or null when it names none (`hosting/network.ts`). */
export function defaultHostingIndex(): string | null {
  return hostingIndexOf(BUILD_NETWORK);
}

/** What a call says when the app names no hosting index. */
export const NO_HOSTING_INDEX = 'This app names no hosting index, so this computer cannot be listed.';

/** Beta terms as served by `GET /terms`. The exact text is index-owned; show it verbatim. */
export interface BetaTerms {
  version: string;
  text: string;
}

/** Answer of register/login. `authToken` is a bearer token: keep it in memory only. */
export interface HostSession {
  index: string;
  hostId: string;
  authToken: string;
  email: string;
}

/** `GET /hosts/me`. `emailVerified` is true only for a literal JSON `true` (fail closed, like the CLI). */
export interface HostStatus {
  emailVerified: boolean;
  [key: string]: unknown;
}

/** True when the index refused a proof because the host email is unverified (400 "Email must be verified"). */
export function isEmailUnverifiedError(error: unknown): boolean {
  return (
    error instanceof HostingIndexError &&
    (error.status === 400 || error.status === 403) &&
    (error.code === 'reverify_required' ||
      /email must be verified|email.*not verified|verify.*email/i.test(error.reason ?? error.message))
  );
}

/** `POST /hosts/:id/request-membrane-proof`; guaranteed to carry roles.alliance.membrane_proof. */
export interface MembraneProofAnswer {
  roles: { alliance: { membrane_proof: string; [key: string]: unknown }; [key: string]: unknown };
  [key: string]: unknown;
}

export type SessionAuth = Pick<HostSession, 'hostId' | 'authToken'>;

export class HostingIndexError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly reason?: string,
  ) {
    super(message);
    this.name = 'HostingIndexError';
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function isLoopback(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  return h === 'localhost' || h === '::1' || /^127\./.test(h);
}

/** Same rules as the CLI: https, or http only on loopback; no credentials/query/fragment. */
export function validateIndexUrl(base: string): string {
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new Error('invalid hosting index URL');
  }
  const ok =
    (url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback(url.hostname))) &&
    url.hostname !== '' &&
    url.username === '' &&
    url.password === '' &&
    url.search === '' &&
    url.hash === '';
  if (!ok) throw new Error(`hosting index URL must be https (http only on loopback): ${base}`);
  return url.toString().replace(/\/+$/, '');
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

async function jsonOrError(res: Response, what: string, path: string): Promise<unknown> {
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (res.ok) return body;
  const data = record(body);
  const code = typeof data.code === 'string' ? data.code : undefined;
  const statusText = code ? `${res.status} (${code})` : String(res.status);
  const err = typeof data.error === 'string' ? data.error : undefined;
  const routeMissing = res.status === 404 && (err === undefined || err.trim().toLowerCase() === 'not found');
  const hint = routeMissing ? ` — the hosting index has no ${path}: is it an older version?` : '';
  let message: string;
  if (err !== undefined) message = `${what}: index answered ${statusText}: ${err}${hint}`;
  else if (body !== null)
    message = `${what}: index answered ${statusText}: ${JSON.stringify(body).slice(0, 300)}${hint}`;
  else {
    const snippet = (text.trim().split('\n')[0] ?? '').slice(0, 120);
    if (res.status === 404) message = `${what}: the hosting index has no ${path} (404) — is it an older version?`;
    else if (!snippet)
      message = `${what}: index answered ${statusText} with an empty body — is it an older version or behind a proxy?`;
    else if (snippet.includes('<'))
      message = `${what}: index answered ${statusText} with an HTML error page — is it an older version or behind a proxy?`;
    else message = `${what}: index answered ${statusText}: ${snippet}`;
  }
  throw new HostingIndexError(message, res.status, code, err ?? (body !== null ? JSON.stringify(body) : text));
}

export interface HostingIndexClientOptions {
  baseUrl?: string;
  fetch?: FetchLike;
}

export class HostingIndexClient {
  readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(opts: HostingIndexClientOptions = {}) {
    // Read when the client is made, checked when it is used: an app with no index still starts, and
    // only a call to the index says there is none.
    const base = opts.baseUrl ?? defaultHostingIndex();
    this.baseUrl = base ? validateIndexUrl(base) : '';
    const f = opts.fetch ?? globalThis.fetch;
    if (!f) throw new Error('no fetch implementation available');
    this.fetchImpl = (input, init) => f(input, init);
  }

  /** The address of `path` on the index; throws when the app names none. */
  private at(path: string): string {
    if (!this.baseUrl) throw new Error(NO_HOSTING_INDEX);
    return this.baseUrl + path;
  }

  private async call(
    method: string,
    path: string,
    what: string,
    opts: { token?: string; body?: unknown } = {},
  ): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    return this.fetchImpl(this.at(path), {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    }).catch((error: unknown) => {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'))
        throw new Error(`${what}: index request timed out. Try again.`);
      throw new Error(`${what}: could not reach the hosting index. Check your connection and the index CORS policy.`);
    });
  }

  /** `GET /terms`. Fails closed: no signup without non-empty terms. */
  async terms(): Promise<BetaTerms> {
    const body = record(await jsonOrError(await this.call('GET', '/terms', 'beta terms'), 'beta terms', '/terms'));
    if (!body || typeof body.version !== 'string' || typeof body.text !== 'string')
      throw new Error('invalid beta terms');
    if (!body.version.trim() || !body.text.trim()) throw new Error('index returned empty beta terms');
    return { version: body.version, text: body.text };
  }

  private session(answer: unknown, email: string): HostSession {
    const body = record(answer);
    if (typeof body.hostId !== 'string' || !body.hostId) throw new Error('index answer has no hostId');
    if (typeof body.authToken !== 'string' || !body.authToken) throw new Error('index answer has no authToken');
    return { index: this.baseUrl, hostId: body.hostId, authToken: body.authToken, email };
  }

  /** `POST /hosts/register {email,password,acceptTerms:true,termsVersion}`. 409 = email already registered. */
  async signup(email: string, password: string, accepted: BetaTerms): Promise<HostSession> {
    const path = '/hosts/register';
    const res = await this.call('POST', path, 'register', {
      body: { email, password, acceptTerms: true, termsVersion: accepted.version },
    });
    return this.session(await jsonOrError(res, 'register', path), email);
  }

  /** `POST /hosts/login {email,password}`. */
  async login(email: string, password: string): Promise<HostSession> {
    const path = '/hosts/login';
    const res = await this.call('POST', path, 'login', { body: { email, password } });
    return this.session(await jsonOrError(res, 'login', path), email);
  }

  /** `POST /hosts/verify-email {token}` (bearer). */
  async verify(s: SessionAuth, code: string): Promise<void> {
    const path = '/hosts/verify-email';
    const res = await this.call('POST', path, 'verify-email', { token: s.authToken, body: { token: code.trim() } });
    await jsonOrError(res, 'verify-email', path);
  }

  /** `POST /hosts/resend-verification` (bearer, no body). */
  async resend(s: SessionAuth): Promise<void> {
    const path = '/hosts/resend-verification';
    await jsonOrError(
      await this.call('POST', path, 'resend-verification', { token: s.authToken }),
      'resend-verification',
      path,
    );
  }

  /** `GET /hosts/me` (bearer). */
  async status(s: SessionAuth): Promise<HostStatus> {
    const path = '/hosts/me';
    const body = await jsonOrError(await this.call('GET', path, 'me', { token: s.authToken }), 'me', path);
    if (body === null || typeof body !== 'object' || Array.isArray(body))
      throw new Error('me: the hosting index answered without an account status');
    const data = body as Record<string, unknown>;
    // Fail closed: "true", 1, or a missing field all mean unverified.
    return { ...data, emailVerified: data.emailVerified === true };
  }

  /** `POST /hosts/:id/request-membrane-proof {agent_key}` (bearer). Refuses answers without roles.alliance.membrane_proof. */
  async requestProof(s: SessionAuth, agentKey: string): Promise<MembraneProofAnswer> {
    const path = `/hosts/${encodeURIComponent(s.hostId)}/request-membrane-proof`;
    const res = await this.call('POST', path, 'request-membrane-proof', {
      token: s.authToken,
      body: { agent_key: agentKey },
    });
    const body = await jsonOrError(res, 'request-membrane-proof', path);
    const proof = record(record(record(body).roles).alliance).membrane_proof;
    if (typeof proof !== 'string' || proof === '') {
      throw new Error(
        `the index returned no roles.alliance.membrane_proof (got ${JSON.stringify(body).slice(0, 300)}); ` +
          'the index may predate the roles-shape fix (coasys/adam-executor-index#4)',
      );
    }
    return body as MembraneProofAnswer;
  }

  /** Publish an endpoint (as the node reads the address typed) and optional public profile; omitted fields stay unchanged. */
  async updateUrl(
    s: SessionAuth,
    endpoint: HostingEndpoint,
    profile?: {
      name: string;
      description: string;
      location: string;
    },
  ): Promise<void> {
    const path = `/hosts/${encodeURIComponent(s.hostId)}`;
    // The index lists publicly reachable hosts only; a private-network address must not publish.
    if (endpoint.reach === 'private')
      throw new Error('This address is only reachable on a private network. The index lists public hosts only.');
    const body = new FormData();
    body.set('url', endpoint.https);
    if (profile) {
      if (!profile.name.trim()) throw new Error('Enter a public host name before publishing a listing.');
      body.set('name', profile.name.trim());
      body.set('description', profile.description.trim());
      body.set('location', profile.location.trim());
      // Do not send rates/aiModels: the live index rejects zero-price rates and empty models.
      // Preserve existing directory-only metadata rather than inventing supported services.
    }
    const res = await this.fetchImpl(this.at(path), {
      method: 'PUT',
      headers: { Accept: 'application/json', Authorization: `Bearer ${s.authToken}` },
      body,
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
    await jsonOrError(res, 'update host URL', path);
  }

  /** `DELETE /hosts/:id` (bearer). 204 or 2xx JSON = ok. */
  async delete(s: SessionAuth): Promise<void> {
    const path = `/hosts/${encodeURIComponent(s.hostId)}`;
    const res = await this.call('DELETE', path, 'delete host', { token: s.authToken });
    if (res.status === 204) return;
    await jsonOrError(res, 'delete host', path);
  }
}
