# Messages: a template in more than one language

**Part of the [template format](README.md), spec version 1.2.** Additive: a template without
`meta.messages` is read exactly as before.

A template's own words (a heading, a button's label, an empty state) are written into its nodes as
text. To be read in more than one language, a template moves them into `meta.messages`, one table
per language, and draws each with `t()`, a function of the [`messages` catalog](../host-functions/catalogs.md).
The host picks the table from the viewer's languages.

> **Why messages travel in the template.** A community translating a template it uses should
> not need the author, a build step or a service: the tables are data beside the nodes, forked,
> synced and signed with them. And because the host only picks a table and fills it in, a template
> translated once reads the same on every host.

## `meta.messages` and `meta.language`

```json
{
  "meta": {
    "name": "Field guide",
    "description": "…",
    "icon": "book",
    "language": "en",
    "messages": {
      "en": {
        "welcome": "Welcome back, {name}",
        "entries": { "one": "{count} entry", "other": "{count} entries" }
      },
      "cy": {
        "welcome": "Croeso nôl, {name}",
        "entries": { "one": "{count} cofnod", "two": "{count} gofnod", "other": "{count} cofnod" }
      }
    },
    "requires": { "functions": { "messages": "^0.1" } }
  }
}
```

- **`meta.language`**: the language the template's own text is written in, as a BCP 47 tag. It is
  the table `t()` falls back to, and the language of every literal the template has not moved into
  messages. Optional; a template with `messages` SHOULD give it.
- **`meta.messages`**: an object from BCP 47 tag to a table. A table maps a key to a message.
  - A **key** starts with a letter and holds letters, digits, `.` and `_`: `welcome`,
    `board.empty`.
  - A **message** is either a string, or an object of plural forms whose keys are among
    `zero`, `one`, `two`, `few`, `many` and `other`. A plural object MUST have `other`.
  - In a message, `{name}` is a placeholder for the argument of that name. `{{` and `}}` write a
    literal brace.

A validator MUST refuse a `messages` that breaks this shape, and SHOULD warn when a `t()` call with a
literal key names a key missing from the `meta.language` table.

## `t({ key, args })`

`t` takes one options object, as every catalog function does:

| Option | Type     | Meaning                                                |
| ------ | -------- | ------------------------------------------------------ |
| `key`  | `string` | The message to draw.                                   |
| `args` | `object` | Optional. The values its placeholders and plural read. |

It answers a string, found and filled in this order:

1. **The table.** The first of the viewer's languages, in the host's order, whose tag names a table
   that holds `key`; then, for each of the viewer's languages in turn, a table for its base language
   (`en` for `en-GB`); then the `meta.language` table. Tags compare case-insensitively.
2. **The form.** A string message is the form. For a plural object, the host selects a form by
   `args.count` with the CLDR plural rules of the table's language. A form the table does not give
   falls back to `other`. Without a numeric `count`, the form is `other`.
3. **The placeholders.** Each `{name}` becomes `args[name]` as text: a string as written, a number
   in the table's language's number format, anything else as its JSON text. A placeholder with no
   argument is left as written, so a missing argument shows rather than vanishing.

A `key` that no table holds answers the key itself, and a `key` that is not a string answers `''`.
Like every catalog function, `t` never fails.

## Where the tables reach `t`

The messages are the **template's**, and a call reads the tables of the template it is written in.
A host binds them at the render pass that draws a template's root, and they reach every node below
it lexically, as `$localState` does
([Scope across passes](handlers.md#scope-across-passes)): a route's body and a panel's node read
their template's tables wherever each is drawn. A pass drawn with another author's grants (a
module's card, a part from a different template) does not inherit them, so one author's keys never
answer another's calls.

The viewer's languages are the host's: a browser host reads `navigator.languages`, and a host with
its own language setting reads that.

---

Implemented by: [`catalogs/functions.ts`](../../../packages/schema-system/shared/src/catalogs/functions.ts)
(the `messages` catalog), [`messages.ts`](../../../packages/schema-system/shared/src/messages.ts) (the
shape and the reader), [`sources/index.ts`](../../../packages/app-shell/src/shared/sources/index.ts)
(WE's `t`), [`SchemaRenderer.tsx`](../../../packages/schema-system/frameworks/solid/src/SchemaRenderer.tsx)
(the tables in the pass's scope).
Pinned by: the `messages.t.*` cases of the [function-catalog vectors](conformance.md),
[`messages.test.ts`](../../../packages/schema-system/shared/src/messages.test.ts), [`messages.test.tsx`](../../../packages/schema-system/frameworks/solid/tests/messages.test.tsx) (the tables reach a nested pass with the same bag, and not another).
