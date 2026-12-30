/** The prefix of the identity-store's data directory in the temp dir. */
export const STORE_PREFIX: 'we-live-web-store-';

/**
 * The path of `identity-store` or `holder`: `AD4M_IDENTITY_STORE` / `AD4M_HOLDER`, else under
 * `AD4M_TARGET_DIR`. Throws, saying how to point at it, when there is none.
 */
export function identityProgram(name: 'identity-store' | 'holder', env?: Record<string, string | undefined>): string;

/** A running identity-store on a database of its own. */
export interface IdentityStore {
  url: string;
  /** Its public key, which a host lists in `AD4M_IDENTITY_STORE_KEYS`. */
  key: string;
  /** The settings that point an executor at this store. */
  executorEnv(): Record<string, string>;
  /** Stops it and removes its database. */
  stop(): Promise<void>;
}

export function startIdentityStore(
  port: number,
  options?: { env?: Record<string, string | undefined> },
): Promise<IdentityStore>;

/** The test holder: the identity client's flows over JSON lines. */
export class Holder {
  constructor(env?: Record<string, string | undefined>);
  /** Sends one command; resolves with its answer, rejects with its `error`. */
  send(command: { cmd: string; [key: string]: unknown }, ms?: number): Promise<Record<string, any>>;
  stop(): Promise<void>;
}
