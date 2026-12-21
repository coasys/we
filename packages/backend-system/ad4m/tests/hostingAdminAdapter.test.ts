/**
 * Hosting administration: who is offered it, and which executor RPC each member calls.
 */
import { describe, expect, it, vi } from 'vitest';

import { createAd4mHostingAdmin, CUSTODY_BLOCK, HostingRpcUnavailableError } from '../src/hostingAdminAdapter';
import { missingExecutorMethods, resetMissingExecutorMethods } from '../src/missingMethods';
import { createAd4mRuntimeAdmin } from '../src/runtimeAdminAdapter';

function stubRuntime() {
  return {
    unytStatus: vi.fn(async () => ({
      installed: '0.5.0',
      bundled: '0.5.1',
      installError: null,
      agentKey: 'uhCAk',
      networkSeed: 'seed',
      dnaHash: 'uhC0k',
      expectedDnaHash: 'uhC0k',
      joined: true,
      peers: 3,
      ledger: { balance: '12.5', fees: [1, 2] } as unknown,
      ledgerError: null as string | null,
    })),
    unytJoin: vi.fn(async () => ({ agentKey: 'k', networkSeed: 's', dnaHash: 'd', reinstalling: true })),
    unytAgentKey: vi.fn(async () => 'uhCAk'),
    unytWalletBalance: vi.fn(async () => ({ available: 7 })),
    unytWalletHistory: vi.fn(async () => [{ id: 1 }, { id: 2 }]),
    freeHostingEnabled: vi.fn(async () => true),
    setFreeHostingEnabled: vi.fn(async (enabled: boolean) => enabled),
    hostRates: vi.fn(async () => [{ description: 'query', priceInHOT: 0.1 }]),
    setHostRates: vi.fn(async () => true),
    listUsers: vi.fn(async () => [
      {
        email: 'a@b.c',
        did: 'did:key:a',
        lastSeen: null,
        perspectiveCount: 3,
        remainingCredits: '5',
        freeAccess: false,
        hotWalletAddress: null,
      },
      { did: 'did:key:b', remainingCredits: '7', freeAccess: true },
    ]),
    setUserCredits: vi.fn(async () => true),
    setUserFreeAccess: vi.fn(async () => true),
    unytSendHot: vi.fn(async () => 'uhCkkProposalHash'),
  };
}

function stubClient(runtime = stubRuntime()) {
  return {
    runtime,
    languages: { all: vi.fn(async () => []) },
    on: vi.fn(() => () => {}),
    agent: { getApps: vi.fn(async () => []) },
  };
}

describe('who is offered hosting', () => {
  it('offers it to the operator of a node on this machine', () => {
    expect(createAd4mRuntimeAdmin(stubClient()).hosting).toBeDefined();
    expect(
      createAd4mRuntimeAdmin(stubClient(), { administersNode: true, operator: true, onThisMachine: true }).hosting,
    ).toBeDefined();
  });

  it('withholds it from a guest', () => {
    expect(createAd4mRuntimeAdmin(stubClient(), { administersNode: false }).hosting).toBeUndefined();
  });

  it('withholds it from a grant that is not the operator credential', () => {
    expect(createAd4mRuntimeAdmin(stubClient(), { operator: false }).hosting).toBeUndefined();
  });

  it('withholds it off the machine, where joining is refused', () => {
    expect(createAd4mRuntimeAdmin(stubClient(), { onThisMachine: false }).hosting).toBeUndefined();
  });
});

