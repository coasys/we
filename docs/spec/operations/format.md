# Operations: the format

An operation is a JSON object. This file defines its shape. How each part behaves when the
operation runs is in [Execution](execution.md); the expression language its values use is in
[Expressions](expressions.md).

## Where operations are declared

Operations are declared in a manifest, in an `operations` object beside `entities`:

```json
{
  "version": "3",
  "entities": { "…": "…" },
  "operations": {
    "makeBoard": { "description": "…", "params": {}, "steps": [] }
  }
}
```

The keys of `operations` are **bare names**. A name MUST match `[A-Za-z_][A-Za-z0-9_]*`.

**Namespaces are assigned by the host.** An operation is addressed as `<namespace>.<name>`
(`core.makeBoard`, `polls.vote`). The namespace is the one the host gives whoever declared the
manifest: its own vocabulary, a module's id, an installed bundle's id. A manifest MUST NOT be able to
choose its namespace, and a host MUST NOT let one manifest's operations be registered under another
declarer's namespace. A namespace MUST match `[a-z][a-z0-9-]*`.

> **Why.** If a manifest could name its namespace, a bundle could register `core.createPost` and
> every caller of the real one would run the bundle's.

## An operation definition

```json
{
  "description": "A board and a column under it for each column given.",
  "params": {
    "title": { "type": "string", "required": true },
    "columns": { "type": "list", "required": true }
  },
  "errors": { "untitled": "A board needs a title." },
  "steps": [
    { "check": { "condition": { "$": "trim(title) != ''" }, "error": "untitled" } },
    {
      "create": { "as": "board", "entity": "CollectionBlock", "fields": { "kind": "board", "title": { "$": "title" } } }
    },
    {
      "forEach": {
        "in": { "$": "columns" },
        "as": "col",
        "steps": [
          {
            "create": {
              "as": "column",
              "entity": "CollectionBlock",
              "fields": { "kind": "column", "title": { "$": "col.title" } }
            }
          },
          {
            "link": {
              "entity": "CollectionBlock",
              "id": { "$": "board.id" },
              "relation": "children",
              "target": { "$": "column.id" }
            }
          }
        ]
      }
    }
  ],
  "returns": { "$": "board.id" }
}
```

