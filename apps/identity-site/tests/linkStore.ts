import {
  bodyHash,
  claim,
  claimBytes,
  CodeChain,
  createLog,
  ed25519Multikey,
  KelChain,
  proofValue,
} from '@coasys/identity-wasm';

import { makeKey, sign } from '../src/browserKey.ts';
import type { Stage } from '../src/look/parts.ts';
import { type MasterKey, type MasterVault, sealMaster } from '../src/masterVault.ts';
import { PhoneRecord } from '../src/record.ts';
import type { MePageDeps } from '../src/screens/me.ts';
import type { Executor, HostInfo } from '../src/session.ts';
import { StoreClient } from '../src/store.ts';
import { memoryBrowserKeyVault, memoryMasterVault, memoryRecordVault } from './vault.ts';

type Offer = { signed: { offer: { offerId: string; expires: number } }; state: string; claim?: unknown };

interface Sealed {
  version: number;
  wrapped: Record<string, string>;
  recoveryKey?: string;
}

/** Canonical JSON of the plain values a record holds. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
const bytes = (text: string) => new TextEncoder().encode(text);

/** The store's signing key, so that its receipts pass the checks of the wasm. */
const head = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const storeKey = `did:key:${ed25519Multikey(new Uint8Array(await crypto.subtle.exportKey('raw', head.publicKey)))}`;

async function receiptOf(scid: string, sealed: Sealed, events: unknown[]) {
  const chain = KelChain.fold(events);
  const { seq, hash } = chain.head() as { seq: number; hash: string };
  chain.free();
  const envelope = bodyHash(bytes(canonical({ recoveryKey: null, recoveryAttestation: null, ...sealed, scid })));
  const receipt = {
    scid,
    version: sealed.version,
    envelope,
    seq,
    kelHash: hash,
    time: Math.floor(Date.now() / 1000),
    store: storeKey,
  };
  const signed = bytes(canonical({ ...receipt, domain: 'coasys:record-receipt' }));
  return { ...receipt, sig: proofValue(new Uint8Array(await crypto.subtle.sign('Ed25519', head.privateKey, signed))) };
}

/** The store's word on the head of a log, as it signs it. */
async function signedHead(scid: string, events: unknown[]) {
  const chain = KelChain.fold(events);
  const { seq, hash } = chain.head() as { seq: number; hash: string };
  chain.free();
  const said = { scid, seq, hash, time: Math.floor(Date.now() / 1000), store: storeKey };
  const signed = bytes(canonical({ ...said, domain: 'coasys:head' }));
  const sig = proofValue(new Uint8Array(await crypto.subtle.sign('Ed25519', head.privateKey, signed)));
  return { ...said, sig };
}

/** The ids a record must be sealed to: the live keys, and the recovery key where it has one. */
function readersOf(events: unknown[], sealed: Sealed): string {
  const chain = KelChain.fold(events);
  const { keys } = chain.state() as { keys: Record<string, { id: string; revoked: number | null }> };
  chain.free();
  const live = Object.values(keys).filter((key) => key.revoked == null);
  return [...live.map((key) => key.id), ...(sealed.recoveryKey ? ['recovery'] : [])].sort().join();
}

/**
 * The store routes a link uses, in memory and with no checks: what the store refuses is tested against the
 * real one in `e2e/link.spec.ts`. It answers at once, with no long poll. `fail(match)` makes the next call
 * whose "METHOD path" contains `match` fail as a lost network does.
 */