describe('which RPC each member calls', () => {
  it('reads a snapshot from runtime.unytStatus', async () => {
    const runtime = stubRuntime();
    const snap = await createAd4mHostingAdmin({ runtime }).ledger!.snapshot();
    expect(runtime.unytStatus).toHaveBeenCalledOnce();
    expect(snap).toMatchObject({
      joined: true,
      installedVersion: '0.5.0',
      bundledVersion: '0.5.1',
      agentKey: 'uhCAk',
      networkHash: 'uhC0k',
      peers: 3,
      balanceError: null,
    });
    // The balance comes from runtime.unytWalletBalance, as in the ADAM Launcher.
    expect(runtime.unytWalletBalance).toHaveBeenCalledOnce();
    expect(snap.balance?.amount).toBe('7');
  });

  it("reads the Launcher's JSON unit map for the balance", async () => {
    const runtime = stubRuntime();
    runtime.unytWalletBalance.mockResolvedValueOnce('{"0":"42.75"}' as never);
    const snap = await createAd4mHostingAdmin({ runtime }).ledger!.snapshot();
    expect(snap.balance?.amount).toBe('42.75');
    expect(snap.balanceError).toBeNull();
  });

  it('falls back to the status ledger when the wallet call fails, is missing, or names no amount', async () => {
    const failing = stubRuntime();
    failing.unytWalletBalance.mockRejectedValueOnce(new Error('busy'));
    const a = await createAd4mHostingAdmin({ runtime: failing }).ledger!.snapshot();
    expect(a.balance?.amount).toBe('12.5');
    expect(a.balance?.readable).toContain('"fees": [1, 2]');

    const { unytWalletBalance: _gone, ...older } = stubRuntime();
    const b = await createAd4mHostingAdmin({ runtime: older }).ledger!.snapshot();
    expect(b.balance?.amount).toBe('12.5');

    const vague = stubRuntime();
    vague.unytWalletBalance.mockResolvedValueOnce({ note: 'x', other: 'y' } as never);
    const c = await createAd4mHostingAdmin({ runtime: vague }).ledger!.snapshot();
    expect(c.balance?.amount).toBe('12.5');
  });

  it('keeps the ledger’s proposed balance and fees beside the wallet’s spendable amount', async () => {
    const runtime = stubRuntime();
    const status = await runtime.unytStatus();
    runtime.unytStatus.mockResolvedValue({
      ...status,
      ledger: { balance: { '0': '1020' }, proposed_balance: { '0': '5' }, fees_owed: { '0': '0.1' } },
    });
    runtime.unytWalletBalance.mockResolvedValue('{"0":"7"}' as never);
    const port = createAd4mHostingAdmin({ runtime });
    // The status path: the wallet's spendable amount wins and the ledger's metadata is kept.
    const snap = await port.ledger!.snapshot();
    expect(snap.balance).toMatchObject({ amount: '7', proposed: '5', feesOwed: '0.1' });
    // The wallet read path merges the same way — the store does not merge the two reads itself.
    const wallet = await port.ledger!.wallet();
    expect(wallet.balance).toMatchObject({ amount: '7', proposed: '5', feesOwed: '0.1' });
    expect(runtime.unytStatus).toHaveBeenCalledTimes(3);
  });

  it('does not ask the wallet before the node has joined', async () => {
    const runtime = stubRuntime();
    runtime.unytStatus.mockResolvedValueOnce({ ...(await runtime.unytStatus()), joined: false, ledger: null });
    runtime.unytStatus.mockClear();
    const snap = await createAd4mHostingAdmin({ runtime }).ledger!.snapshot();
    expect(runtime.unytWalletBalance).not.toHaveBeenCalled();
    expect(snap.balance).toBeNull();
  });

  it('reports a ledger error instead of a balance', async () => {
    const runtime = stubRuntime();
    runtime.unytStatus.mockResolvedValueOnce({
      ...(await runtime.unytStatus()),
      ledger: null,
      ledgerError: 'not running',
    });
    runtime.unytWalletBalance.mockRejectedValueOnce(new Error('not running'));
    const snap = await createAd4mHostingAdmin({ runtime }).ledger!.snapshot();
    expect(snap.balance).toBeNull();
    expect(snap.balanceError).toBe('not running');
  });

  it('shows the wallet balance even when the status could not read the ledger', async () => {
    const runtime = stubRuntime();
    runtime.unytStatus.mockResolvedValueOnce({ ...(await runtime.unytStatus()), ledger: null, ledgerError: 'slow' });
    const snap = await createAd4mHostingAdmin({ runtime }).ledger!.snapshot();
    expect(snap.balance?.amount).toBe('7');
    expect(snap.balanceError).toBeNull();
  });

  it('joins with the provision as it came, and the replace flag', async () => {
    const runtime = stubRuntime();
    const port = createAd4mHostingAdmin({ runtime });
    const provision = { proof: 'x', config: { a: 1 } };
    await expect(port.ledger!.join(provision, true)).resolves.toEqual({
      agentKey: 'k',
      networkSeed: 's',
      networkHash: 'd',
      reinstalling: true,
    });
    expect(runtime.unytJoin).toHaveBeenCalledWith(provision, true);
  });

  it('maps free access, rates and users', async () => {
    const runtime = stubRuntime();
    const port = createAd4mHostingAdmin({ runtime });
    await expect(port.freeAccess()).resolves.toBe(true);
    await port.setFreeAccess(false);
    expect(runtime.setFreeHostingEnabled).toHaveBeenCalledWith(false);
    await expect(port.rates()).resolves.toEqual([{ description: 'query', price: 0.1 }]);
    await port.setRates([{ description: 'store', price: 2 }]);
    expect(runtime.setHostRates).toHaveBeenCalledWith([{ description: 'store', priceInHOT: 2 }]);
    await expect(port.users()).resolves.toEqual([
      {
        email: 'a@b.c',
        id: 'did:key:a',
        lastSeen: null,
        credits: '5',
        freeAccess: false,
        walletAddress: null,
        perspectiveCount: 3,
      },
      {
        email: null,
        id: 'did:key:b',
        lastSeen: null,
        credits: '7',
        freeAccess: true,
        walletAddress: null,
        perspectiveCount: null,
      },
    ]);
    await port.setUserCredits('did:key:a', 10);
    expect(runtime.setUserCredits).toHaveBeenCalledWith('did:key:a', 10);
    await port.setUserFreeAccess('did:key:a', true);
    expect(runtime.setUserFreeAccess).toHaveBeenCalledWith('did:key:a', true);
  });

  it('reads the wallet and a history page', async () => {
    const runtime = stubRuntime();
    const port = createAd4mHostingAdmin({ runtime });
    await expect(port.ledger!.wallet()).resolves.toMatchObject({ agentKey: 'uhCAk', balance: { amount: '7' } });
    const history = await port.ledger!.history(2, 20);
    expect(runtime.unytWalletHistory).toHaveBeenCalledWith(2, 20);
    expect(history.entries).toHaveLength(2);
    expect(history.readable).toContain('"id": 1');
  });

  it('reads model names and types from ai.getModels, and none without an AI client', async () => {
    const runtime = stubRuntime();
    const getModels = vi.fn(async () => [{ name: 'Qwen', modelType: 'LLM', id: 'q' }]);
    await expect(createAd4mHostingAdmin({ runtime, ai: { getModels } }).models()).resolves.toEqual([
      { name: 'Qwen', kind: 'LLM' },
    ]);
    await expect(createAd4mHostingAdmin({ runtime }).models()).resolves.toEqual([]);
  });

  it('names the ledger, its unit and its addresses, and what the executor bills, for the shell to show', () => {
    const port = createAd4mHostingAdmin({ runtime: stubRuntime() });
    expect(port.ledger).toMatchObject({
      currency: 'HoloFuel',
      unit: 'HF',
      addressHint: 'a Unyt wallet address (uhCAk…, shown under Receive in the Unyt app)',
    });
    expect(port.ledger!.isAddress(`uhCAk${'x'.repeat(48)}`)).toBe(true);
    expect(port.ledger!.isAddress('someone@example.com')).toBe(false);
    expect(port.meteredOperations([{ name: 'Qwen', kind: 'LLM' }]).map((o) => o.key)).toEqual(['link write', 'Qwen']);
  });

  it('sends HF through runtime.unytSendHot with the amount as given', async () => {
    const runtime = stubRuntime();
    await expect(createAd4mHostingAdmin({ runtime }).ledger!.send('uhCAkR', '1.5')).resolves.toBe('uhCkkProposalHash');
    expect(runtime.unytSendHot).toHaveBeenCalledWith('uhCAkR', '1.5');
  });

  it('refuses a write the executor answers false rather than reporting a save', async () => {
    const runtime = stubRuntime();
    const port = createAd4mHostingAdmin({ runtime });
    runtime.setUserCredits.mockResolvedValueOnce(false);
    runtime.setUserFreeAccess.mockResolvedValueOnce(false);
    runtime.setFreeHostingEnabled.mockResolvedValueOnce(false); // asked true, answered false
    runtime.setHostRates.mockResolvedValueOnce(false);
    await expect(port.setUserCredits('did:key:a', 10)).rejects.toThrow(/refused/);
    await expect(port.setUserFreeAccess('did:key:a', true)).rejects.toThrow(/refused/);
    await expect(port.setFreeAccess(true)).rejects.toThrow(/refused/);
    await expect(port.setRates([{ description: 'x', price: 1 }])).rejects.toThrow(/refused/);
  });
});

