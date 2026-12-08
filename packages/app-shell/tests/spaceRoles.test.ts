/**
 * The standings people hold across a space: who holds which role, who administers, and the one
 * change that is refused — leaving a space with no admin.
 */
import { describe, expect, it } from 'vitest';

import { ADMIN_ROLE, administers, cannotRevoke, rolesOf, rolesView } from '../src/shared/spaceRoles';
import { grantRowsOf } from '../src/shared/stores/policy/roles';

const ANA = 'did:ana';
const BEN = 'did:ben';

const roles = [
  { id: 'r-mod', slug: 'moderator', name: 'Moderator', description: 'Removes what breaks the rules' },
  { id: 'r-admin', slug: 'admin', name: 'Admin' },
];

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

describe('grantRowsOf', () => {
  const persons: Record<string, string> = { 'did:key:ana': ANA, 'did:key:ben': BEN };
  const personOf = (did: string) => Promise.resolve(persons[did] ?? did);
  const grant = (fields: Record<string, unknown>) => ({ id: 'g1', role: 'muted', agent: BEN, ...fields }) as never;

  const link = (author: string, target: string) => ({ author, data: { target } });

  it('reads each link that set revokedAt: who wrote it, as a person, and the moment its value states', async () => {
    const [row] = await grantRowsOf(
      [
        grant({
          author: 'did:key:ana',
          revokedAt: '2026-10-10T00:00:00Z',
          __links: {
            revokedAt: [
              link('did:key:ben', 'literal:string:2026-10-09T00%3A00%3A00Z'),
              link('did:key:ana', '2026-10-10T00:00:00Z'),
            ],
          },
        }),
      ],
      personOf,
    );
    expect(row.author).toBe(ANA);
    expect(row.revokedBy).toEqual([
      { person: BEN, at: '2026-10-09T00:00:00Z' },
      { person: ANA, at: '2026-10-10T00:00:00Z' },
    ]);
  });

  it('lists no revoke when the grant has no such link', async () => {
    const rows = await grantRowsOf(
      [
        grant({ author: 'did:key:ana', __links: { revokedAt: [] } }),
        grant({ author: 'did:key:ana', revokedAt: '2026-10-10T00:00:00Z' }),
      ],
      personOf,
    );
    expect(rows.map((row) => row.revokedBy)).toEqual([[], []]);
  });

  it('names nobody for a link whose signature the executor did not verify', async () => {
    const [row] = await grantRowsOf(
      [
        grant({
          author: 'did:key:ana',
          revokedAt: '2026-10-10T00:00:00Z',
          __links: {
            revokedAt: [
              { ...link('did:key:ana', '2026-10-09T00:00:00Z'), proof: { valid: false } },
              { ...link('did:key:ana', '2026-10-10T00:00:00Z'), proof: { valid: true } },
            ],
          },
        }),
      ],
      personOf,
    );
    expect(row.revokedBy).toEqual([
      { person: null, at: '2026-10-09T00:00:00Z' },
      { person: ANA, at: '2026-10-10T00:00:00Z' },
    ]);
  });
});
