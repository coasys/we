/**
 * The AD4M implementation of {@link HostingAdminPort}: the executor's Unyt (HoloFuel) wallet,
 * host rates, free hosting and per-user credits, as the ADAM launcher's Hosting screen calls them.
 *
 * Each method wraps one executor RPC (`runtime.unyt*`, `runtime.*HostRates`,
 * `runtime.*FreeHostingEnabled`, `user.*`). Each is reached by its SDK method on `client.runtime`
 * when the installed `@coasys/ad4m` has it, and otherwise through the client's generic
 * `call(method, params)` with the wire name and params origin/dev's `RuntimeClient` sends. So an SDK
 * that predates a method can still reach
 * an executor that has it when it exposes generic `call`. A client with neither rejects with {@link HostingRpcUnavailableError}
 * naming the method. An executor without the method answers "Unknown type: <method>" and the
 * missing-methods registry records it, as for every other call.
 *
 * `hostingEnabled`/`setHostingEnabled` are the executor's real multi-user switch
 * (`user.multiUserEnabled` / `user.setMultiUserEnabled`): hosting other people on this node means
 * letting them sign up. Enabling it is refused by the executor without an admin credential.
 *
 * The ledger is the Unyt cell (`runtime.unyt*`). Its `send` wraps `runtime.unytSendHot`; the executor accepts it only with the admin credential on
 * this machine, and the app shell gates it behind a review and a typed confirmation. `models`
 * reads `ai.getModels`, because AI host rates are keyed by model name. Not here on purpose: any
 * reset — origin/dev has no reset RPC for the Unyt cell. `unytReinstallDna` is a reinstall of the
 * same DNA, not a reset, and `join(…, true)` already covers replacing a foreign one.
 */
import type {
  HostingAdminPort,
  HostingBalance,
  HostingHistory,
  HostingLedgerPort,
  HostingModel,
  HostingRate,
  HostingSnapshot,
  HostingUser,
} from '@we/backend-shared';

import { serverSettingsFrom, serverSettingsWrite } from './hostingServerConfig';
import { recordMissingMethod } from './missingMethods';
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
      email?: string | null;
      did: string;
      lastSeen?: string | null;
      remainingCredits: string;
      freeAccess: boolean;
      hotWalletAddress?: string | null;
    }[]
  >;
  setUserCredits(did: string, amount: number): Promise<boolean>;
  setUserFreeAccess(did: string, enabled: boolean): Promise<boolean>;
  unytSendHot(recipient: string, amount: string): Promise<string>;
}

/** The multi-user switch, as `RuntimeClient` names it. */
export interface HostingSwitchRpc {
  multiUserEnabled(): Promise<boolean>;
  setMultiUserEnabled(enabled: boolean): Promise<boolean>;
}