describe('hosting on/off is the executor multi-user switch', () => {
  it('reads and sets user.multiUserEnabled through the SDK methods', async () => {
    const runtime = {
      multiUserEnabled: vi.fn(async () => false),
      setMultiUserEnabled: vi.fn(async () => true),
    };
    const port = createAd4mHostingAdmin({ runtime });
    await expect(port.hostingEnabled()).resolves.toBe(false);
    await expect(port.setHostingEnabled(true)).resolves.toBeUndefined();
    expect(runtime.setMultiUserEnabled).toHaveBeenCalledWith(true);
  });

  it('passes the executor refusal through', async () => {
    const runtime = {
      setMultiUserEnabled: vi.fn(async () => {
        throw new Error('RPC error 403: needs admin credential');
      }),
    };
    await expect(createAd4mHostingAdmin({ runtime }).setHostingEnabled(true)).rejects.toThrow(/403/);
  });

  it('refuses a change the executor answers false', async () => {
    const runtime = { setMultiUserEnabled: vi.fn(async () => false) };
    await expect(createAd4mHostingAdmin({ runtime }).setHostingEnabled(true)).rejects.toThrow(/refused/);
  });
});

describe('an SDK that predates a method', () => {
  it('rejects with a clear error naming the method, and sends nothing in its place', async () => {
    const port = createAd4mHostingAdmin({ runtime: {} });
    const error = await port.ledger!.snapshot().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HostingRpcUnavailableError);
    expect((error as HostingRpcUnavailableError).method).toBe('runtime.unytStatus');
    expect((error as Error).message).toMatch(/runtime\.unytStatus/);
    await expect(port.setHostingEnabled(true)).rejects.toThrow(/user\.setMultiUserEnabled/);
    await expect(port.models()).resolves.toEqual([]);
  });
});

