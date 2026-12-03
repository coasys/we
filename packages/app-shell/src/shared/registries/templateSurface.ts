/**
 * What a template is allowed to say — the trust boundary, as data.
 *
 * ## The problem this exists for
 *
 * Templates and themes arrive from a marketplace or sync in from peers, and are then rendered with
 * whatever the host put in the store bag. Every member of every store was in that bag: 388 of them,
 * including `runtimeStore.trustAgent`, `runtimeStore.importDatabase`, `accountStore.removeAccount`,
 * `sessionStore.token` and `datasetStore.agentSettings` (which carries the Claude API key). A
 * template that renders normally could log you out, wipe a space, trust an attacker's DID, or put
 * your API key in a URL — as a side effect of painting, with no click and no user intent.
 *
 * VISION's claim is that a template is *safe to install from a stranger*. Nothing enforced that.
 * This file is the enforcement, and it is deliberately one file: an allowlist scattered across
 * thirteen stores is not reviewable, and the whole point is that a person can read it.
 *
 * ## How it holds together
 *
 * - **Absent, not blocked.** A member the tier does not grant is simply not in the bag. That
 *   matches the renderer's existing semantics — an unresolvable path is `undefined`, a reference to
 *   an uninstalled module resolves to nothing — and leaves a hostile template no error channel to
 *   probe.
 * - **State is tagged, actions are not.** Only members declared `state` are marked with
 *   `markReactive`, and `walkPath` now calls only tagged accessors. That closes the other half of
 *   the hole: a store read used to *invoke* any function it walked past, so naming a zero-argument
 *   method in one called it during paint.
 * - **Groups are the grant unit, per-member declarations are the mechanism.** Nobody can review a
 *   list of 388 method names; "this template can manage your library and your account" is
 *   reviewable. Groups are what a marketplace listing will show a human when chrome templates
 *   become installable.
 * - **`destructive` cuts across groups**, so a host can demand its own confirmation for those
 *   regardless of tier — in host chrome, where a theme's CSS cannot restyle it.
 *
 * ## Keeping it honest
 *
 * `templateSurface.test.ts` asserts that every member of every store interface appears here. A new
 * store member fails that test until it is classified, so this cannot quietly fall behind the code
 * it describes — the failure mode an allowlist beside the thing it allows usually has.
 *
 * ## What another host provides
 *
 * This file is WE's bag. Which of its members a template may expect of any host is a separate
 * question, answered by the capability profiles (`profiles/` in `@we/schema-shared`): seven versioned
 * member lists, each member keeping the group it has here. `capabilityProfiles.test.ts` holds the
 * two together. A member outside every profile is WE-host-only, and the validator says so.
 */
import { RENDERER_BINDING_NAMES } from '@we/backend-shared';
import { memberAmbient, memberKind } from '@we/module-shared';
import {
  claimGesture,
  isExpressionToken,
  markReactive,
  parseExpression,
  referencedPaths,
  REFUSED,
} from '@we/schema-shared';

import { admitsChosen, operationMemberSpec, operationSurfaceEntries } from './operationGroups';

/**
 * What a group of capabilities lets a template do, in the words a person would use.
 *
 * Additive by contract: adding a member to a group is a minor change, moving or removing one is
 * breaking, the same discipline the schema operators follow. These names will end up in front of
 * users at install time, so they are written for that rather than for the code they gate.
 */
export const CAPABILITY_GROUPS = {
  content: 'Read and write the content of this space',
  navigation: 'Move around the app and between spaces',
  'view-state': 'Remember what you are looking at',
  signals: 'React to things, and define what a reaction means here',
  presence: 'See who else is here and say what you are doing',
  identity: 'Read profiles of people in this space',
  'space-settings': 'Change the name, look and defaults of THIS space',
  appearance: 'Choose which template and theme you are looking at',
  'space-admin': 'Change settings in spaces other than this one',
  library: 'Install, publish and remove templates and themes on your account',
  agent: 'Change your own profile, settings and preferences',
  session: 'Sign in and out, and manage local accounts',
  'runtime-admin': 'Administer the backend — trust, network, AI models, the database',
  editor: 'Drive the template and theme editing surface',
  'host-layout': "Move and resize the app's own panels and docks",
  clipboard: 'Put text on your clipboard when you ask it to',
  keys: 'See your identity and its key log, and ask to make or change it — you confirm every change yourself',
  devices: 'See the devices that act as you, and ask to add or remove one — you confirm every change yourself',
  bots: 'See the bots that act for you and what they did, and change, pause or revoke what each may do, and revoke its key',
} as const;

export type CapabilityGroup = keyof typeof CAPABILITY_GROUPS;

/**
 * What an ordinary space template gets: everything needed to render a community and take part in
 * it, and nothing that changes the app, the account or the machine.
 *
 * `space-settings` and `appearance` are here because of what WE claims to be. A community's
 * template offering "rename this space", "give it an avatar", "here are the templates and themes
 * this space has, pick one" is not a privilege escalation — it is the product. Drawing the line
 * beneath those would mean a community can shape everything about its space except how the space
 * is configured, which would have to be done from host chrome that looks nothing like the rest of
 * it. WE's own default template is the proof: it lands entirely inside this tier, and it has a
 * complete settings surface.
 *
 * What keeps them safe is scope rather than exclusion. `space-settings` actions are pinned to the
 * space on screen (see `arity` below), so a template cannot reconfigure a space you are not in;
 * `appearance` changes which template and theme *you* are looking at, from what you already have,
 * and cannot install, publish or delete anything. Those remain `space-admin` and `library`, at the
 * chrome tier.
 */
export const SPACE_TIER: readonly CapabilityGroup[] = [
  'content',
  'navigation',
  'view-state',
  'signals',
  'presence',
  'identity',
  'space-settings',
  'appearance',
];

/**
 * What host-authored chrome gets — the sidebar, settings, the marketplace, the boot screen.
 *
 * Everything, today, because all chrome is bundled with the app. When chrome becomes a marketplace
 * category the grant becomes per-template: `meta.requires` names groups, the install screen shows
 * them, and the bag is built from what was granted. Nothing here needs to change for that — which
 * is the reason for expressing the tiers as group lists rather than as two hand-written bags.
 */
export const CHROME_TIER: readonly CapabilityGroup[] = [
  ...SPACE_TIER,
  'host-layout',
  'space-admin',
  'library',
  'agent',
  'session',
  'runtime-admin',
  'editor',
  /*
    Chrome only, for now. Harmless in itself, but a template able to write to the clipboard can show
    one thing beside its copy button and put another there — what you paste into a terminal is not
    what you read. A community's template is the one whose author you have not vetted, so it waits
    until somebody decides it should have it.
  */
  'clipboard',
  /*
    Chrome only, and decided so: a space template learns nothing of who a person is beyond their
    profile — not their identifier, not their devices, not that a key log exists.

    Chrome includes an installed app and its pages (`judgeBundle`), not only what ships with WE: one
    bag serves every chrome template, so an app the person installed can ask for a change as WE's own
    Settings can. The guard is the change itself: the backend asks the person wherever it keeps the
    master key and shows what will be signed, and nothing is signed without them. Narrowing these to
    the app's own chrome waits for grants per template, which this tier list is shaped for.
  */
  'keys',
  'devices',
  /*
    Chrome only, like devices. Unlike a device change, a grant change is not confirmed again where
    the master key is kept: the backend that runs the bot holds the grant and takes it from the
    person's own session. So no space template may name it, and revoking is marked destructive.
  */
  'bots',
];

/** Host wiring: never in any template bag, at any tier. */
const WIRING = 'wiring' as const;

interface MemberSpec {
  group: CapabilityGroup;
  /** `state` is read in expressions and tagged reactive; `action` is called through `$invoke`. */
  kind: 'state' | 'action';
  /**
   * Irreversible, or expensive to reverse. Not a grant of its own — a flag the host reads to decide
   * whether to demand confirmation it owns.
   */
  destructive?: true;
  /**
   * Safe to run with nobody asking: it changes what this agent is looking at and nothing else.
   *
   * Every other action runs only while somebody is doing something — a press, a key, typing — and is
   * refused when an image finishing loading or a field taking focus on mount tries to call it. That is
   * the default because an unclassified action is one nobody has thought about, and the safe answer
   * to an undecided question is "not without a person". See `gesture.ts` in `@we/schema-shared`.
   *
   * What qualifies: navigating, opening and closing the app's own surfaces, reporting a measurement,
   * editing a draft that nothing has saved. What never does, however small: anything stored — in a
   * shared space or in this agent's own settings, since a template that quietly makes itself your
   * default template has written nothing to the space and taken over everything — and anything that
   * leaves the device or reaches one: publishing presence, starting a call, the clipboard, a download.
   */
  ambient?: true;
  /**
   * Arguments this action may be given; anything beyond is dropped.
   *
   * There is one thing this is for. Every space-configuring action takes the space as a trailing
   * optional argument — `updateSpaceMeta(updates, spaceUuid?)`,
   * `setModuleEnabled(id, enabled, spaceUuid?)` — omitted meaning "the space on screen". That default is exactly right for a template and the
   * argument is exactly wrong: it is the difference between "this community's template configures
   * this community" and "any space you visit can rename every other space you are in".
   *
   * Truncating is better than validating the uuid, because there is nothing to validate against
   * that a template could not also read. Removing the ability to name a space at all leaves only
   * the default, which is the sentence the tier is trying to be.
   *
   * Lifted by the `space-admin` grant, which is that same sentence negated — "change settings in
   * spaces other than this one" — and which only the chrome tier holds. Settings' per-space page
   * exists to configure a space you are *not* standing in, and reaches every one of these actions
   * with the uuid of the row that was clicked; truncated there, each control silently wrote to
   * whichever space was on screen instead. A grant that names the capability and a mechanism that
   * refuses it regardless is not two safeguards, it is one of them being wrong.
   */
  arity?: number;
  /**
   * The first argument is a chat-open request (`chatStore.openChat`), rewritten before the store
   * sees it.
   *
   * A `draft` it carries becomes `prefill` — words in the composer, at every tier: a question a
   * template supplies is something a person reads and presses Send on, never something that sends
   * itself. And below `space-admin`, the `datasetId` it names is replaced by the space on
   * screen — the same pin `arity` puts on a trailing `spaceUuid`, for the same sentence: a space
   * template may ask about the space it is in, and may not choose another's chat or the global one.
   */
  chatRequest?: true;
  /**
   * One argument is a trailing `options` object the host partly owns: keys in `drop` are struck
   * from what the template passed, keys in `set` are stamped over it — the wrapper writes them
   * last, so neither can be said from a template's side. `at` is the argument's position.
   */
  options?: { at: number; drop?: readonly string[]; set?: Record<string, unknown> };
}

type Classification = MemberSpec | typeof WIRING;

const state = (group: CapabilityGroup): MemberSpec => ({ group, kind: 'state' });
const action = (group: CapabilityGroup): MemberSpec => ({ group, kind: 'action' });
const destructive = (group: CapabilityGroup): MemberSpec => ({ group, kind: 'action', destructive: true });
/** An action safe to run unasked — see {@link MemberSpec.ambient}. */
const ambient = (group: CapabilityGroup): MemberSpec => ({ group, kind: 'action', ambient: true });
/**
 * An action pinned to the space on screen: its trailing `spaceUuid` argument is unreachable, unless
 * the bag holds `space-admin` — see {@link MemberSpec.arity}.
 */
const hereOnly = (group: CapabilityGroup, arity: number): MemberSpec => ({ group, kind: 'action', arity });

/**
 * Every member of every store, classified.
 *
 * Ordered as the store declares them so the two read side by side. `wiring` is the common answer
 * and deliberately so: a store's public interface is how the *host* drives it, and only a fraction
 * of that is vocabulary a template should have.
 */
