# Space policy

A space's **policy** says who may do what to its records. It is held in the space, so it survives a
template switch, a fork and an export. Where the backend enforces a space's rules, every write made
through WE is judged by it at the one point every such write passes.

**On AD4M the rules are not enforced yet.** A space's roles and rules are saved and shown, but any member
can do anything a role or a rule would restrict, including changing the rules and the roles. The WE apps
connect to AD4M, so this is how every real space works today. Enforcement is planned once AD4M supports
it.

|                                                               | In-memory backend (tests, previews) | AD4M                                |
| ------------------------------------------------------------- | ----------------------------------- | ----------------------------------- |
| A write the policy does not allow                             | Refused                             | Goes through                        |
| Changing the rules, handing out or revoking roles             | Admins only                         | Any member                          |
| Who counts as administering a space                           | Its admins                          | Everybody in it                     |
| Changing what a task state asks for                           | Admins only                         | Any member                          |
| Setting the space up for an app                               | Admins only, under both presets     | Any member                          |
| Putting a task straight into a state that asks for agreement  | Refused                             | Refused, for writes made through WE |
| Editing or deleting an append-only record (a role grant, say) | Refused                             | Refused, for writes made through WE |
| An operation writing the rules or the roles                   | Refused                             | Refused, for operations WE runs     |

The last three are WE's own checks, so software other than WE is not held to them. And since any member
can change what a state asks for, agreement on AD4M is a shared habit, not a protection.

[Where it is enforced](#where-it-is-enforced) says how a backend declares this, and [the decision
record](./decisions/2026-12-15-rules-are-held-only-where-the-backend-enforces-them.md) why WE does not
stand in for one that cannot. Why the policy is an allow-list judged at the write is [another
record](./decisions/2026-10-25-a-space-policy-is-an-allow-list-judged-at-the-write.md). The rest of this
page describes a backend that enforces the rules, unless it says otherwise.

The format and the evaluator are in `packages/backend-system/shared/src/policy.ts`. What the host adds
(presets, the version in force, the write check) is in `packages/app-shell/src/shared/spacePolicy.ts`.

## What a policy says

A policy is a list of **permissions**, and nothing is allowed that no permission allows:

```json
{
  "format": 1,
  "permissions": [
    { "action": "*.create", "by": ["member"], "except": [{ "role": "muted" }] },
    { "action": "*.delete", "by": ["author", { "role": "moderator" }, { "role": "admin" }] },
    { "action": "TaskBlock.edit", "by": ["member"], "when": { "change": { "only": ["status"] } } },
    { "action": "Policy.edit", "by": [{ "role": "admin" }] }
  ]
}
```

- **Actions** come from the entities and the workflows, with nothing declared by hand: `<Entity>.create`,
  `.edit` and `.delete`, and `<Entity>.<relation>.add` and `.remove` for each relation;
  `<workflow>.start` (putting a record into it), `<workflow>.<state>.propose` (the first ask for a move
  into that state), `<workflow>.<state>.vote` (a later ask agreeing with it) and `<workflow>.complete`.
  Setting the space up for an app is `Bundle.install`. `Bundle.uninstall` is reserved for taking one out,
  which nothing does yet.
- **Wildcards** (`*.create`, `*.edit`, `*.delete`, `*.*.add`, `*.*.remove`, `*.start`, `*.*.propose`,
  `*.*.vote`, `*.complete`, `<workflow>.*` for one workflow, and `*` for all of them) cover what the
  policy does not name. **An action named exactly is governed by the permissions naming
  it alone**: once `TaskBlock.edit` appears, `*.edit` says nothing about tasks. This is scope, not
  precedence. Every permission still only ever allows.
- **Actors** are `anyone`, `member`, `author` (whoever made the record acted on), or `{ role }` by its
  slug. `except` takes actors out of a permission that would otherwise reach them, which is how a
  mute or a ban is written without a deny rule.
- **`when`** narrows a permission to some records (`record`: fields and the values they must hold,
  before and after an edit) or to edits touching some fields (`change.only`, `change.not`).

There are no deny rules. Allow and deny together need an order between them, and that order is where a
rulebook stops being readable.

## The policy governs itself

Changing the policy is the action `Policy.edit`, and handing out roles is `RoleGrant.create`. These
are ordinary permissions, and **no wildcard reaches them, or anything else on `Policy`, `Role`,
`RoleGrant`, `RoleRevocation` or `Wiring`, or `Bundle.install` and `Bundle.uninstall`**. A line opening
"everything" to members must not hand them the rules as well, and an app brings record types and
workflows the rules then govern.

