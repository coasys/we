/**
 * The host's half of a space's rules: the presets say what they claim, the version in force is the
 * newest one somebody was allowed to write, and the write check refuses what the rules do not allow.
 */
import { evaluate, type Policy, PolicyRefusal, validatePolicy } from '@we/backend-shared';
import type { EntityWrite } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { describe, expect, it, vi } from 'vitest';

import {
  actorFacts,
  canFrom,
  COMMUNITY_POLICY,
  createPolicyCheck,
  describePolicy,
  governedBy,
  type GovernedSpace,
  OPEN_POLICY,
  policyHistory,
  policyView,
  presetOf,
  recordCounts,
  type SpaceStanding,
} from '../src/shared/spacePolicy';
import { type RevokeLink, type RoleGrantRow, rolesView } from '../src/shared/spaceRoles';

const standing: SpaceStanding = {
  roles: rolesView(
    [],
    [
      { id: 'g1', role: 'admin', agent: 'did:admin' },
      { id: 'g2', role: 'moderator', agent: 'did:mod' },
      { id: 'g3', role: 'muted', agent: 'did:muted' },
    ],
  ),
  creator: 'did:admin',
};

const judge = (policy: Policy, person: string, request: Parameters<typeof evaluate>[1]) =>
  evaluate(policy, request, actorFacts(standing, person));

const catalogue = Object.fromEntries(
  Object.entries(CORE_MANIFEST.entities).map(([name, entity]) => [name, Object.keys(entity.relations ?? {})]),
);

describe('the presets', () => {
  it('are sound, and name only entities and relations the space has', () => {
    expect(validatePolicy(OPEN_POLICY, catalogue)).toEqual([]);
    expect(validatePolicy(COMMUNITY_POLICY, catalogue)).toEqual([]);
    expect(presetOf(COMMUNITY_POLICY)).toBe('community');
    expect(presetOf({ ...OPEN_POLICY, permissions: OPEN_POLICY.permissions.slice(1) })).toBeNull();
  });

  it('open: every member may do anything but change the rules and the roles', () => {
    expect(judge(OPEN_POLICY, 'did:ann', { action: 'CollectionBlock.delete', author: 'did:bob' })).toBeNull();
    expect(judge(OPEN_POLICY, 'did:ann', { action: 'Space.edit' })).toBeNull();
    expect(judge(OPEN_POLICY, 'did:ann', { action: 'Policy.edit' })?.reason).toBe('not-permitted');
    expect(judge(OPEN_POLICY, 'did:ann', { action: 'RoleGrant.create' })?.reason).toBe('not-permitted');
    expect(judge(OPEN_POLICY, 'did:admin', { action: 'RoleGrant.create' })).toBeNull();
  });

  describe('community', () => {
    const P = COMMUNITY_POLICY;

    it('lets members make things and look after their own', () => {
      expect(judge(P, 'did:ann', { action: 'CollectionBlock.create', author: 'did:ann' })).toBeNull();
      expect(judge(P, 'did:ann', { action: 'CollectionBlock.edit', author: 'did:ann' })).toBeNull();
      expect(judge(P, 'did:ann', { action: 'CollectionBlock.edit', author: 'did:bob' })?.reason).toBe('not-permitted');
      expect(judge(P, 'did:ann', { action: 'CollectionBlock.delete', author: 'did:bob' })?.reason).toBe(
        'not-permitted',
      );
      expect(judge(P, 'did:ann', { action: 'Signal.delete', author: 'did:ann' })).toBeNull();
    });

    it('lets moderators and admins delete anything', () => {
      expect(judge(P, 'did:mod', { action: 'CollectionBlock.delete', author: 'did:bob' })).toBeNull();
      expect(judge(P, 'did:admin', { action: 'Placement.delete', author: 'did:bob' })).toBeNull();
      expect(judge(P, 'did:ann', { action: 'Placement.delete', author: 'did:bob' })?.reason).toBe('not-permitted');
    });

    it('lets anybody move any card and anything on the canvas, but not rewrite somebody else’s card', () => {
      const move = { action: 'TaskBlock.edit', author: 'did:bob', changed: ['status'] };
      expect(judge(P, 'did:ann', move)).toBeNull();
      expect(judge(P, 'did:ann', { ...move, changed: ['title'] })?.reason).toBe('condition');
      expect(judge(P, 'did:bob', { ...move, changed: ['title'] })).toBeNull();
      expect(judge(P, 'did:ann', { action: 'Placement.edit', author: 'did:bob' })).toBeNull();
    });

    it('keeps the space and its vocabulary to its admins', () => {
      for (const action of [
        'Space.edit',
        'SignalType.create',
        'TaskState.edit',
        'Topic.delete',
        'SpaceLandmark.edit',
      ]) {
        expect(judge(P, 'did:ann', { action, author: 'did:ann' })?.reason).toBe('not-permitted');
        expect(judge(P, 'did:admin', { action, author: 'did:ann' })).toBeNull();
      }
      expect(judge(P, 'did:ann', { action: 'SpaceLandmark.create', author: 'did:ann' })).toBeNull();
    });

    it('takes making, editing and adding away from the muted, and leaves deleting their own', () => {
      expect(judge(P, 'did:muted', { action: 'CollectionBlock.create', author: 'did:muted' })?.reason).toBe(
        'not-permitted',
      );
      expect(judge(P, 'did:muted', { action: 'CollectionBlock.children.add', author: 'did:muted' })?.reason).toBe(
        'not-permitted',
      );
      expect(judge(P, 'did:muted', { action: 'CollectionBlock.delete', author: 'did:muted' })).toBeNull();
    });
  });
});