export const TEMPLATE_SURFACE: Record<string, Record<string, Classification>> = {
  sessionStore: {
    bootState: state('session'),
    signInStep: state('session'),
    bootError: state('session'),
    passwordError: state('session'),
    loginError: state('session'),
    loginLoading: state('session'),
    createAgentError: state('session'),
    createAgentLoading: state('session'),
    // The person signed in. Templates read the neutral host value `me`, which every host provides.
    me: WIRING,
    ownDids: state('identity'),
    host: state('session'),
    hostAccount: state('session'),
    isGuest: state('session'),
    identityCapabilities: state('session'),
    isDevelopment: state('session'),
    devFeatures: state('session'),
    devTools: state('session'),
    setDevTools: action('session'),
    testPeople: state('session'),
    setTestPeople: action('session'),
    credentialEntered: state('session'),
    credentialConfirmed: state('session'),
    // Signs in with the host field's password. No argument, so nothing a template collected can be
    // handed to it — see `credential.ts`.
    unlock: action('session'),
    // Only asks a field to show what is wrong with it.
    touchCredential: ambient('session'),
    // The two that take a password as an argument. Host code only, at every tier: an action a
    // template could pass a password to is an action a template-drawn password field could feed,
    // which is the whole attack the host field exists to close.
    login: WIRING,
    createAgent: WIRING,
    clearPasswordError: ambient('session'),
    finishSetup: action('session'),
    // Decided by the runtime store from what the node has; a template leaves the step, never enters it.
    holdForAiSetup: WIRING,
    logout: action('session'),
    retryBoot: action('session'),

    // Credentials and backend handles. `token` is an executor grant for `domain: '*', can: ['*']`,
    // and `port`/`serverUrl` are how to reach it — a template that could read them could hand a
    // peer full control of the node. There is no tier where this is template vocabulary.
    token: WIRING,
    port: WIRING,
    serverUrl: WIRING,
    client: WIRING,
    agentSession: WIRING,
    lifecycle: WIRING,
    backendPorts: WIRING,
    ephemeralPort: WIRING,
    refreshMe: WIRING,
    markReady: WIRING,
    onSessionUnlocked: WIRING,
  },

  accountStore: {
    canManageAccounts: state('session'),
    accounts: state('session'),
    activeAccount: state('session'),
    hasOtherAccounts: state('session'),
    accountsLoaded: state('session'),
    isFirstRun: state('session'),
    busy: state('session'),
    switchingTo: state('session'),
    creating: state('session'),
    error: state('session'),
    pendingRemoval: state('session'),
    refresh: ambient('session'),
    createAccount: action('session'),
    switchAccount: action('session'),
    removeAccount: destructive('session'),
    requestRemoval: ambient('session'),
    cancelRemoval: ambient('session'),
    confirmRemoval: destructive('session'),
    clearError: ambient('session'),

    // Called by ProfileStore to mirror the profile onto the locked sign-in screen.
    syncDisplay: WIRING,
  },

  runtimeStore: {
    canAdminister: state('runtime-admin'),
    canManageTrust: state('runtime-admin'),
    canManageNetwork: state('runtime-admin'),
    canRestartNetwork: state('runtime-admin'),
    canManageApps: state('runtime-admin'),
    canManageLanguages: state('runtime-admin'),
    canManageAi: state('runtime-admin'),
    canConfigureAi: state('runtime-admin'),
    canConfigureExecutor: state('runtime-admin'),
    executorOnServer: state('runtime-admin'),
    unsupportedCapabilities: state('runtime-admin'),
    aiModels: state('runtime-admin'),
    aiTasks: state('runtime-admin'),
    aiForm: state('runtime-admin'),
    aiFormComplete: state('runtime-admin'),
    aiFormDirty: state('runtime-admin'),
    aiEndpointOptions: state('runtime-admin'),
    canDiscoverAiModels: state('runtime-admin'),
    aiDiscoveredModelOptions: state('runtime-admin'),
    aiDiscoveredModelHint: state('runtime-admin'),
    aiRecommendedModel: state('runtime-admin'),
    aiCanPull: state('runtime-admin'),
    aiPullText: state('runtime-admin'),
    canManageAiEndpoints: state('runtime-admin'),
    aiEndpoints: state('runtime-admin'),
    aiDetectedEndpoints: state('runtime-admin'),
    aiInstallLinks: state('runtime-admin'),
    aiEndpointForm: state('runtime-admin'),
    aiEndpointFormComplete: state('runtime-admin'),
    aiEndpointFormDirty: state('runtime-admin'),
    aiMaxContextError: state('runtime-admin'),
    aiApiKeyError: state('runtime-admin'),
    aiServiceOptions: state('runtime-admin'),
    canUseLocalAi: state('runtime-admin'),
    canConfigureLocalAi: state('runtime-admin'),
    localAi: state('runtime-admin'),
    aiSetupOptions: state('runtime-admin'),
    languages: state('runtime-admin'),
    trustedAgents: state('runtime-admin'),
    authorizedApps: state('runtime-admin'),
    networkMetrics: state('runtime-admin'),
    peerInfos: state('runtime-admin'),
    peerInfosReadable: state('runtime-admin'),
    pending: state('runtime-admin'),
    loading: state('runtime-admin'),
    error: state('runtime-admin'),
    canBackUp: state('runtime-admin'),
    logLevels: state('runtime-admin'),
    backupStatus: state('runtime-admin'),
    mcpEnabled: state('runtime-admin'),
    mcpPort: state('runtime-admin'),
    executorRestartPending: state('runtime-admin'),
    executorConfigFile: state('runtime-admin'),
    executorConfigRows: state('runtime-admin'),
    executorLogTail: state('runtime-admin'),
    canRestartExecutor: state('runtime-admin'),
    pendingConsent: state('runtime-admin'),
    consentSecret: state('runtime-admin'),
    loadAiModels: ambient('runtime-admin'),
    loadAiTasks: ambient('runtime-admin'),
    newAiModel: ambient('runtime-admin'),
    editAiModel: ambient('runtime-admin'),
    setAiFormField: ambient('runtime-admin'),
    discoverAiModels: action('runtime-admin'),
    pullAiModel: action('runtime-admin'),
    closeAiForm: ambient('runtime-admin'),
    saveAiModel: action('runtime-admin'),
    removeAiModel: destructive('runtime-admin'),
    setDefaultAiModel: action('runtime-admin'),
    removeAiTask: destructive('runtime-admin'),
    detectAiEndpoints: action('runtime-admin'),
    addDetectedEndpoint: action('runtime-admin'),
    newAiEndpoint: ambient('runtime-admin'),
    editAiEndpoint: ambient('runtime-admin'),
    setAiEndpointField: ambient('runtime-admin'),
    setAiService: ambient('runtime-admin'),
    closeAiEndpointForm: ambient('runtime-admin'),
    saveAiEndpoint: action('runtime-admin'),
    removeAiEndpoint: destructive('runtime-admin'),
    loadLocalAi: ambient('runtime-admin'),
    installLocalAi: action('runtime-admin'),
    startLocalAi: action('runtime-admin'),
    stopLocalAi: action('runtime-admin'),
    removeLocalAi: destructive('runtime-admin'),
    // Called by setting up an account, once its profile is published: host code only.
    openAiStep: WIRING,
    skipAiSetup: action('runtime-admin'),
    finishAiSetup: action('runtime-admin'),
    loadLanguages: ambient('runtime-admin'),
    installLanguage: action('runtime-admin'),
    removeLanguage: destructive('runtime-admin'),
    loadTrustedAgents: ambient('runtime-admin'),
    trustAgent: destructive('runtime-admin'),
    untrustAgent: destructive('runtime-admin'),
    loadAuthorizedApps: ambient('runtime-admin'),
    revokeApp: destructive('runtime-admin'),
    removeApp: destructive('runtime-admin'),
    loadNetworkMetrics: ambient('runtime-admin'),
    copyNetworkMetrics: action('runtime-admin'),
    restartNetwork: destructive('runtime-admin'),
    loadPeerInfos: ambient('runtime-admin'),
    copyPeerInfos: action('runtime-admin'),
    addPeerInfos: action('runtime-admin'),
    setMcpEnabled: action('runtime-admin'),
    setLogLevel: action('runtime-admin'),
    removeLogLevel: action('runtime-admin'),
    exportDatabase: action('runtime-admin'),
    importDatabase: destructive('runtime-admin'),
    setMcpPort: action('runtime-admin'),
    restartExecutor: destructive('runtime-admin'),
    setExecutorConfigValue: action('runtime-admin'),
    loadExecutorLogTail: ambient('runtime-admin'),
    approveConsent: destructive('runtime-admin'),
    denyConsent: action('runtime-admin'),
    dismissConsentSecret: ambient('runtime-admin'),
  },

  datasetStore: {
    datasets: state('navigation'),
    orderedDatasets: state('navigation'),
    currentDataset: state('content'),
    currentDatasetUri: state('content'),
    currentDatasetCid: state('content'),
    currentDatasetEntities: state('content'),
    currentDatasetEntitiesLoaded: state('content'),
    isWeSpace: state('navigation'),
    joinedSpaceCids: state('navigation'),
    datasetsLoaded: state('navigation'),
    systemDatasetUuids: state('navigation'),
    globalSpaceConfigured: state('navigation'),
    globalSpaceId: state('navigation'),
    marketplaceConfigured: state('navigation'),
    marketplaceId: state('navigation'),
    marketplaceJoined: state('navigation'),
    switchDataset: ambient('navigation'),
    reorderDatasets: action('agent'),
    removeDataset: destructive('space-admin'),

    /*
      Agent settings and the datasets that hold them.

      `agentSettings` is what is private to the agent, and once carried an API key. Exposed, a
      template needed one styled element — `bgImage: { $: '`https://…?k=${datasetStore.agentSettings.claudeApiKey}`' }`
      — to exfiltrate it on paint. Any URL-valued prop is a network channel, so this is not fixable
      by watching for suspicious actions.

      The root handle goes with it, and not only for tidiness: it is what a `$query`'s `dataset`
      option resolves against, so leaving it reachable would let a template read the same settings
      the long way round. `agent`-tier surfaces that genuinely need a setting expose it as a named
      accessor rather than the whole record.
    */
    agentSettings: WIRING,
    refreshAgentSettings: WIRING,
    /*
      The agent's own root dataset. Chrome tier, because settings genuinely needs it — the datasets
      list marks which row is your root by comparing ids — and a space's template has no reason to
      hold a handle to your private dataset.
    */
    rootDataset: state('agent'),
    /*
      The agent's personal space — notes, the Pocket. The same tier as the root and for a stronger
      reason: the root holds settings, this holds what a person wrote. A space's template with this
      handle could read every note through `$query`'s `dataset` option, so only chrome and module
      panels, which render at the chrome tier, have it.
    */
    personalDataset: state('agent'),
    // The personal space's schema install, for the agent-data kernel to wait on. Not for templates.
    whenPersonalDataset: WIRING,
    testDataset: WIRING,
    /*
      The global discovery space and the marketplace — shared neighbourhoods holding nothing of this
      agent's, so nothing here needs the protection `agentSettings` has.

      They were `WIRING` alongside it, on the reasoning above, and that broke two pieces of chrome
      without anything noticing: the create-space modal reads `globalDataset` to decide whether to
      offer "list in the global space", and the marketplace shelf queries with
      `dataset: 'datasetStore.marketplaceDataset'`. Both resolved to nothing — the modal never
      offered the listing and the shelf's queries had no dataset to run against. The tier-fit test
      did not see it because it walked neither the slot nodes nor a query's `dataset` path; it walks
      both now.

      `navigation` because a template already reaches the same space as `globalSpaceId`; `library`
      because reading the marketplace's listing is the act the library group names.
    */
    globalDataset: state('navigation'),
    marketplaceDataset: state('library'),
    updateAgentSettings: WIRING,
    clearCurrentDataset: WIRING,
    trackDataset: WIRING,
    onDatasetRemoved: WIRING,
    readDatasets: WIRING,
    initSystemDatasets: WIRING,
    loadDatasets: WIRING,
    subscribeToChanges: WIRING,
    getDatasetOrder: WIRING,
  },

  profileStore: {
    profiles: state('identity'),
    // Host plumbing, not template surface: the narrow read behind `$agent` and the module identity
    // port. A template that wants one agent writes `$agent`, which fetches a profile it has not got
    // — this only reads the cache, so exposing it would add a second spelling that silently answers
    // nothing for anybody who has not been fetched yet.
    profileFor: WIRING,
    // Host plumbing for grouping authors by person in code. A template reaches the same answer
    // through `$agent` and `identity.profiles`, which answer a device's DID as its person, and
    // `identity.ownDids`, which holds every DID that is the viewing person.
    personOf: WIRING,
    didsOf: WIRING,
    ownProfile: state('identity'),
    ownProfileLoaded: state('identity'),
    fetchProfile: ambient('identity'),
    pendingAvatar: state('agent'),
    setPendingAvatar: action('agent'),
    // 'agent' rather than 'identity': needsName reports something about the viewer's own account
    // and its two actions write to it, which is the agent group's whole distinction from reading
    // the directory. A template that merely paints has no business asking whether you are unnamed.
    needsName: state('agent'),
    saveNameFromPrompt: action('agent'),
    dismissNamePrompt: action('agent'),
    updateOwnProfile: action('agent'),
    updateProfileImage: action('agent'),
    clearProfileImage: action('agent'),
    updateOwnLocation: action('agent'),
    completeAccountSetup: action('session'),
  },

  spaceStore: {
    // ── content ──
    currentSpace: state('content'),
    memberDids: state('identity'),
    // The host's own join of the two below; a template joins them itself.
    members: WIRING,
    createPost: action('content'),
    updatePost: action('content'),
    deleteCollection: destructive('content'),
    setAttending: action('content'),
    readMarkers: state('content'),
    markRead: action('content'),
    unreadNodeIds: state('content'),
    myMentions: state('content'),
    uploadFile: action('content'),
    taskStates: state('content'),
    // Where a space's things are and which record plays which part — read by any template that
    // shows the space at all, so `content` for the reason the space's vocabulary is.
    root: state('content'),
    rootLoaded: state('content'),
    firstScreenOpen: state('content'),
    // The host's own read. A template asks for the space's `SpaceLandmark` records with a query.
    landmarks: WIRING,
    landmarksLoaded: WIRING,
    taskWorkflowEnabled: state('content'),
    offeredTaskStates: state('content'),
    taskStatesLoaded: state('content'),
    /*
      Who is on what. Reading the kinds is `content` for the reason reading states is. Giving your own
      answer is `ops.core.respond`; assigning somebody is this store action (the operation's untick is
      destructive by its effects), content too, as any member may drag a card. The operations refuse
      one member answering for another themselves.
    */
    involvementTypes: state('content'),
    offeredInvolvementTypes: state('content'),
    involvementTypesLoaded: state('content'),
    // Who holds which standing in the space — read by any template that shows a member's badge, so
    // `content` for the reason the space's vocabulary is.
    // The host's own view of the roles; a template queries the `Role` and `RoleGrant` records.
    roles: WIRING,
    myRoles: state('content'),
    rolesLoaded: state('content'),
    // What the space's policy allows — read by any template deciding what to offer, through `can()`.
    policy: state('content'),
    setInvolvement: action('content'),
    mutedDids: state('content'),
    mutedAgents: state('content'),
    setAgentMuted: action('content'),
    exportCallTranscript: action('content'),
    exportInterpretationLog: action('content'),
    // A board is a collection like a call, and arranging one is content work rather than
    // administration: any member may open one and drag cards on it.
    openBoardFor: action('content'),
    /*
      Extraction's hook, and host wiring rather than a template's business: a template that wanted a
      board would call `openBoardFor`, which asks. This one *decides* — it consults whether the
      collection holds a task and creates the board and its columns without being asked — which is
      right for a pass that just wrote work and wrong for a schema rendering a page.
    */
    ensureBoardFor: WIRING,
    // The other half of naming a state: the space's own board grows a column for it. Reached from
    // `createTaskState`, never from a schema, which has `ops.core.addBoardColumn` for a board it can see.
    addStateToSpaceBoard: WIRING,
    removeBoardColumn: action('content'),
    moveCardToColumn: action('content'),
    approveTaskMove: action('content'),
    withdrawTaskMove: action('content'),
    archivedWorkflows: state('content'),
    setWorkflowArchived: action('space-settings'),
    setTaskWorkflowRule: action('space-settings'),
    addTaskStateEvidence: action('signals'),
    removeTaskStateEvidence: action('signals'),
    addTaskToColumn: action('content'),

    // ── signals ──
    setSignalTypeRetired: action('signals'),
    /*
      The vocabulary of states, the third of the same kind — a community naming what it means by
      something, alongside its reactions and its connections.

      Reading the states is `content`, not `signals`: a card showing which state a task is in is for
      every member, and a board that could not read them would be unable to draw a column. Naming a
      new one is the act that commits the community to a word, so it sits with the other two.
    */
    createTaskState: action('signals'),
    // Changing one is the same act as naming one — and it is how a state gets a colour at all, which
    // is why the workshop's key can reach it from a canvas rather than only from Settings.
    updateTaskState: action('signals'),
    setTaskStateRetired: action('signals'),
    reorderTaskStates: action('signals'),
    // The fourth vocabulary of the family, and the same act as naming a state.
    createInvolvementType: action('signals'),
    updateInvolvementType: action('signals'),
    setInvolvementTypeRetired: action('signals'),
    /*
      Who holds which role is who may change the space, so naming roles and granting them are the
      space's own settings: the same tier as renaming it. They act on the space on screen and take no
      space id, so there is nothing to truncate.
    */
    createRole: action('space-settings'),
    updateRole: action('space-settings'),
    grantRole: action('space-settings'),
    revokeRole: action('space-settings'),
    setPolicyPreset: action('space-settings'),

    // ── navigation ──
    spaceList: state('navigation'),
    mySpaces: state('navigation'),
    personalSpaces: state('navigation'),
    sharedSpaces: state('navigation'),
    orderedSidebarItems: state('navigation'),
    routeSpaceUnjoined: state('navigation'),
    spacePath: state('navigation'),
    joiningSpace: state('navigation'),
    joinSlow: state('navigation'),
    joinError: state('navigation'),
    joinSpace: action('navigation'),
    navigateToSpace: ambient('navigation'),
    openRecordRef: ambient('navigation'),
    canAdministerSpace: ambient('navigation'),
    canAdministerCurrentSpace: state('navigation'),
    copyShareLink: action('navigation'),
    copyGuestLink: action('navigation'),
    activeModules: state('navigation'),
    moduleLaunchers: state('navigation'),
    launchModule: action('navigation'),
    /*
      The space's sections, and the nav projection over them — both `navigation`, which is the
      lowest tier any shell needs and deliberately so.

      A shell template's entire job includes drawing the nav strip, so refusing it here would mean
      no template could render its own sections without an elevated grant. There is nothing to
      protect: the list is what the space already shows every member, and `spaceViews` carries the
      view schemas the renderer is about to walk anyway.
    */
    spaceViews: state('navigation'),
    viewNav: state('navigation'),
    /*
      Every view that could render here, as opposed to the ones this space offers.

      Same tier: it is the host's route-building input rather than a secret, and a shell that wanted
      to draw "sections you could turn on" is asking a reasonable question about its own space.
    */
    routableViews: state('navigation'),
    /** The ids the community has here, which every section's own route body is gated on. */
    enabledViewIds: state('navigation'),
    requiredModules: state('navigation'),
    missingModules: state('navigation'),

    // ── space-admin ──
    spaceDefaultTemplateId: state('space-settings'),
    spaceDefaultThemeId: state('space-settings'),
    creatingSpace: state('space-admin'),
    foreignSpacePrefill: state('space-settings'),
    sharingOptions: state('space-admin'),
    defaultSharing: state('space-admin'),
    starterChoices: state('space-admin'),
    enabledModules: state('space-admin'),
    /*
      Reading it is `space-settings`, writing it is still admin-gated below.

      Not `space-admin` like `enabledModules` beside it, and the difference is the audience: a card
      showing "interpreting automatically" is for every member, not only whoever may change it. The
      results are written into everyone's copy of the space, so whether it is on is not an
      administrator's secret — it is a fact about the space, like its name.

      Caught by `tierFit`, which refused the default template's read when this was `space-admin`.
      Exactly the check working: an unreadable member fell out as a failing test rather than as an
      indicator that silently never rendered.
    */
    // Templates read the field off the space record: `spaceSettings.currentSpace.autoInterpret`.
    autoInterpret: WIRING,
    /*
      `content`, not `space-settings`, and the difference is who may press it.

      The space-wide default above administers the space. This is one conversation's own answer,
      written on that collection by whoever is in it: stopping a standing pass mid-meeting is about
      that meeting, and gating it on administering the space makes the honest response "leave the
      call". The space's own collection is the exception, and the store refuses that one to anybody
      who does not administer the space — `canSetInterpretationFor` says so up front.
    */
    autoInterpretFor: ambient('content'),
    canSetInterpretationFor: ambient('content'),
    /*
      A capability's settings, at each of the three levels a screen can edit.

      `space-settings` for all three reads: the rows carry what the community decided, which every
      member can already see on the space, and the two personal lists are this agent's own answers
      about themselves. None of them is a grant to change anything — the setters below are.
    */
    spaceModuleSettings: state('space-settings'),
    myModuleSettings: state('space-settings'),
    agentModuleSettings: state('space-settings'),
    interpretationTargets: state('space-settings'),
    setInterpretationTarget: action('space-settings'),
    moduleInstallSettings: state('space-admin'),
    createSpace: action('space-admin'),
    shareSpace: action('space-admin'),
    initializeAsWeSpace: action('space-settings'),
    removeSpace: destructive('space-admin'),
    /*
      The host's half of setting the space's picture: what the record stores for the one chosen.
      Writes nothing — `ops.core.setSpaceImage` does, pinned to the space on screen as every
      operation a space template holds is.
    */
    prepareSpaceImage: action('space-settings'),
    updateSpaceMeta: hereOnly('space-settings', 1),
    setModuleEnabled: hereOnly('space-settings', 2),
    setAutoInterpret: hereOnly('space-settings', 1),
    setThreadMode: hereOnly('space-settings', 1),
    setAutoInterpretFor: action('content'),
    /*
      Writing one. `hereOnly` on the community setter for the reason every other community write has
      it: the space id is the last parameter, so a template that could pass one could reconfigure a
      space it is not rendering — and this one can switch a capability off for every member.

      Three arguments before the id, since a setting is named by its group and its key and the third
      is the value; omitting the value clears the level rather than writing a falsy one.
    */
    setSpaceModuleSetting: hereOnly('space-settings', 3),
    setMyModuleSetting: hereOnly('space-settings', 3),
    // Personal and global, so there is no space id to withhold in the first place.
    setAgentModuleSetting: action('space-settings'),
    /*
      Which sections the space has, and in what order — the community's decision, so the same tier
      and the same arity guard as `setModuleEnabled`.

      The settings *list* — every section with both layers' answers — travels on each `spaceList`
      row rather than being a member of its own, exactly as `modules` does: the page configures the
      space you clicked, which is usually not the one you are standing in.
    */
    setViewEnabled: hereOnly('space-settings', 2),
    reorderViews: hereOnly('space-settings', 1),
    removeSpaceFromGlobal: destructive('space-admin'),

    // ── agent: this agent's own preferences, private to them ──
    installedModules: state('agent'),
    setModuleInstalled: action('agent'),
    setModuleVisible: hereOnly('space-settings', 2),
    /** Hiding a section for yourself. Private, and never removes it for anybody else. */
    setViewVisible: hereOnly('space-settings', 2),

    updateSpaceInCache: WIRING,
    loadSpaces: WIRING,
    prepareSpaceAt: WIRING,
  },

  shapeStore: {
    // ── the models this space carries, and both editing surfaces over them ──
    // All 'space-settings': defining what a "Sighting" is in this community is the same act as
    // renaming the space — the community shaping its own container, pinned to the space on screen.
    spaceShapes: state('space-settings'),
    shapesLoaded: state('space-settings'),
    shapeDraft: state('space-settings'),
    editingShapeId: state('space-settings'),
    draftErrors: state('space-settings'),
    savingShape: state('space-settings'),
    aiAvailable: state('space-settings'),
    generating: state('space-settings'),
    hintEntities: state('space-settings'),
    /*
      'content' rather than 'space-settings', unlike everything else on this store.

      Capability groups name what a template is being trusted with, and this is read to *render*: a
      feed showing what an interpretation pass found on a call needs the list of models it could have
      found, the same way it needs `recordStore.displays` to draw one. Grouping it with the model
      wizard would make an ordinary card list ask for the capability that edits a space's vocabulary.
    */
    interpretationCandidates: state('content'),
    interpretationCandidatesLoaded: state('content'),
    // Answers for a dataset that is not on screen — host plumbing, not a template's to aim.
    interpretationCandidatesFor: WIRING,
    provideInterpretationEnroller: WIRING,
    interpretationNeedsIdentity: state('space-settings'),
    relationshipTargets: state('space-settings'),
    identityOptions: state('space-settings'),
    nameOptions: state('space-settings'),
    draftNameMember: state('space-settings'),
    hintEditor: state('space-settings'),
    hintBusy: state('space-settings'),
    openShapeWizard: ambient('space-settings'),
    cancelShapeWizard: ambient('space-settings'),
    setShapeField: ambient('space-settings'),
    setIdentityMember: ambient('space-settings'),
    setNameMember: ambient('space-settings'),
    setInterpretable: ambient('space-settings'),
    addProperty: ambient('space-settings'),
    addRelationship: ambient('space-settings'),
    removeMember: ambient('space-settings'),
    setMemberField: ambient('space-settings'),
    reorderMembers: ambient('space-settings'),
    expandedMembers: state('space-settings'),
    memberOptions: state('space-settings'),
    confirmDiscard: state('space-settings'),
    requestCloseWizard: ambient('space-settings'),
    cancelDiscard: ambient('space-settings'),
    toggleMemberExpanded: ambient('space-settings'),
    commitDraft: ambient('space-settings'),
    replaceDraft: ambient('space-settings'),
    generateShapeDraft: action('space-settings'),
    generateShapeFields: action('space-settings'),
    generateIntent: state('space-settings'),
    requestGenerateFields: action('space-settings'),
    confirmReplaceFields: state('space-settings'),
    cancelReplaceFields: ambient('space-settings'),
    saveShapeDraft: action('space-settings'),
    addRecordTypes: WIRING,
    // Destructive in the "expensive to reverse" sense: the record goes, and although data and SDNA
    // remain, re-creating the model needs its definition re-authored.
    deleteShape: destructive('space-settings'),
    openHintEditor: ambient('space-settings'),
    closeHintEditor: ambient('space-settings'),
    hintEditorDirty: state('space-settings'),
    setHintDraft: ambient('space-settings'),
    saveHintEditor: action('space-settings'),
    resetHintEditor: action('space-settings'),
  },

  recordStore: {
    // ── 'content', not 'space-settings' ──
    // The neighbouring store defines what a "Sighting" *is*, which is the community shaping its own
    // container. Creating one is writing a record, which is the same act as posting — so it belongs
    // in the tier every template can reach, beside `spaceStore.createPost`.
    creatableEntities: state('content'),
    kinds: state('content'),
    plumbingClasses: state('content'),
    displays: state('content'),
    // SpaceStore fills this on the way past, with the lists a community owns — see `vocabulary` on
    // a property declaration. Wiring between two stores, never something a template names.
    provideVocabularies: WIRING,
    provideContentHomes: WIRING,
    recordDraft: state('content'),
    recordDraftDirty: state('content'),
    recordErrors: state('content'),
    savingRecord: state('content'),
    lastCreatedId: state('content'),
    pendingLink: state('content'),
    openRecordForm: ambient('content'),
    connectNodes: ambient('content'),
    connectNodesNow: action('content'),
    createOnCanvas: ambient('content'),
    createCardOnCanvas: action('content'),
    placeOnCanvas: action('content'),
    dragOnCanvas: action('content'),
    removeFromCanvas: action('content'),
    /*
      Destructive, where `removeFromCanvas` beside it is not, and the pair is the whole point.

      Taking a card off a canvas ends a placement; this ends the records, for everybody, with no way
      back. So the host asks — once for the whole list, which is why this exists rather than a
      template looping `record.delete` and stacking a dialog per card.
    */
    deleteRecords: destructive('content'),
    /*
      Undo over a canvas's arrangement. Not destructive: every entry it replays is itself an
      ordinary `content` write that was already granted when it was made, so guarding the replay
      would be asking a second time about a decision the reader has already taken — and asking it
      about a key press, which is the interaction least able to carry a modal.
    */
    undoCanvas: action('content'),
    redoCanvas: action('content'),
    canvasHistory: state('content'),
    resizeOnCanvas: action('content'),
    anchorOnCanvas: action('content'),
    rerouteOnCanvas: action('content'),
    retargetOnCanvas: action('content'),
    arrangeOnTree: action('content'),
    // Template-facing: a control that reports while it moves previews through this and writes on
    // release, which is what makes a slider show its result before the drag ends.
    previewCardStyle: ambient('content'),
    setCardStyle: action('content'),
    setTypeColor: action('content'),
    setSpaceTypeColor: action('content'),
    // The rest of a type's presentation in the space's key, written as the colour beside it is.
    setSpaceTypePresentation: action('content'),
    dropOnCanvas: action('content'),
    // Writes posts into the space on screen and nowhere else; what it reads from elsewhere is only
    // what this agent already holds. A space's template offering a drop target is the product.
    bringIn: action('content'),
    updateRecordField: action('content'),
    // Follows a content write — a connection's label — made through `record.update`.
    rekeyConnection: action('content'),
    setRecordEntity: ambient('content'),
    setRecordField: ambient('content'),
    setRecordPlace: ambient('content'),
    relationDraft: state('content'),
    relationErrors: state('content'),
    openRelationForm: ambient('content'),
    setRelationField: ambient('content'),
    saveRelationForm: ambient('content'),
    cancelRelationForm: ambient('content'),
    pickRelation: ambient('content'),
    removeRelationEntry: ambient('content'),
    setRelationLocation: ambient('content'),
    setRelationEntryField: ambient('content'),
    addRelationImage: ambient('content'),
    relationshipKind: state('content'),
    setRelationshipKind: ambient('content'),
    cancelRecordForm: ambient('content'),
    saveRecord: action('content'),
  },

  themeStore: {
    automaticThemes: state('appearance'),
    /*
      The pairing is the agent's own, so it sits at the agent tier with `themeScope` and
      `useTemplateTheme` rather than with `appearance`.

      The distinction is worth being exact about, because the row it configures appears in two
      places that look alike. In the shell's picker "Follow system" is *my* choice about *my*
      window; in a space's settings it is the community saying "this space's default is: follow
      each member's own system". A control repointing what "Follow system" means for me, reachable
      from a template a community wrote, would let a space quietly restyle every session I open
      afterwards. That is the whole thing the tier exists to refuse.
    */
    systemThemes: state('agent'),
    systemThemeOptions: state('agent'),
    builtInThemes: state('appearance'),
    installedThemes: state('appearance'),
    spaceThemes: state('appearance'),
    allThemes: state('appearance'),
    currentThemeId: state('view-state'),
    currentTheme: state('view-state'),
    defaultThemeId: state('library'),
    themeManagementList: state('library'),
    editingTheme: state('editor'),
    operationLoading: state('appearance'),
    themeScope: state('view-state'),
    themeScopePreference: state('view-state'),
    themeScopeGlobal: state('view-state'),
    themeScopePreviewing: state('editor'),
    // Boot timing, not a preference a template should be reading — see ThemeStore.
    templateThemePending: state('editor'),
    useTemplateTheme: state('view-state'),
    activeTemplateTheme: state('view-state'),
    setCurrentTheme: action('appearance'),
    setDefaultTheme: action('library'),
    provideTemplates: WIRING,
    provideSpaceAppearance: WIRING,
    // ── the theme a space is seen in: this agent's override per space ──
    // `appearance` with the override it lists choices for: this agent's own choice for the space on
    // screen, offered from the themes they already have.
    themeOverrideOptions: state('appearance'),
    /*
      `appearance`, not `space-admin` beside its options list: this answers "is the theme you are
      looking at one you chose here", which is a fact about the current view rather than about
      configuring some other space. The theme picker in the rail needs it to know whether to offer
      a reset, and that picker lives in the appearance tier.
    */
    spaceThemePinned: state('appearance'),
    // Beside the space-default picker it explains, in Space settings.
    spaceThemeHiddenBy: state('space-settings'),
    setSpaceThemeOverride: hereOnly('appearance', 1),
    /*
      Both are `setSpaceThemeOverride` aimed at the space on screen and nowhere else, so they sit in
      the same tier — and take no space argument at all, which is why they need no `hereOnly` arity
      guard: there is no parameter through which a template could name somebody else's space.
    */
    applyTheme: action('appearance'),
    clearSpaceThemePin: action('appearance'),
    setSystemTheme: action('agent'),
    themeMode: state('appearance'),
    displayPreferences: state('appearance'),
    themeSide: state('appearance'),
    currentThemeSides: state('appearance'),
    setThemeMode: action('agent'),
    setDisplayPreference: action('agent'),
    setThemeInstalled: action('library'),
    previewThemeScope: ambient('editor'),
    setThemeScopeGlobal: action('agent'),
    setUseTemplateTheme: action('agent'),
    /*
      Host wiring, both: the theme resolver calls them as the agent moves between spaces, and
      nothing a template could say with them is not already said by applyTheme and clearSpaceThemePin.
      They were classified as API, which listed them in the reference with a description that had to
      say "prefer something else" — the tell that a member was constrained rather than designed in.
    */
    restorePersonalTheme: WIRING,
    clearSpaceTheme: WIRING,
    // Editing a theme, and forking one, from any list of themes — a space's own included. Opening the
    // editor writes nothing; its saves are the host's own controls. And a fork only opens the host's
    // naming dialog: the theme is made by a press there, never by the template asking.
    startEditing: action('appearance'),
    themeFork: state('appearance'),
    startThemeFork: ambient('appearance'),
    cancelThemeFork: ambient('appearance'),
    // The editor tier, with `startEditing` — this is the second half of the same gesture: open the
    // theme editor, and say which role you came for. Nothing a template has any business setting.
    focusedRole: state('editor'),
    focusRole: ambient('editor'),
    changeBasePreset: action('editor'),
    updateEditingOverrides: action('editor'),
    updateEditingCss: action('editor'),
    updateEditingMeta: action('editor'),
    cancelEditing: action('editor'),
    createAndStartEditing: action('editor'),
    saveEditingTheme: action('editor'),
    saveEditingThemeAs: action('editor'),
    deleteTheme: destructive('library'),
    installFromMarketplace: action('library'),
    writeLibraryTheme: WIRING,
    // Into the space rather than into your account, which is why it sits a tier below its neighbour.
    installToSpace: action('space-settings'),
    uninstallTheme: destructive('library'),
    deleteMarketplaceTheme: destructive('library'),
    publishToMarketplace: action('library'),
    publishToSpace: action('library'),

    replaceTheme: WIRING,
    registerHistoryCallbacks: WIRING,
    applySnapshot: WIRING,
    // Host wiring, deliberately. A template's channel for a named theme is the declarative
    // `theme: { themeName }` prop, which the renderer stamps and this store then satisfies. Exposing
    // the injector itself would let a template pull any installed theme's stylesheet into the
    // document whenever it liked, which is the surface the declarative form exists to bound.
    requestNamedThemes: WIRING,
    loadInstalledThemes: WIRING,
    refreshSpaceThemes: ambient('appearance'),
  },

  templateStore: {
    personalTemplates: state('appearance'),
    spaceTemplates: state('appearance'),
    builtInTemplates: state('appearance'),
    myTemplates: state('library'),
    allTemplates: state('appearance'),
    templateManagementList: state('library'),
    refusedTemplates: state('library'),
    switcherGroups: state('appearance'),
    // Beside `switcherGroups` rather than with `currentTemplate`: it is the switcher's spelling of
    // the current id, meaningless to anything not rendering those rows.
    currentSwitcherId: state('appearance'),
    currentTemplate: state('view-state'),
    loading: state('library'),
    defaultTemplateId: state('library'),
    appTemplateId: state('library'),
    appTemplateOptions: state('library'),
    // Appearance, so every template can name the app it is in — WE's own, or a bundle's brand.
    brand: state('appearance'),
    appTemplate: WIRING,
    // The overlay opens a bundle's page through this; a template opens one with `openShellView`.
    bundlePage: WIRING,
    operationLoading: state('appearance'),
    switchTemplate: action('appearance'),
    removeTemplate: destructive('library'),
    deleteTemplate: destructive('library'),
    writeLibraryTemplates: WIRING,
    writeSpaceTemplates: WIRING,
    deleteRefusedTemplate: destructive('library'),
    installTemplate: action('library'),
    uninstallTemplate: action('library'),
    installFromMarketplace: action('library'),
    installToSpace: action('space-settings'),
    /*
      The install dialog's own three members.

      `library`, and at the chrome tier only — the dialog is host chrome by design (a dialog
      vouching for a template must not be drawn by one), so nothing at the space tier has any use
      for them, and `confirmInstall` writing on a click a space template could make is exactly the
      confirmation being bypassed. See InstallPrompt.schema.ts.
    */
    pendingInstall: state('library'),
    confirmInstall: action('library'),
    cancelInstall: ambient('library'),
    setDefaultTemplate: action('library'),
    setAppTemplate: action('library'),
    saveTemplate: action('editor'),
    saveTemplateAs: action('editor'),
    publishToSpace: action('library'),
    deleteMarketplaceTemplate: destructive('library'),
    publishToMarketplace: action('library'),
    // Queries that answer with a value, which $invoke cannot read: templateManagementList carries
    // isBuiltIn and isInstalled per row, which is the form a template can use.
    isBuiltInTemplateId: WIRING,
    isInstalled: WIRING,

    /*
      Wiring, and `updateTemplate`/`replaceTemplate` especially.

      They replace the *running* schema. Reachable from a template, that is a template rewriting
      itself or another one mid-render — which is both a trust hole and the kind of thing that makes
      a render loop impossible to reason about. Editing a template is the editor's business, and the
      editor is chrome.
    */
    updateTemplate: WIRING,
    replaceTemplate: WIRING,
    persistCurrentTemplate: WIRING,
    persistTemplate: WIRING,
    // Where a template's record is, and running a write to it from outside — the editor handing an
    // edit to an agent on the backend. A template that could reach them could edit any template.
    storedAt: WIRING,
    writtenElsewhere: WIRING,
    openDraft: WIRING,
    updateDraft: WIRING,
    closeDraft: WIRING,
    draftOf: WIRING,
    // Install or uninstall by id, which is what the settings list's switch calls. `library`, like
    // the two actions it delegates to — marking it wiring left that switch inert.
    toggleInstalled: action('library'),
    provideSpaceAppearance: WIRING,
    // This agent's override of the template one space shows — beside its theme twin in `themeStore`.
    templateOverrideOptions: state('appearance'),
    setSpaceTemplateOverride: hereOnly('appearance', 1),
    provideEditingProbe: WIRING,
    /*
      Whether somebody else's change to the template on screen applies as it arrives — this agent's
      own preference, at the agent tier like `useTemplateTheme`, for the same reason: a template a
      community wrote must not be able to decide how this agent's screen behaves when others edit.
    */
    followTemplateUpdates: state('view-state'),
    setFollowTemplateUpdates: action('agent'),
    preloadSpaceTemplates: WIRING,
    loadSpaceTemplates: WIRING,
    refreshSpaceTemplates: ambient('appearance'),
    clearSpaceTemplates: WIRING,
    // The host's own sequencing — whether a route guard may act yet — not something a template reads.
    spaceTemplatePending: WIRING,
    awaitingSpaceRecord: WIRING,
    choosingSpaceTemplate: WIRING,
    // Safe mode — readable by chrome to say so, and left only by a person from host chrome. A space
    // template has no use for either and, in safe mode, is not what is rendering anyway.
    safeMode: state('session'),
    leaveSafeMode: action('session'),
    // Library rather than session: it chooses the app the agent is in, as setAppTemplate does.
    leaveSafeModeInto: action('library'),
    getTemplateRecord: WIRING,
  },

  routeStore: {
    currentPath: state('view-state'),
    page: state('view-state'),
    segments: state('view-state'),
    templateSegments: state('view-state'),
    params: state('view-state'),
    navigate: ambient('navigation'),
    setParam: ambient('view-state'),
    back: ambient('navigation'),

    setNavigateFunction: WIRING,
    setCurrentPath: WIRING,
  },

  shellStore: {
    activeShellView: state('navigation'),
    openShellView: ambient('navigation'),
    closeShellView: ambient('navigation'),
    /*
      Host wiring, not a capability. The overlay's own router calls this on every move so a remount
      can put it back; a template has no overlay to report about, and letting one write another
      surface's remembered location would be a way to redirect somebody else's page.
    */
    rememberShellPath: WIRING,
    // Host wiring too: what a store reads to let go of what a page shows only while it is up.
    shellPage: WIRING,
    createSpaceOpen: state('space-admin'),
    /*
      Opening the host's create-space dialog, which is not the same act as creating a space —
      `spaceStore.createSpace` stays at `space-admin`. A template asks, chrome's own dialog appears,
      and the user fills it in and presses the button. That indirection is what makes it navigation
      rather than administration: the template can request a destination, never arrive at one on the
      user's behalf.
    */
    setCreateSpaceOpen: ambient('navigation'),
    joinSpaceOpen: state('space-admin'),
    /*
      And the same for the join dialog, by exactly the same argument: asking for chrome's own dialog
      is not joining anything. `spaceStore.joinSpace` is where that decision is actually taken, and
      it keeps its own grant — a template that could join a space on the user's behalf could add
      them to a stranger's neighbourhood without a word.
    */
    setJoinSpaceOpen: ambient('navigation'),
    /*
      `host-layout`, like the destructive prompt beside it and for the same reason: the *chrome*
      draws this, and chrome renders at a tier that sees everything, so the classification is about
      what a space template could reach rather than about where it is used. A template naming these
      would be drawing its own dialog over a `getDisplayMedia` the host is holding — answering a
      question about which of somebody's screens to share, on their behalf.
    */
    pendingScreenSources: state('host-layout'),
    chooseScreenSource: action('host-layout'),
    /*
      The host's delete confirmation.

      `wiring` for all four, deliberately, and this is the one classification in the file where
      being reachable would defeat the member's whole purpose. The dialog stands between a space
      template and every destructive action it can name; a template that could read
      `pendingDestructive` could tell whether the dialog was up, and one that could call
      `confirmDestructive` could answer its own question. `requestDestructive` is the guard itself,
      passed to `buildTemplateBag` by the host.

      Chrome reaches them the way it reaches everything else the templates may not touch: it is not
      in a bag at all. `DestructivePrompt.schema.ts` is a host slot, rendered against the chrome
      bag — so these must appear in the chrome tier too, and `wiring` would exclude them from both.
      They are `host-layout`, the group chrome-only surfaces already live in.
    */
    /*
      Which modules' chrome is live here, injected by `SpaceStore` — see `ShellStore.moduleGate`.

      Wiring in the strictest sense: it is one store handing another an answer it cannot compute,
      and a template able to call it could make every module's panel claim room it is not using.
    */
    provideModuleGate: WIRING,
    /*
      Which space a space-bound chat belongs to, injected by `SpaceStore` — the same hand-off as
      `provideModuleGate` above, and wiring for the same reason: a template able to call it could
      show a space's chat anywhere, or nowhere.
    */
    provideSpaceGate: WIRING,
    /*
      Who the kept panel instances belong to, injected by `SessionStore` — the same hand-off as
      `provideSpaceGate` above, and wiring for the same reason: a template able to call it could
      read another agent's records as its own.
    */
    provideAgentDid: WIRING,
    provideTemplateSaver: WIRING,
    pendingDestructive: state('host-layout'),
    confirmDestructive: action('host-layout'),
    cancelDestructive: action('host-layout'),
    requestDestructive: WIRING,
    /*
      The space-settings panel — which host surface is open, and asking for it.

      `navigation`, on exactly the reasoning above and the reasoning behind `activeShellView`: these
      say "show me the app's own settings for this space" and nothing more. What that panel then
      permits is decided inside it, by `canAdminister`, not by whoever opened it — so a template
      offering the button is offering a destination, not a capability.

      That it is space-tier is load-bearing rather than incidental: the About *view* carries a pencil
      that opens this, and a view renders at `SPACE_TIER`. Chrome-tiering it would leave that pencil
      pointing at something it is not allowed to call.
    */
    spaceSettingsOpen: state('navigation'),
    spaceSettingsTab: state('navigation'),
    spaceSettingsFocus: state('navigation'),
    openSpaceSettings: ambient('navigation'),
    closeSpaceSettings: ambient('navigation'),
    toggleSpaceSettings: ambient('navigation'),
    // Where the host should put that panel — read by the dock resolver in TypeScript, never by a
    // schema, which addresses a dock through `shellStore.dockGeometry` instead.
    spaceSettingsEdge: WIRING,
    scrollToId: ambient('view-state'),

    takePendingPath: WIRING,

    /*
      The app's own furniture — and `host-layout` exists because of a wrong guess here.

      These were `WIRING`, on the reasoning that dock geometry is "the host's layout arithmetic,
      driven by a resize handle it owns". The arithmetic is the host's; the handle is not code. Docks
      are built as *schema* by `dockRegistry.dockFrame` — the geometry arrives through
      `{ $: 'shellStore.dockGeometry.<id>.<field>' }` and the drag through
      `{ $invoke: 'shellStore.beginDockResize' }` — so marking them wiring removed them from every
      bag, chrome's included. Every docked panel rendered as empty space with no resize rail.

      That is the gap `WIRING` had: it conflated "no schema may have this" with "no *template* may
      have this". Chrome is schema too. So this is a group rather than an exemption, and it is
      chrome-tier: a space's template has no business moving the app's panels around, and its own
      view state is `view-state`.
    */
    dockGeometry: state('host-layout'),
    contentInset: state('host-layout'),
    coveredInset: state('host-layout'),
    dockResizing: state('host-layout'),
    // Read by the sidebar and the module rail, which hide while a panel is maximised.
    panelMaximised: state('host-layout'),
    // Read by the sidebar, which opens from a menu button rather than under the pointer on a phone.
    // Chrome-tier like its neighbours: a template answers to its own surface, never to the window.
    narrowWindow: state('host-layout'),
    // Read by a compact rail, which draws no bar while a cover holds the whole window — its own
    // chrome's to answer, as `narrowWindow` is.
    chromeCovered: state('host-layout'),
    /*
      Written by the host layout, which can see the editor's widths — never by a template.

      The drag's own calls are ambient. A press reaches the handle once, and a drag then calls these
      on every pointer move and at its release, long after that one press counted — so gated, every
      resize reported itself as nobody having asked. They only arrange this agent's own panels, which
      is the arranging of surfaces the gate already lets anything do.
    */
    beginDockResize: action('host-layout'),
    resizeDock: ambient('host-layout'),
    // The divider between two stacked panels — one number, because a boundary has one degree of
    // freedom and what one panel gains the other gives up.
    resizeColumn: ambient('host-layout'),
    endDockResize: ambient('host-layout'),
    /*
      Moving a panel, which is the same capability as resizing one and is listed for the same reason.

      The frame reads `dockPlacement` to tick the position menu and to light the displace toggle, and
      drives the drag through `beginDockMove`/`moveDock`/`endDockMove` — plus `movingDock`,
      `activeSnap` and `snapTargets`, which are what make the eight landing spots appear under a panel
      while it is being dragged and nowhere else.
    */
    dockPlacement: state('host-layout'),
    movingDock: state('host-layout'),
    activeSnap: state('host-layout'),
    snapTargets: state('host-layout'),
    // The gaps in a strip, and which one a drop would take — what makes reordering a dock possible.
    insertSlots: state('host-layout'),
    activeInsert: state('host-layout'),
    dragGhost: state('host-layout'),
    insertDock: action('host-layout'),
    beginDockMove: action('host-layout'),
    raiseDock: ambient('host-layout'),
    // What a lane draws and which tab of a seat is in front — read by the lane, never by a template.
    laneSections: WIRING,
    // How a panel on an edge is framed — read by the frame the host draws around it.
    panelFrames: state('host-layout'),
    // The lanes at the window's edges — read by the host's edge lanes, never by a template.
    edgeLanes: WIRING,
    // What a template lane's divider writes — called by the lane, never by a template.
    setSectionGrow: WIRING,
    panelDeclaration: WIRING,
    seatFront: WIRING,
    // A move's own calls are ambient, for the reason a resize's are — see `resizeDock`.
    moveDock: ambient('host-layout'),
    beginTabDrag: action('host-layout'),
    moveTab: ambient('host-layout'),
    endTabDrag: ambient('host-layout'),
    endDockMove: ambient('host-layout'),
    snapDock: action('host-layout'),
    toggleMaximiseDock: action('host-layout'),
    fitDock: action('host-layout'),
    toggleDockDisplace: action('host-layout'),
    toggleCollapseDock: action('host-layout'),
    // A lane put away to a strip at its edge, and bringing a panel into sight from wherever it is
    // hidden — the first is what the titlebar and the strip press, the second what the module rail
    // does on a panel that is open but out of view.
    toggleStowLane: action('host-layout'),
    revealDock: ambient('host-layout'),
    // The host's half of a module panel's openness. Chrome — the rail, a titlebar — is what asks.
    openModulePanel: ambient('host-layout'),
    closeModulePanel: ambient('host-layout'),
    toggleModulePanel: ambient('host-layout'),
    // Every panel put away at once, which the rail's toggle reads and presses.
    panelsHidden: state('host-layout'),
    hasPanels: state('host-layout'),
    togglePanelsHidden: ambient('host-layout'),
    breakOut: action('host-layout'),
    returnHome: action('host-layout'),
    stackDock: action('host-layout'),
    insertHome: action('host-layout'),
    saveArrangementAsTemplate: action('host-layout'),
    // Whether a panel has been dragged away from what the interface declared, and the way back.
    layoutPinned: state('host-layout'),
    resetDockToLayout: action('host-layout'),
    // The same question and the same answer about the whole arrangement, for chrome that is not a
    // panel's own titlebar — a panel somebody closed has no titlebar left to ask from.
    // This agent's own arrangement of the template on screen, as a lane's fold is: view state.
    layoutDirty: state('view-state'),
    // Read by a module's own dock frame, to know whether the interface is supplying its contents.
    panelSupplied: state('host-layout'),
    resetTemplateLayout: ambient('view-state'),
    // A space template folding its own sidebar away is its own view, so the space tier has it; the
    // width is written by the lane's own handle, never by a template.
    collapsedLanes: state('view-state'),
    toggleLane: ambient('view-state'),
    setLaneCollapsed: ambient('view-state'),
    focusInLane: ambient('view-state'),
    laneWidth: WIRING,
    setLaneWidth: WIRING,
    customisingLayout: state('host-layout'),
    toggleCustomiseLayout: ambient('host-layout'),
    layoutNames: state('host-layout'),
    activeLayout: state('host-layout'),
    saveLayout: action('host-layout'),
    applyLayout: action('host-layout'),
    deleteLayout: action('host-layout'),
    /*
      Dismissing and restoring a panel the interface itself supplied. What the titlebar's close
      button calls, and reachable by the template that declared the panel — which is the only way
      back to one that has been closed. View state, and ambient: it opens and closes this agent's view
      of a panel the interface declared, and nothing else — the ids are the interface's own panels,
      so a template cannot reach a module's or the host's through it. In the space tier for that
      reason: an inspector a space template declares has to open when something is chosen.
    */
    closeTemplatePanel: ambient('view-state'),
    openTemplatePanel: ambient('view-state'),
    /*
      Opening a panel again for another record is the same act as opening it once.

      What it may not do, however it asks: pick where the instance is kept (`scope` is the host's —
      a template's panels are remembered under its own interface, never `app`) or pull the app's
      panels out in front unasked (`viaTemplate` marks the call so `openPanel` reveals only while a
      person is acting — otherwise Settings stays up in front of it). Both are written over the
      options object here, so they cannot be said from a template's side.
    */
    openPanel: {
      ...ambient('view-state'),
      options: { at: 2, drop: ['scope'], set: { viaTemplate: true } },
    },
    closePanel: ambient('view-state'),
    panelInstances: state('view-state'),
  },

  presenceStore: {
    peers: state('presence'),
    online: state('presence'),
    onlineHere: state('presence'),
    calls: state('presence'),
    available: state('presence'),
    focusDepth: state('presence'),
    setFocusDepth: action('agent'),
    setAvailability: action('presence'),
    setActivity: action('presence'),
    clearActivity: action('presence'),
  },

  /*
    Grouped under `presence`, not `content`.

    Everything here is transient agent-to-agent state — who is doing what, right now — which is what
    that group already means, and it rides the same ephemeral transport presence does. None of it
    survives a refresh and none of it is queryable, so classifying it with the durable content a
    template reads would be claiming a permanence it does not have.
  */
  /*
    Apps installed as data. All `library`, so at the chrome tier only — the app a person is in, its
    install prompt and its removal are theirs, never a space's. The prompt is host chrome for the
    reason `templateStore.pendingInstall` is (a dialog vouching for an app must not be drawn by one), and
    `confirmSetUp` writes only into spaces `spaceChoices` offered, which are the ones this agent runs.
  */
  bundleStore: {
    pendingInstall: state('library'),
    installed: state('library'),
    busy: state('library'),
    spaceChoices: state('library'),
    setUpPicker: state('library'),
    installFromFile: action('library'),
    confirmInstall: action('library'),
    cancelInstall: ambient('library'),
    toggleSpace: ambient('library'),
    openSetUp: ambient('library'),
    closeSetUp: ambient('library'),
    confirmSetUp: action('library'),
    removeBundle: destructive('library'),
  },

  interpretationStore: {
    // Not `presence` like the rest: this is a fact about the node, not about who is doing what on
    // it, and a template reads it for the same reason it reads any other "can this host do X" —
    // to decide whether to offer a control at all.
    capable: state('content'),
    activity: state('presence'),
    runningCount: state('presence'),
    hasActivity: state('presence'),
    runningPasses: state('presence'),
    settledPasses: state('presence'),
    settledCount: state('presence'),
    dismissSettled: ambient('view-state'),
  },

  /*
    `view-state`, and every action ambient. A clock is what this agent is looking at — which moment
    a globe shows — on this screen only: nothing is stored, nothing is sent, and nobody else sees it
    move. So a template may play one on load as freely as on a press, which is what an animation that
    starts by itself is.
  */
  clockStore: {
    clocks: state('view-state'),
    play: ambient('view-state'),
    pause: ambient('view-state'),
    toggle: ambient('view-state'),
    seek: ambient('view-state'),
    seekProgress: ambient('view-state'),
    setSpeed: ambient('view-state'),
    setLoop: ambient('view-state'),
    configure: ambient('view-state'),
  },

  /*
    Reading the identity and asking for a change to it. Neither action is `destructive`: the backend
    runs the change where it keeps the master key, and that is its own confirmation — it shows what
    will be signed and asks for the unlock — so a host dialog in front of it would be a second question.
  */
  identityStore: {
    available: state('keys'),
    canChange: state('keys'),
    changeBlocked: state('keys'),
    status: state('keys'),
    statusLoaded: state('keys'),
    did: state('keys'),
    keyId: state('keys'),
    thisDeviceRevoked: state('keys'),
    thisDeviceUnlinked: state('keys'),
    keyLog: state('keys'),
    keyLogLoaded: state('keys'),
    forked: state('keys'),
    fork: state('keys'),
    custody: state('keys'),
    needsFirstRun: state('keys'),
    busy: state('keys'),
    lastOutcome: state('keys'),
    error: state('keys'),
    refresh: ambient('keys'),
    open: action('keys'),
    makeIdentity: action('keys'),
    startWithoutIdentity: action('keys'),
  },
  /*
    The app before a session (`BaseApp`): only ever in the base host's bag, which is built from this
    store alone. Its identity reads are `keys`, its device list `devices`, where it connects `session`.
    The doors are actions a press runs: each opens the host's identity window, which asks the person
    itself. `choose` and `retry` connect or start a backend, so a press too; the pages only show.
  */
  baseStore: {
    stage: state('session'),
    page: state('session'),
    hostKind: state('session'),
    deviceNoun: state('session'),
    brand: state('session'),
    executorPhase: state('session'),
    executorReason: state('session'),
    executorStopped: state('session'),
    hasIdentity: state('keys'),
    identityKnown: state('keys'),
    did: state('keys'),
    didShort: state('keys'),
    unpublished: state('keys'),
    holdsMaster: state('keys'),
    keepsLine: state('keys'),
    blocked: state('keys'),
    devices: state('devices'),
    doors: state('keys'),
    connections: state('session'),
    chosen: state('session'),
    busy: state('session'),
    lastOutcome: state('keys'),
    error: state('session'),
    offlineReason: state('session'),
    passwordIsNew: state('session'),
    passwordWrong: state('session'),
    passwordEntered: state('session'),
    passwordConfirmed: state('session'),
    refresh: ambient('session'),
    makeIdentity: action('keys'),
    linkIdentity: action('keys'),
    useWords: action('keys'),
    startNow: action('keys'),
    choose: action('session'),
    retry: action('session'),
    showConnections: ambient('session'),
    openPage: ambient('session'),
    closePage: ambient('session'),
    handBack: WIRING,
    // Gives the host's own password field to the backend: a press. The template never holds the value.
    submitPassword: action('session'),
    clearPasswordWrong: ambient('session'),
  },
  deviceStore: {
    devices: state('devices'),
    devicesLoaded: state('devices'),
    serving: state('devices'),
    deviceNoun: state('devices'),
    validCount: state('devices'),
    canManage: state('devices'),
    canShowCode: state('devices'),
    canAskMaster: state('devices'),
    canReplaceMaster: state('devices'),
    canRestore: state('devices'),
    canRemoveMaster: state('devices'),
    masterWaiting: state('devices'),
    encMismatch: state('devices'),
    requests: state('devices'),
    error: state('devices'),
    refresh: ambient('devices'),
    addDevice: action('devices'),
    scanDevice: action('devices'),
    showCode: action('devices'),
    takeMaster: action('devices'),
    askMaster: action('devices'),
    answerRequest: action('devices'),
    rename: action('devices'),
    unlink: action('devices'),
    confirmingUnlink: state('devices'),
    unlinkLeavesNoMaster: state('devices'),
    unlinking: state('devices'),
    cancelUnlink: ambient('devices'),
    unlinkThisComputer: action('devices'),
    revoke: action('devices'),
    replaceMaster: action('devices'),
    restore: action('devices'),
    removeMaster: action('devices'),
    canSwitch: state('devices'),
    servers: state('devices'),
    servingRole: state('devices'),
    servingProblem: state('devices'),
    sessionEnded: state('devices'),
    serverAddress: state('devices'),
    serverError: state('devices'),
    serverBusy: state('devices'),
    setServerAddress: ambient('devices'),
    refreshServers: ambient('devices'),
    addServer: action('devices'),
    serveFrom: action('devices'),
    removeServer: action('devices'),
  },
  botStore: {
    available: state('bots'),
    canAdd: state('bots'),
    bots: state('bots'),
    loaded: state('bots'),
    error: state('bots'),
    created: state('bots'),
    createError: state('bots'),
    creating: state('bots'),
    selected: state('bots'),
    editor: state('bots'),
    conflict: state('bots'),
    saving: state('bots'),
    activity: state('bots'),
    activityLoaded: state('bots'),
    hasOlder: state('bots'),
    loadingOlder: state('bots'),
    refresh: ambient('bots'),
    addBot: action('bots'),
    create: action('bots'),
    dismissCreated: ambient('bots'),
    select: ambient('bots'),
    close: ambient('bots'),
    toggleSpace: ambient('bots'),
    toggleAction: ambient('bots'),
    setDays: ambient('bots'),
    resetDraft: ambient('bots'),
    saveGrant: action('bots'),
    pause: action('bots'),
    resume: action('bots'),
    revoke: destructive('bots'),
    keyRevokeError: state('bots'),
    revoking: state('bots'),
    loadOlder: ambient('bots'),
  },

  /*
    A workflow's records and moves are the community's content, so reading them and asking for a move are
    `content`. Writing a workflow — saving, deleting — changes the space's rules for everybody, so it is
    `space-settings`, and the store refuses it from anybody who does not administer the space anyway.
    Everything that edits the draft is ambient view-state: nothing leaves this screen until a save.
  */
  workflowStore: {
    available: state('content'),
    capabilities: state('content'),
    canEdit: state('content'),
    workflows: state('content'),
    workflowsLoaded: state('content'),
    startable: state('content'),
    open: state('content'),
    draft: state('view-state'),
    recordWorkflows: state('content'),
    active: state('content'),
    refreshWorkflows: ambient('content'),
    openWorkflow: ambient('view-state'),
    closeWorkflow: ambient('view-state'),
    loadHistory: ambient('content'),
    startWorkflow: action('content'),
    moveRecord: action('content'),
    withdrawRecord: action('content'),
    newWorkflow: ambient('view-state'),
    editWorkflow: ambient('view-state'),
    cancelDraft: ambient('view-state'),
    saveDraft: action('space-settings'),
    deleteWorkflow: destructive('space-settings'),
    setDraftLabel: ambient('view-state'),
    setDraftHint: ambient('view-state'),
    setDraftEntities: ambient('view-state'),
    addStep: ambient('view-state'),
    removeStep: ambient('view-state'),
    moveStep: ambient('view-state'),
    renameStep: ambient('view-state'),
    setStepHint: ambient('view-state'),
    updateStep: ambient('view-state'),
    addBranch: ambient('view-state'),
    setBranchEnd: ambient('view-state'),
    setRule: ambient('view-state'),
    addException: ambient('view-state'),
    removeException: ambient('view-state'),
    setApprovals: ambient('view-state'),
    addEvidence: ambient('view-state'),
    removeEvidence: ambient('view-state'),
  },

  appStore: {
    apps: state('navigation'),
    appsWithWe: state('navigation'),
    activeAppId: state('navigation'),
    activateApp: ambient('navigation'),
    deactivateApp: ambient('navigation'),

    provideInstalledModules: WIRING,
  },

  editorStore: {
    messages: state('editor'),
    isOpen: state('editor'),
    isStreaming: state('editor'),
    streamingContent: state('editor'),
    assistantAvailable: state('editor'),
    assistantStatus: state('editor'),
    refreshAssistant: ambient('editor'),
    templateName: state('editor'),
    templateIcon: state('editor'),
    isReadOnly: state('editor'),
    pickerOpen: state('editor'),
    pickerAction: state('editor'),
    pickerDefaultName: state('editor'),
    pickerDefaultIcon: state('editor'),
    pickerShowDestination: state('editor'),
    sessions: state('editor'),
    activeSessionId: state('editor'),
    contentMode: state('editor'),
    schemaJson: state('editor'),
    canUndo: state('editor'),
    canRedo: state('editor'),
    isEditingTemplate: state('editor'),
    editAction: state('editor'),
    isEditingTheme: state('editor'),
    codePanelOpen: state('editor'),
    themePanelOpen: state('editor'),
    visualPanelOpen: state('editor'),
    /*
      Where each panel opens, and how — read by the *host's* dock system rather than by a template.

      These replaced four widths and four setters. A panel's size is dragged from any edge or corner
      now and remembered by the shell beside its position, so the editor no longer holds a number for
      it — the keys left say only "open, at this edge, as this kind of panel".
    */
    aiDockEdge: state('editor'),
    codeDockEdge: state('editor'),
    themeDockEdge: state('editor'),
    visualDockEdge: state('editor'),
    editorDockSize: state('editor'),
    editorDockFloat: state('editor'),
    newChat: action('editor'),
    switchSession: action('editor'),
    deleteSession: destructive('editor'),
    setContentMode: ambient('editor'),
    undo: action('editor'),
    redo: action('editor'),
    /*
      Opening the host's naming dialog for a fork or a new template, and an editing session over one
      the agent can edit — from the rail's picker or a space's own list of templates. Neither writes:
      the template is made by a press in the host's dialog, and an edit is saved by the editor's own
      controls. `appearance` rather than `editor`, so a space template can offer them.
    */
    startFork: ambient('appearance'),
    startFresh: ambient('appearance'),
    confirmPicker: action('editor'),
    cancelPicker: ambient('editor'),
    enterTemplateEditing: action('appearance'),
    editApp: action('editor'),
    forkApp: action('editor'),
    exitTemplateEditing: action('editor'),
    toggle: ambient('editor'),
    open: ambient('editor'),
    close: ambient('editor'),
    toggleCodePanel: ambient('editor'),
    openCodePanel: ambient('editor'),
    closeCodePanel: ambient('editor'),
    toggleThemePanel: ambient('editor'),
    openThemePanel: ambient('editor'),
    closeThemePanel: ambient('editor'),
    toggleVisualPanel: ambient('editor'),
    enterThemeEditing: action('appearance'),
    exitThemeEditing: action('editor'),
    toggleThemeEditing: action('editor'),
    sendMessage: action('editor'),
    clearHistory: destructive('editor'),

    onSchemaEdit: WIRING,
    pushSnapshot: WIRING,
    // The editor's own save path. A template rendering itself has no edit to commit.
    commitEdit: WIRING,
  },

  /*
    Which chat is up is `view-state`, as every panel is. `openChat` is an `action`, though, not
    ambient: its `draft` sends a turn the moment the chat opens, and a turn writes wherever the
    session's capabilities reach. A template that could run that unasked — on mount, on paint —
    would have an AI acting with nobody involved, which is what the gesture rule exists for. The
    space tier holds it because the ask lives in the space's own template ("Find or ask").
  */
  chatStore: {
    sheet: state('view-state'),
    isNarrow: state('view-state'),
    /*
      The rewrite `chatRequest` names: a template's `draft` fills the composer rather than sending
      — only a person's Send sends a question — and its `datasetId` is the space on screen
      unless the bag may name spaces. See {@link MemberSpec.chatRequest}.
    */
    openChat: { ...action('view-state'), chatRequest: true },
    /*
      The host's half of the nonce flow — the chat body spends the pending question an open was
      issued for, and remembers which conversation a window had open. A template that could call
      either could spend a pending question itself or lie about which conversation was open.
    */
    takePending: WIRING,
    rememberConversation: WIRING,
    rememberedConversation: WIRING,
    // Who is signed in is the session's to say — see the store's `provideAgentDid`.
    provideAgentDid: WIRING,
    closeSheet: ambient('view-state'),
  },

  /**
   * Record mutations — writing one instance of an entity. Reads need no entry: `$query` goes
   * through the renderer's own bindings, and a template that can render a space's data is the
   * entire point.
   */
  record: {
    create: action('content'),
    update: action('content'),
    delete: destructive('content'),
  },

  /** The host's copy action — see `clipboard` in `TemplateProvider`. */
  clipboard: {
    copy: action('clipboard'),
  },
};

