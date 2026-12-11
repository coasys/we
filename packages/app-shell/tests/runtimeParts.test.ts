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

  it('bounds log reads and writes log presets through runtime config', async () => {
    const reads: number[] = [];
    const writes: unknown[] = [];
    const port: RuntimeAdminPort = {
      executorLogTail: async (lines) => {
        reads.push(lines ?? 0);
        return ['INFO hello'];
      },
      setExecutorConfig: async (set, unset) => {
        writes.push({ set, unset });
        return { restartPending: true, refused: [] };
      },
      executorConfig: async () => ({ file: '/account/executor-config.json', entries: [], restartPending: true }),
    };
    const admin = within(() =>
      createExecutorAdmin({
        reactivity,
        calls: createRuntimeCalls(reactivity),
        runtime: () => port,
        platform: { executor: { restart: async () => {} } },
      }),
    );
    admin.members.setExecutorLogVisible(true);
    await admin.members.loadExecutorLogTail(1000);
    await admin.members.loadExecutorLogTail(2000);
    await admin.members.loadExecutorLogTail(50000);
    expect(reads).toEqual([1000, 2000, 200]);
    expect(admin.members.executorLogTail()).toBe('INFO hello');
    await admin.members.setLogPreset('network');
    expect(writes[0]).toEqual({
      set: { log_config: { kitsune2: 'debug', holochain_p2p: 'debug', iroh: 'info' } },
      unset: [],
    });
    expect(admin.members.executorRestartPending()).toBe(true);
    await admin.members.setLogPreset('default');
    expect(writes[1]).toEqual({ set: {}, unset: ['log_config'] });
    expect(admin.members.canManageExecutorLogs()).toBe(false);
  });

  it('applies true global debug immediately with TTL, reports expiry, and explicitly reverts', async () => {
    const requests: unknown[] = [];
    const writes: unknown[] = [];
    let state = { startupFilter: 'info', overrideFilter: null as string | null, revertsAt: null as string | null };
    const port: RuntimeAdminPort = {
      executorLogFilter: async () => state,
      setExecutorLogFilter: async (filter, ttlSeconds) => {
        requests.push({ filter, ttlSeconds });
        state = {
          startupFilter: 'info',
          overrideFilter: filter || null,
          revertsAt: filter ? '2026-12-11T15:00:00Z' : null,
        };
        return state;
      },
      setExecutorConfig: async (set) => {
        writes.push(set);
        return { restartPending: true, refused: [] };
      },
    };
    const admin = within(() =>
      createExecutorAdmin({ reactivity, calls: createRuntimeCalls(reactivity), runtime: () => port, platform: {} }),
    );
    expect(admin.members.canSetExecutorLogFilter()).toBe(true);
    await admin.members.loadExecutorLogFilter();
    expect(admin.members.executorLogFilterStatus()).toContain('No temporary override');
    await admin.members.setLogPreset('debug');
    expect(requests).toEqual([{ filter: 'debug', ttlSeconds: 1800 }]);
    expect(writes).toEqual([]);
    expect(admin.members.executorRestartPending()).toBe(false);
    expect(admin.members.executorLogFilterStatus()).toContain('2026-12-11T15:00:00Z');
    await admin.members.revertExecutorLogFilter();
    expect(requests[1]).toEqual({ filter: '', ttlSeconds: undefined });
    expect(admin.members.executorLogFilterStatus()).toContain('No temporary override');
  });

  it('ignores a stale status read that finishes after explicit live-filter reversion', async () => {
    let release!: (value: { startupFilter: string; overrideFilter: string | null; revertsAt: string | null }) => void;
    const port: RuntimeAdminPort = {
      executorLogFilter: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
      setExecutorLogFilter: async () => ({ startupFilter: 'info', overrideFilter: null, revertsAt: null }),
    };
    const admin = within(() =>
      createExecutorAdmin({ reactivity, calls: createRuntimeCalls(reactivity), runtime: () => port, platform: {} }),
    );
    const reading = admin.members.loadExecutorLogFilter();
    await admin.members.revertExecutorLogFilter();
    release({ startupFilter: 'info', overrideFilter: 'debug', revertsAt: '2026-12-11T15:00:00Z' });
    await reading;
    expect(admin.members.executorLogFilterStatus()).toContain('No temporary override');
  });

  it('coalesces count changes and remounts while one transport read is pending', async () => {
    const requests: number[] = [];
    const finish: ((value: string[]) => void)[] = [];
    const port: RuntimeAdminPort = {
      executorLogTail: (lines) => {
        requests.push(lines);
        return new Promise((resolve) => finish.push(resolve));
      },
    };
    const calls = createRuntimeCalls((reactivity = makePort()));
    const admin = within(() => createExecutorAdmin({ reactivity, calls, runtime: () => port, platform: {} }));
    admin.members.setExecutorLogVisible(true);
    const draining = admin.members.loadExecutorLogTail(200);
    void admin.members.loadExecutorLogTail(1000);
    void admin.members.loadExecutorLogTail(2000);
    expect(requests).toEqual([200]);
    finish.shift()!(['old']);
    await flush();
    expect(requests).toEqual([200, 2000]);
    admin.members.setExecutorLogVisible(false);
    admin.members.setExecutorLogVisible(true);
    void admin.members.loadExecutorLogTail(1000);
    expect(requests).toEqual([200, 2000]);
    finish.shift()!(['old mount']);
    await flush();
    expect(requests).toEqual([200, 2000, 1000]);
    admin.members.setExecutorLogVisible(false);
    finish.shift()!(['hidden']);
    await draining;
    expect(admin.members.executorLogTail()).not.toBe('hidden');
    expect(requests).toEqual([200, 2000, 1000]);
  });

  it('isolates poll success and late rejection from foreground settings errors', async () => {
    let reject!: (error: Error) => void;
    const calls = createRuntimeCalls((reactivity = makePort()));
    let slow = false;
    const port: RuntimeAdminPort = {
      executorLogTail: () =>
        slow
          ? new Promise((_resolve, fail) => {
              reject = fail;
            })
          : Promise.resolve(['ok']),
    };
    const admin = within(() => createExecutorAdmin({ reactivity, calls, runtime: () => port, platform: {} }));
    calls.setError('Preset refused');
    admin.members.setExecutorLogVisible(true);
    await admin.members.loadExecutorLogTail();
    expect(calls.error()).toBe('Preset refused');
    slow = true;
    const pending = admin.members.loadExecutorLogTail();
    admin.members.setExecutorLogVisible(false);
    calls.setError('Export refused');
    reject(new Error('old poll failed'));
    await pending;
    expect(calls.error()).toBe('Export refused');
    expect(admin.members.executorLogError()).toBe('');
    admin.members.setExecutorLogVisible(true);
    const active = admin.members.loadExecutorLogTail();
    reject(new Error('current poll failed'));
    await active;
    expect(admin.members.executorLogError()).toBe('current poll failed');
    expect(calls.error()).toBe('Export refused');
  });

  it('serializes immediate Debug then Revert as backend mutations, not only UI results', async () => {
    const requests: string[] = [];
    const finish: (() => void)[] = [];
    let actual = '';
    const port: RuntimeAdminPort = {
      setExecutorLogFilter: (filter) => {
        requests.push(filter);
        return new Promise((resolve) =>
          finish.push(() => {
            actual = filter;
            resolve({
              startupFilter: 'info',
              overrideFilter: filter || null,
              revertsAt: filter ? '2026-12-11T15:00:00Z' : null,
            });
          }),
        );
      },
    };
    const admin = within(() =>
      createExecutorAdmin({ reactivity, calls: createRuntimeCalls(reactivity), runtime: () => port, platform: {} }),
    );
    const debug = admin.members.setLogPreset('debug');
    const reverting = admin.members.revertExecutorLogFilter();
    await flush();
    expect(requests).toEqual(['debug']);
    finish.shift()!();
    await debug;
    await flush();
    expect(requests).toEqual(['debug', '']);
    finish.shift()!();
    await reverting;
    expect(actual).toBe('');
    expect(admin.members.executorLogFilterStatus()).toContain('No temporary override');
  });

  it('shows closed-panel filter errors separately and never stalls config or tail on optional status', async () => {
    let release!: (value: { startupFilter: string; overrideFilter: null; revertsAt: null }) => void;
    let statusReads = 0;
    let configs = 0;
    let tails = 0;
    const port: RuntimeAdminPort = {
      onThisMachine: false,
      executorLogFilter: () => {
        statusReads++;
        return new Promise((resolve) => {
          release = resolve;
        });
      },
      executorConfig: async () => {
        configs++;
        return { file: '/cfg', entries: [], restartPending: false };
      },
      executorLogTail: async () => {
        tails++;
        return ['ready'];
      },
    };
    const calls = createRuntimeCalls((reactivity = makePort()));
    const admin = within(() => createExecutorAdmin({ reactivity, calls, runtime: () => port, platform: {} }));
    await admin.loadExecutorSettings();
    expect(configs).toBe(1);
    admin.members.setExecutorLogVisible(true);
    await admin.members.loadExecutorLogTail();
    await admin.members.loadExecutorLogTail();
    expect(tails).toBe(2);
    expect(statusReads).toBe(1);
    release({ startupFilter: 'info', overrideFilter: null, revertsAt: null });
    await flush();
    admin.members.setExecutorLogVisible(false);
    port.executorLogFilter = async () => {
      throw new Error('method not found');
    };
    calls.setError('Keep this settings error');
    await admin.members.loadExecutorLogFilter();
    expect(admin.members.executorLogFilterError()).toContain('does not support live log-filter RPCs');
    expect(calls.error()).toBe('Keep this settings error');
  });

  it('keeps failed Revert visible through successful deferred status refresh until a new intent', async () => {
    let refuseRevert = true;
    let release!: (value: { startupFilter: string; overrideFilter: string; revertsAt: string }) => void;
    const port: RuntimeAdminPort = {
      executorLogFilter: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
      setExecutorLogFilter: async (filter) => {
        if (!filter && refuseRevert) throw new Error('Revert refused');
        if (!filter) return { startupFilter: 'info', overrideFilter: null, revertsAt: null };
        return { startupFilter: 'info', overrideFilter: 'debug', revertsAt: '2026-12-11T15:00:00Z' };
      },
    };
    const admin = within(() =>
      createExecutorAdmin({ reactivity, calls: createRuntimeCalls(reactivity), runtime: () => port, platform: {} }),
    );
    const debug = admin.members.setLogPreset('debug');
    const reverting = admin.members.revertExecutorLogFilter();
    await Promise.all([debug, reverting]);
    expect(admin.members.executorLogFilterStatus()).toContain('Reported live filter: debug');
    expect(admin.members.executorLogFilterError()).toBe('Revert refused');
    const reading = admin.members.loadExecutorLogFilter();
    await flush();
    release({ startupFilter: 'info', overrideFilter: 'debug', revertsAt: '2026-12-11T15:00:00Z' });
    await reading;
    expect(admin.members.executorLogFilterStatus()).toContain('Reported live filter: debug');
    expect(admin.members.executorLogFilterError()).toBe('Revert refused');
    const retry = admin.members.setLogPreset('debug');
    expect(admin.members.executorLogFilterError()).toBe('');
    await retry;
    refuseRevert = false;
    await admin.members.revertExecutorLogFilter();
    expect(admin.members.executorLogFilterStatus()).toContain('No temporary override');
    expect(admin.members.executorLogFilterError()).toBe('');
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
