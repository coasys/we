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
 * question, answered by the host contracts (`contracts/` in `@we/schema-shared`): seven versioned
 * member lists, each member keeping the group it has here. `hostContracts.test.ts` holds the
 * two together. Every other member a template reaches is under one of WE's own app contracts
 * (`weApp.<area>`, `WE_APP_HOMES` below), which a template lists to say it needs WE.
 *
 * ## As data
 *
 * Another implementation reads this table as `vectors/surface.json` in `@we/template-conformance`:
 * every member with its group and flags, the tiers, the contract homes and the operations, recorded
 * from what this file evaluates to. Change a classification here and re-record (`pnpm --filter
 * @we/template-conformance record`); the conformance tests fail until the file agrees.
 */
import { RENDERER_BINDING_NAMES } from '@we/backend-shared';
import type { PreviewLayer } from '@we/entities';
import { memberAmbient, memberKind } from '@we/module-shared';
import {
  claimGesture,
  isExpressionToken,
  LOADING,
  markReactive,
  parseExpression,
  type ReadStatus,
  READY,
  referencedPaths,
  REFUSED,
  refused as refusal,
  statusName,
} from '@we/schema-shared';

import { withPredictedReads } from '../predictedBindings';
import type { HistoryStore, UndoAsked } from '../stores/HistoryStore';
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
  'chrome-only':
    "WE's own chrome, never an app or a community's template: its panels and docks, the questions it asks you itself, a space's invite links, and what a module keeps for its own panel",
  clipboard: 'Put text on your clipboard when you ask it to',
  keys: 'See your identity and its key log, and ask to make or change it — you confirm every change yourself',
  devices:
    'See the devices that do things in your name, and ask to add or remove one — you confirm every change yourself',
  spaces: "See which spaces you're in",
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
 * What WE's own chrome gets — the sidebar, settings, the marketplace, the boot screen — and what
 * the person's own library templates are accepted at.
 *
 * Everything, because all of it is written in this repo and reviewed here. An app somebody
 * installed is not: it is drawn at {@link APP_TIER}, capped again by what they agreed to when they
 * installed it. The tiers are group lists rather than hand-written bags so that a narrower grant is
 * one more list, never a second mechanism.
 */
export const CHROME_TIER: readonly CapabilityGroup[] = [
  ...SPACE_TIER,
  'chrome-only',
  'space-admin',
  'library',
  'agent',
  'session',
  'runtime-admin',
  'editor',
  /*
    Chrome and installed apps only. Harmless in itself, but a template able to write to the
    clipboard can show one thing beside its copy button and put another there — what you paste into
    a terminal is not what you read. A community's template is the one whose author nobody vetted,
    so it waits until somebody decides it should have it. An installed app reaches it only where
    the person agreed to it at install, where it is named.
  */
  'clipboard',
  /*
    Chrome and installed apps only, and decided so: a space template learns nothing of who a person
    is beyond their profile — not their identifier, not their devices, not that a key log exists.

    An installed app may ask for a change as WE's own Settings can, since an app that brings its own
    first-run screen has to be able to make an identity. The guard is the change itself: the backend
    asks the person wherever it keeps the master key and shows what will be signed, and nothing is
    signed without them.
  */
  'keys',
  'devices',
  /*
    Chrome and installed apps only, an app only where the person agreed at install — and the rule it
    keeps is that a space template sees only the space it is in. The list of spaces a person holds is
    a fact about them across every community: a community's template that could read it could learn
    that a member also belongs to other, private spaces, and write that into its own records on a
    press. WE's built-in sections that mark which listed spaces you have joined (Cards, the Globe) and
    the Default template's home page hold it as WE's own; a copy of one does not, and asks.
  */
  'spaces',
];

/**
 * The most an installed app can be granted, for the app it draws around every space and for its
 * pages. WE's chrome less the three groups no app needs and no stranger should hold:
 *
 * - `runtime-admin`: trusting another agent, importing a database, restarting the network, the AI
 *   endpoint and its key. The backend's own administration, which is WE's Settings page and nobody
 *   else's.
 * - `editor`: driving the editing surface. The entry points a template needs (fork, start fresh,
 *   edit) are `appearance`; the rest is the editor's own working state.
 * - `chrome-only`: what only WE's own chrome holds — the docks' geometry and their drags, the host's
 *   questions (which screen to share, whether to go ahead with a delete), a space's invite links, and
 *   every member a module keeps private for its own panel. The host draws all of it with its own bag, around and inside
 *   whatever app is in use, so an app needs none of it; and an app that could read the delete
 *   prompt's state or call its answer could answer its own question. What an app's chrome does need
 *   of the host's — its views, the space's settings, the dialogs for a new space, the module
 *   launchers — is the `shell` contract, in `navigation`.
 *
 * A ceiling, not a grant: an app is drawn with this cut down to the groups the person agreed to when
 * they installed it (`bundles/appTier.ts`), so an app that changes after the install asks again
 * rather than inherits. The bag it is drawn with enforces gestures and puts the host's confirmation
 * in front of every destructive action, as a space template's does — an app is a stranger's work.
 *
 * WE's own pieces an app places (`host.sidebar`, `host.signIn.form`) are still drawn with the chrome
 * bag: grants follow authorship, so the sign-in form an app places keeps its AI setup step though
 * the app around it could not name one member of it.
 */
export const APP_TIER: readonly CapabilityGroup[] = CHROME_TIER.filter(
  (group) => group !== 'runtime-admin' && group !== 'editor' && group !== 'chrome-only',
);

/**
 * What an installed app's sign-in screen gets, whoever installed it.
 *
 * Fixed rather than taken from consent, because consent cannot be read yet: what somebody agreed to
 * is kept in their own settings, which open only once they have signed in, and the screen is chosen
 * per device before anybody has. So it is the least a sign-in screen needs — who is signing in and
 * how (`session`), the app's own name and mark (`appearance`), and the way to a page (`navigation`).
 * The form at its centre is WE's own part, drawn with the chrome bag.
 */
export const PRE_SIGN_IN_TIER: readonly CapabilityGroup[] = ['session', 'appearance', 'navigation'];

/**
 * What a bundle's screens for before a session get (`Bundle.base`), whoever wrote them.
 *
 * Fixed, as {@link PRE_SIGN_IN_TIER} is and for its reason: they are drawn before anybody has signed
 * in. `APP_TIER` assumes a session and grants far more than such a screen should have (a space's
 * administration, the library). So it is the sign-in screen's three, and the two these screens are
 * for: the identity's recovery words and custody (`keys`), and the identity's devices (`devices`).
 * `bundles/judgeBundle.ts` judges a base against it and the base host draws it with it.
 */