/**
 * Where WE keeps each capability profile member: by profile namespace, the store whose member of the
 * same name implements it.
 *
 * A profile member is written under its profile's namespace — `navigation.params`,
 * `viewState.openPanel` — and the bag builds each namespace as a thin object over these store
 * members: the same accessor, tagged as the store's would be, and the same gesture gate and grant on
 * each action. It is not also reachable under its store. The store is how WE happens to be built
 * (SpaceStore is thirteen parts, and a member may move between stores); the namespace is the
 * contract, so a template that names only namespaces, records and operations needs nothing of WE's
 * stores. A store name in a template therefore always means a member that works only in WE.
 *
 * Classification stays per store, in `TEMPLATE_SURFACE`, so the group a member is granted under is
 * said once. `capabilityProfiles.test.ts` holds this table to the profiles: every member homed once,
 * in a store that classifies it.
 */
export const PROFILE_HOMES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  navigation: {
    routeStore: ['currentPath', 'segments', 'templateSegments', 'params', 'navigate', 'setParam', 'back'],
    spaceStore: ['mySpaces', 'spacePath', 'viewNav', 'navigateToSpace', 'openRecordRef'],
  },
  viewState: {
    shellStore: ['panelInstances', 'openTemplatePanel', 'closeTemplatePanel', 'openPanel', 'closePanel', 'scrollToId'],
    clockStore: ['clocks', 'play', 'pause', 'toggle', 'seek', 'seekProgress', 'setSpeed', 'setLoop', 'configure'],
  },
  layout: {
    shellStore: ['layoutDirty', 'collapsedLanes', 'toggleLane', 'setLaneCollapsed', 'resetTemplateLayout'],
  },
  presence: {
    presenceStore: ['available', 'peers', 'online', 'onlineHere', 'setAvailability', 'setActivity', 'clearActivity'],
  },
  identity: {
    profileStore: ['ownProfile', 'ownProfileLoaded', 'profiles'],
    sessionStore: ['ownDids'],
    spaceStore: ['memberDids', 'mutedDids', 'readMarkers'],
  },
  spaceSettings: {
    spaceStore: [
      'currentSpace',
      'canAdministerCurrentSpace',
      'spaceDefaultTemplateId',
      'spaceDefaultThemeId',
      'myModuleSettings',
      'prepareSpaceImage',
      'setViewVisible',
      'setModuleVisible',
      'setMyModuleSetting',
    ],
  },
  appearance: {
    templateStore: [
      'switcherGroups',
      'currentSwitcherId',
      'templateOverrideOptions',
      'switchTemplate',
      'setSpaceTemplateOverride',
    ],
    themeStore: [
      'builtInThemes',
      'installedThemes',
      'spaceThemes',
      'themeOverrideOptions',
      'currentThemeId',
      'spaceThemePinned',
      'applyTheme',
      'clearSpaceThemePin',
      'setSpaceThemeOverride',
    ],
  },
};

