/**
 * A space's rules as the host applies them: the presets a space starts from, which version of its
 * rules is in force, and the check every record write passes.
 *
 * The rules' format and how one write is judged are `@we/backend-shared`'s (`policy.ts`). What is
 * here is what only the host knows: who is signed in, which roles they hold, which datasets are
 * spaces. Pure over what it is given, so every rule here is testable without a backend; the space
 * store supplies the reads.
 */
import {
  actionOf,
  type ActionRequest,
  type ActorFacts,
  BUNDLE_INSTALL,
  BUNDLE_UNINSTALL,
  describeRefusal,
  evaluate,
  flowActionOf,
  isAction,
  isGovernanceAction,
  needsRecord,
  type Permission,
  permissionsFor,
  type Policy,
  POLICY_EDIT,
  POLICY_FORMAT,
  PolicyRefusal,
  readPolicy,
  type Refusal,
  validatePolicy,
  WIRING_EDIT,
} from '@we/backend-shared';
import {
  entityClassIri,
  type EntityWrite,
  type EntityWriteCheck,
  type FlowAction,
  type FlowActionCheck,
} from '@we/entities';

import {
  ADMIN_ROLE,
  administers,
  momentOf,
  type RoleGrantRow,
  type RoleRow,
  rolesOf,
  rolesView,
  type RoleView,
} from './spaceRoles';

const admin = { role: ADMIN_ROLE } as const;
const moderator = { role: 'moderator' } as const;
const muted = { role: 'muted' } as const;

/**
 * Who may change the rules and the roles, say which roles fill an app's slots, and set the space up
 * for apps, in every preset: admins.
 */
const GOVERNANCE: Permission[] = [
  { action: POLICY_EDIT, by: [admin] },
  ...['Role', 'RoleGrant', 'RoleRevocation'].flatMap((entity) =>
    ['create', 'edit', 'delete'].map((verb) => ({ action: `${entity}.${verb}`, by: [admin] })),
  ),
  { action: WIRING_EDIT, by: [admin] },
  { action: BUNDLE_INSTALL, by: [admin] },
  { action: BUNDLE_UNINSTALL, by: [admin] },
];

/**
 * Everybody who has joined may do anything; only admins change the rules and hand out roles.
 *
 * What a space with no rules of its own reads as, so a space made before rules existed behaves
 * exactly as it did.
 */
export const OPEN_POLICY: Policy = {
  format: POLICY_FORMAT,
  permissions: [{ action: '*', by: ['member'] }, ...GOVERNANCE],
};

const adminOnly = (entity: string, verbs = ['create', 'edit', 'delete']): Permission[] =>
  verbs.map((verb) => ({ action: `${entity}.${verb}`, by: [admin] }));

/**
 * The rules a community chooses in People, or a starter names for a new space.
 *
 * - Members make things — posts, channels, calls, replies, notes, tasks, reactions — and their
 *   authors edit and delete their own. Moderators and admins delete anything.
 * - Anybody may place and move anything on the canvas, and move any task card between columns;
 *   deleting somebody else's card is for moderators and admins.
 * - The space itself and its vocabulary (reaction types, task states, kinds of involvement, topics)
 *   are its admins' to change, and so are its landmarks once made.
 * - Members put records into workflows and ask for moves, or agree with a move somebody else asked
 *   for; who counts toward a move is the workflow's own say.
 * - Admins change the rules, hand out roles, and set the space up for apps.
 * - Holding the `muted` role takes away making, editing, adding and asking; deleting your own stays.
 */
