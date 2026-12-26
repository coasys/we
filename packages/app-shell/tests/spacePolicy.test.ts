/**
 * The host's half of a space's rules: the presets say what they claim, the version in force is the
 * newest one somebody was allowed to write, and the write check refuses what the rules do not allow.
 */
import { evaluate, type Policy, PolicyRefusal, readPolicy, validatePolicy } from '@we/backend-shared';
import { type EntityClass, type EntityWrite, type FlowAction, registerDynamicEntities } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { describe, expect, it, vi } from 'vitest';

import {
  actorFacts,
  canFrom,
  COMMUNITY_POLICY,
  createFlowCheck,
  createPolicyCheck,
  describePolicy,
  type GovernedSpace,
  ifRemoved,
  mayIn,
  OPEN_POLICY,
  policyChangeProblems,
  policyInForce,
  policyView,
  presetOf,
  type SpaceStanding,
  withRule,
} from '../src/shared/spacePolicy';
import { rolesView } from '../src/shared/spaceRoles';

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

const catalogue = {
  entities: Object.fromEntries(
    Object.entries(CORE_MANIFEST.entities).map(([name, entity]) => [name, Object.keys(entity.relations ?? {})]),
  ),
};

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
    expect(judge(OPEN_POLICY, 'did:ann', { action: 'Wiring.edit' })?.reason).toBe('not-permitted');
    expect(judge(OPEN_POLICY, 'did:admin', { action: 'Wiring.edit' })).toBeNull();
  });

  it('open: every member may put records into workflows and ask for moves; only admins set the space up for apps', () => {
    for (const action of ['review.start', 'review.done.propose', 'review.done.vote', 'review.complete'])
      expect(judge(OPEN_POLICY, 'did:ann', { action })).toBeNull();
    expect(judge(OPEN_POLICY, 'did:ann', { action: 'Bundle.install' })?.reason).toBe('not-permitted');
    expect(judge(OPEN_POLICY, 'did:admin', { action: 'Bundle.install' })).toBeNull();
    expect(judge(OPEN_POLICY, 'did:admin', { action: 'Bundle.uninstall' })).toBeNull();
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

    it('lets members ask for moves and agree with them, and not the muted', () => {
      for (const action of ['TaskStates.start', 'TaskStates.done.propose', 'review.done.vote', 'review.complete']) {
        expect(judge(P, 'did:ann', { action })).toBeNull();
        expect(judge(P, 'did:muted', { action })?.reason).toBe('not-permitted');
      }
    });

    it('keeps setting the space up for apps to its admins', () => {
      expect(judge(P, 'did:ann', { action: 'Bundle.install' })?.reason).toBe('not-permitted');
      expect(judge(P, 'did:admin', { action: 'Bundle.install' })).toBeNull();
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

describe('policyInForce', () => {
  // Copied, as a stored value would be: a version never shares an object with the code that wrote it.
  const doc = (policy: Policy): unknown => structuredClone(policy);

  it('reads as open with no versions, and as the newest version an admin wrote', () => {
    expect(policyInForce([], standing)).toBe(OPEN_POLICY);
    const versions = [
      { id: 'v1', author: 'did:admin', createdAt: 1, document: doc(COMMUNITY_POLICY) },
      { id: 'v2', author: 'did:admin', createdAt: 2, document: doc(OPEN_POLICY) },
    ];
    expect(policyInForce(versions, standing)).toEqual(OPEN_POLICY);
  });

  it('ignores a version its author was not allowed to write, and one that does not parse', () => {
    const versions = [
      { id: 'v1', author: 'did:admin', createdAt: 1, document: doc(COMMUNITY_POLICY) },
      { id: 'v2', author: 'did:ann', createdAt: 2, document: doc(OPEN_POLICY) },
      { id: 'v3', author: 'did:admin', createdAt: 3, document: 'not a policy' },
    ];
    expect(policyInForce(versions, standing)).toEqual(COMMUNITY_POLICY);
  });

  it('judges a version by the roles held when it was written, so it outlasts its author’s role', () => {
    const grants = [
      { id: 'g1', role: 'admin', agent: 'did:ann', createdAt: 0, revokedAt: new Date(10).toISOString() },
      { id: 'g2', role: 'admin', agent: 'did:bob', createdAt: 5 },
    ];
    const history: SpaceStanding = { roles: rolesView([], grants), creator: 'did:ann', history: { roles: [], grants } };
    expect(history.roles[0].holders).toEqual(['did:bob']);
    // Ann wrote it while she was an admin; she no longer is, and it still holds.
    const written = [{ id: 'v1', author: 'did:ann', createdAt: 3, document: doc(COMMUNITY_POLICY) }];
    expect(policyInForce(written, history)).toEqual(COMMUNITY_POLICY);
    // One she wrote after stepping down does not count.
    const late = [...written, { id: 'v2', author: 'did:ann', createdAt: 20, document: doc(OPEN_POLICY) }];
    expect(policyInForce(late, history)).toEqual(COMMUNITY_POLICY);
  });

  it('takes the newest version that parses, whoever wrote it, where nobody is held to the rules', () => {
    const versions = [
      { id: 'v1', author: 'did:admin', createdAt: 1, document: doc(OPEN_POLICY) },
      { id: 'v2', author: 'did:ann', createdAt: 2, document: doc(COMMUNITY_POLICY) },
      { id: 'v3', author: 'did:ann', createdAt: 3, document: 'not a policy' },
    ];
    expect(policyInForce(versions, standing, false)).toEqual(COMMUNITY_POLICY);
    // Judged in full again once they are enforced.
    expect(policyInForce(versions, standing, true)).toEqual(OPEN_POLICY);
  });

  it('judges a version by the one before it, so no version can approve itself', () => {
    const anyoneEdits: Policy = { format: 1, permissions: [{ action: 'Policy.edit', by: ['member'] }] };
    const versions = [{ id: 'v1', author: 'did:ann', createdAt: 1, document: doc(anyoneEdits) }];
    expect(policyInForce(versions, standing)).toBe(OPEN_POLICY);
    // Once an admin writes it, it is in force, and then a member's version counts.
    const after = [
      { id: 'v0', author: 'did:admin', createdAt: 0, document: doc(anyoneEdits) },
      { id: 'v1', author: 'did:ann', createdAt: 1, document: doc(COMMUNITY_POLICY) },
    ];
    expect(policyInForce(after, standing)).toEqual(COMMUNITY_POLICY);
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

  it('judges a write to a governance record by its class, not its name', async () => {
    const open = (me: string) => setup(me, { ...standing, policy: OPEN_POLICY });
    // WE's own: every write to a wiring is the governance action, which only admins take.
    await expect(open('did:ann')(write({ entity: 'Wiring' }))).rejects.toMatchObject({
      refusal: { reason: 'not-permitted', action: 'Wiring.edit' },
    });
    await expect(open('did:admin')(write({ entity: 'Wiring' }))).resolves.toBeUndefined();
    // A class the write goes to that is not WE's governance class is an ordinary write.
    registerDynamicEntities('uuid-guild', {
      Guild: Object.assign(class {}, {
        generateSHACL: () => ({ shape: { targetClass: 'https://example.org/guild#Guild' } }),
      }) as unknown as EntityClass,
    });
    await expect(open('did:ann')(write({ dataset: { uuid: 'uuid-guild' }, entity: 'Guild' }))).resolves.toBeUndefined();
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

describe('the flow check', () => {
  const reviewersOnly: Policy = {
    ...COMMUNITY_POLICY,
    permissions: [
      ...COMMUNITY_POLICY.permissions,
      { action: 'review.done.propose', by: [{ role: 'moderator' }] },
      { action: 'review.done.vote', by: ['author'] },
    ],
  };
  const setup = (me: string, space: GovernedSpace | null | Error = { ...standing, policy: reviewersOnly }) =>
    createFlowCheck({
      me: async () => me,
      personOf: async (did) => did,
      space: async () => {
        if (space instanceof Error) throw space;
        return space;
      },
    });
  const action = (over: Partial<FlowAction>): FlowAction => ({
    dataset: {},
    workflow: 'review',
    verb: 'start',
    id: 't1',
    entities: ['TaskBlock'],
    ...over,
  });

  it('lets members put records in and ask, under the preset, without reading the record', async () => {
    const record = vi.fn(() => Promise.resolve({ author: 'did:bob' }));
    await expect(setup('did:ann')(action({ record }))).resolves.toBeUndefined();
    await expect(setup('did:ann')(action({ verb: 'propose', to: 'doing', record }))).resolves.toBeUndefined();
    expect(record).not.toHaveBeenCalled();
    await expect(setup('did:muted')(action({ verb: 'propose', to: 'doing' }))).rejects.toMatchObject({
      refusal: { reason: 'not-permitted', action: 'review.doing.propose' },
    });
  });

  it('keeps a move named exactly to those it names, reading the record for its author', async () => {
    await expect(setup('did:ann')(action({ verb: 'propose', to: 'done' }))).rejects.toBeInstanceOf(PolicyRefusal);
    await expect(setup('did:mod')(action({ verb: 'propose', to: 'done' }))).resolves.toBeUndefined();
    const record = vi.fn(() => Promise.resolve({ author: 'did:bob' }));
    await expect(setup('did:ann')(action({ verb: 'vote', to: 'done', record }))).rejects.toMatchObject({
      refusal: { reason: 'not-permitted', action: 'review.done.vote' },
    });
    await expect(setup('did:bob')(action({ verb: 'vote', to: 'done', record }))).resolves.toBeUndefined();
    expect(record).toHaveBeenCalled();
  });

  it('judges nothing outside a space, and refuses everything while the rules cannot be read', async () => {
    await expect(setup('did:muted', null)(action({}))).resolves.toBeUndefined();
    await expect(setup('did:ann', new Error('offline'))(action({}))).rejects.toMatchObject({
      refusal: { reason: 'unreadable', action: 'review.start' },
    });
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

describe('mayIn', () => {
  const community: GovernedSpace = { ...standing, policy: COMMUNITY_POLICY };
  const open: GovernedSpace = { ...standing, policy: OPEN_POLICY };
  const spaceTemplate = { id: 't1', author: 'did:admin' };

  it('keeps a space’s template to its author and its admins under community', () => {
    expect(mayIn(community, 'did:ann', 'Template.edit', spaceTemplate)).toBe(false);
    expect(mayIn(community, 'did:admin', 'Template.edit', spaceTemplate)).toBe(true);
    expect(mayIn(community, 'did:ann', 'Template.edit', { id: 't2', author: 'did:ann' })).toBe(true);
    expect(mayIn(community, 'did:ann', 'Space.edit', { id: 's', author: 'did:admin' })).toBe(false);
  });

  it('lets any member change it in an open space, and anyone but the muted make something', () => {
    expect(mayIn(open, 'did:ann', 'Template.edit', spaceTemplate)).toBe(true);
    expect(mayIn(community, 'did:ann', 'TaskBlock.create')).toBe(true);
    expect(mayIn(community, 'did:muted', 'TaskBlock.create')).toBe(false);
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
    expect(describePolicy(COMMUNITY_POLICY)).toContain(
      'Members, except anyone muted, may ask for moves in any workflow.',
    );
    expect(describePolicy(COMMUNITY_POLICY)).toContain('Admins may set the space up for apps.');
    const flows = {
      format: 1,
      permissions: [
        { action: 'review.done.vote', by: ['member' as const] },
        { action: 'review.*', by: ['member' as const] },
        { action: 'review.start', by: ['member' as const] },
      ],
    };
    expect(describePolicy(flows)).toEqual([
      'Members may agree to moves to done in the review workflow.',
      'Members may do anything in the review workflow.',
      'Members may put records into the review workflow.',
    ]);
  });
});

describe('the rules as a page lists them', () => {
  const view = policyView(COMMUNITY_POLICY, standing, 'did:admin', true);

  it('groups them by who they are about, the rules for looking after the space last', () => {
    expect(view.ruleGroups.map((group) => group.key)).toEqual(['everyone', 'author', 'role:admin', 'governance']);
    const governance = view.ruleGroups.at(-1)!;
    expect(governance.label).toBe('Looking after the space');
    expect(governance.rules.map((rule) => rule.action)).toContain('Policy.edit');
    // Every rule is in exactly one group.
    expect(view.ruleGroups.flatMap((group) => group.rules).length).toBe(COMMUNITY_POLICY.permissions.length);
  });

  it('names a role group as the community names the role', () => {
    const roles = rolesView([{ id: 'r', slug: 'moderator', name: 'steward' }], []);
    const policy = withRule(OPEN_POLICY, { what: 'TaskBlock', verb: 'delete', who: 'moderator' });
    const groups = policyView(policy, { ...standing, roles }, null, true).ruleGroups;
    expect(groups.find((group) => group.key === 'role:moderator')?.label).toBe('Steward');
  });

  it('says what taking a rule out leaves: the general rule, another for the same thing, or nobody', () => {
    const only = withRule(COMMUNITY_POLICY, { what: 'TaskBlock', verb: 'delete', who: 'moderator' });
    const at = only.permissions.findIndex((p) => p.action === 'TaskBlock.delete');
    expect(ifRemoved(only, at)).toBe(
      'Taking it out leaves the general rule: The author, moderators and admins may delete anything.',
    );
    const statusOnly = COMMUNITY_POLICY.permissions.findIndex((p) => p.action === 'TaskBlock.edit');
    expect(ifRemoved(COMMUNITY_POLICY, statusOnly)).toMatch(/^Taking it out leaves the other rule for this: Members/);
    const rules = COMMUNITY_POLICY.permissions.findIndex((p) => p.action === 'Policy.edit');
    expect(ifRemoved(COMMUNITY_POLICY, rules)).toBe(
      'Taking it out leaves nobody able to change these rules, unless another rule names it.',
    );
  });
});

describe('rules that could not be read', () => {
  const stored = {
    format: 1,
    permissions: [
      { action: '*', by: ['member'] },
      { action: 'Task.delete', by: [{ role: 'lead' }], when: { records: { open: true } } },
      { action: 'Task.edit', by: ['member'], when: { change: { onlyy: ['status'] } } },
      { action: 'Policy.edit', by: [{ role: 'admin' }] },
    ],
  };

  it('are put right one at a time, the others staying closed', () => {
    const current = readPolicy(stored)!;
    const next = withRule(current, { what: 'Task', verb: 'delete', who: 'author' });
    expect(policyChangeProblems(current, next)).toEqual([]);
    expect(next.permissions[1]).toEqual({ action: 'Task.delete', by: ['author'] });
    expect(readPolicy(next)!.permissions[2]).toEqual({ action: 'Task.edit', by: [] });
    // A rule written to allow nobody is still refused: only what was already stored is carried on.
    const nobody = { ...next, permissions: [...next.permissions, { action: 'Task.create', by: [] }] };
    expect(policyChangeProblems(current, nobody)).toHaveLength(1);
  });

  it('leave the rules to nobody else once who changes them is put right', () => {
    const council = { action: 'Policy.edit', by: [{ role: 'council' }], wehn: {} };
    const current = readPolicy({ format: 1, permissions: [{ action: '*', by: ['member'] }, council] })!;
    const next = withRule(current, { what: 'Policy', verb: 'edit', who: 'council' });
    expect(policyChangeProblems(current, next)).toEqual([]);
    expect(next.permissions).toEqual([
      { action: '*', by: ['member'] },
      { action: 'Policy.edit', by: [{ role: 'council' }] },
    ]);
  });

  it('are described as allowing nobody', () => {
    expect(describePolicy(readPolicy(stored)!)[1]).toMatch(/could not be read: nobody may delete/);
  });
});
