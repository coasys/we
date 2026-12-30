# The template format: stable core

**Spec version 1.4.** Template format version: the root's `schemaVersion`, `2`
([Degradation and versioning](degradation-and-versioning.md)).

A template is a user interface written as JSON data: a tree of nodes, each naming a component to
draw, the values it is drawn with, and what happens when somebody presses it. It is read against a
catalog of components and a set of named capabilities the host provides, and it holds no code: every
value is a literal or an expression in a small, total language, and every effect is one of a closed
set of handler verbs. Because it is data, a template can be inspected, forked, themed and patched,
and installed from a stranger without running anything the host did not provide.

This spec says what every host must read identically: the shape of a document, what each part of a
node means, how values, expressions, queries and handlers resolve, how a template routes and declares
its panels, what a host does with what it does not understand, and the safety rules that make a
stranger's template safe to render. It does not list the components a host provides, the members of
its stores, or the functions it registers beyond the core library; those are [catalogs](catalogs.md),
named and versioned on their own.

> **Why.** A format defined only by its implementation holds its promises only inside that
> implementation. Written down, with vectors another renderer can run, the template a community
> keeps outlives any one host, and the safety claim travels with the format rather than with one
> renderer.

## Reuses, restricts, adds

**Reuses:**

| Standard                                                                                             | For                                                     |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| [JSON](https://www.rfc-editor.org/rfc/rfc8259)                                                       | The syntax.                                             |
| [JSON-LD 1.1](https://www.w3.org/TR/json-ld11/) and [RDF 1.1](https://www.w3.org/TR/rdf11-concepts/) | A template read as linked data ([RDF reading](rdf.md)). |

From the family: what a query means is [Query](../query/README.md)'s, and the expression language and
compound writes are [Operations](../operations/README.md)'.

**Restricts:** of a query, what a template may write is [Queries](query.md); of HTML, which elements
and URLs a template may name is [Safety](safety.md#elements-and-urls).

**Adds:** nodes and their block types, the names an expression reads in a template, handlers and
local state, routing, panels, degradation, and the safety rules a host keeps.

## Contents

| File                                                        | What it specifies                                                                                                                               |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| [This file](#the-document)                                  | The document, its root keys, conformance classes, terms.                                                                                        |
| [Nodes](nodes.md)                                           | A node's keys, how its `type` is read, text and expression children, slots, ids, the canonical child positions, `$defs` and `$ref`.             |
| [Blocks](blocks.md)                                         | The `$`-types: `$each`, `$if`, `$single`, `$animate`, `$routes`, `$surface`, `$slot`, `$part`, `$panels`, `$page`, `$viewSlot`, `$agent`.       |
| [Values](values.md)                                         | What a prop holds: literals, the expression token, the query token, handler tokens, how tokens nest; validation rules.                          |
| [Expressions](expressions.md)                               | The template expression language: the operations subset plus the template's names, namespaces, call-time roots and host functions.              |
| [Queries](query.md)                                         | `$query` and `$queries`: how a template writes a query and waits for one. What a query means is the [query spec](../query/README.md).           |
| [Handlers and local state](handlers.md)                     | Event props, `$invoke` and its lifecycle, the local-state verbs, handler-position `$if`, `$localState` with `syncParam` and `persist`.          |
| [Routing](routing.md)                                       | `routes`, paths and params, the `$routes` outlet, the `$views` marker, relative paths.                                                          |
| [Panels](panels.md)                                         | `meta.panels` as a suggestion, the three-rung resolution, home lanes.                                                                           |
| [Degradation and versioning](degradation-and-versioning.md) | The format version, how the format and its catalogs evolve, and what a host does with each thing it does not know.                              |
| [Safety](safety.md)                                         | Capability grants, gesture-only actions, protected pieces, host-drawn confirmation, element and URL allowlists, and the refusals that pin each. |
| [Catalogs](catalogs.md)                                     | The core catalog and extension catalogs, `meta.requires`.                                                                                       |
| [Drawing a record](record-display.md)                       | The display a host derives for any record type, under `recordTypes.displays`, and the annotations a type decides it by.                         |
| [Authorship](authorship.md)                                 | A work's verifiable authorship: content hash, `did:key` signature, the three levels, the install lock.                                          |
| [Messages](messages.md)                                     | `meta.messages` and `meta.language`: a template's own words in more than one language, and how `t()` picks and fills them.                      |
| [Conformance](conformance.md)                               | The vector families: their files, how another renderer runs them, how outputs are compared, which are core.                                     |
| [RDF reading](rdf.md)                                       | The `we:` vocabulary, the JSON-LD context, which triples a template denotes, and the way back.                                                  |

## The document

A template is a JSON object: a [node](nodes.md) that also carries the root keys below. A _fragment_
is a node meant to be composed into a template, and carries none of them.

| Key                                         | Value                                                                                                                                                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schemaVersion`                             | REQUIRED. A whole number from 1: the template format the document is written in. This version of the spec defines formats `1` and `2`.                                                                                    |
| `meta`                                      | REQUIRED. What the template is and how it is listed: below.                                                                                                                                                               |
| `$defs`                                     | Optional. Shapes the template uses more than once ([Shared shapes](nodes.md#shared-shapes-defs-and-ref)). Root only.                                                                                                      |
| `id`, `author`, `templateVersion`, `source` | Optional bookkeeping: the template's own id, who wrote it, a count of its author's edits, and the bundle it was installed from, with its [install lock](authorship.md#the-install-lock). They carry no rendering meaning. |

A reader MUST check `schemaVersion` before anything else
([The format version](degradation-and-versioning.md#the-format-version)).

**`meta`** holds `name`, `description` and `icon` (all REQUIRED text), and optionally:

| Key                               | Meaning                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `role`                            | What the template is: `space` (the default when absent: a space's whole interface, its chrome and route table), `view` (one view inside a space template), `app` (the chrome around every space), `page` (a page of an app's own), `part` (a piece of a template kept to use again), or `base` (the screens before a session). Only a bundle brings a `page` or a `base`. |
| `segment`, `keepAlive`            | For a `view`: the URL segment it suggests, and whether it stays mounted when a sibling is shown ([Routing](routing.md#keepalive-and-redirect)).                                                                                                                                                                                                                           |
| `panels`                          | The panels the interface has ([Panels](panels.md)).                                                                                                                                                                                                                                                                                                                       |
| `requires`                        | What the template depends on that a host might not have ([Catalogs](catalogs.md#declaring-what-a-template-requires)).                                                                                                                                                                                                                                                     |
| `themeId`, `themeIds`             | A theme the template is designed to be seen in, or several with the default first. A suggestion, never a setting.                                                                                                                                                                                                                                                         |
| `thumbnail`                       | A sketch of the template's layout, drawn small where templates are chosen: a list of boxes `{ x, y, width, height, rx?, fill? }` in a frame 150 wide and 100 tall, `fill` a colour role. An empty list is a blank page; absent, a host draws a neutral sketch.                                                                                                            |
| `draws`, `recordViews`            | For a record's own page: the entity (and kind) a view draws, and how this template draws one record by type.                                                                                                                                                                                                                                                              |
| `contexts`                        | For a `view`: where it suits being drawn, a list of `page` (a page of its own) and `panel` (beside something else). Absent: a page.                                                                                                                                                                                                                                       |
| `keepParams`                      | For a `space` template: names of address parameters that say how the reader looks at the space, which the host carries on every navigation inside it.                                                                                                                                                                                                                     |
| `sample`, `kinds`                 | For a `part`: a few rows of each query it reads, drawn where it is shown outside a space and never read in one; and the record types its queries read, which a space it goes into needs.                                                                                                                                                                                  |
| `chromeReserve`, `frame`, `edges` | Room a space template's or an app's own chrome holds, for panels to keep clear of.                                                                                                                                                                                                                                                                                        |
| `scrollsWithin`                   | For a `space` template: it fills the window and scrolls only inside its own panes, so the host keeps no room for a page scrollbar.                                                                                                                                                                                                                                        |
| `callsInPlace`                    | For a `space` template that draws the call itself: starting a call names it in the address and stays on the template's screen, and the call module's floating stage is not drawn.                                                                                                                                                                                         |
| `settings`, `offersAssistant`     | For an `app`: the module settings it ships with, read while it is the app in use, and whether it offers the host's assistant.                                                                                                                                                                                                                                             |
| `language`, `messages`            | The language the template's own text is written in, and its words in other languages ([Messages](messages.md)).                                                                                                                                                                                                                                                           |
| `stores`, `components`            | Informative lists of what the template names. A host MUST NOT grant anything because of them.                                                                                                                                                                                                                                                                             |

`meta` is closed: a key not listed here makes the template invalid. The meaning of `role`, `draws`,
`contexts`, `recordViews`, `chromeReserve`, `frame`, `edges`, `settings` and `offersAssistant` beyond
this table is the host's: they say where a template sits among a host's surfaces, which is not something another host has to share.

> **Planned.** A host-neutral description of `app`, `page`, `base` and record views, which
> exist because of how WE arranges its own surfaces.

---

Implemented by: [`types.ts`](../../../packages/schema-system/shared/src/types.ts) (`TemplateSchema`,
`TemplateMeta`), [`zodSchemas.ts`](../../../packages/schema-system/shared/src/zodSchemas.ts)
(`zTemplateSchema`, `zTemplateMeta`),
[`templateFormat.ts`](../../../packages/schema-system/shared/src/templateFormat.ts).
Pinned by: [`zodSchemas.test.ts`](../../../packages/schema-system/shared/tests/zodSchemas.test.ts),
[`templateFormat.test.ts`](../../../packages/schema-system/shared/tests/templateFormat.test.ts).

## Conformance classes

An implementation claims one or more of these, for a spec version:

- **A validator** reads a document and judges it: it checks the format version first, refuses a
  document that breaks the structure this spec gives, and reports what the semantic rules here call
  invalid. It renders nothing.
- **A renderer** draws a template: nodes, block types, values, expressions, local state, handlers and
  routing, as this spec says, and degrades as [Degradation](degradation-and-versioning.md#degradation)
  says. It MUST apply the element and URL refusals of [Safety](safety.md#elements-and-urls), which
  are the renderer's to enforce whatever host it runs in. A renderer that does not handle events (a
  static or server renderer) MAY claim to be a _static renderer_: everything except handlers and
  steps.
- **A host** is a renderer that loads templates and decides what they may do. It MUST provide every
  host duty of [Safety](safety.md) and [Panels](panels.md). A host that renders a template it did not
  write itself (one installed, synced or shared from somebody else) MUST conform as a host.

Each class is tested by the vector families [Conformance](conformance.md#which-families-a-class-runs)
names for it.

---

Pinned by: the vector families, run per class as [Conformance](conformance.md#which-families-a-class-runs)
says; [`coverage.test.ts`](../../../packages/schema-system/conformance/tests/coverage.test.ts) (what each
family must cover).

## Terms

The terms of [the specs' conventions](../README.md#conventions) apply. Also:

- **A node** is a JSON object in a node position ([Child positions](nodes.md#child-positions)).
- **A token** is a JSON object whose keys start with `$` and which stands for something computed or
  done: an expression, a query, or a handler ([Values](values.md)).
- **The bag** is what a template's expressions and handlers can name: the stores, the module stores
  and the host values the host grants it ([Capability grants](safety.md#capability-grants)).
- **The context** is the names the nodes above a position have bound: `$localState` fields,
  `$each`'s item, `index` and `prev`, the event inside a handler. "Above" is lexical: a route's body
  is below the node that lists it and a panel's node below the root, wherever each is drawn
  ([Scope across passes](handlers.md#scope-across-passes)).
- **No value** is the absence of a value, as in the expression language
  ([Values](../operations/expressions.md#values)). JSON has no spelling for it; a key that is left out
  is no value.