export const COMMUNITY_POLICY: Policy = {
  format: POLICY_FORMAT,
  permissions: [
    { action: '*.create', by: ['member'], except: [muted] },
    { action: '*.edit', by: ['author', admin], except: [muted] },
    { action: '*.delete', by: ['author', moderator, admin] },
    { action: '*.*.add', by: ['member'], except: [muted] },
    { action: '*.*.remove', by: ['member'], except: [muted] },
    // Workflows: anyone who has joined may ask; the workflow says whose asks count.
    { action: '*.start', by: ['member'], except: [muted] },
    { action: '*.*.propose', by: ['member'], except: [muted] },
    { action: '*.*.vote', by: ['member'], except: [muted] },
    { action: '*.complete', by: ['member'], except: [muted] },
    // The shared work: any card moved between columns, anything placed or moved on the canvas.
    { action: 'TaskBlock.edit', by: ['author', admin], except: [muted] },
    { action: 'TaskBlock.edit', by: ['member'], except: [muted], when: { change: { only: ['status'] } } },
    { action: 'Placement.edit', by: ['member'], except: [muted] },
    { action: 'EdgeRoute.edit', by: ['member'], except: [muted] },
    // The space and its vocabulary.
    ...adminOnly('Space', ['edit', 'delete']),
    ...adminOnly('SignalType'),
    ...adminOnly('TaskState'),
    ...adminOnly('InvolvementType'),
    ...adminOnly('Topic'),
    ...adminOnly('SpaceLandmark', ['edit', 'delete']),
    ...GOVERNANCE,
  ],
};

/** The presets a space can start from or switch to, by the name a starter uses. */
export const POLICY_PRESETS = {
  open: { name: 'Open', description: 'Everybody who has joined may do anything.', policy: OPEN_POLICY },
  community: {
    name: 'Community',
    description:
      'Members make things and look after their own; moderators delete anything; admins look after the space.',
    policy: COMMUNITY_POLICY,
  },
} as const;

export type PolicyPreset = keyof typeof POLICY_PRESETS;

/** The preset a policy is, when it is exactly one — or `null` for rules a community wrote itself. */
export function presetOf(policy: Policy): PolicyPreset | null {
  const key = JSON.stringify(policy.permissions);
  for (const [name, preset] of Object.entries(POLICY_PRESETS)) {
    if (JSON.stringify(preset.policy.permissions) === key && !policy.frozen) return name as PolicyPreset;
  }
  return null;
}

// ─── The version in force ──────────────────────────────────────────────────────

/** A `Policy` record as read. */
export interface PolicyVersion {
  id: string;
  /** The stored document: a policy when it is one, anything else when it is not. */
  document?: unknown;
  /** The person who wrote it. */
  author?: string | null;
  createdAt?: string | number;
}

/** What judging somebody needs to know about the space, besides its rules. */
export interface SpaceStanding {
  /** The roles as they stand now. */
  roles: readonly RoleView[];
  /** The person who made the space: its admin while nobody holds the role. */
  creator: string | null;
  /** The records the roles were read from, revoked grants included — for who held what when. */
  history?: { roles: readonly RoleRow[]; grants: readonly RoleGrantRow[] };
}

/** The standing as it was at `at`: the grants held then. Without a history, as it stands now. */
export function standingAt(standing: SpaceStanding, at: number | null): SpaceStanding {
  if (!standing.history || at === null) return standing;
  return { ...standing, roles: rolesView(standing.history.roles, standing.history.grants, at) };
}

/** Who `person` is to the policy: a member, holding their roles — and `admin` while they administer it. */
export function actorFacts(standing: SpaceStanding, person: string | null): ActorFacts {
  const roles = rolesOf(standing.roles, person);
  if (administers(standing.roles, person, standing.creator) && !roles.includes(ADMIN_ROLE)) roles.push(ADMIN_ROLE);
  // Everybody who has joined is a member. A closed membership is a permission to join, which is not
  // part of the rules yet.
  return { person, member: Boolean(person), roles };
}

const timeOf = (version: PolicyVersion) => momentOf(version.createdAt) ?? 0;

/**
 * The rules in force: the newest version whose author the version before it allowed to change them.
 *
 * Walked oldest first from {@link OPEN_POLICY}, which is what a space with no versions reads as. Each
 * version is judged by the one in force when it arrives, never by itself, so a version granting its
 * own author the right to write it does not count. A version that does not parse is skipped.
 *
 * Each is judged by the roles held when it was written, not now: a version an admin wrote stays in
 * force after they step down, and granting somebody a role today does not bring back a version they
 * wrote before they held it. That is why a revoked grant is kept rather than deleted.
 *
 * `held: false` is a space nobody is held to the rules of (`BackendPorts.enforcesSpaceRules`): the
 * newest version that parses is in force, whoever wrote it, as their write was not refused. The
 * versions are judged in full again once the rules are enforced.
 */
