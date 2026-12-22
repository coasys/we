import type { CapabilityInput, SessionChallenge, SignedKeyStatement } from '@coasys/ad4m';
import {
  type ConnectAnswer,
  type ConnectDenied,
  type ConnectReady,
  type ConnectRenew,
  type ConnectRenewed,
  originOf,
} from '@coasys/connect';

import { type HostList, shownAddress } from './hosts';
import { hostUrl } from './hostUrl';
import type { RegisteredApp, Registry } from './registry';
import { type DeniedCode, Refused, type SiteRequest } from './request';
import type { Screen } from './screens/connect';
import { pageVisibility } from './visibility';

/** This browser holds no key that can sign: the person links it from the phone that holds their identity. */
export class NeedsLink extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NeedsLink';
  }
}

/** The host does not know the person: it would become one of their devices, which takes a yes of its own. */
export class HostIsNew extends Error {
  constructor() {
    super('This host does not know you yet.');
    this.name = 'HostIsNew';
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
  /** The host to sign in to, as the person read it: what `hostUrl` answers. */
  host: string;
  /** The person agreed that this host becomes one of their devices. Without it a host that does not know them is `HostIsNew`. */
  mayAdd: boolean;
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
   * from the query, answered by going to an address this site lists for the app, with the answer in the fragment.
   * Then no messages are listened to.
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
  /** The hosts this browser approved for an app, for its renewals. */
  approved?: { has(origin: string, host: string): boolean; add(origin: string, host: string): void };
  /**
   * Whether the person fully sees this window now; the frame signs only when it does. `null`: this
   * browser cannot tell, so the frame signs and the consent screen says it could not check.
   */
  visible?: (() => Promise<boolean>) | null;
  now?: () => number;
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
/** A name of a domain, a pointer or an action: an identifier or an address, with no room for a sentence. */
const isNameText = (v: unknown): v is string => typeof v === 'string' && /^[\w.:/*-]{1,200}$/.test(v);
const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every(isNameText);

/**
 * The capabilities as the statement signs them: only the known members, so the bytes the executor
 * checks the signature over are the bytes signed. `undefined` for a list that is empty or not shaped so.
 * The person reads these names as part of what the app asks for, so they cannot hold a text of the app.
 */
export function cleanCapabilities(value: unknown): CapabilityInput[] | undefined {
  if (!Array.isArray(value) || !value.length) return undefined;
  const clean: CapabilityInput[] = [];
  for (const c of value as { with?: { domain?: unknown; pointers?: unknown }; can?: unknown }[]) {
    if (!isNameText(c?.with?.domain) || !isTexts(c.with.pointers) || !isTexts(c.can)) return undefined;
    clean.push({ with: { domain: c.with.domain, pointers: [...c.with.pointers] }, can: [...c.can] });
  }
  return clean;
}

/**
 * The most an app may ask for, in entries and in letters of the line the person reads: a longer line would push the
 * host picker and the buttons off the screen. The Coasys app asks for one.
 */
const MAX_CAPABILITIES = 20;
const MAX_ASKS = 600;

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

/** The parts of a request this page reads, or `undefined` when it is not one. Everything else in it is dropped here. */
function readRequest(m: Record<string, unknown>): SiteRequest | undefined {
  const app = m.app as Record<string, unknown> | null | undefined;
  if (!isText(m.state) || !isText(m.origin) || !isText(m.codeChallenge) || !isText(app?.appId)) return undefined;
  if (!Array.isArray(m.capabilities)) return undefined;
  return {
    app: { appId: app.appId },
    origin: m.origin,
    capabilities: m.capabilities as CapabilityInput[],
    state: m.state,
    codeChallenge: m.codeChallenge,
    ...(isText(m.host) ? { host: m.host } : {}),
  };
}

/** The host an app's message names, as `hostUrl` reads it. One that is no address counts as not named. */
function namedHost(host: string | undefined): string | undefined {
  try {
    return host === undefined ? undefined : hostUrl(host);
  } catch {
    return undefined;
  }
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
   * The person's hosts. `undefined`: this browser's link is over, and the screen says so. The app is told nothing,
   * because it closes this window at an answer, before the person has read it.
   */
  const hostsOf = async (app: RegisteredApp): Promise<HostList | undefined> => {
    if (!deps.hosts) return { options: [], why: 'failed', canAdd: true };
    for (;;) {
      screen.message('One moment', 'Looking for your hosts…');
      try {
        return await deps.hosts();
      } catch (failure) {
        if (!(failure instanceof NeedsLink)) throw failure;
        const { onboard } = deps;
        if (!onboard) {
          screen.needsLink(failure.message);
          return undefined;
        }
        await new Promise<void>((resolve) => screen.needsLink(failure.message, resolve));
        await onboard(app, true);
      }
    }
  };

  /**
   * Signs in at the host the person picks. Only a host of their own list needs one press. Any other one, typed or
   * named by the app, takes a step of its own first, whoever it is: a new host gets a key that acts as the person.
   */
  async function signIn(ask: Omit<LoginAsk, 'host' | 'mayAdd' | 'nowSeconds'>): Promise<LoginAnswer | undefined> {
    const hosts = await hostsOf(ask.app);
    if (!hosts) return undefined;
    const named = namedHost(ask.request.host);
    for (;;) {
      const host = await new Promise<string>((resolve) =>
        screen.pick(hosts, resolve, { named, suggested: deps.lastHost }),
      );
      const listed = hosts.options.some((option) => namedHost(option.url) === host);
      let mayAdd = false;
      if (!listed) {
        if (!(await screen.newHost(host, hosts.canAdd))) continue;
        mayAdd = true;
      }
      for (;;) {
        // The host may take its time, and the buttons of the screen before have done their work.
        screen.message('One moment', `Signing in at ${shownAddress(host)}…`);
        // The person must see what they are agreeing to: a page that covers or hides the frame gets no signature.
        if (visible && !(await visible())) throw new Refused('covered', 'This window is covered or hidden.');
        try {
          return await deps.signer!.login({ ...ask, host, mayAdd, nowSeconds: Math.floor(now() / 1000) });
        } catch (failure) {
          // A host of the list that lost the person's key asks for a new one: that is a new host, too.
          if (!(failure instanceof HostIsNew) || mayAdd) throw failure;
          if (!(await screen.newHost(host, hosts.canAdd))) break;
          mayAdd = true;
        }
      }
    }
  }

  async function connect(
    request: SiteRequest,
    app: RegisteredApp,
    origin: string,
    capabilities: CapabilityInput[],
    reply: Reply,
  ): Promise<void> {
    if (!deps.signer) throw new Refused('no-signer', 'This page cannot sign you in.');
    await deps.onboard?.(app);
    const answer = await signIn({ request, app, origin, capabilities, screen });
    if (!answer) return;
    deps.approved?.add(origin, answer.executor);
    reply({ type: 'connected', state: request.state, ...answer });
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
    const asks = describeCapabilities(capabilities);
    if (capabilities.length > MAX_CAPABILITIES || asks.length > MAX_ASKS)
      return reply({ type: 'denied', state: request.state, reason: 'failed' });
    screen.askedBy(app.name, origin, asks, !visible);
    try {
      await connect(request, app, origin, capabilities, reply);
    } catch (failure) {
      const deny = () => reply({ type: 'denied', state: request.state, reason: codeOf(failure) });
      // The app closes this window at an answer: the person reads the reason first.
      if (failure instanceof NeedsLink) screen.needsLink(failure.message);
      else screen.failed(messageOf(failure), deny);
      if (failure instanceof Refused && ['covered', 'no-signer'].includes(failure.code)) deny();
    }
  }

  const onConnect = (event: MessageEvent, request: SiteRequest): Promise<void> =>
    answer(request, event.origin, (message) => post(event.origin, message));

  /** A renewal asks nothing of the person, who approved this host for the app before: the app's own popup carries the executor's challenge and gets the signed statement. */
  async function onRenew(event: MessageEvent, m: ConnectRenew): Promise<void> {
    if (!deps.registry(event.origin)) return;
    try {
      if (!deps.signer) throw new Refused('no-signer', '');
      // Only for a host the person has signed in to for this app, in this browser.
      const host = namedHost(m.executor);
      if (host === undefined || !deps.approved?.has(event.origin, host)) throw new Refused('not-approved', '');
      const proof = await deps.signer.renew({
        origin: event.origin,
        executor: host,
        challenge: m.challenge,
        grantId: m.grantId,
        nowSeconds: Math.floor(now() / 1000),
      });
      post(event.origin, { type: 'renewed', state: m.state, proof });
    } catch (failure) {
      post(event.origin, { type: 'denied', state: m.state, reason: codeOf(failure) });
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
    const request = m.type === 'connect' ? readRequest(m) : undefined;
    if (request) {
      taken = !!deps.registry(event.origin);
      void onConnect(event, request);
    } else if (m.type === 'renew' && isText(m.state) && isText(m.executor) && isText(m.grantId) && m.challenge)
      void onRenew(event, m as unknown as ConnectRenew);
  }

  if (deps.redirect) {
    const { request, returnUrl, go } = deps.redirect;
    void answer(request, returnUrl.origin, (message) => {
      const target = callbackOf(deps.registry(returnUrl.origin)!, returnUrl);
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

/**
 * Where the answer of a redirect goes: an address this site lists for the app, without the query of the one that was
 * asked for. The app's `return` only picks among them; for any other page it is the app's first one.
 */
function callbackOf(app: RegisteredApp, asked: URL): URL {
  const page = asked.origin + asked.pathname;
  return new URL(app.callbacks.find((callback) => callback === page) ?? app.callbacks[0]);
}

const codeOf = (failure: unknown): DeniedCode =>
  failure instanceof Refused ? failure.code : failure instanceof NeedsLink ? 'no-identity' : 'failed';
/** Why a call failed, for the person: an `Error`, or the `{code, reason}` the WASM throws. */
const messageOf = (failure: unknown): string =>
  failure instanceof Error ? failure.message : ((failure as { reason?: string } | null)?.reason ?? 'It did not work.');

/** How one answer leaves the page: a message to the opener, or a redirect back to the app. */
type Reply = (message: ConnectAnswer | ConnectDenied) => void;

/** The fragment key the redirect's answer travels under: `connect-lib`'s `ANSWER_KEY`. */
export const ANSWER_KEY = 'coasys-connect';

/**
 * The request in a redirect's query (`?appId&origin&capabilities&state&codeChallenge&return`), which the app sends when
 * the browser blocked the popup. Undefined when the query is not one, `capabilities` is not JSON or `return` is not an
 * http(s) address.
 *
 * Anybody can write such a link, with the origin of a listed app in it. So a `host`, a name, a description or an icon
 * in it is never read: the person picks the host, and this site knows the app's name.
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
  const request = readRequest({
    app: { appId: q.get('appId') },
    origin: q.get('origin'),
    capabilities,
    state: q.get('state'),
    codeChallenge: q.get('codeChallenge'),
  });
  return request && { request, returnUrl };
}