export const BASE_TIER: readonly CapabilityGroup[] = [...PRE_SIGN_IN_TIER, 'keys', 'devices'];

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
   * optional argument — `setModuleVisible(id, visible, spaceUuid?)`,
   * `setMyModuleSetting(group, key, value, spaceUuid?)` — omitted meaning "the space on screen". That default is exactly right for a template and the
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
   * The first argument is a chat-open request (`shell.openChat`, `chatStore.openChat` in WE), rewritten before the store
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
  /**
   * Joins a space by the link its first argument is, which the host asks the person about first, in
   * its own prompt (`BuildBagOptions.onJoin`), wherever a stranger's template calls it. Joining
   * shares who the person is with the space's members, so it is theirs to agree to, never a
   * template's: a declined join changes nothing and answers as a refusal.
   */
  joinPrompt?: true;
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
    // The current step described as data, and the answer to it: the steps depth of sign-in. Its
    // values never hold a password, which the host reads from its own field.
    signIn: state('session'),
    submitSignIn: action('session'),
    provideSignInSteps: WIRING,
    bootError: state('session'),
    passwordError: state('session'),
    loginError: state('session'),
    loginLoading: state('session'),
    createAgentError: WIRING,
    createAgentLoading: state('session'),
    // The person signed in. Templates read the neutral host value `me`, which every host provides.
    me: WIRING,
    ownDids: state('identity'),
    host: state('session'),
    hostAccount: state('session'),
    isGuest: state('session'),
    /*
      The "Add credits to start" screen's state, and the request it makes. `chrome-only`, like the other
      host questions: the screen is the host's own, in the prompt layer, and an app that could call
      `topUp` could change which wallet a person's payments are asked of.
    */
    creditGate: state('chrome-only'),
    topUp: action('chrome-only'),
    dismissCreditGate: action('chrome-only'),
    /*
      What Settings shows and asks of a hosted session. They hold no money: `addCredits` only opens the
      host's own screen above, where the wallet and the amount are, so an app can show the balance and
      the button and still cannot ask for a payment.
    */
    hosted: state('session'),
    billing: state('session'),
    addCredits: action('session'),
    changeHost: action('session'),
    // Host code only: the load after unlock waits on it, and a store's catch asks it.
    whenCreditsAllow: WIRING,
    creditRefusal: WIRING,
    identityCapabilities: state('session'),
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
    finishSetup: WIRING,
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
    agentSession: WIRING,
    lifecycle: WIRING,
    backendPorts: WIRING,
    onSignOutStart: WIRING,
    ephemeralPort: WIRING,
    refreshMe: WIRING,
    // The read `me` came from, which the identity store draws; a template reads who it is through
    // `identity`, and the key log only through the identity store, at the chrome tier.
    identityStatus: WIRING,
    identityStatusError: WIRING,
    markReady: WIRING,
    onSessionUnlocked: WIRING,
  },

  accountStore: {
    canManageAccounts: state('session'),
    accounts: state('session'),
    activeAccount: state('session'),
    accountsLoaded: WIRING,
    isFirstRun: state('session'),
    busy: state('session'),
    switchingTo: WIRING,
    creating: WIRING,
    error: state('session'),
    pendingRemoval: state('session'),
    refresh: WIRING,
    createAccount: action('session'),
    switchAccount: action('session'),
    removeAccount: WIRING,
    requestRemoval: ambient('session'),
    cancelRemoval: ambient('session'),
    confirmRemoval: destructive('session'),

    // Called by ProfileStore to mirror the profile onto the locked sign-in screen.
    syncDisplay: WIRING,
  },

  runtimeStore: {
    canManageHosting: state('runtime-admin'),
    hostingEnabled: state('runtime-admin'),
    // The wizard's position and what it says: step, per-step errors, busy, the progress line and
    // the node's refusal to turn hosting on (blockReason/blockDetails/blockRemedy).
    hostingWizard: state('runtime-admin'),
    hostingSetEnabled: action('runtime-admin'),
    hostingWizardContinue: action('runtime-admin'),
    hostingWizardEdit: action('runtime-admin'),
    // The node's HTTPS/WSS listener and SMTP account: fields, status, error, busy, restartPending,
    // and `can` — what this host offers of configure/chooseFile/saveSmtpPassword/restart.
    hostingServer: state('runtime-admin'),
    hostingServerSet: action('runtime-admin'),
    hostingChooseServerFile: action('runtime-admin'),
    hostingSaveServerSettings: action('runtime-admin'),
    hostingRestartServer: action('runtime-admin'),
    hostingCopyAgentInstructions: action('runtime-admin'),
    // The "copied" tick is the template's own UI state; kept for the host and tests.
    hostingAgentInstructionsCopied: WIRING,
    // The public address check: publicUrl, status, verified, private, outcome.
    hostingReachability: state('runtime-admin'),
    hostingPublicUrlChanged: action('runtime-admin'),
    hostingVerifyReachability: action('runtime-admin'),
    hostingRecheckReachability: action('runtime-admin'),
    // Compatibility accessors for the host/tests; templates use hostingWizard.stepErrors.
    hostingError: WIRING,
    hostingErrorStep: WIRING,
    hostingSnapshot: state('runtime-admin'),
    hostingTerms: state('runtime-admin'),
    // The hosting-index account: { email, stage }.
    hostingAccount: state('runtime-admin'),
    hostingFreeAccess: state('runtime-admin'),
    hostingLedger: state('runtime-admin'),
    // The rate editor: { rows, unmetered, unsaved }; the raw saved table stays wiring.
    hostingRates: state('runtime-admin'),
    hostingRawRates: WIRING,
    hostingUsers: state('runtime-admin'),
    hostingSignup: action('runtime-admin'),
    hostingLogin: action('runtime-admin'),
    hostingVerify: action('runtime-admin'),
    hostingResend: action('runtime-admin'),
    hostingSignOut: action('runtime-admin'),
    hostingSetFreeAccess: action('runtime-admin'),
    hostingSetRate: action('runtime-admin'),
    // The store loads on entry and after each action; a template never triggers a reload.
    hostingLoadWallet: WIRING,
    hostingLoad: WIRING,
    // Spending the community's install and removing the host are WE's own questions: chrome only.
    hostingDelete: destructive('chrome-only'),
    hostingJoin: destructive('chrome-only'),
    hostingEarnings: state('runtime-admin'),
    // `navigation`, not `runtime-admin`: it decides what an app's rail holds (host mode's pages in
    // place of the spaces), and an app a deployment builds in is drawn at `APP_TIER`, which has no
    // `runtime-admin`. Whether this node hosts is no administration of it.
    hostMode: state('navigation'),
    // `navigation` for the same reason: the rail marks free or paid hosting and drops Prices and
    // Wallet while hosting is free.
    hostFree: state('navigation'),
    hostingReadEnabled: WIRING,
    // Read as the host view's first-page choice comes, never by name.
    hostingEnabledFromSettings: WIRING,
    hostingPayoutSupported: state('runtime-admin'),
    hostingPayout: state('runtime-admin'),
    hostingPayoutLoad: WIRING,
    hostingPayoutSetAddress: action('runtime-admin'),
    hostingPayoutSetEnabled: action('runtime-admin'),
    hostingPayoutSetSchedule: action('runtime-admin'),
    // Sends the node's money: confirmed in the page before it is invoked.
    hostingPayoutNow: destructive('runtime-admin'),
    hostingDashboard: state('runtime-admin'),
    hostingTransferReview: state('runtime-admin'),
    hostingTransferRecipient: state('runtime-admin'),
    hostingSaveSuggestedRates: action('runtime-admin'),
    hostingReviewTransfer: action('runtime-admin'),
    hostingCancelTransfer: action('runtime-admin'),
    hostingConfirmTransfer: destructive('runtime-admin'),
    hostingUserRows: state('runtime-admin'),
    hostingUsersRead: state('runtime-admin'),
    hostingUsersSummary: state('runtime-admin'),
    hostingWalletView: state('runtime-admin'),
    hostingPayoutAddress: state('runtime-admin'),
    hostingSetUserFreeAccess: action('runtime-admin'),
    hostingSetUserCredits: action('runtime-admin'),
    hostingSetPayoutAddress: action('runtime-admin'),
    canAdminister: WIRING,
    canManageTrust: state('runtime-admin'),
    canManageNetwork: state('runtime-admin'),
    canRestartNetwork: state('runtime-admin'),
    canManageApps: state('runtime-admin'),
    canManageLanguages: state('runtime-admin'),
    canConfigureExecutor: state('runtime-admin'),
    executorOnServer: state('runtime-admin'),
    unsupportedCapabilities: state('runtime-admin'),
    languages: state('runtime-admin'),
    trustedAgents: state('runtime-admin'),
    authorizedApps: state('runtime-admin'),
    networkMetrics: state('runtime-admin'),
    peerInfos: state('runtime-admin'),
    peerInfosReadable: state('runtime-admin'),
    pending: state('runtime-admin'),
    loading: WIRING,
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
    executorLogError: state('runtime-admin'),
    canManageExecutorLogs: state('runtime-admin'),
    canSetExecutorLogFilter: state('runtime-admin'),
    executorLogFilterStatus: state('runtime-admin'),
    executorLogFilterError: state('runtime-admin'),
    canRestartExecutor: state('runtime-admin'),
    canUpgradeRecords: state('runtime-admin'),
    recordUpgrades: state('runtime-admin'),
    recordUpgradeStatus: state('runtime-admin'),
    pendingConsent: state('runtime-admin'),
    consentSecret: state('runtime-admin'),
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
    setExecutorLogVisible: ambient('runtime-admin'),
    loadExecutorLogFilter: ambient('runtime-admin'),
    openExecutorLogFolder: action('runtime-admin'),
    exportExecutorLogs: action('runtime-admin'),
    setLogPreset: action('runtime-admin'),
    revertExecutorLogFilter: action('runtime-admin'),
    checkRecordUpgrades: action('runtime-admin'),
    upgradeRecords: destructive('runtime-admin'),
    approveConsent: destructive('runtime-admin'),
    denyConsent: action('runtime-admin'),
    dismissConsentSecret: ambient('runtime-admin'),
  },

  /*
    The models the backend can use and the servers they run on: `runtime-admin` as the rest of the
    backend's administration is, since nothing grants the two apart. A store of its own for its own
    error line, not for a grant of its own.
  */
  modelAdminStore: {
    canManageAi: state('runtime-admin'),
    canConfigureAi: state('runtime-admin'),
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
    pending: state('runtime-admin'),
    loading: WIRING,
    error: state('runtime-admin'),
  },

  datasetStore: {
    // Every dataset held, so every space: `spaces`, as `shell.spaces` is.
    datasets: state('spaces'),
    // The person's spaces in their order, system datasets left out: what a read across every space
    // names as its `dataset` (`weApp.spaces.orderedDatasets`).
    orderedDatasets: state('spaces'),
    /*
      The shell's own row for the space on screen, with its `id`: `weApp.spaces.currentDataset`. Not
      the host value `currentDataset` every template has, which is the backend's own handle and opaque
      (only its presence means anything), so a template never reads a field off that.
    */
    currentDataset: state('content'),
    currentDatasetUri: WIRING,
    currentDatasetEntities: state('content'),
    currentDatasetEntitiesLoaded: WIRING,
    // Read by the host, to decide what stands at a space's address — see `spaceStore.spaceGate`.
    isWeSpace: WIRING,
    datasetsLoaded: WIRING,
    // The person's own datasets among those held, worked out from the list: `spaces` as it is.
    systemDatasetUuids: state('spaces'),
    globalSpaceConfigured: state('navigation'),
    // The global space's id, for the space gate's join part to word itself by — WE's own chrome.
    globalSpaceId: state('space-admin'),
    marketplaceConfigured: state('navigation'),
    marketplaceId: state('navigation'),
    // Whether the person holds the marketplace: a fact about what they hold.
    marketplaceJoined: state('spaces'),
    switchDataset: WIRING,
    reorderDatasets: WIRING,
    removeDataset: WIRING,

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
    // Read as its members' status (`STATUS_OF`), never by name.
    ownProfileLoaded: WIRING,
    fetchProfile: WIRING,
    pendingAvatar: state('agent'),
    setPendingAvatar: action('agent'),
    // 'agent' rather than 'identity': needsName reports something about the viewer's own account
    // and its two actions write to it, which is the agent group's whole distinction from reading
    // the directory. A template that merely paints has no business asking whether you are unnamed.
    needsName: state('agent'),
    saveNameFromPrompt: action('agent'),
    dismissNamePrompt: action('agent'),
    updateOwnProfile: action('agent'),
    setOwnProfileImage: action('agent'),
    updateOwnLocation: action('agent'),
    completeAccountSetup: action('session'),
  },

  spaceStore: {
    // ── content ──
    currentSpace: state('content'),
    memberDids: state('identity'),
    // The host's own join of the two below; a template joins them itself.
    members: WIRING,
    readMarkers: state('content'),
    // This person's own note of what they read, so it may run unasked: opening a thread is reading it.
    markRead: ambient('content'),
    // The space's vocabulary, which templates read as the `vocabulary` contract.
    taskStates: state('content'),
    offeredTaskStates: state('content'),
    taskFlow: state('content'),
    // Read as its members' status (`STATUS_OF`), never by name.
    vocabularyLoaded: WIRING,
    firstScreenOpen: state('content'),
    // The host's own read. A template asks for the space's `SpaceLandmark` records with a query.
    landmarks: WIRING,
    landmarksLoaded: WIRING,
    /*
      Who is on what. Reading the kinds is `content` for the reason reading states is. The writes are
      operations: your own part `ops.core.setOwnInvolvement` (or `ops.core.respond` for an answer),
      somebody else's `ops.core.setInvolvement`, which the host confirms since it can take away a part
      another member gave. The operations refuse one member answering for another themselves.
    */
    involvementKinds: state('content'),
    offeredInvolvementKinds: state('content'),
    /*
      The order a record's reactions were settled into on a press, which the space holds until the
      address changes: what a template passes to `signalTypesByUse`. Holding one is view state.
    */
    reactionOrders: state('view-state'),
    holdReactionOrder: ambient('view-state'),
    mutedDids: state('content'),
    mutedAgents: WIRING,
    setAgentMuted: WIRING,
    /*
      Extraction's hook, and host wiring rather than a template's business: a template that wants a
      board invokes `ops.core.openBoardFor` or `ops.core.makeSpaceBoard`, which somebody asked for.
      This one *decides* — it consults whether the collection holds a task and creates the board and
      its columns without being asked — which is right for a pass that just wrote work and wrong for a
      schema rendering a page.
    */
    ensureBoardFor: WIRING,
    archivedWorkflows: WIRING,
    // What `canAt()` is lent through the host, never a template's to read.
    taskAgreement: WIRING,
    // Laid over every read a template makes by the host (`runStates.ts`); a template reads the result.
    runStates: WIRING,
    /*
      The vocabularies a community names — its states, its kinds of involvement, its reactions — and
      the space's settings are written by their operations (`ops.core.createTaskState`,
      `ops.core.updateSpaceMeta` …), whoever invokes them: the host's work around each is registered
      against the operation, so nothing here fronts one.
    */

    // ── navigation ──
    // The person's list of spaces, in their order: `shell.spaces` to a template, granted as `spaces`.
    spaces: state('spaces'),
    /*
      How each space is reached from outside — its invite and guest links, and a share in flight. Off
      the rows of `spaces` and in no contract, and granted with `chrome-only`, the one group WE's own
      chrome holds and no installed app does (see `APP_TIER`): Settings shows a space's links, and an
      app drawing a list of spaces is never handed the link into every one of them. `space-admin`
      would not do it, since an app may be granted that.
    */
    spaceInvites: state('chrome-only'),
    /*
      What WE's settings page draws for each held space beyond its row — its modules and sections and
      this agent's overrides — by the row's id, as `spaceInvites` is: off the rows, which carry exactly
      `shell.spaces`'s fields, and in no contract.
    */
    spaceFeatures: state('chrome-only'),
    /*
      How sync of each space is going, and the Status section of one: what Settings draws. The status
      and its log carry the space's internal sync figures, and the watch starts reads of the backend,
      so they stay with WE's own chrome, beside `spaceInvites`.
    */
    spaceSync: state('chrome-only'),
    spaceStatus: state('chrome-only'),
    spaceLog: state('chrome-only'),
    // Called as the Status section appears and goes, with no press: it only starts and stops reads.
    watchSpaceStatus: ambient('chrome-only'),
    unwatchSpaceStatus: ambient('chrome-only'),
    setSpaceLogLevel: action('chrome-only'),
    followSpaceLog: action('chrome-only'),
    copySpaceLog: action('chrome-only'),
    // The person's own order of their spaces: `shell.reorderSpaces`, beside the list it orders.
    reorderSpaces: action('spaces'),
    // Every Space record held, which the host's parts read; a template reads `shell.spaces`.
    mySpaces: WIRING,
    personalSpaces: WIRING,
    /*
      What stands at a space's address while the space cannot be drawn, and what a join in flight has
      come to. WE's own chrome reads them — the gate's parts and the join dialog — and an app that
      redraws the gate; a space template never sees them, since it is never mounted while the gate is
      up. `routeSpaceUnjoined` is the host's input to `spaceGate`.
    */
    routeSpaceUnjoined: WIRING,
    spaceGate: state('space-admin'),
    spacePath: state('navigation'),
    joiningSpace: state('space-admin'),
    joinSlow: state('space-admin'),
    joinError: state('space-admin'),
    /*
      A template's ask to join, which the host puts to the person in its own prompt before anything
      happens — the defence a template able to join on somebody's behalf needs, since joining tells a
      stranger's space who they are. `navigation.joinSpace` to a template.
    */
    joinSpace: { ...action('navigation'), joinPrompt: true },
    navigateToSpace: ambient('navigation'),
    openRecordRef: ambient('navigation'),
    /*
      A space's invite links onto the clipboard, for any space by its id: `chrome-only`, beside
      `spaceInvites`. Held by every space template, they would let a community's template put the
      invite link of another of the person's spaces on their clipboard — round both the invite-link
      rule and the clipboard rule. Only Settings offers them.
    */
    copyShareLink: action('chrome-only'),
    copyGuestLink: action('chrome-only'),
    activeModules: state('navigation'),
    moduleLaunchers: state('navigation'),
    launchModule: action('navigation'),
    /*
      The space's sections. What a template reads is the nav projection over them, `navigation.viewNav`
      — the lowest tier any shell needs, and deliberately so: a shell's whole job includes drawing its
      nav strip. The sections themselves and every view that could render here are the host's
      route-building inputs, read by the host alone. The ids each section's route body is gated on are
      not: the host writes the gate into the routes it builds (`expandViewRoutes`'s `activeIds`, and
      the "no sections" page), and those are evaluated against the template's own bag. No template
      names it, but every template with sections reads it there.
    */
    spaceViews: WIRING,
    viewNav: state('navigation'),
    routableViews: WIRING,
    enabledViewIds: state('navigation'),
    /*
      A space template's view slots, with the views that fit each and the community's choice: what a
      switcher beside a slot lists, and what the space's settings offer. Read at the same tier as the
      nav, for the same reason — choosing what a part of the space shows is navigating it. The pool
      the host expands slots with is its own.
    */
    viewSlots: state('navigation'),
    slotViewPool: WIRING,
    requiredModules: WIRING,

    // ── space-admin ──
    // The space record's own defaults, which a template reads as `spaceSettings.currentSpace`.
    spaceDefaultTemplateId: WIRING,
    spaceDefaultThemeId: WIRING,
    creatingSpace: WIRING,
    // What setting up another app's dataset as a WE space starts from — the space gate's part.
    foreignSpacePrefill: state('space-admin'),
    sharingOptions: state('space-admin'),
    defaultSharing: state('space-admin'),
    socialDna: state('space-admin'),
    defaultSocialDna: state('space-admin'),
    enabledModules: WIRING,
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
      One conversation's own answer to whether it is interpreted, read and written by the
      interpretation store for the conversation on screen; no template names it.
    */
    autoInterpretFor: WIRING,
    canSetInterpretationFor: WIRING,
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
    moduleInstallSettings: state('space-admin'),
    createSpace: action('space-admin'),
    shareSpace: action('space-admin'),
    initializeAsWeSpace: action('space-admin'),
    // Host code only, given a kit the host read from an app it installed.
    missingFromKit: WIRING,
    addKit: WIRING,
    removeSpace: destructive('space-admin'),
    /*
      The host's half of setting the space's picture: what the record stores for the one chosen.
      Writes nothing — `ops.core.setSpaceImage` does, pinned to the space on screen as every
      operation a space template holds is.
    */
    prepareSpaceImage: action('space-settings'),
    setAutoInterpretFor: WIRING,
    /*
      Writing this agent's own answer to a setting here. `hereOnly` for the reason every write naming
      a space by a trailing id has it: a template that could pass one could reach a space it is not
      rendering. Three arguments before the id — the group, the key and the value; omitting the value
      clears the level rather than writing a falsy one. The community's answer is
      `ops.core.setSpaceModuleSetting`.
    */
    setMyModuleSetting: hereOnly('space-settings', 3),
    // Personal and global, so there is no space id to withhold in the first place.
    setAgentModuleSetting: action('space-settings'),
    /*
      Which sections a space has, and in what order, for host code naming the space by its dataset
      id — a new space's, an app's install. A template invokes `ops.core.setViewEnabled` and
      `ops.core.reorderViews`, which do the same, host work included.

      The settings *list* — every section with both layers' answers — travels on each `spaces`
      row rather than being a member of its own, exactly as `modules` does: the page configures the
      space you clicked, which is usually not the one you are standing in.
    */
    setViewEnabled: WIRING,
    reorderViews: WIRING,
    // Setting a space up for an app: its modules turned on, and what everybody opens the space to.
    enableModules: WIRING,
    noteBundle: WIRING,
    setSpaceLook: WIRING,

    // ── agent: this agent's own preferences, private to them ──
    installedModules: WIRING,
    setModuleInstalled: action('agent'),
    setModuleVisible: hereOnly('space-settings', 2),
    /** Hiding a section for yourself. Private, and never removes it for anybody else. */
    setViewVisible: hereOnly('space-settings', 2),

    loadSpaces: WIRING,
    prepareSpaceAt: WIRING,
  },

  /*
    Who administers a space, its roles and its rules. The roles and the policy are the space's own
    settings, which every template deciding what to offer reads; naming roles and granting them is
    the same tier as renaming the space. They act on the space on screen and take no space id, so
    there is nothing to truncate.
  */
  policyStore: {
    // Asked for a space by its id, which a template could aim anywhere: the host's own read.
    canAdministerSpace: WIRING,
    canAdministerCurrentSpace: state('navigation'),
    // Whose app does the space's shared work, not what anybody may do.
    administersCurrentSpace: WIRING,
    governance: WIRING,
    // Asked for a space by its id, which a template could aim anywhere; templates have `can()`.
    may: WIRING,
    mayOffer: WIRING,
    // The host's own view of the roles; a template queries the `Role`, `RoleGrant` and `RoleRevocation` records.
    roles: WIRING,
    myRoles: WIRING,
    rolesLoaded: WIRING,
    // What the space's policy allows — read by any template deciding what to offer, through `can()`.
    policy: state('content'),
    createRole: action('space-settings'),
    updateRole: WIRING,
    grantRole: action('space-settings'),
    revokeRole: action('space-settings'),
    setPolicyPreset: action('space-settings'),
    // Whole rules, written by the assistant through the host. A template sets one rule at a time.
    setPolicy: WIRING,
    setPolicyRule: action('space-settings'),
    removePolicyRule: action('space-settings'),
    // Which roles fill each app's slots: a space setting, read and changed on its People page.
    wirings: state('space-settings'),
    // Written as a space is set up for an app, by the bundle store.
    wireApp: WIRING,
    rewire: action('space-settings'),
  },

  shapeStore: {
    // ── the models this space carries, and both editing surfaces over them ──
    // All 'space-settings': defining what a "Sighting" is in this community is the same act as
    // renaming the space — the community shaping its own container, pinned to the space on screen.
    spaceDefined: state('space-settings'),
    // Read as its members' status (`STATUS_OF`), never by name.
    shapesLoaded: WIRING,
    draft: state('space-settings'),
    editingId: state('space-settings'),
    draftErrors: state('space-settings'),
    savingDraft: state('space-settings'),
    aiAvailable: state('space-settings'),
    generating: state('space-settings'),
    hintableTypes: state('space-settings'),
    // Answers for a dataset that is not on screen — host plumbing, not a template's to aim.
    interpretationCandidatesFor: WIRING,
    provideInterpretationEnroller: WIRING,
    relationshipTargets: state('space-settings'),
    draftNameMember: state('space-settings'),
    draftStage: state('space-settings'),
    hintEditor: state('space-settings'),
    hintBusy: state('space-settings'),
    openRecordTypeEditor: ambient('space-settings'),
    cancelWizard: ambient('space-settings'),
    setDraftField: ambient('space-settings'),
    setDraftLabel: ambient('space-settings'),
    startDraft: ambient('space-settings'),
    startDraftFrom: ambient('space-settings'),
    addField: ambient('space-settings'),
    setIdentityMember: ambient('space-settings'),
    setNameMember: ambient('space-settings'),
    setInterpretable: ambient('space-settings'),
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
    replaceDraft: WIRING,
    generateShapeDraft: WIRING,
    generateFields: action('space-settings'),
    generateIntent: state('space-settings'),
    requestGenerateFields: action('space-settings'),
    confirmReplaceFields: state('space-settings'),
    cancelReplaceFields: ambient('space-settings'),
    saveShapeDraft: action('space-settings'),
    addRecordTypes: WIRING,
    // The assistant's `define_model`: an agent's call, made through the host, never a template's.
    defineModel: WIRING,
    extendModel: WIRING,
    // Destructive in the "expensive to reverse" sense: the record goes, and although data and SDNA
    // remain, re-creating the model needs its definition re-authored.
    deleteRecordType: destructive('space-settings'),
    openRecordTypeHints: ambient('space-settings'),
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
    // in the tier every template can reach, beside `ops.core.createPost`.
    // The space's kinds of record, which templates read as the `entities` contract.
    creatable: state('content'),
    kinds: state('content'),
    displays: state('content'),
    declared: state('content'),
    spaceDefined: state('content'),
    hintable: state('content'),
    interpretable: state('content'),
    // Read as its members' status (`STATUS_OF`), never by name.
    entitiesLoaded: WIRING,
    // SpaceStore fills this on the way past, with the lists a community owns — see `vocabulary` on
    // a property declaration. Wiring between two stores, never something a template names.
    provideVocabularies: WIRING,
    provideSpaceRecord: WIRING,
    provideContentHomes: WIRING,
    // What the canvas's own reads lay a previewed look over (`GraphHost`); never a template's to read.
    canvasPreviews: WIRING,
    createCardOnCanvas: action('content'),
    /*
      Undo over a canvas read as a tree, whose drops are still this store's. Not destructive: every
      entry it replays is itself an ordinary `content` write that was already granted when it was
      made. Everything else on a canvas is undone through the `history` contract.
    */
    undoCanvas: action('content'),
    redoCanvas: action('content'),
    canvasHistory: WIRING,
    linkToSpaceCanvas: action('content'),
    linkCallToSpaceCanvas: action('content'),
    anchorOnCanvas: action('content'),
    rerouteOnCanvas: action('content'),
    retargetOnCanvas: action('content'),
    arrangeOnTree: action('content'),
    // The rest of a type's presentation in the space's key, written as the colour beside it is.
    setSpaceTypePresentation: WIRING,
    dropOnCanvas: action('content'),
    // Writes posts into the space on screen and nowhere else; what it reads from elsewhere is only
    // what this agent already holds. A space's template offering a drop target is the product.
    bringIn: action('content'),
    // The host's work around `core.editRecord`, registered by `wireHost`; never a template's to read.
    hostSteps: WIRING,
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
    allThemes: WIRING,
    currentThemeId: state('view-state'),
    currentTheme: state('view-state'),
    defaultThemeId: WIRING,
    themeManagementList: state('library'),
    // The draft the editing session hands this store to wear — the session's, not a template's.
    previewTheme: WIRING,
    operationLoading: state('appearance'),
    themeScope: WIRING,
    themeScopePreference: WIRING,
    themeScopeGlobal: state('view-state'),
    themeScopePreviewing: state('editor'),
    // Boot timing, not a preference a template should be reading — see ThemeStore.
    templateThemePending: WIRING,
    useTemplateTheme: state('view-state'),
    activeTemplateTheme: WIRING,
    setCurrentTheme: action('appearance'),
    setDefaultTheme: action('library'),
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
    setThemeMode: action('agent'),
    setDisplayPreference: action('agent'),
    setThemeInstalled: action('library'),
    previewThemeScope: WIRING,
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
    // Forking a theme from any list of themes — a space's own included. A fork only opens the host's
    // naming dialog: the theme is made by a press there, never by the template asking. Editing one is
    // the editor's (`shell.enterThemeEditing`).
    themeFork: state('appearance'),
    startThemeFork: ambient('appearance'),
    cancelThemeFork: ambient('appearance'),
    // What the naming dialog's press calls: a write into the agent's library or the space on screen,
    // in the tier the dialog is drawn with.
    createTheme: action('editor'),
    deleteTheme: destructive('library'),
    installFromMarketplace: action('library'),
    writeLibraryTheme: WIRING,
    copyThemeToSpace: WIRING,
    // Into the space rather than into your account, which is why it sits a tier below its neighbour.
    installToSpace: action('space-settings'),
    deleteMarketplaceTheme: destructive('library'),
    publishToMarketplace: WIRING,
    publishToSpace: WIRING,

    replaceTheme: WIRING,
    // Host wiring, deliberately. A template's channel for a named theme is the declarative
    // `theme: { themeName }` prop, which the renderer stamps and this store then satisfies. Exposing
    // the injector itself would let a template pull any installed theme's stylesheet into the
    // document whenever it liked, which is the surface the declarative form exists to bound.
    requestNamedThemes: WIRING,
  },

  templateStore: {
    spaceTemplates: state('appearance'),
    builtInTemplates: state('appearance'),
    myTemplates: state('library'),
    allTemplates: WIRING,
    templateManagementList: state('library'),
    refusedTemplates: state('library'),
    switcherGroups: state('appearance'),
    // Beside `switcherGroups` rather than with `currentTemplate`: it is the switcher's spelling of
    // the current id, meaningless to anything not rendering those rows.
    currentSwitcherId: state('appearance'),
    currentTemplate: state('view-state'),
    loading: WIRING,
    defaultTemplateId: WIRING,
    appTemplateId: state('library'),
    appTemplateOptions: state('library'),
    // Appearance, so every template can name the app it is in — WE's own, or a bundle's brand.
    brand: state('appearance'),
    appTemplate: WIRING,
    // The groups the app in use is drawn with, its own sign-in screen, space gate, space panel and
    // create-space dialog: read by the host as it builds the bags, never by a template.
    appGrants: WIRING,
    grantsOf: WIRING,
    appBootScreen: WIRING,
    appSpaceGate: WIRING,
    appSpacePanel: WIRING,
    appCreateSpace: WIRING,
    // The overlay opens a bundle's page through this; a template opens one with `openView`.
    bundlePage: WIRING,
    operationLoading: state('appearance'),
    switchTemplate: action('appearance'),
    deleteTemplate: destructive('library'),
    writeLibraryTemplates: WIRING,
    writeSpaceTemplates: WIRING,
    forkIntoSpace: WIRING,
    deleteRefusedTemplate: destructive('library'),
    installTemplate: WIRING,
    uninstallTemplate: WIRING,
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
    saveTemplate: WIRING,
    saveTemplateAs: WIRING,
    publishToSpace: WIRING,
    deleteMarketplaceTemplate: destructive('library'),
    publishToMarketplace: WIRING,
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
    // The log of a view's saves, for the editor's History list. It resolves with a promise.
    versionsOf: WIRING,
    openDraft: WIRING,
    updateDraft: WIRING,
    closeDraft: WIRING,
    draftOf: WIRING,
    // Install or uninstall by id, which is what the settings list's switch calls. `library`, like
    // the two actions it delegates to — marking it wiring left that switch inert.
    toggleInstalled: action('library'),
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
    page: WIRING,
    segments: state('view-state'),
    templateSegments: state('view-state'),
    params: state('view-state'),
    navigate: ambient('navigation'),
    setParam: ambient('view-state'),
    back: ambient('navigation'),

    setNavigateFunction: WIRING,
    setCurrentPath: WIRING,
    setKeptParams: WIRING,
  },

  shellStore: {
    /*
      The views above everything, which a template reaches as the `shell` contract. Opening one is not
      ambient: a view covers the page, and a template that opened one on load would take the screen
      from whoever was reading it. Closing takes nothing away, so it may run unasked.
    */
    activeView: state('navigation'),
    openView: action('navigation'),
    closeView: ambient('navigation'),
    // Which ids are the app's own pages, the template store's answer handed over by the composition.
    provideAppPages: WIRING,
    /*
      Host wiring, not a capability. The overlay's own router calls this on every move so a remount
      can put it back; a template has no overlay to report about, and letting one write another
      surface's remembered location would be a way to redirect somebody else's page.
    */
    rememberShellPath: WIRING,
    // Where the view up stands: which page of it a rail entry marks as the one open (host mode's
    // rail). The store answers it with the query stripped, so whose settings page is open — a space's
    // id, the host's to know — is not something this member hands a template. The full route, query
    // included, is `viewRoute`, which the host reads itself.
    viewPath: state('navigation'),
    /*
      The router's own answer, query included, for the host's wiring — the policy store reads it to
      know whose settings page is open. A template reading it would learn the id of a space it is not
      in, so it stays the host's, as `rememberShellPath` does.
    */
    viewRoute: WIRING,
    createSpaceOpen: state('space-admin'),
    createSpaceDna: state('space-admin'),
    createSpaceHue: state('space-admin'),
    // The dialog's own open state, which the dialog closes itself by: chrome's.
    setCreateSpaceOpen: ambient('space-admin'),
    /*
      Opening the host's create-space dialog, which is not the same act as creating a space —
      `spaceStore.createSpace` stays at `space-admin`. A template asks, chrome's own dialog appears,
      and the user fills it in and presses the button. That indirection is what makes it navigation
      rather than administration: the template can request a destination, never arrive at one on the
      user's behalf. Not ambient, since the dialog covers the page.
    */
    openCreateSpace: action('navigation'),
    joinSpaceOpen: state('space-admin'),
    joinSpaceLink: state('space-admin'),
    setJoinSpaceOpen: ambient('space-admin'),
    /*
      And the same for the join dialog, by exactly the same argument: asking for chrome's own dialog
      is not joining anything, even holding an address. `spaceStore.joinSpace` is where that decision
      is actually taken, and it keeps its own grant — a template that could join a space on the
      user's behalf could add them to a stranger's neighbourhood without a word.
    */
    openJoinSpace: action('navigation'),
    /*
      `chrome-only`, like the destructive prompt beside it and for the same reason: the *chrome*
      draws this, and chrome renders at a tier that sees everything, so the classification is about
      what a space template could reach rather than about where it is used. A template naming these
      would be drawing its own dialog over a `getDisplayMedia` the host is holding — answering a
      question about which of somebody's screens to share, on their behalf.
    */
    pendingScreenSources: state('chrome-only'),
    chooseScreenSource: action('chrome-only'),
    /*
      The host's prompt before a template's join, `chrome-only` for the destructive prompt's reason:
      chrome draws it (`JoinPrompt.schema.ts`), and nothing a stranger draws may read or answer it.
    */
    pendingJoin: state('chrome-only'),
    confirmJoin: action('chrome-only'),
    cancelJoin: ambient('chrome-only'),
    requestJoin: WIRING,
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
      They are `chrome-only`, the group the host's own surfaces live in.
    */
    pendingDestructive: state('chrome-only'),
    confirmDestructive: action('chrome-only'),
    cancelDestructive: action('chrome-only'),
    requestDestructive: WIRING,
    /*
      The host's question before leaving work a template's guard holds, `chrome-only` for the
      destructive prompt's reason: chrome draws it (`LeavePrompt.schema.ts`), and a template that
      could read or answer it could make its own guard's question disappear.
    */
    pendingLeave: state('chrome-only'),
    confirmLeave: action('chrome-only'),
    cancelLeave: action('chrome-only'),
    requestLeave: WIRING,
    /*
      The space-settings panel — which host surface is open, and asking for it.

      `navigation`, on exactly the reasoning above and the reasoning behind `activeView`: these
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
    // Not ambient, as a view is not: the panel takes room from the page.
    openSpaceSettings: action('navigation'),
    closeSpaceSettings: ambient('navigation'),
    // Where the host should put that panel — read by the dock resolver in TypeScript, never by a
    // schema, which addresses a dock through `layoutStore.dockGeometry` instead.
    spaceSettingsEdge: WIRING,
    // WE's settings panel, as space settings: open, opened (it takes room), closed.
    appSettingsOpen: state('navigation'),
    appSettingsPath: state('navigation'),
    openAppSettings: action('navigation'),
    toggleAppSettings: action('navigation'),
    closeAppSettings: ambient('navigation'),
    // The dock's key, the panel router's paths and the composition's answer: host wiring.
    appSettingsEdge: WIRING,
    appSettingsPaths: WIRING,
    provideSettingsPanel: WIRING,
    scrollToId: ambient('view-state'),

    takePendingPath: WIRING,
    takeAskedPath: WIRING,
  },

  /*
    The app's furniture: its panels and docks and how they are arranged. A store of its own, the one
    dock store, but no grant of its own: each member keeps the group it had (`chrome-only`, the
    space tier's own view of its panels in `view-state`).
  */
  layoutStore: {
    /*
      Which modules' chrome is live here, `SpaceStore`'s answer, handed over by the composition — see
      `LayoutStore.moduleGate`.

      Wiring in the strictest sense: it is one store handing another an answer it cannot compute,
      and a template able to call it could make every module's panel claim room it is not using.
    */
    provideModuleGate: WIRING,
    /*
      Which space a space-bound chat belongs to, `SpaceStore`'s answer — the same hand-off as
      `provideModuleGate` above, and wiring for the same reason: a template able to call it could
      show a space's chat anywhere, or nowhere.
    */
    provideDatasetOnScreen: WIRING,
    /*
      Who the kept panel instances belong to, `SessionStore`'s answer — the same hand-off as
      `provideDatasetOnScreen` above, and wiring for the same reason: a template able to call it could
      read another agent's records as its own.
    */
    provideAgentDid: WIRING,
    provideTemplateSaver: WIRING,

    /*
      The app's own furniture, which is why a group only chrome holds exists: a wrong guess here.

      These were `WIRING`, on the reasoning that dock geometry is "the host's layout arithmetic,
      driven by a resize handle it owns". The arithmetic is the host's; the handle is not code. Docks
      are built as *schema* by `dockRegistry.dockFrame` — the geometry arrives through
      `{ $: 'layoutStore.dockGeometry.<id>.<field>' }` and the drag through
      `{ $invoke: 'layoutStore.beginDockResize' }` — so marking them wiring removed them from every
      bag, chrome's included. Every docked panel rendered as empty space with no resize rail.

      That is the gap `WIRING` had: it conflated "no schema may have this" with "no *template* may
      have this". Chrome is schema too. So this is a group rather than an exemption, and it is
      chrome-tier: a space's template has no business moving the app's panels around, and its own
      view state is `view-state`.
    */
    // Read by the sidebar, which opens from a menu button rather than under the pointer on a phone.
    /*
      Read by the sidebar, and by an installed app's own rail, which turns into a bar on a phone and
      stands outside every surface, so it has no `surface.tier` to ask. `view-state` for the same
      reason `panelMaximised` is below: facts about the window, which an app is not granted
      `chrome-only` to read. A template inside a surface answers to that, never to the window.
    */
    narrowWindow: state('view-state'),
    // Read by a compact rail, which draws no bar while a cover holds the whole window.
    chromeCovered: state('view-state'),
    /*
      Whether the app's rail is pinned open on this device, and pinning it: read by the rail as it
      mounts and written by its toggle. A fact about the window, as `narrowWindow` is, and the
      app's own chrome writes it, so an installed app's rail can be pinned the same way.
    */
    railOpen: state('view-state'),
    setRailOpen: action('view-state'),
    dockGeometry: state('chrome-only'),
    contentInset: WIRING,
    coveredInset: WIRING,
    dockResizing: state('chrome-only'),
    /*
      Read by the sidebar and the module rail, and by an installed app's own rail, which all hide while
      a panel is maximised.

      `view-state` rather than `chrome-only`, where the rest of the docks' state is: an installed app
      draws its own rail and is not granted `chrome-only` (see `APP_TIER`), and whether a panel covers
      the window is a fact about what is on screen, which tells a template nothing it could act on.
    */
    panelMaximised: state('view-state'),
    /*
      Written by the host layout, which can see the editor's widths — never by a template.

      The drag's own calls are ambient. A press reaches the handle once, and a drag then calls these
      on every pointer move and at its release, long after that one press counted — so gated, every
      resize reported itself as nobody having asked. They only arrange this agent's own panels, which
      is the arranging of surfaces the gate already lets anything do.
    */
    beginDockResize: action('chrome-only'),
    resizeDock: ambient('chrome-only'),
    // The divider between two stacked panels — one number, because a boundary has one degree of
    // freedom and what one panel gains the other gives up.
    resizeColumn: WIRING,
    endDockResize: ambient('chrome-only'),
    /*
      Moving a panel, which is the same capability as resizing one and is listed for the same reason.

      The frame reads `dockPlacement` to tick the position menu and to light the displace toggle, and
      drives the drag through `beginDockMove`/`moveDock`/`endDockMove` — plus `movingDock`,
      `activeSnap` and `snapTargets`, which are what make the eight landing spots appear under a panel
      while it is being dragged and nowhere else.
    */
    dockPlacement: state('chrome-only'),
    movingDock: state('chrome-only'),
    activeSnap: state('chrome-only'),
    snapTargets: state('chrome-only'),
    // The gaps in a strip, and which one a drop would take — what makes reordering a dock possible.
    insertSlots: state('chrome-only'),
    activeInsert: state('chrome-only'),
    dragGhost: state('chrome-only'),
    insertDock: WIRING,
    beginDockMove: action('chrome-only'),
    raiseDock: ambient('chrome-only'),
    // What a lane draws and which tab of a seat is in front — read by the lane, never by a template.
    laneSections: WIRING,
    // How a panel on an edge is framed — read by the frame the host draws around it.
    panelFrames: state('chrome-only'),
    // The lanes at the window's edges — read by the host's edge lanes, never by a template.
    edgeLanes: WIRING,
    // What a template lane's divider writes — called by the lane, never by a template.
    setSectionGrow: WIRING,
    panelDeclaration: WIRING,
    seatFront: WIRING,
    // A move's own calls are ambient, for the reason a resize's are — see `resizeDock`.
    moveDock: ambient('chrome-only'),
    beginTabDrag: action('chrome-only'),
    moveTab: ambient('chrome-only'),
    endTabDrag: ambient('chrome-only'),
    endDockMove: ambient('chrome-only'),
    snapDock: action('chrome-only'),
    toggleMaximiseDock: action('chrome-only'),
    fitDock: action('chrome-only'),
    toggleDockDisplace: action('chrome-only'),
    toggleCollapseDock: action('chrome-only'),
    // A lane put away to a strip at its edge, and bringing a panel into sight from wherever it is
    // hidden — the first is what the titlebar and the strip press, the second what the module rail
    // does on a panel that is open but out of view.
    toggleStowLane: action('chrome-only'),
    revealDock: WIRING,
    // The host's half of a module panel's openness. Chrome — the rail, a titlebar — is what asks.
    closeModulePanel: ambient('chrome-only'),
    toggleModulePanel: WIRING,
    // Every panel put away at once, which the rail's toggle reads and presses.
    panelsHidden: state('chrome-only'),
    hasPanels: state('chrome-only'),
    togglePanelsHidden: ambient('chrome-only'),
    breakOut: WIRING,
    returnHome: action('chrome-only'),
    stackDock: WIRING,
    insertHome: WIRING,
    saveArrangementAsTemplate: WIRING,
    // Whether a panel has been dragged away from what the interface declared, and the way back.
    layoutPinned: state('chrome-only'),
    resetDockToLayout: action('chrome-only'),
    // The same question and the same answer about the whole arrangement, for chrome that is not a
    // panel's own titlebar — a panel somebody closed has no titlebar left to ask from.
    // This agent's own arrangement of the template on screen, as a lane's fold is: view state.
    layoutDirty: state('view-state'),
    // Read by a module's own dock frame, to know whether the interface is supplying its contents.
    panelSupplied: state('chrome-only'),
    resetTemplateLayout: ambient('view-state'),
    // A space template folding its own sidebar away is its own view, so the space tier has it; the
    // width is written by the lane's own handle, never by a template.
    collapsedLanes: state('view-state'),
    toggleLane: ambient('view-state'),
    setLaneCollapsed: ambient('view-state'),
    focusInLane: ambient('view-state'),
    laneWidth: WIRING,
    setLaneWidth: WIRING,
    customisingLayout: state('chrome-only'),
    toggleCustomiseLayout: WIRING,
    // The saved arrangements. Nothing places them yet — the template picker's section for them waits
    // on its flag (`LAYOUTS_READY` in `@we/template-shell`) — so they stay out of every bag until a
    // template draws them; turning the section on classifies these again.
    layoutNames: WIRING,
    activeLayout: WIRING,
    saveLayout: action('chrome-only'),
    applyLayout: WIRING,
    deleteLayout: WIRING,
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
    /*
      Taking a page out of the space to dock it: the guides and an outline follow the pointer that is
      pressing, and `openPanel` runs only when it is released over a target. Ambient like `openPanel`
      and for the same reason, and it checks for a press itself (`dragPanel` does nothing without one)
      rather than spending it, since `openPanel` reads the same press to reveal the instance. The
      pointer's start and id are the caller's; the options are `openPanel`'s, with the same two struck
      and set (`at: 3`).
    */
    dragPanel: {
      ...ambient('view-state'),
      options: { at: 3, drop: ['scope'], set: { viaTemplate: true } },
    },
    // "Is this page already open, and show it" as one question: opens nothing, so the options are `openPanel`'s.
    revealPanel: {
      ...ambient('view-state'),
      options: { at: 2, drop: ['scope'], set: { viaTemplate: true } },
    },
    closePanel: ambient('view-state'),
    panelInstances: state('view-state'),
    // The frames, the panel instances and the outlets the host's own components declare and read.
    appFrame: WIRING,
    declareAppFrame: WIRING,
    appEdgeFrames: WIRING,
    declareAppEdges: WIRING,
    laneFrames: WIRING,
    declareLaneFrame: WIRING,
    panelInstancesById: WIRING,
    registerHomeLane: WIRING,
    narrowViewport: WIRING,
  },

  presenceStore: {
    peers: state('presence'),
    online: state('presence'),
    onlineHere: state('presence'),
    available: state('presence'),
    availability: state('presence'),
    focusDepth: WIRING,
    setFocusDepth: WIRING,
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
    `confirmSetUp` writes only into spaces `spaceChoices` offered, which are the ones whose rules let
    this agent set them up for an app (`Bundle.install`), and judges each again at the press.

    But `installed`, read only, is `appearance`, as `themeStore.installedThemes` is: a space template
    groups the shapes and flows a space has by the bundle that brought them, and the list says what a
    person already has, not what they may change.
  */
  bundleStore: {
    pendingInstall: state('library'),
    installed: state('appearance'),
    busy: state('library'),
    spaceChoices: state('library'),
    setUpPicker: state('library'),
    installFromFile: action('library'),
    confirmInstall: action('library'),
    cancelInstall: ambient('library'),
    toggleSpace: ambient('library'),
    installTo: state('library'),
    setInstallTo: ambient('library'),
    makeLook: state('library'),
    setMakeLook: ambient('library'),
    kitAdds: state('library'),
    addKit: state('library'),
    setAddKit: ambient('library'),
    pickerBringsLook: state('library'),
    // Each names the space it changes, which only a surface holding every space may.
    useTemplateInSpace: action('library'),
    useThemeInSpace: action('library'),
    setUpNewSpace: WIRING,
    socialDnaHere: state('library'),
    addHere: action('library'),
    openSetUp: ambient('library'),
    closeSetUp: ambient('library'),
    confirmSetUp: action('library'),
    removeBundle: destructive('library'),
    exportSpace: action('library'),
    publishSpace: action('library'),
    installFromMarketplace: action('library'),
    marketplaceLoading: state('library'),
    examples: state('library'),
    exampleDetails: state('library'),
    moduleParts: state('library'),
    libraryViews: state('library'),
    libraryModules: state('library'),
    packs: state('library'),
    addPack: WIRING,
    installExample: action('library'),
    // Makes a space, as `createSpace` does, after installing what it starts as.
    createSpaceFrom: action('space-admin'),
  },

  interpretationStore: {
    // Not `presence` like the rest: this is a fact about the node, not about who is doing what on
    // it, and a template reads it for the same reason it reads any other "can this host do X" —
    // to decide whether to offer a control at all.
    capable: WIRING,
    activity: WIRING,
    runningCount: state('presence'),
    hasActivity: WIRING,
    runningPasses: state('presence'),
    // Writes a file from what this agent can already read: the call's panel offers it.
    exportInterpretationLog: action('content'),
  },

  /*
    `view-state`, and every action ambient. A clock is what this agent is looking at — which moment
    a globe shows — on this screen only: nothing is stored, nothing is sent, and nobody else sees it
    move. So a template may play one on load as freely as on a press, which is what an animation that
    starts by itself is.
  */
  /*
    Undo by key. A template reaches its own keys only: the bag turns `canvas:<id>` into the full key
    and back (`ownHistory`). Undo and redo are writes, so they wait for a press, as any write does;
    replaying an inverse itself is never on any surface.
  */
  historyStore: {
    of: state('content'),
    undo: action('content'),
    redo: action('content'),
    fullKey: WIRING,
    scope: WIRING,
    recorder: WIRING,
    clearAll: WIRING,
  },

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
    setView: ambient('view-state'),
    zoomView: ambient('view-state'),
    panView: ambient('view-state'),
  },

  /*
    What happened to the person in every space they are in. `chrome-only`: a space's template sees only
    the space it is in, and this is all of them at once — what was said to somebody, where, by whom.
  */
  activityStore: {
    available: state('chrome-only'),
    // Read as the list's status (`STATUS_OF`), never by name.
    loaded: WIRING,
    items: state('chrome-only'),
    unread: state('chrome-only'),
    markSeen: action('chrome-only'),
    unseenSpaces: state('chrome-only'),
    openItem: action('chrome-only'),
    needs: state('chrome-only'),
    accept: action('chrome-only'),
    decline: action('chrome-only'),
    later: action('chrome-only'),
    agree: action('chrome-only'),
    against: action('chrome-only'),
    reply: action('chrome-only'),
    preferences: state('chrome-only'),
    setPreference: action('chrome-only'),
    spaceLevels: state('chrome-only'),
    setSpaceLevel: action('chrome-only'),
    muteSpace: action('chrome-only'),
  },

  /*
    The person's conversations with people outside any space. `chrome-only` for Activity's reason, and
    one more: what is said in them is nobody's business but the people in them, and a space's
    template is somebody else's code.
  */
  messagesStore: {
    offered: state('chrome-only'),
    // The store's own gate; a template asks `offered`, and `supported` for why there is nothing.
    available: WIRING,
    supported: state('chrome-only'),
    // Read as the list's status (`STATUS_OF`), never by name.
    loaded: WIRING,
    conversations: state('chrome-only'),
    requests: state('chrome-only'),
    unread: state('chrome-only'),
    people: state('chrome-only'),
    sharedSpaces: state('chrome-only'),
    current: state('chrome-only'),
    currentConversation: state('chrome-only'),
    lines: state('chrome-only'),
    open: action('chrome-only'),
    close: action('chrome-only'),
    startDirect: action('chrome-only'),
    start: action('chrome-only'),
    send: action('chrome-only'),
    edit: action('chrome-only'),
    remove: action('chrome-only'),
    react: action('chrome-only'),
    accept: action('chrome-only'),
    decline: action('chrome-only'),
    block: action('chrome-only'),
    unblock: action('chrome-only'),
    refreshPeople: action('chrome-only'),
  },

  /*
    Reading the identity and asking for a change to it. Neither action is `destructive`: the backend
    runs the change where it keeps the master key, and that is its own confirmation — it shows what
    will be signed and asks for the unlock — so a host dialog in front of it would be a second question.
  */
  identityStore: {
    available: WIRING,
    canChange: state('keys'),
    changeBlocked: state('keys'),
    status: state('keys'),
    // Read as its members' status (`STATUS_OF`), never by name.
    statusLoaded: WIRING,
    did: state('keys'),
    // `canCheckEmail` is what a template reads; `vouched` is read by the host, in the status.
    vouched: WIRING,
    canCheckEmail: state('keys'),
    keyId: WIRING,
    // The device store reads these two; no schema names them.
    thisDeviceRevoked: WIRING,
    thisDeviceUnlinked: WIRING,
    keyLog: state('keys'),
    // Read as its members' status (`STATUS_OF`), never by name.
    keyLogLoaded: WIRING,
    forked: state('keys'),
    newerFormat: state('keys'),
    fork: WIRING,
    // Whether this computer keeps the master key, and how it unlocks here: Settings' account page says.
    custody: state('keys'),
    pending: state('keys'),
    needsFirstRun: state('keys'),
    busy: state('keys'),
    running: state('keys'),
    lastOutcome: state('keys'),
    error: state('keys'),
    refresh: WIRING,
    open: WIRING,
    makeIdentity: action('keys'),
    checkEmail: action('keys'),
    linkToDevice: action('keys'),
    restoreIdentity: action('keys'),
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
    brand: state('session'),
    executorReason: state('session'),
    executorStopped: state('session'),
    identityKnown: state('keys'),
    did: state('keys'),
    unpublished: state('keys'),
    keepsLine: state('keys'),
    blocked: state('keys'),
    devices: state('devices'),
    doors: state('keys'),
    signInFirst: state('keys'),
    connections: state('session'),
    thisComputer: state('session'),
    myHosts: state('session'),
    canAddByAddress: state('session'),
    // "Add a host by address": { value, error, busy }.
    hostByAddress: state('session'),
    setByAddress: ambient('session'),
    useAddress: action('session'),
    canAddHosts: state('session'),
    hosts: state('session'),
    hostAddress: state('session'),
    hostError: state('session'),
    hostBusy: state('session'),
    setHostAddress: ambient('session'),
    addHost: action('session'),
    removeHost: action('session'),
    busy: state('session'),
    lastOutcome: state('keys'),
    error: state('session'),
    offlineReason: state('session'),
    makeIdentity: action('keys'),
    linkIdentity: action('keys'),
    useWords: action('keys'),
    signIn: action('session'),
    startNow: action('keys'),
    choose: action('session'),
    retry: action('session'),
    startAgain: action('session'),
    showConnections: ambient('session'),
    openPage: ambient('session'),
    closePage: ambient('session'),
    handBack: WIRING,
  },
  deviceStore: {
    devices: state('devices'),
    // Read as its members' status (`STATUS_OF`), never by name.
    devicesLoaded: WIRING,
    serving: state('devices'),
    deviceNoun: state('devices'),
    canManage: state('devices'),
    canAddCloudDevice: state('devices'),
    canShowCode: state('devices'),
    canAskMaster: state('devices'),
    canRotateMaster: state('devices'),
    canRestore: state('devices'),
    canRemoveMaster: state('devices'),
    masterWaiting: state('devices'),
    recordOwed: state('devices'),
    encMismatch: state('devices'),
    masterUnsent: state('devices'),
    masterLeft: state('devices'),
    deletingMaster: state('devices'),
    requests: state('devices'),
    error: state('devices'),
    newerFormat: state('devices'),
    refresh: WIRING,
    addDevice: action('devices'),
    addBot: action('devices'),
    addCloudDevice: action('devices'),
    scanDevice: action('devices'),
    showCode: action('devices'),
    takeMaster: action('devices'),
    askMaster: action('devices'),
    sendMaster: action('devices'),
    deleteMasterKey: action('devices'),
    answerRequest: action('devices'),
    rename: action('devices'),
    unlink: action('devices'),
    confirmingUnlink: state('devices'),
    unlinkLeavesNoMaster: state('devices'),
    unlinking: state('devices'),
    cancelUnlink: ambient('devices'),
    unlinkThisComputer: action('devices'),
    revoke: action('devices'),
    rotateMaster: action('devices'),
    restore: action('devices'),
    removeMaster: action('devices'),
    canSwitch: state('devices'),
    servers: state('devices'),
    servingRole: WIRING,
    servingProblem: state('devices'),
    sessionEnded: state('devices'),
    serverAddress: state('devices'),
    serverError: state('devices'),
    serverBusy: state('devices'),
    setServerAddress: ambient('devices'),
    refreshServers: WIRING,
    addServer: action('devices'),
    serveFrom: action('devices'),
    removeServer: action('devices'),
  },
  // The people a person knows and what a space asks of them: chrome tier, with the keys they belong to.
  peopleStore: {
    available: state('keys'),
    people: state('keys'),
    peopleLoaded: WIRING,
    error: state('keys'),
    refresh: WIRING,
    check: action('keys'),
    step: state('keys'),
    myCode: state('keys'),
    myCodeImage: state('keys'),
    codeExpires: WIRING,
    replyCode: state('keys'),
    theirCode: state('keys'),
    setTheirCode: ambient('keys'),
    context: state('keys'),
    setContext: ambient('keys'),
    theirName: state('keys'),
    setTheirName: ambient('keys'),
    madeWith: state('keys'),
    refusal: state('keys'),
    busy: state('keys'),
    startExchange: action('keys'),
    submitCode: action('keys'),
    endExchange: ambient('keys'),
    rule: state('keys'),
    ruleText: state('keys'),
    admissionNeeded: WIRING,
    continueIntoSpace: action('keys'),
    vouchesHeld: WIRING,
    vouchesNeeded: WIRING,
    vouchText: state('keys'),
    admissionState: state('keys'),
    admissionReason: state('keys'),
    requestAdmission: action('keys'),
    canSetRule: state('keys'),
    setRuleOpen: action('keys'),
    setRuleVouches: action('keys'),
    requests: state('keys'),
  },
  // Guardians and recovery: every step that holds a key or the 12 words runs in the identity window.
  guardianStore: {
    available: state('keys'),
    loaded: WIRING,
    guardians: state('keys'),
    summary: state('keys'),
    pending: state('keys'),
    requests: state('keys'),
    busy: state('keys'),
    canGuard: state('keys'),
    error: state('keys'),
    refresh: WIRING,
    choose: action('keys'),
    approve: action('keys'),
    approveRecovery: action('keys'),
    keepShare: action('keys'),
    recover: action('keys'),
    cancel: action('keys'),
  },
  hostStore: {
    // A person's use of a host (space names, spend) is theirs to read in WE's own settings, not an
    // app's: the Devices grant only lets an app see devices and ask to add or remove one.
    canViewHost: state('chrome-only'),
    isCoasysCloud: state('chrome-only'),
    usage: state('chrome-only'),
    held: state('chrome-only'),
    error: state('chrome-only'),
    notice: state('chrome-only'),
    busy: state('chrome-only'),
    openHost: action('chrome-only'),
    leave: destructive('chrome-only'),
    exportData: action('chrome-only'),
    importData: action('chrome-only'),
    canOperate: state('runtime-admin'),
    policy: state('runtime-admin'),
    choiceNeeded: state('runtime-admin'),
    choiceNeededText: state('runtime-admin'),
    signupOptions: state('runtime-admin'),
    invites: state('runtime-admin'),
    people: state('runtime-admin'),
    newInvite: state('runtime-admin'),
    operatorError: state('runtime-admin'),
    operatorBusy: state('runtime-admin'),
    setSignup: action('runtime-admin'),
    createInvite: action('runtime-admin'),
    refreshOperator: action('runtime-admin'),
    dismissInvite: action('runtime-admin'),
    revokeInvite: destructive('runtime-admin'),
    removePerson: destructive('runtime-admin'),
  },

  /*
    A workflow's records and moves are the community's content, so reading them and asking for a move are
    `content`; templates read them as the `workflows` contract. Which workflow a page shows, and the draft
    of one being written, are the page's own state. Writing a workflow — saving, removing — changes the
    space's rules for everybody, so it is `space-settings`, and the store refuses it from anybody who does
    not administer the space anyway.
  */
  workflowStore: {
    workflowsAvailable: state('content'),
    capabilities: state('content'),
    list: state('content'),
    // Read as its members' status (`STATUS_OF`), never by name.
    listRead: WIRING,
    listLoaded: WIRING,
    runs: state('content'),
    byRecord: state('content'),
    details: state('content'),
    moves: state('content'),
    active: state('content'),
    // What `canAt()` is lent through the host, never a template's to read.
    standing: WIRING,
    refreshWorkflows: WIRING,
    loadMoves: ambient('content'),
    start: action('content'),
    move: action('content'),
    reject: action('content'),
    abstain: action('content'),
    withdraw: action('content'),
    save: action('space-settings'),
    remove: destructive('space-settings'),
  },

  appStore: {
    apps: state('navigation'),
    appsWithWe: state('navigation'),
    activeAppId: state('navigation'),
    activateApp: ambient('navigation'),
    deactivateApp: ambient('navigation'),

    provideInstalledModules: WIRING,
  },

  /*
    The stub over the editing session (`@we/editor/session`): what a template names, and what the
    host's docks read. The session's other members are the editor's own and in no bag.
  */
  editorStore: {
    isReadOnly: WIRING,
    pickerOpen: state('editor'),
    pickerAction: state('editor'),
    pickerDefaultName: state('editor'),
    pickerDefaultIcon: state('editor'),
    pickerShowDestination: state('editor'),
    /*
      Opening the host's naming dialog for a fork or a new template, and an editing session over one
      the agent can edit — from the rail's picker or a space's own list of templates or themes. None
      writes: the template is made by a press in the host's dialog, and an edit is saved by the
      editor's own controls. `appearance` rather than `editor`, so a space template can offer them.
    */
    startFork: ambient('appearance'),
    startFresh: ambient('appearance'),
    // A view for a slot, named and made where it is seen — the same act as starting a template.
    startView: ambient('appearance'),
    // Writes when the view is built in: the space keeps a copy, in its place for every member.
    editView: action('appearance'),
    confirmPicker: action('editor'),
    cancelPicker: ambient('editor'),
    enterTemplateEditing: action('appearance'),
    enterThemeEditing: action('appearance'),
    editApp: action('editor'),
    forkApp: action('editor'),
    /*
      Where each panel opens, and how — read by the *host's* dock system rather than by a template.

      These replaced four widths and four setters. A panel's size is dragged from any edge or corner
      now and remembered by the shell beside its position, so the editor no longer holds a number for
      it — the keys left say only "open, at this edge, as this kind of panel".
    */
    aiDockEdge: WIRING,
    codeDockEdge: WIRING,
    themeDockEdge: WIRING,
    visualDockEdge: WIRING,
    editorDockSize: WIRING,
    editorDockFloat: WIRING,
    /*
      The docks' close buttons, by the keys `registries/editorDocks.ts` names. Not wiring: the host
      writes them into each panel's frame as an `$invoke`, which chrome's bag resolves, so taken out
      of the bag the editor's panels drew a close that did nothing. `schemas/hostBuilt.ts` exports
      the frames' close buttons, so the scan of what schemas name sees them.
    */
    close: ambient('editor'),
    closeCodePanel: ambient('editor'),
    closeThemePanel: ambient('editor'),
    toggleVisualPanel: ambient('editor'),
  },

  /*
    Which chat is up is `view-state`, as every panel is. `openChat` is an `action`, though, not
    ambient: its `draft` sends a turn the moment the chat opens, and a turn writes wherever the
    session's capabilities reach. A template that could run that unasked — on mount, on paint —
    would have an AI acting with nobody involved, which is what the gesture rule exists for. The
    space tier holds it because the ask lives in the space's own template ("Find or ask").
  */
  /*
    The space's assistant. Whether its panel is open, and opening or closing it, are a template's to
    read and press (a rail button, an "Ask the assistant" link) — the same as the chat's. Everything
    about the conversation itself is the panel's: a template that could send to it could make the
    assistant act as whoever is looking, and one that could answer its questions could say yes for
    them. The same goes for its spotlight, its choices and its undo: a pick or an undo is the
    person's answer, and a template that could give it could choose for them.
  */
  assistantStore: {
    assistantOpen: state('navigation'),
    // Whether something waits unseen, and where: for a dot, never what it is.
    assistantNotice: state('navigation'),
    assistantNotices: state('navigation'),
    assistantCentred: WIRING,
    assistantEdge: WIRING,
    openingQuestion: WIRING,
    // The panel's header, chip and suggestions: where the person is, read by the host's own panel.
    pagePath: WIRING,
    spaceKinds: WIRING,
    libraryAt: WIRING,
    // A developer's, and the panel's: copying what a reply did, in full.
    trace: WIRING,
    // The panel's switch into the layout editor: a template reaches the editor by its own members.
    layoutEditing: WIRING,
    openAssistant: ambient('navigation'),
    // Words in the field are the person's to send, but putting them there is still a press's.
    openAssistantWith: action('navigation'),
    // The panel's: the field takes what was offered, once.
    draftOffered: WIRING,
    takeDraft: WIRING,
    closeAssistant: ambient('navigation'),
    toggleAssistant: ambient('navigation'),
    assistantAvailable: WIRING,
    conversations: WIRING,
    // Which place and conversation the panel shows: the panel's own tabs.
    place: WIRING,
    places: WIRING,
    choosePlace: WIRING,
    chats: WIRING,
    chatInView: WIRING,
    chooseChat: WIRING,
    pendingConfirm: WIRING,
    answerConfirm: WIRING,
    actionsOf: WIRING,
    runAction: WIRING,
    pointing: WIRING,
    pointingFound: WIRING,
    providePageReader: WIRING,
    dismissPointing: WIRING,
    pendingChoice: WIRING,
    previewChoice: WIRING,
    pickChoice: WIRING,
    undoState: WIRING,
    undoReply: WIRING,
    canListen: WIRING,
    listening: WIRING,
    listenLevel: WIRING,
    heard: WIRING,
    listenError: WIRING,
    startListening: WIRING,
    stopListening: WIRING,
  },
  chatStore: {
    sheet: WIRING,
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
    closeSheet: WIRING,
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
 * Where WE keeps each host contract member: by contract namespace, the store whose member of the
 * same name implements it.
 *
 * A contract member is written under its contract's namespace — `navigation.params`,
 * `viewState.openPanel` — and the bag builds each namespace as a thin object over these store
 * members: the same accessor, tagged as the store's would be, and the same gesture gate and grant on
 * each action. It is not also reachable under its store. The store is how WE happens to be built
 * (SpaceStore is thirteen parts, and a member may move between stores); the namespace is the
 * contract, so a template that names only namespaces, records and operations needs nothing of WE's
 * stores. A store name in a template therefore always means a member that works only in WE.
 *
 * Classification stays per store, in `TEMPLATE_SURFACE`, so the group a member is granted under is
 * said once. `hostContracts.test.ts` holds this table to the contracts: every member homed once,
 * in a store that classifies it.
 */
export const CONTRACT_HOMES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  navigation: {
    routeStore: ['currentPath', 'segments', 'templateSegments', 'params', 'navigate', 'setParam', 'back'],
    spaceStore: ['spacePath', 'viewNav', 'navigateToSpace', 'openRecordRef', 'joinSpace'],
  },
  viewState: {
    layoutStore: [
      'panelInstances',
      'openTemplatePanel',
      'closeTemplatePanel',
      'openPanel',
      'revealPanel',
      'dragPanel',
      'closePanel',
    ],
    shellStore: ['scrollToId'],
    clockStore: [
      'clocks',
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
    spaceStore: ['reactionOrders', 'holdReactionOrder'],
  },
  session: {
    sessionStore: ['signInStep', 'signIn', 'submitSignIn'],
  },
  layout: {
    layoutStore: [
      'layoutDirty',
      'collapsedLanes',
      'toggleLane',
      'setLaneCollapsed',
      'focusInLane',
      'resetTemplateLayout',
    ],
  },
  presence: {
    presenceStore: [
      'available',
      'peers',
      'online',
      'onlineHere',
      'availability',
      'setAvailability',
      'setActivity',
      'clearActivity',
    ],
  },
  identity: {
    profileStore: ['ownProfile', 'profiles', 'updateOwnProfile', 'setOwnProfileImage', 'updateOwnLocation'],
    sessionStore: ['ownDids'],
    spaceStore: ['memberDids', 'mutedDids', 'readMarkers', 'markRead'],
  },
  spaceSettings: {
    spaceStore: [
      'currentSpace',
      'myModuleSettings',
      'prepareSpaceImage',
      'setViewVisible',
      'setModuleVisible',
      'setMyModuleSetting',
      'viewSlots',
    ],
    policyStore: ['canAdministerCurrentSpace', 'policy', 'wirings'],
  },
  appearance: {
    templateStore: [
      'switcherGroups',
      'currentSwitcherId',
      'templateOverrideOptions',
      'switchTemplate',
      'setSpaceTemplateOverride',
      'brand',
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
      'themeMode',
      'setThemeMode',
    ],
  },
  vocabulary: {
    spaceStore: ['taskStates', 'offeredTaskStates', 'involvementKinds', 'offeredInvolvementKinds', 'taskFlow'],
  },
  recordTypes: {
    recordStore: ['displays', 'kinds', 'creatable', 'declared', 'spaceDefined', 'hintable', 'interpretable'],
  },
  workflows: {
    workflowStore: [
      'workflowsAvailable',
      'capabilities',
      'list',
      'runs',
      'byRecord',
      'details',
      'active',
      'moves',
      'start',
      'move',
      'reject',
      'abstain',
      'withdraw',
      'loadMoves',
      'save',
      'remove',
    ],
  },
  history: {
    historyStore: ['of', 'undo', 'redo'],
  },
  shell: {
    shellStore: [
      'activeView',
      'viewPath',
      'openView',
      'closeView',
      'spaceSettingsOpen',
      'openSpaceSettings',
      'closeSpaceSettings',
      'appSettingsOpen',
      'appSettingsPath',
      'openAppSettings',
      'closeAppSettings',
      'toggleAppSettings',
      'openCreateSpace',
      'openJoinSpace',
    ],
    spaceStore: ['spaces', 'reorderSpaces', 'moduleLaunchers', 'launchModule'],
    shapeStore: ['openRecordTypeEditor', 'openRecordTypeHints', 'deleteRecordType'],
    chatStore: ['openChat'],
    assistantStore: [
      'assistantOpen',
      'assistantNotice',
      'assistantNotices',
      'toggleAssistant',
      'openAssistant',
      'openAssistantWith',
      'closeAssistant',
    ],
    editorStore: ['startFork', 'startFresh', 'startView', 'editView', 'enterTemplateEditing', 'enterThemeEditing'],
    themeStore: ['startThemeFork'],
  },
};

/**
 * Where WE keeps the members of its own app contracts (`weApp.<area>`, listed in `WE_APP_CONTRACTS`
 * in the schema system): by namespace, then store, then member — the same shape as
 * {@link CONTRACT_HOMES}, read the same way by the generated context.
 *
 * Every member a template may reach is in exactly one contract: a neutral one above, or one of these.
 * So no template names a store; the stores are WE's implementation. Each member keeps the capability
 * group its classification above grants it under. The areas follow WE's concerns — signing in, keys,
 * devices, the node, the library, the dock — merging two stores where they serve one (a session and
 * its accounts, the datasets and the spaces made of them).
 */
export const WE_APP_HOMES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  'weApp.ai': {
    modelAdminStore: [
      'canManageAi',
      'canConfigureAi',
      'aiModels',
      'aiTasks',
      'aiForm',
      'aiFormComplete',
      'aiFormDirty',
      'aiEndpointOptions',
      'canDiscoverAiModels',
      'aiDiscoveredModelOptions',
      'aiDiscoveredModelHint',
      'aiRecommendedModel',
      'aiCanPull',
      'aiPullText',
      'canManageAiEndpoints',
      'aiEndpoints',
      'aiDetectedEndpoints',
      'aiInstallLinks',
      'aiEndpointForm',
      'aiEndpointFormComplete',
      'aiEndpointFormDirty',
      'aiMaxContextError',
      'aiApiKeyError',
      'aiServiceOptions',
      'canUseLocalAi',
      'canConfigureLocalAi',
      'localAi',
      'aiSetupOptions',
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
      'pending',
      'error',
    ],
  },
  'weApp.apps': {
    appStore: ['apps', 'appsWithWe', 'activeAppId', 'activateApp', 'deactivateApp'],
  },
  'weApp.bundles': {
    bundleStore: [
      'pendingInstall',
      'installed',
      'busy',
      'spaceChoices',
      'setUpPicker',
      'installFromFile',
      'confirmInstall',
      'cancelInstall',
      'toggleSpace',
      'installTo',
      'setInstallTo',
      'makeLook',
      'setMakeLook',
      'kitAdds',
      'addKit',
      'setAddKit',
      'pickerBringsLook',
      'useTemplateInSpace',
      'useThemeInSpace',
      'socialDnaHere',
      'addHere',
      'openSetUp',
      'closeSetUp',
      'confirmSetUp',
      'removeBundle',
      'exportSpace',
      'publishSpace',
      'installFromMarketplace',
      'marketplaceLoading',
      'examples',
      'exampleDetails',
      'moduleParts',
      'libraryViews',
      'libraryModules',
      'packs',
      'installExample',
      'createSpaceFrom',
    ],
  },
  'weApp.chrome': {
    shellStore: [
      'createSpaceOpen',
      'createSpaceDna',
      'createSpaceHue',
      'setCreateSpaceOpen',
      'joinSpaceOpen',
      'joinSpaceLink',
      'setJoinSpaceOpen',
      'pendingScreenSources',
      'chooseScreenSource',
      'pendingJoin',
      'confirmJoin',
      'cancelJoin',
      'pendingDestructive',
      'confirmDestructive',
      'cancelDestructive',
      'pendingLeave',
      'confirmLeave',
      'cancelLeave',
      'spaceSettingsTab',
      'spaceSettingsFocus',
    ],
    sessionStore: ['creditGate', 'topUp', 'dismissCreditGate'],
    clipboard: ['copy'],
  },
  'weApp.content': {
    recordStore: [
      'createCardOnCanvas',
      'undoCanvas',
      'redoCanvas',
      'linkToSpaceCanvas',
      'linkCallToSpaceCanvas',
      'anchorOnCanvas',
      'rerouteOnCanvas',
      'retargetOnCanvas',
      'arrangeOnTree',
      'dropOnCanvas',
      'bringIn',
    ],
    interpretationStore: ['runningCount', 'runningPasses', 'exportInterpretationLog'],
  },
  'weApp.devices': {
    deviceStore: [
      'devices',
      'serving',
      'deviceNoun',
      'canManage',
      'canAddCloudDevice',
      'canShowCode',
      'canAskMaster',
      'canRotateMaster',
      'canRestore',
      'canRemoveMaster',
      'masterWaiting',
      'recordOwed',
      'encMismatch',
      'masterUnsent',
      'masterLeft',
      'deletingMaster',
      'requests',
      'error',
      'newerFormat',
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
      'confirmingUnlink',
      'unlinkLeavesNoMaster',
      'unlinking',
      'cancelUnlink',
      'unlinkThisComputer',
      'revoke',
      'rotateMaster',
      'restore',
      'removeMaster',
      'canSwitch',
      'servers',
      'servingProblem',
      'sessionEnded',
      'serverAddress',
      'serverError',
      'serverBusy',
      'setServerAddress',
      'addServer',
      'serveFrom',
      'removeServer',
    ],
  },
  'weApp.people': {
    peopleStore: [
      'available',
      'people',
      'error',
      'check',
      'step',
      'myCode',
      'myCodeImage',
      'replyCode',
      'theirCode',
      'setTheirCode',
      'context',
      'setContext',
      'theirName',
      'setTheirName',
      'madeWith',
      'refusal',
      'busy',
      'startExchange',
      'submitCode',
      'endExchange',
      'rule',
      'ruleText',
      'continueIntoSpace',
      'vouchText',
      'admissionState',
      'admissionReason',
      'requestAdmission',
      'canSetRule',
      'setRuleOpen',
      'setRuleVouches',
      'requests',
    ],
  },
  'weApp.guardians': {
    guardianStore: [
      'available',
      'guardians',
      'summary',
      'pending',
      'requests',
      'busy',
      'canGuard',
      'error',
      'choose',
      'approve',
      'approveRecovery',
      'keepShare',
      'recover',
      'cancel',
    ],
  },
  'weApp.host': {
    hostStore: [
      'canViewHost',
      'isCoasysCloud',
      'usage',
      'held',
      'error',
      'notice',
      'busy',
      'openHost',
      'leave',
      'exportData',
      'importData',
      'canOperate',
      'policy',
      'choiceNeeded',
      'choiceNeededText',
      'signupOptions',
      'invites',
      'people',
      'newInvite',
      'operatorError',
      'operatorBusy',
      'setSignup',
      'createInvite',
      'revokeInvite',
      'removePerson',
      'refreshOperator',
      'dismissInvite',
    ],
  },
  'weApp.editor': {
    editorStore: [
      'pickerOpen',
      'pickerAction',
      'pickerDefaultName',
      'pickerDefaultIcon',
      'pickerShowDestination',
      'confirmPicker',
      'cancelPicker',
      'editApp',
      'forkApp',
      'close',
      'closeCodePanel',
      'closeThemePanel',
      'toggleVisualPanel',
    ],
  },
  'weApp.activity': {
    activityStore: [
      'available',
      'items',
      'unread',
      'markSeen',
      'unseenSpaces',
      'openItem',
      'needs',
      'accept',
      'decline',
      'later',
      'agree',
      'against',
      'reply',
      'preferences',
      'setPreference',
      'spaceLevels',
      'setSpaceLevel',
      'muteSpace',
    ],
  },
  'weApp.messages': {
    messagesStore: [
      'offered',
      'supported',
      'conversations',
      'requests',
      'unread',
      'people',
      'sharedSpaces',
      'current',
      'currentConversation',
      'lines',
      'open',
      'close',
      'startDirect',
      'start',
      'send',
      'edit',
      'remove',
      'react',
      'accept',
      'decline',
      'block',
      'unblock',
      'refreshPeople',
    ],
  },
  'weApp.keys': {
    identityStore: [
      'canChange',
      'changeBlocked',
      'status',
      'did',
      'canCheckEmail',
      'keyLog',
      'forked',
      'newerFormat',
      'custody',
      'pending',
      'needsFirstRun',
      'busy',
      'running',
      'lastOutcome',
      'error',
      'makeIdentity',
      'checkEmail',
      'linkToDevice',
      'restoreIdentity',
      'startWithoutIdentity',
    ],
  },
  'weApp.layout': {
    layoutStore: [
      'narrowWindow',
      'chromeCovered',
      'railOpen',
      'setRailOpen',
      'dockGeometry',
      'dockResizing',
      'panelMaximised',
      'beginDockResize',
      'resizeDock',
      'endDockResize',
      'dockPlacement',
      'movingDock',
      'activeSnap',
      'snapTargets',
      'insertSlots',
      'activeInsert',
      'dragGhost',
      'beginDockMove',
      'raiseDock',
      'panelFrames',
      'moveDock',
      'beginTabDrag',
      'moveTab',
      'endTabDrag',
      'endDockMove',
      'snapDock',
      'toggleMaximiseDock',
      'fitDock',
      'toggleDockDisplace',
      'toggleCollapseDock',
      'toggleStowLane',
      'closeModulePanel',
      'panelsHidden',
      'hasPanels',
      'togglePanelsHidden',
      'returnHome',
      'layoutPinned',
      'resetDockToLayout',
      'panelSupplied',
      'customisingLayout',
      'saveLayout',
    ],
  },
  'weApp.recordTypes': {
    shapeStore: [
      'spaceDefined',
      'draft',
      'editingId',
      'draftErrors',
      'savingDraft',
      'aiAvailable',
      'generating',
      'hintableTypes',
      'relationshipTargets',
      'draftNameMember',
      'draftStage',
      'hintEditor',
      'hintBusy',
      'cancelWizard',
      'setDraftField',
      'setDraftLabel',
      'startDraft',
      'startDraftFrom',
      'addField',
      'setIdentityMember',
      'setNameMember',
      'setInterpretable',
      'removeMember',
      'setMemberField',
      'reorderMembers',
      'expandedMembers',
      'memberOptions',
      'confirmDiscard',
      'requestCloseWizard',
      'cancelDiscard',
      'toggleMemberExpanded',
      'commitDraft',
      'generateFields',
      'generateIntent',
      'requestGenerateFields',
      'confirmReplaceFields',
      'cancelReplaceFields',
      'saveShapeDraft',
      'closeHintEditor',
      'hintEditorDirty',
      'setHintDraft',
      'saveHintEditor',
      'resetHintEditor',
    ],
  },
  'weApp.policy': {
    policyStore: [
      'createRole',
      'grantRole',
      'revokeRole',
      'setPolicyPreset',
      'setPolicyRule',
      'removePolicyRule',
      'rewire',
    ],
  },
  'weApp.profile': {
    profileStore: [
      'pendingAvatar',
      'setPendingAvatar',
      'needsName',
      'saveNameFromPrompt',
      'dismissNamePrompt',
      'completeAccountSetup',
    ],
  },
  'weApp.runtime': {
    runtimeStore: [
      'canManageHosting',
      'hostingWizard',
      'hostingEnabled',
      'hostingSetEnabled',
      'hostingWizardContinue',
      'hostingWizardEdit',
      'hostingServer',
      'hostingServerSet',
      'hostingChooseServerFile',
      'hostingSaveServerSettings',
      'hostingRestartServer',
      'hostingCopyAgentInstructions',
      'hostingReachability',
      'hostingPublicUrlChanged',
      'hostingVerifyReachability',
      'hostingRecheckReachability',
      'hostingSnapshot',
      'hostingTerms',
      'hostingAccount',
      'hostingFreeAccess',
      'hostingLedger',
      'hostingRates',
      'hostingUsers',
      'hostingSignup',
      'hostingLogin',
      'hostingVerify',
      'hostingResend',
      'hostingSignOut',
      'hostingSetFreeAccess',
      'hostingSetRate',
      'hostingDelete',
      'hostingJoin',
      'hostingEarnings',
      'hostMode',
      'hostFree',
      'hostingPayoutSupported',
      'hostingPayout',
      'hostingPayoutSetAddress',
      'hostingPayoutSetEnabled',
      'hostingPayoutSetSchedule',
      'hostingPayoutNow',
      'hostingDashboard',
      'hostingTransferReview',
      'hostingTransferRecipient',
      'hostingSaveSuggestedRates',
      'hostingReviewTransfer',
      'hostingCancelTransfer',
      'hostingConfirmTransfer',
      'hostingUserRows',
      'hostingUsersRead',
      'hostingUsersSummary',
      'hostingWalletView',
      'hostingPayoutAddress',
      'hostingSetUserFreeAccess',
      'hostingSetUserCredits',
      'hostingSetPayoutAddress',

      'canManageTrust',
      'canManageNetwork',
      'canRestartNetwork',
      'canManageApps',
      'canManageLanguages',
      'canConfigureExecutor',
      'executorOnServer',
      'unsupportedCapabilities',
      'languages',
      'trustedAgents',
      'authorizedApps',
      'networkMetrics',
      'peerInfos',
      'peerInfosReadable',
      'pending',
      'error',
      'canBackUp',
      'logLevels',
      'backupStatus',
      'mcpEnabled',
      'mcpPort',
      'executorRestartPending',
      'executorConfigFile',
      'executorConfigRows',
      'executorLogTail',
      'executorLogError',
      'canManageExecutorLogs',
      'canSetExecutorLogFilter',
      'executorLogFilterStatus',
      'executorLogFilterError',
      'canRestartExecutor',
      'canUpgradeRecords',
      'recordUpgrades',
      'recordUpgradeStatus',
      'pendingConsent',
      'consentSecret',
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
      'setMcpEnabled',
      'setLogLevel',
      'removeLogLevel',
      'exportDatabase',
      'importDatabase',
      'setMcpPort',
      'restartExecutor',
      'setExecutorConfigValue',
      'loadExecutorLogTail',
      'setExecutorLogVisible',
      'loadExecutorLogFilter',
      'openExecutorLogFolder',
      'exportExecutorLogs',
      'setLogPreset',
      'revertExecutorLogFilter',
      'checkRecordUpgrades',
      'upgradeRecords',
      'approveConsent',
      'denyConsent',
      'dismissConsentSecret',
    ],
  },
  'weApp.session': {
    sessionStore: [
      'bootState',
      'bootError',
      'passwordError',
      'loginError',
      'loginLoading',
      'createAgentLoading',
      'host',
      'hostAccount',
      'hosted',
      'billing',
      'addCredits',
      'changeHost',
      'isGuest',
      'identityCapabilities',
      'devFeatures',
      'devTools',
      'setDevTools',
      'testPeople',
      'setTestPeople',
      'credentialEntered',
      'credentialConfirmed',
      'unlock',
      'touchCredential',
      'clearPasswordError',
      'logout',
      'retryBoot',
    ],
    accountStore: [
      'canManageAccounts',
      'accounts',
      'activeAccount',
      'isFirstRun',
      'busy',
      'error',
      'pendingRemoval',
      'createAccount',
      'switchAccount',
      'requestRemoval',
      'cancelRemoval',
      'confirmRemoval',
    ],
  },
  'weApp.spaces': {
    datasetStore: [
      'datasets',
      'orderedDatasets',
      'currentDataset',
      'currentDatasetEntities',
      'systemDatasetUuids',
      'globalSpaceConfigured',
      'globalSpaceId',
      'marketplaceConfigured',
      'marketplaceId',
      'marketplaceJoined',
      'rootDataset',
      'personalDataset',
      'globalDataset',
      'marketplaceDataset',
    ],
    spaceStore: [
      'firstScreenOpen',
      'spaceInvites',
      'spaceFeatures',
      'spaceSync',
      'spaceStatus',
      'spaceLog',
      'watchSpaceStatus',
      'unwatchSpaceStatus',
      'setSpaceLogLevel',
      'followSpaceLog',
      'copySpaceLog',
      'spaceGate',
      'joiningSpace',
      'joinSlow',
      'joinError',
      'copyShareLink',
      'copyGuestLink',
      'activeModules',
      'enabledViewIds',
      'foreignSpacePrefill',
      'sharingOptions',
      'defaultSharing',
      'socialDna',
      'defaultSocialDna',
      'spaceModuleSettings',
      'agentModuleSettings',
      'interpretationTargets',
      'moduleInstallSettings',
      'createSpace',
      'shareSpace',
      'initializeAsWeSpace',
      'removeSpace',
      'setAgentModuleSetting',
      'setModuleInstalled',
    ],
  },
  'weApp.start': {
    baseStore: [
      'stage',
      'page',
      'hostKind',
      'brand',
      'executorReason',
      'executorStopped',
      'identityKnown',
      'did',
      'unpublished',
      'keepsLine',
      'blocked',
      'devices',
      'doors',
      'signInFirst',
      'connections',
      'thisComputer',
      'myHosts',
      'canAddByAddress',
      'hostByAddress',
      'setByAddress',
      'useAddress',
      'canAddHosts',
      'hosts',
      'hostAddress',
      'hostError',
      'hostBusy',
      'setHostAddress',
      'addHost',
      'removeHost',
      'busy',
      'lastOutcome',
      'error',
      'offlineReason',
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
    ],
  },
  'weApp.templates': {
    templateStore: [
      'spaceTemplates',
      'builtInTemplates',
      'myTemplates',
      'templateManagementList',
      'refusedTemplates',
      'currentTemplate',
      'appTemplateId',
      'appTemplateOptions',
      'operationLoading',
      'deleteTemplate',
      'deleteRefusedTemplate',
      'installFromMarketplace',
      'installToSpace',
      'pendingInstall',
      'confirmInstall',
      'cancelInstall',
      'setDefaultTemplate',
      'setAppTemplate',
      'deleteMarketplaceTemplate',
      'toggleInstalled',
      'followTemplateUpdates',
      'setFollowTemplateUpdates',
      'safeMode',
      'leaveSafeMode',
      'leaveSafeModeInto',
    ],
  },
  'weApp.themes': {
    themeStore: [
      'automaticThemes',
      'systemThemes',
      'systemThemeOptions',
      'currentTheme',
      'themeManagementList',
      'operationLoading',
      'themeScopeGlobal',
      'themeScopePreviewing',
      'useTemplateTheme',
      'setCurrentTheme',
      'setDefaultTheme',
      'spaceThemeHiddenBy',
      'setSystemTheme',
      'displayPreferences',
      'setDisplayPreference',
      'setThemeInstalled',
      'setThemeScopeGlobal',
      'setUseTemplateTheme',
      'themeFork',
      'cancelThemeFork',
      'createTheme',
      'deleteTheme',
      'installFromMarketplace',
      'installToSpace',
      'deleteMarketplaceTheme',
    ],
  },
};

/** By store, then member: the contract namespace a store member is reached under. */
const NAMESPACE_OF: ReadonlyMap<string, ReadonlyMap<string, string>> = (() => {
  const out = new Map<string, Map<string, string>>();
  for (const [namespace, stores] of [...Object.entries(CONTRACT_HOMES), ...Object.entries(WE_APP_HOMES)])
    for (const [store, members] of Object.entries(stores)) {
      const byMember = out.get(store) ?? new Map<string, string>();
      for (const member of members) byMember.set(member, namespace);
      out.set(store, byMember);
    }
  return out;
})();

/**
 * The datasets a template may name for a write (`record.create`'s and an operation's `dataset`), by
 * the name it writes, to the `DatasetStore` accessor behind each. A closed set: anything else names
 * no dataset. Adding an accessor a template may write into means adding it here.
 */
export const DATASET_NAMES: ReadonlyMap<string, string> = new Map([
  ['currentDataset', 'currentDataset'],
  ['weApp.spaces.rootDataset', 'rootDataset'],
  ['weApp.spaces.personalDataset', 'personalDataset'],
  ['weApp.spaces.globalDataset', 'globalDataset'],
  ['weApp.spaces.marketplaceDataset', 'marketplaceDataset'],
]);

/**
 * Where WE learns that a state member has answered: the store flag behind its read status.
 *
 * Every state member a template reaches has a status beside it (`recordTypes.declaredStatus`, see
 * `ReadStatus`). A member listed here reads `loading` until its flag turns true, or whatever status the
 * flag holds where the store keeps one: a store that catches a failed read reports it that way, so the
 * member reads `error` rather than `ready` and empty. Every other member is one WE answers at once and
 * reads `ready`. The flags themselves are wiring: no template names them.
 * A neutral member listed here is one its contract marks `loads`, and the test says so.
 */
export const STATUS_OF: ReadonlyMap<string, readonly [store: string, flag: string]> = new Map(
  (
    [
      [['identity.ownProfile'], 'profileStore', 'ownProfileLoaded'],
      [
        [
          'vocabulary.taskStates',
          'vocabulary.offeredTaskStates',
          'vocabulary.taskFlow',
          'vocabulary.involvementKinds',
          'vocabulary.offeredInvolvementKinds',
        ],
        'spaceStore',
        'vocabularyLoaded',
      ],
      [
        [
          'recordTypes.displays',
          'recordTypes.kinds',
          'recordTypes.creatable',
          'recordTypes.declared',
          'recordTypes.spaceDefined',
          'recordTypes.hintable',
          'recordTypes.interpretable',
        ],
        'recordStore',
        'entitiesLoaded',
      ],
      [['workflows.list', 'workflows.details'], 'workflowStore', 'listRead'],
      [['weApp.activity.items', 'weApp.activity.needs'], 'activityStore', 'loaded'],
      [['weApp.messages.conversations', 'weApp.messages.requests'], 'messagesStore', 'loaded'],
      [['weApp.keys.status'], 'identityStore', 'statusLoaded'],
      [['weApp.keys.keyLog'], 'identityStore', 'keyLogLoaded'],
      [['weApp.devices.devices'], 'deviceStore', 'devicesLoaded'],
      [['weApp.people.people'], 'peopleStore', 'peopleLoaded'],
      [['weApp.guardians.guardians', 'weApp.guardians.pending'], 'guardianStore', 'loaded'],
      [['weApp.recordTypes.spaceDefined'], 'shapeStore', 'shapesLoaded'],
    ] as const
  ).flatMap(([paths, store, flag]) => paths.map((path) => [path, [store, flag]] as const)),
);

/** A member's read status, from its store flag in `stores`; `READY` for one answered at once. */
function statusReader(path: string, stores: Record<string, unknown>): () => ReadStatus {
  const source = STATUS_OF.get(path);
  if (!source) return () => READY;
  const [store, flag] = source;
  return () => {
    const value = (stores[store] as Record<string, unknown> | undefined)?.[flag];
    const flagged = typeof value === 'function' ? (value as () => unknown)() : value;
    if (flagged && typeof flagged === 'object' && 'state' in flagged) return flagged as ReadStatus;
    return flagged ? READY : LOADING;
  };
}

/** The store holding a contract namespace's member in WE, or undefined when the namespace has none. */
export function contractHome(namespace: string, member: string): string | undefined {
  const stores = CONTRACT_HOMES[namespace];
  if (!stores) return undefined;
  return Object.keys(stores).find((store) => stores[store].includes(member));
}

/**
 * What a template writes now for a store path that is no longer part of its surface, or undefined
 * when there is nothing that keeps the member's behaviour.
 *
 * A contract member named under its store (`spaceStore.currentSpace.name`) is the same member under
 * its namespace (`spaceSettings.currentSpace.name`), and a member of WE's own is the same under its
 * app contract (`sessionStore.logout` → `weApp.session.logout`). Anything below the member travels
 * with it, as it does in the bag.
 */
export function templateApiEquivalent(path: string): string | undefined {
  const [store, member, ...rest] = path.split('.');
  if (!store || !member) return undefined;
  const tail = rest.length ? `.${rest.join('.')}` : '';
  const namespace = NAMESPACE_OF.get(store)?.get(member);
  return namespace ? `${namespace}.${member}${tail}` : undefined;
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
  /*
    The leave-guard binding, the renderer's like `$routeParams` beside it: it can only hold a guard a
    node declared, and a template reads nothing through it. Whether to ask is the host's.
  */
  '$leaveGuards',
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
   * Called before a `joinPrompt` action runs, with the link it would join: the host's own prompt.
   * Resolving false refuses it, as a declined `onDestructive` does. Given for a stranger's bag; WE's
   * chrome joins on the press of its own button. See {@link MemberSpec.joinPrompt}.
   */
  onJoin?: (link: string) => boolean | Promise<boolean>;
  /**
   * Whether an action needs somebody to be doing something before it runs.
   *
   * `enforce` refuses one called with no gesture live, resolving `undefined` like any refused
   * action; `report` runs it anyway and says so, which is how a change to what counts is measured
   * against real templates before anything is refused; absent is no gate. Members marked `ambient`
   * are never gated. See {@link MemberSpec.ambient}.
   */
  gesture?: GestureGate;
  /**
   * Whose undo stacks this bag reaches (`history`), and records into with `{ history: key }`: the
   * template on screen, or the app. A template names its own keys and never another's. Absent: WE's
   * own chrome.
   */
  owner?: () => string;
}

type GestureGate = 'enforce' | 'report' | undefined;
type AnyFn = (...args: unknown[]) => unknown;

/** Paths already reported, so a handler on a re-rendering row says so once rather than per frame. */
const reported = new Set<string>();

/** `method`, refused unless somebody is doing something. */
function gated(path: string, method: AnyFn, gate: GestureGate, refused?: (args: unknown[]) => void): AnyFn {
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
    if (gate !== 'enforce') return method(...args);
    refused?.(args);
    // Ends as a refusal a template can tell from any other: nobody asked.
    return refusal('no-gesture', `${path} runs only when somebody asks: a press, a key or typing.`);
  };
}

