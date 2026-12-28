/**
 * RuntimeStore — the backend process's own settings, and the consent prompts it raises.
 *
 * The store over `RuntimeAdminPort`, in parts: how the backend is started (`runtime/executor.ts`), who
 * and what it lets in (`runtime/access.ts`), its peer network (`runtime/network.ts`), the consent
 * requests it raises (`runtime/consent.ts`), and what an earlier version stored (`runtime/recordUpgrade.ts`). One call runner (`runtime/calls.ts`) serves them all, so
 * the runtime's settings have one error line and each control spins for its own call. This file is the
 * interface and the composition. Administering models — the other port, `ModelAdminPort` — is
 * `ModelAdminStore`'s, with an error line of its own.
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
  AuthorizedApp,
  ConsentRequest,
  HostingRate,
  HostingSnapshot,
  HostingUser,
  InstalledLanguage,
  UnsupportedCapability,
} from '@we/backend-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import type { ActionOutcome } from '@we/schema-shared';

import type { Credential } from '../credential';
import { distinctSignal } from '../distinctSignal';
import type { PlatformAdapter } from '../platform/types';
import type { Toasts } from '../toasts';
import type { HostPrompts } from './prompts';
import { createRuntimeAccess } from './runtime/access';
import { createRuntimeCalls } from './runtime/calls';
import { createRuntimeConsent } from './runtime/consent';
import { createExecutorAdmin, type ExecutorConfigRow } from './runtime/executor';
import type {
  HostingAccountView,
  HostingLedgerNames,
  HostingRatesView,
  HostingReachabilityView,
  HostingWizardStep,
  HostingWizardView,
} from './runtime/hosting';
import { createHosting } from './runtime/hosting';
import type { HostingDashboardView } from './runtime/hostingDashboard';
import type { HostingEarnings } from './runtime/hostingEarnings';
import { createHostingPayout, type HostingPayoutView } from './runtime/hostingPayout';
import { createHostingServer, type HostingServerFields, type HostingServerView } from './runtime/hostingServer';
import type { HostingUserRow, HostingUsersSummary } from './runtime/hostingUsersView';
import type { HostingWalletView } from './runtime/hostingWalletView';
import { keepHostView } from './runtime/hostModeView';
import { createNetworkDiagnostics } from './runtime/network';
import { createRecordUpgrades, type RecordUpgradeRow, type UpgradableDataset } from './runtime/recordUpgrade';
import type { SessionStore } from './SessionStore';
import { settingsShown } from './shell/views';

export interface RuntimeStore {
  // Local desktop operator hosting. Index credentials never enter these members.

  canManageHosting: Accessor<boolean>;
  /**
   * The setup wizard's position and what it currently says: `step` (derived from node + account
   * state and the operator's confirmations), `stepErrors` per step, `busy`, the `progress` line of
   * the last action, and the node's refusal to turn hosting on (`blockReason`/`blockDetails`/
   * `blockRemedy`), which blocks the switch.
   */
  hostingWizard: Accessor<HostingWizardView>;
  /** Reopen a completed step (e.g. 'mode' or 'prices' from the dashboard). */
  hostingWizardEdit: (step: HostingWizardStep) => void;
  /** Confirm the 'mode'/'prices' step, or close an edit, and advance. */
  hostingWizardContinue: () => void;
  /**
   * The public address check: `publicUrl` as typed, the `status` line the step shows, whether the
   * typed URL is the one that last `verified`, whether it is reachable on a `private` network only
   * (not to be published to the index), and the `outcome` of the last check.
   */
  hostingReachability: Accessor<HostingReachabilityView>;
  hostingPublicUrlChanged: (input: string) => void;
  hostingVerifyReachability: (input: string) => Promise<ActionOutcome>;
  hostingRecheckReachability: () => void;
  hostingError: Accessor<string>;
  /** Step where hostingError() belongs, for inline display; null when no error. */
  hostingErrorStep: Accessor<HostingWizardStep | null>;
  hostingSnapshot: Accessor<HostingSnapshot | null>;
  hostingTerms: Accessor<string>;
  /** The hosting-index account: the address it is under and where verification stands. */
  hostingAccount: Accessor<HostingAccountView>;
  /** Whether the node hosts other people; null until read (or when the node cannot tell). */
  hostingEnabled: Accessor<boolean | null>;
  hostingSetEnabled: (enabled: boolean) => Promise<ActionOutcome>;
  hostingFreeAccess: Accessor<boolean>;
  /** What the node's ledger is called, its unit and how an address on it looks; null on a node with no ledger. */
  hostingLedger: Accessor<HostingLedgerNames | null>;
  /** The saved rate table, as the backend lists it; templates read the editor through `hostingRates`. */
  hostingRawRates: Accessor<HostingRate[]>;
  /** The rate editor: the metered `rows`, the saved entries nothing meters, whether a row is `unsaved`. */
  hostingRates: Accessor<HostingRatesView>;
  hostingUsers: Accessor<HostingUser[]>;
  /** Re-read everything; the store loads on entry and after each action, a template never calls this. */
  hostingLoad: () => Promise<void>;
  hostingSignup: (email: string, accepted: boolean) => Promise<void>;
  hostingLogin: (email: string) => Promise<void>;
  hostingVerify: (code: string) => Promise<ActionOutcome>;
  hostingResend: () => Promise<ActionOutcome>;
  hostingSignOut: () => void;
  hostingDelete: (confirmation: string) => Promise<ActionOutcome>;
  hostingJoin: (replaceConfirmation?: string) => Promise<ActionOutcome>;
  hostingSetFreeAccess: (enabled: boolean) => Promise<ActionOutcome>;
  hostingSetRate: (description: string, price: string) => Promise<ActionOutcome>;
  /** Re-read the wallet and its history; for the host and tests, a template never calls this. */
  hostingLoadWallet: () => Promise<ActionOutcome>;
  hostingSaveSuggestedRates: () => Promise<ActionOutcome>;
  hostingEarnings: Accessor<HostingEarnings | null>;
  /** Hosting is on for this node: the app shows the host dashboard (`host` view) instead of the person's own UI. */
  hostMode: Accessor<boolean>;
  /** In host mode, and hosting is free for everyone (not paid with the ledger's currency). */
  hostFree: Accessor<boolean>;
  /**
   * Whether the node hosts, read once per backend port at start so a host opens on its dashboard;
   * a failed read is retried on the timers' backoff, then on a slower recovery cadence until the
   * node answers or the store is gone.
   */
  hostingReadEnabled: () => Promise<void>;
  /** Hosting was turned on by `hostingSetEnabled` (Settings), not found already on at start; `keepHostView` picks the host view's first page on it. */
  hostingEnabledFromSettings: Accessor<boolean>;
  /** The node can pay earnings out automatically (`HostingAdminPort.payout`, ad4m#2274); false until it says so. */
  hostingPayoutSupported: Accessor<boolean>;
  /** Automatic payout: settings with times in local time, where it stands, the next run and the log. */
  hostingPayout: Accessor<HostingPayoutView>;
  /** Reads the payout settings, status and log. Answers whether the read completed. */
  hostingPayoutLoad: () => Promise<boolean>;
  /** Saves a new payout address once its last four characters are typed back; pauses payouts until one by hand succeeds. Answers whether it was saved. */
  hostingPayoutSetAddress: (address: string, lastFour: string) => Promise<boolean>;
  hostingPayoutSetEnabled: (enabled: boolean) => Promise<boolean>;
  /** Saves the daily times (local `HH:MM`, comma-separated) and the amounts; a null argument keeps the stored value — pass it for a field not edited since the editor opened. `expectedRev` is the revision the editor opened at: a settings change since refuses the save. Answers whether it was saved. */
  hostingPayoutSetSchedule: (
    timesLocal: string | null,
    keepBalance: string | null,
    minAmount: string | null,
    maxAmount: string | null,
    expectedRev?: number,
  ) => Promise<boolean>;
  /** Pays out now, past the threshold and the cap; confirms a new address when it succeeds. */
  hostingPayoutNow: () => Promise<boolean>;
  /** The host dashboard: user counts, who is online, earnings on the loaded page, balance, what needs attention. */
  hostingDashboard: Accessor<HostingDashboardView>;
  /** The pending transfer, described; empty when none awaits confirmation. */
  hostingTransferReview: Accessor<string>;
  /** The pending transfer's resolved recipient (a hosted user's email already read as their wallet address); empty when none. */
  hostingTransferRecipient: Accessor<string>;
  hostingReviewTransfer: (recipient: string, amount: string) => Promise<ActionOutcome>;
  hostingCancelTransfer: () => void;
  hostingConfirmTransfer: (confirmation: string) => Promise<ActionOutcome>;
  /** Hosted users as the page lists them: online first, with last seen, standing and what they paid. */
  hostingUserRows: Accessor<HostingUserRow[]>;
  /**
   * Where the last hosted-users read stands: `idle` before one, `ok` after a success, `failed`
   * after a read error — a failed read is not "nobody signed up".
   */
  hostingUsersRead: Accessor<'idle' | 'ok' | 'failed'>;
  hostingUsersSummary: Accessor<HostingUsersSummary>;
  /** The node's wallet: balance, receive address, in/out totals and entries of the loaded page. */
  hostingWalletView: Accessor<HostingWalletView>;
  /**
   * Gives or ends free access for one hosted user (by DID), then re-reads the users. Answers the
   * action's outcome — `done` on a save; `refused` when it was refused (`why: 'stale'` when the
   * list was just re-read and the values on it are current).
   */
  hostingSetUserFreeAccess: (did: string, enabled: boolean) => Promise<ActionOutcome>;
  /**
   * Sets one hosted user's credits (by DID) from typed text, then re-reads the users. Answers the
   * action's outcome — `done` on a save; `refused` when it was refused (`why: 'stale'` when the
   * list was just re-read and the values on it are current).
   */
  hostingSetUserCredits: (did: string, amount: string) => Promise<ActionOutcome>;
  /** The operator's payout address, kept on this device only; empty when none. */
  hostingPayoutAddress: Accessor<string>;
  /** Saves (or, empty, removes) the payout address; refuses text that is not a ledger address. */
  hostingSetPayoutAddress: (address: string) => Promise<ActionOutcome>;

  // Hosting server: the executor's HTTPS/WSS listener and SMTP account (`multi_user_config`), applied
  // by a restart. The SMTP password is read from the host credential, never an argument or a field.
  /** Copy the node's AI-agent setup instructions; answers whether they made it onto the clipboard. */
  hostingCopyAgentInstructions: (publicUrl: string) => Promise<boolean>;
  /** The "copied" tick; kept for the host and tests — the template keeps its own. */
  hostingAgentInstructionsCopied: Accessor<boolean>;
  /**
   * The connection-settings editor: `fields` as typed (defaults: TLS port 12001, SMTP port 587),
   * the `status`/`error` lines, `busy`, `restartPending`, and `can` — what this host offers of
   * configure/chooseFile/saveSmtpPassword/restart.
   */
  hostingServer: Accessor<HostingServerView>;
  hostingServerSet: (field: keyof HostingServerFields, value: string | boolean) => void;
  /** Ask the host for a path: TLS certificate, TLS key, or an SMTP password file. */
  hostingChooseServerFile: (kind: 'cert' | 'key' | 'smtp-password') => Promise<void>;
  /**
   * Write TLS/SMTP into a fresh read of `multi_user_config`, keeping `enabled` and unknown keys. A typed
   * password goes to the host's owner-only file; none typed keeps the configured `password_file`.
   */
  hostingSaveServerSettings: () => Promise<void>;
  /** Restart the executor, then re-check the public URL (after the window reload, where there is one). */
  hostingRestartServer: (publicUrl: string) => Promise<void>;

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
  /**
   * How the backend starts can be changed: this host starts it, or it is a server this person
   * operates and reached by its address. False on web, where the app connects to an executor someone
   * else started, and on a server where this person is only an agent.
   */
  canConfigureExecutor: Accessor<boolean>;
  /**
   * The backend is a server reached by its address, not one this computer runs. The executor
   * settings are that server's, and what only its own machine may change is shown and not offered.
   */
  executorOnServer: Accessor<boolean>;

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
  /**
   * Restart can be offered: the host starts the backend, or the server has not refused it. A server
   * restarts only from its own machine by default, and once it has said so Restart is not offered.
   */
  canRestartExecutor: Accessor<boolean>;
  /** The backend can bring records an earlier version stored up to date. */
  canUpgradeRecords: Accessor<boolean>;
  /** The datasets the last check found something in. Empty until one runs. */
  recordUpgrades: Accessor<RecordUpgradeRow[]>;
  /** What the last check or upgrade did, for display. Empty until one runs. */
  recordUpgradeStatus: Accessor<string>;
  /** The consent request awaiting a decision, if any. Schemas render a modal on this. */
  pendingConsent: Accessor<ConsentRequest | null>;
  /** A secret returned by an approval that must be relayed to the asker by hand. */
  consentSecret: Accessor<string>;

  // ── Actions ──────────────────────────────────────────────────────────────────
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
  /**
   * Start the backend over so the written settings take effect. On this computer the window reloads,
   * so it does not return; on a server it asks the server's supervisor and returns, with no reload.
   */
  restartExecutor: () => Promise<void>;
  /** Write one key of the config file. Takes the row's key and the control's value; empty clears it. */
  setExecutorConfigValue: (key: string, value: unknown) => Promise<void>;
  /** Read the newest lines of the backend's log. */
  loadExecutorLogTail: (lines?: number) => Promise<void>;
  setExecutorLogVisible: (visible: boolean) => void;
  executorLogError: Accessor<string>;
  canManageExecutorLogs: Accessor<boolean>;
  openExecutorLogFolder: () => Promise<void>;
  exportExecutorLogs: () => Promise<void>;
  setLogPreset: (preset: string) => Promise<void>;
  canSetExecutorLogFilter: Accessor<boolean>;
  executorLogFilterStatus: Accessor<string>;
  executorLogFilterError: Accessor<string>;
  loadExecutorLogFilter: () => Promise<void>;
  revertExecutorLogFilter: () => Promise<void>;
  /** Look through every dataset for records in an earlier form. Writes nothing. */
  checkRecordUpgrades: () => Promise<void>;
  /** Upgrade one dataset's records, for everybody who shares it. */
  upgradeRecords: (datasetId: string) => Promise<void>;
  approveConsent: () => Promise<void>;
  denyConsent: () => Promise<void>;
  dismissConsentSecret: () => void;
}

