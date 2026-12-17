/**
 * Hosting administration: who is offered it, and which executor RPC each member calls.
 */
import { describe, expect, it, vi } from 'vitest';

import { createAd4mHostingAdmin, HostingRpcUnavailableError } from '../src/hostingAdminAdapter';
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
    setFreeHostingEnabled: vi.fn(async () => true),
    hostRates: vi.fn(async () => [{ description: 'query', priceInHOT: 0.1 }]),
    setHostRates: vi.fn(async () => true),
    listUsers: vi.fn(async () => [
      {
        email: 'a@b.c',
        did: 'did:key:a',
        lastSeen: null,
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
    expect(snap.balance?.amount).toBe('12.5');
    expect(snap.balance?.readable).toContain('"fees": [1, 2]');
  });

  it('reports a ledger error instead of a balance', async () => {
    const runtime = stubRuntime();
    runtime.unytStatus.mockResolvedValueOnce({
      ...(await runtime.unytStatus()),
      ledger: null,
      ledgerError: 'not running',
    });
    const snap = await createAd4mHostingAdmin({ runtime }).ledger!.snapshot();
    expect(snap.balance).toBeNull();
    expect(snap.balanceError).toBe('not running');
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
      { email: 'a@b.c', id: 'did:key:a', lastSeen: null, credits: '5', freeAccess: false, walletAddress: null },
      { email: null, id: 'did:key:b', lastSeen: null, credits: '7', freeAccess: true, walletAddress: null },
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
    expect(port.ledger).toMatchObject({ currency: 'HoloFuel', unit: 'HOT', addressHint: 'an agent key (uhCAk…)' });
    expect(port.ledger!.isAddress(`uhCAk${'x'.repeat(48)}`)).toBe(true);
    expect(port.ledger!.isAddress('someone@example.com')).toBe(false);
    expect(port.meteredOperations([{ name: 'Qwen', kind: 'LLM' }]).map((o) => o.key)).toEqual(['link write', 'Qwen']);
  });

  it('sends HOT through runtime.unytSendHot with the amount as given', async () => {
    const runtime = stubRuntime();
    await expect(createAd4mHostingAdmin({ runtime }).ledger!.send('uhCAkR', '1.5')).resolves.toBe('uhCkkProposalHash');
    expect(runtime.unytSendHot).toHaveBeenCalledWith('uhCAkR', '1.5');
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
});

describe('an SDK that predates a method', () => {
  /** The pinned SDK: runtime has no unyt status/join/send, but the client has a generic call. */
  function oldClient(answers: Record<string, unknown> = {}) {
    const call = vi.fn(async (method: string, _params: Record<string, unknown>) => answers[method]);
    return { client: { runtime: { unytAgentKey: vi.fn(async () => 'typed') }, call }, call };
  }

  it('sends runtime.unytStatus raw through client.call', async () => {
    const status = await stubRuntime().unytStatus();
    const { client, call } = oldClient({ 'runtime.unytStatus': status });
    await expect(createAd4mHostingAdmin(client).ledger!.snapshot()).resolves.toMatchObject({ joined: true, peers: 3 });
    expect(call).toHaveBeenCalledWith('runtime.unytStatus', {});
  });

  it('sends join and sendHot with the params RuntimeClient sends', async () => {
    const { client, call } = oldClient({
      'runtime.unytJoin': { agentKey: 'k', networkSeed: 's', dnaHash: 'd', reinstalling: false },
      'runtime.unytSendHot': 'hash',
    });
    const port = createAd4mHostingAdmin(client);
    await port.ledger!.join({ proof: 'p' });
    expect(call).toHaveBeenCalledWith('runtime.unytJoin', { provision: { proof: 'p' } });
    await port.ledger!.join({ proof: 'p' }, true);
    expect(call).toHaveBeenCalledWith('runtime.unytJoin', { provision: { proof: 'p' }, replace: true });
    await expect(port.ledger!.send('uhCAkR', '2')).resolves.toBe('hash');
    expect(call).toHaveBeenCalledWith('runtime.unytSendHot', { recipient: 'uhCAkR', amount: '2' });
  });

  it('sends the multi-user switch, users and models raw', async () => {
    const { client, call } = oldClient({ 'user.multiUserEnabled': true, 'user.list': [], 'ai.models': [] });
    const port = createAd4mHostingAdmin(client);
    await expect(port.hostingEnabled()).resolves.toBe(true);
    await port.setHostingEnabled(false);
    expect(call).toHaveBeenCalledWith('user.setMultiUserEnabled', { enabled: false });
    await port.users();
    expect(call).toHaveBeenCalledWith('user.list', {});
    await port.models();
    expect(call).toHaveBeenCalledWith('ai.models', {});
  });

  it('still prefers the SDK method where it exists', async () => {
    const { client, call } = oldClient();
    await expect(createAd4mHostingAdmin(client).ledger!.agentKey()).resolves.toBe('typed');
    expect(call).not.toHaveBeenCalled();
  });

  it('rejects with a clear error naming the method when there is no generic call either', async () => {
    const port = createAd4mHostingAdmin({ runtime: {} });
    const error = await port.ledger!.snapshot().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HostingRpcUnavailableError);
    expect((error as HostingRpcUnavailableError).method).toBe('runtime.unytStatus');
    expect((error as Error).message).toMatch(/runtime\.unytStatus/);
    await expect(port.setHostingEnabled(true)).rejects.toThrow(/user\.setMultiUserEnabled/);
  });
});

describe('hosting missing-method diagnostics', () => {
  it.each([false, true])('records and rethrows missing RPC errors (generic=%s)', async (generic) => {
    resetMissingExecutorMethods();
    const error = new Error('Unknown type: runtime.unytStatus');
    const fail = vi.fn().mockRejectedValue(error);
    const client = generic ? { call: fail } : { runtime: { unytStatus: fail } };
    await expect(createAd4mHostingAdmin(client).ledger!.snapshot()).rejects.toBe(error);
    expect(missingExecutorMethods().map((entry) => entry.method)).toContain('runtime.unytStatus');
  });
});
