/**
 * The AD4M implementation of {@link HostingAdminPort}: the executor's Unyt (HoloFuel) wallet,
 * host rates, free hosting and per-user credits, as the ADAM launcher's Hosting screen calls them.
 *
 * Each method wraps one executor RPC (`runtime.unyt*`, `runtime.*HostRates`,
 * `runtime.*FreeHostingEnabled`, `user.*`). They are reached through `client.runtime` by name
 * through {@link HostingRpc} rather than the SDK's declared types, so this compiles against an SDK
 * that predates them; an executor without one answers "method not found" and the
 * missing-methods registry records it, as for every other call.
 *
 * `sendHot` wraps `runtime.unytSendHot`; the executor accepts it only with the admin credential on
 * this machine, and the app shell gates it behind a review and a typed confirmation. `models`
 * reads `ai.getModels`, because AI host rates are keyed by model name. Not here on purpose: any
 * reset — origin/dev has no reset RPC for the Unyt cell. `unytReinstallDna` is a reinstall of the
 * same DNA, not a reset, and `join(…, true)` already covers replacing a foreign one.
 */
import type {
  HostingAdminPort,
  HostingBalance,
  HostingHistory,
  HostingModel,
  HostingRate,
  HostingSnapshot,
  HostingUser,
} from '@we/backend-shared';

import { toReadableJson } from './readableJson';

/** The executor RPCs this adapter calls, as `@coasys/ad4m`'s `RuntimeClient` on ad4m dev names them. */
export interface HostingRpc {
  unytStatus(): Promise<{
    installed: string | null;
    bundled: string;
    installError: string | null;
    agentKey: string | null;
    networkSeed: string;
    dnaHash: string | null;
    expectedDnaHash: string | null;
    joined: boolean;
    peers: number | null;
    ledger: unknown;
    ledgerError: string | null;
  }>;
  unytJoin(
    provision: Record<string, unknown>,
    replace?: boolean,
  ): Promise<{ agentKey: string; networkSeed: string; dnaHash: string; reinstalling: boolean }>;
  unytAgentKey(): Promise<string>;
  unytWalletBalance(): Promise<unknown>;
  unytWalletHistory(page?: number, perPage?: number): Promise<unknown>;
  freeHostingEnabled(): Promise<boolean>;
  setFreeHostingEnabled(enabled: boolean): Promise<boolean>;
  hostRates(): Promise<{ description: string; priceInHOT: number }[]>;
  setHostRates(rates: { description: string; priceInHOT: number }[]): Promise<boolean>;
  listUsers(): Promise<
    {
      email: string;
      did: string;
      lastSeen?: string | null;
      remainingCredits: string;
      freeAccess: boolean;
      hotWalletAddress?: string | null;
    }[]
  >;
  setUserCredits(email: string, amount: number): Promise<boolean>;
  setUserFreeAccess(email: string, enabled: boolean): Promise<boolean>;
  unytSendHot(recipient: string, amount: string): Promise<string>;
}

/** The part of `client.ai` this adapter reads. */
export interface HostingAiRpc {
  getModels(): Promise<{ name: string; modelType: string }[]>;
}

/** The amount a ledger names, when it names one at its top level under a known key. */
function ledgerAmount(ledger: unknown): string | null {
  if (typeof ledger !== 'object' || ledger === null) return null;
  for (const key of ['balance', 'available', 'amount']) {
    const value: unknown = (ledger as Record<string, unknown>)[key];
    if (typeof value === 'string' || typeof value === 'number') return String(value);
  }
  return null;
}

export function toHostingBalance(ledger: unknown): HostingBalance | null {
  if (ledger === null || ledger === undefined) return null;
  return { amount: ledgerAmount(ledger), readable: toReadableJson(ledger) };
}

export function toHostingHistory(page: unknown): HostingHistory {
  const list = Array.isArray(page)
    ? page
    : typeof page === 'object' && page !== null && Array.isArray((page as { items?: unknown }).items)
      ? (page as { items: unknown[] }).items
      : [];
  return { entries: list.map((entry) => toReadableJson(entry)), readable: toReadableJson(page ?? null) };
}

export function createAd4mHostingAdmin(backendClient: unknown): HostingAdminPort {
  const rpc = (backendClient as { runtime: HostingRpc }).runtime;
  const ai = (backendClient as { ai?: HostingAiRpc }).ai;
  return {
    agentKey: () => rpc.unytAgentKey(),
    async snapshot(): Promise<HostingSnapshot> {
      const s = await rpc.unytStatus();
      return {
        joined: s.joined,
        installedVersion: s.installed,
        bundledVersion: s.bundled,
        installError: s.installError,
        agentKey: s.agentKey,
        networkSeed: s.networkSeed,
        networkHash: s.dnaHash,
        expectedNetworkHash: s.expectedDnaHash,
        peers: s.peers,
        balance: s.ledgerError ? null : toHostingBalance(s.ledger),
        balanceError: s.ledgerError,
      };
    },
    async join(provision, replace) {
      const r = await rpc.unytJoin(provision, replace);
      return { agentKey: r.agentKey, networkSeed: r.networkSeed, networkHash: r.dnaHash, reinstalling: r.reinstalling };
    },
    freeAccess: () => rpc.freeHostingEnabled(),
    async setFreeAccess(enabled) {
      await rpc.setFreeHostingEnabled(enabled);
    },
    async rates(): Promise<HostingRate[]> {
      return (await rpc.hostRates()).map((r) => ({ description: r.description, price: r.priceInHOT }));
    },
    async setRates(rates) {
      await rpc.setHostRates(rates.map((r) => ({ description: r.description, priceInHOT: r.price })));
    },
    async users(): Promise<HostingUser[]> {
      return (await rpc.listUsers()).map((u) => ({
        email: u.email,
        id: u.did,
        lastSeen: u.lastSeen ?? null,
        credits: u.remainingCredits,
        freeAccess: u.freeAccess,
        walletAddress: u.hotWalletAddress ?? null,
      }));
    },
    async setUserCredits(email, amount) {
      await rpc.setUserCredits(email, amount);
    },
    async setUserFreeAccess(email, enabled) {
      await rpc.setUserFreeAccess(email, enabled);
    },
    async wallet() {
      const [agentKey, ledger] = await Promise.all([rpc.unytAgentKey(), rpc.unytWalletBalance()]);
      return { agentKey: agentKey || null, balance: toHostingBalance(ledger) };
    },
    async history(page, perPage) {
      return toHostingHistory(await rpc.unytWalletHistory(page, perPage));
    },
    async models(): Promise<HostingModel[]> {
      if (!ai) return [];
      return (await ai.getModels()).map((m) => ({ name: m.name, kind: m.modelType }));
    },
    sendHot: (recipient, amount) => rpc.unytSendHot(recipient, amount),
  };
}
