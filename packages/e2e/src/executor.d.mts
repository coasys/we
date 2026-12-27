import type { Ad4mClient } from '@coasys/ad4m';

import type { IdentityStore } from './identity-tools.mjs';

export { sleep } from './waits.mjs';

/** The prefix of every data directory `startExecutor` makes in the temp dir. */
export const DATA_PREFIX: 'we-live-web-';

/** A TCP port free on 127.0.0.1 a moment ago. */
export function freePort(): Promise<number>;

export interface StartExecutorOptions {
  /** A hosted node's mode (default `true`); `false` runs one agent, as a desktop does. */
  multiUser?: boolean;
  /** Also serve the MCP endpoint (default `false`). */
  mcp?: boolean;
  /** Added to the executor's environment. */
  env?: Record<string, string>;
  /** Run Holochain (default `true`); `false` for an executor that never syncs. */
  holochain?: boolean;
  /**
   * Start an identity-store and point the executor at it, so `mintTenant` can join people to it.
   * Default: the value of `multiUser`. Needs ad4m's `identity-store` (`AD4M_TARGET_DIR`).
   */
  tenants?: boolean;
  /** The executor to run; default the one `scripts/ad4m-executor.mjs` chooses. */
  binary?: string;
  /** The main agent's passphrase. */
  passphrase?: string;
  /** How long to wait for the API to answer, in ms. Default two minutes. */
  readyTimeout?: number;
  /** Where the executor's output is written when it stops; default `WE_LIVE_LOG`. */
  logFile?: string;
  /** A bootstrap seed file to start from instead of the executor's own; default `AD4M_SEED`. */
  seed?: string;
  /**
   * Settings for languages by address, or the path of a JSON file of them; written after `init`.
   * Default `AD4M_LANGUAGE_SETTINGS`.
   */
  languageSettings?: string | Record<string, unknown>;
}

export interface Executor {
  /** `http://127.0.0.1:<port>`. */
  url: string;
  /** The admin credential: in multi-user mode, the node's operator. */
  adminCredential: string;
  /** A client signed in with the admin credential. Closed by `stop`. */
  admin: Ad4mClient;
  /** `http://127.0.0.1:<port>/mcp` when started with `mcp`. */
  mcpUrl?: string;
  multiUser: boolean;
  /** The identity-store the executor's tenants join through; `null` when started without `tenants`. */
  identityStore: IdentityStore | null;
  /** The clients `mintTenant` made on it; `stop` closes them. */
  tenantClients: Ad4mClient[];
  dataPath: string;
  /** The executor process's pid, for a suite that reads its CPU or memory off `/proc`. */
  pid: number;
  /** Everything the executor has written to stdout and stderr, in chunks, as it arrives. */
  output: string[];
  /** `output`, joined. */
  log(): string;
  /** Stops it (SIGTERM, then SIGKILL after ten seconds) and removes its data. Idempotent. */
  stop(): Promise<void>;
}

export function startExecutor(options?: StartExecutorOptions): Promise<Executor>;

/** A model on a server: the endpoint's name, URL and optional key, and the id the server knows the model by. */
export interface ModelServer {
  name?: string;
  /** Ends in `/v1`, as an OpenAI client is given one. */
  baseUrl: string;
  /** Left out: no key is sent. */
  apiKey?: string;
  model: string;
}

/** A language model's server, with how the executor talks to it. Each field left out: the executor's default. */
export interface LlmServer extends ModelServer {
  /** Default `OPEN_AI_COMPATIBLE`. `LLAMA_SERVER` sends `enable_thinking: false`. */
  kind?: 'OPEN_AI_COMPATIBLE' | 'LLAMA_SERVER' | 'VLLM' | 'OPEN_AI' | 'OLLAMA' | 'ANTHROPIC';
  /** Send tools as tool definitions rather than in the prompt. */
  nativeTools?: boolean;
  /** How long one request may take, queueing included. */
  requestTimeoutSecs?: number;
  /** The context the server gives one request. */
  maxNumCtx?: number;
}

/**
 * Registers an endpoint of `server.kind` (default `OPEN_AI_COMPATIBLE`, capability `chat`) and an
 * `LLM` model on it, and makes that model the executor's default language model. Resolves with the
 * model's id.
 */
export function registerLlm(admin: Pick<Ad4mClient, 'ai'>, server: LlmServer): Promise<string>;

/**
 * Registers an `OPEN_AI_AUDIO` endpoint (capability `transcription`) and a `TRANSCRIPTION` model on
 * it, and makes that model the executor's default transcription model. Resolves with the model's id.
 */
export function registerTranscriber(admin: Pick<Ad4mClient, 'ai'>, server: ModelServer): Promise<string>;
