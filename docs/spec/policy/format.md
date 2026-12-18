# Policy: format

A policy is a JSON document:

```json
{
  "format": 1,
  "permissions": [
    { "action": "*.create", "by": ["member"], "except": [{ "role": "muted" }] },
    { "action": "*.delete", "by": ["author", { "role": "moderator" }] },
    { "action": "Task.edit", "by": ["member"], "when": { "change": { "only": ["status"] } } },
    { "action": "*.*.propose", "by": ["member"] },
    { "action": "review.done.propose", "by": [{ "role": "reviewer" }] },
    { "action": "Policy.edit", "by": [{ "role": "admin" }] },
    { "action": "Bundle.install", "by": [{ "role": "admin" }] }
  ]
}
```

| Key           | Value                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------- |
| `format`      | REQUIRED. The format the policy is written in: `1` in this version.                            |
| `permissions` | REQUIRED. A list of [permissions](#permissions). Nothing is allowed that no permission allows. |
| `frozen`      | `true`: nobody may change this policy again ([Governance](#governance-actions)).               |

## Permissions

| Key      | Value                                                                                        |
| -------- | -------------------------------------------------------------------------------------------- |
| `action` | REQUIRED. The [action](#actions) the permission allows.                                      |
| `by`     | REQUIRED. The [actors](#actors) it reaches: a non-empty list.                                |
| `except` | Actors it does not reach, even where `by` does. A mute is `"except": [{ "role": "muted" }]`. |
| `when`   | A [condition](#conditions) the write must meet.                                              |

Every permission only allows. There are no deny rules, and no order between permissions: any one
permission allowing a write is enough ([Judgement](judgement.md)).

> **Why only allow.** Allowing and denying together need an order between them, and that order is
> where a rulebook stops being readable. Taking a mute out of the permissions it narrows, with
> `except`, says the same without one.

## Actions

An action is a kind of write to records of one type, named by the [record type](../records/record-types.md)
and the [write](../records/writes.md):

| Action       | Is                                                    |
| ------------ | ----------------------------------------------------- |
| `T.create`   | creating a record of type `T`                         |
| `T.edit`     | updating a record of `T`                              |
| `T.delete`   | deleting a record of `T`                              |
| `T.r.add`    | adding members to relation `r` of a record of `T`     |
| `T.r.remove` | removing members from relation `r` of a record of `T` |

Setting a relation's members is a remove of those it drops and an add of those it gains, and needs
both actions where it does both. A to-one relation is written by an edit.

A [workflow](../workflows/definition.md) has actions too, named by the workflow's `name` and, for a
move, the name of the state the move asks for:

| Action        | Is                                                                                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `F.start`     | putting a record into workflow `F` ([Entering a workflow](../workflows/moves.md#entering-a-workflow))                                                                   |
| `F.s.propose` | the first ask for a record in `F` to move into state `s`                                                                                                                |
| `F.s.vote`    | a later ask for that move, by somebody other than those who asked already: agreeing with it                                                                             |
| `F.complete`  | completing a record's run through `F`: the ask that agrees a move into a final state calling an operation ([Moves: completing](../workflows/moves.md#completing-a-run)) |

A move is named by the state it enters, not by the state it leaves: what a move takes belongs to the
state entered ([Definition](../workflows/definition.md#states)), so a rule about who may ask a record
into `done` holds whichever state it comes from. Asking and agreeing are one call
([Moves](../workflows/moves.md#asking-for-a-move)), and which action an ask is depends on whether
somebody else has asked for that move already. Withdrawing your own ask is not an action: it takes
back what you wrote.

The record a flow action is on is the record going through the workflow: `author` is the person
who created it, and a `record` condition reads its fields.

Setting a dataset up for an app ([Apps as data](../../architecture/apps-as-data.md)) is the action `Bundle.install`, and
taking an app's pieces back out of it is `Bundle.uninstall`.

Every write to a `Policy` record (create, edit or delete) is the one action `Policy.edit`: a new
version is how a policy changes, and removing one changes which version is in force. Every write to a
`Wiring` record — which of the dataset's roles fill an app's slots
([Apps as data](../../architecture/apps-as-data.md#slots)) — is likewise the one action `Wiring.edit`.

### Wildcards

| Wildcard                         | Covers                                        |
| -------------------------------- | --------------------------------------------- |
| `*`                              | every action                                  |
| `*.create`, `*.edit`, `*.delete` | that write, to records of every type          |
| `*.*.add`, `*.*.remove`          | that write, to every relation of every type   |
| `*.start`, `*.complete`          | that action, in every workflow                |
| `*.*.propose`, `*.*.vote`        | that action, for every move of every workflow |
| `F.*`                            | every action of workflow `F`                  |

`F.*` is a wildcard like the others: where no permission names an action of `F` exactly, it covers
that action beside `*` and `*.start` (and the rest), and any one of them may allow it. To keep a move
to some people only, name it exactly.

**An action named exactly is governed only by the permissions naming it.** Once a policy names
`Task.edit`, no wildcard says anything about editing a task. This is scope, not precedence: every
permission still only allows.

> **Why scope.** A community that writes a rule for tasks means that rule for tasks. If `*.edit` still
> reached them, the specific rule could only ever widen what the general one allowed, never narrow it,
> and the rule they wrote would not say what they meant.

### Governance actions

The governance record types are `Policy`, `Role`, `RoleGrant`, `RoleRevocation` and `Wiring`, and
the governance actions are every action on them, with `Bundle.install` and `Bundle.uninstall`. **No
wildcard reaches a governance action**: who may change the policy, define roles, grant or revoke
them, say which roles fill an app's slots, or change which apps the dataset is set up for is said only
by permissions naming those actions exactly, so a rule opening everything to members cannot hand them
the rules as well.

A governance record type is known by its **class**, not its name: `we://Policy`, `we://Role`,
`we://RoleGrant`, `we://RoleRevocation` and `we://Wiring`. A record type an app brings that happens to
be called `Role`, under a class of its own, is an ordinary type: wildcards reach its actions, and it is
not protected. A request names the class written (`classIri`) wherever the reader knows it; one that
does not is read as the core type of its name. An app brings
record types and workflows whose actions the policy then governs, so setting one up is a change to
what the rules are about.

A policy with `"frozen": true` refuses `Policy.edit` to everybody: it can never be changed again. A
policy that is not frozen MUST let some actor take `Policy.edit`, or it is not valid
([A valid policy](#a-valid-policy)): a policy nobody can change is one a community chose, never one
it fell into.

## Actors

| Actor              | Reaches                                                                             |
| ------------------ | ----------------------------------------------------------------------------------- |
| `"anyone"`         | whoever is writing, member or not                                                   |
| `"member"`         | a member of the dataset                                                             |
| `"author"`         | the person who created the record written to (for a create, the person creating it) |
| `{ "role": slug }` | whoever holds the role named by `slug` ([Roles](judgement.md#roles))                |

## Conditions

`when` narrows a permission to some writes:

| Key           | Holds when                                                                                                                                                                                    |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `record`      | an object of field name to value: the record holds each value, **before** an edit or delete and **after** a create or edit, so an edit cannot move a record out of what the permission covers |
| `change.only` | a list of field names: an edit changes no field outside it                                                                                                                                    |
| `change.not`  | a list of field names: an edit changes none of them                                                                                                                                           |

A value in `record` is text, a number or a boolean, and is equal to the field's value when the two
are the same scalar written either way (a stored `5` meets a condition's `"5"`). A field with no value
meets no condition.

`change` is only for an edit. A permission whose action is not an edit (or `*`) and that has `change`
is not valid. `Bundle.install` and `Bundle.uninstall` are not taken on a record, so a permission naming
either with `record` is not valid.

## A valid policy

A permission is **well formed** when:

- it has no key but `action`, `by`, `except` and `when`;
- its `action` is an action or a wildcard, its `by` is a list of actors, and its `except`, where it has
  one, is a list of actors;
- every role actor is an object with the one key `role`, a non-empty slug;
- its `when`, where it has one, is an object with no key but `record` and `change`; `record` is an object
  whose values are text, numbers or booleans; `change` is an object with no key but `only` and `not`,
  each a list of text;
- it has no `change` unless its action is an edit or `*`, nor `record` when its action is
  `Bundle.install` or `Bundle.uninstall`.

> **Why a key nobody knows is an error.** A condition misspelt is a condition left out, and a permission
> without its condition allows what it was written to limit.

A policy is **valid** when:

- `format` is a whole number from 1 to the format the reader implements;
- `frozen`, where it has one, is `true` or `false`;
- every permission is well formed, and its `by` is not empty;
- it is `frozen`, and no permission names `Policy.edit`; or it is not, and some permission lets some
  actor take `Policy.edit`.

An editor of policies MUST refuse to save a policy that is not valid. Where the dataset's record
types are known, it MUST also refuse an action naming a type or a relation the dataset does not have,
and where its workflows are known, an action naming a workflow or a state it does not have, since
that can only be a typo.

A reader of a stored policy reads what it can, and MUST never allow more for what it cannot:

- A permission that is not well formed is **closed**: it keeps its place in the list and still names its
  action, and allows nobody. No wildcard reaches that action, and another well-formed permission
  naming it still may allow it. A closed wildcard allows nothing, and takes nothing from the others.
- While a policy holds a permission whose `action` is neither an action nor a wildcard, no wildcard in
  it allows anything: what that permission was narrowing cannot be told.
- A policy that is not `frozen`, and that as read lets no actor take `Policy.edit`, is read as letting
  `{ "role": "admin" }` take it, so that somebody can put it right.
- A document that is not a policy at all (no `format`, no `permissions` list) is read as no policy
  ([The policy in force](judgement.md#the-policy-in-force)).

> **Why closed and not left out.** An action no permission names is one the wildcards reach. With `*`
> for members and `Task.delete` for leads, leaving out a `Task.delete` that could not be read would let
> every member delete tasks.

An editor changing one rule of a policy that holds closed permissions MAY save the others as it read
them, with an empty `by`, which reads as closed again. It MUST NOT leave them out unasked.

A reader SHOULD warn about a policy that keeps `Policy.edit` to roles while more people than that may
grant roles: anybody who can grant a role can then make themselves a rule-maker.

---

Implemented by: [`policy.ts`](../../../packages/backend-system/shared/src/policy.ts) (`Policy`,
`Permission`, `actionOf`, `flowActionOf`, `permissionsFor`, `validatePolicy`, `policyWarnings`,
`readPolicy`).
Pinned by: [`policy.test.ts`](../../../packages/backend-system/shared/src/policy.test.ts); the
[policy vectors](conformance.md).