/** By store, then member: the profile namespace a store member is reached under. */
const NAMESPACE_OF: ReadonlyMap<string, ReadonlyMap<string, string>> = (() => {
  const out = new Map<string, Map<string, string>>();
  for (const [namespace, stores] of Object.entries(PROFILE_HOMES))
    for (const [store, members] of Object.entries(stores)) {
      const byMember = out.get(store) ?? new Map<string, string>();
      for (const member of members) byMember.set(member, namespace);
      out.set(store, byMember);
    }
  return out;
})();

/** The store holding a profile namespace's member in WE, or undefined when the namespace has none. */
export function profileHome(namespace: string, member: string): string | undefined {
  const stores = PROFILE_HOMES[namespace];
  if (!stores) return undefined;
  return Object.keys(stores).find((store) => stores[store].includes(member));
}

/**
 * Members present in every bag: renderer bindings and template-facing vocabulary, not store state.
 *
 * The renderer's bindings come from its own contract rather than being listed again here — a list
 * kept twice is a list that drifts, and this one drifted: `$modelsPending` was added to the
 * contract and not here, so every template had it stripped and never waited for a space's models.
 */
const ALWAYS_PRESENT = new Set<string>([
  ...RENDERER_BINDING_NAMES,
  'modules',
  'consoleStore',
  '$onError',
  '$routeParams',
  '$me',
  '$currentDataset',
  '$getEntity',
  '$getEntityForDataset',
  '$queryAdapter',
  '$identities',
  '$ephemeral',
  /*
    The host-source registry — computed rows and values a template may call on.

    Present in every bag for the same reason `$getEntity` is: it is a host-provided capability that
    templates are meant to reach, not store state anyone needs protecting from. Its members are pure
    synchronous functions the host chose to register, so there is nothing here to gate — a template
    that can call `calendarMonth` can compute a month, which is the entire point of registering it.

    Left unclassified it was simply dropped, silently, exactly as this file's own rule says an
    undecided store should be: the calendar rendered and reported "Source not registered on this
    host", which reads as a missing registration rather than a withheld one.
  */
  '$sources',
]);