/**
 * What the host lends for declared operations: one runner, which every `ops.<ns>.<name>` in a bag
 * calls with its own name. `options.dataset` is the same store path `record.create` takes;
 * `options.space` names another space by its dataset id, and reaches the runner only from a bag
 * holding `space-admin`; `options.admitChosen` is the bag's judgement of an entity an operation
 * chooses at call time, which the host hands the runner (`RunOperationOptions.admitChosen`).
 *
 * `preview` and `replacesPreview` are the template's, as it wrote them (`{ preview: key }`,
 * `{ preview: key, end: true }`, `{ replacesPreview: key }`); `previews` is the bag's own layer, which
 * the template never names — so what it previews is drawn on its own surface and nowhere else.
 */
export interface OperationRunOptions {
  dataset?: string;
  space?: string;
  admitChosen?: (entity: string) => boolean;
  preview?: { key: string; end?: true };
  replacesPreview?: string | string[];
  previews?: PreviewLayer;
  /** Remember the run for undo, under the bag owner's key — `{ history: key, label?, coalesce? }` as written. */
  history?: UndoAsked;
}

export interface OperationHost {
  run(name: string, params?: Record<string, unknown>, options?: OperationRunOptions): Promise<unknown>;
  /** A preview layer for one bag's surface. Absent, a host draws no previews and a preview does nothing. */
  previewLayer?(): PreviewLayer;
}

