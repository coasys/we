/**
 * The runtime store's parts, each built on its own over the call runner and a stub runtime port — so
 * each job is seen to work with no more of the store around it than it reads — and the host's
 * prompts, which hold every safety prompt's state. The composed store is `runtimeStore.test.ts`.
 *
 * Under every engine.
 */
import type { ConsentRequest, RuntimeAdminPort } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, describe, expect, it } from 'vitest';

import { PROTECTED_SLOTS } from '../src/shared/registries/slotRegistry';
import { createHostPrompts, HOST_PROMPT_IDS } from '../src/shared/stores/prompts';
import { createRuntimeAccess } from '../src/shared/stores/runtime/access';
import { createRuntimeCalls } from '../src/shared/stores/runtime/calls';
import { createRuntimeConsent } from '../src/shared/stores/runtime/consent';
import { createExecutorAdmin } from '../src/shared/stores/runtime/executor';
import { createNetworkDiagnostics } from '../src/shared/stores/runtime/network';
import { reactivityPorts } from './support/engines';

const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const request: ConsentRequest = {
  kind: 'capability',
  title: 'Flux wants access',
  message: 'Flux is requesting capabilities',
  app: { name: 'Flux', description: 'social', url: 'https://flux', capabilities: ['read'] },
  payload: '{}',
};

describe('the host prompts', () => {
  it('hold a state for every protected slot, and for nothing else', () => {
    expect([...HOST_PROMPT_IDS].sort()).toEqual([...PROTECTED_SLOTS].sort());
  });
});