describe('actorFacts', () => {
  it('makes the creator an admin while nobody holds the role, and only then', () => {
    const empty: SpaceStanding = { roles: [], creator: 'did:ann' };
    expect(actorFacts(empty, 'did:ann').roles).toEqual(['admin']);
    expect(actorFacts(empty, 'did:bob').roles).toEqual([]);
    expect(actorFacts({ ...standing, creator: 'did:ann' }, 'did:ann').roles).toEqual([]);
  });
});

describe('the policy in force', () => {
  // Copied, as a stored value would be: a version never shares an object with the code that wrote it.
  const doc = (policy: Policy): unknown => structuredClone(policy);

  it('reads as open with no versions, and as the newest version an admin wrote', () => {
    expect(policyHistory([], standing).policy).toBe(OPEN_POLICY);
    const versions = [
      { id: 'v1', author: 'did:admin', createdAt: 1, document: doc(COMMUNITY_POLICY) },
      { id: 'v2', author: 'did:admin', createdAt: 2, document: doc(OPEN_POLICY) },
    ];
    expect(policyHistory(versions, standing).policy).toEqual(OPEN_POLICY);
  });

  it('ignores a version its author was not allowed to write, and one that does not parse', () => {
    const versions = [
      { id: 'v1', author: 'did:admin', createdAt: 1, document: doc(COMMUNITY_POLICY) },
      { id: 'v2', author: 'did:ann', createdAt: 2, document: doc(OPEN_POLICY) },
      { id: 'v3', author: 'did:admin', createdAt: 3, document: 'not a policy' },
    ];
    expect(policyHistory(versions, standing).policy).toEqual(COMMUNITY_POLICY);
  });

  it('judges a version by the roles held when it was written, so it outlasts its author’s role', () => {
    const grants = [
      {
        id: 'g1',
        role: 'admin',
        agent: 'did:ann',
        createdAt: 0,
        revokedAt: new Date(10).toISOString(),
        revokedBy: [{ person: 'did:ann', at: new Date(10).toISOString() }],
      },
      { id: 'g2', role: 'admin', agent: 'did:bob', createdAt: 5 },
    ];
    const history: SpaceStanding = { roles: rolesView([], grants), creator: 'did:ann', history: { roles: [], grants } };
    expect(history.roles[0].holders).toEqual(['did:bob']);
    // Ann wrote it while she was an admin; she no longer is, and it still holds.
    const written = [{ id: 'v1', author: 'did:ann', createdAt: 3, document: doc(COMMUNITY_POLICY) }];
    expect(policyHistory(written, history).policy).toEqual(COMMUNITY_POLICY);
    // One she wrote after stepping down does not count.
    const late = [...written, { id: 'v2', author: 'did:ann', createdAt: 20, document: doc(OPEN_POLICY) }];
    expect(policyHistory(late, history).policy).toEqual(COMMUNITY_POLICY);
  });

  it('judges a version by the one before it, so no version can approve itself', () => {
    const anyoneEdits: Policy = { format: 1, permissions: [{ action: 'Policy.edit', by: ['member'] }] };
    const versions = [{ id: 'v1', author: 'did:ann', createdAt: 1, document: doc(anyoneEdits) }];
    expect(policyHistory(versions, standing).policy).toBe(OPEN_POLICY);
    // Once an admin writes it, it is in force, and then a member's version counts.
    const after = [
      { id: 'v0', author: 'did:admin', createdAt: 0, document: doc(anyoneEdits) },
      { id: 'v1', author: 'did:ann', createdAt: 1, document: doc(COMMUNITY_POLICY) },
    ];
    expect(policyHistory(after, standing).policy).toEqual(COMMUNITY_POLICY);
  });
});

