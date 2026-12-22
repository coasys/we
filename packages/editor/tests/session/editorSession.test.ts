/**
 * The editing session over a host made of plain signals.
 *
 * Run once under each engine: Solid, and the test port with a template held whole in a signal — so
 * every read of the template wakes on every edit, as a host whose renderer redraws a tree whole
 * lends it. A session that ended, a chat list that reloaded or a history that was trimmed on an edit
 * fails there.
 */
import type { ReactivityPort } from '@we/reactivity';
import { createTestReactivity } from '@we/reactivity/testing';
import { solidReactivity } from '@we/reactivity-solid';
import type { TemplateSchema } from '@we/schema-shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type {
  EditorSession,
  EditorSessionHost,
  EditorTheme,
  EditTarget,
  EditTargetPort,
  TemplateVersionEntry,
} from '../../src/session';
import { createEditorSession } from '../../src/session';

const hosts: [string, () => ReactivityPort][] = [
  ['Solid', () => solidReactivity],
  ['the test port', () => createTestReactivity()],
];

const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

const template = (id: string, text = 'Hello'): TemplateSchema =>
  ({
    schemaVersion: 1,
    id,
    type: 'Column',
    meta: { name: id, description: '', icon: 'cube' },
    children: [{ id: `${id}-text`, type: 'we-text', children: [text] }],
  }) as TemplateSchema;

const textOf = (t: TemplateSchema) => (t.children![0] as { children: string[] }).children[0];

const themeNamed = (id: string, name: string, origin = 'custom'): EditorTheme => ({
  id,
  name,
  origin,
  overrides: null,
});