/**
 * Module stores, tagged by what each member was marked as.
 *
 * A module says which of its members are public and which kind each is — `deps.state` and
 * `deps.action` in its `createStore`; see `store.ts` in `@we/module-shared`. Below the chrome tier
 * only marked members are present at all: **private by default**, which is the default a second
 * author needs, and the inverse of the opt-out list it replaces. A marked state member is tagged
 * reactive so `{ $: 'modules.transcribe.level' }` reads it; a marked action is left untagged so
 * `{ $: 'modules.call.leave' }` reads a function rather than *calling* it during paint, and `$invoke`
 * still calls it.
 *
 * The chrome tier — the module's own panels, and the host's — sees every member. An unmarked
 * function there is tagged reactive, which is the behaviour every module's own chrome was written
 * against; a marked one is tagged by its kind, so a module that marks its actions stops having them
 * called by a stray read in its own panel too.
 */
function taggedModuleStores(
  modules: Record<string, Record<string, unknown>>,
  publicOnly: boolean,
  gate: GestureGate,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [id, store] of Object.entries(modules ?? {})) {
    if (!store || typeof store !== 'object') continue;
    const tagged: Record<string, unknown> = {};
    for (const [name, member] of Object.entries(store)) {
      const kind = memberKind(member);
      if (publicOnly && !kind) continue;
      if (kind === 'action')
        tagged[name] = memberAmbient(member) ? member : gated(`modules.${id}.${name}`, member as AnyFn, gate);
      else tagged[name] = typeof member === 'function' ? markReactive(member) : member;
    }
    out[id] = tagged;
  }
  return out;
}

