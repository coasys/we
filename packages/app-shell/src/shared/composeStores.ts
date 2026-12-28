/**
 * Where the host's stores are composed, and the post-unlock boot sequence.
 *
 * **Composition.** Every app-lifetime store is built here, once, with the ports it runs on (the
 * reactivity port, and the platform the app supplied) and the stores it reads passed in as
 * arguments, in an order that is the dependency graph: nothing is built before what it reads. An
 * upward dependency — a store that needs one built after it — is lent later through a method
 * (`appearance.provideSpaceAppearance`, `appStore.provideInstalledModules`), never by reordering.
 * The store lending returns what it lends (`createSpaceStore`'s `lends`), and every hand-over — with
 * every registration a store needs in a registry below them all — is made by {@link wireHost} once
 * the stores are built, rather than inside a builder, so the bindings are visible in one place. A
 * composed store's own parts still lend each other inside it; those are not between stores.
 *
 * Neutral, so that every host composes the same graph the same way: the Solid app calls it from
 * `BootController` with Solid's port and its module-level host state, and a host on another engine,
 * or a test with none, calls it with its own. What comes back is the registry; how components reach
 * it is the host's binding.
 *
 * **Boot.** Loading user data spans several stores (system datasets, the dataset list, spaces, the
 * own profile), so no single store can own it without becoming a hub again. {@link startBoot}
 * composes the sequence and registers it with SessionStore — which runs it on boot when the agent is
 * already unlocked, and again after login().
 */
import { displayName, manifestEntries, trace } from '@we/backend-shared';
import { createEditorSession } from '@we/editor/session';
import { bindPredictions, createPredictions } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { DictationUnavailable, startDictation } from '@we/module-transcribe';
import type { ReactivityPort } from '@we/reactivity';
import { mergeNameSources, sameTemplateContent } from '@we/schema-shared';

import { assistantTraceAvailable, createAssistantTrace } from './assistant/assistantTrace';
import { assistantPointTargets, assistantScreenActions, type LayoutEditing } from './assistant/screenActions';
import type { BackendConnector } from './backend/types';
import { liveHostNames, spaceFlowNames, spaceTypeNames } from './bundles/hostNames';
import { spaceFactsOf } from './bundles/spaceFacts';
import { createAppClocks, provideAppClocks } from './clocks';
import type { Credential } from './credential';
import { editorSessionHost } from './editorSessionHost';
import { createFileTable, isFileToken } from './fileTable';
import type { FirstScreen } from './firstScreen';
import { consumeGuestBootTarget } from './guestLink';
import { createOperations } from './invokeOperation';
import { createLeaveGuards } from './leaveGuards';
import { createLibrary } from './library/library';
import type { LiveTemplates } from './liveTemplate';
import type { PlatformPort } from './platform/port';
import type { PlatformAdapter } from './platform/types';
import { recordView } from './recordNavigation';
import { exampleSummaries, loadExamples } from './registries/examples';
import { moduleRegistry } from './registries/moduleRegistry';
import { catalogParts } from './registries/partCatalog';
import { decideSafeMode } from './safeMode';
import { getSeed } from './seedRegistry';
import { isSpaceSelf, relationId } from './spaceSync';
import { createAccountStore } from './stores/AccountStore';
import { activityOffered, createActivityStore } from './stores/ActivityStore';
import { createAppearance } from './stores/appearance';
import { createAppStore } from './stores/AppStore';
import { assistantOffered, createAssistantStore } from './stores/AssistantStore';
import { createBundleStore } from './stores/BundleStore';
import { createChatStore } from './stores/ChatStore';
import { createClockStore } from './stores/ClockStore';
import { createDatasetStore } from './stores/DatasetStore';
import { createDeviceStore } from './stores/DeviceStore';
import { createEditorStore } from './stores/EditorStore';
import { createEditTarget } from './stores/editTarget';
import { createGuardianStore } from './stores/GuardianStore';
import { createHistoryStore } from './stores/HistoryStore';
import { createHostStore } from './stores/HostStore';
import { createIdentityStore } from './stores/IdentityStore';
import { createInterpretationStore } from './stores/InterpretationStore';
import { createLayoutStore, type LayoutHostState } from './stores/LayoutStore';
import { createMessagesStore, messagesOffered } from './stores/MessagesStore';
import { createModelAdminStore } from './stores/ModelAdminStore';
import { createPeopleStore } from './stores/PeopleStore';
import { waivedErrors } from './stores/policy/context';
import { createPolicyStore, type SpaceAdministration } from './stores/PolicyStore';
import { createPresenceStore } from './stores/PresenceStore';
import { createProfileStore } from './stores/ProfileStore';
import { createHostPrompts } from './stores/prompts';
import { createRecordStore } from './stores/RecordStore';
import { createRouteStore } from './stores/RouteStore';
import { createRuntimeStore } from './stores/RuntimeStore';
import { createSessionStore } from './stores/SessionStore';
import { createShapeStore } from './stores/ShapeStore';
import { settingsPageSpace } from './stores/shell/views';
import { createShellStore } from './stores/ShellStore';
import { createSpaceStore, type SpaceHostState } from './stores/SpaceStore';
import type { StoreRegistry } from './stores/storeRegistry';
import { createTemplateStore } from './stores/TemplateStore';
import { createThemeParts, createThemeStore } from './stores/ThemeStore';
import { createWorkflowWatches } from './stores/workflow/watches';
import { createWorkflowStore } from './stores/WorkflowStore';
import { holdFailuresWhile, type Toasts } from './toasts';
import { wireHost } from './wireHost';
import { stepNeeds } from './workflowViews';

