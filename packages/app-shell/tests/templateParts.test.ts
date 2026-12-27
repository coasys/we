/**
 * The template store's parts, each built on its own over the parts before it — the library, the
 * template on screen, the app, a space's choice, the sync and the writes — so each job is seen to
 * work with no more of the store around it than it reads. The composed store is `templateStore.test.ts`.
 *
 * Over a real in-memory backend, under every engine.
 */
import { plainLiveTemplates } from '@shared/liveTemplate';
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { asFileField, encodeTemplateFile, Template } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import type { TemplateSchema } from '@we/schema-shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestPlatform } from '../src/shared/platform/testPlatform';
import { decideSafeMode } from '../src/shared/safeMode';
import { provideSeed } from '../src/shared/seedRegistry';
import { createAppearance } from '../src/shared/stores/appearance';
import { createHostPrompts } from '../src/shared/stores/prompts';
import { createTemplateApp } from '../src/shared/stores/template/app';
import type { TemplateContext } from '../src/shared/stores/template/context';
import { createTemplateLibrary } from '../src/shared/stores/template/library';
import { createTemplateScreen } from '../src/shared/stores/template/screen';
import { createTemplateSpaceChoice } from '../src/shared/stores/template/spaceChoice';
import { createTemplateSync } from '../src/shared/stores/template/sync';
import { createTemplateWrites } from '../src/shared/stores/template/writes';
import { reactivityPorts } from './support/engines';
import { appearanceOf } from './support/spaceAppearance';

provideSeed({ name: 'test', modules: [] } as never);

const ME = 'did:test:me';
const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};

const shell = (id: string, name: string, meta: Partial<TemplateSchema['meta']> = {}): TemplateSchema =>
  ({
    schemaVersion: 1,
    id,
    type: 'Column',
    meta: { name, description: '', icon: 'browser', ...meta },
    children: [{ type: 'we-text', children: ['Hello'] }],
  }) as TemplateSchema;

