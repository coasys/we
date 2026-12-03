/**
 * RuntimeStore — the backend process's own settings, and the consent prompts it raises.
 *
 * The store over `ModelAdminPort` and `RuntimeAdminPort`, and split along them: one part administers
 * models (`runtime/modelAdmin.ts` — the models, the servers they run on, AI on the node's own
 * machine, a first run's AI step), and the rest administer the runtime — how the backend is started
 * (`runtime/executor.ts`), who and what it lets in (`runtime/access.ts`), its peer network
 * (`runtime/network.ts`), and the consent requests it raises (`runtime/consent.ts`). One call runner
 * (`runtime/calls.ts`) serves them all, so the settings pages have one error line and each control
 * spins for its own call. This file is the interface and the composition.
 *
 * Both jobs are things the launcher used to do on WE's behalf, and both stopped happening when the
 * desktop hosts started bundling the backend instead of shelling out to it.
 *
 * **Settings** are loaded when the settings overlay opens rather than at boot: a user who never opens
 * settings should not pay round trips for them, and the data is stale the moment it lands anyway.
 *
 * **Consent** requests are not optional to handle; see `runtime/consent.ts`. What the consent dialog
 * shows is held by the host's prompts (`prompts.ts`) with every other safety prompt's, so this store
 * holds no prompt state of its own.
 *
 * Every capability is feature-detected against the port, so a backend supplying none of it leaves
 * `canManageTrust` and friends false and the settings template renders nothing for that section.
 * The in-memory backend supplies no runtime port at all, which is the case that keeps this honest.
 *
 * Written against the reactivity port.
 */
import type {
  AiServerInstallLink,
  AiTask,
  AuthorizedApp,
  ConsentRequest,
  InstalledLanguage,
  UnsupportedCapability,
} from '@we/backend-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { distinctSignal } from '../distinctSignal';
import type { PlatformAdapter } from '../platform/types';
import type { Toasts } from '../toasts';
import type { HostPrompts } from './prompts';
import { createRuntimeAccess } from './runtime/access';
import type { AiDetectedView, AiEndpointForm, AiEndpointView, AiModelForm, AiModelView } from './runtime/aiModelDraft';
import type { AiSetupOption } from './runtime/aiSetupStep';
import { createRuntimeCalls } from './runtime/calls';
import { createRuntimeConsent } from './runtime/consent';
import { createExecutorAdmin, type ExecutorConfigRow } from './runtime/executor';
import type { LocalAiView } from './runtime/localAiView';
import { createModelAdmin } from './runtime/modelAdmin';
import { createNetworkDiagnostics } from './runtime/network';
import type { SessionStore } from './SessionStore';

export interface RuntimeStore {
  // ── Capability flags (schemas gate sections on these) ────────────────────────
  /** True when this backend exposes any runtime administration at all. */
  canAdminister: Accessor<boolean>;
  canManageTrust: Accessor<boolean>;
  canManageNetwork: Accessor<boolean>;
  /**
   * The networking layer can be restarted from here. Separate from `canManageNetwork` because a
   * backend can offer the diagnostics without a restart that actually does anything.
   */
  canRestartNetwork: Accessor<boolean>;
  canManageApps: Accessor<boolean>;
  canManageLanguages: Accessor<boolean>;
  canManageAi: Accessor<boolean>;
  /** The AI models can be changed, not just listed. False for a guest on somebody else's node. */
  canConfigureAi: Accessor<boolean>;
  /**
   * This host starts the backend, so how it starts it can be changed. False on web, where the app
   * connects to an executor someone else started.
   */
  canConfigureExecutor: Accessor<boolean>;

