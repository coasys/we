import type { CapabilityInput, SessionChallenge, SignedKeyStatement } from '@coasys/ad4m';
import {
  type ConnectAnswer,
  type ConnectDenied,
  type ConnectReady,
  type ConnectRenew,
  type ConnectRenewed,
  originOf,
} from '@coasys/connect';

import type { HostList } from './hosts';
import type { RegisteredApp, Registry } from './registry';
import type { SiteRequest } from './request';
import type { Screen } from './screens/connect';
import { pageVisibility } from './visibility';

/** Why a call failed, as words: an `Error`, or the `{code, reason}` the WASM throws. */
const reasonOf = (failure: unknown): string =>
  failure instanceof Error ? failure.message : ((failure as { reason?: string } | null)?.reason ?? 'failed');

/** This browser holds no key that can sign: the person links it from the phone that holds their identity. */
export class NeedsLink extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NeedsLink';
  }
}

/** What a web sign-in is asked to do: the frame has checked the origin, shown the consent line and checked the window is visible. */
export interface LoginAsk {
  request: SiteRequest;
  /** This build's entry for the app (its name), never the page's own name. */
  app: RegisteredApp;
  /** The origin the browser reported for the request: the one the answer goes to. */
  origin: string;
  /** The capabilities exactly as the consent line described them. */
  capabilities: CapabilityInput[];
  /** The host to sign in to, as the person confirmed it (the app's, or the one they typed). */
  host: string;
  /** The frame's one screen: a signer that must ask the person for something (a passphrase) shows it here. */
  screen: Screen;
  /** Unix seconds, for the statement's `issuedAt`. */
  nowSeconds: number;
}

/** What the app is told when the sign-in worked: the one-time code it redeems with its PKCE verifier. */
export interface LoginAnswer {
  /** The executor address the code is good at. */
  executor: string;
  code: string;
  /** The person's DID, `did:scid:coasys:1:<scid>`. */
  did: string;
}

/** A renewal of the grant an app's session holds. */
export interface RenewAsk {
  origin: string;
  executor: string;
  challenge: SessionChallenge;
  grantId: string;
  nowSeconds: number;
}

/**
 * The place a key plugs in: the master key, or a linked browser's own device key. It signs a `client: web`
 * login statement (the builders are in `session.ts`); the signer takes it to the executor and returns the
 * one-time code. Nothing else here signs.
 */
export interface WebSigner {
  /** Signs in the person for the app and returns the code. Throws a reason the frame sends as `denied`. */
  login(ask: LoginAsk): Promise<LoginAnswer>;
  /** The signed `renew` statement for the executor's challenge. */
  renew(ask: RenewAsk): Promise<SignedKeyStatement>;
}

