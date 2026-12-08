# Space policy

A space's **policy** says who may do what to its records. It is held in the space, so it survives a
template switch, a fork and an export. It is judged twice, by the same rule: every write made through
WE at the one point every such write passes, and every record where WE reads it.

The format and the evaluator are in `packages/backend-system/shared/src/policy.ts`. What the host adds
(presets, the version in force, the write and read checks) is in `packages/app-shell/src/shared/spacePolicy.ts`.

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

- **Actions** come from the entities, with nothing declared by hand: `<Entity>.create`, `.edit` and
  `.delete`, and `<Entity>.<relation>.add` and `.remove` for each relation.
- **Wildcards** (`*.create`, `*.edit`, `*.delete`, `*.*.add`, `*.*.remove`, and `*` for all of them)
  cover what the policy does not name. **An action named exactly is governed by the permissions naming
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
are ordinary permissions, and **no wildcard reaches them, or anything else on `Policy`, `Role` or
`RoleGrant`**. A line opening "everything" to members must not hand them the rules as well.

`validatePolicy` refuses a policy nobody could ever edit again unless it says `frozen: true`, and
`policyWarnings` points out a policy that keeps its own editing to a role more people may hand out.

## Where it is stored

Each version is a `Policy` record holding the whole document. Changing the rules writes a new
version. The one in force is worked out by `policyHistory`:

- The walk starts from the `open` preset, which is what a space with no versions reads as.
- Each version, oldest first, counts only if **the version in force when it was written** allowed its
  author `Policy.edit`. A version is never judged by itself, so none can approve itself.
- Each is judged by **the roles held when it was written**. A version an admin wrote stays in force
  after they step down, and granting somebody a role does not bring back a version they wrote before
  they held it. That is why revoking a role marks the grant (`RoleGrant.revokedAt`) rather than
  deleting it: the history is what the judgement reads.
- A role grant counts the same way: only if its author could make it under the rules and roles then.
  A grant written straight to the backend by somebody who may not hand out roles gives nobody a role.
- **So does the revoke of one.** `revokedAt` is read with the links that set it (`RoleGrant.revokedBy`:
  the author and the moment the value states, for each, oldest first). Each link is a revoke of its
  own, taken in the walk after the grant it ends, at that moment and never before the grant, and
  judged by its own author under the rules and roles then. The grant ends at the first that could
  have created it; a later link, or one by somebody who could not, changes nothing. So a bot cannot
  lift its owner's `muted`, nor cancel an admin's revoke by writing another link, and a grant
  none of whose revoke links counts stays held. Both backends return the links, so there is no
  fallback that counts a revoke unattributed. A link whose signature the executor did not verify
  (`proof.valid` false) names no author, so it counts as nobody's: it is not a revoke event at all,
  whatever the policy lets `anyone` create. `revokeRole` ends the grants the walk holds, not the
  rows whose `revokedAt` is empty, so an admin can revoke a grant someone wrote a bogus `revokedAt` on.
- A version that does not parse is skipped. Within one, a permission that does not parse is dropped,
  which can only ever allow less.

A policy carries a `format`. One written in a newer format than this code reads refuses every write
in the space, with a message asking the person to update, rather than being guessed at.

A policy that cannot be read refuses every write in the space too (`unreadable`), rather than reading
as `open`: no versions means `open`, so a failed read must not count as none. The space store marks
the policy loaded only once its versions are in. Until then the write check reads them for each write,
and the write goes through as soon as a read succeeds.

The same holds for what the policy is judged with. A space whose roles or grants cannot be read
refuses the write as `unreadable`, since no roles would leave the space with no admins and its
creator's word. So does a dataset whose own `Space` record cannot be read: a failed read does not say
it is not a space, and a space just joined may not be listed yet. Only the global discovery space and
the marketplace, which are directories rather than spaces of this agent's, are not judged when theirs
cannot be read.

