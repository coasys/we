/**
 * Automatic payout of a host's earnings (ad4m#2274), as the host's Wallet page reads it.
 *
 * The node runs the payouts, on a daily schedule in UTC, so they happen with the app closed. This
 * store only reads and writes its settings, follows its status and asks for a payout by hand:
 *
 * - **Times are shown in local time.** The node keeps `HH:MM` in UTC; they are converted with the
 *   current offset, so a schedule set in winter moves by an hour in summer, as the node runs it.
 * - **A new address pauses payouts** until one payout by hand to it succeeds. Setting one asks for
 *   its last four characters typed back, so a pasted wrong address is caught before it is saved.
 * - **Nothing is pushed** when a payout fails, so the status is read again on a timer while the host
 *   view is open (`startPolling`).
 * - **The newest read wins.** Polls and the refresh after an action write back only while no read
 *   started later exists, so an old answer landing late cannot restore stale status.
 * - **A save and the read after it are separate.** An acknowledged write or payout is reported even
 *   when the refresh behind it fails; the refresh failure is noted beside it, not shown as the
 *   action's failure.
 * - Writes and payouts by hand need the node's admin credential, which only this computer's
 *   connection has; a refusal is shown as the node words it.
 *
 * A node without the feature (`HostingPayoutPort.supported()` false, or no port) is `supported:
 * false`, and the page offers the transfer by hand instead. A probe that could not be answered is
 * not "unsupported" — it is `probeFailed`, tried again on the next use, and only a definitive
 * answer is kept for the port.
 */
import type {
  HostingPayoutConfig,
  HostingPayoutConfigPatch,
  HostingPayoutPort,
  HostingPayoutRun,
  HostingPayoutStatus,
} from '@we/backend-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import type { PlatformTimers } from '../../platform/port';

/** How often the status is read again while the host view is open. */
export const PAYOUT_POLL_MS = 30_000;
/** Log entries read per page. */
export const PAYOUT_LOG_PAGE = 20;

export interface HostingPayoutLogRow {
  id: string;
  /** Local date and time. */
  when: string;
  outcome: HostingPayoutRun['outcome'];
  /** `1.60 sent`, `skipped`, … with the reason where there is one. */
  text: string;
  /** The transfer's id on the ledger, for a sent payout; empty otherwise. */
  tx: string;
}

export interface HostingPayoutView {
  /** The node offers automatic payout. False until it answers that it does. */
  supported: boolean;
  /** The support check itself could not be answered; it is tried again, and `supported` stays false meanwhile — not the node saying it has none. */
  probeFailed: boolean;
  /** This port's support check has been answered, one way or the other; false while the first probe is still out. */
  probeAnswered: boolean;
  /** Settings and status have been read at least once. */
  loaded: boolean;
  busy: boolean;
  /**
   * Bumps whenever the committed settings differ from what they were — the schedule editor's
   * open-baseline and a pay-now confirmation bind to it, so a poll that changes nothing keeps
   * them and any actual change drops them.
   */
  revision: number;
  /** The last failure, in the node's words; empty when none. */
  error: string;
  /**
   * What the last re-read of the node could not get back, in the node's words; empty when the last
   * reads all landed. Apart from `error`: a read that fails is not an action that was refused — the
   * values on screen are the last answers, and the next read that lands clears it.
   */
  readError: string;
  /** What the last action did, in a sentence; empty when nothing to say. */
  progress: string;
  enabled: boolean;
  /** The payout address; empty when none is set. */
  address: string;
  addressConfirmed: boolean;
  /** The shown settings are a current answer of this node — safe to confirm a payout against. False while their read is out, failed or from another port. */
  configFresh: boolean;
  /** The daily times in local time, `02:00, 14:00`. */
  timesLocal: string;
  keepBalance: string;
  minAmount: string;
  maxAmount: string;
  phase: HostingPayoutStatus['phase'] | '';
  /** Where payouts stand, in a sentence. */
  statusText: string;
  /** The next automatic payout in local time; empty when none is planned. */
  nextRun: string;
  consecutiveFailures: number;
  pausedReason: string;
  log: HostingPayoutLogRow[];
  /** The log was read successfully at least once: only then does an empty `log` mean no payouts yet. */
  logRead: boolean;
}

/** Minutes to add to UTC for local time, at the instant `at` gives — the negative of `Date.getTimezoneOffset()`. */
export type LocalOffset = (at?: number) => number;
/** This system's offset at the instant `now` gives, so it follows daylight saving. */
const systemOffset =
  (now: () => number): LocalOffset =>
  (at?: number) =>
    -new Date(at ?? now()).getTimezoneOffset();

