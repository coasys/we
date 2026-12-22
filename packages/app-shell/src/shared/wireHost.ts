/**
 * Every hand-over the composition makes, in one place: what a store lends a store composed before it,
 * what the stores register with the registries below them all, and the host's work around the
 * operations it runs.
 *
 * A store never makes these itself. It returns what it lends (`createSpaceStore`'s `lends`, and the
 * module services the dataset, profile, presence and interpretation stores return beside themselves),
 * or it is the thing registered, and {@link wireHost} makes the call. So the whole of what one store
 * hands another, or hands a registry every backend and module reads, is the body of one function,
 * read top to bottom, rather than a call buried in whichever builder or part happened to hold the
 * value.
 *
 * Called once, from `composeStores`, after every store is built — so nothing is lent to a store that
 * does not exist yet, and the dock stores are announced after the docks have subscribed to hear them.
 * Nothing reads a hand-over while the stores are being built: each is a signal, a slot read at call
 * time, or a registry asked when a module, a renderer or a backend write gets to it.
 *
 * **Per composition.** Several registries here are the process's, not the composition's: the module
 * host services, the host dock stores, the module settings reader, the named-theme lookup, the entity
 * write check and the identity domain. More than one composition can be alive at once — a test
 * harness, a host composing again — and they do not end in the order they began, so each registration
 * returns its own taking away, which removes that registration and no other, and the newest one still
 * registered is the one asked. Each taking away is handed to the composition's cleanup, as
 * `bindPredictions` is. The hand-overs between stores are plain setters on this composition's own
 * stores, so they need none.
 */
import {
  bindLivePool,
  type EntityWriteCheck,
  type FlowActionCheck,
  registerEntityWriteCheck,
  registerFlowActionCheck,
  registerIdentityDomain,
} from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import { registerNamedThemes } from '@we/schema-shared';

import type { Operations } from './invokeOperation';
import { registerHostDockStore } from './registries/dockRegistry';
import { EDITOR_STORE_ID } from './registries/editorDocks';
import { type ModuleHostServices, provideModuleHostServices } from './registries/moduleHostServices';
import { moduleRegistry } from './registries/moduleRegistry';
import { ASSISTANT_DOCK_STORE_ID, SHELL_DOCK_STORE_ID } from './registries/shellDocks';
import type { Appearance } from './stores/appearance';
import { composeWriteCheck, sayingFlowRefusals } from './stores/policy/writeCheck';
import type { SpaceStoreLends } from './stores/SpaceStore';
import type { StoreRegistry } from './stores/storeRegistry';
import { namedThemeLookup } from './stores/ThemeStore';

/** What the stores returned beside themselves, for the composition to hand over. */
export interface HostLends {
  space: SpaceStoreLends;
  /** The policy half of the write check, and the check on workflow starts and asks, which the policy store builds. */
  policy: { policyCheck: EntityWriteCheck; flowCheck: FlowActionCheck };
  dataset: { moduleHostServices: ModuleHostServices };
  profile: { moduleHostServices: ModuleHostServices };
  presence: { moduleHostServices: ModuleHostServices };
  interpretation: { moduleHostServices: ModuleHostServices; interpretationEnroller: (entity: string) => Promise<void> };
}

export interface HostWiring {
  reactivity: Pick<ReactivityPort, 'onCleanup'>;
  /** Where a refused write is said, whichever store's write it was. */
  toasts: { error: (message: string) => void };
  /** The part the template and theme stores share for which template and theme apply in a space. */
  appearance: Pick<Appearance, 'provideSpaceAppearance'>;
  stores: Pick<
    StoreRegistry,
    | 'appStore'
    | 'assistantStore'
    | 'chatStore'
    | 'editorStore'
    | 'recordStore'
    | 'sessionStore'
    | 'shapeStore'
    | 'layoutStore'
    | 'shellStore'
    | 'templateStore'
    | 'themeStore'
  >;
  lends: HostLends;
  /** The composition's operation runner, which the host's work around an operation is registered with. */
  operations: Pick<Operations, 'hostSteps'>;
}