export function policyInForce(versions: readonly PolicyVersion[], standing: SpaceStanding, held = true): Policy {
  let current = OPEN_POLICY;
  const ordered = [...versions].sort((a, b) => timeOf(a) - timeOf(b) || a.id.localeCompare(b.id));
  for (const version of ordered) {
    const next = readPolicy(version.document);
    if (!next) continue;
    if (!held) {
      current = next;
      continue;
    }
    const author = version.author ?? null;
    const then = standingAt(standing, momentOf(version.createdAt));
    if (evaluate(current, { action: POLICY_EDIT, author }, actorFacts(then, author))) continue;
    current = next;
  }
  return current;
}

// ─── The check ─────────────────────────────────────────────────────────────────

/** What the check needs to know about a dataset to judge a write in it. */
export interface GovernedSpace extends SpaceStanding {
  policy: Policy;
}

export interface PolicyCheckDeps {
  /** The person signed in, or `null`. */
  me(): Promise<string | null>;
  /** The person a signing key speaks for. */
  personOf(did: string): Promise<string>;
  /** The space a dataset is, with its rules — or `null` for a dataset that is not a space. */
  space(dataset: unknown): Promise<GovernedSpace | null>;
}

/**
 * Thrown by a {@link PolicyCheckDeps.space} that read a dataset it knows is a space and found no
 * `Space` record in it: the space is still syncing, and a write is refused until it has arrived
 * rather than judged as though the dataset were not a space.
 */
export class SpaceArriving extends Error {
  constructor() {
    super('This space is still arriving');
    this.name = 'SpaceArriving';
  }
}

const isSpaceArriving = (error: unknown): boolean => (error as { name?: unknown } | null)?.name === 'SpaceArriving';

/**
 * What moving work into a task state asks for — its approvals, whose approval counts, what must be
 * there first — and which moves between states the space allows, by the entity holding each.
 *
 * Whoever administers the space changes these, under every preset and through every write: under
 * `open`, where a member may edit anything, a member could otherwise lower a state's approvals, move
 * their task and put them back, with `core.editRecord` as well as with a raw write. So they are held
 * here, in the one check every write passes, beside the policy rather than in it, since a policy only
 * ever allows. A delete of a state takes all of what it asks for away at once, so it is held too.
 */
export const AGREEMENT_FIELDS: Readonly<Record<string, readonly string[]>> = {
  TaskState: ['approvals', 'approverKind', 'evidence'],
  Space: ['taskWorkflowRule'],
};

/** A field's value as the rule compares it: cleared, absent and empty are all nothing. */
const asCompared = (value: unknown): string =>
  value === undefined || value === null || value === '' ? '' : JSON.stringify(value);

/**
 * Whether a write changes what moving work into a state asks for: an edit giving one of those fields
 * a value other than the one the record holds, or a delete of a state.
 */
async function changesAgreement(write: EntityWrite): Promise<boolean> {
  const fields = AGREEMENT_FIELDS[write.entity];
  if (!fields) return false;
  if (write.kind === 'delete') return write.entity === 'TaskState';
  if (write.kind !== 'edit') return false;
  const given = fields.filter((field) => write.data && field in write.data);
  if (!given.length) return false;
  const record = (await write.record?.()) ?? null;
  return given.some((field) => asCompared(write.data![field]) !== asCompared(record?.[field]));
}

/**
 * The write check the host registers: a write a space's rules do not allow rejects with a
 * {@link PolicyRefusal}, and a write to anything that is not a space is not judged. A change to what
 * moving work into a state asks for is refused to anybody who does not administer the space —
 * `administers` in `spaceRoles.ts`, whatever the rules allow (see {@link AGREEMENT_FIELDS}).
 *
 * The record is read only when the rule judging the write needs it — an author to compare, a field to
 * hold — so a member making a post costs no read.
 */