describe.each(hosts)('the editing session under %s', (_name, engine) => {
  let reactivity: ReactivityPort;
  const disposers: (() => void)[] = [];

  beforeEach(() => {
    reactivity = engine();
  });
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  function mount(
    options: {
      screen?: TemplateSchema;
      firstScreenOpen?: boolean;
      now?: number;
      owned?: (id: string) => boolean;
      /** An agent on the backend, recording what it is handed. */
      agentRuns?: unknown[];
      /** The node's model, in place of one that answers nothing. */
      converse?: (request: { tools?: { name: string }[]; turns: unknown[] }) => Promise<unknown>;
      library?: EditorSessionHost['library'];
      /** Copies a built-in page into the space, as the host does: the copy is then a stored view. */
      forkView?: (id: string, made: TemplateSchema[]) => Promise<string | null>;
      /** Whether the host prefers theme editing as the full-screen studio. */
      themeStudio?: () => boolean;
    } = {},
  ) {
    const { signal, untrack } = reactivity;
    const told: string[] = [];
    const chatLoads: string[] = [];
    const saved: string[] = [];
    const previews: (string | null)[] = [];
    const themeSaves: string[] = [];
    const putOnScreen: string[] = [];
    const asked: string[] = [];
    /** Templates `saveTemplateAs` was given, and the views shown in a slot. */
    const made: TemplateSchema[] = [];
    const shown: string[] = [];
    /** The saved versions of a template by id, newest first, for `versionsOf`. */
    const versions: Record<string, TemplateVersionEntry[]> = {};
    let probe!: Parameters<EditorSessionHost['template']['onReplacedUnderSession']>[0];

    const [screen, setScreen] = signal<TemplateSchema>(options.screen ?? template('mine'));
    const [target, setTarget] = signal<EditTarget>({ kind: 'screen' });
    const [firstScreenOpen, setFirstScreenOpen] = signal(options.firstScreenOpen ?? true);
    const [currentThemeId, setCurrentThemeId] = signal('mine-theme');
    const library = [
      themeNamed('mine-theme', 'Mine'),
      themeNamed('other-theme', 'Other'),
      themeNamed('dark', 'Dark', 'built-in'),
    ];
    let nextThemeId = 0;

    const languageModel = {
      converse: options.converse ?? (async () => ({ text: '' })),
      available: async () => (asked.push('available'), true),
      status: async () => ({ state: 'ready' as const, name: 'small', model: 'small', detail: '' }),
    };

    // A plain edit target: the template on screen, or the app's working copy.
    const edit: EditTargetPort = {
      target,
      enterView: (id, saved) => setTarget({ kind: 'view', id, name: id, draft: saved }),
      enterApp: (saved) => setTarget({ kind: 'app', draft: saved }),
      leave: () => setTarget({ kind: 'screen' }),
      template: () => {
        const now = target();
        return now.kind === 'screen' ? screen() : now.draft;
      },
      update: (next) => {
        const now = untrack(target);
        if (now.kind === 'screen') setScreen(next);
        else setTarget({ ...now, draft: next });
      },
      persist: async () => void saved.push(textOf(edit.template())),
      isBuiltIn: () => edit.template().id === 'default',
      key: () => `own:${edit.template().id ?? ''}`,
    };

    const host: EditorSessionHost = {
      target: edit,
      template: {
        get currentTemplate() {
          return screen();
        },
        switcherGroups: () => [],
        updateTemplate: () => {},
        switchTemplate: () => {},
        persistCurrentTemplate: async () => {},
        publishToSpace: async () => true,
        operationLoading: () => null,
        installFromMarketplace: async () => {},
        deleteMarketplaceTemplate: async () => {},
        publishToMarketplace: async () => true,
        versionsOf: async (t) => (t.meta?.role === 'view' ? (versions[t.id ?? ''] ?? []) : []),
        allTemplates: () => made,
        appTemplate: () => template('app'),
        appTemplateId: () => 'app',
        setAppTemplate: async () => true,
        isBuiltInTemplateId: (id) => id === 'default',
        getTemplateRecord: (id) => (id === 'default' ? undefined : { id }),
        saveTemplateAs: async (schema, where) => {
          made.push({ ...schema, ...(where === 'space' ? { _fromSpace: 'space-1' } : {}) } as TemplateSchema);
          return true;
        },
        storedAt: (t) => (options.agentRuns ? { dataset: 'ds', recordId: `rec-${t.id}` } : undefined),
        writtenElsewhere: async (_t, run) => ({ result: await run(), stored: undefined }),
        onReplacedUnderSession: (p) => {
          probe = p;
          return () => {};
        },
      },
      theme: {
        allThemes: () => library,
        currentTheme: () => library.find((t) => t.id === currentThemeId()) ?? library[0],
        currentThemeId,
        setCurrentTheme: (id) => {
          putOnScreen.push(id);
          setCurrentThemeId(id);
        },
        preview: (theme) => void previews.push(theme ? theme.name : null),
        save: async (theme) => {
          themeSaves.push(theme.name);
          // A built-in has no record of its own: it is kept as a new theme.
          return theme.origin === 'built-in' ? { ...theme, id: `kept-${++nextThemeId}`, origin: 'custom' } : theme;
        },
        owned: options.owned ?? (() => true),
        opened: (theme) => ({ ...theme, overrides: '{"opened":true}' }),
        rebased: (theme, preset) => ({ ...theme, css: `/* ${preset ?? 'none'} */` }),
      },
      themeStudio: options.themeStudio,
      assistant: {
        languageModel: () => languageModel as never,
        agents: () =>
          options.agentRuns
            ? ({ run: async (request: unknown) => (options.agentRuns!.push(request), { text: 'Done.' }) } as never)
            : undefined,
      },
      chats: {
        home: () => 'root',
        about: async (templateId) => {
          chatLoads.push(templateId);
          return { chats: [{ id: `chat-${templateId}`, name: 'Chat 1' }], latest: [] };
        },
        messages: async () => [],
        start: async (templateId, name) => ({ id: `new-${templateId}`, name }),
        append: async () => {},
        clear: async () => {},
        delete: async () => {},
      },
      validation: () => ({}) as never,
      models: () => [],
      currentSpace: () => null,
      showInSlot: (slot, viewId) => void shown.push(`${slot}:${viewId}`),
      ...(options.library ? { library: options.library } : {}),
      ...(options.forkView ? { forkView: (id: string) => options.forkView!(id, made) } : {}),
      platform: { listen: () => () => {}, now: () => options.now ?? 0, randomId: () => 'abcdefgh' },
      toasts: {
        info: (m) => told.push(m),
        success: (m) => told.push(m),
        warning: (m) => told.push(`warning: ${m}`),
        error: (m) => told.push(`error: ${m}`),
      },
      firstScreen: { open: firstScreenOpen },
    };

    let session!: EditorSession;
    disposers.push(reactivity.root(() => void (session = createEditorSession(host, reactivity))));

    /** An edit as every editing path makes one: a snapshot for undo, then the change. */
    const editText = (text: string) => {
      session.pushSnapshot();
      edit.update(template(untrack(edit.template).id!, text));
    };
    return {
      session,
      edit,
      screen,
      setScreen,
      told,
      chatLoads,
      saved,
      asked,
      made,
      shown,
      versions,
      previews,
      themeSaves,
      putOnScreen,
      probe: () => probe,
      editText,
      setFirstScreenOpen,
      setCurrentThemeId,
    };
  }

  it('makes a view for a slot: drawing what the slot hands over, saved where asked, shown there and edited in place', async () => {
    const { session, made, shown, edit } = mount();
    session.startView({ id: 'flow', label: 'Flows', accepts: { subject: 'record', entity: 'Workflow' } });
    expect(session.pickerOpen()).toBe(true);
    expect(session.pickerAction()).toBe('view');
    expect(session.pickerDefaultName()).toBe('Flows view');

    await session.confirmPicker('Flowchart', 'flow-arrow', 'space');

    expect(session.pickerOpen()).toBe(false);
    expect(made).toHaveLength(1);
    expect(made[0].meta).toMatchObject({
      name: 'Flowchart',
      role: 'view',
      draws: [{ subject: 'record', entity: 'Workflow' }],
    });
    expect(made[0]._fromSpace).toBeTruthy();
    expect(shown).toEqual([`flow:${made[0].id}`]);
    expect(edit.target()).toMatchObject({ kind: 'view', id: made[0].id });
    expect(session.isEditingTemplate()).toBe(true);
  });

  it('edits a stored view where it is drawn, and refuses one there is not', async () => {
    const { session, made, edit } = mount();
    session.startView({ id: 'flow', label: 'Flows', accepts: { subject: 'space' } });
    await session.confirmPicker('Map', 'map', 'space');
    edit.leave();
    expect(edit.target()).toMatchObject({ kind: 'screen' });

    expect(await session.editView(made[0].id!)).toBe(true);
    expect(edit.target()).toMatchObject({ kind: 'view', id: made[0].id });
    expect(session.isEditingTemplate()).toBe(true);
    expect(await session.editView('no-such-view')).toBe(false);
  });

  it('copies a built-in page into the space first, and edits the copy', async () => {
    const forked: string[] = [];
    const { session, edit, made } = mount({
      forkView: async (id, stored) => {
        forked.push(id);
        stored.push({ ...template('flow-yours'), meta: { name: 'Flow', description: '', icon: 'cube', role: 'view' } });
        return 'flow-yours';
      },
    });
    expect(await session.editView('slot:flow')).toBe(true);
    expect(forked).toEqual(['slot:flow']);
    expect(edit.target()).toMatchObject({ kind: 'view', id: 'flow-yours' });
    expect(session.isEditingTemplate()).toBe(true);
    // Once the space has the copy, the page is the copy: editing it again forks nothing.
    edit.leave();
    expect(await session.editView('flow-yours')).toBe(true);
    expect(forked).toEqual(['slot:flow']);
    expect(made).toHaveLength(1);
  });

  it('opens nothing for a built-in page the host will not copy', async () => {
    const { session, edit } = mount({ forkView: async () => null });
    expect(await session.editView('slot:flow')).toBe(false);
    expect(edit.target()).toMatchObject({ kind: 'screen' });
    expect(session.isEditingTemplate()).toBe(false);
  });

  it('lists the versions of a view being edited, and puts one back as one undoable, saved step', async () => {
    const { session, made, edit, versions, saved } = mount();
    session.startView({ id: 'flow', label: 'Flows', accepts: { subject: 'space' } });
    await session.confirmPicker('Map', 'map', 'space');
    const id = made[0].id!;
    expect(session.isEditingView()).toBe(true);
    // A view as the editor holds it: the same record, with its role.
    const asView = (text: string, of: string): TemplateSchema => ({
      ...template(of, text),
      meta: { name: of, description: '', icon: 'cube', role: 'view' },
    });
    const old: TemplateVersionEntry = {
      id: 'v1',
      version: 1,
      schema: asView('older', 'other'),
      author: 'did:a',
      at: 1,
    };
    versions[id] = [old];
    expect(await session.viewVersions()).toEqual([old]);

    session.pushSnapshot();
    edit.update(asView('changed', id));
    const savedBefore = saved.length;
    await session.restoreVersion(old);

    // The record stays the one being edited, the content is the version's, and it was saved.
    expect(edit.template().id).toBe(id);
    expect(textOf(edit.template())).toBe('older');
    expect(saved.length).toBe(savedBefore + 1);
    await session.undo();
    expect(textOf(edit.template())).toBe('changed');
  });

  it('has no versions to list when the template edited is not a view', async () => {
    const { session } = mount();
    expect(session.isEditingView()).toBe(false);
    expect(await session.viewVersions()).toEqual([]);
  });

  it('hands a page’s edit to the backend’s agent, and keeps a view’s for its own loop', async () => {
    const agentRuns: unknown[] = [];
    const { session, made } = mount({ agentRuns });
    session.enterTemplateEditing();
    await session.sendMessage('Make the header blue');
    expect(agentRuns).toHaveLength(1);

    session.startView({ id: 'flow', label: 'Flows', accepts: { subject: 'space' } });
    await session.confirmPicker('Map', 'map', 'space');
    expect(await session.editView(made[0].id!)).toBe(true);
    await session.sendMessage('Change the heading');
    // Not handed over: a backend's released tools can be older than view slots.
    expect(agentRuns).toHaveLength(1);
  });

  it('offers the chat the person’s library beside the template, and keeps a part of it', async () => {
    const kept: TemplateSchema[] = [];
    const offered: string[][] = [];
    let call = 0;
    const { session } = mount({
      converse: async (request) => {
        offered.push((request.tools ?? []).map((t) => t.name));
        call++;
        // n2: the model's name for the text under the root.
        if (call === 1)
          return {
            text: '',
            calls: [{ id: 'k', name: 'keep_part', arguments: { node: 'n2', name: 'Greeting' } }],
            finish: 'tool_calls',
          };
        return { text: 'Kept it.', calls: [], finish: 'done' };
      },
      library: () => ({
        keepPart: (part) => (kept.push(part), Promise.resolve('part-1')),
        find: () => Promise.resolve([]),
        readPart: () => Promise.resolve(undefined),
      }),
    });
    session.enterTemplateEditing();
    await session.sendMessage('Keep the greeting so I can use it elsewhere');
    await flush();
    // The part tools only: what is kept of a space is the space assistant's.
    expect(offered[0]).toEqual(expect.arrayContaining(['keep_part', 'use_part', 'find_building_blocks']));
    expect(offered[0]).not.toContain('keep_in_library');
    expect(offered[0]).not.toContain('use_kept');
    expect(kept).toHaveLength(1);
    expect(kept[0]!.meta).toMatchObject({ name: 'Greeting', role: 'part' });
    expect(kept[0]!.type).toBe('we-text');
  });

  it('opens a session on the template on screen and docks the chat; a built-in offers its fork instead', () => {
    const own = mount();
    expect(own.session.enterTemplateEditing()).toBe(true);
    expect(own.session.isEditingTemplate()).toBe(true);
    expect(own.session.aiDockEdge()).toBe('right');
    expect(own.session.codeDockEdge()).toBeNull();

    const builtIn = mount({ screen: template('default') });
    expect(builtIn.session.enterTemplateEditing()).toBe(false);
    expect(builtIn.session.isEditingTemplate()).toBe(false);
    expect(builtIn.session.pickerOpen()).toBe(true);
    expect(builtIn.session.pickerAction()).toBe('fork');
    expect(builtIn.session.pickerDefaultName()).toBe('default (copy)');
  });

  it('keeps the session and its chats through edits, and ends it when another template is put on screen', async () => {
    const { session, screen, setScreen, chatLoads, editText } = mount();
    await flush();
    expect(chatLoads).toEqual(['mine']);
    session.enterTemplateEditing();

    editText('One');
    editText('Two');
    await flush();
    expect(textOf(screen())).toBe('Two');
    expect(session.isEditingTemplate()).toBe(true);
    expect(chatLoads).toEqual(['mine']);

    setScreen(template('other'));
    await flush();
    expect(session.isEditingTemplate()).toBe(false);
    expect(session.aiDockEdge()).toBeNull();
    expect(chatLoads).toEqual(['mine', 'other']);
  });

  it('undoes and redoes template and theme edits in the order they were made, saving each step', async () => {
    const { session, screen, saved, themeSaves, editText } = mount();
    editText('One');
    session.startEditing('mine-theme');
    session.updateEditingMeta({ name: 'After' });
    await session.saveEditingTheme();
    editText('Two');
    expect(session.canUndo()).toBe(true);

    await session.undo();
    expect(textOf(screen())).toBe('One');
    await session.undo();
    expect(session.editingTheme()?.name).toBe('Mine');
    await session.undo();
    expect(textOf(screen())).toBe('Hello');
    expect(session.canUndo()).toBe(false);
    expect(saved).toEqual(['One', 'Hello']);

    await session.redo();
    expect(textOf(screen())).toBe('One');
    await session.redo();
    expect(session.editingTheme()?.name).toBe('After');
    await session.redo();
    expect(textOf(screen())).toBe('Two');
    expect(session.canRedo()).toBe(false);
    // The theme's own save, then each step put back and saved.
    expect(themeSaves).toEqual(['After', 'Mine', 'After']);
  });

  it('makes a run of theme edits between two saves one step, and starts the theme history again with a new draft', async () => {
    const { session } = mount();
    session.startEditing('mine-theme');
    session.updateEditingCss('.a {}');
    session.updateEditingMeta({ name: 'Renamed' });
    session.updateEditingOverrides({ hue: 10 });
    await session.saveEditingTheme();
    expect(session.canUndo()).toBe(true);
    await session.undo();
    expect(session.editingTheme()?.name).toBe('Mine');
    expect(session.editingTheme()?.css).toBeUndefined();
    expect(session.canUndo()).toBe(false);

    session.updateEditingCss('.b {}');
    await session.saveEditingTheme();
    expect(session.canUndo()).toBe(true);
    session.startEditing('other-theme');
    expect(session.canUndo()).toBe(false);
    expect(session.canRedo()).toBe(false);
  });

  it('keeps each template’s history apart, and a theme entry survives the session going back to the same template', async () => {
    const { session, edit, editText } = mount();
    editText('One');
    session.startEditing('mine-theme');
    session.updateEditingCss('.a {}');
    await session.saveEditingTheme();

    // Back to the template on screen, which it already was: the same history, theme entry and all.
    edit.leave();
    session.exitTemplateEditing();
    // Undoing the theme entry (the newest) leaves the template one.
    await session.undo();
    expect(session.canUndo()).toBe(true);

    // Another template's history is its own, and coming back finds this one's template entries.
    edit.enterApp(template('app'));
    expect(session.canUndo()).toBe(false);
    edit.leave();
    expect(session.canUndo()).toBe(true);
    await session.undo();
    expect(session.canUndo()).toBe(false);
  });

  it('records no undo for a theme others edit too, and says why on the button', async () => {
    const { session } = mount({ owned: (id) => id !== 'mine-theme' });
    session.startEditing('mine-theme');
    session.updateEditingCss('.a {}');
    await session.saveEditingTheme();
    expect(session.canUndo()).toBe(false);
    expect(session.undoHint()).toMatch(/others edit it too/);
  });

  it('starts the template history again when someone else’s version of it arrives', async () => {
    const { session, editText, probe } = mount();
    session.enterTemplateEditing();
    editText('One');
    session.startEditing('mine-theme');
    session.updateEditingCss('.a {}');
    await session.saveEditingTheme();
    expect(probe().editing(template('mine'))).toBe(true);
    expect(probe().editing(template('other'))).toBe(false);

    probe().replaced(template('mine'));
    // The theme entry stays; the template one went.
    expect(session.canUndo()).toBe(true);
    await session.undo();
    expect(session.canUndo()).toBe(false);
  });

  it('numbers and dates its own chat, whatever another editor in the process has said', () => {
    const first = mount({ now: Date.UTC(2026, 0, 2) });
    first.session.onSchemaEdit('{ not json');
    first.session.onSchemaEdit('{ not json either');
    const second = mount({ now: Date.UTC(2026, 5, 7) });
    second.session.onSchemaEdit('{ not json');

    const [said] = second.session.messages().slice(-1);
    // Counted from the start of its own chat, not from where the first editor's had got to.
    expect(said.id).toBe(first.session.messages().at(-2)?.id);
    expect(said.createdAt).toBe('2026-06-07T00:00:00.000Z');
    expect(first.session.messages().at(-1)?.createdAt).toBe('2026-01-02T00:00:00.000Z');
  });

  it('applies the code panel’s JSON and saves it, and says so when it does not parse', async () => {
    const { session, screen, saved } = mount();
    session.onSchemaEdit('{ not json');
    expect(textOf(screen())).toBe('Hello');
    expect(session.messages().at(-1)?.content).toMatch(/Invalid JSON/);

    session.onSchemaEdit(JSON.stringify({ ...template('ignored', 'Typed'), id: 'ignored' }));
    await flush();
    expect(textOf(screen())).toBe('Typed');
    // The panel does not get to change which template this is.
    expect(screen().id).toBe('mine');
    expect(saved).toEqual(['Typed']);
    expect(session.canUndo()).toBe(true);
  });

  it('asks the node about its model only once the first screen is up', async () => {
    const { session, asked, setFirstScreenOpen } = mount({ firstScreenOpen: false });
    await flush();
    expect(asked).toEqual([]);
    expect(session.assistantAvailable()).toBe(false);

    setFirstScreenOpen(true);
    await flush();
    expect(asked).toEqual(['available']);
    expect(session.assistantAvailable()).toBe(true);
    expect(session.assistantStatus()?.model).toBe('small');
  });

  it('ends a theme session when another theme is put on screen, and toggles on what is visible', () => {
    const { session, setCurrentThemeId, previews } = mount();
    session.enterThemeEditing();
    expect(session.isEditingTheme()).toBe(true);
    expect(session.themeDockEdge()).toBe('right');

    session.toggleThemeEditing();
    expect(session.isEditingTheme()).toBe(false);
    session.toggleThemeEditing();
    expect(session.themeDockEdge()).toBe('right');

    setCurrentThemeId('another');
    expect(session.isEditingTheme()).toBe(false);
    expect(session.themeDockEdge()).toBeNull();
    // Each draft worn while it was edited, and the saved theme put back each time a session ended.
    expect(previews).toEqual(['Mine', null, 'Mine', null]);
  });

  it('opens theme editing as the studio where the host prefers it, and as the panel where it does not', () => {
    const [studio, setStudio] = reactivity.signal(true);
    const { session, previews } = mount({ themeStudio: studio });
    session.enterThemeEditing();
    expect(session.themeStudioOpen()).toBe(true);
    expect(session.themePanelOpen()).toBe(false);
    expect(session.themeDockEdge()).toBeNull();

    // One editor in two forms: toggling puts the studio away and ends the session, saved theme back.
    session.toggleThemeEditing();
    expect(session.isEditingTheme()).toBe(false);
    expect(session.themeStudioOpen()).toBe(false);
    expect(previews).toEqual(['Mine', null]);

    // Another app in use: the same request docks the panel.
    setStudio(false);
    session.enterThemeEditing();
    expect(session.themeStudioOpen()).toBe(false);
    expect(session.themeDockEdge()).toBe('right');
  });

  it('opens the studio on a named theme afresh, keeps a draft it has, and is down whenever no draft is', () => {
    const { session, setCurrentThemeId } = mount();
    session.openThemeStudio();
    session.updateEditingMeta({ name: 'Typed' });
    session.openThemeStudio();
    expect(session.editingTheme()).toMatchObject({ id: 'mine-theme', name: 'Typed' });
    expect(session.themeStudioOpen()).toBe(true);

    session.openThemeStudio('other-theme');
    expect(session.editingTheme()).toMatchObject({ id: 'other-theme', name: 'Other', isDirty: false });

    // Another theme on screen ends the session, and the studio goes with it.
    setCurrentThemeId('another');
    expect(session.themeStudioOpen()).toBe(false);
  });

  it('opens the theme editor on a named theme afresh, and otherwise keeps the draft it has', () => {
    const { session } = mount();
    session.enterThemeEditing();
    session.updateEditingMeta({ name: 'Typed' });
    session.enterThemeEditing();
    expect(session.editingTheme()).toMatchObject({ id: 'mine-theme', name: 'Typed', isDirty: true });

    session.enterThemeEditing('other-theme');
    expect(session.editingTheme()).toMatchObject({ id: 'other-theme', name: 'Other', isDirty: false });
    expect(session.themePanelOpen()).toBe(true);
  });

  it('edits a draft opened as the host draws it, worn at every change, and puts the saved theme back when it ends', () => {
    const { session, previews } = mount();
    session.startEditing('mine-theme');
    expect(session.editingTheme()).toMatchObject({ id: 'mine-theme', overrides: '{"opened":true}', isDirty: false });
    session.updateEditingCss('.x { color: red; }');
    session.updateEditingMeta({ name: 'Renamed' });
    session.changeBasePreset('retro');
    expect(session.editingTheme()).toMatchObject({ css: '/* retro */', name: 'Renamed', isDirty: true });
    session.cancelEditing();
    expect(session.editingTheme()).toBeNull();
    expect(previews).toEqual(['Mine', 'Mine', 'Renamed', 'Renamed', null]);
  });

  it('keeps a built-in’s draft as a new theme, edits that from then on, and puts it on screen without ending the session', async () => {
    const { session, putOnScreen } = mount();
    session.enterThemeEditing('dark');
    session.updateEditingMeta({ name: 'My dark' });
    const saved = await session.saveEditingTheme();
    expect(saved?.id).toBe('kept-1');
    expect(session.editingTheme()).toMatchObject({ id: 'kept-1', name: 'My dark', isDirty: false });
    expect(putOnScreen).toEqual(['kept-1']);
    expect(session.isEditingTheme()).toBe(true);
  });

  it('wakes the theme panel for every request to show a role, the same one twice included', () => {
    const { session } = mount();
    const seen: string[] = [];
    disposers.push(reactivity.root(() => reactivity.effect(() => void seen.push(session.focusedRole()))));
    session.focusRole('surface');
    session.focusRole('surface');
    expect(seen).toEqual(['', 'surface', 'surface']);
  });

  it('closes the other panels when visual mode is chosen, and shows the properties panel there', () => {
    const { session } = mount();
    session.enterTemplateEditing();
    session.openCodePanel();
    expect(session.codeDockEdge()).toBe('right');

    session.setContentMode('visual');
    expect(session.aiDockEdge()).toBeNull();
    expect(session.codeDockEdge()).toBeNull();
    expect(session.visualDockEdge()).toBe('right');
    session.toggleVisualPanel();
    expect(session.visualDockEdge()).toBeNull();
  });
});