export interface BuildBagOptions {
  /** Which capability groups this template was granted. */
  grants: readonly CapabilityGroup[];
  /**
   * Called before a `destructive` action runs. Resolving false refuses it.
   *
   * Asynchronous, and that is the whole reason this was never wired to anything. A confirmation is
   * a question put to a person, so a guard that had to answer *synchronously* could only ever have
   * been a policy check — and there is no policy here, there is a human. The option existed, three
   * call sites passed nothing, and every destructive action a space template could name ran on one
   * unqualified click.
   *
   * Awaiting it makes a destructive action async from the template's point of view, which costs
   * nothing: `$invoke` already awaits, and `onSuccess`/`onError`/`onFinally` are defined in terms
   * of the returned promise. A refusal resolves `REFUSED`, which `$invoke` reads as the nothing a
   * blocked action answers — so `onSuccess` does not fire on a cancel.
   */
  onDestructive?: (path: string, args: unknown[]) => boolean | Promise<boolean>;
  /**
   * Whether an action needs somebody to be doing something before it runs.
   *
   * `enforce` refuses one called with no gesture live, resolving `undefined` like any refused
   * action; `report` runs it anyway and says so, which is how a change to what counts is measured
   * against real templates before anything is refused; absent is no gate. Members marked `ambient`
   * are never gated. See {@link MemberSpec.ambient}.
   */
  gesture?: GestureGate;
}

