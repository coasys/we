/**
 * WE's implementation of the editing session's host (`EditorSessionHost`, `@we/editor/session`), from
 * the stores of one composition.
 *
 * `composeStores` builds one per composition and makes the session over it, so two compositions in
 * one process — two windows' worth of stores, or two tests — each have their own session, listen for
 * their own keys and hear only their own template store's live sync.
 */
import type { EditorSessionHost, EditTargetPort, ThemeLibraryPort } from '@we/editor/session';
import { operationCatalog, Template } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import {
  buildValidationContext,
  contextData,
  mergeNameSources,
  slotOfViewId,
  slotParam,
  withEntities,
  withNames,
  withOperations,
} from '@we/schema-shared';

import { liveHostNames, spaceTypeNames } from './bundles/hostNames';
import { datasetOfHandle } from './datasetIdentity';
import { appendMessage, chatMessages, chatsAbout, clearChat, deleteChat, startChat } from './editorChats';
import type { FirstScreen } from './firstScreen';
import type { PlatformPort } from './platform/port';
import { moduleRegistry } from './registries/moduleRegistry';
import type { DatasetStore } from './stores/DatasetStore';
import type { RouteStore } from './stores/RouteStore';
import type { SessionStore } from './stores/SessionStore';
import type { ShapeStore } from './stores/ShapeStore';
import { forkBlocked, type ForkViewDeps, forkViewIntoSpace, resolveView } from './stores/space/forkView';
import type { TemplateStore } from './stores/TemplateStore';
import type { Toasts } from './toasts';

// Base validation context built once from the static generated context data.
// The models a space adds are merged in reactively, per session.
const baseValidationCtx = buildValidationContext(contextData);

/** The template store as the session reads it: the template on screen, the catalogue, and saving. */
export type SessionTemplates = Pick<
  TemplateStore,
  | 'currentTemplate'
  | 'switcherGroups'
  | 'updateTemplate'
  | 'switchTemplate'
  | 'persistCurrentTemplate'
  | 'publishToSpace'
  | 'operationLoading'
  | 'installFromMarketplace'
  | 'deleteMarketplaceTemplate'
  | 'publishToMarketplace'
  | 'allTemplates'
  | 'appTemplate'
  | 'appTemplateId'
  | 'setAppTemplate'
  | 'isBuiltInTemplateId'
  | 'getTemplateRecord'
  | 'saveTemplateAs'
  | 'storedAt'
  | 'writtenElsewhere'
  | 'provideEditingProbe'
>;

export interface EditorSessionHostDeps {
  reactivity: Pick<ReactivityPort, 'memo'>;
  /** The window's keys: undo and redo while editing, and the chord that opens the editor. */
  platform: Pick<PlatformPort, 'listen' | 'now' | 'randomId'>;
  toasts: Toasts;
  /** Model reads wait for it: nobody can have opened the chat before the first screen is up. */
  firstScreen: Pick<FirstScreen, 'open'>;
  sessionStore: Pick<SessionStore, 'backendPorts'>;
  datasetStore: Pick<DatasetStore, 'currentDataset' | 'currentDatasetEntities' | 'rootDataset' | 'datasets'>;
  /**
   * What the space's rules allow, asked before a change is offered (`policyStore.may`). Built after
   * this host, so it is reached through a function rather than held.
   */
  policy?: () => { may(datasetId: string, action: string, record?: Record<string, unknown> | null): Promise<boolean> };
  shapeStore: Pick<ShapeStore, 'spaceDefined'>;
  templateStore: SessionTemplates;
  /** Where a view made for a slot is shown, for the reader who made it. */
  routeStore?: Pick<RouteStore, 'setParam'>;
  /** What an editing session asks of the themes — the theme store's (`createThemeStore`). */
  themes: ThemeLibraryPort;
  /** What the session edits. Composed beside it rather than inside it, because the editor's host adapter reads it too. */
  editTarget: EditTargetPort;
  /** The person's library, for the chat's part tools. Built after this host, so reached through a function. */
  library?: EditorSessionHost['library'];
  /** What copying a built-in page into the space reads and writes. Built after this host, so reached through a function. */
  fork?: () => ForkViewDeps;
}