describe('rule records written at one moment', () => {
  const shows = (versions: Parameters<typeof policyHistory>[0], grants: RoleGrantRow[] = []) => {
    const standing: SpaceStanding = {
      roles: rolesView([], grants),
      creator: 'did:ann',
      history: { roles: [], grants },
    };
    const space = governedBy(policyHistory(versions, standing), standing);
    return [
      ...grants.map((grant) => recordCounts(space, 'RoleGrant', { ...grant }, grant.author!)),
      ...versions.map((version) => recordCounts(space, 'Policy', { ...version }, version.author!)),
    ];
  };

  it('shows both grants where the second was written by whom the first made an admin', () => {
    const grants = [
      { id: 'g1', role: 'admin', agent: 'did:bob', author: 'did:ann', createdAt: 5 },
      { id: 'g2', role: 'admin', agent: 'did:cat', author: 'did:bob', createdAt: 5 },
    ];
    expect(shows([], grants)).toEqual([true, true]);
  });

  it('shows both versions where the second was allowed by the first', () => {
    const anyoneEdits: Policy = { format: 1, permissions: [{ action: 'Policy.edit', by: ['member'] }] };
    const versions = [
      { id: 'v1', author: 'did:ann', createdAt: 5, document: structuredClone(anyoneEdits) as unknown },
      { id: 'v2', author: 'did:bob', createdAt: 5, document: structuredClone(COMMUNITY_POLICY) as unknown },
    ];
    expect(shows(versions)).toEqual([true, true]);
  });

  it('hides what the walk refused', () => {
    const grants = [{ id: 'g1', role: 'admin', agent: 'did:bob', author: 'did:bob', createdAt: 5 }];
    expect(shows([], grants)).toEqual([false]);
  });
});