const pad = (n: number) => String(n).padStart(2, '0');
const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** `HH:MM` moved by `minutes`, wrapping around midnight. */
function shiftTime(hhmm: string, minutes: number): string {
  const m = TIME.exec(hhmm.trim());
  if (!m) throw new Error(`"${hhmm}" is not a time. Use HH:MM, for example 02:00.`);
  const total = (((Number(m[1]) * 60 + Number(m[2]) + minutes) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

export const utcToLocalTime = (hhmm: string, offset: number) => shiftTime(hhmm, offset);
export const localToUtcTime = (hhmm: string, offset: number) => shiftTime(hhmm, -offset);

/**
 * `02:00, 14:00` typed in local time → UTC times for the node, sorted, each once. One to four, as
 * the node takes; anything else throws a sentence to show.
 */
export function parseLocalTimes(text: string, offset: number): string[] {
  const parts = text
    .split(/[,\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 1 || parts.length > 4) throw new Error('Give one to four payout times, for example 02:00, 14:00.');
  return [...new Set(parts.map((p) => localToUtcTime(p, offset)))].sort();
}

/** Unix seconds as a local `2026-12-18 02:00`. */
export function formatLocalDateTime(unixSeconds: number, offset: number): string {
  const d = new Date(unixSeconds * 1000 + offset * 60_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** The new address checked against the last four characters the operator typed back. */
export function checkNewAddress(address: string, lastFour: string): string {
  const trimmed = address.trim();
  if (!trimmed) throw new Error('Enter your payout address.');
  if (trimmed.length < 4 || trimmed.slice(-4) !== lastFour.trim())
    throw new Error('The last four characters do not match the address. Check it and type them again.');
  return trimmed;
}

const PHASE_TEXT: Record<HostingPayoutStatus['phase'], string> = {
  disabled: 'Automatic payout is off.',
  noAddress: 'Set a payout address to start automatic payouts.',
  awaitingConfirmation:
    'Automatic payouts are paused until one payout by hand to the new address succeeds. Use Pay out now.',
  armed: 'Automatic payout is on.',
  running: 'A payout is running now.',
  failed: 'Automatic payouts stopped after failing.',
};

export function payoutLogRow(run: HostingPayoutRun, offset: number): HostingPayoutLogRow {
  const amount = run.amount ? `${run.amount} ` : '';
  return {
    id: run.id,
    when: formatLocalDateTime(run.at, offset),
    outcome: run.outcome,
    text: `${amount}${run.outcome}${run.reason ? ` · ${run.reason}` : ''}`,
    tx: run.tx ?? '',
  };
}

export function derivePayoutView(s: {
  supported: boolean;
  probeFailed: boolean;
  probeAnswered: boolean;
  revision: number;
  config: HostingPayoutConfig | null;
  configFresh: boolean;
  status: HostingPayoutStatus | null;
  log: HostingPayoutRun[];
  logRead: boolean;
  busy: boolean;
  error: string;
  readError: string;
  progress: string;
  /**
   * Minutes to add to UTC for local time. The recurring `HH:MM` times convert with today's offset
   * (`s.offset()`) — the node runs them by the clock that will be in force — while a moment like a
   * log row or the next run converts with the offset that instant has (`s.offset(at)`), so a winter
   * payout read in summer is not shown an hour off.
   */
  offset: LocalOffset;
}): HostingPayoutView {
  const c = s.config;
  const st = s.status;
  return {
    supported: s.supported,
    probeFailed: s.probeFailed,
    probeAnswered: s.probeAnswered,
    loaded: !!c && !!st,
    revision: s.revision,
    busy: s.busy,
    error: s.error,
    readError: s.readError,
    progress: s.progress,
    enabled: c?.enabled ?? false,
    address: c?.address ?? '',
    addressConfirmed: c?.addressConfirmed ?? false,
    configFresh: s.configFresh,
    timesLocal: (c?.timesUtc ?? []).map((t) => utcToLocalTime(t, s.offset())).join(', '),
    keepBalance: c?.keepBalance ?? '',
    minAmount: c?.minAmount ?? '',
    maxAmount: c?.maxAmount ?? '',
    phase: st?.phase ?? '',
    statusText: st ? [PHASE_TEXT[st.phase], st.pausedReason ?? ''].filter(Boolean).join(' ') : '',
    nextRun: st?.nextRunAt ? formatLocalDateTime(st.nextRunAt, s.offset(st.nextRunAt * 1000)) : '',
    consecutiveFailures: st?.consecutiveFailures ?? 0,
    pausedReason: st?.pausedReason ?? '',
    log: s.log.map((r) => payoutLogRow(r, s.offset(r.at * 1000))),
    logRead: s.logRead,
  };
}

export interface HostingPayoutMembers {
  hostingPayout: Accessor<HostingPayoutView>;
  hostingPayoutSupported: Accessor<boolean>;
  /**
   * Each answers whether it ran to its end, so an `onSuccess` branch can tell a committed write
   * from a refusal or a missing port.
   */
  hostingPayoutLoad: () => Promise<boolean>;
  hostingPayoutSetAddress: (address: string, lastFour: string) => Promise<boolean>;
  hostingPayoutSetEnabled: (enabled: boolean) => Promise<boolean>;
  /**
   * A null argument keeps that stored value — pass it for a field not edited since the editor
   * opened. `expectedRev` is the `hostingPayout.revision` the editor opened at: when the settings
   * moved since — a poll, another session's save — the save is refused rather than overwriting a
   * change nobody looked at.
   */
  hostingPayoutSetSchedule: (
    timesLocal: string | null,
    keepBalance: string | null,
    minAmount: string | null,
    maxAmount: string | null,
    expectedRev?: number,
  ) => Promise<boolean>;
  hostingPayoutNow: () => Promise<boolean>;
}

export function createHostingPayout(deps: {
  reactivity: ReactivityPort;
  port: () => HostingPayoutPort | undefined;
  /** This connection may manage hosting at all. */
  allowed: () => boolean;
  timers: PlatformTimers;
  /** Wall-clock milliseconds, for the local offset; the platform's `now`. */
  now: () => number;
  offset?: LocalOffset;
}): { members: HostingPayoutMembers; startPolling: () => () => void } {
  const r = deps.reactivity;
  const offset = deps.offset ?? systemOffset(deps.now);
  const [supported, setSupported] = r.signal(false);
  const [probeFailed, setProbeFailed] = r.signal(false);
  const [probeAnswered, setProbeAnswered] = r.signal(false);
  const [config, setConfig] = r.signal<HostingPayoutConfig | null>(null);
  const [configFresh, setConfigFresh] = r.signal(false);
  const [configRev, setConfigRev] = r.signal(0);
  const [status, setStatus] = r.signal<HostingPayoutStatus | null>(null);
  const [log, setLog] = r.signal<HostingPayoutRun[]>([]);
  const [logRead, setLogRead] = r.signal(false);
  // Reads and actions own their busy separately: a read finishing mid-action must not release the
  // action's hold — a view refresh that lands while a payout is out would re-enable Pay out now.
  const [readBusy, setReadBusy] = r.signal(false);
  const [actBusy, setActBusy] = r.signal(false);
  const [error, setError] = r.signal('');
  const [readError, setReadError] = r.signal('');
  const [progress, setProgress] = r.signal('');

  /**
   * The port a definitive support answer was read for, and that answer — kept together so a port
   * that leaves and comes back is held to its answer rather than to `supported` in the meantime.
   * A failed probe is not kept and is asked again.
   */
  let checked: { port: HostingPayoutPort; ok: boolean } | undefined;
  /** The port the view's answers are about; anything still shown from another is dropped. */
  let seenPort: HostingPayoutPort | undefined;
  /** Issued-read ordering: only the newest read writes back; an older one landing later is dropped. */
  let readSeq = 0;
  const newest = (port: HostingPayoutPort, seq: number) => deps.port() === port && seq === readSeq;

  /**
   * Writes a config answer; a value that differs from the shown one advances `configRev`, which the
   * schedule editor's baseline and the pay-now confirmation bind to. A poll that re-reads the same
   * settings moves nothing, so it keeps what the operator was looking at.
   */
  function applyConfig(next: HostingPayoutConfig | null): void {
    const prev = r.untrack(config);
    if (prev === next) return;
    if (!prev || !next || JSON.stringify(prev) !== JSON.stringify(next)) setConfigRev(r.untrack(configRev) + 1);
    setConfig(next);
  }

  async function usable(): Promise<HostingPayoutPort | undefined> {
    const port = deps.allowed() ? deps.port() : undefined;
    if (port !== seenPort) {
      seenPort = port;
      // Nothing the last port answered describes this one — nor does its action still run.
      applyConfig(null);
      setConfigFresh(false);
      setStatus(null);
      setLog([]);
      setLogRead(false);
      setProbeFailed(false);
      setProbeAnswered(false);
      setReadBusy(false);
      setActBusy(false);
      setError('');
      setReadError('');
      setProgress('');
    }
    if (!port) {
      setSupported(false);
      return undefined;
    }
    if (checked?.port === port) {
      // The answer this port already gave stands through a gap where it was unreachable — the gap
      // set `supported` false, and that silence is not the node saying it has none.
      setSupported(checked.ok);
      setProbeAnswered(true);
    } else {
      // Until this port answers, it is not said to offer payout.
      setSupported(false);
      let ok: boolean;
      try {
        ok = await port.supported();
      } catch {
        // A failed check is not "not supported": nothing is cached, so the next use probes again.
        if (deps.port() === port) {
          setProbeFailed(true);
          setProbeAnswered(true);
        }
        return undefined;
      }
      if (deps.port() !== port) return undefined;
      // Either definitive answer is kept for this port and not asked again.
      checked = { port, ok };
      setSupported(ok);
      setProbeFailed(false);
      setProbeAnswered(true);
    }
    return r.untrack(supported) ? port : undefined;
  }

  /**
   * Config, status and log read fresh for `port`, each applied under the sequence guard the moment
   * it lands — a slow log does not hold the settings or status off screen, and a failed read drops
   * nothing the others answered (entries written optimistically stay shown, still unconfirmed).
   * `readError` says which reads did not land ('' once everything did). Answers the failures'
   * message, '' for none, 'superseded' when a newer read has already issued — so a load that was
   * passed by a later one is told apart from one that landed clean.
   */
  async function refresh(port: HostingPayoutPort, seq: number): Promise<string> {
    // The shown settings stop being a current answer while their read is out; only its own
    // successful landing makes them fresh again.
    if (newest(port, seq)) setConfigFresh(false);
    const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
    const failed: string[] = [];
    const apply = <T>(promise: Promise<T>, use: (value: T) => void, name: string): Promise<void> =>
      promise.then(
        (value) => {
          if (newest(port, seq)) use(value);
        },
        (e: unknown) => {
          if (newest(port, seq)) failed.push(`${name}: ${why(e)}`);
        },
      );
    await Promise.all([
      apply(
        port.config(),
        (c) => {
          applyConfig(c);
          setConfigFresh(true);
        },
        'the settings',
      ),
      apply(port.status(), setStatus, 'the status'),
      apply(
        port.log(0, PAYOUT_LOG_PAGE),
        (entries) => {
          setLog(entries);
          setLogRead(true);
        },
        'the log',
      ),
    ]);
    if (!newest(port, seq)) return 'superseded';
    setReadError(failed.join('\n'));
    return failed.join('\n');
  }

  /** Answers whether the action ran to its end — the save result an `onSuccess` branch gates on. */
  async function act(message: string, work: (port: HostingPayoutPort) => Promise<string | void>): Promise<boolean> {
    const port = await usable();
    // One action at a time: a finishing read has already released `busy` under some callers, so the
    // overlap check is the action's own flag, not the union the view shows.
    if (!port || r.untrack(actBusy)) return false;
    setActBusy(true);
    setError('');
    setProgress(message);
    try {
      const done = await work(port);
      // What an action says belongs to the port it ran on: a late answer from a port that is no
      // longer shown must not replace the new port's own progress or error.
      if (deps.port() === port) setProgress(done ?? '');
      return true;
    } catch (e) {
      if (deps.port() === port) {
        setProgress('');
        setError(e instanceof Error ? e.message : String(e));
      }
      return false;
    } finally {
      // Busy is the same scope: ending another port's action must not end this one's spinner.
      if (deps.port() === port) setActBusy(false);
    }
  }

  async function write(patch: HostingPayoutConfigPatch, port: HostingPayoutPort): Promise<void> {
    const next = await port.setConfig(patch);
    if (deps.port() !== port) return;
    applyConfig(next);
    setConfigFresh(true);
    const seq = ++readSeq;
    // The acknowledged write stands; a read-back that fails is `readError`, not this save's failure.
    await refresh(port, seq);
  }

  /**
   * Reads everything now — `act` does not take it, since a failed read is `readError`, not an
   * action's refusal. Answers whether every read landed — a load another load passed answers false.
   */
  async function load(): Promise<boolean> {
    const port = await usable();
    if (!port) return false;
    setReadBusy(true);
    setError('');
    setProgress('Reading payout settings…');
    try {
      const failed = await refresh(port, ++readSeq);
      if (deps.port() === port) setProgress('');
      return failed === '';
    } finally {
      if (deps.port() === port) setReadBusy(false);
    }
  }

  const view = r.memo(() =>
    derivePayoutView({
      supported: supported(),
      probeFailed: probeFailed(),
      probeAnswered: probeAnswered(),
      revision: configRev(),
      config: config(),
      configFresh: configFresh(),
      status: status(),
      log: log(),
      logRead: logRead(),
      busy: readBusy() || actBusy(),
      error: error(),
      readError: readError(),
      progress: progress(),
      offset,
    }),
  );

  return {
    members: {
      hostingPayout: view,
      hostingPayoutSupported: supported,
      hostingPayoutLoad: load,
      hostingPayoutSetAddress: (address, lastFour) =>
        act('Saving payout address…', async (port) => {
          await write({ address: checkNewAddress(address, lastFour) }, port);
          return 'Payout address saved. Automatic payouts stay paused until one payout by hand to it succeeds.';
        }),
      hostingPayoutSetEnabled: (enabled) =>
        act(enabled ? 'Turning automatic payout on…' : 'Turning automatic payout off…', async (port) => {
          const shown = r.untrack(config);
          // we-switch changes its own checked property before dispatching. Mirror that optimistic
          // value so the authoritative answer, a rollback included, causes a real reactive write.
          const optimistic = shown ? { ...shown, enabled } : null;
          if (optimistic) applyConfig(optimistic);
          try {
            await write({ enabled }, port);
          } catch (e) {
            // The refusal rolls back the optimistic flag only: restoring the whole pre-write
            // object would undo a fresher read's address or schedule, and forcing the old flag
            // would misstate one that answered differently.
            if (deps.port() === port && shown && r.untrack(config) === optimistic) applyConfig(shown);
            throw e;
          }
          return enabled ? 'Automatic payout is on.' : 'Automatic payout is off.';
        }),
      hostingPayoutSetSchedule: (timesLocal, keepBalance, minAmount, maxAmount, expectedRev) =>
        act('Saving payout schedule…', async (port) => {
          // The editor saves against the settings it opened on: a poll or another session's write
          // in between changed them, so this draft must not silently replace them.
          if (expectedRev !== undefined && expectedRev !== r.untrack(configRev))
            throw new Error(
              'The payout settings changed while this editor was open. Check the values now shown and save again.',
            );
          const patch: HostingPayoutConfigPatch = {};
          // Only an edited field rewrites what the node holds: null means the field was not
          // touched since the editor opened, so a value the node read in between is kept —
          // the rest are validated as before.
          if (timesLocal !== null) patch.timesUtc = parseLocalTimes(timesLocal, offset());
          for (const [key, label, value] of [
            ['keepBalance', 'Always keep on the node', keepBalance],
            ['minAmount', 'Smallest payout', minAmount],
            ['maxAmount', 'Largest payout', maxAmount],
          ] as const) {
            if (value === null) continue;
            const text = value.trim();
            // The patch contract has no clear-an-amount operation: a field edited to blank is a
            // refusal, not a silent keep — the editor stays open on it.
            if (!text) throw new Error(`"${label}" was left blank — enter an amount, or leave the field as it was.`);
            if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`"${text}" is not an amount. Use a number such as 0.5.`);
            patch[key] = text;
          }
          await write(patch, port);
          return 'Payout schedule saved.';
        }),
      hostingPayoutNow: () =>
        act('Paying out…', async (port) => {
          const run = await port.payNow();
          if (deps.port() === port) {
            // The acknowledged run goes in the log at once; the read-back still runs to confirm
            // the rest of it — a failure there is `readError`, not a failed payout.
            setLog([run, ...r.untrack(log)]);
            const seq = ++readSeq;
            await refresh(port, seq);
          }
          return run.outcome === 'sent'
            ? `Paid out ${run.amount ?? ''} to ${run.address ?? 'your address'}.`.replace('  ', ' ')
            : `Payout ${run.outcome}${run.reason ? `: ${run.reason}` : '.'}`;
        }),
    },
    /** Reads everything now, then everything again every {@link PAYOUT_POLL_MS}; returns the stop. */
    startPolling() {
      void load();
      const id = deps.timers.setInterval(
        // The tick's promise is returned for a caller that awaits it (tests drive the interval);
        // the platform's interval ignores it, and `refresh` already records any failure.
        // eslint-disable-next-line @typescript-eslint/no-misused-promises
        () =>
          usable().then((port) => {
            if (!port) return undefined;
            // Returned rather than swallowed: `refresh` already noted what failed in `readError`,
            // and a caller awaiting the tick waits for the reads to land.
            return refresh(port, ++readSeq);
          }),
        PAYOUT_POLL_MS,
      );
      return () => deps.timers.clearInterval(id);
    },
  };
}
