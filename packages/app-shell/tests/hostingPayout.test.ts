import type { HostingPayoutConfig, HostingPayoutPort, HostingPayoutRun, HostingPayoutStatus } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  checkNewAddress,
  createHostingPayout,
  derivePayoutView,
  formatLocalDateTime,
  localToUtcTime,
  parseLocalTimes,
  PAYOUT_POLL_MS,
  utcToLocalTime,
} from '../src/shared/stores/runtime/hostingPayout';
import { reactivityPorts } from './support/engines';

// Berlin in winter: UTC+1.
const CET = 60;

describe('payout times', () => {
  it('converts between UTC and local time across midnight', () => {
    expect(utcToLocalTime('02:00', CET)).toBe('03:00');
    expect(utcToLocalTime('23:30', CET)).toBe('00:30');
    expect(localToUtcTime('00:30', CET)).toBe('23:30');
    expect(localToUtcTime('09:15', -300)).toBe('14:15');
  });

  it('parses one to four local times into sorted UTC, and refuses anything else', () => {
    expect(parseLocalTimes('15:00, 03:00', CET)).toEqual(['02:00', '14:00']);
    expect(parseLocalTimes('03:00 03:00', CET)).toEqual(['02:00']);
    expect(() => parseLocalTimes('', CET)).toThrow(/one to four/);
    expect(() => parseLocalTimes('1:00, 2:00, 3:00, 4:00, 5:00', CET)).toThrow(/one to four/);
    expect(() => parseLocalTimes('25:00', CET)).toThrow(/not a time/);
  });

  it('shows unix seconds in local time', () => {
    expect(formatLocalDateTime(Date.parse('2026-12-18T01:00:00Z') / 1000, CET)).toBe('2026-12-18 02:00');
  });

  it('converts a moment with the offset that instant has, the schedule with today’s', () => {
    // A winter payout read in summer: the recurring HH:MM follow today's +120, the run's own
    // instant +60 — shown an hour early by a single offset otherwise.
    const winter = Date.parse('2026-01-15T01:00:00Z') / 1000;
    const dstBoundary = Date.parse('2026-03-29T00:00:00Z');
    const view = derivePayoutView({
      supported: true,
      probeFailed: false,
      probeAnswered: true,
      revision: 0,
      config,
      configFresh: true,
      status: { ...status, nextRunAt: winter },
      log: [{ ...run, at: winter }],
      logRead: true,
      busy: false,
      error: '',
      readError: '',
      progress: '',
      offset: (at) => (at !== undefined && at < dstBoundary ? 60 : 120),
    });
    expect(view.timesLocal).toBe('04:00, 16:00'); // '02:00'/'14:00' UTC under the current +120
    expect(view.log[0].when).toBe('2026-01-15 02:00'); // the run's own +60
    expect(view.nextRun).toBe('2026-01-15 02:00');
  });
});

describe('checkNewAddress', () => {
  it('accepts the address only with its last four characters typed back', () => {
    expect(checkNewAddress(' uhCAkOwner9f2a ', '9f2a')).toBe('uhCAkOwner9f2a');
    expect(() => checkNewAddress('uhCAkOwner9f2a', '9f2b')).toThrow(/do not match/);
    expect(() => checkNewAddress('', '')).toThrow(/Enter your payout address/);
  });
});

const config: HostingPayoutConfig = {
  enabled: true,
  address: 'uhCAkOwner9f2a',
  timesUtc: ['02:00', '14:00'],
  keepBalance: '0.5',
  minAmount: '1',
  maxAmount: '500',
  addressConfirmed: true,
};
const run: HostingPayoutRun = {
  id: 'r1',
  at: Date.parse('2026-12-18T01:00:00Z') / 1000,
  trigger: 'schedule',
  outcome: 'sent',
  amount: '1.6',
  address: 'uhCAkOwner9f2a',
  tx: 'uhCkk',
  reason: null,
};
const status: HostingPayoutStatus = {
  phase: 'armed',
  nextRunAt: Date.parse('2026-12-18T13:00:00Z') / 1000,
  consecutiveFailures: 0,
  pausedReason: null,
  lastRun: run,
};