describe('the write check', () => {
  const governed: GovernedSpace = { ...standing, policy: COMMUNITY_POLICY };
  const setup = (me: string, space: GovernedSpace | null = governed) =>
    createPolicyCheck({
      me: async () => me,
      personOf: async (did) => did,
      space: async () => space,
    });
  const write = (over: Partial<EntityWrite>): EntityWrite => ({
    dataset: {},
    entity: 'CollectionBlock',
    kind: 'create',
    ...over,
  });

  it('lets an allowed write through without reading the record', async () => {
    const record = vi.fn(() => ({ author: 'did:ann' }));
    await expect(setup('did:ann')(write({ record }))).resolves.toBeUndefined();
    await expect(setup('did:ann')(write({ entity: 'Space', kind: 'edit', record, data: {} }))).rejects.toThrow();
    expect(record).not.toHaveBeenCalled();
  });

  it('refuses with a PolicyRefusal, reading the record when the rule needs its author', async () => {
    const record = vi.fn(() => ({ author: 'did:bob', kind: 'post' }));
    const refused = setup('did:ann')(write({ kind: 'delete', id: 'p1', record }));
    await expect(refused).rejects.toBeInstanceOf(PolicyRefusal);
    await expect(refused).rejects.toMatchObject({
      refusal: { reason: 'not-permitted', action: 'CollectionBlock.delete' },
    });
    expect(record).toHaveBeenCalled();
    await expect(setup('did:bob')(write({ kind: 'delete', id: 'p1', record }))).resolves.toBeUndefined();
  });

  it('judges an edit by the fields it changes', async () => {
    const record = () => ({ author: 'did:bob' });
    const check = setup('did:ann');
    await expect(
      check(write({ entity: 'TaskBlock', kind: 'edit', data: { status: 'done' }, record })),
    ).resolves.toBeUndefined();
    await expect(check(write({ entity: 'TaskBlock', kind: 'edit', data: { title: 'x' }, record }))).rejects.toThrow();
  });

  it('refuses every write while the space’s rules cannot be read', async () => {
    const check = createPolicyCheck({
      me: async () => 'did:ann',
      personOf: async (did) => did,
      space: async () => {
        throw new Error('executor unreachable');
      },
    });
    const refused = check(write({}));
    await expect(refused).rejects.toBeInstanceOf(PolicyRefusal);
    await expect(refused).rejects.toMatchObject({
      refusal: { reason: 'unreadable', action: 'CollectionBlock.create' },
    });
  });

  it('leaves what moving work into a state asks for to whoever administers the space, under any preset', async () => {
    const open = (me: string) => setup(me, { ...standing, policy: OPEN_POLICY });
    const review = () => ({ author: 'did:admin', name: 'Review', approvals: 2, approverKind: 'reviewer' });
    const edit = (data: Record<string, unknown>, entity = 'TaskState') =>
      write({ entity, kind: 'edit', id: 's1', data, record: review });
    // Everything else a member may do under `open`, renaming the state included.
    await expect(open('did:ann')(edit({ name: 'Checking' }))).resolves.toBeUndefined();
    await expect(open('did:ann')(edit({ name: 'Checking', approvals: 2 }))).resolves.toBeUndefined();
    for (const data of [{ approvals: 0 }, { approverKind: '' }, { evidence: [{ entity: 'comment' }] }]) {
      await expect(open('did:ann')(edit(data))).rejects.toMatchObject({
        refusal: { reason: 'not-permitted', action: 'TaskState.edit' },
      });
      await expect(open('did:admin')(edit(data))).resolves.toBeUndefined();
    }
    await expect(
      open('did:ann')(write({ entity: 'TaskState', kind: 'delete', id: 's1', record: review })),
    ).rejects.toThrow(PolicyRefusal);
    await expect(open('did:ann')(edit({ taskWorkflowRule: 'next' }, 'Space'))).rejects.toThrow(PolicyRefusal);
    await expect(open('did:ann')(edit({ name: 'Garden' }, 'Space'))).resolves.toBeUndefined();
  });

  it('does not judge a write to anything that is not a space', async () => {
    await expect(setup('did:muted', null)(write({}))).resolves.toBeUndefined();
  });
});

