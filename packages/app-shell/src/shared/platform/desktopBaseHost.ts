/**
 * The desktop's base host: this computer's custody service keeps the identity, and this computer runs
 * its own executor. The servers the account was given are listed too. Every row is had through that
 * executor's connector, which reads the server the shell records for the account and signs in to it
 * with this computer's device key; picking a row is what records it.
 *
 * Shared by both desktop shells, each passing what it has: Electron its preload bridge
 * (`window.electron.custody`, `executor`, `servers`), Tauri its `identity_*` commands. The doors are
 * the custody service's own steps — make the identity (`create`), show this computer's code for a
 * device of the identity to add (`show-code`), bring it back from the 12 words (`restore`) — each run
 * in the shell's identity window, which is the only place a secret is shown or typed. A shell with no
 * custody service (Electron on Windows) keeps no identity here, and the base app asks none of it.
 *
 * Those steps run against the executor's agent, which only a session makes ("Create account") or
 * unlocks ("Sign in"). Until it is unlocked the base app offers that instead of the doors.
 *
 * It names no backend: each shell passes the reader that turns its custody service's state into the
 * neutral view (`readCustody` from `@we/backend-ad4m` for AD4M's), and the read of its executor's agent
 * (`readLocalAgent`).
 */
import type {
  AgentSessionStatus,
  IdentityChange,
  IdentityChangeOutcome,
  IdentityCustodyView,
} from '@we/backend-shared';

import type { BackendConnector } from '../backend';
import { addressHost, type DirectoryDeps, parseHostAddress, readHostDirectory } from '../connect/hostDirectory';
import { problemWords } from '../connect/hostedSignIn';
import { DEFAULT_HOSTING_INDEX } from '../hosting/indexClient';
import type { BaseConnection, BaseExecutor, BaseExecutorState, BaseHost, BaseIdentitySource } from './baseHost';

/** A desktop shell's custody service: `State` is its public state as it answers it. */
export interface DesktopCustody<State> {
  publicState(): Promise<State>;
  /** Opens the service's own window on a change; resolves with how it ended there. */
  open(change: IdentityChange): Promise<IdentityChangeOutcome>;
  /** False where the service takes no 12 words on this computer. */
  takesWords?: boolean;
}

/**
 * The servers the signed-in account was given, and the one it is served by (`null`: this computer),
 * as the desktop shell keeps them. The base app writes it only when the person picks a row; Settings
 * writes it too, and the next boot's connector is what reads it.
 */
export interface DesktopServers {
  list(): Promise<{ servers: { address: string; name: string }[]; serving: string | null }>;
  choose(address: string | null): Promise<void>;
  /** Lists a server by its address; absent where the shell takes none from the base app. */
  add?(server: { address: string; name: string }): Promise<void>;
}

export interface DesktopHostOptions<State> {
  /** The custody service; absent where the shell runs none. */
  custody?: DesktopCustody<State>;
  /** The custody service's public state, read into the neutral view. */
  readCustody: (state: State) => IdentityCustodyView;
  /** This computer's agent, read from its executor with no session. */
  readAgent: () => Promise<AgentSessionStatus>;
  /** This computer's executor, as the shell reports it; absent where it does not say. */
  executor?: BaseExecutor;
  /** The connector to this computer's executor. */
  local: BackendConnector;
  servers?: DesktopServers;
  /** What reads the hosting index: the page's `fetch` and timers by default. */
  directory?: DirectoryDeps;
  /** The hosting index's address; the build network's by default. */
  index?: string;
}

/** How a desktop shell reports its executor: asked, heard, and tried again, all asynchronously. */
export interface ExecutorBridge {
  state(): Promise<BaseExecutorState>;
  onState(listener: (state: BaseExecutorState) => void): () => void;
  start(): Promise<unknown>;
  /** The tray's "Startup settings…": open Settings where the executor's are. Hands back its unsubscribe. */
  onOpenSettings?(listener: () => void): () => void;
}

/** What the shell says about its executor, as a state; anything else is a failure with no reason. */
function asState(value: unknown): BaseExecutorState {
  const v = value as { phase?: unknown; reason?: unknown; stopped?: unknown } | null;
  if (v?.phase === 'starting' || v?.phase === 'ready') return { phase: v.phase };
  if (v?.phase === 'failed') {
    const reason = typeof v.reason === 'string' ? v.reason : '';
    // Stopped after it ran, rather than failing to start: the base takes the window back for it.
    return v.stopped === true ? { phase: 'failed', reason, stopped: true } : { phase: 'failed', reason };
  }
  return { phase: 'failed', reason: 'Something went wrong.' };
}

/**
 * The shell's executor as the base app reads it, which is at once: "starting" until the shell's first
 * answer, then whatever the shell last said. A change heard before that answer is newer than it, so
 * the answer is dropped then.
 */
export function bridgedExecutor(bridge: ExecutorBridge): BaseExecutor {
  let current: BaseExecutorState = { phase: 'starting' };
  // How many changes the shell has sent: an answer is stale if one arrived after it was asked for.
  let heard = 0;
  const listeners = new Set<(state: BaseExecutorState) => void>();
  const set = (next: BaseExecutorState) => {
    current = next;
    for (const listener of listeners) listener(next);
  };
  const failed = (error: unknown): BaseExecutorState => ({
    phase: 'failed',
    reason: shellRefusal(error),
  });
  bridge.onState((next) => {
    heard += 1;
    set(asState(next));
  });
  void bridge.state().then(
    (answer) => {
      if (heard === 0) set(asState(answer));
    },
    (error: unknown) => {
      if (heard === 0) set(failed(error));
    },
  );
  return {
    state: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async start() {
      const asked = heard;
      set({ phase: 'starting' });
      let answer: BaseExecutorState;
      try {
        answer = asState(await bridge.start());
      } catch (error) {
        answer = failed(error);
      }
      if (heard === asked) set(answer);
    },
  };
}