Nor does a read that answers with no `Space` record say it. For a space this agent already holds, or
a joined dataset, the record has not synced yet: the space is **still arriving**, so writes are
refused and what has arrived is held back until the record has. A directory, a dataset made here and
not shared, and another app's dataset (one holding its own schema and none of WE's,
`isSpaceAwaitingRecord`) are not spaces waiting for a record, and are not judged. Neither is the
dataset on screen that opened as another app's while it is being made a space: it holds WE's schema by
then, and the writes that make it one are checked before its record can be read.

## Where it is enforced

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

- **The backends.** The in-memory backend asks in each write method. The production adapter installs
  the check on its model base class (`backend-ad4m/src/writeChecks.ts`), so every model class,
  including ones a space defines later, inherits it. The writes a create makes for itself (its named
  relations, its parent link) and the relation writes inside a save are part of that create or save,
  not writes of their own. The conformance case `writes.checked-first` refuses each kind of write on
  every backend.
- **The host.** The space store makes the check (`createPolicyCheck`) and the composition registers
  it (`wireHost`), taking it away again when the composition ends. It judges writes to any
  space this agent has open, and nothing else: the agent's own datasets are not spaces. It reads the
  record acted on only when the permission needs it, for an author to compare or a field to hold. A
  refusal is shown in a toast as well as rejected, so a store that swallows its own errors still tells
  the person why nothing happened. It is shown once: a write the host's speculative run of an
  operation asks about (`EntityWrite.speculative`, the run that draws it before it lands, or a
  preview) is refused the same way but not shown, since the real run's write is, and a preview's was
  never pressed.
- **A task's agreement.** The same check holds one rule beside the policy: a write setting a task's
  state into a state that asks for agreement, past the space's workflow, is refused with the reason
  `needs-agreement` ("Moving this to Review needs agreement. Ask for the move instead."), and while the
  space's states cannot be read, a write changing a task's state is refused as `unreadable`. The move
  is asked for instead, and the state is written once it has happened (see
  [boards.md](./boards.md), "When a state asks for agreement"). The space store composes the two rules
  into the one check the composition registers.
- **What agreement asks for.** The policy check refuses, to anybody who does not administer the space,
  a write changing what moving work into a task state asks for — a `TaskState`'s `approvals`,
  `approverKind` or `evidence`, the space's `taskWorkflowRule` — and a delete of a `TaskState`, under
  every preset (`AGREEMENT_FIELDS` in `spacePolicy.ts`). Beside the policy rather than in it, since a
  policy only ever allows: under `open`, where a member may edit anything, a member could otherwise
  lower a state's approvals, move their task and put them back. An edit giving those fields the values
  they hold already passes, so a rename that sends the whole state is a rename.
- **Who administers a space** is one answer everywhere (`administers()` in `spacePolicy.ts`): a person
  holding a standing `admin` grant; or, while nobody holds one, the person who made the space. Once
  anybody holds an admin grant the maker is one person among the rest, and when every grant has been
  revoked it falls back to the maker again. The agreement rule above, the operations below and what
  the host offers all ask it. On the host it is the policy store (`stores/PolicyStore.ts`, over
  `stores/policy/`): `canAdministerSpace(id)` for any space the person holds — `null` while that
  space's roles have not been read, which a settings page says rather than guessing — and
  `canAdministerCurrentSpace`, which templates read as `spaceSettings.canAdministerCurrentSpace`. The
  write check the composition registers is the policy store's, then the space store's agreement
  rule.
- **Templates.** `spaceSettings.policy` is the policy in force, with each permission as a sentence.
  `can({ policy: spaceSettings.policy, action, record })` lets a template decide what to offer. It is a
  convenience only: the write is judged again when it is made.

## Judged where records are read