| Key           | Required | Value                                                                                                                                                 |
| ------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `description` | yes      | One sentence saying what the operation does, for a person or a language model deciding whether to call it.                                            |
| `params`      | no       | An object of param name to [param](#params).                                                                                                          |
| `errors`      | no       | An object of error name to a person-readable message: the precondition errors its `check` steps raise. Each name MUST match `[A-Za-z_][A-Za-z0-9_]*`. |
| `steps`       | yes      | A list of [steps](#steps), run in the order written.                                                                                                  |
| `returns`     | no       | A [value](#values) evaluated after the last step and handed to the caller.                                                                            |
| `serial`      | no       | An [expression](#values) over the params naming the queue an invocation joins: see [Serial](#serial).                                                 |
| `agreement`   | no       | Others must agree before it runs: see [Agreement](#agreement). Requires spec 1.5.                                                                     |

**Objects are strict.** An operation definition, a param and every step body MUST NOT carry a key
this spec does not define. An implementation MUST refuse a definition that does (as a static
`malformed` error), not ignore the key.

> **Why.** An implementation that dropped an unknown key would run a different operation from the
> one written: a misspelt `when` would make a guarded step unconditional.

## Serial

```json
{ "serial": { "$": "'signal ' + node + ' ' + signalType" } }
```

`serial` is an expression token whose expression reads only the operation's params. Its value for an
invocation, when it is a non-empty string or a finite number (as text), is the invocation's **queue
key**; any other value means the invocation joins no queue. Two operations whose keys come out as the
same text share the queue: a give and a take-back of one reaction declare the same key.

What a host does with the key is in [Execution](execution.md#serial): invocations with the same key in
the same dataset run one after another.

> **Why.** An operation that reads before it writes cannot defend itself against a second invocation
> reading at the same moment: both find the same stored reaction, and each makes a replacement. A
> transaction does not help — each run is atomic and both are correct on their own. The order has to
> be kept by whoever starts the runs, and the definition is the place that knows which runs touch the
> same thing.

## Agreement

```json
{
  "description": "Vote in a poll, once two members agree.",
  "params": { "poll": { "type": "string", "required": true }, "option": { "type": "string", "required": true } },
  "steps": [{ "create": { "entity": "PollVote", "fields": { "poll": { "$": "poll" }, "option": { "$": "option" } } } }],
  "agreement": { "count": 2, "from": { "role": "member" }, "on": { "param": "poll", "entity": "Poll" } }
}
```

An operation with `agreement` does not run when it is invoked. Invoking it opens a run of the
**one-step workflow** it is short for, keeping the args, and answers pending; others agree, or vote
against, through that run; once the agreement holds, the ask that makes it hold runs the operation
with the args the run kept ([Execution: needing agreement](execution.md#needing-agreement)).

| Key     | Value                                                                                                                                                                                                                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `count` | How many distinct people must agree, the invoker's own call counted: a whole number, at least 1. With `from`, only people it names count.                                                                                                                                                               |
| `from`  | Who counts toward `count`, as a consensus rule's `of` ([Workflows: consensus rules](../workflows/definition.md#consensus-rules)): `{ "role" }`, `{ "part" }` (an involvement kind on the record `on` names), `{ "slot" }` (wired by the space), a query naming people, or `"members"`. Absent: anybody. |
| `rule`  | A consensus rule, in place of `count` and `from`: `{ "atLeast" }`, `{ "ratio" }`, `{ "majority" }`, `{ "every" }`, `{ "noVeto" }`, `{ "allOf" }`, `{ "anyOf" }`.                                                                                                                                        |
| `on`    | The record the operation is on: `{ "param", "entity" }`, the param naming it and its record type. What a `{ "part" }` counts in, what the run is listed on, and the first record of its closed list. Absent: the operation is on no record.                                                             |

Exactly one of `count` and `rule`. The workflow it is short for is derived from the definition alone,
so every host derives the same one:

| Workflow member | Value                                                                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`          | The qualified name's letters and digits, each word after the first capitalised: `polls.vote` is `pollsVote`, `my-app.close_poll` is `myAppClosePoll`. |
| `entities`      | `[on.entity]`, or `[]`.                                                                                                                               |
| `operation`     | The operation's qualified name.                                                                                                                       |
| `states`        | `proposed`, then `agreed`: final, requiring the agreement as an approvals `rule` (a count read as `{ "atLeast": count, "of": from }`).                |
| `onComplete`    | On `agreed`: the operation, with each declared param read from the run's params (`{ "$": "receipt.params.<param>" }`).                                |
| `transitions`   | `proposed` to `agreed`.                                                                                                                               |

A space's policy judges the run's actions under that name: `pollsVote.start` and
`pollsVote.agreed.propose` for invoking, `pollsVote.agreed.vote` for agreeing or voting against,
`pollsVote.complete` for running it ([Policy: format](../policy/format.md)).

The operation runs as a workflow's completion, so it reads only within the
[closed list](execution.md#the-closed-list); the [static checks](#static-checks) refuse one that
could not, and one whose `agreement` is not of this form.

### Covering an agreement

Any workflow may call the operation on completion, and it then runs only when the rule entering that
state takes ([Workflows: consensus rules](../workflows/definition.md#consensus-rules); a `count` read
as `{ "atLeast": count, "of": from }`, and a state asking for nothing as `{ "atLeast": 1 }`) **covers**
the operation's own: asks at least as much, whoever holds a role when it is judged. Rule `r` covers
rule `a` when one of these holds, and otherwise does not:

- `a` is an `allOf`, and `r` covers every rule in it;
- `r` is an `anyOf`, and every rule in it covers `a`;
- `r` is an `allOf`, and some rule in it covers `a`;
- `a` is an `anyOf`, and `r` covers some rule in it;
- `a` is `{ "atLeast": 1 }` of anybody, which every move takes;
- `a` is `{ "atLeast": n, "of": w }`, and `r` is an `atLeast` of at least `n`, or `n` is 1 and `r` is a
  `majority`, counting the same people, or anybody's agreement is enough for `a`;
- `a` and `r` count the same people, and `r` is the same form (a `ratio` at least as large), or `r` is
  `every` and `a` is a `ratio` or `noVeto`.

Two `of`s count the same people when they are the same value, a role or a part read as the query it
stands for. A slot covers only the same slot: what it is wired to can change.

## Params

```json
{ "type": "string", "required": true, "description": "The record voted on." }
```

| Key           | Required | Value                                 |
| ------------- | -------- | ------------------------------------- |
| `type`        | yes      | One of the types below.               |
| `required`    | no       | Boolean, default `false`.             |
| `description` | no       | Text for whoever calls the operation. |

| Type      | Accepts                                   |
| --------- | ----------------------------------------- |
| `string`  | A JSON string.                            |
| `number`  | A finite JSON number.                     |
| `boolean` | `true` or `false`.                        |
| `list`    | A JSON array.                             |
| `object`  | A JSON object (not an array, not `null`). |
| `json`    | Anything.                                 |

A param name MUST match `[A-Za-z_][A-Za-z0-9_]*`, MUST NOT be `invoker`, `invokerDids` or `invokedAt`
(the names every invocation binds, so no caller can supply them), and MUST NOT
be an expression keyword (`true`, `false`, `null`, `in`). How args are checked against params is in
[Execution: args](execution.md#args).

## Values

Wherever this spec says a field takes a **value**:

- a JSON object of exactly one key, `$`, whose value is a string, is an **expression**:
  `{ "$": "board.id" }`. It is evaluated by the rules in [Expressions](expressions.md) over the
  names bound where it sits ([Execution: names](execution.md#names-and-scope));
- any other JSON object or array is evaluated entry by entry, so an object or a list MAY hold
  expressions at any depth: `{ "kind": "board", "title": { "$": "title" } }`;
- anything else is a literal and means itself.

`{ "$": … }` is the only spelling of an expression. A string is always a literal, whatever it
contains.

A **where-object** is a value whose evaluated result is read by the rules of
[The where-object](expressions.md#the-where-object).

## Steps

A step is a JSON object with **exactly one verb key**, whose value is the step's body, and
optionally a `when`:

```json
{
  "when": { "$": "count(found) == 0" },
  "create": { "as": "made", "entity": "Tag", "fields": { "slug": { "$": "slug" } } }
}
```

The verbs are a **closed set**: `find`, `create`, `update`, `delete`, `link`, `unlink`,
`setRelation`, `forEach`, `check` and `call`. An implementation that meets any other key on a step
MUST refuse the operation.

`when`, on any step, is a value. The step runs only when it evaluates to a truthy value
([truthiness](expressions.md#truthiness)).

An `as` names the step's result for the steps after it. An `as` MUST match `[A-Za-z_][A-Za-z0-9_]*`
and MUST NOT be an expression keyword.

In the tables below, _value_ means a [value](#values); _entity_ means either a literal entity name
or an expression together with a `oneOf` ([Chosen entities](#chosen-entities)); a field marked
**required** MUST be present (a present key whose value is `null` counts as present for the format,
and is read at run time as no value).

### `find`

Reads records of one entity from committed state.

| Key      | Required | Value                                                                                                |
| -------- | -------- | ---------------------------------------------------------------------------------------------------- |
| `as`     | yes      | The name its result is bound to.                                                                     |
| `entity` | yes      | A literal entity name. Not an expression.                                                            |
| `where`  | no       | A where-object.                                                                                      |
| `order`  | no       | A literal object of field name to `"asc"` or `"desc"`.                                               |
| `limit`  | no       | A value giving a whole number ≥ 0.                                                                   |
| `scope`  | no       | A [scope](#scope).                                                                                   |
| `one`    | no       | Boolean. When true the result is exactly one record or the step fails.                               |
| `expect` | no       | Boolean. When true the find is read again before commit and the operation fails if its answer moved. |

#### Scope

Restricts a find to records held under one anchor record through one of its relations.

| Key          | Required | Value                                                                                                                        |
| ------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `anchor`     | yes      | The anchor's entity name. An abstract entity means any entity holding the relation.                                          |
| `via`        | yes      | The anchor's relation whose members are this find's records.                                                                 |
| `anchorId`   | yes      | A value giving the anchor record or its id.                                                                                  |
| `levels`     | no       | A non-empty list of positive integers: walk the relation depth by depth, keeping at most that many per record at each depth. |
| `transitive` | no       | `true`: walk the relation to the bottom.                                                                                     |

`levels` and `transitive` MUST NOT both be given. Either way the result is flat: every record
reached, at any depth, and nothing about where it sits. There is one anchor; a list of anchors is
not part of this version.

### `create`

Creates one record.

| Key        | Required                    | Value                                                                                                                                                                                                                                                |
| ---------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `as`       | no                          | The name the created record is bound to.                                                                                                                                                                                                             |
| `entity`   | yes                         | An entity.                                                                                                                                                                                                                                           |
| `oneOf`    | with an expression `entity` | See [Chosen entities](#chosen-entities).                                                                                                                                                                                                             |
| `fields`   | yes                         | An object of field name to value, or one expression giving the whole object.                                                                                                                                                                         |
| `parent`   | no                          | `{ "id": value, "relation": name, "entity"?: name }`: a record this one is created under, through the parent's to-many relation `relation`. `entity` names the parent's entity where the relation's name alone does not decide it. `id` is required. |
| `identity` | no                          | A literal non-empty list of field names: the record's **identity**. Its id derives from the entity and these fields' values rather than from the invocation ([Identity ids](execution.md#identity-ids)).                                             |
| `inverse`  | no                          | `true`: a run asked for its inverse may record deleting this record again as what undoes it ([Inverses](execution.md#inverses)). The entity MUST be a literal [leaf](#leaves).                                                                       |

`fields` MUST NOT name `id`: a created record's id is derived ([Ids](execution.md#ids)). The same
holds for `update`.

**Identity.** A record type whose records are one per value of some fields (a task state per slug,
a role per slug) says so on its creates: `"identity": ["slug"]`. The create's `entity` MUST be a
literal name; each field MUST be a property or a to-one relation of that entity, named once, and
given in a literal `fields`. Every create of the same identity, by any invocation on any node, names
the same record: a second one is refused as `recordExists`, and on a backend that merges what
several nodes wrote, the writes land on one record rather than making two.

> **Why on the create.** The id has to be known when the record is made, by whoever makes it, with
> no read: a read sees only what this node has, and two nodes naming the same thing at once would
> each see nothing and make one each. The name is the model's (the `identity` contract of the shared
> model spec), for the same meaning: these fields say which record this is.

### `update`

Edits one record's fields.

| Key      | Required                    | Value                                                                  |
| -------- | --------------------------- | ---------------------------------------------------------------------- |
| `entity` | yes                         | An entity.                                                             |
| `oneOf`  | with an expression `entity` | See [Chosen entities](#chosen-entities).                               |
| `id`     | yes                         | A value giving the record or its id.                                   |
| `fields` | no                          | An object of field name to value, or one expression giving the object. |
| `unset`  | no                          | A literal list of property names to clear.                             |

### `delete`

| Key           | Required                    | Value                                                                                                                                                                                       |
| ------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `entity`      | yes                         | An entity.                                                                                                                                                                                  |
| `oneOf`       | with an expression `entity` | See [Chosen entities](#chosen-entities).                                                                                                                                                    |
| `id`          | yes                         | A value giving the record or its id.                                                                                                                                                        |
| `own`         | no                          | `true`: only a record the invoker made, from any of `invokerDids`. A field's name: only a record whose field is one of them.                                                                |
| `inverse`     | no                          | `{ "fields": [names], "parent"?: { "id", "relation", "entity"? }, "unless"?: where }`: what a run keeps so an undo can make the record again. The entity MUST be a literal [leaf](#leaves). |
| `duplicateOf` | no                          | A value giving the record this one duplicates, or its id. With it, `same` and `under` are required.                                                                                         |
| `same`        | with `duplicateOf`          | A literal list of field names the two records must hold alike.                                                                                                                              |
| `under`       | with `duplicateOf`          | `{ "anchor", "via", "anchorId" }`, as a find's [scope](#scope): the parent both must be under.                                                                                              |
| `unanswered`  | no                          | A literal list naming every to-many relation of the entity: the record must hold nothing in any of them.                                                                                    |

`own` is what taking back one's own part says (a reaction withdrawn, an answer replaced, oneself
taken off a task): the run refuses to delete a record that is not the invoker's, and the
[effect summary](execution.md#the-effect-summary) does not count the step as destructive. `true`
asks who made the record. A field's name asks who the record is about, whoever made it: an
involvement somebody else put the invoker on is still the invoker's to come off.

`inverse` keeps, before the record goes, the `fields` it names as they stand, the record it was under
(`parent`, evaluated like a create's), and `unless`, a where (evaluated now) that an undo asks under
that parent: matching anything, the record is back already and the undo makes no second one. The
effect summary counts the step as `deleteRestorable`, which is not destructive: what it removes is a
leaf, and the run keeps how to make it again.

`duplicateOf` heals a duplicate: the run deletes the record only when the one it names is another
record of the entity, both are found under `under`, and they hold the same value in every `same` field
([Execution](execution.md#delete)). What it removes is said again by a record that stays, so the
effect summary counts it as `deleteDuplicate`, which is not destructive, and an undo has nothing to
put back.

`unanswered` deletes a record only while it holds nothing at all: nobody has answered it, reacted to
it or put anything in it. The run checks it; the summary counts it as `detach`, which is not
destructive. The list names every to-many relation the entity has, so the rule cannot be narrowed to
the relations that happen to be empty.

A delete says at most one of `own`, `inverse`, `duplicateOf` and `unanswered`.

> **Why these, and no wider rule.** Each is a promise the run checks about what is lost: the
> invoker's own record, a leaf kept to make again, a record another restates, a record holding
> nothing. "A record nothing points at" in general would make deleting an unanswered post silent for
> every template; holding nothing at all is narrower, since a post holds its own blocks.

### Leaves

A **leaf** is an entity an undo can delete and make again without breaking anything: it holds no
records (it declares no to-many relation, inherited ones included), no relation of any entity in view
names it or an entity it extends as its `target`, and no `create` in view is made under one of its
records (`parent.entity`). A relation with no target names no entity and does not count. Only a leaf's
creates and deletes may carry `inverse`.

> **Why the rule is static.** `inverse` makes a delete not destructive, so the host does not confirm
> it. Were it allowed on a record others point at, an operation could delete a post without asking
> and call it undoable, while the undo would bring back a post whose replies pointed nowhere.

### `link` and `unlink`

Add one record to, or take one out of, a to-many relation.

| Key        | Required                    | Value                                                                                                              |
| ---------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `entity`   | yes                         | An entity: the entity of the record holding the relation.                                                          |
| `oneOf`    | with an expression `entity` | See [Chosen entities](#chosen-entities).                                                                           |
| `id`       | yes                         | A value giving the holding record or its id.                                                                       |
| `relation` | yes                         | A literal relation name, or an expression giving one.                                                              |
| `target`   | yes                         | A value giving the member record or its id.                                                                        |
| `strict`   | no                          | Boolean, default `false`. Strict `link` fails when the target is already a member; strict `unlink` when it is not. |

> **Why strict and lenient.** LD Patch's `AddNew` and `DeleteExisting`: a lenient write states the
> end state and is idempotent; a strict one also asserts the state it started from.

`unlink` takes one more key:

| Key      | Required | Value                                                                                                                                                                                                                    |
| -------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `moveTo` | no       | A value giving a record of the same entity, or its id: the holder the target moves to, through the same relation, in the same step. With it, `id` may give no value, and the step then only puts the target in `moveTo`. |

An `unlink` with `moveTo` is a **move**: the target leaves `id` and is held by `moveTo`, and the
run cannot end with it held by neither ([Execution](execution.md#link-and-unlink)). So the [effect
summary](execution.md#the-effect-summary) records it as a move and does not count it as destructive.
`moveTo` on any other step is a key that step does not have, and is refused.

> **Why one step, not an `unlink` and a `link`.** Two steps say nothing about each other: the
> summary has to read the `unlink` as a removal, since nothing ties it to the `link` beside it, and
> every drag from one column to another would be confirmed as destructive. One step that names both
> holders lets the summary see what the run will check, as `own` does for a delete.

### `setRelation`

Replaces a to-many relation's whole membership, in order.

| Key        | Required                    | Value                                                              |
| ---------- | --------------------------- | ------------------------------------------------------------------ |
| `entity`   | yes                         | An entity.                                                         |
| `oneOf`    | with an expression `entity` | See [Chosen entities](#chosen-entities).                           |
| `id`       | yes                         | A value giving the holding record or its id.                       |
| `relation` | yes                         | A literal relation name, or an expression giving one.              |
| `targets`  | yes                         | A value giving a list of records or ids: the whole new membership. |
| `keep`     | no                          | `true`: members `targets` leaves out stay, after it.               |

With `keep`, `targets` is the order wanted for the members it names, and every member it leaves out
follows them in the order it held: the step orders and adds, and never removes, which is what a drag
reordering a column or a board says. The effect summary records it as an addition only.

### `forEach`

Runs its steps once per item of a list.

| Key     | Required | Value                                                                                             |
| ------- | -------- | ------------------------------------------------------------------------------------------------- |
| `in`    | yes      | A value giving a list.                                                                            |
| `as`    | yes      | The name each item is bound to inside the body.                                                   |
| `key`   | no       | An expression over the item giving its stable identity. Default: the item's `id`, else its `key`. |
| `steps` | yes      | A list of steps: the body.                                                                        |

`forEach` steps nest at most **three** deep within one definition. A `forEach` binds no name after
itself; its `as` is visible only inside its body.

> **Why no recursion.** A tree is passed flattened by the caller, or found with a scope walk
> (`levels`, `transitive`). A bounded nesting keeps every operation's cost and its effect summary
> finite.

### `check`

Fails the operation with a named error when a condition is false.

| Key         | Required | Value                                        |
| ----------- | -------- | -------------------------------------------- |
| `condition` | yes      | A value.                                     |
| `error`     | yes      | A name declared in the operation's `errors`. |

### `call`

Runs another operation within this one.

| Key         | Required | Value                                                                 |
| ----------- | -------- | --------------------------------------------------------------------- |
| `as`        | no       | The name the called operation's `returns` is bound to.                |
| `operation` | yes      | A qualified name, matching `[a-z][a-z0-9-]*\.[A-Za-z_][A-Za-z0-9_]*`. |
| `args`      | no       | An object of param name to value.                                     |

The graph of calls, followed through every namespace, MUST be acyclic.

### Chosen entities

Every write verb (`create`, `update`, `delete`, `link`, `unlink`, `setRelation`) takes `entity` as
either a literal name or an expression. An expression `entity` MUST come with `oneOf`, a non-empty
list of what the expression's value may be, each entry being either:

- an entity name, or
- a category: `{ "category": "blockable" }` or `{ "category": "any" }` ([categories](README.md#the-data-model)).

A literal `entity` MUST NOT carry `oneOf`.

With a category in `oneOf`, the members are not all known when the operation is written, so:

- a `create` or `update` MUST take `fields` as one expression, not a literal field map;
- an `update` MUST NOT use `unset` (it clears a field by giving it `''` or `null`).

With only names in `oneOf`, a literal field map MUST name only fields every listed entity has.

> **Why.** A post's blocks are whichever block types the host has registered, including a module's
> that the operation's author never saw. Naming the category lets the operation write them; checking
> the value at run time keeps it from writing anything else.

## Static checks

An implementation MUST refuse to register a manifest whose operations break any of these, and
SHOULD report each problem with a path to it (`operations.vote.steps.2.forEach.steps.0.create.fields.text`):

1. The structure above: strict objects, required keys, the closed verb set, `levels` with
   `transitive`, `moveTo` on an `unlink` only.
2. Every name an expression reads is bound where it reads it ([Names and
   scope](execution.md#names-and-scope)).
3. No `as` reuses a name already visible where it is bound (a param, `invoker`, `invokerDids`,
   `invokedAt`, an earlier step's `as`, an enclosing loop's item). No param is named `invoker`,
   `invokerDids` or `invokedAt`, and no param or `as` is an expression keyword.
4. Every expression parses ([Grammar](expressions.md#grammar)) and calls only core functions, each
   with an argument count its signature allows ([Core functions](expressions.md#core-functions)).
5. Every entity named, in a step or a `oneOf`, is known, counting inherited properties and relations;
   every `oneOf` entry is a name or a known category.
6. No write names an access-control entity ([Protected entities](execution.md#protected-entities)).
7. A `create` does not create an abstract entity, and gives every required property that has no
   default, where `fields` is a literal map. No `create` or `update` names `id` in a literal `fields`.
8. Every field named in a literal `fields`, `where` or `order` exists on its entity; `where` and
   `order` may also name the record metadata (`id`, `author`, `createdAt`, `updatedAt`, `timestamp`).
   A `some`/`none` clause in a `where` is checked against the relation's target entity, where the
   relation names one.
9. Every property in `unset` exists and is not required.
10. A literal `relation` on `link`, `unlink` or `setRelation`, and a `parent.relation` with a
    `parent.entity`, is a to-many relation of its entity. A `parent.relation` without `entity` is a
    relation some known entity declares. A `scope.via` is a relation of `scope.anchor`.
11. Every `check.error` is declared in `errors`.
12. Every `call` names a known operation, passes only params it declares, and passes every one it
    requires. The operation it names has no [`agreement`](#agreement), since only the completion of one
    runs it. The call graph is acyclic.
13. `forEach` nests at most three deep. A `forEach` without `key` whose `in` is a literal list has
    an `id` or a `key` on every item.
14. A `create` with `identity` names a literal entity, and each identity field once, each a property
    or a to-one relation of the entity and, where `fields` is a literal map, given in it.
15. `serial` is an expression token, and every name it reads is a param.
16. A `create` or `delete` with `inverse` names a literal entity that is a [leaf](#leaves) among
    every entity in view; every field a delete's `inverse.fields` names exists on the entity, and its
    `inverse.unless` is checked as a `where` is.
17. A `delete` says at most one of `own`, `inverse`, `duplicateOf` and `unanswered`. `duplicateOf`
    comes with `same` and `under`, and they come only with it; every `same` field exists on the
    entity, and `under.via` is a relation of `under.anchor`. `unanswered` is on a literal entity and
    names exactly its to-many relations, every one.

An operation a workflow's final state calls on completion is checked once more, when the workflow is
installed, for the [closed list](execution.md#the-closed-list): every `find` in it or in an operation
it calls is scoped or names its records by `id`. No operation it calls has an `agreement`, and the rule
entering the state takes [covers](#covering-an-agreement) its own, if it has one. An operation nobody calls on completion is not held
to that.

An operation with [`agreement`](#agreement) runs only as such a completion, so it is held to that when
it is registered: every `find` in it or in an operation it calls is scoped or names its records by
`id`. Its `agreement` has exactly one of `count` (a whole number, at least 1, with an optional `from`
naming who counts) and `rule` (a consensus rule of one of its forms), and an `on` whose `param` is a
declared param and whose `entity` is known.

Checks 5 and 8 to 10 do not apply to the members of `{ "category": "any" }`, which nothing in view
stands for, nor to a `relation` given as an expression: those are judged by the backend when the
step runs. Entities declared outside the manifest that the operations may use (the host's own
vocabulary, a bundle's other record types) count as known when the host supplies them.

---

Implemented by: [`manifest.ts`](../../../packages/backend-system/shared/src/manifest.ts)
(`OperationDefinition`, `operationsSchema`),
[`validate.ts`](../../../packages/entities/src/operations/validate.ts) (`validateOperations`),
[`registry.ts`](../../../packages/entities/src/operations/registry.ts) (namespaces).
Pinned by: [`entities/tests/operations.test.ts`](../../../packages/entities/tests/operations.test.ts)
("static checks", "a serial key", "the core operations").