  // ── State ────────────────────────────────────────────────────────────────────
  /**
   * Capabilities this backend was asked for and does not have, each as `{ name, firstSeen }`.
   *
   * What a stale node looks like from inside the app. The adapter degrades rather than failing when
   * the backend predates a feature, so the symptom reaches a person as a part of the app quietly
   * doing less — a review list with no model names, a card with no icon — with nothing connecting
   * it to the node. This is the connection, and `name` is the backend's own word for the capability
   * so it can be searched for in that backend's source.
   *
   * **Empty means nothing has been refused yet, not that the backend is current.** Nothing is
   * recorded until something asks, so a screen showing this should say so rather than reporting
   * silence as health.
   */
  unsupportedCapabilities: Accessor<UnsupportedCapability[]>;
  /** Installed models, each carrying the strings its row displays. Empty until loadAiModels(). */
  aiModels: Accessor<AiModelView[]>;
  /** Named prompts apps registered against a model. */
  aiTasks: Accessor<AiTask[]>;
  /** The model form, or null when it is closed. Schemas render the modal on this. */
  aiForm: Accessor<AiModelForm | null>;
  /** True when the open model form names an endpoint and a model on it. */
  aiFormComplete: Accessor<boolean>;
  /**
   * The open model form has been edited since it opened — what a discard guard reads.
   *
   * Compared against a snapshot taken when the form opened, so opening a model to look at its
   * settings and closing again asks nothing.
   */
  aiFormDirty: Accessor<boolean>;
  /** The endpoints that can serve the open model form's kind, for a we-select on `aiForm.endpointId`. */
  aiEndpointOptions: Accessor<{ label: string; value: string }[]>;
  /** The backend can ask an endpoint which models it serves. */
  canDiscoverAiModels: Accessor<boolean>;
  /**
   * The models the open form's endpoint said it serves, for its kind, for a we-select — empty until
   * asked, and for any endpoint other than the one asked.
   */
  aiDiscoveredModelOptions: Accessor<{ label: string; value: string }[]>;
  /** Why the discovered list is empty when the server answered with models of other kinds, or empty. */
  aiDiscoveredModelHint: Accessor<string>;
  /** The model the backend recommends for the open form's kind on its endpoint's kind, or empty. */
  aiRecommendedModel: Accessor<string>;
  /** The open form's model can be downloaded onto its endpoint: an Ollama that does not have it. */
  aiCanPull: Accessor<boolean>;
  /** A download onto a server in progress, in words — "Downloading qwen3:8b — 45%" — or empty. */
  aiPullText: Accessor<string>;
  /** The backend shows its model servers to this connection. */
  canManageAiEndpoints: Accessor<boolean>;
  /** The model servers, each carrying the strings its row displays. */
  aiEndpoints: Accessor<AiEndpointView[]>;
  /** Model servers running on the node's machine that are not added yet. */
  aiDetectedEndpoints: Accessor<AiDetectedView[]>;
  /** Where to get a model server, for when none runs on the node's machine. */
  aiInstallLinks: Accessor<AiServerInstallLink[]>;
  /** The endpoint form, or null when it is closed. */
  aiEndpointForm: Accessor<AiEndpointForm | null>;
  /** True when the open endpoint form can be saved. */
  aiEndpointFormComplete: Accessor<boolean>;
  /** The open endpoint form has been edited since it opened, so a pasted key is not thrown away. */
  aiEndpointFormDirty: Accessor<boolean>;
  /** Why the open endpoint form's context limit cannot be saved, or empty — the words for a disabled Save. */
  aiMaxContextError: Accessor<string>;
  /**
   * Why the open endpoint form's key holds the save, or empty: the base URL moved away from the
   * address the stored key was set for, and no new key was typed. The backend sends a key only there.
   */
  aiApiKeyError: Accessor<string>;
  /** The kinds of server an endpoint can be, for a we-select on `aiEndpointForm.service`. */
  aiServiceOptions: Accessor<{ label: string; value: string }[]>;
  /**
   * The backend can install and run models on its own machine (local AI): it shows this connection
   * the machine and what an install would do. Gate the "This device" section on it.
   */
  canUseLocalAi: Accessor<boolean>;
  /**
   * Local AI can be installed, started, stopped and removed from here: the connection holds the
   * node's operator credential. A grant never does, whatever its capabilities.
   */
  canConfigureLocalAi: Accessor<boolean>;
  /** The "This device" section: the machine, the plan, an install's progress and the running state. */
  localAi: Accessor<LocalAiView>;
  /**
   * The ways to get AI this connection can choose between, in order: 'local' (install on the node's
   * machine), 'server' (add a model server), and always 'skip'. What the "Set up AI" choice offers,
   * in Settings and on a first run's AI step.
   */
  aiSetupOptions: Accessor<AiSetupOption[]>;
  languages: Accessor<InstalledLanguage[]>;
  trustedAgents: Accessor<string[]>;
  authorizedApps: Accessor<AuthorizedApp[]>;
  /** Backend diagnostic blob, displayed verbatim. Empty until requested. */
  networkMetrics: Accessor<string>;
  /** The peer records this node holds, exactly as the backend gave them — what gets copied. */
  peerInfos: Accessor<string[]>;
  /** The same records decoded for reading, as JSON. Display only; empty until loadPeerInfos(). */
  peerInfosReadable: Accessor<string>;
  /**
   * The actions with a runtime call in flight, by name — `'loadNetworkMetrics' in runtimeStore.pending`.
   * What a control's spinner should read, so it spins for its own call and not for everyone's.
   */
  pending: Accessor<string[]>;
  /** True while any runtime call is in flight. Prefer `pending`: a spinner on this lies about which. */
  loading: Accessor<boolean>;
  /** Last runtime error, for display. Cleared at the start of each call. */
  error: Accessor<string>;
  /** True when a database export/import can be offered: the backend does it, the host names the file. */
  canBackUp: Accessor<boolean>;
  /** Per-crate log levels the user has set, as rows. Empty means the backend's own defaults. */
  logLevels: Accessor<{ crate: string; level: string }[]>;
  /** What the last export or import did, for display. Empty until one runs. */
  backupStatus: Accessor<string>;
  /** Whether the backend serves MCP on its next start, and on which port. */
  mcpEnabled: Accessor<boolean>;
  mcpPort: Accessor<number>;
  /** Settings have been changed that the running backend has not picked up. */
  executorRestartPending: Accessor<boolean>;
  /**
   * The backend's config file, where it keeps one this app may write (the desktop app's own
   * executor): its path, empty otherwise. Gate the config rows on it.
   */
  executorConfigFile: Accessor<string>;
  /**
   * Every key of that file, as rows: `value` ready to show, `kind` the control it takes
   * (`boolean`, `number`, `text`, or `fixed` for one only shown), `editable`, and `note` saying
   * why one is not (a flag of this start sets it).
   */
  executorConfigRows: Accessor<ExecutorConfigRow[]>;
  /** The newest lines of this run's backend log, oldest first, one string. Empty until loaded. */
  executorLogTail: Accessor<string>;
  /** Restart can be offered: the host starts the backend. */
  canRestartExecutor: Accessor<boolean>;
  /** The consent request awaiting a decision, if any. Schemas render a modal on this. */
  pendingConsent: Accessor<ConsentRequest | null>;
  /** A secret returned by an approval that must be relayed to the asker by hand. */
  consentSecret: Accessor<string>;

