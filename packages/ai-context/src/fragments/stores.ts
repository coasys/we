/**
 * Stores fragment — documents all available stores with state keys and action signatures.
 *
 * Hand-maintained: update when stores change (infrequent — only 7 stores).
 * `storeEntries` is the structured source of truth; the `stores` text is derived from it.
 */

import {
  CONTRACT_NAMESPACES,
  HOST_CONTRACTS,
  NEUTRAL_NAMESPACES,
  WE_APP_CONTRACTS,
  WE_APP_NAMESPACES,
} from '@we/schema-shared';

import type { StoreEntry } from '../types.js';

export const storeEntries: StoreEntry[] = [
  {
    name: 'sessionStore',
    state: {
      bootState: { type: 'string' },
      signInStep: { type: 'string' },
      bootError: { type: 'string' },
      passwordError: { type: 'boolean' },
      loginError: { type: 'string' },
      loginLoading: { type: 'boolean' },
      createAgentLoading: { type: 'boolean' },
      ownDids: { type: 'array' },
      host: {
        type: 'object',
        properties: ['id', 'name', 'description', 'imageUrl', 'location', 'url', 'computeSpecs', 'aiModels', 'rates'],
      },
      hostAccount: { type: 'object', properties: ['email', 'remainingCredits', 'walletAddress', 'freeAccess'] },
      isGuest: { type: 'boolean' },
      identityCapabilities: {
        type: 'object',
        properties: [
          'password',
          'passkey',
          'masterKey',
          'recoveryWords',
          'keyLog',
          'export',
          'logOutEverywhere',
          'deleteAccount',
          'devices',
          'linkDevice',
          'switchDevice',
          'plan',
          'billing',
        ],
      },
      credentialEntered: { type: 'boolean' },
      credentialConfirmed: { type: 'boolean' },
    },
    actions: ['unlock', 'touchCredential', 'clearPasswordError', 'retryBoot', 'logout'],
  },
  {
    name: 'accountStore',
    state: {
      canManageAccounts: { type: 'boolean' },
      accounts: { type: 'array', properties: ['id', 'name', 'avatar', 'active', 'hasAgent', 'sharedWithLauncher'] },
      activeAccount: {
        type: 'object',
        properties: ['id', 'name', 'avatar', 'active', 'hasAgent', 'sharedWithLauncher'],
      },
      pendingRemoval: {
        type: 'object',
        properties: ['id', 'name', 'avatar', 'active', 'hasAgent', 'sharedWithLauncher'],
      },
      isFirstRun: { type: 'boolean' },
      busy: { type: 'boolean' },
      error: { type: 'string' },
    },
    actions: ['createAccount', 'switchAccount', 'requestRemoval', 'cancelRemoval', 'confirmRemoval'],
  },
  {
    name: 'runtimeStore',
    state: {
      canManageHosting: { type: 'boolean' },
      hostingEnabled: { type: 'boolean' },
      hostingWizard: {
        type: 'object',
        properties: ['step', 'stepErrors', 'busy', 'progress', 'blockReason', 'blockDetails', 'blockRemedy'],
      },
      hostingTerms: { type: 'string' },
      hostingAccount: { type: 'object', properties: ['email', 'stage'] },
      hostingFreeAccess: { type: 'boolean' },
      hostingLedger: { type: 'object', properties: ['currency', 'unit', 'addressHint'] },
      hostingSnapshot: {
        type: 'object',
        properties: [
          'joined',
          'installedVersion',
          'bundledVersion',
          'agentKey',
          'networkSeed',
          'networkHash',
          'expectedNetworkHash',
          'peers',
          'balance',
          'balanceError',
          'installError',
        ],
      },
      hostingUsers: {
        type: 'array',
        properties: ['id', 'email', 'credits', 'freeAccess', 'lastSeen', 'walletAddress', 'perspectiveCount'],
      },
      hostingUserRows: {
        type: 'array',
        properties: [
          'id',
          'name',
          'lastSeen',
          'online',
          'standing',
          'credits',
          'freeAccess',
          'paid',
          'perspectives',
          'walletAddress',
        ],
      },
      hostingUsersSummary: { type: 'object', properties: ['total', 'online', 'metered', 'free'] },
      hostingWalletView: {
        type: 'object',
        properties: ['balance', 'proposed', 'feesOwed', 'address', 'incoming', 'outgoing', 'entries', 'scope'],
      },
      hostingPayoutAddress: { type: 'string' },
      hostingRates: {
        type: 'object',
        properties: ['rows', 'unmetered', 'unsaved'],
      },
      hostingEarnings: { type: 'object', properties: ['total', 'count', 'recent', 'perUser', 'scope'] },
      hostMode: { type: 'boolean' },
      hostFree: { type: 'boolean' },
      hostingPayoutSupported: { type: 'boolean' },
      hostingPayout: {
        type: 'object',
        properties: [
          'supported',
          'probeFailed',
          'loaded',
          'busy',
          'error',
          'progress',
          'enabled',
          'address',
          'addressConfirmed',
          'configFresh',
          'timesLocal',
          'keepBalance',
          'minAmount',
          'maxAmount',
          'phase',
          'statusText',
          'nextRun',
          'consecutiveFailures',
          'pausedReason',
          'log',
          'logRead',
        ],
      },
      hostingDashboard: {
        type: 'object',
        properties: [
          'usersRead',
          'users',
          'online',
          'onlineUsers',
          'earned',
          'earnedScope',
          'balance',
          'balanceUnit',
          'balanceAmount',
          'attention',
          'recent',
        ],
      },
      hostingTransferReview: { type: 'string' },
      hostingTransferRecipient: { type: 'string' },
      hostingReachability: {
        type: 'object',
        properties: ['publicUrl', 'status', 'verified', 'private', 'outcome', 'settled'],
      },
      hostingServer: {
        type: 'object',
        properties: ['fields', 'fileErrors', 'urlHint', 'status', 'error', 'busy', 'restartPending', 'can'],
      },

      canManageTrust: { type: 'boolean' },
      canManageNetwork: { type: 'boolean' },
      canRestartNetwork: { type: 'boolean' },
      canManageApps: { type: 'boolean' },
      canManageLanguages: { type: 'boolean' },
      canConfigureExecutor: { type: 'boolean' },
      executorOnServer: { type: 'boolean' },
      unsupportedCapabilities: { type: 'array', properties: ['name', 'firstSeen'] },
      mcpEnabled: { type: 'boolean' },
      mcpPort: { type: 'number' },
      executorRestartPending: { type: 'boolean' },
      executorConfigFile: { type: 'string' },
      executorConfigRows: { type: 'array', properties: ['id', 'key', 'value', 'kind', 'choice', 'editable', 'note'] },
      executorLogTail: { type: 'string' },
      executorLogError: { type: 'string' },
      canManageExecutorLogs: { type: 'boolean' },
      canSetExecutorLogFilter: { type: 'boolean' },
      executorLogFilterStatus: { type: 'string' },
      executorLogFilterError: { type: 'string' },
      canRestartExecutor: { type: 'boolean' },
      canBackUp: { type: 'boolean' },
      logLevels: { type: 'array', properties: ['crate', 'level'] },
      backupStatus: { type: 'string' },
      languages: { type: 'array', properties: ['address', 'name', 'system'] },
      trustedAgents: { type: 'array' },
      authorizedApps: {
        type: 'array',
        properties: ['id', 'name', 'description', 'url', 'iconUrl', 'capabilities', 'revoked'],
      },
      networkMetrics: { type: 'string' },
      peerInfos: { type: 'array' },
      peerInfosReadable: { type: 'string' },
      pending: { type: 'array' },
      error: { type: 'string' },
      canUpgradeRecords: { type: 'boolean' },
      recordUpgrades: { type: 'array', properties: ['id', 'name', 'shared', 'pending', 'summary'] },
      recordUpgradeStatus: { type: 'string' },
      pendingConsent: { type: 'object', properties: ['kind', 'title', 'message', 'app', 'peerId'] },
      consentSecret: { type: 'string' },
    },
    actions: [
      'hostingSignup',
      'hostingLogin',
      'hostingVerify',
      'hostingResend',
      'hostingSignOut',
      'hostingDelete',
      'hostingJoin',
      'hostingSetFreeAccess',
      'hostingSetRate',
      'hostingSaveSuggestedRates',
      'hostingReviewTransfer',
      'hostingCancelTransfer',
      'hostingConfirmTransfer',
      'hostingPayoutSetAddress',
      'hostingPayoutSetEnabled',
      'hostingPayoutSetSchedule',
      'hostingPayoutNow',
      'hostingSetUserFreeAccess',
      'hostingSetUserCredits',
      'hostingSetPayoutAddress',
      'hostingServerSet',
      'hostingChooseServerFile',
      'hostingSaveServerSettings',
      'hostingRestartServer',

      'setMcpEnabled',
      'setMcpPort',
      'setLogLevel',
      'removeLogLevel',
      'exportDatabase',
      'importDatabase',
      'restartExecutor',
      'setExecutorConfigValue',
      'loadExecutorLogTail',
      'setExecutorLogVisible',
      'openExecutorLogFolder',
      'exportExecutorLogs',
      'setLogPreset',
      'loadExecutorLogFilter',
      'revertExecutorLogFilter',
      'loadLanguages',
      'installLanguage',
      'removeLanguage',
      'loadTrustedAgents',
      'trustAgent',
      'untrustAgent',
      'loadAuthorizedApps',
      'revokeApp',
      'removeApp',
      'loadNetworkMetrics',
      'copyNetworkMetrics',
      'restartNetwork',
      'loadPeerInfos',
      'copyPeerInfos',
      'addPeerInfos',
      'approveConsent',
      'denyConsent',
      'dismissConsentSecret',
    ],
  },
  {
    name: 'modelAdminStore',
    state: {
      pending: { type: 'array' },
      error: { type: 'string' },
      canManageAi: { type: 'boolean' },
      canConfigureAi: { type: 'boolean' },
      aiModels: {
        type: 'array',
        properties: [
          'id',
          'name',
          'kind',
          'endpointId',
          'remoteModel',
          'status',
          'isDefault',
          'kindLabel',
          'endpointName',
          'statusText',
          'ready',
        ],
      },
      aiTasks: { type: 'array', properties: ['id', 'name', 'modelId', 'systemPrompt'] },
      aiForm: { type: 'object', properties: ['id', 'name', 'kind', 'endpointId', 'remoteModel'] },
      aiFormComplete: { type: 'boolean' },
      aiFormDirty: { type: 'boolean' },
      aiEndpointOptions: { type: 'array', properties: ['label', 'value'] },
      canDiscoverAiModels: { type: 'boolean' },
      aiDiscoveredModelOptions: { type: 'array', properties: ['label', 'value'] },
      aiDiscoveredModelHint: { type: 'string' },
      aiRecommendedModel: { type: 'string' },
      aiCanPull: { type: 'boolean' },
      aiPullText: { type: 'string' },
      canManageAiEndpoints: { type: 'boolean' },
      aiEndpoints: {
        type: 'array',
        properties: [
          'id',
          'name',
          'kind',
          'baseUrl',
          'hasApiKey',
          'capabilities',
          'health',
          'kindLabel',
          'healthText',
          'healthy',
          'modelCount',
          'managed',
          'editable',
        ],
      },
      aiDetectedEndpoints: {
        type: 'array',
        properties: ['kind', 'baseUrl', 'capabilities', 'models', 'label', 'detail'],
      },
      aiInstallLinks: { type: 'array', properties: ['label', 'url'] },
      aiEndpointForm: {
        type: 'object',
        properties: [
          'id',
          'name',
          'service',
          'kind',
          'baseUrl',
          'apiKey',
          'apiKeyStored',
          'apiKeyBaseUrl',
          'apiKeyRemoved',
          'maxContext',
        ],
      },
      aiEndpointFormComplete: { type: 'boolean' },
      aiEndpointFormDirty: { type: 'boolean' },
      aiMaxContextError: { type: 'string' },
      aiApiKeyError: { type: 'string' },
      aiServiceOptions: { type: 'array', properties: ['label', 'value'] },
      canUseLocalAi: { type: 'boolean' },
      canConfigureLocalAi: { type: 'boolean' },
      localAi: {
        type: 'object',
        properties: [
          'loaded',
          'device',
          'gpus',
          'compute',
          'budget',
          'notes',
          'items',
          'unavailable',
          'reasons',
          'fits',
          'summary',
          'installLabel',
          'installed',
          'incomplete',
          'installing',
          'running',
          'anyRunning',
          'canStart',
          'runtimes',
          'progress',
          'canInstall',
        ],
      },
      aiSetupOptions: { type: 'array' },
    },
    actions: [
      'loadAiModels',
      'loadAiTasks',
      'newAiModel',
      'editAiModel',
      'setAiFormField',
      'discoverAiModels',
      'pullAiModel',
      'closeAiForm',
      'saveAiModel',
      'removeAiModel',
      'setDefaultAiModel',
      'removeAiTask',
      'detectAiEndpoints',
      'addDetectedEndpoint',
      'newAiEndpoint',
      'editAiEndpoint',
      'setAiEndpointField',
      'setAiService',
      'closeAiEndpointForm',
      'saveAiEndpoint',
      'removeAiEndpoint',
      'loadLocalAi',
      'installLocalAi',
      'startLocalAi',
      'stopLocalAi',
      'removeLocalAi',
      'skipAiSetup',
      'finishAiSetup',
    ],
  },
  {
    name: 'datasetStore',
    state: {
      // `DatasetRef`'s actual fields. These were previously listed as uuid/sharedUrl/neighbourhood,
      // none of which exist — so a schema reading them got undefined, and the validator confirmed
      // the wrong name while rejecting the right one.
      datasets: { type: 'array', properties: ['id', 'name', 'sharedUri', 'sharedId', 'handle'] },
      orderedDatasets: { type: 'array', properties: ['id', 'name', 'sharedUri', 'sharedId', 'handle'] },
      currentDataset: { type: 'object', properties: ['id', 'name', 'sharedUri', 'sharedId', 'handle'] },
      currentDatasetEntities: { type: 'array' },
      systemDatasetUuids: { type: 'array' },
      rootDataset: { type: 'object', properties: ['id', 'name', 'sharedUri', 'sharedId', 'handle'] },
      personalDataset: { type: 'object', properties: ['id', 'name', 'sharedUri', 'sharedId', 'handle'] },
      globalDataset: { type: 'object', properties: ['id', 'name', 'sharedUri', 'sharedId', 'handle'] },
      marketplaceDataset: { type: 'object', properties: ['id', 'name', 'sharedUri', 'sharedId', 'handle'] },
      globalSpaceId: { type: 'string' },
      globalSpaceConfigured: { type: 'boolean' },
      marketplaceConfigured: { type: 'boolean' },
      marketplaceJoined: { type: 'boolean' },
    },
    actions: [],
  },
  {
    name: 'profileStore',
    state: {
      pendingAvatar: { type: 'string' },
      profiles: {
        type: 'array',
        properties: ['did', 'firstName', 'lastName', 'handle', 'bio', 'avatar', 'coverImage', 'location'],
      },
      ownProfile: {
        type: 'object',
        properties: ['did', 'firstName', 'lastName', 'handle', 'bio', 'avatar', 'coverImage', 'location'],
      },
      needsName: { type: 'boolean' },
    },
    actions: [
      'updateOwnProfile',
      'setOwnProfileImage',
      'updateOwnLocation',
      'setPendingAvatar',
      'saveNameFromPrompt',
      'dismissNamePrompt',
      'completeAccountSetup',
    ],
  },
  {
    name: 'routeStore',
    state: {
      currentPath: { type: 'string' },
      segments: { type: 'array' },
      templateSegments: { type: 'array' },
      params: { type: 'object' },
    },
    actions: ['navigate', 'setParam', 'back'],
  },
  {
    name: 'themeStore',
    state: {
      builtInThemes: { type: 'array', properties: ['id', 'name', 'icon', 'origin'] },
      automaticThemes: { type: 'array', properties: ['id', 'name', 'icon', 'origin'] },
      themeOverrideOptions: { type: 'array', properties: ['label', 'value'] },
      spaceThemePinned: { type: 'boolean' },
      spaceThemeHiddenBy: { type: 'string' },
      installedThemes: { type: 'array', properties: ['id', 'name', 'icon', 'origin'] },
      spaceThemes: { type: 'array', properties: ['id', 'name', 'icon', 'origin'] },
      currentThemeId: { type: 'string' },
      currentTheme: { type: 'object', properties: ['id', 'name', 'icon', 'origin'] },
      operationLoading: { type: 'string' },
      themeScopeGlobal: { type: 'boolean' },
      themeScopePreviewing: { type: 'boolean' },
      themeMode: { type: 'string' },
      displayPreferences: { type: 'object' },
      themeManagementList: {
        type: 'array',
        properties: ['id', 'name', 'icon', 'isBuiltIn', 'isInstalled', 'isDefault'],
      },
    },
    actions: [
      'setCurrentTheme',
      'applyTheme',
      'clearSpaceThemePin',
      'setSpaceThemeOverride',
      'setDefaultTheme',
      'setThemeMode',
      'setDisplayPreference',
      'setThemeScopeGlobal',
      'setThemeInstalled',
      'installFromMarketplace',
      'installToSpace',
      'deleteTheme',
    ],
  },
  {
    name: 'templateStore',
    state: {
      spaceTemplates: { type: 'array', properties: ['id', 'meta', 'type', 'props', 'children', 'routes'] },
      builtInTemplates: { type: 'array', properties: ['id', 'meta', 'type', 'props', 'children', 'routes'] },
      myTemplates: { type: 'array', properties: ['id', 'meta', 'type', 'props', 'children', 'routes'] },
      currentTemplate: { type: 'object', properties: ['id', 'meta', 'type', 'props', 'children', 'routes'] },
      templateManagementList: {
        type: 'array',
        properties: ['id', 'name', 'icon', 'description', 'isBuiltIn', 'isInstalled', 'isDefault', 'fromApp'],
      },
      refusedTemplates: { type: 'array', properties: ['id', 'name', 'icon', 'reason'] },
      switcherGroups: { type: 'array', properties: ['label', 'items'] },
      safeMode: { type: 'object', properties: ['on', 'reason', 'template'] },
      followTemplateUpdates: { type: 'boolean' },
      brand: { type: 'object', properties: ['active', 'bundleId', 'name', 'mark', 'wordmark', 'about'] },
      templateOverrideOptions: { type: 'array', properties: ['label', 'value'] },
    },
    actions: [
      'setFollowTemplateUpdates',
      'switchTemplate',
      'setSpaceTemplateOverride',
      'toggleInstalled',
      'installToSpace',
      'setDefaultTemplate',
      'deleteTemplate',
      'deleteRefusedTemplate',
    ],
  },
  {
    name: 'spaceStore',
    state: {
      spaceGate: { type: 'string' },
      spacePath: { type: 'string' },
      joiningSpace: { type: 'string' },
      joinSlow: { type: 'boolean' },
      joinError: { type: 'object', properties: ['spaceId', 'message'] },
      spaces: {
        type: 'array',
        properties: [
          'id',
          'spaceId',
          'recordId',
          'name',
          'description',
          'avatar',
          'kind',
          'loading',
          'canAdminister',
          'discovery',
          'location',
          'defaultTemplateId',
          'defaultThemeId',
        ],
      },
      spaceFeatures: { type: 'object' },
      spaceInvites: { type: 'object' },
      spaceSync: { type: 'object' },
      spaceStatus: { type: 'object', properties: ['phase', 'state', 'light', 'summary', 'groups'] },
      spaceLog: { type: 'object', properties: ['available', 'level', 'following', 'dropped', 'text'] },
      memberDids: { type: 'array' },
      currentSpace: { type: 'object', model: 'Space' },
      foreignSpacePrefill: { type: 'object', properties: ['name', 'description', 'avatar'] },
      activeModules: {
        type: 'array',
      },
      moduleInstallSettings: {
        type: 'array',
        properties: ['id', 'name', 'description', 'icon', 'installed', 'surface', 'switchable', 'capabilities'],
      },
      moduleLaunchers: {
        type: 'array',
        properties: ['id', 'icon', 'label', 'active', 'busy', 'concealed'],
      },
      taskStates: {
        type: 'array',
        properties: [
          'id',
          'name',
          'slug',
          'semantic',
          'icon',
          'color',
          'retired',
          'approvals',
          'approverKind',
          'evidence',
        ],
      },
      offeredTaskStates: {
        type: 'array',
        properties: [
          'id',
          'name',
          'slug',
          'semantic',
          'icon',
          'color',
          'retired',
          'approvals',
          'approverKind',
          'evidence',
        ],
      },
      firstScreenOpen: { type: 'boolean' },
      socialDna: { type: 'array' },
      defaultSocialDna: { type: 'array' },
      taskFlow: { type: 'string' },
      involvementKinds: {
        type: 'array',
        properties: ['id', 'name', 'slug', 'semantic', 'reflexive', 'appliesTo', 'icon', 'color', 'retired'],
      },
      offeredInvolvementKinds: {
        type: 'array',
        properties: ['id', 'name', 'slug', 'semantic', 'reflexive', 'appliesTo', 'icon', 'color', 'retired'],
      },
    },
    actions: [
      'createSpace',
      'shareSpace',
      'joinSpace',
      'initializeAsWeSpace',
      'removeSpace',
      'prepareSpaceImage',
      'navigateToSpace',
      'openRecordRef',
      'copyShareLink',
      'copyGuestLink',
      'watchSpaceStatus',
      'unwatchSpaceStatus',
      'setSpaceLogLevel',
      'followSpaceLog',
      'copySpaceLog',
      'setModuleInstalled',
      'setModuleVisible',
      'launchModule',
    ],
  },
  {
    name: 'interpretationStore',
    state: {},
    actions: ['exportInterpretationLog'],
  },
  {
    name: 'policyStore',
    state: {
      canAdministerCurrentSpace: { type: 'boolean' },
      policy: {
        type: 'object',
        properties: ['loaded', 'enforced', 'preset', 'permissions', 'frozen', 'me', 'roles', 'sentences', 'rules'],
      },
      wirings: { type: 'array' },
    },
    actions: [
      'createRole',
      'grantRole',
      'revokeRole',
      'setPolicyPreset',
      'setPolicyRule',
      'removePolicyRule',
      'rewire',
    ],
  },
  {
    name: 'shapeStore',
    state: {
      spaceDefined: {
        type: 'array',
        properties: [
          'id',
          'name',
          'description',
          'icon',
          'shapeId',
          'version',
          'forkedFrom',
          'propertyCount',
          'problems',
        ],
      },
      draft: {
        type: 'object',
        properties: ['name', 'description', 'icon', 'classHint', 'identityMember', 'members'],
      },
      editingId: { type: 'string' },
      draftErrors: { type: 'array' },
      savingDraft: { type: 'boolean' },
      aiAvailable: { type: 'boolean' },
      generating: { type: 'boolean' },
      hintableTypes: { type: 'array', properties: ['entity', 'source'] },
      relationshipTargets: { type: 'array', properties: ['label', 'value'] },
      draftNameMember: { type: 'string' },
      draftStage: { type: 'string' },
      hintEditor: {
        type: 'object',
        properties: ['entity', 'classHint', 'defaultClassHint', 'rows', 'customized'],
      },
      hintBusy: { type: 'boolean' },
      expandedMembers: { type: 'array' },
      memberOptions: { type: 'array', properties: ['rowId', 'options'] },
      confirmDiscard: { type: 'boolean' },
      confirmReplaceFields: { type: 'boolean' },
      generateIntent: { type: 'string' },
    },
    actions: [
      'openRecordTypeEditor',
      'cancelWizard',
      'setDraftField',
      'setDraftLabel',
      'startDraft',
      'startDraftFrom',
      'addField',
      'setIdentityMember',
      'setNameMember',
      'removeMember',
      'setMemberField',
      'reorderMembers',
      'toggleMemberExpanded',
      'commitDraft',
      'requestCloseWizard',
      'cancelDiscard',
      'generateFields',
      'requestGenerateFields',
      'cancelReplaceFields',
      'saveShapeDraft',
      'deleteRecordType',
      'openRecordTypeHints',
      'closeHintEditor',
      'setHintDraft',
      'saveHintEditor',
      'resetHintEditor',
    ],
  },
  {
    name: 'editorStore',
    state: {
      pickerOpen: { type: 'boolean' },
      pickerAction: { type: 'string' },
      pickerDefaultName: { type: 'string' },
      pickerDefaultIcon: { type: 'string' },
      pickerShowDestination: { type: 'boolean' },
    },
    actions: ['startFork', 'startFresh', 'confirmPicker', 'cancelPicker'],
  },
  {
    name: 'shellStore',
    state: {
      activeView: { type: 'string' },
      createSpaceOpen: { type: 'boolean' },
      createSpaceDna: { type: 'string' },
      createSpaceHue: { type: 'number' },
      joinSpaceOpen: { type: 'boolean' },
      joinSpaceLink: { type: 'string' },
      pendingScreenSources: { type: 'array' },
    },
    actions: [
      'openView',
      'closeView',
      'setCreateSpaceOpen',
      'openCreateSpace',
      'setJoinSpaceOpen',
      'openJoinSpace',
      'chooseScreenSource',
      'scrollToId',
    ],
  },
  {
    name: 'layoutStore',
    state: {
      collapsedLanes: { type: 'array' },
      customisingLayout: { type: 'boolean' },
    },
    actions: ['toggleLane', 'setLaneCollapsed', 'focusInLane'],
  },
  {
    name: 'chatStore',
    state: {},
    actions: ['openChat'],
  },
  {
    name: 'appStore',
    state: {
      apps: { type: 'array', properties: ['id', 'name', 'image'] },
      appsWithWe: { type: 'array', properties: ['id', 'name', 'icon', 'image'] },
      activeAppId: { type: 'string' },
    },
    actions: ['activateApp', 'deactivateApp'],
  },
  // Pseudo-store for record.create / record.update / record.delete $invoke tokens.
  // Not a real store (no `descriptions` entry below, so it's omitted from the
  // generated "## Stores" doc section) — it's already documented separately
  // under "Record mutations via $invoke" in rules.ts. Wired at runtime in
  // TemplateProvider.tsx as `recordActions`, not through the store registry.
  {
    name: 'record',
    state: {},
    actions: ['create', 'update', 'delete'],
  },
  {
    name: 'workflowStore',
    state: {
      workflowsAvailable: { type: 'boolean' },
      capabilities: { type: 'object' },
      list: {
        type: 'array',
        properties: [
          'name',
          'label',
          'editable',
          'records',
          'running',
          'archived',
          'entities',
          'steps',
          'moves',
          'path',
          'side',
        ],
      },
      runs: { type: 'object' },
      byRecord: { type: 'object' },
      details: { type: 'object' },
      moves: { type: 'object' },
      active: {
        type: 'array',
        properties: [
          'id',
          'workflow',
          'label',
          'record',
          'title',
          'kind',
          'state',
          'stateLabel',
          'lastActivity',
          'waiting',
          'stalled',
        ],
      },
    },
    actions: ['loadMoves', 'start', 'move', 'withdraw', 'save', 'remove'],
  },
  {
    name: 'identityStore',
    state: {
      canChange: { type: 'boolean' },
      changeBlocked: { type: 'string' },
      status: { type: 'object' },
      did: { type: 'string' },
      canCheckEmail: { type: 'boolean' },
      keyLog: {
        type: 'array',
        properties: ['seq', 'position', 'icon', 'title', 'detail', 'hash', 'hashShort', 'thisComputer'],
      },
      forked: { type: 'boolean' },
      newerFormat: { type: 'boolean' },
      custody: { type: 'object', properties: ['did', 'holdsMaster', 'unlock', 'blocked'] },
      needsFirstRun: { type: 'boolean' },
      pending: { type: 'boolean' },
      busy: { type: 'boolean' },
      running: { type: 'object', properties: ['kind', 'id', 'keyId'] },
      lastOutcome: { type: 'string' },
      error: { type: 'string' },
    },
    actions: ['makeIdentity', 'checkEmail', 'linkToDevice', 'restoreIdentity', 'startWithoutIdentity'],
  },
  {
    name: 'baseStore',
    state: {
      stage: { type: 'string' },
      page: { type: 'string' },
      hostKind: { type: 'string' },
      brand: { type: 'object' },
      executorReason: { type: 'string' },
      executorStopped: { type: 'boolean' },
      identityKnown: { type: 'boolean' },
      did: { type: 'string' },
      unpublished: { type: 'string' },
      keepsLine: { type: 'string' },
      blocked: { type: 'string' },
      devices: { type: 'array', properties: ['keyId', 'label', 'subtitle', 'icon', 'thisDevice', 'master'] },
      doors: { type: 'object' },
      signInFirst: { type: 'string' },
      connections: { type: 'array', properties: ['id', 'kind', 'label', 'detail', 'icon', 'chosen'] },
      thisComputer: { type: 'array', properties: ['id', 'kind', 'label', 'detail', 'icon', 'chosen'] },
      myHosts: { type: 'array', properties: ['id', 'kind', 'label', 'detail', 'icon', 'chosen'] },
      canAddByAddress: { type: 'boolean' },
      hostByAddress: { type: 'object', properties: ['value', 'error', 'busy'] },
      busy: { type: 'boolean' },
      lastOutcome: { type: 'string' },
      error: { type: 'string' },
      offlineReason: { type: 'string' },
    },
    actions: [
      'makeIdentity',
      'linkIdentity',
      'useWords',
      'signIn',
      'startNow',
      'choose',
      'retry',
      'startAgain',
      'showConnections',
      'openPage',
      'closePage',
      'setByAddress',
      'useAddress',
    ],
  },
  {
    name: 'deviceStore',
    state: {
      devices: {
        type: 'array',
        properties: [
          'keyId',
          'label',
          'subtitle',
          'icon',
          'thisDevice',
          'bot',
          'unlinked',
          'revoked',
          'status',
          'canUnlink',
          'canRevoke',
          'name',
          'holdsMaster',
          'master',
          'rotateMaster',
        ],
      },
      serving: { type: 'object', properties: ['label', 'subtitle', 'icon'] },
      deviceNoun: { type: 'string' },
      canManage: { type: 'boolean' },
      canAddCloudDevice: { type: 'boolean' },
      canShowCode: { type: 'boolean' },
      canAskMaster: { type: 'boolean' },
      canRotateMaster: { type: 'boolean' },
      canRestore: { type: 'boolean' },
      canRemoveMaster: { type: 'boolean' },
      masterWaiting: { type: 'boolean' },
      recordOwed: { type: 'boolean' },
      masterUnsent: { type: 'boolean' },
      masterLeft: { type: 'boolean' },
      deletingMaster: { type: 'boolean' },
      encMismatch: { type: 'boolean' },
      requests: { type: 'array', properties: ['id', 'kind', 'title', 'detail'] },
      error: { type: 'string' },
      newerFormat: { type: 'boolean' },
      confirmingUnlink: { type: 'boolean' },
      unlinkLeavesNoMaster: { type: 'boolean' },
      unlinking: { type: 'boolean' },
      canSwitch: { type: 'boolean' },
      servers: { type: 'array', properties: ['id', 'name', 'subtitle', 'icon', 'current', 'canRemove'] },
      servingProblem: { type: 'string' },
      sessionEnded: { type: 'object', properties: ['reason', 'id', 'name', 'message'] },
      serverAddress: { type: 'string' },
      serverError: { type: 'string' },
      serverBusy: { type: 'boolean' },
    },
    actions: [
      'addDevice',
      'addBot',
      'addCloudDevice',
      'scanDevice',
      'showCode',
      'takeMaster',
      'askMaster',
      'sendMaster',
      'deleteMasterKey',
      'answerRequest',
      'rename',
      'unlink',
      'cancelUnlink',
      'unlinkThisComputer',
      'revoke',
      'rotateMaster',
      'restore',
      'removeMaster',
      'setServerAddress',
      'addServer',
      'serveFrom',
      'removeServer',
    ],
  },
  {
    name: 'hostStore',
    state: {
      canViewHost: { type: 'boolean' },
      isCoasysCloud: { type: 'boolean' },
      usage: {
        type: 'object',
        properties: ['host', 'spend', 'storage', 'aiRuns', 'spaces', 'privateSpaces'],
      },
      held: { type: 'boolean' },
      error: { type: 'string' },
      notice: { type: 'string' },
      busy: { type: 'boolean' },
      canOperate: { type: 'boolean' },
      policy: { type: 'object', properties: ['signup', 'maxTenants', 'display', 'choiceNeeded'] },
      choiceNeeded: { type: 'boolean' },
      choiceNeededText: { type: 'string' },
      signupOptions: { type: 'array', properties: ['value', 'label'] },
      invites: { type: 'array', properties: ['id', 'note', 'status', 'expires', 'canRevoke'] },
      people: { type: 'array', properties: ['id', 'label', 'state', 'canRemove', 'since'] },
      newInvite: { type: 'string' },
      operatorError: { type: 'string' },
      operatorBusy: { type: 'boolean' },
    },
    actions: [
      'openHost',
      'leave',
      'exportData',
      'importData',
      'setSignup',
      'createInvite',
      'revokeInvite',
      'removePerson',
      'refreshOperator',
      'dismissInvite',
    ],
  },
  {
    name: 'clockStore',
    state: { clocks: { type: 'object' } },
    actions: [
      'play',
      'pause',
      'toggle',
      'seek',
      'seekProgress',
      'setSpeed',
      'setLoop',
      'configure',
      'setView',
      'zoomView',
      'panView',
    ],
  },
  // Pseudo-store for the clipboard.copy $invoke, wired the same way as `record` — documented in
  // the descriptions below, since nothing else describes it.
  {
    name: 'clipboard',
    state: {},
    actions: ['copy'],
  },
];

