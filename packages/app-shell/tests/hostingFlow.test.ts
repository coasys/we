import {
  isAgentKey,
  LEDGER_ADDRESS_HINT,
  LEDGER_CURRENCY,
  LEDGER_UNIT,
  meteredOperations,
  toLedgerEntry,
} from '@we/backend-ad4m';
import type { HostingAdminPort, HostingHistory, HostingLedgerPort, HostingSnapshot } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createCredential } from '../src/shared/credential';
import { HostingIndexClient, HostingIndexError } from '../src/shared/hosting/indexClient';
import * as reachability from '../src/shared/hosting/reachability';
import {
  createHosting,
  deriveWizardStep,
  EMAIL_UNVERIFIED_MESSAGE,
  NO_LEDGER,
} from '../src/shared/stores/runtime/hosting';
import { reactivityPorts } from './support/engines';

const snapshot: HostingSnapshot = {
  joined: false,
  installedVersion: null,
  bundledVersion: '0.5.0',
  installError: null,
  agentKey: null,
  networkSeed: 'test',
  networkHash: null,
  expectedNetworkHash: null,
  peers: null,
  balance: null,
  balanceError: null,
};
/**
 * A node that hosts and charges: the hosting members, and its ledger's members both under `ledger` and
 * beside them, so a test can reach either as the same mock.
 */
function port(): HostingAdminPort &
  HostingLedgerPort & {
    hostingEnabled: () => Promise<boolean>;
    setHostingEnabled: (on: boolean) => Promise<void>;
  } {
  let on = false;
  // The ledger's names and the billing rules are the AD4M adapter's own, so these cases read as on a real node.
  const ledger = {
    currency: LEDGER_CURRENCY,
    unit: LEDGER_UNIT,
    addressHint: LEDGER_ADDRESS_HINT,
    isAddress: isAgentKey,
    snapshot: vi.fn(async () => snapshot),
    agentKey: vi.fn(async () => 'node-key'),
    join: vi.fn(async () => ({ agentKey: 'node-key', networkHash: 'hash', networkSeed: 'test', reinstalling: false })),
    wallet: vi.fn(async (): Promise<Awaited<ReturnType<HostingLedgerPort['wallet']>>> => {
      throw new Error('Ledger not installed');
    }),
    history: vi.fn(async (): Promise<HostingHistory> => ({ entries: [], readable: '[]' })),
    send: vi.fn(async () => 'uhCkkProposal'),
  };
  return {
    hostingEnabled: vi.fn(async () => on),
    setHostingEnabled: vi.fn(async (v: boolean) => {
      on = v;
    }),
    freeAccess: vi.fn(async () => false),
    setFreeAccess: vi.fn(async () => {}),
    rates: vi.fn(async () => []),
    setRates: vi.fn(async () => {}),
    users: vi.fn(async () => []),
    setUserCredits: vi.fn(async () => {}),
    setUserFreeAccess: vi.fn(async () => {}),
    models: vi.fn(async () => [{ name: 'Qwen', kind: 'LLM' }]),
    meteredOperations,
    ledger,
    ...ledger,
  };
}
const terms = { version: 'beta-v1', text: 'Beta terms verbatim.' };
const proof = { roles: { alliance: { membrane_proof: 'proof' } } };
const session = {
  index: 'https://hosting.ad4m.dev',
  hostId: 'host-id',
  authToken: 'SECRET',
  email: 'host@example.org',
};
function client() {
  const index = new HostingIndexClient();
  vi.spyOn(index, 'terms').mockResolvedValue(terms);
  vi.spyOn(index, 'signup').mockResolvedValue(session);
  vi.spyOn(index, 'login').mockResolvedValue(session);
  vi.spyOn(index, 'status').mockResolvedValue({ emailVerified: false });
  vi.spyOn(index, 'verify').mockResolvedValue();
  vi.spyOn(index, 'resend').mockResolvedValue();
  vi.spyOn(index, 'delete').mockResolvedValue();
  vi.spyOn(index, 'requestProof').mockResolvedValue(proof);
  return index;
}
const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  vi.restoreAllMocks();
});