describe('what only an AD4M node knows', () => {
  it('explains the custody refusal of an older executor, and no other error', () => {
    const port = createAd4mHostingAdmin({ runtime: stubRuntime() });
    const refusal = new Error(
      'RPC 403: Refusing the custody channel with multi-user mode: the channel gives a master key to the process that started the executor.',
    );
    expect(port.explainRefusal!(refusal)).toEqual(CUSTODY_BLOCK);
    expect(port.explainRefusal!(new Error('CUSTODY_CHANNEL_WITH_MULTI_USER_ERROR'))).toEqual(CUSTODY_BLOCK);
    expect(port.explainRefusal!(new Error('RPC 403: admin credential required'))).toBeNull();
  });
  it('reads a public address as the executor is reached at it, and offers its setup guide', () => {
    const port = createAd4mHostingAdmin({ runtime: stubRuntime() });
    // Both are required members of the port: the shell has no branch for a node without them.
    expect(typeof port.checkReachable).toBe('function');
    expect(port.publicEndpoint('wss://host.example:12001/api/v1/ws')).toEqual({
      https: 'https://host.example:12001',
      reach: 'public',
    });
    expect(() => port.publicEndpoint('https://host.example/proxy/')).toThrow(/api\/v1\/ws/);
    expect(port.setupGuide!({ certificateSet: false, privateKeySet: false })).toMatch(/AD4M host over HTTPS and WSS/);
  });
});