/**
 * What each store member is, as the generated reference says it: a state member's type and meaning, and
 * an action's signature and what it does. An action's signature is also read for its parameters — see
 * {@link actionsNeedingArgs}.
 */
const descriptions: Record<string, { state: Record<string, string>; actions: Record<string, string> }> = {
  navigation: {
    state: {
      currentPath: 'string (the current route path)',
      segments: 'string[] (currentPath split by "/", e.g. ["/foo/bar"] → ["foo", "bar"])',
      templateSegments:
        'string[] — the segments BELOW the space prefix, which is a template\'s own coordinate space. A template mounted at /space/<id> reading its own screens wants this: at /space/abc/canvas/notes it is ["canvas", "notes"], whatever prefix the host mounts the template under. Not for a record\'s id, which is a query value: navigation.params.id. Reading `segments` by index pins a template to the host\'s prefix and breaks when it moves.',
      params:
        "Record<string, string> — the URL's query parameters, reactive; read one as { $: 'navigation.params.<name>' }. Prefer $localState with syncParam for fields a view owns; read params directly only for parameters something else writes",
      spacePath:
        "string — the path a space's own pages hang off (`/space/<segment>`), empty outside a space. For a link that has to reach the space's own pages from any surface, the shell overlay included, whose '~/' is the overlay's own root: recordLink builds on it. Within a template, write '~/' instead. The segment is the neighbourhood CID for a shared space and the dataset id for a personal one — only the URL says which",
      viewNav:
        '{ id, segment, label, icon, path }[] — the views as a nav strip reads them: enabled by the community, minus those this agent hid, in order. One source with the routes, so nav and routes cannot disagree',
    },
    actions: {
      navigate:
        "(to: string, options?: { query?, keep? }): navigates to a route (a bare path restores that route's remembered query string). A path is relative to the route the node is in: '.' is that route itself (so a button navigating to '.' inside a route does nothing), '..' the route above, './x' a page below it. '~/x' is from the template's root, from anywhere — write it for home ('~/') and for links between a template's screens, since it means the same in a header and inside a page. '?q' is the page on screen with that query. An absolute path ('/settings') leaves the template. A relative href on we-link, we-button or a is drawn by the same rule, by the renderer itself, so a link goes where a press would — write the path, never a computed address. A record's id goes in `query`, never in the path: { $invoke: 'navigation.navigate', args: ['~/board', { $: '{ query: { id: board.id } }' }] }, read back on that page as navigation.params.id. An id is a URI, so in the path it is several segments and the route never matches; navigate writes it so it reads back exactly. Inside a space, the parameters the space template keeps (meta.keepParams) and every view-<slot> choice come along unless the path names them; `keep: false` leaves them behind, for a link out of a mode such as a canvas",
      setParam:
        '(name: string, value: string | null, options?: { push?: boolean }): writes one query parameter (null removes); replaceState by default, push: true for changes that deserve a Back entry. Prefer $localState syncParam over calling this directly',
      back: "(): goes back one entry, the browser's own way. Use it on a page reached from several places — a record page is opened from a list, from a search and from a link somebody sent, and only one of those has a parent worth guessing. Does nothing at the start of the session's history",
      navigateToSpace:
        '(spaceId: string, view?: string): navigates to a space — accepts a dataset id or a shared id (sharedUrl without its scheme prefix); pre-loads space templates before switching so the template and data arrive together',
      openRecordRef:
        "(ref: string): goes to whatever a record reference names — the space, and the record's own page within it. Takes the whole `we:…` reference rather than its parts, so nothing outside the host restates where a record's page lives. A reference naming only a dataset opens the space; a relative one (`we:./…`) resolves against the space on screen; a person has no page, so nothing happens",
      joinSpace:
        "(link: string): asks to join the space a link names — a share link, the backend's own address, or the id from either. The host asks the person first, in its own prompt naming the space and saying that joining shares who they are with its members; nothing happens until they agree, and a refusal is the nothing a blocked action answers, so onSuccess fires only on a join. A join goes to the space, as navigateToSpace does, unless the address already names it, which is kept — chain navigation.navigateToSpace with a view there to go to one of its pages. Needs a press",
    },
  },
  viewState: {
    state: {
      panelInstances:
        '{ id, panel, inputs, title? }[] — the instances open in the interface on screen: which declared panel each is of, and what it was opened with. To list them, or to tell a control whether its record already has one',
      clocks:
        "Record<name, { at, atIso, atLabel, ticks, from, fromIso, to, toIso, progress, playing, speed, loop, canPlay, viewFrom, viewFromIso, viewTo, viewToIso, viewTicks }> — the app's clocks by name. A clock is the moment something shows and the playback that moves it: a globe given `clock: \"events\"` follows the clock of that name, and every control reading or driving \"events\" moves it too. `at` is milliseconds since 1970, or null until somebody plays or seeks, which shows everything; `from`/`to` are the range, which the globe works out from its layers' data; `atIso` is ready for a we-timestamp, and `atLabel` is the moment already written as precisely as the range calls for (with the time across a day, the month alone across decades); `ticks` are marks along the range, { at, fraction, label }, on round moments at the scale it calls for — hours, days, months or years — to place at `fraction` of a scrubber's width; `progress` is 0–1 through the range, for a we-slider (max 1, step 0.001). `viewFrom`/`viewTo` are the range in view, apart from the playing range: what a timeline is scrolled to, which globe layers with inView: true draw; null until somebody sets it (viewState.setView, zoomView, panView), and `viewTicks` mark it as `ticks` mark the playing range. Published about five times a second while playing or while the view moves. A name nothing has used yet reads as undefined, so guard a control on it: { $: 'viewState.clocks.events.canPlay' }",
      reactionOrders:
        "Record<recordId, string[]> — the order a record's reaction types were held in on a press, as type ids, until the address changes. Pass it to signalTypesByUse as order: viewState.reactionOrders[row.id], so the row somebody pressed does not move under them; the kit's reactionOrder fragments do both halves",
    },
    actions: {
      openTemplatePanel:
        '(panelId: string): puts a closed one back. The only way back to a panel that has been closed — it has no titlebar left to ask from — so a template offering a close should offer this too',
      closeTemplatePanel:
        "(panelId: string): dismisses a panel the interface declared in meta.panels, by that panel's id. What its titlebar's close button calls",
      openPanel:
        '(panelId: string, inputs?: object, options?: { key?, title? }): opens a panel the interface supplies in meta.panels (one with a `node`) once more, with these inputs — an inspector per record, a view per call. Its node reads them as panel.inputs, and which instance it is as panel.id. It opens where the declared panel would, as a tab beside it where the declaration names an `order`. The same inputs open the same instance, brought to the front, so opening the record already open makes no second; `key` names the instance outright where the inputs should not decide, `title` is what its tab says. Kept per agent and per template across reloads',
      dragPanel:
        "(panelId: string, inputs: object | undefined, pointer: { x, y, pointerId? }, options?: { key?, title? }): takes an instance out by the pointer that is dragging it. Nothing opens while the pointer is held: the snap guides and an outline of the panel show where it would go, and the instance is opened as openPanel does at the snap point or lane edge under the pointer when it is released there. Released over none, or cancelled, nothing opens. An instance already open with these inputs is moved by the dock's own drag instead, never opened twice. Call it from a handler of a press that is still down — a we-tree row's onRowDrag passes event.detail.clientX/clientY/pointerId — with no press held nothing happens. Answers when the pointer is let go: the instance's dock id, or '' where nothing opened (read it as result in onSuccess)",
      revealPanel:
        "(panelId: string, inputs?: object, options?: { key? }): brings forward the instance openPanel opened with these inputs and answers its dock id, or answers '' and does nothing where there is none — 'is this page already open somewhere, and show it if so', as one question",
      closePanel:
        '(instanceId: string): closes an instance openPanel opened — what its close button calls. Where it was dragged is forgotten with it',
      scrollToId: '(id: string): smooth-scrolls the element with that DOM id into view',
      play: '(name: string): plays from the start, or from where it was paused; does nothing with no range to cross',
      pause: '(name: string): stops where it is',
      toggle: '(name: string): plays or pauses — what one button calls',
      seek: '(name: string, at: number | string | null): shows that moment, in milliseconds or an ISO date; null shows everything again',
      seekProgress:
        "(name: string, fraction: number): shows the moment that far through the range, 0 to 1 — what a we-slider's onChange passes as event.detail",
      setSpeed: '(name: string, speed: number): plays faster or slower — 2 is twice as fast. Default 1',
      setLoop: '(name: string, loop: boolean): starts again at the end rather than stopping',
      setView:
        '(name: string, from: number | string | null, to: number | string | null): shows that range on everything following the clock — milliseconds or ISO dates, either order; null for either clears it. Not kept inside the playing range, and the moment does not move. To show one month of a community’s own calendar, pass the start and end calendarSpan answers',
      zoomView:
        "(name: string, factor: number, around?: number | string | null): zooms the range in view — 2 shows twice as long, 0.5 half — keeping `around` in place (default the moment, else the middle); with no view yet, zooms the playing range. What a timeline's + and − buttons call",
      panView:
        '(name: string, by: number | string): moves the range in view later by milliseconds or a span ("7d"), earlier when negative ("-7d")',
      configure:
        '(name: string, settings: { from?, to?, speed?, duration?, rate?, loop?, viewFrom?, viewTo? }): several at once. `duration` is how long the whole range takes to play at speed 1 — seconds or a span ("45s", "2m"), default 30s; `rate` instead runs at a fixed pace (1 is real time, for a countdown); from/to fix the range rather than taking it from the data',
      holdReactionOrder:
        "(record: string, ids: string[]): holds the order a record's reaction types are drawn in now. Call it on the press, before ops.core.upsertSignal, with the same signalTypesByUse call the row draws, mapped to ids",
    },
  },
  layout: {
    state: {
      layoutDirty:
        'boolean — the interface on screen has been rearranged: one of its panels moved, resized or closed. What a whole-arrangement "reset layout" control is gated on, and not the same question as any layoutPinned entry — a closed panel has no placement, and a panel declared for another route is not among the docks at all. False for an interface declaring no panels',
      collapsedLanes:
        'string[] — the home lanes the reader has folded away on the interface on screen, by name. Read it to draw a collapse button in the right state: { $: "\'tree\' in layout.collapsedLanes" }',
    },
    actions: {
      toggleLane:
        "(lane: string): folds a home lane (a `$panels` outlet) away, or brings it back — what a sidebar's collapse button calls. Its sections stay mounted and hidden, so a feed keeps its place. Kept per agent and per template, and undone by resetTemplateLayout",
      setLaneCollapsed:
        '(lane: string, collapsed: boolean): folds a lane away or brings it back, as said rather than flipped',
      focusInLane:
        '(lane: string): moves focus into a lane just brought back — its selected row, else its first focusable control. What a full-window thread’s Back calls beside setLaneCollapsed, so the keyboard is left somewhere that is on screen',
      resetTemplateLayout:
        '(): puts every panel of the interface on screen back the way meta.panels declared them, and reopens the ones that were closed. The whole-arrangement counterpart of resetDockToLayout, and the only way back for a closed panel, which has no titlebar to reset itself from. Scoped to the template rather than the route, so a declaration that varies by route is reset once. Pair with layoutDirty',
    },
  },
  presence: {
    state: {
      available:
        'boolean — a presence transport exists. False in a personal space, where there is nobody to be present to; gate presence UI on it rather than rendering an empty roster',
      peers:
        'PresentAgent[] — every peer known in the current space, offline included, each joined to its cached profile (did, name, avatar, tone, focus, activities, availability). Sorted by liveness',
      online: 'PresentAgent[] — peers in the current space who are not offline — the "who is here" list',
      onlineHere: "PresentAgent[] — peers at this agent's exact route path, for a per-page presence strip",
      availability:
        "'available' | 'busy' | 'away' | 'invisible' — what this agent publishes about itself, 'available' until they set otherwise. What a person's own presence dot reads",
    },
    actions: {
      setAvailability:
        "(availability: 'available' | 'busy' | 'away' | 'invisible'): sets the status published with your presence. 'invisible' stops publishing entirely rather than asking peers not to look",
      setActivity:
        '(activity: Activity): adds or replaces a published activity — a call, an edit, a work claim — keyed by its type and id',
      clearActivity:
        '(type: string, id?: string): withdraws a published activity; omit id to withdraw every one of that type',
    },
  },
  identity: {
    state: {
      ownProfile:
        'AgentProfileSummary | undefined — reactive accessor for the current user\'s own profile (derived from the cache). Note `name` is assembled for display and falls back to "Anonymous", so it is never empty — test firstName/lastName/handle to ask whether somebody has a name',
      profiles:
        "AgentProfileSummary[] — cache of all fetched profiles (did, firstName, lastName, handle, bio, avatar, coverImage, location). A DID one of a person's devices writes under is answered with that person's profile, so find(identity.profiles, { did: post.author }) is the person whichever device wrote the post",
      memberDids:
        'string[] — DIDs of all members in the current space (includes own DID), one per person however many of their devices joined. Their profiles are identity.profiles: the people of the space, drawn, are identity.memberDids.map(d, find(identity.profiles, { did: d })).filter(m, m) — bind it once where a list needs it, and look one person up by DID with find(identity.profiles, { did })',
      ownDids:
        "string[] — every DID that is the person signed in: whichever of their devices wrote a record, and the DID they are listed under among members and profiles. 'Is this me' is { $: 'post.author in identity.ownDids' } — never a comparison with me.did, which is this device alone",
      mutedDids:
        "string[] — DIDs this agent has muted, everywhere, a muted person under every DID the host knows them by. Private, held in the root dataset. A feed filters on it before rendering: { $: '!(post.author in identity.mutedDids)' }. Hides on this screen only — a neighbourhood is writable by every member, so nothing here removes anything for anyone else",
      readMarkers:
        "{ nodeId, lastReadAt }[] — when this agent last read each node of the space on screen, and no other space's. No row means never read, so everything is unread. Read with find(identity.readMarkers, { nodeId: item.id }); a keyed map would not be indexable by a row",
    },
    actions: {
      markRead:
        '(nodeId: string): notes that this person read a node of the space on screen, now. Their own, so it may run unasked — on opening a thread',
      updateOwnProfile:
        "(fields: { firstName?, lastName?, handle?, bio? }): changes what this person says about themselves, the fields given and no others. Granted to the app's own chrome, not to a space template",
      setOwnProfileImage:
        "(field: 'avatar' | 'coverImage', image: File | null): sets this person's picture or cover to the image chosen, or removes it with null — wire a picker's change and its remove to the one action. Granted to the app's own chrome, not to a space template",
      updateOwnLocation:
        "(update: { latitude?, longitude?, city?, country? }): changes where this person says they are; what is not given is kept. Granted to the app's own chrome, not to a space template",
    },
  },
  spaceSettings: {
    state: {
      currentSpace:
        "Space | null — the current space model (all Space fields: uuid, url, name, description, discovery, avatar, coverImage, hue, defaultTemplateId, defaultThemeId, location, root, taskWorkflowRule, autoInterpret, plus id/author/createdAt). hue is the hue, 0 to 359, the community chose for its generated tile and cover, absent where it chose none; draw them as seededCover(id, hue) and we-avatar hue, and change it with ops.core.setSpaceHue. root is the id of this space's collection: the one CollectionBlock everything top-level hangs off — calls, loose messages, posts, channels, interpreted items, the canvas. Scope a top-level read through it: { anchor: 'CollectionBlock', via: 'children', anchorId: spaceSettings.currentSpace.root }. It is empty until the space's record is on screen (at once in a space the person holds), so gate anything that compares an address with it on root itself — { $: 'spaceSettings.currentSpace.root' } around an $if on channel == spaceSettings.currentSpace.root — or the wrong branch mounts, reads, and is torn down when it arrives. taskWorkflowRule is '' | 'next' | 'next-and-back': how a task may move between the space's states — anywhere, on to the next only, or on and back one; anything but '' runs the states as a workflow, so say so beside a picker of states. autoInterpret says whether a NEW collection here starts out interpreted (a conversation keeps its own answer, autoInterpretFor). The records the space names as its landmarks (its canvas, its board) are SpaceLandmark records { name, node }: bind $queries { spaceLandmarks: { entity: 'SpaceLandmark' } } and read find(local.spaceLandmarks, { name: 'board' }).node, gating a 'no board yet' on answered(local.spaceLandmarksStatus)",
      canAdministerCurrentSpace:
        'boolean — whether this person administers the space on screen: they hold its admin role, or made it while nobody does; a personal space is its owner’s. The same answer the admin-only operations check, whatever the rules say about changing the rules (that is can() with Policy.edit). Where spaceSettings.policy.enforced is false the backend does not enforce the space’s rules, and everybody in it counts as administering it. Gate an admin-only control on this rather than on `x.author == me.did`, which asks who made the row and not who runs the space',
      viewSlots:
        "{ id, label, accepts, options: { id, name, icon, entity?, kind?, editable, fromSpace }[], chosen }[] — the view slots ($viewSlot) of the space template on screen: what each hands its view (accepts), the views that fit it, and the community's choice ('' for the template's own). What a switcher beside a slot lists; choosing one for yourself is navigation.setParam('view-' + slot.id, viewId), and for everyone ops.core.setSlotView",
      myModuleSettings:
        'SettingRow[] — the same rows, for what THIS AGENT has decided in THIS space. Private, held in the root dataset. The most specific of the four levels',
      policy:
        "Policy — the space on screen's policy, as read for this person: what can() and canAt() decide from (canAt({ record, entity }) lists every action on a record, open or closed with why). Hide a control the viewer may not use with { $: \"can({ action: 'CollectionBlock.delete', record: post })\" }; the write is judged again when it is made",
    },
    actions: {
      prepareSpaceImage:
        '(field: "avatar" | "coverImage", image: File): makes a picture the person chose into what the space record stores for that field, sized for it, and answers with it. Stores nothing: write it with ops.core.setSpaceImage in onSuccess, reading { $: "result" } — spaceImageChange(field) from @we/template-kit is the whole handler for an EditableImage',
      setViewVisible:
        '(viewId: string, visible: boolean): shows or hides a view for this agent in one space, without changing what the community has. Private. Positively phrased so a switch can pass `event.detail` bare',
      setModuleVisible:
        '(moduleId: string, visible: boolean): shows or hides a module for this agent in one space, without changing what the community runs. Private: written to the root dataset, never to the space. Phrased positively so a switch can pass `event.detail` bare \u2014 wrapping it in another token would evaluate at render time and send a constant',
      setMyModuleSetting:
        '(group: string, key: string, value?): the same, for this agent in the space on screen. Private — written to the root dataset, never to the space. Omitting `value` clears it',
    },
  },
  appearance: {
    state: {
      switcherGroups:
        'TemplateSwitcherGroup[] — pre-grouped flat items for the template switcher UI; each group has { label: string, items: { id, name, icon, editable, renders }[] }. `renders` names the record types a template declares it draws (its meta.recordViews and meta.draws), and is empty for most. Groups: "Space templates", "My templates", "Built-in". Use filter(group.items, { name: { contains: local.search } }) for search since items have a flat name field. `editable` says whether editing THAT row would open a session that can be saved — gate a per-row edit control on it, which answers for that row and not for whichever template is on screen.',
      currentSwitcherId:
        "string — the id the template switcher should show as selected. The switcher's own spelling of the current template: it differs from currentTemplate.id while a space override or a preview is in effect",
      templateOverrideOptions:
        '{ label, value }[] — options for the per-space template override picker: "Use the space\u2019s default" (space-default), "Use my default" (agent-default), then every template. Each of the first two names what it resolves to. Pre-built because a schema can map a store array into options but cannot prepend one, and without those entries overriding would be one-way',
      builtInThemes: 'array of ThemeData objects — built-in registry themes (origin: "built-in", always available)',
      installedThemes:
        'array of ThemeData objects — user-installed themes from the root dataset (origin: "custom" | "marketplace")',
      spaceThemes: 'array of ThemeData objects — themes stored in the current space (origin: "custom")',
      themeOverrideOptions:
        '{ label, value }[] — options for the per-space theme override picker: "Use the space\u2019s default" (space-default), "Use my default" (agent-default), then every theme. Each of the first two names what it resolves to. Pre-built because a schema can map a store array into options but cannot prepend one, and without those entries overriding would be one-way',
      currentThemeId: 'string — id of the currently active theme',
      spaceThemePinned:
        'boolean — this agent has pinned a theme for the space on screen that differs from what would otherwise apply, so there is something for a reset to undo. False outside a space, and false for a pin that happens to name what the space resolves to anyway. Gate a "pinned here / reset" affordance on it rather than on the pin merely existing',
      brand:
        "{ active, name, mark, wordmark, about, aboutPage, words } — the app in use, as it names and draws itself: `active` while an app brings a brand, its name (the host's own otherwise), its mark and wordmark as image addresses, a sentence about it, its own About page's id, and `words`, what it calls some of the host's own things (`words.how`, the space panel's How it works; absent when it keeps the host's). Say the app's name with appearance.brand.name, never a literal",
      themeMode:
        "'light' | 'dark' | 'system' — whether this person sees themes' light side, the dark one, or the system's",
    },
    actions: {
      switchTemplate: '(newTemplateId: string): switches to another template',
      setSpaceTemplateOverride:
        "(templateId: string): sets the template THIS AGENT sees in the space on screen, overriding the community's default. Three values: 'space-default' follows the space, 'agent-default' follows your own global default (tracking later changes to it), or a concrete template id pins that one. Private, and applied immediately when that space is the one on screen. The sentinels are named values rather than '' because they are three distinct meanings, and only one of them is no value at all",
      applyTheme:
        '(themeId: string): applies a theme where the agent is — pinned to the space on screen, or set as their global default when there is no space. What a theme picker in chrome should call: it persists, where setCurrentTheme only sets a signal that the next resolution overwrites. Which of the two it does is decided at click time, against state a schema cannot see',
      clearSpaceThemePin:
        '(): drops this agent\u2019s theme pin for the space on screen, returning it to whatever would otherwise apply. The way back out of applyTheme, so the picker need not spell the FOLLOW_SPACE sentinel as a literal. Pair with spaceThemePinned',
      setSpaceThemeOverride:
        "(themeId: string): sets the theme THIS AGENT sees in the space on screen. Three values: 'space-default' follows the space, 'agent-default' follows your own global default, or a concrete theme id pins that one. Private, and applied immediately when that space is the one on screen",
      setThemeMode:
        "(mode: 'light' | 'dark' | 'system'): chooses it, for this person everywhere. Granted to the app's own chrome, not to a space template",
    },
  },
  vocabulary: {
    state: {
      taskStates:
        '{ id, name, slug, semantic, icon, color, retired, approvals, approverKind, evidence }[] — the states this community\u2019s work moves through: its TaskState records, which a new space\u2019s starter writes. A space with none has none. Ordered by the community’s own arrangement where it has one, otherwise by what each state counts as — what is coming, what is happening, what is stuck, what is finished, what was dropped — then by slug and id, the same on every host. Empty until answered(vocabulary.taskStatesStatus), so a board never draws its columns in one order and then moves them. `slug` is what TaskBlock.status holds; `semantic` is the closed fact underneath a community\u2019s own word, so "is this outstanding?" stays answerable after a rename. Includes withdrawn states, because a task sitting in one still has to resolve — offer offeredTaskStates instead. `approvals` is how many distinct people must agree before a task enters the state (1 is a plain drop) and `approverKind` the involvement kind whose holders\u2019 agreement counts (empty: anybody\u2019s) — see taskFlow. `evidence` ({ entity, where, via, min }[]) is what must be there first, as stored; requirementLabel(requirement) says one in words. The records stay the truth: change them through ops.core.*, and $query them for anything this does not answer',
      offeredTaskStates:
        '{ id, name, slug, semantic, icon, color, retired, approvals, approverKind, evidence }[] — the same list without the withdrawn ones. What a state picker or a new board column should offer',
      involvementKinds:
        '{ id, name, slug, semantic, reflexive, appliesTo, icon, color, retired }[] — the kinds of part a person can have in a record: "Assigned" and "Reviewing" on a task, "Going", "Maybe" and "Not going" on an event, plus whatever this community has named: its InvolvementType records, which a new space\u2019s starter writes. `slug` is what Involvement.kind holds. `semantic` is the closed meaning underneath the name — responsible, reviewing, committed, interested, declined — so a board still finds the assignee after "Assigned" is renamed. `reflexive` kinds are an agent\u2019s own answer, which nobody else may give, and an agent holds one per record. `appliesTo` is the entity names the kind is offered on, empty for all — filter with `\'TaskBlock\' in kind.appliesTo || !count(kind.appliesTo)`. Ordered by what each means, then by slug and id. Includes withdrawn kinds; offer offeredInvolvementKinds. Read who holds them through the `involvement` host function',
      offeredInvolvementKinds:
        '{ id, name, slug, semantic, reflexive, appliesTo, icon, color, retired }[] — the same list without the withdrawn ones. What an assign menu or an RSVP control should offer',
      taskFlow:
        'string or no value — the name of the workflow the host keeps from this space\u2019s task states, where they ask for agreement: some state needs more than one approval, names whose approval counts, or asks for something to be there first. No value where none does. Where it has one, a card dragged into such a state waits instead of moving, and arrangedBoard(…).workflow[card.id] describes what it is waiting on. Gate an explanation of the waiting on it; entryFor takes it as enabled: !!vocabulary.taskFlow',
    },
    actions: {},
  },
  recordTypes: {
    state: {
      creatable:
        "{ label, value, icon, hue, group, description, via }[] — the content a person can create here, each with the one-line `description` from its manifest (or the shape's), ready for a we-select: this space's own models first, then WE's built-in blocks, each group by label. A built-in entity is here when it is a block there is a way to make — `authoring` fields (via 'form') or `composed` (via 'composer': a CollectionBlock, which is a note or a post, written in BlockComposer). Not blocks — spaces, templates, vocabulary entries, drawn Relationships — are never here. Filter by `via` for what a surface can host: a record form's type selector lists `recordTypes.creatable.filter(k, k.via == 'form')`; a canvas's 'add' chooser lists them all and opens the composer for 'composer'",
      kinds:
        "{ label, value, icon, hue, group }[] — every kind of record that can be shown here: what can be made, then every core block and the kinds read without being made (a drawn connection, the space's vocabulary). hue is the palette hue the kind is drawn in where the community has chosen no colour — WE's own kinds have one chosen for what they are, and any other takes one from its name, the same everywhere. For colouring cards by kind: the kit's kindColour reads the community's choice first",
      declared:
        "{ name, source, plumbing, properties, nameProperty?, interpretationHint? }[] — every class the space knows of, each once, from where its name resolves: source 'space' (the community's own models, which win over a built-in of the same name), 'core', 'module', then 'foreign' — a class the space holds that none of those names, which another app brought. `plumbing` marks WE's own structural classes (a Space, a setting, a placement, a community's vocabularies), which a list of what a space has defined leaves out. Another app's classes are `recordTypes.declared.filter(c, c.source == 'foreign' && !c.plumbing)`",
      displays:
        "Record<entity, RecordDisplay> — how to show an instance of each creatable model, every core block (a divider or a quote card included) and Relationship, keyed by entity name and derived from its declaration: { entity, label, plural, icon, title, summary, media, mediaRelation, fields[] }, where plural is what many of them are called (a list of them is named this: 'Action items'), and title/summary/media name the properties playing those roles ('' when none does) and mediaRelation names a relation to an ImageBlock that pictures the record when no property does — look the image up by the ids it holds ({ entity: 'ImageBlock', where: { id: row[display.mediaRelation] } }) rather than drawing them and each field is { name, label, kind, role, options, vocabulary }. kind is one of text, longText, number, boolean, date, datetime, color, url, image, file, json, relation (with target, the model it points at); role is title, summary, media or detail. `options` is the values a field is allowed to hold where the model closes the set (a task's status — the community's own state slugs), empty otherwise — count() it to tell a state worth drawing as a we-badge from free text, and map it into a we-select rather than offering a text box that accepts a word the model does not know. `vocabulary` names the community list a value is a slug of ('taskState' for a task's status, looked up in vocabulary.taskStates for its name and colour), empty otherwise. Index it by a row's type — { $: 'recordTypes.displays[row.__subjectClass]' } — and render the fields with $each; see \"A record of any type\" in Common Patterns",
      interpretable:
        "string[] — entity names an interpretation pass COULD write here: core vocabulary that declares itself interpretable, then every adopted shape that does, then the classes the space already had (those saying how to be read first). Candidacy, not a decision — which of these a collection actually looks for is two layers down (weApp.spaces.interpretationTargets, the default a new collection copies, then the collection's own list). Read it to offer a choice, and to display findings: a card should show a record somebody interpreted an hour ago even if the target has since been switched off",
      spaceDefined:
        '{ id, name, icon, description, version, problems }[] — the record types THIS space defines, including any that could not be adopted (`problems` says why; empty for a healthy one, and `declared` lists only the healthy). `id` is what shell.openRecordTypeEditor and shell.deleteRecordType take',
      hintable:
        "string[] — WE's built-in entities whose AI hints a space may tune (TaskBlock, EventBlock, Relationship). The space's own record types are tunable too; pass either name to shell.openRecordTypeHints",
    },
    actions: {},
  },
  workflows: {
    state: {
      workflowsAvailable:
        'boolean — this space has workflows at all: its backend offers them and it is a WE space. Gate a Workflows route or a "Start workflow" control on it',
      capabilities:
        "{ requirements, enforcement, sealedEvidence, contention } | null — what this backend can do with workflows. `requirements` lists the kinds of rule it enforces ('approvals', 'evidence', 'consensus' where a step may ask for a ratio, a majority, everyone or no objection rather than a count, and 'completion' where a final step may call a declared operation when a record enters it — `onComplete: { call, args }` on the step, args read from `this` (the record) and `receipt` (the move), the operation reading only the record and what its relations reach; and 'runs' where a run may be opened apart from a record, which an operation declaring `agreement` needs: invoking it ends pending until others agree); `enforcement` is 'server' (one authority applies every rule) or 'peers' (every member's software applies them, so a member running other software can write past one — say so beside a rule); `contention` is 'stall' when two moves out of one step both agreed leave a record stuck until somebody withdraws, or 'first' when the earlier wins",
      list: "{ name, label, editable, records, running, archived, entities, steps, moves }[] — every workflow in the space, archived ones included, by label. `running` is how many of its records are not at a final step, live from the watched records (0 for an archived one). `editable` is false for one written by something that uses more than this editor shows, and for the task-state workflow (vocabulary.taskFlow), which the space's task states write and is edited in the space's settings; `entities` are the entity names one may be started on, empty for any record; `records` is how many records are going through it; `steps` ({ name, label, final }[]) and `moves` ({ from, to }[]) are its definition once read — what a map of the space's workflows draws. `path` ({ name, label, final, move?, forks: { name, label, move? }[] }[]) is the main path on one line, each step with the name of the move that brings it from the step before (move) and its other ways on (move: each move's name), and `side` ({ name, label }[]) the states every step can reach — what the Flows card draws: the path, a '+N' badge per step with forks, and side states as 'from any step'. The ones a record can be started on: `workflows.list.filter(f, !f.archived && f.name != vocabulary.taskFlow)`",
      runs: 'Record<workflow, { record, state, since, lastActivity, waiting, stalled }[]> — by workflow, every record going through each workflow not put away, the task-state one included: where it stands, and the moves asked for out of there ({ to, approvers, rejecters, abstainers, askedAt, note }). A board passes `workflows.runs[vocabulary.taskFlow]` to arrangedBoard as runs',
      byRecord:
        'Record<recordId, { workflow, label, state, stateLabel, waiting, stalled, next, asks }[]> — by record, every workflow not put away it is going through, the task-state one included, and where it stands: what a chip on a card shows. `next` ({ name, label }[]) is where it may be asked to go, for move; `asks` ({ to, toLabel, approvers, rejecters, needs, note, mine }[]) the moves waiting on agreement — offer withdraw where `mine`, move to the same `to` to agree, reject to vote against. Read as `workflows.byRecord[card.id]`, which is undefined for a record in none; leave out `vocabulary.taskFlow` where the card shows its state already',
      details:
        "Record<workflow, { name, label, hint, entities, editable, archived, rule, definition, steps, transitions, records, recordsStatus }> — by name, every workflow not put away, once its definition is read. Which one a page shows is the page's own state: `workflows.details[local.flow]` (the kit's WORKFLOW(name)). `definition` is the workflow as stored — what workflowDraftOpen opens an edit from, and what workflowLanes lays out as lanes to draw. `steps` are { name, label, final, approvals, approverKind, approverLabel, evidence, requires, hint, alsoFrom }, `requires` being each thing entering it takes as a short phrase; `transitions` every move it allows, { from, to, fromLabel, toLabel }; `rule` is 'next', 'next-and-back' or 'any'. `records` are what is going through it, newest first: { id, record, title, kind, startedAt, state, stateLabel, stalled, waiting, walk, next }, `title` what the record is called (its name, else its kind and a short id, never empty), `kind` what kind of record it is ('Task', empty until read), `startedAt` an ISO date for a we-timestamp (empty when unknown), `walk` its path as { name, label, at } with `at` 'done', 'current' or 'ahead' — a stepper — and `next` where it may be asked to go, `waiting` each move asked for { to, toLabel, approvers, rejecters, needs, note, mine }. `recordsStatus` says whether the records have been read — gate anything offered only for a workflow with none on it",
      active:
        '{ id, workflow, label, record, title, kind, state, stateLabel, lastActivity, waiting, stalled }[] — what is going on: every record still going through a workflow it can be started on, across all of them, latest activity first; a record in two workflows is two rows. `lastActivity` is an ISO date, empty where unknown. The task workflow is not among them: the board is where a task is',
      moves:
        "Record<workflow, Record<recordId, { from, to, fromLabel, toLabel, approvers, at, when, evidence, note }[]>> — the moves a record made in a workflow, oldest first, filled by loadMoves; `when` is `at` as an ISO date. Read as `workflows.moves[name][record]` (the kit's WORKFLOW_MOVES), undefined until asked for",
    },
    actions: {
      loadMoves:
        '(workflow: string, record: string): reads the moves a record made in a workflow into workflows.moves[workflow][record] — for an expanded row. Reads only',
      save: '(definition: WorkflowDefinition, isNew: boolean): writes a workflow — a new one, or an edit of one by its name — as workflowDefinition of a draft says it, and resolves with its name. Refused for anybody who does not administer the space, for the task workflow, for one `editable` is false on, for a new one named like another, and for what the backend cannot hold',
      remove:
        '(name: string): deletes a workflow nothing is going through. Refused as save is, and for one a record is still in: archive that instead (ops.core.setWorkflowArchived), which keeps its records',
      start: '(workflow: string, record: string): puts a record through a workflow, at its first step. Anybody may',
      move: "(workflow: string, record: string, to: string, note?: string): asks for a record to move — the same call whether the viewer is first to ask or agreeing with somebody who did. Resolves with an outcome, not a word. Done (onSuccess) when the record moved: result.outcome is 'moved' or 'already-there'. Pending (onPending) while it has not: result.why is 'approvals' while agreement is awaited and 'unconfirmed' when the answer was slow, and it is also pending while the move is held (agreed into a final step whose operation was refused or failed; the ask stays recorded) or stalled. Refused (onRefused) otherwise, with the reason in result.why — 'not-allowed', 'unwired' (the step counts an app's slot nobody fills here yet), 'unmet', or the space policy's own ('not-permitted', 'condition', 'unreadable') — and result.message the sentence. The unhappy ones are said in a toast already. Asking replaces any vote of the viewer's against the move. For the task-state workflow (vocabulary.taskFlow) it is how a task's state changes where a state asks for agreement: once a task has a run its state is read from the run, and nothing is written to its status; a board chains ops.core.moveCard with keepState: true in onSuccess to place the card. A task's status written directly into a state that asks for agreement is refused",
      reject:
        "(workflow: string, record: string, to: string): votes against a move somebody has asked for — the viewer's last vote on it counts, so an ask of theirs for it goes. Resolves with an outcome, as move does: pending once the vote is recorded, and refused with result.why 'not-asked' when nobody has asked for that move, or with the policy's reason (judged as the vote it is). Never moves the record; whether it stops the move is the step's rule (a count ignores it, a majority weighs it, noVeto is stopped by it)",
      abstain:
        "(workflow: string, record: string, to: string): abstains on a move somebody has asked for — neither for nor against, as the viewer's last vote. As reject otherwise",
      withdraw:
        "(workflow: string, record: string): takes back the viewer's own votes (for, against, abstaining) on a record's waiting moves, never anybody else's, never a move that happened. The task-state workflow included",
    },
  },
  history: {
    state: {
      of: "Record<key, { canUndo, canRedo, undoLabel, redoLabel }> — this template's own undo keys holding anything, by the key each was recorded under. Read history.of[key].canUndo ?? false for an undo button, and undoLabel for its tooltip. Another template's keys are never here",
    },
    actions: {
      undo: '(key: string): puts back the latest act recorded under key, whole; where it no longer applies (somebody changed what it would put back) it is dropped, the person is told, and nothing older is undone on that press. An act is recorded by invoking an operation with { history: key, label } as its second argument. Needs a press',
      redo: '(key: string): does again the latest act undone under key, whole, or drops it as undo does. Needs a press',
    },
  },
  shell: {
    state: {
      spaces:
        "{ id, spaceId, recordId, name, description, avatar, kind: 'personal' | 'shared' | 'foreign' | 'joinable', loading, canAdminister, discovery, location, defaultTemplateId, defaultThemeId }[] — the person's spaces in the order they keep them: what a sidebar, a home page or a list of spaces draws. canAdminister is null until that space's rules have been read. A row for joining a space everybody may join comes first while the person has not (kind 'joinable', known by its spaceId, no recordId). Filter it by kind — { $: \"filter(shell.spaces, { kind: ['personal', 'shared'] })\" } for the spaces themselves — or sort it again; never rebuild the order. kind 'foreign' is something held that is not a space yet, or one whose record is still `loading`. navigation.navigateToSpace takes a row's id or spaceId. No row carries a link into its space",
      activeView:
        "string — the view open above everything: 'settings', 'profile', 'about', one of the app's own pages by its id, or another of the host's own; '' while none is. Light a rail item with shell.activeView == 'settings'",
      viewPath:
        "string | null — where inside the open view it stands, as a path without its query ('/users', '/spaces/space'); null before the view has said. What the page answers as parameters stays the host's. Light a rail item for one page of a view with shell.activeView == 'host' && shell.viewPath == '/users'",
      spaceSettingsOpen:
        "boolean — the panel of the space's settings is open. It is about the space on screen, so it needs no id; bind a gear's active state to it",
      appSettingsOpen:
        "boolean — the person's own settings are open as a panel beside the space (where the app in use places no Settings page of its own; there shell.activeView == 'settings' says it instead). Bind a settings gear's active state to it",
      appSettingsPath: "string — where in that panel the person is, a settings path such as '/appearance'",
      assistantOpen:
        "boolean — the assistant is open: the agent that builds a space while somebody talks to it, one panel for the whole app. Bind a launcher's active state to it",
      assistantNotice:
        "'unread' | 'waiting' | null — one of the assistant's conversations has a reply the person has not seen (unread), or waits on them (waiting, mark it more strongly). For a dot on the way into the assistant",
      assistantNotices:
        "Record<string, 'unread' | 'waiting'> — the same by place: a space's dataset id (shell.spaces row id) or 'personal'. For a dot on a space's face: shell.assistantNotices[space.id]",
      moduleLaunchers:
        "{ id, icon, label, active, busy, concealed }[] — a launcher per panel a module available here asks a button for, then each module's own launchers: what a module rail draws. Pass a row's id to shell.launchModule. `active` lights the button, `busy` says the module is working in the background, `concealed` that its panel is open where nobody can see it",
    },
    actions: {
      openView:
        "(view: string): opens a view above everything — 'settings', 'profile', 'marketplace', 'about' (the app's own About page where it has one) or one of the app's own pages by id. Any other id opens nothing. Needs a press",
      closeView: '(): closes the view above everything',
      openSpaceSettings:
        "(section?: string, focus?: string): opens the space's settings at a section ('about' | 'people' | 'vocabulary' | 'appearance' | 'features' | 'workflows'; another opens the top one), about one thing in it where given — a vocabulary row's id, a workflow's name. For a toggle, a handler $if on shell.spaceSettingsOpen calls this or closeSpaceSettings. Needs a press",
      closeSpaceSettings: "(): closes the space's settings",
      openAppSettings:
        "(path?: string): opens the person's settings as a panel beside the space, at a settings path where given ('/appearance', '/devices'). Needs a press",
      toggleAppSettings: '(): opens the settings panel where it is closed, closes it where it is open — for a launcher',
      closeAppSettings: '(): closes the settings panel',
      openAssistant: "(): opens the assistant. Asks it nothing: what it is asked is the person's to say",
      openAssistantWith:
        "(draft: string): opens the assistant on a new conversation with draft in its field, for the person to read and send — a search box's question carried over. Never sends it. Needs a press",
      closeAssistant: '(): closes the assistant; a reply it is writing carries on',
      toggleAssistant: '(): opens the assistant where it is closed, closes it where it is open — for a launcher',
      openRecordTypeEditor:
        "(id?: string): opens the host's record type wizard — empty for a new record type of this space, or holding the stored one named (a recordTypes.spaceDefined id) to edit it. The person saves it there. Needs a press",
      openRecordTypeHints:
        "(entity: string): opens the host's editor for how AI interprets one kind of record in this space — a recordTypes.hintable name or one of the space's own record types. Needs a press",
      deleteRecordType:
        '(id: string): takes a record type definition out of the space, by its recordTypes.spaceDefined id. Existing records keep their data; only the definition goes. The host raises its own confirmation first. Needs a press',
      openCreateSpace:
        "(socialDnaId?: string): opens the host's dialog for making a space, with that one entry of weApp.spaces.socialDna ticked when one is given; the person fills it in. Needs a press",
      openJoinSpace:
        "(link?: string): opens the host's dialog for joining a space, holding the address given; the person presses Join. Needs a press",
      reorderSpaces:
        "(ids: string[]): keeps the person's spaces in a new order, by row id — the order shell.spaces lists them in from then on. Private to the person. Needs the spaces capability",
      openChat:
        "(request?: { datasetId?, spaceName?, draft?, prefill? }): opens the host's conversation with the assistant. From a space's template it is always the space on screen's, so name no space; `draft` or `prefill` is put in the composer for the person to send, never sent",
      startFork:
        "(): opens the host's dialog for naming a copy of the template on screen. Copies nothing until the person presses its button. Needs a press",
      startFresh: "(): opens the host's dialog for naming a new, empty template. Needs a press",
      editView:
        "(id): opens the host's editor on a view where the space draws it — the way back to one made for a slot (show it in its slot first). A built-in view or page is first copied into the space (admins only) and the copy edited: a section's copy takes its place for every member, a slot's page stays and its copy is a new view, shown in that slot for this reader. Answers false when nothing opened. Needs a press",
      startView:
        "(slot, name?): opens the host's dialog for naming a new view for a view slot — pass a row of spaceSettings.viewSlots. Once named, the view is made drawing what the slot hands over (saved in the space by default), shown in the slot for this reader and edited there. Given a name, it is made in the space at once, without the dialog. Needs a press",
      enterTemplateEditing:
        "(action?: 'edit' | 'fork' | 'fresh'): opens the host's editor on the template on screen, or the dialog for a copy or a new one. Resolves whether a session opened: a built-in offers its copy instead",
      enterThemeEditing:
        "(themeId?: string): opens the host's theme editor on that theme, else the one being edited, else the theme on screen",
      startThemeFork:
        "(themeId?: string): opens the host's dialog for naming a new theme, a copy of the one named or of the theme on screen. Needs a press",
      launchModule:
        "(id: string): presses a launcher by its row's id — opens its panel, closes it if it is in sight, brings it into sight if it is hidden, or does what the module's launcher does. Needs a press",
    },
  },
  assistantStore: {
    state: {
      assistantOpen: 'boolean — the assistant is open. A template reads it as shell.assistantOpen',
      assistantNotice:
        "'unread' | 'waiting' | null — something unseen in any conversation. Read as shell.assistantNotice",
      assistantNotices: "Record<string, 'unread' | 'waiting'> — the same by place. Read as shell.assistantNotices",
      assistantCentred:
        'boolean — the assistant covers the whole space: the space is new and nothing has been built. It moves into a panel at the right edge once something is',
      assistantAvailable: 'boolean — the node has a language model the assistant can hold a conversation through',
    },
    actions: {
      openAssistant: '(): opens the assistant',
      closeAssistant: '(): closes the assistant',
      toggleAssistant: '(): opens or closes the assistant',
    },
  },
  chatStore: {
    state: {},
    actions: {
      openChat:
        "(input?: { datasetId?: string; spaceName?: string; draft?: string }): opens an AI chat — global with no datasetId (the session carries no capabilities, so it reaches everything the app's token does), or scoped to that one dataset with 'this space only'. `draft` is a question the chat opens a fresh conversation for and sends at once. A panel on desktop, the bottom sheet on a phone",
    },
  },
  clipboard: {
    state: {},
    actions: {
      copy: "(text, what?: string): copies text to the clipboard and confirms with a toast — '<what> copied', or 'Text copied'. A non-string is copied as JSON. For a copy button beside something long: a prompt, a log, an id. Host chrome only (the `clipboard` capability) — a space template's bag does not have it",
    },
  },
  sessionStore: {
    state: {
      bootState: "string — 'initialising' | 'login' | 'createAgent' | 'finishing' | 'ready' | 'error'",
      signInStep:
        "string — which step of signing in the screen is on: 'switching' | 'setUpAi' | 'settingUp' | 'starting' | 'waitingOnPerson' | 'preparing' | 'unlock' | 'create' | 'failed' | 'ready'. One answer, in that order of precedence — a sign-in screen draws the step this names rather than working it out from bootState and the account flags",
      signIn:
        "{ step, title, message, fields, actions, error, busy, part } — the current sign-in step described as data, for a sign-in screen drawn in the template's own style: fields are record form rows (control 'text', 'image', or 'credential' — the host's password field, placed with its purpose 'current' or 'new' as { type: 'CredentialField', props: { purpose: field.purpose } }), actions are { id, label, primary }, error says why the last attempt failed, part names a host part to place for what is not fields. Answer it with session.submitSignIn(action.id, values)",
      bootError: "string — why the boot failed, when bootState is 'error'. Empty otherwise",
      passwordError:
        'boolean — true after an unlock the backend refused. Not set when it merely timed out; see loginError',
      loginError:
        'string — why the last sign-in failed when the password was not the problem (the backend took too long to finish), ready to display. Empty otherwise, and never set together with passwordError. Show it where passwordError’s message goes: { $: "weApp.session.passwordError ? \'Incorrect password\' : weApp.session.loginError" }',
      loginLoading: 'boolean',
      createAgentLoading: 'boolean',
      host: 'BackendHostInfo | undefined — the node this session runs against when it is somebody\'s hosting rather than this machine (id, name, description, imageUrl, location, url, computeSpecs, aiModels, rates). Undefined on desktop and on a local executor, so its presence is also the answer to "am I a guest here?" — gate any "connected to" UI on it. `aiModels` comes from the host directory and needs no capability, so it answers "can this node transcribe?" even where the executor refuses to list its models',
      hostAccount:
        'BackendAccountInfo | undefined — this agent\'s account with that node (email, remainingCredits, walletAddress, freeAccess). Check freeAccess before showing a balance: on a free node the credit figure means nothing and "0" reads as an account that has run dry',
      isGuest:
        'boolean — this identity was minted for somebody who arrived on a guest invite link rather than chosen by them. NOT the same question as `host`: an ordinary member of a hosted deployment has a host and is not a guest. Read it where the app explains itself to the person using it — why it is asking for a name, what "log out" would mean for an identity with no other way back',
      hosted:
        "boolean — this session runs on somebody's hosting (a password or a device key), so Settings can show the balance and a Change host button. False on this machine's own node, a desktop's remote node and an operator",
      billing:
        '{ free, balance } | null — the live balance of a hosted session, for Settings: `free` is a host that gives this person free access (show "Free on this host", no top-up), `balance` is the text to show. Null when not hosted or the host has not answered',
      creditGate:
        "{ balance, walletAddress, unit, status, message, required } | null — the host's own 'Add credits to start' screen's state: set while a hosted session on a paid host has no credits, null otherwise. balance is empty until the account has been read (draw it as unknown, never as 0). Host chrome only (weApp.chrome.creditGate); nothing a template draws may read or answer it, since money is asked for there",
      identityCapabilities:
        'IdentityCapabilities — what the backend in use can do with the person\'s identity beyond this session, one boolean per part of Settings: password, passkey, masterKey, recoveryWords, keyLog, export, logOutEverywhere, deleteAccount, devices, linkDevice, switchDevice, plan, billing. All false until a backend reports otherwise, and all false on a backend with no identity support. Gate an identity control on its own flag rather than hiding the section — the kit\'s comingSoon fragment draws it greyed out with a "Coming soon" tag until the flag turns true',
      devFeatures:
        'boolean — whether this build has developer features at all: a dev server, or a deploy of work in progress (a preview). The ceiling devTools sits under. Gate the way to the developer switch on this',
      devTools:
        'boolean — whether developer affordances should be VISIBLE. True in a development build unless a developer has thrown the Settings → Developer switch to see what a shipped app looks like. Reactive, so a control gated on it appears and disappears on the press. Gate any developer-only control on this — a schema-test page, a fixture toggle — and wrap it in $if rather than hiding it, since a hidden row is still in the accessibility tree and still found by find-in-page. Never true in a production build, whatever the switch says',
      testPeople:
        'boolean — whether the test people are offered: fake participants and fake cursors in a call, pretend people on a weighed canvas. OFF until a developer turns it on in Settings → Developer, and never on while devTools is off. Gate any control that puts people on screen who are not there on this, not on devTools',
      credentialEntered:
        "boolean — something has been typed into the host's password field. The password itself is never readable from a template — see CredentialField — so gate a Sign in button on this",
      credentialConfirmed:
        "boolean — a CredentialField with purpose 'new' holds a password of at least 8 characters, typed twice and the same both times. Gate the call to weApp.profile.completeAccountSetup on it",
      setDevTools:
        'shows or hides developer affordances for this device. Takes the value a switch emits, so pass `event.detail` bare — wrapping it in another token would resolve at render time and send a constant. Cannot turn them ON in a production build; the build is the ceiling. Gate the control that calls this on devFeatures, NOT on devTools — gating the way to the switch on the switch makes turning it off a one-way door',
    },
    actions: {
      addCredits:
        "(): opens the host's own 'Add credits' screen on request, not only when the balance is empty. The screen then offers 'Not now'. The same top-up as the gate; nothing else asks for money",
      changeHost:
        '(): leaves this host: forgets the remembered connection, signs out and reloads, so the host choice (your hosts, an address) shows. Does not clear site data; the spaces stay on the host. Also "Start again" from a failed boot: with no session, or a sign-out that fails, it still forgets the connection and reloads. Put it beside "Try again" (retryBoot) on the failure screen',
      dismissCreditGate:
        "(): closes the 'Add credits' screen when it was opened from Settings; does nothing when the host asked for it. Host chrome only (weApp.chrome.dismissCreditGate)",
      topUp:
        '(address: string, amount: string): saves the wallet address when it changed, then asks the host for a payment of that many, in the unit creditGate.unit names. Never rejects: the outcome is in creditGate.status and creditGate.message. Host chrome only (weApp.chrome.topUp)',
      submitSignIn:
        "(action: string, values?: Record<string, unknown>): answers the current sign-in step (session.signIn) with one of its actions' ids and the values of its non-password fields by name. Ends done, or refused with why 'no-step', 'invalid' or 'failed' — handle it in onRefused with result.message. The password is read from the host's own field, never passed",
      unlock:
        "(): signs in with what was typed into the host's password field (a CredentialField with purpose 'unlock'), and loads user data. Takes no password, on purpose: nothing a template collected can be handed to it. Rejects when the unlock fails",
      touchCredential:
        "(): asks a CredentialField with purpose 'new' to show what is wrong with it — the $touch: '$all' for fields a template cannot reach. Put it beside $touch in a Create account button's handler",
      clearPasswordError:
        '(): clears the failed-unlock flag. Wire it to the CredentialField\'s onEdit — the verdict was on the submitted password, so editing that password retracts it and a stale "Incorrect password" should not sit over the correction',
      retryBoot:
        '(): starts the whole boot again from the failure screen, by reloading. A failed boot can have got anywhere before it threw, so retrying in place would race the remains of the first attempt',
      logout: '(): locks the agent and returns to the login screen',
      setTestPeople:
        '(on: boolean): turns the test people on or off for this device. Takes the value a we-switch emits, so pass `event.detail` bare. While devTools is off the device keeps the choice, but testPeople stays false until devTools is on again',
      setDevTools:
        '(on: boolean): shows or hides developer affordances for this session. Takes the value the control shows, so a we-switch can pass `event.detail` bare. Cannot turn developer UI on in a production build',
    },
  },
  accountStore: {
    state: {
      canManageAccounts:
        'boolean — the host can manage local accounts (false on web). Gate every account control on this',
      accounts:
        'Account[] — local accounts (id, name, avatar, active, hasAgent, sharedWithLauncher). id is the data directory; hasAgent is false for one scaffolded but never set up',
      activeAccount:
        'Account | undefined — the account this app instance is running against. Correct at first paint: the list is seeded from a synchronous cache',
      isFirstRun:
        'boolean — nothing has ever been set up on this machine: the host has answered and no account holds an identity yet',
      busy: 'boolean — a mutation is in flight; a successful one ends in a relaunch',
      error: 'string — the last account error, for display',
      pendingRemoval: 'Account | null — the account a removal was requested for, awaiting confirmation',
    },
    actions: {
      createAccount:
        '(): creates an account under a provisional name and switches into it — the setup screen names it. Does not return on success',
      switchAccount: '(id: string): switches to another account. Does not return on success',
      requestRemoval: '(id: string): opens the removal confirmation for that account',
      cancelRemoval: '(): closes the removal confirmation without deleting',
      confirmRemoval: '(): deletes the account awaiting confirmation',
    },
  },
  runtimeStore: {
    state: {
      canManageHosting: 'boolean — desktop local operator only; gate the hosting route and nav on this',
      hostingEnabled:
        'boolean | null — whether the node hosts other people; null until read; false means personal use only',
      hostingWizard:
        "{ step, stepErrors, busy, progress, blockReason, blockDetails, blockRemedy } — the hosting setup wizard: step 'off' | 'mode' | 'account' | 'verify' | 'join' | 'prices' | 'reachability' | 'dashboard' is the current expanded decision; stepErrors Partial<Record<HostingWizardStep, string>> are step-local read or action errors — render only with their step; busy is one hosting action in flight — disable forms until it settles; progress is the current join/account step or last result; blockReason says why the node refused to turn hosting on, when the backend can explain it — it disables hosting until the backend connection changes; blockDetails is the raw refusal for a collapsed Details disclosure only; blockRemedy is what the operator can do about it, in the backend’s words, empty when there is no block",
      hostingTerms: 'string — exact index beta terms; empty blocks signup',
      hostingAccount:
        "{ email, stage } — the hosting-index account: email the signed-in index address (empty after sign-out); stage 'signed-out' | 'verify' | 'ready' — the index-account step, not the node login",
      hostingFreeAccess: 'boolean — global free hosting; bypasses billing for every hosted user',
      hostingLedger:
        '{ currency, unit, addressHint } | null — what the node’s ledger is called, the unit amounts are in and how an address on it looks; name them from here, never by hand. Null on a node that cannot charge',
      hostingSnapshot:
        'HostingSnapshot | null — installed and bundled DNA, key, joined provision, network, install errors and ledger',
      hostingUsers:
        'HostingUser[] — hosted accounts and their credits, not the index account; an account is keyed by its DID (id) and its email may be null',
      hostingUserRows:
        'HostingUserRow[] — hosted users for display, online first, then most recently seen: id (DID), name (email, else shortened DID), lastSeen ("3 min ago" | "Never"), online (seen within 10 minutes, the executor’s own window; there is no live presence signal), standing ("Free access" | "Metered · N credits" — the policy in effect, host-wide free included), credits, freeAccess (the account’s own flag, or a write still in flight — what the switch sets, not the policy in effect), metered (the policy in effect: usage is billed — false under host-wide free whatever the account flag), paid (what they paid on the loaded wallet page, empty when none is attributed), perspectives ("3 spaces", empty when unknown), walletAddress. No sign-up date: the node does not record one',
      hostingUsersRead:
        "'idle' | 'ok' | 'failed' — where the hosted-users read stands on this connection: 'idle' until it has answered, 'failed' when the last read failed (the error line has the reason). Gate \"Nobody has signed up yet\" on 'ok' — an unanswered or failed read is not an empty host",
      hostingUsersSummary:
        '{ total, online, metered, free } — counts over hostingUserRows, of the policy in effect: host-wide free meters nobody',
      hostingWalletView:
        '{ balance, proposed, feesOwed, address, incoming, outgoing, entries, scope } — the operator wallet: balance formatted with unit (`1,020.00 HF`; empty when unreadable); proposed and feesOwed are one plain line each, empty when the ledger names none; address is the node’s own ledger key to receive at; incoming/outgoing are { total, count } of settled transfers on the loaded history page only (offers still waiting and refused ones are listed but not counted); entries[{ key, direction "in"|"out"|"unknown", label ("Received", "Sent", "Sending", "Incoming proposal", "Rejected", "Unclassified"), amount (signed, with unit; unsigned on an unclassified row, empty when unreadable), counterparty (hosted user email when the address is theirs, else shortened address), date (device-local), details (label: value lines for an opened row), unclassified }], one per transfer — a reading the page could not place (another unit, no amount or direction, an unplaced tx_type) keeps a row marked unclassified with the raw record in details rather than being dropped; scope says what the totals cover',
      hostingPayoutAddress:
        'string — the operator’s payout address, saved on this device only (the node stores none); prefill the transfer recipient from it',
      hostingRates:
        '{ rows, unmetered, unsaved } — the price table: rows is HostingRateRow[] — one row per operation the node bills, as the backend lists them: key, label, unit (what one price buys: per link, per token…), saved (null when unsaved), effective (saved, else what the node bills unsaved), plain (effective as plain decimal text, for an edit field), suggested, summary; unmetered is HostingRate[] — saved rates no billing path reads (old free-text keys, deleted models); unsaved is some metered key having no saved rate',
      hostingEarnings:
        'HostingEarnings | null — incoming payments on the loaded history page (not lifetime revenue; may include gifts/refunds): total, count, recent[{amount, from, date}], perUser[{did, email (null when the account has none), total, count}] when payers match hosted users, scope note',
      hostingTransferReview: 'string — the transfer awaiting typed SEND confirmation; empty when none',
      hostingTransferRecipient:
        "string — the pending transfer's resolved recipient: a hosted user's email already read as their wallet address, so a recipient shortcut compares the review's own address, not the field. Empty when none",
      hostMode:
        "boolean — hosting is on for this node: the app opens the host dashboard (shell view 'host') instead of the person's own spaces; it closes when hosting is turned off",
      hostFree:
        "boolean — in host mode, and hosting is free for everyone; false while hosting is paid with the ledger's currency (HoloFuel) or hosting is off. The host rail marks the mode by it and hides Prices and Wallet while it is true",
      hostingPayoutSupported:
        'boolean — the node offers automatic payout. The probe checks only two things: runtime.info lists hostingAutoPayout, and the client has the hostingPayoutConfig method — the write, status, log and pay-now calls (hosting.payout*) are not probed, so a failure there surfaces as that action’s error, not as unsupported. False also while the check itself failed: it is retried (hostingPayout.probeFailed says so), so prefer a "could not check" wording over a flat "not supported", and either way offer a manual send through hostingReviewTransfer',
      hostingPayout:
        "{ supported, probeFailed, probeAnswered, revision, loaded, busy, error, readError, progress, enabled, address, addressConfirmed, configFresh, timesLocal, keepBalance, minAmount, maxAmount, phase, statusText, nextRun, consecutiveFailures, pausedReason, log, logRead } — automatic payout run by the node (ad4m#2274), read while the host view is open and polled every 30 s (the node pushes nothing): times and nextRun are in the person's local time; probeFailed is the support check having failed rather than answered no — it is retried and supported stays false meanwhile, and probeAnswered is false until this port's check has answered at all (say 'checking' then, not 'unsupported'); addressConfirmed is false after the address changed, until one hostingPayoutNow succeeded, and payouts stay paused until then; configFresh is the shown settings being a current read of this node — gate a payout confirmation on it; revision bumps whenever the committed settings change — bind an editor baseline or a confirmation to it, so a settings change since drops it; readError says what a re-read could not get back (an action's refusal is error — the shown values stay the last answers); phase is 'disabled' | 'noAddress' | 'awaitingConfirmation' | 'armed' | 'running' | 'failed' with statusText saying it in a sentence; log[{id, when, outcome, text, tx}] newest first, and logRead says the log was read at least once — only then does an empty log mean no payouts. Amounts are decimal strings in the ledger unit",
      hostingDashboard:
        "{ usersRead, users, online, onlineUsers, earned, earnedScope, balance, balanceUnit, balanceAmount, attention, recent } — the host dashboard: usersRead says the latest hosted-users read succeeded — gate user counts and 'no users' empty states on it, since without it an empty list is not known to be nobody. It is not a sticky load-completion flag: a failed poll sets it back to false while the rows it last answered remain on screen; users and online are counts (online = seen within the executor's 10-minute window); onlineUsers[{id, name (email or short DID), standing}]; earned is incoming payments on the loaded wallet page only, with earnedScope saying so, empty without a page; balance is the node's spendable amount with its unit, balanceUnit the unit the read named (the ledger's own when it named none), and balanceAmount the same as a plain decimal — only while the read was in the ledger's unit, so the payout shortcut never prepares another unit's balance as one; all three empty when unknown; attention[{text, page: 'users'|'prices'|'node'}] lists users out of credits, metered operations without a saved rate and an unreachable node; recent is the last incoming payments. Never names or content of a hosted user's spaces",
      hostingReachability:
        "{ publicUrl, status, verified, private, outcome, settled } — the public-address check: publicUrl is the current HTTPS/WSS address, restored after a desktop restart for automatic verification — only an address Verify’s endpoint check accepted is kept across starts, a typed draft stays in memory; status is the result of the last check (empty before any), shown in the reachability step; verified is the entered URL answering over HTTPS and WSS — it gates continuing past the reachability step and any 'sign up at this address' hint; private is the verified URL being reachable on a private network only (loopback, RFC1918, tailnet/local names): it can be probed but must not be published to the index; outcome is 'idle' | 'checking' | 'success' | 'failure' — where the last check stands; settled is the setup not waiting on a check for this URL — it verified on this connection. A saved address restored from an earlier run is only a candidate: it is re-checked in the background and counts as unsettled until that answers, so the dashboard draws a warning with a re-check button rather than recommending it as this node’s signup address",

      canManageTrust: 'boolean — gate the trusted-agents section on this',
      canManageNetwork: 'boolean — gate the peer-network section on this',
      canRestartNetwork:
        'boolean — the backend can restart its networking layer, and the restart does something. Gate a restart control on this, not on canManageNetwork',
      canManageApps: 'boolean — gate the authorized-apps section on this',
      canManageLanguages: 'boolean — gate the languages section on this',
      canConfigureExecutor:
        'boolean — how the backend starts can be changed: this host starts it, or it is a server this person operates. False on web, and on a server where they are only an agent',
      executorOnServer:
        'boolean — the backend is a server reached by its address, not this computer; keys only its own machine may change show "Only from that computer" and are not editable',
      unsupportedCapabilities:
        "{ name, firstSeen }[] — capabilities this backend was asked for and does not have, `name` being the backend's own word for each (its RPC method name), so it can be searched for in that backend's source. What a node running an older build looks like from inside the app: the adapter degrades rather than failing, so the symptom is a part of the app quietly doing less, and this is the only thing connecting that to the node. EMPTY MEANS NOTHING HAS BEEN REFUSED YET, not that the backend is current — nothing is recorded until something asks — so say as much rather than rendering silence as health",
      mcpEnabled: 'boolean — whether the backend serves MCP on its next start',
      mcpPort: 'number — the port MCP is served on',
      executorRestartPending: 'boolean — settings were changed that the running backend has not picked up',
      executorConfigFile:
        'string — the path of the config file the backend started with, where this app may write it (the desktop app’s own executor); empty otherwise. It names that file only: gate the config rows on canConfigureExecutor, which also offers a server’s rows',
      executorConfigRows:
        '{ id, key, value, kind, choice, editable, note }[] — every key of that file: value ready to show (empty when the file leaves the key to its default, "Default" for a fixed one), kind the control it takes, from the key’s type rather than its value (boolean | number | text, or fixed for one only shown), choice for a boolean key’s three-way select (default | on | off, default while the file leaves it to the backend), editable, and note saying why one is not (a flag of this start sets it) or that it is changed only from this computer',
      executorLogError:
        'string — isolated tail-read error; polling never clears or replaces the foreground runtime settings error. Hidden/old-session failures are ignored',
      executorLogTail:
        'string — the newest lines of this run’s backend log, oldest first. Empty until loadExecutorLogTail runs',
      canSetExecutorLogFilter:
        'boolean — this operator runtime offers a live temporary log override and status; independent of desktop host support',
      executorLogFilterError:
        'string — isolated backend-owned filter-status/write failure, displayed beside filter controls even while the log viewer is closed. Mutation errors persist through background status success until a new Debug/Revert intent or successful mutation; reads clear only read errors. Missing-method errors explain older executor support',
      executorLogFilterStatus:
        'string — last reported startup/live override and UTC expiry. Refreshed on settings load, log polls, explicit refresh and override/revert; not a countdown',
      canManageExecutorLogs:
        'boolean — this session uses a managed local Electron launch and the host confirms account-log capability; false for external/remote executors or an older host',
      canRestartExecutor:
        'boolean — a restart can be offered: the host starts the backend, or the server has not refused it as local-only',
      canBackUp:
        'boolean — a database export/import can be offered: the backend writes the file and the host can name one. False on web',
      logLevels:
        '{ crate, level }[] — per-crate log levels the user has set, sorted. Empty means the backend own defaults are in use',
      backupStatus: 'string — what the last export or import did, for display. Empty until one runs',
      languages:
        'InstalledLanguage[] — language plugins installed in this backend (address, name, system). Empty until loadLanguages() runs',
      trustedAgents: 'string[] — trusted peer ids. Empty until loadTrustedAgents() runs',
      authorizedApps:
        'AuthorizedApp[] — external apps holding credentials (id, name, description, url, iconUrl, capabilities, revoked). Empty until loadAuthorizedApps() runs',
      networkMetrics:
        'string — backend diagnostic blob, already formatted for reading (indented JSON, hashes decoded). Show it in a read-only CodeEditor with language json. Empty until requested, and emptied again while a fetch runs',
      peerInfos:
        "string[] — the peer-discovery records this node holds, exactly as the backend gave them: what copyPeerInfos copies. Opaque — don't display them, show peerInfosReadable",
      peerInfosReadable:
        'string — the same records decoded for reading, as indented JSON (agent, space, dates, url, signature). Show it in a read-only CodeEditor with language json. Empty until loadPeerInfos() runs',
      pending:
        "string[] — names of the actions with a runtime call in flight. A control's spinner reads its own: { $: \"'loadPeerInfos' in weApp.runtime.pending\" }",
      error: 'string — the last runtime error, for display',
      canUpgradeRecords: 'boolean — this backend can bring records an earlier version stored up to date',
      recordUpgrades:
        '{ id, name, shared, pending, summary }[] — the datasets the last check found older records in: summary says what, pending whether an upgrade would change anything, shared whether others hold it too. Empty until checkRecordUpgrades runs',
      recordUpgradeStatus: 'string — what the last check or upgrade did, for display. Empty until one runs',
      pendingConsent:
        "ConsentRequest | null — a request awaiting the user's decision (kind: 'capability' | 'trust', title, message, app, peerId)",
      consentSecret: 'string — a code an approval returned, to be relayed to the asking app',
      hostingServer:
        '{ fields, fileErrors, urlHint, status, error, busy, restartPending, can } — the node’s TLS/SMTP settings over its config file. fields is { tlsEnabled, tlsCertPath, tlsKeyPath, tlsPort, smtpEnabled, smtpHost, smtpPort, smtpUser, smtpFrom, smtpPasswordFile } — the form, read from the node’s config file when settings open; ports are strings (defaults 12001 and 587); no password field — use the protected credential field. fileErrors is { tlsCertPath, tlsKeyPath, smtpPasswordFile } — why a named file is unusable ("not found", "not a file", "cannot be read", no PEM block), set by the save’s and the reachability check’s file check; show each under its field. urlHint is why a typed public HTTPS/WSS address without a port will not reach a TLS listener that is not on 443, and the address to use instead. status is the progress of the last server-settings action; error is why the last one failed (validation, a refused write, a failed re-check); busy is a save, file choice, restart or re-check running; restartPending is saved settings that apply at the next node start. can is { configure, chooseFile, saveSmtpPassword, restart }: configure — this desktop can write the node’s TLS/SMTP settings, so gate the section on it; chooseFile — the host can pick certificate, key and password files; saveSmtpPassword — the host can keep a typed SMTP password, and when false ask for a password file (hostingChooseServerFile smtp-password); restart — hostingRestartServer can be offered',
    },
    actions: {
      hostingSetEnabled: '(enabled: boolean): turns hosting other people on or off; operator credential required',
      hostingWizardEdit: '(step: HostingWizardStep): reopens a completed decision; ignored when hosting is off',
      hostingWizardContinue: '(): confirms the current mode/prices decision and collapses the edit',
      hostingSignup:
        '(email: string, accepted: boolean): registers with displayed beta terms; reads the protected credential, never a password argument',
      hostingLogin:
        '(email: string): signs in with the protected credential; index bearer token stays private in host memory',
      hostingVerify: '(code: string): verifies the index email code',
      hostingResend: '(): resends the verification code',
      hostingSignOut: '(): discards index session and protected password',
      hostingDelete: '(confirmation: string): requires DELETE; removes index account, not local wallet',
      hostingJoin:
        '(replaceConfirmation?: string): requests proof for this node key and joins locally; REPLACE explicitly destroys a foreign network source chain',
      hostingSetFreeAccess: '(enabled: boolean): sets global free hosting',
      hostingSetRate:
        '(key: string, price: string): sets the rate, in the ledger unit, of one metered key from hostingRates.rows; other keys are refused',
      hostingSaveSuggestedRates: '(): saves suggested defaults for every metered key without a saved rate',
      hostingReviewTransfer:
        '(recipient: string, amount: string): checks a transfer (Unyt wallet address uhCAk… or hosted user email; positive decimal) and holds it for confirmation',
      hostingCancelTransfer: '(): drops the held transfer',
      hostingSetUserFreeAccess:
        "(did: string, enabled: boolean): gives or ends free access for one hosted user (hostingUserRows[].id), then re-reads the users. Ends done or refused. A committed write whose re-read failed refuses with the read's own error — and marks the list suspect, so the NEXT call re-reads first and refuses with why 'stale' only once that refresh succeeds: 'stale' means the write was already saved and the rows are current — handle result.why in onRefused rather than repeating the old value",
      hostingSetUserCredits:
        "(did: string, amount: string): sets one hosted user’s credits from typed text (a number, zero or more), then re-reads the users. Same outcome contract as hostingSetUserFreeAccess — 'stale' is returned only after the refresh succeeds, so it means the rows are current and the earlier write landed: close the editor on it, do not resend the old amount",
      hostingSetPayoutAddress:
        '(address: string): saves the payout address on this device; refuses text that is not an address on the ledger; empty removes it',
      hostingPublicUrlChanged:
        '(input: string): records an edited public URL (in memory only, never stored) and clears the previous verification',
      hostingVerifyReachability:
        '(input: string): checks that the public URL answers this node over HTTPS and WSS. Refuses an address the node’s endpoint check rejects (credentials, query) before storing or probing it, then checks the files the server settings name — a file the node could not read, or a file check that failed or could not settle, is reported instead of probing',
      hostingRecheckReachability:
        '(): checks the current public URL again in the background — no busy state, no step change; the dashboard stays and hostingReachability.status says Checking…, Verified at HH:MM or the failure',
      hostingPayoutSetAddress:
        '(address: string, lastFour: string): saves a new payout address only when lastFour equals its last four characters; pauses automatic payouts until one hostingPayoutNow to it succeeds; admin credential on this computer required',
      hostingPayoutSetEnabled: '(enabled: boolean): turns automatic payout on or off; admin credential required',
      hostingPayoutSetSchedule:
        "(timesLocal: string, keepBalance: string, minAmount: string, maxAmount: string): saves one to four daily times given in local 'HH:MM' (comma-separated; sent to the node in UTC) and the amounts; an empty amount keeps its value; admin credential required",
      hostingPayoutNow:
        '(): pays out now, past the threshold and the cap, and confirms a new address when it succeeds; sends the node’s money, so confirm with the person first; admin credential required',
      hostingConfirmTransfer:
        "(confirmation: string): sends the held transfer when confirmation is 'SEND'; one send per review",
      hostingServerSet:
        '(field: keyof hostingServer.fields, value: string | boolean): edits the TLS/SMTP form; nothing is written until hostingSaveServerSettings',
      hostingChooseServerFile:
        "(kind: 'cert' | 'key' | 'smtp-password'): asks the host for a file path and puts it in the form; only when hostingServer.can.chooseFile",
      hostingCopyAgentInstructions:
        '(publicUrl: string): copies a non-secret setup prompt for an AI agent using the current TLS port, URL and certificate/key presence; resolves true when the clipboard took it',
      hostingSaveServerSettings:
        '(): writes TLS and SMTP into the node’s config file, keeping the hosting switch and every other setting — after checking that every file the form names exists, is a file, reads and holds its PEM block; an unusable one, or one a capable host’s check did not vouch for, lands in hostingServer.fileErrors and refuses the write. The SMTP password comes from the protected credential field (never an argument or form field) and is stored by the host as a password file; leave it empty to keep the configured file. A refused write shows in hostingServer.error and nothing is applied',
      hostingRestartServer:
        '(publicUrl: string): restarts the node so saved server settings apply, then re-checks HTTPS and WSS at publicUrl (on desktop after the window reloads). Success shows only through hostingReachability.verified',

      setMcpEnabled: '(enabled: boolean): turns MCP on or off for the backend next start',
      setMcpPort: '(port: number): sets the MCP port. The host refuses one outside 1024-65535',
      setLogLevel:
        '(crate: string, level: string): sets one crate log level — adds it when not already set, so there is no separate add. Levels: error, warn, info, debug, trace',
      removeLogLevel: '(crate: string): drops an override, returning that crate to the backend default',
      exportDatabase: '(): asks for a file, then has the backend write everything to it',
      importDatabase: '(): asks for a file, then has the backend read it back in',
      restartExecutor:
        '(): restarts the backend so written settings take effect. On this computer the app starts the backend again with the same arguments and reloads the window, so it does not return. On a server the app asks the server to restart through its own supervisor, which may refuse; the window is not reloaded, and a refusal lands in error',
      setExecutorConfigValue:
        '(key: string, value): writes one key of the config file — a row’s key and the control’s value (event.detail); an empty value returns it to its default. Takes effect at the next start. A refused key lands in error with the backend’s reason',
      loadExecutorLogTail:
        '(lines?: 200 | 1000 | 2000): queues the newest bounded count only while setExecutorLogVisible(true). One store-owned read covers polling, count changes and remounts; hidden/closed results and errors are discarded',
      setExecutorLogVisible:
        '(visible: boolean): host-only viewer lifecycle; true while mounted in a visible window, false on hide/close/disposal. Cancels queued reads and invalidates late results without transport abort',
      openExecutorLogFolder: '(): opens the local Electron account log folder through the host; no pathname argument',
      exportExecutorLogs:
        '(): asks the local Electron host for a user-chosen ZIP destination and exports account log files only; cancellation is harmless',
      setLogPreset:
        '(preset: default | network | debug): default/network save log_config for the next start (network enables kitsune2/holochain_p2p debug, iroh info). debug queues a true global live override for 1800 seconds, without config write or restart. Debug and Revert mutations execute in intent order per backend; backend privacy/message filters remain intact',
      loadExecutorLogFilter:
        '(): reads live override/startup filter and UTC expiry through the runtime port; single-flight per backend, independent of startup settings and tail refreshes',
      revertExecutorLogFilter:
        '(): clears the temporary live override immediately, restoring the startup filter; does not change saved startup config',
      checkRecordUpgrades: '(): looks through every dataset for records in an earlier form. Changes nothing',
      upgradeRecords: '(datasetId: string): upgrades one dataset’s older records, for everybody who shares it',
      loadLanguages: '(): fetches the installed languages',
      installLanguage: '(address: string): installs a language by content address, then reloads the list',
      removeLanguage: '(address: string): removes an installed language. Refuses the backend own system languages',
      loadTrustedAgents: '(): fetches the trusted-agent list',
      trustAgent: '(id: string): trusts a peer, then reloads the list',
      untrustAgent: '(id: string): untrusts a peer, then reloads the list',
      loadAuthorizedApps: '(): fetches apps holding credentials against this agent',
      revokeApp: "(id: string): invalidates an app's tokens, keeping the grant listed",
      removeApp: '(id: string): forgets the grant entirely',
      loadNetworkMetrics: '(): fetches the diagnostic blob',
      copyNetworkMetrics:
        '(): copies the loaded metrics to the clipboard, with a toast either way. Takes no text: a copy action names what it copies',
      restartNetwork: '(): restarts the peer-networking layer',
      loadPeerInfos:
        "(): fetches the peer-discovery records this node holds — its own and every peer it knows. Can take tens of seconds on a busy node; show a state on 'loadPeerInfos' in pending",
      copyPeerInfos: '(): copies the loaded peer records as a JSON array addPeerInfos accepts, with a toast either way',
      addPeerInfos:
        '(text: string): adds pasted peer records (JSON array or one per line). Resolves true when added — clear the paste box on result in onSuccess, since onSuccess also fires after a failure',
      approveConsent: '(): grants the pending request',
      denyConsent: '(): declines the pending request',
      dismissConsentSecret: '(): clears the confirmation code display',
    },
  },
  modelAdminStore: {
    state: {
      pending:
        'string[] — the model-admin actions with a call in flight, by name: { $: "\'saveAiModel\' in weApp.ai.pending" } spins a control for its own call',
      error:
        "string — the last model-admin error, for display: the AI sections' own line, apart from the runtime's (weApp.runtime.error)",
      canManageAi: 'boolean — gate the AI section on this',
      canConfigureAi:
        "boolean — the models can be changed, not just listed. False for a guest on somebody else's node, which grants reading the models but refuses changing them. Gate add/edit/remove/set-default controls on this and the section itself on canManageAi",
      aiModels:
        "AiModelView[] — the node's models, each a reference to a model a server (endpoint) serves: id, name, kind ('llm' | 'embedding' | 'transcription' | 'speech'), endpointId, remoteModel (the id the server knows it by), status ({ state: 'ready' | 'missing' | 'pulling' | 'endpoint-down' | 'unknown', progress, detail — the server's reason where it gave one }), isDefault, and its display strings kindLabel, endpointName, statusText, ready. Empty until loadAiModels() runs; statuses follow the backend's events while settings are open",
      aiTasks: 'AiTask[] — named prompts apps registered against a model (id, name, modelId, systemPrompt)',
      aiForm:
        "AiModelForm | null — the model form while it is open, null when closed: { id, name, kind, endpointId, remoteModel }. Read with weApp.ai.aiForm.<field>, write with setAiFormField. An empty name saves as the model's id",
      aiFormComplete: 'boolean — the open model form names a server and a model on it',
      aiFormDirty:
        "boolean — the open model form has been edited since it opened. What a discard guard reads; compared against a snapshot taken on open, so looking at a model's settings and closing again asks nothing",
      aiEndpointOptions:
        "{ label, value }[] — the servers that can serve the open model form's kind — an Ollama for language and embedding models whether or not it has one yet, since it can download one — for a we-select bound to aiForm.endpointId. Empty means no added server can: say so, and point at adding one",
      canDiscoverAiModels:
        'boolean — the backend can ask a server which models it serves. Gate a refresh control on it; where it is false, the model id is typed',
      aiDiscoveredModelOptions:
        "{ label, value }[] — the models the open form's server said it serves, of the form's kind only, for a Combobox (a model the server does not have yet can still be typed). Asked when the form opens and whenever its server changes",
      aiDiscoveredModelHint:
        "string — why aiDiscoveredModelOptions is empty when the server answered with models of other kinds only (“None of this server's models are embedding models”), or empty. Show it beside the model field",
      aiRecommendedModel:
        "string — the model the backend recommends for the open form's kind on its server's kind (an Ollama, a speech server), or empty. Worth saying beside the model field",
      aiCanPull:
        "boolean — the open form's model can be downloaded onto its server: an Ollama that does not list it. Offer pullAiModel on it",
      aiPullText:
        'string — a download onto a server in progress, in words ("Downloading qwen3:8b — 45%"), or empty. Moves with the backend’s events',
      canManageAiEndpoints:
        'boolean — the backend shows its model servers to this connection: the operator only, since a server carries an address and health. Gate the servers section on it',
      aiEndpoints:
        'AiEndpointView[] — the model servers: id, name, kind, baseUrl, hasApiKey (never the key), capabilities, health ({ state, detail, models }), managed, and the display strings kindLabel, healthText, healthy, modelCount, editable. A managed server is the one local AI runs ("Local AI"): editable is false, it cannot be edited or removed as a server, and it goes with removeLocalAi. Loaded with loadAiModels()',
      canUseLocalAi:
        'boolean — the backend can install and run models on its own machine, and shows this connection that machine and what an install would do. The operator only. Gate the "Local AI" section on it',
      canConfigureLocalAi:
        "boolean — local AI can be installed, started, stopped and removed from here: the connection holds the node's operator credential. A grant never does, whatever its capabilities, so WE web's app token reads false. Gate those controls on it",
      localAi:
        'LocalAiView — the "Local AI" section, already in words: device (processor and memory), gpus (string[]), compute (what the models would run on), budget, notes, items ({ id, label, name, sizeText, detail, done }[] — the models and server programs an install brings; detail is the licence and memory of a model, empty for a server program), unavailable and reasons (string[]), planNotes (string[] — how the plan was chosen where not by measurement: the kinds nothing was measured for on this class of device, which take the smallest model, and the backend the settings of the node hold it to), fits, summary ("Downloads 3.1 GB · fits this device"), installLabel ("Install (2.5 GB)", or "Install the rest (2.5 GB)" while incomplete), installed (something is installed, not necessarily the whole plan), incomplete (installed, and the plan still has something not downloaded: offer Install again, which fetches the rest), installing, running (every server runs), anyRunning (a server runs in any state — running, starting, restarting or failed — so there is something to stop), canStart (a server is never started, stopped or failed, so a start has something to start — a failed one is offered both), runtimes ({ id, label, stateText, ok, tone }[] — phase, on the GPU or not, restarts; tone is success, idle (never started or stopped on purpose) or warning), progress ({ percent, text, failed } while an install runs, and after one fails) and canInstall (never true where canConfigureLocalAi is false). loaded is false until the machine and the plan have been read',
      aiSetupOptions:
        "('local' | 'server' | 'skip')[] — the ways to get AI this connection can choose between, in order: 'local' where it may install local AI on the node's machine, 'server' where it may add model servers and models, and always 'skip'. Gate each card of a Set up AI choice on it, as 'local' in weApp.ai.aiSetupOptions. Only 'skip' means there is nothing this connection can set up",
      aiDetectedEndpoints:
        "{ kind, baseUrl, capabilities, models, label, detail }[] — model servers running on the node's machine that are not added yet, found when settings open or by detectAiEndpoints(). One press from use: addDetectedEndpoint(baseUrl)",
      aiInstallLinks:
        "{ label, url }[] — where to get a model server (Ollama, a speech server), for when none runs on the node's machine",
      aiEndpointForm:
        'AiEndpointForm | null — the server form while it is open: { id, name, service, kind, baseUrl, apiKey, apiKeyStored, apiKeyBaseUrl, apiKeyRemoved, maxContext }. The backend never returns a stored key: apiKey is only a key typed to send (empty keeps the stored one), apiKeyStored says one is held, and apiKeyRemoved set true removes it on save. An empty name saves as the kind and port',
      aiEndpointFormComplete: 'boolean — the open server form has an address and nothing holding its save',
      aiEndpointFormDirty:
        'boolean — the open server form has been edited since it opened, so a pasted key is not thrown away by a click on the backdrop. What a discard guard reads',
      aiMaxContextError:
        "string — why the open server form's context limit (aiEndpointForm.maxContext) cannot be saved, or empty. Bind it to that field's error: a limit that does not parse holds Save disabled, and nothing else says which field is doing it",
      aiApiKeyError:
        "string — why the open server form's key holds Save, or empty: the address moved away from the one the stored key was set for and no new key was typed. Bind it to the key field's error",
      aiServiceOptions:
        "{ label, value }[] — the kinds of server an endpoint can be (Ollama, llama-server, vLLM, a speech server, Anthropic, OpenAI, OpenRouter…) plus 'custom', for a we-select bound to aiEndpointForm.service. Pass the value to setAiService, which sets the kind and a starting address",
    },
    actions: {
      loadAiModels: '(): fetches the models and the servers they run on',
      loadAiTasks: '(): fetches the prompts apps registered against a model',
      newAiModel: '(): opens the model form empty, on the first server that can serve a language model',
      editAiModel: '(id: string): opens the model form on an existing model',
      setAiFormField:
        '(field: string, value: string): sets one field of the open model form. Takes the field name so one action serves every input. Changing kind moves the form to a server that can serve it; changing endpointId asks that server what it has',
      discoverAiModels:
        "(): asks the open form's server which models it serves. A refusal lands in error; an empty model field takes the recommended model, else the first that fits",
      pullAiModel:
        "(): downloads the open form's model onto its Ollama. Resolves when the server has all of it; aiPullText says how far meanwhile",
      closeAiForm: '(): closes the model form, discarding it',
      saveAiModel: '(): saves the open model form — adds or updates depending on whether it has an id',
      removeAiModel: '(id: string): deletes a model. The model on its server is left alone',
      setDefaultAiModel: '(id: string): makes this the model apps get when they ask for its kind',
      removeAiTask: '(id: string): deletes a registered prompt',
      detectAiEndpoints: "(): looks for model servers running on the node's machine. Saves nothing",
      addDetectedEndpoint:
        '(baseUrl: string): adds a server detectAiEndpoints found, as it was found, and registers on it a model for each role nothing fills yet: the recommended model where the server serves it, else the first it serves for that role. The first model of a role becomes its default',
      newAiEndpoint: '(): opens the server form empty, on Ollama at its default address',
      editAiEndpoint: '(id: string): opens the server form on an existing server',
      setAiEndpointField:
        '(field: string, value: string | boolean): sets one field of the open server form. Takes the field name so one action serves every input',
      setAiService:
        "(id: string): chooses the open server form's service: sets its kind and a starting address, which stays editable. 'custom' is any other OpenAI-compatible server",
      closeAiEndpointForm: '(): closes the server form, discarding it',
      saveAiEndpoint:
        '(): saves the open server form — adds or updates. The backend checks the server once and saves it whatever it answers',
      removeAiEndpoint:
        '(id: string): removes a server. Refused while models run on it, and for a managed server (local AI), which goes with removeLocalAi',
      loadLocalAi: '(): reads the machine, the plan and how local AI runs. Done when the settings open',
      installLocalAi:
        '(): downloads, checks, starts and registers what the plan says, making its models the defaults. Gigabytes: resolves when done, with localAi.progress moving meanwhile',
      startLocalAi: '(): starts the local model servers',
      stopLocalAi: '(): stops them. Their models stay registered and answer again once started',
      removeLocalAi:
        '(deleteFiles: boolean): unregisters and stops local AI; deleteFiles true deletes the downloaded models and programs as well',
      skipAiSetup:
        "(): leaves a first run's AI step (session.signInStep 'setUpAi') with nothing set up, and keeps that answer so the step is not asked again for this account",
      finishAiSetup:
        "(): leaves a first run's AI step with what was set up on it, and keeps that answer. Offer it once something is set up: a model, or local AI installing or installed",
    },
  },
  datasetStore: {
    state: {
      datasets: 'array of dataset handles (all joined datasets)',
      orderedDatasets:
        "the person's spaces as dataset handles, in their order, the app's own datasets left out. Name it as a $query's dataset ('weApp.spaces.orderedDatasets') to read across every space: each row then carries $dataset, the id of the space it came from (find(shell.spaces, { id: row.$dataset }))",
      currentDataset:
        "the shell's row for the dataset on screen, or null: its id is what shell.spaces rows are keyed by. Not the bare currentDataset, the backend's own handle, which has no fields to read",
      currentDatasetEntities:
        'EntityManifestEntry[] (non-WE SHACL models from the current dataset, by name; injected as externalEntities into AI messages)',
      systemDatasetUuids: 'string[] — uuids of the system datasets (we-root, we-personal, we-test)',
      rootDataset:
        "dataset handle | null — the app's configuration (we-root): AgentSettings, templates, themes, per-space preferences. Chrome tier only",
      personalDataset:
        "dataset handle | null — the agent's own things (we-personal): notes, the Pocket. Carries the ordinary space schema, so posts, blocks and files work there. Chrome tier only — a space's template cannot reach it. Null until its schema is installed",
      globalDataset: 'dataset handle | null — the seed-configured global discovery space, once joined',
      marketplaceDataset:
        'dataset handle | null — the seed-configured marketplace, once joined. People see it as the Commons, the library’s third source; the stores keep the name marketplace',
      globalSpaceId:
        'string | null — the dataset id of the seed-configured global discovery space, or null when it is not configured or not joined. Compare a route segment against it to tell "the user is in the global space" from "the user is in a space of their own"',
      globalSpaceConfigured: 'boolean — the seed declares a global space',
      marketplaceConfigured: 'boolean — the seed declares a marketplace',
      marketplaceJoined: 'boolean — the marketplace dataset is joined locally',
      currentDatasetUri:
        'string | undefined — the shared URL of the current dataset with its scheme (neighbourhood://…), or undefined for a personal one. Prefer currentDatasetCid for comparisons; this is the form a share link carries',
      marketplaceId:
        'string | null — the dataset id of the seed-configured marketplace, or null when it is not configured or not joined. The marketplace counterpart of globalSpaceId',
    },
    actions: {
      removeDataset:
        '(uuid: string): removes a dataset from the backend and from local state. The low-level half of weApp.spaces.removeSpace, which also clears the global-discovery listing — call that from a template, and this only for a dataset that is not a space',
    },
  },
  profileStore: {
    state: {
      needsName:
        'boolean — this agent has no name of any kind and has not waved the question away this session, as a settled fact (false until the app is ready and the profile fetch has answered). What the name prompt mounts on; also the right gate for any "finish setting up" nudge of your own',
      pendingAvatar:
        'string — a data: URI of the picture chosen before the agent exists, held until completeAccountSetup uploads it and ready for an image’s src on the setup screen; empty once uploaded or when nothing was picked',
    },
    actions: {
      setPendingAvatar: '(file: File): holds a picture chosen before an agent exists; uploaded by completeAccountSetup',
      saveNameFromPrompt:
        '(name: string): sets the name and stops asking. Dismisses before publishing, so a failed write cannot re-raise the prompt on top of the toast explaining it — which is why this exists rather than calling updateOwnProfile from the schema',
      dismissNamePrompt:
        "(): stops asking for a name until the next launch. Not persisted: a nameless agent degrades every other member's experience, so the only permanent exit is setting a name",
      completeAccountSetup:
        "(name: string): the whole of first-run setup — creates the agent with the password typed into the host's CredentialField (purpose 'new'), then publishes the name and picture, then lets the app appear. Does nothing but ask the field to show its errors when that password is missing or its confirmation differs",
      updateOwnProfile:
        '(fields: { firstName?, lastName?, handle?, bio? }): updates own profile text fields and publishes to the public dataset',
      setOwnProfileImage:
        '(field: "avatar" | "coverImage", image: File | null): sets that image of the published profile to the one chosen, or removes it with null. A template calls it as identity.setOwnProfileImage',
      updateOwnLocation:
        '(update: { latitude?, longitude?, city?, country?, countryCode? }): merges the location update into the cache and publishes to the public dataset',
    },
  },
  routeStore: {
    state: {},
    actions: {},
  },
  themeStore: {
    state: {
      spaceThemeHiddenBy:
        "string — what keeps this agent from seeing the space on screen's own theme: 'pin' (they chose a theme for this space), 'agent-default' (they chose to follow their own default here), 'template' (a template other than the space's default brings its own theme), or '' when nothing does. Show it beside the space's default-theme picker, so an administrator who sets one and sees nothing change knows why. clearSpaceThemePin undoes the first two",
      automaticThemes:
        'array of ThemeData objects — modes that *resolve to* a theme rather than being one, currently just "Follow system". Listed separately because they carry no parameters: the id is answered at the point of use (by asking the OS) and resolves to one of the built-ins. Render them under their own heading, after the themes',
      themeFork:
        '{ source, name, icon } | null — the theme-naming dialog while it is open (see startThemeFork): the theme being forked, empty for a new one',
      currentTheme: 'ThemeData — the currently active theme object (id, name, icon, origin)',
      operationLoading:
        "string | null — the id of the theme operation currently in flight, namespaced by kind (e.g. 'marketplace-install:<themeId>'), or null when idle. A key rather than a boolean so one row's spinner does not appear on every row — compare it against the row you are rendering",
      themeManagementList:
        'ThemeManagementItem[] — flat list of all themes (built-in + all custom) with management metadata (id, name, icon, isBuiltIn, isInstalled, isDefault)',
      themeScopeGlobal: 'boolean — the preference as a boolean, for a switch to bind to',
      themeScopePreviewing:
        'boolean — a theme being edited is previewing a different scope, so the preference is temporarily masked. Worth saying so beside the setting',
      systemThemes:
        "{ light, dark, resolved } — which two themes 'Follow system' chooses between. light/dark are the ids as chosen, empty for a side left at the built-in; resolved is 'light' | 'dark', whichever the OS is asking for now",
      systemThemeOptions:
        '{ label, value }[] — options for either side of the Follow-system pair, with a "Built-in" entry a schema could not prepend itself',
      themeMode:
        "'light' | 'dark' | 'system' — which side of a two-sided theme the agent wears. A theme can carry a light and a dark side of one look (its overrides' `light`/`dark`), so an app ships one theme rather than a pair; this picks between them for every such theme, and a theme with one look ignores it",
      displayPreferences:
        "{ colorScheme?, contrast?, textSize?, density?, motion? } — the agent's display needs, applied over every theme on screen, a space's included: colorScheme 'light' | 'dark' | 'system' (themeMode is this axis), contrast 'standard' | 'more' | 'system', textSize a multiplier (1 = the theme's own), density 'compact' | 'normal' | 'roomy', motion 'full' | 'reduced' | 'system'. An axis left out follows the system where it has a signal, and changes nothing otherwise",
      templateThemePending:
        "boolean — the template's suggested theme cannot be resolved yet and might still arrive. Hold what is on screen rather than painting a fallback while it is true",
      useTemplateTheme:
        'boolean — whether a template may bring the theme it was designed for (meta.themeId). Defaults on; one condition in the resolver rather than a setting to unwind, so turning it off restores whatever would otherwise apply immediately',
      activeTemplateTheme:
        "ThemeData | null — the theme the scoped template wrapper renders: the theme being edited if there is one, else the space's. Null in global mode, where the template inherits the document's theme",
    },
    actions: {
      setCurrentTheme: '(themeId: string): sets and persists the active theme',
      setSystemTheme:
        "(polarity: 'light' | 'dark', themeId: string): sets one side of the Follow-system pair. An empty id returns that side to the built-in",
      setDisplayPreference:
        "(key: 'colorScheme' | 'contrast' | 'textSize' | 'density' | 'motion', value): sets one display need for this agent everywhere. 'system' or null returns it to the default. A we-select can pass its value as event.detail",
      setThemeMode:
        "(mode: 'light' | 'dark' | 'system'): chooses which side of a two-sided theme to wear, for this agent everywhere. A we-select or a segmented control can pass its value bare",
      setUseTemplateTheme:
        '(enabled: boolean): persists whether templates may bring their own theme. Boolean, so a switch can pass `event.detail` bare',
      createTheme:
        "(name: string, icon: string, sourceId?: string, destination?: 'personal' | 'space'): makes a new theme — copied from sourceId when given — and puts it on screen. Resolves to its id, or empty when it could not be made; pass the id to shell.enterThemeEditing to edit it",
      startThemeFork:
        "(sourceId?: string): opens the host's dialog for naming a fork of that theme, or a new theme without one. Writes nothing — the theme is made by a press in that dialog — so any list of themes may offer it",
      cancelThemeFork: '(): closes that dialog without making anything',
      deleteMarketplaceTheme:
        '(themeId: string): removes a theme this agent published from the marketplace. Only its author may',
      publishToMarketplace:
        '(options: { name, description, icon?, slug?, screenshots: File[] }): publishes the current theme to the marketplace under those details. Resolves true on success',
      publishToSpace:
        '(datasetId: string, spaceName: string): copies the current theme into that space, so its members get it. Resolves true on success',
      setDefaultTheme: '(themeId: string): sets the preferred default theme (persists to AgentSettings.defaultThemeId)',
      setThemeScopeGlobal:
        "(global: boolean): persists whether a space's theme covers the whole window (true) or only the space's own content (false, the default). Takes a boolean because a switch emits one; an expression over event in the args is evaluated when the switch fires, so pass `event.detail` bare",
      setThemeInstalled:
        '(themeId: string, visible: boolean): shows or hides a custom theme in the pickers; does not delete it. Takes the value rather than toggling, so a `we-switch` can pass `event.detail` straight through',
      installFromMarketplace:
        '(marketplaceThemeId: string): installs a marketplace theme into your own library (installedThemes). A personal act — use installToSpace to give the community a theme',
      installToSpace:
        '(marketplaceThemeId: string): copies a marketplace theme into the current space, so every member of that community gets it. The counterpart to weApp.templates.installToSpace. Pair with weApp.themes.operationLoading to show progress on the row being installed',
      deleteTheme: '(themeId: string): permanently deletes a custom theme',
    },
  },
  templateStore: {
    state: {
      spaceTemplates: 'array of TemplateSchema objects — templates loaded from the current space',
      pendingInstall:
        'the template an install dialog is showing ({ marketplaceId, destination, name, icon, version, capabilities, blocked }), or null when none is open. `capabilities` is already in the words a person reads. Host chrome renders it: a dialog vouching for a template must not be drawn by a template',
      builtInTemplates: 'array of TemplateSchema objects — built-in system templates (always available)',
      myTemplates:
        "array of TemplateSchema objects — user's installed custom templates only (excludes built-in and space templates)",
      currentTemplate: 'TemplateSchema (the active template)',
      templateManagementList:
        'TemplateManagementItem[] — flat list of all templates with management metadata (id, name, icon, description, isBuiltIn, isInstalled, isDefault, fromApp). `fromApp` names the installed or built-in app a template came with, empty otherwise: such a template is removed with its app, never on its own',
      refusedTemplates:
        "RefusedTemplate[] — templates in this agent's library that no longer validate, so they cannot be loaded (id, name, icon, reason). `reason` is the validator's first complaint with where it is. Listed so they can be seen and deleted; they are in no other list. `id` is the record's own, for deleteRefusedTemplate",
      loading: 'boolean — the template lists are still being read. Gate empty states on it',
      defaultTemplateId:
        "string — id of the agent's preferred default template, used where no space or override decides. Persisted to AgentSettings.defaultTemplateId",
      appTemplateId:
        "string — id of the app this agent is in: the template WE's own chrome is drawn from (the sidebar, the module rail, and whatever an app of their own arranges around every space). Not a space's template, and chosen by the agent alone",
      appTemplateOptions:
        '{ label, value, icon, editable }[] — the apps this agent can be in, ready for a we-select: WE’s own, then their own copies. `editable` is false for one that ships with WE, which is forked rather than edited — weApp.editor.editApp and forkApp take the value',
      brand:
        "{ active, bundleId, name, mark, wordmark, about } — what the app calls itself. `name` is always set: WE's own, or the name of the bundle whose app is in use when it brings a brand (and, before anybody has signed in, of the app this device last ran). Read it wherever a template names the app — a header, a sign-in screen, a sentence — rather than writing \"WE\". `mark` and `wordmark` are image URLs for a we-image, empty while WE's own are showing (draw WE's mark then); `about` is the app's About page as Markdown, empty for WE's. `active` says a bundle's brand is showing",
      safeMode:
        "{ on, reason, template } — whether this tab is in safe mode, where WE's own templates and themes are drawn in place of the chosen ones. reason is 'asked' (the ?safe address, the key or the menu) or 'unfinished-render' (a template did not finish loading last time — template is its id). Decided before anything rendered; fixed for the page",
      operationLoading:
        "string | null — the id of the template operation in flight, namespaced by kind ('marketplace-install:<id>', 'space-install:<id>'), or null. A key rather than a boolean so one row's spinner does not appear on every row",
      followTemplateUpdates:
        "boolean — whether somebody else's change to the template on screen is put on screen as they save it. Off by default: it is offered instead, with a notice and an Update now button, so the page does not change under somebody mid-task. This agent's own changes (another device, an agent it asked) and changes to a template being edited here always apply",
    },
    actions: {
      setFollowTemplateUpdates:
        '(on: boolean): sets followTemplateUpdates, for this agent everywhere. Boolean, so a we-switch can pass `event.detail` bare',
      leaveSafeMode: '(): leaves safe mode and reloads with the templates and themes that were chosen',
      leaveSafeModeInto:
        '(appId: string): leaves safe mode into another app — a value from appTemplateOptions — chosen first, everywhere, as setAppTemplate does. The way out of an app that hides every way out of it. Does nothing for an id that is not one of the options',
      deleteTemplate: '(templateId: string): permanently deletes a custom template from the library',
      deleteRefusedTemplate:
        '(id: string): permanently deletes a library template that could not be loaded, by its refusedTemplates id',
      installTemplate: '(templateId: string): marks an installed custom template visible in the pickers',
      uninstallTemplate:
        '(templateId: string): hides a custom template from the pickers without deleting it. The counterpart of installTemplate',
      installFromMarketplace:
        '(marketplaceTemplateId: string): copies a marketplace template into your own library. A personal act — use installToSpace to give the community a template. Asks first: the template is fetched and inspected, and the host raises a dialog naming what it will be able to do. Nothing is written until that is confirmed, so treat this as "start an install", not "install"',
      confirmInstall:
        '(): installs what the dialog is showing. Host chrome only, for the same reason pendingInstall is: a template able to call this is the disclosure being skipped',
      cancelInstall: '(): closes the install dialog without installing',

      toggleInstalled:
        '(templateId: string): installs or uninstalls by id — what the settings list’s switch calls. Prefer installTemplate/uninstallTemplate where the switch can pass its value',
      setDefaultTemplate:
        "(templateId: string): sets the agent's preferred default template (persists to AgentSettings.defaultTemplateId)",
      setAppTemplate:
        "(id: string): chooses the app this agent is in, everywhere — persisted to AgentSettings.appTemplateId. Safe mode always draws WE's own",
      saveTemplateAs:
        "(schema: TemplateSchema, destination?: 'root' | 'space', options?: { activate?: boolean; rename?: boolean }): saves a schema as a new template in your library or in the current space, and makes it the template on screen unless activate is false. A copy saved beside the built-in it came from is named (yours) unless rename is false. Resolves true on success. The editor's fork path; prefer shell.startFork from chrome",
      publishToSpace:
        '(datasetId: string, spaceName: string): copies the current template into that space, so its members get it. Resolves true on success',
      deleteMarketplaceTemplate:
        '(templateId: string): removes a template this agent published from the marketplace. Only its author may',
      publishToMarketplace:
        '(options: { name, description, icon?, themeId?, slug?, screenshots: File[] }): publishes the current template to the marketplace under those details. Resolves true on success',
      installToSpace:
        '(marketplaceTemplateId: string): copies a marketplace template into the current space, so every member of that community gets it — as opposed to installing it for yourself. Asks first, exactly as installFromMarketplace does. Pair with weApp.templates.operationLoading to show progress on the row being installed',
    },
  },
  spaceStore: {
    state: {
      spaceViews:
        "ResolvedView[] — this space's views resolved: which view renders at which segment, in the space's order, each carrying its schema. The host builds the route tree from it; a nav strip reads viewNav, which is this without the payload",
      routableViews:
        'ResolvedView[] — every view that could render here, at its permanent segment — what routes are built from. Separate from spaceViews because it changes when a view is installed, not when a switch is flicked',
      slotViewPool:
        'SlotView[] — every view a view slot could show here: the available views that say what they draw (meta.draws), less those whose module the community has off, and the page each slot of the template on screen draws when its default is a node (id slot:<slot id>). What the host expands $viewSlot with',
      enabledViewIds:
        "string[] — ids of the views the community has turned on here. What a route body is gated on; not the nav list, which also drops this agent's hidden ones — hiding a view for yourself must not make its URL refuse you",
      mutedAgents:
        'MutedAgent[] — the full mute records (did, description), for a settings list that wants the note as well as the DID',
      firstScreenOpen:
        "boolean — the first screen after boot is up: the Feed's first page drawn, or the screen drawn with no Feed on it. True from then on. Put it as the `when` of a $queries read the opening screen does not draw (a sidebar's list) so the read starts after that screen rather than beside it — { when: { $: 'weApp.spaces.firstScreenOpen' } }",
      socialDna:
        "{ id, name, description, icon, includes, startsAs, counts: { views, recordTypes, flows }, hue, origin: 'built-in' | 'installed' }[] — the social DNAs a space can install, from a registry (today the bundles this deployment builds in, then — when the app in use brings no starter of its own — the deployment's own starters and one for each design installed in this agent's library, whose space is given copies of the design's template, theme, views and modules): each the bundle's own name, description and icon, with what it brings counted (\"1 reaction · 3 task states · a canvas · 2 record types\"). Nothing filters it by what an entry holds. startsAs is true for an entry that gives a space a template of its own — what the space looks like — so a space takes one of those at most: offer them as one choice (plus none) and the rest as checkboxes, and pass the chosen ids to createSpace, the starting one first, none being an empty space. An installed design is never chosen by default. counts are what it brings as numbers, zero where it brings none of a kind (a deployment's own starter, whose words are in includes); hue is a palette hue taken from its id, for a card's cover or a tile's tint (bgImage: \"linear-gradient(135deg, \" + dna.hue + \"-text, \" + dna.hue + \")\")",
      defaultSocialDna:
        'string[] — the ids of socialDna ticked until somebody ticks otherwise: the app in use. Show them ticked while nothing has been chosen — { $: "local.touched ? local.ticked : weApp.spaces.defaultSocialDna" }',
      spaceModuleSettings:
        "SettingRow[] — what each capability that declares settings is set to FOR THIS COMMUNITY, as rows a screen renders directly: { group, groupLabel, key, label, description, type, options, value, source, set, locked, lockedBy }. `value` is already resolved across every level that had an opinion; `source` names the level that decided it ('default' when nobody did); `set` says whether THIS level holds an opinion, so a reset has something to undo; `locked` says a level that BINDS this one has forced it and the control must be disabled rather than springing back — a member's private refusal does not bind the community, so it never locks this list. Built from what modules declare, so a module that adds a setting gets a control with nothing to register",
      agentModuleSettings:
        'SettingRow[] — the same rows, for what THIS AGENT has decided everywhere. Private. Render it in global settings, where the question is what you want in every space',
      interpretationTargets:
        'string[] — the models a NEW collection here starts out interpreting. The middle of three layers: recordTypes.interpretable says what COULD be interpreted, this says which of them a new conversation begins with, and each collection then holds its own list, which its participants change (modules.transcribe.interpretationFor[id].targets). A default, copied when a collection is made. Unset falls back to the two classes that were hardcoded before the setting existed, so no space silently stops interpreting. Writing it is space-settings',
      spaces:
        "{ id, spaceId, recordId, name, description, avatar, hue?, kind: 'personal' | 'shared' | 'foreign' | 'joinable', loading, canAdminister, discovery, location, defaultTemplateId, defaultThemeId }[] — the person's list of spaces, read as shell.spaces: one row per joined dataset the agent can act on, in the order they keep them (the sidebar's order), the system datasets and the marketplace left out, with a row for joining the deployment's global space first while it is not joined (kind 'joinable', id its spaceId, no recordId). Filter it by kind, or sort it again; never rebuild the order. Includes datasets that are not WE spaces (kind 'foreign'), which are waiting to be initialized. `canAdminister` is null while that space's rules have not been read this session — the host reads them when its settings open — so show the controls as waiting rather than refused. `loading` is true for the first seconds of a boot while a row's Space record has not been read yet — then kind is 'foreign' without meaning the dataset is from another app, so show a placeholder rather than the initialize state. `id` is the dataset id, so it keys navigation and settings whether or not a Space record exists, and it is the row's identity, which keeps a row drawn over the list in place while its fields change; `spaceId` is the id it is reached at, and navigation.navigateToSpace takes either. `hue` is the hue, 0 to 359, the space chose for its generated tile and cover, absent where it chose none: draw a tile with we-avatar hue: space.hue and a cover with seededCover(space.id, space.hue). No row carries a link into its space: that is spaceInvites",
      spaceFeatures:
        "Record<datasetId, { modules, views, usesViews, templateOverride, themeOverride }> — what WE's own settings pages show of each joined space beside its row: its module settings (`modules`, ModuleSetting[]: { id, name, description, icon, enabled, installed, visible, active }), its views with the community's and this agent's answers, whether the interface this agent sees there has sections at all, and this agent's template and theme overrides. Keyed by the row's id, so a page drawn for one row of a list reads `weApp.spaces.spaceFeatures[space.id].views`. WE's own chrome only",
      spaceInvites:
        "Record<datasetId, { shareLink, guestLink, sharing, shareError }> — how each joined space is reached from outside, and how sharing it is going. WE's own chrome only: an installed app never sees it. `sharing` is 'sharing' while a new shared space is still being shared (it is usable meanwhile), 'failed' when that did not work — `shareError` says why, and shareSpace tries again — and '' otherwise; a shared space has a `shareLink`. Read one with weApp.spaces.spaceInvites[space.id]",
      spaceSync:
        "Record<datasetId, { light: 'synced' | 'waiting' | 'failed', label }> — the sync light of each shared space, and what it is doing in words that agree with it ('Synced', 'Joining', \"Can't sync\"); none for a space that does not sync. 'failed' when sync could not start or the last sync failed; 'waiting' while changes wait to be sent, the sync language holds entries back, or the space has not caught up; 'synced' otherwise. From the state each dataset carries, and the queue of the one space whose status is read, only while it is read. WE's own chrome only. Read one with weApp.spaces.spaceSync[space.id].light",
      spaceStatus:
        "{ phase: 'off' | 'unavailable' | 'loading' | 'failed' | 'ready', state, light, summary: { lastSync, nextSync, waiting, lastReceived, stored } | null, groups: { title, rows: { label, value }[] }[] } — the Status section of the space watchSpaceStatus names, formatted for people: `state` and `light` as spaceSync's `label` and `light`; `summary` the few facts a short account leads with ('12 s ago', 'in 3 s', 'Nothing', '3 h ago', '6,021 links'; '' where the backend has not said), null before a read; and the groups Sync, Sending, Stored and Sync language. 'unavailable' on a backend whose spaces never sync; 'failed' when the last read failed, with the groups of an earlier one. WE's own chrome only",
      spaceLog:
        "{ available, level, following, dropped, text } — the log of the code that syncs the watched space: the level shown, whether it reads new lines every 2 seconds, whether lines were dropped (the log has a gap), and the lines as text, oldest first: the newest 2,000, up to 512 KiB of text, as the backend's own ring holds. Only the watched space's lines: never another's. `available` is false on a backend with no sync log, until the first read answers, and when the backend refuses the log to this agent. WE's own chrome only",
      spaceGate:
        "'join' | 'initialize' | 'vouches' | 'pending' | null — what stands at a space's address while the space cannot be drawn: 'join' for a space this agent has not joined, 'initialize' for a held dataset another app made that is not a WE space yet, 'vouches' for a space this agent joined whose members ask for vouches before they let a newcomer in (WE's own gate draws it; it is not a host part), 'pending' while none is settled (nothing is drawn), null otherwise. The host draws its space gate in place of the space's routes for the first four, so a space template never mounts under it; an app that redraws the gate (a bundle's spaceGate) reads this to place host.spaceGate.join or host.spaceGate.initialize. WE's chrome only",
      joiningSpace:
        "string — the shared id of the space a join is running for, '' when none is. The id rather than a flag so a list can spin only the row being joined; a gate compares it against its own route segment. Stays set for the whole join, which outlives the network call that starts it",
      joinSlow:
        'boolean — that join has been going long enough to be worth mentioning. Joining a shared space has to fetch and install it before it exists anywhere, so a first join routinely takes a minute; pair with joiningSpace to say so instead of spinning in silence',
      joinError:
        '{ spaceId, message } | null — the last join failure, ready to display. Carries the space so a gate can tell whether the failure is its own: compare joinError.spaceId against the route segment, or a bare message follows the user to the next unjoined space they open',
      foreignSpacePrefill:
        '{ name, description, avatar } | null — detected from a foreign app\'s own model (e.g. Flux\'s Community) for prefilling the "Initialize as WE space" gate; null once the dataset is a WE space or no recognized foreign model is found',
      sharingOptions:
        '{ label, value, icon, description, servers }[] — how a shared space can sync, for a we-select, default first; value is what createSpace takes. Labelled by how it syncs ("Peer-to-peer", "Server") rather than by the backend’s own name for it, and `description` is one sentence on what choosing it means — bind a we-form-field’s description to the selected entry’s. `servers` is, for a server option, a second we-select’s { label, value }[]: the servers it can sync through, default first and named by host, then "Custom…" (value \'custom\') for typing an http(s) address in; empty for a peer-to-peer option. Only options this deployment can fill in are listed. Empty until the backend answers, and on a backend with no choice to offer',
      defaultSharing:
        'string — the option publishing uses when none is chosen: the backend’s default, empty until it answers. Show it as the picker’s value while nothing is chosen — { $: "local.sharing ? local.sharing : weApp.spaces.defaultSharing" } — and pass the bare choice to createSpace, rather than copying it into local state, which freezes whatever it was at that moment',
      activeModules:
        'string[] — what actually renders here for this agent: registered \u2229 installed \u2229 enabled, less the modules muted in this space. Module chrome and the launcher rail gate on this; enabledModules alone is not sufficient',
      moduleInstallSettings:
        "{ id, name, description, icon, installed, surface, switchable, capabilities }[] — every registered module and whether this agent wants it anywhere. `capabilities` is what a person is agreeing to — derived from the module's manifest (its permissions and the kernels it reaches) and what it contributes (a panel, storage in the space), never authored, so it cannot go stale. The global Settings → Modules list, and the only place an 'app', 'capability' or agent-scoped module is decided about: a contribution is gated at the layer where it renders, and only 'chrome' (panels, slots, rail) and 'content' (sections, blocks) render inside a space. `surface` is derived from what the module contributes. Unset, every registered module counts as installed — a seed entry's `enabled: false` is about spaces, not people. Its per-space counterpart is `weApp.spaces.spaceFeatures[space.id].modules`, which carries enabled/installed/visible/active together and lists the community-decided modules only: chrome or content, and not agent-scoped. A community-decided module a space has off takes its sections and its space-level settings out of that space",
      moduleLaunchers:
        '{ id, icon, label, active, busy, concealed }[] — one entry per module panel that asks for a rail button, plus the launchers a module declares of its own; what the host module rail renders. `id` is a panel’s dock id (`<moduleId>:<name>`) or a launcher’s key, and is what launchModule takes. `active` is the module reporting its surface open; `concealed` says that panel is open and out of sight — a background tab of a stack, folded to its bar, or in a lane collapsed to its edge — so light the button on `mod.active && !mod.concealed`, since pressing a concealed one brings the panel forward rather than closing it. `busy` says the module is working in the background — an interpretation pass running — and is independent of `active`, so a rail can show work going on behind a closed panel. Pair with { $invoke: "shell.launchModule", args: [{ $: "mod.id" }] }',
    },
    actions: {
      setAgentMuted:
        '(did: string, muted: boolean, description?: string): mutes or unmutes an agent for this agent everywhere, with an optional note. Positively phrased so a switch can pass `event.detail` bare',
      markRead:
        '(nodeId: string, spaceUuid?): marks a node read as of now, so it leaves unreadNodeIds. Silent on failure — a lost marker is a stale dot, not an error',
      autoInterpretFor:
        "(collectionId): whether ONE COLLECTION — a call, a channel, the space collection (spaceSettings.currentSpace.root) — is interpreted as it grows: its own answer, copied from the space's default when it was made. A function rather than a value because the answer is per collection, like canAdministerSpace. False until the collection has been read",
      setAutoInterpretFor:
        "(collectionId, on): turns automatic interpretation on or off for ONE COLLECTION, for everyone in it. A call's participants decide for their call; the space collection is the community's, so only somebody who administers the space can change it — check canSetInterpretationFor first. Leaves the space's default alone. Does not stop a pass already running: those tokens are spent",
      canSetInterpretationFor:
        '(collectionId): whether this agent may change what one collection interprets — anyone for a call or channel, only an administrator for the space collection. Gate the switch on it rather than letting the store refuse the press',
      setAgentModuleSetting:
        "(group: string, key: string, value?): sets one of a capability's settings for this agent in every space — `group` is the module id and `key` the setting's key, both off the row. Private, and global, so there is no space to name. Omitting `value` clears it. The community's answer in a space is ops.core.setSpaceModuleSetting",
      removeSpaceFromGlobal:
        "(spaceUuid: string): withdraws a space's listing from the global discovery space, leaving the space itself alone. Only its author may; removeSpace does this for you",
      createSpace:
        "(name, description, access: 'personal' | 'shared', discovery: 'hidden' | 'listed', avatarFile?, coverImageFile?, location?, sharing?, server?, socialDna?, hue?): creates a new space with full setup. socialDna is the list of ids from the socialDna registry to install in it: each is set up as \"Set up a space…\" would, with its starter content; absent gives defaultSocialDna, an empty list gives an empty space, and an id not in the registry rejects before anything is created. sharing is a value from sharingOptions and only matters for a shared space; empty uses the backend's default. server is the http(s) address a server option syncs through — one of its `servers` values or a typed one — and empty uses the option's first; one that is not an http(s) address rejects before anything is created. Resolves once the local space exists; sharing a shared one follows in the background, reported on `spaceInvites[id].sharing`, and the space stays local if it fails. hue, a whole degree from 0 to 359, is the hue its generated tile and cover are drawn in; absent, they take the hue its id gives",
      shareSpace:
        '(uuid: string): shares a space that is still local — what retries a share that failed, with the sharing option and listing it was asked for. Watch `spaceInvites[uuid].sharing`',
      joinSpace:
        '(id: string, focus = true): joins a shared space by share link, neighbourhood URL or CID, or focuses it if already joined. Pass focus: false to join without navigating there — for a caller that needs the dataset present rather than open, which is how the marketplace reads its own dataset without moving you out of the space you are in. Rejects when the join could not be completed, so onSuccess means what it says; watch joiningSpace/joinSlow/joinError for what to show while it runs. A join whose network call times out keeps going: the backend usually finishes anyway, and this waits for that before believing the failure',
      initializeAsWeSpace:
        "(name: string, description: string, avatarValue?: File | string | null): installs WE's Space SDNA into the current, already-joined, foreign-native dataset (e.g. one synced in from Flux) and creates a Space entity in place — access is always 'shared' since the dataset is already a published neighbourhood",
      removeSpace:
        '(uuid: string): removes a space — clears its global-discovery listing (when authored by this agent) and removes the backing dataset',
      copyShareLink:
        "(uuid: string): copies that space's share link to the clipboard, with a toast either way. No-op for a personal space, which has no global id and so no shareable link — read `spaceInvites[uuid].shareLink` to decide whether to offer the control at all",
      watchSpaceStatus:
        "(id: string, surface: 'page' | 'panel'): holds a watch on space `id` for a Status section now mounted on the Settings page or the docked panel. While that surface's settings are open for the space (the page first), spaceStatus and spaceLog show it, read every 5 and 2 seconds while a surface holding it is in sight — a panel folded, put away, behind another tab or under an overlay, the Settings page included, stops its reads and keeps what they brought. Each hold is released with unwatchSpaceStatus when its section is disposed. WE's own chrome only",
      unwatchSpaceStatus:
        "(id: string, surface: 'page' | 'panel'): releases one watch watchSpaceStatus(id, surface) holds, as that Status section is disposed; reading stops with the last one in sight. WE's own chrome only",
      setSpaceLogLevel:
        "(level: 'error' | 'warn' | 'info' | 'debug' | 'trace'): shows log lines at that level or more severe, reading the log again from its start",
      followSpaceLog: '(on: boolean): follows the log, reading new lines every 2 seconds, or pauses it',
      copySpaceLog: '(): copies the log lines shown to the clipboard, with a toast either way',
      copyGuestLink:
        "(uuid: string): copies that space's guest invite link — a URL that opens the space's join gate on the space's host once the person has signed in with their key (it makes no account), with no download. Empty, and the control hidden, unless BOTH this app's origin and the node's URL are addresses a recipient could reach: a loopback address on either half resolves to the reader's own machine. Read `spaceInvites[uuid].guestLink` to decide whether to offer it; `shareLink` is the one for somebody who already has WE",
      setModuleInstalled:
        '(moduleId: string, installed: boolean): turns a module on or off for this agent in every space. Personal — writes AgentSettings.installedModules in the root dataset, so no other member sees it',
      launchModule:
        "(moduleId: string): invokes that module's declared launcher action. Takes an id rather than a path because $invoke resolves a literal string, so a rail iterating over modules cannot build modules.<id>.<method> itself",
    },
  },
  policyStore: {
    state: {
      wirings:
        "[{ bundle, slots: [{ slot, kind, hint, to, uses }] }] — which of the space's roles and kinds of involvement fill each installed app's slots, one entry per app that declares any. kind is 'role' (filled by a role's slug) or 'part' (by a kind of involvement's slug, the people holding that part in the record moved); to is absent while the slot is unwired, and a workflow step counting an unwired slot refuses every ask as 'unwired'; uses lists the { workflow, state } steps that count it. Change one with rewire",
      policy:
        "{ loaded, enforced, preset, permissions, frozen, me, roles, sentences, rules, ruleGroups } — the space's policy in force: who may do what to its records. To decide whether to offer a control, ask can() — or canAt({ record, entity }) for every action a record has, each open or closed with why — which judge under this policy without being passed it: { $: \"can({ action: 'CollectionBlock.delete', record: post })\" }; why() answers the reason it would be refused, or null. `preset` is 'open', 'community', or null for rules the community wrote itself; `sentences` is each permission in words, for a page that explains the rules; `enforced` is false where the backend does not hold people to them yet, when can() and canAt() allow everything; `rules` is each permission as { index, says, action, about, governance, ifRemoved }, for a page listing one rule per row — `ifRemoved` says in a sentence what taking it out leaves; `ruleGroups` is the same rules as [{ key, label, rules }] grouped by who they are about (everyone, author, role:<slug>, governance last); `roles` are the viewer's, admin included while they administer the space. Where `enforced` is false nobody is refused by the rules or the roles, and everybody counts as administering the space. Where it is true, a write the policy does not allow is refused when it is made whatever a template offered — its handler's onRefused receives the refusal as result, with result.why and result.message",
    },
    actions: {
      createRole:
        '(config: { name, description? }): names a role this community holds — "Moderator", "Steward". Its slug is derived from the name and fixed: grants and rules hold it. A name already used is refused, in a toast. Only whoever administers the space; rejects otherwise',
      grantRole:
        '(slug: string, agent: string): gives a member the role. Holding it already changes nothing. Only whoever administers the space; rejects otherwise',
      revokeRole:
        '(slug: string, agent: string): takes the role from a member. The last admin cannot lose `admin` — somebody else has to be made one first — and is told so in a toast. Only whoever administers the space',
      setPolicyPreset:
        "(preset: 'open' | 'community'): replaces the space's policy with a preset — a new version of it, judged like any change to the rules by the version in force, so it rejects for anybody that version does not let change them. Choosing the preset already in force changes nothing",
      setPolicyRule:
        "({ what, verb, who }): sets who alone may take one action, as a new version of the rules. what is an entity name or '*' for anything; verb is 'create', 'edit' or 'delete'; who is 'member', 'author', 'anyone' or a role's slug. Replaces the permission naming exactly that action, or adds one: permissions on one action add up, so 'only admins may delete' takes the members' away. Judged like setPolicyPreset, and refused when the rules would lock everybody out of changing them",
      removePolicyRule:
        '(index: number): takes out the permission at that place in policy.rules, as a new version of the rules. Judged like setPolicyPreset',
      rewire:
        "(bundle: string, slot: string, to: string): fills one of an installed app's slots in the space on screen — a role's slug for a role slot, a kind of involvement's slug for a part slot — or leaves it unwired with ''. Writes a new version of the app's Wiring and installs its workflows here again, so the steps counting the slot count what now fills it. Only whoever may take Wiring.edit (admins, by default); rejects otherwise, in a toast",
    },
  },
  recordStore: {
    state: {},
    actions: {
      deleteRecords:
        "(records): deletes several records for everyone in the space, asking ONCE. Takes the graph's onDeleteSelection or onSelectionAction `records` as they arrive — [{ recordId, recordType }]. The host raises its own confirmation and counts the list, which is why this exists: a template looping record.delete stacks one dialog per card. Irreversible and outside the undo history — a delete drops the record's links and a re-create earns a new id, so anything pointing at the old record breaks",
      undoCanvas:
        "(canvas: string): puts back the last drop this agent made on THAT canvas while it is read as a tree. Everything else on a canvas — a move, a resize, a colour, a card taken off — is undone with history.undo('canvas:' + canvas)",
      redoCanvas: '(canvas: string): does again what undoCanvas put back, on the same terms and with the same argument',
      linkToSpaceCanvas:
        "(canvas: string, records: { id, entity }[]): puts records on a canvas as well as where they are, each at the next free spot, in one write, and says what it did in a toast ('Linked 3 cards to the space canvas. 2 suggestions wait for review.'); answers { added, skipped }: how many it put there and how many suggestions it left off. A record the canvas already draws is left where it is — the write itself only adds, so one a peer placed meanwhile is not moved either. A record that is still a suggestion nobody has kept is never linked: that is decided by the write, in the canvas's own dataset, at that moment, whatever the template thought of the card. A record deleted meanwhile is neither added nor skipped; with no canvas it says so in a toast and links nothing. 'Link', never 'move': a record can sit on several canvases and nothing is taken off the one it comes from",
      linkCallToSpaceCanvas:
        '(canvas: string, call: string): linkToSpaceCanvas for a whole call — every record the call extracted and every record placed on its own canvas, read in full by the write (no page), minus places and minus suggestions nobody has kept. The kinds an interpretation could have written are read by the write itself from the record catalog (it links nothing, and says so, while the catalog is still loading). With no canvas it says so in a toast and links nothing. A record deleted since it was selected is neither added nor skipped. Answers { added, skipped }',
      anchorOnCanvas:
        "(canvas: string, payload): pins which SIDE of a card a connection leaves or arrives on, for this canvas. Takes the graph's onEdgeAnchor payload as it arrives; an empty side clears that end, and a route with neither end pinned and no bends is deleted. Bends survive a clear — one record holds both, and letting go of a side says nothing about the shape somebody drew. Per canvas, like a placement — the same connection on somebody else's canvas is unaffected",
      rerouteOnCanvas:
        "(canvas: string, payload): writes the shape of one connection's route on this canvas — the points it is bent through. Takes the graph's onEdgeReroute payload as it arrives; the whole list, in the edge's own frame, so a bend keeps its proportions when either card moves. An empty list straightens it, and a route with no points and no anchors is deleted",
      retargetOnCanvas:
        "(canvas: string, payload): moves one end of a connection onto a different record. Takes the graph's onEdgeRetarget payload as it arrives. Unlike anchorOnCanvas and rerouteOnCanvas this changes the CLAIM rather than how one canvas draws it — the relationship now says something different everywhere it is shown. That end's anchor is cleared; its waypoints stay",
      arrangeOnTree:
        "(canvas: string, spine, payload): moves a card to another place in a tree. Takes the graph's onNodeArrange payload as it arrives, plus the tree's spine — pass graphTreeSpine({ value: local.spine }), which reads the picker's spelling; a bare relationship kind id is taken too — for which kind of connection the tree follows — EMPTY meaning every kind, which mirrors what the layout does with the same answer and is the state a canvas starts in; a parent it has to create is then a connection with no kind, exactly as the canvas's own connect gesture writes one — the community's own vocabulary and the reader's chosen spine, neither of which the store can know. The counterpart of ops.core.placeCards for a canvas read as a hierarchy: there a drag writes a coordinate, here it writes the structure the layout reads. A drop that makes a card a child writes the connection; one BESIDE a card reorders it there, writing ranks on the placements in the order the drop reports; one in the unconnected area takes it out of its tree. Undoable through undoCanvas, the connection and the ranks as one act. Three refusals, each with a toast: a card inside itself, a drop beside a tree's own root (which would detach it as a side effect — the unconnected area is where that is explicit), and taking out a connection people have commented on or reacted to, since that deletes the record and everything said about it — pass arrange-nodes the same rule as `keep` so the preview refuses first. A drop moves the link the card hangs by, which the payload's `edge` names: a card hanging by a relation the space's classes declare (an edge typed `relation`) has that model field rewritten — the child's to-one, or the parent's list — whatever the spine, and no connection is written. A card hanging by nothing follows the spine: one model relation writes that relation, all model relations the one joining the two classes; otherwise a connection. A parent the link cannot reach is refused with a toast, and so is clearing an installed model's to-one field, which AD4M cannot spell yet — an undo of a first attach on one says it could not be taken back",
      setTypeColor:
        "(canvas: string, nodeType: string, color): sets the colour every card of one type is drawn in, on one canvas — the canvas's key, made writable. An empty colour clears it",
      dropOnCanvas:
        "(canvas: string, payload): puts something dragged in from elsewhere onto a canvas where it landed. Takes the graph's onDrop payload as it arrives. A record from this space is placed as it is; something from another dataset is brought in first (the bringIn rule) and placed — a whole post or note as a post, a single block as itself (a copy of the block, or a lone EmbedBlock quoting somebody else's), owned by the canvas. Refuses, with a toast, anything that is not a record — an agent, a space",
      bringIn:
        "(payload): takes a `we-drop-zone`'s dropped detail ({ items }) into the space on screen as posts — `onDropped: { $invoke: 'weApp.content.bringIn', args: [{ $: 'event.detail' }] }`. Your own note or post becomes a copy (a post from another shared space records sourceRef/sourceName, shown as 'Also posted in …'); anybody else's post or block becomes a new post quoting it through an EmbedBlock carrying sourceAuthor and sourceName. Things already in this space are ignored. Each new post shows a toast with Undo",
      setSpaceTypePresentation:
        "(spaceId: string, nodeType: string, presentation: { display?: { title?, summary?, media?, fields? }, controls?: Record<field, control>, authoring?: string[] } | null): how every record of one type is laid out in this space, over the model's own — which field titles, summarises and pictures its cards and which it lists, the control a field uses, the fields its form asks for. Only what it sets is overridden, slot by slot; null puts the type back to the model's. Read back through recordTypes.displays, which every card and form draws from. Keeps the type's colour in the space's key. Takes spaceSettings.currentSpace.id",
      createCardOnCanvas:
        "(editorState, { canvas, at? }): composes a card onto a canvas and records where it sits, as one write. Without `at` the card lands in the canvas's tray.",
    },
  },

  shapeStore: {
    state: {
      spaceDefined:
        'SpaceShapeView[] — the record types THIS SPACE defines (id, name, description, icon, shapeId, version, forkedFrom, propertyCount, problems). A shape with a non-empty problems array failed validation or adoption and its entity is not queryable; render the problems rather than hiding the row',
      draft:
        "the record type wizard's draft (name, description, icon, classHint, identityMember, members[]) or null while the wizard is closed — its non-nullness is what mounts the wizard modal. Each member is { rowId, kind: 'property' | 'relationship', name, … }: a property carries type/required/hint/options/defaultValue, a relationship carries target/many. Form state lives here rather than $localState because rows are structured and validated as a whole, and the LLM flow fills the same draft",
      editingId: 'string | null — the Shape record being edited; null means the draft is a new record type',
      draftErrors: 'string[] — wizard-facing validation errors from the last save attempt',
      savingDraft: 'boolean — a save is in flight',
      aiAvailable: 'boolean — AI model generation is available (the backend has a language model to generate with)',
      generating: 'boolean — an AI generation is in flight',
      hintEditorDirty:
        'whether the open hint editor holds edits that closing would lose. What a discard guard reads: the rows come from the model’s declaration, so a schema has no set of local names it could test. Compares against the state the editor opened in, so an editor somebody only read closes without a question',
      hintableTypes:
        "{ entity, source: 'core' | 'shape' }[] — record types offering AI-hint tuning in this space: core interpretable vocabulary (TaskBlock, EventBlock, Relationship) plus the space's own record types",
      relationshipTargets:
        "{ label, value }[] — what a relationship may point at here, ready for a we-select: this space's own models, then block types, then other apps' models. Core infrastructure entities are deliberately absent",
      draftStage:
        "'start' | 'fill' — where the record type wizard is. A new record type opens on 'start' (name it, then describe it, start from one already here, or pick a first field); a stored one opens on 'fill', the field list",
      draftNameMember:
        "string — the row id of the field that will name a record of the open draft: the one chosen, or the one worked out from the fields. Empty when no field qualifies. For a badge on that field's row: { $: 'member.rowId == weApp.recordTypes.draftNameMember' }",
      hintEditor:
        'the hint editor state ({ entity, classHint, defaultClassHint, rows: { name, hint, defaultHint }[], customized }) or null while closed — non-nullness mounts the hint editor modal',
      hintBusy: 'boolean — the hint editor is loading or saving',
      memberOptions:
        "{ rowId, options }[] — each member's default-value picker entries. Read with find(weApp.recordTypes.memberOptions, { rowId: member.rowId }) rather than off member: rows are mutated in place while typing, so values hanging off the row cannot be reactive",
      confirmDiscard: 'boolean — the "discard this shape?" confirmation is showing',
      confirmReplaceFields:
        'boolean — the "replace the fields below?" confirmation is showing. Only ever raised for a generation over hand-written rows; a generated proposal nobody touched re-runs on the click',
      generateIntent:
        "'none' | 'generate' | 'regenerate' | 'replace' — what the generate button would do right now, given what the draft holds. Label it \"Regenerate\" on 'regenerate' and 'replace' and \"Generate\" otherwise — 'none' is an empty draft, which has nothing to re-run, so testing for 'generate' alone labels a fresh form wrongly. Disable only on 'none', and route the click through requestGenerateFields, which decides whether to ask first",
      expandedMembers:
        "string[] — rowIds whose detail panel is open. Read with { $: 'member.rowId in weApp.recordTypes.expandedMembers' }; a new row and any row an error names open themselves. Generation leaves rows closed — a collapsed row shows its hint, so what was generated is readable without opening anything",
    },
    actions: {
      cancelWizard: '(): closes the wizard, discarding the draft',
      setDraftField: "(field: 'name' | 'description' | 'icon' | 'classHint', value): sets one top-level draft field",
      setDraftLabel:
        '(words): names the draft in plain words ("Book recommendation"). On a new record type the stored name follows (BookRecommendation) until setDraftField sets it by hand; an existing one keeps its stored name',
      startDraft:
        "(door): leaves the start stage — 'blank' with nothing added, 'describe' to suggest the fields from the name and description, or a field kind to open with one field of it: a property type ('text', 'paragraph', 'link', 'number', 'boolean', 'date', 'select'), 'record' (a link to another record type), or content ('place', 'image', 'file' — a link to a LocationBlock, ImageBlock or FileBlock)",
      startDraftFrom: '(shapeRecordId): leaves the start stage with the fields of a record type already in this space',
      addField: '(kind): adds a field of a kind and opens it — the kinds startDraft takes',
      setIdentityMember:
        "(rowId): chooses which member identifies duplicates for AI interpretation; 'none' clears it. At most one, which is why it is a picker rather than a per-row flag",
      setNameMember:
        "(rowId): chooses which member NAMES an instance — the heading on a card, the caption on a canvas, the label on a drag chip; 'none' returns it to being worked out. Not the same question as setIdentityMember: a dedup key may be a composite nobody would recognise (an event's is its title and day joined), where this is the one short string every surface shows when it has room for one line",
      setInterpretable:
        '(on: boolean): allows or refuses an AI interpretation pass writing instances of the open draft. Its own action rather than a setDraftField case, because the value is a boolean and that field takes strings',
      removeMember: '(rowId): removes one member row',
      setMemberField:
        "(rowId, field, value): sets one field of one member row. 'options' takes the comma-separated string as typed",
      toggleMemberExpanded: "(rowId): opens or closes one member's detail panel (hint, default, allowed values)",
      requestCloseWizard:
        "(): closes the wizard, asking first when there is work to lose. Wire the modal's own close to this so a backdrop click is guarded too",
      cancelDiscard: '(): dismisses the discard confirmation and keeps the wizard open',
      commitDraft:
        '(): publishes in-place edits to the draft signal. Typed fields are mutated without touching it so inputs keep focus, which leaves derived values stale — pair with onBlur on a field something else is computed from',
      reorderMembers:
        '(rowIds: string[]): applies a drag-reorder. Pair with we-sortable\'s onReorder and pass { $: "arg.detail" } — order is the stored declaration order, not decoration',
      generateFields:
        "(): generates the draft's fields from what the author actually wrote — the name, description and AI hint they typed — and answers whatever they left blank, including anything a previous run had filled in (that being the machine's own output, which would otherwise steer the next prompt and return a model half about the last subject). Replaces the member list wholesale, so call requestGenerateFields from a button instead, and this from the confirmation it raises",
      requestGenerateFields:
        "(): the generate button's own entry point — generates now, or raises confirmReplaceFields when the click would discard hand-written rows. The store makes that choice because only it can tell a proposal nobody touched from rows somebody wrote",
      cancelReplaceFields: '(): dismisses the replace confirmation, keeping the fields as they are',
      saveShapeDraft:
        '(): validates, stores and adopts the draft. Errors land in draftErrors; success closes the wizard and the new entity becomes queryable via $query in this space',
      closeHintEditor:
        '(): closes the hint editor, discarding unsaved edits. Pair it with hintEditorDirty in a discardGuard rather than wiring it to a modal’s close directly',
      hintEditorDirty:
        'whether the open hint editor holds edits that closing would lose. What a discard guard reads: the rows come from the model’s declaration, so a schema has no set of local names it could test. Compares against the state the editor opened in, so an editor somebody only read closes without a question',
      setHintDraft: "(key, value): sets one hint in the open editor — key is 'class' or a property's name",
      saveHintEditor:
        '(): writes the hints to this space and marks them customized, so schema refreshes stop reverting them',
      resetHintEditor: "(): back to the declaration's hints; release improvements flow again",
    },
  },
  editorStore: {
    state: {
      pickerOpen: 'boolean — the fork/fresh naming dialog is showing',
      pickerAction: "'fork' | 'fresh' | 'view' — which the open picker is for",
      pickerDefaultName: 'string — what the picker’s name field starts with',
      pickerDefaultIcon: 'string — what its icon field starts with',
      pickerShowDestination:
        'boolean — the picker offers a personal-or-space destination, which it can only do while a space is open to save into',
      aiDockEdge:
        "DockEdge — where the AI panel opens ('left' | 'right' | 'top' | 'bottom'), or null while it is closed. An opening bid: the shell remembers wherever the user drags it",
      codeDockEdge: 'DockEdge — the same, for the code panel',
      themeDockEdge: 'DockEdge — the same, for the theme panel',
      visualDockEdge: 'DockEdge — the same, for the visual panel',
      editorDockSize: "DockSize — the opening size every editor panel shares ('sm' | 'md' | 'lg' | 'full')",
      editorDockFloat: 'boolean — editor panels open floating over the content rather than pushing it aside',
    },
    actions: {
      startFork: '(): opens the picker to copy the current template into one you own',
      startFresh: '(): opens the picker to start an empty template',
      confirmPicker:
        "(name: string, icon: string, destination: 'personal' | 'space'): creates the fork or fresh template and enters editing on it",
      cancelPicker: '(): closes the picker without creating anything',
      enterTemplateEditing:
        "(action?: 'edit' | 'fork' | 'fresh'): opens a template editing session on the template on screen. Omit action to edit in place; asked of a built-in template, it opens the fork picker instead, since a built-in is forked rather than edited",
      editApp:
        "(id?: string): opens an editing session on the app — the chrome around every space — made the agent's app first when an id is given. Starts in preview, as a template's session does. Asked of a built-in app (WE's own), it opens the fork picker instead, and the copy is what gets edited",
      forkApp:
        "(id?: string): opens the picker to name a copy of the app, without opening a session on the original. The copy becomes the agent's app, in every space, and is the one edited",
      startView:
        '(slot, name?): opens the picker to name a new view for a view slot — a row of spaceSettings.viewSlots. Confirming makes the view drawing what the slot hands over, shows it in the slot and opens a session on it there. Given a name, it is made in the space at once, without the picker',
      editView:
        '(id): opens a session on a view in place, where the space draws it. A built-in view or page is first copied into the space (admins only) and the copy edited: a section copy takes its place for every member, a slot page stays and its copy is a new view, shown in that slot for this reader. Answers false when nothing opened',
      close: '(): closes the AI panel — its dock’s close button',
      closeCodePanel: '(): closes the code panel — its dock’s close button',
      closeThemePanel: '(): closes the theme panel — its dock’s close button',
      toggleVisualPanel: '(): opens or closes the visual properties panel',
      enterThemeEditing:
        '(themeId?: string): opens the theme panel on a theme being edited: on that theme, started afresh, when one is named; otherwise on the one already being edited, else on the theme on screen',
    },
  },
  shellStore: {
    state: {
      activeView:
        "string — id of the view open above everything ('about' | 'settings' | 'profile' | 'marketplace' | 'schema-tests', or one of the app’s own pages), or '' while none is. A template reads it as shell.activeView",
      viewPath:
        'string | null — the path inside the open view as its router last reported it, with the query stripped — an open only asks, so it is null until the router has said. A template reads it as shell.viewPath',
      joinSpaceLink:
        "string — the address the join-a-space dialog opens holding, from whoever opened it with openJoinSpace, or ''",
      spaceSettingsOpen:
        'boolean — the space-settings panel is open. It configures whichever space is open, so it needs no id; bind a launcher\u2019s active state to this',
      spaceSettingsTab:
        "string — the tab the space-settings panel opens on ('about' | 'people' | 'appearance' | 'features' | 'vocabulary' | 'workflows'). A starting position read once as the panel mounts, not a controlled value: somebody who then walks to another tab stays there. Set it by passing a tab to openSpaceSettings",
      spaceSettingsFocus:
        "string — the record the space-settings panel was opened about, by id, or ''. A vocabulary row for it marks itself, and the panel scrolls to it — give the row's element the DOM id `vocab-<record id>`. Set by openSpaceSettings' second argument; cleared when the panel closes",
      pendingJoin:
        "{ space, link } | null — the space a template asked to join, waiting on the person's answer: its id as the link resolves it, and the link as given. Host chrome draws the prompt; nothing a template draws may read or answer it, since joining shares who the person is with that space",
      pendingDestructive:
        "the destructive action a space template just asked for ({ path, title, body }), or null. The host raises its own confirmation in front of every one of them but a delete of the space's content alone (cards, lines, notes, posts) — a space template arrives from a stranger, so whether it asks before deleting is not the stranger's decision. Host chrome renders it; a template writing its own dialog for a destructive store action would be a second question about one click",
      pendingLeave:
        "{ message } | null — a navigation the router is holding because a mounted node's leaveGuard says there is work to lose, waiting on the person's answer; message is what the guard said, or '' for the prompt's own words. Host chrome draws the prompt; nothing a template draws may read or answer it, since a template that could would make its own guard's question disappear",
      createSpaceOpen:
        'boolean — the create-space modal is open. Shell state because more than one place opens it; bind the modal’s open prop to this and close it with setCreateSpaceOpen. A template opens it with shell.openCreateSpace',
      createSpaceDna:
        "string — the one entry of weApp.spaces.socialDna the create-space dialog opens with ticked, alone, or '' for the default ones. Set by shell.openCreateSpace",
      createSpaceHue:
        'number — the hue, a whole degree from 0 to 359, the space being made starts in: chosen at random each time the create-space dialog opens and the same while it stays open, so the new tile has a colour before it has a name. Draw the tile with we-avatar hue and the cover with seededCover(seed, hue); pass the hue kept as createSpaceFrom’s last argument',
      joinSpaceOpen:
        'boolean — the join-a-space dialog is open, where somebody pastes an address they were sent. Shell state for createSpaceOpen’s reason, opened from the same two places. It exists because a share link only opens itself on the web: a desktop build has no address bar and registers no protocol handler, so an address arriving by any other route needs somewhere to go',
      pendingScreenSources:
        'ScreenSource[] \u2014 the screens and windows the host is waiting for somebody to choose between ({ id, name, thumbnail }), or empty. Non-empty only on a desktop host whose OS draws no picker of its own, and only while a share is being asked for: on the web, on macOS 15+ and under a Wayland portal the OS or the browser asks instead',
    },
    actions: {
      openModulePanel:
        '(dockId: string): opens one of a module’s panels, by its dock id (`<moduleId>:<name>`). The host holds whether most panels are open, so this is where the flag lives; a module that owns its own flag is asked through the actions it named instead',
      confirmDestructive:
        '(): runs the destructive action the host is asking about. Host chrome only, for the reason pendingDestructive is: an action able to answer its own confirmation is the confirmation being skipped',
      cancelDestructive: '(): refuses it. The waiting action resolves as though it had been blocked',
      confirmJoin: '(): agrees to the join a template asked for, which then goes ahead. Host chrome only',
      cancelJoin: '(): refuses it. The template’s call answers as a blocked one and nothing changes',
      confirmLeave:
        '(): leaves: the navigation the leave prompt held goes ahead, and the guarded work is lost. Host chrome only',
      cancelLeave:
        '(): stays: the held navigation is dropped, and the page and what was typed in it are left as they were',
      openView:
        '(id: string, path?: string): opens a view above everything by id, optionally at a route inside it — the overlay keeps its own memory router, so this never touches the browser URL. An id that is neither the host\u2019s view nor one of the app\u2019s pages opens nothing. A template calls it as shell.openView, with the id alone',
      setCreateSpaceOpen:
        '(open: boolean): opens or closes the create-space modal — what the dialog closes itself by. Shell state rather than a page\u2019s $localState because more than one place opens it — the settings page and the sidebar\u2019s spaces group — and a page-scoped flag could only be set from inside that page',
      openCreateSpace:
        '(socialDnaId?: string): opens the create-space modal, with that one entry of weApp.spaces.socialDna ticked when one is given. A template calls it as shell.openCreateSpace',
      setJoinSpaceOpen:
        '(open: boolean): opens or closes the join-a-space dialog, where somebody pastes an address they were sent — what the dialog closes itself by. Asking for the dialog is not joining anything — navigation.joinSpace is where that decision is taken and keeps its own grant',
      openJoinSpace:
        '(link?: string): opens the join-a-space dialog, holding the address given. A template calls it as shell.openJoinSpace',
      chooseScreenSource:
        '(sourceId: string): answers the host\u2019s "which screen do you want to share" with one of pendingScreenSources, or an empty id to cancel \u2014 which the page receives as the same refusal a browser\u2019s own picker gives when dismissed. Host chrome only: a `getDisplayMedia` is outstanding the whole time the prompt is up',
      closeView: '(): closes the currently open shell overlay',
      openSpaceSettings:
        '(tab?: string, focus?: string): opens that panel, on a tab and about a record when given them, without closing it again. For a control that sits on the very fields it leads to (the About view\u2019s pencil), where a toggle would break the promise to show them',
      closeSpaceSettings: '(): closes the space-settings panel',
    },
  },
  layoutStore: {
    state: {
      layoutPinned:
        'Record<string, boolean> keyed by panel id — whether that panel has been dragged away from where meta.panels declared it. False for a panel no layout mentions, since there is nothing to go back to. Gate a "reset to layout" affordance on it rather than on a placement merely existing',
      dockGeometry:
        "Record<dockId, DockGeometry> — every registered panel's resolved box (top, left, width, height, edge, mode) and its state — hidden behind another tab, collapsed to its bar, stowed in a lane collapsed to its edge, and which of those its titlebar may offer (canCollapse, canStow). Read a field as { $: \"weApp.layout.dockGeometry['<id>'].<field>\" } — by index, since a dock id holds a colon; the frame a panel is wrapped in binds its geometry this way so a move rewrites props rather than remounting",
      contentInset:
        '{ top, right, bottom, left } in pixels — what the content viewport gives up to panels that displace it. Read it to keep your own fixed chrome clear of docked panels',
      coveredInset:
        '{ top, right, bottom, left } in pixels — what FLOATING panels and floating chrome (the call bar along the bottom) are covering. They take no room, so they leave contentInset at zero while still sitting over the content: this is the part of your own box the reader cannot see. Read it to keep something in the clear where contentInset would say there is nothing in the way. Chrome only; a space template reads the same numbers as CSS, `var(--we-covered-bottom, 0px)` and its three siblings — pad a composer pinned to the bottom of a view by it, and it rises above the call bar while one is up and settles when it goes',
      dockResizing:
        'boolean — a panel is being dragged or resized right now. Suspend transitions while it is true so the edge tracks the cursor',
      panelMaximised:
        "boolean — some panel covers the whole window. The app's own chrome — sidebar, module rail — hides while it is true; a template's fixed chrome should too",
      narrowWindow:
        'boolean — the window is narrower than the sm breakpoint (640px): a phone held upright. For what stands outside every surface and so has no surface.tier to read — the app’s own chrome; while it is true the sidebar is a bar across the top whose Menu button switches between it and the page, and meta.frame.narrow replaces the app frame. A template answers to its own surface with smUpProps instead',
      railOpen:
        'boolean — somebody has pinned the app’s rail open, remembered on this device. Seed the rail’s open state from it as it mounts, on a window wider than narrowWindow; while it holds there the app frame takes its meta.frame.open bands, so the page and the docks move over',
      chromeCovered:
        'boolean — an element marked data-we-covers-window="window" is the cover in front: something (a phone’s thread) has the WHOLE window, the app’s own chrome with the page. Read beside narrowWindow — the app’s compact bar is not drawn while it is true, and the app frame holds no bands, so the cover has the window it asked for',
      panelFrames:
        "Record<dockId, 'window' | 'flush' | 'none'> — how each panel is framed where it is not a window: its own declared frame, else — pushing the content aside at an edge — that edge's frame as the app template declares it (meta.edges); absent, a window's frame",
      dockPlacement:
        'Record<dockId, { snap, displace, canDisplace, … }> — where each panel is parked, for its frame to read: which of the eight snaps it is at, whether it displaces content, and whether it may. The state a position menu ticks; dockGeometry is the resulting box',
      movingDock: 'string | null — the id of the panel being dragged, or null. What mounts the snap-target overlay',
      activeSnap:
        "SnapPoint | null — the snap the moving panel would take if dropped now ('top-left' | 'top' | … | 'left'), so that target can light up",
      snapTargets:
        '{ id, top, left, width, height }[] — every snap target’s box while a panel is being dragged, measured against the room left for it. A place a card is already parked at is left out: the question there has stopped being whether and started being where among what is there, which the insert slots answer. Empty otherwise',
      insertSlots:
        "{ key, index, edge, lane, mode: 'band' | 'lane' | 'tab', top, left, width, height }[] — every place a dragged panel could land, while one is being dragged. 'band' offers a new lane at that distance inboard, 'lane' a new seat beside the panels in the lane it names, 'tab' the seat itself, to stack behind whatever is showing there. A 'tab' slot naming no edge is a floating panel offered as somewhere to stack. Empty otherwise",
      activeInsert:
        "string | null — the slot a drop would take right now, as that slot's `key`. Compare it against slot.key rather than rebuilding the string, which names four things",
      dragGhost:
        '{ top, left, width, height, title } | null — the outline following the cursor while one TAB is dragged out of a stack. A panel is moved instead, and so is a whole stack — whose other tabs ride along hidden — so this is null for both of those and between drags',
      panelSupplied:
        "Record<moduleId, boolean> — modules whose panel this interface supplies itself, by declaring a `meta.panels` entry that names the module and carries a `node`. What a module's dock frame asks before drawing its own contents; the module still owns whether the panel is open and how big it is",
      panelsHidden:
        'boolean — somebody has put every panel away at once, from the rail or with Cmd/Ctrl+\\. The panels are also away while a shell overlay (settings, profile, about) is open, which is not this and does not set it. Either way they are hidden, never unmounted, and the content gets the room they took',
      hasPanels: 'boolean — some panel is open on screen to put away. What the hide-all toggle is gated on',
      customisingLayout:
        "boolean — every section's grip is showing, so the reader can see what can be moved. Off, a grip shows only on hover or focus",
    },
    actions: {
      setRailOpen:
        '(open: boolean): pins the app’s rail open, or lets it shut, and remembers that on this device — what the rail’s own open-and-shut control calls beside setting its local state',
      beginDockResize:
        "(id: string): remembers a panel's current size so the drag that follows is measured from it. Wire it to we-resize-handle's resizestart. For a divider between lane-mates it first makes every member's stored size what is on screen, so the boundary can then travel the whole lane",
      resizeDock:
        "(id: string, side: 'left' | 'right' | 'top' | 'bottom' | 'top-left' | …, dx: number, dy: number): applies a resize drag from that side or corner, in screen pixels since it began. Wire it to resize with { $: 'arg.detail.delta' }",
      endDockResize: '(): ends the drag and persists the size',
      resizeColumn:
        "(id, delta): moves the boundary between this panel and the next one in its lane, giving one what the other loses. What the earlier panel's trailing grip calls when it has a lane-mate — its bottom in a side lane, its right-hand edge in a top or bottom one. A boundary belongs to both panels, so only one of them draws it",
      fitDock:
        '(id: string): shrinks a panel to the shape its content wants, keeping the width the user chose — only when the module declares an aspect for its panel',
      beginDockMove:
        '(id: string, pointerX: number, pointerY: number): begins moving a panel, remembering where it and the pointer started. A maximised panel shrinks back under the cursor',
      moveDock: '(id: string, dx: number, dy: number): applies a move, in pixels from where beginDockMove was called',
      beginTabDrag:
        '(id: string, pointerX: number, pointerY: number): a press on one tab of a stack. Records only — a tab is a click until the pointer travels, and the panel does not leave its seat until the drop',
      moveTab:
        '(id: string, dx: number, dy: number): past the drag threshold, shows where the tab would land. The tab itself stays put; only the guides follow',
      endTabDrag:
        '(id: string, pointerX: number, pointerY: number): a press that went nowhere brings the tab forward; one that travelled lands it, or leaves it as a card under the pointer',
      raiseDock:
        '(id: string): brings a panel in front of the others — what a pointer landing on its frame does, and what a drag or maximising does on its own. The most recently raised panel is the one on top; nothing else decides stacking',
      endDockMove:
        '(id: string): drops the panel — onto the snap or insert slot it is over, or where it is if that is nowhere',
      snapDock:
        "(id: string, snap: SnapPoint): parks a panel at one of the eight positions from a menu — the keyboard's way to move it",
      insertDock:
        "(id: string, edge: 'left' | 'right' | 'top' | 'bottom', position: number, mode?: 'band' | 'lane' | 'tab', lane?: number | 'float'): puts a panel on that edge, renumbering what it lands among — what a drop does. 'band' opens a lane of its own at that distance inboard; 'lane' takes a new seat at that position along the lane named by `lane` (a distance inboard, or 'float' for the floating one); 'tab' joins the seat at that position, stacking behind whatever is showing there",
      toggleMaximiseDock:
        '(id: string): covers the content region with the panel, or goes back to being a card. Nothing about where the panel was is overwritten while it is on',
      toggleDockDisplace:
        '(id: string): makes the panel push the content aside, or stop. A toggle rather than a setter because a menu item reports only that it was clicked',
      toggleCollapseDock:
        '(id: string): folds a panel, and every tab stacked with it, down to its titlebar — or opens it again. A fold always takes height: down a side lane the lane-mates take the room, and across a top or bottom lane the lane is as thick as its tallest open member, so folding the last one hands the room back to the content. The content is hidden, never unmounted. Refused where there is nowhere for that room to go — a sidebar alone on its edge, or the last open member of a side lane; collapse that lane to its edge instead. Read dockGeometry[id].canCollapse',
      togglePanelsHidden:
        '(): puts every panel away at once, or brings them all back exactly as they were — hidden, never unmounted, with the content given their room while they are away. Does nothing while a shell overlay is up, when the panels are away already. Asking for one panel (revealDock, a rail launcher) brings them all back',
      toggleStowLane:
        "(id: string): collapses the whole displacing lane this panel is in to a strip at its edge naming its panels, or opens it again. Every panel keeps its size, which tab is showing and whether it is folded; the content is hidden, never unmounted. Offered on the lane's first titlebar — read dockGeometry[id].canStow — and a press anywhere on the strip opens it",
      closeModulePanel:
        '(dockId: string): closes one of a module’s panels. What the titlebar’s close button calls for a host-owned panel',
      toggleModulePanel:
        '(dockId: string): opens a module’s panel if it is closed, closes it if it is open — what the rail’s button does for a panel that is in sight. Prefer shell.launchModule from a template, which also brings a concealed panel into view',
      revealDock:
        '(id: string): brings an open panel into sight wherever it is hidden — to the front of its stack, unfolded, or by opening the lane it is collapsed into — and flashes its tab when it came forward in a stack. Leaves a closed panel alone. What the module rail does for a panel that is open and concealed, instead of the module\u2019s own toggle',
      breakOut:
        "(panelId: string, x?: number, y?: number): takes a section out of the template and makes it a panel — floating under the pointer when given one, else at the snap its meta.panels entry named. Refused for a section declared `fixed`. Takes the panel's own id, not the dock id",
      returnHome:
        '(panelId: string): puts a broken-out section back in the template at the outlet it came from. What the placeholder’s "Bring back" and the position menu’s "Return to page" call',
      stackDock:
        'stackDock(id: string, position: number): stacks a panel onto a floating one so the two share a seat and a tab strip — what a drop into the middle of a float does. Two panels in open space are in no lane, so `position` indexes the floating panels a drop could land on rather than naming one',
      insertHome:
        "(id: string, lane: string, position: number): drops a panel into a home lane at that position along it, renumbering the lane. Only a template's own sections land in one, and only where the lane's `accepts` allows",
      resetDockToLayout:
        '(panelId: string): puts a panel back where meta.panels asked for it, forgetting where it was dragged. Forgets rather than rewrites, so the panel keeps following the layout afterwards \u2014 including when the template changes it. Pair with layoutPinned',
      saveLayout:
        '(name: string): saves the arrangement on screen under a name — its panels’ placements, which tab of each seat is showing, and which panels are closed. Scoped to the template, as placements are. Replaces a layout of that name',
    },
  },
  appStore: {
    state: {
      apps: 'RegisteredApp[] — list of registered external apps (id, name, image)',
      activeAppId: 'string | null — id of the currently active app, or null if none',
      appsWithWe:
        'RegisteredApp[] — the apps list with a WE entry prepended, for an app switcher that offers the way back to templates as one more row. Prepended here because a schema can map a list but cannot add to it',
    },
    actions: {
      activateApp: '(id: string): activates an app and switches to its view',
      deactivateApp: '(): deactivates the current app and returns to the template view',
    },
  },
  presenceStore: {
    state: {
      focusDepth:
        "FocusDepth — how much of this agent's location peers are shown: the space only, the section, or the exact path",
    },
    actions: {
      setFocusDepth: '(depth: FocusDepth): sets how much of your location peers see',
    },
  },
  record: {
    state: {},
    actions: {
      create:
        "(entity: string, fields: object, options?: { dataset?: string }): creates a record in the current space, or in the dataset a store path names ('weApp.spaces.rootDataset' for we-root entities, 'weApp.spaces.personalDataset' for the agent's own content). See \"Record mutations via $invoke\" in Prop-level Dynamic Logic & Expressions",
      update:
        '(entity: string, id: string, fields: object, options?: { dataset?: string }): updates the named fields of one record, leaving the rest',
      delete: '(entity: string, id: string, options?: { dataset?: string }): deletes one record. Irreversible',
    },
  },
  activityStore: {
    state: {
      available:
        'boolean — the app in use has Activity (its meta.offersActivity). Show the way into one only where it is true',
      items:
        "{ id, kind: 'reply' | 'mention' | 'going' | 'maybe' | 'reaction', author, at, text, about, opens, others?, spaceId, spaceName, spaceAvatar, isNew, today }[] — what happened to this person across every space they are in, newest first: an answer to something they wrote, a message naming them, somebody coming to their event, people reacting to something they wrote (one row per thing reacted to: `author` the latest to react, `others` how many more). `author` is who did it, `text` what they said, `about` what it was about in a few words, `isNew` whether it had not been seen when Activity was last opened, `today` whether it happened today by the person's clock (for a Today group). Empty where the app has no Activity",
      unread:
        'number — how many have come since Activity was last opened, what is waiting on the person included, for a dot or a count on the way into it',
      needs:
        "{ id, kind: 'step' | 'assigned', author, at, about, text, note, opens, entity?, isNew, spaceId, spaceName, spaceAvatar, involvement?, part?, partName?, workflow?, workflowLabel?, to?, toLabel?, stateLabel?, agree?, steps?: { label, stage: 'done' | 'current' | 'asked' | 'ahead' }[], replies?: { id, author, at, text }[] }[] — what is waiting on this person across every space, newest first. A `step` is a move in a workflow their agreement counts toward and that they have not answered: `about` is the record, `text` what it says, `note` how far the agreement has come ('Needs 7 before it moves on · 6 so far'), `agree` what agreeing is called, `steps` the workflow's states in order for a step line, `replies` what was said under the record. `assigned` is a part somebody else gave them (`author`), named `partName` ('Assigned'), on the record `about`",
      preferences:
        "{ inWe: Record<kind, boolean>, onComputer: Record<kind, boolean>, quietHours, whenClosed, whoCanMessage } — what the person wants to hear about, every answer filled in; kinds are 'messages', 'waiting', 'given', 'mention', 'reply', 'events', 'reaction'. A kind off `inWe` is left out of Activity and its counts. `onComputer`, `quietHours` and `whenClosed` are kept for a host that pops things up",
      unseenSpaces:
        'string[] — the dataset ids of the spaces with something not yet seen: where a space’s "Mark all as read" has work to do',
      spaceLevels:
        "Record<spaceId, { level: 'everything' | 'mine' | 'nothing', mutedUntil, muted }> — how much of each space the person hears, by its dataset id. A space at 'nothing', or `muted` for a while, keeps its rows without a dot or a count",
    },
    actions: {
      markSeen:
        '(spaceId?: string): says all of it has been seen, as of now, so `unread` goes to 0. Rows that were new keep `isNew` until it is called again. Call it from the press that opens Activity. Given a space’s dataset id, only that space’s rows: its "Mark all as read", which reads them for good',
      openItem: '(id: string): goes to what a row of `items` or `needs` is about, in its space',
      accept: '(id: string): takes on a part somebody gave the person (an `assigned` row); it stops waiting',
      decline: '(id: string): comes off a part somebody gave the person (an `assigned` row) — the person\'s "can\'t"',
      later: '(id: string): puts a row of `needs` aside until the app is opened again',
      agree: '(id: string, note?: string): agrees to the move a `step` row waits on, with a word if given',
      against: '(id: string): votes against the move a `step` row waits on',
      reply:
        '(id: string, text: string): answers the record a row of `needs` is about, as a reply under it in its space',
      setPreference:
        "(key: string, value: boolean | string): changes one of `preferences`: 'inWe.<kind>', 'onComputer.<kind>', 'quietHours', 'whenClosed', 'whoCanMessage'",
      setSpaceLevel:
        "(spaceId: string, level: 'everything' | 'mine' | 'nothing'): how much of one space the person hears",
      muteSpace:
        "(spaceId: string, length: '1h' | 'tomorrow' | 'week' | ''): mutes one space for a while; '' ends the mute",
    },
  },
  messagesStore: {
    state: {
      offered:
        'boolean — the app in use has Messages (its meta.offersMessages), whether or not the backend can carry them. The way into Messages: where `supported` is false, Messages says why',
      supported:
        'boolean — the backend can carry messages at all, whatever the app says. Where the app offers Messages and this is false, say messages are not available on this node rather than showing an empty list',
      conversations:
        '{ key, title, members, others, state, lastAt, lastSentAt, lastText, lastFrom, lastFromMe, unread, unreadCount }[] — the conversations this person is in, the one with the latest line first. `others` is everybody in it but this person, by DID: a direct conversation (empty `title`) is drawn as `others[0]`. `lastSentAt` is when the last line was sent (the time to show beside the row; `lastAt` is when this copy heard it), `lastFrom` the DID of who sent it (in a group, the name to put before it). `unread` says a line came since it was last read, `unreadCount` how many (0 when read)',
      requests:
        '{ key, title, members, others, state, lastAt, lastSentAt, lastText, lastFrom, lastFromMe, unread, unreadCount }[] — conversations somebody this person shares no space with started, waiting for accept, decline or block; newest first. Keep them apart from `conversations`',
      unread:
        'number — how many conversations have a line this person has not read, for a count on the way into Messages',
      people: 'string[] — DIDs of everybody this person shares a space with, for a new-message picker',
      sharedSpaces:
        'Record<did, string[]> — the spaces this person shares with each of `people`, as dataset ids (match them to shell.spaces rows by `id`): which spaces to name beside a person in a picker or a conversation',
      current: "string — the key of the open conversation, or ''",
      currentConversation: 'the open conversation, shaped as a row of `conversations`, or null',
      lines:
        '{ key, from, mine, text, sentAt, edited, deleted, failed, reactions: { emoji, count, mine }[], newDay, firstOfRun, lastOfRun }[] — the open conversation, oldest first. A deleted line has empty `text`: say it was deleted. `failed` says sending it to somebody failed. `newDay` marks the first line of a day (where a day heading goes); a run is lines from one person, one after another, a few minutes apart: `firstOfRun` is where to say who and when, `lastOfRun` where their face goes',
    },
    actions: {
      open: '(key: string): opens a conversation; reading it marks it read',
      close: '(): closes the open conversation',
      startDirect: '(did: string): opens the one direct conversation with that person, starting it if there is none',
      start:
        '(dids: string[], title?: string): opens a conversation with everybody in dids — the direct one for one person, a new group for more, named title if given',
      send: '(text: string): says something in the open conversation',
      edit: '(key: string, text: string): changes a line this person sent',
      remove: '(key: string): takes back a line this person sent; that something was said stays',
      react: "(key: string, emoji: string): gives this person's reaction to a line, or takes it back",
      accept: '(key: string): answers a request yes; it joins the conversations and opens',
      decline: '(key: string): answers a request no, or leaves a conversation; what else arrives in it is dropped',
      block: '(key: string): declines, and mutes everywhere the person it is with',
      unblock: '(did: string): unmutes somebody blocked (one of `identity.mutedDids`), everywhere',
      refreshPeople: '(): looks again at who this person shares a space with',
    },
  },
  identityStore: {
    state: {
      canChange:
        'boolean — this computer can sign changes to the identity, and has said so. False where the backend cannot change an identity from here (the web, and desktop builds without a custody service): Settings shows the log and devices and offers no change. False too while the backend has not answered, and where changeBlocked says why',
      changeBlocked:
        'string — why the identity cannot be made or changed on this computer although it could sign changes (the backend has nowhere to publish them, say), ready to show; empty when it can. Show it beside a disabled "Create new identity" rather than hiding the door',
      status:
        '{ did, deviceKey, keyId, revoked, unlinked, head, fork, storeBehind, newerFormat } | null — what this device’s key speaks for, as the executor reports it. `revoked` and `unlinked` are the seq of the log event that did either to this device’s key (it then no longer speaks for the person), or null. `storeBehind` ({ since, seq }) is set while the shared store answers the log behind what the executor has checked, which then answers from its own copy. `newerFormat` ({ seq, format }) is set while the identity’s log uses a newer format than this build reads, or null',
      did: 'string — the person’s identifier, or empty while this device speaks for nobody',
      canCheckEmail:
        'boolean — offer "Check my email": this computer can sign changes, speaks for an identity whose log does not list this device’s key as revoked, and the identity has no vouch note yet. Nothing is refused without one; the check is offered only',
      keyLog:
        '{ seq, op, keys, position, icon, title, detail, hash, hashShort, thisComputer }[] — the key log, newest first, with what each row says made from `op` and `keys` (reword from those where a template wants other words), already worded: `title` "Created identity", "Added d2", "Locked out d2"; `detail` the keys it names with this computer’s marked "This computer"; `hashShort` the event’s hash for a monospace column',
      forked: 'boolean — the backend found two different logs for this identity',
      newerFormat:
        'boolean — this identity uses a newer version of Coasys than this one: the status says so (`status.newerFormat`), or a change was refused for it. Show one notice, "Update Coasys on this device" — install the latest Coasys on this device to use it; `error` stays empty for that refusal, so the raw reason never shows',
      custody:
        "{ did, holdsMaster, unlock, blocked, devices, endedHolders, requests, masterWaiting, recordOwed, thisDevice, encMismatch } | null — whether this computer can sign changes, as public facts: whether it keeps a master key (`holdsMaster`, a boolean), how that key unlocks ('os' for the computer's own prompt, or 'passphrase'), why no change can run, if one cannot (`blocked`), the devices the private record names (`devices`: { keyId, name, kind, holdsMaster: 'yes' | 'no' | 'offered' }[]), the revoked or unlinked key ids the key log says may still hold a valid master key (`endedHolders`: the log let the device keep it and its first end came after the last rotation, so a device a rotation unlinked and the next event revoked is not listed; a revoke after a rotation that did not unlink the key is), what other devices asked (`requests`: { id, kind, by, keyIds, expires }[]), whether a master key waits here to be taken (`masterWaiting`), whether the device list still owes this device's mark (`recordOwed`, apart from `masterWaiting`: both can be true), whether an identity made here is not published yet (`pending`), whether a master key meant for another device has not been sent (`unsent`), whether this computer was unlinked and still keeps that master key (`masterLeft`), where the custody service is a device apart from the backend (a phone), that device (`thisDevice`: { keyId, kind }, else null), and whether this computer lost the key that opens what is sent to it, so no master key or device list reaches it until it is revoked and linked again (`encMismatch`; always false on a phone, which opens what is sent to it with its own key). deviceStore words all of these for a page. Null where the backend cannot change an identity from here",
      needsFirstRun:
        'boolean — ask the first-run question now: this computer can sign changes, this device speaks for nobody, and "Start now" was not chosen for this account on this computer. Still true where changeBlocked is set, so the person learns why; offer "Start now" then',
      pending:
        'boolean — an identity was made on this computer and not published yet. Nothing publishes it on its own: `makeIdentity` finishes it, so word that control "Finish"',
      busy: 'boolean — a change is running: disable every button that starts one',
      running:
        '{ kind, id?, keyId? } | null — the change that is running. Only the button that started it shows the spinner: `loading: { $: "weApp.keys.running.kind == \'scan-device\'" }` (a member of null reads as null)',
      lastOutcome: "'done' | 'cancelled' | 'failed' | '' — how the last change ended",
      error:
        'string — why the last read or change failed, ready to show, or empty. A change never rejects: it resolves "failed" and the reason is here, so draw it beside the control that asked',
    },
    actions: {
      makeIdentity: '(): "Create new identity" — runs `create`, which finishes a pending identity',
      checkEmail:
        '(): "Check my email" — runs `check-email`: the identity window opens the email check, which keeps a vouch note for the identity. Offer it while `weApp.keys.canCheckEmail`',
      linkToDevice:
        '(): "Link to another device" — runs `show-code`: the identity window shows a code that a device holding the master key scans. Offer it while `weApp.session.identityCapabilities.linkDevice`',
      restoreIdentity:
        '(): "Restore with recovery phrase" — runs `restore`: the identity window asks for the recovery phrase, which is typed there only. Offer it while `weApp.session.identityCapabilities.recoveryWords`',
      startWithoutIdentity:
        '(): "Start now" — use this account without an identity; remembered for it on this computer, so the first-run question stops',
    },
  },
  baseStore: {
    state: {
      stage:
        "'loading' | 'starting' | 'failed' | 'first-run' | 'connect' | 'offline' | 'handing-off' | 'session' — which screen of the app before a session is due. Only a bundle's `base` template (role 'base') reads this store, and only before WE's app has a session: `starting`/`failed` while this device's own backend starts or after it failed to, `first-run` for the three doors, `connect` for the connection choice, `offline` when the chosen place cannot be reached, `handing-off` while it is reached, `session` once the app has it (nothing of the base is drawn then)",
      page: "'' | 'settings' | 'devices' | 'security' — a page open over the stage. `settings` (the menu) is offered only where `canAddHosts`; `devices` lists the hosts (added and removed there, where `canAddHosts`) and the linked devices; `security` is read-only",
      canAddHosts:
        'boolean — this device keeps a list of hosts the person adds in Settings before a session (the phone). Where it is false there is no Settings button',
      hosts: '{ address, name }[] — the hosts the person added, shown on the devices page',
      hostAddress: 'string — the address typed in the add-host input',
      hostError: 'string — why the last host could not be added, ready to show; empty otherwise',
      hostBusy: 'boolean — a host is being added',
      hostKind: "'computer' | 'phone' | 'browser' — what this device is",
      brand:
        '{ name, mark } — the deployment’s name and mark (an image URL) for the header; it is readable before a session',
      executorReason: 'string — why it failed to start, ready to show; empty otherwise. Offer retry beside it',
      executorStopped:
        'boolean — the failure is a backend that ran and then stopped (outside the app, from the tray), not one that never started: say it stopped, and offer to start it again with retry',
      identityKnown: 'boolean — the identity source answered, so did / keepsLine are facts, not defaults',
      did: "string — the identity this device speaks for, or empty. Test it (did != '') to know whether there is one; never draw it on an ordinary screen",
      unpublished:
        "string — an identity a step made on this device whose publish has not gone through yet (its DID), or empty. Its master key is kept here and nothing publishes it on its own (`makeIdentity` does), so after `lastOutcome == 'failed'` say it was made, not that nothing changed. When it is empty a failed step still may have changed something: say it did not finish, never that nothing changed",
      keepsLine:
        "string — 'This computer keeps your master key behind its own sign-in' / '… behind your passphrase' / 'This phone keeps no master key', ready to show",
      blocked: 'string — why no identity change can be made here, ready to show; empty when one can',
      devices:
        "{ keyId, label, subtitle, icon, thisDevice, master }[] — the devices the identity's private record names, read-only before a session: `label` 'This computer' / 'This phone', the record's name, or 'Unnamed device'; `master` 'Has master key', 'Master key sent' or empty",
      doors:
        "{ make, link, words } each { open: boolean, note: string } — the three ways in as this device offers them: `open` the door runs a step here, else `note` says why not ('A phone joins an identity made on a computer'). Draw a closed door disabled with its note, never hide it",
      signInFirst:
        "'create-account' | 'sign-in' | '' — on a desktop whose account is not made yet or is locked, no door can run: draw, in place of the doors, a button labelled 'Create account' or 'Sign in' that invokes signIn. Empty once the doors can run, and always on a phone or in a browser",
      connections:
        "{ id, kind, label, detail, icon, chosen }[] — where a session can be had from here. `kind` 'this-device' (the backend this computer runs), 'server' (one the person added; on the desktop, picking it signs this computer in to it, and one that will not let it in leaves the session on this computer, with the reason in Settings), 'key-host' (a host this phone's key signs in to; one per host the person added), 'connect' (Coasys Connect in the browser: Link this browser, which a device the person owns confirms; never on a phone), 'hosted' (a host reached by its address: `address` is set; in a browser, picking one without a session opens the sign-in). Hosts listed by the hosting index are not in it until one is picked",
      thisComputer:
        "{ id, kind, label, detail, icon, chosen }[] — the rows of `connections` of kind 'this-device': the backend this computer runs, or empty where the device runs none. Draw it under 'This computer'",
      myHosts:
        "{ id, kind, label, detail, icon, chosen }[] — the rows of `connections` other than this computer: hosts used before. Draw them under 'My hosts'. In a browser the one row is Coasys Connect, which is not a host: the base screen draws it as a 'Link this browser' button (`choose` with its id) and no 'My hosts' group",
      canAddByAddress:
        "boolean — this device reaches a host by its address; offer 'Add a host by address' while it is true",
      hostByAddress:
        "{ value, error, busy } — 'Add a host by address': value is the address typed, error why it was not taken (ready to show, empty otherwise), busy while an address is being checked",
      busy: 'boolean — an identity step or a connection is under way',
      lastOutcome: "'done' | 'cancelled' | 'failed' | '' — how the last identity step ended",
      error: 'string — why the last step, read or connection failed, ready to show; empty otherwise',
      offlineReason: 'string — why the offline state is up: no network, or the place chosen could not be reached',
    },
    actions: {
      makeIdentity:
        '(): "Create new identity" — opens the host’s identity window on making one (the recovery phrase is shown there, never here); resolves with the outcome, and the stage moves on once the identity exists',
      linkIdentity:
        '(): "Link to my identity" — opens the identity window on joining one another device keeps: on a computer it shows this computer’s code, on a phone it opens the join page',
      useWords:
        '(): "Use my recovery phrase" — opens the identity window on bringing the identity back from it; the words are typed there only',
      signIn:
        '(): "Create account" / "Sign in" — connects to this device’s own backend, whose sign-in screen asks; offer it while signInFirst is set',
      startNow:
        '(): "Start now" — no identity on this device for now; remembered here (and inside the session), and offered again from Settings',
      choose: '(id): connects to one of `connections` and hands the session to the app; remembered for the next boot',
      retry:
        '(): "Try again" — starts this device’s backend again after a failure, or reaches the chosen place again from offline',
      startAgain:
        '(): "Start again" — forgets the remembered connection and reloads the page, which ends every pending request and hand-off and shows the first screen of sign-in. Keeps the identity, the keys and the spaces on this device. Put it beside "Try again" on every error screen',
      showConnections: '(): back to the connection choice, from offline or after a first run',
      openPage:
        "(page: 'settings' | 'devices' | 'security'): opens a page over the stage; the page it was opened from is kept",
      closePage: '(): closes it, back to the page it was opened from',
      setHostAddress: '(address): the add-host input’s value',
      addHost: '(): "Add host" — adds the typed address to the hosts; a failure is `hostError`',
      removeHost: '(address): "Remove" — forgets one of the hosts',
      setByAddress: '(address): the address input’s value',
      useAddress:
        '(): "Add host" — takes the typed address and goes on to sign in to that host; a failure is `hostByAddress.error`',
    },
  },
  deviceStore: {
    state: {
      devices:
        "{ keyId, addedSeq, unlinkedSeq, revokedSeq, label, subtitle, icon, thisDevice, bot, unlinked, revoked, status, canUnlink, canRevoke, name, holdsMaster, master, rotateMaster }[] — the device keys of the person's key log, active first and this computer on top, named from the identity's private record (which only its devices read). `label` is the record's name, else 'This computer' (on a phone 'This phone': the phone's own key is this device, and the computer it reaches is listed like any other) or 'Unnamed device'; `name` the record's name or empty; `bot` is a key the key log marks as a bot's (badge it; it is unlinked and revoked like any other); `subtitle` is 'This computer' (or 'This phone') on this device once it has a name, and empty otherwise (the key log carries no dates, so there is none to show); `status` 'Active' or 'Removed' (unlinked, so it signs nothing new and what it signed before stays valid, or revoked as lost or stolen; `unlinked` and `revoked` still tell them apart); `canUnlink` is an active key, this computer's included (it leaves signed by itself, with no master key, after a confirm in the app, and is signed out), except when it is the only active device (removing it would leave the identity with none), and is false on every row on a phone, which cannot unlink a key; `canRevoke` is a key not yet revoked, unlinked or not, that is not this computer's; `holdsMaster` 'yes', 'no' or 'offered' (sent, not yet taken), worded in `master` ('Has master key', 'Master key sent', or empty). A revoked or unlinked key's `holdsMaster` is 'no', but its `master` warns when it took the master key or the key log let it (revoked: 'Still has your master key. Rotate it to lock this device out.', 'May still have your master key. Rotate it to lock this device out.'; unlinked: 'Still has your master key. Rotate it if you don\'t have this device any more.', 'May still have your master key. Rotate it if you don\'t have this device any more.'): neither a revoke nor an unlink rotates the master key, so a copy stays valid until the master key is rotated: a rotation at or after the key ended clears the warning. `rotateMaster` is true on a row that warns: offer rotateMaster there, where canRotateMaster. Draw `master` in a warning tone unless `holdsMaster` is 'yes'",
      serving:
        "{ label, subtitle, icon } — the device serving this session, for the top of Devices: 'This computer' on the desktop; on a phone, the host it signs in to, by its name in the private record or 'Your host'",
      deviceNoun:
        "'phone' | 'computer' — what this device is, for the sentences about it: 'This ' + weApp.devices.deviceNoun + ' does not keep your master key'",
      canAddCloudDevice:
        'boolean — a cloud device can be added: canManage, and the backend can sign in to a host. Gate the Add a hosted device card on this',
      canManage:
        'boolean — Link a device (scanDevice, addDevice, addBot), Rename, Remove, Lock out and answering requests can be offered: this computer keeps the master key of the identity',
      canShowCode: 'boolean — "Show code" can be offered: this computer can join an identity and speaks for none yet',
      canAskMaster:
        'boolean — "Ask for master key" can be offered: a device of the identity that does not keep the master key, has none waiting, and could open one (not encMismatch)',
      canRotateMaster:
        'boolean — "Replace master key" can be offered: a valid device of the identity where the recovery phrase can be typed. It need not keep the master key: replacing it shuts out a lost device that kept one',
      canRestore:
        'boolean — "Restore with recovery phrase" can be offered: this computer can take the words and speaks for no identity yet. Offer it beside "Show code"',
      canRemoveMaster:
        'boolean — this computer keeps the master key and another device keeps it too: on log out, ask "Remove master key from this computer?" (false where this is the only copy, which cannot be removed)',
      masterWaiting:
        'boolean — a master key another device sent waits here and this computer or phone can open it: offer "Accept master key". Computer and phone report it, and `recordOwed`, as two separate facts (coasys/ad4m `mental-models/agents/identity/person-identity/README.md`)',
      recordOwed:
        'boolean — this computer or phone keeps the master key but the device list was not saved, and no master key waits: offer "Finish setting up this computer" ("this phone" on a phone; `takeMaster` makes the mark). Never true while `masterWaiting`',
      masterUnsent:
        'boolean — a master key this computer owes another device has not been sent: offer "Send master key" (`sendMaster`)',
      masterLeft:
        'boolean — this computer was unlinked and still keeps that identity’s master key: offer "Delete master key" (`deleteMasterKey`), whether or not anyone is signed in to an identity',
      deletingMaster: 'boolean — that delete is running: keep its button busy',
      encMismatch:
        'boolean — this computer lost the key that opens what is sent to it: no master key and no device names reach it (`devices` carries no names and nothing the record says of the master key then; the warning on a revoked row, read from the key log, stays). Show a warning that says to lock out this computer from a device that holds the master key, then link it again',
      requests:
        "{ id, kind, title, detail }[] — what the person's other devices asked and is waiting for an answer, while this computer keeps the master key; empty otherwise. `kind` is 'send-master' or 'confirm-revoke'; `title` names the device that asked ('Laptop asks for the master key')",
      error:
        'string — why the last read or the last unlink of this computer failed, in a plain sentence, or empty. Empty for a refusal that `newerFormat` says',
      newerFormat:
        'boolean — the last change was refused because the identity uses a newer version of Coasys than this one; draw the same notice as `weApp.keys.newerFormat`',
      confirmingUnlink:
        'boolean — the confirm for unlinking this computer is up: draw it as a confirm modal whose confirm is `weApp.devices.unlinkThisComputer` and whose close is `weApp.devices.cancelUnlink`',
      unlinkLeavesNoMaster:
        'boolean — this computer keeps the master key and no other active device provably keeps it (one only sent it, or one the record alone says keeps it, does not count): the confirm adds that this is the only copy and unlinking deletes it',
      unlinking:
        'boolean — unlinking this computer is running: keep the confirm up with its button busy (`busy: { $: "weApp.devices.unlinking" }`) and disable the other device buttons',
      canSwitch:
        "boolean — a server can be added and chosen to serve this session: the backend logs in to one with this computer's device key",
      servers:
        "{ id, name, subtitle, icon, current, canRemove }[] — the devices that can serve this session: 'this-computer' first, then each server added by its address (`subtitle` is the address). `current` marks the one serving now; `canRemove` is a server that is not",
      servingProblem:
        'string — why the chosen server is not serving this session, so this computer serves instead, or empty',
      sessionEnded:
        "{ reason, id, name, message } | null — the server serving this session ended it: `reason` 'revoked' (this device was removed from the identity) or 'ended'; `message` says it. Offer serveFrom('this-computer') beside it",
      serverAddress: 'string — the address typed into Add a server',
      serverError: 'string — why adding or choosing a server did not work, or empty',
      serverBusy: 'boolean — a server is being added, or a device chosen',
    },
    actions: {
      setServerAddress: '(address: string): sets the address typed into Add a server',
      addServer:
        "(): logs in to the server at serverAddress with this computer's device key and lists it once it lets this computer in; a refusal lands in serverError. Resolves with { ok, id } or { ok: false, reason, message }",
      serveFrom:
        "(id: string): serves this session from that device ('this-computer' or a server's id) from now on; the app starts over against it",
      removeServer: '(id: string): forgets that server. Not the one serving now',
      addDevice:
        '(): adds a server by an offer link — the backend asks the person wherever it keeps the master key (on the desktop: the offer link and QR code, then the match code, then the confirmation that signs it). Resolves with the outcome; the list is read again',
      addBot:
        '(): "Add a bot" — addDevice for a bot: it claims the offer link itself, and its key joins the key log marked as a bot. Resolves with the outcome',
      addCloudDevice:
        '(address?): adds a cloud device: the host at `address`, or Coasys cloud when it is empty (the Settings card sends no empty address on the beta: its add button waits for one; the empty path stays here until the custody follow-up removes it). The backend asks for an invite code where the host wants one, shows the match code, and signs the new device into the key log. Resolves with the outcome; the list is read again',
      scanDevice:
        '(): "Enter link" — adds a device by the link it shows: the person pastes it, both show a match code, and the confirmation names the device and may let it keep the master key',
      showCode:
        '(): "Show code" — on a computer of no identity yet, shows its code (QR and link) until a device of the identity adds it',
      takeMaster:
        '(): "Accept master key" — keeps the master key another device sent here. Nothing takes it without this, also where the computer’s own prompt unlocks it',
      sendMaster: '(): "Send master key" — sends again a master key that did not go',
      deleteMasterKey:
        '(): "Delete master key" — deletes the master key left on this unlinked computer. Opens no window. A failure is said in `error` and answers \'failed\'',
      askMaster:
        '(): "Ask for master key" — asks the devices that keep it to send it here; one answers from its own requests',
      answerRequest:
        '(id: string): answers that request of another device, once the person says yes where the master key is kept (send the master key, or revoke the devices it names)',
      rename: '(keyId: string): names that device, in the private record only the identity’s devices read',
      unlink:
        "(keyId: string): unlinks that device key — retired: it signs nothing new, and what it signed before stays valid — once the person confirms it where the master key is kept. For this computer's own key it opens no window: it sets `confirmingUnlink` and answers 'cancelled' until `unlinkThisComputer` runs. Resolves with the outcome",
      cancelUnlink:
        '(): dismisses the confirm for unlinking this computer; nothing is unlinked. Does nothing once the unlink has been sent',
      unlinkThisComputer:
        "(): unlinks this computer — its key leaves the identity, signed by itself with no master key, this computer is signed out and any master key kept here is deleted (if only that fails it resolves 'done', says so in `error`, and `masterLeft` offers it again); it can act as the person again only once it is linked from another device. The session and the identity are read again after. A refusal is said in `error` and resolves 'failed'; a failure that may have come after the unlink was made (no answer, a closed connection) is said in `error` as one that may have happened and resolves 'uncertain', with the status read again to show which. A second call while one runs does nothing",
      revoke:
        '(keyId: string): locks out that device key, lost or stolen, once the person confirms it where the master key is kept and says since when it was missing; the confirmation offers "Also replace master key" (ticked when the device kept a copy), which asks for the recovery phrase, replaces the master key first and then locks the device out from the same since. If the lock out after the replacement fails the window says the master key was replaced but the devices are not locked out yet, and retries only the lock out (with a corrected time). Resolves with the outcome',
      rotateMaster:
        '(): "Replace master key" — asks for the recovery phrase where the custody service runs and publishes the next master key, which this computer keeps; every copy kept until now stops counting. Resolves with the outcome',
      restore:
        '(): "Restore with recovery phrase" — on a computer of no identity, asks for the words, lists the identity\'s devices to lock out (with since when they were missing), and makes this computer a device of it that keeps the new master key. Resolves with the outcome',
      removeMaster:
        "(): stops keeping the master key on this computer, once the person confirms it; refused, with the reason, when this computer keeps the only copy. Resolves 'done' only when it was removed",
    },
  },
  peopleStore: {
    state: {
      available: 'boolean — this backend makes relationship credentials',
      people:
        "{ id, name, context, since, check, checkText }[] — the people this person knows, newest first: `name` is the one they gave at the meeting (kept on this device), else 'Someone you met'; `context` 'Friend', 'Neighbour' …; `since` 'Met 3 March 2026'; `check` 'none', 'checking', 'valid' or 'invalid' with `checkText` the verdict in words. Gate an empty state on `answered(weApp.people.peopleStatus) && !count(weApp.people.people)`",
      error: 'string — why a read or a change of the rule did not work, or empty',
      step: "'idle' | 'offer' | 'waiting' | 'done' | 'refused' — where making a credential is: this device shows its code (offer), answered the other code and waits (waiting), made it (done), or the executor refused a step (refused)",
      myCode: "string — the text of this device's offer (public, single use, five minutes)",
      myCodeImage: 'string — the QR code of the offer, an image address for an image node',
      replyCode:
        'string — what this device hands the other one after a step (the answer to their code, or the last step), or empty',
      theirCode: 'string — what was typed or pasted from the other device',
      context: "string — what the two know each other as, 'friend' by default; up to 128 bytes",
      theirName: 'string — the name to keep for the other person, on this device only',
      madeWith: "string — who the new credential is with, as named, or 'this person'",
      refusal: 'string — why the last step was refused, in words a person reads, or empty',
      busy: 'boolean — a step runs',
      rule: "{ kind: 'open' } | { kind: 'vouches', minCount, context } | null — who may join the space now open",
      ruleText:
        "string — the rule in a sentence for members: 'Joining needs 2 vouches from members who know the newcomer as a friend.'",
      admissionNeeded:
        'boolean — the space asks for vouches and this person has not gone on since it let them in; the host draws its vouches gate while this holds',
      vouchText:
        "string — the rule worded to this person, and what they hold toward it: 'Joining needs 2 vouches from members who know you as a friend. You know 1 person as a friend so far.'",
      admissionState: "'idle' | 'sending' | 'admitted' | 'refused' — this person's request to join",
      admissionReason: "string — the members' answer to the request, in words",
      canSetRule: 'boolean — the rule can be changed from this device (the space has one open)',
      requests: "{ id, name, state: 'admitted' | 'refused', reason }[] — the members' view of who the space let in",
    },
    actions: {
      check: '(id: string): checks that credential against both key logs; the verdict lands in the row',
      setTheirCode: '(text: string): the other device’s code or reply',
      setContext: '(context: string): what the two know each other as',
      setTheirName: '(name: string): the name to keep for the other person',
      startExchange: '(): shows this device’s code and starts waiting for the other',
      submitCode:
        '(): answers the other device’s code (a text that starts with `{`) or finishes with its reply; a refusal lands in `refusal`',
      endExchange: '(): ends the exchange and clears what it held',
      continueIntoSpace: '(): goes on into the space once it let this person in',
      requestAdmission:
        '(): asks the members of the space now open to let this person in; the answer lands in `admissionState`',
      setRuleOpen: '(): lets anyone with the link join. Only the person who made the space can',
      setRuleVouches: '(minCount: number, context: string): asks for that many vouches from members, as that context',
    },
  },
  guardianStore: {
    state: {
      available: 'boolean — this backend has guardians',
      guardians: "{ id, name }[] — the people who can restore this identity, 'Guardian 1' … Empty until set",
      summary: "string — '2 of 3 guardians must agree.', or empty while none are set",
      pending:
        "{ id, title, line, canCancel }[] — changes that wait out a delay: 'New guardians' or 'Recovery', with when it takes effect",
      requests:
        '{ id, nonce }[] — recovery requests that wait for this person as a guardian; `nonce` is read out to the person to be sure it is them',
      busy: 'boolean — the identity window is open for a step',
      canGuard:
        'boolean — this host takes a guardian’s code typed in the identity window (the Electron app): offer Keep a code and Approve a recovery, since no request waits in `requests`',
      error: 'string — why a read did not work, or empty',
    },
    actions: {
      choose: "(): opens the identity window to choose guardians. Resolves 'done', 'cancelled' or 'failed'",
      approve:
        "(id: string): opens the identity window for this person to approve that request. Resolves 'done', 'cancelled' or 'failed'",
      approveRecovery:
        "(): opens the identity window for a guardian to type in the ask a person recovering shows, and give the approval back. Where `canGuard`. Resolves 'done', 'cancelled' or 'failed'",
      keepShare:
        "(): opens the identity window for a guardian to keep the code a person handed over. Where `canGuard`. Resolves 'done', 'cancelled' or 'failed'",
      recover:
        "(): opens the identity window on a new device to recover the identity. Resolves 'done', 'cancelled' or 'failed'",
      cancel: '(id: string): stops that pending change or recovery',
    },
  },
  hostStore: {
    state: {
      canViewHost:
        'boolean — the person can look at their own place on a host from here: this computer signs in to one as them. Gate the Cloud usage card on this',
      isCoasysCloud: 'boolean — the host being looked at is Coasys cloud: show its welcome text',
      usage:
        "{ host, address, spend, storage, aiRuns, spaces, privateSpaces } | null — what the person uses on the host, worded: `host` is the name the host gives itself, `address` the host as this computer dialled it (name both where the person confirms leaving); `spend` is 'Free during the closed beta' while the host takes no payment; `spaces` is { name, shared }[]. Null until read, and after leaving",
      held: 'boolean — the host holds this person: only reading, exporting, usage and leaving work, and every other call is refused. Show that, and offer Export and Leave only',
      error:
        "string — why the last call to the host failed, or empty: the host's refusal in words (over its size limit, another export or import running, too many requests), else that it cannot be reached",
      notice: 'string — what the last export, import or leave did, or empty',
      busy: 'boolean — a call to the host is running',
      canOperate: 'boolean — this computer runs a host that takes people: Sign-ups and People can be offered',
      policy: '{ signup, maxTenants, display, choiceNeeded } | null — the host this computer runs: who may join',
      choiceNeeded: 'boolean — the person who runs this host has never chosen who may join: show choiceNeededText',
      choiceNeededText: 'string — the sentence to show while choiceNeeded',
      signupOptions: '{ value, label }[] — the three answers to who may join, in order; `value` goes to setSignup',
      invites:
        "{ id, note, status, expires, canRevoke }[] — the invites sent, `status` 'Open', 'Used', 'Revoked' or 'Expired'",
      people:
        "{ id, label, state, canRemove, since }[] — the people on this host; `state` 'Joining', 'Active', 'On hold', 'Left', 'Deleted'; `canRemove` for one who left and kept their data here",
      newInvite: 'string — the code of the invite just made, shown until dismissInvite; empty before',
      operatorError:
        'string — why the last Sign-ups or People call failed, or that the lists could not be read, or empty. Show it with a button for refreshOperator',
      operatorBusy: 'boolean — a Sign-ups or People call is running',
    },
    actions: {
      openHost:
        "(address?): looks at the host at `address`, or at Coasys cloud when it is empty, and reads the usage. The session is opened on the first call, signed with the person's identity",
      leave:
        '(keepData: boolean, exportFirst: boolean): leaves the host. exportFirst saves everything to a file first and stops if that fails. A browser download is not proof of a saved file: after one, leave(true, true) goes on, but leave(false, true) stops and asks the person to check the file and leave without exporting. keepData false destroys the data on the host at once and cannot be undone. Resolves true once left',
      exportData:
        '(): saves everything the host keeps for the person to a gzip file they choose. Resolves true once saved, or once a browser download started (not proof the file reached disk)',
      importData:
        '(): asks for a file made by exportData and loads it into new private spaces. It joins no shared space: the notice says how many came in as private copies. Resolves true once loaded',
      setSignup: "(signup: 'anyone' | 'by_invite' | 'no_one'): sets who may join this host",
      createInvite: '(note: string): makes an invite that lasts a week; its code is in newInvite',
      revokeInvite: '(id: string): cancels an open invite',
      removePerson: '(id: string): removes a person who left and kept their data here, and that data',
      refreshOperator:
        '(): reads the policy, invites and people again, after a read failed. Changes nothing on the host',
      dismissInvite: '(): forgets the code in newInvite, once the person has copied it',
    },
  },
  workflowStore: {
    state: {
      definitions:
        '{ [name]: WorkflowDefinition } — every workflow definition read so far, as stored: what workflowDraftOpen({ definition: workflowStore.definitions[name] }) opens a saved workflow for editing from. The draft itself is the template’s own local, changed with workflowDraftApply and drawn with workflowDraftView (the requirements function catalog)',
      active:
        "{ id, workflow, label, record, title, kind, state, stateLabel, lastActivity, waiting, stalled }[] — what is going on: every record still going through a workflow a record can be started on (not at a final step), across all of them, the one with the latest activity first. A record in two workflows is two rows. `title` is what the record is called (its name, else its kind and a short id, never empty), `kind` what kind of record it is ('Task', empty until read), `lastActivity` an ISO date for a we-timestamp — when it started, or a move was last asked for or made — `waiting` how many moves are asked for and not made. `count(workflows.active)` is how many are running; take the first few with `slice` for a short list. Live, for this member's moves and anybody else's",
    },
    actions: {
      saveWorkflow:
        "(definition, isNew: boolean): writes a workflow into the space — pass workflowDefinition({ edit: local.workflowEdit }) and whether it was never saved — resolving with the workflow's name: set the page's open workflow to `result` and the edit local to null in onSuccess. Only whoever administers the space; rejects, with a toast, for a new workflow named like another, for anything workflowDraftView's problems lists, and on failure",
      deleteWorkflow:
        '(name: string): takes a workflow out of the space. Refused while any record is going through it — offer ops.core.setWorkflowArchived instead then',
    },
  },
  clockStore: {
    state: {},
    actions: {},
  },
  bundleStore: {
    state: {
      pendingInstall:
        '{ name, icon, version, author, fileName, updates, unchanged, newInVersion, adds, capabilities, blocked, modulesToTurnOn, modulesNotInBuild, recordTypes, needsSpace, bringsLook, startsSpace, display } | null — the app an install prompt is asking about, everything already in the words a person reads. `author` is what the file claims and nothing attests to it; `updates` is the version already installed, empty for a first install; `unchanged` says the file is the one the installed version came from, by content rather than version, so installing it would change nothing and the prompt asks only where to use it; `newInVersion` ({ capabilities, modules, recordTypes }) is, on an update, what this version asks for that the installed one was never agreed to — each empty when nothing is, and null on a first install or where no agreement was recorded; `needsSpace` says it has something to put into a space (record types, views, workflows or a space template), so the prompt asks where to use it (installTo) and lists spaceChoices; `bringsLook` says it has a space template, so a space can open in it; `startsSpace` says a new space can be started from it here; `display` is `ours` (every space opens in the app’s template while it is in use) or `theirs`. Host chrome only: an app must never draw the prompt vouching for it',
      installed:
        '{ id, name, icon, version, from, setUp }[] — the apps this agent has installed (`from: file`) and those built into the deployment (`from: deployment`, which cannot be removed). `setUp` says whether the spaces this agent may set up for an app have the record types and sections the app needs: `done` (all of them), `available` (offer openSetUp) or `none` (it needs nothing, or this agent may set up no space)',
      busy: 'boolean — an install, a set-up or a removal is in flight',
      spaceChoices:
        '{ id, name, avatar, chosen, done, here, kit }[] — the spaces whose rules let this agent set them up for an app (Bundle.install; admins under the presets), for the app the install prompt or the set-up picker is about; empty with neither open. A checklist: `chosen` is ticked (toggleSpace), `done` is already set up, and has something to tick only where `kit` (what of the app’s starting kit it lacks, counted) is not empty, `here` is the space on screen — ticked to start with, since that is where somebody asked from',
      setUpPicker:
        '{ id, name, icon, pack } | null — the app or community pack the set-up picker is open for. Its non-nullness is what mounts the picker; `pack` says it is a pack, which is added rather than set up',
      installTo:
        "'library' | 'space' | 'new' — where the install prompt's app goes beyond the library, which it always goes into: nowhere, into the spaces ticked in spaceChoices, or into a new space, which confirmInstall opens the create dialog for",
      makeLook:
        'boolean — whether the ticked spaces are to open in the app for everyone: its template and theme their defaults, and its views the only ones shown (the others switched off, not removed). Suggested true where nobody has used the ticked spaces yet, until setMakeLook answers',
      kitAdds:
        "string — what of the app's starting kit the ticked spaces do not have yet, counted ('6 reactions · 3 topics'), or empty when they lack nothing: records only, never its settings, rules or roles",
      addKit:
        'boolean — whether kitAdds is added to the ticked spaces too. Suggested true where nobody has used them yet, or where they are already set up for the app, until setAddKit answers',
      pickerBringsLook:
        'boolean — whether the app the prompt or the set-up picker is about brings a space template, so makeLook means something',
      marketplaceLoading:
        "string | null — what a marketplace action is doing: 'publish-marketplace', 'marketplace-install:<listing id>' for the row whose install prompt is being raised, or 'example-install:<example id>'. Compare to the row's own key so one spinner does not appear on every card",
      examples:
        "{ id, name, description, icon, labels: { archetype[], community[], mood[], density }, contents: { views[], themes[], parts[], recordTypes[] } }[] — WE's examples this deployment offers, which the library shows as Built in: whole designs (a space template with its views, themes, parts and record types) to learn from and take pieces of. `density` is 'airy', 'balanced' or 'dense'. Enough for a card; the rest is in exampleDetails",
      exampleDetails:
        "{ id, name, …everything in examples, note, credit, parts: TemplateSchema[], bundle: { templates, themes, recordTypes, … }, sample: { route, agents, records } }[] — the examples whole, empty until they have been read. Reading it is what asks for them (they are kept off the app's first load), so a list or detail page bound to it fills in a moment after it first draws. Find one with `find(weApp.bundles.exampleDetails, { id: … })`; a part's `meta.sample` rows draw it on a card (TemplateRecordPreview), and a theme's `overrides` draw anything in it (a node's `theme`)",
      socialDnaHere:
        '{ id, name, description, icon, includes, startsAs, counts, hue, origin, installed }[] — the social DNAs the space on screen can have, from the same registry as weApp.spaces.socialDna, with installed true where the space is already set up for one. Empty where the space’s rules do not let this agent set it up. What the space settings’ Social DNA card lists',
      moduleParts:
        "{ id, name, description, module: { id, name, icon }, inputs: { name, description }[], schema }[] — the parts the modules in this deployment publish, by module then name: what the editor's parts palette offers, and the library's Parts shelf beside the examples' parts. `id` is what a `$part` names (`vis.streamgraph`); `schema` is the part opened, its module's own node, to draw on a card with TemplateRecordPreview. A space needs `module` on to draw one where it is placed",
      libraryViews:
        "{ id, name, description, icon, module: { id, name, icon } | null }[] — the views this build ships: WE's own first, in the deployment's order, then each module's, with the module a space needs on to show it (null for WE's own). `id` is what a space's view list names it by. What the library's Views shelf lists",
      libraryModules:
        '{ id, name, description, icon, parts, views, perSpace }[] — the modules this app has, by name, with how many parts and views each publishes. `perSpace` is true for one a community turns on in a space’s settings, false for one that is there wherever a template asks for it. The build’s, so the same on every source: a bundle can name a module but not carry it. What the library’s Modules shelf lists',
      packs:
        "{ id, name, description, icon, group, lines: { icon, name, detail }[], steps: { icon, name, detail }[], otherwise }[] — the community packs: sets of reactions, parts people take, roles and ways to decide, to add to a space with `openSetUp(id)`. `lines` is its reactions, parts and roles; `steps` a way to decide's steps in order, with what entering each takes in words, and `otherwise` names its ways out. Adding one writes only what the space does not have, and a role it adds starts with nobody in it",
    },
    actions: {
      installFromFile:
        '(file): reads an app from a file — pass a we-file-upload’s change event detail, the token it reports for the picked file — and raises the install prompt, or a toast saying why it cannot be installed. Writes nothing',
      confirmInstall:
        '(): installs what the prompt is showing — its app, templates and theme into this agent’s library, the modules it needs turned on, and, as installTo says, into every space ticked in spaceChoices (opening them in it when makeLook) or on to the create-space dialog — and makes its app the one in use. For an app already installed it does only the part about spaces. The prompt stays up until it is done, so give its button `loading: weApp.bundles.busy`. Host chrome only',
      cancelInstall: '(): closes the install prompt without installing. Does nothing while an install is running',
      toggleSpace: '(spaceId: string): ticks or unticks one space in spaceChoices',
      setInstallTo: "(target: 'library' | 'space' | 'new'): answers where the app goes — see installTo",
      setAddKit: '(on: boolean): answers whether the app’s starting kit is added to the ticked spaces — see addKit',
      setMakeLook: '(on: boolean): answers whether the ticked spaces open in the app for everyone — see makeLook',
      useTemplateInSpace:
        '(templateId: string, spaceId: string): makes a template from this agent’s library what everybody opens that space to. The space gets its own copy, with the themes it names — and, for one an installed app brought, the rest of that app: views, record types and modules',
      useThemeInSpace:
        '(themeId: string, spaceId: string): makes a theme from this agent’s library that space’s default, as a copy in the space',
      openSetUp:
        '(bundleId: string): opens the set-up picker for an app, with the space on screen ticked when this agent may set it up',
      closeSetUp: '(): closes the set-up picker without setting anything up',
      addHere:
        '(bundleId: string): sets the space on screen up for one of socialDnaHere, in one press: what openSetUp then confirmSetUp does with only this space ticked — its record types and flows are written into the space for everybody in it (a built-in app’s sections are the space template’s, so none are copied). Judged again at the press, as confirmSetUp is. Host chrome only',
      confirmSetUp:
        '(): adds the picker’s app’s record types to every ticked space, copies its template, themes and views in, turns on the modules it uses and switches its views on — for everybody in each, and opens each in it when makeLook. Only spaces whose rules let this agent set them up are ever offered, and each is judged again at the press',
      removeBundle:
        '(bundleId: string): removes an installed app: its app, templates and theme. Never its record types, which hold the records people made with it',
      publishSpace:
        '(options?: { name?, description? }): publishes the space on screen to the marketplace as an app — what exportSpace saves to a file — under the id its name gives it, updating this agent’s own listing there. Lists as BundleListing records in the marketplace dataset. Resolves to whether it was published',
      installFromMarketplace:
        '(listingId: string): reads an app out of a BundleListing in the marketplace and raises the install prompt for it, exactly as installFromFile does for a file. Writes nothing',
      installExample:
        '(exampleId: string): raises the install prompt for an example’s design — its space template, views, themes, kinds of record and flows — exactly as installFromFile does for a file. Its sample content does not come with it. Writes nothing',
      createSpaceFrom:
        "(start: { kind: 'dna' | 'example' | 'listing', id, name?, bundleId? } | null, name, description, access, discovery, avatar?, coverImage?, location?, sharing?, server?, socialDna?: string[], hue?: number): the create-space dialog's Create. Makes a space that starts as start: an entry of weApp.spaces.socialDna, one of the examples, or a BundleListing in the Commons, each by its id there, or null for nothing; with the kits in socialDna beside it. The other arguments are weApp.spaces.createSpace's. An example or listing not installed yet raises the install prompt first, and the space is made only once it is in. Turned down, or failed, it is refused with a message saying why and nothing is made, so the dialog stays open with what was typed: read result.message in onRefused. Resolves to the new space's id. Host chrome only",
      exportSpace:
        '(): saves the space on screen as an app file someone else can install: its own template and sections, its theme, its record types, its flows, and a starter for a space like it. Not its records, members or rules of its own (a preset travels). A toast says what was left out',
    },
  },
  interpretationStore: {
    state: {
      activity:
        'InterpretationActivityView[] — every interpretation pass this agent knows about, its own and its peers’, running first then most recent. Each row carries display-ready strings: `label` is a whole clause ("Anna is waiting on the model", "Found 3 records"), `elapsed` is `m:ss` while running and empty once settled, `name`/`avatar`/`runner` identify who is running it, and `mine` says whether it is this agent’s. Only a row with `mine` carries `prompt`/`response` — a peer’s exchange is never sent live; read it from the call’s interpretation runs (`ModelRun` records under `runs`) once the pass settles — so gate a details affordance on `hasDetail`',
      runningCount:
        'number — how many passes are still in flight. What a collapsed "N interpretations running" summary counts',
      hasActivity:
        'boolean — whether there is anything to show at all. Counts settled rows too, so a bar gated on it does not vanish the instant a pass finishes and take its result with it',
      runningPasses: 'InterpretationActivityView[] — the passes still in flight, for a readout that lists them',
      settledCount: 'number — how many have finished. What a collapsed "N interpretations processed" line counts',
      capable:
        'boolean — whether this node can interpret AT ALL, as distinct from being able to and having no model configured. Answered by asking the backend rather than by testing the client library, so it is false against a node whose executor predates the interpretation stack. False means no fix exists from inside the app — say so rather than offering a control that cannot work',
    },
    actions: {
      exportInterpretationLog:
        "(callId: string): writes everything interpretation did with the call to a Markdown file and downloads it — the settings it ran under, the transcript once, every member's passes with their prompts and responses verbatim, the records written as they are stored now, and the suggestions still awaiting a decision. For handing to a person or a model investigating the interpretation. Read-only and client-side, like the transcribe module’s exportTranscript",
    },
  },
};

