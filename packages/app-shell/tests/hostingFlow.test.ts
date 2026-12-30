import {
  createAd4mHostingAdmin,
  isAgentKey,
  LEDGER_ADDRESS_HINT,
  LEDGER_CURRENCY,
  LEDGER_UNIT,
  meteredOperations,
  toLedgerEntry,
} from '@we/backend-ad4m';
import type {
  HostingAdminPort,
  HostingEndpoint,
  HostingHistory,
  HostingLedgerPort,
  HostingSnapshot,
  HostingUser,
} from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createCredential } from '../src/shared/credential';
import { HostingIndexClient, HostingIndexError } from '../src/shared/hosting/indexClient';
import {
  createHosting,
  deriveWizardStep,
  EMAIL_UNVERIFIED_MESSAGE,
  HOSTING_DETECT_BACKOFF_MS,
  HOSTING_POLL_MS,
  HOSTING_PUBLIC_URL_KEY,
  HOSTING_SETUP_DONE_KEY,
  HOSTING_WALLET_RETRY_MS,
  type HostingDeps,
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
  // The ledger's names, the billing rules and the address rules are the AD4M adapter's own, so these
  // cases read as on a real node.
  const ad4m = createAd4mHostingAdmin({ runtime: {} });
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
    // How an AD4M node reads an address and explains a refusal; the probe itself is each case's.
    publicEndpoint: ad4m.publicEndpoint,
    explainRefusal: ad4m.explainRefusal,
    checkReachable: vi.fn(async (input: string): Promise<HostingEndpoint> => ad4m.publicEndpoint!(input)),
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
  function mount(
    desktop = true,
    checkServerFiles?: () => Promise<string | null>,
    storage?: Map<string, string> | NonNullable<HostingDeps['storage']>,
    withPort = true,
    now: () => number = () => Date.now(),
    extra?: { live?: () => boolean; timers?: Parameters<typeof createHosting>[0]['timers'] } | 'page',
  ) {
    const r: ReactivityPort = makePort();
    const node = port();
    const index = client();
    const credential = createCredential(r);
    const [active, setActive] = r.signal<HostingAdminPort | undefined>(withPort ? node : undefined);
    // `extra: 'page'` mounts with the Hosting page on screen; `setShown(false)` closes it.
    const [shown, setShown] = r.signal(true);
    let flow!: ReturnType<typeof createHosting>;
    const dispose = r.root(() => {
      flow = createHosting({
        reactivity: r,
        port: active,
        desktop,
        timers: globalThis,
        ...(extra === 'page' ? { live: shown } : (extra ?? {})),
        credential,
        index,
        checkServerFiles,
        now,
        storage:
          storage instanceof Map
            ? {
                getItem: (k) => storage.get(k) ?? null,
                setItem: (k, v) => void storage.set(k, v),
                removeItem: (k) => void storage.delete(k),
              }
            : storage,
      });
    });
    cleanups.push(dispose);
    return { flow, node, index, credential, setActive, setShown, dispose };
  }
  it('keeps a public URL Verify accepted across a restart, and never stores a draft', async () => {
    // The field came back empty after every node restart: the URL lived only in memory.
    const storage = new Map<string, string>();
    const first = mount(true, undefined, storage);
    await first.flow.hostingSetEnabled(true);
    first.flow.hostingPublicUrlChanged('https://host.example:12001');
    expect(storage.size).toBe(0); // a draft stays in memory
    await first.flow.hostingVerifyReachability('https://host.example:12001');
    expect(mount(true, undefined, storage).flow.hostingReachability().publicUrl).toBe('https://host.example:12001');
    // A typed address with credentials in it is refused before anything is stored or probed.
    const second = mount(true, undefined, storage);
    await second.flow.hostingSetEnabled(true);
    second.flow.hostingPublicUrlChanged('https://user:secret@host.example/?token=abc');
    await second.flow.hostingVerifyReachability('https://user:secret@host.example/?token=abc');
    // The restored address is re-checked in the background; the refused one is never probed.
    expect(second.node.checkReachable).not.toHaveBeenCalledWith(
      'https://user:secret@host.example/?token=abc',
      expect.anything(),
    );
    expect(second.flow.hostingReachability().outcome).toBe('failure');
    expect([...storage.values()].join()).not.toContain('secret');
  });

  it('stores a bare host name Verify accepted, replacing an older saved address', async () => {
    const storage = new Map([[HOSTING_PUBLIC_URL_KEY, 'https://old.example']]);
    const first = mount(true, undefined, storage);
    await first.flow.hostingSetEnabled(true);
    first.flow.hostingPublicUrlChanged('host.example');
    await first.flow.hostingVerifyReachability('host.example');
    expect(storage.get(HOSTING_PUBLIC_URL_KEY)).toBe('host.example');
    expect(mount(true, undefined, storage).flow.hostingReachability().publicUrl).toBe('host.example');
  });

  it('forgets the saved public URL when the operator clears the field', async () => {
    const storage = new Map<string, string>();
    const first = mount(true, undefined, storage);
    await first.flow.hostingSetEnabled(true);
    await first.flow.hostingVerifyReachability('https://host.example:12001');
    expect(storage.has(HOSTING_PUBLIC_URL_KEY)).toBe(true);
    first.flow.hostingPublicUrlChanged('');
    expect(storage.has(HOSTING_PUBLIC_URL_KEY)).toBe(false);
    expect(mount(true, undefined, storage).flow.hostingReachability().publicUrl).toBe('');
  });

  it('clears a stored public URL from before validation that holds credentials', () => {
    const storage = new Map([[HOSTING_PUBLIC_URL_KEY, 'https://user:secret@host.example/?token=abc']]);
    expect(mount(true, undefined, storage).flow.hostingReachability().publicUrl).toBe('');
    expect(storage.has(HOSTING_PUBLIC_URL_KEY)).toBe(false);
  });
  it('keeps a restored URL while no port can check it, then clears one the endpoint check rejects', () => {
    for (const bad of ['http://host.example', 'https://host.example/proxy']) {
      const storage = new Map([[HOSTING_PUBLIC_URL_KEY, bad]]);
      const { flow, node, setActive } = mount(true, undefined, storage, false);
      // While the backend port is missing the endpoint check cannot run: the saved value is kept.
      expect(flow.hostingReachability().publicUrl).toBe(bad);
      expect(storage.get(HOSTING_PUBLIC_URL_KEY)).toBe(bad);
      // Once it arrives the check runs on the restored value and a rejected one is forgotten.
      setActive(node);
      expect(flow.hostingReachability().publicUrl).toBe('');
      expect(storage.has(HOSTING_PUBLIC_URL_KEY)).toBe(false);
    }
    const good = new Map([[HOSTING_PUBLIC_URL_KEY, 'https://host.example:12001']]);
    const kept = mount(true, undefined, good, false);
    kept.setActive(kept.node);
    expect(kept.flow.hostingReachability().publicUrl).toBe('https://host.example:12001');
    expect(good.get(HOSTING_PUBLIC_URL_KEY)).toBe('https://host.example:12001');
  });

  it('after a restart, a first setup waits on the saved address re-check; a finished one does not', async () => {
    const storage = new Map([[HOSTING_PUBLIC_URL_KEY, 'https://host.example']]);
    const at = new Date(2026, 11, 18, 19, 5).getTime();
    const { flow, node } = mount(true, undefined, storage, true, () => at);
    let answer!: (value: HostingEndpoint) => void;
    const probe = vi.mocked(node.checkReachable!).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    flow.hostingWizardContinue();
    await vi.waitFor(() => expect(probe).toHaveBeenCalledTimes(1));
    expect(probe).toHaveBeenCalledWith('https://host.example', { timers: globalThis });
    // A saved address is a candidate, not a verified one: the first-time setup holds on the
    // reachability step (without holding the page busy) until the background check answers.
    expect(flow.hostingWizard().step).toBe('reachability');
    expect(flow.hostingWizard().busy).toBe(false);
    expect(flow.hostingReachability()).toMatchObject({ outcome: 'checking', status: 'Checking…', settled: false });
    answer({ https: 'https://host.example', reach: 'public' });
    await vi.waitFor(() => expect(flow.hostingReachability().outcome).toBe('success'));
    expect(flow.hostingReachability().status).toBe(
      'Verified at 19:05: https://host.example answers over HTTPS and WSS.',
    );
    expect(flow.hostingReachability().verified).toBe(true);
    expect(flow.hostingWizard().step).toBe('dashboard');
    // Once per connection: another load does not probe again.
    await flow.hostingLoad();
    expect(probe).toHaveBeenCalledTimes(1);

    // The finished setup on this device opens on the dashboard on the next start — the saved
    // address is again just a candidate, re-checked in the background.
    const second = mount(true, undefined, storage);
    vi.mocked(second.node.hostingEnabled).mockResolvedValue(true);
    vi.mocked(second.node.freeAccess).mockResolvedValue(true);
    vi.mocked(second.node.checkReachable!).mockRejectedValue(new Error('WSS did not answer within 10 s'));
    await second.flow.hostingLoad();
    expect(second.flow.hostingWizard().step).toBe('dashboard');
    await vi.waitFor(() => expect(second.flow.hostingReachability().outcome).toBe('failure'));
    expect(second.flow.hostingReachability().settled).toBe(false);
    expect(second.flow.hostingWizard().step).toBe('dashboard');
  });
  it('keeps a finished setup on the dashboard when the background re-check fails', async () => {
    const storage = new Map([
      [HOSTING_PUBLIC_URL_KEY, 'https://host.example'],
      [HOSTING_SETUP_DONE_KEY, 'true'],
    ]);
    const { flow, node } = mount(true, undefined, storage);
    const probe = vi.mocked(node.checkReachable!).mockRejectedValue(new Error('WSS did not answer within 10 s'));
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    flow.hostingWizardContinue();
    await vi.waitFor(() => expect(flow.hostingReachability().outcome).toBe('failure'));
    expect(flow.hostingReachability().status).toBe('WSS did not answer within 10 s');
    expect(flow.hostingWizard().step).toBe('dashboard');
    probe.mockResolvedValue({ https: 'https://host.example', reach: 'public' });
    flow.hostingRecheckReachability();
    await vi.waitFor(() => expect(flow.hostingReachability().outcome).toBe('success'));
    expect(probe).toHaveBeenCalledTimes(2);
    expect(flow.hostingWizard().step).toBe('dashboard');
    // A new address is not the verified one; the finished setup still opens on the dashboard,
    // where the template warns about it.
    flow.hostingPublicUrlChanged('https://other.example');
    expect(flow.hostingReachability().settled).toBe(false);
    expect(flow.hostingWizard().step).toBe('dashboard');
  });
  it('does not re-check a saved address while hosting is off', async () => {
    const storage = new Map([[HOSTING_PUBLIC_URL_KEY, 'https://host.example']]);
    const { flow, node } = mount(true, undefined, storage);
    await flow.hostingLoad();
    expect(flow.hostingWizard().step).toBe('off');
    expect(node.checkReachable).not.toHaveBeenCalled();
  });

  it('opens a finished setup on the dashboard after a restart, without a Verify', async () => {
    const storage = new Map<string, string>();
    const first = mount(true, undefined, storage);
    await first.flow.hostingSetEnabled(true);
    await first.flow.hostingSetFreeAccess(true);
    first.flow.hostingWizardContinue();
    await first.flow.hostingVerifyReachability('https://host.example');
    first.flow.hostingWizardContinue();
    expect(first.flow.hostingWizard().step).toBe('dashboard');
    // The marker is bound to the verified address — an unbound draft cannot reopen the dashboard.
    expect(storage.get(HOSTING_SETUP_DONE_KEY)).toBe('https://host.example');

    // App restarted: a new store over the same node (hosting on, free mode) and the same device
    // storage. The address check fails this time; the setup must not come back for it.
    const second = mount(true, undefined, storage);
    vi.mocked(second.node.hostingEnabled).mockResolvedValue(true);
    vi.mocked(second.node.freeAccess).mockResolvedValue(true);
    vi.mocked(second.node.checkReachable!).mockRejectedValue(new Error('WSS did not answer within 10 s'));
    await second.flow.hostingLoad();
    expect(second.flow.hostingWizard().step).toBe('dashboard');
    await vi.waitFor(() => expect(second.flow.hostingReachability().outcome).toBe('failure'));
    expect(second.flow.hostingWizard().step).toBe('dashboard');
    // A step opens again only through its edit button.
    second.flow.hostingWizardEdit('reachability');
    expect(second.flow.hostingWizard().step).toBe('reachability');
  });
  it('holds a first setup on the reachability step until an address verifies', async () => {
    const { flow } = mount();
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    flow.hostingWizardContinue();
    flow.hostingPublicUrlChanged('https://host.example');
    flow.hostingWizardContinue();
    expect(flow.hostingWizard().step).toBe('reachability');
  });
  it('opens a finished paid setup on the dashboard, and replays it once the node no longer holds it', async () => {
    const storage = new Map([[HOSTING_SETUP_DONE_KEY, 'true']]);
    const { flow, node } = mount(true, undefined, storage);
    vi.mocked(node.hostingEnabled).mockResolvedValue(true);
    vi.mocked(node.snapshot).mockResolvedValue({ ...snapshot, joined: true });
    await flow.hostingLoad();
    // Signed out of the index (its session is not kept) and default prices: still the dashboard.
    expect(flow.hostingAccount().stage).toBe('signed-out');
    expect(flow.hostingWizard().step).toBe('dashboard');
    // Another node that never joined: the mark alone does not skip its setup.
    const other = mount(true, undefined, storage);
    vi.mocked(other.node.hostingEnabled).mockResolvedValue(true);
    await other.flow.hostingLoad();
    expect(other.flow.hostingWizard().step).not.toBe('dashboard');
  });
  it('drops a poll answer issued before a write when it lands after the write re-reads', async () => {
    const hosted = (id: string): HostingUser => ({
      id,
      email: null,
      lastSeen: null,
      credits: '0',
      freeAccess: false,
      walletAddress: null,
    });
    let tick!: () => void;
    const timers = {
      ...globalThis,
      setInterval: vi.fn((cb: () => void, ms?: number) => {
        if (ms === HOSTING_POLL_MS) tick = cb;
        return 1 as never;
      }),
      clearInterval: vi.fn(),
    };
    const { flow, node } = mount(true, undefined, undefined, true, undefined, { live: () => true, timers });
    await flow.hostingSetEnabled(true);
    expect(tick).toBeDefined();
    // The poll's users read is still out when the write starts.
    let release!: (users: HostingUser[]) => void;
    vi.mocked(node.users)
      .mockImplementationOnce(() => new Promise((res) => (release = res)))
      .mockResolvedValue([hosted('did:fresh')]);
    tick();
    await flow.hostingSetUserFreeAccess('did:fresh', true);
    expect(flow.hostingUserRows().map((row) => row.id)).toEqual(['did:fresh']);
    // The pre-write answer lands late and is dropped: `busy` alone cannot order it.
    release([hosted('did:stale')]);
    await Promise.resolve();
    expect(flow.hostingUserRows().map((row) => row.id)).toEqual(['did:fresh']);
  });

  it('requires a real successful probe and invalidates on URL change', async () => {
    const { flow, node } = mount();
    const probe = vi.mocked(node.checkReachable!).mockResolvedValue({
      https: 'https://host.example',
      reach: 'public',
    });
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    flow.hostingWizardContinue();
    expect(flow.hostingWizard().step).toBe('reachability');
    await flow.hostingVerifyReachability('https://host.example');
    expect(probe).toHaveBeenCalledWith('https://host.example', { timers: globalThis });
    expect(flow.hostingWizard().step).toBe('reachability');
    flow.hostingWizardContinue();
    expect(flow.hostingWizard().step).toBe('dashboard');
    flow.hostingPublicUrlChanged('https://other.example');
    expect(flow.hostingReachability().verified).toBe(false);
    // The setup is done: the changed address is a warning on the dashboard, not a step again.
    expect(flow.hostingWizard().step).toBe('dashboard');
    expect(flow.hostingReachability().status).toContain('URL changed');
    probe.mockRejectedValue(new Error('TLS failed'));
    await flow.hostingVerifyReachability('https://other.example');
    expect(flow.hostingReachability().verified).toBe(false);
    expect(flow.hostingReachability().status).toContain('TLS failed');
  });
  it('does not accept an obsolete in-flight probe after the URL changes', async () => {
    const { flow, node } = mount();
    let complete!: (value: HostingEndpoint) => void;
    vi.mocked(node.checkReachable!).mockImplementation(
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
      reach: 'public',
    });
    await pending;
    expect(flow.hostingReachability().verified).toBe(false);
    expect(flow.hostingWizard().step).toBe('reachability');
  });
  it('reports the form’s own file check instead of probing the address', async () => {
    const { flow, node } = mount(true, async () => 'Certificate file not found: /srv/tls/fullchian.pem');
    const probe = vi.mocked(node.checkReachable!);
    await flow.hostingSetEnabled(true);
    await flow.hostingVerifyReachability('https://host.example');
    expect(probe).not.toHaveBeenCalled();
    expect(flow.hostingReachability().outcome).toBe('failure');
    expect(flow.hostingReachability().status).toContain('Certificate file not found: /srv/tls/fullchian.pem');
    expect(flow.hostingReachability().verified).toBe(false);
  });
  it('refuses to probe when the file check itself fails or cannot settle', async () => {
    for (const check of [
      async (): Promise<string | null> => {
        throw new Error('IPC down');
      },
      async () => 'The settings changed while their files were being checked. Verify again.',
    ]) {
      const { flow, node } = mount(true, check);
      await flow.hostingSetEnabled(true);
      await flow.hostingVerifyReachability('https://host.example');
      expect(node.checkReachable).not.toHaveBeenCalled();
      expect(flow.hostingReachability().outcome).toBe('failure');
      expect(flow.hostingReachability().verified).toBe(false);
    }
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
    expect(flow.hostingAccount().stage).toBe('verify');
    expect(JSON.stringify(flow)).not.toContain('SECRET');
  });
  it('verifies, resends, and joins while the wallet still installs', async () => {
    const { flow, node, index, credential } = mount();
    credential.set('password');
    await flow.hostingLogin(session.email);
    await flow.hostingJoin();
    expect(node.join).not.toHaveBeenCalled();
    await flow.hostingResend();
    expect(index.resend).toHaveBeenCalledWith(session);
    vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
    await flow.hostingVerify('1234');
    expect(flow.hostingAccount().stage).toBe('ready');
    await flow.hostingJoin();
    // The wallet read after the join is tolerated: a still-installing node answers with an error.
    expect(node.wallet).toHaveBeenCalled();
    expect(flow.hostingWizard().stepErrors.join).toBeUndefined();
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
    expect(flow.hostingRates().rows).toBeDefined();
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
    expect(flow.hostingAccount().stage).toBe('signed-out');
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
    expect(flow.hostingAccount().stage).toBe('signed-out');
    expect(flow.hostingAccount().email).toBe('');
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
    expect(flow.hostingRates().rows.map((row) => row.key)).toEqual(['link write', 'Qwen']);
    expect(flow.hostingRates().unmetered).toEqual([{ description: 'old free text', price: 3 }]);
    expect(flow.hostingRates().unsaved).toBe(true);
    await flow.hostingSaveSuggestedRates();
    expect(node.setRates).toHaveBeenCalledWith([
      { description: 'link write', price: 0.1 },
      { description: 'old free text', price: 3 },
      { description: 'Qwen', price: 0.05 },
    ]);
  });
  it('sends HF only after a review and a typed SEND, once per review', async () => {
    const { flow, node } = mount();
    const key = `uhCAk${'a'.repeat(48)}`;
    await flow.hostingConfirmTransfer('SEND');
    expect(node.send).not.toHaveBeenCalled();
    expect(flow.hostingError()).toMatch('Review the transfer first');
    await flow.hostingReviewTransfer(key, '0');
    expect(flow.hostingTransferReview()).toBe('');
    await flow.hostingReviewTransfer('not-a-key', '1');
    expect(flow.hostingError()).toMatch('Unyt wallet address');
    await flow.hostingReviewTransfer(key, '1.5');
    expect(flow.hostingTransferReview()).toContain('Send 1.5 HF');
    await flow.hostingConfirmTransfer('send');
    expect(node.send).not.toHaveBeenCalled();
    await flow.hostingConfirmTransfer('SEND');
    expect(node.send).toHaveBeenCalledWith(key, '1.5');
    // Nothing refreshes the wallet when the recipient accepts, so the message must not promise it.
    expect(flow.hostingWizard().progress).toContain('Reopen Settings');
    expect(flow.hostingWizard().progress).not.toMatch(/wallet updates/);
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
    // The review's recipient is the wallet the email resolved to, so a shortcut comparing it
    // compares targets, not drafts.
    expect(flow.hostingTransferRecipient()).toBe(wallet);
    setActive(port());
    expect(flow.hostingTransferReview()).toBe('');
    expect(flow.hostingTransferRecipient()).toBe('');
  });
  it('keeps a literal-address review across a refresh, drops an email review whose wallet moved', async () => {
    const { flow, node } = mount();
    const wallet = `uhCAk${'b'.repeat(48)}`;
    const moved = `uhCAk${'d'.repeat(48)}`;
    vi.mocked(node.users).mockResolvedValue([
      { email: 't@x.org', id: 'did:t', lastSeen: null, credits: '1', freeAccess: false, walletAddress: wallet },
    ]);
    await flow.hostingLoad();
    // An address reviewed directly is still that address after any users read.
    await flow.hostingReviewTransfer(wallet, '2');
    await flow.hostingLoad();
    expect(flow.hostingTransferReview()).toContain(wallet);
    // An email review resolved a user's wallet at review time; a refresh that moves it voids it.
    await flow.hostingReviewTransfer('t@x.org', '2');
    expect(flow.hostingTransferReview()).toContain(wallet);
    vi.mocked(node.users).mockResolvedValue([
      { email: 't@x.org', id: 'did:t', lastSeen: null, credits: '1', freeAccess: false, walletAddress: moved },
    ]);
    await flow.hostingLoad();
    expect(flow.hostingTransferReview()).toBe('');
    await flow.hostingConfirmTransfer('SEND');
    expect(node.send).not.toHaveBeenCalled();
    // The same holds on the quiet per-user re-read, not only the full load.
    await flow.hostingReviewTransfer('t@x.org', '2');
    expect(flow.hostingTransferReview()).toContain(moved);
    vi.mocked(node.users).mockResolvedValue([
      { email: 't@x.org', id: 'did:t', lastSeen: null, credits: '1', freeAccess: false, walletAddress: wallet },
    ]);
    await flow.hostingSetUserCredits('did:t', '5');
    expect(flow.hostingTransferReview()).toBe('');
    // And when the email resolves to the same wallet after the refresh, the review stands.
    await flow.hostingReviewTransfer('t@x.org', '2');
    await flow.hostingLoad();
    expect(flow.hostingTransferReview()).toContain(wallet);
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
    expect(earnings.total).toBe('2.50 HF');
    expect(earnings.count).toBe(2);
    expect(earnings.perUser).toEqual([{ did: 'did:t', email: 't@example.org', total: '2.00 HF', count: 1 }]);
    expect(earnings.recent[0]).toMatchObject({ amount: '+2.00 HF', from: 't@example.org' });
  });
  it('dates each payment by the offset its own date had', async () => {
    vi.stubEnv('TZ', 'Europe/Berlin');
    try {
      // The zone took: without this the case could pass by running in UTC everywhere.
      expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('Europe/Berlin');
      const { flow, node } = mount();
      vi.mocked(node.wallet).mockResolvedValue({ agentKey: 'k', balance: null });
      vi.mocked(node.history).mockResolvedValue({
        entries: [
          toLedgerEntry({ amount: '2', direction: 'incoming', timestamp: '2026-12-14T18:05:00Z' }),
          toLedgerEntry({ amount: '2', direction: 'incoming', timestamp: '2026-07-14T18:05:00Z' }),
        ],
        readable: '',
      });
      await flow.hostingLoad();
      await flow.hostingLoadWallet();
      // December is CET (+1) and July is CEST (+2): the offset it is read under — December's —
      // would date the July payment an hour wrong.
      expect(flow.hostingEarnings()!.recent.map((p) => p.date)).toEqual(['2026-12-14 19:05', '2026-07-14 20:05']);
    } finally {
      vi.unstubAllEnvs();
    }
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
    expect(earnings.perUser).toEqual([{ did: 'did:key:z', email: null, total: '3.00 HF', count: 1 }]);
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
    expect(flow.hostingWizard().step).toBe('join');
    await flow.hostingJoin();
    expect(node.join).not.toHaveBeenCalled();
    expect(flow.hostingAccount().stage).toBe('verify');
    expect(flow.hostingWizard().step).toBe('verify');
    expect(flow.hostingError()).toBe(EMAIL_UNVERIFIED_MESSAGE);
    expect(flow.hostingErrorStep()).toBe('verify');
  });
  it('choosing free access ends setup without joining HoloFuel', async () => {
    const { flow, node } = mount();
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    expect(node.setFreeAccess).toHaveBeenCalledWith(true);
    expect(flow.hostingWizard().step).toBe('reachability');
    expect(node.join).not.toHaveBeenCalled();
    flow.hostingWizardEdit('mode');
    await flow.hostingSetFreeAccess(false);
    expect(flow.hostingWizard().step).toBe('account');
  });
  it('does not keep the free-access progress after switching to paid mode', async () => {
    const { flow, node } = mount();
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    expect(flow.hostingWizard().progress).toBe('Free access saved.');
    flow.hostingWizardEdit('mode');
    await flow.hostingSetFreeAccess(false);
    expect(node.setFreeAccess).toHaveBeenLastCalledWith(false);
    expect(flow.hostingWizard().progress).toBe('Paid mode saved.');
    expect(flow.hostingWizard().progress).not.toContain('Free access');
  });
  it('verifies a private-network address and marks it private', async () => {
    const { flow, node } = mount();
    vi.mocked(node.checkReachable!).mockResolvedValue({
      https: 'https://host.lan:12001',
      reach: 'private',
    });
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    await flow.hostingVerifyReachability('https://host.lan:12001');
    expect(flow.hostingReachability().verified).toBe(true);
    expect(flow.hostingReachability().private).toBe(true);
    expect(flow.hostingReachability().outcome).toBe('success');
    expect(flow.hostingReachability().status).toContain('private network');
  });
  it('reports the reachability outcome through idle, checking, success and failure', async () => {
    const { flow, node } = mount();
    expect(flow.hostingReachability().outcome).toBe('idle');
    let fail = true;
    vi.mocked(node.checkReachable!).mockImplementation(async () => {
      if (fail) throw new Error('TLS failed');
      return {
        https: 'https://host.example',
        reach: 'public',
      };
    });
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    await flow.hostingVerifyReachability('https://host.example');
    expect(flow.hostingReachability().outcome).toBe('failure');
    expect(flow.hostingReachability().status).toContain('TLS failed');
    // The status line is this step's error surface; the shared error stays empty.
    expect(flow.hostingError()).toBe('');
    fail = false;
    await flow.hostingVerifyReachability('https://host.example');
    expect(flow.hostingReachability().outcome).toBe('success');
    flow.hostingPublicUrlChanged('https://other.example');
    expect(flow.hostingReachability().outcome).toBe('idle');
    expect(flow.hostingReachability().private).toBe(false);
  });
  it('keeps independent load errors on their own step and does not break free hosting', async () => {
    const { flow, node } = mount();
    vi.mocked(node.snapshot).mockRejectedValue(new Error('Update the AD4M client to read HoloFuel status.'));
    await flow.hostingLoad();
    expect(flow.hostingWizard().stepErrors.join).toContain('Update the AD4M client');
    expect(flow.hostingWizard().stepErrors.off).toBeUndefined();
    await flow.hostingSetEnabled(true);
    await flow.hostingSetFreeAccess(true);
    expect(flow.hostingWizard().step).toBe('reachability');
    expect(flow.hostingWizard().stepErrors.join).toContain('Update the AD4M client');
  });
  it('rolls back a custody refusal, re-reads the executor and disables further enabling', async () => {
    const { flow, node } = mount();
    vi.mocked(node.setHostingEnabled).mockRejectedValue(
      new Error('RPC 403: Refusing the custody channel with multi-user mode: keep the key safe'),
    );
    // A refusal the page explains: refused as 'blocked', so the template does not log it as a failure.
    expect(await flow.hostingSetEnabled(true)).toMatchObject({ status: 'refused', why: 'blocked' });
    expect(node.hostingEnabled).toHaveBeenCalledOnce();
    expect(flow.hostingEnabled()).toBe(false);
    expect(flow.hostingWizard().step).toBe('off');
    expect(flow.hostingWizard().blockReason).toContain('older AD4M executor');
    expect(flow.hostingError()).not.toContain('RPC 403');
    expect(flow.hostingWizard().blockDetails).toContain('RPC 403');
    await flow.hostingSetEnabled(true);
    expect(node.setHostingEnabled).toHaveBeenCalledOnce();
  });
  it('is in host mode while hosting is on, from the first read, and leaves it when hosting stops', async () => {
    const { flow, node } = mount();
    expect(flow.hostMode()).toBe(false);
    vi.mocked(node.hostingEnabled).mockResolvedValue(true);
    await flow.hostingLoad();
    expect(flow.hostMode()).toBe(true);
    vi.mocked(node.hostingEnabled).mockResolvedValue(false);
    await flow.hostingSetEnabled(false);
    expect(flow.hostMode()).toBe(false);
  });
  it('moves to host mode only once the enable settled, and never on a refusal', async () => {
    const { flow, node } = mount();
    // While the write is out the switch shows the choice — for the rollback — but host mode
    // follows the settled answer, so the views it drives do not move early.
    let ack!: () => void;
    vi.mocked(node.setHostingEnabled).mockImplementationOnce(async (v: boolean) => {
      await new Promise<void>((res) => (ack = res));
      vi.mocked(node.hostingEnabled).mockResolvedValue(v);
    });
    const turning = flow.hostingSetEnabled(true);
    await vi.waitFor(() => expect(node.setHostingEnabled).toHaveBeenCalled());
    expect(flow.hostingEnabled()).toBe(true);
    expect(flow.hostMode()).toBe(false);
    ack();
    await turning;
    expect(flow.hostMode()).toBe(true);
    // A refused turn-off settles back to on: host mode never moved, and the refusal is there to read.
    vi.mocked(node.setHostingEnabled).mockRejectedValueOnce(new Error('not allowed'));
    await flow.hostingSetEnabled(false);
    expect(flow.hostingEnabled()).toBe(true);
    expect(flow.hostMode()).toBe(true);
    expect(flow.hostingError()).toBe('not allowed');
  });
  it('reads only whether the node hosts at start', async () => {
    const { flow, node } = mount();
    vi.mocked(node.hostingEnabled).mockResolvedValue(true);
    await flow.hostingReadEnabled();
    expect(flow.hostMode()).toBe(true);
    expect(node.users).not.toHaveBeenCalled();
    expect(node.rates).not.toHaveBeenCalled();
  });
  it('updates the dashboard balance from a successful wallet read', async () => {
    const { flow, node } = mount();
    vi.mocked(node.snapshot).mockResolvedValue({
      ...snapshot,
      joined: true,
      balance: { amount: '10', unit: null, readable: '10' },
    });
    vi.mocked(node.wallet).mockResolvedValue({ agentKey: 'k', balance: { amount: '7', unit: null, readable: '7' } });
    await flow.hostingLoad();
    // The wallet's later answer, not the older snapshot's: Send now reviews what the wallet says now.
    expect(flow.hostingDashboard().balanceAmount).toBe('7');
    expect(flow.hostingDashboard().balance).toBe('7.00 HF');
    vi.mocked(node.wallet).mockResolvedValue({ agentKey: 'k', balance: { amount: '0', unit: null, readable: '0' } });
    await flow.hostingLoadWallet();
    expect(flow.hostingDashboard().balanceAmount).toBe('0');
    // A wallet read naming no amount leaves the balance unknown, not at a stale number.
    vi.mocked(node.wallet).mockResolvedValue({ agentKey: 'k', balance: null });
    await flow.hostingLoadWallet();
    expect(flow.hostingDashboard().balanceAmount).toBe('');
  });
  describe('the wallet right after the node started', () => {
    const joined = { ...snapshot, joined: true };
    const answer = (amount: string | null) => ({
      agentKey: 'uhCAkSelf',
      balance: amount === null ? null : { amount, unit: null, readable: '' },
    });
    const opened = () => {
      const m = mount(true, undefined, undefined, true, () => Date.now(), 'page');
      vi.mocked(m.node.snapshot).mockResolvedValue(joined);
      return m;
    };
    afterEach(() => void vi.useRealTimers());

    it('is loading while the read is out, and shows the balance before a slow history', async () => {
      const { flow, node } = opened();
      let answerWallet!: (w: Awaited<ReturnType<HostingLedgerPort['wallet']>>) => void;
      let answerHistory!: (h: HostingHistory) => void;
      vi.mocked(node.wallet).mockImplementation(() => new Promise((r) => (answerWallet = r)));
      vi.mocked(node.history).mockImplementation(() => new Promise((r) => (answerHistory = r)));
      expect(flow.hostingWalletView()).toMatchObject({ balance: '', balanceStatus: 'idle', historyStatus: 'idle' });
      const load = flow.hostingLoad();
      await vi.waitFor(() => expect(node.wallet).toHaveBeenCalled());
      // The users are in while the ledger still reads: that is not "no balance".
      expect(flow.hostingUsersRead()).toBe('ok');
      expect(flow.hostingWalletView().balanceStatus).toBe('idle');
      expect(flow.hostingDashboard().balanceStatus).toBe('idle');
      answerWallet(answer('20'));
      await vi.waitFor(() => expect(flow.hostingWalletView().balance).toBe('20.00 HF'));
      expect(flow.hostingWalletView()).toMatchObject({
        balanceStatus: 'ok',
        historyStatus: 'idle',
        historyRead: false,
      });
      answerHistory({ entries: [], readable: '[]' });
      await load;
      expect(flow.hostingWalletView()).toMatchObject({ historyStatus: 'ok', historyRead: true });
    });

    it('shows the balance the snapshot already answered while the wallet read is out', async () => {
      const { flow, node } = opened();
      vi.mocked(node.snapshot).mockResolvedValue({ ...joined, balance: { amount: '20', unit: null, readable: '' } });
      vi.mocked(node.wallet).mockImplementation(() => new Promise(() => {}));
      void flow.hostingLoad();
      await vi.waitFor(() => expect(flow.hostingWalletView().balance).toBe('20.00 HF'));
      expect(flow.hostingWalletView().balanceStatus).toBe('ok');
    });

    it('asks a wallet that failed again within seconds, not at the next poll', async () => {
      vi.useFakeTimers();
      const { flow, node } = opened();
      vi.mocked(node.wallet)
        .mockRejectedValueOnce(new Error('Holochain is not running'))
        .mockResolvedValue(answer('20'));
      await flow.hostingLoad();
      expect(flow.hostingWalletView()).toMatchObject({ balance: '', balanceStatus: 'failed' });
      expect(flow.hostingWizard().stepErrors.dashboard).toContain('Holochain is not running');
      await vi.advanceTimersByTimeAsync(HOSTING_WALLET_RETRY_MS[0]);
      expect(flow.hostingWalletView()).toMatchObject({ balance: '20.00 HF', balanceStatus: 'ok' });
      expect(flow.hostingWizard().stepErrors.dashboard).toBeUndefined();
      // Answered: nothing is asked again before the poll.
      const reads = vi.mocked(node.wallet).mock.calls.length;
      await vi.advanceTimersByTimeAsync(HOSTING_POLL_MS * 2);
      expect(node.wallet).toHaveBeenCalledTimes(reads);
    });

    it('recovers a ledger-network read that failed, which the poll alone never asked again', async () => {
      vi.useFakeTimers();
      const { flow, node } = opened();
      vi.mocked(node.snapshot).mockRejectedValueOnce(new Error('status down'));
      vi.mocked(node.wallet).mockResolvedValue(answer('20'));
      await flow.hostingLoad();
      expect(flow.hostingWalletView().balanceStatus).toBe('failed');
      expect(flow.hostingError()).toContain('status down');
      await vi.advanceTimersByTimeAsync(HOSTING_WALLET_RETRY_MS[0]);
      expect(flow.hostingWalletView()).toMatchObject({ balance: '20.00 HF', balanceStatus: 'ok' });
      expect(flow.hostingError()).toBe('');
    });

    it('stops the quick retries after their number, and with the connection', async () => {
      vi.useFakeTimers();
      const { flow, node, setActive } = opened();
      vi.mocked(node.wallet).mockRejectedValue(new Error('down'));
      await flow.hostingLoad();
      await vi.advanceTimersByTimeAsync(10 * HOSTING_POLL_MS);
      expect(node.wallet).toHaveBeenCalledTimes(1 + HOSTING_WALLET_RETRY_MS.length);
      await flow.hostingLoad();
      const reads = vi.mocked(node.wallet).mock.calls.length;
      setActive(undefined);
      await vi.advanceTimersByTimeAsync(HOSTING_POLL_MS);
      expect(node.wallet).toHaveBeenCalledTimes(reads);
      expect(flow.hostingWalletView().balanceStatus).toBe('idle');
    });

    it('says a read failed when it fails, not once the other one settled', async () => {
      const { flow, node } = opened();
      vi.mocked(node.wallet).mockResolvedValue(answer(null));
      await flow.hostingLoad();
      expect(flow.hostingWalletView().balanceStatus).toBe('ok');
      // The wallet fails while the history is still out.
      let failHistory!: (e: Error) => void;
      vi.mocked(node.wallet).mockRejectedValueOnce(new Error('wallet down'));
      vi.mocked(node.history).mockImplementationOnce(() => new Promise((_, no) => (failHistory = no)));
      const first = flow.hostingLoadWallet();
      await vi.waitFor(() => expect(flow.hostingWalletView().balanceStatus).toBe('failed'));
      expect(flow.hostingWalletView().historyStatus).toBe('ok');
      failHistory(new Error('history down'));
      await first;
      expect(flow.hostingWalletView().historyStatus).toBe('failed');
      // And the other way round.
      await flow.hostingLoadWallet();
      expect(flow.hostingWalletView()).toMatchObject({ balanceStatus: 'ok', historyStatus: 'ok' });
      let answerWallet!: (w: Awaited<ReturnType<HostingLedgerPort['wallet']>>) => void;
      vi.mocked(node.wallet).mockImplementationOnce(() => new Promise((yes) => (answerWallet = yes)));
      vi.mocked(node.history).mockRejectedValueOnce(new Error('history down'));
      const second = flow.hostingLoadWallet();
      await vi.waitFor(() => expect(flow.hostingWalletView().historyStatus).toBe('failed'));
      expect(flow.hostingWalletView().balanceStatus).toBe('ok');
      answerWallet(answer('20'));
      await second;
    });

    it('keeps a balance the wallet answered after the snapshot was asked for', async () => {
      vi.useFakeTimers();
      const { flow, node } = opened();
      vi.mocked(node.wallet).mockRejectedValueOnce(new Error('down'));
      await flow.hostingLoad();
      // A quick retry is out when the page is loaded again.
      let answerRetry!: (w: Awaited<ReturnType<HostingLedgerPort['wallet']>>) => void;
      vi.mocked(node.wallet).mockImplementationOnce(() => new Promise((yes) => (answerRetry = yes)));
      await vi.advanceTimersByTimeAsync(HOSTING_WALLET_RETRY_MS[0]);
      let answerSnapshot!: (s: HostingSnapshot) => void;
      vi.mocked(node.snapshot).mockImplementationOnce(() => new Promise((yes) => (answerSnapshot = yes)));
      vi.mocked(node.wallet).mockRejectedValueOnce(new Error('down'));
      const reload = flow.hostingLoad();
      answerRetry(answer('7'));
      await vi.advanceTimersByTimeAsync(0);
      expect(flow.hostingWalletView().balance).toBe('7.00 HF');
      answerSnapshot({ ...joined, balance: { amount: '10', unit: null, readable: '' } });
      await reload;
      expect(flow.hostingWalletView()).toMatchObject({ balance: '7.00 HF', balanceStatus: 'failed' });
      // A snapshot asked for after that answer is the newer one.
      vi.mocked(node.snapshot).mockResolvedValueOnce({
        ...joined,
        balance: { amount: '12', unit: null, readable: '' },
      });
      vi.mocked(node.wallet).mockRejectedValueOnce(new Error('down'));
      await flow.hostingLoad();
      expect(flow.hostingWalletView().balance).toBe('12.00 HF');
    });

    it('cancels the pending quick retry when the page closes', async () => {
      vi.useFakeTimers();
      const { flow, node, setShown } = opened();
      vi.mocked(node.wallet).mockRejectedValue(new Error('down'));
      await flow.hostingLoad();
      // The dashboard's clock ticks too, so the retry is what the count loses.
      const timers = vi.getTimerCount();
      setShown(false);
      expect(vi.getTimerCount()).toBe(timers - 1);
    });

    it('asks nothing when the page is no longer open as the retry fires', async () => {
      vi.useFakeTimers();
      // Not a signal, so nothing cancels the timer: the retry itself has to look.
      let open = true;
      const { flow, node } = mount(true, undefined, undefined, true, () => Date.now(), { live: () => open });
      vi.mocked(node.snapshot).mockResolvedValue(joined);
      vi.mocked(node.wallet).mockRejectedValue(new Error('down'));
      await flow.hostingLoad();
      const reads = vi.mocked(node.wallet).mock.calls.length;
      open = false;
      await vi.advanceTimersByTimeAsync(HOSTING_POLL_MS);
      expect(node.wallet).toHaveBeenCalledTimes(reads);
    });

    it('counts only the reads against the retry limit, not the waits for an action', async () => {
      vi.useFakeTimers();
      const { flow, node } = opened();
      vi.mocked(node.wallet).mockRejectedValue(new Error('down'));
      await flow.hostingLoad();
      let answerRates!: () => void;
      vi.mocked(node.rates).mockImplementationOnce(() => new Promise((yes) => (answerRates = () => yes([]))));
      const saving = flow.hostingSetRate('hosting', '1');
      expect(flow.hostingWizard().busy).toBe(true);
      const reads = vi.mocked(node.wallet).mock.calls.length;
      // Longer than every wait together.
      await vi.advanceTimersByTimeAsync(HOSTING_WALLET_RETRY_MS.reduce((a, b) => a + b, 0) + 1_000);
      expect(node.wallet).toHaveBeenCalledTimes(reads);
      answerRates();
      await saving;
      vi.mocked(node.wallet).mockResolvedValue(answer('20'));
      await vi.advanceTimersByTimeAsync(HOSTING_WALLET_RETRY_MS[0]);
      expect(flow.hostingWalletView()).toMatchObject({ balance: '20.00 HF', balanceStatus: 'ok' });
    });

    it('keeps the newer of two snapshots, whichever answers last', async () => {
      vi.useFakeTimers();
      const { flow, node } = opened();
      vi.mocked(node.wallet).mockRejectedValue(new Error('down'));
      vi.mocked(node.snapshot).mockRejectedValueOnce(new Error('status down'));
      await flow.hostingLoad();
      let answerRetry!: (s: HostingSnapshot) => void;
      vi.mocked(node.snapshot).mockImplementationOnce(() => new Promise((yes) => (answerRetry = yes)));
      await vi.advanceTimersByTimeAsync(HOSTING_WALLET_RETRY_MS[0]);
      vi.mocked(node.snapshot).mockResolvedValueOnce({
        ...joined,
        balance: { amount: '20', unit: null, readable: '' },
      });
      await flow.hostingLoad();
      expect(flow.hostingWalletView().balance).toBe('20.00 HF');
      answerRetry({ ...joined, balance: { amount: '10', unit: null, readable: '' } });
      await vi.advanceTimersByTimeAsync(0);
      expect(flow.hostingWalletView().balance).toBe('20.00 HF');
    });

    it.each(['answers', 'fails'] as const)(
      'ignores a wallet read asked before the snapshot on screen when it %s late',
      async (outcome) => {
        vi.useFakeTimers();
        const { flow, node } = opened();
        vi.mocked(node.wallet).mockRejectedValueOnce(new Error('down'));
        await flow.hostingLoad();
        // A quick retry is out when the page is loaded again.
        let answerRetry!: (w: Awaited<ReturnType<HostingLedgerPort['wallet']>>) => void;
        let failRetry!: (e: Error) => void;
        vi.mocked(node.wallet).mockImplementationOnce(
          () =>
            new Promise((yes, no) => {
              answerRetry = yes;
              failRetry = no;
            }),
        );
        await vi.advanceTimersByTimeAsync(HOSTING_WALLET_RETRY_MS[0]);
        vi.mocked(node.snapshot).mockResolvedValueOnce({
          ...joined,
          balance: { amount: '20', unit: null, readable: '' },
        });
        // The reload's own wallet read fails or stays out, and its history holds the page busy.
        if (outcome === 'answers') vi.mocked(node.wallet).mockRejectedValueOnce(new Error('down'));
        else vi.mocked(node.wallet).mockImplementationOnce(() => new Promise(() => {}));
        vi.mocked(node.history).mockImplementationOnce(() => new Promise(() => {}));
        void flow.hostingLoad();
        await vi.advanceTimersByTimeAsync(0);
        expect(flow.hostingWalletView().balance).toBe('20.00 HF');
        const status = flow.hostingWalletView().balanceStatus;
        if (outcome === 'answers') answerRetry(answer('10'));
        else failRetry(new Error('late'));
        await vi.advanceTimersByTimeAsync(0);
        expect(flow.hostingWalletView()).toMatchObject({ balance: '20.00 HF', balanceStatus: status });
      },
    );

    it('asks again soon when a re-read by the poll fails', async () => {
      vi.useFakeTimers();
      const { flow, node } = opened();
      vi.mocked(node.wallet).mockResolvedValue(answer('20'));
      await flow.hostingSetEnabled(true);
      await flow.hostingLoad();
      const reads = vi.mocked(node.wallet).mock.calls.length;
      vi.mocked(node.wallet).mockRejectedValueOnce(new Error('down'));
      await vi.advanceTimersByTimeAsync(HOSTING_POLL_MS);
      expect(flow.hostingWalletView().balanceStatus).toBe('failed');
      await vi.advanceTimersByTimeAsync(HOSTING_WALLET_RETRY_MS[0]);
      expect(node.wallet).toHaveBeenCalledTimes(reads + 2);
      expect(flow.hostingWalletView().balanceStatus).toBe('ok');
    });

    it('drops the failure of a snapshot read that a newer one has answered', async () => {
      vi.useFakeTimers();
      const { flow, node } = opened();
      vi.mocked(node.wallet).mockResolvedValue(answer('20'));
      vi.mocked(node.snapshot).mockRejectedValueOnce(new Error('status down'));
      await flow.hostingLoad();
      let failRetry!: (e: Error) => void;
      vi.mocked(node.snapshot).mockImplementationOnce(() => new Promise((_, no) => (failRetry = no)));
      await vi.advanceTimersByTimeAsync(HOSTING_WALLET_RETRY_MS[0]);
      await flow.hostingLoad();
      expect(flow.hostingError()).toBe('');
      failRetry(new Error('obsolete'));
      await vi.advanceTimersByTimeAsync(0);
      expect(flow.hostingError()).toBe('');
      expect(flow.hostingWizard().stepErrors.dashboard).toBeUndefined();
      expect(flow.hostingWalletView()).toMatchObject({ balanceStatus: 'ok', historyStatus: 'ok' });
    });

    it('reads the network again when the read after an accepted join fails', async () => {
      vi.useFakeTimers();
      const { flow, node, index, credential } = opened();
      vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
      vi.mocked(node.snapshot).mockResolvedValue(snapshot);
      vi.mocked(node.wallet).mockResolvedValue(answer('20'));
      credential.set('password');
      await flow.hostingLogin(session.email);
      await flow.hostingLoad();
      vi.mocked(node.snapshot).mockRejectedValueOnce(new Error('status down'));
      const joining = await flow.hostingJoin();
      expect(joining).toMatchObject({ status: 'done' });
      expect(flow.hostingError()).toBe('');
      expect(flow.hostingWizard().progress).toContain('Join accepted');
      expect(flow.hostingSnapshot()).toBeNull();
      expect(flow.hostingWalletView()).toMatchObject({ balanceStatus: 'failed', historyStatus: 'failed' });
      vi.mocked(node.snapshot).mockResolvedValue(joined);
      await vi.advanceTimersByTimeAsync(HOSTING_WALLET_RETRY_MS[0]);
      expect(flow.hostingSnapshot()?.joined).toBe(true);
      expect(flow.hostingWalletView()).toMatchObject({ balance: '20.00 HF', balanceStatus: 'ok' });
    });

    it('invalidates a pending transfer review when a join is accepted', async () => {
      const { flow, node, index, credential } = opened();
      vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
      credential.set('password');
      await flow.hostingLogin(session.email);
      await flow.hostingReviewTransfer(`uhCAk${'a'.repeat(48)}`, '1');
      expect(flow.hostingTransferReview()).not.toBe('');
      expect(await flow.hostingJoin('REPLACE')).toMatchObject({ status: 'done' });
      await flow.hostingConfirmTransfer('SEND');
      expect(node.send).not.toHaveBeenCalled();
      expect(flow.hostingTransferReview()).toBe('');
    });

    it('invalidates a pending snapshot when a join is accepted, before the next snapshot fails', async () => {
      vi.useFakeTimers();
      const { flow, node, index, credential } = opened();
      vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
      credential.set('password');
      await flow.hostingLogin(session.email);
      vi.mocked(node.snapshot).mockRejectedValueOnce(new Error('status down'));
      await flow.hostingLoad();
      let answerRetry!: (s: HostingSnapshot) => void;
      vi.mocked(node.snapshot).mockImplementationOnce(() => new Promise((yes) => (answerRetry = yes)));
      await vi.advanceTimersByTimeAsync(HOSTING_WALLET_RETRY_MS[0]);

      let failJoinRead!: (error: Error) => void;
      vi.mocked(node.snapshot).mockImplementationOnce(() => new Promise((_, no) => (failJoinRead = no)));
      const joining = flow.hostingJoin('REPLACE');
      await vi.advanceTimersByTimeAsync(0);
      expect(failJoinRead).toBeDefined();
      answerRetry({ ...joined, balance: { amount: '20', unit: null, readable: '' } });
      await vi.advanceTimersByTimeAsync(0);
      failJoinRead(new Error('status down'));
      expect(await joining).toMatchObject({ status: 'done' });
      expect(flow.hostingDashboard().balanceAmount).toBe('');
      expect(flow.hostingSnapshot()).toBeNull();
    });

    it('keeps an older network read from restoring the answer from before the join', async () => {
      vi.useFakeTimers();
      const { flow, node, index, credential } = opened();
      vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
      vi.mocked(node.snapshot).mockRejectedValueOnce(new Error('status down'));
      credential.set('password');
      await flow.hostingLogin(session.email);
      await flow.hostingLoad();
      // A quick retry's network read is out while the node joins.
      let answerRetry!: (s: HostingSnapshot) => void;
      vi.mocked(node.snapshot).mockImplementationOnce(() => new Promise((yes) => (answerRetry = yes)));
      await vi.advanceTimersByTimeAsync(HOSTING_WALLET_RETRY_MS[0]);
      vi.mocked(node.snapshot).mockRejectedValueOnce(new Error('status down'));
      await flow.hostingJoin();
      answerRetry(snapshot);
      await vi.advanceTimersByTimeAsync(0);
      expect(flow.hostingSnapshot()).toBeNull();
      expect(flow.hostingWalletView().balanceStatus).toBe('failed');
    });

    it('drops wallet and history answers asked before a join whose network read fails', async () => {
      vi.useFakeTimers();
      const { flow, node, index, credential } = opened();
      vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
      vi.mocked(node.snapshot).mockResolvedValue({ ...joined, balance: { amount: '20', unit: null, readable: '' } });
      vi.mocked(node.wallet).mockResolvedValue(answer('20'));
      credential.set('password');
      await flow.hostingSetEnabled(true);
      await flow.hostingLogin(session.email);
      await flow.hostingLoad();
      // A poll's wallet and history reads are still out when the node joins; the read after it fails.
      let answerOldWallet!: (w: Awaited<ReturnType<HostingLedgerPort['wallet']>>) => void;
      let answerOldHistory!: (h: HostingHistory) => void;
      vi.mocked(node.wallet).mockImplementationOnce(() => new Promise((yes) => (answerOldWallet = yes)));
      vi.mocked(node.history).mockImplementationOnce(() => new Promise((yes) => (answerOldHistory = yes)));
      await vi.advanceTimersByTimeAsync(HOSTING_POLL_MS);
      vi.mocked(node.snapshot).mockRejectedValueOnce(new Error('status down'));
      await flow.hostingJoin('REPLACE');
      expect(flow.hostingWalletView()).toMatchObject({ balanceStatus: 'failed', historyStatus: 'failed' });
      // The answers the poll asked for before the join are the previous network's: landing late,
      // they cannot mark its reads ok.
      answerOldWallet(answer('20'));
      answerOldHistory({ entries: [toLedgerEntry({ amount: '2', direction: 'incoming' })], readable: '' });
      await vi.advanceTimersByTimeAsync(0);
      expect(flow.hostingWalletView()).toMatchObject({ balanceStatus: 'failed', historyStatus: 'failed' });
    });

    it('clears the previous network’s wallet on REPLACE until the new one answers', async () => {
      vi.useFakeTimers();
      const { flow, node, index, credential } = opened();
      vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
      vi.mocked(node.snapshot).mockResolvedValue({ ...joined, balance: { amount: '20', unit: null, readable: '' } });
      vi.mocked(node.wallet).mockResolvedValue(answer('20'));
      vi.mocked(node.history).mockResolvedValue({
        entries: [toLedgerEntry({ amount: '2', direction: 'incoming', counterparty: 'uhCAkPayer' })],
        readable: '',
      });
      credential.set('password');
      await flow.hostingSetEnabled(true);
      await flow.hostingLogin(session.email);
      await flow.hostingLoad();
      expect(flow.hostingWalletView()).toMatchObject({ balance: '20.00 HF', balanceStatus: 'ok', historyStatus: 'ok' });
      expect(flow.hostingDashboard().balanceAmount).toBe('20');
      // A poll's wallet and history reads are still out when the node joins the new network.
      let answerOldWallet!: (w: Awaited<ReturnType<HostingLedgerPort['wallet']>>) => void;
      let answerOldHistory!: (h: HostingHistory) => void;
      vi.mocked(node.wallet).mockImplementationOnce(() => new Promise((yes) => (answerOldWallet = yes)));
      vi.mocked(node.history).mockImplementationOnce(() => new Promise((yes) => (answerOldHistory = yes)));
      await vi.advanceTimersByTimeAsync(HOSTING_POLL_MS);
      // The join is accepted; its snapshot joins without a balance and the reads after it stay out.
      vi.mocked(node.snapshot).mockResolvedValueOnce({ ...joined, balance: null });
      let answerNewWallet!: (w: Awaited<ReturnType<HostingLedgerPort['wallet']>>) => void;
      let answerNewHistory!: (h: HostingHistory) => void;
      vi.mocked(node.wallet).mockImplementationOnce(() => new Promise((yes) => (answerNewWallet = yes)));
      vi.mocked(node.history).mockImplementationOnce(() => new Promise((yes) => (answerNewHistory = yes)));
      const joining = flow.hostingJoin('REPLACE');
      await vi.waitFor(() => expect(node.wallet).toHaveBeenCalledTimes(3));
      // The previous network's balance cannot be spent or shown while the new network is read.
      expect(flow.hostingDashboard().balanceAmount).toBe('');
      expect(flow.hostingWalletView()).toMatchObject({ balance: '', balanceStatus: 'idle', historyStatus: 'idle' });
      expect(flow.hostingWalletView().historyRead).toBe(false);
      // The answers asked before the join were the previous network's: landing late, they drop.
      answerOldWallet(answer('20'));
      answerOldHistory({ entries: [toLedgerEntry({ amount: '2', direction: 'incoming' })], readable: '' });
      await vi.advanceTimersByTimeAsync(0);
      expect(flow.hostingWalletView()).toMatchObject({ balance: '', balanceStatus: 'idle', historyStatus: 'idle' });
      // The new network's own reads then answer.
      answerNewWallet(answer('0'));
      answerNewHistory({ entries: [], readable: '[]' });
      await joining;
      expect(flow.hostingWalletView()).toMatchObject({ balance: '0.00 HF', balanceStatus: 'ok', historyStatus: 'ok' });
      expect(flow.hostingDashboard().balanceAmount).toBe('0');
    });

    it('clears the previous network’s wallet on a REPLACE whose network read fails', async () => {
      vi.useFakeTimers();
      const { flow, node, index, credential } = opened();
      vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
      vi.mocked(node.snapshot).mockResolvedValue({ ...joined, balance: { amount: '20', unit: null, readable: '' } });
      vi.mocked(node.wallet).mockResolvedValue(answer('20'));
      vi.mocked(node.history).mockResolvedValue({
        entries: [toLedgerEntry({ amount: '2', direction: 'incoming', counterparty: 'uhCAkPayer' })],
        readable: '',
      });
      credential.set('password');
      await flow.hostingSetEnabled(true);
      await flow.hostingLogin(session.email);
      await flow.hostingLoad();
      expect(flow.hostingDashboard().balanceAmount).toBe('20');
      // A poll's wallet and history reads are still out when the node joins the new network.
      let answerOldWallet!: (w: Awaited<ReturnType<HostingLedgerPort['wallet']>>) => void;
      let answerOldHistory!: (h: HostingHistory) => void;
      vi.mocked(node.wallet).mockImplementationOnce(() => new Promise((yes) => (answerOldWallet = yes)));
      vi.mocked(node.history).mockImplementationOnce(() => new Promise((yes) => (answerOldHistory = yes)));
      await vi.advanceTimersByTimeAsync(HOSTING_POLL_MS);
      // The join is accepted; the network read after it fails.
      vi.mocked(node.snapshot).mockRejectedValueOnce(new Error('status down'));
      await flow.hostingJoin('REPLACE');
      // The previous network's wallet and history are forgotten: no balance to send from.
      expect(flow.hostingSnapshot()).toBeNull();
      expect(flow.hostingWalletView()).toMatchObject({ balance: '', balanceStatus: 'failed', historyStatus: 'failed' });
      expect(flow.hostingWalletView().historyRead).toBe(false);
      expect(flow.hostingDashboard().balanceAmount).toBe('');
      // And the reads asked before the join cannot bring the old network's answers back.
      answerOldWallet(answer('20'));
      answerOldHistory({ entries: [toLedgerEntry({ amount: '2', direction: 'incoming' })], readable: '' });
      await vi.advanceTimersByTimeAsync(0);
      expect(flow.hostingWalletView()).toMatchObject({ balance: '', balanceStatus: 'failed', historyStatus: 'failed' });
      expect(flow.hostingWalletView().historyRead).toBe(false);
      expect(flow.hostingDashboard().balanceAmount).toBe('');
    });

    it.each(['wallet', 'history'] as const)('asks again soon when a re-read of an answered %s fails', async (read) => {
      vi.useFakeTimers();
      const { flow, node } = opened();
      vi.mocked(node.wallet).mockResolvedValue(answer('20'));
      await flow.hostingLoad();
      vi.mocked(node[read]).mockRejectedValueOnce(new Error('down'));
      await flow.hostingLoad();
      const status = read === 'wallet' ? 'balanceStatus' : 'historyStatus';
      expect(flow.hostingWalletView()[status]).toBe('failed');
      await vi.advanceTimersByTimeAsync(HOSTING_WALLET_RETRY_MS[0]);
      expect(flow.hostingWalletView()[status]).toBe('ok');
    });

    it('says there is no balance only when the node answered that', async () => {
      const { flow, node } = opened();
      vi.mocked(node.wallet).mockResolvedValue(answer(null));
      await flow.hostingLoad();
      expect(flow.hostingWalletView()).toMatchObject({ balance: '', balanceStatus: 'ok' });
      vi.mocked(node.wallet).mockResolvedValue(answer('0'));
      await flow.hostingLoadWallet();
      expect(flow.hostingWalletView()).toMatchObject({ balance: '0.00 HF', balanceStatus: 'ok' });
      // A node outside the ledger network has no wallet: an answer too, not a spinner that never ends.
      const outside = mount();
      await outside.flow.hostingLoad();
      expect(outside.flow.hostingWalletView()).toMatchObject({ balance: '', balanceStatus: 'ok', historyStatus: 'ok' });
    });

    it('keeps the last known balance through a re-read and a failed one', async () => {
      const { flow, node } = opened();
      vi.mocked(node.wallet).mockResolvedValue(answer('20'));
      await flow.hostingLoad();
      let fail!: (e: Error) => void;
      vi.mocked(node.wallet).mockImplementation(() => new Promise((_, reject) => (fail = reject)));
      const calls = vi.mocked(node.wallet).mock.calls.length;
      // Settings opened again: its snapshot names no balance, and the wallet is slow.
      const again = flow.hostingLoad();
      await vi.waitFor(() => expect(vi.mocked(node.wallet).mock.calls.length).toBeGreaterThan(calls));
      expect(flow.hostingWalletView()).toMatchObject({ balance: '20.00 HF', balanceStatus: 'ok' });
      fail(new Error('down'));
      await again;
      expect(flow.hostingWalletView()).toMatchObject({ balance: '20.00 HF', balanceStatus: 'failed' });
      expect(flow.hostingDashboard()).toMatchObject({ balanceAmount: '20', balanceStatus: 'failed' });
    });
  });
  it('marks the hosted-users read answered only once it has been', async () => {
    const { flow, setActive } = mount();
    expect(flow.hostingDashboard().usersRead).toBe(false);
    await flow.hostingLoad();
    expect(flow.hostingDashboard().usersRead).toBe(true);
    // A different node has not answered yet: its users are not known to be nobody.
    setActive(port());
    expect(flow.hostingDashboard().usersRead).toBe(false);
  });
  it('advances the dashboard clock so the online window moves without a re-read', async () => {
    vi.useFakeTimers();
    let nowMs = Date.parse('2026-12-18T10:05:00Z');
    const { flow, node } = mount(true, undefined, undefined, true, () => nowMs);
    try {
      vi.mocked(node.users).mockResolvedValue([
        {
          email: 't@example.org',
          id: 'did:t',
          lastSeen: '2026-12-18T10:00:00Z',
          credits: '1',
          freeAccess: false,
          walletAddress: null,
        },
      ]);
      await flow.hostingLoad();
      expect(flow.hostingDashboard().online).toBe(1);
      // Past the online window with no new data: the clock alone drops the user.
      nowMs += 601_000;
      vi.advanceTimersByTime(30_000);
      expect(flow.hostingDashboard().online).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
  it('drops a startup hostingEnabled read answered after a newer operation committed', async () => {
    const { flow, node } = mount();
    let answer!: (on: boolean) => void;
    vi.mocked(node.hostingEnabled).mockImplementationOnce(() => new Promise((res) => (answer = res)));
    const startup = flow.hostingReadEnabled(); // issues a read that stays out…
    await flow.hostingSetEnabled(true); // …while a newer operation commits its own read-back
    answer(false); // the stale pre-write answer arrives late and is dropped
    await startup;
    expect(flow.hostingEnabled()).toBe(true);
    expect(flow.hostMode()).toBe(true);
  });
  it('drops a retry read issued during a pending enable when it lands after the commit', async () => {
    vi.useFakeTimers();
    try {
      const { flow, node } = mount();
      // The first detection read fails; its retry waits on the backoff.
      vi.mocked(node.hostingEnabled).mockRejectedValueOnce(new Error('executor still starting'));
      const startup = flow.hostingReadEnabled();
      await vi.waitFor(() => expect(node.hostingEnabled).toHaveBeenCalledTimes(1));
      // Settings' enable write starts while the retry waits — held, so the retry fires first.
      let ack!: () => void;
      vi.mocked(node.setHostingEnabled).mockImplementationOnce(() => new Promise<void>((res) => (ack = res)));
      const turning = flow.hostingSetEnabled(true);
      await vi.waitFor(() => expect(node.setHostingEnabled).toHaveBeenCalled());
      // The retry fires while the write is pending: it shares the write's stamp.
      let retryAnswer!: (on: boolean) => void;
      vi.mocked(node.hostingEnabled)
        .mockImplementationOnce(() => new Promise<boolean>((res) => (retryAnswer = res)))
        .mockResolvedValueOnce(true); // the write's own read-back
      await vi.advanceTimersByTimeAsync(HOSTING_DETECT_BACKOFF_MS[0]);
      await vi.waitFor(() => expect(node.hostingEnabled).toHaveBeenCalledTimes(2));
      // The write commits its authoritative answer first: hosting on, from Settings.
      ack();
      await turning;
      expect(flow.hostingEnabled()).toBe(true);
      expect(flow.hostingEnabledFromSettings()).toBe(true);
      // The retry's stale off answer lands late — it must not overwrite the write.
      retryAnswer(false);
      await startup;
      expect(flow.hostingEnabled()).toBe(true);
      expect(flow.hostingEnabledFromSettings()).toBe(true);
      expect(flow.hostMode()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
  it('drops a retry read issued during a pending disable when it lands after the commit', async () => {
    vi.useFakeTimers();
    try {
      const { flow, node } = mount();
      vi.mocked(node.hostingEnabled).mockRejectedValueOnce(new Error('executor still starting'));
      const startup = flow.hostingReadEnabled();
      await vi.waitFor(() => expect(node.hostingEnabled).toHaveBeenCalledTimes(1));
      let ack!: () => void;
      vi.mocked(node.setHostingEnabled).mockImplementationOnce(() => new Promise<void>((res) => (ack = res)));
      const turning = flow.hostingSetEnabled(false);
      await vi.waitFor(() => expect(node.setHostingEnabled).toHaveBeenCalled());
      let retryAnswer!: (on: boolean) => void;
      vi.mocked(node.hostingEnabled)
        .mockImplementationOnce(() => new Promise<boolean>((res) => (retryAnswer = res)))
        .mockResolvedValueOnce(false); // the write's own read-back
      await vi.advanceTimersByTimeAsync(HOSTING_DETECT_BACKOFF_MS[0]);
      await vi.waitFor(() => expect(node.hostingEnabled).toHaveBeenCalledTimes(2));
      ack();
      await turning;
      expect(flow.hostingEnabled()).toBe(false);
      // The retry's stale on answer lands late — the committed off stands.
      retryAnswer(true);
      await startup;
      expect(flow.hostingEnabled()).toBe(false);
      expect(flow.hostMode()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it('holds a retry read issued during a pending enable until the write settles, then asks again', async () => {
    vi.useFakeTimers();
    try {
      const { flow, node } = mount();
      // The first detection read fails; its retry waits on the backoff.
      vi.mocked(node.hostingEnabled).mockRejectedValueOnce(new Error('executor still starting'));
      const startup = flow.hostingReadEnabled();
      await vi.waitFor(() => expect(node.hostingEnabled).toHaveBeenCalledTimes(1));
      // Settings' enable write starts while the retry waits — held, so the retry fires first.
      let ack!: () => void;
      vi.mocked(node.setHostingEnabled).mockImplementationOnce(() => new Promise<void>((res) => (ack = res)));
      const turning = flow.hostingSetEnabled(true);
      await vi.waitFor(() => expect(node.setHostingEnabled).toHaveBeenCalled());
      // The retry fires while the write is pending and sees the newly enabled backend before the
      // write settles: the window is the write's, so the retry's answer commits nothing — not
      // the transition, and not the off→on source `keepHostView` reads. It is not dropped either:
      // the chain keeps its claim parked behind the write.
      vi.mocked(node.hostingEnabled).mockResolvedValue(true);
      await vi.advanceTimersByTimeAsync(HOSTING_DETECT_BACKOFF_MS[0]);
      await vi.waitFor(() => expect(node.hostingEnabled).toHaveBeenCalledTimes(2));
      await vi.advanceTimersByTimeAsync(0);
      expect(flow.hostMode()).toBe(false);
      // The write's own commit is what publishes the transition — with its source.
      ack();
      await turning;
      // Parked, the chain re-asks after the settle: the fourth read commits — its answer is a
      // read's, so the source flips back off Settings once it lands.
      await startup;
      expect(node.hostingEnabled).toHaveBeenCalledTimes(4);
      expect(flow.hostingEnabled()).toBe(true);
      expect(flow.hostingEnabledFromSettings()).toBe(false);
      expect(flow.hostMode()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
  it('detects afresh when the port leaves and comes back as the same object', async () => {
    const { flow, node, setActive } = mount();
    // Both reads stay out: the old one from before the reset, the fresh one from after.
    const answers: Array<(on: boolean) => void> = [];
    vi.mocked(node.hostingEnabled).mockImplementation(() => new Promise<boolean>((resolve) => answers.push(resolve)));
    const startup = flow.hostingReadEnabled();
    await vi.waitFor(() => expect(answers.length).toBe(1));
    setActive(undefined);
    await flow.hostingReadEnabled(); // nothing to ask — the claim dies with the port
    setActive(node);
    // The restored connection detects for itself even though the port object never changed.
    const redetect = flow.hostingReadEnabled();
    await vi.waitFor(() => expect(answers.length).toBe(2));
    // The pre-reset answer arrives first: identity matches but the connection does not, so it
    // lands nowhere — and must not make the fresh true answer stale in turn.
    answers[0](false);
    await startup;
    answers[1](true);
    await redetect;
    expect(flow.hostingEnabled()).toBe(true);
    expect(flow.hostMode()).toBe(true);
  });
  it('ends a failed read’s backoff when the connection resets — the restored port detects afresh', async () => {
    vi.useFakeTimers();
    try {
      const { flow, node, setActive } = mount();
      vi.mocked(node.hostingEnabled).mockRejectedValue(new Error('executor still starting'));
      const startup = flow.hostingReadEnabled();
      await vi.waitFor(() => expect(node.hostingEnabled).toHaveBeenCalledTimes(1));
      // The retry is waiting out the backoff when the port leaves and comes back the same object.
      setActive(undefined);
      await flow.hostingReadEnabled();
      setActive(node);
      vi.mocked(node.hostingEnabled).mockResolvedValue(true);
      const redetect = flow.hostingReadEnabled();
      await vi.waitFor(() => expect(node.hostingEnabled).toHaveBeenCalledTimes(2));
      await redetect;
      expect(flow.hostingEnabled()).toBe(true);
      expect(flow.hostMode()).toBe(true);
      // The old chain's pending wait was cancelled with its connection: past its backoff and the
      // recovery window it has asked nothing more.
      await vi.advanceTimersByTimeAsync(HOSTING_DETECT_BACKOFF_MS[0] + 30_000);
      expect(node.hostingEnabled).toHaveBeenCalledTimes(2);
      await startup;
    } finally {
      vi.useRealTimers();
    }
  });
  it('registers no retry wait when an in-flight detection read rejects after cleanup', async () => {
    const setTimeoutSpy = vi.fn((cb: () => void, ms?: number) => globalThis.setTimeout(cb, ms));
    const timers = {
      ...globalThis,
      setTimeout: setTimeoutSpy as unknown as typeof globalThis.setTimeout,
    };
    const { flow, node, dispose } = mount(true, undefined, undefined, true, undefined, { timers });
    let refuse!: (e: unknown) => void;
    vi.mocked(node.hostingEnabled).mockImplementation(() => new Promise<boolean>((_, reject) => (refuse = reject)));
    const startup = flow.hostingReadEnabled();
    await vi.waitFor(() => expect(node.hostingEnabled).toHaveBeenCalledTimes(1));
    setTimeoutSpy.mockClear();
    dispose();
    // The rejection lands after cleanup: no wait may be scheduled — nothing would cancel it.
    refuse(new Error('executor down'));
    await startup;
    expect(setTimeoutSpy).not.toHaveBeenCalled();
  });
  it('is never in host mode on a connection that cannot manage hosting', async () => {
    const { flow, node } = mount(false);
    vi.mocked(node.hostingEnabled).mockResolvedValue(true);
    await flow.hostingLoad();
    expect(flow.hostMode()).toBe(false);
  });
  it('enables desktop hosting without a custody block when the executor accepts it', async () => {
    const { flow, node } = mount();
    await flow.hostingSetEnabled(true);
    expect(node.setHostingEnabled).toHaveBeenCalledWith(true);
    expect(flow.hostingEnabled()).toBe(true);
    expect(flow.hostingWizard().step).toBe('mode');
    expect(flow.hostingWizard().blockReason).toBe('');
    expect(flow.hostingWizard().blockDetails).toBe('');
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
    expect(flow.hostingAccount().stage).toBe('verify');
    vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
    await flow.hostingLoad();
    expect(flow.hostingAccount().stage).toBe('ready');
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
    expect(flow.hostingWizard().stepErrors.prices).toContain('models down');
    flow.hostingWizardEdit('prices');
    await flow.hostingSetEnabled(true);
    flow.hostingWizardEdit('prices');
    await flow.hostingSetRate('link write', '0');
    await flow.hostingSaveSuggestedRates();
    expect(flow.hostingWizard().stepErrors.prices).toContain('models down');
    await flow.hostingLoad();
    expect(flow.hostingWizard().stepErrors.prices).toBeUndefined();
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
    expect(flow.hostingWizard().step).toBe('mode');
    flow.hostingWizardContinue();
    expect(flow.hostingWizard().step).toBe('mode');
    expect(flow.hostingError()).toContain('Choose Free or Paid');
    await flow.hostingSetFreeAccess(false);
    expect(flow.hostingWizard().step).not.toBe('mode');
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
    expect(flow.hostingWizard().step).toBe('off');
    flow.hostingWizardEdit('prices');
    expect(flow.hostingWizard().step).toBe('off');
    await flow.hostingSetEnabled(true);
    expect(node.setHostingEnabled).toHaveBeenCalledWith(true);
    expect(flow.hostingWizard().step).toBe('mode');
    flow.hostingWizardContinue();
    expect(flow.hostingWizard().step).toBe('account');
    credential.set('password');
    await flow.hostingLogin(session.email);
    expect(flow.hostingWizard().step).toBe('verify');
    await flow.hostingVerify('');
    expect(flow.hostingErrorStep()).toBe('verify');
    vi.mocked(index.status).mockResolvedValue({ emailVerified: true });
    await flow.hostingVerify('123456');
    expect(flow.hostingErrorStep()).toBeNull();
    expect(flow.hostingWizard().step).toBe('join');
    vi.mocked(node.snapshot).mockResolvedValue({ ...snapshot, joined: true });
    await flow.hostingJoin();
    expect(flow.hostingRates().unsaved).toBe(true);
    expect(flow.hostingWizard().step).toBe('prices');
    flow.hostingWizardContinue();
    expect(flow.hostingWizard().step).toBe('reachability');
    flow.hostingWizardEdit('mode');
    expect(flow.hostingWizard().step).toBe('mode');
    flow.hostingWizardContinue();
    expect(flow.hostingWizard().step).toBe('reachability');
    await flow.hostingSetEnabled(false);
    expect(flow.hostingWizard().step).toBe('off');
    setActive(undefined);
    expect(flow.hostingEnabled()).toBeNull();
  });
  it('sets one user’s free access and credits, then re-reads the users', async () => {
    const { flow, node } = mount();
    await flow.hostingLoad();
    vi.mocked(node.users).mockClear();
    await flow.hostingSetUserFreeAccess('did:t', true);
    expect(node.setUserFreeAccess).toHaveBeenCalledWith('did:t', true);
    expect(node.users).toHaveBeenCalledTimes(1);
    await flow.hostingSetUserCredits('did:t', ' 12.5 ');
    expect(node.setUserCredits).toHaveBeenCalledWith('did:t', 12.5);
    expect(node.users).toHaveBeenCalledTimes(2);
    expect(flow.hostingWizard().progress).toBe('Credits saved.');
  });
  it('refuses negative or non-numeric credits without calling the node', async () => {
    const { flow, node } = mount();
    await flow.hostingSetUserCredits('did:t', '-1');
    expect(flow.hostingError()).toBe('Credits cannot be negative.');
    await flow.hostingSetUserCredits('did:t', 'lots');
    expect(flow.hostingError()).toBe('Enter the credits as a number.');
    expect(node.setUserCredits).not.toHaveBeenCalled();
  });
  it('shows a refused per-user change in hostingError', async () => {
    const { flow, node } = mount();
    vi.mocked(node.setUserFreeAccess).mockRejectedValueOnce(new Error('admin credential required'));
    await flow.hostingSetUserFreeAccess('did:t', true);
    expect(flow.hostingError()).toBe('admin credential required');
  });
  it('reports the users read status, and clears its error when a later read recovers', async () => {
    const { flow, node } = mount();
    expect(flow.hostingUsersRead()).toBe('idle');
    vi.mocked(node.users).mockRejectedValueOnce(new Error('users down'));
    await flow.hostingLoad();
    expect(flow.hostingUsersRead()).toBe('failed');
    expect(flow.hostingUserRows()).toEqual([]);
    expect(flow.hostingWizard().stepErrors.dashboard).toContain('users down');
    // The next successful read — here a full load — clears both the status and the error.
    vi.mocked(node.users).mockResolvedValue([
      { email: 'x@y.z', id: 'did:x', lastSeen: null, credits: '1', freeAccess: false, walletAddress: null },
    ]);
    await flow.hostingLoad();
    expect(flow.hostingUsersRead()).toBe('ok');
    expect(flow.hostingWizard().stepErrors.dashboard).toBeUndefined();
    // A quiet per-user re-read recovers it the same way.
    vi.mocked(node.users).mockRejectedValueOnce(new Error('users down'));
    await flow.hostingLoad();
    expect(flow.hostingUsersRead()).toBe('failed');
    vi.mocked(node.users).mockResolvedValue([
      { email: 'x@y.z', id: 'did:x', lastSeen: null, credits: '1', freeAccess: false, walletAddress: null },
    ]);
    await flow.hostingSetUserCredits('did:x', '5');
    expect(flow.hostingUsersRead()).toBe('ok');
    expect(flow.hostingWizard().stepErrors.dashboard).toBeUndefined();
  });
  it('clears the wallet read error when a later wallet read recovers', async () => {
    const { flow, node } = mount();
    vi.mocked(node.snapshot).mockResolvedValue({ ...snapshot, joined: true });
    vi.mocked(node.wallet).mockRejectedValueOnce(new Error('wallet down'));
    await flow.hostingLoad();
    expect(flow.hostingWizard().stepErrors.dashboard).toContain('wallet down');
    vi.mocked(node.wallet).mockResolvedValue({ agentKey: 'k', balance: null });
    await flow.hostingLoadWallet();
    expect(flow.hostingWizard().stepErrors.dashboard).toBeUndefined();
  });
  it('reports the effective policy under host-wide free and keeps the switch on the account flag', async () => {
    const { flow, node } = mount();
    vi.mocked(node.freeAccess).mockResolvedValue(true);
    vi.mocked(node.users).mockResolvedValue([
      { email: 't@x.z', id: 'did:t', lastSeen: null, credits: '5', freeAccess: false, walletAddress: null },
      { email: 'u@x.z', id: 'did:u', lastSeen: null, credits: '2', freeAccess: true, walletAddress: null },
    ]);
    await flow.hostingLoad();
    const rows = flow.hostingUserRows();
    expect(rows.map((r) => [r.id, r.freeAccess, r.metered, r.standing])).toEqual([
      ['did:t', false, false, 'Free access'],
      ['did:u', true, false, 'Free access'],
    ]);
    expect(flow.hostingUsersSummary()).toEqual({ total: 2, online: 0, metered: 0, free: 2 });
    // Ending the account flag still says the user is unbilled under host-wide free.
    await flow.hostingSetUserFreeAccess('did:u', false);
    expect(node.setUserFreeAccess).toHaveBeenCalledWith('did:u', false);
    expect(flow.hostingWizard().progress).toContain('stays hosted for free');
  });
  it('answers the credits save as an outcome: done on a save, refused on a rejection', async () => {
    const { flow, node } = mount();
    const ok = await flow.hostingSetUserCredits('did:t', '7');
    expect(ok).toMatchObject({ status: 'done' });
    expect(node.setUserCredits).toHaveBeenCalledWith('did:t', 7);
    const refusedBad = await flow.hostingSetUserCredits('did:t', 'lots');
    expect(refusedBad).toMatchObject({ status: 'refused', why: 'failed' });
    expect(node.setUserCredits).toHaveBeenCalledTimes(1);
  });
  it('holds the free-access switch’s optimistic value only while the write is live', async () => {
    const { flow, node } = mount();
    vi.mocked(node.users).mockResolvedValue([
      { email: 't@x.z', id: 'did:t', lastSeen: null, credits: '1', freeAccess: false, walletAddress: null },
    ]);
    await flow.hostingLoad();
    let refuse!: (e: Error) => void;
    vi.mocked(node.setUserFreeAccess).mockImplementationOnce(() => new Promise<void>((_, reject) => (refuse = reject)));
    const pending = flow.hostingSetUserFreeAccess('did:t', true);
    // While the write is live the row holds the flipped value.
    await vi.waitFor(() => expect(flow.hostingUserRows()[0].freeAccess).toBe(true));
    refuse(new Error('no'));
    await pending;
    // Refused: the row falls back to the account flag and the error shows.
    expect(flow.hostingUserRows()[0].freeAccess).toBe(false);
    expect(flow.hostingError()).toBe('no');
  });
  it('holds the flipped value through a refused preflight read, then falls back to the stored one', async () => {
    const { flow, node } = mount();
    vi.mocked(node.users).mockResolvedValue([
      { email: 't@x.z', id: 'did:t', lastSeen: null, credits: '5', freeAccess: false, walletAddress: null },
    ]);
    await flow.hostingLoad();
    // A saved write whose re-read fails marks the users list stale; the next flip must read first.
    vi.mocked(node.users).mockRejectedValueOnce(new Error('read down'));
    await flow.hostingSetUserCredits('did:t', '50');
    // While the preflight read is in flight the row already shows the flipped value — the switch's
    // own `checked` — so a refused attempt drops back onto the stored value, not onto nothing.
    let refuse!: (e: Error) => void;
    vi.mocked(node.users).mockImplementationOnce(() => new Promise<HostingUser[]>((_, reject) => (refuse = reject)));
    const pending = flow.hostingSetUserFreeAccess('did:t', true);
    await vi.waitFor(() => expect(flow.hostingUserRows()[0].freeAccess).toBe(true));
    refuse(new Error('users down'));
    const outcome = await pending;
    expect(outcome).toMatchObject({ status: 'refused', why: 'failed' });
    expect(node.setUserFreeAccess).not.toHaveBeenCalled();
    expect(flow.hostingUserRows()[0].freeAccess).toBe(false);
  });
  it('distinguishes a saved write from a failed re-read, then refuses once against the stale list', async () => {
    const { flow, node } = mount();
    vi.mocked(node.users).mockResolvedValue([
      { email: 't@x.z', id: 'did:t', lastSeen: null, credits: '5', freeAccess: false, walletAddress: null },
    ]);
    await flow.hostingLoad();
    vi.mocked(node.users).mockRejectedValueOnce(new Error('read down'));
    const saved = await flow.hostingSetUserCredits('did:t', '50');
    // The write landed; the refusal names the failed re-read, not the save.
    expect(saved).toMatchObject({ status: 'refused', why: 'failed' });
    expect(node.setUserCredits).toHaveBeenCalledWith('did:t', 50);
    expect(flow.hostingError()).toContain('could not be re-read');
    // The next save reads the list first, then refuses once — never writing against the stale row.
    vi.mocked(node.users).mockResolvedValue([
      { email: 't@x.z', id: 'did:t', lastSeen: null, credits: '7', freeAccess: false, walletAddress: null },
    ]);
    const stale = await flow.hostingSetUserCredits('did:t', '50');
    expect(stale).toMatchObject({ status: 'refused', why: 'stale' });
    expect(node.setUserCredits).toHaveBeenCalledTimes(1);
    expect(flow.hostingUserRows()[0].credits).toBe('7');
    // And the retry writes against the values now on the row.
    const done = await flow.hostingSetUserCredits('did:t', '9');
    expect(done).toMatchObject({ status: 'done' });
    expect(node.setUserCredits).toHaveBeenLastCalledWith('did:t', 9);
  });
  it('drops a poll answer that lands behind a fresher users read', async () => {
    vi.useFakeTimers();
    try {
      const { flow, node } = mount(true, undefined, undefined, true, () => Date.now(), { live: () => true });
      vi.mocked(node.users).mockResolvedValue([
        { email: 'old@x.z', id: 'did:o', lastSeen: null, credits: '1', freeAccess: false, walletAddress: null },
      ]);
      await flow.hostingSetEnabled(true);
      // The poll's answer is deferred; it was issued before the write's re-read below.
      let releasePoll!: (users: HostingUser[]) => void;
      const pollAnswer = new Promise<HostingUser[]>((resolve) => (releasePoll = resolve));
      vi.mocked(node.users).mockImplementationOnce(() => pollAnswer);
      vi.advanceTimersByTime(60_000);
      expect(node.users).toHaveBeenCalledTimes(1);
      // The write's own re-read lands first and is what the rows show.
      vi.mocked(node.users).mockResolvedValue([
        { email: 'new@x.z', id: 'did:n', lastSeen: null, credits: '2', freeAccess: false, walletAddress: null },
      ]);
      await flow.hostingSetUserCredits('did:n', '9');
      releasePoll([
        { email: 'old@x.z', id: 'did:o', lastSeen: null, credits: '1', freeAccess: false, walletAddress: null },
      ]);
      await Promise.resolve();
      expect(flow.hostingUsers().map((u) => u.id)).toEqual(['did:n']);
    } finally {
      vi.useRealTimers();
    }
  });
  it('orders the users polls by issue, and drops an older read’s late failure', async () => {
    vi.useFakeTimers();
    try {
      const { flow, node } = mount(true, undefined, undefined, true, () => Date.now(), { live: () => true });
      const listed = (id: string, credits: string) => [
        { email: `${id}@x.z`, id, lastSeen: null, credits, freeAccess: false, walletAddress: null },
      ];
      vi.mocked(node.users).mockResolvedValue(listed('did:a', '1'));
      await flow.hostingSetEnabled(true);
      await flow.hostingLoad();
      // Two polls, both deferred: the earlier one lands first, the later fresher one overwrites it.
      let releaseA!: (u: HostingUser[]) => void;
      let releaseB!: (u: HostingUser[]) => void;
      vi.mocked(node.users).mockImplementationOnce(() => new Promise((r) => (releaseA = r)));
      vi.advanceTimersByTime(60_000);
      vi.mocked(node.users).mockImplementationOnce(() => new Promise((r) => (releaseB = r)));
      vi.advanceTimersByTime(60_000);
      releaseA(listed('did:mid', '2'));
      releaseB(listed('did:new', '3'));
      await vi.waitFor(() => expect(flow.hostingUsers().map((u) => u.id)).toEqual(['did:new']));
      // A failure older than the newest applied read marks nothing and reaches no error line.
      let refuseC!: (e: unknown) => void;
      vi.mocked(node.users).mockImplementationOnce(() => new Promise((_, j) => (refuseC = j)));
      vi.advanceTimersByTime(60_000);
      vi.mocked(node.users).mockResolvedValue(listed('did:final', '4'));
      vi.advanceTimersByTime(60_000);
      await vi.waitFor(() => expect(flow.hostingUsers().map((u) => u.id)).toEqual(['did:final']));
      refuseC(new Error('users down'));
      await vi.waitFor(() => expect(flow.hostingUsersRead()).toBe('ok'));
      await Promise.resolve();
      expect(flow.hostingWizard().stepErrors.dashboard).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
  it('reports a failed poll read on the dashboard and clears it on the next success', async () => {
    vi.useFakeTimers();
    try {
      const { flow, node } = mount(true, undefined, undefined, true, () => Date.now(), { live: () => true });
      vi.mocked(node.snapshot).mockResolvedValue({ ...snapshot, joined: true });
      vi.mocked(node.wallet).mockResolvedValue({
        agentKey: 'uhCAkSelf',
        balance: { amount: '4', unit: null, readable: '' },
      });
      vi.mocked(node.history).mockResolvedValue({ entries: [], readable: '' });
      await flow.hostingSetEnabled(true);
      await flow.hostingLoad();
      expect(flow.hostingWizard().stepErrors.dashboard).toBeUndefined();
      // The users read fails under the poll: the rows stay, and the dashboard names it.
      vi.mocked(node.users).mockRejectedValueOnce(new Error('users down'));
      vi.advanceTimersByTime(60_000);
      await vi.waitFor(() => expect(flow.hostingWizard().stepErrors.dashboard).toContain('users down'));
      expect(flow.hostingUsersRead()).toBe('failed');
      // The wallet read reports the same way; its own next success clears its own error.
      vi.mocked(node.wallet).mockRejectedValueOnce(new Error('wallet down'));
      vi.advanceTimersByTime(60_000);
      await vi.waitFor(() => expect(flow.hostingWizard().stepErrors.dashboard).toContain('wallet down'));
      expect(flow.hostingWizard().stepErrors.dashboard).not.toContain('users down');
      vi.advanceTimersByTime(60_000);
      await vi.waitFor(() => expect(flow.hostingWizard().stepErrors.dashboard).toBeUndefined());
      expect(flow.hostingUsersRead()).toBe('ok');
    } finally {
      vi.useRealTimers();
    }
  });
  it('keeps polling the node after the index sign-out', async () => {
    vi.useFakeTimers();
    try {
      const { flow, node } = mount(true, undefined, undefined, true, () => Date.now(), { live: () => true });
      await flow.hostingSetEnabled(true);
      vi.mocked(node.users).mockClear();
      // The poll belongs to the node and its port, not to the index session: signing out of the
      // index ends the account session, not the page's own reads of the node.
      flow.hostingSignOut();
      vi.advanceTimersByTime(60_000);
      await vi.waitFor(() => expect(node.users).toHaveBeenCalled());
      vi.advanceTimersByTime(60_000);
      await vi.waitFor(() => expect(node.users).toHaveBeenCalledTimes(2));
    } finally {
      vi.useRealTimers();
    }
  });
  it('a successful poll does not lift the stale guard after an unconfirmed write', async () => {
    vi.useFakeTimers();
    try {
      const { flow, node } = mount(true, undefined, undefined, true, () => Date.now(), { live: () => true });
      vi.mocked(node.users).mockResolvedValue([
        { email: 't@x.z', id: 'did:t', lastSeen: null, credits: '5', freeAccess: false, walletAddress: null },
      ]);
      await flow.hostingSetEnabled(true);
      await flow.hostingLoad();
      // The write committed but its re-read failed: the list may not show the change it holds.
      vi.mocked(node.users).mockRejectedValueOnce(new Error('read down'));
      const saved = await flow.hostingSetUserCredits('did:t', '50');
      expect(saved).toMatchObject({ status: 'refused', why: 'failed' });
      expect(node.setUserCredits).toHaveBeenCalledWith('did:t', 50);
      // A quiet poll refreshes the rows — and must not wave the next write through anyway.
      vi.mocked(node.users).mockResolvedValue([
        { email: 't@x.z', id: 'did:t', lastSeen: null, credits: '7', freeAccess: false, walletAddress: null },
      ]);
      vi.advanceTimersByTime(60_000);
      await vi.waitFor(() => expect(flow.hostingUserRows()[0].credits).toBe('7'));
      const stale = await flow.hostingSetUserCredits('did:t', '50');
      expect(stale).toMatchObject({ status: 'refused', why: 'stale' });
      expect(node.setUserCredits).toHaveBeenCalledTimes(1);
      // The write that reads first and refuses once keeps the guard; a retry writes against it.
      const done = await flow.hostingSetUserCredits('did:t', '9');
      expect(done).toMatchObject({ status: 'done' });
      expect(node.setUserCredits).toHaveBeenLastCalledWith('did:t', 9);
    } finally {
      vi.useRealTimers();
    }
  });
  it('keeps an older read’s history when a fresher one answered only the wallet', async () => {
    vi.useFakeTimers();
    try {
      const { flow, node } = mount(true, undefined, undefined, true, () => Date.now(), { live: () => true });
      vi.mocked(node.snapshot).mockResolvedValue({ ...snapshot, joined: true });
      vi.mocked(node.wallet).mockResolvedValue({
        agentKey: 'uhCAkSelf',
        balance: { amount: '1', unit: null, readable: '' },
      });
      vi.mocked(node.history).mockResolvedValue({ entries: [], readable: '' });
      await flow.hostingSetEnabled(true);
      await flow.hostingLoad();
      // The poll's read answers the wallet now and the history late; a manual refresh lands in
      // between — its wallet answer is the newest, its history a rejected read.
      let releaseHistory!: (h: HostingHistory) => void;
      vi.mocked(node.wallet)
        .mockResolvedValueOnce({ agentKey: 'uhCAkOld', balance: { amount: '3', unit: null, readable: '' } })
        .mockResolvedValue({ agentKey: 'uhCAkSelf', balance: { amount: '9', unit: null, readable: '' } });
      vi.mocked(node.history)
        .mockImplementationOnce(() => new Promise((r) => (releaseHistory = r)))
        .mockRejectedValueOnce(new Error('history down'));
      vi.advanceTimersByTime(60_000);
      const refusedRead = await flow.hostingLoadWallet();
      expect(refusedRead).toMatchObject({ status: 'refused' });
      expect(flow.hostingWizard().stepErrors.dashboard).toContain('history down');
      // The older read lands last: its history is newer than any history answer so far and still
      // fills; its wallet answer is older than the applied one and is dropped.
      releaseHistory({
        entries: [toLedgerEntry({ amount: '2', direction: 'incoming', counterparty: 'uhCAkX' })],
        readable: '',
      });
      await vi.waitFor(() => expect(flow.hostingWalletView().entries).toHaveLength(1));
      expect(flow.hostingWalletView().entries[0].amount).toBe('+2.00 HF');
      expect(flow.hostingWalletView().balance).toBe('9.00 HF');
      expect(flow.hostingWalletView().address).toBe('uhCAkSelf');
      expect(flow.hostingWizard().stepErrors.dashboard).toContain('history down');
    } finally {
      vi.useRealTimers();
    }
  });
  it('answers Verify as a refusal when the address did not verify', async () => {
    const { flow, node } = mount();
    await flow.hostingSetEnabled(true);
    // An address the node's own endpoint check refuses: no probe ran, and the call is not done.
    const refusedAddress = await flow.hostingVerifyReachability('https://user:secret@host.example/?token=abc');
    expect(refusedAddress).toMatchObject({ status: 'refused', why: 'unverified' });
    expect(node.checkReachable).not.toHaveBeenCalled();
    // A probe that fails is a refusal too — the status line stays the only error surface.
    vi.mocked(node.checkReachable).mockRejectedValueOnce(new Error('TLS failed'));
    const unverified = await flow.hostingVerifyReachability('https://host.example');
    expect(unverified).toMatchObject({ status: 'refused', why: 'unverified' });
    expect(flow.hostingError()).toBe('');
    expect(flow.hostingReachability().status).toContain('TLS failed');
    expect(flow.hostingReachability().outcome).toBe('failure');
    // And one that verifies still answers done.
    const verified = await flow.hostingVerifyReachability('https://host.example');
    expect(verified).toMatchObject({ status: 'done' });
    expect(flow.hostingReachability().verified).toBe(true);
  });
  it('a failed read-back for a replaced connection does not mark the new one stale', async () => {
    const { flow, node, setActive } = mount();
    let refuseUsers!: (e: unknown) => void;
    vi.mocked(node.users).mockImplementationOnce(
      () => new Promise<HostingUser[]>((_, reject) => (refuseUsers = reject)),
    );
    const pending = flow.hostingSetUserFreeAccess('did:x', true);
    // The write committed on the old connection; only its read-back is in flight when the port moves.
    await vi.waitFor(() => expect(node.users).toHaveBeenCalledTimes(1));
    const fresh = port();
    setActive(fresh);
    refuseUsers(new Error('read down'));
    await pending;
    // The next per-user write on the new connection is not sent through the stale dance: the mark
    // belonged to the connection whose read-back failed.
    vi.mocked(fresh.users).mockResolvedValue([
      { email: 'x@y.z', id: 'did:x', lastSeen: null, credits: '1', freeAccess: false, walletAddress: null },
    ]);
    const outcome = await flow.hostingSetUserFreeAccess('did:x', true);
    expect(outcome).toMatchObject({ status: 'done' });
    expect(fresh.setUserFreeAccess).toHaveBeenCalledWith('did:x', true);
  });
  it('says when the payout address is kept only for the page', async () => {
    // The browser's storage falls back to page memory when localStorage refuses the write: the
    // message must not claim a durable save then.
    const kept = new Map<string, string>();
    const { flow } = mount(true, undefined, {
      getItem: (k) => kept.get(k) ?? null,
      setItem: (k, v) => void kept.set(k, v),
      removeItem: (k) => void kept.delete(k),
      setItemDurable: (k, v) => (kept.set(k, v), false),
    });
    const address = `uhCAk${'e'.repeat(48)}`;
    await flow.hostingSetPayoutAddress(address);
    expect(flow.hostingPayoutAddress()).toBe(address);
    expect(flow.hostingWizard().progress).toContain('this page only');
    await flow.hostingSetPayoutAddress('');
    expect(flow.hostingWizard().progress).toContain('this page only');
    // No storage at all keeps it for the page the same way.
    const bare = mount();
    await bare.flow.hostingSetPayoutAddress(address);
    expect(bare.flow.hostingPayoutAddress()).toBe(address);
    expect(bare.flow.hostingWizard().progress).toContain('this page only');
    // A write the storage port does report as durable claims the save.
    const durable = new Map<string, string>();
    const saved = mount(true, undefined, {
      getItem: (k) => durable.get(k) ?? null,
      setItem: (k, v) => void durable.set(k, v),
      removeItem: (k) => void durable.delete(k),
      setItemDurable: (k, v) => (durable.set(k, v), true),
    });
    await saved.flow.hostingSetPayoutAddress(address);
    expect(saved.flow.hostingWizard().progress).toContain('saved on this device');
    // A storage port that cannot say whether the write was durable claims neither direction.
    const quiet = new Map<string, string>();
    const neutral = mount(true, undefined, {
      getItem: (k) => quiet.get(k) ?? null,
      setItem: (k, v) => void quiet.set(k, v),
      removeItem: (k) => void quiet.delete(k),
    });
    await neutral.flow.hostingSetPayoutAddress(address);
    expect(neutral.flow.hostingWizard().progress).toBe('Payout address set.');
    await neutral.flow.hostingSetPayoutAddress('');
    expect(neutral.flow.hostingWizard().progress).toBe('Payout address cleared.');
  });
  it('drops a per-user re-read that lands after the connection changed', async () => {
    const { flow, node, setActive } = mount();
    let releaseUsers!: (users: HostingUser[]) => void;
    vi.mocked(node.users).mockImplementationOnce(
      () => new Promise<HostingUser[]>((resolve) => (releaseUsers = resolve)),
    );
    const pending = flow.hostingSetUserFreeAccess('did:x', true);
    // The write resolves; only the users() response is still in flight when the port moves.
    await vi.waitFor(() => expect(node.users).toHaveBeenCalledTimes(1));
    setActive(port());
    releaseUsers([
      { email: 'x@y.z', id: 'did:x', lastSeen: null, credits: '1', freeAccess: true, walletAddress: null },
    ]);
    await pending;
    expect(flow.hostingUserRows()).toEqual([]);
  });
  it('answers cancelled — not done — when the connection changes before the write is sent', async () => {
    const { flow, node, setActive } = mount();
    // A committed write whose re-read failed leaves the stale guard: the next per-user write must
    // read the list first.
    vi.mocked(node.users).mockResolvedValue([
      { email: 't@x.z', id: 'did:t', lastSeen: null, credits: '1', freeAccess: false, walletAddress: null },
    ]);
    await flow.hostingLoad();
    vi.mocked(node.users).mockRejectedValueOnce(new Error('read down'));
    await flow.hostingSetUserCredits('did:t', '5');
    // The required pre-write refresh is still out when the connection moves to another node…
    let release!: (users: HostingUser[]) => void;
    vi.mocked(node.users).mockImplementationOnce(() => new Promise((res) => (release = res)));
    const pending = flow.hostingSetUserFreeAccess('did:t', true);
    await vi.waitFor(() => expect(node.users).toHaveBeenCalledTimes(3));
    setActive(port());
    release([]);
    // …the write was never sent, and the answer says so — a `done` would claim a change nothing ran.
    expect(await pending).toMatchObject({ status: 'refused', why: 'cancelled' });
    expect(node.setUserFreeAccess).not.toHaveBeenCalled();
  });
  it('refuses a write made on a list it could not re-read: `stale`, the values shown now current', async () => {
    const { flow, node } = mount();
    // A committed write whose re-read failed marks the list stale; the next per-user write must
    // read first — and that read succeeding is what refuses it: the rows moved under the form.
    vi.mocked(node.users).mockResolvedValue([
      { email: 't@x.z', id: 'did:t', lastSeen: null, credits: '1', freeAccess: false, walletAddress: null },
    ]);
    await flow.hostingLoad();
    vi.mocked(node.users).mockRejectedValueOnce(new Error('read down'));
    await flow.hostingSetUserCredits('did:t', '5');
    vi.mocked(node.users).mockResolvedValue([
      { email: 't@x.z', id: 'did:t', lastSeen: null, credits: '5', freeAccess: false, walletAddress: null },
    ]);
    const outcome = await flow.hostingSetUserFreeAccess('did:t', true);
    expect(outcome).toMatchObject({ status: 'refused', why: 'stale' });
    expect(node.setUserFreeAccess).not.toHaveBeenCalled();
    // The rows hold what the refusing read brought — a 'stale' refusal is why the template closes.
    expect(flow.hostingUserRows()[0].credits).toBe('5');
  });
  it('answers pending — not done — when the write committed but the connection changed', async () => {
    const { flow, node, setActive } = mount();
    await flow.hostingLoad();
    let release!: (users: HostingUser[]) => void;
    vi.mocked(node.users).mockImplementationOnce(() => new Promise((res) => (release = res)));
    const pending = flow.hostingSetUserCredits('did:t', '7');
    await vi.waitFor(() => expect(node.setUserCredits).toHaveBeenCalledWith('did:t', 7));
    setActive(port());
    release([]);
    // The write is the old port's, acknowledged or not — this connection cannot confirm it.
    expect(await pending).toMatchObject({ status: 'pending', why: 'unconfirmed' });
  });
  it('holds an acknowledged switch until a post-commit read — a pre-commit one settles nothing', async () => {
    const hosted = (id: string, freeAccess = false): HostingUser => ({
      id,
      email: null,
      lastSeen: null,
      credits: '0',
      freeAccess,
      walletAddress: null,
    });
    let tick!: () => void;
    const timers = {
      ...globalThis,
      setInterval: vi.fn((cb: () => void, ms?: number) => {
        if (ms === HOSTING_POLL_MS) tick = cb;
        return 1 as never;
      }),
      clearInterval: vi.fn(),
    };
    const { flow, node } = mount(true, undefined, undefined, true, undefined, { live: () => true, timers });
    await flow.hostingSetEnabled(true);
    vi.mocked(node.users).mockResolvedValue([hosted('did:t')]);
    await flow.hostingLoad();
    // The poll's users read is issued before the write commits; it lands after it, carrying
    // pre-write rows.
    const releases: Array<(users: HostingUser[]) => void> = [];
    vi.mocked(node.users).mockImplementation(() => new Promise((res) => releases.push(res)));
    tick();
    const pending = flow.hostingSetUserFreeAccess('did:t', true);
    await vi.waitFor(() => expect(releases.length).toBe(2));
    releases[0]([hosted('did:t')]); // issued pre-commit: its old flag cannot settle the pending one
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(flow.hostingUserRows()[0].freeAccess).toBe(true);
    releases[1]([hosted('did:t', true)]); // the post-commit re-read settles it
    expect(await pending).toMatchObject({ status: 'done' });
    expect(flow.hostingUserRows()[0]).toMatchObject({ freeAccess: true, metered: false });
  });
  it('puts the free-access switch back when the node refuses the write', async () => {
    const { flow, node } = mount();
    // we-switch flips its own checked property before dispatching: the store mirrors the
    // optimistic value so the refusal's rollback is a real write back to the confirmed mode.
    vi.mocked(node.setFreeAccess).mockRejectedValueOnce(new Error('admin credential required'));
    await flow.hostingSetFreeAccess(true);
    expect(flow.hostingError()).toBe('admin credential required');
    expect(flow.hostingFreeAccess()).toBe(false);
    // And the other way: a confirmed on-mode holds through a refused off-write.
    vi.mocked(node.freeAccess).mockResolvedValue(true);
    await flow.hostingLoad();
    expect(flow.hostingFreeAccess()).toBe(true);
    vi.mocked(node.setFreeAccess).mockRejectedValueOnce(new Error('admin credential required'));
    await flow.hostingSetFreeAccess(false);
    expect(flow.hostingFreeAccess()).toBe(true);
  });
  it('names where an off→on came from: a read opens the dashboard, the Settings enable the node page', async () => {
    const { flow, node } = mount();
    // The enabled answer stands once; the port's own `on` takes over again so the writes below
    // read back what they wrote.
    vi.mocked(node.hostingEnabled).mockResolvedValueOnce(true);
    await flow.hostingLoad();
    // Learned from the node rather than enabled through the action: the host view's first page is
    // the dashboard, so the transition source is "not the Settings switch".
    expect(flow.hostingEnabledFromSettings()).toBe(false);
    await flow.hostingSetEnabled(false);
    await flow.hostingSetEnabled(true);
    expect(flow.hostingEnabledFromSettings()).toBe(true);
  });
  it('leaves host mode the moment the connection moves, not when the new node answers', async () => {
    const { flow, setActive } = mount();
    await flow.hostingSetEnabled(true);
    expect(flow.hostMode()).toBe(true);
    // The new node has answered nothing yet: the old answer no longer holds it open.
    setActive(port());
    expect(flow.hostMode()).toBe(false);
  });
  it('reopens the setup when the stored address is not the one the done-marker was bound to', async () => {
    const at = (url: string, marker: string) => {
      const storage = new Map([
        [HOSTING_PUBLIC_URL_KEY, url],
        [HOSTING_SETUP_DONE_KEY, marker],
      ]);
      const { flow, node } = mount(true, undefined, storage);
      vi.mocked(node.hostingEnabled).mockResolvedValue(true);
      vi.mocked(node.freeAccess).mockResolvedValue(true);
      // The stored address never verifies here, so the step answers the marker alone: an address
      // that re-verifies lands on the dashboard through reachability either way.
      vi.mocked(node.checkReachable!).mockRejectedValue(new Error('WSS did not answer within 10 s'));
      return flow;
    };
    // A different stored URL than the marker's: the setup was never finished for this address, so
    // it comes back rather than opening the dashboard on an unverified one.
    const moved = at('https://host.example', 'https://other.example');
    await moved.hostingLoad();
    expect(moved.hostingWizard().step).not.toBe('dashboard');
    // The marker's own address — and a legacy 'true' marker — do skip the setup: a finished setup
    // opens on the dashboard, where the unverified address is a warning rather than a step.
    const bound = at('https://host.example', 'https://host.example');
    await bound.hostingLoad();
    expect(bound.hostingWizard().step).toBe('dashboard');
    const legacy = at('https://host.example', 'true');
    await legacy.hostingLoad();
    expect(legacy.hostingWizard().step).toBe('dashboard');
  });
  it('never stores an address the endpoint check refused — a draft reaches storage only verified', async () => {
    const storage = new Map<string, string>();
    const { flow, node } = mount(true, undefined, storage);
    await flow.hostingSetEnabled(true);
    vi.mocked(node.checkReachable!).mockRejectedValueOnce(new Error('WSS did not answer within 10 s'));
    await flow.hostingVerifyReachability('https://host.example');
    expect(storage.has(HOSTING_PUBLIC_URL_KEY)).toBe(false);
    // And the verified one is what lands in storage, bound to the marker.
    vi.mocked(node.checkReachable!).mockResolvedValueOnce({ https: 'https://host.example', reach: 'public' });
    await flow.hostingVerifyReachability('https://host.example');
    expect(storage.get(HOSTING_PUBLIC_URL_KEY)).toBe('https://host.example');
  });
  it('clears the dashboard’s error line when the read that failed recovers', async () => {
    const { flow, node } = mount();
    vi.mocked(node.users).mockRejectedValueOnce(new Error('users down'));
    await flow.hostingLoad();
    expect(flow.hostingError()).toContain('users down');
    vi.mocked(node.users).mockResolvedValue([
      { email: 'x@y.z', id: 'did:x', lastSeen: null, credits: '1', freeAccess: false, walletAddress: null },
    ]);
    await flow.hostingLoad();
    // The joined error is rebuilt from the reads that still fail — here, none.
    expect(flow.hostingError()).toBe('');
  });
  it('keeps a payout address on this device and refuses a non-address', async () => {
    const storage = new Map<string, string>();
    const { flow } = mount(true, undefined, storage);
    await flow.hostingSetPayoutAddress('not an address');
    expect(flow.hostingError()).toMatch(/not an address/);
    expect(flow.hostingPayoutAddress()).toBe('');
    const address = `uhCAk${'e'.repeat(48)}`;
    await flow.hostingSetPayoutAddress(address);
    expect(flow.hostingPayoutAddress()).toBe(address);
    expect(storage.get('we.hosting.payoutAddress')).toBe(address);
  });
  it('lists users with last seen and builds the wallet view from the loaded page', async () => {
    const { flow, node } = mount();
    const wallet = `uhCAk${'f'.repeat(48)}`;
    vi.mocked(node.users).mockResolvedValue([
      {
        email: 'a@example.org',
        id: 'did:a',
        lastSeen: new Date().toISOString(),
        credits: '3',
        freeAccess: false,
        walletAddress: wallet,
        perspectiveCount: 2,
      },
    ]);
    vi.mocked(node.wallet).mockResolvedValue({
      agentKey: 'uhCAkSelf',
      balance: { amount: '4', unit: null, readable: '' },
    });
    vi.mocked(node.history).mockResolvedValue({
      entries: [toLedgerEntry({ amount: '2', direction: 'incoming', counterparty: wallet })],
      readable: '',
    });
    await flow.hostingLoad();
    await flow.hostingLoadWallet();
    expect(flow.hostingUserRows()[0]).toMatchObject({
      name: 'a@example.org',
      online: true,
      paid: '2.00 HF',
      perspectives: '2 spaces',
    });
    expect(flow.hostingUsersSummary()).toEqual({ total: 1, online: 1, metered: 1, free: 0 });
    expect(flow.hostingWalletView()).toMatchObject({
      balance: '4.00 HF',
      address: 'uhCAkSelf',
      incoming: { total: '2.00 HF', count: 1 },
    });
  });
  it('recovers host mode on the same port object while an old write is still out', async () => {
    const { flow, node, setActive } = mount();
    // A deferred Settings write on the first connection: nothing it does is the next one's.
    let settle!: () => void;
    vi.mocked(node.setHostingEnabled).mockImplementationOnce(() => new Promise<void>((res) => (settle = res)));
    const turning = flow.hostingSetEnabled(true);
    await vi.waitFor(() => expect(node.setHostingEnabled).toHaveBeenCalled());
    // A → absent → A: the connector hands back the same object and the fresh connection detects.
    setActive(undefined);
    await flow.hostingReadEnabled(); // nothing to ask while the port is gone
    setActive(node);
    vi.mocked(node.hostingEnabled).mockResolvedValue(true);
    await flow.hostingReadEnabled();
    // The old write is still out, yet the fresh answer committed: host mode recovered with no
    // Settings load — its ownership died with its connection.
    expect(flow.hostingEnabled()).toBe(true);
    expect(flow.hostMode()).toBe(true);
    // The old write's late settle: acknowledged on the dead connection, it lands nowhere here.
    settle();
    await turning;
    expect(flow.hostingEnabled()).toBe(true);
    expect(flow.hostMode()).toBe(true);
  });
  it('recovers host mode on a different node while an old write is still out', async () => {
    const { flow, node, setActive } = mount();
    let settle!: () => void;
    vi.mocked(node.setHostingEnabled).mockImplementationOnce(() => new Promise<void>((res) => (settle = res)));
    const turning = flow.hostingSetEnabled(true);
    await vi.waitFor(() => expect(node.setHostingEnabled).toHaveBeenCalled());
    // A → B: the fresh connection's detection answers while the write on A is still out.
    const nodeB = port();
    setActive(nodeB);
    vi.mocked(nodeB.hostingEnabled).mockResolvedValue(true);
    await flow.hostingReadEnabled();
    expect(nodeB.hostingEnabled).toHaveBeenCalledTimes(1);
    expect(flow.hostingEnabled()).toBe(true);
    expect(flow.hostMode()).toBe(true);
    settle();
    await turning;
    expect(flow.hostingEnabled()).toBe(true);
    expect(flow.hostMode()).toBe(true);
  });
  it('waits out a pending write and asks again instead of dropping the detection answer', async () => {
    const { flow, node } = mount();
    let answer!: (on: boolean) => void;
    vi.mocked(node.hostingEnabled).mockImplementationOnce(() => new Promise<boolean>((res) => (answer = res)));
    const startup = flow.hostingReadEnabled();
    await vi.waitFor(() => expect(node.hostingEnabled).toHaveBeenCalledTimes(1));
    // The Settings write is out when the read's answer lands: the chain parks behind it.
    let ack!: () => void;
    vi.mocked(node.setHostingEnabled).mockImplementationOnce(() => new Promise<void>((res) => (ack = res)));
    const turning = flow.hostingSetEnabled(true);
    await vi.waitFor(() => expect(node.setHostingEnabled).toHaveBeenCalled());
    answer(true);
    vi.mocked(node.hostingEnabled).mockResolvedValue(true);
    ack();
    await turning;
    // The write's read-back is the second read; the parked chain's re-ask is the third — its
    // claim stayed the whole wait, so the answer was never dropped for good.
    await startup;
    expect(node.hostingEnabled).toHaveBeenCalledTimes(3);
    expect(flow.hostingEnabled()).toBe(true);
    expect(flow.hostMode()).toBe(true);
  });
  it('frees the action lock on a reset — a dead connection’s run frees nothing the fresh one took', async () => {
    const { flow, node, setActive } = mount();
    let settleA!: () => void;
    vi.mocked(node.setHostingEnabled).mockImplementationOnce(() => new Promise<void>((res) => (settleA = res)));
    const turningA = flow.hostingSetEnabled(true);
    await vi.waitFor(() => expect(node.setHostingEnabled).toHaveBeenCalled());
    // The write on A stays out across A → B: without the reset freeing it, `busy` would refuse
    // every action on the fresh connection.
    const nodeB = port();
    let settleB!: () => void;
    vi.mocked(nodeB.setHostingEnabled).mockImplementationOnce(() => new Promise<void>((res) => (settleB = res)));
    vi.mocked(nodeB.hostingEnabled).mockResolvedValue(true);
    setActive(nodeB);
    const turningB = flow.hostingSetEnabled(true);
    await vi.waitFor(() => expect(nodeB.setHostingEnabled).toHaveBeenCalled());
    // The old run's late settle frees nothing: B's run still holds the lock.
    settleA();
    await turningA;
    const refused = await flow.hostingSetUserCredits('did:z', '1');
    expect(refused).toMatchObject({ status: 'refused', why: 'busy' });
    expect(nodeB.setUserCredits).not.toHaveBeenCalled();
    settleB();
    await turningB;
    expect(flow.hostingEnabled()).toBe(true);
  });
  it('drops a quiet users read that outlived its connection when the port comes back the same', async () => {
    vi.useFakeTimers();
    try {
      const { flow, node, setActive } = mount(true, undefined, undefined, true, undefined, { live: () => true });
      vi.mocked(node.hostingEnabled).mockResolvedValue(true);
      await flow.hostingReadEnabled();
      const staleUser = {
        email: 'stale@example.org',
        id: 'did:stale',
        lastSeen: '2026-12-18T00:00:00Z',
        credits: '1',
        freeAccess: false,
        walletAddress: null,
      };
      let staleAnswer!: (u: HostingUser[]) => void;
      vi.mocked(node.users).mockImplementationOnce(() => new Promise((res) => (staleAnswer = res)));
      await vi.advanceTimersByTimeAsync(HOSTING_POLL_MS);
      await vi.waitFor(() => expect(node.users).toHaveBeenCalledTimes(1));
      // A → absent → A before the read's answer lands: the same port object, a new connection.
      setActive(undefined);
      setActive(node);
      staleAnswer([staleUser]);
      await vi.advanceTimersByTimeAsync(0);
      expect(flow.hostingUsers()).toEqual([]);
      expect(flow.hostingDashboard().usersRead).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it('keeps the fresh connection’s stale mark when an old preflight read lands late', async () => {
    const { flow, node, setActive } = mount();
    // A write on A commits but its re-read fails: the stale mark is on.
    vi.mocked(node.users).mockRejectedValueOnce(new Error('list read failed'));
    await flow.hostingSetUserCredits('did:x', '5');
    // A second write's preflight re-read stays out.
    let listAnswer!: (u: HostingUser[]) => void;
    vi.mocked(node.users).mockImplementationOnce(() => new Promise((res) => (listAnswer = res)));
    const second = flow.hostingSetUserCredits('did:x', '5');
    await vi.waitFor(() => expect(node.users).toHaveBeenCalledTimes(2));
    // A → B; B's write commits but its re-read fails too — the fresh connection's own mark.
    const nodeB = port();
    vi.mocked(nodeB.users).mockRejectedValueOnce(new Error('B list read failed'));
    setActive(nodeB);
    await flow.hostingSetUserCredits('did:y', '5');
    // The old preflight answer lands: it must not lift B's mark.
    listAnswer([]);
    await second;
    vi.mocked(nodeB.users).mockResolvedValue([]);
    const retried = await flow.hostingSetUserCredits('did:y', '5');
    expect(retried).toMatchObject({ status: 'refused', why: 'stale' });
    // The refused retry wrote nothing: it read once and refused once.
    expect(nodeB.setUserCredits).toHaveBeenCalledTimes(1);
  });
  it('keeps the fresh connection’s pending flag when an old write’s failure lands late', async () => {
    const { flow, node, setActive } = mount();
    const user = {
      email: 'x@example.org',
      id: 'did:x',
      lastSeen: null,
      credits: '1',
      freeAccess: false,
      walletAddress: null,
    };
    // A's free-access write for did:x stays out at the node call.
    let failA!: (e: unknown) => void;
    vi.mocked(node.setUserFreeAccess).mockImplementationOnce(() => new Promise((_, rej) => (failA = rej)));
    vi.mocked(node.users).mockResolvedValue([user]);
    const first = flow.hostingSetUserFreeAccess('did:x', true);
    await vi.waitFor(() => expect(node.setUserFreeAccess).toHaveBeenCalled());
    // A → B; the row reads on the fresh connection, then B's write for the same DID flags it.
    const nodeB = port();
    vi.mocked(nodeB.users).mockResolvedValue([user]);
    setActive(nodeB);
    await flow.hostingLoad();
    let settleB!: () => void;
    vi.mocked(nodeB.setUserFreeAccess).mockImplementationOnce(() => new Promise<void>((res) => (settleB = res)));
    const second = flow.hostingSetUserFreeAccess('did:x', true);
    await vi.waitFor(() => expect(nodeB.setUserFreeAccess).toHaveBeenCalled());
    // A's write fails late: its catch releases nothing on this connection.
    failA(new Error('A write refused'));
    await first;
    expect(flow.hostingUserRows().find((row) => row.id === 'did:x')?.freeAccess).toBe(true);
    settleB();
    await second;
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
