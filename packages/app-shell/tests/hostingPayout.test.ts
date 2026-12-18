import type { HostingPayoutConfig, HostingPayoutPort, HostingPayoutRun, HostingPayoutStatus } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  checkNewAddress,
  createHostingPayout,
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

  it('rolls the switch back to the stored value when the node refuses the change', async () => {
    const port = fakePort();
    const { members } = mount(port);
    await members.hostingPayoutLoad();
    vi.mocked(port.setConfig).mockRejectedValueOnce(new Error('admin credential required'));
    expect(await members.hostingPayoutSetEnabled(false)).toBe(false);
    expect(members.hostingPayout().enabled).toBe(true);
    expect(members.hostingPayout().error).toBe('admin credential required');
  });

  it('leaves the stored times out of a save that only changes an amount', async () => {
    const port = fakePort();
    const { members } = mount(port);
    expect(await members.hostingPayoutSetSchedule(null, '1', '', '')).toBe(true);
    expect(port.setConfig).toHaveBeenCalledWith({ keepBalance: '1' });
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
    expect(members.hostingPayout().error).toMatch(/^Saved, but the node could not be read back/);
    vi.mocked(port.status).mockRejectedValueOnce(new Error('busy'));
    vi.mocked(port.log).mockRejectedValueOnce(new Error('busy'));
    expect(await members.hostingPayoutNow()).toBe(true);
    const view = members.hostingPayout();
    expect(view.progress).toBe('Paid out 1.6 to uhCAkOwner9f2a.');
    expect(view.error).toMatch(/^Paid out, but the node could not be read back/);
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
    expect(await older).toBe(true);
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
    expect(view.error).toMatch(/^Payout failed, and the node could not be read back: busy/);
    expect(view.error).not.toContain('Paid out');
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
    await members.hostingPayoutSetSchedule('04:00', '1', '', ' ');
    expect(port.setConfig).toHaveBeenCalledWith({ timesUtc: ['03:00'], keepBalance: '1' });
    await members.hostingPayoutSetSchedule('04:00', 'lots', '', '');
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
