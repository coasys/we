/** Local operator hosting flow. Secrets stay in host memory, never in the template bag or storage. */
import type {
  HostingAdminPort,
  HostingBalance,
  HostingHistory,
  HostingLedgerPort,
  HostingModel,
  HostingRate,
  HostingSnapshot,
  HostingUser,
  HostingWallet,
} from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';
import { type ActionOutcome, done, fromError, pending, refused } from '@we/schema-shared';

import type { Credential } from '../../credential';
import {
  type BetaTerms,
  HostingIndexClient,
  type HostSession,
  isEmailUnverifiedError,
} from '../../hosting/indexClient';
import type { PlatformStorage, PlatformTimers } from '../../platform/port';
import type { RuntimeStore } from '../RuntimeStore';
import { deriveHostingDashboard } from './hostingDashboard';
import { summarizeEarnings } from './hostingEarnings';
import {
  type HostingRateRow,
  meteredRateRows,
  parseRatePrice,
  ratesWith,
  ratesWithDefaults,
  unmeteredRates,
  withUnit,
} from './hostingRates';
import { describeTransfer, reviewTransfer, TRANSFER_CONFIRMATION, type TransferReview } from './hostingTransfer';
import { hostingUserRows, hostingUsersSummary } from './hostingUsersView';
import { type HostingReadStatus, hostingWalletView } from './hostingWalletView';

export type HostingMembers = Pick<
  RuntimeStore,
  | 'canManageHosting'
  | 'hostingReachability'
  | 'hostingPublicUrlChanged'
  | 'hostingVerifyReachability'
  | 'hostingRecheckReachability'
  | 'hostingWizard'
  | 'hostingError'
  | 'hostingErrorStep'
  | 'hostingSnapshot'
  | 'hostingTerms'
  | 'hostingAccount'
  | 'hostingEnabled'
  | 'hostingSetEnabled'
  | 'hostingWizardEdit'
  | 'hostingWizardContinue'
  | 'hostingFreeAccess'
  | 'hostingLedger'
  | 'hostingRawRates'
  | 'hostingRates'
  | 'hostingUsers'
  | 'hostingLoad'
  | 'hostingSignup'
  | 'hostingLogin'
  | 'hostingVerify'
  | 'hostingResend'
  | 'hostingSignOut'
  | 'hostingDelete'
  | 'hostingJoin'
  | 'hostingSetFreeAccess'
  | 'hostingSetRate'
  | 'hostingLoadWallet'
  | 'hostingSaveSuggestedRates'
  | 'hostingEarnings'
  | 'hostingTransferReview'
  | 'hostingTransferRecipient'
  | 'hostingReviewTransfer'
  | 'hostingCancelTransfer'
  | 'hostingConfirmTransfer'
  | 'hostMode'
  | 'hostFree'
  | 'hostingReadEnabled'
  | 'hostingEnabledFromSettings'
  | 'hostingDashboard'
  | 'hostingUserRows'
  | 'hostingUsersRead'
  | 'hostingUsersSummary'
  | 'hostingWalletView'
  | 'hostingSetUserFreeAccess'
  | 'hostingSetUserCredits'
  | 'hostingPayoutAddress'
  | 'hostingSetPayoutAddress'
>;

export type HostingWizardStep =
  'off' | 'mode' | 'account' | 'verify' | 'join' | 'prices' | 'reachability' | 'dashboard';

/** The setup wizard's position and what it currently says, as the template reads it. */
export interface HostingWizardView {
  /** Setup wizard position, derived from node + account state and the operator's confirmations. */
  step: HostingWizardStep;
  /** Per-step failures and the error of the last action, keyed by the step they belong to. */
  stepErrors: Partial<Record<HostingWizardStep, string>>;
  /** A hosting call is in flight. */
  busy: boolean;
  /** The one-line progress message of the last action; empty when there is nothing to say. */
  progress: string;
  /** Why the node refused to turn hosting on, when the backend could explain it; blocks the switch. */
  blockReason: string;
  /** The refusal as the node sent it. */
  blockDetails: string;
  /** What the operator can do about the refusal, in the backend's words. */
  blockRemedy: string;
}

/** The public address check, as the template reads it. */
export interface HostingReachabilityView {
  /** The public URL as typed; written back by `hostingPublicUrlChanged` and `hostingVerifyReachability`. */
  publicUrl: string;
  /** Where the check stands, in a sentence; the step's own error surface. */
  status: string;
  /** The typed URL is the one that last verified; void when the URL changes. */
  verified: boolean;
  /** The verified URL is reachable on a private network only; it must not be published to the index. */
  private: boolean;
  /** Where the last reachability check stands: idle, checking, success or failure. */
  outcome: 'idle' | 'checking' | 'success' | 'failure';
  /**
   * The setup does not wait on a check for this URL: it verified on this connection. A saved
   * address restored from an earlier run is only a candidate — it fills the field and is re-checked
   * in the background, and until that check answers `verified` it does not settle the step.
   */
  settled: boolean;
}

/** The hosting-index account, as the template reads it. */
export interface HostingAccountView {
  email: string;
  stage: 'signed-out' | 'verify' | 'ready';
}

/** The host-rate editor's view: the metered rows, the saved entries nothing meters, whether some row is unsaved. */
export interface HostingRatesView {
  /** One row per operation the node bills, as the backend lists them (`HostingAdminPort.meteredOperations`). */
  rows: HostingRateRow[];
  /** Saved rates no billing path reads. */
  unmetered: HostingRate[];
  /** Some metered row has no saved rate. */
  unsaved: boolean;
}

export const EMAIL_UNVERIFIED_MESSAGE =
  'The hosting index needs your email verified before this node can join. Enter the code from the email, or send a new one.';

/** Pure wizard derivation, exported for tests. */
export function deriveWizardStep(s: {
  enabled: boolean | null;
  joined: boolean;
  free: boolean;
  stage: 'signed-out' | 'verify' | 'ready';
  modeConfirmed: boolean;
  pricesConfirmed: boolean;
  ratesUnsaved: boolean;
  editing: HostingWizardStep | null;
  /** The typed URL verified on this connection (see `HostingReachabilityView.settled`). */
  reachabilityVerified?: boolean;
  /**
   * This device finished the setup once (it reached the dashboard), so a restart does not replay
   * it. Counts only while the node still holds what the setup made: hosting on and, for paid
   * hosting, a joined network. The free/paid mode is the node's own answer.
   */
  setupDone?: boolean;
}): HostingWizardStep {
  if (s.enabled !== true) return 'off';
  const complete = !!s.setupDone && (s.free || s.joined);
  // A step opens again only through its edit button; a finished setup otherwise always opens on
  // the dashboard, where an unverified address is a warning, not a step.
  if (s.editing && s.editing !== 'off' && (s.editing !== 'dashboard' || s.reachabilityVerified || complete))
    return s.editing;
  if (complete) return 'dashboard';
  if (!s.modeConfirmed && !s.joined) return 'mode';
  if (s.free) return s.reachabilityVerified ? 'dashboard' : 'reachability';
  if (s.stage === 'verify') return 'verify';
  if (!s.joined) {
    if (s.stage === 'signed-out') return 'account';
    return 'join';
  }
  if (!s.pricesConfirmed && s.ratesUnsaved) return 'prices';
  return s.reachabilityVerified ? 'dashboard' : 'reachability';
}

export interface HostingDeps {
  reactivity: ReactivityPort;
  /**
   * Keeps the public URL across node restarts and app starts — only one the node's endpoint check
   * accepted, so a typed draft with credentials in it never reaches storage.
   */
  storage?: Pick<PlatformStorage, 'getItem' | 'setItem' | 'removeItem' | 'setItemDurable'>;
  port: () => HostingAdminPort | undefined;
  /** Separate UI gate: a web connection never acquires the desktop's operator area. */
  desktop: boolean;
  /** The platform's timers, for the reachability probe's time limits. */
  timers: PlatformTimers;
  credential?: Credential;
  /**
   * The connection form's file check (hostingServer's): why a named TLS/SMTP file is unusable,
   * or null when everything the form names is fine. The per-field errors are the check's own to
   * draw. Optional — a form that cannot check files asks nothing.
   */
  checkServerFiles?: () => Promise<string | null>;
  index?: HostingIndexClient;
  /**
   * The Hosting page is on screen: while it is and hosting is on, hosted users and the wallet are
   * re-read every {@link HOSTING_POLL_MS}. Absent: no polling.
   */
  live?: () => boolean;
  /**
   * The clock "last seen" and "online" are measured against (`platform.now`). Absent: nobody is
   * shown online and "last seen" is the node's own timestamp, not an age.
   */
  now?: () => number;
}

/** How often the open Hosting page re-reads hosted users and the wallet. */
export const HOSTING_POLL_MS = 60_000;

/**
 * The waits before each re-read of a wallet that has not answered yet, about a minute in all: a node
 * just started answers its users long before its ledger, whose cell is still starting. After them the
 * page's own {@link HOSTING_POLL_MS} poll goes on asking.
 */
export const HOSTING_WALLET_RETRY_MS: readonly number[] = [2_000, 4_000, 8_000, 10_000, 10_000, 10_000, 10_000, 10_000];

/** What a step that needs the ledger says on a node that has none. */
export const NO_LEDGER = 'This node cannot charge for hosting: it has no ledger to join. It can still host for free.';

/** How often the dashboard's online-window clock advances — much finer than the 10-minute window. */
export const DASHBOARD_CLOCK_MS = 30_000;

/**
 * The waits before each retry of a failed start-up `hostingEnabled` read: a node still starting is
 * asked a few times on the timers, then left for the slower recovery cadence.
 */
export const HOSTING_DETECT_BACKOFF_MS: readonly number[] = [1_000, 2_000, 4_000];