/** Make every hand-over between the composed stores, and every registration they need. */
export function wireHost({ reactivity, toasts, appearance, stores, lends, operations }: HostWiring): void {
  const {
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
  } = stores;
  const { themeStore } = stores;
  const { space } = lends;
  // A registration with the process's registries, taken away with this composition and no other.
  const bound = (release: () => void) => reactivity.onCleanup(release);

  /*
    The backend's pool of live reads, for the entity stand-ins every store reads through: a store
    asking what a template asks shares the template's subscription. Read at each read, since the
    backend connects after the stores are composed; until it has, reads go to the classes as they are.
  */
  bound(bindLivePool(() => sessionStore.backendPorts()?.livePool));

  /*
    Whose kept panel instances the shell reads and writes, and whose chats the chat store remembers:
    the signed-in agent's, empty while nobody is, so a logout that does not reload drops the last
    agent's records from reach. Both are composed before the session that knows.
  */
  const agentDid = () => sessionStore.me()?.did;
  layoutStore.provideAgentDid(agentDid);
  chatStore.provideAgentDid(agentDid);

  // The shell cannot see the template on screen or a library to save into, for "save this
  // arrangement as a template": the template store's to lend.
  // Which ids are the app's own pages, so a template opening one by id opens it and nothing else.
  shellStore.provideAppPages((id) => !!templateStore.bundlePage(id));
  // Settings opens as WE's panel unless the app in use is an app of its own, which keeps its page.
  shellStore.provideSettingsPanel(() => !templateStore.appTemplate().source?.bundle);
  layoutStore.provideTemplateSaver({
    current: () => templateStore.currentTemplate,
    save: (schema) => templateStore.saveTemplateAs(schema, 'root'),
  });

  /*
    The space store's, to the stores composed before it. The template and theme stores read the
    spaces and this agent's overrides (which template and theme apply), through the appearance part
    they share, and the app store the modules installed (which apps the switcher offers). The shell is
    told which dataset is on screen, for the instances bound to one, and which modules' chrome is live
    there, for the room their docks take.
  */
  appearance.provideSpaceAppearance(space.appearance);
  appStore.provideInstalledModules(space.installedModules);
  layoutStore.provideDatasetOnScreen(space.datasetOnScreen);
  layoutStore.provideModuleGate(space.moduleGate);
  // The record layer's pickers offer the states this community has named, and content made on the
  // space's canvas, or with no other home, goes in the space's collection.
  bound(recordStore.provideVocabularies(space.vocabularies));
  bound(recordStore.provideContentHomes(space.contentHomes));
  // The space's key is scoped to the space's own record, which the space store already holds.
  bound(recordStore.provideSpaceRecord(space.spaceRecord));
  // Ticking "let AI create these" in the model wizard is the space on screen saying yes — the
  // interpretation store's, which holds what the space extracts.
  bound(shapeStore.provideInterpretationEnroller(lends.interpretation.interpretationEnroller));

  /*
    What feature modules borrow, one slice from each store that holds a part of it: the current
    dataset and the backend's ports, the people a module may name and the way to tell somebody
    something, where the agent is, the activity slice of presence, and interpretation's progress and
    the extraction runtime. Registered rather than imported, so a module never names a host store.
  */
  bound(provideModuleHostServices(lends.dataset.moduleHostServices));
  bound(provideModuleHostServices(lends.profile.moduleHostServices));
  bound(provideModuleHostServices(space.moduleHostServices));
  bound(provideModuleHostServices(lends.presence.moduleHostServices));
  bound(provideModuleHostServices(lends.interpretation.moduleHostServices));
  // What each module's settings resolve to where the agent is: only the space store sees every level.
  bound(moduleRegistry.provideSettings(space.moduleSettings));

  /*
    The host stores a dock entry can name, beside the modules' own: the shell's (the space-settings
    panel) and the editor's (its four panels). After both exist, and after the shell's docks have
    subscribed to the registry, so the announcement reaches a dock that has already looked and found
    nothing.
  */
  bound(registerHostDockStore(SHELL_DOCK_STORE_ID, shellStore as unknown as Record<string, unknown>));
  bound(registerHostDockStore(EDITOR_STORE_ID, editorStore as unknown as Record<string, unknown>));
  bound(registerHostDockStore(ASSISTANT_DOCK_STORE_ID, assistantStore as unknown as Record<string, unknown>));

  // A theme named on a schema node finds its settings among every theme this agent holds.
  bound(registerNamedThemes(namedThemeLookup(themeStore)));

  /*
    What every backend asks before it writes, made here of the rules a space keeps: its policy (the
    policy store's, which knows who holds what in each space), then the agreement its task states ask
    for (the space store's). One check, registered once. And how an operation finds the identity
    domain of the dataset it writes in, which only the space store knows.
  */
  bound(registerEntityWriteCheck(composeWriteCheck(toasts, [lends.policy.policyCheck, space.agreementCheck])));
  // And what every backend's workflows ask before a record is put into one or a move is asked for.
  bound(registerFlowActionCheck(sayingFlowRefusals(toasts, lends.policy.flowCheck)));
  bound(registerIdentityDomain(space.identityDomain));

  /*
    The host's work around an operation — what only this host knows before it runs, and what it does
    once it has landed — registered against the operation's name, so it is done whoever invokes it:
    a template, chrome, a store, a module or an agent. See `invokeOperation.ts`.
  */
  for (const [name, steps] of Object.entries(space.hostSteps)) bound(operations.hostSteps(name, steps));
  for (const [name, steps] of Object.entries(recordStore.hostSteps)) bound(operations.hostSteps(name, steps));
}