describe('hosting missing-method diagnostics', () => {
  it('records and rethrows missing RPC errors', async () => {
    resetMissingExecutorMethods();
    const error = new Error('Unknown type: runtime.unytStatus');
    const fail = vi.fn().mockRejectedValue(error);
    const client = { runtime: { unytStatus: fail } };
    await expect(createAd4mHostingAdmin(client).ledger!.snapshot()).rejects.toBe(error);
    expect(missingExecutorMethods().map((entry) => entry.method)).toContain('runtime.unytStatus');
  });
});

describe('automatic payout (ad4m#2274)', () => {
  const config = {
    enabled: true,
    address: 'uhCAkOwner9f2a',
    timesUtc: ['02:00'],
    keepBalance: '0.5',
    minAmount: '1',
    maxAmount: '500',
    addressConfirmed: false,
  };
  const run = {
    id: 'r1',
    at: 1766023200n,
    trigger: 'manual',
    outcome: 'sent',
    amount: '1.6',
    address: 'uhCAkOwner9f2a',
    tx: 'uhCkk',
    reason: null,
  };
  function payoutRuntime(features: string[]) {
    return {
      info: vi.fn(async () => ({ features })),
      hostingPayoutConfig: vi.fn(async () => config),
      hostingSetPayoutConfig: vi.fn(async (patch: object) => ({ ...config, ...patch })),
      hostingPayoutStatus: vi.fn(async () => ({
        phase: 'awaitingConfirmation',
        nextRunAt: 1766030400n,
        consecutiveFailures: 0,
        pausedReason: 'new address',
        lastRun: run,
      })),
      hostingPayoutLog: vi.fn(async () => [run]),
      hostingPayoutNow: vi.fn(async () => run),
    };
  }

  it('is supported only when runtime.info lists the feature and the SDK has the methods', async () => {
    expect(await createAd4mHostingAdmin({ runtime: payoutRuntime(['hostingAutoPayout']) }).payout!.supported()).toBe(
      true,
    );
    expect(await createAd4mHostingAdmin({ runtime: payoutRuntime([]) }).payout!.supported()).toBe(false);
    expect(
      await createAd4mHostingAdmin({
        runtime: { info: async () => ({ features: ['hostingAutoPayout'] }) },
      }).payout!.supported(),
    ).toBe(false);
    // A failed runtime.info is not "not supported": the probe rejects so the caller retries.
    const failing = {
      ...payoutRuntime(['hostingAutoPayout']),
      info: vi.fn(async () => Promise.reject(new Error('down'))),
    };
    await expect(createAd4mHostingAdmin({ runtime: failing }).payout!.supported()).rejects.toThrow('down');
    expect(await createAd4mHostingAdmin({ runtime: { info: failing.info } }).payout!.supported()).toBe(false);
  });

  it('calls the hosting.payout* methods and turns their times into numbers', async () => {
    const runtime = payoutRuntime(['hostingAutoPayout']);
    const payout = createAd4mHostingAdmin({ runtime }).payout!;
    expect(await payout.config()).toEqual(config);
    await payout.setConfig({ address: 'uhCAkNew', timesUtc: ['01:00'] });
    expect(runtime.hostingSetPayoutConfig).toHaveBeenCalledWith({ address: 'uhCAkNew', timesUtc: ['01:00'] });
    const status = await payout.status();
    expect(status.nextRunAt).toBe(1766030400);
    expect(status.lastRun?.at).toBe(1766023200);
    await payout.log(20, 10);
    expect(runtime.hostingPayoutLog).toHaveBeenCalledWith({ offset: 20, limit: 10 });
    expect((await payout.payNow()).outcome).toBe('sent');
  });

  it('takes the new value setFreeHostingEnabled answers with: turning free access off is not a refusal', async () => {
    const runtime = stubRuntime();
    const port = createAd4mHostingAdmin({ runtime });
    await expect(port.setFreeAccess(false)).resolves.toBeUndefined();
    runtime.setFreeHostingEnabled.mockResolvedValueOnce(true); // asked false, still on
    await expect(port.setFreeAccess(false)).rejects.toThrow(/refused/);
  });
});
