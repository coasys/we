# Template format: handlers and local state

Handlers are what a template does: a closed set of verbs, each a token, run when an element fires an
event. Local state is the template's own memory, declared on a node and written only by handlers.

## Event props

A prop whose name is `on` followed by an upper-case letter (`onClick`, `onInput`, `onSelect`) is an
**event prop**. Its value is a handler token or a list of them. On an element the renderer binds it
to the event named by the rest of the prop's name in lower case (`onClick` is `click`,
`onOpenChange` is `openchange`); to a component it is handed as a callback under its own name.

- **A list** runs its entries in order, each resolved when the event fires, so a `$if` in it reads
  state as it is then.
- **The event** is the first argument the element or component called the handler with, bound as
  `event` for every expression the handler evaluates.
- A handler never passes the event on by itself: an action gets only the arguments written
  ([`$invoke`](#invoke)).

Whether a handler may run at all depends on who caused the event ([Gestures](safety.md#gestures)).

### Reading position

Two event props are the renderer's own, on a node of any type, and answer no event of the element:

- **`onInView`** runs when the node reaches the **reading line**, a line across the viewport about
  two-fifths of the way down. A node already on it when it is first drawn is told once.
- **`onOutOfView`** runs when the node leaves the line.

Each runs on the change only. `event.type` is `inview` or `outofview`. Nobody causes either, so
neither is a [gesture](safety.md#gestures): they suit `$setLocal`, as for an index that follows the
reader. A renderer that cannot observe the position runs neither.

---

Implemented by: [`readingLine.ts`](../../../packages/schema-system/frameworks/solid/src/readingLine.ts).

## The handler tokens

| Token                              | Does                                                              |
| ---------------------------------- | ----------------------------------------------------------------- |
| [`$invoke`](#invoke)               | Calls an action in the bag, with lifecycle callbacks.             |
| [`$setLocal`](#setlocal)           | Sets a local field to a value, or merges into an object field.    |
| [`$toggleLocal`](#togglelocal)     | Flips a boolean field.                                            |
| [`$toggleLocalIn`](#togglelocalin) | Adds a value to a list field, or removes it.                      |
| [`$callLocal`](#calllocal)         | Calls the function a `function` field holds.                      |
| [`$touch`](#touch)                 | Marks a field, or every field of the scope, as touched.           |
| [`$resetLocal`](#resetlocal)       | Puts one field, or every field of the scope, back to its initial. |
| [`$if`](#handler-if)               | Runs one handler or another, by a condition read when it fires.   |

Each token is closed: it carries the keys given for it and no others. A handler that names a local
field the scope does not declare does nothing, and a validator reports it.

---

Implemented by: [`dispatcher.ts`](../../../packages/schema-system/shared/src/propResolvers/dispatcher.ts),
[`local.ts`](../../../packages/schema-system/shared/src/propResolvers/local.ts),
[`zodSchemas.ts`](../../../packages/schema-system/shared/src/zodSchemas.ts) (`zPropToken`).
Pinned by: render vector `render.handler.array`;
[`semanticValidation.test.ts`](../../../packages/schema-system/shared/tests/semanticValidation.test.ts).

## `$invoke`

```json
{
  "$invoke": "record.update",
  "args": ["TaskBlock", { "$": "task.id" }, { "status": "done" }],
  "onSuccess": [{ "$setLocal": "editing", "value": false }]
}
```

`$invoke` is a dot path into the bag: every segment but the last walks to an object, and the last
names the action on it (`modules.notes.toggle` is the action `toggle` of `modules.notes`). The
action is **called with exactly `args`**, each resolved when the handler fires, and with no arguments
when there is no `args`.

- An `args` entry that is an expression reading `event`, `arg` or `result` is evaluated with the
  event bound; any other value is resolved as values are ([Values](values.md)). Reactive values are
  read: the action receives plain values.
- A path naming nothing in the bag (no such store, no such action, or one the bag does not grant)
  does nothing, and nothing else breaks. A validator reports an unknown store or action.

### How an action ends

Every `$invoke` ends one of three ways, whatever the action: a record write,
a declared operation, a workflow move, a host action. Each has a list of handlers:

| Ends      | Means                                                                | Runs        | `result` is                                   |
| --------- | -------------------------------------------------------------------- | ----------- | --------------------------------------------- |
| `done`    | It happened.                                                         | `onSuccess` | What the action answered (a new id, a record) |
| `pending` | It was asked and recorded, and happens later by itself, or does not. | `onPending` | `{ status: "pending", why, … }`               |
| `refused` | Nothing happened.                                                    | `onRefused` | `{ status: "refused", why, message? }`        |

`onFinally` runs after any of them, with `result` the outcome (`{ status, why?, value? }`). `message`
is a sentence for a person. `why` is the kind:

| `why`         | Ends                 | Because                                                                                                                                                                                                                      |
| ------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `approvals`   | `pending`            | A move, or an operation that needs agreement, waits for it ([Workflows: moves](../workflows/moves.md#outcomes), [Operations: agreement](../operations/format.md#agreement)).                                                 |
| `unconfirmed` | `pending`            | The backend has not said yet; what happened arrives by watching.                                                                                                                                                             |
| `stalled`     | `pending`            | Two agreed moves wait on each other, and one has to be withdrawn.                                                                                                                                                            |
| `held`        | `pending`            | The move into a final step is agreed and recorded, but completing it was refused to this person, or the operation it runs failed ([Workflows: moves](../workflows/moves.md)).                                                |
| `declined`    | `refused`            | The person declined the host's confirmation ([Confirmation](safety.md#confirmation-of-destructive-actions)).                                                                                                                 |
| `no-gesture`  | `refused`            | Nobody asked ([Gestures](safety.md#gestures)).                                                                                                                                                                               |
| `failed`      | `refused`            | It broke, with no reason of its own.                                                                                                                                                                                         |
| any other     | as its `status` says | For a refusal, the reason the refusing spec names: a policy's (`not-permitted`, `condition`, …, [Policy: refusals](../policy/judgement.md#refusals)), a move's (`not-allowed`, `unmet`), an operation's (`recordExists`, …). |

- New `why` values are added without a new version. A template MUST handle one it does not know by
  its status: an unknown refusal is a refusal.
- A host MUST end every call it runs in exactly one of the three, and MUST NOT run more than one of
  `onSuccess`, `onPending` and `onRefused` for it. An action that throws is `refused`, `why` being
  its own reason where it carries one, else `failed`.
- An action answering at once ends at once, and its handlers run then; one answering later ends when
  it settles. Handlers run as part of the gesture that started the call ([Gestures](safety.md#gestures)).
- A value an action answers that merely has a `status` key (a task record) is `done` with that value:
  a host builds an outcome, it never reads one off a value.

What actions exist, what they take and what they answer are the bag's: the host's
[profiles](../host-contracts/README.md) and the modules' stores ([Catalogs](catalogs.md)). Two families of action are neutral and specified
elsewhere: `record.create`, `record.update` and `record.delete`, which write one record of the data
model, and `ops.<namespace>.<name>`, which runs a declared operation
([Operations](../operations/README.md)).

**Previewing an operation, and remembering it for undo.** An `ops.<namespace>.<name>` call takes an
options object as its second argument. Besides `dataset`, it may carry:

| Option            | Value                    | What it does                                                                                                                                                                  |
| ----------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preview`         | a key, text              | Runs the operation as a preview ([Operations: previewing](../operations/execution.md#previewing)): nothing is written, and the action answers with what it would, or nothing. |
| `end`             | `true`, with `preview`   | Stops drawing the preview under the key.                                                                                                                                      |
| `replacesPreview` | a key, or a list of keys | On a real call: the previews it replaces, taken away in the same change that draws the call's own writes.                                                                     |
| `history`         | a key, text              | On a real call: remember what undoes it under the key, in the [history contract](../host-contracts/members.md) (`history.undo(key)`). The key is the template's own.          |
| `label`           | text, with `history`     | What the act is called where undo is offered ("move 3 cards").                                                                                                                |
| `coalesce`        | text, with `history`     | Calls under the same key and `coalesce`, with nothing undone between them, are one act.                                                                                       |

```json
{
  "$invoke": "ops.core.editRecord",
  "args": [
    { "entity": "Placement", "id": { "$": "p.id" }, "fields": { "color": { "$": "event.detail" } } },
    { "preview": { "$": "'colour ' + p.id" } }
  ]
}
```

- A preview is drawn only in the reads of the surface whose template asked for it, and never in
  chrome's, another template's or another panel's. So a template can draw unwritten state only
  where it could draw anything anyway.
- It needs no gesture and is never confirmed, even for an operation the host confirms: it writes
  nothing. A refusal of it is not reported to the person.
- It still needs the operation's group: an operation the bag does not hold is not there to call.
- The key is the template's own, with no default, so two unrelated previews never share one. A later
  preview under the same key replaces the earlier one.
- A host that does not preview answers a preview with nothing and draws nothing.
- `history` records nothing for a preview. A run that cannot be undone records nothing either, and
  one that deletes what it cannot put back clears the key: an older act under it may name what is
  gone.

> **Why exactly `args`.** When an `$invoke` without `args` was handed whatever the element emitted,
> every action's signature was coupled, unseen, to every element's event shape: a button's click
> arrived as the first argument of any action with an optional one.

---

Implemented by: [`invoke.ts`](../../../packages/schema-system/shared/src/propResolvers/invoke.ts),
[`outcome.ts`](../../../packages/schema-system/shared/src/outcome.ts);
previews by `operationNamespaces` in
[`templateSurface.ts`](../../../packages/app-shell/src/shared/registries/templateSurface.ts).
Pinned by: [`invoke.test.ts`](../../../packages/schema-system/shared/src/propResolvers/invoke.test.ts),
[`invokeOperation.test.ts`](../../../packages/app-shell/tests/invokeOperation.test.ts) (previews);
render vectors `render.handler.invoke`, `render.handler.invoke-no-args`,
`render.handler.invoke-event-detail`, `render.handler.on-success`, `render.handler.on-refused`,
`render.handler.on-pending`, `render.handler.refused-typed`, `render.handler.status-is-a-value`,
`render.handler.sync-done`, `render.handler.missing-method`.

## `$setLocal`

```json
{ "$setLocal": "query", "value": { "$": "event.detail" } }
{ "$setLocal": "draft", "merge": { "title": { "$": "event.detail" } } }
```

With `value`: sets the field to the value, evaluated when the handler fires. `value` is a literal
unless it is an expression; any other token object inside a literal is stored as the object it is.
With `merge`: shallow-merges each key's value into an object field, each a literal or an expression.

A `$queries` name cannot be set: the handler does nothing.

Pinned by: render vectors `render.handler.set-local`, `render.handler.set-local-event`,
`render.handler.set-local-merge`.

## `$toggleLocal`

`{ "$toggleLocal": "open" }` sets the field to the negation of its current value's truthiness.

Pinned by: render vector `render.handler.toggle-local`.

## `$toggleLocalIn`

`{ "$toggleLocalIn": "collapsed", "value": { "$": "group.id" } }` reads the field as a list (no value
and `null` as `[]`) and, when it holds an entry equal to `value` (by `==`, with NaN equal to NaN),
writes it back without that entry, otherwise with `value` appended. `value` is REQUIRED and evaluated
when the handler fires. A field holding anything other than a list, no value or `null` is left as it
is.

> **Why.** Field names are fixed when a template is written, so "is this row open" cannot be a
> boolean per row when the rows come from data. The field holds the ids that are on; `in` reads it
> back.

Pinned by: render vectors `render.handler.toggle-local-in`, `render.handler.toggle-local-in-rows`.

## `$callLocal`

`{ "$callLocal": "onConfirm" }` calls the function the named `function` field holds, with the
handler's own arguments, and does nothing when the field holds no function. A template cannot put a
function in a field by itself: only a value a component handed over through an event can fill one
([Call-time roots](expressions.md#call-time-roots)). A call passes on the gesture it runs in and
cannot start one.

Pinned by: render vector `render.handler.call-local`.

## `$touch`

`{ "$touch": "email" }` sets the named field's touched flag ([Validation rules](values.md#validation-rules)).
`{ "$touch": "$all" }` sets every field of the nearest enclosing `$localState` scope.

## `$resetLocal`

`{ "$resetLocal": "$scope" }` puts every field of the nearest enclosing `$localState` scope back to
its declared initial (an expression initial re-evaluated now), clears its touched flag, removes its
stored copy and its URL parameter ([Persistence](#persistence-syncparam-and-persist)).

`{ "$resetLocal": "<field>" }` does the same to the one field named, reached in the nearest enclosing
scope that declares it, as a `local.<name>` read is. The scope's other fields, and the URL parameters
they mirror, are left as they are. A validator refuses a name no enclosing scope declares, as it does
for `$touch`, and a renderer that meets one does nothing.

> **Why one field.** A view root often holds several jobs at once: the address a list syncs, a form
> it opens. Closing the form by resetting the whole scope would also clear the list's filters and
> their URL parameters.

Pinned by: render vectors `render.handler.reset-local`, `render.handler.reset-local-field`,
`render.handler.reset-local-field-touched`, `render.local.persist`; validate vector
`validate.reset-local.undeclared`.

## Handler `$if`

```json
{ "$if": { "condition": { "$": "event.key == 'Enter'" }, "then": { … }, "else": [ … ] } }
```

Between handlers, `$if` is a token: `condition` (REQUIRED, an expression or a literal) is read when
the handler fires, with the event bound, and the handler or list in `then` runs when it is truthy,
the one in `else` otherwise. Either side may be absent. It is the only conditional between handlers.

Pinned by: render vectors `render.handler.if-then`, `render.handler.if-event`.

---

Implemented by: [`local.ts`](../../../packages/schema-system/shared/src/propResolvers/local.ts),
[`conditional.ts`](../../../packages/schema-system/shared/src/propResolvers/conditional.ts).

## Local state

```json
"$localState": {
  "search": { "type": "string", "initial": "", "syncParam": "q" },
  "density": { "type": "string", "initial": "comfortable", "persist": "cards.density" },
  "open": { "type": "boolean", "initial": false }
}
```

A node MAY declare `$localState`, an object of field name to declaration:

| Key         | Value                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `type`      | REQUIRED. `string`, `boolean`, `number`, `object`, `array` (a set of values, the type `$toggleLocalIn` writes), `function` or `file`. |
| `initial`   | REQUIRED. A literal (text, number, boolean, `null` or a list) or a token: the value at mount. Text is text, whatever it starts with.  |
| `validate`  | A list of [validation rules](values.md#validation-rules).                                                                             |
| `syncParam` | Mirror the field into a URL query parameter: text naming it, or `{ "name", "push"? }`.                                                |
| `persist`   | Keep the field on the device, under the text given as its key.                                                                        |

The fields are created when the node mounts and are gone when it unmounts. They are readable in the
node's subtree as `local.<name>` (dot paths read into an object field) and written only by handlers.
A nested declaration adds to the fields in scope, and an inner field shadows an outer one of the same
name. A `$localState` inside an `$each` row is that row's own.

**An expression initial** is evaluated at mount, against the context and the bag around the node.
When what it read changes, the field is set to the new value and its touched flag cleared (so a form
seeded from the space on screen follows a change of space).

---

Implemented by: [`SchemaRenderer.tsx`](../../../packages/schema-system/frameworks/solid/src/SchemaRenderer.tsx)
(`$localState`), [`types.ts`](../../../packages/schema-system/shared/src/types.ts) (`LocalStateField`).
Pinned by: render vectors `render.local.initial`, `render.local.initial-expression`,
`render.local.initial-dollar-text`, `render.local.shadowing`, `render.local.per-row`.

### Scope across passes

Scope is **lexical**: what a node sees is decided by where it is written, never by where a host draws
it. A template is drawn in several passes — the root, each route body at its parent's outlet, each
panel's node wherever it is docked — and the passes share one scope:

- A **route body** sees the local state (`$localState` fields and `$queries` entries) of the node that
  lists it and of every node above that one, up to the root. A route's own declaration adds to them
  and shadows them as any nested declaration does.
- A **panel's node** sees the root's local state.
- Both draw the root's [shared shapes](nodes.md#shared-shapes-defs-and-ref).
- Names an `$each`, `$single` or `$agent` binds are not lexically above a route or a panel (neither
  may sit inside one), and neither is anything declared between a node and its `$routes` outlet.
- A field is one field however many passes read it: a write in a route or a panel is read by the
  root, and the other way round. `$touch` and `$resetLocal` reach the nearest enclosing scope by the
  same rule, so in a route that declares nothing they reach the root's fields.

What each pass gets from the host stays its own: its [surface](blocks.md#surface), its place in the
address, and `panel` in a panel.

> **Why lexical.** A template reads as one document, so a name it can see should be readable off the
> document. Drawn scope would make what a route sees depend on which node its host put the outlet
> in, and what a panel sees on where a reader docked it.

---

Implemented by: [`SchemaRenderer.tsx`](../../../packages/schema-system/frameworks/solid/src/SchemaRenderer.tsx)
(`RenderSchema`, `PassScope`), [`TemplatePanelBody.tsx`](../../../packages/app-shell/src/frameworks/solid/components/TemplatePanelBody.tsx),
[`semanticValidation.ts`](../../../packages/schema-system/shared/src/semanticValidation.ts) (`checkRoutes`, panels).
Pinned by: render vectors `render.routes.root-local`, `render.routes.nested-local`,
`render.routes.outlet-scope-not-lexical`, `render.panels.root-scope`;
[`semanticValidation.test.ts`](../../../packages/schema-system/shared/src/semanticValidation.test.ts)
(local scope across a route boundary).

### Persistence: `syncParam` and `persist`

Two opt-in mirrors, for two kinds of state:

- **`syncParam`** is for view state, what a link's recipient should see as the sender does: the
  selected tab, a sort, a filter, a search. A write sets the URL query parameter; with `push: true`
  it adds a history entry, and otherwise replaces the current one.
- **`persist`** is for a preference, what a link must not impose: a display density, a collapsed
  rail. A write stores the value on the device under the key `we-local:<did>:<persist>`, where
  `<did>` is the DID of the signed-in agent (`$me.did`), so two accounts on one device keep their own;
  before anyone is signed in the key is `we-local:<persist>`. The `<persist>` part is global to the
  deployment, so two templates naming the same key, for the same agent, share the preference.

Neither applies to a `function` or `file` field.

**Encoding.** A `string` field's parameter is its text as it is; any other field's parameter, and
every stored value, is its JSON. Reading a parameter back, a `string` field takes the text, and any
other takes the parsed JSON, or the raw text when it does not parse. An `array` field takes a
parameter that is not a JSON list as its comma-separated parts (`calm,quiet` is two entries), and an
empty one as `[]`.

**Clean addresses.** A write that puts the field back at its declared initial (compared as JSON)
removes the parameter.

**On mount**, the field's value is the URL parameter when there is one, else the stored value when
there is one, else the declared initial.

**When the address changes the parameter** (a link, Back, Forward) while the field is mounted, the
field takes its value again by the same rule. A field on a node that stays mounted across pages, such
as a template's root, so follows a link to `?shelf=mine`. A write's own mirror reads back as the value
just written.

A host without a URL binding treats `syncParam` as plain local state; one without device storage
does the same for `persist`.

> **Why two.** The deciding question for a field is whether the recipient of a link should see its
> effect. If so, it is view state and belongs in the address; if only the person's future self
> should, it is a preference and stays on their device; if nobody, it stays plain.

---

Implemented by: [`localStateSync.ts`](../../../packages/schema-system/shared/src/localStateSync.ts)
(`localSyncSpec`, `localPersistKey`, `encodeLocalParam`, `decodeLocalParam`, `localParamText`,
`resolveLocalInitial`).
Pinned by: [`localStateSync.test.ts`](../../../packages/schema-system/shared/src/localStateSync.test.ts);
render vectors `render.local.sync-param-read`, `render.local.sync-param-write`, `render.local.persist`,
`render.local.precedence`; navigation vectors `nav.sync-json`, `nav.sync-back-at-initial`,
`nav.sync-string-raw`, `nav.sync-push`, `nav.sync-replace`, `nav.local-precedence`,
`nav.local-persisted`.