type GestureGate = 'enforce' | 'report' | undefined;
type AnyFn = (...args: unknown[]) => unknown;

/** Paths already reported, so a handler on a re-rendering row says so once rather than per frame. */
const reported = new Set<string>();

/** `method`, refused unless somebody is doing something. */
function gated(path: string, method: AnyFn, gate: GestureGate): AnyFn {
  if (!gate) return method;
  return (...args: unknown[]) => {
    if (claimGesture()) return method(...args);
    if (!reported.has(path)) {
      reported.add(path);
      console.warn(
        `[template] ${path} was called with nobody having asked — no press, key or typing reached the part of the template calling it.` +
          (gate === 'enforce'
            ? ' It did not run. Put it on a click, or a key, rather than on an event that happens by itself.'
            : ' It ran, because the gate is reporting rather than enforcing.'),
      );
    }
    return gate === 'enforce' ? undefined : method(...args);
  };
}

/**
 * What the host lends for declared operations: one runner, which every `ops.<ns>.<name>` in a bag
 * calls with its own name. `options.dataset` is the same store path `record.create` takes;
 * `options.space` names another space by its dataset id, and reaches the runner only from a bag
 * holding `space-admin`; `options.admitChosen` is the bag's judgement of an entity an operation
 * chooses at call time, which the host hands the runner (`RunOperationOptions.admitChosen`).
 */
export interface OperationRunOptions {
  dataset?: string;
  space?: string;
  admitChosen?: (entity: string) => boolean;
}

export interface OperationHost {
  run(name: string, params?: Record<string, unknown>, options?: OperationRunOptions): Promise<unknown>;
}

/**
 * The operations a bag holds, by namespace, each classified from what it writes.
 *
 * Never written by hand: the group an operation needs, and whether it is destructive, come from its
 * effect summary through `operationGroups.ts`, so a new operation is reachable by exactly the
 * templates that could make its writes one at a time. One that is not granted is absent, as a store
 * member is; one that writes is gated on somebody asking, as a store write is; a destructive one is
 * confirmed by the host first. An entity it chooses at call time is judged on each call against the
 * same grants, so a generic delete held by a space template removes a post and is refused a task
 * state.
 */
function operationNamespaces(
  host: OperationHost,
  granted: ReadonlySet<CapabilityGroup>,
  options: BuildBagOptions,
): Record<string, Record<string, AnyFn>> {
  const out: Record<string, Record<string, AnyFn>> = {};
  for (const [name, spec] of Object.entries(operationSurfaceEntries())) {
    if (!granted.has(spec.group)) continue;
    const path = `ops.${name}`;
    /*
      One argument, the params, and the options after it; nothing else of the caller's reaches the
      runner. The judgement of a chosen entity is the bag's own, never the template's. Another space
      is named only with `space-admin`, the grant a store action's trailing space id needs too
      (`arity`): below it an operation runs in the space on screen whatever the template says, so a
      space's template configures that space and no other.
    */
    const admitChosen = (entity: string) => admitsChosen(granted, entity);
    const otherSpaces = granted.has('space-admin');
    let method: AnyFn = (params?: unknown, given?: unknown) => {
      const { dataset, space } = (given && typeof given === 'object' ? given : {}) as OperationRunOptions;
      return host.run(name, params && typeof params === 'object' ? (params as Record<string, unknown>) : undefined, {
        ...(typeof dataset === 'string' ? { dataset } : {}),
        ...(otherSpaces && typeof space === 'string' ? { space } : {}),
        admitChosen,
      });
    };
    if (spec.destructive && options.onDestructive) {
      const guard = options.onDestructive;
      const bound = method;
      method = async (...args: unknown[]) => ((await guard(path, args)) ? bound(...args) : undefined);
    }
    const dot = name.indexOf('.');
    const namespace = name.slice(0, dot);
    (out[namespace] ??= {})[name.slice(dot + 1)] = spec.ambient ? method : gated(path, method, options.gesture);
  }
  return out;
}

/**
 * Build the bag a template renders against.
 *
 * Copies rather than proxies, so what a template can reach is decided once at construction and is
 * not a function of how it asks. A proxy would have to answer `has`/`get` for arbitrary keys, and
 * every such answer is an oracle. What is copied is the member itself — an accessor stays the
 * store's accessor — so a read through the bag is as reactive as one on the store.
 *
 * Three kinds of name come out: data (`record`, `ops`, `$query` through the bindings), the profile
 * namespaces (`navigation`, `viewState`, …, from {@link PROFILE_HOMES}), and the stores, holding only
 * what no profile does.
 */
