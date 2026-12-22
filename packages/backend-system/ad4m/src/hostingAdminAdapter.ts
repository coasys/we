/**
 * The AD4M implementation of {@link HostingAdminPort}: the executor's Unyt (HoloFuel) wallet,
 * host rates, free hosting and per-user credits, as the ADAM launcher's Hosting screen calls them.
 *
 * Each method wraps one executor RPC (`runtime.unyt*`, `runtime.*HostRates`,
 * `runtime.*FreeHostingEnabled`, `user.*`), reached by its SDK method on `client.runtime`. A client
 * whose `@coasys/ad4m` lacks one rejects with {@link HostingRpcUnavailableError} naming it. An
 * executor without the method answers "Unknown type: <method>" and the missing-methods registry
 * records it, as for every other call.
 *
 * What only an AD4M node knows lives beside the calls: its ledger and billing (`hostingLedger.ts`),
 * its config file (`hostingServerConfig.ts`), how it is reached from the internet
 * (`hostingReachability.ts`, `hostingSetupGuide.ts`), and the refusal below.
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
  HostingLedgerPort,
  HostingModel,
  HostingPayoutConfig,
  HostingPayoutPort,
  HostingPayoutRun,
  HostingPayoutStatus,
  HostingRate,
  HostingRefusal,
  HostingSnapshot,
  HostingUser,
} from '@we/backend-shared';

import {
  isAgentKey,
  LEDGER_ADDRESS_HINT,
  LEDGER_CURRENCY,
  LEDGER_UNIT,
  mergeHostingBalance,
  meteredOperations,
  toHostingBalance,
  toHostingHistory,
} from './hostingLedger';
import { hostingPublicEndpoint, verifyHostingReachability } from './hostingReachability';
import { serverSettingsFrom, serverSettingsWrite } from './hostingServerConfig';
import { hostingSetupGuide } from './hostingSetupGuide';
import { recordMissingMethod } from './missingMethods';

export { toHostingBalance, toHostingHistory } from './hostingLedger';

/** The `runtime.info` feature naming the `hosting.payout*` RPCs. */
export const HOSTING_AUTO_PAYOUT = 'hostingAutoPayout';

/** The payout RPCs' answers as the executor sends them; times may arrive as bigint from the SDK's types. */
type WireTime = number | bigint | string;
interface WirePayoutConfig {
  enabled: boolean;
  address: string | null;
  timesUtc: string[];
  keepBalance: string;
  minAmount: string;
  maxAmount: string;
  addressConfirmed: boolean;
}
interface WirePayoutRun {
  id: string;
  at: WireTime;
  trigger: string;
  outcome: HostingPayoutRun['outcome'];
  amount: string | null;
  address: string | null;
  tx: string | null;
  reason: string | null;
}
interface WirePayoutStatus {
  phase: HostingPayoutStatus['phase'];
  nextRunAt: WireTime | null;
  consecutiveFailures: number;
  pausedReason: string | null;
  lastRun: WirePayoutRun | null;
}

function toPayoutConfig(c: WirePayoutConfig): HostingPayoutConfig {
  return {
    enabled: !!c.enabled,
    address: c.address ?? null,
    timesUtc: [...(c.timesUtc ?? [])],
    keepBalance: String(c.keepBalance),
    minAmount: String(c.minAmount),
    maxAmount: String(c.maxAmount),
    addressConfirmed: !!c.addressConfirmed,
  };
}
function toPayoutRun(r: WirePayoutRun): HostingPayoutRun {
  return {
    id: String(r.id),
    at: Number(r.at),
    trigger: r.trigger,
    outcome: r.outcome,
    amount: r.amount ?? null,
    address: r.address ?? null,
    tx: r.tx ?? null,
    reason: r.reason ?? null,
  };
}
function toPayoutStatus(s: WirePayoutStatus): HostingPayoutStatus {
  return {
    phase: s.phase,
    nextRunAt: s.nextRunAt === null || s.nextRunAt === undefined ? null : Number(s.nextRunAt),
    consecutiveFailures: s.consecutiveFailures ?? 0,
    pausedReason: s.pausedReason ?? null,
    lastRun: s.lastRun ? toPayoutRun(s.lastRun) : null,
  };
}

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
      perspectiveCount?: number | null;
      remainingCredits: string;
      freeAccess: boolean;
      hotWalletAddress?: string | null;
    }[]
  >;
  setUserCredits(did: string, amount: number): Promise<boolean>;
  setUserFreeAccess(did: string, enabled: boolean): Promise<boolean>;
  unytSendHot(recipient: string, amount: string): Promise<string>;
}

