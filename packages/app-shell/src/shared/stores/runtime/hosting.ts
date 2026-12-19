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
import { hostingWalletView } from './hostingWalletView';

export type HostingMembers = Pick<
  RuntimeStore,
  | 'canManageHosting'
  | 'hostingReachability'
  | 'hostingPublicUrlChanged'
  | 'hostingVerifyReachability'
  | 'hostingRecheckReachability'
  | 'hostingUpdateListingUrl'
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
  | 'hostingReviewTransfer'
  | 'hostingCancelTransfer'
  | 'hostingConfirmTransfer'
  | 'hostMode'
  | 'hostingReadEnabled'
  | 'hostingEnabledFromSettings'
  | 'hostingDashboard'
  | 'hostingUserRows'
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
   * The setup does not wait on a check for this URL: it verified, or it is the address restored
   * from an earlier verified run (re-checked in the background on load). The dashboard shows while
   * that re-check runs or after it fails, with a warning instead of the reachability step.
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
  /** The URL verified, or is the restored one an earlier run verified (see `HostingReachabilityView.settled`). */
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
  storage?: Pick<PlatformStorage, 'getItem' | 'setItem' | 'removeItem'>;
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

/** What a step that needs the ledger says on a node that has none. */
export const NO_LEDGER = 'This node cannot charge for hosting: it has no ledger to join. It can still host for free.';

/** How often the dashboard's online-window clock advances — much finer than the 10-minute window. */
export const DASHBOARD_CLOCK_MS = 30_000;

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
/**
 * Storage key of the public URL a reachability check accepted. Separate from the draft: a typed
 * address is kept so the field fills again, but only a verification that ran lets a restart skip
 * the check — a draft that never verified has no such record.
 */
export const HOSTING_VERIFIED_URL_KEY = 'we.hosting.verifiedUrl';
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

