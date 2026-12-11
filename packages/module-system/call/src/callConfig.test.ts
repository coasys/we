/**
 * Call configuration — store integration tests.
 *
 * Verifies that the call store correctly manages SFU topology configuration:
 * - Loads config through the `call` kernel's `config` on dataset change
 * - Exposes config fields as reactive state
 * - Writes individual fields through `setCallConfigField`
 * - Writes full config through `saveCallConfig`
 * - Refreshes available SFU nodes on demand
 * - Falls back to mesh defaults when the backend lacks support
 */
import { type CallKernel, markAction, markState } from '@we/module-shared';
import { describe, expect, it, vi } from 'vitest';

import { type CallConfigState, createCallStore, RELAY_URL_INVALID } from './store';

const baseDeps = { state: markState, action: markAction, selfIds: () => [], kernels: {} } as const;

/** The `call` kernel with only the policy half wired — what these tests are about. */
function withCall(policy: Partial<CallKernel>) {
  const call: CallKernel = {
    available: () => false,
    session: () => Promise.reject(new Error('no session in these tests')),
    roomRefusal: () => null,
    config: () => Promise.reject(new Error('no policy')),
    setConfig: async () => false,
    configurable: () => false,
    ...policy,
  };
  return { kernels: { call } };
}

/** Minimal reactive system — same shape the store.test.ts helpers use. */
function signal<T>(initial: T): [() => T, (next: T) => void] {
  let value = initial;
  return [() => value, (next: T) => (value = next)];
}

/** Collect effects and run them synchronously — enough for config loading tests. */
function createEffectRunner() {
  const effects: (() => void)[] = [];
  return {
    effect: (fn: () => void) => {
      effects.push(fn);
    },
    flush: () => {
      for (const fn of effects) fn();
    },
  };
}

const MESH_DEFAULT: CallConfigState = {
  mode: 'mesh',
  maxMeshParticipants: 6,
};

const SFU_CONFIG: CallConfigState = {
  mode: 'designated',
  maxMeshParticipants: 4,
};

/**
 * What `sfu.getConfig` answers: the space's policy, plus this executor's own node settings, which
 * it refuses on a write.
 */
const READ_CONFIG = {
  ...SFU_CONFIG,
  fallback: 'mesh',
  sfuPeers: ['did:key:z6MkPeer'],
  maxParticipantsPerNode: 20,
  preferredSfuDid: 'did:key:z6MkPreferred',
  iceServers: [{ urls: ['turn:relay.example.org:3478'], username: 'alice', credential: 's3cret' }],
};