/**
 * Once the start-up backoff is spent, how often a node that has not answered is asked again: an
 * executor that recovers late still opens host mode, rather than waiting on the load Settings
 * runs on open.
 */
export const HOSTING_DETECT_RECOVERY_MS = 30_000;

/** The node's ledger, or the reason a paid step cannot run without one. */
function ledgerOf(port: HostingAdminPort): HostingLedgerPort {
  if (!port.ledger) throw new Error(NO_LEDGER);
  return port.ledger;
}

/** What the ledger is called, the unit it counts in and how an address on it looks, as the hosting screens name them. */
export interface HostingLedgerNames {
  currency: string;
  unit: string;
  addressHint: string;
}

/** Storage key of the public URL the operator typed. */
export const HOSTING_PUBLIC_URL_KEY = 'we.hosting.publicUrl';
/**
 * Storage key set once the setup reached the dashboard on this device. Only a mark: whether the
 * setup is still complete is read from the node each time (see `deriveWizardStep`'s `setupDone`).
 */
export const HOSTING_SETUP_DONE_KEY = 'we.hosting.setupDone';
/** Storage key of the operator's payout address. Kept on this device only; the node stores none. */
export const HOSTING_PAYOUT_ADDRESS_KEY = 'we.hosting.payoutAddress';

/** Credits as an operator typed them: a finite number, zero or more; otherwise why not. */
export function parseCredits(text: string): number | string {
  const trimmed = text.trim();
  const n = Number(trimmed);
  if (trimmed === '' || !Number.isFinite(n)) return 'Enter the credits as a number.';
  if (n < 0) return 'Credits cannot be negative.';
  return n;
}

/**
 * Whether `input` may be written to storage: an address without credentials, query or fragment
 * that the node's own endpoint check (when a node is there) accepts. Anything else stays a draft.
 */
export function storablePublicUrl(input: string, port: HostingAdminPort | undefined): boolean {
  let url: URL;
  try {
    // A bare host name is accepted (the endpoint check reads it as https://): store it as typed.
    const address = input.trim();
    url = new URL(address.includes('://') ? address : `https://${address}`);
  } catch {
    return false;
  }
  if (url.username || url.password || url.search || url.hash) return false;
  try {
    port?.publicEndpoint(input);
    return true;
  } catch {
    return false;
  }
}

/** The stored public URL; a legacy value that is not storable (e.g. a raw draft) is cleared. */
function storedPublicUrl(deps: HostingDeps): string {
  const stored = deps.storage?.getItem(HOSTING_PUBLIC_URL_KEY) ?? '';
  if (stored && storablePublicUrl(stored, deps.reactivity.untrack(deps.port))) return stored;
  if (stored) deps.storage?.removeItem(HOSTING_PUBLIC_URL_KEY);
  return '';
}

/**
 * Whether the setup-done marker answers for the address it was bound to: it holds the URL verified
 * when the setup finished, so a stored draft that was never verified does not reopen the
 * dashboard. A legacy `'true'` marker (written before the marker was bound) still counts — its
 * stored URL at least passed the node's endpoint check.
 */
function setupDoneFor(deps: HostingDeps, storedUrl: string): boolean {
  const marker = deps.storage?.getItem(HOSTING_SETUP_DONE_KEY);
  return marker === 'true' || (marker != null && marker === storedUrl);
}