describe.each(reactivityPorts)('the runtime store parts under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  const disposers: (() => void)[] = [];
  afterEach(() => disposers.splice(0).forEach((dispose) => dispose()));

  function within<T>(build: () => T): T {
    reactivity ??= makePort();
    let built!: T;
    disposers.push(reactivity.root(() => (built = build())));
    return built;
  }

  it('one call runner: what is in flight by name, and one error slot every part writes', async () => {
    reactivity = makePort();
    const calls = createRuntimeCalls(reactivity);
    let finish!: () => void;
    const slow = calls.run('slow', () => new Promise<void>((resolve) => (finish = resolve)));
    expect(calls.pending()).toEqual(['slow']);
    expect(calls.loading()).toBe(true);
    expect(await calls.run('broken', () => Promise.reject(new Error('Refused')))).toEqual({ ok: false });
    expect(calls.error()).toBe('Refused');
    finish();
    await slow;
    expect(calls.pending()).toEqual([]);
  });

  it('access reads each list, and reads it again after a change to it', async () => {
    let trusted = ['did:a'];
    const port: RuntimeAdminPort = {
      trustedAgents: async () => trusted,
      trustAgent: async (id) => void (trusted = [...trusted, id]),
    };
    const access = within(() => {
      const calls = createRuntimeCalls(reactivity);
      return createRuntimeAccess({ reactivity, calls, runtime: () => port });
    });
    expect(access.canManageTrust()).toBe(true);
    expect(access.canManageApps()).toBe(false);
    await access.trustAgent(' did:b ');
    expect(access.trustedAgents()).toEqual(['did:a', 'did:b']);
  });

  it('the executor part writes a key of the config file and reads the file back', async () => {
    let entries = [{ key: 'mcp_port', kind: 'number', value: 3001, pinned: false }];
    const port: RuntimeAdminPort = {
      executorConfig: async () => ({ file: '/cfg.json', entries, restartPending: false }) as never,
      setExecutorConfig: async (set) => {
        entries = entries.map((entry) => (entry.key in set ? { ...entry, value: set[entry.key] as number } : entry));
        return { restartPending: true, refused: [] };
      },
    };
    const executor = within(() => {
      const calls = createRuntimeCalls(reactivity);
      return createExecutorAdmin({
        reactivity,
        calls,
        runtime: () => port,
        platform: { executor: { restart: async () => {} } as never },
      });
    });
    await executor.loadExecutorSettings();
    expect(executor.members.executorConfigFile()).toBe('/cfg.json');
    await executor.members.setMcpPort(4000);
    expect(executor.members.mcpPort()).toBe(4000);
  });

  // The first SFU key waits in its row for the second. Reopening the settings keeps it; the
  // settings of another backend start without it.
  it('keeps a held SFU value when the settings of the same backend open again', async () => {
    let file: Record<string, unknown> = {};
    const writes: Record<string, unknown>[] = [];
    const config = async () =>
      ({
        file: '/cfg.json',
        restartPending: false,
        entries: ['sfu_service_public_url', 'sfu_service_listen'].map((key) => ({
          key,
          kind: 'text',
          value: file[key],
          writableFrom: 'anywhere',
          pinned: false,
        })),
      }) as never;
    const a: RuntimeAdminPort = {
      executorConfig: config,
      setExecutorConfig: async (set) => {
        writes.push(set);
        file = { ...file, ...set };
        return { restartPending: false, refused: [] };
      },
    };
    const b: RuntimeAdminPort = { ...a };
    let port = a;
    const executor = within(() => {
      const calls = createRuntimeCalls(reactivity);
      return createExecutorAdmin({
        reactivity,
        calls,
        runtime: () => port,
        platform: { executor: { restart: async () => {} } as never },
      });
    });
    const held = () => executor.members.executorConfigRows().find((row) => row.key === 'sfu_service_public_url')?.value;

    await executor.loadExecutorSettings();
    await executor.members.setExecutorConfigValue('sfu_service_public_url', 'wss://sfu.example');
    expect(held()).toBe('wss://sfu.example');

    await executor.loadExecutorSettings();
    expect(held()).toBe('wss://sfu.example');

    // Another client saves the pair: the draft waits for nothing now, and an edit writes one key.
    file = { sfu_service_public_url: 'wss://other.example', sfu_service_listen: '0.0.0.0:12010' };
    await executor.loadExecutorSettings();
    expect(held()).toBe('wss://other.example');
    await executor.members.setExecutorConfigValue('sfu_service_public_url', 'wss://b.example');
    expect(writes.at(-1)).toEqual({ sfu_service_public_url: 'wss://b.example' });
    expect(held()).toBe('wss://b.example');

    // A fresh draft, then another backend: its rows start without it.
    file = {};
    await executor.loadExecutorSettings();
    await executor.members.setExecutorConfigValue('sfu_service_public_url', 'wss://draft.example');
    expect(held()).toBe('wss://draft.example');
    port = b;
    await executor.loadExecutorSettings();
    expect(held()).toBe('');
  });

  it('network diagnostics are read only when asked, and a paste is refused in words', async () => {
    const asked: string[] = [];
    const port: RuntimeAdminPort = {
      networkMetrics: async () => (asked.push('metrics'), '{"peers":2}'),
    };
    const { network, calls } = within(() => {
      const calls = createRuntimeCalls(reactivity);
      const network = createNetworkDiagnostics({
        reactivity,
        toasts: { success: () => {}, error: () => {} },
        calls,
        runtime: () => port,
        platform: { copyText: async () => true },
      });
      return { network, calls };
    });
    await flush();
    expect(asked).toEqual([]);
    await network.loadNetworkMetrics();
    expect(network.networkMetrics()).toBe('{"peers":2}');
    expect(await network.addPeerInfos('   ')).toBe(false);
    expect(calls.error()).toBe('Could not read any peer info from that text');
  });

  it("consent holds its requests in the host's prompt, and an approval reads the app list again", async () => {
    let emit: (request: ConsentRequest) => void = () => {};
    const reloaded: string[] = [];
    const port: RuntimeAdminPort = {
      onConsentRequest: (handler) => ((emit = handler), () => {}),
      approve: async () => 'code-1',
    };
    const { consent, prompts } = within(() => {
      const prompts = createHostPrompts(reactivity);
      const consent = createRuntimeConsent({
        reactivity,
        calls: createRuntimeCalls(reactivity),
        runtime: () => port,
        prompts,
        access: { loadAuthorizedApps: async () => void reloaded.push('apps') },
      });
      return { consent, prompts };
    });
    await flush();
    emit(request);
    const [queue] = prompts.cell('core:consentPrompt');
    expect(queue()).toEqual([request]);
    expect(consent.pendingConsent()).toEqual(request);

    await consent.approveConsent();
    expect(queue()).toEqual([]);
    expect(prompts.cell('core:consentSecret')[0]()).toBe('code-1');
    expect(reloaded).toEqual(['apps']);
    consent.dismissConsentSecret();
    expect(consent.consentSecret()).toBe('');
  });
});