/** What a host hands the composition: its ports, and its one copy of each piece of host state. */
export interface StoreCompositionDeps {
  reactivity: ReactivityPort;
  platform: PlatformAdapter;
  backend: BackendConnector;
  toasts: Toasts;
  /** The host's first-screen gate — see `shared/firstScreen.ts`. */
  firstScreen: FirstScreen;
  /** The host's password field state — see `shared/credential.ts`. */
  credential: Credential;
  /** Separate host-only SMTP credential, never shared with sign-in. */
  smtpCredential?: Credential;
  /** How the host holds a live template document — see `shared/liveTemplate.ts`. */
  liveTemplates: LiveTemplates;
  /** What the layout store reads of the page: whether a cover asks for the whole window. */
  layoutHost: LayoutHostState;
  /** The signal order and task workflow the space store writes. */
  spaceHost: SpaceHostState;
}

/**
 * Build every store, in dependency order, and register the boot sequence. Call it inside the
 * host's root, once: the stores' effects belong to whatever owner is running.
 */
export function composeStores(deps: StoreCompositionDeps): StoreRegistry {
  const { reactivity, platform, backend, firstScreen, credential, liveTemplates } = deps;

  /*
    Depends on nothing: this composition's declared-operation runner — its queues, its speculations
    and the predictions they draw — so nothing pending in one composition is drawn, or waited on, in
    another. The entity stand-ins draw these predictions for as long as the composition lasts. The
    files a person picked are held beside it, and every invocation's args are prepared from them, so
    a file reaches an operation the same way whoever invoked it. Who every invocation runs as is read
    here, once, from the session made below: the key this device signs with, and every DID that is
    the person speaking from it — so no caller passes it, and none can pass a different one.
  */
  const predictions = createPredictions();
  const files = createFileTable(platform);
  reactivity.onCleanup(() => files.clear());
  /*
    An operation needing agreement opens a run through the space's workflow port, and the workflow
    store, made later, lists the workflow again so its runs are watched.
  */
  const operations = createOperations(
    predictions,
    { prepareArgs: files.prepareArgs, landed: files.releaseIn },
    () => ({ did: sessionStore.me()?.did, dids: sessionStore.ownDids() }),
    {
      port: () => sessionStore.backendPorts()?.workflows ?? null,
      opened: () => void workflowStore.refreshWorkflows(),
    },
    () => waivedErrors(sessionStore),
  );
  reactivity.onCleanup(bindPredictions(predictions));
  reactivity.onCleanup(() => predictions.clear());

  // Depends on nothing: the app's address, read by templates, the space store and presence.
  const routeStore = createRouteStore({ reactivity, platform });
  /*
    Depends on nothing but the platform's frames: the app's clocks are one registry, read by
    templates (this store), modules and the globe (lent to both), and gone with the composition.
  */
  const clocks = createAppClocks(platform);
  reactivity.onCleanup(provideAppClocks(clocks));
  reactivity.onCleanup(() => clocks.dispose());
  const clockStore = createClockStore({ reactivity, clocks });
  /*
    Depends on nothing: what every safety prompt is waiting on — a delete, a screen to share, an
    app's consent request, an install, an account's removal — held in one place and handed to each
    store that raises one.
  */
  const prompts = createHostPrompts(reactivity);
  /*
    Depends on nothing: the leave guards the templates hold, asked by the router before it moves
    (`TemplateLayout`) and here before the window closes.

    Window close is the platform's to ask about, and only a browser asks: a cancelled unload there
    raises its own "leave site?" question. A desktop window has no such question to raise — a
    cancelled unload simply refuses to close, with nothing said — so there it is not cancelled at all.
  */
  const leaveGuards = createLeaveGuards();
  if (!platform.isDesktop)
    reactivity.onCleanup(
      platform.listen('beforeunload', (event) => {
        if (!leaveGuards.blocking()) return;
        event.preventDefault();
        // The older half of the same request, which some browsers still read instead.
        event.returnValue = true;
      }),
    );
  const shellStore = createShellStore({ reactivity, platform, prompts });
  /*
    After the shell, whose views it reads: the panels and docks and how they are arranged, the frames
    the app and its lanes declare, the outlets a template draws into, and the window they are laid out
    against — this composition's own, so a second one in the page draws none of them.
  */
  const layoutStore = createLayoutStore({ reactivity, platform, shellStore, host: deps.layoutHost });
  // It routes a chat open to a panel (or the sheet on a narrow window) and needs nothing else.
  const chatStore = createChatStore({ reactivity, platform, layoutStore });
  // Before the session: accounts are directories on disk, readable with no executor running. The
  // boot screen needs them while the session is still locked.
  const accountStore = createAccountStore({ reactivity, platform, prompts });
  // Session → Dataset → Profile is the dependency spine: everything after reads them.
  const sessionStore = createSessionStore({
    reactivity,
    platform,
    backend,
    credential,
    firstScreen,
    accountStore,
    prompts,
  });
  /*
    Every store's toasts, held back while the host's "Add credits to start" screen is up because the
    host needs credits (not when a person opened it from Settings): the host refuses every call then,
    and the screen is the one thing that says so. The refusal raises the screen before the failed
    call's caller can catch it, so a store's failure toast finds it up.
  */
  const toasts = holdFailuresWhile(deps.toasts, () => reactivity.untrack(sessionStore.creditGate)?.required === true);
  // Straight after the session: it reads only the port bundle, and its consent subscription must be
  // live before anything can mount an embedded app that asks for credentials.
  const runtimeStore = createRuntimeStore({
    reactivity,
    toasts,
    platform,
    sessionStore,
    shellStore,
    chatStore,
    prompts,
    credential,
    smtpCredential: deps.smtpCredential,
    // Made below; read only when somebody asks for an upgrade.
    datasets: () => datasetStore.datasets(),
  });
  // Beside it, over the backend's other administration port: the models, and a first run's AI step.
  const modelAdminStore = createModelAdminStore({ reactivity, platform, sessionStore, shellStore });
  // Beside Runtime and for the same reason: they read only the port bundle and the host's custody.
  // Identity before devices, whose changes it opens.
  const identityStore = createIdentityStore({ reactivity, platform, sessionStore });
  const deviceStore = createDeviceStore({
    reactivity,
    toasts,
    sessionStore,
    identityStore,
  });
  const hostStore = createHostStore({ reactivity, platform, sessionStore, identityStore });
  const guardianStore = createGuardianStore({ reactivity, sessionStore });
  const { store: datasetStore, lends: datasetLends } = createDatasetStore({
    reactivity,
    firstScreen,
    toasts,
    sessionStore,
    platform,
  });
  // The space now open is the one whose rule it reads, so after the datasets.
  const peopleStore = createPeopleStore({
    reactivity,
    platform,
    sessionStore,
    spaceId: () => datasetStore.currentDataset()?.id ?? '',
  });
  /*
    After the session and the datasets, which say when a stack is forgotten: undo by key, recorded by
    the operations a template invokes with `{ history }`, and replayed through the same runner.
  */
  const historyStore = createHistoryStore({ reactivity, operations, toasts, datasetStore, sessionStore });
  // The shape adoption rail follows the current dataset, and everything that renders a space may
  // query the entities it registers.
  const shapeStore = createShapeStore({ reactivity, toasts, sessionStore, datasetStore, platform });
  // It offers a form for every model this space carries, which is the list the rail assembles.
  const recordStore = createRecordStore({
    interpretation: () => sessionStore.backendPorts()?.interpretation,
    reactivity,
    toasts,
    sessionStore,
    datasetStore,
    shapeStore,
    operations,
  });
  const { store: profileStore, lends: profileLends } = createProfileStore({
    reactivity,
    firstScreen,
    credential,
    toasts,
    sessionStore,
    modelAdminStore,
    accountStore,
    platform,
  });
  // Answering a described sign-in step needs the account setup and the AI step, which come after the session.
  sessionStore.provideSignInSteps({
    completeAccountSetup: profileStore.completeAccountSetup,
    async choosePicture(picked) {
      // As a we-file-upload answers: a token, or a list of one.
      const token = Array.isArray(picked) ? (picked as unknown[])[0] : picked;
      const file = isFileToken(token) ? files.take(token) : undefined;
      if (file) await profileStore.setPendingAvatar(file as File);
    },
    skipAiSetup: modelAdminStore.skipAiSetup,
  });
  /*
    The template and theme stores read each other, so they are built in three steps rather than two.
    The theme store's library and choice of theme come first: entering an app adopts its look, so the
    template store reads the themes the agent has and sets their default. Then the part both read for
    which template and which theme apply in a space — lent the spaces later, by `wireHost`. Then the
    template store, and after it the rest of the theme store, which reads the app's theme and the
    template on screen. Nothing is lent back between them.
  */
  /*
    Whether this page is in safe mode, decided once and before anything is drawn: the address, the
    tab's memory and the record of a render that never finished are read before the first template
    could run. The theme store's library and the template store are handed the one answer, so they
    cannot disagree, whatever either does before the other is built.
  */
  const safe = decideSafeMode(platform);
  const themeParts = createThemeParts({ reactivity, platform, toasts, sessionStore, datasetStore, safe });
  const appearance = createAppearance({ reactivity, datasetStore });
  /*
    What the names a template may use mean here. The space's own types after the host's: a space cannot
    hold a type under one of WE's names. Only called once a template is saved or the assistant works on
    one, by when the workflow store below is built.
  */
  const namesHere = () =>
    mergeNameSources(
      liveHostNames((id) => moduleRegistry.has(id)),
      spaceTypeNames(shapeStore.spaceDefined()),
      spaceFlowNames(workflowStore.list()),
    );
  const { store: templateStore, appTheme } = createTemplateStore({
    reactivity,
    platform,
    toasts,
    liveTemplates,
    sessionStore,
    datasetStore,
    themes: { allThemes: themeParts.library.allThemes, setDefaultTheme: themeParts.choice.setDefaultTheme },
    appearance,
    routeStore,
    safe,
    prompts,
    names: namesHere,
  });
  const { store: themeStore, editing: themeEditing } = createThemeStore({
    reactivity,
    platform,
    toasts,
    datasetStore,
    predictions,
    parts: themeParts,
    appearance,
    templateStore,
    appTheme,
  });
  /** What the editing session edits — the editor's plumbing, reached by its host adapter. */
  const editTarget = createEditTarget({ reactivity, templateStore });
  /*
    The editing session is the editor package's, over this composition's stores; the editor store is
    the stub of it a template may reach, and what the host's docks read.
  */
  const editorSession = createEditorSession(
    editorSessionHost({
      reactivity,
      platform,
      toasts,
      firstScreen,
      sessionStore,
      datasetStore,
      shapeStore,
      templateStore,
      routeStore,
      themes: themeEditing,
      editTarget,
      // Built below, after the space store it reads; only asked once a person sends a request.
      policy: () => policyStore,
      // Built below, beside the assistant that shares it; only asked once a person sends a request.
      library: () => library,
      // Built below, after the space store it writes; only asked once a built-in page is edited.
      fork: () => ({ space: spaceStore, template: templateStore, policy: policyStore, dataset: datasetStore }),
    }),
    reactivity,
  );
  const editorStore = createEditorStore(editorSession);
  const appStore = createAppStore({ reactivity });
  /*
    Before the space store, for the workflow store's sake: one watch per workflow, which the space's
    task-state workflow (a part of the workflow store the space store builds, below) and the workflow
    store, built after both, each hold — so a workflow the board and the Workflows page both follow is
    watched once.
  */
  const workflowWatches = createWorkflowWatches({ reactivity, sessionStore, datasetStore });
  /*
    The space store builds a part of each of two stores composed after it, because each reads the
    space's own parts and `spaceStore`'s members front it: the task-state workflow, which compiles the
    space's task states, and what the space extracts. They come back beside the store and are handed
    on below, never lent back.
  */
  const [administration, provideAdministration] = reactivity.signal<SpaceAdministration | undefined>(undefined);
  const {
    store: spaceStore,
    lends: spaceLends,
    parts: spaceParts,
  } = createSpaceStore({
    reactivity,
    platform,
    toasts,
    firstScreen,
    host: deps.spaceHost,
    sessionStore,
    datasetStore,
    operations,
    shapeStore,
    recordStore,
    profileStore,
    routeStore,
    templateStore,
    shellStore,
    layoutStore,
    workflowWatches,
    administration,
    admissionNeeded: peopleStore.admissionNeeded,
  });
  /*
    After the space store, whose spaces and space on screen it reads: who administers each space, its
    roles and its rules, and the policy half of the write check. The space store's rows are lent its
    admin answer (`administration`), since it is built first.
  */
  const {
    store: policyStore,
    policyCheck,
    flowCheck,
  } = createPolicyStore({
    reactivity,
    platform,
    toasts,
    sessionStore,
    datasetStore,
    mySpaces: spaceStore.mySpaces,
    currentSpace: spaceStore.currentSpace,
    settingsOpenFor: () => settingsPageSpace(shellStore),
  });
  provideAdministration(policyStore);

  /*
    The space's assistant, after the policy store it asks what the person may change and the space
    store whose space on screen it works in. It runs its replies here, through the node's model.
  */
  /** Make a theme the space's look, or none (`''`): what each member wears then is their own. */
  async function setSpaceTheme(themeId: string): Promise<void> {
    const space = spaceStore.currentSpace();
    const ds = datasetStore.currentDataset();
    const me = sessionStore.me()?.did;
    if (!space || !ds || !me) throw new Error('There is no space open.');
    await operations.invoke(
      'core.setSpaceDefaultTheme',
      { space: space.id, theme: themeId },
      { dataset: ds.handle, invoker: me },
    );
  }

  // The space's own copy only: a built-in or library template is not the space's to change.
  const spaceTemplateRecordId = () => {
    const at = templateStore.storedAt(templateStore.currentTemplate);
    return at && at.dataset === datasetStore.currentDataset()?.handle ? at.recordId : undefined;
  };
  /*
    The space's layout in the editor, for the assistant panel's switch and the assistant: the session
    the rail's layout button opens. Back to preview keeps the session, as its own eye does; only
    `stop` closes it.
  */
  const layoutEditing: LayoutEditing = {
    available: () => !!spaceTemplateRecordId(),
    visual: () => editorSession.isEditingTemplate() && editorSession.contentMode() === 'visual',
    set: (visual) => {
      if (!visual) {
        if (reactivity.untrack(editorSession.isEditingTemplate)) editorSession.setContentMode('preview');
        return true;
      }
      if (!reactivity.untrack(editorSession.isEditingTemplate) && !editorSession.enterTemplateEditing('edit'))
        return false;
      editorSession.setContentMode('visual');
      return true;
    },
    stop: () => editorSession.exitTemplateEditing(),
  };
  // The person's library as the assistants reach it; the workflow store is made below, read only in a reply.
  const library = createLibrary({
    library: () => datasetStore.rootDataset()?.handle ?? null,
    marketplace: () => datasetStore.marketplaceDataset()?.handle ?? null,
    here: () => datasetStore.currentDataset()?.handle ?? null,
    space: () => {
      const facts = spaceFactsOf({
        sessionStore,
        datasetStore,
        spaceStore,
        templateStore,
        themeStore,
        shapeStore,
        workflowStore,
        policyStore,
      });
      if (!facts) return null;
      const view = policyStore.policy();
      return {
        name: facts.name,
        recordTypes: facts.recordTypes,
        workflows: facts.workflows,
        policy: { format: view.format, permissions: view.permissions },
      };
    },
    addRecordTypes: (bundleId, types) => shapeStore.addRecordTypes(bundleId, types),
    keepTheme: async () => {
      const worn = spaceStore.spaceDefaultThemeId() || themeStore.currentThemeId();
      const name = themeStore.allThemes().find((t) => t.id === worn)?.name || 'Kept look';
      return themeStore.createTheme(name, 'paint-bucket', worn, 'personal');
    },
    now: () => Date.now(),
    openPage: (path) => shellStore.openView('marketplace', path),
    examples: { summaries: () => [...exampleSummaries], load: loadExamples },
    // The bundle store is made below; it is asked only in a reply.
    packs: {
      // One this backend cannot hold a space to is not offered.
      list: () => bundleStore.packs().filter((pack) => !pack.cannot),
      add: (id) => bundleStore.addPack(id, datasetStore.currentDataset()?.id ?? ''),
    },
    addMissing: async (starter) => {
      const space = datasetStore.currentDataset()?.id;
      const missing = space ? await spaceStore.missingFromKit(starter, space) : null;
      if (!space || !missing?.records?.length) return [];
      await spaceStore.addKit(starter, space);
      return missing.records;
    },
    features: {
      parts: catalogParts,
      turnOn: async (moduleId) => {
        const dataset = datasetStore.currentDataset();
        if (!dataset || spaceStore.enabledModules().includes(moduleId)) return undefined;
        const name = moduleRegistry.get(moduleId)?.definition.manifest.name ?? moduleId;
        if (!policyStore.canAdministerCurrentSpace())
          return `${name} is turned off in this space, so this draws a note saying so until whoever runs the space turns it on.`;
        await spaceStore.enableModules([moduleId], dataset.id);
        return undefined;
      },
    },
  });
  /*
    What happened across every space, for an app that has Activity. Off it reads and watches nothing,
    whichever deployment this is: the app in use says whether it has one, and silence is no.
  */
  const activityStore = createActivityStore({
    reactivity,
    offered: () => activityOffered(templateStore.appTemplate().meta),
    whenOpen: () => firstScreen.whenOpen(),
    timers: platform.timers,
    now: () => platform.now(),
    spaces: () => {
      if (sessionStore.bootState() === 'login') return [];
      const records = spaceStore.mySpaces();
      return datasetStore.datasets().flatMap((ds) => {
        const space = records.find((record) => isSpaceSelf(record, ds));
        if (!space) return [];
        return [{ id: ds.id, name: space.name, avatar: space.avatar, root: relationId(space.root), handle: ds.handle }];
      });
    },
    ownDataset: () => datasetStore.rootDataset()?.handle,
    ownDids: () => sessionStore.ownDids(),
    mutedDids: () => spaceStore.mutedDids(),
    markRead: (node, space) =>
      operations.invoke('core.markRead', { node, space }, { dataset: datasetStore.rootDataset()?.handle }),
    openRecord: (spaceId, recordId, kind, entity) =>
      spaceStore.navigateToSpace(spaceId, recordView(entity ?? 'CollectionBlock', recordId, kind)),
    workflows: () => sessionStore.backendPorts()?.workflows,
    run: (operation, args, handle) => operations.invoke(operation, args, { dataset: handle }),
    // What the person wants to hear about is kept where their other settings are, in their own dataset.
    agentSettings: () => datasetStore.agentSettings()?.moduleSettings,
    setAgentSetting: (group, key, value) => spaceStore.setAgentModuleSetting(group, key, value),
    setSpaceSetting: (space, group, key, value) =>
      operations.invoke(
        'core.setMyModuleSetting',
        { space, group, key, ...(value === undefined ? {} : { value }) },
        { dataset: datasetStore.rootDataset()?.handle },
      ),
  });
  /*
    Conversations with people outside any space, for an app that has Messages and a backend with a
    letterbox. Each person's copy is kept in their personal space; the letters between copies travel
    through the backend.
  */
  const messagesStore = createMessagesStore({
    reactivity,
    offered: () => messagesOffered(templateStore.appTemplate().meta),
    letterbox: () => sessionStore.backendPorts()?.letterbox,
    personal: () => {
      const ds = datasetStore.personalDataset();
      return ds ? { id: ds.id, handle: ds.handle } : null;
    },
    ownDataset: () => datasetStore.rootDataset()?.handle,
    ownDids: () => sessionStore.ownDids(),
    mutedDids: () => spaceStore.mutedDids(),
    setAgentMuted: (did, muted) => spaceStore.setAgentMuted(did, muted),
    spaces: () => {
      const records = spaceStore.mySpaces();
      return datasetStore
        .datasets()
        .filter((ds) => records.some((record) => isSpaceSelf(record, ds)))
        .map((ds) => ds.id);
    },
    membersOf: async (space) => {
      const lifecycle = sessionStore.lifecycle();
      return lifecycle?.members ? lifecycle.members(space) : [];
    },
    markRead: (node, space) =>
      operations.invoke('core.markRead', { node, space }, { dataset: datasetStore.rootDataset()?.handle }),
    now: () => new Date().toISOString(),
    newKey: () => globalThis.crypto.randomUUID(),
  });
  const assistantStore = createAssistantStore({
    reactivity,
    // The app in use decides first (Coasys's says no), then the deployment; WE's says nothing, and so offers it.
    offered: () => assistantOffered(templateStore.appTemplate().meta, getSeed().host?.ui?.assistant),
    overlayUp: () => shellStore.activeView() !== '',
    timers: platform.timers,
    space: {
      dataset: () => {
        const ds = datasetStore.currentDataset();
        return ds ? { id: ds.id, handle: ds.handle } : null;
      },
      library: () => datasetStore.rootDataset()?.handle ?? null,
      name: () => spaceStore.currentSpace()?.name ?? '',
      /*
        The classes the backend read for the space, and the kinds defined in it with WE's own
        model form or the assistant's define_model, which that read does not see until the space is
        opened again. By name, the space's own definition first.
      */
      models: () => {
        const defined = shapeStore
          .spaceDefined()
          .flatMap((shape) => (shape.manifest ? manifestEntries(shape.manifest, { parents: CORE_MANIFEST }) : []));
        const names = new Set(defined.map((entry) => entry.name));
        return [...defined, ...datasetStore.currentDatasetEntities().filter((entry) => !names.has(entry.name))];
      },
      featureModels: () => {
        const schemas = sessionStore.backendPorts()?.schemas;
        if (!schemas) return [];
        const here = new Set(spaceStore.activeModules());
        return moduleRegistry.entityEntries(schemas, (moduleId) => here.has(moduleId));
      },
      names: namesHere,
      templateRecordId: spaceTemplateRecordId,
      // The space's own theme, where its default is one kept in the space.
      themeRecordId: () => {
        const id = spaceStore.spaceDefaultThemeId();
        return id && themeStore.spaceThemes().some((t) => t.id === id) ? id : undefined;
      },
      /*
        New: the space is on the copy of a template its starter gave it, and nobody has changed that
        copy yet. The assistant's first change to it is what moves the panel aside.
      */
      isNew: () => {
        const at = templateStore.storedAt(templateStore.currentTemplate);
        return (
          !!at && at.dataset === datasetStore.currentDataset()?.handle && at.origin === 'starter' && at.version === 1
        );
      },
      /*
        As the editor's agent writes: the store reads the record back, and what was saved goes on
        screen, diffed in. Only the template on screen; another record is written plainly.
      */
      writeTemplate: async (recordId, write) => {
        const current = templateStore.currentTemplate;
        if (templateStore.storedAt(current)?.recordId !== recordId) return write();
        const { result, stored } = await templateStore.writtenElsewhere(current, write);
        if (stored && !sameTemplateContent(stored, current)) templateStore.updateTemplate(stored);
        return result;
      },
    },
    // Another space's place is named from the person's spaces and shown by going there.
    spaces: () =>
      spaceStore
        .spaces()
        .filter((row) => row.kind !== 'joinable' && row.id)
        .map((row) => ({ id: row.id, name: row.name, ...(row.avatar ? { avatar: row.avatar } : {}) })),
    goToSpace: (id) => {
      const row = spaceStore.spaces().find((r) => r.id === id);
      if (row) void spaceStore.navigateToSpace(row.spaceId);
    },
    storage: platform.storage,
    now: () => platform.now(),
    me: () => sessionStore.me()?.did,
    converse: () => {
      const model = sessionStore.backendPorts()?.languageModel;
      return model?.converse ? (request) => model.converse!(request) : undefined;
    },
    // A developer feature: the build decides, and a production build keeps nothing.
    ...(assistantTraceAvailable
      ? {
          trace: {
            keep: createAssistantTrace(),
            modelName: async () => {
              const status = await sessionStore.backendPorts()?.languageModel?.status?.();
              return status ? [status.name, status.model].filter(Boolean).join(' — ') || undefined : undefined;
            },
            shown: () => sessionStore.devTools(),
            // The app's own space template wins over the space's, so a space can show neither its own nor its default.
            showing: () => {
              const t = templateStore.currentTemplate;
              const whose = t._fromSpace ? "the space's" : 'built in or the library';
              const app = templateStore.appTemplate();
              /*
                The space's own template on screen with no record behind it is a space whose layout the
                assistant is not offered. Which of the space's templates are loaded says whether it was
                dropped from them (a re-read that skipped it) or never placed.
              */
              const lost =
                t._fromSpace && !templateStore.storedAt(t)
                  ? `; its record is not loaded (the space's templates loaded: ${
                      templateStore
                        .allTemplates()
                        .filter((x) => x._fromSpace)
                        .map((x) => x.id)
                        .join(', ') || 'none'
                    })`
                  : '';
              return `"${t.meta?.name ?? '?'}" (${t.id ?? '?'}, ${whose}), in the app "${app.meta?.name ?? '?'}" (${app.id ?? '?'})${lost}`;
            },
            copyText: (text: string) => platform.copyText(text),
          },
        }
      : {}),
    operations,
    defineModel: (definition) => shapeStore.defineModel(definition),
    extendModel: (definition) => shapeStore.extendModel(definition),
    may: (datasetId, action, record) => policyStore.may(datasetId, action, record),
    openRecordRef: (ref) => void spaceStore.openRecordRef(ref),
    createTheme: async ({ name, icon, from }) => {
      // An example's look by the id it is listed under, or a theme here.
      const example = from?.includes('/') ? await library.exampleTheme(from) : undefined;
      if (from?.includes('/') && !example) throw new Error(`There is no theme ${from} in the examples.`);
      const id = await themeStore.createTheme(
        name,
        icon ?? 'paint-bucket',
        example ? { overrides: example.overrides } : (from ?? themeStore.currentThemeId()),
        'space',
      );
      if (id) await setSpaceTheme(id);
      return id;
    },
    people: () => spaceStore.members().map((member) => ({ id: member.did, name: member.name || displayName(member) })),
    ui: assistantScreenActions({ shellStore, editorStore, spaceStore, layout: layoutEditing }),
    pointTargets: () => assistantPointTargets(),
    // Where in the library the person is, while it is open over the space.
    libraryAt: () => (shellStore.activeView() === 'marketplace' ? (shellStore.viewRoute() ?? '/') : null),
    // Host mode is the whole app, with no assistant in it: `keepHostView`.
    hosting: () => runtimeStore.hostMode(),
    page: {
      path: () => `/${routeStore.templateSegments().join('/')}`,
      go: (path) => routeStore.navigate(`~/${path.replace(/^[~/]+/, '')}`),
    },
    layoutEditing,
    library,
    // The ones a person picks from in the rail's picker, and the space's own: what a card can be.
    themes: () => {
      const seen = new Set<string>();
      return [...themeStore.spaceThemes(), ...themeStore.builtInThemes()]
        .filter((t) => !seen.has(t.id) && seen.add(t.id))
        .slice(0, 12)
        .map((t) => ({ id: t.id, name: t.name || t.id }));
    },
    previewTheme: (() => {
      // What was worn before the first card was hovered, to go back to when none is.
      let worn: string | undefined;
      return (themeId: string | null) => {
        if (themeId) {
          worn ??= themeStore.currentThemeId();
          themeStore.replaceTheme(themeId);
        } else if (worn !== undefined) {
          themeStore.replaceTheme(worn);
          worn = undefined;
        }
      };
    })(),
    spaceTheme: { current: () => spaceStore.spaceDefaultThemeId() || undefined, set: setSpaceTheme },
    /*
      The mic beside the field: the person's microphone, never published, so a call this person is in
      does not hear it a second time, and the node's speech model through the transcription port.
    */
    administers: () => policyStore.canAdministerCurrentSpace(),
    // The workflow store is made below, after the stores it reads; these are called only in a reply.
    flows: {
      list: () =>
        workflowStore.list().map((flow) => ({
          name: flow.name,
          editable: flow.editable,
          records: flow.records,
          states: flow.steps.map((step) => step.name),
        })),
      read: (name) => workflowStore.details()[name]?.definition ?? null,
      save: (definition, isNew) => workflowStore.save(definition, isNew),
      needs: (definition) => stepNeeds(definition),
      remove: (name) => workflowStore.remove(name),
    },
    policy: {
      current: () => {
        const view = policyStore.policy();
        return {
          policy: { format: view.format, permissions: view.permissions, ...(view.frozen ? { frozen: true } : {}) },
          sentences: view.sentences,
          roles: policyStore.roles().map((role) => ({ slug: role.slug, name: role.name })),
        };
      },
      set: (policy) => policyStore.setPolicy(policy),
    },
    // Through the settings' own buttons; the bundle store is composed below, and read only once a reply runs.
    share: () => ({
      save: async () =>
        (await bundleStore.exportSpace())
          ? 'Saved the space as an app file; the person has it now to pass on.'
          : 'Nothing was saved: the person closed the save, or the space could not be read as an app.',
      ...(datasetStore.marketplaceJoined()
        ? {
            publish: async (details: { name?: string; description?: string }) =>
              (await bundleStore.publishSpace(details))
                ? 'Shared the space in the Commons as an app; anybody can install it from the library’s Commons.'
                : 'Nothing was shared: the app could not be listed (the screen says why).',
          }
        : {}),
    }),
    listen: async ({ onText, onLevel, onError }) => {
      const transcription = sessionStore.backendPorts()?.transcription;
      const devices = globalThis.navigator?.mediaDevices;
      if (!transcription) throw new DictationUnavailable('This node cannot turn speech into text.');
      if (!devices) throw new DictationUnavailable('This app cannot reach a microphone.');
      const audio = await devices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      try {
        const dictation = await startDictation({ transcription, audio, onText, onLevel, onError });
        return {
          stop: async () => {
            audio.getTracks().forEach((track) => track.stop());
            await dictation.stop();
          },
        };
      } catch (error) {
        audio.getTracks().forEach((track) => track.stop());
        throw error;
      }
    },
  });

  // Registered before the stores below are built, as it always has been: they follow the dataset
  // the sequence opens, so they are composed after it is set up.
  startBoot({
    platform,
    firstScreen,
    sessionStore,
    datasetStore,
    profileStore,
    spaceStore,
    routeStore,
    // WE opens on Home; an app of its own keeps its landing (its About page).
    openHome: () => {
      if (shellStore.activeView() === 'about' && !templateStore.appTemplate().source?.bundle)
        shellStore.openView('home');
    },
  });

  // Presence follows the current dataset and the route. App-lifetime, not view-lifetime: it must
  // outlive navigation rather than being torn down with a view.
  const { store: presenceStore, lends: presenceLends } = createPresenceStore({
    reactivity,
    firstScreen,
    sessionStore,
    datasetStore,
    profileStore,
    routeStore,
    platform,
  });
  // Beside presence, and for the same reasons: it follows the current dataset, reads the same
  // ephemeral port, and has to outlive the panel that started a pass — a call bar is still showing
  // an extraction after the transcript panel closes. Over what the space extracts, which the space
  // store built.
  const { store: interpretationStore, lends: interpretationLends } = createInterpretationStore({
    reactivity,
    toasts,
    firstScreen,
    sessionStore,
    datasetStore,
    profileStore,
    parts: { extraction: spaceParts.extraction },
    platform,
  });
  /*
    After the space store, whose task states, involvement kinds and administrator it reads, over the
    watches built before it and the task-state workflow the space store built.
  */
  const workflowStore = createWorkflowStore({
    reactivity,
    firstScreen,
    toasts,
    sessionStore,
    datasetStore,
    spaceStore,
    policyStore,
    shapeStore,
    parts: { watches: workflowWatches, taskWorkflow: spaceParts.taskWorkflow },
  });
  // After every store an install writes through — templates, themes, record types, modules,
  // settings — none of which has to know what a bundle is.
  const bundleStore = createBundleStore({
    reactivity,
    toasts,
    sessionStore,
    datasetStore,
    templateStore,
    themeStore,
    shapeStore,
    spaceStore,
    policyStore,
    workflowStore,
    platform,
    prompts,
    files,
    openCreateSpace: (socialDnaId) => shellStore.openCreateSpace(socialDnaId),
    // Read only when somebody exports the space on screen.
    spaceFacts: () =>
      spaceFactsOf({
        sessionStore,
        datasetStore,
        spaceStore,
        templateStore,
        themeStore,
        shapeStore,
        workflowStore,
        policyStore,
      }),
  });

  // A new space started from an installed design is set up by the store that knows what its install wrote.
  spaceLends.provideDesignSetUp((bundleId, spaceId) => bundleStore.setUpNewSpace(bundleId, spaceId));

  /*
    Every hand-over, once every store exists: what a store lends one composed before it, and what the
    stores register with the registries below them all, each taken away again with this composition.
  */
  wireHost({
    reactivity,
    toasts,
    appearance,
    stores: {
      appStore,
      assistantStore,
      chatStore,
      editorStore,
      layoutStore,
      recordStore,
      sessionStore,
      shapeStore,
      shellStore,
      templateStore,
      themeStore,
    },
    lends: {
      space: spaceLends,
      policy: { policyCheck, flowCheck },
      dataset: datasetLends,
      profile: profileLends,
      presence: presenceLends,
      interpretation: interpretationLends,
    },
    operations,
  });

  return {
    accountStore,
    appStore,
    assistantStore,
    bundleStore,
    chatStore,
    clockStore,
    datasetStore,
    deviceStore,
    guardianStore,
    peopleStore,
    editorSession,
    editorStore,
    editTarget,
    files,
    historyStore,
    hostStore,
    identityStore,
    activityStore,
    messagesStore,
    interpretationStore,
    layoutStore,
    leaveGuards,
    modelAdminStore,
    operations,
    policyStore,
    presenceStore,
    profileStore,
    recordStore,
    routeStore,
    runtimeStore,
    sessionStore,
    shapeStore,
    shellStore,
    spaceStore,
    templateStore,
    themeStore,
    workflowStore,
  };
}

