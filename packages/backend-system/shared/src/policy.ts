/**
 * A space's policy: who may do what to its records.
 *
 * A policy is a list of **permissions**, and nothing is allowed that no permission allows. There are
 * no deny rules. Allow and deny together need an order between them (does a deny win? does the more
 * specific one?), and that order is where a rulebook stops being readable. What people need to take
 * away — a mute, a ban — is an `except` on the permission that would otherwise allow it.
 *
 * ## Actions
 *
 * Every entity has its actions without anybody writing them down:
 *
 * - `<Entity>.create`, `<Entity>.edit` and `<Entity>.delete`;
 * - for each relation, `<Entity>.<relation>.add` and `<Entity>.<relation>.remove`.
 *
 * Every workflow has its actions too, named by the workflow and, for a move, the state it asks for:
 *
 * - `<workflow>.start`: putting a record into the workflow;
 * - `<workflow>.<state>.propose`: the first ask for a move into `<state>`, and
 *   `<workflow>.<state>.vote`: a later ask for it by somebody else, agreeing;
 * - `<workflow>.complete`: completing a record's run through the workflow.
 *
 * A permission names one, or a wildcard over one kind: `*.create`, `*.edit`, `*.delete`,
 * `*.*.add`, `*.*.remove`, `*.start`, `*.*.propose`, `*.*.vote`, `*.complete`, `<workflow>.*` for
 * every action of one workflow, or `*` for all of them. **A permission naming an action exactly is the
 * only kind that governs it**: once `TaskBlock.edit` is named, `*.edit` no longer says anything
 * about task cards. That is scope, not precedence — a wildcard is "everything this policy does not
 * mention by name" — and it is what lets a policy open ordinary content with one line and keep the
 * space's settings to its admins with another.
 *
 * ## The policy governs itself
 *
 * Changing the policy is the action `Policy.edit`, handing out roles is `RoleGrant.create` and taking
 * one back is `RoleRevocation.create`, saying which roles fill an app's slots is `Wiring.edit`, and
 * setting the space up for an app or taking one out of it is `Bundle.install` and `Bundle.uninstall`:
 * ordinary permissions, with nothing special about how a policy is amended. They are the
 * **governance actions**, and no wildcard ever matches them — a line opening "everything" to
 * members must not quietly hand members the rules. A policy that names nobody who may edit it is
 * refused ({@link validatePolicy}) unless it says it is `frozen`.
 *
 * A write is a governance action because of the **class** of the record written, never its name:
 * WE's own `Policy`, `Role`, `RoleGrant`, `RoleRevocation` and `Wiring` ({@link GOVERNANCE_CLASSES}).
 * An app's own type that happens to be called `Role`, under its own namespace, is an ordinary type,
 * and the wildcards reach it as they reach any other. A bare name with no class said is read as WE's
 * own type of that name, which is what it resolves to in a space.
 *
 * Pure, synchronous and backend-free: the host evaluates it on every write and for every `can()` a
 * template asks, so it has to be cheap, and a backend that evaluates rules itself evaluates these.
 */

/** The policy format this code reads. A policy written in a newer one is not guessed at. */
export const POLICY_FORMAT = 1;

/**
 * Who may act.
 *
 * - `anyone`: whoever is writing, member or not.
 * - `member`: a member of the space.
 * - `author`: the person who made the record acted on.
 * - `{ role }`: whoever holds that role, by its slug.
 */
export type Actor = 'anyone' | 'member' | 'author' | { role: string };

/** What has to be true of the record for a permission to apply. Equality only. */
export interface Condition {
  /**
   * Fields of the record and the values they must hold — before an edit or delete, and after a
   * create or an edit, so an edit cannot take a record out of what the permission covers.
   */
  record?: Record<string, string | number | boolean>;
  /** For an edit: the fields it may touch (`only`), or may not (`not`). */
  change?: { only?: string[]; not?: string[] };
}

export interface Permission {
  /** `Post.delete`, `CollectionBlock.children.add`, `*.create`. */
  action: string;
  /** Who may. Empty in a policy as read, for a permission that was not well formed: nobody, through it. */
  by: Actor[];
  /** Actors the permission does not reach, even when `by` does. A mute is `except: [{ role: 'muted' }]`. */
  except?: Actor[];
  when?: Condition;
}

