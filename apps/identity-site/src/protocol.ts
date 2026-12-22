/**
 * The messages between an app's page and the Connect page on the auth domain (`/connect`), which
 * the app opens as a top-level popup. The popup posts to `window.opener`, the app posts to the
 * popup window it opened; both sides check the sender's `source` and `origin`. Every message but
 * `ready` carries the session's `state`.
 *
 * Nothing in them is secret: the one-time `code` is useless without the PKCE `codeVerifier`, which
 * never leaves the app's page.
 */
import type { CapabilityInput, SessionChallenge, SignedKeyStatement } from '@coasys/ad4m';

/** What the popup shows of the app. It signs the page's origin; the executor keeps that origin with the grant. */
export type ConnectApp = { appId: string; name: string; description: string; iconPath?: string };

/** Popup to app: the page has loaded and listens. The app sends its first message after this. */
export type ConnectReady = { type: 'ready' };

/** App to popup: sign this page in. `origin` is the page's own (the popup trusts the event's). */
export type ConnectRequest = {
  type: 'connect';
  app: ConnectApp;
  origin: string;
  capabilities: CapabilityInput[];
  state: string;
  /** `base64url(SHA-256(codeVerifier))`, the PKCE S256 challenge the login statement is bound to. */
  codeChallenge: string;
  /** The host the app runs on, when it knows one. Absent: the person types one on the consent screen. */
  host?: string;
};

/** Popup to app: the executor answered a one-time code. */
export type ConnectAnswer = {
  type: 'connected';
  state: string;
  /** The URL of the executor the code is for (`https://host[:port]`, or `ws(s)://`). */
  executor: string;
  code: string;
  /** The person's `did:scid` identity. */
  did: string;
};

/** App to popup: sign a renewal of grant `grantId`, for the challenge the executor gave the app. */
export type ConnectRenew = {
  type: 'renew';
  state: string;
  executor: string;
  challenge: SessionChallenge;
  grantId: string;
};

/** Popup to app: the `renew` statement, signed by the master key. The app sends it on. */
export type ConnectRenewed = { type: 'renewed'; state: string; proof: SignedKeyStatement };

/** Popup to app: the page will not sign this page in (or renew), with its reason. */
export type ConnectDenied = { type: 'denied'; state: string; reason: string };

/** The normalised origin (`scheme://host[:port]`) of `url`, for comparing with `event.origin`. */
export function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}
