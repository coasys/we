/** The words the host screens use for usage, people and invites. */
import type { HostInviteView, HostTenantView, TenantUsageView } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import {
  formatBytes,
  hostFailure,
  importNotice,
  inviteRows,
  isHeld,
  personRows,
  usageLines,
} from '../src/shared/hostRows';

const usage = (over: Partial<TenantUsageView> = {}): TenantUsageView => ({
  tenantId: 't',
  didScid: 'did:scid:coasys:1:Qm',
  state: 'active',
  activatedAt: 1,
  host: { name: 'A host', runByCoasys: false, operatorDid: 'did:key:z' },
  spaces: [],
  privatePerspectives: 1,
  storage: { usedBytes: 0, measuredAt: '' },
  aiRuns: { day: '', count: 0 },
  spend: { freeAccess: false, credits: null, rates: null, chargedSoFar: 3 },
  ...over,
});

describe('hostRows', () => {
  it('writes sizes in the unit a person reads', () => {
    expect(formatBytes(0)).toBe('0 bytes');
    expect(formatBytes(999)).toBe('999 bytes');
    expect(formatBytes(1500)).toBe('1.5 KB');
    expect(formatBytes(2_000_000)).toBe('2 MB');
    expect(formatBytes(250_000_000)).toBe('250 MB');
    expect(formatBytes(-5)).toBe('0 bytes');
  });

  it('says what a person spends, with the singular where there is one', () => {
    expect(usageLines(usage(), 'a.example').spend).toBe('3 charged so far');
    expect(
      usageLines(usage({ spend: { freeAccess: false, credits: 1, rates: null, chargedSoFar: 0 } }), 'a.example').spend,
    ).toBe('1 credit left');
    expect(
      usageLines(usage({ spend: { freeAccess: false, credits: 5, rates: null, chargedSoFar: 0 } }), 'a.example').spend,
    ).toBe('5 credits left');
    expect(
      usageLines(usage({ spend: { freeAccess: true, credits: null, rates: null, chargedSoFar: 0 } }), 'a.example')
        .spend,
    ).toBe('Free during the closed beta');
  });

  it('names a space with no name, and says who else can see it', () => {
    const lines = usageLines(
      usage({
        spaces: [
          { perspectiveUuid: 'a', name: null, neighbourhoodUrl: 'n://a', sharedWithOtherTenants: false },
          { perspectiveUuid: 'b', name: 'Club', neighbourhoodUrl: 'n://b', sharedWithOtherTenants: true },
        ],
      }),
      'a.example',
    );
    expect(lines.spaces).toEqual([
      { name: 'Untitled space', shared: 'Not shared on this host' },
      { name: 'Club', shared: 'Shared with other people on this host' },
    ]);
    expect(lines.privateSpaces).toBe('1 private space');
  });

  it('names the host by what it calls itself and by the address this computer dialled', () => {
    const lines = usageLines(usage(), 'host.example.org');
    expect(lines.host).toBe('A host');
    expect(lines.address).toBe('host.example.org');
  });

  it('says why a host refused, and what to do, in place of "cannot reach"', () => {
    const refusal = (message: string, data?: unknown) => Object.assign(new Error(message), { data });
    const say = (e: unknown) => hostFailure(e, 'h.example', "Can't reach h.example. Try again.");
    expect(say(refusal('RPC error 400: too-large: 2000000000 bytes is over the limit of 1073741824'))).toBe(
      "This is over h.example's limit of 1.1 GB.",
    );
    expect(say(refusal('RPC error 409: busy: an export or import is open already'))).toBe(
      'Another export or import is running on h.example. Try again when it ends.',
    );
    expect(say(refusal('RPC error 429: rate-limited: retry in 30 s', { retryAfter: 30 }))).toBe(
      'h.example is busy. Try again in 30 seconds.',
    );
    expect(say(refusal('RPC error 400: invalid: not a gzip file'))).toBe(
      "h.example can't read that file. Choose a file exported from Coasys.",
    );
    expect(say(refusal('RPC error 409: keep-data-unavailable: an email account has no key log'))).toBe(
      "h.example can't keep your data for this account. Export it, then leave and delete it.",
    );
    // No refusal, or one with no words here: the host did not answer as far as the person can act on.
    expect(say(new Error('connect ECONNREFUSED'))).toBe("Can't reach h.example. Try again.");
    expect(say(refusal('RPC error 500: internal: boom'))).toBe("Can't reach h.example. Try again.");
  });

  it('says an import joined no shared space, and counts what failed the signature check', () => {
    expect(importNotice({ linksWritten: 4, linksInvalid: 0, neighbourhoodUrls: [] })).toBe('Imported 4 items');
    expect(importNotice({ linksWritten: 1, linksInvalid: 1, neighbourhoodUrls: ['n://a', 'n://b'] })).toBe(
      'Imported 1 item. 1 did not pass the signature check. 2 shared spaces came in as private copies. Ask for a new invite to join again.',
    );
  });

  it('holds a tenant only when the host says held', () => {
    expect(isHeld(usage({ state: 'held' }))).toBe(true);
    expect(isHeld(usage())).toBe(false);
    expect(isHeld(null)).toBe(false);
  });

  it('names each state of a person, and a state it does not know as Unknown', () => {
    const tenant = (state: string): HostTenantView => ({
      tenantId: state,
      didScid: 'did:scid:coasys:1:QmZZZZZZ',
      state,
      createdAt: 1,
      activatedAt: null,
      detachedAt: null,
    });
    const rows = personRows(
      ['pending', 'active', 'held', 'leaving_keep', 'leaving_delete', 'detached', 'deleted', 'new-state'].map(tenant),
    );
    expect(rows.map((r) => r.state)).toEqual([
      'Joining',
      'Active',
      'On hold',
      'Leaving',
      'Leaving',
      'Left',
      'Deleted',
      'Unknown',
    ]);
    // Only a person who left can be removed.
    expect(rows.filter((r) => r.canRemove).map((r) => r.id)).toEqual(['detached']);
    expect(rows[0].label).toBe('Person ZZZZZZ');
  });

  it('gives an invite one status, and revokes only an open one', () => {
    const invite = (over: Partial<HostInviteView>): HostInviteView => ({
      id: 'i',
      createdAt: 1,
      expiresAt: 200,
      usedBy: null,
      revoked: false,
      note: null,
      ...over,
    });
    const rows = inviteRows(
      [invite({}), invite({ usedBy: 't' }), invite({ revoked: true, usedBy: 't' }), invite({ expiresAt: 50 })],
      100,
    );
    expect(rows.map((r) => r.status)).toEqual(['Open', 'Used', 'Revoked', 'Expired']);
    expect(rows.map((r) => r.canRevoke)).toEqual([true, false, false, false]);
    expect(rows[0].note).toBe('No note');
  });
});