describe.each(reactivityPorts)('hosting under %s', (_, makePort) => {
  function mount(desktop = true) {
    const r: ReactivityPort = makePort();
    const node = port();
    const index = client();
    const credential = createCredential(r);
    const [active, setActive] = r.signal<HostingAdminPort | undefined>(node);
    let flow!: ReturnType<typeof createHosting>;
    cleanups.push(
      r.root(() => {
        flow = createHosting({ reactivity: r, port: active, desktop, timers: globalThis, credential, index });
      }),
    );
    return { flow, node, index, credential, setActive };
  }
  it('requires a real successful probe and invalidates on URL change', async () => {
    const { flow } = mount();
    const probe = vi.spyOn(reachability, 'verifyHostingReachability').mockResolvedValue({
      https: 'https://host.example',
      wss: 'wss://host.example/api/v1/ws',
      reach: 'public',
      scope: 'this-browser',
    });
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    flow.hostingWizardContinue();
    expect(flow.hostingWizardStep()).toBe('reachability');
    await flow.hostingVerifyReachability('https://host.example');
    expect(probe).toHaveBeenCalledWith('https://host.example', { timers: globalThis });
    expect(flow.hostingWizardStep()).toBe('reachability');
    flow.hostingWizardContinue();
    expect(flow.hostingWizardStep()).toBe('dashboard');
    flow.hostingPublicUrlChanged('https://other.example');
    expect(flow.hostingReachabilityVerified()).toBe(false);
    expect(flow.hostingWizardStep()).toBe('reachability');
    expect(flow.hostingReachabilityStatus()).toContain('URL changed');
    probe.mockRejectedValue(new Error('TLS failed'));
    await flow.hostingVerifyReachability('https://other.example');
    expect(flow.hostingReachabilityVerified()).toBe(false);
    expect(flow.hostingReachabilityStatus()).toContain('TLS failed');
  });
  it('does not accept an obsolete in-flight probe after the URL changes', async () => {
    const { flow } = mount();
    let complete!: (value: Awaited<ReturnType<typeof reachability.verifyHostingReachability>>) => void;
    vi.spyOn(reachability, 'verifyHostingReachability').mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    const pending = flow.hostingVerifyReachability('https://old.example');
    flow.hostingPublicUrlChanged('https://new.example');
    complete({
      https: 'https://old.example',
      wss: 'wss://old.example/api/v1/ws',
      reach: 'public',
      scope: 'this-browser',
    });
    await pending;
    expect(flow.hostingReachabilityVerified()).toBe(false);
    expect(flow.hostingWizardStep()).toBe('reachability');
  });
  it('saves only a verified endpoint through the existing index session', async () => {
    const { flow, index, credential } = mount();
    const update = vi.spyOn(index, 'updateUrl').mockResolvedValue();
    await flow.hostingUpdateListingUrl();
    expect(update).not.toHaveBeenCalled();
    vi.spyOn(reachability, 'verifyHostingReachability').mockResolvedValue({
      https: 'https://host.example',
      wss: 'wss://host.example/api/v1/ws',
      reach: 'public',
      scope: 'this-browser',
    });
    await flow.hostingVerifyReachability('https://host.example');
    await flow.hostingUpdateListingUrl();
    expect(update).not.toHaveBeenCalled();
    vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
    credential.set('password');
    await flow.hostingLogin('host@example.org');
    await flow.hostingUpdateListingUrl();
    expect(update).toHaveBeenCalledWith(session, 'https://host.example', undefined);
    await flow.hostingUpdateListingUrl('My host', 'Public compute', 'Germany');
    expect(update).toHaveBeenLastCalledWith(
      session,
      'https://host.example',
      expect.objectContaining({
        name: 'My host',
        description: 'Public compute',
        location: 'Germany',
      }),
    );
    flow.hostingPublicUrlChanged('https://other.example');
    await flow.hostingUpdateListingUrl();
    expect(update).toHaveBeenCalledTimes(2);
  });
  it('hides and refuses every operation on web or without an operator port', async () => {
    const { flow, node, index, setActive } = mount(false);
    expect(flow.canManageHosting()).toBe(false);
    await flow.hostingLoad();
    await flow.hostingLogin('a@b.c');
    expect(node.snapshot).not.toHaveBeenCalled();
    expect(index.login).not.toHaveBeenCalled();
    const local = mount();
    local.setActive(undefined);
    expect(local.flow.canManageHosting()).toBe(false);
    setActive(undefined);
  });
  it('requires displayed terms and explicit acceptance; keeps the password out of the store', async () => {
    const { flow, credential, index } = mount();
    credential.set('password');
    await flow.hostingSignup('host@example.org', true);
    expect(index.signup).not.toHaveBeenCalled();
    await flow.hostingLoad();
    expect(flow.hostingTerms()).toBe(terms.text);
    await flow.hostingSignup('host@example.org', false);
    expect(index.signup).not.toHaveBeenCalled();
    await flow.hostingSignup('host@example.org', true);
    expect(index.signup).toHaveBeenCalledWith('host@example.org', 'password', terms);
    expect(credential.read()).toBe('');
    expect(flow.hostingAccountStage()).toBe('verify');
    expect(JSON.stringify(flow)).not.toContain('SECRET');
  });
  it('verifies, resends, and joins without trying an uninstalled ledger', async () => {
    const { flow, node, index, credential } = mount();
    credential.set('password');
    await flow.hostingLogin(session.email);
    await flow.hostingJoin();
    expect(node.join).not.toHaveBeenCalled();
    await flow.hostingResend();
    expect(index.resend).toHaveBeenCalledWith(session);
    vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
    await flow.hostingVerify('1234');
    expect(flow.hostingAccountStage()).toBe('ready');
    await flow.hostingJoin();
    expect(node.wallet).not.toHaveBeenCalled();
    expect(index.requestProof).toHaveBeenCalledWith(session, 'node-key');
    expect(node.join).toHaveBeenCalledWith(proof, false);
    await flow.hostingJoin('REPLACE');
    expect(node.join).toHaveBeenLastCalledWith(proof, true);
    await flow.hostingJoin('yes');
    expect(flow.hostingError()).toMatch('Type REPLACE');
  });
  it('reads a node with no ledger, and says why a paid step cannot run there', async () => {
    const { flow, node, index, credential, setActive } = mount();
    const { ledger: _ledger, snapshot: _s, agentKey: _k, join: _j, wallet: _w, history: _h, send: _x, ...free } = node;
    setActive(free);
    await flow.hostingLoad();
    expect(flow.hostingRateRows()).toBeDefined();
    expect(node.snapshot).not.toHaveBeenCalled();
    vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
    credential.set('password');
    await flow.hostingLogin(session.email);
    await flow.hostingJoin();
    expect(flow.hostingError()).toBe(NO_LEDGER);
    expect(index.requestProof).not.toHaveBeenCalled();
    await flow.hostingLoadWallet();
    expect(flow.hostingError()).toBe(NO_LEDGER);
  });
  it('shows proof errors without installing, and clears a failed login password', async () => {
    const { flow, node, index, credential } = mount();
    vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
    credential.set('password');
    await flow.hostingLogin(session.email);
    vi.mocked(index.requestProof).mockRejectedValue(new Error('Proof refused'));
    await flow.hostingJoin();
    expect(node.join).not.toHaveBeenCalled();
    expect(flow.hostingError()).toBe('Proof refused');
    flow.hostingSignOut();
    vi.mocked(index.login).mockRejectedValue(new Error('Wrong password'));
    credential.set('bad');
    await flow.hostingLogin(session.email);
    expect(credential.read()).toBe('');
  });
  it('requires typed deletion and preserves the local wallet', async () => {
    const { flow, index, credential, node } = mount();
    credential.set('password');
    await flow.hostingLogin(session.email);
    await flow.hostingDelete('yes');
    expect(index.delete).not.toHaveBeenCalled();
    await flow.hostingDelete('DELETE');
    expect(index.delete).toHaveBeenCalledWith(session);
    expect(flow.hostingAccountStage()).toBe('signed-out');
    expect(node.join).not.toHaveBeenCalled();
  });
  it('clears credentials on port change and discards late login results', async () => {
    const { flow, index, credential, setActive } = mount();
    let finish!: (value: typeof session) => void;
    vi.mocked(index.login).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    credential.set('password');
    const login = flow.hostingLogin(session.email);
    setActive(undefined);
    finish(session);
    await login;
    expect(flow.hostingAccountStage()).toBe('signed-out');
    expect(flow.hostingAccountEmail()).toBe('');
    expect(credential.read()).toBe('');
  });
  it('does not let concurrent submissions duplicate external effects', async () => {
    const { flow, index, credential } = mount();
    credential.set('password');
    await Promise.all([flow.hostingLogin(session.email), flow.hostingLogin(session.email)]);
    expect(index.login).toHaveBeenCalledTimes(1);
  });
  it('loads independent host settings despite an unavailable Unyt status', async () => {
    const { flow, node } = mount();
    vi.mocked(node.snapshot).mockRejectedValue(new Error('Old executor'));
    await flow.hostingLoad();
    expect(flow.hostingTerms()).toBe(terms.text);
    expect(flow.hostingError()).toMatch('Old executor');
    await flow.hostingSetRate('link write', '-1');
    expect(node.setRates).not.toHaveBeenCalled();
    await flow.hostingSetRate('query', '0.5');
    expect(node.setRates).not.toHaveBeenCalled();
    expect(flow.hostingError()).toMatch('not an operation this node meters');
    await flow.hostingSetRate('link write', '0.5');
    expect(node.setRates).toHaveBeenCalledWith([{ description: 'link write', price: 0.5 }]);
  });
  it('lists exact metered keys and saves suggested defaults for the unsaved ones only', async () => {
    const { flow, node } = mount();
    vi.mocked(node.rates).mockResolvedValue([
      { description: 'link write', price: 0.1 },
      { description: 'old free text', price: 3 },
    ]);
    await flow.hostingLoad();
    expect(flow.hostingRateRows().map((row) => row.key)).toEqual(['link write', 'Qwen']);
    expect(flow.hostingUnmeteredRates()).toEqual([{ description: 'old free text', price: 3 }]);
    expect(flow.hostingRatesUnsaved()).toBe(true);
    await flow.hostingSaveSuggestedRates();
    expect(node.setRates).toHaveBeenCalledWith([
      { description: 'link write', price: 0.1 },
      { description: 'old free text', price: 3 },
      { description: 'Qwen', price: 0.05 },
    ]);
  });
  it('sends HOT only after a review and a typed SEND, once per review', async () => {
    const { flow, node } = mount();
    const key = `uhCAk${'a'.repeat(48)}`;
    await flow.hostingConfirmTransfer('SEND');
    expect(node.send).not.toHaveBeenCalled();
    expect(flow.hostingError()).toMatch('Review the transfer first');
    await flow.hostingReviewTransfer(key, '0');
    expect(flow.hostingTransferReview()).toBe('');
    await flow.hostingReviewTransfer('not-a-key', '1');
    expect(flow.hostingError()).toMatch('agent key');
    await flow.hostingReviewTransfer(key, '1.5');
    expect(flow.hostingTransferReview()).toContain('Send 1.5 HOT');
    await flow.hostingConfirmTransfer('send');
    expect(node.send).not.toHaveBeenCalled();
    await flow.hostingConfirmTransfer('SEND');
    expect(node.send).toHaveBeenCalledWith(key, '1.5');
    expect(flow.hostingTransferReview()).toBe('');
    await flow.hostingConfirmTransfer('SEND');
    expect(node.send).toHaveBeenCalledTimes(1);
  });
  it('resolves a hosted user email to their wallet address and drops the review on port change', async () => {
    const { flow, node, setActive } = mount();
    const wallet = `uhCAk${'b'.repeat(48)}`;
    vi.mocked(node.users).mockResolvedValue([
      {
        email: 'Tenant@example.org',
        id: 'did:t',
        lastSeen: null,
        credits: '1',
        freeAccess: false,
        walletAddress: wallet,
      },
    ]);
    await flow.hostingLoad();
    await flow.hostingReviewTransfer('tenant@example.org', '2');
    expect(flow.hostingTransferReview()).toContain(wallet);
    setActive(port());
    expect(flow.hostingTransferReview()).toBe('');
  });
  it('requires a new transfer review after refreshing hosted-user addresses', async () => {
    const { flow, node } = mount();
    const wallet = `uhCAk${'b'.repeat(48)}`;
    await flow.hostingReviewTransfer(wallet, '2');
    expect(flow.hostingTransferReview()).toContain(wallet);
    await flow.hostingLoad();
    expect(flow.hostingTransferReview()).toBe('');
    await flow.hostingConfirmTransfer('SEND');
    expect(node.send).not.toHaveBeenCalled();
  });
  it('summarizes earnings from incoming history entries', async () => {
    const { flow, node } = mount();
    const wallet = `uhCAk${'c'.repeat(48)}`;
    vi.mocked(node.users).mockResolvedValue([
      { email: 't@example.org', id: 'did:t', lastSeen: null, credits: '1', freeAccess: false, walletAddress: wallet },
    ]);
    vi.mocked(node.wallet).mockResolvedValue({ agentKey: 'k', balance: null });
    vi.mocked(node.history).mockResolvedValue({
      entries: [
        toLedgerEntry({ amount: '2', direction: 'incoming', counterparty: wallet }),
        toLedgerEntry({ amount: -1 }),
        toLedgerEntry({ amount: '0.5', type: 'credit' }),
      ],
      readable: '',
    });
    await flow.hostingLoad();
    await flow.hostingLoadWallet();
    const earnings = flow.hostingEarnings()!;
    expect(earnings.total).toBe('2.50 HOT');
    expect(earnings.count).toBe(2);
    expect(earnings.perUser).toEqual([{ did: 'did:t', email: 't@example.org', total: '2.00 HOT', count: 1 }]);
    expect(earnings.recent[0]).toMatchObject({ amount: '+2.00 HOT', from: 't@example.org' });
  });
  it('labels a payer without an email by its DID, and resolves only users with an email', async () => {
    const { flow, node } = mount();
    const wallet = `uhCAk${'d'.repeat(48)}`;
    vi.mocked(node.users).mockResolvedValue([
      { email: null, id: 'did:key:z', lastSeen: null, credits: '1', freeAccess: false, walletAddress: wallet },
    ]);
    vi.mocked(node.wallet).mockResolvedValue({ agentKey: 'k', balance: null });
    vi.mocked(node.history).mockResolvedValue({
      entries: [toLedgerEntry({ amount: '3', direction: 'incoming', counterparty: wallet })],
      readable: '',
    });
    await flow.hostingLoad();
    await flow.hostingLoadWallet();
    const earnings = flow.hostingEarnings()!;
    expect(earnings.perUser).toEqual([{ did: 'did:key:z', email: null, total: '3.00 HOT', count: 1 }]);
    expect(earnings.recent[0]).toMatchObject({ from: 'did:key:z' });
    await flow.hostingReviewTransfer('nobody@example.org', '2');
    expect(flow.hostingTransferReview()).toBe('');
  });
  it('maps a proof refusal for an unverified email back to the verify step', async () => {
    const { flow, node, index, credential } = mount();
    vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
    vi.mocked(index.requestProof).mockRejectedValue(
      new HostingIndexError('request-membrane-proof: index answered 400: Email must be verified', 400),
    );
    await flow.hostingLoad();
    await flow.hostingSetEnabled(true);
    flow.hostingWizardContinue();
    credential.set('password');
    await flow.hostingLogin(session.email);
    expect(flow.hostingWizardStep()).toBe('join');
    await flow.hostingJoin();
    expect(node.join).not.toHaveBeenCalled();
    expect(flow.hostingAccountStage()).toBe('verify');
    expect(flow.hostingWizardStep()).toBe('verify');
    expect(flow.hostingError()).toBe(EMAIL_UNVERIFIED_MESSAGE);
    expect(flow.hostingErrorStep()).toBe('verify');
  });
  it('choosing free access ends setup without joining HoloFuel', async () => {
    const { flow, node } = mount();
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    expect(node.setFreeAccess).toHaveBeenCalledWith(true);
    expect(flow.hostingWizardStep()).toBe('reachability');
    expect(node.join).not.toHaveBeenCalled();
    flow.hostingWizardEdit('mode');
    await flow.hostingSetFreeAccess(false);
    expect(flow.hostingWizardStep()).toBe('account');
  });
  it('does not keep the free-access progress after switching to paid mode', async () => {
    const { flow, node } = mount();
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    expect(flow.hostingProgress()).toBe('Free access saved.');
    flow.hostingWizardEdit('mode');
    await flow.hostingSetFreeAccess(false);
    expect(node.setFreeAccess).toHaveBeenLastCalledWith(false);
    expect(flow.hostingProgress()).toBe('Paid mode saved.');
    expect(flow.hostingProgress()).not.toContain('Free access');
  });
  it('verifies a private-network address but refuses to publish it to the index', async () => {
    const { flow, index, credential } = mount();
    vi.spyOn(reachability, 'verifyHostingReachability').mockResolvedValue({
      https: 'https://host.lan:12001',
      wss: 'wss://host.lan:12001/api/v1/ws',
      reach: 'private',
      scope: 'this-browser',
    });
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    await flow.hostingVerifyReachability('https://host.lan:12001');
    expect(flow.hostingReachabilityVerified()).toBe(true);
    expect(flow.hostingReachabilityPrivate()).toBe(true);
    expect(flow.hostingReachabilityOutcome()).toBe('success');
    expect(flow.hostingReachabilityStatus()).toContain('private network');
    const update = vi.spyOn(index, 'updateUrl').mockResolvedValue();
    vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
    credential.set('password');
    await flow.hostingLogin('host@example.org');
    await flow.hostingUpdateListingUrl('My host');
    expect(flow.hostingError()).toContain('private network');
    expect(update).not.toHaveBeenCalled();
  });
  it('reports the reachability outcome through idle, checking, success and failure', async () => {
    const { flow } = mount();
    expect(flow.hostingReachabilityOutcome()).toBe('idle');
    let fail = true;
    vi.spyOn(reachability, 'verifyHostingReachability').mockImplementation(async () => {
      if (fail) throw new Error('TLS failed');
      return {
        https: 'https://host.example',
        wss: 'wss://host.example/api/v1/ws',
        reach: 'public',
        scope: 'this-browser',
      };
    });
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    await flow.hostingVerifyReachability('https://host.example');
    expect(flow.hostingReachabilityOutcome()).toBe('failure');
    expect(flow.hostingReachabilityStatus()).toContain('TLS failed');
    // The status line is this step's error surface; the shared error stays empty.
    expect(flow.hostingError()).toBe('');
    fail = false;
    await flow.hostingVerifyReachability('https://host.example');
    expect(flow.hostingReachabilityOutcome()).toBe('success');
    flow.hostingPublicUrlChanged('https://other.example');
    expect(flow.hostingReachabilityOutcome()).toBe('idle');
    expect(flow.hostingReachabilityPrivate()).toBe(false);
  });
  it('keeps independent load errors on their own step and does not break free hosting', async () => {
    const { flow, node } = mount();
    vi.mocked(node.snapshot).mockRejectedValue(new Error('Update the AD4M client to read HoloFuel status.'));
    await flow.hostingLoad();
    expect(flow.hostingStepErrors().join).toContain('Update the AD4M client');
    expect(flow.hostingStepErrors().off).toBeUndefined();
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    expect(flow.hostingWizardStep()).toBe('reachability');
    expect(flow.hostingStepErrors().join).toContain('Update the AD4M client');
  });
  it('rolls back a custody refusal, re-reads the executor and disables further enabling', async () => {
    const { flow, node } = mount();
    vi.mocked(node.setHostingEnabled).mockRejectedValue(
      new Error('RPC 403: Refusing the custody channel with multi-user mode: keep the key safe'),
    );
    await flow.hostingSetEnabled(true);
    expect(node.hostingEnabled).toHaveBeenCalledOnce();
    expect(flow.hostingEnabled()).toBe(false);
    expect(flow.hostingWizardStep()).toBe('off');
    expect(flow.hostingBlockReason()).toContain('older AD4M executor');
    expect(flow.hostingError()).not.toContain('RPC 403');
    expect(flow.hostingBlockDetails()).toContain('RPC 403');
    await flow.hostingSetEnabled(true);
    expect(node.setHostingEnabled).toHaveBeenCalledOnce();
  });
  it('enables desktop hosting without a custody block when the executor accepts it', async () => {
    const { flow, node } = mount();
    await flow.hostingSetEnabled(true);
    expect(node.setHostingEnabled).toHaveBeenCalledWith(true);
    expect(flow.hostingEnabled()).toBe(true);
    expect(flow.hostingWizardStep()).toBe('mode');
    expect(flow.hostingBlockReason()).toBe('');
    expect(flow.hostingBlockDetails()).toBe('');
  });
  it('uses the read-back state after successful writes and restores on any refusal', async () => {
    const { flow, node } = mount();
    vi.mocked(node.setHostingEnabled).mockResolvedValue();
    await flow.hostingSetEnabled(true);
    expect(flow.hostingEnabled()).toBe(false);
    vi.mocked(node.setHostingEnabled).mockRejectedValue(new Error('not allowed'));
    await flow.hostingSetEnabled(true);
    expect(flow.hostingEnabled()).toBe(false);
    expect(node.hostingEnabled).toHaveBeenCalledTimes(2);
    expect(flow.hostingError()).toBe('not allowed');
  });
  it('re-reads the account status on refresh after a failed status read', async () => {
    const { flow, index, credential } = mount();
    vi.mocked(index.status).mockRejectedValueOnce(new Error('index down'));
    credential.set('password');
    await flow.hostingLogin(session.email);
    expect(flow.hostingAccountStage()).toBe('verify');
    vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
    await flow.hostingLoad();
    expect(flow.hostingAccountStage()).toBe('ready');
  });
  it('clears the submitted password before awaiting, never newer input', async () => {
    const { flow, index, credential } = mount();
    let finish!: (value: typeof session) => void;
    vi.mocked(index.login).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    credential.set('password');
    const login = flow.hostingLogin(session.email);
    expect(credential.read()).toBe('');
    credential.set('newer');
    finish(session);
    await login;
    expect(index.login).toHaveBeenCalledWith(session.email, 'password');
    expect(credential.read()).toBe('newer');
  });
  it('does not replace the rate table after a failed rates read', async () => {
    const { flow, node } = mount();
    vi.mocked(node.rates).mockRejectedValueOnce(new Error('rates down'));
    await flow.hostingLoad();
    vi.mocked(node.rates).mockRejectedValueOnce(new Error('rates down'));
    await flow.hostingSetRate('link write', '0.5');
    expect(node.setRates).not.toHaveBeenCalled();
    vi.mocked(node.rates).mockResolvedValue([{ description: 'kept', price: 2 }]);
    await flow.hostingSetRate('link write', '0.5');
    expect(node.setRates).toHaveBeenCalledWith([
      { description: 'kept', price: 2 },
      { description: 'link write', price: 0.5 },
    ]);
  });
  it('keeps a model-load error after a rate save', async () => {
    const { flow, node } = mount();
    vi.mocked(node.models).mockRejectedValueOnce(new Error('models down'));
    await flow.hostingLoad();
    expect(flow.hostingStepErrors().prices).toContain('models down');
    flow.hostingWizardEdit('prices');
    await flow.hostingSetEnabled(true);
    flow.hostingWizardEdit('prices');
    await flow.hostingSetRate('link write', '0');
    await flow.hostingSaveSuggestedRates();
    expect(flow.hostingStepErrors().prices).toContain('models down');
    await flow.hostingLoad();
    expect(flow.hostingStepErrors().prices).toBeUndefined();
  });
  it('keeps an acknowledged enable when the read-back fails', async () => {
    const { flow, node } = mount();
    vi.mocked(node.hostingEnabled).mockRejectedValueOnce(new Error('read failed'));
    await flow.hostingSetEnabled(true);
    expect(flow.hostingEnabled()).toBe(true);
    expect(flow.hostingError()).toBe('read failed');
  });
  it('refuses to confirm an unknown hosting mode', async () => {
    const { flow, node } = mount();
    vi.mocked(node.freeAccess).mockRejectedValueOnce(new Error('mode down'));
    await flow.hostingLoad();
    await flow.hostingSetEnabled(true);
    expect(flow.hostingWizardStep()).toBe('mode');
    flow.hostingWizardContinue();
    expect(flow.hostingWizardStep()).toBe('mode');
    expect(flow.hostingError()).toContain('Choose Free or Paid');
    await flow.hostingSetFreeAccess(false);
    expect(flow.hostingWizardStep()).not.toBe('mode');
  });
  it('drops the previous transfer review when a replacement is refused', async () => {
    const { flow, node } = mount();
    const key = `uhCAk${'a'.repeat(48)}`;
    await flow.hostingReviewTransfer(key, '1');
    expect(flow.hostingTransferReview()).not.toBe('');
    await flow.hostingReviewTransfer(key, '0');
    expect(flow.hostingTransferReview()).toBe('');
    await flow.hostingConfirmTransfer('SEND');
    expect(node.send).not.toHaveBeenCalled();
  });
  it('walks the wizard: off, mode, account, verify, join, prices, dashboard, with edits', async () => {
    const { flow, node, index, credential, setActive } = mount();
    await flow.hostingLoad();
    expect(flow.hostingEnabled()).toBe(false);
    expect(flow.hostingWizardStep()).toBe('off');
    flow.hostingWizardEdit('prices');
    expect(flow.hostingWizardStep()).toBe('off');
    await flow.hostingSetEnabled(true);
    expect(node.setHostingEnabled).toHaveBeenCalledWith(true);
    expect(flow.hostingWizardStep()).toBe('mode');
    flow.hostingWizardContinue();
    expect(flow.hostingWizardStep()).toBe('account');
    credential.set('password');
    await flow.hostingLogin(session.email);
    expect(flow.hostingWizardStep()).toBe('verify');
    await flow.hostingVerify('');
    expect(flow.hostingErrorStep()).toBe('verify');
    vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
    await flow.hostingVerify('123456');
    expect(flow.hostingErrorStep()).toBeNull();
    expect(flow.hostingWizardStep()).toBe('join');
    vi.mocked(node.snapshot).mockResolvedValue({ ...snapshot, joined: true });
    await flow.hostingJoin();
    expect(flow.hostingRatesUnsaved()).toBe(true);
    expect(flow.hostingWizardStep()).toBe('prices');
    flow.hostingWizardContinue();
    expect(flow.hostingWizardStep()).toBe('reachability');
    flow.hostingWizardEdit('mode');
    expect(flow.hostingWizardStep()).toBe('mode');
    flow.hostingWizardContinue();
    expect(flow.hostingWizardStep()).toBe('reachability');
    await flow.hostingSetEnabled(false);
    expect(flow.hostingWizardStep()).toBe('off');
    setActive(undefined);
    expect(flow.hostingEnabled()).toBeNull();
  });
});

describe('deriveWizardStep', () => {
  const base = {
    enabled: true as boolean | null,
    joined: false,
    free: false,
    stage: 'signed-out' as const,
    modeConfirmed: true,
    pricesConfirmed: false,
    ratesUnsaved: false,
    editing: null,
  };
  it('is off unless the executor says hosting is on', () => {
    expect(deriveWizardStep({ ...base, enabled: null })).toBe('off');
    expect(deriveWizardStep({ ...base, enabled: false, editing: 'prices' })).toBe('off');
  });
  it('free mode bypasses account, verification, join and prices', () => {
    expect(deriveWizardStep({ ...base, free: true, ratesUnsaved: true })).toBe('reachability');
    expect(deriveWizardStep({ ...base, joined: true, stage: 'verify' })).toBe('verify');
  });
  it('skips setup for a joined node and asks for prices only while some are unsaved', () => {
    expect(deriveWizardStep({ ...base, modeConfirmed: false, joined: true })).toBe('reachability');
    expect(deriveWizardStep({ ...base, joined: true, ratesUnsaved: true })).toBe('prices');
    expect(deriveWizardStep({ ...base, joined: true, ratesUnsaved: true, pricesConfirmed: true })).toBe('reachability');
  });
});
