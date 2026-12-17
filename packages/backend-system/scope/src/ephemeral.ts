/**
 * The ephemeral port over a scope's `SIGNAL` — the one signal that exists for exactly this traffic.
 *
 * A channel is a `TAG`; `publish` is `SIGNAL ( TAG t, ?TO <did>, PAYLOAD ( JSON <text> ) )`;
 * `onMessage` is `scope.on('signal:<tag>')`. The payload is opaque JSON on a `JSON` carrier node —
 * the signal grammar asks for a tree, not for a specific vocabulary — and the scope stamps the push
 * with the emitter's provenance, which is what makes `from` transport-asserted rather than
 * self-declared (`authenticatedSender: true`).
 *
 * Honest edges, all reported in MAPPING.md:
 * - `TO` is a real unicast on both implementations today — `unicast: 'native'`. Neither fan-out
 *   plus local filtering nor the proof an `U`-send writes is needed for what this port carries.
 * - `ownClients` cannot be said: both implementations deliver to *other* agents' views only, so a
 *   second client of this agent hears nothing. Channels opened with it behave as without it.
 * - A send is confirmed by the scope's RECEIPT — `send-acked`, not delivery.
 */
import { get, isRefusal, t } from '@ad4m-spec/core';
import type {
  DatasetHandle,
  EphemeralCapabilities,
  EphemeralChannel,
  EphemeralPort,
  EphemeralScope,
  PublishResult,
} from '@we/backend-shared';

import type { ScopeDataset } from './scopeData';

export const scopeEphemeralCapabilities: EphemeralCapabilities = {
  fanout: true,
  unicast: 'native',
  reliability: 'send-acked',
  // Peers gossip liveness; a scope does not report a view detaching.
  heartbeatRequired: true,
  authenticatedSender: true,
};

/** The payload rides one `JSON <text>` carrier — the tree the grammar asks for. */
const encodePayload = (payload: unknown) => t('JSON', JSON.stringify(payload ?? null));
const decodePayload = (tree: { value?: unknown }): unknown => {
  try {
    return JSON.parse(typeof tree.value === 'string' ? tree.value : 'null');
  } catch {
    return undefined;
  }
};

/**
 * `SIGNAL`-backed ephemeral channels over the dataset's scope. `TO` reaches native unicast; the
 * sender's own views are not echoed (the scope's rule), so `ownClients` is a no-op here.
 */
export function createScopeEphemeralPort(): EphemeralPort {
  return (dataset: DatasetHandle) => {
    const entry = dataset as ScopeDataset | undefined;
    if (!entry || typeof entry !== 'object' || !('scope' in entry)) return null;
    const scope = entry.scope;
    const channels = new Map<string, EphemeralChannel>();
    const unsubs: (() => void)[] = [];

    const epScope: EphemeralScope = {
      capabilities: scopeEphemeralCapabilities,
      channel(tag, options) {
        const existing = channels.get(tag);
        if (existing) return existing;
        const watchers = new Set<(result: PublishResult) => void>();
        const report = (result: PublishResult) => watchers.forEach((cb) => cb(result));
        const channel: EphemeralChannel = {
          publish(payload, to) {
            const t0 = Date.now();
            void scope
              .send(
                // SIGNAL is its own signal (spec §4, §8.15), never a statement under EMIT: it is not
                // stored, and both scopes refuse it wrapped.
                t(
                  'SIGNAL',
                  undefined,
                  t('TAG', tag),
                  ...(to?.agentId !== undefined ? [t('TO', to.agentId)] : []),
                  t('PAYLOAD', undefined, encodePayload(payload)),
                ),
              )
              .then((answer) => {
                report(
                  isRefusal(answer)
                    ? {
                        ok: false,
                        ms: Date.now() - t0,
                        error: `SIGNAL refused: ${JSON.stringify(get(answer, 'KIND') ?? '')} ${JSON.stringify(get(answer, 'WHAT') ?? '')} ${JSON.stringify(get(answer, 'MESSAGE') ?? '')}`,
                      }
                    : { ok: true, ms: Date.now() - t0 },
                );
              })
              .catch((error: unknown) => {
                report({
                  ok: false,
                  ms: Date.now() - t0,
                  error: error instanceof Error ? error.message : String(error),
                });
              });
          },
          onMessage(cb) {
            const unsub = scope.on(`signal:${tag}`, (answer) => {
              const from = typeof answer.provenance?.author === 'string' ? answer.provenance.author : '';
              cb(from, decodePayload(answer));
            });
            unsubs.push(unsub);
            return unsub;
          },
          onPublishResult(cb) {
            watchers.add(cb);
            return () => watchers.delete(cb);
          },
        };
        void options; // coalesce is a consumer hint; ownClients has no signal vocabulary (see header)
        channels.set(tag, channel);
        return channel;
      },
      dispose() {
        for (const unsub of unsubs.splice(0)) unsub();
        channels.clear();
      },
    };
    return epScope;
  };
}