describe('canFrom', () => {
  it('answers what the write check would, from the view a template holds', () => {
    const view = (me: string) => policyView(COMMUNITY_POLICY, standing, me, true);
    const post = { kind: 'post', author: 'did:bob' };
    expect(canFrom(view('did:ann'), 'CollectionBlock.delete', post)).toBe(false);
    expect(canFrom(view('did:bob'), 'CollectionBlock.delete', post)).toBe(true);
    expect(canFrom(view('did:mod'), 'CollectionBlock.delete', post)).toBe(true);
    expect(canFrom(view('did:ann'), 'CollectionBlock.create')).toBe(true);
    expect(canFrom(view('did:muted'), 'CollectionBlock.create')).toBe(false);
    expect(canFrom({ ...view('did:ann'), loaded: false }, 'CollectionBlock.create')).toBe(false);
  });
});

describe('describePolicy', () => {
  it('says each permission as a sentence, naming roles as the community does', () => {
    const roles = rolesView([{ id: 'r', slug: 'moderator', name: 'Steward' }], []);
    expect(describePolicy(COMMUNITY_POLICY, roles).slice(0, 3)).toEqual([
      'Members, except anyone muted, may make anything.',
      'The author and admins, except anyone muted, may edit anything.',
      'The author, stewards and admins may delete anything.',
    ]);
    expect(describePolicy(COMMUNITY_POLICY)).toContain(
      'Members, except anyone muted, may edit tasks, changing only the status.',
    );
    expect(describePolicy(COMMUNITY_POLICY)).toContain('Admins may delete the space.');
  });
});

