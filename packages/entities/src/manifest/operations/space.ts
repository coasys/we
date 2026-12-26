import type { OperationDefinition, OperationParam, OperationStep } from '@we/backend-shared';

import { LEGACY_INTERPRETATION_TARGETS } from '../../utils/collectionInterpretation';
import { InvolvementType } from '../InvolvementType';
import { TaskState } from '../TaskState';

/*
  The space's own writes: the vocabularies a community names (task states, reactions, kinds of
  connection, kinds of involvement), what an agent keeps privately about a space, and the settings
  on the space's record.

  ## Slugs, one rule

  A record a community names gets a slug, and the slug is what everything holding it stores: a task
  its state, an involvement its kind, a template the reaction it draws. So every create here derives
  it the same way, with `slug()` over the name unless the caller gives one, and every create refuses
  a slug the space already holds, retired records included, with the named error `slugTaken`. A
  refusal rather than a suffix, because a slug is read by people too: "blocked-2" is a second
  state nobody asked for, and the person who typed "Blocked" meant the one that is there, which is
  what the error tells them. A name with no letters or digits in it has no slug, and is refused with
  `noSlug`.

  The slug is also the record's identity (`identity: ['slug']` on the create), so its id derives from
  the entity and the slug, the same on every node. The check reads committed state and names the
  refusal in a person's words; the identity is what holds when it cannot see: two members naming the
  same thing at the same instant on two nodes write one record, not two, and a second create the
  check did not catch is refused as `recordExists`. So a slug names one record, and an edit by slug
  edits that one.
*/

/** The slug a create writes: the one given, else the name's. */
const SLUG = "trim(slug ?? '') != '' ? trim(slug) : slug(trim(name ?? ''))";

/**
 * The slug of a record whose slug is not a thing to choose separately — a task state, a kind of
 * involvement — since what a task or an involvement stores should read as the name it was given.
 */
const NAME_SLUG = 'slug(trim(name))';

/** What a create of a slug-named record shares: the slug, its check, and the two errors. */
const SLUG_ERRORS = {
  noSlug: 'That name needs a letter or a digit in it.',
  slugTaken: 'This space already has one called that.',
};

const uniqueSlug = (entity: string, slug = SLUG): OperationStep[] => [
  { check: { condition: { $: `${slug} != ''` }, error: 'noSlug' } },
  { find: { as: 'taken', entity, where: { slug: { $: slug } } } },
  { check: { condition: { $: 'count(taken) == 0' }, error: 'slugTaken' } },
];

const slugParam: OperationParam = {
  type: 'string',
  description: 'The identifier everything holding it stores. Derived from the name when not given.',
};

/** A list literal for an expression, from a manifest's own option list. */
const listOf = (values: readonly string[]) => `[${values.map((v) => `'${v}'`).join(', ')}]`;

const TASK_SEMANTICS = listOf(TaskState.unions!.semantic.values);
const INVOLVEMENT_SEMANTICS = listOf(InvolvementType.unions!.semantic.values);

/** The record a slug names, and the named error when the space has none. */
const bySlug = (entity: string, error: string): OperationStep[] => [
  { find: { as: 'named', entity, where: { slug: { $: 'slug' } }, limit: 1 } },
  { check: { condition: { $: 'count(named) > 0' }, error } },
];

/** The steps of an edit of the record `bySlug` found, given the expression naming it. */
const onNamed = (steps: (id: string) => OperationStep[]): OperationStep[] => steps('first(named)');

const editBySlug = (entity: string, fields: Record<string, { $: string }>): OperationStep => ({
  update: { entity, id: { $: 'first(named)' }, fields },
});

const retireParams = (what: string): Record<string, OperationParam> => ({
  slug: { type: 'string', required: true, description: `The ${what}’s slug.` },
  retired: { type: 'boolean', required: true, description: 'Withdrawn from use, or brought back.' },
});

/*
  One record per key, found or made, and changed: the shape of every per-agent record in the root
  dataset (a read marker per node, a preference per space). Every match is read, oldest first, so a
  doubled record — two devices that both read before either wrote — is healed by the next write
  rather than inherited: the oldest is kept and the rest go.

  `fields` are written on a create and an update alike; `key` only on a create, being what it was
  found by. The operation answers with the record's id and what it now holds for the key and the
  fields, so the caller can show the change without reading every record of the kind again.
*/
function upsertOne(
  entity: string,
  key: Record<string, { $: string }>,
  fields: Record<string, { $: string }>,
): { steps: OperationStep[]; returns: { $: string } } {
  const written = `{ ${Object.entries({ ...key, ...fields })
    .map(([name, value]) => `${name}: ${value.$}`)
    .join(', ')} }`;
  return {
    steps: [
      { find: { as: 'rows', entity, where: key, order: { createdAt: 'asc' } } },
      { create: { as: 'made', entity, fields: { ...key, ...fields } }, when: { $: 'count(rows) == 0' } },
      { update: { entity, id: { $: 'first(rows)' }, fields }, when: { $: 'count(rows) > 0' } },
      {
        forEach: {
          in: { $: 'slice(rows, 1)' },
          as: 'extra',
          steps: [{ delete: { entity, id: { $: 'extra' } } }],
        },
      },
    ],
    // What was written, and to which record — the kept one, or the one made.
    returns: { $: `merge({ id: count(rows) > 0 ? first(rows).id : made.id }, ${written})` },
  };
}

/** A list with one entry turned on or off, once: appended when on, every copy removed when off. */
const toggled = (list: string, entry: string, on: string) =>
  `${on} ? (${entry} in ${list} ? ${list} : concat(${list}, [${entry}])) : without(${list}, ${entry})`;

