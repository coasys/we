import type { HostingUser } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import type { HostingEarnings } from '../src/shared/stores/runtime/hostingEarnings';
import {
  hostingUserRows,
  hostingUsersSummary,
  ONLINE_WINDOW_MS,
  shortDid,
} from '../src/shared/stores/runtime/hostingUsersView';

const NOW = Date.parse('2026-12-18T12:00:00Z');
const user = (id: string, lastSeen: string | null, extra: Partial<HostingUser> = {}): HostingUser => ({
  email: `${id}@x.org`,
  id,
  lastSeen,
  credits: '5',
  freeAccess: false,
  walletAddress: null,
  ...extra,
});
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();

describe('hostingUserRows', () => {
  it('counts exactly the window as online and one ms more as not', () => {
    const rows = hostingUserRows([user('a', iso(ONLINE_WINDOW_MS)), user('b', iso(ONLINE_WINDOW_MS + 1))], null, NOW);
    expect(rows.map((r) => [r.id, r.online])).toEqual([
      ['a', true],
      ['b', false],
    ]);
    expect(rows[0].lastSeen).toBe('10 min ago');
  });

  it('shows never-seen users as Never, offline, and last', () => {
    const rows = hostingUserRows([user('n', null), user('old', iso(3 * 3600_000)), user('on', iso(1000))], null, NOW);
    expect(rows.map((r) => r.id)).toEqual(['on', 'old', 'n']);
    expect(rows[2]).toMatchObject({ lastSeen: 'Never', online: false });
    expect(rows[1].lastSeen).toBe('3 h ago');
  });

  it('without a clock shows nobody online and the stored timestamp, not an age', () => {
    const seen = iso(1000);
    const [row] = hostingUserRows([user('a', seen)], null, Number.NaN);
    expect(row).toMatchObject({ online: false, lastSeen: seen });
  });

  it('attributes paid totals from earnings and leaves others empty', () => {
    const earnings: HostingEarnings = {
      total: '3.00 HF',
      count: 1,
      recent: [],
      perUser: [{ did: 'a', email: 'a@x.org', total: '3.00 HF', count: 1 }],
      scope: '',
    };
    const rows = hostingUserRows([user('a', null), user('b', null)], earnings, NOW);
    expect(rows.find((r) => r.id === 'a')?.paid).toBe('3.00 HF');
    expect(rows.find((r) => r.id === 'b')?.paid).toBe('');
  });

  it('names an email-less account by its shortened DID and states standing and spaces', () => {
    const did = 'did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK';
    const [row] = hostingUserRows([user(did, null, { email: null, freeAccess: true, perspectiveCount: 1 })], null, NOW);
    expect(row.name).toBe(shortDid(did));
    expect(row.name).not.toBe(did);
    expect(row.standing).toBe('Free access');
    expect(row.perspectives).toBe('1 space');
    const [metered] = hostingUserRows([user('m', null, { perspectiveCount: null })], null, NOW);
    expect(metered.standing).toBe('Metered · 5 credits');
    expect(metered.perspectives).toBe('');
  });

  it('summarises counts', () => {
    const rows = hostingUserRows(
      [user('a', iso(0)), user('b', null, { freeAccess: true }), user('c', null)],
      null,
      NOW,
    );
    expect(hostingUsersSummary(rows)).toEqual({ total: 3, online: 1, metered: 2, free: 1 });
  });

  it('counts the effective policy under host-wide free, keeping the switch on the account flag', () => {
    const rows = hostingUserRows([user('a', iso(0)), user('b', null, { freeAccess: true })], null, NOW, {
      hostFree: true,
    });
    expect(rows.map((r) => [r.id, r.freeAccess, r.metered, r.standing])).toEqual([
      ['a', false, false, 'Free access'],
      ['b', true, false, 'Free access'],
    ]);
    expect(hostingUsersSummary(rows)).toEqual({ total: 2, online: 1, metered: 0, free: 2 });
  });

  it('draws a pending free-access write on the switch while billing follows the confirmed flag', () => {
    // The write the node acknowledged but no read has settled: the switch draws it, but the
    // account is still metered until a read says it is not — a pending grant never showed free.
    const rows = hostingUserRows([user('a', null)], null, NOW, { pending: new Map([['a', true]]) });
    expect(rows[0]).toMatchObject({ freeAccess: true, metered: true, standing: 'Metered · 5 credits' });
    const rowsOff = hostingUserRows([user('b', null, { freeAccess: true })], null, NOW, {
      pending: new Map([['b', false]]),
    });
    expect(rowsOff[0]).toMatchObject({ freeAccess: false, metered: false, standing: 'Free access' });
    // Under host-wide free the confirmed flag decides the standing the same way.
    const hostFree = hostingUserRows([user('a', null)], null, NOW, {
      hostFree: true,
      pending: new Map([['a', false]]),
    });
    expect(hostFree[0]).toMatchObject({ freeAccess: false, metered: false, standing: 'Free access' });
  });
});
