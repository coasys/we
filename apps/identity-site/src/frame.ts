import type { CapabilityInput, SessionChallenge, SignedKeyStatement } from '@coasys/ad4m';
import {
  type ConnectAnswer,
  type ConnectDenied,
  type ConnectReady,
  type ConnectRenew,
  type ConnectRenewed,
  type ConnectRequest,
  originOf,
} from '@coasys/connect';

import type { RegisteredApp, Registry } from './registry';
import type { Screen } from './ui';
import { pageVisibility } from './visibility';

/** Why a call failed, as words: an `Error`, or the `{code, reason}` the WASM throws. */
const reasonOf = (failure: unknown): string =>
  failure instanceof Error ? failure.message : ((failure as { reason?: string } | null)?.reason ?? 'failed');

/** What a web sign-in is asked to do: the frame has checked the origin, shown the consent line and checked the window is visible. */
export interface LoginAsk {
  request: ConnectRequest;
  /** The registry's entry for the app, never the page's own name. */
  app: RegisteredApp;
  /** The origin the browser reported for the request: the one the answer goes to. */
  origin: string;
  /** The capabilities exactly as the consent line described them. */
  capabilities: CapabilityInput[];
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
 * The place the master key plugs in. The master key signs a `client: web` login statement (the
 * builders are in `session.ts`); the signer takes it to the executor and returns the one-time code.
 * The site holds no device key, so nothing else here signs.
 */
export interface WebSigner {
  /** Signs in the person for the app and returns the code. Throws a reason the frame sends as `denied`. */
  login(ask: LoginAsk): Promise<LoginAnswer>;
  /** The master-key signed `renew` statement for the executor's challenge. */
  renew(ask: RenewAsk): Promise<SignedKeyStatement>;
}

export interface FrameDeps {
  /** The frame's own window: where messages arrive. */
  self: Window;
  /** The embedding window or the opener: the only sender listened to. */
  host: Window;
  screen: Screen;
  registry: Registry;
  /** The master-key signer. Absent: the frame checks and shows the request, then answers `denied` (`no-signer`). */
  signer?: WebSigner;
  /**
   * Whether the person fully sees this window now; the frame signs only when it does. `null`: this
   * browser cannot tell, so the frame signs and the consent screen says it could not check.
   */
  visible?: (() => Promise<boolean>) | null;
  now?: () => number;
}

interface Session {
  origin: string;
  executor?: string;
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

function isRequest(m: Record<string, unknown>): m is ConnectRequest {
  const app = m.app as Record<string, unknown> | undefined;
  return (
    isText(m.state) &&
    isText(m.origin) &&
    isText(m.codeChallenge) &&
    !!app &&
    isText(app.appId) &&
    isText(app.name) &&
    Array.isArray(m.capabilities)
  );
}

/**
 * The Connect frame. It answers an app only at the origin the registry lists for the app and the
 * browser reported for the message; everything else is refused without an answer.
 */
export function startFrame(deps: FrameDeps): () => void {
  const { screen } = deps;
  const now = deps.now ?? Date.now;
  const visible = deps.visible === undefined ? pageVisibility() : deps.visible;
  const sessions = new Map<string, Session>();

  const post = (origin: string, message: ConnectAnswer | ConnectRenewed | ConnectDenied) =>
    deps.host.postMessage(message, origin);

  /** The person's click on the consent line: the signer is asked only after it. */
  const approved = () => new Promise<void>((resolve) => screen.approve(resolve));

  async function connect(
    request: ConnectRequest,
    app: RegisteredApp,
    origin: string,
    capabilities: CapabilityInput[],
  ): Promise<void> {
    if (!deps.signer) throw new Error('no-signer');
    await approved();
    // The person must see what they are agreeing to: a page that covers or hides the frame gets no signature.
    if (visible && !(await visible())) throw new Error('This window is covered or hidden');
    const answer = await deps.signer.login({
      request,
      app,
      origin,
      capabilities,
      screen,
      nowSeconds: Math.floor(now() / 1000),
    });
    sessions.set(request.state, { origin, executor: answer.executor });
    post(origin, { type: 'connected', state: request.state, ...answer });
    // The name the person agreed to: the registry's, as on the consent line, never the page's own.
    screen.message('Connected', `${app.name} is connected.`);
  }

  async function onConnect(event: MessageEvent, request: ConnectRequest): Promise<void> {
    const app = await deps.registry(request.app.appId);
    // The browser's `event.origin` is the only origin that counts: the request's own field must agree with it.
    if (!app || !app.origins.includes(event.origin) || originOf(request.origin) !== event.origin) {
      return screen.refused();
    }
    const capabilities = cleanCapabilities(request.capabilities);
    if (!capabilities) return post(event.origin, { type: 'denied', state: request.state, reason: 'no-capabilities' });
    screen.askedBy(app.name, event.origin, describeCapabilities(capabilities), !visible);
    try {
      await connect(request, app, event.origin, capabilities);
    } catch (failure) {
      post(event.origin, { type: 'denied', state: request.state, reason: reasonOf(failure) });
      screen.message('Could not connect', reasonOf(failure));
    }
  }

  async function onRenew(event: MessageEvent, m: ConnectRenew): Promise<void> {
    const session = sessions.get(m.state);
    if (!session || session.origin !== event.origin) return;
    if (!deps.signer) return post(session.origin, { type: 'denied', state: m.state, reason: 'no-signer' });
    try {
      const proof = await deps.signer.renew({
        origin: session.origin,
        executor: m.executor,
        challenge: m.challenge,
        grantId: m.grantId,
        nowSeconds: Math.floor(now() / 1000),
      });
      post(session.origin, { type: 'renewed', state: m.state, proof });
    } catch (failure) {
      // A challenge that is no session challenge, or an executor address that does not parse.
      post(session.origin, { type: 'denied', state: m.state, reason: reasonOf(failure) });
    }
  }

  function onMessage(event: MessageEvent): void {
    if (event.source !== deps.host || typeof event.data !== 'object' || event.data === null) return;
    const m = event.data as Record<string, unknown>;
    if (m.type === 'connect' && isRequest(m)) void onConnect(event, m);
    else if (m.type === 'renew' && isText(m.state) && isText(m.executor) && isText(m.grantId) && m.challenge)
      void onRenew(event, m as unknown as ConnectRenew);
    else if (m.type === 'sign-out' && isText(m.state)) {
      const session = sessions.get(m.state);
      if (session?.origin === event.origin) sessions.delete(m.state);
    }
  }

  deps.self.addEventListener('message', onMessage);
  // The embedder's origin is not known before its request arrives; `ready` carries nothing secret.
  deps.host.postMessage({ type: 'ready' } satisfies ConnectReady, '*');
  return () => deps.self.removeEventListener('message', onMessage);
}
