/**
 * The person's session with the Coasys platform.
 *
 * The app proves who the person is with a key statement their own executor signs (`PlatformSignerPort`),
 * the same statement an executor key login uses. Each proof takes a challenge from the platform
 * (`POST /v1/auth/challenge`, with the action it is for: `login`, `signup` or `delete`), a signature
 * over it, and the platform's answer.
 *
 * The token the platform gives lives ten minutes and cannot be renewed. It is kept in memory only
 * and never written anywhere. A call the platform turns down with 401 signs in again once and
 * repeats; a second 401 is the person's to deal with ("Sign in again").
 *
 * Nothing here runs unless the seed names a platform (`platformApi`), and nothing here reads the
 * network until a screen asks. `fetch` and the signer are passed in, so a test stands in a fake of each.
 */
import type { PlatformProof, PlatformSignRequest } from '@we/backend-shared';

/** What the platform's challenge is for. */
export type PlatformAction = 'login' | 'signup' | 'delete';

/** The slice of `fetch` this uses, and of its answer. */
export type PlatformFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ status: number; json(): Promise<unknown> }>;

/** The platform refused, or could not be reached. `code` is the platform's own, when it gave one. */
export class PlatformError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'PlatformError';
  }
}

/** The token is renewed this long before it ends, so a call never starts with one about to lapse. */
const EARLY_MS = 30_000;

export interface PlatformSession {
  /** A token that is valid now: the one held, or a fresh login (challenge, signature, session). */
  ensure(): Promise<string>;
  /** A signed proof for `action`: a challenge from the platform, signed by the person's executor. */
  proof(action: PlatformAction): Promise<PlatformProof>;
  /** Keeps the token a signup gave, so the person is not asked to sign twice. */
  adopt(reply: unknown): void;
  /**
   * A call to the platform. With `auth` it carries the Bearer token, and a 401 signs in again once
   * and repeats the call. Answers the JSON body (`null` for none); throws `PlatformError` otherwise.
   */
  call<T = unknown>(method: string, path: string, options?: { body?: unknown; auth?: boolean }): Promise<T>;
  /** Forgets the token: on sign-out, and after the account is closed. */
  forget(): void;
}

export interface PlatformSessionDeps {
  /** The platform's origin, from the seed's `platformApi`. */
  origin: string;
  fetch: PlatformFetch;
  /** Signs a challenge with this computer's own executor. */
  sign: (request: PlatformSignRequest) => Promise<PlatformProof>;
  /** The person's DID. Empty while it is not known. */
  did: () => string;
  /** The clock in Unix milliseconds, from the host's platform port. */
  now: () => number;
}

const errorOf = async (response: { status: number; json(): Promise<unknown> }): Promise<PlatformError> => {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // An answer with no JSON body: the status says enough.
  }
  // The platform answers `{error: {code, message}}`.
  const error = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  const code = typeof error?.code === 'string' ? error.code : '';
  const message = typeof error?.message === 'string' ? error.message : '';
  return new PlatformError(response.status, code, message || `The platform answered ${response.status}.`);
};

export function createPlatformSession(deps: PlatformSessionDeps): PlatformSession {
  const now = deps.now;
  const base = deps.origin.replace(/\/+$/, '');
  let token: { value: string; endsAt: number } | null = null;
  let signingIn: Promise<string> | null = null;

  async function raw<T>(
    method: string,
    path: string,
    body: unknown,
    bearer: string | null,
  ): Promise<{ status: number; body: T | null; error: PlatformError | null }> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    const response = await deps.fetch(`${base}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (response.status >= 200 && response.status < 300) {
      let parsed: T | null = null;
      try {
        parsed = (await response.json()) as T;
      } catch {
        // 202 and 204 may carry no body.
      }
      return { status: response.status, body: parsed, error: null };
    }
    return { status: response.status, body: null, error: await errorOf(response) };
  }

  async function proof(action: PlatformAction): Promise<PlatformProof> {
    const did = deps.did();
    if (!did) throw new PlatformError(0, 'no-identity', 'There is no identity to sign in with.');
    const challenge = await raw<{ nonce: string; executor: string }>(
      'POST',
      '/v1/auth/challenge',
      { did, action },
      null,
    );
    if (challenge.error) throw challenge.error;
    const { nonce, executor } = challenge.body ?? ({} as { nonce?: string; executor?: string });
    if (typeof nonce !== 'string' || typeof executor !== 'string')
      throw new PlatformError(502, 'bad-challenge', 'The platform sent no challenge.');
    // The statement's audience is the origin the app chose, never one the platform named.
    return deps.sign({ executor, url: base, challenge: nonce });
  }

  function adopt(reply: unknown): void {
    if (!reply || typeof reply !== 'object') return;
    const fields = reply as Record<string, unknown>;
    if (typeof fields.accessToken !== 'string' || typeof fields.expiresIn !== 'number') return;
    token = { value: fields.accessToken, endsAt: now() + fields.expiresIn * 1000 };
  }

  async function login(): Promise<string> {
    const did = deps.did();
    const signed = await proof('login');
    const session = await raw<Record<string, unknown>>('POST', '/v1/auth/session', { did, proof: signed }, null);
    if (session.error) throw session.error;
    adopt(session.body);
    if (!token) throw new PlatformError(502, 'bad-session', 'The platform sent no session.');
    return token.value;
  }

  function ensure(): Promise<string> {
    if (token && token.endsAt - EARLY_MS > now()) return Promise.resolve(token.value);
    // Callers that arrive while one signs in share it: the person is asked once.
    signingIn ??= login().finally(() => {
      signingIn = null;
    });
    return signingIn;
  }

  async function call<T>(method: string, path: string, options: { body?: unknown; auth?: boolean } = {}): Promise<T> {
    if (!options.auth) {
      const answer = await raw<T>(method, path, options.body, null);
      if (answer.error) throw answer.error;
      return answer.body as T;
    }
    let answer = await raw<T>(method, path, options.body, await ensure());
    if (answer.status === 401) {
      // Sign in again, once. A second 401 is the person's: the executor signs, and the platform still says no.
      token = null;
      answer = await raw<T>(method, path, options.body, await ensure());
    }
    if (answer.error) throw answer.error;
    return answer.body as T;
  }

  return { ensure, proof, adopt, call, forget: () => void (token = null) };
}