describe('a bot’s records and a grant’s revoke', () => {
  const OWNER = 'did:owner';
  const community = [
    { id: 'v1', author: 'did:admin', createdAt: 1, document: structuredClone(COMMUNITY_POLICY) as unknown },
  ];
  /** `did:admin` is made an admin by the space's maker; the owner is muted at 10. */
  const grants = (extra: Partial<RoleGrantRow> = {}): RoleGrantRow[] => [
    { id: 'g0', role: 'admin', agent: 'did:admin', author: 'did:ann', createdAt: 0 },
    { id: 'g1', role: 'muted', agent: OWNER, author: 'did:admin', createdAt: 10, ...extra },
  ];
  const space = (rows: RoleGrantRow[]) => {
    const standing: SpaceStanding = {
      roles: rolesView([], rows),
      creator: 'did:ann',
      history: { roles: [], grants: rows },
    };
    return governedBy(policyHistory(community, standing), standing);
  };
  const post = (createdAt: number) => ({ id: 'p', author: 'did:key:device', createdAt });
  /** A link that set `revokedAt`, by `person`, to the moment `ms`. */
  const revokeBy = (person: string | null, ms: number): RevokeLink => ({ person, at: new Date(ms).toISOString() });

  describe('a record dated before its owner was muted', () => {
    it('is hidden when a bot wrote it, as the author sets its date', () => {
      expect(recordCounts(space(grants()), 'CollectionBlock', post(5), OWNER, true)).toBe(false);
    });

    it('is hidden when a bot wrote it before the first restricted policy, which is not judged as open', () => {
      expect(recordCounts(space(grants()), 'CollectionBlock', post(0), OWNER, true)).toBe(false);
    });

    it('is still shown when its owner wrote it', () => {
      expect(recordCounts(space(grants()), 'CollectionBlock', post(5), OWNER, false)).toBe(true);
      expect(recordCounts(space(grants()), 'CollectionBlock', post(5), OWNER)).toBe(true);
    });

    it('is shown when a bot wrote it for an owner who is not muted', () => {
      expect(
        recordCounts(
          space(grants({ revokedBy: [revokeBy('did:admin', 20)] })),
          'CollectionBlock',
          post(5),
          OWNER,
          true,
        ),
      ).toBe(true);
    });
  });

  describe('the revoke of a grant', () => {
    const mutedNow = (rows: RoleGrantRow[]) => {
      const { grants: counted } = policyHistory(community, {
        roles: rolesView([], rows),
        creator: 'did:ann',
        history: { roles: [], grants: rows },
      });
      return rolesView([], counted).find((r) => r.slug === 'muted')?.holders ?? [];
    };

    it('does not count when its author could not administer the grant: the owner stays muted', () => {
      expect(mutedNow(grants({ revokedBy: [revokeBy(OWNER, 20)] }))).toEqual([OWNER]);
    });

    it('is a link at a time: an admin’s revoke stands when the owner writes another link after it', () => {
      const rows = grants({ revokedBy: [revokeBy('did:admin', 20), revokeBy(OWNER, 25)] });
      expect(mutedNow(rows)).toEqual([]);
      expect(recordCounts(space(rows), 'CollectionBlock', post(5), OWNER, true)).toBe(true);
    });

    it('stands whatever the owner’s later link says, even one dated before the admin’s', () => {
      expect(mutedNow(grants({ revokedBy: [revokeBy('did:admin', 20), revokeBy(OWNER, 12)] }))).toEqual([]);
    });

    it('ends the grant at the first link whose author could administer it, not at an earlier one', () => {
      const rows = grants({ revokedBy: [revokeBy(OWNER, 12), revokeBy('did:admin', 20)] });
      const { grants: counted } = policyHistory(community, {
        roles: rolesView([], rows),
        creator: 'did:ann',
        history: { roles: [], grants: rows },
      });
      expect(counted.find((g) => g.id === 'g1')?.revokedAt).toBe(new Date(20).toISOString());
    });

    it('does not count with only unauthorised links, or with none, or with an author unknown', () => {
      expect(mutedNow(grants({ revokedBy: [revokeBy(OWNER, 20), revokeBy('did:other', 21)] }))).toEqual([OWNER]);
      expect(mutedNow(grants({ revokedAt: new Date(20).toISOString() }))).toEqual([OWNER]);
      expect(mutedNow(grants({ revokedBy: [revokeBy(null, 20)] }))).toEqual([OWNER]);
    });

    it('is never before its grant, whatever moment its link gives', () => {
      expect(mutedNow(grants({ revokedBy: [revokeBy('did:admin', 3)] }))).toEqual([]);
    });

    it('is not judged when its link has no valid author, even where anyone may create a grant', () => {
      const anyone: Policy = {
        format: COMMUNITY_POLICY.format,
        permissions: [{ action: 'RoleGrant.create', by: ['anyone'] }, ...COMMUNITY_POLICY.permissions],
      };
      const rows = grants({ revokedBy: [revokeBy(null, 20)] });
      const { grants: counted } = policyHistory(
        [{ id: 'v1', author: 'did:admin', createdAt: 1, document: structuredClone(anyone) as unknown }],
        { roles: rolesView([], rows), creator: 'did:ann', history: { roles: [], grants: rows } },
      );
      expect(rolesView([], counted).find((r) => r.slug === 'muted')?.holders).toEqual([OWNER]);
    });

    it('is judged by the roles held when it was made: an admin who has stepped down does not revoke', () => {
      const rows = [
        ...grants({ revokedBy: [revokeBy('did:admin2', 20)] }),
        {
          id: 'g2',
          role: 'admin',
          agent: 'did:admin2',
          author: 'did:admin',
          createdAt: 2,
          revokedBy: [revokeBy('did:admin', 15)],
        },
      ];
      expect(mutedNow(rows)).toEqual([OWNER]);
    });

    it('is judged in the walk’s order: a grant and its revoke at one moment', () => {
      expect(mutedNow(grants({ revokedBy: [revokeBy('did:admin', 10)] }))).toEqual([]);
    });

    it('makes a bot’s record count again once an admin let its owner go', () => {
      const rows = grants({ revokedBy: [revokeBy('did:admin', 20)] });
      expect(recordCounts(space(rows), 'CollectionBlock', post(5), OWNER, true)).toBe(true);
    });
  });
});