/** The preview a template asked for in an operation's options, or undefined when it asked for none. */
function previewAsked(given: Record<string, unknown>): { key: string; end?: true } | undefined {
  const { preview, end } = given;
  if (typeof preview !== 'string' || !preview) return undefined;
  return end === true ? { key: preview, end: true } : { key: preview };
}

/** The undo a template asked a real call to be remembered under, or undefined when it asked for none. */
function undoAsked(given: Record<string, unknown>, owner: string): UndoAsked | undefined {
  const { history, label, coalesce } = given;
  if (typeof history !== 'string' || !history) return undefined;
  return {
    owner,
    key: history,
    ...(typeof label === 'string' && label ? { label } : {}),
    ...(typeof coalesce === 'string' && coalesce ? { coalesce } : {}),
  };
}

/** The previews a real call replaces, as the template named them: one key, or a list of them. */
function previewsReplaced(given: Record<string, unknown>): string[] | undefined {
  const { replacesPreview: named } = given;
  const keys = (Array.isArray(named) ? named : [named]).filter(
    (key): key is string => typeof key === 'string' && key !== '',
  );
  return keys.length ? keys : undefined;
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
  previews: PreviewLayer | undefined,
): Record<string, Record<string, AnyFn>> {
  const out: Record<string, Record<string, AnyFn>> = {};
  const owner = options.owner ?? CHROME_OWNER;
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
    const run: AnyFn = (params?: unknown, given?: unknown) => {
      const asked = (given && typeof given === 'object' ? given : {}) as Record<string, unknown>;
      const { dataset, space } = asked as OperationRunOptions;
      const preview = previewAsked(asked);
      const replacesPreview = previewsReplaced(asked);
      const history = preview ? undefined : undoAsked(asked, owner());
      // A preview the host cannot draw is nothing to run.
      if (preview && !previews) return Promise.resolve(undefined);
      return host.run(name, params && typeof params === 'object' ? (params as Record<string, unknown>) : undefined, {
        ...(typeof dataset === 'string' ? { dataset } : {}),
        ...(otherSpaces && typeof space === 'string' ? { space } : {}),
        admitChosen,
        ...(preview ? { preview } : {}),
        ...(replacesPreview && !preview ? { replacesPreview } : {}),
        ...(previews ? { previews } : {}),
        ...(history ? { history } : {}),
      });
    };
    /*
      A call that does not run — the person said no to the host's question, or nobody asked for it —
      replaces nothing either, so the previews it named stop being drawn now rather than at their
      backstop: a preview that outlives the cancel reads as the thing having happened.
    */
    const notRun = (args: unknown[]) => {
      const given = args[1];
      const keys = given && typeof given === 'object' ? previewsReplaced(given as Record<string, unknown>) : undefined;
      if (keys && previews) previews.end(keys);
    };
    let method = run;
    if (spec.destructive && options.onDestructive) {
      const guard = options.onDestructive;
      method = async (...args: unknown[]) => {
        if (await guard(path, args)) return run(...args);
        notRun(args);
        return undefined;
      };
    }
    const asked = spec.ambient ? method : gated(path, method, options.gesture, notRun);
    /*
      A preview writes nothing, so it is ambient — a colour under a pointer is nobody pressing — and
      never confirmed, even of a destructive operation: there is nothing to confirm until it is
      committed, and the commit is asked as any call is. It still needs the operation's group, since
      an operation the bag does not hold is not here to call.
    */
    const dot = name.indexOf('.');
    const namespace = name.slice(0, dot);
    (out[namespace] ??= {})[name.slice(dot + 1)] = (params?: unknown, given?: unknown) =>
      given && typeof given === 'object' && previewAsked(given as Record<string, unknown>)
        ? run(params, given)
        : asked(params, given);
  }
  return out;
}