  // ── Actions ──────────────────────────────────────────────────────────────────
  /** Fetch the models and the endpoints they run on. */
  loadAiModels: () => Promise<void>;
  loadAiTasks: () => Promise<void>;
  /** Open the model form empty, for a new model. */
  newAiModel: () => void;
  /** Open the model form on an existing model. */
  editAiModel: (id: string) => void;
  /** Set one model-form field. Choosing an endpoint asks it which models it serves. */
  setAiFormField: (field: string, value: string) => void;
  /** Ask the open form's endpoint which models it serves. */
  discoverAiModels: () => Promise<void>;
  /** Download the open form's model onto its endpoint. */
  pullAiModel: () => Promise<void>;
  closeAiForm: () => void;
  saveAiModel: () => Promise<void>;
  removeAiModel: (id: string) => Promise<void>;
  setDefaultAiModel: (id: string) => Promise<void>;
  removeAiTask: (id: string) => Promise<void>;
  /** Look for model servers on the node's machine. */
  detectAiEndpoints: () => Promise<void>;
  /** Add a server found on the node's machine, as it was found. */
  addDetectedEndpoint: (baseUrl: string) => Promise<void>;
  /** Open the endpoint form empty, for a new server. */
  newAiEndpoint: () => void;
  editAiEndpoint: (id: string) => void;
  /** Set one endpoint-form field. */
  setAiEndpointField: (field: string, value: string | boolean) => void;
  /** Choose the open endpoint form's service, which sets its kind and a starting address. */
  setAiService: (id: string) => void;
  closeAiEndpointForm: () => void;
  saveAiEndpoint: () => Promise<void>;
  /** Remove an endpoint. Refused while models run on it. */
  removeAiEndpoint: (id: string) => Promise<void>;
  /** Read the machine, the plan and how local AI runs. Done when the settings open. */
  loadLocalAi: () => Promise<void>;
  /** Download, check, start and register what the plan says. Resolves when it is done; `localAi.progress` meanwhile. */
  installLocalAi: () => Promise<void>;
  startLocalAi: () => Promise<void>;
  stopLocalAi: () => Promise<void>;
  /** Unregister and stop local AI; `deleteFiles` deletes the downloaded models and programs as well. */
  removeLocalAi: (deleteFiles: boolean) => Promise<void>;
  /**
   * On a first run, once the profile is published: hold the sign-in screen on the AI step when there
   * is something to ask. Resolves true when it did; false leaves setting up to finish as before.
   */
  openAiStep: () => Promise<boolean>;
  /** Leave the AI step with nothing set up, and keep that answer so it is not asked again. */
  skipAiSetup: () => void;
  /** Leave the AI step with what was set up on it, and keep that answer. */
  finishAiSetup: () => void;
  loadLanguages: () => Promise<void>;
  installLanguage: (address: string) => Promise<void>;
  removeLanguage: (address: string) => Promise<void>;
  loadTrustedAgents: () => Promise<void>;
  trustAgent: (id: string) => Promise<void>;
  untrustAgent: (id: string) => Promise<void>;
  loadAuthorizedApps: () => Promise<void>;
  revokeApp: (id: string) => Promise<void>;
  removeApp: (id: string) => Promise<void>;
  /** Fetch the metrics. Clears what was there first, so a stale snapshot never stands in for this one. */
  loadNetworkMetrics: () => Promise<void>;
  /** Copy the metrics currently loaded to the clipboard, with a toast either way. */
  copyNetworkMetrics: () => Promise<void>;
  restartNetwork: () => Promise<void>;
  loadPeerInfos: () => Promise<void>;
  /** Copy the peer records currently loaded, as a JSON array `addPeerInfos` accepts. */
  copyPeerInfos: () => Promise<void>;
  /** Add pasted peer records. Resolves whether they were added — clear the paste box on `result`. */
  addPeerInfos: (infos: string) => Promise<boolean>;
  setMcpEnabled: (enabled: boolean) => Promise<void>;
  /** Set one crate's level. Adds it when it is not already set — one action for both. */
  setLogLevel: (crate: string, level: string) => Promise<void>;
  /** Drop an override, returning that crate to the backend's default. */
  removeLogLevel: (crate: string) => Promise<void>;
  /** Ask for a file, then have the backend write everything to it. */
  exportDatabase: () => Promise<void>;
  /** Ask for a file, then have the backend read it back in. */
  importDatabase: () => Promise<void>;
  setMcpPort: (port: number) => Promise<void>;
  /** Start the backend over so the written settings take effect. Does not return. */
  restartExecutor: () => Promise<void>;
  /** Write one key of the config file. Takes the row's key and the control's value; empty clears it. */
  setExecutorConfigValue: (key: string, value: unknown) => Promise<void>;
  /** Read the newest lines of the backend's log. */
  loadExecutorLogTail: () => Promise<void>;
  approveConsent: () => Promise<void>;
  denyConsent: () => Promise<void>;
  dismissConsentSecret: () => void;
}

