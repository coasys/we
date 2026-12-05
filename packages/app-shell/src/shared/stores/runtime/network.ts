/**
 * The peer network's diagnostics, over `RuntimeAdminPort`: its metrics, the peer records this node
 * holds, adding records pasted from another machine, and restarting the networking layer. Part of
 * `RuntimeStore` — see `../RuntimeStore.ts`.
 *
 * Strictly manual. It is a diagnostic, and fetching one nobody asked for spends a round trip on a
 * snapshot that is stale the moment it lands — so nothing here is read when the settings open.
 */
import type { RuntimeAdminPort } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';

import { distinctSignal } from '../../distinctSignal';
import type { PlatformPort } from '../../platform/port';
import type { Toasts } from '../../toasts';
import type { RuntimeStore } from '../RuntimeStore';
import type { RuntimeCalls } from './calls';

/** The runtime store's members this part provides. */
export type NetworkDiagnostics = Pick<
  RuntimeStore,
  | 'canManageNetwork'
  | 'canRestartNetwork'
  | 'networkMetrics'
  | 'peerInfos'
  | 'peerInfosReadable'
  | 'loadNetworkMetrics'
  | 'copyNetworkMetrics'
  | 'restartNetwork'
  | 'loadPeerInfos'
  | 'copyPeerInfos'
  | 'addPeerInfos'
>;

export interface NetworkDiagnosticsDeps {
  reactivity: ReactivityPort;
  toasts: Pick<Toasts, 'success' | 'error'>;
  calls: Pick<RuntimeCalls, 'run' | 'setError'>;
  /** The running backend's admin port, when it has one. */
  runtime: () => RuntimeAdminPort | undefined;
  /** The clipboard the metrics and peer records are copied to. */
  platform: Pick<PlatformPort, 'copyText'>;
}

export function createNetworkDiagnostics(deps: NetworkDiagnosticsDeps): NetworkDiagnostics {
  const { reactivity, toasts, runtime, platform } = deps;
  const { memo, batch } = reactivity;
  const { run, setError } = deps.calls;
  // Every write skips a value the signal already holds, so a reader wakes only for a change.
  const signal = <T>(initial: T) => distinctSignal(reactivity, initial);

  const [networkMetrics, setNetworkMetrics] = signal('');
  const [peerInfos, setPeerInfos] = signal<string[]>([]);
  const [peerInfosReadable, setPeerInfosReadable] = signal('');

  const canManageNetwork = memo(() => !!runtime()?.networkMetrics);
  const canRestartNetwork = memo(() => !!runtime()?.restartNetwork);

  /**
   * Cleared before the fetch rather than replaced after it. The metrics are a snapshot somebody asked
   * for in order to see *now*, and the conductor can take seconds to dump them — showing the previous
   * snapshot meanwhile presents old numbers as the answer to a new question.
   */
  async function loadNetworkMetrics(): Promise<void> {
    setNetworkMetrics('');
    const metrics = await run('loadNetworkMetrics', () => runtime()?.networkMetrics?.());
    if (metrics.ok && metrics.value !== undefined) setNetworkMetrics(metrics.value);
  }

  /**
   * Copies the metrics on screen, for pasting into an issue or a chat.
   *
   * Takes no text on purpose. A template-reachable "copy this string" would let any template put
   * words of its choosing on somebody's clipboard behind an innocent-looking button — the address
   * swap is the classic use — so each copy the app offers names what it copies, as `copyShareLink`
   * does.
   */
  async function copyNetworkMetrics(): Promise<void> {
    const metrics = networkMetrics();
    if (!metrics) return;
    if (await platform.copyText(metrics)) toasts.success('Network metrics copied');
    else toasts.error('Could not copy the network metrics');
  }

  async function restartNetwork(): Promise<void> {
    await run('restartNetwork', () => runtime()?.restartNetwork?.());
  }

  async function loadPeerInfos(): Promise<void> {
    const infos = await run('loadPeerInfos', () => runtime()?.peerInfos?.());
    if (!infos.ok || !infos.value) return;
    const { records, readable } = infos.value;
    batch(() => {
      setPeerInfos(records);
      setPeerInfosReadable(readable);
    });
  }

  /**
   * Copies the records `loadPeerInfos` fetched, as the JSON array `addPeerInfos` reads back — so
   * what one machine copies is exactly what the other pastes. Takes no text, for the reason
   * `copyNetworkMetrics` gives.
   */
  async function copyPeerInfos(): Promise<void> {
    const infos = peerInfos();
    if (!infos.length) return;
    if (await platform.copyText(JSON.stringify(infos))) toasts.success('Peer records copied');
    else toasts.error('Could not copy the peer records');
  }

  /**
   * Takes the pasted blob as one string. Peer infos are exchanged by copy-paste when discovery
   * fails, and what gets pasted is whatever the other machine printed — a JSON array, or one
   * record per line. Accepting both here means the user is not asked to reformat it first.
   *
   * Resolves whether the records were added. An `$invoke`'s `onSuccess` fires whenever the call
   * settles, and this one never rejects — `run` catches — so a template that cleared the paste box
   * in `onSuccess` threw away somebody's pasted records on exactly the attempt that failed and they
   * would want to retry. It reads `result` instead.
   */
  async function addPeerInfos(infos: string): Promise<boolean> {
    const parsed = parsePeerInfos(infos);
    if (!parsed.length) {
      setError('Could not read any peer info from that text');
      return false;
    }
    if (!(await run('addPeerInfos', () => runtime()?.addPeerInfos?.(parsed))).ok) return false;
    toasts.success(`Added ${parsed.length} peer ${parsed.length === 1 ? 'record' : 'records'}`);
    await loadPeerInfos();
    return true;
  }

  return {
    canManageNetwork,
    canRestartNetwork,
    networkMetrics,
    peerInfos,
    peerInfosReadable,
    loadNetworkMetrics,
    copyNetworkMetrics,
    restartNetwork,
    loadPeerInfos,
    copyPeerInfos,
    addPeerInfos,
  };
}

/** JSON array first, then one-per-line. Exported for the test that pins both shapes. */
export function parsePeerInfos(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
  } catch {
    // Not JSON — fall through to the line-separated reading.
  }
  return trimmed
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}