describe('call config — store integration', () => {
  it('defaults to mesh config before any load', () => {
    const store = createCallStore({ ...baseDeps, signal });
    expect(store.callConfig()).toEqual(MESH_DEFAULT);
    expect(store.callConfigSupported()).toBe(false);
  });

  it("keeps only the space's policy from a read, so a write never sends the executor's node settings back", async () => {
    // The executor refuses a write that carries any node field. Echoing a read back field by field
    // was how the first edit of a loaded config would have failed.
    const { effect, flush } = createEffectRunner();
    const setCallConfig = vi.fn().mockResolvedValue(true);
    const store = createCallStore({
      ...baseDeps,
      signal,
      effect,
      dataset: () => ({ id: 'test' }) as never,
      datasetUri: () => 'neighbourhood://test',
      ...withCall({ config: async () => READ_CONFIG, setConfig: setCallConfig, configurable: () => true }),
    });
    flush();
    await vi.waitFor(() => expect(store.callConfig()).toEqual(SFU_CONFIG));

    await store.setCallConfigField('maxMeshParticipants', 8);
    await store.saveCallConfig({ ...READ_CONFIG, mode: 'cascaded' } as CallConfigState);

    expect(setCallConfig.mock.calls.map(([config]) => config)).toEqual([
      { mode: 'designated', maxMeshParticipants: 8 },
      { mode: 'cascaded', maxMeshParticipants: 4 },
    ]);
  });

  it('loads config from the host when dataset changes', async () => {
    const { effect, flush } = createEffectRunner();
    const [dataset, setDataset] = signal<unknown>(null);
    const [datasetUri, setDatasetUri] = signal<string | null>(null);

    const getCallConfig = vi.fn().mockResolvedValue(SFU_CONFIG);
    const callConfigSupported = vi.fn().mockReturnValue(true);

    const store = createCallStore({
      ...baseDeps,
      signal,
      effect,
      dataset: dataset as () => null,
      datasetUri,
      ...withCall({ config: getCallConfig, configurable: callConfigSupported }),
    });

    // Simulate a dataset becoming available
    setDataset({ id: 'test-space' });
    setDatasetUri('neighbourhood://test');
    flush();

    // Wait for the async config load
    await vi.waitFor(() => {
      expect(getCallConfig).toHaveBeenCalledOnce();
    });

    // Allow microtasks to resolve
    await new Promise((r) => setTimeout(r, 10));

    expect(store.callConfig()).toEqual(SFU_CONFIG);
    expect(store.callConfigSupported()).toBe(true);
  });

  // A save made in space B must never carry space A's relay, which a late read of A would put back.
  it("drops a policy read of a space left meanwhile, and offers no edit before the open space's is read", async () => {
    const { effect, flush } = createEffectRunner();
    const [datasetUri, setDatasetUri] = signal<string | null>('neighbourhood://a');
    const reads: { uri: string | null; resolve: (raw: CallConfigState) => void }[] = [];
    const config = vi.fn(() => new Promise<CallConfigState>((resolve) => reads.push({ uri: datasetUri(), resolve })));

    const store = createCallStore({
      ...baseDeps,
      signal,
      effect,
      dataset: () => ({ id: 'space' }) as never,
      datasetUri,
      ...withCall({ config, configurable: () => true }),
    });

    flush();
    setDatasetUri('neighbourhood://b');
    flush();
    expect(reads.map((read) => read.uri)).toEqual(['neighbourhood://a', 'neighbourhood://b']);
    expect(store.callConfigSupported()).toBe(false);

    reads[1].resolve({ ...SFU_CONFIG, service: 'wss://b.example' });
    await new Promise((r) => setTimeout(r, 0));
    reads[0].resolve({ ...SFU_CONFIG, service: 'wss://a.example' });
    await new Promise((r) => setTimeout(r, 0));

    expect(store.callConfig()).toEqual({ ...SFU_CONFIG, service: 'wss://b.example' });
    expect(store.callConfigSupported()).toBe(true);
  });

  it('offers no edit when the policy read rejects, so the defaults never overwrite the policy', async () => {
    const { effect, flush } = createEffectRunner();

    const getCallConfig = vi.fn().mockRejectedValue(new Error('RPC failed'));
    const callConfigSupported = vi.fn().mockReturnValue(true);

    const store = createCallStore({
      ...baseDeps,
      signal,
      effect,
      dataset: () => ({ id: 'test' }) as never,
      datasetUri: () => 'neighbourhood://test',
      ...withCall({ config: getCallConfig, configurable: callConfigSupported }),
    });

    flush();
    await new Promise((r) => setTimeout(r, 10));

    expect(store.callConfig()).toEqual(MESH_DEFAULT);
    expect(store.callConfigSupported()).toBe(false);
  });

  it('resets to mesh defaults when backend lacks support', () => {
    const { effect, flush } = createEffectRunner();

    const store = createCallStore({
      ...baseDeps,
      signal,
      effect,
      dataset: () => ({ id: 'test' }) as never,
      datasetUri: () => 'neighbourhood://test',
      ...withCall({ configurable: () => false }),
    });

    flush();

    expect(store.callConfigSupported()).toBe(false);
    expect(store.callConfig()).toEqual(MESH_DEFAULT);
  });

  it('writes a single field through setCallConfigField', async () => {
    const setCallConfig = vi.fn().mockResolvedValue(true);

    const store = createCallStore({
      ...baseDeps,
      signal,
      ...withCall({ config: async () => SFU_CONFIG, setConfig: setCallConfig, configurable: () => true }),
    });

    // Pre-populate the config signal by calling saveCallConfig
    await store.saveCallConfig(SFU_CONFIG);

    // Now change one field
    await store.setCallConfigField('mode', 'cascaded');

    expect(setCallConfig).toHaveBeenLastCalledWith({ mode: 'cascaded', maxMeshParticipants: 4 });
    expect(store.callConfig().mode).toBe('cascaded');
  });

  it('writes the full config through saveCallConfig', async () => {
    const setCallConfig = vi.fn().mockResolvedValue(true);

    const store = createCallStore({
      ...baseDeps,
      signal,
      ...withCall({ setConfig: setCallConfig }),
    });

    const newConfig: CallConfigState = {
      mode: 'gateway',
      maxMeshParticipants: 10,
    };

    await store.saveCallConfig(newConfig);

    expect(setCallConfig).toHaveBeenCalledWith(newConfig);
    expect(store.callConfig()).toEqual(newConfig);
  });

  it('does not update the signal when the policy write returns false', async () => {
    const setCallConfig = vi.fn().mockResolvedValue(true);

    const store = createCallStore({ ...baseDeps, signal, ...withCall({ setConfig: setCallConfig }) });

    // Pre-populate — this write succeeds
    await store.saveCallConfig(SFU_CONFIG);
    expect(store.callConfig().mode).toBe('designated');

    // Now make subsequent writes fail
    setCallConfig.mockResolvedValue(false);

    await store.saveCallConfig({ ...SFU_CONFIG, mode: 'cascaded' });

    // The signal should still hold the old config because the write returned false
    expect(store.callConfig().mode).toBe('designated');
  });

  it('says why when the executor refuses a write, and keeps the old config', async () => {
    const setCallConfig = vi
      .fn()
      .mockRejectedValue(new Error('Only the neighbourhood’s owner can change its rooms or call config'));
    const notify = vi.fn();
    const store = createCallStore({ ...baseDeps, signal, notify, ...withCall({ setConfig: setCallConfig }) });

    await store.setCallConfigField('maxMeshParticipants', 8);

    expect(notify).toHaveBeenCalledWith(
      'error',
      'The call settings were not saved: Only the neighbourhood’s owner can change its rooms or call config',
    );
    expect(store.callConfig().maxMeshParticipants).toBe(6);
    expect(store.callConfigSaving()).toBe(false);
  });

  it('tracks saving state during config writes', async () => {
    let resolveWrite: (v: boolean) => void;
    const setCallConfig = vi.fn().mockImplementation(() => new Promise<boolean>((r) => (resolveWrite = r)));

    const store = createCallStore({ ...baseDeps, signal, ...withCall({ setConfig: setCallConfig }) });

    expect(store.callConfigSaving()).toBe(false);

    const promise = store.saveCallConfig(SFU_CONFIG);
    expect(store.callConfigSaving()).toBe(true);

    resolveWrite!(true);
    await promise;
    expect(store.callConfigSaving()).toBe(false);
  });

  it('connectionInfo reflects current call state', () => {
    const store = createCallStore({ ...baseDeps, signal });

    const info = store.connectionInfo();
    expect(info.topology).toBe('mesh');
    expect(info.hasBackend).toBe(false);
    expect(info.participantCount).toBe(0);
    expect(info.meshLimitReached).toBe(false);
    expect(info.configMode).toBe('mesh');
  });

  it('quality can be set directly instead of cycling', async () => {
    const store = createCallStore({ ...baseDeps, signal });

    expect(store.qualityPreference()).toBe('high');

    await store.setQualityPreference('low');
    expect(store.qualityPreference()).toBe('low');

    await store.setQualityPreference('medium');
    expect(store.qualityPreference()).toBe('medium');
  });
});

