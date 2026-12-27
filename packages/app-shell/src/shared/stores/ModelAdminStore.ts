/**
 * ModelAdminStore — the AI models the backend can use, the servers they run on, AI installed on the
 * node's own machine, and a first run's AI step.
 *
 * The store over `ModelAdminPort`, the one of the backend's two administration ports that is about
 * models; `RuntimeStore` holds the other. Its own call runner (`runtime/calls.ts`), so a failure here
 * shows on the AI sections' error line and not on the runtime's, and the other way round. Its part is
 * `runtime/modelAdmin.ts`, with the drafts, views and the first run's step beside it.
 *
 * Not an AI store for templates: using a model is `BackendPorts.languageModel`, which the host's own
 * conversations reach. This administers what the node offers, and only WE's settings draw it.
 *
 * Written against the reactivity port.
 */
import type { AiServerInstallLink, AiTask } from '@we/backend-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import type { PlatformPort } from '../platform/port';
import type { AiDetectedView, AiEndpointForm, AiEndpointView, AiModelForm, AiModelView } from './runtime/aiModelDraft';
import type { AiSetupOption } from './runtime/aiSetupStep';
import { createRuntimeCalls } from './runtime/calls';
import type { LocalAiView } from './runtime/localAiView';
import { createModelAdmin } from './runtime/modelAdmin';
import type { SessionStore } from './SessionStore';

export interface ModelAdminStore {
  // ── Capability flags (schemas gate sections on these) ────────────────────────
  canManageAi: Accessor<boolean>;
  /** The AI models can be changed, not just listed. False for a guest on somebody else's node. */
  canConfigureAi: Accessor<boolean>;

  // ── State ──────────────────────────────────────────────────────────────────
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
   * the machine and what an install would do. Gate the "Local AI" section on it.
   */
  canUseLocalAi: Accessor<boolean>;
  /**
   * Local AI can be installed, started, stopped and removed from here: the connection holds the
   * node's operator credential. A grant never does, whatever its capabilities.
   */
  canConfigureLocalAi: Accessor<boolean>;
  /** The "Local AI" section: the machine, the plan, an install's progress and the running state. */
  localAi: Accessor<LocalAiView>;
  /**
   * The ways to get AI this connection can choose between, in order: 'local' (install on the node's
   * machine), 'server' (add a model server), and always 'skip'. What the "Set up AI" choice offers,
   * in Settings and on a first run's AI step.
   */
  aiSetupOptions: Accessor<AiSetupOption[]>;
  /**
   * The model-admin actions with a call in flight, by name — `'saveAiModel' in modelAdminStore.pending`.
   * What a control's spinner should read, so it spins for its own call and not for everyone's.
   */
  pending: Accessor<string[]>;
  /** True while any model-admin call is in flight. Prefer `pending`. */
  loading: Accessor<boolean>;
  /** Last model-admin error, for display. Cleared at the start of each call. */
  error: Accessor<string>;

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
}

/** What it reads of the session, and what the AI step asks of it. */
export type ModelAdminSession = Pick<
  SessionStore,
  'backendPorts' | 'signInStep' | 'serverUrl' | 'holdForAiSetup' | 'finishSetup'
>;

/** What it reads of the shell store: whether the settings overlay is open. */
export interface ModelAdminShell {
  activeView: Accessor<string | null>;
  /** WE's settings panel, which counts as the settings page. */
  appSettingsOpen?: Accessor<boolean>;
}

export interface ModelAdminStoreDeps {
  reactivity: ReactivityPort;
  /** Where a first run's AI answer is kept, and the timer bounding how long it is asked. */
  platform: Pick<PlatformPort, 'storage' | 'timers'>;
  sessionStore: ModelAdminSession;
  shellStore: ModelAdminShell;
}

export function createModelAdminStore(deps: ModelAdminStoreDeps): ModelAdminStore {
  const { reactivity, platform } = deps;
  const calls = createRuntimeCalls(reactivity, 'ModelAdminStore');
  const admin = createModelAdmin({
    reactivity,
    calls,
    sessionStore: deps.sessionStore,
    shellStore: deps.shellStore,
    platform,
  });
  return { ...admin, pending: calls.pending, loading: calls.loading, error: calls.error };
}
