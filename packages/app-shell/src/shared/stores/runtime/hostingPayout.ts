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
  /** Settings and status have been read at least once. */
  loaded: boolean;
  busy: boolean;
  /** The last failure, in the node's words; empty when none. */
  error: string;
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

/** Minutes to add to UTC for local time: the negative of `Date.getTimezoneOffset()`. */
export type LocalOffset = () => number;
/** This system's offset at the instant `now` gives, so it follows daylight saving. */
const systemOffset =
  (now: () => number): LocalOffset =>
  () =>
    -new Date(now()).getTimezoneOffset();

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
  config: HostingPayoutConfig | null;
  configFresh: boolean;
  status: HostingPayoutStatus | null;
  log: HostingPayoutRun[];
  logRead: boolean;
  busy: boolean;
  error: string;
  progress: string;
  offset: number;
}): HostingPayoutView {
  const c = s.config;
  const st = s.status;
  return {
    supported: s.supported,
    probeFailed: s.probeFailed,
    loaded: !!c && !!st,
    busy: s.busy,
    error: s.error,
    progress: s.progress,
    enabled: c?.enabled ?? false,
    address: c?.address ?? '',
    addressConfirmed: c?.addressConfirmed ?? false,
    configFresh: s.configFresh,
    timesLocal: (c?.timesUtc ?? []).map((t) => utcToLocalTime(t, s.offset)).join(', '),
    keepBalance: c?.keepBalance ?? '',
    minAmount: c?.minAmount ?? '',
    maxAmount: c?.maxAmount ?? '',
    phase: st?.phase ?? '',
    statusText: st ? [PHASE_TEXT[st.phase], st.pausedReason ?? ''].filter(Boolean).join(' ') : '',
    nextRun: st?.nextRunAt ? formatLocalDateTime(st.nextRunAt, s.offset) : '',
    consecutiveFailures: st?.consecutiveFailures ?? 0,
    pausedReason: st?.pausedReason ?? '',
    log: s.log.map((r) => payoutLogRow(r, s.offset)),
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
  /** `timesLocal` null keeps the stored times — pass it when the field was not edited. */
  hostingPayoutSetSchedule: (
    timesLocal: string | null,
    keepBalance: string,
    minAmount: string,
    maxAmount: string,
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
  const [config, setConfig] = r.signal<HostingPayoutConfig | null>(null);
  const [configFresh, setConfigFresh] = r.signal(false);
  const [status, setStatus] = r.signal<HostingPayoutStatus | null>(null);
  const [log, setLog] = r.signal<HostingPayoutRun[]>([]);
  const [logRead, setLogRead] = r.signal(false);
  const [busy, setBusy] = r.signal(false);
  const [error, setError] = r.signal('');
  const [progress, setProgress] = r.signal('');

  /** The port a definitive support answer was read for; a failed probe is not kept and is asked again. */
  let checked: HostingPayoutPort | undefined;
  /** The port the view's answers are about; anything still shown from another is dropped. */
  let seenPort: HostingPayoutPort | undefined;
  /** Issued-read ordering: only the newest read writes back; an older one landing later is dropped. */
  let readSeq = 0;
  const newest = (port: HostingPayoutPort, seq: number) => deps.port() === port && seq === readSeq;

  async function usable(): Promise<HostingPayoutPort | undefined> {
    const port = deps.allowed() ? deps.port() : undefined;
    if (port !== seenPort) {
      seenPort = port;
      // Nothing the last port answered describes this one — nor does its action still run.
      setConfig(null);
      setConfigFresh(false);
      setStatus(null);
      setLog([]);
      setLogRead(false);
      setProbeFailed(false);
      setBusy(false);
      setError('');
      setProgress('');
    }
    if (!port) {
      setSupported(false);
      return undefined;
    }
    if (checked !== port) {
      // Until this port answers, it is not said to offer payout.
      setSupported(false);
      let ok: boolean;
      try {
        ok = await port.supported();
      } catch {
        // A failed check is not "not supported": nothing is cached, so the next use probes again.
        if (deps.port() === port) setProbeFailed(true);
        return undefined;
      }
      if (deps.port() !== port) return undefined;
      // Either definitive answer is kept for this port and not asked again.
      checked = port;
      setSupported(ok);
      setProbeFailed(false);
    }
    return r.untrack(supported) ? port : undefined;
  }

  /**
   * Config, status and log read fresh for `port`, applied only while this is still the newest read.
   * `keep.log` is written rather than read — a run just returned is already in it.
   */
  async function refresh(port: HostingPayoutPort, seq: number, keep?: { log?: HostingPayoutRun[] }): Promise<void> {
    // The shown settings stop being a current answer while their read is out; only its own
    // successful landing makes them fresh again.
    if (newest(port, seq)) setConfigFresh(false);
    await port.config().then(
      (c) => {
        if (newest(port, seq)) {
          setConfig(c);
          setConfigFresh(true);
        }
      },
      (e) => {
        if (newest(port, seq)) setConfigFresh(false);
        throw e;
      },
    );
    if (!newest(port, seq)) return;
    const [st, entries] = await Promise.all([
      port.status(),
      keep?.log !== undefined ? Promise.resolve(keep.log) : port.log(0, PAYOUT_LOG_PAGE),
    ]);
    if (!newest(port, seq)) return;
    setStatus(st);
    setLog(entries);
    if (keep?.log === undefined) setLogRead(true);
  }

  /** Answers whether the action ran to its end — the save result an `onSuccess` branch gates on. */
  async function act(message: string, work: (port: HostingPayoutPort) => Promise<string | void>): Promise<boolean> {
    const port = await usable();
    if (!port) return false;
    setBusy(true);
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
      if (deps.port() === port) setBusy(false);
    }
  }

  async function write(patch: HostingPayoutConfigPatch, port: HostingPayoutPort): Promise<void> {
    const next = await port.setConfig(patch);
    if (deps.port() !== port) return;
    setConfig(next);
    setConfigFresh(true);
    const seq = ++readSeq;
    // The acknowledged write stands; a failed refresh after it is a failed refresh, not a failed save.
    await refresh(port, seq).catch((e) => {
      if (newest(port, seq)) {
        setError(`Saved, but the node could not be read back: ${e instanceof Error ? e.message : String(e)}`);
      }
    });
  }

  const load = () =>
    act('Reading payout settings…', async (port) => {
      await refresh(port, ++readSeq);
    });

  const view = r.memo(() =>
    derivePayoutView({
      supported: supported(),
      probeFailed: probeFailed(),
      config: config(),
      configFresh: configFresh(),
      status: status(),
      log: log(),
      logRead: logRead(),
      busy: busy(),
      error: error(),
      progress: progress(),
      offset: offset(),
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
          const previous = r.untrack(config);
          // we-switch changes its own checked property before dispatching. Mirror that optimistic
          // value so the authoritative answer, a rollback included, causes a real reactive write.
          if (previous) setConfig({ ...previous, enabled });
          try {
            await write({ enabled }, port);
          } catch (e) {
            if (deps.port() === port && previous) setConfig(previous);
            throw e;
          }
          return enabled ? 'Automatic payout is on.' : 'Automatic payout is off.';
        }),
      hostingPayoutSetSchedule: (timesLocal, keepBalance, minAmount, maxAmount) =>
        act('Saving payout schedule…', async (port) => {
          const patch: HostingPayoutConfigPatch = {};
          // Only an edited times field rewrites the stored times.
          if (timesLocal !== null) patch.timesUtc = parseLocalTimes(timesLocal, offset());
          for (const [key, value] of [
            ['keepBalance', keepBalance],
            ['minAmount', minAmount],
            ['maxAmount', maxAmount],
          ] as const) {
            const text = value.trim();
            if (!text) continue;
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
            // The acknowledged run goes in the log at once; a failed refresh after it is a failed
            // refresh, not a failed payout.
            const entries = [run, ...r.untrack(log)];
            setLog(entries);
            const seq = ++readSeq;
            await refresh(port, seq, { log: entries }).catch((e) => {
              if (newest(port, seq)) {
                const why = e instanceof Error ? e.message : String(e);
                // Only a sent run was paid out; a failed, skipped or interrupted one was not.
                setError(
                  run.outcome === 'sent'
                    ? `Paid out, but the node could not be read back: ${why}`
                    : `Payout ${run.outcome}, and the node could not be read back: ${why}`,
                );
              }
            });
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
        () =>
          void usable().then((port) => {
            if (!port) return undefined;
            return refresh(port, ++readSeq).catch(() => undefined);
          }),
        PAYOUT_POLL_MS,
      );
      return () => deps.timers.clearInterval(id);
    },
  };
}