/**
 * The actions of `store` whose first parameter is required, read from their documented signatures —
 * `(slug: string, agent: string): …` takes arguments; `()` and `(tab?: string)` do not. An action an
 * `$invoke` calls with no `args` is called with nothing, so these are the ones the validator can say
 * are being called wrong. An action with no signature written is not listed: unknown is not a finding.
 */
export function actionsNeedingArgs(store: string): string[] {
  const actions = descriptions[store]?.actions ?? {};
  return Object.entries(actions)
    .filter(([, sig]) => {
      const match = /^\(([^,)]*)/.exec(sig.trim());
      const first = match?.[1].trim() ?? '';
      if (!first || first.startsWith('...')) return false;
      const name = first.split(/[:=]/)[0].trim();
      return !name.endsWith('?') && !/=/.test(first);
    })
    .map(([action]) => action);
}

/**
 * Generate the stores text fragment from structured data. A member with no description renders as
 * `unknown` and is added to `undescribed`, which the generator fails the build on.
 */
export function generateStoresText(entries: StoreEntry[], undescribed: string[] = []): string {
  const lines: string[] = [
    '## Stores',
    '',
    'Stores provide state (readable values) and actions (methods) for dynamic logic in schemas.',
    'Read state in an expression ({ "$": "namespace.member" }) and call actions with $invoke.',
    'For ephemeral/form state, use $localState with local.* reads and $setLocal writes instead of stores (see Prop-level Dynamic Logic & Expressions).',
    ...contractsIntro(),
  ];

  for (const entry of entries) {
    /*
      A store with no description block is still listed, with bare member names.

      Skipping it used to be the behaviour, and it hid the thing worth knowing: the store is legal in
      a schema whether or not anybody has written it up, so omitting it left the reference asserting
      — by silence — that it does not exist. `presenceStore` was in exactly that position. Thin
      documentation is a smaller problem than absent documentation that reads as absent capability.
    */
    const own = descriptions[entry.name] ?? { state: {}, actions: {} };
    // A member moved to a namespace is described where its store is, unless the namespace says more.
    const home = (key: string) => descriptions[entry.homes?.[key] ?? ''] ?? { state: {}, actions: {} };
    const desc = {
      state: new Proxy(own.state, { get: (t, key: string) => t[key] ?? home(key).state[key] }),
      actions: new Proxy(own.actions, { get: (t, key: string) => t[key] ?? home(key).actions[key] }),
    };
    const contract = CONTRACT_NAMESPACES.get(entry.name);
    const weApp = WE_APP_NAMESPACES.get(entry.name);
    // A store every member of which belongs to a contract has nothing left a template names under it.
    if (!contract && !Object.keys(entry.state).length && !entry.actions.length) continue;

    lines.push('');
    lines.push(
      contract
        ? `${entry.name} (the ${contract.id} contract, ${contract.version}):`
        : weApp
          ? `${entry.name} (WE's own ${weApp.id} contract, ${weApp.version}; needs WE):`
          : NEUTRAL_NAMESPACES.has(entry.name)
            ? `${entry.name} (every host):`
            : `${entry.name}:`,
    );

    lines.push('- State:');
    for (const key of Object.keys(entry.state)) {
      const typeDesc = desc.state[key];
      if (typeDesc === undefined) undescribed.push(`${entry.name}.${key}`);
      lines.push(`  - ${key}: ${typeDesc ?? 'unknown'}`);
    }

    lines.push('- Actions:');
    for (const key of entry.actions) {
      const sig = desc.actions[key];
      if (sig === undefined) undescribed.push(`${entry.name}.${key}()`);
      lines.push(`  - ${key}${sig ?? '(): unknown'}`);
    }
  }

  return lines.join('\n');
}