/** Each bag's preview layer, for the host to drop when the surface it serves goes. */
const layers = new WeakMap<object, PreviewLayer>();

/** The renderer bindings a template reads records through, which a bag's previews are laid over. */
const PREVIEWED_READS = new Set(['$getEntity', '$getEntityForDataset', '$getEntitiesForDataset']);

/** One wrapper per lookup and layer, so a bag answers with the same function each time it is read. */
const previewedLookups = new WeakMap<PreviewLayer, WeakMap<object, unknown>>();

/** A binding lookup (`key` names which) whose classes' reads lay `previews` over what they read. */
function previewed(key: string, lookup: unknown, previews: PreviewLayer): unknown {
  if (typeof lookup !== 'function') return lookup;
  const byLookup = previewedLookups.get(previews) ?? new WeakMap<object, unknown>();
  previewedLookups.set(previews, byLookup);
  if (!byLookup.has(lookup)) byLookup.set(lookup, (withPredictedReads({ [key]: lookup }, previews) as never)[key]);
  return byLookup.get(lookup);
}

/**
 * Stop drawing everything a bag previewed — the surface it served has gone. A bag that is never
 * dropped keeps its previews until each one's backstop.
 */
export function dropPreviews(bag: object): void {
  layers.get(bag)?.clear();
}