The write check covers what WE writes. A bot (a device key of its owner's that the key log marks as a
bot's) writes through the backend itself, as does anything else holding a key, so each record is also
judged where WE reads it. In a workflow, the backend does not count a bot's vote as its owner's.

- **The rule.** A record counts if its author's **person** could have created it: `judge`, the
  function the write check asks, given `<Entity>.create` and the record. A bot's key speaks for its
  owner's person (`PersonPort.personOf`), so the owner's roles are the bot's.
- **When it is judged.** A person's record, by the rules and roles held at its `createdAt`. A bot's
  (`PersonPort.isBot`, from the bot mark in the key log), by its owner's roles and the rules
  **now**: a bot sets its own `createdAt`, so no time of its records is trusted, and a bot whose owner
  was muted cannot date its next record before the mute. So once an owner loses a role, or is muted,
  everything their bot wrote stops counting, whenever it is dated, and counts again if they get it
  back. What the owner wrote themselves still counts as of when it was written. While the lookup that
  says whether a key is a bot's has failed, its records are held like unreadable rules (the read
  rejects with `RulesUnavailable`) and judged again once it succeeds; a key that resolved to no
  person or to a device is a definite "not a bot".
  **Where the mark is read.** The person's DID document repeats it (`coasys:bot`) only for keys still
  valid, while the `did:key` of an unlinked or revoked key keeps resolving to the person. For a key
  the document does not list, the AD4M adapter reads the key log (`identity.log`), whose event that
  added the key keeps the mark. So unlinking a bot does not turn its records into a device's.
  **The exception:** a bot can still backdate a governance record (`Policy`, `RoleGrant`) into the
  window in which its owner was an admin, because `policyHistory` orders those by `createdAt`.
- **The rules' own records** (`Policy`, `Role`, `RoleGrant`) are judged in an `open` space too, so a
  screen does not show a role or a grant somebody may not write. What builds the rules reads them
  **as stored** (`storedRead`), unjudged: `policyHistory` walks those rows oldest first (at one
  moment grants before versions, then by id) and decides which count, as above. A version or a grant
  is shown where that walk counted it, so two written at one moment are told apart as the walk tells
  them, and neither approves itself. A `Role`, and a record the walk has not seen, is judged as any
  other.
- **Not judged:** `Space`, which says there are rules to read; a record with no author; a dataset
  that is not a space; and, but for the rules' own records, a space whose rules have all been open.
- **While the rules cannot be read**, or the space is still arriving, no record is shown, as no write
  passes, and the reader is told: a read rejects with `RulesUnavailable`, and a live view not yet
  answered is `error`, which a screen reports as it does any failed read. Live views judge again when
  the rules arrive, and ask again after a few seconds where nothing arrives to say they can be read.
  A view that had already answered has no error to give, so it empties until then, its page saying
  why (`unavailable`), which a screen reports in the same way: held back is not deleted. A read over
  several entities carries that through, with none of its other rows, and one whose part failed to
  open stays open for it; asked once, it rejects rather than answering with the rest. A graph takes
  such a page as no answer: it reads again, and shows that read's rejection. A record included under
  one that counts is left out, rather than failing the read of that one.
- **Where.** `@we/entities` holds one **read check** (`registerEntityReadCheck`), registered beside the
  write check (`createPolicyReadCheck`). The backends ask it of `findAll`, `findOne`, `count` and live
  queries, and of the records included under one that counts (`backend-ad4m/src/readChecks.ts`, the
  in-memory entities). Reading the record a write is about to reach is not judged.
- **When the rules change.** A live view is judged again, with no record of its own changing: a mute
  that syncs after a record it predates takes that record away. The check tells the backends
  (`EntityReadCheck.watch`), following each space's `Space`, `Policy` and `RoleGrant` records while a
  view of it is open, on screen or not.
- **Totals.** Where the page is the whole result, its total counts the records that count. A page of a
  longer judged result has no total (`totalCount` is absent, as for a query that asked for none):
  working one out would read every matching record on every change. It says there is more instead
  (`hasMore`), so it is not taken for the whole result.