export interface FrameDeps {
  /** The frame's own window: where messages arrive. */
  self: Window;
  /** The window that opened this popup (`window.opener`): the only sender listened to, and the only one answered. */
  host?: Window;
  /**
   * The redirect fallback (no opener: the app's popup was blocked and it sent the person here): the request
   * from the query, answered by going to its `return` address with the answer in the fragment. Then no
   * messages are listened to.
   */
  redirect?: { request: SiteRequest; returnUrl: URL; go: (url: string) => void };
  screen: Screen;
  registry: Registry;
  /** The signer. Absent: the frame checks and shows the request, then answers `denied` (`no-signer`). */
  signer?: WebSigner;
  /** The person's hosts, to pick from when the app names none. It throws only `NeedsLink`. Absent: the person types an address. */
  hosts?: () => Promise<HostList>;
  /**
   * Gives this browser a key first, where it has none: the person creates an ID or brings theirs back (a phone),
   * or links the browser (a computer), in this window, so that the app's request is still here after. It answers
   * when the browser holds a key. `again`: the key that is here no longer counts. Absent: the signer says so.
   */
  onboard?: (app: RegisteredApp, again?: boolean) => Promise<void>;
  /** The host to fill in where the person types an address. */
  lastHost?: string;
  /**
   * Whether the person fully sees this window now; the frame signs only when it does. `null`: this
   * browser cannot tell, so the frame signs and the consent screen says it could not check.
   */
  visible?: (() => Promise<boolean>) | null;
  now?: () => number;
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every((t) => typeof t === 'string');

/**
 * The capabilities as the statement signs them: only the known members, so the bytes the executor
 * checks the signature over are the bytes signed. `undefined` for a list that is empty or not shaped so.
 */
export function cleanCapabilities(value: unknown): CapabilityInput[] | undefined {
  if (!Array.isArray(value) || !value.length) return undefined;
  const clean: CapabilityInput[] = [];
  for (const c of value as { with?: { domain?: unknown; pointers?: unknown }; can?: unknown }[]) {
    if (typeof c?.with?.domain !== 'string' || !isTexts(c.with.pointers) || !isTexts(c.can)) return undefined;
    clean.push({ with: { domain: c.with.domain, pointers: [...c.with.pointers] }, can: [...c.can] });
  }
  return clean;
}

/**
 * What the capabilities allow, as the person reads it before signing: every capability the key
 * signs, none left out, with its pointers when they are not `*`: `READ on perspective (only p1)`.
 * Full access (any action on every domain) comes first, so no list of narrow ones hides it.
 */
export function describeCapabilities(capabilities: CapabilityInput[]): string {
  const full = (c: CapabilityInput) => c.can.includes('*') && c.with.domain === '*';
  const describe = (c: CapabilityInput) => {
    const only =
      c.with.pointers.length && !c.with.pointers.includes('*') ? ` (only ${c.with.pointers.join(', ')})` : '';
    if (full(c)) return `full access to everything${only}`;
    const can = c.can.map((w) => (w === '*' ? 'everything' : w)).join(', ');
    return `${can} on ${c.with.domain === '*' ? 'everything' : c.with.domain}${only}`;
  };
  return [...capabilities.filter(full), ...capabilities.filter((c) => !full(c))].map(describe).join('; ');
}

function isRequest(m: Record<string, unknown>): m is SiteRequest {
  const app = m.app as Record<string, unknown> | undefined;
  return (
    isText(m.state) &&
    isText(m.origin) &&
    isText(m.codeChallenge) &&
    (m.host === undefined || typeof m.host === 'string') &&
    !!app &&
    isText(app.appId) &&
    isText(app.name) &&
    Array.isArray(m.capabilities)
  );
}

/**
 * The Connect page, a top-level popup of the app. It answers an app only at the origin the registry
 * lists and the browser reported for the message; everything else is refused without an answer.
 */
export function startFrame(deps: FrameDeps): () => void {
  const { screen } = deps;
  const now = deps.now ?? Date.now;
  const visible = deps.visible === undefined ? pageVisibility() : deps.visible;

  const post = (origin: string, message: ConnectAnswer | ConnectRenewed | ConnectDenied) =>
    deps.host?.postMessage(message, origin);

  /**
   * The person's go-ahead, with the host they chose: the signer is asked only after it. `undefined`: this
   * browser's link is over, and the screen says so. The app is told nothing, because it
   * closes this window at an answer, before the person has read it.
   */
  const approved = async (app: RegisteredApp, host?: string): Promise<string | undefined> => {
    if (host || !deps.hosts) return new Promise((resolve) => screen.approve(resolve, host, deps.lastHost));
    for (;;) {
      screen.message('One moment', 'Looking for your hosts…');
      let hosts: HostList;
      try {
        hosts = await deps.hosts();
      } catch (failure) {
        if (!(failure instanceof NeedsLink)) throw failure;
        const { onboard } = deps;
        if (!onboard) {
          screen.needsLink(failure.message);
          return undefined;
        }
        await new Promise<void>((resolve) => screen.needsLink(failure.message, resolve));
        await onboard(app, true);
        continue;
      }
      return new Promise((resolve) => screen.pick(hosts, resolve, deps.lastHost));
    }
  };

  async function connect(
    request: SiteRequest,
    app: RegisteredApp,
    origin: string,
    capabilities: CapabilityInput[],
    reply: Reply,
  ): Promise<void> {
    if (!deps.signer) throw new Error('no-signer');
    await deps.onboard?.(app);
    const host = await approved(app, request.host);
    if (host === undefined) return;
    // The person must see what they are agreeing to: a page that covers or hides the frame gets no signature.
    if (visible && !(await visible())) throw new Error('This window is covered or hidden');
    const answer = await deps.signer.login({
      request,
      app,
      origin,
      capabilities,
      host,
      screen,
      nowSeconds: Math.floor(now() / 1000),
    });
    reply({ type: 'connected', state: request.state, ...answer });
    // The name the person agreed to: the registry's, as on the consent line, never the page's own.
    screen.message('You’re signed in', 'You can close this window.');
  }

  /**
   * A sign-in request from `origin`, the one the browser vouches for (a message's `event.origin`, or
   * the origin of the redirect's `return` address): the request's own `origin` must agree with it.
   */
  async function answer(request: SiteRequest, origin: string, reply: Reply): Promise<void> {
    const app = deps.registry(origin);
    if (!app || originOf(request.origin) !== origin) {
      return screen.refused();
    }
    const capabilities = cleanCapabilities(request.capabilities);
    if (!capabilities) return reply({ type: 'denied', state: request.state, reason: 'no-capabilities' });
    screen.askedBy(app.name, origin, describeCapabilities(capabilities), !visible);
    try {
      await connect(request, app, origin, capabilities, reply);
    } catch (failure) {
      reply({ type: 'denied', state: request.state, reason: reasonOf(failure) });
      if (failure instanceof NeedsLink) screen.needsLink(failure.message);
      else screen.failed(reasonOf(failure));
    }
  }

  const onConnect = (event: MessageEvent, request: SiteRequest): Promise<void> =>
    answer(request, event.origin, (message) => post(event.origin, message));

  /** A renewal asks nothing of the person: the app's own popup carries the executor's challenge and gets the signed statement. */
  async function onRenew(event: MessageEvent, m: ConnectRenew): Promise<void> {
    if (!deps.registry(event.origin)) return;
    if (!deps.signer) return post(event.origin, { type: 'denied', state: m.state, reason: 'no-signer' });
    try {
      const proof = await deps.signer.renew({
        origin: event.origin,
        executor: m.executor,
        challenge: m.challenge,
        grantId: m.grantId,
        nowSeconds: Math.floor(now() / 1000),
      });
      post(event.origin, { type: 'renewed', state: m.state, proof });
    } catch (failure) {
      // A challenge that is no session challenge, or an executor address that does not parse.
      post(event.origin, { type: 'denied', state: m.state, reason: reasonOf(failure) });
    }
  }

  /**
   * One request for one window. A second one would take the place of what the person is reading, or of the 12 words
   * they are writing down.
   */
  let taken = false;

  function onMessage(event: MessageEvent): void {
    if (taken) return;
    if (event.source !== deps.host || typeof event.data !== 'object' || event.data === null) return;
    const m = event.data as Record<string, unknown>;
    if (m.type === 'connect' && isRequest(m)) {
      taken = !!deps.registry(event.origin);
      void onConnect(event, m);
    } else if (m.type === 'renew' && isText(m.state) && isText(m.executor) && isText(m.grantId) && m.challenge)
      void onRenew(event, m as unknown as ConnectRenew);
  }

  if (deps.redirect) {
    const { request, returnUrl, go } = deps.redirect;
    void answer(request, returnUrl.origin, (message) => {
      const target = new URL(returnUrl);
      target.hash = new URLSearchParams({ [ANSWER_KEY]: JSON.stringify(message) }).toString();
      go(target.toString());
    });
    return () => {};
  }
  deps.self.addEventListener('message', onMessage);
  // The embedder's origin is not known before its request arrives; `ready` carries nothing secret.
  deps.host?.postMessage({ type: 'ready' } satisfies ConnectReady, '*');
  return () => deps.self.removeEventListener('message', onMessage);
}

/** How one answer leaves the page: a message to the opener, or a redirect back to the app. */
type Reply = (message: ConnectAnswer | ConnectDenied) => void;

/** The fragment key the redirect's answer travels under: `connect-lib`'s `ANSWER_KEY`. */
export const ANSWER_KEY = 'coasys-connect';

/**
 * The request in a redirect's query (`?appId&name&description&origin&capabilities&state&codeChallenge&return`),
 * which the app sends when the browser blocked the popup; `host` is optional as in the message. Undefined
 * when the query is not one, `capabilities` is not JSON or `return` is not an http(s) address.
 */
export function requestFromQuery(search: string): { request: SiteRequest; returnUrl: URL } | undefined {
  const q = new URLSearchParams(search);
  let returnUrl: URL;
  let capabilities: unknown;
  try {
    returnUrl = new URL(q.get('return') ?? '');
    capabilities = JSON.parse(q.get('capabilities') ?? '');
  } catch {
    return undefined;
  }
  if (returnUrl.protocol !== 'https:' && returnUrl.protocol !== 'http:') return undefined;
  const iconPath = q.get('iconPath');
  const host = q.get('host');
  const request = {
    type: 'connect',
    app: {
      appId: q.get('appId') ?? '',
      name: q.get('name') ?? '',
      description: q.get('description') ?? '',
      ...(iconPath ? { iconPath } : {}),
    },
    origin: q.get('origin') ?? '',
    capabilities,
    state: q.get('state') ?? '',
    codeChallenge: q.get('codeChallenge') ?? '',
    ...(host ? { host } : {}),
  } as Record<string, unknown>;
  return isRequest(request) ? { request, returnUrl } : undefined;
}