export interface Policy {
  /** {@link POLICY_FORMAT} when it was written. */
  format: number;
  permissions: Permission[];
  /**
   * Nobody may change this policy again. Refused unless said: a policy that can never be edited is
   * one a community chose, never one it fell into.
   */
  frozen?: boolean;
}

/** The governance actions — the ones no wildcard reaches. */
export const POLICY_EDIT = 'Policy.edit';
/** Saying which of the space's roles and kinds of involvement fill an app's slots: every write to a `Wiring`. */
export const WIRING_EDIT = 'Wiring.edit';
/** Setting a space up for an app: its record types, workflows and sections put into the space. */
export const BUNDLE_INSTALL = 'Bundle.install';
/** Taking an app's pieces back out of a space. */
export const BUNDLE_UNINSTALL = 'Bundle.uninstall';
const GOVERNANCE_ACTIONS = new Set([BUNDLE_INSTALL, BUNDLE_UNINSTALL]);

/** The namespace of WE's own record types, as `recordIris.ts` names them. */
const CORE_NAMESPACE = 'we://';

/**
 * The record types whose writes are governance, by class IRI: WE's own `Policy`, `Role`, `RoleGrant`,
 * `RoleRevocation` and `Wiring`. A type is one of them by its class, so another app's `Role` under its
 * own namespace is not.
 */
export const GOVERNANCE_CLASSES: ReadonlySet<string> = new Set(
  ['Policy', 'Role', 'RoleGrant', 'RoleRevocation', 'Wiring'].map((name) => `${CORE_NAMESPACE}${name}`),
);

/** The class a bare type name is read as when nothing says which: WE's own type of that name. */
export const classOfName = (entity: string): string => `${CORE_NAMESPACE}${entity}`;

/** Whether records of the class `classIri` are governance records: what decides who may write. */
export function isGovernanceClass(classIri: string | undefined): boolean {
  return classIri !== undefined && GOVERNANCE_CLASSES.has(classIri);
}

/** Every write to these classes is one action, named here: a new version is how each changes. */
const VERSIONED: ReadonlyMap<string, string> = new Map([
  [classOfName('Policy'), POLICY_EDIT],
  [classOfName('Wiring'), WIRING_EDIT],
]);

/** What kind of write an action is. */
export type WriteKind = 'create' | 'edit' | 'delete' | 'add' | 'remove';

/**
 * What kind of flow action an action is: putting a record into a workflow, asking for a move first
 * (`propose`) or agreeing with an ask somebody else made (`vote`), or completing the run.
 */
export type FlowVerb = 'start' | 'propose' | 'vote' | 'complete';

/**
 * The action a write is.
 *
 * Every write to WE's `Policy` is `Policy.edit`, and every write to its `Wiring` is `Wiring.edit`: a
 * new version is how each changes, and removing one changes which version is in force, so there is
 * one thing to permit, not three. `classIri` is the class of the record written; absent, the name is
 * read as WE's own type of that name ({@link classOfName}).
 */
export function actionOf(entity: string, kind: WriteKind, relation?: string, classIri?: string): string {
  const versioned = VERSIONED.get(classIri ?? classOfName(entity));
  if (versioned) return versioned;
  if (kind === 'add' || kind === 'remove') return `${entity}.${relation ?? ''}.${kind}`;
  return `${entity}.${kind}`;
}

/**
 * The action a flow action is: `review.start`, `review.done.propose`, `review.done.vote`,
 * `review.complete`. A move is named by the state it asks for, since what a move takes belongs to the
 * state entered, whichever state it leaves.
 */
export function flowActionOf(workflow: string, verb: FlowVerb, to?: string): string {
  return verb === 'propose' || verb === 'vote' ? `${workflow}.${to ?? ''}.${verb}` : `${workflow}.${verb}`;
}