export function createPolicyCheck(deps: PolicyCheckDeps): EntityWriteCheck {
  return async (write: EntityWrite) => {
    // Whether the write is governance is the class's to say, not the name's.
    const classIri = entityClassIri(write.entity, write.dataset);
    const action = actionOf(write.entity, write.kind, write.relation, classIri);
    // Rules that could not be read judge nothing, so the write waits until they can be.
    const space = await deps.space(write.dataset).catch((error: unknown) => {
      const arriving = isSpaceArriving(error);
      // The record a space is still waiting for is the one write that cannot wait for it.
      if (arriving && write.kind === 'create' && write.entity === 'Space') return null;
      throw new PolicyRefusal({ reason: 'unreadable', action, ...(arriving ? { arriving: true } : {}) });
    });
    if (!space) return;
    const person = await deps.me();
    const request: ActionRequest = { action, ...(classIri ? { classIri } : {}) };
    if (write.kind === 'create') {
      request.author = person;
      request.after = write.data ?? {};
    } else if (needsRecord(space.policy, action, classIri)) {
      const record = (await write.record?.()) ?? null;
      request.author = record?.author ? await deps.personOf(record.author) : null;
      request.before = record;
      if (write.kind === 'edit') request.after = record ? { ...record, ...write.data } : null;
    }
    if (write.kind === 'edit') request.changed = Object.keys(write.data ?? {});
    const refusal = evaluate(space.policy, request, actorFacts(space, person));
    if (refusal) throw new PolicyRefusal(refusal);
    // Whoever administers the space, by the one definition the operations and the UI also use.
    if (!administers(space.roles, person, space.creator) && (await changesAgreement(write)))
      throw new PolicyRefusal({ reason: 'not-permitted', action });
  };
}

/**
 * The flow check the host registers beside the write check: putting a record into a workflow, and
 * asking for a move, judged by the space's policy as `<workflow>.start`, `<workflow>.<to>.propose`
 * and `<workflow>.<to>.vote`. Read the same way as a write: a dataset that is not a space is not
 * judged, and rules that cannot be read refuse as `unreadable`.
 *
 * The record a flow action is on is the record going through the workflow, read only when a rule
 * judging the action needs its author or its fields.
 */
export function createFlowCheck(deps: PolicyCheckDeps): FlowActionCheck {
  return async (flow: FlowAction) => {
    const action = flowActionOf(flow.workflow, flow.verb, flow.to);
    const space = await deps.space(flow.dataset).catch((error: unknown) => {
      throw new PolicyRefusal({ reason: 'unreadable', action, ...(isSpaceArriving(error) ? { arriving: true } : {}) });
    });
    if (!space) return;
    const person = await deps.me();
    const request: ActionRequest = { action };
    if (needsRecord(space.policy, action)) {
      const record = (await flow.record?.()) ?? null;
      request.author = record?.author ? await deps.personOf(record.author) : null;
      request.before = record;
    }
    const refusal = evaluate(space.policy, request, actorFacts(space, person));
    if (refusal) throw new PolicyRefusal(refusal);
  };
}

/**
 * Whether `person` may take `action` in a space whose rules have been read — the question something
 * asks before it *offers* a change, such as an agent deciding which tools to hand a model. `record`
 * is the record the action is on, its `author` already read as a person; absent for a create. The
 * write is still judged when it is made; this decides only what to offer.
 */
export function mayIn(
  space: GovernedSpace,
  person: string | null,
  action: string,
  record?: (Record<string, unknown> & { author?: string | null }) | null,
): boolean {
  const request: ActionRequest = { action };
  if (record) {
    request.before = record;
    request.author = record.author ?? null;
  } else if (action.endsWith('.create')) {
    request.author = person;
    request.after = {};
  }
  return evaluate(space.policy, request, actorFacts(space, person)) === null;
}

// ─── For templates ─────────────────────────────────────────────────────────────

