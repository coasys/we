# Manifest extras → AD4M SHACL: gap table

Which `EntityManifest` fields WE hands to AD4M, and which it still keeps for itself.
Both compilers (core codegen `scripts/generateClasses.mjs`, runtime
`src/manifestCompiler.ts`) go through the AD4M SDK decorators — nothing here builds
SHACL by hand.

Each status separates three things. **Compilers** are `scripts/generateClasses.mjs` and
`src/manifestCompiler.ts`. **Codec** is an annotation `src/shapeCodec.ts` already writes.
**Proposal** is a SHACL UI term. Nothing in this tree reads a proposal.

| extra                  | AD4M term                                                                        | status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `options`              | `sh:in`                                                                          | Compilers: both write `sh:in`. Codec: no annotation — `sh:in` is where options are kept; options a shape cannot hold as `sh:in` (a `vocabulary` property's floor, an empty list) go in the field's `rec:annotations`. A number property's options read back as numbers, a string property's as strings. Executor: enforces `sh:in` on a validated scalar instance write. That does not cover every raw-link or legacy SDK write. An existing space takes a changed `sh:in` the next time its shapes are registered |
| `abstract`             | `ad4m://abstract`                                                                | Compilers: the runtime compiler writes `ad4m://abstract`. Codegen forwards a declared `abstract: true` into `@Model`. Codec: `dash:abstract`. Hand-written `WeNode.ts` stays `@Model` without `abstract`: the manifest says abstract, the class is concrete, and children of `WeNode` take the concrete path. Changing the class would change classification and creation                                                                                                                                          |
| `extends`              | `sh:node`                                                                        | Compilers: both write `sh:node`. A concrete parent is TypeScript `extends`. An abstract parent keeps `implements`, and `addParentShape` uses the parent's shape URI, read when the child shape is generated. Codegen forwards a declared `extends` and imports that parent. `def.base` is the fallback when `extends` is absent. Codec: `rdfs:subClassOf` naming the parent's class IRI. Flattening stays: the child still carries the parent's members                                                            |
| `default`              | proposal: compilers do not emit `sh:defaultValue`                                | Compilers: not written. Codec: writes `sh:defaultValue` on a space shape. Proposal: emitting `sh:defaultValue` from the compilers is not a reader this change adds                                                                                                                                                                                                                                                                                                                                                 |
| `description`          | proposal: `sh:description`. Codec writes `rdfs:comment`                          | Compilers: not written. Codec: writes `rdfs:comment`. Proposal: `sh:description` is not an implemented reader                                                                                                                                                                                                                                                                                                                                                                                                      |
| `control`              | proposal: `shui:editor`. Codec writes it in `rec:annotations`                    | Compilers: not written. Codec: the field's `rec:annotations` (`control`). Proposal: `shui:editor` is not an implemented reader                                                                                                                                                                                                                                                                                                                                                                                     |
| `display`              | proposal: `shui:propertyRole` + `sh:order`. Codec writes it in `rec:annotations` | Compilers: not written. Codec: the whole display in the type's `rec:annotations`, and `sh:order` for declaration order. Proposal: `shui:propertyRole` is not an implemented reader                                                                                                                                                                                                                                                                                                                                 |
| `authoring`            | proposal: `sh:order` + `sh:group`. Codec writes it in `rec:annotations`          | Compilers: not written. Codec: the type's `rec:annotations`. Proposal: `sh:order` + `sh:group` as the authoring mapping is not an implemented reader. `sh:order` is already written for declaration order, not for authoring groups                                                                                                                                                                                                                                                                                |
| `format` (viewer side) | proposal: `shui:ImageViewer` / `HyperlinkViewer`                                 | Compilers: `resolve_language` is written for a file property. Codec: no viewer-hint annotation. Proposal: `shui:ImageViewer` / `HyperlinkViewer` are not implemented readers                                                                                                                                                                                                                                                                                                                                       |
| `vocabulary`           | none — per-space value set; a fixed `sh:in` would reject it                      | Compilers: deliberately no `sh:in`. Codec: the field's `rec:annotations`, with its options. Proposal: a per-space `sh:in` shape is not implemented                                                                                                                                                                                                                                                                                                                                                                 |
| `blockable`            | none. Codec writes it in `rec:annotations`                                       | Compilers: not written. Codec: the type's `rec:annotations`. No SHACL term is proposed as a reader                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `extractable`          | none. Codec writes it in `rec:annotations`                                       | Compilers: not written. Codec: the type's `rec:annotations`. No SHACL term is proposed as a reader                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `composed`             | proposal: `shui:DetailsEditor`. Codec writes it in `rec:annotations`             | Compilers: not written. Codec: the type's `rec:annotations`. Proposal: `shui:DetailsEditor` is not an implemented reader                                                                                                                                                                                                                                                                                                                                                                                           |

The annotations are in the Records spec's RDF terms (`docs/spec/records/rdf.md`):
`rec:annotations` is one JSON value per shape node for everything that reading has no
statement for. Options are read from `sh:in` when the value is one the manifest can say:
a bare string or finite number, `{ value }` of either, a number whose text converts
exactly. On a shape WE marked, a missing annotation is filled from the native field for
`abstract: true` and one parent URI that matches a generated class. Labels, an
unknown field on an entry, an ambiguous numeric string, several parents, or an
unknown parent stay non-editable when a save would drop them. Repeated
unlabelled copies of one value are the same set as one copy.

## Note on `sh:in` values, and what reaches existing spaces

An `sh:in` entry the compilers write is `{ value: string }` — the SDK's
`PropertyOptions.options` type requires the string form. A stored list may
instead be bare strings, bare numbers, or `{ value: number }`. Comparison uses
the scalar text, as a set. A label or any other field is compared beside that
set. A save that would drop one stays read-only.
A _number_ property stores its values as
`literal:number:2` (`Literal.from(2).toUrl()`), while its
option is `{ value: '2' }` — the decoded scalar's string form. A URI-valued
option (`task://todo`) stores the URI itself, so one rule covers both: **the
executor compares `String(term)` against `value`, where `term` is
`Literal.fromUrl(target).get()` for a `literal:` target and the target itself
otherwise.**

`sh:in`, and `sh:node` from a runtime-compiled `extends`, reach a space when its
shapes are registered. WE sends every shape to `registerShapes`
(`src/sdnaEntities.ts`) when a space opens, and the executor compares each with
the one it stores and writes only the differences. So a space that already holds
a shape is brought up to date, and WE does no staleness check of its own.

`adoption` (`ask`, `auto` or `never`; what a pass reading a call does with a record of the kind it finds,
see `docs/spec/records/record-types.md#adoption`) is a manifest field, stored as AD4M's own predicate
(coasys/ad4m#2352): one `ad4m://adoption` link whose source is the class's node shape URI and whose target is
`literal:string:auto` or `literal:string:never`. `ask` writes no link. The codec reads it from that link only:
the newest link whose signature is confirmed wins as the executor picks it (equal times: the greater target; a
missing or unparseable time is the epoch), any other value is `ask`, and an `adoption` key in `rec:annotations` is ignored (nothing
shipped wrote one). A save removes every stored `ad4m://adoption` link that is not the one the rule says, so a
rule changed from `auto` to `ask` leaves none. The link is the codec's own, so it never makes a shape
non-editable.

A stored `ad4m://auto_accept` link is superseded by `ad4m://adoption` and nothing read it, so it is not a
manifest field and its value is not mapped. The codec treats it as known: a shape that carries one is still
editable, and a save removes it. Any other predicate the rebuild does not write still leaves the shape
non-editable, so the link is not removed.

## Note on `extends` for a concrete parent

The child class is declared `class Child extends Parent`, so the SDK emits
`ChildShape → sh:node → ParentShape`. An abstract parent cannot be that
superclass: the child stays `extends Ad4mModel`, `implements` checks the names,
and `addParentShape` adds the same `sh:node` from the parent's
`nodeShapeUri`. That URI is read when the child shape is generated, after
every class in the manifest is compiled, so a relation on the parent can name
the child or a class compiled later. Inherited members are **also** still flattened onto the child,
so the property decorators on the parent are re-applied on the child — the SDK
tolerates re-decoration of an inherited property (last decorator wins), and
`sh:node` is informational rather than a substitute for the child's own
declarations. If a future SDK reads `sh:node` as _exclusive_ inheritance,
flattening can be dropped.

`WeNode` is the exception already in the tree. `WE_NODE_ENTITY` says
`abstract: true`. `WeNode.ts` does not. A child of `WeNode` therefore extends
the concrete class and gets `sh:node` from the prototype, not from
`addParentShape`. The class stays concrete on purpose.