const WILDCARDS = new Set([
  '*',
  '*.create',
  '*.edit',
  '*.delete',
  '*.*.add',
  '*.*.remove',
  '*.start',
  '*.*.propose',
  '*.*.vote',
  '*.complete',
]);
const ENTITY_ACTION = /^[A-Za-z][A-Za-z0-9_]*\.(?:create|edit|delete|[A-Za-z][A-Za-z0-9_]*\.(?:add|remove))$/;
/** A workflow's name is letters and digits, a state's letters, digits, `-` and `_`, not starting with `_`. */
const FLOW_ACTION = /^[A-Za-z0-9]+\.(?:start|complete|[A-Za-z0-9-][A-Za-z0-9_-]*\.(?:propose|vote))$/;
/** `review.*`: every action of one workflow. */
const FLOW_WILDCARD = /^[A-Za-z0-9]+\.\*$/;

/** Whether `action` names a workflow's action, `review.start` or `review.done.vote`. */
export function isFlowAction(action: string): boolean {
  return FLOW_ACTION.test(action);
}

/** Whether `action` is one this format can name. */
export function isAction(action: string): boolean {
  return (
    WILDCARDS.has(action) ||
    GOVERNANCE_ACTIONS.has(action) ||
    ENTITY_ACTION.test(action) ||
    FLOW_ACTION.test(action) ||
    FLOW_WILDCARD.test(action)
  );
}

const isWildcard = (action: string) => WILDCARDS.has(action) || FLOW_WILDCARD.test(action);

/**
 * Whether `action` is a governance action: one no wildcard reaches. For a record write, `classIri` is
 * the class of the record written — a governance action when it is one of {@link GOVERNANCE_CLASSES};
 * absent, the name is read as WE's own type of that name.
 */
export function isGovernanceAction(action: string, classIri?: string): boolean {
  if (GOVERNANCE_ACTIONS.has(action)) return true;
  if (!ENTITY_ACTION.test(action)) return false;
  return isGovernanceClass(classIri ?? classOfName(action.slice(0, action.indexOf('.'))));
}

function wildcardCovers(pattern: string, action: string, classIri?: string): boolean {
  if (isGovernanceAction(action, classIri)) return false;
  if (pattern === '*') return true;
  const parts = action.split('.');
  const verb = parts[parts.length - 1];
  if (FLOW_ACTION.test(action)) {
    if (FLOW_WILDCARD.test(pattern)) return pattern === `${parts[0]}.*`;
    return parts.length === 3 ? pattern === `*.*.${verb}` : pattern === `*.${verb}`;
  }
  if (!ENTITY_ACTION.test(action)) return false;
  return parts.length === 3 ? pattern === `*.*.${verb}` : pattern === `*.${verb}`;
}

/**
 * The permissions that govern `action`: those naming it exactly, or, when none does, the wildcards
 * covering it. A permission whose action is not one, in a policy as {@link readPolicy} reads it, may have
 * been narrowing any of them, so no wildcard covers anything beside it. `classIri` is
 * the class of the record a write is to, as for {@link isGovernanceAction}.
 */
export function permissionsFor(
  policy: Policy,
  action: string,
  classIri?: string,
): { permission: Permission; index: number }[] {
  const all = policy.permissions.map((permission, index) => ({ permission, index }));
  const exact = all.filter(({ permission }) => permission.action === action);
  if (exact.length) return exact;
  if (policy.permissions.some(({ action: named }) => !isAction(named))) return [];
  return all.filter(
    ({ permission }) => isWildcard(permission.action) && wildcardCovers(permission.action, action, classIri),
  );
}

/** Who is acting, as the host knows them. */
export interface ActorFacts {
  /** The person writing; `null` when nobody is signed in. */
  person: string | null;
  member: boolean;
  /** The role slugs the person holds. */
  roles: readonly string[];
}

/** One write, as the policy judges it. */
export interface ActionRequest {
  action: string;
  /** The person who made the record. For a create, the person creating it. */
  author?: string | null;
  /** The record as it stands, for an edit or delete. */
  before?: Record<string, unknown> | null;
  /** The record as it will be, for a create or an edit. */
  after?: Record<string, unknown> | null;
  /** The fields an edit changes. */
  changed?: readonly string[];
  /**
   * For a record write: the class of the record, which decides whether the write is a governance
   * action ({@link GOVERNANCE_CLASSES}). Absent, the action's type name is read as WE's own type of
   * that name.
   */
  classIri?: string;
}