function fakePort(supported = true): HostingPayoutPort & { [k: string]: ReturnType<typeof vi.fn> } {
  let current = { ...config };
  return {
    supported: vi.fn(async () => supported),
    config: vi.fn(async () => current),
    setConfig: vi.fn(async (patch) => {
      current = { ...current, ...patch, addressConfirmed: patch.address ? false : current.addressConfirmed };
      return current;
    }),
    status: vi.fn(async () => status),
    log: vi.fn(async () => [run]),
    payNow: vi.fn(async () => {
      current = { ...current, addressConfirmed: true };
      return run;
    }),
  } as never;
}

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

describe.each(reactivityPorts)('payout under %s', (_, makePort) => {
  function mount(port: HostingPayoutPort | undefined, allowed = true) {
    return mountDynamic(() => port, allowed);
  }

  /** The same, with the shown port read each time — a test can move the connection mid-action. */
  function mountDynamic(getPort: () => HostingPayoutPort | undefined, allowed = true) {
    const r: ReactivityPort = makePort();
    const timers = {
      setTimeout: vi.fn(),
      clearTimeout: vi.fn(),
      setInterval: vi.fn((_cb: unknown, _ms: number) => 7),
      clearInterval: vi.fn(),
    };
    let made!: ReturnType<typeof createHostingPayout>;
    cleanups.push(
      r.root(() => {
        made = createHostingPayout({
          reactivity: r,
          port: getPort,
          allowed: () => allowed,
          timers,
          now: () => 0,
          offset: () => CET,
        });
      }),
    );
    return { ...made, timers };
  }

  it('reads settings, status and log in local time', async () => {
    const { members } = mount(fakePort());
    await members.hostingPayoutLoad();
    const view = members.hostingPayout();
    expect(view.supported).toBe(true);
    expect(view.timesLocal).toBe('03:00, 15:00');
    expect(view.nextRun).toBe('2026-12-18 14:00');
    expect(view.statusText).toBe('Automatic payout is on.');
    expect(view.log).toEqual([{ id: 'r1', when: '2026-12-18 02:00', outcome: 'sent', text: '1.6 sent', tx: 'uhCkk' }]);
  });

  it('is unsupported, and calls nothing more, on a node without the feature or without the port', async () => {
    const port = fakePort(false);
    const { members } = mount(port);
    await members.hostingPayoutLoad();
    expect(members.hostingPayoutSupported()).toBe(false);
    expect(port.config).not.toHaveBeenCalled();
    await members.hostingPayoutLoad();
    expect(port.supported).toHaveBeenCalledTimes(1); // a definitive "no" is kept, not re-asked
    const none = mount(undefined);
    await none.members.hostingPayoutLoad();
    expect(none.members.hostingPayoutSupported()).toBe(false);
  });

  it('probes again after a failed support check rather than caching "unsupported"', async () => {
    const port = fakePort();
    vi.mocked(port.supported).mockRejectedValueOnce(new Error('down'));
    const { members } = mount(port);
    expect(await members.hostingPayoutLoad()).toBe(false);
    expect(members.hostingPayoutSupported()).toBe(false);
    expect(members.hostingPayout().probeFailed).toBe(true);
    expect(members.hostingPayout().error).toBe('');
    expect(await members.hostingPayoutLoad()).toBe(true);
    expect(members.hostingPayoutSupported()).toBe(true);
    expect(members.hostingPayout().probeFailed).toBe(false);
    expect(port.supported).toHaveBeenCalledTimes(2);
  });

  it('marks the log unread until a read of it succeeds', async () => {
    const port = fakePort();
    vi.mocked(port.log).mockRejectedValueOnce(new Error('busy'));
    const { members } = mount(port);
    expect(await members.hostingPayoutLoad()).toBe(false);
    expect(members.hostingPayout().logRead).toBe(false);
    expect(members.hostingPayout().log).toEqual([]);
    expect(await members.hostingPayoutLoad()).toBe(true);
    expect(members.hostingPayout().logRead).toBe(true);
  });

  it('applies the status and the log each as it lands — one read failing drops neither', async () => {
    const port = fakePort();
    const { members } = mount(port);
    vi.mocked(port.log).mockRejectedValueOnce(new Error('busy'));
    expect(await members.hostingPayoutLoad()).toBe(false);
    let view = members.hostingPayout();
    // A failed log read keeps neither the settings nor the status from showing.
    expect(view.phase).toBe('armed');
    expect(view.configFresh).toBe(true);
    expect(view.logRead).toBe(false);
    expect(view.readError).toBe('the log: busy');
    // And a failed status read keeps the log that did land — and nothing else of it.
    vi.mocked(port.status).mockRejectedValueOnce(new Error('busy'));
    expect(await members.hostingPayoutLoad()).toBe(false);
    view = members.hostingPayout();
    expect(view.phase).toBe('armed');
    expect(view.logRead).toBe(true);
    expect(view.readError).toBe('the status: busy');
    // A read that lands clears it.
    expect(await members.hostingPayoutLoad()).toBe(true);
    expect(members.hostingPayout().readError).toBe('');
  });

  it('says a failed poll in readError — an action’s error stays empty — and clears it on recovery', async () => {
    const port = fakePort();
    const { members, startPolling, timers } = mount(port);
    await members.hostingPayoutLoad();
    startPolling();
    await new Promise((res) => setTimeout(res, 0)); // the read startPolling issued lands
    const tick = vi.mocked(timers.setInterval).mock.calls[0][0] as () => Promise<unknown>;
    vi.mocked(port.config).mockRejectedValueOnce(new Error('down'));
    await tick();
    expect(members.hostingPayout().readError).toBe('the settings: down');
    expect(members.hostingPayout().error).toBe('');
    expect(members.hostingPayout().configFresh).toBe(false);
    await tick();
    expect(members.hostingPayout().readError).toBe('');
    expect(members.hostingPayout().configFresh).toBe(true);
  });

  it('holds a port to its support answer through a gap where it was unreachable', async () => {
    const port = fakePort();
    const shown = { current: port as HostingPayoutPort | undefined };
    const { members } = mountDynamic(() => shown.current);
    expect(await members.hostingPayoutLoad()).toBe(true);
    expect(members.hostingPayoutSupported()).toBe(true);
    // The connection drops the port, then brings the same one back: its answer stands —
    // the gap's silence is not the node saying it has no payout support.
    shown.current = undefined;
    await members.hostingPayoutLoad();
    expect(members.hostingPayoutSupported()).toBe(false);
    shown.current = port;
    expect(await members.hostingPayoutLoad()).toBe(true);
    expect(members.hostingPayoutSupported()).toBe(true);
    expect(port.supported).toHaveBeenCalledTimes(1);
  });

  it('rolls the switch back to the stored value when the node refuses the change', async () => {
    const port = fakePort();
    const { members } = mount(port);
    await members.hostingPayoutLoad();
    vi.mocked(port.setConfig).mockRejectedValueOnce(new Error('admin credential required'));
    expect(await members.hostingPayoutSetEnabled(false)).toBe(false);
    expect(members.hostingPayout().enabled).toBe(true);
    expect(members.hostingPayout().error).toBe('admin credential required');
  });

  it('rolls back only the flag on a refusal — a fresher read behind the write stands whole', async () => {
    const port = fakePort();
    const { members } = mount(port);
    await members.hostingPayoutLoad();
    let refuse!: (e: Error) => void;
    vi.mocked(port.setConfig).mockImplementationOnce(() => new Promise((_res, rej) => (refuse = rej)));
    const write = members.hostingPayoutSetEnabled(false);
    await vi.waitFor(() => expect(port.setConfig).toHaveBeenCalled());
    // The optimistic flag draws while the write is out, over the settings last read.
    expect(members.hostingPayout().enabled).toBe(false);
    // A read lands a moved config behind the write: another session changed the address.
    vi.mocked(port.config).mockResolvedValueOnce({ ...config, address: 'uhCAkMovedAddress' });
    await members.hostingPayoutLoad();
    refuse(new Error('denied'));
    expect(await write).toBe(false);
    // The flag falls back to what the node confirmed — and the moved address is not rolled back.
    expect(members.hostingPayout().enabled).toBe(true);
    expect(members.hostingPayout().address).toBe('uhCAkMovedAddress');
  });

  it('a read finishing under an action does not release the action’s hold, nor let a second action start', async () => {
    const port = fakePort();
    const { members } = mount(port);
    let ack!: () => void;
    vi.mocked(port.payNow).mockImplementationOnce(() => new Promise((res) => (ack = () => res(run))));
    const paying = members.hostingPayoutNow();
    await vi.waitFor(() => expect(port.payNow).toHaveBeenCalled());
    expect(members.hostingPayout().busy).toBe(true);
    // A load that lands mid-payout must not clear busy — Pay out now stays held until its own end.
    expect(await members.hostingPayoutLoad()).toBe(true);
    expect(members.hostingPayout().busy).toBe(true);
    // And a second action while one is in flight is refused outright.
    expect(await members.hostingPayoutSetEnabled(false)).toBe(false);
    expect(port.setConfig).not.toHaveBeenCalled();
    ack();
    expect(await paying).toBe(true);
    expect(members.hostingPayout().busy).toBe(false);
  });

  it('applies what arrives — a slow log read does not hold the settings and the status back', async () => {
    const port = fakePort();
    const { members } = mount(port);
    let sendLog!: (rows: HostingPayoutRun[]) => void;
    vi.mocked(port.log).mockImplementationOnce(() => new Promise((res) => (sendLog = res)));
    const loading = members.hostingPayoutLoad();
    // The settings and the status landed while the log is still out: they show at once.
    await vi.waitFor(() => expect(members.hostingPayout().phase).toBe('armed'));
    await vi.waitFor(() => expect(members.hostingPayout().configFresh).toBe(true));
    sendLog([run]);
    expect(await loading).toBe(true);
    expect(members.hostingPayout().logRead).toBe(true);
    expect(members.hostingPayout().log[0].id).toBe('r1');
  });

  it('advances the settings revision only when an answer moves them', async () => {
    const port = fakePort();
    const { members } = mount(port);
    await members.hostingPayoutLoad();
    const rev = members.hostingPayout().revision;
    // The same settings coming back move nothing — what the operator was confirming stays valid.
    await members.hostingPayoutLoad();
    expect(members.hostingPayout().revision).toBe(rev);
    // A changed answer advances it — an opened editor's baseline no longer matches.
    vi.mocked(port.config).mockResolvedValueOnce({ ...config, keepBalance: '3' });
    await members.hostingPayoutLoad();
    expect(members.hostingPayout().revision).toBe(rev + 1);
  });

  it('refuses to save over settings that moved since the editor opened', async () => {
    const port = fakePort();
    const { members } = mount(port);
    await members.hostingPayoutLoad();
    const openedAt = members.hostingPayout().revision;
    // The node answers a moved config meanwhile — a poll, or another session's save.
    vi.mocked(port.config).mockResolvedValueOnce({ ...config, minAmount: '9' });
    await members.hostingPayoutLoad();
    expect(await members.hostingPayoutSetSchedule(null, '1', null, null, openedAt)).toBe(false);
    expect(port.setConfig).not.toHaveBeenCalled();
    expect(members.hostingPayout().error).toMatch(/settings changed while this editor was open/);
    // Saving at the current revision goes through.
    expect(await members.hostingPayoutSetSchedule(null, '1', null, null, members.hostingPayout().revision)).toBe(true);
    expect(port.setConfig).toHaveBeenCalledWith({ keepBalance: '1' });
  });

  it('refuses an amount edited to blank rather than reporting a save that changed nothing', async () => {
    const port = fakePort();
    const { members } = mount(port);
    await members.hostingPayoutLoad();
    // The patch contract has no clear-an-amount operation, so a blank edit cannot mean "keep" —
    // null says that. Blank is a refusal: the editor stays open on it.
    expect(await members.hostingPayoutSetSchedule(null, '', null, null)).toBe(false);
    expect(port.setConfig).not.toHaveBeenCalled();
    expect(members.hostingPayout().error).toMatch(/"Always keep on the node" was left blank/);
    expect(await members.hostingPayoutSetSchedule(null, null, ' ', null)).toBe(false);
    expect(members.hostingPayout().error).toMatch(/"Smallest payout" was left blank/);
    expect(port.setConfig).not.toHaveBeenCalled();
  });

  it('leaves the stored times out of a save that only changes an amount', async () => {
    const port = fakePort();
    const { members } = mount(port);
    expect(await members.hostingPayoutSetSchedule(null, '1', null, null)).toBe(true);
    expect(port.setConfig).toHaveBeenCalledWith({ keepBalance: '1' });
  });

  it('leaves amounts not edited since the editor opened out of the save patch', async () => {
    const port = fakePort();
    const { members } = mount(port);
    await members.hostingPayoutLoad();
    // null marks the fields untouched since opening: only the keep balance is sent, so values the
    // node read in between are not overwritten by what the editor happened to show.
    expect(await members.hostingPayoutSetSchedule(null, '0.75', null, null)).toBe(true);
    expect(port.setConfig).toHaveBeenCalledWith({ keepBalance: '0.75' });
    // An edited one is still sent — and validated as before.
    expect(await members.hostingPayoutSetSchedule(null, null, 'lots', null)).toBe(false);
    expect(members.hostingPayout().error).toMatch(/not an amount/);
    expect(await members.hostingPayoutSetSchedule(null, null, '2', null)).toBe(true);
    expect(port.setConfig).toHaveBeenCalledWith({ minAmount: '2' });
  });

  it('reads the config again after a payout, so a confirmed address shows', async () => {
    const port = fakePort();
    const { members } = mount(port);
    await members.hostingPayoutSetAddress('uhCAkNewAddr1234', '1234');
    expect(members.hostingPayout().addressConfirmed).toBe(false);
    expect(await members.hostingPayoutNow()).toBe(true);
    expect(members.hostingPayout().addressConfirmed).toBe(true);
  });

  it('reports a committed save and payout apart from a failed refresh behind them', async () => {
    const port = fakePort();
    const { members } = mount(port);
    vi.mocked(port.status).mockRejectedValueOnce(new Error('busy'));
    vi.mocked(port.log).mockRejectedValueOnce(new Error('busy'));
    expect(await members.hostingPayoutSetEnabled(false)).toBe(true);
    expect(members.hostingPayout().progress).toBe('Automatic payout is off.');
    // The read-back's failure is not the save's: `readError` says what did not come back.
    expect(members.hostingPayout().error).toBe('');
    expect(members.hostingPayout().readError).toBe('the status: busy\nthe log: busy');
    vi.mocked(port.status).mockRejectedValueOnce(new Error('busy'));
    vi.mocked(port.log).mockRejectedValueOnce(new Error('busy'));
    expect(await members.hostingPayoutNow()).toBe(true);
    const view = members.hostingPayout();
    expect(view.progress).toBe('Paid out 1.6 to uhCAkOwner9f2a.');
    expect(view.error).toBe('');
    expect(view.readError).toBe('the status: busy\nthe log: busy');
    expect(view.log[0].id).toBe('r1'); // the acknowledged run is in the log at once
    expect(view.logRead).toBe(false); // and a read still has to confirm the rest of it
  });

  it('keeps the shown settings unfresh while their re-read is out, fresh only on its own answer', async () => {
    const port = fakePort();
    const { members } = mount(port);
    await members.hostingPayoutLoad();
    expect(members.hostingPayout().configFresh).toBe(true);

    // A re-read is out: the shown settings are an old answer, so confirming against them is off.
    let answer!: (c: HostingPayoutConfig) => void;
    vi.mocked(port.config).mockImplementationOnce(() => new Promise((res) => (answer = res)));
    const reading = members.hostingPayoutLoad();
    await vi.waitFor(() => expect(port.config).toHaveBeenCalledTimes(2));
    expect(members.hostingPayout().configFresh).toBe(false);
    answer(config);
    await reading;
    expect(members.hostingPayout().configFresh).toBe(true);
  });

  it('does not let a superseded config answer restore freshness a newer failure dropped', async () => {
    const port = fakePort();
    const { members } = mount(port);
    await members.hostingPayoutLoad();
    // A slower re-read issued before a failed one: when its late answer lands it is dropped, and
    // the newer failure is what the freshness flag keeps saying.
    let answer!: (c: HostingPayoutConfig) => void;
    vi.mocked(port.config)
      .mockImplementationOnce(() => new Promise((res) => (answer = res)))
      .mockRejectedValueOnce(new Error('config down'));
    const older = members.hostingPayoutLoad();
    const newer = members.hostingPayoutLoad();
    expect(await newer).toBe(false);
    expect(members.hostingPayout().configFresh).toBe(false);
    answer(config);
    // A superseded read reports itself as such — false like a failed one, distinct from a landed one.
    expect(await older).toBe(false);
    expect(members.hostingPayout().configFresh).toBe(false);
  });

  it('says what a payout by hand did when the read-back fails — not "Paid out" for an unsent run', async () => {
    const port = fakePort();
    const { members } = mount(port);
    const unsent: HostingPayoutRun = {
      ...run,
      id: 'r2',
      outcome: 'failed',
      amount: null,
      tx: null,
      reason: 'ledger offline',
    };
    vi.mocked(port.payNow).mockResolvedValueOnce(unsent);
    vi.mocked(port.status).mockRejectedValueOnce(new Error('busy'));
    expect(await members.hostingPayoutNow()).toBe(true);
    const view = members.hostingPayout();
    expect(view.progress).toBe('Payout failed: ledger offline');
    expect(view.error).toBe('');
    expect(view.readError).toBe('the status: busy');
  });

  it('scopes an action’s outcome to its own port — a late ack is not the new port’s progress', async () => {
    const first = fakePort();
    const second = fakePort();
    const shown = { current: first as HostingPayoutPort };
    const { members } = mountDynamic(() => shown.current);
    await members.hostingPayoutLoad();

    let ackFirst!: () => void;
    vi.mocked(first.setConfig).mockImplementationOnce(
      () => new Promise((res) => (ackFirst = () => res({ ...config, enabled: false }))),
    );
    const old = members.hostingPayoutSetEnabled(false);
    await vi.waitFor(() => expect(first.setConfig).toHaveBeenCalled());

    // The connection moves to another node while the write is out; the new port starts its own.
    shown.current = second;
    let ackSecond!: () => void;
    vi.mocked(second.setConfig).mockImplementationOnce(
      () => new Promise((res) => (ackSecond = () => res({ ...config, enabled: false }))),
    );
    const current = members.hostingPayoutSetEnabled(false);
    await vi.waitFor(() => expect(second.setConfig).toHaveBeenCalled());

    // The old port's late acknowledgment writes nothing over the new port's in-flight action.
    ackFirst();
    expect(await old).toBe(true);
    expect(members.hostingPayout().busy).toBe(true);
    expect(members.hostingPayout().progress).toBe('Turning automatic payout off…');

    ackSecond();
    expect(await current).toBe(true);
    expect(members.hostingPayout().busy).toBe(false);
    expect(members.hostingPayout().progress).toBe('Automatic payout is off.');
  });

  it('scopes an action’s outcome to its own port — a late refusal is not the new port’s error', async () => {
    const first = fakePort();
    const second = fakePort();
    const shown = { current: first as HostingPayoutPort };
    const { members } = mountDynamic(() => shown.current);
    await members.hostingPayoutLoad();

    let refuse!: (e: Error) => void;
    vi.mocked(first.setConfig).mockImplementationOnce(() => new Promise((_res, rej) => (refuse = rej)));
    const old = members.hostingPayoutSetEnabled(false);
    await vi.waitFor(() => expect(first.setConfig).toHaveBeenCalled());

    shown.current = second;
    expect(await members.hostingPayoutLoad()).toBe(true);
    expect(members.hostingPayout().error).toBe('');

    // The refused write answers on the port it ran on: the error is not the shown node's to carry.
    refuse(new Error('refused by the old node'));
    expect(await old).toBe(false);
    expect(members.hostingPayout().error).toBe('');
    expect(members.hostingPayout().busy).toBe(false);
  });

  it('drops a read that lands after a newer action refresh', async () => {
    const armed: HostingPayoutStatus = status;
    const off: HostingPayoutStatus = { ...status, phase: 'disabled', nextRunAt: null };
    const port = fakePort();
    const { members, startPolling, timers } = mount(port);
    await members.hostingPayoutLoad();
    startPolling();
    await new Promise((res) => setTimeout(res, 0)); // let the read it issued land
    // A poll's status read is still out…
    let stale!: (s: HostingPayoutStatus) => void;
    vi.mocked(port.status)
      .mockImplementationOnce(() => new Promise((res) => (stale = res)))
      .mockResolvedValue(off);
    const tick = vi.mocked(timers.setInterval).mock.calls[0][0] as () => Promise<unknown>;
    const polled = tick();
    await vi.waitFor(() => expect(port.status).toHaveBeenCalledTimes(3)); // the poll's read is issued
    // …when a newer write commits and refreshes; the old answer then lands and is dropped.
    expect(await members.hostingPayoutSetEnabled(false)).toBe(true);
    stale(armed);
    await polled;
    expect(members.hostingPayout().statusText).toBe('Automatic payout is off.');
  });

  it('reads the config on every poll, so a confirmation on the node arrives', async () => {
    const port = fakePort();
    const { members, startPolling, timers } = mount(port);
    startPolling();
    await members.hostingPayoutLoad();
    await new Promise((res) => setTimeout(res, 0)); // the read startPolling issued counts too
    expect(port.config).toHaveBeenCalledTimes(2);
    const tick = vi.mocked(timers.setInterval).mock.calls[0][0] as () => Promise<unknown>;
    await tick();
    expect(port.config).toHaveBeenCalledTimes(3);
  });

  it('saves a new address only with its last four typed back, and says payouts are paused', async () => {
    const port = fakePort();
    const { members } = mount(port);
    await members.hostingPayoutSetAddress('uhCAkNewAddr1234', '9999');
    expect(port.setConfig).not.toHaveBeenCalled();
    expect(members.hostingPayout().error).toMatch(/do not match/);
    await members.hostingPayoutSetAddress('uhCAkNewAddr1234', '1234');
    expect(port.setConfig).toHaveBeenCalledWith({ address: 'uhCAkNewAddr1234' });
    expect(members.hostingPayout().address).toBe('uhCAkNewAddr1234');
    expect(members.hostingPayout().addressConfirmed).toBe(false);
    expect(members.hostingPayout().progress).toMatch(/paused until one payout by hand/);
  });

  it('sends the schedule in UTC and keeps an amount left empty', async () => {
    const port = fakePort();
    const { members } = mount(port);
    await members.hostingPayoutSetSchedule('04:00', '1', null, null);
    expect(port.setConfig).toHaveBeenCalledWith({ timesUtc: ['03:00'], keepBalance: '1' });
    await members.hostingPayoutSetSchedule('04:00', 'lots', null, null);
    expect(members.hostingPayout().error).toMatch(/not an amount/);
  });

  it('shows a refused payout by hand in the node’s words', async () => {
    const port = fakePort();
    vi.mocked(port.payNow).mockRejectedValueOnce(new Error('admin credential required'));
    const { members } = mount(port);
    await members.hostingPayoutNow();
    expect(members.hostingPayout().error).toBe('admin credential required');
    await members.hostingPayoutNow();
    expect(members.hostingPayout().progress).toBe('Paid out 1.6 to uhCAkOwner9f2a.');
  });

  it('polls the status while asked, and stops', async () => {
    const port = fakePort();
    const { startPolling, timers } = mount(port);
    const stop = startPolling();
    expect(timers.setInterval).toHaveBeenCalledWith(expect.any(Function), PAYOUT_POLL_MS);
    stop();
    expect(timers.clearInterval).toHaveBeenCalledWith(7);
  });
});