/** The policy of the space on screen, as `spaceSettings.policy` hands it to a template. */
export interface SpacePolicyView {
  /** The space has been asked for its policy. */
  loaded: boolean;
  /**
   * Whether people are held to it (`BackendPorts.enforcesSpaceRules`). False, it is kept and shown, and
   * `can()`, `why()` and `canAt()` allow the viewer everything it would have judged. Absent: true.
   */
  enforced?: boolean;
  /** The preset it is exactly, or `null` for a policy the community wrote itself. */
  preset: PolicyPreset | null;
  format: number;
  permissions: Permission[];
  frozen: boolean;
  /** The viewer, as a person. */
  me: string | null;
  /** The roles the viewer holds here, `admin` included while they administer the space. */
  roles: readonly string[];
  /** Each permission as a sentence, in order. */
  sentences: string[];
  /**
   * Each permission with its sentence and its place in the list — what a page lists one rule per row
   * from, and the `index` it hands `removePolicyRule`.
   */
  rules: PolicyRuleView[];
  /**
   * The same rules grouped by who they are about, in the order a person reads them: everyone first,
   * then whoever made a thing, then each role. The rules for looking after the space — the rules
   * themselves, the roles, apps — are a group of their own, last, which a page shows as one line.
   */
  ruleGroups: PolicyRuleGroup[];
}

/** One permission as a page lists it. */
export interface PolicyRuleView {
  index: number;
  says: string;
  action: string;
  /** The group it is listed under: `everyone`, `author`, `role:<slug>`, `governance` or `unread`. */
  about: string;
  /** A rule about looking after the space — the rules, the roles, apps — which no wildcard reaches. */
  governance: boolean;
  /** What taking it out leaves: who may then take its action, in a sentence. */
  ifRemoved: string;
}

export interface PolicyRuleGroup {
  key: string;
  label: string;
  rules: PolicyRuleView[];
}

/** The policy in force as a template reads it. */
export function policyView(
  policy: Policy,
  standing: SpaceStanding,
  me: string | null,
  loaded: boolean,
  enforced = true,
): SpacePolicyView {
  return {
    loaded,
    enforced,
    preset: presetOf(policy),
    format: policy.format,
    permissions: policy.permissions,
    frozen: Boolean(policy.frozen),
    me,
    roles: actorFacts(standing, me).roles,
    ...(() => {
      const sentences = describePolicy(policy, standing.roles);
      const rules = policy.permissions.map((permission, index): PolicyRuleView => ({
        index,
        says: sentences[index],
        action: permission.action,
        about: aboutOf(permission),
        governance: isGovernanceAction(permission.action),
        ifRemoved: ifRemoved(policy, index, standing.roles),
      }));
      return { sentences, rules, ruleGroups: groupRules(rules, standing.roles) };
    })(),
  };
}

/**
 * Who a rule is about, by the first who it names: everyone (members, or anyone), whoever made the
 * thing, or a role. A rule about looking after the space is about that, whoever it names.
 */
function aboutOf(permission: Permission): string {
  if (!permission.by.length) return 'unread';
  if (isGovernanceAction(permission.action)) return 'governance';
  const first = permission.by[0];
  if (first === 'member' || first === 'anyone') return 'everyone';
  if (first === 'author') return 'author';
  return `role:${first.role}`;
}

function groupRules(rules: PolicyRuleView[], roles: readonly RoleView[]): PolicyRuleGroup[] {
  const label = (key: string): string => {
    if (key === 'everyone') return 'Everyone here';
    if (key === 'author') return 'Whoever made a thing';
    if (key === 'governance') return 'Looking after the space';
    if (key === 'unread') return 'Rules that could not be read';
    const slug = key.slice('role:'.length);
    const name = roles.find((role) => role.slug === slug)?.name ?? slug;
    return name.charAt(0).toUpperCase() + name.slice(1);
  };
  const rank = (key: string) =>
    ({ everyone: 0, author: 1, unread: 3, governance: 4 })[key] ?? (key.startsWith('role:') ? 2 : 3);
  const keys = [...new Set(rules.map((rule) => rule.about))].sort((a, b) => rank(a) - rank(b));
  return keys.map((key) => ({ key, label: label(key), rules: rules.filter((rule) => rule.about === key) }));
}