/**
 * An executor that predates hosting beside the operator's custody refuses multi-user mode while the
 * desktop custody channel is open. Recognised by the executor's error code or message.
 */
const CUSTODY_REFUSAL = /CUSTODY_CHANNEL_WITH_MULTI_USER_ERROR|refusing the custody channel with multi-user mode/i;

/** What the operator reads for that refusal. */
export const CUSTODY_BLOCK: HostingRefusal = {
  reason:
    'This older AD4M executor cannot enable hosting while the desktop custody channel is open. Update AD4M to host other people here. Only your own master key may stay in custody on this computer; hosted users never put theirs in its custody.',
  remedy: 'Update the AD4M executor, then reconnect and enable hosting again.',
};

/** The refusal of `setHostingEnabled` this adapter can explain, or null. */
export function explainHostingRefusal(error: unknown): HostingRefusal | null {
  const message = error instanceof Error ? error.message : String(error);
  return CUSTODY_REFUSAL.test(message) ? CUSTODY_BLOCK : null;
}

/** The multi-user switch, as `RuntimeClient` names it. */
export interface HostingSwitchRpc {
  multiUserEnabled(): Promise<boolean>;
  setMultiUserEnabled(enabled: boolean): Promise<boolean>;
}

/** Thrown when the SDK has no method for an executor RPC. */
export class HostingRpcUnavailableError extends Error {
  constructor(readonly method: string) {
    super(
      `Hosting: this AD4M client cannot call ${method} (its @coasys/ad4m has no such method). Update @coasys/ad4m.`,
    );
    this.name = 'HostingRpcUnavailableError';
  }
}

/** The part of `client.ai` this adapter reads. */
export interface HostingAiRpc {
  getModels(): Promise<{ name: string; modelType: string }[]>;
}