- **Cost.** In an open space, only the rules' own records. Otherwise one `personOf` per author, which
  the person port caches, and the rules as the write check holds them: live for the space on screen,
  kept a few seconds for any other. A count reads the records it counts. A change to the rules runs a
  space's open live queries again.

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
- **Operations may not write `Policy`, `Role` or `RoleGrant`.** Refused when the manifest is validated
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
- **A second write to a record made earlier in the same operation** must be judged against the record
  as the operation has staged it, with its real author, on every backend. That is a rule each backend
  keeps in its write path, not something the runner passes in: a caller-supplied "record as it stands"
  would be a way round the policy. It holds for any transaction, not only an operation's — see
  `EntityWrite.record` in `@we/entities` — and the conformance suite's `stagedChecks` cases hold
  every backend to it.

## Presets

| Preset      | What it allows                                                                                                                                                                                                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `open`      | Everybody who has joined may do anything. Only admins change the policy or the roles. What a space with no policy reads as, so a space made before policies existed behaves as it did.                                                                                               |
| `community` | Members make things, and authors edit and delete their own. Anybody may move a card between columns or place something on the canvas. Moderators and admins delete anything. The space's settings, its vocabulary and its landmarks are admins'. The `muted` role takes away making. |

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

- **Nothing is private.** A policy has no read permission: whatever counts is visible to everybody in
  the space, and what does not count is only left out by WE. Another app reading the space sees it.
- **Only a record's creation is judged where it is read.** A bot's edit, delete, or relation add or
  remove on a record that already exists is not. (A revocation written onto a grant is, by the walk:
  see above.) What is judged of a person's records is the record's own `createdAt`, as its author
  wrote it, and the walk dates a grant, a revoke and a version the same way, so a bot can still choose
  where among them its own rule records fall.
- **A grant or revoke can be erased.** The walk judges the revoke links it can read, but on AD4M two
  writes can remove them. `RoleGrant.revokedAt` is a plain property, and its setter removes every
  existing `we://revoked_at` link before it adds the new one, so another member's write erases an
  admin's revoke, and the grant counts as held again. The executor also applies a peer's removal of a
  shared link without an authority check, so a raw `removeLinks` can erase a revoke or the grant
  itself. Append-only governance records are the fix
  ([coasys/we#691](https://github.com/coasys/we/issues/691)).
- **Some reads are not judged:** raw link and reference reads, the in-memory backend's `get<Relation>`,
  and aggregates (a query's `$count` projections and scalar results). The backend counts those without
  reading the records, so judging them would mean reading every child of every row in place of the
  count. So a reaction count includes a reaction that would be left out of the list of them, and the
  check that keeps a connection from being removed while something is under it counts a child nobody is
  shown. A page with records left out comes back short, and the rules of a space not on screen can be
  a few seconds old to a read that is not live.
- **Approvals and evidence** belong to workflows (see [workflows.md](./workflows.md)), not to
  permissions. A permission that needs several people to agree, or a record to exist first, is later.
  So is a workflow transition as an action the policy names.
- **Membership is open.** Everybody who has joined is a member, and joining is by link. A permission
  to join comes first after this.
- **Judged by the writer's own app.** The check runs in the app making the write, so it holds where
  every member uses a version of WE that has it. A write made by other software straight to the
  space's data, or by a version from before policies, is not judged as it is made: only what it
  creates is judged, where WE reads it.
- **Who "me" is to the policy.** The viewer is the session's `me.person`, from its one read of who
  this device speaks for (the same read `identity.ownDids` and the identity store come from), and
  never asked of `PersonPort`; the write check, the roles and `spaceSettings.policy` all read it.
- **One person, one key, wherever a backend cannot tell them apart.** Persons are resolved through
  `PersonPort`, which the AD4M adapter answers from the key log (`identity.resolve`), so a write from
  a person's other computer is judged as theirs. `can()` reads a record's author the same way, through
  the host's `personOf`, so it and the write check give one answer, and the composer leaves out no
  edit to a block the viewer wrote on another device. A template's own "is this mine" reads
  `author in identity.ownDids` (see `packages/entities/CONVENTIONS.md`, "`author` is a device").