/** A list with several entries turned on or off at once: the missing ones appended in order, or every copy of them removed. */
const GROUP_TARGETS =
  'on == true ' +
  '? concat((record.extractionTargets ?? fallback ?? []), entities.filter(e, !(e in (record.extractionTargets ?? fallback ?? [])))) ' +
  ': (record.extractionTargets ?? fallback ?? []).filter(e, !(e in entities))';

/**
 * An object of settings with one value written or, absent, withdrawn — and a group left empty gone.
 * The group is taken out by picking every other one: `put` with null would keep it, holding null.
 */
const settingWritten = (settings: string) => {
  const group = `put(${settings}[group], key, value)`;
  return `count(keys(${group})) > 0 ? put(${settings}, group, ${group}) : pick(${settings}, without(keys(${settings}), group))`;
};

/*
  What moving work into a state asks for — its approvals, whose approval counts, what must be there
  first — decides whether a move needs agreement at all. So only whoever administers the space may
  change it: under a policy where every member may edit anything, a member could otherwise lower a
  state's approvals, move their task, and put them back. The host's write check holds that for every
  write; it is checked here too, inside the operation, so the operation says why before anything is
  tried, and a host running it with no such check holds the rule as well. Reading the grants is
  allowed; an operation never writes them.

  "Administers" means what it means everywhere: whoever holds the space's `admin` role, or — while
  nobody holds it — whoever made the space. A grant names a person, and the invoker is the key they
  speak from, so a grant is matched against the invoker's person: the last of `invokerDids`. Only the
  person: a grant under one of their devices, revoked or not, is not the person holding the role, and
  the write check, which judges roles by person, would not count it either. The space's own record is
  signed by the device it was made on, so its maker is matched against every one of the invoker's
  DIDs. A personal space has no grants, and its record is its owner's, so its owner administers it.
*/
const ADMIN_ONLY = { notAdmin: 'Only whoever administers this space can change what moving work needs.' };

/*
  The same pair guards what is interpreted in the space's own conversation — the messages typed
  outside any call, which are the whole community's. Interpreting them sends members' words to a
  model, so whether that happens, there and by default, is whoever administers the space's to decide;
  a call's own participants decide for their call.
*/
const ADMIN_ONLY_INTERPRETING = {
  notAdmin: 'Only whoever administers this space can change how its own conversation is interpreted.',
};

/** An `admin` grant no revocation names: one that stands. */
const STANDS = '!revocations.exists(r, r.grant == g.id)';

/** Whether the invoker administers the space, from its standing `admin` grants and its own record. */
const ADMINISTERS =
  `adminGrants.exists(g, ${STANDS} && g.agent == last(invokerDids)) || ` +
  `(!adminGrants.exists(g, ${STANDS}) && count(administered) > 0 && first(administered).author in invokerDids)`;

/**
 * The space's `admin` grants, the revocations taking any back, and its own record, and the check
 * refusing an invoker who does not administer it.
 */
const adminOnly = (when?: string): OperationStep[] => {
  const only = when ? { when: { $: when } } : {};
  return [
    { find: { as: 'adminGrants', entity: 'RoleGrant', where: { role: 'admin' } }, ...only },
    { find: { as: 'revocations', entity: 'RoleRevocation' }, ...only },
    { find: { as: 'administered', entity: 'Space' }, ...only },
    { check: { condition: { $: ADMINISTERS }, error: 'notAdmin' }, ...only },
  ];
};

/** The states a board reads a new state's column against: see `createTaskState`. */
const ORDERED = '((space ? spaces.find(s, s.id == space) : first(spaces)).taskStates ?? [])';
const BOARD_STATES = `concat(${ORDERED}.map(id, known.find(s, s.id == id)), known.filter(s, !(s.id in ${ORDERED}))).filter(s, s && !s.retired && s.id != made.id).map(s, { slug: s.slug, name: s.name }).concat([{ slug: made.slug, name: made.name }])`;

/** Whether an update of a state is given anything about what moving into it asks for. */
const CHANGES_AGREEMENT = '(approvals ?? approverKind ?? evidence ?? null) != null';

const spaceParam: OperationParam = { type: 'string', required: true, description: 'The space record’s id.' };
const uuidParam: OperationParam = { type: 'string', required: true, description: 'The space’s dataset id.' };
const fallbackParam: OperationParam = {
  type: 'list',
  description:
    'What the space has while its community has not decided — written whole by the first change, so later defaults do not join a space that has.',
};

/** The space's own record, read once, for a setting worked out from what it holds now. */
const findSpace: OperationStep = { find: { as: 'record', entity: 'Space', where: { id: { $: 'space' } }, one: true } };

/** Whether `setSpaceHue` was given no hue, which takes the space's away. */
const NO_HUE = '(hue ?? null) == null';

/** Whether a space-interpretation change says whether new conversations are interpreted. */
const GIVES_AUTO_INTERPRET = 'autoInterpret == true || autoInterpret == false';

/** The models a new conversation looks for, with one turned on or off. */
const SPACE_TARGETS = toggled('(record.extractionTargets ?? fallback ?? [])', 'entity', 'on == true');

/** A stored list, or the fallback when the space has not decided (an empty list is a decision). */
const decided = (field: string) => `record.${field} ?? fallback ?? []`;

/** Write one list field on the space, and answer with the list written. */
function spaceList(field: string, next: string): Pick<OperationDefinition, 'steps' | 'returns'> {
  return {
    steps: [findSpace, { update: { entity: 'Space', id: { $: 'space' }, fields: { [field]: { $: next } } } }],
    returns: { $: next },
  };
}

/** The Space list with one view put at a position among the others, once. */
const PLACED = 'insertAt(without(record.placedViews ?? [], view), index ?? count(record.placedViews ?? []), view)';

const stateFields = {
  icon: { type: 'string', description: 'A glyph; empty clears it.' },
  color: { type: 'string', description: 'A colour; empty clears it.' },
} as const;

