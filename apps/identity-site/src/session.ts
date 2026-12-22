import { Ad4mClient, type CapabilityInput, type SessionChallenge, type SignedKeyStatement } from '@coasys/ad4m';

import type { SiteRequest } from './request';

/** The parts of `host.info` this site reads. `name` is the host's own word. */
export interface HostInfo {
  multiUser: boolean;
  name: string;
  full: boolean;
  runByCoasys: boolean;
}

/**
 * The executor calls a web sign-in makes, with no token: the person proves themself with a signed
 * statement. The key that signs it is the master key, or in a linked browser that browser's own device key.
 */
export interface Executor {
  /** What anyone may know of the host (`host.info`). */
  hostInfo(): Promise<HostInfo>;
  /** Starts the host's join of this identity from a node offer (`host.join`): the host makes its own device key and claims the offer. */
  hostJoin(did: string, offerString: string): Promise<{ joinHandle: string }>;
  /** `pending`, `active`, `expired` or `failed` (`host.joinStatus`). */
  hostJoinStatus(joinHandle: string): Promise<{ state: string; reason: string | null }>;
  sessionChallenge(): Promise<SessionChallenge>;
  loginWithKeyForWeb(proof: SignedKeyStatement, request: SiteRequest): Promise<{ code: string }>;
  close(): void;
}

export type ExecutorFactory = (address: string) => Executor;

/** An executor reached through the ad4m client. */
export const ad4mExecutor: ExecutorFactory = (address) => {
  const client = new Ad4mClient(address);
  return {
    hostInfo: () => client.host.info(),
    hostJoin: (did, offerString) => client.host.join(did, offerString),
    hostJoinStatus: (joinHandle) => client.host.joinStatus(joinHandle),
    sessionChallenge: () => client.agent.sessionChallenge(),
    loginWithKeyForWeb: (proof, request) =>
      client.agent.loginWithKeyForWeb(proof, {
        appName: request.app.name,
        appDesc: request.app.description,
        appDomain: new URL(request.origin).host,
        appIconPath: request.app.iconPath,
      }),
    close: () => client.close(),
  };
};

/** The statement's audience: the origin the executor is dialed at, as http(s), never ws(s). */
const audienceOf = (address: string): string => new URL(address.replace(/^ws/, 'http')).origin;

/** Who signs a statement: the identity's scid and the multikey of the key that will sign (the master key, or a linked browser's). */
export interface StatementSigner {
  scid: string;
  key: string;
}

/** An unsigned statement, as `statementBytes` takes it. */
export type Statement = SignedKeyStatement['statement'];
/** A statement with its signature, as the executor takes it. */
export type SignedStatement = SignedKeyStatement;

const base = (who: StatementSigner, address: string, c: SessionChallenge, nowSeconds: number) => ({
  v: 1,
  scid: `did:scid:coasys:1:${who.scid}`,
  key: who.key,
  executor: c.executor,
  audience: audienceOf(address),
  challenge: c.challenge,
  issuedAt: nowSeconds,
});

/** What a web login asks for, signed with it: the executor grants exactly this. */
export interface StatementApp {
  appId: string;
  capabilities: CapabilityInput[];
}

/**
 * The `login` statement of a web client, unsigned: it names the app's origin, the app, its
 * capabilities and the PKCE challenge. Its `client` is always `web`, never `native`: the executor
 * takes a `native` statement as one of a native app on the operator's identity.
 */
export const loginStatement = (
  who: StatementSigner,
  address: string,
  c: SessionChallenge,
  origin: string,
  codeChallenge: string,
  app: StatementApp,
  nowSeconds: number,
): Statement => ({
  ...base(who, address, c, nowSeconds),
  purpose: 'login',
  client: { kind: 'web', origin },
  codeChallenge,
  app,
});

/** The `renew` statement, unsigned, for the grant the app's session holds. */
export const renewStatement = (
  who: StatementSigner,
  address: string,
  c: SessionChallenge,
  origin: string,
  grant: string,
  nowSeconds: number,
): Statement => ({
  ...base(who, address, c, nowSeconds),
  purpose: 'renew',
  client: { kind: 'web', origin },
  grant,
});