/** Thrown when neither the SDK method nor a generic `call` is there to reach an executor RPC. */
export class HostingRpcUnavailableError extends Error {
  constructor(readonly method: string) {
    super(
      `Hosting: this AD4M client cannot call ${method} (its @coasys/ad4m has neither the method nor a generic call). Update @coasys/ad4m.`,
    );
    this.name = 'HostingRpcUnavailableError';
  }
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

type GenericCall = (method: string, params: Record<string, unknown>) => Promise<unknown>;

export function createAd4mHostingAdmin(backendClient: unknown): HostingAdminPort {
  const client = backendClient as {
    runtime?: Partial<HostingRpc & HostingSwitchRpc>;
    ai?: HostingAiRpc;
    call?: unknown;
  };
  const runtime = (client.runtime ?? {}) as Record<string, unknown>;
  const ai = client.ai;
  const generic: GenericCall | null =
    typeof client.call === 'function' ? (client.call as GenericCall).bind(client) : null;

  /** Call `runtime[name](...args)` when the SDK has it; otherwise send `wire` with `params` raw. */
  async function invoke<T>(name: string, wire: string, args: unknown[], params: Record<string, unknown>): Promise<T> {
    try {
      const typed = runtime[name];
      if (typeof typed === 'function') return await (typed as (...a: unknown[]) => Promise<T>).apply(runtime, args);
      if (generic) return await (generic(wire, params) as Promise<T>);
      throw new HostingRpcUnavailableError(wire);
    } catch (error) {
      recordMissingMethod(error);
      throw error;
    }
  }
  const rpc: HostingRpc & HostingSwitchRpc = {
    unytStatus: () => invoke('unytStatus', 'runtime.unytStatus', [], {}),
    unytJoin: (provision, replace) =>
      invoke(
        'unytJoin',
        'runtime.unytJoin',
        replace === undefined ? [provision] : [provision, replace],
        replace === undefined ? { provision } : { provision, replace },
      ),
    unytAgentKey: () => invoke('unytAgentKey', 'runtime.unytAgentKey', [], {}),
    unytWalletBalance: () => invoke('unytWalletBalance', 'runtime.unytWalletBalance', [], {}),
    unytWalletHistory: (page, perPage) =>
      invoke('unytWalletHistory', 'runtime.unytWalletHistory', [page, perPage], { page, perPage }),
    freeHostingEnabled: () => invoke('freeHostingEnabled', 'runtime.freeHostingEnabled', [], {}),
    setFreeHostingEnabled: (enabled) =>
      invoke('setFreeHostingEnabled', 'runtime.setFreeHostingEnabled', [enabled], { enabled }),
    hostRates: () => invoke('hostRates', 'runtime.hostRates', [], {}),
    setHostRates: (rates) => invoke('setHostRates', 'runtime.setHostRates', [rates], { rates }),
    listUsers: () => invoke('listUsers', 'user.list', [], {}),
    setUserCredits: (did, amount) => invoke('setUserCredits', 'user.credits', [did, amount], { did, amount }),
    setUserFreeAccess: (did, enabled) =>
      invoke('setUserFreeAccess', 'user.freeAccess', [did, enabled], { did, enabled }),
    unytSendHot: (recipient, amount) =>
      invoke('unytSendHot', 'runtime.unytSendHot', [recipient, amount], { recipient, amount }),
    multiUserEnabled: () => invoke('multiUserEnabled', 'user.multiUserEnabled', [], {}),
    setMultiUserEnabled: (enabled) => invoke('setMultiUserEnabled', 'user.setMultiUserEnabled', [enabled], { enabled }),
  };
  // The Unyt cell: HoloFuel, which paid hosting is settled in.
  const ledger: HostingLedgerPort = {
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
    async wallet() {
      const [agentKey, balance] = await Promise.all([rpc.unytAgentKey(), rpc.unytWalletBalance()]);
      return { agentKey: agentKey || null, balance: toHostingBalance(balance) };
    },
    async history(page, perPage) {
      return toHostingHistory(await rpc.unytWalletHistory(page, perPage));
    },
    // HOT to a Holochain agent key (`uhCAk…`).
    send: (recipient, amount) => rpc.unytSendHot(recipient, amount),
  };

  return {
    hostingEnabled: () => rpc.multiUserEnabled(),
    async setHostingEnabled(enabled) {
      await rpc.setMultiUserEnabled(enabled);
    },
    ledger,
    serverSettingsFrom,
    serverSettingsWrite,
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
        email: u.email ?? null,
        id: u.did,
        lastSeen: u.lastSeen ?? null,
        credits: u.remainingCredits,
        freeAccess: u.freeAccess,
        walletAddress: u.hotWalletAddress ?? null,
      }));
    },
    async setUserCredits(did, amount) {
      await rpc.setUserCredits(did, amount);
    },
    async setUserFreeAccess(did, enabled) {
      await rpc.setUserFreeAccess(did, enabled);
    },
    async models(): Promise<HostingModel[]> {
      try {
        const models =
          ai && typeof ai.getModels === 'function'
            ? await ai.getModels()
            : generic
              ? ((await generic('ai.models', {})) as { name: string; modelType: string }[])
              : [];
        return models.map((m) => ({ name: m.name, kind: m.modelType }));
      } catch (error) {
        recordMissingMethod(error);
        throw error;
      }
    },
  };
}