/**
 * What taking the rule at `index` out of `policy` leaves, as a person reads it: the rules that would
 * then govern its action, by the evaluator's own choice of them (`permissionsFor`) — another rule
 * naming the action, or the general rule it was standing in front of — or that nobody could.
 */
export function ifRemoved(policy: Policy, index: number, roles: readonly RoleView[] = []): string {
  const { action } = policy.permissions[index];
  if (!policy.permissions[index].by.length) return 'Taking it out lets the other rules apply again.';
  const rest: Policy = { ...policy, permissions: policy.permissions.filter((_, at) => at !== index) };
  const governing = permissionsFor(rest, action);
  const doing = actionWords(action);
  if (!governing.length) return `Taking it out leaves nobody able to ${doing}, unless another rule names it.`;
  const sentences = describePolicy({ ...rest, frozen: false }, roles);
  const then = governing.map(({ index: at }) => sentences[at]).join(' ');
  const exact = governing.some(({ permission }) => permission.action === action);
  return exact
    ? `Taking it out leaves the other rule for this: ${then}`
    : `Taking it out leaves the general rule: ${then}`;
}

/** What a rule set in People can say: who may make, change or delete a kind of record, or anything. */
export interface PolicyRuleInput {
  /** A kind of record by its entity name, or `*` for anything. */
  what: string;
  verb: 'create' | 'edit' | 'delete';
  /** `member`, `author`, `anyone`, or a role's slug. */
  who: string;
}

const ACTOR_WORDS = new Set(['member', 'author', 'anyone']);

/**
 * `policy` with who may take one action set to `who` alone: the permission naming exactly that action
 * is replaced, or one is added. Replaced rather than added to, because permissions on one action
 * add up — "only admins may delete" has to take the members' permission away, not sit beside it.
 *
 * Who may change the rules replaces every permission saying so: a policy whose own could not be read
 * has one for its admins beside it (`readPolicy`), and putting it right must not leave them it.
 */
export function withRule(policy: Policy, rule: PolicyRuleInput): Policy {
  const action = `${rule.what || '*'}.${rule.verb}`;
  const by: Permission['by'] = [ACTOR_WORDS.has(rule.who) ? (rule.who as 'member') : { role: rule.who }];
  const at = policy.permissions.findIndex((p) => p.action === action);
  const permissions =
    at === -1
      ? [...policy.permissions, { action, by }]
      : policy.permissions
          .map((p, i) => (i === at ? { action, by } : p))
          .filter((p, i) => i === at || action !== POLICY_EDIT || p.action !== POLICY_EDIT);
  return { ...policy, format: Math.max(policy.format, 1), permissions };
}

/**
 * What stops `next` replacing `current`, as {@link validatePolicy} says it. The permissions of
 * `current` that could not be read (`readPolicy` keeps each as allowing nobody) are passed over where
 * `next` carries them on: a change to one rule is not refused for another, or with two that cannot be
 * read neither could be put right by itself. They stay closed until replaced or removed.
 */
export function policyChangeProblems(current: Policy, next: Policy): string[] {
  const closed = current.permissions.filter((permission) => !permission.by.length);
  return validatePolicy({ ...next, permissions: next.permissions.filter((p) => !closed.includes(p)) });
}

/**
 * Whether the viewer may take `action` — what `can()` answers for a template, from the policy
 * `spaceSettings.policy` holds. `record` is what a query returned. Its `author` is the key it was
 * signed with, and the viewer is a person, so the author is read as the person that key speaks for
 * (`personOf`) before the two are compared: a post written on the viewer's other device is theirs.
 * The write check reads an author the same way. Absent, every key is its own person. The write is
 * checked again when it is made, so this decides only what to offer.
 */
export function canFrom(
  view: SpacePolicyView | null | undefined,
  action: string,
  record?: unknown,
  personOf: (did: string) => string = (did) => did,
): boolean {
  return whyFrom(view, action, record, personOf) === null;
}