/*
  The host contracts, said before any store so a model reaches for them first.

  The intro is the part of this section every lookup carries, whichever stores it asks for, so it
  holds the contracts whole: a model choosing between two members has to see every namespace to know
  which one travels. Each namespace's own entry, listed first below, describes its members.
*/
function contractsIntro(): string[] {
  return [
    '',
    `Host contracts come first. A contract's members are written under its namespace — ${HOST_CONTRACTS.map((contract) => contract.namespace).join(', ')} — and every host providing the contract offers them under the same name: { "$": "navigation.params.id" }, { "$invoke": "viewState.openPanel", "args": [...] }. Reach for these, records ($query, record.*) and declared operations (ops.*) first. What only WE provides is under weApp.<area> — ${WE_APP_CONTRACTS.map((contract) => contract.namespace).join(', ')} — and ties a template to WE: list the area's id (we://app/<area>) in meta.requires.contracts. No template names a store (spaceStore, sessionStore, …): the validator reports one as an error and names what to write instead.`,
    `Every state member has its read status beside it, by its name with Status after it: recordTypes.declaredStatus, workflows.listStatus, weApp.devices.devicesStatus. It is { state, why? }, state being 'loading' (no answer yet), 'ready', 'stale' (an earlier answer) or 'error'. Gate an empty state on answered(status), true for any state but 'loading': { "$": "answered(workflows.listStatus) && !count(workflows.list)" }. A status is not listed under its member; there is no other "has it loaded" member.`,
    ...HOST_CONTRACTS.map(
      (contract) =>
        `- ${contract.namespace} (${contract.id} ${contract.version}): ${contract.members.map((member) => member.path.slice(contract.namespace.length + 1)).join(', ')}`,
    ),
  ];
}

/**
 * The prose block for the reference, built from the hand-authored entries — stores as they are
 * declared, before the contract members move to their namespaces.
 *
 * Kept as a default export for consumers that only want the hand-authored view; `generate.ts` calls
 * `generateStoresText` again over the *merged* entries instead, so the documented list and the list
 * the validator enforces are the same one. They used to be two — the docs showed what was written
 * down, the validator checked what the source declared — which is how a store could exist, be legal
 * in a schema, and be absent from every document describing it.
 */
export const stores = generateStoresText(storeEntries);