/** What the runtime store reads of the session. */
export type RuntimeSession = Pick<SessionStore, 'backendPorts'>;

/** What it reads of the shell store: whether the settings overlay is open. */
export interface RuntimeShell {
  activeView: Accessor<string | null>;
  /** Opens the host dashboard when hosting turns on, and closes it when it turns off. */
  openView?: (id: string, path?: string) => void;
  closeView?: () => void;
  /** WE's settings panel: Settings is on screen while it is open, as while its page is. */
  appSettingsOpen?: Accessor<boolean>;
  closeAppSettings?: () => void;
}

/** What it reads of the chat store: the narrow window's chat sheet, drawn over whichever view is up. */
export interface RuntimeChat {
  sheet: Accessor<unknown>;
  closeSheet: () => void;
}

export interface RuntimeStoreDeps {
  reactivity: ReactivityPort;
  toasts: Pick<Toasts, 'success' | 'error'>;
  /** The host's hold on the backend it starts, where it starts one, and the clipboard. */
  platform: Pick<PlatformAdapter, 'executor' | 'copyText' | 'timers'> &
    Partial<Pick<PlatformAdapter, 'platform' | 'storage' | 'now'>>;
  credential?: Credential;
  /** The host field the SMTP password is typed into (`CredentialField purpose="hosting-smtp"`). */
  smtpCredential?: Credential;
  sessionStore: RuntimeSession;
  shellStore: RuntimeShell;
  /** The narrow window's chat sheet: outside the view stack, so host mode closes it itself. */
  chatStore?: RuntimeChat;
  /** The host's safety prompts, where the consent dialog's state is held. */
  prompts: Pick<HostPrompts, 'cell'>;
  /** Every dataset this agent holds, read when an upgrade of their records is asked for. */
  datasets: () => readonly UpgradableDataset[];
}

