/**
 * Settings is on screen as WE's panel (`appSettingsOpen`) as well as the Settings page
 * (`activeView === 'settings'`). RuntimeStore and the model-admin store load while it is, through
 * `settingsShown`. These pin that at the stores: the panel open and the view empty is enough to
 * start the hosting load and its poll, and the model-admin task load, and closing the panel stops
 * them. A store that went back to `activeView() === 'settings'` fails here.
 *
 * The view is left empty on purpose. Host mode asks for the host view when hosting is already on,
 * and `live` is also true while that view is up, so a stub that actually opened it would keep the
 * poll running after `settingsShown` was no longer what the store read.
 */
import type { HostingAdminPort } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTestPlatform, type TestPlatform } from '../src/shared/platform/testPlatform';
import { createModelAdminStore, type ModelAdminStore } from '../src/shared/stores/ModelAdminStore';
import { createHostPrompts } from '../src/shared/stores/prompts';
import { HOSTING_POLL_MS } from '../src/shared/stores/runtime/hosting';
import { createRuntimeStore, type RuntimeStore } from '../src/shared/stores/RuntimeStore';
import { reactivityPorts } from './support/engines';

describe.each(reactivityPorts)('settings panel demand, under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    vi.useRealTimers();
  });

  /** The view stays empty. The panel is the only thing that can count as Settings. */
  function panelShell(reactivity: ReactivityPort) {
    const [activeView, setActiveView] = reactivity.signal<string | null>('');
    const [appSettingsOpen, setAppSettingsOpen] = reactivity.signal(false);
    return {
      activeView,
      setActiveView,
      setAppSettingsOpen,
      shell: {
        activeView,
        appSettingsOpen,
        openView: () => {},
        closeView: () => setActiveView(''),
      },
    };
  }

  it('loads and polls hosting while the settings panel is open and the view is empty', async () => {
    vi.useFakeTimers();
    const reactivity = makePort();
    const panel = panelShell(reactivity);
    const users = vi.fn(async () => []);
    const hosting: HostingAdminPort = {
      hostingEnabled: vi.fn(async () => true),
      setHostingEnabled: vi.fn(async () => {}),
      freeAccess: vi.fn(async () => false),
      setFreeAccess: vi.fn(async () => {}),
      rates: vi.fn(async () => []),
      setRates: vi.fn(async () => {}),
      users,
      setUserCredits: vi.fn(async () => {}),
      setUserFreeAccess: vi.fn(async () => {}),
      models: vi.fn(async () => []),
      meteredOperations: () => [],
      publicEndpoint: (input: string) => ({ https: input, reach: 'public' }),
      checkReachable: vi.fn(async (input: string) => ({ https: input, reach: 'public' as const })),
    };
    const platform = { ...createTestPlatform(), platform: 'electron' } as TestPlatform;
    let store!: RuntimeStore;
    disposers.push(
      reactivity.root(() => {
        store = createRuntimeStore({
          reactivity,
          toasts: { success: () => {}, error: () => {} },
          sessionStore: { backendPorts: () => ({ runtime: { hosting } }) } as never,
          shellStore: panel.shell,
          platform: { ...platform, executor: undefined },
          prompts: createHostPrompts(reactivity),
          datasets: () => [],
        });
      }),
    );

    // Hosting is already on. Nothing is read for the dashboard until Settings is actually up.
    await vi.waitFor(() => expect(store.hostingEnabled()).toBe(true));
    expect(panel.activeView()).toBe('');
    expect(users).not.toHaveBeenCalled();

    panel.setAppSettingsOpen(true);
    // The on-demand load, before a poll interval has elapsed.
    await vi.waitFor(() => expect(users).toHaveBeenCalled());
    await vi.waitFor(() => expect(store.hostingWizard().busy).toBe(false));
    const afterLoad = users.mock.calls.length;
    expect(panel.activeView()).toBe('');

    await vi.advanceTimersByTimeAsync(HOSTING_POLL_MS);
    expect(users.mock.calls.length).toBeGreaterThan(afterLoad);
    const whileOpen = users.mock.calls.length;

    panel.setAppSettingsOpen(false);
    await vi.advanceTimersByTimeAsync(HOSTING_POLL_MS * 2);
    expect(users.mock.calls.length).toBe(whileOpen);
  });

  it('loads AI tasks while the settings panel is open and the view is empty', async () => {
    const reactivity = makePort();
    const panel = panelShell(reactivity);
    const tasks = vi.fn(async () => []);
    let store!: ModelAdminStore;
    disposers.push(
      reactivity.root(() => {
        store = createModelAdminStore({
          reactivity,
          platform: createTestPlatform(),
          sessionStore: {
            backendPorts: () => ({ models: { list: async () => [], tasks } }) as never,
            signInStep: () => 'ready',
            serverUrl: () => 'https://node.test',
            holdForAiSetup: () => {},
            finishSetup: () => {},
          },
          shellStore: panel.shell,
        });
      }),
    );

    expect(panel.activeView()).toBe('');
    expect(tasks).not.toHaveBeenCalled();

    panel.setAppSettingsOpen(true);
    await vi.waitFor(() => expect(tasks).toHaveBeenCalled());
    const whileOpen = tasks.mock.calls.length;

    panel.setAppSettingsOpen(false);
    await vi.waitFor(() => expect(store.loading()).toBe(false));
    expect(tasks.mock.calls.length).toBe(whileOpen);

    panel.setAppSettingsOpen(true);
    await vi.waitFor(() => expect(tasks.mock.calls.length).toBeGreaterThan(whileOpen));
    expect(panel.activeView()).toBe('');
  });
});