export function buildTemplateBag<T extends Record<string, unknown>>(
  stores: T,
  options: BuildBagOptions,
): T & Record<string, unknown> {
  const granted = new Set(options.grants);
  // The grant that says "change settings in spaces other than this one" — so the bag holding it is
  // the bag where naming a space is the point rather than the danger. See `MemberSpec.arity`.
  const mayNameASpace = granted.has('space-admin');
  const bag: Record<string, unknown> = {};
  // The profile namespaces, filled from whichever of their stores the host passed.
  const profiles: Record<string, Record<string, unknown>> = {};

  for (const key of Object.keys(stores)) {
    /*
      Modules, re-read on every access.

      `moduleStores` is one object the registry mutates in place as modules register and unregister,
      so copying its contents once would freeze the module set at whatever had loaded when this bag
      was built — and `{ $: 'modules.notes.open' }` is documented as the way a template depends
      on an optional module.
    */
    if (key === 'modules') {
      Object.defineProperty(bag, key, {
        enumerable: true,
        // Chrome sees every member; anything below it sees what the module marked public.
        get: () =>
          taggedModuleStores(
            stores[key] as Record<string, Record<string, unknown>>,
            !granted.has('host-layout'),
            options.gesture,
          ),
      });
      continue;
    }

    /*
      Declared operations, re-read on every access for the reason modules are: the registry gains a
      namespace when a module registers or a bundle is installed, after this bag was built.
    */
    if (key === 'ops') {
      const host = stores[key] as OperationHost | undefined;
      Object.defineProperty(bag, key, {
        enumerable: true,
        get: () => (host ? operationNamespaces(host, granted, options) : {}),
      });
      continue;
    }

    /*
      Renderer bindings, by descriptor rather than by value.

      `$getEntity`, `$currentDataset`, `$queryAdapter` and the rest are defined on the host's bag as
      *getters* that delegate to a memo, because the connector's ports do not exist until after
      connect. Reading them here would have captured their pre-connect value — `undefined` — and
      pinned it, which is not a subtle failure: every `$query` in every template resolves to nothing
      and the app renders empty chrome around blank content.
    */
    if (ALWAYS_PRESENT.has(key)) {
      const descriptor = Object.getOwnPropertyDescriptor(stores, key);
      if (descriptor) Object.defineProperty(bag, key, descriptor);
      continue;
    }

    const value = stores[key];

    const members = TEMPLATE_SURFACE[key];
    // A store with no classification at all is absent rather than open: an unclassified store is a
    // store nobody has decided about, and the safe reading of an undecided question is "no".
    if (!members || value == null || typeof value !== 'object') continue;

    const filtered: Record<string, unknown> = {};
    const homed = NAMESPACE_OF.get(key);
    for (const [name, member] of Object.entries(value as Record<string, unknown>)) {
      const spec = members[name];
      if (spec === undefined || spec === WIRING) continue;
      if (!granted.has(spec.group)) continue;
      // A profile member goes into its profile's namespace instead, and only there.
      const namespace = homed?.get(name);
      const into = namespace ? (profiles[namespace] ??= {}) : filtered;

      if (spec.kind === 'state') {
        /*
          A member behind a getter is read through it on every access. The template on screen is one:
          its live document may hand out a new tree per edit, and copied once here the bag would keep
          the tree it was built with.
        */
        if (Object.getOwnPropertyDescriptor(value, name)?.get) {
          const source = value as Record<string, unknown>;
          Object.defineProperty(into, name, { enumerable: true, get: () => source[name] });
          continue;
        }
        // Tagged so `walkPath` will call it. Anything untagged is data to the resolver, never
        // something to invoke — which is what stops a store read from running an action.
        into[name] = typeof member === 'function' ? markReactive(member) : member;
        continue;
      }

      // The name the template wrote, which is what a refusal or a confirmation reports.
      const path = `${namespace ?? key}.${name}`;
      let method = member as (...args: unknown[]) => unknown;

      // Pinned to the space on screen: the trailing `spaceUuid` argument is dropped before the store
      // ever sees it, so the default — "here" — is the only thing a template can express.
      if (spec.arity !== undefined && !mayNameASpace) {
        const bound = method;
        const arity = spec.arity;
        method = (...args: unknown[]) => bound(...args.slice(0, arity));
      }

      /*
        A chat-open request from a template: its question fills the composer rather than sending —
        `prefill` is what the store passes on — and its space is the one on screen, unless the bag
        may name spaces. Below `space-admin` an absent dataset leaves `datasetId` present and
        undefined, which `openChat` reads as "not known yet" and opens nothing — never the global
        chat. See {@link MemberSpec.chatRequest}.
      */
      if (spec.chatRequest) {
        const bound = method;
        const datasetStore = (stores as Record<string, unknown>).datasetStore as
          { currentDataset?: () => { id?: string } | null | undefined } | undefined;
        method = (...args: unknown[]) => {
          const { draft, ...rest } = (args[0] ?? {}) as Record<string, unknown>;
          const request: Record<string, unknown> = { ...rest };
          if (typeof draft === 'string' && draft) request.prefill = draft;
          if (!mayNameASpace) request.datasetId = datasetStore?.currentDataset?.()?.id;
          return bound(request);
        };
      }

      /*
        Options keys the host owns, struck or stamped before the store sees them — `openPanel`'s
        `scope` and `viaTemplate` today. Written here rather than inside the store so the surface
        manifest keeps saying what a template may not say. See {@link MemberSpec.options}.
      */
      if (spec.options) {
        const bound = method;
        const { at, drop = [], set = {} } = spec.options;
        method = (...args: unknown[]) => {
          const given = args[at];
          const options = given && typeof given === 'object' ? { ...(given as Record<string, unknown>) } : {};
          for (const key of drop) delete options[key];
          Object.assign(options, set);
          const next = args.slice();
          next[at] = options;
          return bound(...next);
        };
      }

      if (spec.destructive && options.onDestructive) {
        const guard = options.onDestructive;
        const bound = method;
        // Declined, it answers as a refusal: `$invoke` runs no `onSuccess` for it.
        method = async (...args: unknown[]) => ((await guard(path, args)) ? bound(...args) : REFUSED);
      }

      // Outermost, so the question is asked of the call as it arrives — before a destructive
      // confirmation, whose answer comes back after the press that asked has finished.
      into[name] = spec.ambient ? method : gated(path, method, options.gesture);
    }
    bag[key] = filtered;
  }
  Object.assign(bag, profiles);

  return bag as T;
}

/**
 * What a template asks for, and what it would not be given.
 *
 * `buildTemplateBag` is the enforcement: a reference outside the grant resolves to nothing, and
 * that is true whatever this function says. So why read the schema at all?
 *
 * Because "resolves to nothing" is invisible. A synced space template referencing
 * `sessionStore.logout` renders a Sign out button that takes the click and does nothing, and a
 * `{ $: 'runtimeStore.trustedAgents' }` renders an empty list rather than an error — a
 * template that is quietly half-broken, in a way neither its author nor the person looking at it
 * can see. Reading the references before accepting the template turns a silent hole into a
 * sentence, at install time, naming what it wanted.
 *
 * It is also the honest place to *refuse*. A template arriving from a peer that asks to administer
 * the backend is not a template with a bug in it.
 */
export interface SurfaceReference {
  /** The store path as written — `sessionStore.logout`. */
  path: string;
  /** How it was reached: read in an expression, or called through `$invoke`. */
  via: 'store' | 'action';
  /** The group it belongs to, or null when the member is not classified at all. */
  group: CapabilityGroup | null;
}

export interface SurfaceInspection {
  /** References the grant covers. */
  allowed: SurfaceReference[];
  /** References that would resolve to nothing — the reason to refuse, or at least to say so. */
  blocked: SurfaceReference[];
  /** The distinct capability groups the template actually uses, for an install prompt. */
  groups: CapabilityGroup[];
}

/** Store names the bag always provides, so a reference to one is never blocked. */
const UNGATED_ROOTS = new Set([...ALWAYS_PRESENT, 'modules']);

/** Roots an expression may start from that are not stores, and so are never classified. */
const EXPRESSION_ROOTS = new Set([
  'local',
  'me',
  'currentDataset',
  'event',
  'arg',
  'result',
  'index',
  'prev',
  'surface',
  'item',
]);

/**
 * A reference's root and member, and the classification the bag would build it from. A profile
 * namespace's member is classified where its store holds it; a profile member named under its store
 * has none, since the bag does not put it there.
 */
function classify(path: string): { store: string; member: string; spec: Classification | undefined } | null {
  const [store, member] = path.split('.');
  if (!store || !member) return null;
  if (store in PROFILE_HOMES) {
    const home = profileHome(store, member);
    return { store, member, spec: home ? TEMPLATE_SURFACE[home]?.[member] : undefined };
  }
  if (NAMESPACE_OF.get(store)?.has(member)) return { store, member, spec: undefined };
  return { store, member, spec: TEMPLATE_SURFACE[store]?.[member] };
}

/**
 * Walk any schema-shaped value, collecting every store read in an expression and every `$invoke`.
 *
 * Structural rather than typed on `SchemaNode`, because references live in props, in nested
 * operator objects, in `$each` items, in route trees and in handler arrays — everywhere. A walk
 * that knew the node shape would have to be revised for every operator added, and the failure mode
 * of missing one is a reference nobody inspected.
 */
function collectReferences(value: unknown, into: { path: string; via: 'store' | 'action' }[]): void {
  if (Array.isArray(value)) {
    for (const entry of value) collectReferences(entry, into);
    return;
  }
  if (!value || typeof value !== 'object') return;

  const node = value as Record<string, unknown>;
  if (typeof node.$invoke === 'string') into.push({ path: node.$invoke, via: 'action' });
  /*
    An expression names stores as bare paths — `spaceStore.members`, `modules.notes.open`. Every
    dotted root the expression reads is reported as a store reference; roots that are not stores
    (`local`, `item`, `me`) are dropped by `classify` below exactly as an ungated store root is,
    so there is no second list of names to keep in step. A source that does not parse names
    nothing, which is right: it resolves to nothing at paint too, and the validator is where the
    syntax error is reported.
  */
  if (isExpressionToken(node)) {
    try {
      for (const { root, path } of referencedPaths(parseExpression(node.$))) {
        if (path.length > 0) into.push({ path: [root, ...path].join('.'), via: 'store' });
      }
    } catch {
      // A syntax error is the validator's to report.
    }
  }
  /*
    A query's `dataset` is a store path too — `dataset: 'datasetStore.marketplaceDataset'` — and the
    renderer resolves it against the same bag expressions read from. Left out of the walk, a dataset
    the bag withholds is a query that quietly runs against nothing, which is how the marketplace
    shelf came to render empty with every check passing. A query object always carries `entity`,
    which is what tells this apart from any other prop that happens to be called `dataset`; the
    `$`-prefixed forms (`$currentDataset`) are renderer bindings, not store members.
  */
  if (typeof node.entity === 'string' && typeof node.dataset === 'string' && !node.dataset.startsWith('$')) {
    into.push({ path: node.dataset, via: 'store' });
  }

  for (const entry of Object.values(node)) collectReferences(entry, into);
}

/**
 * Inspect a template against a set of grants.
 *
 * A store path may be deeper than `store.member` (`spaceSettings.currentSpace.name`); only the
 * first two segments decide access, which is exactly what the bag does — it filters members, and
 * everything below one travels with it.
 */
export interface InspectOptions {
  /**
   * The surface of an operation the registry does not hold yet — a bundle's own, judged before it is
   * installed. Consulted before the registry.
   */
  operation?: (name: string) => { group: CapabilityGroup } | undefined;
}

export function inspectTemplateSurface(
  schema: unknown,
  grants: readonly CapabilityGroup[],
  options: InspectOptions = {},
): SurfaceInspection {
  const granted = new Set(grants);
  const references: { path: string; via: 'store' | 'action' }[] = [];
  collectReferences(schema, references);

  const allowed: SurfaceReference[] = [];
  const blocked: SurfaceReference[] = [];
  const groups = new Set<CapabilityGroup>();
  const seen = new Set<string>();

  for (const { path, via } of references) {
    const key = `${via}:${path}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const root = path.split('.')[0];
    if (UNGATED_ROOTS.has(root)) continue;

    // A declared operation is classified by what it writes, from the registry — `ops.<ns>.<name>`.
    if (root === 'ops') {
      const name = path.split('.').slice(1, 3).join('.');
      const spec = options.operation?.(name) ?? operationMemberSpec(name);
      if (!spec) {
        blocked.push({ path, via, group: null });
        continue;
      }
      const reference: SurfaceReference = { path, via, group: spec.group };
      if (granted.has(spec.group)) {
        allowed.push(reference);
        groups.add(spec.group);
      } else blocked.push(reference);
      continue;
    }

    const parsed = classify(path);
    /*
      A root that is not a store at all — a `$each` variable, `local`, a name the expression bound.
      Only an expression can produce one here (a store path always starts with a store), and it
      is not a reference to anything the surface governs. A *typo'd* store name lands here too, and
      that is the validator's to report against the known store list, not this walker's — this
      answers "may you", not "does it exist".
    */
    if (
      !parsed ||
      (TEMPLATE_SURFACE[parsed.store] === undefined &&
        !(root in PROFILE_HOMES) &&
        (EXPRESSION_ROOTS.has(root) || !/Store$/.test(root)))
    )
      continue;
    /*
      A profile namespace with a member no profile has: a row an enclosing `$each` bound under the
      same name (`as: 'layout'`, then `layout.name`), or a typo. Neither is a grant question — the
      validator, which knows the bound names, reports the second.
    */
    if (root in PROFILE_HOMES && !profileHome(root, parsed.member)) continue;
    if (parsed.spec === undefined || parsed.spec === WIRING) {
      // Unclassified or host wiring. Blocked either way — an undecided member is not an open one —
      // but with a null group, so a caller can word "there is no such thing" differently from
      // "you may not have that".
      blocked.push({ path, via, group: null });
      continue;
    }

    const reference: SurfaceReference = { path, via, group: parsed.spec.group };
    if (granted.has(parsed.spec.group)) {
      allowed.push(reference);
      groups.add(parsed.spec.group);
    } else {
      blocked.push(reference);
    }
  }

  return { allowed, blocked, groups: [...groups] };
}