These record types are known by their **class IRI** (`GOVERNANCE_CLASSES` in `policy.ts`:
`we://Policy`, `we://Role`, …), not their names. The write check passes the class written
(`entityClassIri` in `@we/entities`) as the request's `classIri`, and `isGovernanceAction`,
`wildcardCovers` and the protected-entity checks read it, so an app's own `Role` type under its own
class is an ordinary type that wildcards reach. A name with no class resolves as the runtime resolves
it: a core type of that name wins.

## Who fills an app's slots

An app's workflows count people by slots it declares (`needsRoles`, `needsParts`), never by a space's
roles. Each space wires them in a `Wiring` record per app — append-only, newest version in force,
every write `Wiring.edit`, which both presets give to admins and no wildcard reaches. Setting a space
up writes it (filling a slot only with a role or kind of involvement of the slot's own name) and
installs the app's workflows with each wired slot replaced by who it is wired to; the People page
rewires one (`policyStore.rewire`) and installs the workflows again. An ask into a state counting a
slot still unwired is refused `unwired` by the engines and closed the same way by `canAt()`. See
[Apps as data: Slots](./apps-as-data.md#slots).

`validatePolicy` refuses a policy nobody could ever edit again unless it says `frozen: true`, and
`policyWarnings` points out a policy that keeps its own editing to a role more people may hand out.

## Where it is stored

Each version is a `Policy` record holding the whole document. Changing the rules writes a new
version. The one in force is worked out by `policyInForce`:

- The walk starts from the `open` preset, which is what a space with no versions reads as.
- Each version, oldest first, counts only if **the version in force when it was written** allowed its
  author `Policy.edit`. A version is never judged by itself, so none can approve itself.
- Each is judged by **the roles held when it was written**. A version an admin wrote stays in force
  after they step down, and granting somebody a role does not bring back a version they wrote before
  they held it. That is why a role is taken back by a `RoleRevocation` naming the grant, never by
  changing or deleting the grant: the history is what the judgement reads. Grants and revocations
  are append-only (`EntitySchema.appendOnly`): every write passes `checkEntityWrite`, which refuses
  an edit, a delete or a relation change on either under every preset, with the reason
  `append-only`. A grant was held from when it was made until the earliest revocation naming it.
- A version that does not parse is skipped. Within one, a permission that is not well formed (an
  unknown key or actor, a `when` of the wrong shape) is closed: it still names its action and allows
  nobody, so no wildcard reaches the action. Where its action is not one either, no wildcard in the
  version allows anything. `readPolicy` and `validatePolicy` ask the same check of each permission.
- If that leaves nobody who may change the rules, and they are not frozen, admins may, so a space can
  always repair them. Changing one rule keeps the closed ones closed until each is replaced or removed.

A policy carries a `format`. One written in a newer format than this code reads refuses every write
in the space, with a message asking the person to update, rather than being guessed at.

A policy that cannot be read refuses every write in the space too (`unreadable`), rather than reading as
`open`: no versions means `open`, so a failed read must not count as none. The policy store marks the
policy loaded only once its versions are in. Until then the write check reads them for each write, and
the write goes through as soon as a read succeeds.

The same holds for what the policy is judged with. A space whose roles or grants cannot be read
refuses the write as `unreadable`, since no roles would leave the space with no admins and its
creator's word. So does a dataset whose own `Space` record cannot be read: a failed read does not say
it is not a space, and a space just joined may not be listed yet. Only the global discovery space and
the marketplace, which are directories rather than spaces of this agent's, are not judged when theirs
cannot be read. Nor is another app's dataset that is not known as a space: it holds its own schema
and none of WE's (`isSpaceAwaitingRecord`), so the read fails there for want of the `Space` shape.
A schema check that fails, or a session with no schema port, refuses.

Nor does a read that answers with no `Space` record say it. For a space this agent already holds, or
a joined dataset, the record has not synced yet: the space is **still arriving**, so writes are
refused until the record has. A directory, a dataset made here and not shared, and another app's
dataset (one holding its own schema and none of WE's, `isSpaceAwaitingRecord`) are not spaces waiting
for a record, and are not judged. A dataset counts as another app's only when the schema check
answers so: one that fails, or no schema port to ask, counts as still arriving. Neither is the dataset on screen that opened as another app's while
it is being made a space: it holds WE's schema by then, and the writes that make it one are checked
before its record can be read.

## Where it is enforced

**Only where the backend enforces it.** A backend says it does with `BackendPorts.enforcesSpaceRules`.
Where that is absent, as it is on AD4M today, the policy and the roles are kept, shown and editable, and
nobody is refused by them: the write check judges no write, `can()` and `canAt()` answer yes, the policy
view says `enforced: false`, an operation's own `notAdmin` checks are waived, and the newest version of
the rules is in force whoever wrote it. `rulesHeld` in `stores/policy/context.ts` is the one place that
reads the flag.

Two rules are not part of this and hold for every write made through WE on every backend: a task cannot
be put straight into a state that asks for agreement, and append-only records are never edited or
deleted. Who may _change_ what a state asks for is an admin rule, so where the rules are not enforced any
member may change it.

Once the backend enforces them, the versions are judged in full again, so one written by somebody who
could not write it stops counting. This judges the versions, not the grants: a role granted while nobody
was held to the rules still counts, and so do rules written under it. Check who holds `admin` before
turning enforcement on.

`@we/entities` holds one **write check**, which the host registers (`registerEntityWriteCheck`). Every
backend asks it from its own write path before a create, an edit, a delete, or a relation add or
remove. A refused write rejects with a `PolicyRefusal` and writes nothing. Registering returns the
taking away, which removes that check and no other: the newest check still registered is the one
asked, so a composition ending after a newer one began leaves the newer one's in place.

An add to a single-valued relation (a `@HasOne`, `maxCount` 1) replaces its member, so it needs both
`<Entity>.<relation>.add` and `.remove`, even when the relation is empty: the model's snapshot does not
move on a relation write, so it cannot rule a replacement out. A role that may fill such a relation
needs both permissions. (The in-memory backend has no add on a to-one relation: it sets the link
through the record, which is an edit.) For the same reason, setting a relation's whole list needs
`.remove`, and `.add` too unless the list is empty.

- **The backends.** The in-memory backend asks in each write method. The production adapter installs the
  check on its model base class (`backend-ad4m/src/writeChecks.ts`), so every model class, including ones
  a space defines later, inherits it. The writes a create makes for itself (its named relations, its
  parent link) and the relation writes inside a save are part of that create or save, not writes of their
  own. (In memory, an update that names a relation is judged as that relation's `.add` or `.remove`.) The
  conformance case `writes.checked-first` refuses each kind of write on every backend.
- **The host.** The policy store makes the check (`createPolicyCheck`) and the composition registers it
  (`wireHost`), taking it away again when the composition ends. It judges writes to any space this agent
  has open, and nothing else: the agent's own datasets are not spaces. It reads the record acted on only
  when the permission needs it, for an author to compare or a field to hold. A refusal is shown in a
  toast as well as rejected, so a store that swallows its own errors still tells the person why nothing
  happened. It is shown once: a write the host's speculative run of an operation asks about
  (`EntityWrite.speculative`, the run that draws it before it lands, or a preview) is refused the same
  way but not shown, since the real run's write is, and a preview's was never pressed.
- **Workflow asks.** A workflow's start and its moves are not record writes, so `@we/entities` holds a
  second check beside the write check (`registerFlowActionCheck`), which each backend's workflows ask
  (`checkFlowAction`) before writing anything for a start or an ask: `start`, then `propose` when
  nobody else has asked for that move out of where the record stands, `vote` when somebody has. The
  host's (`createFlowCheck`) judges it as `<workflow>.start`, `<workflow>.<to>.propose` or
  `<workflow>.<to>.vote`, reading the record being moved only for a rule that needs its author or
  fields. A refused start rejects with the `PolicyRefusal`; a refused ask ends as a refused move
  carrying it, with nothing written; the refusal is shown in a toast where it is judged. Before this,
  anybody could ask and only whose asks _counted_ was restricted (a state's `approvals.from`); that
  still decides whose asks count. The conformance case `workflows.asks-judged` holds every backend to
  asking. Completing a run (`<workflow>.complete`) is asked when an ask agrees a move into a final
  state that calls an operation (`onComplete`), for the person whose ask agreed it, before the
  operation writes anything. Refused, the move waits with the ask recorded (`held`), and the next ask
  from somebody the policy lets complete it moves the record; the operation's own writes are then
  judged as that person's, each by the write check. Under the presets every member may complete, as
  every member may ask. An operation that needs agreement is judged the same way under the workflow it is short for
  (its qualified name camel-cased, `polls.close` → `pollsClose`): invoking it is
  `<workflow>.start` then `<workflow>.agreed.propose`, agreeing `<workflow>.agreed.vote`, and the
  agreement that completes it `<workflow>.complete`. The operation's own writes are judged only then,
  as the completer's; invoking it writes nothing.
- **Setting a space up for an app.** `Bundle.install` is judged by the bundle store when a set-up
  starts (`policyStore.may`), for each space ticked, and the set-up list offers only the spaces whose
  rules allow it (`policyStore.mayOffer`, from the rules as last read). A set-up is many writes of
  different kinds (record types, workflows, copied sections, switched-on views), so there is no one
  write path to hold it at; the bundle store's set-up is the only way to it, and is not reachable from
  a template. Each of its record writes is still judged by its own action.
- **A task's agreement.** The same check holds one rule beside the policy: a write setting a task's state
  into a state that asks for agreement, past the space's workflow, is refused with the reason
  `needs-agreement` ("Moving this to Review needs agreement. Ask for the move instead."), and while the
  space's states cannot be read, a write changing a task's state is refused as `unreadable`. The move is
  asked for instead, and once it has happened the task's state is its run's, never written to the task
  (see [boards.md](./boards.md), "When a state asks for agreement"). `wireHost` composes the two rules
  into the one check it registers.
- **What agreement asks for.** The policy check refuses, to anybody who does not administer the space,
  a write changing what moving work into a task state asks for — a `TaskState`'s `approvals`,
  `approverKind` or `evidence`, the space's `taskWorkflowRule` — and a delete of a `TaskState`, under
  every preset (`AGREEMENT_FIELDS` in `spacePolicy.ts`). Beside the policy rather than in it, since a
  policy only ever allows: under `open`, where a member may edit anything, a member could otherwise
  lower a state's approvals, move their task and put them back. An edit giving those fields the values
  they hold already passes, so a rename that sends the whole state is a rename.
- **Who administers a space** is one answer everywhere (`administers()` in `spaceRoles.ts`): a person
  holding a standing `admin` grant; or, while nobody holds one, the person who made the space. Once
  anybody holds an admin grant the maker is one person among the rest, and when every grant has been
  revoked it falls back to the maker again. The agreement rule above, the operations below and what the
  host offers all ask it. On the host it is the policy store (`stores/PolicyStore.ts`, over
  `stores/policy/`): `canAdministerSpace(id)` for any space the person holds — `null` while that space's
  roles have not been read, which a settings page says rather than guessing — and
  `canAdministerCurrentSpace`, which templates read as `spaceSettings.canAdministerCurrentSpace`. The
  write check the composition registers is the policy store's, then the space store's agreement rule. The
  `id` of `canAdministerSpace(id)` is the local dataset id. A joined space's record is found through the
  dataset's shared address (`isSpaceSelf`), never by the record's `uuid`: that is the creator's id for
  the record, and it differs from a joiner's dataset id.
- **Templates.** `spaceSettings.policy` is the policy in force, with each permission as a sentence.
  `canAt({ record, entity })` lists every action a record has — its writes, and each move out of
  where it stands in every workflow — open, or closed with the reason, and `can({ action, record })`
  and `why()` read one action of it. It is advice only: the write is judged again when it is made.

## Asking what may be done

`canAt` (`shared/canAt.ts`, exposed in `sources/can.ts`) adds no rule of its own. It asks the same
functions the write path asks, in the same order: `checkEntityWrite`'s append-only rule, the policy
through `refusalFrom` (the request built as the write check builds it), the agreement fields
(`AGREEMENT_FIELDS`) and the task states' agreement (`taskStatusRefusal`), and for a workflow the
order both engines judge an ask in — the entry as `<workflow>.start`, the ask as `propose` or `vote`
(by this device's key, as the engines compare it), the move against the definition, then the step's
evidence. `tests/canAtAgrees.test.ts` holds it to the writes: under several sets of rules and for
people holding different roles, every listed action is sent to the in-memory backend with the host's
checks registered, and an open one must be accepted and a closed one refused with the same reason.

What it judges from is what the host already holds, lent to every function as
`FunctionHost.standing` (`shared/canStanding.ts`): the declared kinds (relations, and append-only
from the registered class), the workflows and their runs indexed by record once per change
(`WorkflowStore.standing`), the task states' agreement (`SpaceStore.taskAgreement`) and the viewer's
DIDs. So a board asking about every card reads nothing more from the backend, and the answer moves
with the reads it is made of. What a step's evidence or approvals count is read from rows the
template passes (`related`); the host holds none of those records itself (involvements are a
template's live query), so without them the answer says what it could not tell.

Completing a run is listed beside an open ask into a final state that calls an operation (kind
`complete`, `<workflow>.complete`), judged by the policy alone and sent as the ask it rides on: what
the operation then writes is judged when it runs, and is not listed.

Not listed yet: creates at
a collection or at the space unless named (`actions: ['Post.create']`), and declared operations,
whose params do not say which kind of record they take.

## Operations and the write check

A declared operation (see "Declaring an operation" in `packages/entities/CONVENTIONS.md`) is many
writes made as one, and **each of its writes is judged by the write check on its own**, as if the
invoker had made it alone. The runner in `@we/entities` adds no permission of its own and skips none:
it makes every write through the backend's own write path, so the check is asked exactly where it is
asked for a store's write. An operation can therefore do nothing its invoker could not do one write at
a time. What it adds is reach (one press, many writes), and that is what its capability group, worked
out from what it writes, is for.

- **A refused write fails the whole operation.** The refusal reaches the caller as an `OperationError`
  of class `precondition` and code `refused`, carrying the check's reason as its message and the
  `Refusal` itself as `refusal`, and none of the operation's writes land, the ones before the refused
  write included. Rules that cannot be read refuse an operation's writes as they refuse any other
  (`unreadable`).
- **Operations may not write `Policy`, `Role`, `RoleGrant`, `RoleRevocation` or `Wiring`.** Refused when the manifest is validated
  (`validateOperations`) and again when the operation runs, whatever the policy says. Changing the rules
  or handing out roles stays an act somebody makes on its own, where it can be seen for what it is,
  and never a step inside something else. Reading them is allowed, so a `check` may ask what the
  policy says.
- **What moving work into a task state asks for** — its approvals, whose approval counts, what must be
  there first, and which moves between states are allowed — is changed only by whoever administers the
  space, which the write check holds for every write (see "What agreement asks for" above): an
  operation's, `core.editRecord`'s, `core.deleteRecords`'s or a raw one. `core.updateTaskState` (when
  given any of those), `core.addTaskStateEvidence`, `core.removeTaskStateEvidence` and
  `core.setTaskWorkflowRule` also ask inside the operation whether the invoker administers the space,
  as defined above — a standing `admin` grant, or the space's maker while nobody holds one — and fail
  with `notAdmin` otherwise, so they say why before anything is tried, and a host running them with no
  write check of WE's holds the rule as well. The grant names a person and the invoker is the
  key they write with, so the grant is matched against the invoker's person, the last of the
  operation's `invokerDids`, as the write check matches roles by person. A grant under one of their
  other keys does not count.
- **What the space's own conversation is interpreted for** is whoever administers the space's to
  change as well: interpreting sends members' words to a model, so whether the messages typed outside
  calls are interpreted, and whether a new conversation starts out interpreted, is theirs.
  `core.setCollectionInterpretation` on the space's own collection (`Space.root`) and
  `core.setSpaceInterpretation` when given `autoInterpret` ask the same question and fail with `notAdmin`;
  a call's own setting is its participants', and which models a new conversation looks for is judged by
  the policy like any other setting. Unlike agreement, this is held only inside those operations, so
  under `open` an edit of the same fields made another way is judged by the policy alone. A screen asks
  first (`canSetInterpretationFor`) only to decide what to offer.
- **The space's other settings** — its name, place and listing, its modules and sections, its module
  settings, how deep its conversations go (`core.setThreadMode`) — are judged by the policy alone, as an
  edit of the `Space` record, under every preset. So who may change them is the space's policy's to say,
  and the same for every caller; the host's own work around them (the spaces list, the discovery
  listing) is registered against each operation and runs whoever invokes it.
- **An operation a workflow calls on completion** runs as the person whose ask completed the move,
  with every write judged as theirs, and reads only the record that completed, the records its
  relations reach and what it makes — the closed list, refused `closedRead` beyond it and checked
  when the workflow is installed. So completing a run can do nothing its completer could not, and
  nothing that depends on the rest of the dataset. See `docs/spec/operations/execution.md`, "Run as a
  workflow's completion".
- **A second write to a record made earlier in the same operation** must be judged against the record
  as the operation has staged it, with its real author, on every backend. That is a rule each backend
  keeps in its write path, not something the runner passes in: a caller-supplied "record as it stands"
  would be a way round the policy. It holds for any transaction, not only an operation's — see
  `EntityWrite.record` in `@we/entities` — and the conformance suite's `stagedChecks` cases hold
  every backend to it.

## Presets

| Preset      | What it allows                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open`      | Everybody who has joined may do anything, workflow asks included. Only admins change the policy or the roles, or set the space up for apps. What a space with no policy reads as, so a space made before policies existed behaves as it did.                                                                                                                                                                |
| `community` | Members make things, and authors edit and delete their own. Anybody may move a card between columns or place something on the canvas. Moderators and admins delete anything. Members put records into workflows and ask for and agree to moves. The space's settings, its vocabulary and its landmarks are admins', and so is setting the space up for apps. The `muted` role takes away making and asking. |

A new space starts open: nothing is written unless its starter's `policy` names a preset, and then
the creator writes it at the create press, after their admin grant and before the space is shared. A
joiner never writes one. Two first versions would compete, and an unsynced joiner cannot tell whether
one already exists. Admins choose `community` in People.

`community` is not the default yet because some shared work is edited by members who did not make
it, and `community` keeps editing to a record's author and the space's admins. A call's interpretation
switch, a transcript line from another participant's device, a suggested change to somebody else's
record, and a board's columns are each refused to such a member there. Which of those count as shared
work any member may edit, as a task card's state and the canvas already do, is the decision before it
becomes the default.

**A new entity** a module adds is covered by the wildcards in both presets. A community that wants it
closed names its actions.

## What it does not do yet

- **It is not enforced on AD4M**, as the top of this page says.
- **Reads are not governed.** Everything in a space is visible to everybody in it.
- **Append-only is held by the writer's own app.** Grants and revocations are never edited or
  deleted through WE, on any backend. A raw removal that skips WE is not refused by WE: on AD4M the
  executor applies a peer's removal of a shared link without an authority check, so a raw
  `removeLinks` can still erase a revocation or a grant there. The executor marking these predicates
  as links only their author's tombstone ends (`monotonic`, coasys/ad4m#1183) closes that.
- **Readers trust what was written.** A grant or a revocation counts whoever wrote it. Where the rules
  are enforced, the write check refuses one the writer was not allowed to make, but a reader does not yet
  ignore one written past it (by software other than WE): that is the executor checking writes
  ([ad4m#2163](https://github.com/coasys/ad4m/issues/2163)), or each reader judging every grant and
  revocation by the policy in force when it was written.
- **Approvals and evidence** belong to workflows (see [workflows.md](./workflows.md)), not to
  permissions. A permission that needs several people to agree, or a record to exist first, is later. In
  a workflow, the backend does not count a bot's vote as its owner's.
- **Membership is open.** Everybody who has joined is a member, and joining is by link. A permission
  to join comes first after this.
- **Judged by the writer's own app.** Where the backend enforces the rules, the check runs in the app
  making the write, so it holds where every member uses a version of WE that has it. Writes that skip WE
  (MCP, scripts, other software, a version from before policies) are not checked by WE, so a role grant
  written that way gives its role; the executor will check writes
  ([ad4m#2163](https://github.com/coasys/ad4m/issues/2163)).
- **Who "me" is to the policy.** The viewer is the session's `me.person`, from its one read of who
  this device speaks for (the same read `identity.ownDids` and the identity store come from), and
  never asked of `PersonPort`; the write check, the roles and `spaceSettings.policy` all read it.
- **One person, one key, wherever a backend cannot tell them apart.** Persons are resolved through
  `PersonPort`, which the AD4M adapter answers from the key log (`identity.resolve`), so a write from
  a person's other computer is judged as theirs. `can()` reads a record's author the same way, through
  the host's `personOf`, so it and the write check give one answer, and the composer leaves out no
  edit to a block the viewer wrote on another device. A template's own "is this mine" reads
  `author in identity.ownDids` (see `packages/entities/CONVENTIONS.md`, "`author` is a device").
