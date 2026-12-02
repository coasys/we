/**
 * The theme store's parts built ahead of the template store — the themes this agent has, and the
 * theme chosen — each on its own, over a real in-memory backend, under every engine. The composed
 * store is `themeStore.test.ts`.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { Theme } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestPlatform, type TestPlatform } from '../src/shared/platform/testPlatform';
import { decideSafeMode } from '../src/shared/safeMode';
import { provideSeed } from '../src/shared/seedRegistry';
import { createThemeChoice, THEME_KEY } from '../src/shared/stores/theme/choice';
import { createThemeLibrary } from '../src/shared/stores/theme/library';
import { themeFiles } from '../src/shared/stores/theme/themeFiles';
import { reactivityPorts } from './support/engines';

provideSeed({ name: 'test', modules: [] } as never);

const ME = 'did:test:me';
const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};

describe.each(reactivityPorts)('the theme store parts under %s', (_name, port) => {
  let reactivity: ReactivityPort;
  let platform: TestPlatform;
  let handles: Record<'root' | 'space', unknown>;
  let settingsWrites: Record<string, unknown>[];
  let installedRefs: string[];
  const disposers: (() => void)[] = [];

  function datasets() {
    const record = (fields: Record<string, unknown>) => ({
      ...fields,
      installedThemes: installedRefs,
      async addInstalledThemes(model: { id: string }) {
        installedRefs.push(model.id);
      },
      async removeInstalledThemes(model: { id: string }) {
        installedRefs.splice(installedRefs.indexOf(model.id), 1);
      },
    });
    const [settings, setSettings] = reactivity.signal<Record<string, unknown> | null>(record({}));
    const [current, setCurrent] = reactivity.signal<unknown>(null);
    return {
      setCurrent,
      datasetStore: {
        agentSettings: settings as never,
        rootDataset: () => ({ id: 'root', name: 'root', handle: handles.root }) as never,
        currentDataset: current as never,
        marketplaceDataset: () => null,
        datasets: () => [] as never,
        async updateAgentSettings(updates: Record<string, unknown>) {
          settingsWrites.push(updates);
          setSettings(record({ ...(reactivity.untrack(settings) ?? {}), ...updates }));
          return true;
        },
      },
    };
  }

  const toasts = { info: () => 0, success: () => 0, warning: () => 0, error: () => 0 };
  const sessionStore = { me: () => ({ did: ME }) as never, ownDids: () => [ME], devTools: () => false };

  async function built<T>(build: () => T): Promise<T> {
    let out!: T;
    disposers.push(reactivity.root(() => void (out = build())));
    await flush();
    return out;
  }

  const stored = (dataset: unknown, slug: string) =>
    Theme.create(dataset, {
      name: slug,
      icon: 'palette',
      slug,
      origin: 'custom',
      version: 1,
      ...themeFiles(JSON.stringify({ polarity: 'dark' }), '.x { color: red }'),
    } as never);

  beforeEach(async () => {
    reactivity = port();
    platform = createTestPlatform();
    settingsWrites = [];
    installedRefs = [];
    const ports = createInMemoryBackendPorts(
      { selfId: () => ME },
      {
        agent: { id: ME, unlocked: true },
        datasets: [
          { id: 'root', name: 'root' },
          { id: 'space', name: 'Space' },
        ],
      },
    );
    handles = {
      root: (await ports.lifecycle.get('root'))!.handle,
      space: (await ports.lifecycle.get('space'))!.handle,
    };
  });

  afterEach(() => {
    disposers.splice(0).forEach((dispose) => dispose());
  });

  it('the library lists the agent’s themes and the open space’s beside the built-ins', async () => {
    await stored(handles.root, 'mine');
    await stored(handles.space, 'theirs');
    const { datasetStore, setCurrent } = datasets();
    const library = await built(() =>
      createThemeLibrary({ reactivity, platform, toasts, sessionStore, datasetStore, safe: decideSafeMode(platform) }),
    );
    expect(library.themesLoaded()).toBe(true);
    expect(library.installedThemes().map((t) => t.slug)).toEqual(['mine']);
    // First run: every theme already there is put on the visible list.
    expect(installedRefs).toHaveLength(1);
    expect(library.allThemes().some((t) => t.slug === 'mine')).toBe(true);
    expect(library.builtInThemes().every((t) => t.origin === 'built-in')).toBe(true);

    setCurrent({ id: 'space', name: 'Space', handle: handles.space });
    await flush();
    expect(library.spaceThemes().map((t) => t.slug)).toEqual(['theirs']);

    await library.members.setThemeInstalled(library.installedThemes()[0].id, false);
    expect(library.allThemes().some((t) => t.slug === 'mine')).toBe(false);
  });

  it('the library writes a bundle’s theme once and updates it in place after', async () => {
    const { datasetStore } = datasets();
    const library = await built(() =>
      createThemeLibrary({ reactivity, platform, toasts, sessionStore, datasetStore, safe: decideSafeMode(platform) }),
    );
    const theme = { id: 'bundle-look', name: 'Look', overrides: { polarity: 'light' } } as never;
    const id = await library.members.writeLibraryTheme(theme);
    expect(await library.members.writeLibraryTheme(theme)).toBe(id);
    const records = await Theme.findAll(handles.root);
    expect(records.map((t) => [t.slug, t.version])).toEqual([['bundle-look', 2]]);
    expect(library.allThemes().some((t) => t.id === id)).toBe(true);
  });

  it('the choice remembers the default on the device and in the agent’s settings, and wears it', async () => {
    const { datasetStore } = datasets();
    const choice = await built(() => createThemeChoice({ reactivity, platform, datasetStore }));
    expect(await choice.setDefaultTheme('ocean')).toBe(true);
    expect(choice.currentThemeId()).toBe('ocean');
    expect(platform.storage.getItem(THEME_KEY)).toBe('ocean');
    expect(settingsWrites).toEqual([{ defaultThemeId: 'ocean' }]);
    expect(choice.chosenDefaultThemeId()).toBe('ocean');
  });
});
