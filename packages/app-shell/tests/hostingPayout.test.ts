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
    payNow: vi.fn(async () => run),
  } as never;
}

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

describe.each(reactivityPorts)('payout under %s', (_, makePort) => {
  function mount(port: HostingPayoutPort | undefined, allowed = true) {
    const r: ReactivityPort = makePort();
    const timers = { setTimeout: vi.fn(), clearTimeout: vi.fn(), setInterval: vi.fn(() => 7), clearInterval: vi.fn() };
    let made!: ReturnType<typeof createHostingPayout>;
    cleanups.push(
      r.root(() => {
        made = createHostingPayout({
          reactivity: r,
          port: () => port,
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
    const none = mount(undefined);
    await none.members.hostingPayoutLoad();
    expect(none.members.hostingPayoutSupported()).toBe(false);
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