export const WORDS_HERE_OFF = 'Restore on another computer, then link this one.';

const NOT_ANSWERING = "This computer isn't answering yet.";

/**
 * What the shell refused, as a sentence: Electron wraps every refusal of a call to its main process in
 * `Error invoking remote method '<channel>': Error: …`, which names the channel and not the reason.
 */
export function shellRefusal(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '');
}

/** The custody service as the base app's identity source. */
export function custodyIdentitySource<State>(
  custody: DesktopCustody<State>,
  readCustody: (state: State) => IdentityCustodyView,
  readAgent: () => Promise<AgentSessionStatus>,
): BaseIdentitySource {
  return {
    state: async () => {
      try {
        return readCustody(await custody.publicState());
      } catch (error) {
        throw new Error(shellRefusal(error));
      }
    },
    signInFirst: async () => {
      let agent: AgentSessionStatus;
      try {
        agent = await readAgent();
      } catch {
        // The backend's own words name its internals.
        throw new Error(NOT_ANSWERING);
      }
      if (!agent.hasAgent) return 'create-account';
      return agent.unlocked ? null : 'sign-in';
    },
    doors: {
      make: { step: { kind: 'create' } },
      link: { step: { kind: 'show-code' } },
      words: custody.takesWords === false ? { step: null, note: WORDS_HERE_OFF } : { step: { kind: 'restore' } },
    },
    open: async (step) => {
      // A computer joins by showing its code, never by a phone's offer page.
      if (step.kind === 'join') return 'failed';
      return custody.open(step);
    },
  };
}

export const THIS_COMPUTER_CONNECTION: BaseConnection = {
  id: 'this-device',
  kind: 'this-device',
  label: 'This computer',
  detail: 'Available while this computer is on',
};

const SERVER_PREFIX = 'server:';

/** The answers a client gives for no answer at all: a socket that failed, a call that timed out. */
const NO_ANSWER = [0, 408, 502, 503, 504];

/** Whether a server failed for want of a network rather than by its answer. */
export function serverUnreachable(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === 'number' && NO_ANSWER.includes(status)) return true;
  const message = error instanceof Error ? `${error.name}: ${error.message}` : typeof error === 'string' ? error : '';
  return /failed to fetch|networkerror|network request failed|err_internet_disconnected|err_name_not_resolved|err_connection|econnrefused|enotfound|etimedout|socket (?:hang up|closed)|websocket (?:closed|error)|connection (?:closed|refused|reset|lost)|timed? ?out/i.test(
    message,
  );
}

/** The page's own `fetch` and timers: a desktop shell's renderer has both. */
function globalDirectoryDeps(): DirectoryDeps {
  return {
    fetch: (input, init) => fetch(input, init),
    timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id as never) },
  };
}

/** A server the account was given, as a row of the choice. */
export function serverConnection(server: { address: string; name: string }): BaseConnection {
  return {
    id: `${SERVER_PREFIX}${server.address}`,
    kind: 'server',
    label: server.name || server.address,
    detail: server.address,
    address: server.address,
  };
}

export function desktopBaseHost<State>(options: DesktopHostOptions<State>): BaseHost {
  const servers = options.servers;
  const add = servers?.add ? (server: { address: string; name: string }) => servers.add!(server) : undefined;
  return {
    kind: 'computer',
    ...(options.custody
      ? { identity: custodyIdentitySource(options.custody, options.readCustody, options.readAgent) }
      : {}),
    ...(options.executor ? { executor: options.executor } : {}),
    // A host by its address is a server of the account: this computer's executor signs in to it with
    // its device key, so the row is added to the account's list and picked like any other.
    ...(add
      ? {
          hosted: {
            directory: () =>
              readHostDirectory(options.index ?? DEFAULT_HOSTING_INDEX, options.directory ?? globalDirectoryDeps()),
            async addByAddress(typed: string) {
              const parsed = parseHostAddress(typed);
              if (parsed.problem) throw new Error(problemWords(parsed.problem, typed));
              // The desktop's server list keeps only the origin; return the same address it stores.
              const address = new URL(parsed.address).origin;
              const server = { address, name: addressHost(address) };
              await add(server);
              return serverConnection(server);
            },
          },
        }
      : {}),
    connections: async () => {
      const listed = servers ? (await servers.list()).servers : [];
      return [THIS_COMPUTER_CONNECTION, ...listed.map(serverConnection)];
    },
    connector: async (connection, how) => {
      /*
        Only a pick writes the record, including one handed off late (`BaseHandOff.chosen`). A resume
        (the next boot, a reload after Settings chose a server, "Try again" after a session) leaves it as it is, or it
        would put the account back on this computer.
        A server's row has the same connector: it brings this computer's executor up, then signs in
        to the recorded server with this computer's device key, never its admin credential.
      */
      if (servers && how?.chosen) {
        await servers.choose(connection.kind === 'this-device' ? null : connection.id.slice(SERVER_PREFIX.length));
      }
      return options.local;
    },
    isUnreachable: serverUnreachable,
    online: () => globalThis.navigator?.onLine ?? true,
  };
}