/** What `why()` says while the space's rules have not been read: the host cannot judge yet. */
export const PENDING_WHY = {
  why: 'pending',
  message: "This space's rules have not arrived yet, so this cannot be judged.",
} as const;

/**
 * Why the viewer may not take `action`, or null when they may — what `why()` answers a template. The
 * reason is the policy's own (`not-permitted`, `condition`, `frozen`, …), with its sentence. While the
 * policy has not been read it is `pending`: the host cannot judge yet, and the answer may change.
 */
export function whyFrom(
  view: SpacePolicyView | null | undefined,
  action: string,
  record?: unknown,
  personOf: (did: string) => string = (did) => did,
): { why: string; message: string } | null {
  if (view?.enforced === false) return null;
  if (!view || !view.loaded) return { ...PENDING_WHY };
  const refusal = refusalFrom(view, action, record, personOf);
  return refusal ? { why: refusal.reason, message: describeRefusal(refusal) } : null;
}

/** Whether the viewer's actions can be judged yet: the rules are in, or nobody is held to them. */
export const judgeable = (view: SpacePolicyView | null | undefined): view is SpacePolicyView =>
  Boolean(view && (view.loaded || view.enforced === false));

/** The policy `spaceSettings.policy` holds, as the format reads it. */
export const policyOfView = (view: SpacePolicyView): Policy => ({
  format: view.format,
  permissions: view.permissions,
  frozen: view.frozen,
});

/** Who the viewer is to the policy, as the write check reads them: a member, with their roles here. */
export const viewerFacts = (view: SpacePolicyView): ActorFacts => ({
  person: view.me,
  member: Boolean(view.me),
  roles: view.roles,
});

/**
 * The request the policy judges for `action` on `record`, as the write check builds it: the record as
 * it stands and its author as a person (`personOf`), or, for a create with no record, the viewer as the
 * author. An edit is judged on the record as it stands; what it may change is the permission's `when`.
 */
export function requestFrom(
  view: SpacePolicyView,
  action: string,
  record: unknown,
  personOf: (did: string) => string = (did) => did,
  classIri?: string,
): ActionRequest {
  const row = record && typeof record === 'object' ? (record as Record<string, unknown>) : null;
  const request: ActionRequest = { action, ...(classIri ? { classIri } : {}) };
  if (row) {
    request.before = row;
    request.author = typeof row.author === 'string' ? row.author && personOf(row.author) : null;
  } else if (action.endsWith('.create')) {
    request.author = view.me;
  }
  return request;
}

/**
 * The policy's refusal of `action` on `record` for the viewer, or null when it allows it — the one
 * judgement `can()`, `why()` and `canAt()` share, read from a policy that has been read.
 */
export function refusalFrom(
  view: SpacePolicyView,
  action: string,
  record: unknown,
  personOf: (did: string) => string = (did) => did,
  classIri?: string,
): Refusal | null {
  if (view.enforced === false) return null;
  return evaluate(policyOfView(view), requestFrom(view, action, record, personOf, classIri), viewerFacts(view));
}

const NOUNS: Record<string, string> = {
  CollectionBlock: 'posts, channels, replies and notes',
  TaskBlock: 'tasks',
  Signal: 'reactions',
  Placement: 'what is placed on the canvas',
  EdgeRoute: 'lines on the canvas',
  Space: 'the space’s settings',
  SignalType: 'reaction types',
  TaskState: 'task states',
  InvolvementType: 'kinds of involvement',
  Topic: 'topics',
  SpaceLandmark: 'landmarks',
  Role: 'roles',
  RoleGrant: 'who holds which role',
  RoleRevocation: 'roles taken back',
  Wiring: 'which roles fill each app’s slots',
};

const VERBS: Record<string, string> = { create: 'make', edit: 'edit', delete: 'delete' };

const nounOf = (entity: string) =>
  NOUNS[entity] ?? `${entity.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()} records`;