/**
 * Build the bag a template renders against.
 *
 * Copies rather than proxies, so what a template can reach is decided once at construction and is
 * not a function of how it asks. A proxy would have to answer `has`/`get` for arbitrary keys, and
 * every such answer is an oracle. What is copied is the member itself — an accessor stays the
 * store's accessor — so a read through the bag is as reactive as one on the store.
 *
 * Three kinds of name come out: data (`record`, `ops`, `$query` through the bindings), the contract
 * namespaces (`navigation`, `viewState`, …, from {@link CONTRACT_HOMES}), and the stores, holding only
 * what no contract does.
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
  // The contract namespaces, filled from whichever of their stores the host passed.
  const contracts: Record<string, Record<string, unknown>> = {};
  /*
    What this bag's surface previews (`ops.<ns>.<name>(params, { preview: key })`): drawn into a layer
    of its own, which only this bag's data bindings lay over their reads. See `previews.ts` in
    `@we/entities` for why never the composition's predictions.
  */
  const previews = (stores.ops as OperationHost | undefined)?.previewLayer?.();
  if (previews) layers.set(bag, previews);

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
        // WE's chrome sees every member; anything below it — an installed app included, which is not
        // granted `chrome-only` — sees what the module marked public.
        get: () =>
          taggedModuleStores(
            stores[key] as Record<string, Record<string, unknown>>,
            !granted.has('chrome-only'),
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
        get: () => (host ? operationNamespaces(host, granted, options, previews) : {}),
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
      if (!descriptor) continue;
      if (previews && PREVIEWED_READS.has(key)) {
        // Read through the host's descriptor as before, with this bag's previews laid over each read.
        const read = () => (descriptor.get ? descriptor.get.call(stores) : descriptor.value) as unknown;
        Object.defineProperty(bag, key, { enumerable: true, get: () => previewed(key, read(), previews) });
        continue;
      }
      Object.defineProperty(bag, key, descriptor);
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
      // A contract member goes into its contract's namespace instead, and only there.
      const namespace = homed?.get(name);
      const into = namespace ? (contracts[namespace] ??= {}) : filtered;

      if (spec.kind === 'state') {
        /*
          Its read status beside it, granted with it: `recordTypes.declared` → `recordTypes.declaredStatus`.
          Not enumerable: a status belongs to its read rather than being a member, so a namespace lists
          its members alone.
        */
        if (namespace) {
          const read = statusReader(`${namespace}.${name}`, stores);
          Object.defineProperty(into, statusName(name), { enumerable: false, get: read });
        }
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
      if (spec.joinPrompt && options.onJoin) {
        const ask = options.onJoin;
        const bound = method;
        // Only text is a link: anything else is asked about as nothing, and joins nothing.
        method = async (...args: unknown[]) =>
          typeof args[0] === 'string' && args[0] && (await ask(args[0])) ? bound(...args) : REFUSED;
      }

      // Outermost, so the question is asked of the call as it arrives — before a destructive
      // confirmation, whose answer comes back after the press that asked has finished.
      into[name] = spec.ambient ? method : gated(path, method, options.gesture);
    }
    // Only a data door keeps a name of its own (`record`): every store member is in a contract.
    if (Object.keys(filtered).length) bag[key] = filtered;
  }
  if (contracts.history) ownHistory(contracts.history, stores.historyStore as HistoryStore | undefined, options);
  /*
    WE's app contracts under one root: `weApp.session` is `contracts['weApp.session']`. Every area
    is present, empty where the grant holds none of it, so a read of one is no value rather than a
    failed walk.
  */
  const weApp: Record<string, Record<string, unknown>> = {};
  for (const namespace of Object.keys(WE_APP_HOMES)) {
    weApp[namespace.slice('weApp.'.length)] = contracts[namespace] ?? {};
    delete contracts[namespace];
  }
  Object.assign(bag, contracts, { weApp });

  return bag as T;
}