export function createAd4mHostingAdmin(backendClient: unknown): HostingAdminPort {
  const client = backendClient as {
    runtime?: Partial<HostingRpc & HostingSwitchRpc>;
    ai?: HostingAiRpc;
  };
  const runtime = (client.runtime ?? {}) as Record<string, unknown>;
  const ai = client.ai;

  /** Call `runtime[name](...args)`; `wire` names the RPC when the SDK has no such method. */
  async function invoke<T>(name: string, wire: string, args: unknown[]): Promise<T> {
    try {
      const typed = runtime[name];
      if (typeof typed === 'function') return await (typed as (...a: unknown[]) => Promise<T>).apply(runtime, args);
      throw new HostingRpcUnavailableError(wire);
    } catch (error) {
      recordMissingMethod(error);
      throw error;
    }
  }
  const rpc: HostingRpc & HostingSwitchRpc = {
    unytStatus: () => invoke('unytStatus', 'runtime.unytStatus', []),
    unytJoin: (provision, replace) =>
      invoke('unytJoin', 'runtime.unytJoin', replace === undefined ? [provision] : [provision, replace]),
    unytAgentKey: () => invoke('unytAgentKey', 'runtime.unytAgentKey', []),
    unytWalletBalance: () => invoke('unytWalletBalance', 'runtime.unytWalletBalance', []),
    unytWalletHistory: (page, perPage) => invoke('unytWalletHistory', 'runtime.unytWalletHistory', [page, perPage]),
    freeHostingEnabled: () => invoke('freeHostingEnabled', 'runtime.freeHostingEnabled', []),
    setFreeHostingEnabled: (enabled) => invoke('setFreeHostingEnabled', 'runtime.setFreeHostingEnabled', [enabled]),
    hostRates: () => invoke('hostRates', 'runtime.hostRates', []),
    setHostRates: (rates) => invoke('setHostRates', 'runtime.setHostRates', [rates]),
    listUsers: () => invoke('listUsers', 'user.list', []),
    setUserCredits: (did, amount) => invoke('setUserCredits', 'user.credits', [did, amount]),
    setUserFreeAccess: (did, enabled) => invoke('setUserFreeAccess', 'user.freeAccess', [did, enabled]),
    unytSendHot: (recipient, amount) => invoke('unytSendHot', 'runtime.unytSendHot', [recipient, amount]),
    multiUserEnabled: () => invoke('multiUserEnabled', 'user.multiUserEnabled', []),
    setMultiUserEnabled: (enabled) => invoke('setMultiUserEnabled', 'user.setMultiUserEnabled', [enabled]),
  };
  /**
   * A setter RPC resolving `false` means the executor refused the change without an error. As the
   * Launcher's Hosting screen reads it: report it as a refusal rather than a success.
   */
  async function confirm(write: Promise<boolean>, what: string): Promise<void> {
    if ((await write) === false) throw new Error(`The node refused the ${what} change.`);
  }
  // The Unyt cell: HoloFuel, which paid hosting is settled in.
  const ledger: HostingLedgerPort = {
    currency: LEDGER_CURRENCY,
    unit: LEDGER_UNIT,
    addressHint: LEDGER_ADDRESS_HINT,
    isAddress: isAgentKey,
    agentKey: () => rpc.unytAgentKey(),
    async snapshot(): Promise<HostingSnapshot> {
      const s = await rpc.unytStatus();
      // The ADAM Launcher's source for the balance; the status's ledger when the SDK lacks it or
      // the call fails, and when its answer names no amount the ledger does.
      const ledgerBalance = s.ledgerError ? null : toHostingBalance(s.ledger);
      let balance = ledgerBalance;
      if (s.joined && typeof runtime.unytWalletBalance === 'function') {
        const wallet = await rpc.unytWalletBalance().then(toHostingBalance, () => null);
        // The wallet names what is spendable now; its bare amount map drops nothing the ledger's
        // fuller answer carried — a proposed balance, fees owed, the unit.
        if (wallet?.amount != null || !ledgerBalance?.amount) balance = mergeHostingBalance(wallet, ledgerBalance);
      }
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
        balance,
        balanceError: balance ? null : s.ledgerError,
      };
    },
    async join(provision, replace) {
      const r = await rpc.unytJoin(provision, replace);
      return { agentKey: r.agentKey, networkSeed: r.networkSeed, networkHash: r.dnaHash, reinstalling: r.reinstalling };
    },
    async wallet() {
      const [agentKey, balance, ledger] = await Promise.all([
        rpc.unytAgentKey(),
        rpc.unytWalletBalance(),
        // The wallet answer is the spendable amount alone; the status's ledger is where a proposed
        // balance and fees owed live. Its absence (or an executor without it) is no failure here.
        rpc.unytStatus().then(
          (s) => (s.ledgerError ? null : toHostingBalance(s.ledger)),
          () => null,
        ),
      ]);
      return {
        agentKey: agentKey || null,
        balance: mergeHostingBalance(toHostingBalance(balance), ledger),
      };
    },
    async history(page, perPage) {
      return toHostingHistory(await rpc.unytWalletHistory(page, perPage));
    },
    // HF to a Holochain agent key (`uhCAk…`).
    send: (recipient, amount) => rpc.unytSendHot(recipient, amount),
  };

  /*
    Automatic payout (ad4m#2274): offered when the executor lists the feature in `runtime.info` and
    this client's SDK has the methods. Either missing, `supported()` is false and nothing else is called.
  */
  const payoutCall = <T>(name: string, ...args: unknown[]): Promise<T> =>
    invoke<T>(name, `hosting.${name.replace(/^hosting(\w)/, (_, c: string) => c.toLowerCase())}`, args);
  const payout: HostingPayoutPort = {
    async supported() {
      if (typeof runtime.hostingPayoutConfig !== 'function' || typeof runtime.info !== 'function') return false;
      // A `runtime.info` failure is not an answer: it rejects, and the caller probes again rather
      // than caching "not supported".
      const info = (await (runtime.info as () => Promise<{ features?: unknown }>).call(runtime)) ?? {};
      return Array.isArray(info.features) && info.features.includes(HOSTING_AUTO_PAYOUT);
    },
    config: async () => toPayoutConfig(await payoutCall<WirePayoutConfig>('hostingPayoutConfig')),
    setConfig: async (patch) => toPayoutConfig(await payoutCall<WirePayoutConfig>('hostingSetPayoutConfig', patch)),
    status: async () => toPayoutStatus(await payoutCall<WirePayoutStatus>('hostingPayoutStatus')),
    log: async (offset, limit) =>
      (await payoutCall<WirePayoutRun[]>('hostingPayoutLog', { offset, limit })).map(toPayoutRun),
    payNow: async () => toPayoutRun(await payoutCall<WirePayoutRun>('hostingPayoutNow')),
  };

  return {
    payout,
    hostingEnabled: () => rpc.multiUserEnabled(),
    async setHostingEnabled(enabled) {
      await confirm(rpc.setMultiUserEnabled(enabled), 'hosting');
    },
    explainRefusal: explainHostingRefusal,
    ledger,
    meteredOperations,
    publicEndpoint: (input) => {
      const { https, reach } = hostingPublicEndpoint(input);
      return { https, reach };
    },
    checkReachable: async (input, options) => {
      const { https, reach } = await verifyHostingReachability(input, options);
      return { https, reach };
    },
    setupGuide: hostingSetupGuide,
    serverSettingsFrom,
    serverSettingsWrite,
    freeAccess: () => rpc.freeHostingEnabled(),
    async setFreeAccess(enabled) {
      // `runtime.setFreeHostingEnabled` answers with the new value, not with success: turning free
      // access off answers `false`, which `confirm` read as a refusal (Nico 12-21, "Paid with HoloFuel").
      // The executor reports a real refusal as an RPC error.
      const now = await rpc.setFreeHostingEnabled(enabled);
      if (now !== enabled) throw new Error('The node refused the free-access change.');
    },
    async rates(): Promise<HostingRate[]> {
      return (await rpc.hostRates()).map((r) => ({ description: r.description, price: r.priceInHOT }));
    },
    async setRates(rates) {
      await confirm(
        rpc.setHostRates(rates.map((r) => ({ description: r.description, priceInHOT: r.price }))),
        'rate table',
      );
    },
    async users(): Promise<HostingUser[]> {
      return (await rpc.listUsers()).map((u) => ({
        email: u.email ?? null,
        id: u.did,
        lastSeen: u.lastSeen ?? null,
        credits: u.remainingCredits,
        freeAccess: u.freeAccess,
        walletAddress: u.hotWalletAddress ?? null,
        perspectiveCount: u.perspectiveCount ?? null,
      }));
    },
    async setUserCredits(did, amount) {
      await confirm(rpc.setUserCredits(did, amount), 'credits');
    },
    async setUserFreeAccess(did, enabled) {
      await confirm(rpc.setUserFreeAccess(did, enabled), 'free-access');
    },
    async models(): Promise<HostingModel[]> {
      try {
        const models = ai && typeof ai.getModels === 'function' ? await ai.getModels() : [];
        return models.map((m) => ({ name: m.name, kind: m.modelType }));
      } catch (error) {
        recordMissingMethod(error);
        throw error;
      }
    },
  };
}
