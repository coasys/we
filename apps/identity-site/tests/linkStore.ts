import { createLog } from '@coasys/identity-wasm';

import { type MasterKey, sealMaster } from '../src/masterVault.ts';
import { StoreClient } from '../src/store.ts';
import { memoryMasterVault } from './vault.ts';

type Offer = { signed: { offer: { offerId: string; expires: number } }; state: string; claim?: unknown };

/**
 * The store routes a link uses, in memory and with no checks: what the store refuses is tested against the
 * real one in `e2e/link.spec.ts`. It answers at once, with no long poll. `fail(match)` makes the next call
 * whose "METHOD path" contains `match` fail as a lost network does.
 */
export function linkStore() {
  const logs = new Map<string, unknown[]>();
  const offers = new Map<string, Offer>();
  const inbox = new Map<string, { id: string; sealed: string }[]>();
  const calls: string[] = [];
  const failures: string[] = [];
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  const http = (async (input: string, init?: RequestInit) => {
    await new Promise((r) => setTimeout(r, 1));
    const method = init?.method ?? 'GET';
    const path = new URL(input).pathname;
    const call = `${method} ${path}`;
    calls.push(call);
    const failure = failures.findIndex((match) => call.includes(match));
    if (failure >= 0) {
      failures.splice(failure, 1);
      throw new TypeError('Failed to fetch');
    }
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    const [, , kind, id, offerId, action] = path.split('/').map(decodeURIComponent);
    if (kind === 'logs' && method === 'GET') {
      const events = logs.get(id);
      return events ? answer({ events, appendedAt: events.map((_, i) => 1_700_000_000 + i) }) : answer({}, 404);
    }
    if (kind === 'logs') {
      logs.set(id, [...(logs.get(id) ?? []), ...body.events]);
      for (const offer of offers.values()) if (offer.state === 'claimed') offer.state = 'spent';
      return answer({}, 201);
    }
    if (kind === 'inbox') {
      const address = path.split('/')[4];
      if (method === 'PUT') inbox.set(address, [...(inbox.get(address) ?? []), { id: 'm1', sealed: body.sealed }]);
      if (method === 'DELETE') inbox.delete(address);
      return answer(method === 'GET' ? (inbox.get(address) ?? []) : {});
    }
    if (method === 'POST' && !offerId) offers.set(body.offer.offerId, { signed: body, state: 'open' });
    else if (method === 'GET' && !offerId) {
      const live = [...offers.values()].filter((o) => o.state === 'open' || o.state === 'claimed');
      return answer(live.map((o) => ({ offer: o.signed, state: { state: o.state, claim: o.claim } })));
    } else {
      const offer = offers.get(offerId);
      if (!offer) return answer({}, 404);
      if (method === 'DELETE') offer.state = 'cancelled';
      else if (action === 'state') return answer({ state: offer.state });
      else if (offer.state !== 'open') return answer({ error: 'gone', state: offer.state }, 410);
      else {
        const { offerId: _offer, s: _secret, ...view } = body;
        offer.state = 'claimed';
        offer.claim = { canKeepMaster: false, ...view, claimedAt: 1_700_000_000 };
      }
    }
    return answer({}, 201);
  }) as typeof fetch;

  return {
    store: new StoreClient('https://store.test', 'did:key:z6Mkp4kx9jBay2TaFCXjmk9ocNv91pJyU8P1xznvGRFCxmux', http),
    logs,
    offers,
    calls,
    fail: (match: string) => void failures.push(match),
  };
}

/** A phone: an identity in the store, with its master key sealed in the phone's vault. */
export async function phoneWithIdentity(net: ReturnType<typeof linkStore>, seed = 3) {
  const made = createLog(new Uint8Array(16).fill(seed)) as { scid: string; events: unknown[]; master: MasterKey };
  net.logs.set(made.scid, made.events);
  const kept = memoryMasterVault();
  await sealMaster(kept.vault, made.scid, made.master);
  return { vault: kept.vault, scid: made.scid };
}