/** Why an action is not allowed. */
export type Refusal =
  /** No permission allows it for this actor. */
  | { reason: 'not-permitted'; action: string }
  /** A permission would allow it, but its `when` does not hold. */
  | { reason: 'condition'; action: string; permission: number }
  /** The policy is frozen, and this is an edit to it. */
  | { reason: 'frozen'; action: string }
  /** The policy was written in a newer format than this code reads, so nothing here may write. */
  | { reason: 'newer-format'; action: string; format: number }
  /**
   * The space's rules could not be read, so nothing may write until they can. `arriving` when the
   * read succeeded and the space's own record is not there yet: a space this agent knows, still
   * syncing, rather than a read that failed.
   */
  | { reason: 'unreadable'; action: string; arriving?: true }
  /**
   * The write puts a record into a state that asks for agreement before work enters it, and nobody has
   * agreed to that move. The move is asked for instead, and the record follows once it happens.
   * `state` is the state's name, as the person reads it.
   */
  | { reason: 'needs-agreement'; action: string; state: string }
  /**
   * The record's type is append-only (`EntitySchema.appendOnly`): once written it is kept as it was,
   * whatever the policy says. A change is a new record instead.
   */
  | { reason: 'append-only'; action: string };

/** A refusal as an error, so a write that is not allowed rejects with one. */
export class PolicyRefusal extends Error {
  readonly refusal: Refusal;

  constructor(refusal: Refusal) {
    super(describeRefusal(refusal));
    this.name = 'PolicyRefusal';
    this.refusal = refusal;
  }

  /** The refusal's reason, read as the `why` of the refused action it ends. */
  get code(): string {
    return this.refusal.reason;
  }
}

/** A refusal as a sentence a person reads. */
export function describeRefusal(refusal: Refusal): string {
  switch (refusal.reason) {
    case 'not-permitted':
      return `This space's rules do not let you do that (${refusal.action}).`;
    case 'condition':
      return `This space's rules allow ${refusal.action} only in some cases, and this is not one of them.`;
    case 'frozen':
      return "This space's rules are frozen: nobody can change them.";
    case 'newer-format':
      return "This space's rules were written by a newer version of the app. Update it to make changes here.";
    case 'unreadable':
      return refusal.arriving
        ? 'This space is still arriving. Try again in a moment.'
        : "This space's rules could not be loaded, so changes are paused. Try again in a moment.";
    case 'needs-agreement':
      return `Moving this to ${refusal.state} needs agreement. Ask for the move instead.`;
    case 'append-only':
      return `This kind of record is kept as it was written: it cannot be changed or removed (${refusal.action}).`;
  }
}

/** Whether `error` is a {@link PolicyRefusal}, including one that crossed a realm or a structured clone. */
export function isPolicyRefusal(error: unknown): error is PolicyRefusal {
  return error instanceof PolicyRefusal || (error as { name?: unknown } | null)?.name === 'PolicyRefusal';
}

function actorMatches(actor: Actor, who: ActorFacts, author: string | null | undefined): boolean {
  if (actor === 'anyone') return true;
  if (actor === 'member') return who.member;
  if (actor === 'author') return Boolean(who.person) && who.person === author;
  return typeof actor === 'object' && who.roles.includes(actor.role);
}

/** Equal, or the same scalar written another way — a stored `5` meets a condition's `'5'`. */
const same = (a: unknown, b: string | number | boolean) =>
  a === b || ((typeof a === 'string' || typeof a === 'number' || typeof a === 'boolean') && String(a) === String(b));

function conditionHolds(when: Condition | undefined, request: ActionRequest): boolean {
  if (!when) return true;
  if (when.record) {
    for (const record of [request.before, request.after]) {
      if (record === undefined) continue;
      if (!record) return false;
      for (const [field, value] of Object.entries(when.record)) if (!same(record[field], value)) return false;
    }
  }
  if (when.change && request.changed) {
    const { only, not } = when.change;
    if (only && request.changed.some((field) => !only.includes(field))) return false;
    if (not && request.changed.some((field) => not.includes(field))) return false;
  }
  return true;
}