export function editorSessionHost(deps: EditorSessionHostDeps): EditorSessionHost {
  const {
    reactivity,
    platform,
    toasts,
    firstScreen,
    sessionStore,
    datasetStore,
    shapeStore,
    templateStore,
    routeStore,
  } = deps;

  /*
    The models a template edited here may query: WE's own and the modules', plus what the space on
    screen adds — the models other apps synced into it, and the ones its community defined.

    It used to *replace* the WE names with the dataset's, on the belief that the dataset's list was
    its full manifest. It is not: `currentDatasetEntities` is the foreign models only, since WE's own
    are filtered out as native. So in any space holding one synced or community-defined model, every
    `$query` on a `TaskBlock` read as an unknown model — and in a space with none, a query on the
    community's own `Sighting` did, which is the case a validator is most needed for.
  */
  const validation = reactivity.memo(() => {
    const foreign = datasetStore.currentDatasetEntities().map((m) => m.name);
    const shapes = shapeStore.spaceDefined();
    /*
      And what each name means here, which an edit's `meta.requires` lists are filled from: the space's
      own types at their stored IRIs, and the operations registered since the context was generated (an
      installed app's own) under their declarers' namespaces.
    */
    const names = mergeNameSources(
      liveHostNames((id) => moduleRegistry.has(id)),
      spaceTypeNames(shapes),
    );
    return withOperations(
      withNames(withEntities(baseValidationCtx, [...foreign, ...shapes.map((s) => s.name)]), names),
      operationCatalog(),
    );
  });

  /** The root dataset's handle, where the agent's chats are kept. */
  const chatsAt = () => {
    const handle = datasetStore.rootDataset()?.handle;
    if (!handle) throw new Error('There is nowhere to keep chats yet');
    return handle;
  };

  /*
    The template store as the session's template port: the store's own members, read through each
    time so its getters stay live, and the live-sync probe registered for as long as the session
    asks — the template store tells it a version saved elsewhere has been put in place of the one it
    edits.
  */
  const onReplacedUnderSession: EditorSessionHost['template']['onReplacedUnderSession'] = (probe) => {
    templateStore.provideEditingProbe({ isEditing: probe.editing, replaced: probe.replaced });
    return () => templateStore.provideEditingProbe({ isEditing: () => false, replaced: () => {} });
  };
  /** A template in a space is judged by the space's rules; one in the person's library is theirs. */
  const mayEdit = async (schema: Parameters<TemplateStore['storedAt']>[0]): Promise<boolean> => {
    const stored = templateStore.storedAt(schema);
    const policy = deps.policy?.();
    if (!stored || !policy) return true;
    const ds = datasetOfHandle(datasetStore.datasets(), stored.dataset);
    if (!ds) return true;
    const record = (await Template.findOne(stored.dataset as never, { where: { id: stored.recordId } }).catch(
      () => null,
    )) as Record<string, unknown> | null;
    return policy.may(ds.id, 'Template.edit', record);
  };
  const template = new Proxy(templateStore, {
    get(target, key, receiver) {
      if (key === 'onReplacedUnderSession') return onReplacedUnderSession;
      if (key === 'mayEdit') return mayEdit;
      return Reflect.get(target, key, receiver) as unknown;
    },
  }) as unknown as EditorSessionHost['template'];

  return {
    target: deps.editTarget,
    template,
    theme: deps.themes,
    /*
      Theme editing opens full screen in WE's own app — the one with no app bundle, the same answer
      that puts Settings in WE's panel (see `wireHost`). An app of its own keeps the side panel.
    */
    themeStudio: () => !templateStore.appTemplate().source?.bundle,
    /*
      Asked of the node rather than read off the agent. This used to be "the agent pasted an
      Anthropic key", which made the editor the one AI surface that ignored the models its node runs —
      and handed a secret to the browser to send from there.
    */
    assistant: {
      languageModel: () => sessionStore.backendPorts()?.languageModel,
      agents: () => sessionStore.backendPorts()?.agents,
    },
    /*
      The chats are `CollectionBlock`s of kind `chat` in the root dataset, their messages
      `TextBlock`s — see `editorChats.ts`.
    */
    chats: {
      home: () => (datasetStore.rootDataset()?.handle ? datasetStore.rootDataset() : undefined),
      about: (templateId) => chatsAbout(chatsAt(), templateId),
      messages: (chatId) => chatMessages(chatsAt(), chatId),
      start: (templateId, name) => startChat(chatsAt(), templateId, name),
      append: async (chatId, message) => void (await appendMessage(chatsAt(), chatId, message)),
      clear: (chatId) => clearChat(chatsAt(), chatId),
      delete: (chatId) => deleteChat(chatsAt(), chatId),
    },
    validation,
    models: () => datasetStore.currentDatasetEntities(),
    currentSpace: () => datasetStore.currentDataset(),
    // A reader's choice for a view slot is the address's `view-<slot>` — see `viewSlots.ts`.
    ...(routeStore
      ? { showInSlot: (slot: string, viewId: string) => routeStore.setParam(slotParam(slot), viewId) }
      : {}),
    platform: {
      listen: (type, listener, options) => platform.listen(type, listener, options),
      now: () => platform.now(),
      randomId: () => platform.randomId(),
    },
    toasts,
    firstScreen,
    ...(deps.library ? { library: deps.library } : {}),
    ...(deps.fork
      ? {
          forkView: async (id: string) => {
            const fork = deps.fork!();
            if (!resolveView(fork.space, id)) return null;
            const why = forkBlocked(fork, id);
            if (why) {
              toasts.error(why);
              return null;
            }
            const copy = await forkViewIntoSpace(fork, id);
            // A slot's page stays as it is for everyone; its copy is shown in the slot for this reader,
            // where the page was, so it is seen and edited there.
            const slot = slotOfViewId(id);
            if (copy && slot && routeStore) routeStore.setParam(slotParam(slot), copy);
            return copy;
          },
        }
      : {}),
  };
}
