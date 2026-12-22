import type { CaptchaAnswer } from './captcha';

/**
 * The email check of a new identity, served by the identity services at `/api/vouch` on this site's
 * own host. A person gets a code by email, gives it back, and receives a one-use token that the store
 * takes with event #0 of the new key log.
 *
 * The routes and answers are the vouching service's: `POST email/start` always answers `202 {}`
 * (it never says whether an address is known); `POST email/verify` answers `200 {token}`, `400
 * {error:"code", triesLeft}`, `429 {error:"tries"}`, `410 {error:"expired"}` or `409
 * {error:"already-vouched"}`.
 */

/** Why a code was not accepted: what the person can do next differs for each. */
export type VouchFailure =
  | { kind: 'code'; triesLeft: number }
  | { kind: 'tries' }
  | { kind: 'expired' }
  | { kind: 'already-vouched' }
  | { kind: 'unavailable' }
  /** The services want a captcha, and got none or a used one. */
  | { kind: 'captcha-required' }
  | { kind: 'captcha-invalid' }
  | { kind: 'captcha-unavailable' }
  | { kind: 'wait'; seconds: number };

/** The service refused the code or could not be reached. A plain value, never a bare string. */
export class VouchError extends Error {
  constructor(readonly failure: VouchFailure) {
    super(`email check: ${failure.kind}`);
    this.name = 'VouchError';
  }
}

/** The routes sit on the site's own host, so the page's CSP needs nothing more than `'self'`. */
export const VOUCH_BASE = '/api/vouch';

export class VouchClient {
  constructor(
    private readonly base: string = VOUCH_BASE,
    private readonly http: typeof fetch = (...args) => fetch(...args),
  ) {}

  private async post(route: string, body: Record<string, unknown>): Promise<Response> {
    try {
      return await this.http(`${this.base}/${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw new VouchError({ kind: 'unavailable' });
    }
  }

  /**
   * Asks for a code to be sent to `email` for the identity `did`. The service answers the same for every address.
   * Whatever it answers, `captcha` is spent.
   */
  async start(email: string, did: string, captcha?: CaptchaAnswer): Promise<void> {
    const response = await this.post('email/start', { email, did, captcha });
    if (response.status === 202) return;
    const { error } = (await response.json().catch(() => ({}))) as { error?: unknown };
    if (error === 'captcha-required' || error === 'captcha-invalid' || error === 'captcha-unavailable') {
      throw new VouchError({ kind: error });
    }
    if (response.status === 429) {
      throw new VouchError({ kind: 'wait', seconds: Number(response.headers.get('retry-after')) || 60 });
    }
    throw new VouchError({ kind: 'unavailable' });
  }

  /** Gives the code back; returns the one-use token the store redeems with event #0. */
  async verify(email: string, did: string, code: string): Promise<string> {
    const response = await this.post('email/verify', { email, did, code });
    const body = (await response.json().catch(() => ({}))) as { token?: unknown; error?: unknown; triesLeft?: unknown };
    if (response.status === 200 && typeof body.token === 'string' && body.token) return body.token;
    if (response.status === 400 && body.error === 'code') {
      throw new VouchError({ kind: 'code', triesLeft: typeof body.triesLeft === 'number' ? body.triesLeft : 0 });
    }
    if (response.status === 429 && body.error === 'tries') throw new VouchError({ kind: 'tries' });
    if (response.status === 410 && body.error === 'expired') throw new VouchError({ kind: 'expired' });
    if (response.status === 409 && body.error === 'already-vouched') throw new VouchError({ kind: 'already-vouched' });
    throw new VouchError({ kind: 'unavailable' });
  }
}

/** What to tell the person for each failure. */
export function vouchMessage(failure: VouchFailure): string {
  switch (failure.kind) {
    case 'code':
      return failure.triesLeft > 0
        ? `That code is not right. ${failure.triesLeft} ${failure.triesLeft === 1 ? 'try' : 'tries'} left.`
        : 'That code is not right.';
    case 'tries':
      return 'Too many wrong codes. Ask for a new code.';
    case 'expired':
      return 'That code ran out. Ask for a new code.';
    case 'already-vouched':
      return 'This email address belongs to another ID.';
    case 'captcha-required':
      return 'The check was not done. Try it again.';
    case 'captcha-invalid':
      return 'That check ran out. Please do it again.';
    case 'captcha-unavailable':
      return 'The check is not available right now. Try again in a moment.';
    case 'wait':
      return `Too many tries. Wait ${failure.seconds} seconds.`;
    case 'unavailable':
      return 'The email check is not available right now. Try again in a moment.';
  }
}