/**
 * Whether judging `action` reads the record — its author, or its fields — so a caller that has not
 * loaded it knows to before calling {@link evaluate}.
 */
export function needsRecord(policy: Policy, action: string, classIri?: string): boolean {
  return permissionsFor(policy, action, classIri).some(
    ({ permission }) =>
      Boolean(permission.when?.record) || [...permission.by, ...(permission.except ?? [])].includes('author'),
  );
}

/**
 * Whether `who` may take the action `request` describes: `null` when they may, otherwise why not.
 *
 * Any one permission allowing it is enough. A permission allows it when one of its `by` reaches the
 * actor, none of its `except` does, and its `when` holds. When some permission reaches the actor but
 * its `when` fails, the refusal says so — the person is allowed this sometimes, which is worth
 * telling them apart from never.
 */
export function evaluate(policy: Policy, request: ActionRequest, who: ActorFacts): Refusal | null {
  const { action } = request;
  if (policy.format > POLICY_FORMAT) return { reason: 'newer-format', action, format: policy.format };
  if (action === POLICY_EDIT && policy.frozen && isGovernanceAction(action, request.classIri))
    return { reason: 'frozen', action };
  let conditional: number | null = null;
  for (const { permission, index } of reaching(policy, request, who)) {
    if (conditionHolds(permission.when, request)) return null;
    conditional ??= index;
  }
  return conditional === null
    ? { reason: 'not-permitted', action }
    : { reason: 'condition', action, permission: conditional };
}

/** The permissions governing the request whose `by` reaches the actor and whose `except` does not. */
function reaching(policy: Policy, request: ActionRequest, who: ActorFacts) {
  return permissionsFor(policy, request.action, request.classIri).filter(
    ({ permission }) =>
      permission.by.some((actor) => actorMatches(actor, who, request.author)) &&
      !(permission.except ?? []).some((actor) => actorMatches(actor, who, request.author)),
  );
}

/**
 * The permissions that allow `request` for `who` — the ones {@link evaluate} finds when it answers
 * `null` — so something offering the action can say what each lets the actor do: an edit allowed by a
 * permission whose `when.change` names fields may touch only those. Empty when the request is refused.
 */
export function allowedBy(policy: Policy, request: ActionRequest, who: ActorFacts): Permission[] {
  if (evaluate(policy, request, who)) return [];
  return reaching(policy, request, who)
    .filter(({ permission }) => conditionHolds(permission.when, request))
    .map(({ permission }) => permission);
}

// ─── Checking a policy ─────────────────────────────────────────────────────────

/**
 * What a policy can be checked against: the entities a space has, with each one's relations, and,
 * where they are known, its workflows, with each one's states. Without `workflows`, an action naming a
 * workflow is not checked against any.
 */
