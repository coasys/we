/**
 * A space's rules as the host applies them: the presets a space starts from, which version of its
 * rules is in force, the check every record write passes, and the one every record read is judged by.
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
  evaluate,
  needsRecord,
  type Permission,
  type Policy,
  POLICY_EDIT,
  POLICY_FORMAT,
  PolicyRefusal,
  readPolicy,
  type Refusal,
} from '@we/backend-shared';
import { type EntityReadCheck, type EntityWrite, type EntityWriteCheck, RulesUnavailable } from '@we/entities';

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

/** Who may change the rules and the roles, in every preset: admins. */
const GOVERNANCE: Permission[] = [
  { action: POLICY_EDIT, by: [admin] },
  ...['Role', 'RoleGrant'].flatMap((entity) =>
    ['create', 'edit', 'delete'].map((verb) => ({ action: `${entity}.${verb}`, by: [admin] })),
  ),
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
 * - Admins change the rules and hand out roles.
 * - Holding the `muted` role takes away making, editing and adding; deleting your own stays.
 */
export const COMMUNITY_POLICY: Policy = {
  format: POLICY_FORMAT,
  permissions: [
    { action: '*.create', by: ['member'], except: [muted] },
    { action: '*.edit', by: ['author', admin], except: [muted] },
    { action: '*.delete', by: ['author', moderator, admin] },
    { action: '*.*.add', by: ['member'], except: [muted] },
    { action: '*.*.remove', by: ['member'], except: [muted] },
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

/**
 * Why `person` may not take an action under `policy`, or `null` when they may. The one rule: a write
 * is judged by it as it is made, and a record, a role grant and a policy version as they are read.
 */
export function judge(
  policy: Policy,
  standing: SpaceStanding,
  person: string | null,
  request: ActionRequest,
): Refusal | null {
  return evaluate(policy, request, actorFacts(standing, person));
}

/** Whether something already written counts. Rules in a format this app cannot read hide nothing. */
const counts = (refusal: Refusal | null) => !refusal || refusal.reason === 'newer-format';

/** A version of the rules that counted, and from when. */
export interface PolicyAt {
  at: number;
  policy: Policy;
}

/** A space's rules and role grants over time, holding only what its author could write then. */
export interface PolicyHistory {
  /** The rules in force. */
  policy: Policy;
  versions: readonly PolicyAt[];
  grants: readonly RoleGrantRow[];
  /** Whether each version and grant the walk judged counts, by id. */
  verdicts: ReadonlyMap<string, boolean>;
}

const timeOf = (version: PolicyVersion) => momentOf(version.createdAt) ?? 0;

/**
 * Which policy versions and role grants count, walked together oldest first from
 * {@link OPEN_POLICY}, which is what a space with no versions reads as.
 *
 * Each is judged by the rules in force and the roles held when it was written, never by itself, so a
 * version or a grant giving its own author the right to write it does not count. A version that does
 * not parse is skipped, and a grant with no author on it counts.
 *
 * Each link that set `revokedAt` (`revokedBy`) is a revoke event of its own, at the moment its value
 * states and never before the grant, judged in the same walk as the grant is: by its author, with the
 * standing and rules then. The grant ends at the first one whose author could create that grant; a
 * later link changes nothing, and neither does one whose author could not, whenever it is dated. A
 * grant with no such link is held, whatever `revokedAt` says. A link with no valid author is not a
 * revoke event at all.
 *
 * As of then, not now: a version an admin wrote stays in force after they step down, and granting
 * somebody a role today does not bring back a version they wrote before they held it. That is why a
 * revoked grant is kept rather than deleted.
 */
export function policyHistory(versions: readonly PolicyVersion[], standing: SpaceStanding): PolicyHistory {
  const events = [
    ...(standing.history?.grants ?? []).flatMap((grant) => {
      const made = momentOf(grant.createdAt) ?? 0;
      return [
        { at: made, rank: 0, id: grant.id, grant, version: undefined, revoke: undefined },
        ...(grant.revokedBy ?? []).flatMap((revoke) => {
          const stated = momentOf(revoke.at);
          // Never before the grant itself, whatever date the link gives. A link with no valid author
          // (an unattributed one, or a signature that does not verify) is nobody's, so is not judged.
          return stated === null || revoke.person === null
            ? []
            : [{ at: Math.max(made, stated), rank: 1, id: grant.id, grant, version: undefined, revoke }];
        }),
      ];
    }),
    ...versions.map((version) => ({
      at: timeOf(version),
      rank: 2,
      id: version.id,
      grant: undefined,
      version,
      revoke: undefined,
    })),
    // At one moment a grant comes first, then its revoke: it was held when a version written then was.
  ].sort((a, b) => a.at - b.at || a.rank - b.rank || a.id.localeCompare(b.id));
  let policy = OPEN_POLICY;
  const counted: PolicyAt[] = [];
  const grants: RoleGrantRow[] = [];
  const verdicts = new Map<string, boolean>();
  /** The standing at `at`, from the grants counted so far. */
  const then = (at: number | null): SpaceStanding => {
    const { history } = standing;
    if (!history) return standing;
    const roles = rolesView(history.roles, grants);
    return standingAt({ ...standing, roles, history: { roles: history.roles, grants } }, at);
  };
  for (const { at, grant, version, revoke } of events) {
    if (grant && revoke) {
      // A revoke link: judged as the grant's creation is, by its own author, as things stood then. One
      // for a grant that is not held, or already ended, changes nothing.
      const held = grants.findIndex((g) => g.id === grant.id);
      if (held < 0 || momentOf(grants[held].revokedAt) !== null) continue;
      const author = revoke.person;
      const request = { action: actionOf('RoleGrant', 'create'), author, after: { ...grant } };
      if (counts(judge(policy, then(at), author, request))) {
        grants[held] = { ...grant, revokedAt: new Date(at).toISOString() };
      }
      continue;
    }
    if (grant) {
      const author = grant.author ?? null;
      const request = { action: actionOf('RoleGrant', 'create'), author, after: { ...grant } };
      const given =
        grant.author === undefined || counts(judge(policy, then(momentOf(grant.createdAt)), author, request));
      verdicts.set(grant.id, given);
      // Held until a revoke link has been judged.
      if (given) grants.push({ ...grant, revokedAt: undefined });
      continue;
    }
    const next = readPolicy(version.document);
    if (!next) continue;
    const author = version.author ?? null;
    const refusal = judge(policy, then(momentOf(version.createdAt)), author, { action: POLICY_EDIT, author });
    verdicts.set(version.id, counts(refusal));
    if (refusal) continue;
    policy = next;
    counted.push({ at, policy });
  }
  return { policy, versions: counted, grants, verdicts };
}

// ─── The check ─────────────────────────────────────────────────────────────────

/** What the check needs to know about a dataset to judge a write in it. */
export interface GovernedSpace extends SpaceStanding {
  /** The rules in force. */
  policy: Policy;
  /** The versions that counted, oldest first. Without them, `policy` has always been in force. */
  versions?: readonly PolicyAt[];
  /** See {@link PolicyHistory.verdicts}. */
  verdicts?: ReadonlyMap<string, boolean>;
}

/** A space as its rules judge it: only the versions and grants that count (see {@link policyHistory}). */
export function governedBy(history: PolicyHistory, standing: SpaceStanding): GovernedSpace {
  const { policy, versions, grants, verdicts } = history;
  if (!standing.history) return { ...standing, policy, versions, verdicts };
  const { roles } = standing.history;
  return {
    creator: standing.creator,
    roles: rolesView(roles, grants),
    history: { roles, grants },
    policy,
    versions,
    verdicts,
  };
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
const AGREEMENT_FIELDS: Readonly<Record<string, readonly string[]>> = {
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
    const action = actionOf(write.entity, write.kind, write.relation);
    // Rules that could not be read judge nothing, so the write waits until they can be.
    const space = await deps.space(write.dataset).catch((error: unknown) => {
      const arriving = isSpaceArriving(error);
      // The record a space is still waiting for is the one write that cannot wait for it.
      if (arriving && write.kind === 'create' && write.entity === 'Space') return null;
      throw new PolicyRefusal({ reason: 'unreadable', action, ...(arriving ? { arriving: true } : {}) });
    });
    if (!space) return;
    const person = await deps.me();
    const request: ActionRequest = { action };
    if (write.kind === 'create') {
      request.author = person;
      request.after = write.data ?? {};
    } else if (needsRecord(space.policy, action)) {
      const record = (await write.record?.()) ?? null;
      request.author = record?.author ? await deps.personOf(record.author) : null;
      request.before = record;
      if (write.kind === 'edit') request.after = record ? { ...record, ...write.data } : null;
    }
    if (write.kind === 'edit') request.changed = Object.keys(write.data ?? {});
    const refusal = judge(space.policy, space, person, request);
    if (refusal) throw new PolicyRefusal(refusal);
    // Whoever administers the space, by the one definition the operations and the UI also use.
    if (!administers(space.roles, person, space.creator) && (await changesAgreement(write)))
      throw new PolicyRefusal({ reason: 'not-permitted', action });
  };
}

// ─── Reading ───────────────────────────────────────────────────────────────────

/**
 * The records that change the rules. Admins make them under every preset, `open` included. Whoever
 * builds the rules reads them as stored (`storedRead`); every other read of them is judged.
 */
const RULE_ENTITIES: ReadonlySet<string> = new Set(['Policy', 'Role', 'RoleGrant']);

/** The rules in force at `at`. */
function policyAt(space: GovernedSpace, at: number | null): Policy {
  if (at === null || !space.versions) return space.policy;
  return space.versions.reduce((policy, version) => (version.at <= at ? version.policy : policy), OPEN_POLICY);
}

/**
 * Whether a record counts: whether the person it was written by could create it, by the rules in
 * force and the roles they held when it was written — or, for a record a bot wrote (`bot`), whose
 * `createdAt` the bot sets, by the rules and the roles its owner holds now.
 *
 * A version or a grant counts as {@link policyHistory} found it, in the walk's order: two written at
 * one moment are not told apart by their time. One the walk has not seen is not among the rules, so
 * judged as any record is it cannot approve itself.
 */
export function recordCounts(
  space: GovernedSpace,
  entity: string,
  record: Record<string, unknown>,
  person: string,
  bot = false,
): boolean {
  const walked = entity === 'Policy' || entity === 'RoleGrant' ? space.verdicts?.get(record.id as string) : undefined;
  if (walked !== undefined) return walked;
  // A bot sets its own `createdAt`, so no time of its record can be trusted: it is judged by its
  // owner's standing and the rules as they are now.
  const at = bot ? null : momentOf(record.createdAt as string | number | undefined);
  const request = { action: actionOf(entity, 'create'), author: person, after: record };
  return counts(judge(policyAt(space, at), standingAt(space, at), person, request));
}

/**
 * The read check the host registers: a record in a space counts only if its author's person could
 * create it there. A record written by an agent that goes past the write check — a bot, whose person
 * is its owner's — is judged here, by the rule everybody else's writes already passed: a person's
 * record as of when it was written, a bot's as things stand now (see {@link recordCounts}).
 *
 * While the rules cannot be read — `space` throws, for a space still arriving too — the check rejects
 * with {@link RulesUnavailable}: no record is shown, as no write passes, and the reader is told why.
 * `unreadable` is told of it, to have the rules read again. A key whose lookup fails (`isBot` rejects)
 * is held the same way, as it is not known whose standing judges its records. The `Space` record is
 * never judged: it is what says there are rules to read.
 */
export function createPolicyReadCheck(
  deps: Pick<PolicyCheckDeps, 'personOf' | 'space'> & {
    unreadable?(dataset: unknown): void;
    /** Whether a key is a bot's (see `PersonPort.isBot`). */
    isBot(did: string): Promise<boolean>;
  },
): EntityReadCheck {
  return async (dataset, entity) => {
    if (entity === 'Space') return null;
    let space: GovernedSpace | null;
    try {
      space = await deps.space(dataset);
    } catch (cause) {
      deps.unreadable?.(dataset);
      throw new RulesUnavailable(cause);
    }
    if (!space) return null;
    // Everything is a member's to create under `open`, so in a space that never had other rules only
    // the rules' own records are judged.
    const everOpen = [space.policy, ...(space.versions ?? []).map((v) => v.policy)];
    if (!RULE_ENTITIES.has(entity) && everOpen.every((p) => presetOf(p) === 'open')) return null;
    return async (record) => {
      const author = record.author;
      if (typeof author !== 'string' || !author) return true;
      let bot: boolean;
      try {
        bot = await deps.isBot(author);
      } catch (cause) {
        // Who the key is could not be had, which is no answer to "is it a bot": held like unreadable
        // rules, and judged again when the rules are read again.
        deps.unreadable?.(dataset);
        throw new RulesUnavailable(cause);
      }
      return recordCounts(space, entity, record, await deps.personOf(author), bot);
    };
  };
}

// ─── For templates ─────────────────────────────────────────────────────────────

/** The policy of the space on screen, as `spaceSettings.policy` hands it to a template. */
export interface SpacePolicyView {
  /** The space has been asked for its policy. */
  loaded: boolean;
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
}

/** The policy in force as a template reads it. */
export function policyView(
  policy: Policy,
  standing: SpaceStanding,
  me: string | null,
  loaded: boolean,
): SpacePolicyView {
  return {
    loaded,
    preset: presetOf(policy),
    format: policy.format,
    permissions: policy.permissions,
    frozen: Boolean(policy.frozen),
    me,
    roles: actorFacts(standing, me).roles,
    sentences: describePolicy(policy, standing.roles),
  };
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
  if (!view || !view.loaded) return false;
  const row = record && typeof record === 'object' ? (record as Record<string, unknown>) : null;
  const request: ActionRequest = { action };
  if (row) {
    request.before = row;
    request.author = typeof row.author === 'string' ? row.author && personOf(row.author) : null;
  } else if (action.endsWith('.create')) {
    request.author = view.me;
  }
  const policy: Policy = { format: view.format, permissions: view.permissions, frozen: view.frozen };
  return evaluate(policy, request, { person: view.me, member: Boolean(view.me), roles: view.roles }) === null;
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

/** What one action is, in words: "make anything", "edit tasks", "add to the children of posts". */
function actionWords(action: string): string {
  if (action === '*') return 'do anything';
  if (action === POLICY_EDIT) return 'change these rules';
  // The space is its settings to edit, and the space itself to delete.
  if (action === 'Space.delete') return 'delete the space';
  const parts = action.split('.');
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