/*
  The parts, in the order they are built: the call runner every part shares; who and what the node
  lets in, how it is started, its network, and the consent requests it raises, which read the app list
  again after an approval.
*/
export function createRuntimeStore(deps: RuntimeStoreDeps): RuntimeStore {
  const { reactivity, toasts, platform, prompts } = deps;
  const { memo, effect, untrack, onCleanup } = reactivity;
  const session = deps.sessionStore;
  const shell = deps.shellStore;
  const calls = createRuntimeCalls(reactivity);
  const runtime = () => session.backendPorts()?.runtime;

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
  const hosting = createHosting({
    storage: platform.storage,
    reactivity,
    port: () => runtime()?.hosting,
    desktop: platform.platform === 'electron' || platform.platform === 'tauri',
    timers: platform.timers,
    credential: deps.credential,
    now: platform.now,
    // The reachability step's Verify checks the same files the server-settings save checks.
    checkServerFiles: () => hostingServer.checkServerFiles(),
    // A verified address is one people can sign in at: the executor lists it among its public origins.
    allowOrigin: (publicUrl, origin, options) => hostingServer.allowPublicOrigin(publicUrl, origin, options),
    // Hosting data polls while a page that shows it is open: Settings sections, and the host pages.
    live: () => settingsShown(shell) || shell.activeView() === 'host',
  });
  const payout = createHostingPayout({
    reactivity,
    port: () => runtime()?.hosting?.payout,
    allowed: hosting.canManageHosting,
    timers: platform.timers,
    now: platform.now ?? (() => 0),
  });
  const hostingServer = createHostingServer({
    reactivity,
    copyText: platform.copyText,
    platformName: platform.platform,
    runtime,
    desktop: platform.platform === 'electron' || platform.platform === 'tauri',
    executorHost: () => platform.executor,
    credential: deps.smtpCredential,
    storage: platform.storage,
    timers: platform.timers,
    now: platform.now,
    verify: hosting.hostingVerifyReachability,
    verified: () => hosting.hostingReachability().verified,
    reachabilityStatus: () => hosting.hostingReachability().status,
    hostingBusy: () => hosting.hostingWizard().busy,
    afterWrite: () => void executor.loadExecutorSettings(),
    publicUrl: () => hosting.hostingReachability().publicUrl,
  });
  const consent = createRuntimeConsent({ reactivity, calls, runtime, prompts, access });

  const recordUpgrades = createRecordUpgrades({
    reactivity,
    calls,
    port: () => session.backendPorts()?.recordUpgrade,
    datasets: deps.datasets,
  });

  // A boolean, so the loading effect below follows whether the server can be configured and not the
  // whole view, which changes with every edit and every load (`busy`, `fields`).
  const canConfigureHostingServer = memo(() => hostingServer.hostingServer().can.configure);

  // ── On-demand loading ────────────────────────────────────────────────────────
  // The schema language has no mount hook, and the alternatives are both worse than this: loading
  // at boot spends round trips on data most sessions never look at, while a "Load" button in each
  // section makes the page start empty and asks the user to do the app's job. Opening the settings
  // overlay is the actual demand signal, and it is already reactive state. The model-admin store
  // keeps its own, since its sections are also on a first run's AI step.
  effect(() => {
    if (!settingsShown(shell) && shell.activeView() !== 'host') return;
    // A new backend is read afresh; the reads themselves are not what the effect follows.
    void session.backendPorts();
    const wanted = {
      hosting: hosting.canManageHosting(),
      hostingServer: canConfigureHostingServer(),
      trust: access.canManageTrust(),
      apps: access.canManageApps(),
      languages: access.canManageLanguages(),
      executor: executor.members.canConfigureExecutor(),
    };
    untrack(() => {
      if (wanted.hosting) void hosting.hostingLoad();
      if (wanted.hostingServer) void hostingServer.loadHostingServer();
      if (wanted.trust) void access.loadTrustedAgents();
      if (wanted.apps) void access.loadAuthorizedApps();
      if (wanted.languages) void access.loadLanguages();
      if (wanted.executor) void executor.loadExecutorSettings();
    });
  });

  // ── Host mode ────────────────────────────────────────────────────────────────
  // Whether the node hosts is read at start (that one read, not the whole hosting state), so a host
  // opens on its dashboard rather than on the person's spaces. What is followed is the connection
  // itself: a reset — the port leaving, or coming back as the same object — detects afresh, and a
  // failed read is retried on the timers' backoff, then on a slower recovery cadence until the
  // node answers or the store is gone.
  effect(() => {
    void runtime()?.hosting;
    untrack(() => void hosting.hostingReadEnabled());
  });
  keepHostView({
    reactivity,
    hostMode: hosting.hostMode,
    enabledFromSettings: hosting.hostingEnabledFromSettings,
    shell,
    chat: deps.chatStore,
  });

  // The node pushes nothing when a payout fails: while the host view is open, its status is read again.
  effect(() => {
    if (shell.activeView() !== 'host' || !hosting.hostMode()) return;
    const stop = untrack(() => payout.startPolling());
    onCleanup(stop);
  });

  return {
    ...access,
    ...hosting,
    ...payout.members,
    ...(({ loadHostingServer: _load, checkServerFiles: _check, ...members }) => members)(hostingServer),
    hostingLoad: async () => {
      await Promise.all([hosting.hostingLoad(), hostingServer.loadHostingServer()]);
    },
    ...executor.members,
    ...network,
    ...consent,
    ...recordUpgrades,
    canAdminister,
    unsupportedCapabilities,
    pending: calls.pending,
    loading: calls.loading,
    error: calls.error,
  };
}