/** The post-unlock load, registered with the session store. Called once, where the stores are composed. */
export function startBoot({
  platform,
  firstScreen,
  sessionStore: session,
  datasetStore,
  profileStore,
  spaceStore,
  routeStore,
  openHome,
}: Pick<StoreRegistry, 'sessionStore' | 'datasetStore' | 'profileStore' | 'spaceStore' | 'routeStore'> & {
  platform: Pick<PlatformPort, 'location'>;
  firstScreen: Pick<FirstScreen, 'whenOpen'>;
  /** Puts Home up in place of the landing page, for a boot that opened at the start. */
  openHome?: () => void;
}): void {
  /*
    The URL the user landed on, captured before any boot-time navigation and spent once.

    Held as a `let` and cleared on use, because this handler runs on *every* unlock rather than only
    the first. Signing out and back in within one session re-ran it against the path the app was
    opened at half an hour earlier — so coming back landed you wherever you started, quite possibly
    a space you have since left, rather than where you were. Once it has been spent, the second
    unlock reads the location as it is now, which is the honest answer.

    The search string travels with it: a deep link is routinely `?type=posts&sort=new`, and
    restoring only the pathname put somebody back on the page they linked to with every filter reset.
  */
  const here = () => platform.location().pathname + platform.location().search;
  let pendingDeepLink: string | null = here();

  // Read the guest target before any async work — the entry point sets it synchronously, and
  // reading it removes it, so a remount cannot join a second time.
  const guestBoot = consumeGuestBootTarget();

  session.onSessionUnlocked(async () => {
    if (!session.lifecycle()) return;

    /*
      A paid host with nothing left to spend: the "Add credits to start" screen is up, and nothing is
      loaded until the credit arrives — every read below would be refused, and each store would then
      have its own error to show. A session that is not hosted, or is free, goes straight on.
    */
    // Signed out from the credit screen while it waited: nothing is loaded, and the boot is not ready.
    if (!(await session.whenCreditsAllow())) return;

    /*
      One list read, then everything that only needs the list, side by side.

      initSystemDatasets must complete before loadDatasets so that the published snapshot always
      includes we-root and we-test — even on first boot, when they have to be created — and it hands
      back the list with what it made, so the snapshot costs no second read. The space the address
      names starts loading its templates, its schema reads and its own record now, so the switch the
      route asks for once the list is published finds them done. The other spaces are read after.
    */
    /*
      Each step of loading somebody's data after unlock, under the `boot` scope: how long it took and
      when it ended, so a slow boot says which read it was waiting on. `timed` wraps a step without
      changing what it answers.
    */
    const sincePageStartMs = () => Math.round(performance.now());
    const timed = async <T>(step: string, run: Promise<T>): Promise<T> => {
      const began = performance.now();
      const result = await run;
      trace('boot', step, { ms: Math.round(performance.now() - began), sincePageStartMs: sincePageStartMs() });
      return result;
    };
    trace('boot', 'unlocked', { sincePageStartMs: sincePageStartMs() });
    const me = timed('me', session.refreshMe());
    // Before the list is read, so no change falls between the read and the subscription.
    datasetStore.subscribeToChanges();
    const listed = await timed('datasets:list', datasetStore.readDatasets());
    const opening = listed
      ? spaceStore.prepareSpaceAt(guestBoot ? `/space/${guestBoot.spaceId}` : (pendingDeepLink ?? ''), listed)
      : undefined;
    const [, known] = await Promise.all([
      me,
      timed('datasets:system', datasetStore.initSystemDatasets(listed)),
      opening ? timed('space', opening) : undefined,
    ]);
    await timed('datasets:load', datasetStore.loadDatasets(known));
    session.markReady();
    trace('boot', 'ready', { sincePageStartMs: sincePageStartMs() });

    /*
      The app appears with only what the space on screen needs: the agent, the dataset list, the root
      (settings, templates, this agent's choices per space) and the open space's own record. Every
      other space's record is for the sidebar and the spaces list — a read per space, each going to
      the same backend as the Feed's first page — so they wait for the first screen, as the sidebar's
      other reads do, and fill in when they land. Until then a row shows the dataset's name and says
      it is loading (`SpaceRow.loading`). A failure is logged by `loadSpaces` and blocks nothing.

      The list is read as it is then, not as it was above: a space can arrive in between. The open
      space is held by then, so it is not read again.
    */
    void firstScreen
      .whenOpen()
      .then(() => timed('spaces', spaceStore.loadSpaces()))
      .catch((error: unknown) => console.error('startBoot: loading spaces failed', error));

    // Seed own profile into the cache from the public dataset
    const ownDid = session.me()?.did;
    if (ownDid) void profileStore.fetchProfile(ownDid);

    /*
      Somebody arrived on a guest invite link.

      Only a session this link created joins on its own — see `GuestBootTarget.autoJoin`. Anybody
      who already had an identity is taken to the space's own join gate, which is what the ordinary
      share link does and what the invite copy promises.

      The navigation happens either way, including after a failure: `/space/<id>` IS the join gate,
      and it states the reason (`joinError`, matched against this route segment) beside a Join
      button. Landing there is how a guest whose join did not complete finds out and retries;
      nothing else on the page could have told them. `/space/<id>` accepts a local uuid and a
      neighbourhood CID alike, so the shared id the link carries resolves.

      `replace`, not push: `/join/<id>` must not stay in the history. Backing onto it puts the app
      on a path no route claims, and reloading there re-runs the whole guest flow.
    */
    if (guestBoot) {
      if (guestBoot.autoJoin) {
        await spaceStore.joinSpace(guestBoot.spaceId).catch((err) => {
          console.error('startBoot: guest join failed', err);
        });
      }
      routeStore.navigate(`/space/${guestBoot.spaceId}`, { replace: true });
      return;
    }

    // Restore the original URL (e.g. a deep link opened via refresh), falling back to '/'
    const target = pendingDeepLink ?? here();
    pendingDeepLink = null;
    routeStore.navigate(target || '/');
    /*
      Opened at the start rather than at a link: WE opens on Home, the person's page across their
      spaces, where it opened on its landing page. An app of its own keeps its landing (its About).
    */
    if (!target || target === '/') openHome?.();
  });
}