export function createHosting(deps: HostingDeps): HostingMembers {
  const { reactivity: r, credential } = deps;
  /** Minutes to add to UTC for local time, at an instant or at the platform's now; UTC without a clock. */
  const localOffset = (at?: number) => {
    const t = at ?? deps.now?.();
    return t === undefined ? 0 : -new Date(t).getTimezoneOffset();
  };
  const index = deps.index ?? new HostingIndexClient();
  const [blockReason, setBlockReason] = r.signal('');
  const [blockDetails, setBlockDetails] = r.signal('');
  const [blockRemedy, setBlockRemedy] = r.signal('');
  const [publicUrl, setPublicUrl] = r.signal(storedPublicUrl(deps));
  // The address an earlier run verified: the setup does not hold on it again after a restart; it is
  // re-checked in the background instead. Only the verification record says so — the stored draft
  // alone is something typed, never something checked. Cleared when the field is cleared.
  const [restoredUrl, setRestoredUrl] = r.signal(deps.storage?.getItem(HOSTING_VERIFIED_URL_KEY) ?? '');
  const [verifiedUrl, setVerifiedUrl] = r.signal('');
  const [verifiedReach, setVerifiedReach] = r.signal<'' | 'private' | 'public'>('');
  const [reachabilityStatus, setReachabilityStatus] = r.signal('Not verified.');
  const [reachabilityOutcome, setReachabilityOutcome] = r.signal<'idle' | 'checking' | 'success' | 'failure'>('idle');
  const reachabilityVerified = r.memo(() => !!verifiedUrl() && verifiedUrl() === publicUrl());
  const reachabilityPrivate = r.memo(() => reachabilityVerified() && verifiedReach() === 'private');
  const reachabilitySettled = r.memo(
    () => reachabilityVerified() || (!!restoredUrl() && restoredUrl() === publicUrl()),
  );
  let probeGeneration = 0;
  /** The restored URL was re-checked on this connection already. */
  let autoChecked = false;
  const [busy, setBusy] = r.signal(false);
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
  /** Whether the hosted-users read has answered; until it has, an empty `users` is not "nobody". */
  const [usersRead, setUsersRead] = r.signal(false);
  // The last committed hosting write came from `hostingSetEnabled` (Settings), true; from the
  // start-up read or another client, false — the host view picks its first page on it.
  const [enabledFromSettings, setEnabledFromSettings] = r.signal(false);
  /** The newest structured balance known — from the snapshot read, then each successful wallet read. */
  const [balance, setBalance] = r.signal<HostingBalance | null>(null);
  const [models, setModels] = r.signal<HostingModel[]>([]);
  const [rawHistory, setRawHistory] = r.signal<HostingHistory | null>(null);
  const [rawWallet, setRawWallet] = r.signal<HostingWallet | null>(null);
  /** The platform's clock read now, for when users were read; the dashboard's ticking `clock` is below. */
  const readClock = deps.now ?? (() => Number.NaN);
  /** When users were last read: "last seen" is measured against it, so it moves with each read. */
  const [readAt, setReadAt] = r.signal(readClock());
  const [payout, setPayout] = r.signal(deps.storage?.getItem(HOSTING_PAYOUT_ADDRESS_KEY) ?? '');
  const [transfer, setTransfer] = r.signal<TransferReview | null>(null);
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
  /** An authoritative `enabled` answer updates both; the optimistic write updates `enabled` alone. */
  const commitEnabled = (value: boolean | null) => {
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
  const [setupDone, setSetupDone] = r.signal(deps.storage?.getItem(HOSTING_SETUP_DONE_KEY) === 'true');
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
  /** Bumped when an operation commits a new `enabled`; reads issued before it are dropped. */
  let enabledStamp = 0;
  /** Bumped when an action starts; a poll read issued before it is stale even where `busy` is clear. */
  let actionStamp = 0;
  let heldPort: HostingAdminPort | undefined;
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
    setUsersRead(false);
    setBalance(null);
    setModels([]);
    setRawHistory(null);
    setRawWallet(null);
    setTransfer(null);
    commitEnabled(null);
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
    // now rejects is forgotten — out of storage, and off the field while it still fills it. The
    // verification record goes with it: it vouched for an address the node will not take.
    if (port)
      r.untrack(() => {
        const stored = deps.storage?.getItem(HOSTING_PUBLIC_URL_KEY);
        if (stored && !storablePublicUrl(stored, port)) {
          deps.storage?.removeItem(HOSTING_PUBLIC_URL_KEY);
          if (publicUrl() === stored) setPublicUrl('');
        }
        const verified = deps.storage?.getItem(HOSTING_VERIFIED_URL_KEY);
        if (verified && !storablePublicUrl(verified, port)) {
          deps.storage?.removeItem(HOSTING_VERIFIED_URL_KEY);
          if (restoredUrl() === verified) setRestoredUrl('');
        }
      });
  });
  r.onCleanup(() => {
    generation++;
    session = null;
    credential?.clear();
  });

  function run(label: string, fn: (port: HostingAdminPort, current: () => boolean) => Promise<void>): Promise<void> {
    return runBool(label, fn).then(() => undefined);
  }

  async function runBool(
    label: string,
    fn: (port: HostingAdminPort, current: () => boolean) => Promise<void>,
  ): Promise<boolean> {
    if (r.untrack(busy) || !allowed()) return false;
    const port = deps.port();
    if (!port) return false;
    actionStamp++;
    const epoch = generation;
    const current = () => epoch === generation && deps.port() === port && allowed();
    const step = r.untrack(wizardStep);
    setBusy(true);
    setError('');
    setErrorStep(null);
    setProgress(label);
    try {
      await fn(port, current);
      if (current() && label !== 'Reading this node…') {
        const next = { ...r.untrack(loadErrors) };
        delete next[step];
        // A rate save does not re-read the model inventory; keep its failure visible.
        if (step === 'prices' && modelsError) next.prices = modelsError;
        setLoadErrors(next);
      }
      return true;
    } catch (e) {
      if (current()) {
        const refusal = port.explainRefusal?.(e) ?? null;
        if (refusal) {
          setBlockReason(refusal.reason);
          setBlockRemedy(refusal.remedy);
          setBlockDetails(e instanceof Error ? e.message : String(e));
          setError(refusal.reason);
          setErrorStep('off');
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
      return false;
    } finally {
      setBusy(false);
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
  /** The dashboard's own reads: the wallet and its history, as the template's wallet card shows them. */
  async function readWallet(ledger: NonNullable<HostingAdminPort['ledger']>, current: () => boolean): Promise<void> {
    const results = await Promise.allSettled([ledger.wallet(), ledger.history()]);
    if (!current()) return;
    if (results[0].status === 'fulfilled') {
      setRawWallet(results[0].value);
      // The structured balance too, so the dashboard's fields move with a successful wallet read.
      setBalance(results[0].value.balance);
    }
    if (results[1].status === 'fulfilled') {
      setRawHistory(results[1].value);
    }
    const failure = results.find((result) => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
  }
  /** `HH:MM` on the device's clock, or `` without one. */
  function clockTime(): string {
    const ms = deps.now?.();
    if (ms === undefined || !Number.isFinite(ms)) return '';
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  /**
   * The reachability check: the node's endpoint check, then the files the server settings name,
   * then the HTTPS/WSS probe with its time limits. `background` is the automatic re-check of a
   * restored address: it says when it verified, and leaves the progress line alone.
   */
  async function probeReachability(
    port: HostingAdminPort,
    input: string,
    current: () => boolean,
    background: boolean,
  ): Promise<void> {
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
      return;
    }
    if (storablePublicUrl(input, port)) deps.storage?.setItem(HOSTING_PUBLIC_URL_KEY, input);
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
    if (!current() || attempt !== probeGeneration) return;
    if (fileProblem) {
      setReachabilityStatus(fileProblem);
      setReachabilityOutcome('failure');
      if (!background) setProgress('');
      return;
    }
    try {
      const result = await port.checkReachable(input, { timers: deps.timers });
      if (!current() || attempt !== probeGeneration || publicUrl() !== input) return;
      setVerifiedUrl(input);
      setVerifiedReach(result.reach);
      setRestoredUrl(input);
      // The verification record — only a check that ran earns the bypass a restart gives it.
      deps.storage?.setItem(HOSTING_VERIFIED_URL_KEY, input);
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
    } catch (error) {
      // The status line is this step's error surface: reporting it through hostingError too
      // would draw the same failure twice, once under the button and once at the card's foot.
      if (current() && attempt === probeGeneration) {
        setReachabilityOutcome('failure');
        setReachabilityStatus(error instanceof Error ? error.message : String(error));
        if (!background) setProgress('');
      }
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
  // on the dashboard while the node still holds the setup.
  r.effect(() => {
    if (wizardStep() !== 'dashboard' || r.untrack(setupDone)) return;
    deps.storage?.setItem(HOSTING_SETUP_DONE_KEY, 'true');
    setSetupDone(true);
  });
  // After a restart: hosting on and an address an earlier run verified → check it again, once per
  // connection, in the background. The setup does not wait for it.
  r.effect(() => {
    if (enabled() !== true || !deps.port() || autoChecked) return;
    const restored = r.untrack(restoredUrl);
    if (!restored || r.untrack(publicUrl) !== restored) return;
    autoChecked = true;
    recheckInBackground();
  });
  async function load(): Promise<void> {
    await run('Reading this node…', async (port, current) => {
      // Independent reads: an unjoined wallet must not hide host rates or the signup form.
      const account = session;
      const ledger = port.ledger ?? null;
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
        setSnapshot(answers[0].value);
        setBalance(answers[0].value?.balance ?? null);
      }
      if (answers[1].status === 'fulfilled') {
        setFree(answers[1].value);
        modeKnown = true;
      }
      if (answers[2].status === 'fulfilled') setRates(answers[2].value);
      if (answers[3].status === 'fulfilled') {
        setUsers(answers[3].value);
        setUsersRead(true);
        setReadAt(readClock());
        // A hosted user's payout address may have changed since the review.
        setTransfer(null);
      }
      if (answers[4].status === 'fulfilled') setTerms(answers[4].value);
      else setTerms(null); // Cannot accept stale terms after a failed reload.
      if (answers[5].status === 'fulfilled') {
        setModels(answers[5].value);
        modelsError = '';
      } else {
        const reason: unknown = answers[5].reason;
        modelsError = reason instanceof Error ? reason.message : String(reason);
      }
      if (answers[6].status === 'fulfilled') commitEnabled(answers[6].value);
      const failures: Partial<Record<HostingWizardStep, string>> = {};
      const steps: HostingWizardStep[] = ['join', 'mode', 'prices', 'dashboard', 'account', 'prices', 'off', 'verify'];
      answers.forEach((answer, i) => {
        if (answer.status !== 'rejected') return;
        const step = steps[i];
        const message = answer.reason instanceof Error ? answer.reason.message : String(answer.reason);
        failures[step] = [failures[step], message].filter(Boolean).join('\n');
      });
      // The dashboard's wallet and history read on entry with the rest, once the node has joined the
      // ledger network — an unjoined ledger has no wallet to read, and a failed snapshot read leaves
      // the last known answer for whether there is one.
      const joined =
        answers[0].status === 'fulfilled' ? answers[0].value?.joined === true : r.untrack(snapshot)?.joined === true;
      if (ledger && joined) {
        try {
          await readWallet(ledger, current);
        } catch (e) {
          if (current()) {
            const message = e instanceof Error ? e.message : String(e);
            failures.dashboard = [failures.dashboard, message].filter(Boolean).join('\n');
          }
        }
      }
      if (!current()) return;
      setLoadErrors(failures);
      // Retain the single-error API for existing template consumers; the wizard uses step-local errors.
      setError(Object.values(failures).join('\n'));
      setErrorStep(null);
      setProgress('');
    });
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
      if (!current()) return;
      session = s;
      setEmail(s.email);
      setStage('verify');
      await refreshAccount(s, current);
      if (current())
        setProgress(stage() === 'ready' ? 'Index account ready.' : 'Check your email for the verification code.');
    });
  }
  /** Re-reads the users after a per-user change; the review's recipient may name one of them. */
  async function rereadUsers(port: HostingAdminPort, current: () => boolean): Promise<void> {
    const next = await port.users();
    if (!current()) return;
    setUsers(next);
    setUsersRead(true);
    setReadAt(readClock());
  }
  // The open page's quiet refresh: users and wallet only, outside `run`, so forms are not disabled
  // every minute. A failed read keeps what was shown; the next full load reports it.
  r.effect(() => {
    if (!deps.live?.() || enabled() !== true || !allowed()) return;
    const port = deps.port();
    if (!port) return;
    const epoch = generation;
    const id = deps.timers.setInterval(() => {
      if (r.untrack(busy) || epoch !== generation || deps.port() !== port) return;
      // Reads issued now go stale the moment an action starts: `busy` only says one is running,
      // so an answer captured before a write and landing after it must not overwrite its re-read.
      const stamp = actionStamp;
      const current = () => epoch === generation && deps.port() === port && !r.untrack(busy) && actionStamp === stamp;
      void port
        .users()
        .then((next) => {
          if (!current()) return;
          setUsers(next);
          setUsersRead(true);
          setReadAt(readClock());
        })
        .catch(() => undefined);
      const ledger = port.ledger;
      if (ledger && r.untrack(snapshot)?.joined === true) void readWallet(ledger, current).catch(() => undefined);
    }, HOSTING_POLL_MS);
    r.onCleanup(() => deps.timers.clearInterval(id));
  });
  const earnings = r.memo(() => {
    const page = rawHistory();
    // A payment's date converts with the offset that instant had, not today's.
    return page ? summarizeEarnings(page, users(), unit(), localOffset) : null;
  });
  const userRows = r.memo(() => hostingUserRows(users(), earnings(), readAt(), free()));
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
      // Clearing the field is explicit: forget the saved address and its verification record.
      // Other drafts stay in memory.
      if (!input.trim()) {
        deps.storage?.removeItem(HOSTING_PUBLIC_URL_KEY);
        deps.storage?.removeItem(HOSTING_VERIFIED_URL_KEY);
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
        await probeReachability(port, input, current, false);
      }),
    hostingRecheckReachability: () => recheckInBackground(),
    hostingUpdateListingUrl: (name, description = '', location = '') =>
      run('Updating index profile URL…', async (port, current) => {
        if (!reachabilityVerified()) throw new Error('Verify the current public URL first.');
        if (reachabilityPrivate())
          throw new Error('This address is only reachable on a private network. The index lists public hosts only.');
        if (stage() !== 'ready') throw new Error('Sign in to a verified index account first.');
        const profile =
          name === undefined
            ? undefined
            : {
                name,
                description,
                location,
              };
        await index.updateUrl(account(), port.publicEndpoint(publicUrl()), profile);
        if (current())
          setProgress(
            'Public index profile saved. Verify the directory entry before inviting users. This does not certify routing.',
          );
      }),
    hostingError: error,
    hostingSnapshot: snapshot,
    hostingTerms: r.memo(() => terms()?.text ?? ''),
    hostingAccount: r.memo((): HostingAccountView => ({ email: email(), stage: stage() })),
    hostingEnabled: enabled,
    // Only whether the node hosts: what the app needs at start to open as a host. The rest is read
    // when Settings or the host view opens. A failed read leaves the app as it was.
    hostingReadEnabled: async () => {
      const port = deps.port();
      if (!allowed() || !port) return;
      const stamp = enabledStamp;
      try {
        const on = await port.hostingEnabled();
        // An answer issued before a newer write committed is older knowledge: the write stands.
        if (deps.port() === port && stamp === enabledStamp) commitEnabled(on);
      } catch {
        // Settings reads it again, with the error where it belongs.
      }
    },
    hostingSetEnabled: (on) =>
      run(on ? 'Turning hosting on…' : 'Turning hosting off…', async (port, current) => {
        if (on && blockReason()) throw new Error(blockDetails());
        const previous = r.untrack(enabled);
        // A hostingEnabled read issued before this operation must not overwrite what it commits.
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
        if (!current()) return;
        // Where this off→on came from: the action, not the start-up read. `keepHostView` opens the
        // host view's node page for it — the setup continues there — and the dashboard otherwise.
        setEnabledFromSettings(actual === true && previous !== true);
        commitEnabled(actual);
        if (failure)
          throw failure instanceof Error
            ? failure
            : new Error(typeof failure === 'string' ? failure : 'The executor could not confirm the hosting setting.');
        setEditing(null);
        setProgress(actual ? 'Hosting is on.' : 'Hosting is off.');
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
        if (!current()) return;
        await refreshAccount(s, current);
        if (current() && stage() === 'ready') setEditing(null);
        if (current())
          setProgress(
            stage() === 'ready'
              ? `Email verified. You can now join ${currency()}.`
              : 'The index has not confirmed verification yet. Check the code or send a new one.',
          );
      }),
    hostingResend: () =>
      run('Sending a new code…', async (_, current) => {
        await index.resend(account());
        if (current()) setProgress('Verification email sent.');
      }),
    hostingDelete: (confirmation) =>
      run('Deleting index account…', async (_, current) => {
        if (confirmation !== 'DELETE') throw new Error('Type DELETE to remove your hosting-index account.');
        await index.delete(account());
        if (current()) {
          signOut();
          setProgress('Index account deleted. Local wallet and history were not changed.');
        }
      }),
    hostingJoin: (confirmation = '') =>
      run('Asking the index for an invitation…', async (port, current) => {
        if (stage() !== 'ready') throw new Error('Verify your index email first.');
        if (confirmation && confirmation !== 'REPLACE')
          throw new Error('Type REPLACE to replace the installed network.');
        const s = account();
        const ledger = ledgerOf(port);
        const key = await ledger.agentKey();
        if (!current()) return;
        if (!key) throw new Error('This node did not return its key on the ledger.');
        const provision = await index.requestProof(s, key);
        if (!current()) return;
        setProgress(`Installing ${currency()}…`);
        await ledger.join(provision, confirmation === 'REPLACE');
        if (!current()) return;
        const next = await ledger.snapshot();
        if (current()) {
          setSnapshot(next);
          setBalance(next.balance);
        }
        // A still-installing node may have no wallet to read yet; the card keeps what it had.
        if (current()) {
          try {
            await readWallet(ledger, current);
          } catch {
            // The wallet card answers on the next load.
          }
        }
        if (current())
          setProgress('Join accepted. Installation continues on the node. Reopen Settings to check its status.');
      }),
    hostingSetFreeAccess: (enabled) =>
      run('Saving free access…', async (port, current) => {
        await port.setFreeAccess(enabled);
        if (current()) {
          setFree(enabled);
          modeKnown = true;
          setModeConfirmed(true);
          setEditing(null);
          // Progress must name the mode just chosen; the other mode's text never survives a switch.
          setProgress(enabled ? 'Free access saved.' : 'Paid mode saved.');
        }
      }),
    hostingSaveSuggestedRates: () =>
      run('Saving suggested rates…', async (port, current) => {
        // setRates replaces the whole table: build it only from a fresh, successful read.
        const persisted = await port.rates();
        if (!current()) return;
        setRates(persisted);
        await port.setRates(ratesWithDefaults(persisted, rateRows()));
        const saved = await port.rates();
        if (current()) {
          setRates(saved);
          setProgress('Suggested rates saved.');
        }
      }),
    hostingSetRate: (key, price) =>
      run('Saving rate…', async (port, current) => {
        if (!key) throw new Error('Choose an operation to price.');
        const amount = parseRatePrice(price);
        if (typeof amount === 'string') throw new Error(amount);
        const persisted = await port.rates();
        if (!current()) return;
        setRates(persisted);
        await port.setRates(ratesWith(persisted, rateRows(), key, amount));
        const saved = await port.rates();
        if (current()) {
          setRates(saved);
          setProgress('Rate saved.');
        }
      }),
    hostingLoadWallet: () =>
      run('Reading wallet…', async (port, current) => {
        await readWallet(ledgerOf(port), current);
        if (current()) setProgress('Wallet refreshed.');
      }),
    // Hosting is on: the app is a host and shows the host dashboard. Not only once setup is done,
    // since after a restart the wizard asks for the address check again, and the node still hosts.
    // Host mode follows the settled value only: a refused enable never swaps the views for a
    // setting that rolled back, and the refusal is still read where the switch is.
    hostMode: r.memo(() => allowed() && settledEnabled() === true),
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
        unit: unit(),
        // Without a clock nobody counts as online; every real platform has one.
        now: clock(),
        usersRead: usersRead(),
      });
    }),
    hostingEarnings: earnings,
    hostingUserRows: userRows,
    hostingUsersSummary: r.memo(() => hostingUsersSummary(userRows(), free())),
    hostingWalletView: r.memo(() => hostingWalletView(rawWallet(), rawHistory(), users(), unit())),
    hostingSetUserFreeAccess: (did, on) =>
      run(on ? 'Giving free access…' : 'Ending free access…', async (port, current) => {
        if (!did) throw new Error('Choose a hosted user.');
        // The switch flips before the answer comes: hold the asked value on the row so it keeps
        // showing the choice while the write runs — a refusal puts the node's last answer back,
        // which is what writes the switch's `checked` again.
        const before = r.untrack(users);
        setUsers(before.map((user) => (user.id === did ? { ...user, freeAccess: on } : user)));
        try {
          await port.setUserFreeAccess(did, on);
        } catch (e) {
          if (current()) setUsers(before);
          throw e;
        }
        if (!current()) return;
        await rereadUsers(port, current);
        if (current()) setProgress(on ? 'Free access given.' : 'Free access ended. Usage is metered.');
      }),
    /*
      Resolves whether the credits saved — an `$invoke`'s `onSuccess` fires whenever the call
      settles, and `run` catches rather than rejects, so the editor reads `result`: it closes only
      on true, and keeps the typed amount on the attempt that failed. As `addPeerInfos` resolves.
    */
    hostingSetUserCredits: (did, amountText): Promise<boolean> =>
      runBool('Saving credits…', async (port, current) => {
        if (!did) throw new Error('Choose a hosted user.');
        const amount = parseCredits(amountText);
        if (typeof amount === 'string') throw new Error(amount);
        await port.setUserCredits(did, amount);
        if (!current()) return;
        await rereadUsers(port, current);
        if (current()) setProgress('Credits saved.');
      }),
    hostingPayoutAddress: payout,
    hostingSetPayoutAddress: (text) =>
      run('Saving payout address…', (port, current) => {
        const address = text.trim();
        if (address && !ledgerOf(port).isAddress(address))
          throw new Error(`That is not an address on ${currency()}. Expected ${ledgerOf(port).addressHint}.`);
        if (!current()) return Promise.resolve();
        setPayout(address);
        deps.storage?.setItem(HOSTING_PAYOUT_ADDRESS_KEY, address);
        setProgress(address ? 'Payout address saved on this device.' : 'Payout address removed.');
        return Promise.resolve();
      }),
    hostingTransferReview: r.memo(() => {
      const t = transfer();
      return t ? describeTransfer(t, unit()) : '';
    }),
    hostingReviewTransfer: (recipient, amount) =>
      run('Checking transfer…', (port, current) => {
        // A refused replacement must not leave the previous review confirmable.
        setTransfer(null);
        // Local check only; a throw here lands in run's catch like any other refusal.
        const review = reviewTransfer(recipient, amount, users(), ledgerOf(port));
        if (typeof review === 'string') throw new Error(review);
        if (current()) {
          setTransfer(review);
          setProgress(`Type ${TRANSFER_CONFIRMATION} to confirm the transfer.`);
        }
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
        if (current())
          setProgress(
            `Transfer proposed (${proposal}). It completes when the recipient's node accepts it. Reopen Settings after that to see your new balance.`,
          );
      }),
  };
}