export function createHosting(deps: HostingDeps): HostingMembers {
  const { reactivity: r, credential } = deps;
  /** Minutes to add to UTC for local time, at an instant or at the platform's now; UTC without a clock. */
  const localOffset = (at?: number) => {
    const t = at ?? deps.now?.();
    return t === undefined ? 0 : -new Date(t).getTimezoneOffset();
  };
  const index = deps.index ?? new HostingIndexClient();
  const storedUrl = storedPublicUrl(deps);
  const [blockReason, setBlockReason] = r.signal('');
  const [blockDetails, setBlockDetails] = r.signal('');
  const [blockRemedy, setBlockRemedy] = r.signal('');
  const [publicUrl, setPublicUrl] = r.signal(storedUrl);
  // The address an earlier run stored: a candidate, not a verified one. It fills the field and is
  // re-checked in the background once per connection; the setup holds on it until that check
  // answers. Cleared when the field is cleared.
  const [restoredUrl, setRestoredUrl] = r.signal(storedUrl);
  const [verifiedUrl, setVerifiedUrl] = r.signal('');
  const [verifiedReach, setVerifiedReach] = r.signal<'' | 'private' | 'public'>('');
  const [reachabilityStatus, setReachabilityStatus] = r.signal('Not verified.');
  const [reachabilityOutcome, setReachabilityOutcome] = r.signal<'idle' | 'checking' | 'success' | 'failure'>('idle');
  const reachabilityVerified = r.memo(() => !!verifiedUrl() && verifiedUrl() === publicUrl());
  const reachabilityPrivate = r.memo(() => reachabilityVerified() && verifiedReach() === 'private');
  // Only a check that passed on this connection settles the step: a restored address must verify
  // again before a first-time setup moves past reachability (a finished setup opens on the
  // dashboard regardless — `deriveWizardStep`'s `setupDone`).
  const reachabilitySettled = r.memo(() => reachabilityVerified());
  let probeGeneration = 0;
  /** The restored URL was re-checked on this connection already. */
  let autoChecked = false;
  const [busy, setBusy] = r.signal(false);
  /**
   * The live `run`, by token: only its own settle clears `busy`. A reset frees the lock a dead
   * connection's run still holds — and that run's late settle then frees nothing a new run took.
   */
  let activeRun: { port: HostingAdminPort | undefined } | undefined;
  const [error, setError] = r.signal('');
  const [progress, setProgress] = r.signal('');
  const [snapshot, setSnapshot] = r.signal<HostingSnapshot | null>(null);
  const [terms, setTerms] = r.signal<BetaTerms | null>(null);
  const [email, setEmail] = r.signal('');
  const [stage, setStage] = r.signal<'signed-out' | 'verify' | 'ready'>('signed-out');
  const [free, setFree] = r.signal(false);
  /** Whether `free` reflects the executor: set by a successful read or write, never by the default. */
  let modeKnown = false;
  /** The last `models()` failure; only a successful `models()` read clears it. */
  let modelsError = '';
  const [rates, setRates] = r.signal<HostingRate[]>([]);
  const [users, setUsers] = r.signal<HostingUser[]>([]);
  // The last committed hosting write came from `hostingSetEnabled` (Settings), true; from the
  // start-up read or another client, false — the host view picks its first page on it.
  const [enabledFromSettings, setEnabledFromSettings] = r.signal(false);
  /** The newest structured balance known — from the snapshot read, then each successful wallet read. */
  const [balance, setBalance] = r.signal<HostingBalance | null>(null);
  const [models, setModels] = r.signal<HostingModel[]>([]);
  const [rawHistory, setRawHistory] = r.signal<HostingHistory | null>(null);
  const [rawWallet, setRawWallet] = r.signal<HostingWallet | null>(null);
  /**
   * Where the balance and history reads stand, as `usersRead` does for the users: an empty balance is
   * "none yet" only on 'ok'. A failed re-read keeps the last answer beside its 'failed'.
   */
  const [balanceStatus, setBalanceStatus] = r.signal<HostingReadStatus>('idle');
  const [historyStatus, setHistoryStatus] = r.signal<HostingReadStatus>('idle');
  /** The wait before the next re-read of an unanswered wallet, and how many were spent. */
  let walletRetry: ReturnType<PlatformTimers['setTimeout']> | undefined;
  let walletRetries = 0;
  const [payout, setPayout] = r.signal(deps.storage?.getItem(HOSTING_PAYOUT_ADDRESS_KEY) ?? '');
  const [transfer, setTransfer] = r.signal<TransferReview | null>(null);
  /** Where the last hosted-users read stands: a failed one is not "nobody signed up". */
  const [usersRead, setUsersRead] = r.signal<'idle' | 'ok' | 'failed'>('idle');
  /**
   * The last failure of the users / wallet+history read, each cleared by its own next success:
   * the dashboard's error line is theirs, surviving `run`'s per-step clearing.
   */
  const readErrors: { users?: string; wallet?: string } = {};
  /**
   * A users write may have committed while its re-read failed: the next per-user write must read
   * first, then refuse once, so nothing is written against a value the node no longer holds.
   */
  let usersStale = false;
  /**
   * Issue/apply ordering for the users reads: an answer or failure older than the newest applied
   * read is dropped. Failures do not order — a fresher answer outranks an older read's miss, but
   * an older read's late answer still fills what no newer one gave.
   */
  let usersIssuedSeq = 0;
  let usersAppliedSeq = 0;
  /** The same ordering for the wallet+history read, kept per resource: wallet and history each. */
  let walletIssuedSeq = 0;
  let walletAppliedSeq = 0;
  let historyAppliedSeq = 0;
  /** And for the ledger-network read, which the load, a retry and the join each ask. */
  let snapshotIssuedSeq = 0;
  let snapshotAppliedSeq = 0;
  /**
   * The newest wallet read asked before the snapshot whose balance, or lack of a wallet, is on screen:
   * that read and every older one is out of date, whenever it lands.
   */
  let walletBeforeSnapshotSeq = 0;
  /**
   * The same invalidation for the history read — "there is no wallet" and "wallet unknown again"
   * say there is no history to show either. Wallet and history reads share `walletIssuedSeq`.
   */
  let historyBeforeSnapshotSeq = 0;
  /** Free-access writes in flight (or committed but not yet re-read), keyed by DID. */
  const [pendingFree, setPendingFree] = r.signal<ReadonlyMap<string, boolean>>(new Map());
  /**
   * The users-read sequence each pending write committed after, by DID: a read issued before its
   * write committed may carry pre-write rows, so it cannot settle the flag — only a read issued
   * since may.
   */
  const pendingFreeSeq = new Map<string, number>();
  /** The ledger's names, or null on a node with none. */
  const ledgerNames = r.memo((): HostingLedgerNames | null => {
    const ledger = deps.port()?.ledger;
    return ledger ? { currency: ledger.currency, unit: ledger.unit, addressHint: ledger.addressHint } : null;
  });
  const unit = () => ledgerNames()?.unit ?? '';
  const currency = () => ledgerNames()?.currency ?? 'the ledger';
  const rateRows = r.memo(() => meteredRateRows(rates(), deps.port()?.meteredOperations(models()) ?? [], unit()));
  const [enabled, setEnabled] = r.signal<boolean | null>(null);
  /**
   * What the last authoritative answer gave — a read, or the read-back after a write. `enabled`
   * may run ahead of it on the switch's optimistic value; anything the app derives from hosting
   * being on follows this one, so it moves only when the change has settled.
   */
  const [settledEnabled, setSettledEnabled] = r.signal<boolean | null>(null);
  /** Bumped when an operation commits a new `enabled`; reads issued before it are dropped. */
  let enabledStamp = 0;
  /**
   * The connection this phase of the port lifecycle stands for: the reset installs a fresh
   * object each time the held port changes — including a port that leaves and comes back as the
   * same object — so anything bound to a connection dies with the phase it started in.
   */
  let heldConn: { port: HostingAdminPort | undefined } = { port: undefined };
  /**
   * The `hostingSetEnabled` write that owns `enabled`, bound to the connection it started on.
   * Between write start and settlement the write owns that connection's state: a detection read
   * landing in the window waits for the settle and asks again, and the write's own commit is
   * what publishes the transition. A write whose connection reset owns nothing — `heldConn`
   * moved on, so its late settle clears an ownership the fresh connection never reads.
   */
  let writeOwner: { port: HostingAdminPort | undefined } | undefined;
  /**
   * Wakes a detection read parked behind `writeOwner`: the write's settle, a connection reset
   * and the store's cleanup all notify, so a parked chain always re-checks `ended` and never
   * sleeps on a dead connection's wait.
   */
  const writeSettles = new Set<() => void>();
  function writeSettled(): Promise<void> {
    return new Promise((resolve) => {
      const notify = () => {
        writeSettles.delete(notify);
        resolve();
      };
      writeSettles.add(notify);
    });
  }
  function settleWrites(): void {
    for (const notify of [...writeSettles]) notify();
  }
  /**
   * An authoritative `enabled` answer updates both; the optimistic write updates `enabled` alone.
   * Each commit also opens a new epoch (`enabledStamp`): a start-up detection read issued before
   * it is older knowledge and lands nowhere — and one issued while a Settings write was in
   * flight never commits at all (see `writeOwner`).
   */
  const commitEnabled = (value: boolean | null) => {
    enabledStamp++;
    setEnabled(value);
    setSettledEnabled(value);
  };
  // The dashboard's online window follows a clock the platform timers advance — a plain `now()`
  // read at memo time would keep the first answer until something else invalidated it.
  const [clock, setClock] = r.signal(deps.now?.() ?? Number.NaN);
  if (deps.now) {
    const clockId = deps.timers.setInterval(() => setClock(deps.now!()), DASHBOARD_CLOCK_MS);
    r.onCleanup(() => deps.timers.clearInterval(clockId));
  }
  const [modeConfirmed, setModeConfirmed] = r.signal(false);
  const [pricesConfirmed, setPricesConfirmed] = r.signal(false);
  const [editing, setEditing] = r.signal<HostingWizardStep | null>(null);
  const [loadErrors, setLoadErrors] = r.signal<Partial<Record<HostingWizardStep, string>>>({});
  const [errorStep, setErrorStep] = r.signal<HostingWizardStep | null>(null);
  const ratesUnsaved = r.memo(() => rateRows().some((row) => row.saved === null));
  const [setupDone, setSetupDone] = r.signal(setupDoneFor(deps, storedUrl));
  const wizardStep = r.memo(() =>
    deriveWizardStep({
      setupDone: setupDone(),
      reachabilityVerified: reachabilitySettled(),
      enabled: enabled(),
      joined: snapshot()?.joined === true,
      free: free(),
      stage: stage(),
      modeConfirmed: modeConfirmed(),
      pricesConfirmed: pricesConfirmed(),
      ratesUnsaved: ratesUnsaved(),
      editing: editing(),
    }),
  );
  let session: HostSession | null = null;
  let generation = 0;
  /** Set by the store's cleanup: a pending detection wait ends and its loop never asks again. */
  let disposed = false;
  let heldPort: HostingAdminPort | undefined;
  /**
   * The port the start-up detection claimed. The claim object is the connection's token: the
   * port reset drops every claim whose port is not the one now held — including a port that
   * left and came back as the same object — so a read, a claim release or a wait bound to a
   * dead claim lands nowhere and holds nothing, and a claim made for the port that is only
   * now being installed survives whichever order the reset's effects run in.
   */
  let detectionClaim: { port: HostingAdminPort } | undefined;
  /**
   * The pending waits of in-flight detection retries: a reset or the store's cleanup cancels
   * them, waking each loop only so it ends — no late RPC and no commit after the connection
   * or the store is gone.
   */
  const detectionWaits = new Set<() => void>();
  function detectionWait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const cancel = () => {
        detectionWaits.delete(cancel);
        deps.timers.clearTimeout(id);
        resolve();
      };
      const id = deps.timers.setTimeout(cancel, ms);
      detectionWaits.add(cancel);
    });
  }
  const allowed = r.memo(() => deps.desktop && !!deps.port());

  function signOut(): void {
    generation++;
    session = null;
    credential?.clear();
    setEmail('');
    setStage('signed-out');
    setProgress('');
  }
  // Reconnection or leaving the local session discards the index credential and stale node data.
  r.effect(() => {
    const port = deps.port();
    if (port === heldPort) return;
    heldPort = port;
    // Detection belongs to the connection that asked: every claim a reset does not hold —
    // which is all of them but a claim made for the port only now being installed — is dead.
    // A read still out lands nowhere, and a wait pending from before the reset is woken to end
    // at once rather than sleeping its backoff out on the port that came back.
    if (detectionClaim?.port !== port) detectionClaim = undefined;
    for (const cancel of [...detectionWaits]) cancel();
    // The connection is a fresh token even when the port object never changed: write ownership
    // the old phase still holds dies with it, a detection read parked behind it wakes to end,
    // and the busy lock a run on the dead port still holds is freed — its own late settle frees
    // nothing the fresh connection took (see `activeRun`).
    heldConn = { port };
    writeOwner = undefined;
    settleWrites();
    activeRun = undefined;
    setBusy(false);
    signOut();
    probeGeneration++;
    autoChecked = false;
    setVerifiedUrl('');
    setVerifiedReach('');
    setReachabilityStatus('Not verified.');
    setReachabilityOutcome('idle');
    setSnapshot(null);
    setTerms(null);
    setFree(false);
    modeKnown = false;
    modelsError = '';
    setRates([]);
    setUsers([]);
    setUsersRead('idle');
    setBalance(null);
    setModels([]);
    setRawHistory(null);
    setRawWallet(null);
    setBalanceStatus('idle');
    setHistoryStatus('idle');
    resetWalletRetry();
    setTransfer(null);
    usersStale = false;
    setPendingFree(new Map());
    pendingFreeSeq.clear();
    delete readErrors.users;
    delete readErrors.wallet;
    // Forgetting the old port's answer is not a commit — it must not invalidate a read the
    // replacement port already issued — so the epoch is left where it was.
    setEnabled(null);
    setSettledEnabled(null);
    setEnabledFromSettings(false);
    setBlockReason('');
    setBlockDetails('');
    setBlockRemedy('');
    setModeConfirmed(false);
    setPricesConfirmed(false);
    setEditing(null);
    setError('');
    setErrorStep(null);
    setLoadErrors({});
    // A restored URL was kept while there was no port to run the endpoint check; one the check
    // now rejects is forgotten — out of storage, and off the field while it still fills it.
    if (port)
      r.untrack(() => {
        const stored = deps.storage?.getItem(HOSTING_PUBLIC_URL_KEY);
        if (stored && !storablePublicUrl(stored, port)) {
          deps.storage?.removeItem(HOSTING_PUBLIC_URL_KEY);
          if (publicUrl() === stored) setPublicUrl('');
        }
      });
  });
  r.onCleanup(() => {
    generation++;
    disposed = true;
    for (const cancel of [...detectionWaits]) cancel();
    settleWrites();
    resetWalletRetry();
    session = null;
    credential?.clear();
  });

  /**
   * How a callback that outlived its port ends: `cancelled` where its write was never sent —
   * nothing happened, which `done` must not say — and `unconfirmed` where the write was already
   * acknowledged on the port that left; what it did is that port's, unverified from here.
   */
  const cancelled = () => refused('cancelled', 'The connection changed before the action ran.');
  const unconfirmed = () => pending('unconfirmed');

  /**
   * One hosting action: busy gating, the current() epoch check, the error surface. Answers the
   * call's outcome for the template's `$invoke` lifecycle — a throw is a refusal, and a `code` on
   * the error names its `why` (`'stale'` for a write retried against a list just re-read).
   */
  async function run(
    label: string,
    fn: (port: HostingAdminPort, current: () => boolean) => Promise<ActionOutcome | void>,
  ): Promise<ActionOutcome> {
    if (r.untrack(busy) || !allowed()) return refused('busy');
    const port = deps.port();
    if (!port) return refused('unavailable');
    const epoch = generation;
    const current = () => epoch === generation && deps.port() === port && allowed();
    const step = r.untrack(wizardStep);
    const mine = (activeRun = { port });
    setBusy(true);
    setError('');
    setErrorStep(null);
    setProgress(label);
    try {
      const outcome = await fn(port, current);
      if (current() && label !== 'Reading this host…') {
        const next = { ...r.untrack(loadErrors) };
        delete next[step];
        // Clearing the step must not hide a dashboard read failure, nor the model inventory's.
        const dashboard = dashboardReadError();
        if (dashboard) next.dashboard = dashboard;
        if (step === 'prices' && modelsError) next.prices = modelsError;
        setLoadErrors(next);
      }
      return outcome ?? done();
    } catch (e) {
      if (current()) {
        const refusal = port.explainRefusal?.(e) ?? null;
        if (refusal) {
          setBlockReason(refusal.reason);
          setBlockRemedy(refusal.remedy);
          setBlockDetails(e instanceof Error ? e.message : String(e));
          setError(refusal.reason);
          setErrorStep('off');
          setProgress('');
          // The node refused on principle and the page draws why: a refusal, not a failure to log.
          return refused('blocked', refusal.reason);
        } else if (isEmailUnverifiedError(e)) {
          // The index is the authority: drop back to the verify step with a friendly message.
          setStage('verify');
          setEditing(null);
          setError(EMAIL_UNVERIFIED_MESSAGE);
          setErrorStep('verify');
        } else {
          setError(e instanceof Error ? e.message : String(e));
          setErrorStep(step);
        }
        setProgress('');
      }
      return fromError(e);
    } finally {
      // Only this run's own settle frees the lock: a run that outlived its connection leaves a
      // fresh run's `busy` alone (a reset already freed it — see `activeRun`).
      if (activeRun === mine) {
        activeRun = undefined;
        setBusy(false);
      }
    }
  }
  function account(): HostSession {
    if (!session) throw new Error('Sign in to the hosting index first.');
    return session;
  }
  async function refreshAccount(s: HostSession, current: () => boolean): Promise<void> {
    const status = await index.status(s);
    if (current()) setStage(status.emailVerified === true ? 'ready' : 'verify');
  }
  /** The dashboard's read error as one message, from each resource's own last failure. */
  function dashboardReadError(): string {
    return [readErrors.users, readErrors.wallet].filter(Boolean).join('\n');
  }

  /** The dashboard error line is the read errors': keep `loadErrors` in step with them. */
  function syncDashboardError(): void {
    const message = dashboardReadError();
    const next = { ...r.untrack(loadErrors) };
    if (message) next.dashboard = message;
    else delete next.dashboard;
    setLoadErrors(next);
    // `hostingError` is the load's failures joined — when a read recovered, it keeps only what
    // still failed. An action's own error (a named step) is not the dashboard's to clear.
    if (r.untrack(errorStep) === null) setError(Object.values(next).join('\n'));
  }

  /**
   * The dashboard's own reads: the wallet and its history, as the template's wallet card shows
   * them. Each resource keeps its own applied order: an answer issued before a newer one was
   * applied for that resource is dropped — a quiet poll cannot overwrite a fresher read — while
   * an older read still fills the resource a newer one never answered. A rejection reports only
   * while nothing fresher answered that resource since. A ledger-network read asked after this one
   * counts as fresher too — the balance always, the history when the network answer voids it
   * (see {@link applySnapshot}, {@link forgetSnapshot}, {@link forgetPreviousWallet}).
   */
  async function readWallet(ledger: NonNullable<HostingAdminPort['ledger']>, current: () => boolean): Promise<void> {
    // A call that outlived its connection asks nothing and bumps no sequence — the fresh
    // connection's read order stays the newest issued.
    if (!current()) return;
    const seq = ++walletIssuedSeq;
    // Whether something newer than this read is on screen: a later wallet answer, or a later snapshot.
    const outdated = () => seq <= Math.max(walletAppliedSeq, walletBeforeSnapshotSeq);
    const historyOutdated = () => seq <= Math.max(historyAppliedSeq, historyBeforeSnapshotSeq);
    // Each answer is shown when it lands: the node reads its ledger one call at a time, so a cold
    // history read must not hold back a balance that is already here. A failure likewise.
    const [walletResult, historyResult] = await Promise.allSettled([
      ledger.wallet().then(
        (next) => {
          if (!current() || outdated()) return;
          walletAppliedSeq = seq;
          setRawWallet(next);
          // The structured balance too, so the dashboard's fields move with a successful wallet read.
          setBalance(next.balance);
          setBalanceStatus('ok');
        },
        (e: unknown) => {
          if (current() && !outdated()) setBalanceStatus('failed');
          throw e;
        },
      ),
      ledger.history().then(
        (next) => {
          if (!current() || historyOutdated()) return;
          historyAppliedSeq = seq;
          setRawHistory(next);
          setHistoryStatus('ok');
        },
        (e: unknown) => {
          if (current() && !historyOutdated()) setHistoryStatus('failed');
          throw e;
        },
      ),
    ]);
    if (!current() || (seq < walletAppliedSeq && seq < historyAppliedSeq)) return;
    const walletFailed = walletResult.status === 'rejected' && !outdated();
    const historyFailed = historyResult.status === 'rejected' && !historyOutdated();
    if (walletFailed) throw walletResult.reason;
    if (historyFailed) throw historyResult.reason;
    // Only the newest read's clean answer clears the recorded failure — never an older one landing late.
    if (seq === walletIssuedSeq && readErrors.wallet !== undefined) {
      delete readErrors.wallet;
      syncDashboardError();
    }
  }
  /**
   * Where a ledger-network read stands as it is asked: its own order, the wallet answer on screen and
   * the newest wallet read asked before it.
   */
  function snapshotAsked(): { seq: number; wallet: number; walletAsked: number } {
    return { seq: ++snapshotIssuedSeq, wallet: walletAppliedSeq, walletAsked: walletIssuedSeq };
  }
  /**
   * A ledger-network read's answer: whether there is a wallet at all, and the balance it came with.
   * `asked` is {@link snapshotAsked} from when it was asked: an answer older than the snapshot on
   * screen is dropped, and a wallet answer applied since is the newer balance, and stays.
   */
  function applySnapshot(next: HostingSnapshot | null, asked: ReturnType<typeof snapshotAsked>): void {
    if (asked.seq <= snapshotAppliedSeq) return;
    snapshotAppliedSeq = asked.seq;
    setSnapshot(next);
    if (next?.joined !== true) {
      // No ledger, or a node outside its network: there is no wallet, and that is an answer.
      walletBeforeSnapshotSeq = asked.walletAsked;
      historyBeforeSnapshotSeq = asked.walletAsked;
      setBalance(null);
      setBalanceStatus('ok');
      setHistoryStatus('ok');
      return;
    }
    // A wallet nobody read yet, on a node that joined since: not "none yet" any more.
    if (r.untrack(rawWallet) === null && r.untrack(balance) === null) setBalanceStatus('idle');
    if (r.untrack(rawHistory) === null) setHistoryStatus('idle');
    // The snapshot answers without a balance while the ledger's cell is still starting: that is no
    // reading, so the last known balance stays and the wallet's own read says where it stands.
    if (
      asked.wallet === walletAppliedSeq &&
      next.balance &&
      (next.balance.amount !== null || r.untrack(balance) === null)
    ) {
      setBalance(next.balance);
      if (next.balance.amount !== null) {
        walletBeforeSnapshotSeq = asked.walletAsked;
        setBalanceStatus('ok');
      }
    }
  }
  /**
   * The snapshot on screen is known to be out of date and no newer one answered: whether there is a
   * wallet is unknown again, so the retries and the poll ask. A network read older than `asked` is
   * dropped, and a wallet or history read asked before it is out of date the same way — it cannot
   * bring the balance or history it answered back, or mark them ok, when it lands.
   */
  function forgetSnapshot(asked: ReturnType<typeof snapshotAsked>): void {
    if (asked.seq <= snapshotAppliedSeq) return;
    snapshotAppliedSeq = asked.seq;
    setSnapshot(null);
    walletBeforeSnapshotSeq = asked.walletAsked;
    historyBeforeSnapshotSeq = asked.walletAsked;
    setBalanceStatus('failed');
    setHistoryStatus('failed');
  }
  /**
   * An accepted join put the node on the provision's network: the wallet and history on screen were
   * the previous network's, so forget them — a balance from it must not be spendable or shown —
   * and mark every wallet read asked before the join out of date, so one still out cannot bring
   * them back. The snapshot and wallet reads after the join answer for the new network.
   */
  function forgetPreviousWallet(asked: ReturnType<typeof snapshotAsked>): void {
    // Reject earlier snapshots immediately, but let the join's own snapshot succeed or fail.
    snapshotAppliedSeq = asked.seq - 1;
    setTransfer(null);
    walletBeforeSnapshotSeq = asked.walletAsked;
    historyBeforeSnapshotSeq = asked.walletAsked;
    setBalance(null);
    setRawWallet(null);
    setRawHistory(null);
    setBalanceStatus('idle');
    setHistoryStatus('idle');
  }
  function recordWalletError(e: unknown): void {
    readErrors.wallet = e instanceof Error ? e.message : String(e);
    syncDashboardError();
  }
  function resetWalletRetry(): void {
    if (walletRetry !== undefined) deps.timers.clearTimeout(walletRetry);
    walletRetry = undefined;
    walletRetries = 0;
  }
  /**
   * The wallet and its history outside `run`, for the poll and the retries. A node whose
   * ledger-network read never answered is asked that first — without it nothing says there is a
   * wallet to read.
   */
  async function refreshWallet(ledger: HostingLedgerPort, current: () => boolean): Promise<void> {
    try {
      if (r.untrack(snapshot) === null) {
        const asked = snapshotAsked();
        let next: HostingSnapshot;
        try {
          next = await ledger.snapshot();
        } catch (e) {
          // A newer read answered meanwhile: this failure says nothing about what is on screen.
          if (asked.seq <= snapshotAppliedSeq) return;
          throw e;
        }
        if (!current()) return;
        applySnapshot(next, asked);
        // The setup's join step reported the read that has now answered.
        const { join: _answered, ...rest } = r.untrack(loadErrors);
        setLoadErrors(rest);
        syncDashboardError();
      }
      if (r.untrack(snapshot)?.joined === true) await readWallet(ledger, current);
    } catch (e) {
      if (!current()) return;
      if (r.untrack(snapshot) === null) {
        // The load that failed the same read already named it, on the join step.
        setBalanceStatus('failed');
        setHistoryStatus('failed');
      } else recordWalletError(e);
      // Nobody is waiting on this read: ask again soon rather than leaving it to the next poll.
      retryWallet();
    }
  }
  /**
   * Asks again soon while the open page has a wallet that never answered or whose last read failed,
   * rather than leaving it to the next poll. Ends once both reads answered, after as many reads as
   * {@link HOSTING_WALLET_RETRY_MS} has waits, or with the page or the connection.
   */
  function retryWallet(): void {
    const port = r.untrack(deps.port);
    const ledger = port?.ledger;
    const known = r.untrack(snapshot);
    const answered =
      known !== null &&
      (!known.joined ||
        (r.untrack(rawWallet) !== null &&
          r.untrack(rawHistory) !== null &&
          r.untrack(balanceStatus) !== 'failed' &&
          r.untrack(historyStatus) !== 'failed'));
    if (!ledger || answered || disposed || walletRetry !== undefined) return;
    if (!r.untrack(() => deps.live?.()) || walletRetries >= HOSTING_WALLET_RETRY_MS.length) return;
    const conn = heldConn;
    const current = () => !disposed && heldConn === conn && deps.port() === port;
    walletRetry = deps.timers.setTimeout(() => {
      walletRetry = undefined;
      // The page may have closed since; opening it again loads, and retries, afresh.
      if (!r.untrack(() => deps.live?.())) return;
      // An action in flight may be reading the wallet itself: wait again, which uses up no attempt.
      if (r.untrack(busy)) return retryWallet();
      walletRetries++;
      void refreshWallet(ledger, current).then(() => {
        if (current()) retryWallet();
      });
    }, HOSTING_WALLET_RETRY_MS[walletRetries]);
  }
  // A closed page waits for no wallet.
  r.effect(() => {
    if (!deps.live?.()) resetWalletRetry();
  });
  /** `HH:MM` on the device's clock, or `` without one. */
  function clockTime(): string {
    const ms = deps.now?.();
    if (ms === undefined || !Number.isFinite(ms)) return '';
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  /**
   * The reachability check: the node's endpoint check, then the files the server settings name,
   * then the HTTPS/WSS probe with its time limits. Answers whether the address verified — every
   * failure already said why on the status line. `background` is the automatic re-check of a
   * restored address: it says when it verified, and leaves the progress line alone.
   */
  async function probeReachability(
    port: HostingAdminPort,
    input: string,
    current: () => boolean,
    background: boolean,
  ): Promise<boolean> {
    setPublicUrl(input);
    setVerifiedUrl('');
    setVerifiedReach('');
    const attempt = ++probeGeneration;
    // The node's endpoint check first: a refused address (credentials, plain http) is never
    // stored, and the probe would refuse it the same way.
    try {
      port.publicEndpoint(input);
    } catch (error) {
      setReachabilityOutcome('failure');
      setReachabilityStatus(error instanceof Error ? error.message : String(error));
      if (!background) setProgress('');
      return false;
    }
    setReachabilityStatus(background ? 'Checking…' : 'Checking HTTPS and WSS…');
    setReachabilityOutcome('checking');
    // A file the form names but the node could not read is the real failure to report:
    // probing the address would only say the listener is not there. A check that itself fails
    // is a failure too: the probe runs only after the files were vouched for.
    const fileProblem = deps.checkServerFiles
      ? await deps
          .checkServerFiles()
          .catch((e: unknown) => `The files could not be checked: ${e instanceof Error ? e.message : String(e)}`)
      : null;
    if (!current() || attempt !== probeGeneration) return false;
    if (fileProblem) {
      setReachabilityStatus(fileProblem);
      setReachabilityOutcome('failure');
      if (!background) setProgress('');
      return false;
    }
    try {
      const result = await port.checkReachable(input, { timers: deps.timers });
      if (!current() || attempt !== probeGeneration || publicUrl() !== input) return false;
      // Verified, so the address is kept — until now it stayed a draft, so a candidate that failed
      // HTTPS or WSS never reaches storage over the last verified one.
      if (storablePublicUrl(input, port)) deps.storage?.setItem(HOSTING_PUBLIC_URL_KEY, input);
      setVerifiedUrl(input);
      setVerifiedReach(result.reach);
      setRestoredUrl(input);
      // Once the setup is done the done-marker follows the verified address, so a re-verified one
      // still reopens the dashboard.
      if (r.untrack(setupDone)) deps.storage?.setItem(HOSTING_SETUP_DONE_KEY, input);
      // This run just checked the address: it is this connection's re-check too.
      autoChecked = true;
      setReachabilityOutcome('success');
      const at = clockTime();
      setReachabilityStatus(
        background
          ? `${at ? `Verified at ${at}` : 'Verified'}: ${result.https} answers over HTTPS and WSS.${result.reach === 'private' ? ' Only on this private network.' : ''}`
          : result.reach === 'private'
            ? `Verified on this private network only: ${result.https}. People outside this network cannot connect.`
            : `Verified HTTPS and WSS from this browser: ${result.https}. Also test from another network.`,
      );
      if (!background) setProgress('Connectivity verified. Continue to your dashboard.');
      return true;
    } catch (error) {
      // The status line is this step's error surface: reporting it through hostingError too
      // would draw the same failure twice, once under the button and once at the card's foot.
      if (current() && attempt === probeGeneration) {
        setReachabilityOutcome('failure');
        setReachabilityStatus(error instanceof Error ? error.message : String(error));
        if (!background) setProgress('');
      }
      return false;
    }
  }
  /**
   * Re-checks the current address without holding the page: no busy state, no step change. The
   * dashboard stays while it runs; a failure shows as a warning on it.
   */
  function recheckInBackground(): void {
    const port = deps.port();
    const input = r.untrack(publicUrl).trim();
    if (!port || !input || !r.untrack(allowed) || r.untrack(reachabilityOutcome) === 'checking') return;
    const current = () => deps.port() === port && r.untrack(allowed);
    void probeReachability(port, input, current, true).catch(() => undefined);
  }
  // The first time the setup reaches the dashboard, mark it done on this device: later starts open
  // on the dashboard while the node still holds the setup. The marker is bound to the address on
  // screen, so a stored draft never verified does not reopen the dashboard for it.
  r.effect(() => {
    if (wizardStep() !== 'dashboard' || r.untrack(setupDone)) return;
    deps.storage?.setItem(HOSTING_SETUP_DONE_KEY, r.untrack(publicUrl));
    setSetupDone(true);
  });
  // After a restart: hosting on and a stored address → check it again, once per connection, in the
  // background. A finished setup opens on the dashboard while it runs; a first setup waits on it at
  // the reachability step — a saved address does not settle the step.
  r.effect(() => {
    if (enabled() !== true || !deps.port() || autoChecked) return;
    const restored = r.untrack(restoredUrl);
    if (!restored || r.untrack(publicUrl) !== restored) return;
    autoChecked = true;
    recheckInBackground();
  });
  async function load(): Promise<void> {
    // A fresh look at the page: an unanswered wallet gets its quick retries again.
    resetWalletRetry();
    await run('Reading this host…', async (port, current) => {
      // Independent reads: an unjoined wallet must not hide host rates or the signup form.
      const account = session;
      const ledger = port.ledger ?? null;
      const usersSeq = ++usersIssuedSeq;
      const asked = snapshotAsked();
      const answers = await Promise.allSettled([
        // A node with no ledger hosts for free only: nothing to read of a wallet.
        ledger ? ledger.snapshot() : Promise.resolve(null),
        port.freeAccess(),
        port.rates(),
        port.users(),
        index.terms(),
        port.models(),
        port.hostingEnabled(),
        // Re-read the index account too, so a failed status read can be retried without a new code.
        account ? refreshAccount(account, current) : Promise.resolve(),
      ]);
      if (!current()) return;
      if (answers[0].status === 'fulfilled') {
        applySnapshot(answers[0].value, asked);
      } else if (r.untrack(snapshot) === null) {
        setBalanceStatus('failed');
        setHistoryStatus('failed');
      }
      if (answers[1].status === 'fulfilled') {
        setFree(answers[1].value);
        modeKnown = true;
      }
      if (answers[2].status === 'fulfilled') setRates(answers[2].value);
      if (answers[3].status === 'fulfilled') applyUsersRead(usersSeq, answers[3].value);
      else failUsersRead(usersSeq, answers[3].reason, true);
      if (answers[4].status === 'fulfilled') setTerms(answers[4].value);
      else setTerms(null); // Cannot accept stale terms after a failed reload.
      if (answers[5].status === 'fulfilled') {
        setModels(answers[5].value);
        modelsError = '';
      } else {
        const reason: unknown = answers[5].reason;
        modelsError = reason instanceof Error ? reason.message : String(reason);
      }
      if (answers[6].status === 'fulfilled') {
        // A read's commit publishes its source too: an off→on it learned opens the dashboard.
        setEnabledFromSettings(false);
        commitEnabled(answers[6].value);
      }
      const failures: Partial<Record<HostingWizardStep, string>> = {};
      // The users read's failure is its own (`readErrors.users`); it joins the dashboard's below.
      const steps: HostingWizardStep[] = ['join', 'mode', 'prices', 'dashboard', 'account', 'prices', 'off', 'verify'];
      answers.forEach((answer, i) => {
        if (answer.status !== 'rejected' || i === 3) return;
        const step = steps[i];
        const message = answer.reason instanceof Error ? answer.reason.message : String(answer.reason);
        failures[step] = [failures[step], message].filter(Boolean).join('\n');
      });
      // The dashboard's wallet and history read on entry with the rest, once the node has joined the
      // ledger network — an unjoined ledger has no wallet to read, and a failed snapshot read leaves
      // the last known answer for whether there is one.
      const joined = r.untrack(snapshot)?.joined === true;
      if (ledger && joined) {
        try {
          await readWallet(ledger, current);
        } catch (e) {
          if (current()) readErrors.wallet = e instanceof Error ? e.message : String(e);
        }
      }
      const dashboardError = dashboardReadError();
      if (dashboardError) failures.dashboard = [failures.dashboard, dashboardError].filter(Boolean).join('\n');
      if (!current()) return;
      setLoadErrors(failures);
      // Retain the single-error API for existing template consumers; the wizard uses step-local errors.
      setError(Object.values(failures).join('\n'));
      setErrorStep(null);
      setProgress('');
    });
    retryWallet();
  }
  async function authenticate(kind: 'signup' | 'login', rawEmail: string, accepted = false): Promise<void> {
    await run(kind === 'signup' ? 'Creating index account…' : 'Signing in…', async (_, current) => {
      const address = rawEmail.trim();
      if (!address || !credential?.entered()) throw new Error('Enter your email and password.');
      const shownTerms = terms();
      if (kind === 'signup' && (!accepted || !shownTerms)) throw new Error('Read and accept the beta terms first.');
      // Forget the submitted password before awaiting: the shared credential may hold newer input
      // by the time this request settles, and that must not be cleared.
      const password = credential.read();
      credential.clear();
      const s =
        kind === 'signup' ? await index.signup(address, password, shownTerms!) : await index.login(address, password);
      // The index recorded the account either way — it is just not this port's session to keep.
      if (!current()) return unconfirmed();
      session = s;
      setEmail(s.email);
      setStage('verify');
      await refreshAccount(s, current);
      if (current())
        setProgress(stage() === 'ready' ? 'Index account ready.' : 'Check your email for the verification code.');
    });
  }
  /**
   * One users read's answer, applied while it is still the newest issued: a read issued before a
   * fresher one was applied is dropped, not written over it. Applies rows and the read clock,
   * drops the in-flight writes the answer settles, and voids the pending transfer review when it
   * resolved a hosted user's email whose wallet moved or went. A literal-address review is
   * untouched: no users read can invalidate an address. The stale mark survives: only the re-read
   * `requireFreshUsers` asks for lifts it, so a poll's refresh cannot wave the next write through.
   */
  function applyUsersRead(seq: number, next: HostingUser[]): void {
    if (seq <= usersAppliedSeq) return;
    usersAppliedSeq = seq;
    setUsers(next);
    setUsersRead('ok');
    // A read issued at or before a pending write's commit may answer pre-write rows: it settles
    // nothing. Only a read issued since the write landed drops its flag — a flag whose write has
    // not committed yet (the preflight read is in flight) has no seq entry and is settled by
    // nobody's answer but its own outcome.
    const pending = r.untrack(pendingFree);
    if (pending.size > 0) {
      const settled = new Map(pending);
      for (const did of pending.keys()) {
        const issued = pendingFreeSeq.get(did);
        if (issued !== undefined && seq > issued) {
          settled.delete(did);
          pendingFreeSeq.delete(did);
        }
      }
      if (settled.size !== pending.size) setPendingFree(settled);
    }
    // Only the newest read's answer clears the recorded failure — never an older one landing late.
    if (seq === usersIssuedSeq && readErrors.users !== undefined) {
      delete readErrors.users;
      syncDashboardError();
    }
    const review = r.untrack(transfer);
    if (review?.recipientEmail) {
      const owner = next.find((u) => u.email?.toLowerCase() === review.recipientEmail!.toLowerCase());
      if (!owner || owner.walletAddress !== review.recipient) {
        setTransfer(null);
        setProgress('');
      }
    }
  }

  /**
   * A users read's failure, ordered like an answer: one older than the newest applied read marks
   * nothing. `report` also names the cause on the dashboard's read error; a re-read's cause after
   * a write is the action's own refusal instead, so it is not recorded twice.
   */
  function failUsersRead(seq: number, error: unknown, report: boolean): void {
    if (seq <= usersAppliedSeq) return;
    setUsersRead('failed');
    if (report) {
      readErrors.users = error instanceof Error ? error.message : String(error);
      syncDashboardError();
    }
  }

  /** Re-reads the users after a per-user change; the review's recipient may name one of them. */
  async function rereadUsers(port: HostingAdminPort, current: () => boolean): Promise<void> {
    // A call that outlived its connection asks nothing and bumps no sequence — the fresh
    // connection's read order stays the newest issued.
    if (!current()) return;
    const seq = ++usersIssuedSeq;
    let next: HostingUser[];
    try {
      next = await port.users();
    } catch (e) {
      if (current()) failUsersRead(seq, e, false);
      throw e;
    }
    if (!current()) return;
    applyUsersRead(seq, next);
  }

  /**
   * The refusal a per-user write answers when the read it needed just succeeded: `why: 'stale'`,
   * so the template can close its editor — the values it held are on the rows now.
   */
  function staleUsersError(): Error {
    const error = new Error(
      'The earlier change was saved; the user list was just re-read. Check the values it shows now and try again.',
    );
    (error as Error & { code: string }).code = 'stale';
    return error;
  }

  /**
   * Before a per-user write after a saved change's re-read failed: read once, then refuse once.
   * Only this requested read lifts the stale mark — a successful poll refreshes the rows but must
   * not wave the next write through, since the committed write it guards against may not be the
   * one the rows happen to show.
   */
  async function requireFreshUsers(port: HostingAdminPort, current: () => boolean): Promise<void> {
    if (!usersStale) return;
    await rereadUsers(port, current);
    // Only a live preflight lifts the mark: a read that outlived its connection leaves the
    // fresh connection's mark alone — it is that connection's own next write to refuse once.
    if (current()) {
      usersStale = false;
      throw staleUsersError();
    }
  }

  /** The switch's shown value for `did`: `on` while the write is in flight, `null` to release it. */
  function pendingFlag(did: string, on: boolean | null): void {
    const next = new Map(r.untrack(pendingFree));
    if (on === null) {
      next.delete(did);
      pendingFreeSeq.delete(did);
    } else next.set(did, on);
    setPendingFree(next);
  }
  // The open page's quiet refresh: users and wallet only, outside `run`, so forms are not disabled
  // every minute. The poll belongs to the node, not the index session: signing out of the index
  // does not stop it — a replaced port does. A failed read is added to the dashboard's read error,
  // cleared by that resource's own next success, and an answer issued before a fresher read was
  // applied is dropped, not written over it.
  r.effect(() => {
    if (!deps.live?.() || enabled() !== true || !allowed()) return;
    const port = deps.port();
    if (!port) return;
    const id = deps.timers.setInterval(() => {
      if (r.untrack(busy) || deps.port() !== port) return;
      // The tick's connection, not just its port object: a read issued here must land nowhere
      // when the port left and came back the same object — port equality alone cannot tell.
      const conn = heldConn;
      const current = () => deps.port() === port && heldConn === conn && !r.untrack(busy);
      const seq = ++usersIssuedSeq;
      void port
        .users()
        .then((next) => {
          if (current()) applyUsersRead(seq, next);
        })
        .catch((e: unknown) => {
          if (current()) failUsersRead(seq, e, true);
        });
      const ledger = port.ledger;
      if (ledger) void refreshWallet(ledger, current);
    }, HOSTING_POLL_MS);
    r.onCleanup(() => deps.timers.clearInterval(id));
  });
  const earnings = r.memo(() => {
    const page = rawHistory();
    // A payment's date converts with the offset that instant had, not today's.
    return page ? summarizeEarnings(page, users(), unit(), localOffset) : null;
  });
  const userRows = r.memo(() =>
    // The online window runs on the ticking clock, so a user's "last seen" ages between reads —
    // a failed poll does not freeze the timestamp's age at the last successful read.
    hostingUserRows(users(), earnings(), clock(), { hostFree: free(), pending: pendingFree() }),
  );
  const stepErrors = r.memo(() => {
    const step = errorStep();
    return step && error() ? { ...loadErrors(), [step]: error() } : loadErrors();
  });
  return {
    canManageHosting: allowed,
    hostingReachability: r.memo((): HostingReachabilityView => ({
      publicUrl: publicUrl(),
      status: reachabilityStatus(),
      verified: reachabilityVerified(),
      private: reachabilityPrivate(),
      outcome: reachabilityOutcome(),
      settled: reachabilitySettled(),
    })),
    hostingPublicUrlChanged: (input) => {
      if (input === publicUrl()) return;
      probeGeneration++;
      // A draft stays in memory: it is stored only once Verify's endpoint check accepts it.
      setPublicUrl(input);
      // Clearing the field is explicit: forget the saved address.
      // Other drafts stay in memory.
      if (!input.trim()) {
        deps.storage?.removeItem(HOSTING_PUBLIC_URL_KEY);
        setRestoredUrl('');
      }
      setVerifiedUrl('');
      setVerifiedReach('');
      setReachabilityStatus('URL changed. Verify HTTPS and WSS again.');
      setReachabilityOutcome('idle');
      // The verified claim is void with the old address; do not leave it on the step.
      setProgress('');
    },
    hostingVerifyReachability: (input) =>
      run('Checking public HTTPS and WSS…', async (port, current) => {
        setEditing('reachability');
        // A probe that did not verify is a refusal, not a done — the status line already says why.
        return (await probeReachability(port, input, current, false))
          ? done()
          : refused('unverified', r.untrack(reachabilityStatus));
      }),
    hostingRecheckReachability: () => recheckInBackground(),
    hostingError: error,
    hostingSnapshot: snapshot,
    hostingTerms: r.memo(() => terms()?.text ?? ''),
    hostingAccount: r.memo((): HostingAccountView => ({ email: email(), stage: stage() })),
    hostingEnabled: enabled,
    // Only whether the node hosts: what the app needs at start to open as a host. The rest is read
    // when Settings or the host view opens. The claim is the connection's — a port the connector
    // hands back as the same object is detected again — and a failed read is retried rather than
    // spent: on the backoff first, then on a slower cadence, so a node that comes up late still
    // opens host mode.
    hostingReadEnabled: async () => {
      const port = deps.port();
      if (!port) {
        // Nothing to ask: the claim dies with the port, so the backend that follows is detected
        // again — even one the connector hands back as this same object.
        detectionClaim = undefined;
        return;
      }
      if (!allowed() || detectionClaim?.port === port) return;
      const claim = (detectionClaim = { port });
      // The chain ends where its claim died — a reset dropped it or another chain superseded it —
      // or where its port or store is gone. Only a claim still held is released: one a newer
      // connection already made is not this chain's to give back.
      const ended = () => deps.port() !== port || disposed || detectionClaim !== claim;
      const release = () => {
        if (detectionClaim === claim) detectionClaim = undefined;
      };
      for (let attempt = 0; ; attempt += 1) {
        if (ended()) {
          release();
          return;
        }
        const stamp = enabledStamp;
        try {
          const on = await port.hostingEnabled();
          if (ended()) {
            release();
            return;
          }
          if (writeOwner === heldConn) {
            // A Settings write owns this connection's `enabled` until it settles: the answer we
            // hold is pre-commit knowledge and the write's own commit publishes the transition —
            // so wait the write out, then ask again rather than dropping the detection for good
            // (the claim stays ours through the wait).
            await writeSettled();
            continue;
          }
          // A commit that landed while this read was out — a Settings write's own commit, or a
          // Settings load's — already published fresher knowledge: this answer is older, so it
          // lands nowhere and the chain is done for this connection.
          if (stamp !== enabledStamp) return;
          // A read's commit publishes its source too: the host view's first page is the
          // dashboard, not the node page a Settings enable opens for.
          setEnabledFromSettings(false);
          commitEnabled(on);
          return;
        } catch {
          // A rejection landing after cleanup or after the connection reset registers no wait:
          // nothing would cancel it, and the chain it belonged to is already over.
          if (ended()) {
            release();
            return;
          }
          // Past the start-up schedule the ask slows to the recovery cadence rather than
          // stopping: an executor that recovers later is still found, without Settings' load.
          const wait =
            attempt < HOSTING_DETECT_BACKOFF_MS.length
              ? HOSTING_DETECT_BACKOFF_MS[attempt]
              : HOSTING_DETECT_RECOVERY_MS;
          await detectionWait(wait);
        }
      }
    },
    hostingSetEnabled: (on) =>
      run(on ? 'Turning hosting on…' : 'Turning hosting off…', async (port, current) => {
        // From here until the write settles this connection's state is the write's: a detection
        // read issued in the window waits for the settle and asks again instead of committing —
        // it is the write's own commit that publishes the transition (see `writeOwner`). The
        // ownership dies with the connection: after a reset this finally clears nothing the
        // fresh connection reads, and the parked chains it wakes end with their claims.
        const mine = (writeOwner = heldConn);
        try {
          if (on && blockReason()) throw new Error(blockDetails());
          const previous = r.untrack(enabled);
          // A hostingEnabled read issued before this operation must not overwrite what it commits;
          // the commit itself opens a new epoch, so one issued while the write was in flight and
          // landing after it is dropped the same way (see `commitEnabled`).
          enabledStamp++;
          // we-switch changes its own checked property before dispatching. Mirror that optimistic
          // value so the authoritative read (including rollback) causes a real reactive DOM write.
          setEnabled(on);
          let failure: unknown;
          try {
            await port.setHostingEnabled(on);
          } catch (e) {
            failure = e;
          }
          // An acknowledged write is the best knowledge when the read-back fails; a refused one is not.
          let actual: boolean | null = failure ? previous : on;
          try {
            actual = await port.hostingEnabled();
          } catch (e) {
            failure ??= e;
          }
          if (!current()) return unconfirmed();
          // Where this off→on came from: the action, not the start-up read. `keepHostView` opens the
          // host view's node page for it — the setup continues there — and the dashboard otherwise.
          setEnabledFromSettings(actual === true && previous !== true);
          commitEnabled(actual);
          if (failure)
            throw failure instanceof Error
              ? failure
              : new Error(
                  typeof failure === 'string' ? failure : 'The executor could not confirm the hosting setting.',
                );
          setEditing(null);
          setProgress(actual ? 'Hosting is on.' : 'Hosting is off.');
        } finally {
          // Release this connection's ownership, then wake the reads parked behind it so they
          // ask again. An old connection's write clears an ownership that is already nobody's —
          // the reset made the fresh connection's, which is a different object.
          if (writeOwner === mine) writeOwner = undefined;
          settleWrites();
        }
      }),
    hostingWizard: r.memo((): HostingWizardView => ({
      step: wizardStep(),
      stepErrors: stepErrors(),
      busy: busy(),
      progress: progress(),
      blockReason: blockReason(),
      blockDetails: blockDetails(),
      blockRemedy: blockRemedy(),
    })),
    hostingWizardEdit: (step) => {
      if (r.untrack(enabled) !== true || step === 'off') return;
      setEditing(step === 'dashboard' ? null : step);
      setError('');
      setErrorStep(null);
    },
    hostingWizardContinue: () => {
      const step = r.untrack(wizardStep);
      if (step === 'reachability' && !reachabilityVerified()) return;
      if (step === 'mode') {
        if (!modeKnown) {
          setError('Could not read the current hosting mode. Choose Free or Paid to set it explicitly.');
          setErrorStep('mode');
          return;
        }
        setModeConfirmed(true);
      }
      if (step === 'prices') setPricesConfirmed(true);
      setEditing(null);
    },
    hostingErrorStep: errorStep,
    hostingFreeAccess: free,
    hostingLedger: ledgerNames,
    // The raw saved table; templates edit through hostingRates.rows and write with hostingSetRate.
    hostingRawRates: rates,
    hostingRates: r.memo((): HostingRatesView => ({
      rows: rateRows(),
      unmetered: unmeteredRates(rates(), rateRows()),
      unsaved: ratesUnsaved(),
    })),
    hostingUsers: users,
    hostingLoad: load,
    hostingSignup: (address, accepted) => authenticate('signup', address, accepted),
    hostingLogin: (address) => authenticate('login', address),
    hostingSignOut: signOut,
    hostingVerify: (code) =>
      run('Verifying email…', async (_, current) => {
        const s = account();
        if (!code.trim()) throw new Error('Enter the verification code.');
        await index.verify(s, code);
        if (!current()) return unconfirmed();
        await refreshAccount(s, current);
        if (!current()) return unconfirmed();
        if (stage() === 'ready') setEditing(null);
        setProgress(
          stage() === 'ready'
            ? `Email verified. You can now join ${currency()}.`
            : 'The index has not confirmed verification yet. Check the code or send a new one.',
        );
      }),
    hostingResend: () =>
      run('Sending a new code…', async (_, current) => {
        await index.resend(account());
        if (!current()) return unconfirmed();
        setProgress('Verification email sent.');
      }),
    hostingDelete: (confirmation) =>
      run('Deleting index account…', async (_, current) => {
        if (confirmation !== 'DELETE') throw new Error('Type DELETE to remove your hosting-index account.');
        await index.delete(account());
        if (!current()) return unconfirmed();
        signOut();
        setProgress('Index account deleted. Local wallet and history were not changed.');
      }),
    hostingJoin: (confirmation = '') =>
      run('Asking the index for an invitation…', async (port, current) => {
        if (stage() !== 'ready') throw new Error('Verify your index email first.');
        if (confirmation && confirmation !== 'REPLACE')
          throw new Error('Type REPLACE to replace the installed network.');
        const s = account();
        const ledger = ledgerOf(port);
        const key = await ledger.agentKey();
        if (!current()) return cancelled();
        if (!key) throw new Error('This node did not return its key on the ledger.');
        const provision = await index.requestProof(s, key);
        if (!current()) return cancelled();
        setProgress(`Installing ${currency()}…`);
        await ledger.join(provision, confirmation === 'REPLACE');
        if (!current()) return unconfirmed();
        const asked = snapshotAsked();
        forgetPreviousWallet(asked);
        // The join is accepted whatever the reads after it do. A still-installing node may have no
        // wallet to read yet: the card says so and it is asked again.
        try {
          const next = await ledger.snapshot();
          if (!current()) return unconfirmed();
          applySnapshot(next, asked);
          await readWallet(ledger, current);
        } catch {
          if (!current()) return unconfirmed();
          // No answer since the join: the snapshot on screen is from before it.
          forgetSnapshot(asked);
          resetWalletRetry();
          retryWallet();
        }
        if (!current()) return unconfirmed();
        setProgress('Join accepted. Installation continues on the node. Reopen Settings to check its status.');
      }),
    hostingSetFreeAccess: (enabled) =>
      run('Saving free access…', async (port, current) => {
        const previous = r.untrack(free);
        // we-switch changes its own checked property before dispatching. Mirror the optimistic
        // value so the refusal's rollback is a real DOM write back to the stored mode.
        setFree(enabled);
        try {
          await port.setFreeAccess(enabled);
        } catch (e) {
          if (current()) setFree(previous);
          throw e;
        }
        if (!current()) return unconfirmed();
        setFree(enabled);
        modeKnown = true;
        setModeConfirmed(true);
        setEditing(null);
        // Progress must name the mode just chosen; the other mode's text never survives a switch.
        setProgress(enabled ? 'Free access saved.' : 'Paid mode saved.');
      }),
    hostingSaveSuggestedRates: () =>
      run('Saving suggested rates…', async (port, current) => {
        // setRates replaces the whole table: build it only from a fresh, successful read.
        const persisted = await port.rates();
        if (!current()) return cancelled();
        setRates(persisted);
        await port.setRates(ratesWithDefaults(persisted, rateRows()));
        const saved = await port.rates();
        if (!current()) return unconfirmed();
        setRates(saved);
        setProgress('Suggested rates saved.');
      }),
    hostingSetRate: (key, price) =>
      run('Saving rate…', async (port, current) => {
        if (!key) throw new Error('Choose an operation to price.');
        const amount = parseRatePrice(price);
        if (typeof amount === 'string') throw new Error(amount);
        const persisted = await port.rates();
        if (!current()) return cancelled();
        setRates(persisted);
        await port.setRates(ratesWith(persisted, rateRows(), key, amount));
        const saved = await port.rates();
        if (!current()) return unconfirmed();
        setRates(saved);
        setProgress('Rate saved.');
      }),
    hostingLoadWallet: () =>
      run('Reading wallet…', async (port, current) => {
        try {
          await readWallet(ledgerOf(port), current);
        } catch (e) {
          if (current()) recordWalletError(e);
          throw e;
        }
        if (current()) setProgress('Wallet refreshed.');
      }),
    // Hosting is on: the app is a host and shows the host dashboard. Not only once setup is done,
    // since after a restart the wizard asks for the address check again, and the node still hosts.
    // Host mode follows the settled value only: a refused enable never swaps the views for a
    // setting that rolled back, and the refusal is still read where the switch is.
    hostMode: r.memo(() => allowed() && settledEnabled() === true),
    // Host mode with free hosting for everyone: what the rail and dashboard mark the mode by.
    hostFree: r.memo(() => allowed() && settledEnabled() === true && free()),
    hostingEnabledFromSettings: enabledFromSettings,
    hostingDashboard: r.memo(() => {
      const page = rawHistory();
      return deriveHostingDashboard({
        users: users(),
        free: free(),
        rates: rateRows(),
        reachable: reachabilityOutcome() !== 'failure',
        earnings: page ? earnings() : null,
        balance: balance(),
        balanceStatus: balanceStatus(),
        unit: unit(),
        // Without a clock nobody counts as online; every real platform has one.
        now: clock(),
        // Counts and empty states wait for a read that answered: a failed one is not "nobody".
        usersRead: usersRead() === 'ok',
      });
    }),
    hostingEarnings: earnings,
    hostingUsersRead: usersRead,
    hostingUserRows: userRows,
    hostingUsersSummary: r.memo(() => hostingUsersSummary(userRows())),
    // The balance is the newest one known, which the node's snapshot can answer before the wallet does.
    hostingWalletView: r.memo(() =>
      hostingWalletView(
        { agentKey: rawWallet()?.agentKey ?? snapshot()?.agentKey ?? null, balance: balance() },
        rawHistory(),
        users(),
        unit(),
        { balance: balanceStatus(), history: historyStatus() },
      ),
    ),
    hostingSetUserFreeAccess: (did, on) =>
      run(on ? 'Giving free access…' : 'Ending free access…', async (port, current) => {
        if (!did) throw new Error('Choose a hosted user.');
        // we-switch flips its own checked property before dispatching: the pending flag is the
        // optimistic value. It goes on before the preflight read so that a refusal there — a
        // failed re-read as much as a refused write — draws the stored value back onto the
        // switch, not just a refusal of the write itself. A successful preflight's read settles
        // it, and the stale refusal that follows lands on the fresh rows.
        const conn = heldConn;
        pendingFlag(did, on);
        try {
          await requireFreshUsers(port, current);
          if (!current()) {
            // A cancelled attempt keeps no flag: the port's own reset owns what it held — but
            // only this connection's flag is ours to release; a fresh connection's flag for the
            // same DID is not.
            if (heldConn === conn) pendingFlag(did, null);
            return cancelled();
          }
          await port.setUserFreeAccess(did, on);
        } catch (e) {
          if (heldConn === conn) pendingFlag(did, null);
          throw e;
        }
        // The write committed: reads issued before now may carry pre-write rows and must not
        // settle the acknowledged flag — the post-write read below, or the next poll, can.
        if (heldConn === conn) pendingFreeSeq.set(did, usersIssuedSeq);
        if (!current()) return unconfirmed();
        try {
          await rereadUsers(port, current);
        } catch (e) {
          // The write committed but the list could not be re-read: it may be stale now, and the
          // pending flag keeps the acknowledged value on the row until a fresh read lands. A
          // read-back that failed for a replaced connection marks nothing — the reset owns it.
          if (current()) usersStale = true;
          throw new Error(
            `The node saved the change, but the user list could not be re-read: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
        if (!current()) return unconfirmed();
        setProgress(
          on
            ? 'Free access given.'
            : free()
              ? 'Free access ended for this account. This host is in free mode — the user stays hosted for free.'
              : 'Free access ended. Usage is metered.',
        );
      }),
    hostingSetUserCredits: (did, amountText) =>
      run('Saving credits…', async (port, current) => {
        if (!did) throw new Error('Choose a hosted user.');
        const amount = parseCredits(amountText);
        if (typeof amount === 'string') throw new Error(amount);
        await requireFreshUsers(port, current);
        if (!current()) return cancelled();
        await port.setUserCredits(did, amount);
        if (!current()) return unconfirmed();
        try {
          await rereadUsers(port, current);
        } catch (e) {
          // The write committed but the list could not be re-read: it may be stale now, and the
          // next per-user write must read first rather than overwrite the intervening state. A
          // read-back that failed for a replaced connection marks nothing — the reset owns it.
          if (current()) usersStale = true;
          throw new Error(
            `The node saved the change, but the user list could not be re-read: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
        if (!current()) return unconfirmed();
        setProgress('Credits saved.');
      }),
    hostingPayoutAddress: payout,
    hostingSetPayoutAddress: (text) =>
      run('Saving payout address…', (port, current) => {
        const address = text.trim();
        if (address && !ledgerOf(port).isAddress(address))
          throw new Error(`That is not an address on ${currency()}. Expected ${ledgerOf(port).addressHint}.`);
        if (!current()) return Promise.resolve(cancelled());
        setPayout(address);
        // Where the storage port can say, a write kept only in page memory is kept for the page —
        // the message must not claim a durable save. A port that cannot say gets wording that
        // claims neither.
        const durable =
          deps.storage === undefined
            ? false
            : (deps.storage.setItemDurable?.(HOSTING_PAYOUT_ADDRESS_KEY, address) ??
              (deps.storage.setItem(HOSTING_PAYOUT_ADDRESS_KEY, address), undefined));
        setProgress(
          address
            ? durable === false
              ? 'Payout address kept for this page only — a restart loses it.'
              : durable === true
                ? 'Payout address saved on this device.'
                : 'Payout address set.'
            : durable === false
              ? 'Payout address cleared for this page only — a stored one may return after a restart.'
              : 'Payout address cleared.',
        );
        return Promise.resolve();
      }),
    hostingTransferReview: r.memo(() => {
      const t = transfer();
      return t ? describeTransfer(t, unit()) : '';
    }),
    hostingTransferRecipient: r.memo(() => transfer()?.recipient ?? ''),
    hostingReviewTransfer: (recipient, amount) =>
      run('Checking transfer…', (port, current) => {
        // A refused replacement must not leave the previous review confirmable.
        setTransfer(null);
        // Local check only; a throw here lands in run's catch like any other refusal.
        const review = reviewTransfer(recipient, amount, users(), ledgerOf(port));
        if (typeof review === 'string') throw new Error(review);
        if (!current()) return Promise.resolve(cancelled());
        setTransfer(review);
        setProgress(`Type ${TRANSFER_CONFIRMATION} to confirm the transfer.`);
        return Promise.resolve();
      }),
    hostingCancelTransfer: () => {
      setTransfer(null);
      setProgress('');
    },
    hostingConfirmTransfer: (confirmation) =>
      run('Sending…', async (port, current) => {
        const review = transfer();
        if (!review) throw new Error('Review the transfer first.');
        if (confirmation !== TRANSFER_CONFIRMATION)
          throw new Error(`Type ${TRANSFER_CONFIRMATION} to send ${withUnit(review.amount, unit())}.`);
        // One send per review: a second click cannot repeat it.
        setTransfer(null);
        const proposal = await ledgerOf(port).send(review.recipient, review.amount);
        if (current()) {
          // The card shows what the wallet answers now. Nothing refreshes it when the proposal
          // completes, so the message below says to reopen Settings.
          try {
            await readWallet(ledgerOf(port), current);
          } catch {
            // The wallet card answers on the next load.
          }
        }
        if (!current()) return unconfirmed();
        setProgress(
          `Transfer proposed (${proposal}). It completes when the recipient's node accepts it. Reopen Settings after that to see your new balance.`,
        );
      }),
  };
}