export interface PolicyCatalogue {
  entities: Readonly<Record<string, readonly string[]>>;
  workflows?: Readonly<Record<string, readonly string[]>>;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string');

/** The keys of `value` that are not in `known`, quoted, or null when every one is. */
function unknownKeys(value: Record<string, unknown>, known: readonly string[]): string | null {
  const unknown = Object.keys(value).filter((key) => !known.includes(key));
  return unknown.length ? unknown.map((key) => `"${key}"`).join(', ') : null;
}

function actorProblem(actor: unknown): string | null {
  if (actor === 'anyone' || actor === 'member' || actor === 'author') return null;
  if (isPlainObject(actor) && typeof actor.role === 'string' && !unknownKeys(actor, ['role'])) {
    return actor.role.trim() ? null : 'a role with no slug';
  }
  return `${JSON.stringify(actor)}, which is not an actor`;
}

/** What is wrong with a permission's `when`, as ends of sentences. */
function conditionProblems(when: unknown, action: string): string[] {
  if (!isPlainObject(when)) return ['has a "when" that is not an object.'];
  const problems: string[] = [];
  const extra = unknownKeys(when, ['record', 'change']);
  if (extra) problems.push(`has a "when" with ${extra}, which is not a condition: "record" or "change".`);
  const { record, change } = when;
  if (record !== undefined) {
    if (
      !isPlainObject(record) ||
      !Object.values(record).every((v) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
    )
      problems.push('has a "when.record" that is not fields and the text, number or boolean each must hold.');
    if (GOVERNANCE_ACTIONS.has(action)) problems.push(`asks something of a record, and ${action} is not taken on one.`);
  }
  if (change !== undefined) {
    if (!isPlainObject(change)) problems.push('has a "when.change" that is not an object.');
    else {
      const unknown = unknownKeys(change, ['only', 'not']);
      if (unknown) problems.push(`has a "when.change" with ${unknown}, which is neither "only" nor "not".`);
      for (const key of ['only', 'not'])
        if (change[key] !== undefined && !isTextList(change[key]))
          problems.push(`has a "when.change.${key}" that is not a list of field names.`);
    }
    if (!action.endsWith('.edit') && action !== '*')
      problems.push('limits which fields a change touches, which only an edit has.');
  }
  return problems;
}

/**
 * What stops a permission meaning what it says, as ends of sentences — empty when it is well formed.
 * Strict: a key it does not know may be a condition misspelt, and leaving that out would allow what
 * the permission was written to limit. The reader and the validator both ask this, so what one
 * refuses to save the other never applies.
 */
function permissionProblems(permission: unknown): string[] {
  if (!isPlainObject(permission)) return ['is not an object.'];
  const problems: string[] = [];
  const { by, except, when } = permission;
  const action = typeof permission.action === 'string' ? permission.action : '';
  if (!isAction(action))
    problems.push(
      'does not name an action: "Entity.create", "Entity.relation.add", "workflow.state.propose", or a wildcard.',
    );
  const extra = unknownKeys(permission, ['action', 'by', 'except', 'when']);
  if (extra) problems.push(`has ${extra}, which a permission does not have.`);
  if (!Array.isArray(by)) problems.push('has no list of who it allows ("by").');
  if (except !== undefined && !Array.isArray(except)) problems.push('has an "except" that is not a list.');
  const actors: unknown[] = [by, except].flatMap((list): unknown[] => (Array.isArray(list) ? list : []));
  for (const actor of actors) {
    const problem = actorProblem(actor);
    if (problem) problems.push(`names ${problem}.`);
  }
  if (when !== undefined) problems.push(...conditionProblems(when, action));
  return problems;
}

/** Whether some actor could ever take `action` under `policy` — the test for a policy that locks itself. */
function reachable(policy: Policy, action: string): boolean {
  return permissionsFor(policy, action).some(({ permission }) => permission.by.length > 0);
}

/** What a catalogue says is wrong with one action: a name the space does not have, as the end of a sentence. */
function catalogueProblems(action: string, catalogue: PolicyCatalogue): string[] {
  if (WILDCARDS.has(action) || action === POLICY_EDIT || GOVERNANCE_ACTIONS.has(action)) return [];
  const [name, middle] = action.split('.');
  if (FLOW_ACTION.test(action) || FLOW_WILDCARD.test(action)) {
    const workflows = catalogue.workflows;
    if (!workflows) return [];
    if (!(name in workflows)) return [`names the workflow ${name}, which this space does not have.`];
    if (action.split('.').length === 3 && !workflows[name].includes(middle)) {
      return [`names ${name}.${middle}, which is not one of that workflow's states.`];
    }
    return [];
  }
  if (!(name in catalogue.entities)) return [`names ${name}, which this space has no entity called.`];
  if (action.split('.').length === 3 && !catalogue.entities[name].includes(middle)) {
    return [`names ${name}.${middle}, which is not one of its relations.`];
  }
  return [];
}

/**
 * What is wrong with a policy, as sentences — empty when nothing is.
 *
 * Refused: a malformed permission, a format newer than this code, and a policy under which nobody
 * could ever edit it again unless it says it is `frozen`. With a `catalogue`, an action naming an
 * entity, relation, workflow or state the space does not have is refused too, since it can only be a
 * typo.
 */
export function validatePolicy(policy: Policy, catalogue?: PolicyCatalogue): string[] {
  const problems: string[] = [];
  if (!Number.isInteger(policy.format) || policy.format < 1) problems.push('The policy has no format number.');
  else if (policy.format > POLICY_FORMAT) {
    problems.push(`The policy is format ${policy.format}; this version reads up to ${POLICY_FORMAT}.`);
  }
  // Any other value reads as not frozen, so saving one would leave the rules open to change.
  if (policy.frozen !== undefined && typeof policy.frozen !== 'boolean')
    problems.push('The policy has a "frozen" that is not true or false.');
  if (!Array.isArray(policy.permissions)) return [...problems, 'The policy has no list of permissions.'];
  const formed = policy.permissions.map((permission, i) => {
    const action: unknown = isPlainObject(permission) ? permission.action : undefined;
    const at = `Permission ${i + 1} (${typeof action === 'string' && action ? action : 'no action'})`;
    const found = permissionProblems(permission);
    if (typeof action === 'string' && isAction(action) && catalogue)
      found.push(...catalogueProblems(action, catalogue));
    problems.push(...found.map((problem) => `${at} ${problem}`));
    if (!found.length && !permission.by.length) problems.push(`${at} allows nobody.`);
    return isPlainObject(permission) && Array.isArray(permission.by);
  });
  // What follows reads who each permission allows, so it is asked only of a policy that says.
  if (!formed.every(Boolean)) return problems;
  if (policy.frozen && policy.permissions.some((p) => p.action === POLICY_EDIT)) {
    problems.push(`The policy is frozen and also says who may edit it; say one or the other.`);
  }
  if (!policy.frozen && !reachable(policy, POLICY_EDIT)) {
    problems.push(
      'Nobody could ever change this policy again. Say who may (Policy.edit), or mark it frozen if that is what is meant.',
    );
  }
  return problems;
}

/**
 * What is allowed but probably not meant, as sentences.
 *
 * One today: the policy keeps its own editing to a role that a wider set of people may hand out. "Only
 * moderators change the rules" says nothing if any member can make themselves a moderator.
 */
export function policyWarnings(policy: Policy): string[] {
  const warnings: string[] = [];
  const editors = permissionsFor(policy, POLICY_EDIT).flatMap(({ permission }) => permission.by);
  const granters = permissionsFor(policy, 'RoleGrant.create').flatMap(({ permission }) => permission.by);
  const roleOnly = editors.length > 0 && editors.every((actor) => typeof actor === 'object');
  if (roleOnly && granters.some((actor) => typeof actor === 'string')) {
    warnings.push(
      'Only some roles may change the rules, but more people than that may hand out roles — so anybody who can grant a role can make themselves a rule-maker.',
    );
  }
  return warnings;
}

/** Who may repair a policy that, as read, lets nobody change it: the role a space's rules start with. */
const REPAIRERS: readonly Actor[] = [{ role: 'admin' }];

/**
 * A stored policy, as it is judged by; anything that is not a policy at all reads as `null`.
 *
 * A permission that is not well formed is **closed** rather than taken out: it keeps its place and its
 * action, and allows nobody (`by: []`). Taken out, it would stop naming its action, and an action no
 * permission names is one the wildcards reach, so a rule written to narrow "members may delete
 * anything" would widen it by being misspelt. One whose action is not an action could have been
 * narrowing anything, so while a policy holds one its wildcards reach nothing ({@link permissionsFor}).
 *
 * Closing can leave nobody able to change the rules, and so nobody able to repair them. Unless the
 * policy is `frozen`, which is a community saying so, its admins then may.
 */
export function readPolicy(document: unknown): Policy | null {
  if (!document || typeof document !== 'object') return null;
  const raw = document as { format?: unknown; permissions?: unknown; frozen?: unknown };
  if (typeof raw.format !== 'number' || !Array.isArray(raw.permissions)) return null;
  const permissions = raw.permissions.map((stored: unknown): Permission => {
    if (!permissionProblems(stored).length) return stored as Permission;
    const action = isPlainObject(stored) ? stored.action : undefined;
    return { action: typeof action === 'string' ? action : '', by: [] };
  });
  const frozen = raw.frozen === true;
  const policy: Policy = { format: raw.format, permissions, ...(frozen ? { frozen: true } : {}) };
  if (!frozen && !reachable(policy, POLICY_EDIT)) permissions.push({ action: POLICY_EDIT, by: [...REPAIRERS] });
  return policy;
}
