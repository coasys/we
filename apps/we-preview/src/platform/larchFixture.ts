/**
 * Larch House, as the space panel's designs show it: the Larch House example with its sample, plus
 * what a space a year into its life has and the example does not ship with — roles held by people,
 * people here now, modules on, and a cover.
 *
 * `?fixture=larch`. Built on the example's own fixture rather than copied from it, so it follows the
 * example's record types, workflow and records as they change.
 */
import { type Fixture, type FixtureRecord, WIDE } from '@we/template-fixtures';

/** The roles, as the policy presets name them, and who holds each. Index into the example's people. */
const ROLES: { slug: string; name: string; description: string; holders: number[] }[] = [
  {
    slug: 'admin',
    name: 'Admin',
    description: 'Change the space itself: its settings, rules and roles.',
    holders: [0, 1],
  },
  { slug: 'steward', name: 'Steward', description: 'Look after the house’s money and repairs.', holders: [2] },
  {
    slug: 'moderator',
    name: 'Moderator',
    description: 'Tidy conversations and hide what does not belong.',
    holders: [],
  },
  {
    slug: 'muted',
    name: 'Muted',
    description: 'Can read, but not post, until a moderator says otherwise.',
    holders: [],
  },
];

/** The example's own fixture (`base`, as the dev server builds it), enriched; `me` holds Admin. */
export function larchFixture(base: Fixture, me: string): Fixture {
  const people = base.agents.map((agent) => agent.did);

  // The person viewing holds Admin, as "you" do in the designs, so every control an admin has shows.
  const grants: FixtureRecord[] = [
    { entity: 'RoleGrant', id: 'larch-grant-admin-me', fields: { role: 'admin', agent: me }, author: people[0] },
  ];
  const roles: FixtureRecord[] = ROLES.flatMap((role) => [
    {
      entity: 'Role',
      id: `larch-role-${role.slug}`,
      fields: { slug: role.slug, name: role.name, description: role.description },
      author: people[0],
    },
    ...role.holders.map((index) => ({
      entity: 'RoleGrant',
      id: `larch-grant-${role.slug}-${index}`,
      fields: { role: role.slug, agent: people[index] },
      author: people[0],
    })),
  ]);

  return {
    ...base,
    id: 'larch',
    space: {
      ...base.space,
      name: 'Larch House',
      description: 'A housing co-op of fourteen households on Larch Road.',
      coverImage: WIDE[3],
      enabledModules: ['call', 'transcribe', 'live', 'polls'],
    },
    // `graph` for the space panel's Graph area, which every deployment with the graph module draws.
    modules: [...(base.modules ?? []), 'call', 'transcribe', 'live', 'polls', 'graph'],
    // Three people here now, one of them on the house page.
    presence: [{ did: people[1], path: '/house' }, { did: people[2] }, { did: people[3] }],
    records: [...(base.records ?? []), ...roles, ...grants],
  };
}