/** One actor in words, naming a role by the community's name for it. */
function actorWords(actor: Permission['by'][number], roles: readonly RoleView[], plural = true): string {
  if (actor === 'anyone') return 'anyone';
  if (actor === 'member') return plural ? 'members' : 'a member';
  if (actor === 'author') return 'the author';
  const name = (roles.find((r) => r.slug === actor.role)?.name ?? actor.role).toLowerCase();
  // A role named for a state — Muted, Banned — reads as who is in it rather than as a plural.
  if (/ed$/.test(name)) return `anyone ${name}`;
  return plural ? `${name}s` : name;
}

const list = (words: string[]) =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

/** A workflow by name, as a sentence reads it: "any workflow", "the Review workflow". */
const workflowWords = (name: string) =>
  name === '*' ? 'any workflow' : `the ${name.replace(/([a-z])([A-Z])/g, '$1 $2')} workflow`;

/** A flow action in words: "put records into any workflow", "agree to moves to done in the Review workflow". */
function flowActionWords(parts: string[]): string {
  const where = workflowWords(parts[0]);
  if (parts.length === 2) {
    if (parts[1] === '*') return `do anything in ${where}`;
    return parts[1] === 'start' ? `put records into ${where}` : `complete runs of ${where}`;
  }
  const into = parts[1] === '*' ? '' : ` to ${parts[1]}`;
  return parts[2] === 'propose' ? `ask for moves${into} in ${where}` : `agree to moves${into} in ${where}`;
}

/** What one action is, in words: "make anything", "edit tasks", "add to the children of posts". */
function actionWords(action: string): string {
  if (action === '*') return 'do anything';
  if (action === POLICY_EDIT) return 'change these rules';
  if (action === WIRING_EDIT) return 'say which roles fill each app’s slots';
  if (action === BUNDLE_INSTALL) return 'set the space up for apps';
  if (action === BUNDLE_UNINSTALL) return 'take apps out of the space';
  // The space is its settings to edit, and the space itself to delete.
  if (action === 'Space.delete') return 'delete the space';
  const parts = action.split('.');
  const flow =
    parts.length === 3 ? parts[2] === 'propose' || parts[2] === 'vote' : ['start', 'complete', '*'].includes(parts[1]);
  if (flow) return flowActionWords(parts);
  if (parts.length === 3) {
    const what = parts[0] === '*' ? 'anything' : nounOf(parts[0]);
    return `${parts[2] === 'add' ? 'add to' : 'remove from'} ${parts[1] === '*' ? '' : `the ${parts[1]} of `}${what}`;
  }
  return `${VERBS[parts[1]] ?? parts[1]} ${parts[0] === '*' ? 'anything' : nounOf(parts[0])}`;
}

/**
 * Each permission as a sentence a person reads: "Members, except anyone muted, may make anything."
 * Wildcards come out as "anything" — which, in the editor, sits beside the lines that name a thing
 * exactly, and those alone govern it.
 */
export function describePolicy(policy: Policy, roles: readonly RoleView[] = []): string[] {
  const sentences = policy.permissions.map((permission) => {
    // A stored permission that could not be read allows nobody (`readPolicy`).
    if (!permission.by.length)
      return isAction(permission.action)
        ? `A rule that could not be read: nobody may ${actionWords(permission.action)} through it.`
        : 'A rule that could not be read: until it is removed, no rule about "anything" allows anybody.';
    const who = list(permission.by.map((actor) => actorWords(actor, roles)));
    const except = permission.except?.length
      ? `, except ${list(permission.except.map((actor) => actorWords(actor, roles)))},`
      : '';
    const record = permission.when?.record
      ? ` when ${Object.entries(permission.when.record)
          .map(([field, value]) => `the ${field} is ${String(value)}`)
          .join(' and ')}`
      : '';
    const only = permission.when?.change?.only ? `, changing only the ${list(permission.when.change.only)}` : '';
    const not = permission.when?.change?.not ? `, without changing the ${list(permission.when.change.not)}` : '';
    const sentence = `${who}${except} may ${actionWords(permission.action)}${record}${only}${not}.`;
    return sentence.charAt(0).toUpperCase() + sentence.slice(1);
  });
  if (policy.frozen) sentences.push('Nobody may change these rules.');
  return sentences;
}