/** What the runtime store reads of the session, and what the AI step asks of it. */
export type RuntimeSession = Pick<
  SessionStore,
  'backendPorts' | 'signInStep' | 'serverUrl' | 'holdForAiSetup' | 'finishSetup'
>;

/** What it reads of the shell store: whether the settings overlay is open. */
export interface RuntimeShell {
  activeShellView: Accessor<string | null>;
}

export interface RuntimeStoreDeps {
  reactivity: ReactivityPort;
  toasts: Pick<Toasts, 'success' | 'error'>;
  /**
   * The host's hold on the backend it starts, where it starts one; the clipboard; and where a first
   * run's AI answer is kept, with the timer bounding how long it is asked.
   */
  platform: Pick<PlatformAdapter, 'executor' | 'storage' | 'timers' | 'copyText'>;
  sessionStore: RuntimeSession;
  shellStore: RuntimeShell;
  /** The host's safety prompts, where the consent dialog's state is held. */
  prompts: Pick<HostPrompts, 'cell'>;
}

/*
  The parts, in the order they are built: the call runner every part shares; model administration;
  then the runtime's — who and what the node lets in, how it is started, its network, and the consent
  requests it raises, which read the app list again after an approval.
*/
export function createRuntimeStore(deps: RuntimeStoreDeps): RuntimeStore {
  const { reactivity, toasts, platform, prompts } = deps;
  const { memo, effect, untrack, onCleanup } = reactivity;
  const session = deps.sessionStore;
  const shell = deps.shellStore;
  const calls = createRuntimeCalls(reactivity);
  const runtime = () => session.backendPorts()?.runtime;

  const ai = createModelAdmin({ reactivity, calls, sessionStore: session, shellStore: shell, platform });

  const canAdminister = memo(() => !!runtime());

  /**
   * What the backend turned out not to support, kept current as more of it is discovered.
   *
   * A signal fed by the port's own subscription rather than a memo over `runtime()`: the list grows
   * when some unrelated call is refused, which changes nothing a memo could be tracking. Without
   * the subscription a settings page would render whatever was known when it mounted — and for the
   * first gap of a session that is an empty list, which is exactly the reader who went looking.
   *
   * Re-read wholesale on each notification rather than appended to, so the port stays the one
   * answer to what is missing and the handler carries no payload to get out of step with it.
   */
  const [unsupportedCapabilities, setUnsupportedCapabilities] = distinctSignal<UnsupportedCapability[]>(reactivity, []);
  effect(() => {
    const port = runtime();
    setUnsupportedCapabilities(port?.unsupported?.() ?? []);
    // A backend that reports gaps but cannot say when a new one appears is still worth showing;
    // it is simply a snapshot, which is what an absent subscription honestly is.
    const stop = port?.onUnsupported?.(() => setUnsupportedCapabilities(port.unsupported?.() ?? []));
    if (stop) onCleanup(stop);
  });

  const access = createRuntimeAccess({ reactivity, calls, runtime });
  const executor = createExecutorAdmin({ reactivity, calls, runtime, platform });
  const network = createNetworkDiagnostics({ reactivity, toasts, calls, runtime, platform });
  const consent = createRuntimeConsent({ reactivity, calls, runtime, prompts, access });

  // ── On-demand loading ────────────────────────────────────────────────────────
  // The schema language has no mount hook, and the alternatives are both worse than this: loading
  // at boot spends round trips on data most sessions never look at, while a "Load" button in each
  // section makes the page start empty and asks the user to do the app's job. Opening the settings
  // overlay is the actual demand signal, and it is already reactive state. The model-admin part
  // keeps its own, since its sections are also on a first run's AI step.
  effect(() => {
    if (shell.activeShellView() !== 'settings') return;
    // A new backend is read afresh; the reads themselves are not what the effect follows.
    void session.backendPorts();
    const wanted = {
      trust: access.canManageTrust(),
      apps: access.canManageApps(),
      languages: access.canManageLanguages(),
      aiTasks: ai.canManageAi(),
      executor: executor.members.canConfigureExecutor(),
    };
    untrack(() => {
      if (wanted.trust) void access.loadTrustedAgents();
      if (wanted.apps) void access.loadAuthorizedApps();
      if (wanted.languages) void access.loadLanguages();
      if (wanted.aiTasks) void ai.loadAiTasks();
      if (wanted.executor) void executor.loadExecutorSettings();
    });
  });

  return {
    ...ai,
    ...access,
    ...executor.members,
    ...network,
    ...consent,
    canAdminister,
    unsupportedCapabilities,
    pending: calls.pending,
    loading: calls.loading,
    error: calls.error,
  };
}
