# Template format: drawing a record

A template draws records of types it was not written for: a community's own models, a module's, a
type that arrived in a bundle. It does that through a **display**, which a host derives from the
record type's declaration ([Record types](../records/record-types.md)). The display says what a record
of that type is called, which property names one, which fields are worth showing and how each is
drawn. A template reads it under `recordTypes.displays`, by type name, and draws with ordinary `$each` and
`$if` blocks.

## A display

A host MUST answer, for every record type the space on screen knows, one display with these keys:

| Key             | Holds                                                                                                           |
| --------------- | --------------------------------------------------------------------------------------------------------------- |
| `entity`        | The type's name, as `$query` and a record's type write it.                                                      |
| `label`         | What the type is called on screen. Never empty.                                                                 |
| `plural`        | What many of them are called: the declaration's own, else the label with English's regular plural. Never empty. |
| `icon`          | The name of the type's icon in the core catalog's icon set. Never empty.                                        |
| `title`         | The property holding a record's name, or `''` when no property qualifies.                                       |
| `summary`       | The property shown beneath the title, or `''`.                                                                  |
| `media`         | The property holding a picture or a file, as a value a `we-image` takes, or `''`.                               |
| `mediaRelation` | A relation to an image record that pictures a record, or `''`. Read as an id to look up, never as a URL.        |
| `fields`        | Every field worth showing, in order, the title, summary and media fields included. Each is described below.     |

Each field is `{ name, label, kind, role, options, vocabulary, target, many }`:

- `name` is the property or relation; `label` what a caption reads.
- `role` is `title`, `summary`, `media` or `detail`, matching the keys above.
- `kind` is how the value is drawn: `text`, `longText`, `number`, `boolean`, `date`, `datetime`,
  `color`, `url`, `image`, `file`, `json`, or `relation` for a link to another record.
- `options` is the closed set of values the declaration allows, or `[]` for an open field. A field
  with options has the kind `text`.
- `vocabulary` names the community vocabulary whose slugs the value holds (`taskState`), or `''`. A
  template looks a slug's name up there rather than showing the slug.
- `target` is the type a `relation` field points at, or `''`; `many` is true for a to-many relation.

## What a record type decides

> **Planned.** A record type says how it is drawn in its
> [annotations](../records/record-types.md#annotations) under the `we:` vocabulary
> ([RDF reading](rdf.md)), and a host follows what it says:
>
> | Annotation  | On       | Decides                                                       |
> | ----------- | -------- | ------------------------------------------------------------- |
> | `we:label`  | the type | `label`.                                                      |
> | `we:icon`   | the type | `icon`.                                                       |
> | `we:title`  | the type | `title`: the property that names a record.                    |
> | `we:fields` | the type | Which fields are worth showing, and their order: a name list. |
>
> Until then, a type says the same in keys of its declaration that are its host's own. When both are
> there, the annotation wins.

Where a type says nothing, a host derives each key itself, and two hosts MAY derive differently: a
template MUST NOT rely on which property a host guessed as the title, only that `title` names one or is
empty. A field's `kind` follows its property's [type](../records/record-types.md#properties) where the
type settles it (`boolean`, `number`, `date`, `datetime`, `json`, `file`), and `options` makes it `text`.

> **Why a derived display.** A content type used to be a model and two pieces of code, one to show a
> record and one to edit it, and only the model could cross from one community to another. The record
> form replaced the editing code for any declared type; the display replaces the showing code. With
> both, a type is declaration and templates all the way down, and can be shared as data.

---

Implemented by: [`recordDisplay.ts`](../../../packages/app-shell/src/shared/shapes/recordDisplay.ts)
(`RecordDisplay`, `DisplayField`, the derivation). WE's record types carry `label`, `icon`, the name
property and `display.fields` as keys of the manifest; `display.label` is the name people read for a
type whose class name is not the word they use (`StateOfAffair` shown as "Goal"), and decides `label`
while the class name stays the type's identity. Pinned by:
[`recordDisplay.test.ts`](../../../packages/app-shell/tests/recordDisplay.test.ts).