describe('call config — the relay choice', () => {
  const MINE = 'wss://mine.example.org';
  const OTHER = 'wss://other.example.org';

  /** A store over a space whose executor answers `read`, once it has loaded. */
  async function loaded(read: Record<string, unknown>, accepts = true) {
    const { effect, flush } = createEffectRunner();
    const setConfig = vi.fn().mockResolvedValue(accepts);
    const store = createCallStore({
      ...baseDeps,
      signal,
      effect,
      dataset: () => ({ id: 'test' }) as never,
      datasetUri: () => 'neighbourhood://test',
      ...withCall({ config: async () => read, setConfig, configurable: () => true }),
    });
    flush();
    await vi.waitFor(() => expect(store.callConfig().mode).toBe(read.mode));
    const written = () => setConfig.mock.calls.map(([config]) => config);
    const offered = () => store.callRelayOptions().map((option) => option.value);
    return { store, written, offered };
  }

  it.each([
    ['no service', {}, 'first', ''],
    ['this executor’s relay', { service: MINE }, 'mine', MINE],
    ['another host', { service: OTHER }, 'other', OTHER],
  ])('reads a policy with %s', async (_name, service, choice, url) => {
    const { store } = await loaded({ ...SFU_CONFIG, executorService: MINE, ...service });

    expect(store.callRelay()).toBe(choice);
    expect(store.callRelayUrl()).toBe(url);
    expect(store.callConfig()).toEqual({ ...SFU_CONFIG, ...service });
  });

  it('offers this executor’s relay only when others can reach it', async () => {
    const reachable = await loaded({ ...SFU_CONFIG, executorService: MINE });
    expect(reachable.offered()).toEqual(['first', 'mine', 'other']);

    const local = await loaded({ ...SFU_CONFIG });
    expect(local.offered()).toEqual(['first', 'other']);
  });

  it('writes this executor’s relay, and takes the service out for “first to join”', async () => {
    const { store, written } = await loaded({ ...SFU_CONFIG, executorService: MINE });

    await store.chooseCallRelay('mine');
    expect(store.callRelay()).toBe('mine');
    await store.chooseCallRelay('first');
    expect(store.callRelay()).toBe('first');

    expect(written()).toEqual([{ ...SFU_CONFIG, service: MINE }, SFU_CONFIG]);
  });

  it('writes another host once its address is given, and nothing before', async () => {
    const { store, written } = await loaded({ ...SFU_CONFIG, executorService: MINE });

    await store.chooseCallRelay('other');
    expect(store.callRelay()).toBe('other');
    expect(written()).toEqual([]);

    await store.setCallRelayUrl(`  ${OTHER} `);
    expect(written()).toEqual([{ ...SFU_CONFIG, service: OTHER }]);
    expect(store.callRelay()).toBe('other');
    expect(store.callRelayError()).toBeNull();
  });

  it.each(['https://relay.example.org', 'relay.example.org', 'wss://', 'ws relay'])(
    'refuses the address %s',
    async (address) => {
      const { store, written } = await loaded({ ...SFU_CONFIG });
      await store.chooseCallRelay('other');

      await store.setCallRelayUrl(address);

      expect(store.callRelayError()).toBe(RELAY_URL_INVALID);
      expect(written()).toEqual([]);
    },
  );

  it('takes a ws address, and says nothing about an emptied field', async () => {
    const { store, written } = await loaded({ ...SFU_CONFIG });

    await store.setCallRelayUrl('  ');
    expect(store.callRelayError()).toBeNull();
    await store.setCallRelayUrl('ws://192.0.2.7:8080/sfu');

    expect(written()).toEqual([{ ...SFU_CONFIG, service: 'ws://192.0.2.7:8080/sfu' }]);
  });

  it('keeps the field open when the executor refuses the write', async () => {
    const { store } = await loaded({ ...SFU_CONFIG }, false);
    await store.chooseCallRelay('other');

    await store.setCallRelayUrl(OTHER);

    expect(store.callRelay()).toBe('other');
    expect(store.callRelayUrl()).toBe('');
  });

  it('keeps the service when the switch between mesh and relay is written', async () => {
    const { store, written } = await loaded({ ...SFU_CONFIG, service: OTHER });

    await store.setNewCallsUseSfu(false);

    expect(written()).toEqual([{ ...SFU_CONFIG, mode: 'mesh', service: OTHER }]);
  });
});
