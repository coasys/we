/**
 * The standings people hold across a space: who holds which role, who administers, and the one
 * change that is refused — leaving a space with no admin.
 */
import { describe, expect, it } from 'vitest';

import { ADMIN_ROLE, administers, cannotRevoke, rolesOf, rolesView, withRevocations } from '../src/shared/spaceRoles';

const ANA = 'did:ana';
const BEN = 'did:ben';

const roles = [
  { id: 'r-mod', slug: 'moderator', name: 'Moderator', description: 'Removes what breaks the rules' },
  { id: 'r-admin', slug: 'admin', name: 'Admin' },
];

describe('withRevocations', () => {
  const grants = [
    { id: 'g1', role: 'moderator', agent: ANA, createdAt: '2026-10-01T00:00:00Z' },
    { id: 'g2', role: 'moderator', agent: BEN, createdAt: '2026-10-05T00:00:00Z' },
  ];

  it('takes a grant back from the earliest revocation naming it, and ignores the rest', () => {
    const rows = withRevocations(grants, [
      { id: 'v2', grant: 'g1', createdAt: '2026-10-20T00:00:00Z' },
      { id: 'v1', grant: 'g1', createdAt: '2026-10-10T00:00:00Z' },
      { id: 'v3', grant: 'gone', createdAt: '2026-10-11T00:00:00Z' },
    ]);
    expect(rows.map((g) => [g.id, g.revokedAt])).toEqual([
      ['g1', '2026-10-10T00:00:00.000Z'],
      ['g2', undefined],
    ]);
    expect(rolesView(roles, rows).find((r) => r.slug === 'moderator')?.holders).toEqual([BEN]);
  });

  it('takes a grant back even when its revocation has no readable time', () => {
    const [row] = withRevocations(grants, [{ id: 'v1', grant: 'g1' }]);
    expect(row.revokedAt).toBe(new Date(0).toISOString());
  });

  it('never reads a revocation from the grant itself', () => {
    const [row] = withRevocations([{ ...grants[0], revokedAt: '2026-10-02T00:00:00Z' }], []);
    expect(row.revokedAt).toBeUndefined();
  });
});

describe('rolesView', () => {
  it('leaves out a revoked grant, and with a moment, reads the grants held then', () => {
    const grants = [
      { id: 'g1', role: 'moderator', agent: ANA, createdAt: '2026-10-01T00:00:00Z', revokedAt: '2026-10-10T00:00:00Z' },
      { id: 'g2', role: 'moderator', agent: BEN, createdAt: '2026-10-05T00:00:00Z' },
    ];
    expect(rolesView(roles, grants).find((r) => r.slug === 'moderator')?.holders).toEqual([BEN]);
    const then = (iso: string) =>
      rolesView(roles, grants, Date.parse(iso)).find((r) => r.slug === 'moderator')?.holders;
    expect(then('2026-10-03T00:00:00Z')).toEqual([ANA]);
    expect(then('2026-10-07T00:00:00Z')).toEqual([ANA, BEN]);
    expect(then('2026-10-12T00:00:00Z')).toEqual([BEN]);
  });

  it('lists admin first, each role with its holders once, in the order they were granted', () => {
    const view = rolesView(roles, [
      { id: 'g1', role: 'moderator', agent: BEN },
      { id: 'g2', role: 'admin', agent: ANA },
      { id: 'g3', role: 'moderator', agent: ANA },
      { id: 'g4', role: 'moderator', agent: BEN },
    ]);
    expect(view.map((r) => [r.slug, r.holders])).toEqual([
      ['admin', [ANA]],
      ['moderator', [BEN, ANA]],
    ]);
    expect(view[1]).toMatchObject({ id: 'r-mod', name: 'Moderator', description: 'Removes what breaks the rules' });
  });

  it('shows a role a grant names but no record describes, under its slug', () => {
    expect(rolesView([], [{ id: 'g1', role: 'steward', agent: ANA }])).toEqual([
      { id: '', slug: 'steward', name: 'steward', description: '', holders: [ANA] },
    ]);
  });

  it('ignores a record without a slug, a second record of one slug, and a grant missing either half', () => {
    const view = rolesView(
      [{ id: 'x' }, ...roles, { id: 'dup', slug: 'admin', name: 'Second' }],
      [
        { id: 'g1', role: 'admin' },
        { id: 'g2', agent: ANA },
      ],
    );
    expect(view.map((r) => [r.slug, r.name, r.holders])).toEqual([
      ['admin', 'Admin', []],
      ['moderator', 'Moderator', []],
    ]);
  });
});

describe('rolesOf', () => {
  const view = rolesView(roles, [
    { id: 'g1', role: 'admin', agent: ANA },
    { id: 'g2', role: 'moderator', agent: ANA },
    { id: 'g3', role: 'moderator', agent: BEN },
  ]);

  it('says which roles a person holds', () => {
    expect(rolesOf(view, ANA)).toEqual(['admin', 'moderator']);
    expect(rolesOf(view, BEN)).toEqual(['moderator']);
    expect(rolesOf(view, 'did:nobody')).toEqual([]);
    expect(rolesOf(view, undefined)).toEqual([]);
  });
});

describe('administers', () => {
  it('is holding admin, where anybody does', () => {
    const view = rolesView(roles, [{ id: 'g1', role: ADMIN_ROLE, agent: BEN }]);
    expect(administers(view, BEN, ANA)).toBe(true);
    // Having made the space is no way in once somebody holds the role.
    expect(administers(view, ANA, ANA)).toBe(false);
  });

  it('falls back to whoever made the space while nobody holds admin', () => {
    const view = rolesView(roles, []);
    expect(administers(view, ANA, ANA)).toBe(true);
    expect(administers(view, BEN, ANA)).toBe(false);
  });

  it('is nobody without a person, or without an author to fall back to', () => {
    expect(administers(rolesView(roles, []), undefined, ANA)).toBe(false);
    expect(administers(rolesView(roles, []), ANA, '')).toBe(false);
  });
});

describe('cannotRevoke', () => {
  it('refuses to take admin from the last person holding it', () => {
    const view = rolesView(roles, [{ id: 'g1', role: ADMIN_ROLE, agent: ANA }]);
    expect(cannotRevoke(view, ADMIN_ROLE, ANA)).toMatch(/somebody else has to be an admin first/i);
  });

  it('allows it while another admin remains, and for any other role', () => {
    const two = rolesView(roles, [
      { id: 'g1', role: ADMIN_ROLE, agent: ANA },
      { id: 'g2', role: ADMIN_ROLE, agent: BEN },
    ]);
    expect(cannotRevoke(two, ADMIN_ROLE, ANA)).toBeNull();
    const one = rolesView(roles, [{ id: 'g3', role: 'moderator', agent: ANA }]);
    expect(cannotRevoke(one, 'moderator', ANA)).toBeNull();
  });
});
