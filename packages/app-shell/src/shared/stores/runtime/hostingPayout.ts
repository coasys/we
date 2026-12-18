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
 * - Writes and payouts by hand need the node's admin credential, which only this computer's
 *   connection has; a refusal is shown as the node words it.
 *
 * A node without the feature (`HostingPayoutPort.supported()` false, or no port) is `supported:
 * false`, and the page offers the transfer by hand instead.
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
  config: HostingPayoutConfig | null;
  status: HostingPayoutStatus | null;
  log: HostingPayoutRun[];
  busy: boolean;
  error: string;
  progress: string;
  offset: number;
}): HostingPayoutView {
  const c = s.config;
  const st = s.status;
  return {
    supported: s.supported,
    loaded: !!c && !!st,
    busy: s.busy,
    error: s.error,
    progress: s.progress,
    enabled: c?.enabled ?? false,
    address: c?.address ?? '',
    addressConfirmed: c?.addressConfirmed ?? false,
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
  };
}

export interface HostingPayoutMembers {
  hostingPayout: Accessor<HostingPayoutView>;
  hostingPayoutSupported: Accessor<boolean>;
  hostingPayoutLoad: () => Promise<void>;
  hostingPayoutSetAddress: (address: string, lastFour: string) => Promise<void>;
  hostingPayoutSetEnabled: (enabled: boolean) => Promise<void>;
  hostingPayoutSetSchedule: (
    timesLocal: string,
    keepBalance: string,
    minAmount: string,
    maxAmount: string,
  ) => Promise<void>;
  hostingPayoutNow: () => Promise<void>;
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
  const [config, setConfig] = r.signal<HostingPayoutConfig | null>(null);
  const [status, setStatus] = r.signal<HostingPayoutStatus | null>(null);
  const [log, setLog] = r.signal<HostingPayoutRun[]>([]);
  const [busy, setBusy] = r.signal(false);
  const [error, setError] = r.signal('');
  const [progress, setProgress] = r.signal('');

  /** The port when the node offers payout, checked once per port. */
  let checked: HostingPayoutPort | undefined;
  async function usable(): Promise<HostingPayoutPort | undefined> {
    const port = deps.allowed() ? deps.port() : undefined;
    if (!port) {
      setSupported(false);
      return undefined;
    }
    if (checked !== port) {
      const ok = await port.supported();
      if (deps.port() !== port) return undefined;
      setSupported(ok);
      checked = port;
    }
    return r.untrack(supported) ? port : undefined;
  }

  async function readStatus(port: HostingPayoutPort): Promise<void> {
    const [st, entries] = await Promise.all([port.status(), port.log(0, PAYOUT_LOG_PAGE)]);
    if (deps.port() !== port) return;
    setStatus(st);
    setLog(entries);
  }

  async function act(message: string, work: (port: HostingPayoutPort) => Promise<string | void>): Promise<void> {
    const port = await usable();
    if (!port) return;
    setBusy(true);
    setError('');
    setProgress(message);
    try {
      const done = await work(port);
      setProgress(done ?? '');
    } catch (e) {
      setProgress('');
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function write(patch: HostingPayoutConfigPatch, port: HostingPayoutPort): Promise<void> {
    const next = await port.setConfig(patch);
    if (deps.port() !== port) return;
    setConfig(next);
    await readStatus(port);
  }

  const load = () =>
    act('Reading payout settings…', async (port) => {
      const c = await port.config();
      if (deps.port() !== port) return;
      setConfig(c);
      await readStatus(port);
    });

  const view = r.memo(() =>
    derivePayoutView({
      supported: supported(),
      config: config(),
      status: status(),
      log: log(),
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
          await write({ enabled }, port);
          return enabled ? 'Automatic payout is on.' : 'Automatic payout is off.';
        }),
      hostingPayoutSetSchedule: (timesLocal, keepBalance, minAmount, maxAmount) =>
        act('Saving payout schedule…', async (port) => {
          const patch: HostingPayoutConfigPatch = { timesUtc: parseLocalTimes(timesLocal, offset()) };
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
          if (deps.port() === port) await readStatus(port);
          return run.outcome === 'sent'
            ? `Paid out ${run.amount ?? ''} to ${run.address ?? 'your address'}.`.replace('  ', ' ')
            : `Payout ${run.outcome}${run.reason ? `: ${run.reason}` : '.'}`;
        }),
    },
    /** Reads everything now, then the status again every {@link PAYOUT_POLL_MS}; returns the stop. */
    startPolling() {
      void load();
      const id = deps.timers.setInterval(() => {
        void usable().then((port) => (port ? readStatus(port).catch(() => undefined) : undefined));
      }, PAYOUT_POLL_MS);
      return () => deps.timers.clearInterval(id);
    },
  };
}