export function linkStore() {
  const logs = new Map<string, unknown[]>();
  const offers = new Map<string, Offer>();
  const inbox = new Map<string, { id: string; sealed: string }[]>();
  const records = new Map<string, { record: Sealed; receipt: unknown }>();
  const calls: string[] = [];
  const failures: string[] = [];
  let closed = false;
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  const http = (async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname;
    await new Promise((r) => setTimeout(r, 1));
    // The test is over: a link that it left on a screen asks no more.
    if (closed) return new Promise<never>(() => undefined);
    const method = init?.method ?? 'GET';
    const call = `${method} ${path}`;
    calls.push(call);
    const failure = failures.findIndex((match) => call.includes(match));
    if (failure >= 0) {
      failures.splice(failure, 1);
      throw new TypeError('Failed to fetch');
    }
    if (path.startsWith('/v1/private/')) {
      const scid = decodeURIComponent(path.split('/')[3]);
      const held = records.get(scid);
      if (method === 'GET') return held ? answer(held) : answer({}, 404);
      const record = JSON.parse(init!.body as string) as Sealed;
      const events = logs.get(scid)!;
      if (Object.keys(record.wrapped).sort().join() !== readersOf(events, record))
        return answer({ error: 'wrapped' }, 400);
      const receipt = await receiptOf(scid, record, events);
      // Read now: another write may have come in, as at the real store.
      if (record.version !== (records.get(scid)?.record.version ?? 0) + 1) return answer({ error: 'version' }, 409);
      records.set(scid, { record, receipt });
      return answer({ version: record.version, receipt });
    }
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    const [, , kind, id, offerId, action] = path.split('/').map(decodeURIComponent);
    if (kind === 'keys') {
      for (const [scid, events] of logs) {
        const chain = KelChain.fold(events);
        const { masters } = chain.state() as { masters: { sign: string }[] };
        chain.free();
        if (masters.some((master) => master.sign === id)) return answer({ did: `did:scid:coasys:1:${scid}` });
      }
      return answer({}, 404);
    }
    if (kind === 'logs' && method === 'GET') {
      const events = logs.get(id);
      if (!events) return answer({}, 404);
      const appendedAt = events.map((_, i) => 1_700_000_000 + i);
      return answer({ events, appendedAt, head: await signedHead(id, events), vouched: false });
    }
    if (kind === 'logs') {
      // As the real store: a log that does not replay with the new events takes none of them.
      try {
        KelChain.fold([...(logs.get(id) ?? []), ...body.events]).free();
      } catch {
        return answer({ error: 'prev' }, 409);
      }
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
    store: new StoreClient('https://store.test', storeKey, http),
    logs,
    offers,
    records,
    calls,
    fail: (match: string) => void failures.push(match),
    close: () => void (closed = true),
  };
}

/** What `/me` needs, for the phone of `phoneWithIdentity`. */
export const mePage = (
  net: ReturnType<typeof linkStore>,
  phone: Awaited<ReturnType<typeof phoneWithIdentity>>,
  stage: Stage,
): MePageDeps => ({
  stage,
  vault: phone.vault,
  linked: memoryBrowserKeyVault().vault,
  state: phone.state.vault,
  store: net.store,
  record: phone.record,
  apps: { 'https://app.test': 'Coasys' },
  onRemoved: () => undefined,
});

/** A phone: an identity in the store, with its master key sealed in the phone's vault. */
export async function phoneWithIdentity(net: ReturnType<typeof linkStore>, seed = 3) {
  const entropy = new Uint8Array(16).fill(seed);
  const made = createLog(entropy) as { scid: string; events: unknown[]; master: MasterKey };
  net.logs.set(made.scid, made.events);
  const kept = memoryMasterVault();
  await sealMaster(kept.vault, made.scid, made.master);
  return { vault: kept.vault, scid: made.scid, entropy, ...recordOn(net, kept.vault) };
}

/** The record of a page with the master key in `vault`, on storage of its own. */
export function recordOn(net: ReturnType<typeof linkStore>, vault: MasterVault, state = memoryRecordVault()) {
  const record = new PhoneRecord({
    vault,
    state: state.vault,
    store: net.store,
    name: 'Safari on iOS',
    sleep: async () => undefined,
  });
  return { record, state };
}

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
/** The text behind base58. Offer strings and device strings hold JSON, so no byte in front is zero. */
export function unbase58(text: string): string {
  let number = 0n;
  for (const char of text) number = number * 58n + BigInt(BASE58.indexOf(char));
  const hex = number.toString(16);
  return Buffer.from(hex.padStart(hex.length + (hex.length % 2), '0'), 'hex').toString();
}

export function base58(text: string): string {
  let number = BigInt(`0x${Buffer.from(text).toString('hex')}`);
  let out = '';
  for (; number > 0n; number /= 58n) out = BASE58[Number(number % 58n)] + out;
  return out;
}

/** What an offer string holds. */
const openOfferString = (text: string) =>
  JSON.parse(unbase58(text.split(':').at(-1)!)) as { scid: string; offerId: string; s: string };

/**
 * A host: it knows nobody until a join, which claims the person's offer with a key it makes, as the real one
 * does. `keys` are the signing keys it made.
 */
export function hostOn(net: ReturnType<typeof linkStore>, info: Partial<HostInfo> = {}) {
  const keys: string[] = [];
  const executor: Executor = {
    hostInfo: async () => ({ multiUser: true, name: 'Garden', full: false, runByCoasys: false, ...info }),
    hostJoin: async (_did, offerString) => {
      const { scid, offerId, s } = openOfferString(offerString);
      const signedOffer = net.offers.get(offerId)!.signed;
      const ticket = { store: net.store.base, scid, offerId, s, signedOffer };
      const key = await makeKey();
      const coSig = await sign(key, claimBytes(ticket, key.signMultikey, key.encMultikey, false));
      const reveal = new CodeChain().revealFor(offerId)!;
      const body = claim(ticket, key.signMultikey, key.encMultikey, false, 'host', coSig, reveal) as object;
      await net.store.claim(scid, offerId, { ...body, reveal: undefined });
      keys.push(key.signMultikey);
      return { joinHandle: 'j1' };
    },
    hostJoinStatus: async () => ({ state: 'active', reason: null }),
    sessionChallenge: async () => ({ challenge: 'ch', executor: 'did:key:zExec' }) as never,
    loginWithKeyForWeb: async () => {
      if (!keys.length) throw new Error('login refused: not-known');
      return { code: 'code-1' };
    },
    close: () => undefined,
  };
  return { executor, keys };
}