export const SPACE_OPERATIONS: Record<string, OperationDefinition> = {
  // ── Task states ────────────────────────────────────────────────────────────────────────────

  createTaskState: {
    description:
      'Name a state this community’s work moves through, refused when the space already has one by that name. The space’s own board, when it has one, gains a column for it.',
    params: {
      space: {
        type: 'string',
        description: 'The space record’s id; absent, the one space the dataset holds.',
      },
      name: { type: 'string', required: true, description: 'What the state is called.' },
      semantic: { type: 'string', description: `What it counts as, one of ${TASK_SEMANTICS}; open when not given.` },
      ...stateFields,
    },
    errors: { ...SLUG_ERRORS, notASemantic: 'That is not something a state can count as.' },
    steps: [
      { check: { condition: { $: `!semantic || semantic in ${TASK_SEMANTICS}` }, error: 'notASemantic' } },
      // The slug is the name's, always: what a task stores is not a thing to choose separately.
      ...uniqueSlug('TaskState', NAME_SLUG),
      {
        create: {
          as: 'made',
          entity: 'TaskState',
          identity: ['slug'],
          fields: {
            name: { $: 'trim(name)' },
            slug: { $: NAME_SLUG },
            semantic: { $: "semantic ?? 'open'" },
            color: { $: 'color' },
            icon: { $: 'icon' },
          },
        },
      },
      /*
        The space's own board — the one whose job is to show all the work — gains a column for the
        state in the same act, so it never lags the vocabulary. Boards people made are left alone:
        theirs offer the column from Unplaced when work in the state turns up there. The states go
        in the community's order (`Space.taskStates`), then any it has not placed, withdrawn ones
        left out, and the new one last.
      */
      {
        find: {
          as: 'marks',
          entity: 'SpaceLandmark',
          where: { name: 'board' },
          order: { createdAt: 'desc' },
          limit: 1,
        },
      },
      { find: { as: 'spaces', entity: 'Space' } },
      { find: { as: 'known', entity: 'TaskState' } },
      {
        call: {
          operation: 'core.addStateColumn',
          args: {
            board: { $: 'first(marks).node' },
            slug: { $: 'made.slug' },
            name: { $: 'made.name' },
            states: { $: BOARD_STATES },
          },
        },
        when: { $: 'count(marks) > 0' },
      },
    ],
    returns: { $: 'made' },
  },
  updateTaskState: {
    description:
      'Change a state the community has — its name, glyph, colour, what it counts as, and what moving into it asks for. The slug stays: it is what every task stores. Only whoever administers the space may change what moving into it asks for.',
    params: {
      slug: { type: 'string', required: true, description: 'The state’s slug.' },
      name: { type: 'string', description: 'A new name; empty or absent keeps the old one.' },
      ...stateFields,
      semantic: {
        type: 'string',
        description: `What it counts as, one of ${TASK_SEMANTICS}; anything else is ignored.`,
      },
      approvals: { type: 'number', description: 'How many must agree to a move into it.' },
      approverKind: {
        type: 'string',
        description: 'The involvement kind whose holders’ approval counts; empty for anybody’s.',
      },
      evidence: { type: 'json', description: 'What must be there first, as the state stores it; empty clears it.' },
    },
    errors: { unknownState: 'This space has no state by that slug.', ...ADMIN_ONLY },
    steps: [
      ...bySlug('TaskState', 'unknownState'),
      ...adminOnly(CHANGES_AGREEMENT),
      editBySlug('TaskState', {
        icon: { $: 'icon' },
        color: { $: 'color' },
        approvals: { $: 'approvals' },
        approverKind: { $: 'approverKind' },
        evidence: { $: 'evidence' },
      }),
      { ...editBySlug('TaskState', { name: { $: 'trim(name)' } }), when: { $: "trim(name ?? '') != ''" } },
      { ...editBySlug('TaskState', { semantic: { $: 'semantic' } }), when: { $: `semantic in ${TASK_SEMANTICS}` } },
    ],
  },
  addTaskStateEvidence: {
    description:
      'Add one requirement to what a state asks to be there before work moves into it. Only whoever administers the space may.',
    params: {
      slug: { type: 'string', required: true, description: 'The state’s slug.' },
      requirement: {
        type: 'object',
        required: true,
        description: 'One requirement as the state stores it: { entity, where?, via?, min? }.',
      },
    },
    errors: { unknownState: 'This space has no state by that slug.', ...ADMIN_ONLY },
    steps: [
      ...bySlug('TaskState', 'unknownState'),
      ...adminOnly(),
      ...onNamed((id) => [
        {
          update: {
            entity: 'TaskState',
            id: { $: id },
            fields: { evidence: { $: `concat(${id}.evidence, [requirement])` } },
          },
        },
      ]),
    ],
  },
  removeTaskStateEvidence: {
    description:
      'Take one requirement, by its position, out of what a state asks to be there first. Only whoever administers the space may.',
    params: {
      slug: { type: 'string', required: true, description: 'The state’s slug.' },
      index: { type: 'number', required: true, description: 'Its position in the list, from 0.' },
    },
    errors: { unknownState: 'This space has no state by that slug.', ...ADMIN_ONLY },
    steps: [
      ...bySlug('TaskState', 'unknownState'),
      ...adminOnly(),
      ...onNamed((id) => {
        const kept = `concat(slice(${id}.evidence, 0, index), slice(${id}.evidence, index + 1))`;
        // None left is no requirement at all, stored as nothing rather than as an empty list.
        return [
          {
            update: {
              entity: 'TaskState',
              id: { $: id },
              fields: { evidence: { $: `count(${kept}) > 0 ? ${kept} : ''` } },
            },
          },
        ];
      }),
    ],
  },
  setTaskStateRetired: {
    description: 'Withdraw a state from use, or bring it back, leaving the work in it as it is.',
    params: retireParams('state'),
    errors: { unknownState: 'This space has no state by that slug.' },
    steps: [...bySlug('TaskState', 'unknownState'), editBySlug('TaskState', { retired: { $: 'retired' } })],
  },
  reorderTaskStates: {
    description: 'Set the order the community reads its states in, by slug. A slug with no record is left out.',
    params: {
      space: spaceParam,
      slugs: { type: 'list', required: true, description: 'The states’ slugs, in the order wanted.' },
    },
    steps: [
      { find: { as: 'states', entity: 'TaskState' } },
      {
        setRelation: {
          entity: 'Space',
          id: { $: 'space' },
          relation: 'taskStates',
          targets: { $: 'distinct(slugs.map(s, states.find(t, t.slug == s)).filter(t, t).map(t, t.id))' },
        },
      },
    ],
    returns: { $: 'distinct(slugs.map(s, states.find(t, t.slug == s)).filter(t, t).map(t, t.id))' },
  },

  // ── Reactions, kinds of connection, kinds of involvement ──────────────────────────────────

  createSignalType: {
    description:
      'Name a kind of reaction members can give. A toggle runs 0 to 1 and a vote −1 to 1 whatever is asked, and each mode is read as one number its own way unless told otherwise.',
    params: {
      name: { type: 'string', required: true, description: 'What the reaction is called.' },
      slug: slugParam,
      description: { type: 'string' },
      icon: { type: 'string' },
      iconSecondary: { type: 'string', description: 'The glyph for the other end of a vote or a range.' },
      mode: { type: 'string', description: 'toggle, vote, rating or slider.' },
      rangeMin: { type: 'number' },
      rangeMax: { type: 'number' },
      step: { type: 'number' },
      aggregate: { type: 'string', description: 'count, mean, sum or median; the mode’s own when not given.' },
      semantic: { type: 'string' },
      allowChange: { type: 'boolean' },
    },
    errors: SLUG_ERRORS,
    steps: [
      ...uniqueSlug('SignalType'),
      {
        create: {
          as: 'made',
          entity: 'SignalType',
          identity: ['slug'],
          fields: {
            name: { $: 'trim(name)' },
            slug: { $: SLUG },
            description: { $: 'description' },
            icon: { $: 'icon' },
            iconSecondary: { $: 'iconSecondary' },
            mode: { $: 'mode' },
            rangeMin: { $: "mode == 'toggle' ? 0 : mode == 'vote' ? -1 : rangeMin" },
            rangeMax: { $: "mode == 'toggle' || mode == 'vote' ? 1 : rangeMax" },
            step: { $: 'step' },
            /*
              The manifest's default, count, is right for one mode in four: a rating counted is a
              number of voters where the stars say a score, and a vote counted reports three for and
              three against as six.
            */
            aggregate: {
              $: "aggregate ?? (mode == 'vote' ? 'sum' : mode == 'rating' || mode == 'slider' ? 'mean' : null)",
            },
            semantic: { $: 'semantic' },
            allowChange: { $: 'allowChange' },
          },
        },
      },
    ],
    returns: { $: 'made' },
  },
  /*
    Retiring, never deleting, a kind of reaction. A reaction names its kind by record id, and every
    template finds the kind by slug, so a deleted kind leaves every reaction given with it naming
    nothing, counted by nothing; one made again with the same slug brings the id back but not what it
    meant, so its old rows are read by a kind that may no longer mean what they were given as; and
    sweeping up the reactions with it is one person removing everybody's, past undoing, and never
    complete while a peer is offline. Retired, a kind stops being offered, still resolves by slug so
    counts keep working, and brought back restores every reaction as it was, since none was removed.
  */
  setSignalTypeRetired: {
    description:
      'Withdraw a kind of reaction from use, or bring it back. Nothing anybody gave is touched: retired, it is no longer offered, and every reaction given with it still counts.',
    params: retireParams('reaction'),
    errors: { unknownType: 'This space has no reaction by that slug.' },
    steps: [...bySlug('SignalType', 'unknownType'), editBySlug('SignalType', { retired: { $: 'retired' } })],
  },
  createRelationshipType: {
    description: 'Name a kind of connection between two records, refused when the space already has one by that name.',
    params: {
      name: { type: 'string', required: true, description: 'What the connection is called.' },
      slug: slugParam,
      description: { type: 'string' },
      icon: { type: 'string' },
      color: { type: 'string' },
      inverseName: { type: 'string', description: 'What it is called read from the other end.' },
      directed: { type: 'boolean' },
    },
    errors: SLUG_ERRORS,
    steps: [
      ...uniqueSlug('RelationshipType'),
      {
        create: {
          as: 'made',
          entity: 'RelationshipType',
          identity: ['slug'],
          fields: {
            name: { $: 'trim(name)' },
            slug: { $: SLUG },
            description: { $: 'description' },
            icon: { $: 'icon' },
            color: { $: 'color' },
            inverseName: { $: 'inverseName' },
            directed: { $: 'directed' },
          },
        },
      },
    ],
    returns: { $: 'made' },
  },
  createInvolvementType: {
    description:
      'Name a kind of part somebody can have in a record — “Shepherd”, “Second pair of eyes” — refused when the space already has one by that name. Whether it is somebody’s own answer is fixed here.',
    params: {
      name: { type: 'string', required: true, description: 'What the part is called.' },
      semantic: {
        type: 'string',
        description: `What it means, one of ${INVOLVEMENT_SEMANTICS}; responsible otherwise.`,
      },
      reflexive: {
        type: 'boolean',
        description: 'An answer only its own agent gives, rather than something said about them.',
      },
      appliesTo: { type: 'list', description: 'The entity names it is offered on; empty or absent for all.' },
      ...stateFields,
    },
    errors: SLUG_ERRORS,
    steps: [
      ...uniqueSlug('InvolvementType', NAME_SLUG),
      {
        create: {
          as: 'made',
          entity: 'InvolvementType',
          identity: ['slug'],
          fields: {
            name: { $: 'trim(name)' },
            slug: { $: NAME_SLUG },
            semantic: { $: `semantic in ${INVOLVEMENT_SEMANTICS} ? semantic : 'responsible'` },
            reflexive: { $: 'reflexive == true' },
            appliesTo: { $: 'appliesTo' },
            icon: { $: 'icon' },
            color: { $: 'color' },
          },
        },
      },
    ],
    returns: { $: 'made' },
  },
  updateInvolvementType: {
    description:
      'Change a kind of involvement — its name, glyph, colour, meaning and where it is offered. The slug stays, and so does whether it is an answer.',
    params: {
      slug: { type: 'string', required: true, description: 'The kind’s slug.' },
      name: { type: 'string', description: 'A new name; empty or absent keeps the old one.' },
      ...stateFields,
      semantic: { type: 'string', description: `One of ${INVOLVEMENT_SEMANTICS}; anything else is ignored.` },
      appliesTo: { type: 'list', description: 'The entity names it is offered on; empty or absent for all.' },
    },
    errors: { unknownKind: 'This space has no kind of involvement by that slug.' },
    steps: [
      ...bySlug('InvolvementType', 'unknownKind'),
      editBySlug('InvolvementType', { icon: { $: 'icon' }, color: { $: 'color' }, appliesTo: { $: 'appliesTo' } }),
      { ...editBySlug('InvolvementType', { name: { $: 'trim(name)' } }), when: { $: "trim(name ?? '') != ''" } },
      {
        ...editBySlug('InvolvementType', { semantic: { $: 'semantic' } }),
        when: { $: `semantic in ${INVOLVEMENT_SEMANTICS}` },
      },
    ],
  },
  setInvolvementTypeRetired: {
    description:
      'Withdraw a kind of involvement from use, or bring it back, leaving everybody already holding it as they are.',
    params: retireParams('kind'),
    errors: { unknownKind: 'This space has no kind of involvement by that slug.' },
    steps: [...bySlug('InvolvementType', 'unknownKind'), editBySlug('InvolvementType', { retired: { $: 'retired' } })],
  },

  // ── What an agent keeps privately, in their own dataset ───────────────────────────────────

  markRead: {
    description: 'Say the invoker has read a record as of now: one marker per record, moved forward.',
    params: {
      node: { type: 'string', required: true, description: 'The record read.' },
      space: uuidParam,
    },
    /*
      Found by its node within its space, so a host that holds a space's markers — which is what a
      host shows — can say which marker moves without asking the backend, and draw the move at once.
    */
    ...upsertOne(
      'ReadMarker',
      { nodeId: { $: 'node' }, spaceUuid: { $: 'space' } },
      // ISO-8601 UTC, whose text order is time order: the marker is compared with createdAt as text.
      { lastReadAt: { $: 'invokedAt' } },
    ),
  },
  setAgentMuted: {
    description:
      'Mute an account for the invoker everywhere, or unmute it: one record per account while muted, none after.',
    params: {
      did: { type: 'string', required: true, description: 'The account.' },
      muted: { type: 'boolean', required: true, description: 'The state wanted.' },
      description: { type: 'string', description: 'Why, for the invoker’s own list.' },
    },
    steps: [
      { find: { as: 'rows', entity: 'MutedAgent', where: { did: { $: 'did' } }, order: { createdAt: 'asc' } } },
      {
        create: { entity: 'MutedAgent', fields: { did: { $: 'did' }, description: { $: 'description' } } },
        when: { $: 'muted && count(rows) == 0' },
      },
      {
        forEach: {
          in: { $: 'muted ? slice(rows, 1) : rows' },
          as: 'row',
          steps: [{ delete: { entity: 'MutedAgent', id: { $: 'row' } } }],
        },
      },
    ],
  },
  setSpaceTemplateOverride: preference(
    'Choose the template the invoker sees in one space, over the space’s default.',
    {
      template: { type: 'string', required: true, description: 'A template id, or the value that follows the space.' },
    },
    { templateId: { $: 'template' } },
  ),
  setSpaceThemeOverride: preference(
    'Choose the theme the invoker sees in one space, over the space’s default.',
    { theme: { type: 'string', required: true, description: 'A theme id, or the value that follows the space.' } },
    { themeId: { $: 'theme' } },
  ),
  setViewVisible: preference(
    'Show or hide one of a space’s sections for the invoker only.',
    {
      view: { type: 'string', required: true, description: 'The view id.' },
      visible: { type: 'boolean', required: true, description: 'The state wanted.' },
    },
    { hiddenViews: { $: toggled('(first(rows).hiddenViews ?? [])', 'view', '!visible') } },
  ),
  setModuleVisible: preference(
    'Show or hide a module for the invoker only, in one space.',
    {
      module: { type: 'string', required: true, description: 'The module id.' },
      visible: { type: 'boolean', required: true, description: 'The state wanted.' },
    },
    { mutedModules: { $: toggled('(first(rows).mutedModules ?? [])', 'module', '!visible') } },
  ),
  setMyModuleSetting: preference(
    'Write, or withdraw, the invoker’s own answer to one setting in one space.',
    {
      group: { type: 'string', required: true, description: 'The module or capability the setting belongs to.' },
      key: { type: 'string', required: true, description: 'The setting.' },
      value: { type: 'json', description: 'The answer; absent withdraws it, so the level has no opinion again.' },
    },
    { moduleSettings: { $: settingWritten('first(rows).moduleSettings') } },
  ),

  // ── The space's settings ──────────────────────────────────────────────────────────────────

  setModuleEnabled: {
    description: 'Turn a module on or off for the whole space.',
    params: {
      space: spaceParam,
      module: { type: 'string', required: true, description: 'The module id.' },
      on: { type: 'boolean', required: true, description: 'The state wanted.' },
      fallback: fallbackParam,
    },
    ...spaceList('enabledModules', toggled(`(${decided('enabledModules')})`, 'module', 'on')),
  },
  setViewEnabled: {
    description:
      'Add a section to the space, at the end, or take it out — for every member. Sections this host does not know stay where they are.',
    params: {
      space: spaceParam,
      view: { type: 'string', required: true, description: 'The view id.' },
      on: { type: 'boolean', required: true, description: 'The state wanted.' },
      fallback: fallbackParam,
    },
    ...spaceList('enabledViews', toggled(`(${decided('enabledViews')})`, 'view', 'on')),
  },
  reorderViews: {
    description: 'Put the space’s sections in a new order. Only reorders: a section not already on is left off.',
    params: {
      space: spaceParam,
      order: { type: 'list', required: true, description: 'The section ids, in the order wanted.' },
      fallback: fallbackParam,
    },
    ...spaceList('enabledViews', `order.filter(v, v in (${decided('enabledViews')}))`),
  },
  setSlotView: {
    description:
      'Choose the view a view slot shows in this space when a reader has chosen none, for every member; an empty view goes back to the template’s own.',
    params: {
      space: spaceParam,
      slot: {
        type: 'string',
        required: true,
        description: 'The slot’s id, or `<slot>:<Entity>[:<kind>]` for a slot that takes any record.',
      },
      view: { type: 'string', required: true, description: 'The view’s id; empty clears the choice.' },
    },
    // Two choices before the first has landed: the second is what the space keeps.
    serial: { $: "'slot view ' + space + ' ' + slot" },
    ...spaceList(
      'slotViews',
      'view ? put(record.slotViews ?? {}, slot, view) : pick(record.slotViews ?? {}, without(keys(record.slotViews ?? {}), slot))',
    ),
  },
  setSpaceCalendar: {
    description:
      'Keep a calendar in this space under its id, replacing the one kept there; no calendar removes it. Templates read the space’s calendars as spaceSettings.currentSpace.calendars.',
    params: {
      space: spaceParam,
      id: { type: 'string', required: true, description: 'The calendar’s id: what a template names it by.' },
      calendar: {
        type: 'object',
        description:
          'The calendar document (format, id, name, epoch, units, …). Absent: remove the calendar kept under id.',
      },
    },
    // Two edits before the first has landed: the second is what the space keeps.
    serial: { $: "'calendar ' + space + ' ' + id" },
    ...spaceList(
      'calendars',
      'calendar ? put(record.calendars ?? {}, id, calendar) : pick(record.calendars ?? {}, without(keys(record.calendars ?? {}), id))',
    ),
  },
  placeView: {
    description:
      'Put a view in the space’s Space list at a position, or move it there if it is already listed — for every member. Without a position it goes last.',
    params: {
      space: spaceParam,
      view: { type: 'string', required: true, description: 'The view’s row: `<slot id>|<view id>`.' },
      index: { type: 'number', description: 'Its position among the other listed views, from 0.' },
    },
    errors: { notAView: 'That is not a view of a slot.' },
    // Two drops before the first has landed: the second is what the space keeps.
    serial: { $: "'placed views ' + space" },
    steps: [
      { check: { condition: { $: "count(split(view, '|')) == 2" }, error: 'notAView' } },
      ...spaceList('placedViews', PLACED).steps,
    ],
    returns: { $: PLACED },
  },
  removePlacedView: {
    description: 'Take a view out of the space’s Space list, for every member. The view itself stays.',
    params: {
      space: spaceParam,
      view: { type: 'string', required: true, description: 'The view’s row: `<slot id>|<view id>`.' },
    },
    serial: { $: "'placed views ' + space" },
    ...spaceList('placedViews', 'without(record.placedViews ?? [], view)'),
  },
  noteSpaceBundle: {
    description:
      'Record that the space was set up for an app or kit, by its bundle id: what its Social DNA lists as its own. Once each.',
    params: {
      space: spaceParam,
      bundle: { type: 'string', required: true, description: 'The bundle’s id.' },
    },
    serial: { $: "'bundles ' + space" },
    ...spaceList(
      'bundles',
      '(bundle in (record.bundles ?? [])) ? record.bundles : concat(record.bundles ?? [], [bundle])',
    ),
  },
  setWorkflowArchived: {
    description: 'Put a workflow away, or bring it back: the records in it still show and can still finish.',
    params: {
      space: spaceParam,
      workflow: { type: 'string', required: true, description: 'The workflow’s name.' },
      archived: { type: 'boolean', required: true, description: 'The state wanted.' },
    },
    ...spaceList('archivedWorkflows', toggled('(record.archivedWorkflows ?? [])', 'workflow', 'archived')),
  },
  setSpaceDefaultTemplate: {
    description: 'Choose the template members see when they open the space.',
    params: {
      space: spaceParam,
      template: {
        type: 'string',
        required: true,
        description: 'The template’s id, as the host lists it; empty leaves the choice to each member’s own default.',
      },
    },
    // Two presses before the first has landed: the second is what the space keeps.
    serial: { $: "'default template ' + space" },
    steps: [{ update: { entity: 'Space', id: { $: 'space' }, fields: { defaultTemplateId: { $: 'template' } } } }],
  },
  setSpaceDefaultTheme: {
    description: 'Choose the theme members see when they open the space.',
    params: {
      space: spaceParam,
      theme: {
        type: 'string',
        required: true,
        description: 'The theme’s id, as the host lists it; empty leaves the choice to each member’s own default.',
      },
    },
    serial: { $: "'default theme ' + space" },
    steps: [{ update: { entity: 'Space', id: { $: 'space' }, fields: { defaultThemeId: { $: 'theme' } } } }],
  },
  setSpaceImage: {
    description: 'Set the space’s avatar or its cover image, or take it away.',
    params: {
      space: spaceParam,
      field: { type: 'string', required: true, description: 'avatar or coverImage.' },
      image: {
        type: 'json',
        description:
          'The picture as the record stores a file — what the host made of the one the person chose; absent takes it away.',
      },
    },
    errors: { notAnImageField: 'A space has an avatar and a cover image, and nothing else to put a picture in.' },
    serial: { $: "'image ' + space + ' ' + field" },
    steps: [
      { check: { condition: { $: "field in ['avatar', 'coverImage']" }, error: 'notAnImageField' } },
      // '' is the clear: an absent field in an update is left as it was.
      {
        update: { entity: 'Space', id: { $: 'space' }, fields: { avatar: { $: "image ?? ''" } } },
        when: { $: "field == 'avatar'" },
      },
      {
        update: { entity: 'Space', id: { $: 'space' }, fields: { coverImage: { $: "image ?? ''" } } },
        when: { $: "field == 'coverImage'" },
      },
    ],
  },
  setSpaceHue: {
    description:
      'Choose the hue the space’s generated tile and cover are drawn in, or take it away so they are drawn in the hue its id gives.',
    params: {
      space: spaceParam,
      hue: { type: 'number', description: 'A hue, 0 to 359; absent takes it away.' },
    },
    errors: { notAHue: 'A hue is a whole number of degrees from 0 to 359.' },
    serial: { $: "'hue ' + space" },
    steps: [
      // An absent param reads as absent, not null: `?? null` makes the two one.
      {
        check: {
          condition: { $: `${NO_HUE} || (hue >= 0 && hue < 360 && hue == round(hue))` },
          error: 'notAHue',
        },
      },
      { update: { entity: 'Space', id: { $: 'space' }, fields: { hue: { $: 'hue' } } }, when: { $: `!(${NO_HUE})` } },
      { update: { entity: 'Space', id: { $: 'space' }, unset: ['hue'] }, when: { $: NO_HUE } },
    ],
  },
  setSpaceModuleSetting: {
    description: 'Write, or withdraw, the community’s answer to one setting.',
    params: {
      space: spaceParam,
      group: { type: 'string', required: true, description: 'The module or capability the setting belongs to.' },
      key: { type: 'string', required: true, description: 'The setting.' },
      value: { type: 'json', description: 'The answer; absent withdraws it, so the level has no opinion again.' },
    },
    ...spaceList('moduleSettings', settingWritten('record.moduleSettings')),
  },
  setCollectionInterpretation: {
    description:
      'Change what one collection is interpreted for, for everyone in it: whether as it grows, and one model, or several at once, in or out of what it looks for. The space’s own collection only whoever administers the space may change.',
    params: {
      collection: { type: 'string', required: true, description: 'The collection.' },
      autoExtract: { type: 'boolean', description: 'Interpreted as it grows, or not; absent leaves it.' },
      entity: { type: 'string', description: 'A model to add or remove; absent leaves the list.' },
      entities: {
        type: 'list',
        description: 'Several models to add or remove in one write, as `on` says; absent leaves the list.',
      },
      on: { type: 'boolean', description: 'Whether the model, or each of the models, is wanted.' },
      fallback: { type: 'list', description: 'What the collection looks for while it holds no list of its own.' },
    },
    errors: ADMIN_ONLY_INTERPRETING,
    // Each press writes the whole list, worked out from the record: two chips pressed before the first write landed would both start from the same list, and the second would put the first back.
    serial: { $: "'collection interpretation ' + collection" },
    steps: [
      { find: { as: 'record', entity: 'CollectionBlock', where: { id: { $: 'collection' } }, one: true } },
      // The space's own collection is the whole community's: only whoever administers the space may change it.
      { find: { as: 'owners', entity: 'Space' } },
      ...adminOnly('owners.exists(o, o.root == collection)'),
      {
        update: { entity: 'CollectionBlock', id: { $: 'collection' }, fields: { autoExtract: { $: 'autoExtract' } } },
        when: { $: 'autoExtract == true || autoExtract == false' },
      },
      {
        update: {
          entity: 'CollectionBlock',
          id: { $: 'collection' },
          fields: {
            extractionTargets: { $: toggled('(record.extractionTargets ?? fallback ?? [])', 'entity', 'on == true') },
          },
        },
        when: { $: 'entity' },
      },
      {
        update: {
          entity: 'CollectionBlock',
          id: { $: 'collection' },
          fields: { extractionTargets: { $: GROUP_TARGETS } },
        },
        when: { $: 'entities' },
      },
    ],
  },
  setSpaceInterpretation: {
    description:
      'Change what a new conversation in the space starts out interpreted for: whether as it grows, and one model in or out of what it looks for. A conversation already under way keeps its own. Only whoever administers the space may change whether.',
    params: {
      space: spaceParam,
      autoInterpret: { type: 'boolean', description: 'Interpreted as it grows, or not; absent leaves it.' },
      entity: { type: 'string', description: 'A model to add or remove; absent leaves the list.' },
      on: { type: 'boolean', description: 'Whether the model is wanted.' },
      fallback: { type: 'list', description: 'What the space looks for while it holds no list of its own.' },
    },
    errors: ADMIN_ONLY_INTERPRETING,
    // Each switch writes the whole list, worked out from the one before: two quick switches, one after the other.
    serial: { $: "'interpretation ' + space" },
    steps: [
      findSpace,
      ...adminOnly(GIVES_AUTO_INTERPRET),
      {
        update: { entity: 'Space', id: { $: 'space' }, fields: { autoInterpret: { $: 'autoInterpret' } } },
        when: { $: GIVES_AUTO_INTERPRET },
      },
      {
        update: { entity: 'Space', id: { $: 'space' }, fields: { extractionTargets: { $: SPACE_TARGETS } } },
        when: { $: 'entity' },
      },
    ],
    // What the space holds now, for the host to show where nothing follows the record live.
    returns: {
      $: `{ autoInterpret: ${GIVES_AUTO_INTERPRET} ? autoInterpret : record.autoInterpret, extractionTargets: entity ? ${SPACE_TARGETS} : record.extractionTargets }`,
    },
  },
  setThreadMode: {
    description:
      'Say how deep conversations in the space may go: fractal, a reply to a reply to anything, or flat, one level. Nothing stored changes: threads already deeper stay drawn as they are.',
    params: {
      space: spaceParam,
      mode: { type: 'string', required: true, description: 'fractal or flat.' },
    },
    errors: { notAMode: 'A conversation here is either flat or fractal.' },
    steps: [
      { check: { condition: { $: "mode in ['flat', 'fractal']" }, error: 'notAMode' } },
      { update: { entity: 'Space', id: { $: 'space' }, fields: { threadMode: { $: 'mode' } } } },
    ],
  },
  setTaskWorkflowRule: {
    description:
      'Say which moves between task states the space allows: any, only to the next state, or to the next and back. Only whoever administers the space may.',
    params: {
      space: spaceParam,
      rule: { type: 'string', description: "'' for any move, 'next', or 'next-and-back'." },
    },
    errors: { ...ADMIN_ONLY, notARule: 'That is not a rule moves between states can follow.' },
    steps: [
      ...adminOnly(),
      { check: { condition: { $: "(rule ?? '') in ['', 'next', 'next-and-back']" }, error: 'notARule' } },
      // '' is the clear: any move.
      { update: { entity: 'Space', id: { $: 'space' }, fields: { taskWorkflowRule: { $: "rule ?? ''" } } } },
    ],
  },
  createSpace: {
    description:
      'Make a space’s own record in a new dataset, with its place, and the one collection everything top-level in it hangs off — so no space is ever without it.',
    params: {
      fields: {
        type: 'object',
        required: true,
        description:
          'The space’s record: { uuid, name, description?, discovery?, … }, with any settings it starts with.',
      },
      location: {
        type: 'object',
        description: '{ latitude, longitude, name?, city?, country?, countryCode? }, for where it is.',
      },
      input: {
        type: 'boolean',
        description:
          'Whether the messages typed outside calls are interpreted as they grow; what the space starts new conversations with when not given.',
      },
    },
    steps: [
      { create: { as: 'made', entity: 'Space', fields: { $: 'fields' } } },
      {
        create: {
          as: 'place',
          entity: 'LocationBlock',
          fields: {
            latitude: { $: 'location.latitude' },
            longitude: { $: 'location.longitude' },
            name: { $: 'location.name' },
            city: { $: 'location.city' },
            country: { $: 'location.country' },
            countryCode: { $: 'location.countryCode' },
          },
        },
        when: { $: 'location' },
      },
      {
        update: { entity: 'Space', id: { $: 'made.id' }, fields: { location: { $: 'place.id' } } },
        when: { $: 'location' },
      },
      {
        create: {
          as: 'root',
          entity: 'CollectionBlock',
          /*
            A feed: every member adds to it, so no one member's editor may reconcile it, and a
            response to anything in it lives in it too. Interpreted as the space starts any new
            conversation, unless told otherwise.
          */
          fields: {
            kind: 'channel',
            mode: 'feed',
            autoExtract: { $: 'input ?? fields.autoInterpret ?? true' },
            extractionTargets: { $: `fields.extractionTargets ?? ${listOf(LEGACY_INTERPRETATION_TARGETS)}` },
          },
        },
      },
      { update: { entity: 'Space', id: { $: 'made.id' }, fields: { root: { $: 'root.id' } } } },
    ],
    returns: { $: '{ space: made.id, root: root.id }' },
  },
  updateSpaceMeta: {
    description:
      'Change what a space is called and says about itself, whether it is listed, and where it is — a new place replaces the old, and none takes it away.',
    params: {
      space: spaceParam,
      name: { type: 'string' },
      description: { type: 'string' },
      discovery: { type: 'string', description: 'listed or hidden.' },
      location: {
        type: 'object',
        description: '{ latitude, longitude, name?, city?, country?, countryCode? }, to set the place.',
      },
      clearLocation: { type: 'boolean', description: 'Take the place away.' },
    },
    steps: [
      findSpace,
      {
        update: {
          entity: 'Space',
          id: { $: 'space' },
          fields: { name: { $: 'name' }, description: { $: 'description' }, discovery: { $: 'discovery' } },
        },
      },
      // The space's own place only, never every place in the space: an event has one too.
      {
        delete: { entity: 'LocationBlock', id: { $: 'record.location' } },
        when: { $: '(location || clearLocation) && record.location' },
      },
      {
        create: {
          as: 'place',
          entity: 'LocationBlock',
          fields: {
            latitude: { $: 'location.latitude' },
            longitude: { $: 'location.longitude' },
            name: { $: 'location.name' },
            city: { $: 'location.city' },
            country: { $: 'location.country' },
            countryCode: { $: 'location.countryCode' },
          },
        },
        when: { $: 'location' },
      },
      {
        update: { entity: 'Space', id: { $: 'space' }, fields: { location: { $: 'place.id' } } },
        when: { $: 'location' },
      },
    ],
  },
};

/** An operation on the invoker's one preference record for a space, in their own dataset. */
function preference(
  description: string,
  params: Record<string, OperationParam>,
  fields: Record<string, { $: string }>,
): OperationDefinition {
  const { steps, returns } = upsertOne('SpacePreference', { spaceUuid: { $: 'space' } }, fields);
  return { description, params: { space: uuidParam, ...params }, steps, returns };
}