/** The owner WE's own chrome records under. */
const CHROME_OWNER = () => 'we';

/**
 * The `history` namespace as one owner sees it: its own keys, by the names it gave them, and undo
 * and redo of those alone. The store holds every owner's keys in full (`HistoryStore`); this is
 * where a template's `canvas:<id>` becomes its own and no other template's.
 */
function ownHistory(history: Record<string, unknown>, store: HistoryStore | undefined, options: BuildBagOptions) {
  if (!store) return;
  const owner = options.owner ?? CHROME_OWNER;
  if ('of' in history)
    history.of = markReactive(() => {
      const prefix = store.scope(owner());
      const out: Record<string, unknown> = {};
      for (const [key, state] of Object.entries(store.of()))
        if (key.startsWith(prefix)) out[key.slice(prefix.length)] = state;
      return out;
    });
  for (const action of ['undo', 'redo'] as const) {
    const press = history[action] as AnyFn | undefined;
    if (press)
      history[action] = (key: unknown) =>
        typeof key === 'string' && key ? press(store.fullKey(owner(), key)) : undefined;
  }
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
 * A reference's root and member, and the classification the bag would build it from. A contract
 * namespace's member is classified where its store holds it; a contract member named under its store
 * has none, since the bag does not put it there.
 */
/**
 * Where a path a template writes lands on the surface: the name it is written under (a store, a
 * neutral namespace or `weApp.<area>`), its member, and the member's classification where WE keeps it.
 * `spec` is undefined for a member nothing classifies.
 */
export function classify(path: string): { store: string; member: string; spec: Classification | undefined } | null {
  const parts = path.split('.');
  // WE's app contracts are one segment deeper: `weApp.<area>.<member>`.
  const [store, member] = parts[0] === 'weApp' ? [`weApp.${parts[1] ?? ''}`, parts[2]] : parts;
  if (!store || !member) return null;
  if (store in WE_APP_HOMES) {
    const home = Object.keys(WE_APP_HOMES[store]).find((s) => WE_APP_HOMES[store][s].includes(member));
    return { store, member, spec: home ? TEMPLATE_SURFACE[home]?.[member] : undefined };
  }
  if (store in CONTRACT_HOMES) {
    const home = contractHome(store, member);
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
        !(root in CONTRACT_HOMES) &&
        root !== 'weApp' &&
        (EXPRESSION_ROOTS.has(root) || !/Store$/.test(root)))
    )
      continue;
    /*
      A contract namespace with a member no contract has: a row an enclosing `$each` bound under the
      same name (`as: 'layout'`, then `layout.name`), or a typo. Neither is a grant question — the
      validator, which knows the bound names, reports the second.
    */
    if (root in CONTRACT_HOMES && !contractHome(root, parsed.member)) continue;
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
