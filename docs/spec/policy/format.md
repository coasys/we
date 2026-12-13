# Policy: format

A policy is a JSON document:

```json
{
  "format": 1,
  "permissions": [
    { "action": "*.create", "by": ["member"], "except": [{ "role": "muted" }] },
    { "action": "*.delete", "by": ["author", { "role": "moderator" }] },
    { "action": "Task.edit", "by": ["member"], "when": { "change": { "only": ["status"] } } },
    { "action": "Policy.edit", "by": [{ "role": "admin" }] }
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

Every write to a `Policy` record (create, edit or delete) is the one action `Policy.edit`: a new
version is how a policy changes, and removing one changes which version is in force.

### Wildcards

| Wildcard                         | Covers                                      |
| -------------------------------- | ------------------------------------------- |
| `*`                              | every action                                |
| `*.create`, `*.edit`, `*.delete` | that write, to records of every type        |
| `*.*.add`, `*.*.remove`          | that write, to every relation of every type |

**An action named exactly is governed only by the permissions naming it.** Once a policy names
`Task.edit`, no wildcard says anything about editing a task. This is scope, not precedence: every
permission still only allows.

> **Why scope.** A community that writes a rule for tasks means that rule for tasks. If `*.edit` still
> reached them, the specific rule could only ever widen what the general one allowed, never narrow it,
> and the rule they wrote would not say what they meant.

### Governance actions

The governance record types are `Policy`, `Role`, `RoleGrant` and `RoleRevocation`. **No wildcard reaches an action on
them**: who may change the policy, define roles, or grant or revoke them is said only by permissions naming those
actions exactly, so a rule opening everything to members cannot hand them the rules as well.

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
is not valid.

## A valid policy

A policy is **valid** when:

- `format` is a whole number from 1 to the format the reader implements;
- every permission's `action` is an action or a wildcard, and its `by` is a non-empty list of actors;
- every role actor names a role by a non-empty slug;
- no permission has `change` unless its action is an edit or `*`;
- it is `frozen`, and no permission names `Policy.edit`; or it is not, and some permission lets some
  actor take `Policy.edit`.

An editor of policies MUST refuse to save a policy that is not valid. Where the dataset's record
types are known, it MUST also refuse an action naming a type or a relation the dataset does not have,
since that can only be a typo.

A reader of a stored policy reads it leniently: a permission that is not well formed is dropped, and
the rest kept. Dropping a permission can only ever allow less. A document that is not a policy at all
(no `format`, no `permissions` list) is read as no policy ([The policy in force](judgement.md#the-policy-in-force)).

A reader SHOULD warn about a policy that keeps `Policy.edit` to roles while more people than that may
grant roles: anybody who can grant a role can then make themselves a rule-maker.

---

Implemented by: [`policy.ts`](../../../packages/backend-system/shared/src/policy.ts) (`Policy`,
`Permission`, `actionOf`, `permissionsFor`, `validatePolicy`, `policyWarnings`, `readPolicy`).
Pinned by: [`policy.test.ts`](../../../packages/backend-system/shared/src/policy.test.ts); the
[policy vectors](conformance.md).
