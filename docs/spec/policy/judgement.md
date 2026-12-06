# Policy: judgement

## The write, as judged

A write is judged as a **request**:

| Member    | Holds                                                                                                |
| --------- | ---------------------------------------------------------------------------------------------------- |
| `action`  | The [action](format.md#actions) the write is.                                                        |
| `author`  | The person who created the record written to; for a create, the person creating it.                  |
| `before`  | The record as it stands, for an edit or a delete: its fields. No record (it is not there) is `null`. |
| `after`   | The record as it will be, for a create or an edit.                                                   |
| `changed` | For an edit, the names of the fields it changes.                                                     |

and who is writing as **facts**:

| Member   | Holds                                                                                                                                   |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `person` | The person writing, or `null` when nobody is signed in. Never a key or an agent: an agent acting for a person is judged as that person. |
| `member` | Whether they are a member of the dataset.                                                                                               |
| `roles`  | The slugs of the roles they hold ([Roles](#roles)).                                                                                     |

## Whether a write is allowed

`judge(policy, request, facts)` answers **allowed**, or a **refusal**. In order:

1. A policy whose `format` is newer than the reader implements refuses every write:
   `{ "reason": "newer-format", "action", "format" }`.
2. `Policy.edit` under a frozen policy is refused: `{ "reason": "frozen", "action" }`.
3. The permissions **governing** the action are those naming it exactly; where none does, the
   wildcards covering it ([Wildcards](format.md#wildcards)), never for a governance action.
4. A governing permission **reaches** the writer when some actor in its `by` matches them and no
   actor in its `except` does. An actor matches: `anyone` always; `member` when `member` is true;
   `author` when `person` is not `null` and equals the request's `author`; `{ role }` when `roles`
   holds its slug.
5. A permission that reaches the writer **allows** the write when its `when` holds
   ([Conditions](format.md#conditions)) for the request. A `record` condition is checked against
   `before` and against `after`, each where the request has it; a `before` or `after` of `null` fails
   it. A `change` condition is checked against `changed`.
6. If any governing permission allows the write, it is **allowed**.
7. Otherwise, if some governing permission reached the writer and only its condition failed, the write
   is refused with `{ "reason": "condition", "action", "permission" }`, `permission` the index of the
   first such permission: the writer may do this sometimes, which is worth telling apart from never.
8. Otherwise it is refused with `{ "reason": "not-permitted", "action" }`.

The judgement is a pure function: the same policy, request and facts give the same answer in every
implementation, and the [vectors](conformance.md) hold them to it.

### Refusals

| `reason`          | The write is refused because                                                                                                                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `not-permitted`   | no permission allows it for this writer                                                                                                                                                                              |
| `condition`       | a permission reaches the writer, and its condition does not hold                                                                                                                                                     |
| `frozen`          | the policy is frozen, and the write would change it                                                                                                                                                                  |
| `newer-format`    | the policy is written in a format this reader does not implement                                                                                                                                                     |
| `unreadable`      | the dataset's policy, or what it is judged with, could not be read ([below](#when-the-rules-cannot-be-read))                                                                                                         |
| `needs-agreement` | the write would put a record into a workflow state that asks for agreement, and nobody has agreed to that move: the move is asked for instead ([Workflows](../workflows/README.md#a-workflow-does-not-stop-a-write)) |

A refusal is data. A reader writes its own words for it; it carries no sentence.

## Roles

_Level: roles._ A **role** is a `Role` record in the dataset, named by its `slug`. A person **holds**
a role from the moment a `RoleGrant` record granting it to them is written, until the grant is
revoked. A grant is revoked by writing its `revokedAt`, never by deleting it: who held what, and when,
is what the judgement of earlier policy versions reads. Each link that sets `revokedAt` is a revoke of
its own, at the moment its value states, and counts only if whoever wrote that link could have made
the grant then. The grant ends at the first that counts; a later link, or one by somebody who could
not have made the grant, changes nothing (see [the policy in force](#the-policy-in-force)). A link
whose signature did not verify names no author, so it is not a revoke at all, whatever the policy
lets anyone create.

The person who created the dataset holds the `admin` role while nobody else does, so a new dataset
always has someone who can change its rules.

Writing a `Role` or a `RoleGrant` is an action like any other (`RoleGrant.create`), and, as a
governance action, is reached by no wildcard.

> **Open for the shared version.** The last holder of `admin` cannot have it revoked, in WE's
> implementation, so a dataset is never left with nobody to change its rules. Whether that is part of
> the judgement or of the tools that write grants.

## The policy in force

_Level: versions._ A dataset's policy is held as versions: `Policy` records, each holding a whole
policy document. Changing the rules writes a new version. The **policy in force** is worked out from
them:

1. Start from the **open policy**: members may take every action, and only admins may change the
   policy, roles and grants. A dataset with no versions is governed by it.
2. Take the versions oldest first, by `createdAt`, then by id.
3. Read each leniently ([A valid policy](format.md#a-valid-policy)). A version that is not a policy
   is skipped.
4. A version comes into force only if **the policy in force when it was written** allowed its author
   `Policy.edit`, judged with the roles its author **held when it was written**. A version is never
   judged by itself, so none can approve itself; and granting somebody a role later does not bring
   back a version they wrote before they held it.
5. The policy in force is the last version that came into force, or the open policy.

> **Why judged by the time it was written.** A version an admin wrote stays in force after they step
> down: the community accepted it then. Judged by the roles held now, every rule an outgoing admin
> wrote would vanish with them.

### When the rules cannot be read

A dataset whose policy versions, roles or grants could not be read refuses every write with
`unreadable`, and does not read as having no policy: "no versions" means the open policy, so a failed
read must not count as none. A write waits until the rules can be read.

The same holds for a joined space whose `Space` record has not arrived: its other records may be
here first, and an empty answer does not say the dataset is not a space.

## Counting a record where it is read

Not every writer judges its writes: an agent writing straight to the backend does not. So a reader
also judges the records it reads. A record **counts** when the judgement allows its creation, as the
request `<Type>.create` with the record as `after`, for the person its author speaks for: by the policy
in force and the roles held when the record was written (its `createdAt`), or, where its author is a
bot, whose `createdAt` it sets itself, by the policy in force and the roles its person holds now. A
reader leaves out of what it shows and counts a record that does not. A refusal of `newer-format` leaves nothing out.
Where a reader cannot tell whether an author is a bot (its lookup failed), it holds the record as it
holds a record while the rules cannot be read, and judges it again once it can. The exception: a
bot's `Policy` and `RoleGrant` records are placed in the walk below by their `createdAt`, so a bot
can still backdate one into a window in which its person was an admin.

`Policy`, `Role` and `RoleGrant` records are what the judgement reads. To work out the rules, a
reader takes them as stored and applies [the policy in force](#the-policy-in-force), and to a grant
the same rule: it gives its role only if its author could write `RoleGrant.create` when it was
written. Versions and grants are taken in one pass, oldest first by `createdAt`; at one moment grants
come before versions, and each by id. A grant's revokes are taken in the same pass, each link that
set `revokedAt` at the moment its value states (never before the grant), after the grant it ends and
before a version of that moment, in the order the links were written. A revoke counts only if the
author of that link could write `RoleGrant.create` then, with the roles and rules then; the grant
ends at the first that does, and with none that does it stays held. What it **shows** of them is
counted under the open policy too, and a `Policy` or a `RoleGrant` is shown exactly where that pass accepted it, so none is judged by
itself or by what came after it. A `Space` record is what says a dataset has rules, and is not judged.

While the rules cannot be read, no record counts, and a reader says the rules are unavailable rather
than that there is nothing to read, including where it stops showing records it had shown. A reader
holding records it has judged judges them again when the rules arrive or change: a grant that syncs
late can take away a record already shown, or give one back. A total over records counts only those
that count; a reader that has not judged them all gives no total, and does not present what it has as
the whole.

> **Open for the shared version.** A count a backend works out without reading the records (a
> reaction count, say) is not judged in WE's implementation.

> **Open for the shared version.** Only a record's creation is judged where it is read. Judging an
> edit, a delete or an addition to a relation needs the reader to know who made that change.

---

Implemented by: [`policy.ts`](../../../packages/backend-system/shared/src/policy.ts) (`evaluate`,
`Refusal`), [`spacePolicy.ts`](../../../packages/app-shell/src/shared/spacePolicy.ts)
(`OPEN_POLICY`, `policyHistory`, `standingAt`, `actorFacts`, `judge`, `recordCounts`,
`createPolicyCheck`, `createPolicyReadCheck`),
[`spaceRoles.ts`](../../../packages/app-shell/src/shared/spaceRoles.ts) (`administers`).
Pinned by: the [policy vectors](conformance.md);
[`spacePolicy.test.ts`](../../../packages/app-shell/tests/spacePolicy.test.ts);
[`readJudgement.test.ts`](../../../packages/app-shell/tests/readJudgement.test.ts); the backend
conformance suite's `writes.checked-first` cases.