describe.each(reactivityPorts)('the template store parts under %s', (_name, port) => {
  let reactivity: ReactivityPort;
  let handles: Record<'root' | 'space', unknown>;
  let told: string[];
  let settingsWrites: Record<string, unknown>[];
  let navigated: string[];
  const disposers: (() => void)[] = [];

  const space = () => ({ id: 'space', name: 'Space', handle: handles.space, sharedId: null });

  /** The context every part is built from, with the agent's settings a signal that records writes. */
  function context(options: { current?: boolean } = {}) {
    const hidden: string[] = [];
    const record = (fields: Record<string, unknown>) => ({
      ...fields,
      hiddenTemplates: [...hidden],
      async addHiddenTemplates(model: { id: string }) {
        hidden.push(model.id);
      },
      async removeHiddenTemplates(model: { id: string }) {
        if (hidden.includes(model.id)) hidden.splice(hidden.indexOf(model.id), 1);
      },
    });
    const [settings, setSettings] = reactivity.signal<Record<string, unknown> | null>(record({}));
    const [current, setCurrent] = reactivity.signal<unknown>(options.current ? space() : null);
    const ctx: TemplateContext = {
      reactivity,
      platform: createTestPlatform(),
      toasts: {
        info: (m) => void told.push(m),
        success: (m) => void told.push(m),
        warning: (m) => void told.push(`warning: ${m}`),
        error: (m) => void told.push(`error: ${m}`),
      },
      sessionStore: { me: () => ({ did: ME }) as never, ownDids: () => [ME], devTools: () => false },
      datasetStore: {
        agentSettings: settings as never,
        rootDataset: () => ({ id: 'root', name: 'root', handle: handles.root }) as never,
        currentDataset: current as never,
        marketplaceDataset: () => null,
        datasets: () => [space()] as never,
        refreshAgentSettings: async () => {},
        async updateAgentSettings(updates) {
          settingsWrites.push(updates as Record<string, unknown>);
          setSettings(record({ ...(reactivity.untrack(settings) ?? {}), ...updates }));
          return true;
        },
      },
    };
    return { ctx, setCurrent };
  }

  /** Build inside a root this test takes down, and let the first reads land. */
  async function built<T>(build: () => T): Promise<T> {
    let out!: T;
    disposers.push(reactivity.root(() => void (out = build())));
    await flush();
    return out;
  }

  const routeStore = { navigate: (to: string) => void navigated.push(to), segments: () => [] };
  const themes = { allThemes: () => [], setDefaultTheme: async () => true };

  const stored = (dataset: unknown, schema: TemplateSchema) =>
    Template.create(dataset, {
      name: schema.meta.name,
      slug: schema.id,
      origin: 'custom',
      version: 1,
      schema: asFileField(encodeTemplateFile(schema)),
    } as never);

  beforeEach(async () => {
    reactivity = port();
    told = [];
    settingsWrites = [];
    navigated = [];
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

  it('the library reads the agent’s templates beside the built-ins, and a space’s from its cache', async () => {
    await stored(handles.root, shell('mine', 'Mine'));
    await stored(handles.space, shell('theirs', 'Theirs'));
    const { ctx } = context();
    const library = await built(() => createTemplateLibrary(ctx));
    expect(library.loading()).toBe(false);
    expect(library.members.myTemplates().map((t) => t.id)).toEqual(['mine']);
    expect(library.isBuiltInTemplateId(library.builtInTemplates[0].id!)).toBe(true);

    await library.preloadSpaceTemplates(space() as never);
    expect(library.members.spaceTemplates().map((t) => t.id)).toEqual(['theirs']);
    library.clearSpaceTemplates();
    expect(library.members.spaceTemplates()).toEqual([]);
    // A second visit is served from the cache, at once.
    void library.preloadSpaceTemplates(space() as never);
    expect(library.members.spaceTemplates().map((t) => t.id)).toEqual(['theirs']);
  });

  it('the screen puts a template up through the one door, with ids, and switches by hand', async () => {
    await stored(handles.root, shell('mine', 'Mine'));
    const { ctx } = context();
    const { screen } = await built(() => {
      const library = createTemplateLibrary(ctx);
      return {
        screen: createTemplateScreen({
          ...ctx,
          liveTemplates: plainLiveTemplates(reactivity),
          routeStore,
          library,
          safe: decideSafeMode(ctx.platform),
        }),
      };
    });
    screen.replaceTemplate(shell('loose', 'Loose'));
    expect(screen.onScreen().id).toBe('loose');
    expect((screen.onScreen().children![0] as { id?: string }).id).toBeTruthy();

    screen.members.switchTemplate('mine');
    expect(screen.onScreen().id).toBe('mine');
    expect(screen.members.currentSwitcherId()).toBe('mine');
    expect(settingsWrites).toContainEqual({ currentTemplateId: 'mine' });
    expect(navigated).toEqual(['/']);
    expect(screen.members.safeMode().on).toBe(false);
  });

  it('a switch by hand lands on a section rather than keeping a page the new template does not have', async () => {
    // Workshop's screens are its own; a template hosting the space's sections has none of them.
    const selfRouting = {
      ...shell('workshop', 'Workshop'),
      routes: [{ path: 'canvas', type: 'we-text' }],
    };
    const sections = (id: string) => ({ ...shell(id, id), routes: [{ path: '$views' }] }) as TemplateSchema;
    await stored(handles.root, sections('sections-a'));
    await stored(handles.root, sections('sections-b'));
    await stored(handles.root, sections('sections-c'));
    const { ctx } = context({ current: true });
    let segments = ['space', 'space', 'canvas'];
    const { screen } = await built(() => {
      const library = createTemplateLibrary(ctx);
      return {
        screen: createTemplateScreen({
          ...ctx,
          liveTemplates: plainLiveTemplates(reactivity),
          routeStore: { navigate: (to: string) => void navigated.push(to), segments: () => segments },
          library,
          safe: decideSafeMode(ctx.platform),
        }),
      };
    });

    // From Workshop's canvas: the space itself, which the section guard puts on its first section.
    screen.replaceTemplate(selfRouting as TemplateSchema);
    screen.members.switchTemplate('sections-a');
    expect(navigated.at(-1)).toBe('/space/space');

    // Between two templates hosting sections, the section being read is kept.
    segments = ['space', 'space', 'events'];
    screen.members.switchTemplate('sections-b');
    expect(navigated.at(-1)).toBe('/space/space/events');

    // A template hosting sections with a page of its own beside them: from that page, not carried.
    const mixed = { ...shell('mixed', 'Mixed'), routes: [{ path: '$views' }, { path: 'canvas', type: 'we-text' }] };
    screen.replaceTemplate(mixed as TemplateSchema);
    segments = ['space', 'space', 'canvas'];
    // One not visited before, so nothing it remembers decides where it lands.
    screen.members.switchTemplate('sections-c');
    expect(navigated.at(-1)).toBe('/space/space');

    // A page of its own further down names no section: from `events`, the section is still kept.
    const nested = { ...mixed, id: 'nested', routes: [{ path: '$views' }, { path: 'canvas/events', type: 'we-text' }] };
    screen.replaceTemplate(nested as TemplateSchema);
    segments = ['space', 'space', 'events'];
    screen.members.switchTemplate('sections-c');
    expect(navigated.at(-1)).toBe('/space/space/events');

    // And from one of its sections, the section is kept.
    screen.replaceTemplate(mixed as TemplateSchema);
    segments = ['space', 'space', 'events'];
    screen.members.switchTemplate('sections-b');
    expect(navigated.at(-1)).toBe('/space/space/events');
  });

  it('the app is WE’s own until the agent chooses one of theirs, and adopts the look it names', async () => {
    await stored(handles.root, shell('my-app', 'My app', { role: 'app', themeId: 'dark' }));
    const { ctx } = context();
    const adopted: string[] = [];
    const appThemes = {
      allThemes: () => [{ id: 'dark' }] as never,
      setDefaultTheme: async (id: string) => (adopted.push(id), true),
    };
    const { app } = await built(() => {
      const library = createTemplateLibrary(ctx);
      const screen = createTemplateScreen({
        ...ctx,
        liveTemplates: plainLiveTemplates(reactivity),
        routeStore,
        library,
        safe: decideSafeMode(ctx.platform),
      });
      return { app: createTemplateApp({ ...ctx, themes: appThemes, library, screen }) };
    });
    expect(app.members.appTemplateOptions().map((option) => option.value)).toContain('my-app');
    expect(app.members.appTemplateId()).not.toBe('my-app');

    expect(await app.members.setAppTemplate('my-app')).toBe(true);
    expect(app.members.appTemplateId()).toBe('my-app');
    expect(adopted).toEqual(['dark']);
  });

  it('a space’s choice puts up what following the space shows on arriving, and this agent’s override over it', async () => {
    await stored(handles.space, shell('theirs', 'Theirs'));
    await stored(handles.root, shell('mine', 'Mine'));
    const { ctx, setCurrent } = context();
    let lent!: ReturnType<typeof appearanceOf>;
    const { screen, app, choice, appearance } = await built(() => {
      const library = createTemplateLibrary(ctx);
      const screen = createTemplateScreen({
        ...ctx,
        liveTemplates: plainLiveTemplates(reactivity),
        routeStore,
        library,
        safe: decideSafeMode(ctx.platform),
      });
      const app = createTemplateApp({ ...ctx, themes, library, screen });
      const appearance = createAppearance({ reactivity, datasetStore: ctx.datasetStore });
      const choice = createTemplateSpaceChoice({ ...ctx, appearance, library, screen, app });
      lent = appearanceOf(reactivity, () => [{ uuid: 'space', defaultTemplateId: 'theirs' }]);
      appearance.provideSpaceAppearance(lent);
      return { screen, app, choice, appearance };
    });
    setCurrent(space());
    expect(choice.members.spaceTemplatePending()).toBe(true);
    await flush();
    // The space's own, unless the app in use shows every space with one of its own.
    expect(screen.onScreen().id).toBe(app.appSpaceTemplate()?.every ? app.appSpaceTemplate()?.template : 'theirs');
    expect(choice.members.spaceTemplatePending()).toBe(false);

    await choice.members.setSpaceTemplateOverride('mine');
    expect(screen.onScreen().id).toBe('mine');
    expect(choice.members.templateOverrideOptions().some((option) => option.value === 'mine')).toBe(true);

    // A write can resolve before the live read of the choices has it: what was chosen goes up anyway.
    appearance.provideSpaceAppearance({ ...lent, setOverride: async () => true });
    await choice.members.setSpaceTemplateOverride('theirs');
    expect(screen.onScreen().id).toBe('theirs');
    // One that was not written changes nothing.
    appearance.provideSpaceAppearance({ ...lent, setOverride: async () => false });
    await choice.members.setSpaceTemplateOverride('mine');
    expect(screen.onScreen().id).toBe('theirs');
  });

  it('the sync follows somebody else’s changes only when this agent asks it to', async () => {
    const { ctx } = context();
    const sync = await built(() => {
      const library = createTemplateLibrary(ctx);
      const screen = createTemplateScreen({
        ...ctx,
        liveTemplates: plainLiveTemplates(reactivity),
        routeStore,
        library,
        safe: decideSafeMode(ctx.platform),
      });
      return createTemplateSync({ ...ctx, library, screen });
    });
    expect(sync.members.followTemplateUpdates()).toBe(false);
    await sync.members.setFollowTemplateUpdates(true);
    expect(sync.members.followTemplateUpdates()).toBe(true);
    expect(settingsWrites).toEqual([{ followTemplateUpdates: true }]);
  });

  it('the writes save a fork into the library beside its built-in, and put it on screen', async () => {
    const { ctx } = context();
    const { library, screen, writes } = await built(() => {
      const library = createTemplateLibrary(ctx);
      const screen = createTemplateScreen({
        ...ctx,
        liveTemplates: plainLiveTemplates(reactivity),
        routeStore,
        library,
        safe: decideSafeMode(ctx.platform),
      });
      const app = createTemplateApp({ ...ctx, themes, library, screen });
      return {
        library,
        screen,
        writes: createTemplateWrites({
          ...ctx,
          routeStore,
          library,
          screen,
          app,
          prompts: createHostPrompts(reactivity),
        }),
      };
    });
    const builtIn = library.builtInTemplates[0];
    expect(await writes.members.saveTemplateAs(builtIn)).toBe(true);
    const fork = library.members.myTemplates()[0];
    expect(fork.id).not.toBe(builtIn.id);
    expect(fork.meta.name).toBe(`${builtIn.meta.name} (yours)`);
    expect(screen.onScreen().id).toBe(fork.id);
    expect((await Template.findAll(handles.root)).map((t) => t.slug)).toEqual([fork.id]);

    await writes.members.deleteTemplate(fork.id!);
    expect(library.members.myTemplates()).toEqual([]);
    expect(await Template.findAll(handles.root)).toEqual([]);
  });
});
