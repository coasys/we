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

A [flow action](format.md#actions) is judged as a request the same way. Its record is the record
going through the workflow: `author` is the person who created that record, and `before` its fields
where a permission's `record` condition reads them. A flow action has no `after` and no `changed`.
`Bundle.install` and `Bundle.uninstall` carry the action alone.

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
   wildcards covering it ([Wildcards](format.md#wildcards)), never for a governance action — known by
   the request's `classIri` where it has one ([Governance actions](format.md#governance-actions)).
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
| `append-only`     | the record's type is append-only, and the write would edit or delete it, or change its relations: whatever the policy says, a change to it is a new record ([Records](../records/README.md))                         |

A refusal is data. A reader writes its own words for it; it carries no sentence.

## Roles

_Level: roles._ A **role** is a `Role` record in the dataset, named by its `slug`. A person **holds**
a role from the moment a `RoleGrant` record granting it to them is written, until the earliest
`RoleRevocation` record naming that grant (its `grant`) is written. Both record types are
[append-only](../records/record-types.md#append-only-types): a grant is never edited or deleted, and
neither is a revocation, because who held what, and when, is what the judgement of earlier policy
versions reads, and a write that could erase a revocation would give the role back.

The person who created the dataset holds the `admin` role while nobody else does, so a new dataset
always has someone who can change its rules.

Writing a `Role`, a `RoleGrant` or a `RoleRevocation` is an action like any other
(`RoleGrant.create`, `RoleRevocation.create`), and, as a governance action, is reached by no wildcard.

### Wiring

_Level: roles._ An app's workflows name who counts toward a move by a **slot** the app declares
rather than by the dataset's roles ([Workflows](../workflows/definition.md#approvals)). A `Wiring`
record says what fills each of one app's slots in the dataset: `bundle`, the app's id, and `slots`, a
list of `{ slot, kind, hint, to?, uses }` — `kind` `role` (filled by a role's slug) or `part` (by a
kind of involvement's slug), `to` absent while the slot is unwired, and `uses` the
`{ workflow, state }` steps counting it. `Wiring` is append-only: a change is a new version, and the
newest for an app is in force. Every write is `Wiring.edit`, a governance action.

> **Open for the shared version.** Versions of a wiring are not judged in order as policy versions
> are: the newest is in force whoever wrote it, since each was judged as `Wiring.edit` when it was
> written. A replica that accepts writes it could not judge would need them judged as policy versions
> are. And an ask waiting when a slot is wired again is counted under the new wiring, not the one in
> force when it was made.

> **Open for the shared version.** The last holder of `admin` cannot have it revoked, in WE's
> implementation, so a dataset is never left with nobody to change its rules. Whether that is part of
> the judgement or of the tools that write grants.

## The policy in force

_Level: versions._ A dataset's policy is held as versions: `Policy` records, each holding a whole
policy document. Changing the rules writes a new version. The **policy in force** is worked out from
them:

1. Start from the **open policy**: members may take every action, and only admins may change the
   policy, roles and grants, which roles fill an app's slots, and set the dataset up for apps. A dataset with no versions is governed
   by it.
2. Take the versions oldest first, by `createdAt`, then by id.
3. Read each, closing what is not well formed ([A valid policy](format.md#a-valid-policy)). A version that is not a policy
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

## Asking before acting

A template asks whether the viewer may act before it offers the action: `can({ action, record })` and
`why({ action, record })` in the `permissions` function catalog
([Function catalogs](../host-functions/catalogs.md#permissions)). The host answers, by the same
judgement as a write and under the policy in force in the space on screen, so a host with its own
evaluator answers with it and a template never handles the policy document.

- `why` answers null when the action is allowed, and otherwise the refusal's `reason` as `why`, with a
  sentence for a person as `message`. `can` is true exactly when `why` is null.
- While the host cannot judge yet (the rules have not arrived) `why` is `pending`, and `can` is false.
  `pending` is not a refusal: the answer may change by itself. `can` stays a boolean so that a
  template's `$if` never offers an action on a truthy "not yet".
- Asking writes nothing, and decides only what to offer. The write is judged again when it is made,
  and a refused one ends refused with the same `reason`
  ([How an action ends](../template/handlers.md#how-an-action-ends)).
- A template MAY pass `policy` to judge under a policy of its own, such as a draft of the rules
  shown before it is saved; that is the pure judgement this file defines, and the vectors pin it.

### Every action on a record

`canAt({ record, entity })` in the same catalog answers the question a view asks before it draws a
record's buttons: everything the viewer could do to it, each **open** (`actions`) or **closed** with
the reason (`closed`), and what cannot be judged yet (`pending`). `can` and `why` read one action of
it (`canAt({ record, actions: [action] })`), so the three never disagree.

The candidates come from the record and what the host has read of the space:

| Candidate                            | When                                                                                                               | Judged as                                                                                                                                                                                                                                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<Entity>.edit`, `<Entity>.delete`   | `entity` is given                                                                                                  | The write: append-only first, then the policy on the record as it stands, then what only an administrator changes and the states entered only by asking (below).                                                                                                                                                    |
| `<Entity>.<relation>.add`, `.remove` | for each relation the kind declares                                                                                | The same.                                                                                                                                                                                                                                                                                                           |
| `<workflow>.start`                   | the record is not going through a workflow that takes its kind and is started                                      | The policy.                                                                                                                                                                                                                                                                                                         |
| `<workflow>.<to>.propose` or `.vote` | one per move out of where the record stands; for a workflow entered by its first move, out of where it would enter | The entry (`start`) for a record not in the workflow, then the ask by the policy — `vote` when somebody else (another key than this device's) has asked for that move, else `propose`, exactly as the engine names it — then whether the workflow has the move (`not-allowed`), then the step's evidence (`unmet`). |

An open action carries `send`: the action a template invokes (`record.update`, `record.delete`,
`workflows.start`, `workflows.move`), its first arguments, and `params`, what the caller adds. An
edit's `fields` param says which fields it may change (`rules`, from the `when.change` of the
permissions allowing it; empty for any) and which changes are refused whatever is sent (`refused`: a
field only an administrator changes, as `not-permitted`; a state entered only by asking, as
`needs-agreement`). An ask carries `counts` — whether the viewer's ask counts toward the move (from
the step's `approvals.from`), how many counted asks it has and how many it needs — and `mine` once the
viewer has asked.

- **The same judgement as the write.** An action listed open MUST be accepted when sent, if nothing
  changed in between, and one listed closed MUST be refused with the `why` given. `canAt` is advice;
  the write is the check. WE's agreement test (`canAtAgrees.test.ts`) sends every listed action
  against its in-memory backend and holds the two together.
- **From what has been read.** The host judges from the record as the template's query returned it,
  the policy in force and the runs it already watches, never a read per record, so `records` answers a
  board of hundreds at once. What the evidence of a step or who counts toward it depends on is read
  from rows the template passes (`related`, by kind); without them the move carries
  `unchecked: ["evidence"]` and `counts.yes` is null, and the write judges it.
- **Pending is not a refusal.** While the rules have not arrived every candidate is `pending` and the
  status is `loading`; while the record's workflows have not been read the status is `loading` and
  their moves are not listed yet.
- **Live.** The answer is a read like any other: it changes when a vote lands, a role is granted or
  revoked, the rules change or the record does.
- Nothing about a declared operation is listed: an operation's params do not say which kind of record
  each takes, so whether a record is one of its arguments is not known.

## Workflow asks

Putting a record into a workflow and asking for a move are judged by the same judgement, as flow
actions, before the engine writes anything for them. A refused start rejects with the refusal, and a
refused ask ends as a refused move carrying it ([Moves: who may ask](../workflows/moves.md#who-may-ask)).
A dataset that is not governed judges neither, and rules that cannot be read refuse both as
`unreadable`.

---

Implemented by: [`policy.ts`](../../../packages/backend-system/shared/src/policy.ts) (`evaluate`,
`Refusal`), [`spacePolicy.ts`](../../../packages/app-shell/src/shared/spacePolicy.ts)
(`OPEN_POLICY`, `policyInForce`, `standingAt`, `actorFacts`, `createPolicyCheck`, `createFlowCheck`),
[`spaceRoles.ts`](../../../packages/app-shell/src/shared/spaceRoles.ts) (`administers`),
[`can.ts`](../../../packages/app-shell/src/shared/sources/can.ts) (`can`, `why`).
Pinned by: the [policy vectors](conformance.md);
[`spacePolicy.test.ts`](../../../packages/app-shell/tests/spacePolicy.test.ts); the backend
conformance suite's `writes.checked-first` cases.
