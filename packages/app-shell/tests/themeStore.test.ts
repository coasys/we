/**
 * The theme store over a real in-memory backend: the library, a space's themes and the marketplace
 * are datasets of their own, and the agent's settings are a stand-in that records what is written.
 *
 * Plain store tests, run once under each reactivity port. The document is jsdom's, so what a theme
 * does to the page — its variables, its stylesheet — can be read back.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import type { ThemeLibraryPort } from '@we/editor/session';
import { AGENT_DEFAULT, FOLLOW_SPACE, Theme } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestPlatform, type TestPlatform } from '../src/shared/platform/testPlatform';
import { decideSafeMode } from '../src/shared/safeMode';
import { provideSeed } from '../src/shared/seedRegistry';
import { createAppearance } from '../src/shared/stores/appearance';
import {
  createThemeParts,
  createThemeStore,
  type ThemeStore,
  type ThemeStoreDeps,
} from '../src/shared/stores/ThemeStore';
import { reactivityPorts } from './support/engines';
import { testPredictions } from './support/operations';
import { appearanceOf } from './support/spaceAppearance';

provideSeed({ name: 'test', modules: [] } as never);

const ME = 'did:test:me';
const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

const dataUri = (text: string, type: string) => `data:${type};base64,${btoa(text)}`;

describe.each(reactivityPorts)('the theme store under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  let handles: Record<'root' | 'space' | 'market', unknown>;
  let told: string[];
  let settingsWrites: Record<string, unknown>[];
  let installedRefs: string[];
  let platform: TestPlatform;
  const disposers: (() => void)[] = [];

  async function mount(
    options: { space?: boolean; spaceTheme?: string; spaceTemplate?: string; settingsLate?: boolean } = {},
  ) {
    const [spaceRecord, setSpaceRecord] = reactivity.signal({
      id: 'space-record',
      uuid: 'space',
      defaultThemeId: options.spaceTheme ?? '',
      defaultTemplateId: options.spaceTemplate ?? '',
    });
    const [onScreen, setOnScreen] = reactivity.signal<{ id?: string; meta?: { themeId?: string } }>({
      id: options.spaceTemplate ?? '',
    });
    const appearance = appearanceOf(reactivity, () => [spaceRecord()]);
    const [settings, setSettings] = reactivity.signal<Record<string, unknown> | null>(null);
    // The space is entered once the agent's settings are in, as it is on a real boot.
    const [current, setCurrent] = reactivity.signal<unknown>(null);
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
    let store!: ThemeStore;
    let editing!: ThemeLibraryPort;
    disposers.push(
      reactivity.root(() => {
        const toasts = {
          info: (m: string) => told.push(m),
          success: (m: string) => told.push(m),
          warning: (m: string) => told.push(`warning: ${m}`),
          error: (m: string) => told.push(`error: ${m}`),
        };
        const datasetStore = {
          agentSettings: settings as never,
          rootDataset: () => ({ id: 'root', name: 'root', handle: handles.root }) as never,
          currentDataset: current as never,
          marketplaceDataset: () => ({ id: 'market', name: 'market', handle: handles.market }) as never,
          datasets: () => [{ id: 'space', name: 'Space', handle: handles.space }] as never,
          async updateAgentSettings(updates) {
            settingsWrites.push(updates as Record<string, unknown>);
            setSettings(record({ ...(reactivity.untrack(settings) ?? {}), ...updates }));
            return true;
          },
        } satisfies ThemeStoreDeps['datasetStore'];
        const sessionStore = { me: () => ({ did: ME }) as never, ownDids: () => [ME], devTools: () => false };
        // The appearance part both stores share, lent this test's spaces as `wireHost` lends the space store's.
        const shared = createAppearance({ reactivity, datasetStore });
        shared.provideSpaceAppearance(appearance);
        ({ store, editing } = createThemeStore({
          predictions: testPredictions,
          reactivity,
          platform,
          toasts,
          datasetStore,
          parts: createThemeParts({
            reactivity,
            platform,
            toasts,
            sessionStore,
            datasetStore,
            safe: decideSafeMode(platform),
          }),
          appearance: shared,
          templateStore: {
            get currentTemplate() {
              return onScreen() as never;
            },
            appTemplate: () => ({}) as never,
          },
          appTheme: () => undefined,
        }));
      }),
    );
    const settingsArrive = async (fields: Record<string, unknown> = { defaultThemeId: '' }) => {
      setSettings(record(fields));
      await flush();
    };
    if (!options.settingsLate) await settingsArrive();
    if (options.space) {
      setCurrent({ id: 'space', name: 'Space', handle: handles.space });
      await flush();
    }
    return { store, editing, setCurrent, appearance, setSpaceRecord, setOnScreen, settingsArrive };
  }

  beforeEach(async () => {
    reactivity = makePort();
    told = [];
    settingsWrites = [];
    installedRefs = [];
    platform = createTestPlatform();
    const ports = createInMemoryBackendPorts(
      { selfId: () => ME },
      {
        agent: { id: ME, unlocked: true },
        datasets: [
          { id: 'root', name: 'root' },
          { id: 'space', name: 'Space' },
          { id: 'market', name: 'market' },
        ],
      },
    );
    handles = {
      root: (await ports.lifecycle.get('root'))!.handle,
      space: (await ports.lifecycle.get('space'))!.handle,
      market: (await ports.lifecycle.get('market'))!.handle,
    };
  });

  afterEach(() => {
    disposers.splice(0).forEach((dispose) => dispose());
  });

  const custom = (dataset: unknown, slug: string, css = '') =>
    Theme.create(dataset, {
      name: slug,
      icon: 'palette',
      slug,
      origin: 'custom',
      version: 1,
      overrides: dataUri(JSON.stringify({ themeName: 'dark' }), 'application/json'),
      css: css ? dataUri(css, 'text/css') : null,
    } as never);

  it('lists the library once it loads, and makes each one visible the first time', async () => {
    const mine = await custom(handles.root, 'mine');
    const { store } = await mount();
    expect(store.installedThemes().map((t) => t.id)).toEqual([mine.id]);
    expect(store.allThemes().some((t) => t.id === mine.id)).toBe(true);
    expect(installedRefs).toEqual([mine.id]);
  });

  it('hides a theme from the pickers without deleting it', async () => {
    const mine = await custom(handles.root, 'mine');
    await custom(handles.root, 'other');
    const { store } = await mount();
    await store.setThemeInstalled(mine.id, false);
    expect(store.allThemes().some((t) => t.id === mine.id)).toBe(false);
    expect(store.installedThemes().map((t) => t.id)).toContain(mine.id);
    await store.setThemeInstalled(mine.id, true);
    expect(store.allThemes().some((t) => t.id === mine.id)).toBe(true);
  });

  it('hides the last theme shown as well, rather than showing every one again', async () => {
    const mine = await custom(handles.root, 'mine');
    const { store } = await mount();
    await store.setThemeInstalled(mine.id, false);
    expect(store.allThemes().some((t) => t.id === mine.id)).toBe(false);
  });

  it('keeps a built-in’s draft as a new theme of the agent’s own, beside the others', async () => {
    await custom(handles.root, 'mine');
    const { store, editing } = await mount();
    const draft = { ...editing.opened(editing.allThemes().find((t) => t.id === 'dark')!), name: 'Copy' };
    editing.preview(draft);
    const saved = await editing.save(draft);
    expect(saved?.id).not.toBe('dark');
    expect(store.allThemes().some((t) => t.id === saved?.id)).toBe(true);
    expect(installedRefs).toContain(saved?.id);
    expect(told).toEqual(['Theme "Copy" saved']);
  });

  it('writes a draft over the agent’s own theme, keeping what was typed while it saved', async () => {
    const mine = await custom(handles.root, 'mine');
    const { store, editing } = await mount();
    const draft = editing.opened(editing.allThemes().find((t) => t.id === mine.id)!);
    editing.preview({ ...draft, css: '.x { color: red; }' });
    const saving = editing.save({ ...draft, css: '.x { color: red; }' });
    editing.preview({ ...draft, css: '.x { color: blue; }' });
    const saved = await saving;
    expect(saved?.id).toBe(mine.id);
    expect(store.installedThemes().find((t) => t.id === mine.id)).toMatchObject({ css: '.x { color: blue; }' });
    expect(editing.owned(mine.id)).toBe(true);
    expect(editing.owned('dark')).toBe(false);
  });

  it('reads the space’s own themes while it is open, and drops them when it closes', async () => {
    const theirs = await custom(handles.space, 'theirs');
    const { store, setCurrent } = await mount({ space: true });
    expect(store.spaceThemes().map((t) => t.id)).toEqual([theirs.id]);
    setCurrent(null);
    await flush();
    expect(store.spaceThemes()).toEqual([]);
  });

  it('wears the default the agent chooses, and remembers it for the next first paint', async () => {
    const { store } = await mount();
    expect(await store.setDefaultTheme('retro')).toBe(true);
    expect(store.currentThemeId()).toBe('retro');
    expect(store.defaultThemeId()).toBe('retro');
    expect(settingsWrites).toContainEqual({ defaultThemeId: 'retro' });
    expect(platform.storage.getItem('we.theme')).toBe('retro');
  });

  it('wears a draft while it is edited, and hands it to the list when the preview ends', async () => {
    const mine = await custom(handles.root, 'mine');
    const { store, editing } = await mount();
    const draft = editing.opened(editing.allThemes().find((t) => t.id === mine.id)!);
    editing.preview({ ...draft, css: '.x { color: red; }', name: 'Renamed' });
    expect(store.previewTheme()).toMatchObject({ id: mine.id, css: '.x { color: red; }', name: 'Renamed' });
    expect(platform.sessionStorage.getItem('we.editing-theme')).toBe(mine.id);
    store.previewThemeScope('global');
    editing.preview(null);
    expect(store.previewTheme()).toBeNull();
    expect(store.themeScopePreviewing()).toBe(false);
    expect(platform.sessionStorage.getItem('we.editing-theme')).toBeNull();
    expect(store.installedThemes().find((t) => t.id === mine.id)).toMatchObject({ name: 'Renamed' });
  });

  it('makes a theme for the naming dialog and puts it on screen, a copy of its source', async () => {
    const { store } = await mount();
    const id = await store.createTheme('Fresh', 'palette', 'dark');
    expect(id).toBeTruthy();
    expect(store.currentThemeId()).toBe(id);
    expect(store.installedThemes().find((t) => t.id === id)).toMatchObject({ name: 'Fresh' });
    expect(JSON.parse(store.currentTheme().overrides ?? '{}')).toMatchObject({ themeName: 'dark' });
  });

  it('makes a theme that carries its fonts, however large they are', async () => {
    const { store } = await mount();
    const fontFaces = [{ family: 'Young Serif', src: `data:font/woff2;base64,${'A'.repeat(400_000)}` }];
    const id = await store.createTheme('Ledger', 'book', { overrides: { fontFaces } as never });
    expect(id).toBeTruthy();
    expect(JSON.parse(store.currentTheme().overrides ?? '{}')).toMatchObject({ fontFaces });
  });

  it('keeps a preview through a recompute, and ends it for a choice somebody makes', async () => {
    const { store, editing } = await mount();
    editing.preview(editing.opened(editing.allThemes().find((t) => t.id === 'dark')!));
    store.replaceTheme('retro');
    expect(store.currentThemeId()).not.toBe('retro');
    store.replaceTheme('retro', { explicit: true });
    expect(store.currentThemeId()).toBe('retro');
  });

  it('previews a scope without writing it, and drops the preview when one is chosen', async () => {
    const { store } = await mount();
    expect(store.themeScope()).toBe('scoped');
    store.previewThemeScope('global');
    expect(store.themeScope()).toBe('global');
    expect(store.themeScopePreviewing()).toBe(true);
    expect(settingsWrites).toEqual([]);
    await store.setThemeScopeGlobal(false);
    expect(store.themeScopePreviewing()).toBe(false);
    expect(store.themeScope()).toBe('scoped');
  });

  it('puts a named theme’s stylesheet in the document once the theme is known', async () => {
    const named = await custom(handles.root, 'named', '.card { border: 1px solid red; }');
    const { store } = await mount();
    store.requestNamedThemes({ type: 'Column', theme: { themeName: named.id }, children: [] });
    store.requestNamedThemes({ type: 'Column', theme: { themeName: 'not safe!' }, children: [] });
    await flush();
    expect(platform.drawn.styleSheets.get(`we-named-theme-css-${named.id}`)).toContain(`[data-we-theme='${named.id}']`);
    expect(platform.drawn.styleSheets.has('we-named-theme-css-not safe!')).toBe(false);
  });

  it('installs a marketplace theme into the library, and updates it when installed again', async () => {
    const listing = await custom(handles.market, 'shared-look');
    const { store } = await mount();
    await store.installFromMarketplace(listing.id);
    expect(store.installedThemes().map((t) => t.slug)).toEqual(['shared-look']);
    await store.installFromMarketplace(listing.id);
    expect(store.installedThemes()).toHaveLength(1);
    expect(told).toEqual(['Theme "shared-look" installed', 'Theme "shared-look" updated to v1']);
  });

  it('installs a marketplace theme into the space once, for every member', async () => {
    const listing = await custom(handles.market, 'shared-look');
    const { store } = await mount({ space: true });
    await store.installToSpace(listing.id);
    expect(store.spaceThemes().map((t) => t.slug)).toEqual(['shared-look']);
    await store.installToSpace(listing.id);
    expect(store.spaceThemes()).toHaveLength(1);
    expect(told).toEqual(['"shared-look" added to this space', 'error: "shared-look" is already in this space']);
  });

  it('shares only the theme being edited, and lists it in the open space at once', async () => {
    const mine = await custom(handles.root, 'mine');
    const { store, editing } = await mount({ space: true });
    expect(await store.publishToSpace('space', 'Space')).toBe(false);
    editing.preview(editing.allThemes().find((t) => t.id === mine.id)!);
    expect(await store.publishToSpace('space', 'Space')).toBe(true);
    expect(store.spaceThemes().map((t) => t.slug)).toEqual(['mine']);
    expect(told).toEqual(['error: No theme is being edited', 'Theme "mine" shared to space "Space"']);
  });

  describe('the theme a space is seen in', () => {
    it('wears the space’s theme on arriving, and the agent’s own again on leaving', async () => {
      const { store, setCurrent } = await mount({ space: true, spaceTheme: 'retro' });
      expect(store.currentThemeId()).toBe('retro');
      setCurrent(null);
      await flush();
      expect(store.currentThemeId()).not.toBe('retro');
    });

    it('keeps the space’s theme when the agent’s settings arrive after they entered it', async () => {
      const { store, settingsArrive } = await mount({ space: true, spaceTheme: 'retro', settingsLate: true });
      expect(store.currentThemeId()).toBe('retro');
      await settingsArrive({ defaultThemeId: 'cyberpunk' });
      expect(store.currentThemeId()).toBe('retro');
    });

    it('wears a new default of the agent’s in a space that follows it, and outside any space', async () => {
      const { store, setCurrent, appearance, settingsArrive } = await mount({ space: true, spaceTheme: 'retro' });
      await appearance.setOverride('space', 'theme', AGENT_DEFAULT);
      await flush();
      await settingsArrive({ defaultThemeId: 'cyberpunk' });
      expect(store.currentThemeId()).toBe('cyberpunk');
      await settingsArrive({ defaultThemeId: 'dark' });
      expect(store.currentThemeId()).toBe('dark');
      setCurrent(null);
      await flush();
      await settingsArrive({ defaultThemeId: 'retro' });
      expect(store.currentThemeId()).toBe('retro');
    });

    it('lets a template on screen bring its theme, unless it is the space’s own pair', async () => {
      const { store, setOnScreen } = await mount({ space: true, spaceTheme: 'retro', spaceTemplate: 'cards' });
      setOnScreen({ id: 'cards', meta: { themeId: 'cyberpunk' } });
      await flush();
      // The space's template: the theme chosen beside it holds.
      expect(store.currentThemeId()).toBe('retro');
      setOnScreen({ id: 'channels', meta: { themeId: 'cyberpunk' } });
      await flush();
      expect(store.currentThemeId()).toBe('cyberpunk');
      expect(store.spaceThemeHiddenBy()).toBe('template');
    });

    it('says once that a template suggests a theme this agent does not have', async () => {
      const { setOnScreen } = await mount({ space: true });
      setOnScreen({ id: 'odd', meta: { themeId: 'nowhere' } });
      await flush();
      setOnScreen({ id: 'odd-again', meta: { themeId: 'nowhere' } });
      await flush();
      expect(told.filter((m) => m.includes('"nowhere"'))).toHaveLength(1);
    });

    it('pins a theme where the agent is, and lets them take the pin back', async () => {
      const { store, appearance } = await mount({ space: true, spaceTheme: 'retro' });
      await store.applyTheme('cyberpunk');
      expect(appearance.written).toEqual([['space', 'theme', 'cyberpunk']]);
      expect(store.currentThemeId()).toBe('cyberpunk');
      expect(store.spaceThemePinned()).toBe(true);
      expect(store.spaceThemeHiddenBy()).toBe('pin');

      await store.clearSpaceThemePin();
      expect(store.currentThemeId()).toBe('retro');
      expect(store.spaceThemePinned()).toBe(false);
      expect(store.spaceThemeHiddenBy()).toBe('');
    });

    it('does not count a pin naming what would apply anyway', async () => {
      const { store } = await mount({ space: true, spaceTheme: 'retro' });
      await store.applyTheme('retro');
      expect(store.spaceThemePinned()).toBe(false);
    });

    it('sets the agent’s own default when there is no space to pin to', async () => {
      const { store, appearance } = await mount();
      await store.applyTheme('cyberpunk');
      expect(appearance.written).toEqual([]);
      expect(settingsWrites).toContainEqual({ defaultThemeId: 'cyberpunk' });
    });

    it('offers the space’s and the agent’s defaults by name before the themes', async () => {
      const { store } = await mount({ space: true, spaceTheme: 'retro' });
      const [follow, mine, ...rest] = store.themeOverrideOptions();
      expect(follow.label).toMatch(/^Use the space's default \(.+\)$/);
      expect(follow.value).toBe(FOLLOW_SPACE);
      expect(mine.value).toBe(AGENT_DEFAULT);
      expect(rest.some((option) => option.value === 'retro')).toBe(true);
    });

    describe('setting the space’s default theme while something hides it', () => {
      afterEach(() => testPredictions.clear());
      const setDefault = (id: string, fields: Record<string, unknown>) =>
        testPredictions.predict(handles.space, id, [{ kind: 'edit', entity: 'Space', id: 'space-record', fields }]);

      it('says so once, by the theme the agent is pinned to, and offers the way back', async () => {
        const { store, setSpaceRecord } = await mount({ space: true, spaceTheme: 'retro' });
        await store.applyTheme('cyberpunk');
        told.length = 0;
        // The operation's write, drawn over the held record as the spaces part draws it.
        setSpaceRecord({ id: 'space-record', uuid: 'space', defaultThemeId: 'dark', defaultTemplateId: '' });
        setDefault('set-default', { defaultThemeId: 'dark' });
        await flush();
        expect(told).toHaveLength(1);
        expect(told[0]).toMatch(/^Saved\. You won't see it while you're using .* in this space\.$/);
        // Its landing is the same write.
        testPredictions.landed('set-default');
        await flush();
        expect(told).toHaveLength(1);
      });

      it('says nothing when nothing hides it, or for a write that leaves the default alone', async () => {
        const { setSpaceRecord } = await mount({ space: true, spaceTheme: 'retro' });
        told.length = 0;
        setSpaceRecord({ id: 'space-record', uuid: 'space', defaultThemeId: 'dark', defaultTemplateId: '' });
        setDefault('seen', { defaultThemeId: 'dark' });
        setDefault('renamed', { name: 'The Allotment' });
        await flush();
        expect(told).toEqual([]);
      });

      it('says nothing for a pinned agent’s write that sets the template', async () => {
        const { store } = await mount({ space: true, spaceTheme: 'retro' });
        await store.applyTheme('cyberpunk');
        told.length = 0;
        setDefault('template', { defaultTemplateId: 'plots' });
        await flush();
        expect(told).toEqual([]);
      });
    });
  });
});
