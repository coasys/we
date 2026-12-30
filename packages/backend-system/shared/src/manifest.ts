/**
 * The model manifest — a backend-neutral description of the entities a template can query: their
 * scalar properties and their typed relations. This is the vocabulary in machine-readable form, and
 * what the query IR is validated and compiled against (`include` needs to know a relation's target
 * and cardinality; filter/sort need to know a property's type).
 *
 * It is a *separate* artifact from any query and from any backend: the source of truth an adapter
 * compiles from, and what a module or a community's shape wizard authors.
 *
 * Relationship to the flat form (`EntityManifestEntry` in `manifestEntry.ts`): that one is the
 * richer, flatter projection — properties and relations in one list, plus the storage binding
 * (`predicate`, `resolveLanguage`, `targetClass`) an adapter minted. This is the declaration:
 * scalars vs relations separated, keyed by name, bound to nothing but what the declaration itself
 * states. Only this shape crosses into the schema engine.
 */
import { z } from 'zod';

import type { ConsensusRule, Who } from './consensus';
import { RECORD_BASE_FIELDS } from './recordContract';

// Zod's JIT probe trips Electron's production CSP — see the note in queryIR.ts. Repeated per
// module because the probe fires on the first `z.object()`, and nothing orders these two.
z.config({ jitless: true });

export type ScalarType = 'string' | 'number' | 'boolean' | 'datetime' | 'json';
export type Cardinality = 'one' | 'many';

/** The ways a record a conversation pass finds is taken in: asked first, written at once, or not looked for. */
export const ADOPTIONS = ['ask', 'auto', 'never'] as const;
export type Adoption = (typeof ADOPTIONS)[number];

export interface PropertySchema {
  type: ScalarType;
  required?: boolean;
  /**
   * How the value is *stored*, when that differs from an inline scalar. `'file'` means the
   * property holds binary content written through the host's file storage. Every backend has this
   * problem and solves it differently — a content-addressed store, a URL beside a blob store — so
   * the manifest names the intent and each adapter supplies the mechanism.
   */
  format?: 'file';

  /**
   * How a file property reads back. `'dataUri'` means callers get something directly renderable
   * (an `<img src>`), rather than a reference they must fetch themselves.
   *
   * The distinction is load-bearing rather than cosmetic: WE stores avatars and image blocks one
   * way (read as data URIs) and stored templates, themes and editor state the other (read raw,
   * decoded by the caller). A single `format: 'file'` cannot express both, and guessing from the
   * property name would be exactly the kind of silent binding this manifest exists to avoid.
   */
  readAs?: 'dataUri';

  /**
   * Value a new instance starts with, and what an adapter writes when the property is required but
   * unset. Declared because it is part of what the entity *is* — a signal type whose range starts
   * at 1, a task that starts `todo` — and would otherwise be lost the moment the definition stops
   * being a hand-written class with field initialisers.
   */
  default?: string | number | boolean | null;

  /**
   * Bind this property to an existing predicate instead of minting one.
   *
   * Core entities need it: their vocabulary (`we://name`, `we://uuid`) predates any minting rule
   * and is how all existing data is found. Modules should rarely use it — minting inside their own
   * subtree is the default precisely so nothing is shared by accident.
   */
  predicate?: string;

  /**
   * What an LLM is told about this property when the entity is an interpretation/extraction
   * target. Prompt payload, not documentation (see TaskBlock's rationale in `@we/entities`): the two
   * things it must carry that the type cannot are closed vocabularies and exact value formats.
   * Declared here so a hint survives the definition being data rather than a decorated class —
   * without this field, the one path that makes an entity *declarable* was also the one path that
   * silently dropped its hints.
   */
  interpretationHint?: string;

  /**
   * Marks this property as the entity's dedup key for interpretation. Its presence is what admits
   * the entity to the "instances that already exist" prompt block at all — an entity declaring no
   * identity property is never shown its existing instances, so every extraction pass duplicates.
   * At most one property per entity may carry it.
   */
  identity?: boolean;

  /**
   * Closed set of allowed values, for a property whose vocabulary is fixed ("todo" | "in-progress"
   * | "done"). Manifest-level metadata: derived forms render it as a select, and authoring surfaces
   * fold it into interpretation hints. Backends do not enforce it (v1) — the stored value remains
   * the scalar type.
   */
  options?: (string | number)[];

  /**
   * Names a vocabulary the **community** owns, for which {@link options} is only the floor.
   *
   * A task's status is the case this exists for. `options` there is `todo`/`doing`/`done`, and that
   * list is deliberately not what a space may have defined: it steers an extraction model, which
   * cannot be asked to guess words it has never been shown. But a space that has named "Blocked" can
   * hold a task in it — nothing enforces `options`, and the declaration says so — and a picker built
   * from `options` alone then cannot offer the state the record is already in.
   *
   * So the two facts are separated. `options` stays the model's floor, and this says whose list the
   * *real* one is, for a host that can resolve it. A host that cannot falls back to `options`, which
   * is what every consumer did before this existed.
   */
  vocabulary?: string;

  /**
   * Which control a derived form should offer, where the scalar type does not say.
   *
   * The sibling of `options`, and here for the same reason: a form generated from a manifest can
   * infer a select from a closed vocabulary and a switch from a boolean, and then has nothing to go
   * on for the cases where one storage type covers several kinds of value. `TaskBlock.dueDate` and
   * `EventBlock.startDate` are both `string`, and their interpretation hints spend a sentence each
   * saying they are a date in one format and a datetime in another — a fact the schema was carrying
   * only in prose aimed at a language model.
   *
   * Presentation, not storage — `format` is the storage counterpart and stays about where bytes
   * live. Absent means "whatever the type implies", which is right for most properties.
   */
  control?: 'textarea' | 'date' | 'datetime' | 'color' | 'url' | 'icon';
}

/**
 * A typed edge between two entities.
 *
 * **What belongs here, and what does not.** `PropertySchema` documents each of its fields at length
 * and this one has historically not, which leaves no stated test for a new field — so here it is,
 * written before the next one is added rather than argued about afterwards.
 *
 * A field belongs on the manifest when it describes **what the relation is**: its target, whether it
 * holds one thing or many, whether the sequence its members are in was chosen by somebody. Every
 * consumer of the manifest can act on a fact of that kind, and there are more of them than the query
 * layer — `include` resolution and validation, derived record forms, interpretation hints, the graph
 * engine's schema walk, and the generated context an LLM authors templates against. A fact stated
 * here reaches all of them at once.
 *
 * A field does **not** belong here when it describes *how* some engine delivers that fact — a CRDT
 * strategy name, an index hint, a predicate layout. Those are meaningful only to the component that
 * implements them, are unreadable noise to every other consumer, and have a natural home in the
 * adapter that owns the mechanism. The two are easy to tell apart by asking whether a reader who
 * knows nothing about storage could still say what the field means for the data.
 *
 * So: "this collection has an order somebody chose" is a fact and belongs here; "that order is
 * maintained as a linked list" is a mechanism and does not.
 */
export interface RelationSchema {
  /**
   * Target entity name — must be a key in `EntityManifest.entities`, or empty for an untyped
   * reference (a relation that links to whatever, like a node's comments).
   */
  target: string;
  cardinality: Cardinality;
  /** Name of the inverse relation on the target entity (enables reverse-relation queries). */
  reverseOf?: string;
  /** Bind to an existing predicate instead of minting one — see `PropertySchema.predicate`. */
  predicate?: string;

  /**
   * The targets are this record's **parts** — a post's blocks, a call's utterances, a board's columns
   * — rather than things it merely points at.
   *
   * A fact about the data, and the one a reader outside WE most needs: an agent asked about an
   * utterance finds its context by walking up containment, and a backend that stores a space finds
   * the space's shape by it. So containment has one name on every backend,
   * {@link CONTAINMENT_PREDICATE}: callers name a containment relation by it whatever the relation's
   * own `predicate` says, and {@link validateManifest} refuses a manifest that names a different one,
   * so a WE space has the same graph shape whatever holds it. A backend whose store has a
   * containment predicate of its own stores the relation under that one, translating at its
   * boundary, so its native tooling sees WE's containment as containment.
   *
   * Replies are deliberately *not* containment in this sense, though an agent reading context treats
   * both alike. A node's parts and the replies to it render, count, query and delete differently, and
   * one predicate cannot hold both without losing that. They keep their own (`we://response`).
   */
  containment?: boolean;

  /**
   * The members of this collection are in an order somebody chose, and that order is part of the
   * data rather than an artefact of when each member was written.
   *
   * The blocks of a post are the case to hold in mind: somebody dragged the image above the
   * paragraph, and that is a decision, not a timestamp. Most to-many relations are the opposite —
   * a node's comments and signals are sets, and asking for "the order of a set" is a category
   * error — so this is opt-in and rare.
   *
   * A fact rather than a mechanism, per the note on this interface: *how* an order survives two
   * people editing at once is the storing component's business and is not spelled here.
   *
   * Only meaningful with `cardinality: 'many'`.
   */
  ordered?: boolean;

  /**
   * The targets of this relation are not all of one class, and each should be read as whatever it
   * actually is.
   *
   * Two shapes need it, and only the second needs to say so. An **untyped** relation (`target: ''`)
   * is heterogeneous by definition — a collection's children are text, images, tasks and further
   * collections — so it is treated as polymorphic without being declared; see
   * {@link resolvesPolymorphically}. A **typed** relation naming a base class is the case that must
   * declare it, because nothing about `target: 'WeNode'` says whether the members are plain nodes
   * or a mix of its subclasses.
   *
   * What it buys is the difference between a reference and a record. Read non-polymorphically
   * against a base class, a member arrives with only the base's fields — a `TextBlock` hydrated as
   * a `WeNode` has no `text` at all, not a mislabelled one. Read against no class, there is no
   * shape to resolve and the read fails outright, which is why an untyped relation has never been
   * eagerly loadable and every caller drilled down one type at a time instead.
   *
   * Set it to `false` to opt an untyped relation out, which is worth doing only where the members'
   * own fields are genuinely never read.
   */
  polymorphic?: boolean;

  /**
   * What an LLM is told about this relation when the entity is an extraction target — the
   * counterpart of {@link PropertySchema.interpretationHint}, and prompt payload for the same reason.
   *
   * What it must carry that the declaration cannot is *which way round* the relation reads, and
   * when to fill it. A relation's target class and cardinality reach the prompt on their own; that
   * `source` is the broader end of a connection and `target` the narrower one does not, and without
   * it a model connecting a goal to its prerequisites picks a direction by coin toss.
   */
  interpretationHint?: string;
}

/**
 * Whether this relation's targets are read as the classes they actually are.
 *
 * Exported, and used by every consumer that needs the answer, so the default cannot be implemented
 * twice and drift — the same reason `whereUsesCombinator` sits beside the lowering it performs.
 * An untyped relation defaults to polymorphic because the alternative is not a cheaper read but a
 * failed one: with no target there is no shape to hydrate against.
 */
/**
 * The one name containment goes by above the backend — see `RelationSchema.containment`. What a
 * caller passes as `parent.predicate`, and what `schemas.entries` reports; a backend may store it
 * under its own containment predicate.
 *
 * Singular, as every relation predicate is: a link names one member.
 */
export const CONTAINMENT_PREDICATE = 'we://child';

/** An IRI prefix: a scheme, then nothing or a path ending in "/" or "#" ("conv://", "https://x.org/ns#"). */
const IRI_PREFIX = /^[a-z][a-z0-9+.-]*:\/\/([^\s]*[/#])?$/i;

/** Whether `value` is usable as a namespace (a type's, a document's) — see `recordIris.ts`. */
export function isIriPrefix(value: string): boolean {
  return IRI_PREFIX.test(value);
}

export function resolvesPolymorphically(rel: RelationSchema): boolean {
  return rel.polymorphic ?? rel.target === '';
}

export interface EntitySchema {
  /** Scalar fields, keyed by property name. */
  properties: Record<string, PropertySchema>;
  /** Typed edges, keyed by relation name. */
  relations: Record<string, RelationSchema>;

  /**
   * What this kind of thing is, in one line a person reads — "A picture, uploaded".
   *
   * Shown wherever a type is chosen or explained: the chooser's card, the key, an inspector's
   * heading. On the declaration rather than in a table beside the icons, because it is part of what
   * the type *is*, and a community's own types already carry one from the wizard — one field serves
   * both. Absent reads as nothing to say, not as an error.
   */
  description?: string;

  /**
   * `false`: records of this type carry no type statement. A record is of the type when it has the
   * type's required fields, so the type must declare at least one.
   *
   * Absent, every record says what it is the way the Records spec's RDF reading has it (`rdf:type`
   * and the type's IRI, `docs/spec/records/rdf.md`): a graph backend writes that statement, and a
   * backend that keeps each type in a container of its own (a SQL table) needs none. A type from a
   * vocabulary outside WE is usually written with no such statement, and declaring it so lets the type
   * match records another app wrote under that vocabulary.
   */
  typed?: false;

  /**
   * The vocabulary the type's class belongs to, as an IRI prefix: `'conv://'` makes `Question` the
   * class `conv://Question`. Absent, the document's {@link EntityManifest.namespace} applies, and
   * failing that its author's (see `recordIris.ts`).
   *
   * For a type that is part of a vocabulary from outside WE — a cartridge bringing shapes of its own,
   * records another app already holds — whose name has to stay that vocabulary's.
   */
  namespace?: string;

  /**
   * Name of an entity whose properties and relations this one also has, and its `typed: false`
   * where it says so.
   *
   * WE's content entities all extend a common node — comments and signals attach to anything —
   * and repeating that on twenty-odd entities would be the kind of duplication that drifts.
   */
  extends?: string;

  /**
   * A base entity: extended by others, never stored in its own right.
   *
   * It gets no type marker, because nothing is ever *of* this type — every instance is one of its
   * subtypes, and marking them as the base as well would make a query for the base return
   * everything.
   */
  abstract?: boolean;

  /**
   * Once written, a record of this type is never edited or deleted, and nothing is added to or taken
   * from its relations. What would change it is a new record instead: a role is taken back by a
   * revocation, never by editing or removing the grant.
   *
   * For records whose history is what they are worth — who was granted what, who agreed, who held
   * something when — where a later write erasing an earlier one would rewrite that history. Every
   * write passes `checkEntityWrite`, which refuses the change on every backend; a backend whose own
   * storage can also refuse it (a server, validators, links its peers will not remove) holds it there
   * too, and says how strongly in what it declares.
   */
  appendOnly?: boolean;

  /**
   * What an LLM is told this entity *is* when it is an interpretation/extraction target — the
   * class-level counterpart of `PropertySchema.interpretationHint`.
   */
  interpretationHint?: string;

  /**
   * An LLM may mint instances of this entity from what people said.
   *
   * The declaration that makes extraction targets *data*. It was a constant in one module —
   * `EXTRACT_CLASSES = ['TaskBlock', 'EventBlock']` — which meant a community could define a
   * `Sighting`, write careful hints for it, and never have anything extract one: the hints were
   * stored, synced and editable, and nothing read them.
   *
   * ## Why it is opt-in, and why the flag has to be explicit
   *
   * Every selected entity puts its **whole shape** into the prompt, every property hinted or not,
   * so the target list is the cost *and* the quality control — a longer one is slower, dearer and
   * vaguer rather than more capable. `TextBlock` is the case that makes this concrete: it is what a
   * transcript is made of, and most of its shape is serialization (`indent`, `textFormat`,
   * `listType`), so offering it is offering a model a dozen fields it can only fill with noise.
   * And a model somebody curates by hand should not have an interpreter minting rows into it,
   * which is a decision only its author can make.
   *
   * Deriving it instead from "carries an interpretationHint" does not work and was tried on paper:
   * `Relationship` carries hints — it is a *target* of hint-driven work, not of extraction — so the
   * derivation admits exactly the entity that must never be admitted.
   *
   * ## Where it does not belong
   *
   * Not a property of the `Shape` record. That record is metadata *about* a definition document;
   * this is a fact about the entity, so it lives beside `interpretationHint` in the document
   * itself — which also means it travels with a shape that is copied or forked, as a record
   * property would not.
   *
   * ## What it does not decide
   *
   * Whether a *pass* targets it. The space's declared targets are the default set; a call may
   * narrow that (see the transcribe module), and a space may switch auto-interpretation off entirely.
   * This says only that the entity is eligible.
   *
   * Absent means no, which is the right default: an entity becomes an extraction target by
   * somebody deciding it should be one.
   */
  extractable?: boolean;

  /**
   * What happens to a record of this subject class that a pass reading a conversation finds: `ask` puts it in
   * front of a person as an interpretation overlay to keep or skip, `auto` writes it as a record at once, `never`
   * does not look for this subject class at all. Absent means `ask`.
   *
   * It is about adoption, not eligibility. {@link extractable} says a pass may be asked for this subject class
   * (and puts its shape in the prompt); this says what the pass does with what it finds. A subject class with
   * `adoption: 'auto'` that is not extractable is never found, so nothing is written.
   *
   * The executor's pass is what honours it (the contract is in `docs/spec/records/record-types.md`,
   * "Adoption"). Hosts show it and set it; a host that shows interpretation overlays leaves out a `never` subject class.
   */
  adoption?: Adoption;

  /**
   * A person can author one of these inline, as a unit of content inside a composed document.
   *
   * ## Why this is a flag and not a second kind of thing
   *
   * "Entity" and "block" read as alternatives — they were two sibling directories in `@we/entities`
   * for a long time — but the manifest has only ever had one map, and every block is in it. A block
   * is not a different sort of declaration; it is an entity that answers yes to one extra question:
   * *can somebody make one of these fresh, inline, while writing a document?* `TaskBlock` says yes
   * and is also perfectly usable standalone on a board; `Space` says no, because creating one has
   * infrastructure consequences that inline authoring cannot carry.
   *
   * Expressing that as a flag rather than a folder is what lets the rule below be checked. It also
   * stops the vocabulary implying a split that the data never had.
   *
   * ## What it obliges
   *
   * A `version`, checked by {@link validateManifest}. Blocks are edited collaboratively inside a
   * document, so conflict resolution needs a counter to compare; entities that are not composed
   * are written by one owner at a time and need none. That rule predates this flag — it was prose
   * in CONVENTIONS.md that nothing enforced, and the folder it keyed off could not enforce it.
   *
   * ## What it does not decide
   *
   * Whether the block editor can *render* one. That needs Display and Input components, registered
   * through `registerBlock()` in `@we/block-shared`. This flag is the data half of the same fact,
   * and the two are deliberately separate: a backend reading the manifest learns which entities are
   * composable without having to load any UI at all.
   */
  blockable?: boolean;

  /**
   * A person can create one of these by hand, filling in these fields in this order.
   *
   * Two facts in one, because they are the same fact. Most entities are not hand-authored at all —
   * `Template`, `AgentSettings`, `ReadMarker` are written by the app, and `TextBlock` and
   * `DividerBlock` exist only inside a composed document — so a surface offering "create a…" needs
   * to know which of the two dozen names in the manifest are things anybody would want. And of an
   * entity that *is* authorable, only some properties are the author's: `version` is bookkeeping
   * and `occurrence` is derived, and a generated form that showed them would ask a person to fill
   * in the implementation.
   *
   * Naming the fields rather than flagging the ones to hide also fixes their order, which a form
   * needs and a property record does not reliably carry.
   *
   * Absent means "not authored by hand", which is the right default: an entity gains a form by
   * someone deciding it should have one. Entities a *community* defines are the other way round —
   * every property of a shape somebody wrote is theirs by construction, so those need no
   * declaration and never carry one.
   *
   * ## A form is not a place in "create something"
   *
   * What a person can create as content is every **block** there is a way to make (see `blockable`
   * and `composed`), and a community's own shapes. `Relationship` and `RelationshipType` have forms
   * and are not blocks: one is drawn between two records, the other named in space settings, and a
   * generic picker would make either wrong. Being content is what puts an entity in a picker, not
   * having a form — so no flag is needed to keep those two out.
   *
   * There was one, `offered`, and it had been asked to carry a second judgement as well: that a
   * picture or a file with nothing to belong to is not a thing anybody sets out to make. That did not
   * hold — a picture is as much a thing as a link — and it is gone with the flag.
   */
  authoring?: { fields: string[] };

  /**
   * Made by composing a document rather than by filling in fields — a post, a note, a board's card.
   * The composer is its authoring surface, so a surface offering "create something" opens that for
   * it instead of a form. Separate from `authoring`, which is a field list and would give a
   * container's display a list of fields it has nothing to say in.
   */
  composed?: boolean;

  /**
   * How an instance of this entity is shown when nothing was written to show it — the read-side
   * counterpart of `authoring`.
   *
   * A content type today is a model and two components, and the components are the only reason it
   * cannot arrive from a stranger. This is the half that lets a display be *derived* from the
   * declaration, the way `authoring` lets a form be: which property is the title, which is the
   * one-line summary, which holds the picture, and which fields are worth listing, in order.
   *
   * Every part is optional and the derivation guesses without it — the first required string is
   * the title, a `format: 'file'` string the media, `authoring.fields` the list. Declare it where
   * the guess is wrong, which is exactly what `control` is for on a property.
   */
  display?: {
    /**
     * What the type is called on screen, when its class name is not the word people use: a class
     * `StateOfAffair` shown as "Goal". Display only — the class name stays the type's identity.
     */
    label?: string;
    /**
     * What many of them are called, where the label made plural is not the word: "Topics" for a
     * `DiscussionTopic`, "People" for a `Person`. Unset, the label with English's regular plural.
     */
    plural?: string;
    /** Property that names the instance. */
    title?: string;
    /** Property shown beneath the title, one line. */
    summary?: string;
    /** Property holding the picture or file to show. */
    media?: string;
    /** Properties to list, in order. Defaults to `authoring.fields`, else every property. */
    fields?: string[];
  };
}

export interface EntityManifest {
  version: string;
  /**
   * The IRI prefix of this document's record types and fields, as the Records spec defines it: a
   * type `T` is the class `<namespace>T`, and a field with no `predicate` is `<namespace><field>`.
   * A type's own {@link EntitySchema.namespace} overrides it.
   *
   * Absent, the host gives the document its author's namespace: `we://` for WE's built-ins, a
   * module's `we://module/<id>/`, a shape's `we://shape/<uuid>/`, a bundle's id. Never a backend's own
   * choice: every IRI is derived by `classIri` / `fieldIri` (`recordIris.ts`), so two backends holding
   * one manifest name its types the same way.
   */
  namespace?: string;
  /** Entities keyed by name (the key IS the entity name). */
  entities: Record<string, EntitySchema>;
  /**
   * Declared operations: named compound writes over these entities (and any the host already has),
   * keyed by bare name. The host assigns the namespace from whoever declared the manifest — `core`
   * for WE's own, a module's id, a bundle's id — so a manifest cannot claim another's names.
   *
   * Only their structure is checked here. Whether every name an operation reads is bound, every
   * entity and field it writes is known and every call resolves is judged by `validateOperations` in
   * `@we/entities`, which has the expression language this package cannot depend on.
   */
  operations?: Record<string, OperationDefinition>;
}

// ─── Declared operations (the format) ──────────────────────────────────────────

/**
 * A value in an operation: a plain JSON value is a literal, `{ $: '<expression>' }` an expression
 * over the operation's bound names, and an object or list may nest either.
 */
export type OperationValue = unknown;

/** `{ $: '<expression>' }` — the only spelling of an expression, as in templates. */
export interface OperationExpression {
  $: string;
}

export type OperationParamType = 'string' | 'number' | 'boolean' | 'list' | 'object' | 'json';

export interface OperationParam {
  /** `json` is anything. */
  type: OperationParamType;
  /** Defaults to false. A missing optional param is absent, and an absent value matches no comparison. */
  required?: boolean;
  description?: string;
}

/**
 * A closed set of entity categories an operation may name in `oneOf`. A category is resolved against
 * the entities the host has registered when the step runs, so a block type a module brings is one
 * without the operation naming it.
 *
 * - `blockable` is every entity whose schema says {@link EntitySchema.blockable}.
 * - `any` is every record type the dataset the operation runs in can read and write — WE's own, a
 *   module's, a community's shape, a foreign app's model. For the generic writes a form or an
 *   inspector makes on whatever record is in front of it, which no list could name. The entities
 *   that decide who may write what are never in it: an operation cannot write them at all.
 */
export const OPERATION_CATEGORIES = ['blockable', 'any'] as const;
export type OperationCategory = (typeof OPERATION_CATEGORIES)[number];

/** One entry of a `oneOf`: an entity by name, or every entity in a category. */
export type OneOfEntry = string | { category: OperationCategory };

/** Whether an entity's schema puts it in a category. Abstract entities are in none: nothing is ever one. */
export function inCategory(entity: EntitySchema, category: OperationCategory): boolean {
  if (entity.abstract) return false;
  switch (category) {
    case 'blockable':
      return Boolean(entity.blockable);
    case 'any':
      return true;
  }
}

/**
 * Records under one, by the parent's relation — the `$query` scope with a single anchor. `levels`
 * walks the relation depth by depth, keeping that many per anchor at each; `transitive` walks it to
 * the bottom. Either answers flat, every record under the anchor at any depth it reached.
 */
export interface OperationScope {
  anchor: string;
  via: string;
  anchorId: OperationValue;
  levels?: number[];
  transitive?: boolean;
}

export interface FindStep {
  as: string;
  entity: string;
  /** The `$query` where-object, with values in value positions. */
  where?: Record<string, OperationValue>;
  order?: Record<string, 'asc' | 'desc'>;
  limit?: OperationValue;
  scope?: OperationScope;
  /** Exactly one record, or the precondition error `notFound` / `ambiguous`. Otherwise a list. */
  one?: boolean;
  /** Read again at the end of the operation; `expectChanged` if the ids differ. */
  expect?: boolean;
}

export interface CreateStep {
  as?: string;
  /** A literal name, or an expression whose value must be one of `oneOf`. */
  entity: string | OperationExpression;
  oneOf?: OneOfEntry[];
  /** The fields, or one expression giving them all — for a record whose entity is chosen at run time. */
  fields: Record<string, OperationValue> | OperationExpression;
  parent?: { id: OperationValue; relation: string; entity?: string };
  /**
   * The fields whose values are the record's identity: its id derives from the entity and these
   * values rather than from the invocation, so every create of the same identity, anywhere, names
   * the same record, and a second is refused as `recordExists`.
   */
  identity?: string[];
  /**
   * The run may record what undoes this create: deleting the record again, guarded on its fields
   * being as made. Allowed only on an entity nothing can point at or hold anything (a leaf), so the
   * undo can take nothing else with it.
   */
  inverse?: true;
}

/**
 * What a delete keeps so the run can make the record again on an undo: these fields as they stood,
 * the record it was under, and a where that, matching anything under that parent, says the record
 * has been put back already.
 */
export interface DeleteInverse {
  fields: string[];
  parent?: { id: OperationValue; relation: string; entity?: string };
  unless?: Record<string, OperationValue>;
}

export interface UpdateStep {
  /** A literal name, or an expression whose value must be one of `oneOf`. */
  entity: string | OperationExpression;
  oneOf?: OneOfEntry[];
  id: OperationValue;
  fields?: Record<string, OperationValue> | OperationExpression;
  /** Fields to clear. */
  unset?: string[];
}

export interface DeleteStep {
  /** A literal name, or an expression whose value must be one of `oneOf`. */
  entity: string | OperationExpression;
  oneOf?: OneOfEntry[];
  id: OperationValue;
  /**
   * Only the invoker's own record: with `true`, one the invoker made; with a field's name, one that
   * field says is about the invoker, whoever made it — an involvement somebody else put them on. The
   * run refuses (`notOwn`) any other. So the step takes back the invoker's own part and nobody else's,
   * and the effect summary does not count it as destructive.
   */
  own?: boolean | string;
  /**
   * What the run keeps so an undo can make the record again. Allowed only on an entity nothing can
   * point at or hold anything (a leaf); the effect summary then counts the step as a restorable
   * delete (`deleteRestorable`), which is not destructive.
   */
  inverse?: DeleteInverse;
  /**
   * The record is a duplicate of this one, which stays: the run refuses (`notDuplicate`) unless both
   * are of the entity, both are found under `under`, and they are equal on every field of `same`. So
   * what the step removes is said again by a record that stays, and the effect summary counts it as
   * `deleteDuplicate`, which is not destructive.
   */
  duplicateOf?: OperationValue;
  /** With `duplicateOf`: the fields the two records must hold alike. */
  same?: string[];
  /** With `duplicateOf`: the parent both are found under, as a find's scope names one. */
  under?: OperationScope;
  /**
   * The record holds nothing in any of these relations, or the run refuses (`answered`): nobody has
   * answered it or reacted to it. They must be every to-many relation the entity has, so the step
   * deletes only a record holding nothing at all, and the effect summary counts it as `detach`, which
   * is not destructive.
   */
  unanswered?: string[];
}

export interface LinkStep {
  /**
   * A literal name, or an expression whose value must be one of `oneOf` — for a record whose entity
   * the caller knows and the definition cannot, such as the subject of a thread.
   */
  entity: string | OperationExpression;
  oneOf?: OneOfEntry[];
  id: OperationValue;
  /**
   * A literal name, or an expression giving one — for a record the definition cannot name, whose
   * relations it cannot either. An expression's value is judged by the backend when the step runs,
   * which refuses a relation the record does not declare, or one holding a single record.
   */
  relation: string | OperationExpression;
  target: OperationValue;
  /** Strict link fails with `alreadyLinked` when present; strict unlink with `notLinked` when absent. */
  strict?: boolean;
}

export interface UnlinkStep extends LinkStep {
  /**
   * A record of the same entity that holds the target through the same relation once the step has
   * run: the target leaves `id` and is held by this one, in the one step, so it never leaves the
   * graph and the effect summary counts a move (`move:<relation>`), not a removal. Linked at the end
   * only when it does not hold the target already, so a place an earlier step gave it is kept. With
   * it, `id` may come out absent, which only links.
   */
  moveTo?: OperationValue;
}

export interface SetRelationStep {
  /** A literal name, or an expression whose value must be one of `oneOf`. */
  entity: string | OperationExpression;
  oneOf?: OneOfEntry[];
  id: OperationValue;
  /** A literal name, or an expression giving one — see {@link LinkStep.relation}. */
  relation: string | OperationExpression;
  /** The whole ordered list. */
  targets: OperationValue;
  /**
   * Members the list leaves out stay, after it, in the order they held — so the step orders and adds,
   * and never removes. The effect summary records it as an addition only.
   */
  keep?: boolean;
}

export interface ForEachStep {
  in: OperationValue;
  as: string;
  /** The item's stable identity. Default `item.id`, else `item.key`. */
  key?: OperationExpression;
  steps: OperationStep[];
}

export interface CheckStep {
  condition: OperationValue;
  /** A name in the operation's `errors`. */
  error: string;
}

export interface CallStep {
  as?: string;
  /** `<namespace>.<name>`. */
  operation: string;
  args?: Record<string, OperationValue>;
}

/** What every step may carry beside its verb: a guard, skipping the step when falsy. */
interface StepGuard {
  when?: OperationValue;
}

/** A step: exactly one verb key, plus an optional `when`. A closed union — an unknown verb is refused. */
export type OperationStep = StepGuard &
  (
    | { find: FindStep }
    | { create: CreateStep }
    | { update: UpdateStep }
    | { delete: DeleteStep }
    | { link: LinkStep }
    | { unlink: UnlinkStep }
    | { setRelation: SetRelationStep }
    | { forEach: ForEachStep }
    | { check: CheckStep }
    | { call: CallStep }
  );

export type OperationVerb =
  'find' | 'create' | 'update' | 'delete' | 'link' | 'unlink' | 'setRelation' | 'forEach' | 'check' | 'call';

export const OPERATION_VERBS: readonly OperationVerb[] = [
  'find',
  'create',
  'update',
  'delete',
  'link',
  'unlink',
  'setRelation',
  'forEach',
  'check',
  'call',
];

/** The verb of a step, read off its one verb key. */
export function stepVerb(step: OperationStep): OperationVerb {
  return OPERATION_VERBS.find((verb) => verb in step)!;
}

export interface OperationDefinition {
  /** One sentence, for the AI context and the install screen. */
  description: string;
  params?: Record<string, OperationParam>;
  /** Named precondition errors a `check` may raise, each with a person-readable message. */
  errors?: Record<string, string>;
  steps: OperationStep[];
  /** Evaluated after the last step and handed to the caller. */
  returns?: OperationValue;
  /**
   * The queue an invocation joins, as an expression over the params: invocations whose key comes out
   * the same run one after another in the dataset, each starting once the one before it has finished.
   * For an operation that reads before it writes, where two calls racing would both read the state
   * before either wrote — two presses of one reaction making two reactions. An absent key queues
   * nothing. Operations that share a key text share the queue.
   */
  serial?: { $: string };
  /**
   * Others must agree before it runs. Invoking it then writes nothing: it opens a run of the one-step
   * workflow it is short for, keeping the args, and answers pending; once the agreement holds, the ask
   * that makes it hold runs the operation with those args, as the person who made it. See
   * {@link OperationAgreement}.
   */
  agreement?: OperationAgreement;
}

/**
 * What an operation needing agreement needs: a count of people (`count`, from `from`), or a consensus
 * rule (`rule`), never both. The invoker's own call is the first vote for it. `on` names the param
 * holding the record the operation is invoked on — what its run is about, whose part-holders a
 * `{ part }` counts, and the first record of its closed list.
 */
export interface OperationAgreement {
  /** At least 1. Absent when `rule` says what is needed. */
  count?: number;
  /** Who counts toward `count`: a role, a part, a slot, a query, or `members` (absent: anybody). */
  from?: Who;
  /** A consensus rule, in place of `count` and `from`. */
  rule?: ConsensusRule;
  /** The record the operation is on: the param naming it, and the kind of record it is. */
  on?: { param: string; entity: string };
}

// ─── Zod schema (structural validation) ────────────────────────────────────────

const scalarType = z.enum(['string', 'number', 'boolean', 'datetime', 'json']);
const cardinality = z.enum(['one', 'many']);

const propertySchema = z.object({
  type: scalarType,
  required: z.boolean().optional(),
  format: z.literal('file').optional(),
  readAs: z.literal('dataUri').optional(),
  default: z.union([z.string(), z.number(), z.boolean()]).optional(),
  predicate: z.string().optional(),
  interpretationHint: z.string().optional(),
  identity: z.boolean().optional(),
  options: z.array(z.union([z.string(), z.number()])).optional(),
  control: z.enum(['textarea', 'date', 'datetime', 'color', 'url', 'icon']).optional(),
});
const relationSchema = z.object({
  target: z.string(),
  cardinality,
  reverseOf: z.string().optional(),
  predicate: z.string().optional(),
  containment: z.boolean().optional(),
  ordered: z.boolean().optional(),
  polymorphic: z.boolean().optional(),
});
const entitySchema = z.object({
  properties: z.record(z.string(), propertySchema),
  relations: z.record(z.string(), relationSchema),
  typed: z.literal(false).optional(),
  namespace: z.string().optional(),
  extends: z.string().optional(),
  abstract: z.boolean().optional(),
  appendOnly: z.boolean().optional(),
  interpretationHint: z.string().optional(),
  description: z.string().optional(),
  extractable: z.boolean().optional(),
  adoption: z.enum(ADOPTIONS).optional(),
  blockable: z.boolean().optional(),
  authoring: z.object({ fields: z.array(z.string()) }).optional(),
  composed: z.boolean().optional(),
  display: z
    .object({
      label: z.string().optional(),
      plural: z.string().optional(),
      title: z.string().optional(),
      summary: z.string().optional(),
      media: z.string().optional(),
      fields: z.array(z.string()).optional(),
    })
    .optional(),
});

// Steps are strict objects: a key the format does not have is refused rather than dropped, because
// an implementation that silently ignored one (a misspelt `when`) would run a different operation
// from the one written.
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const name = z.string().regex(IDENTIFIER, 'must be a name: letters, digits and _, not starting with a digit');
const expressionToken = z.strictObject({ $: z.string() });
const value = z.unknown();
// `z.unknown()` admits a missing key, so a value the step cannot run without says it is required.
const present = z.unknown().refine((v) => v !== undefined, 'is required');
const valueMap = z.record(z.string(), value);
const guard = { when: value.optional() };
const oneOf = z.array(z.union([z.string(), z.strictObject({ category: z.enum(OPERATION_CATEGORIES) })])).optional();
const linkBody = z.strictObject({
  entity: z.union([z.string(), expressionToken]),
  oneOf,
  id: present,
  relation: z.union([z.string(), expressionToken]),
  target: present,
  strict: z.boolean().optional(),
});

const operationStepSchema: z.ZodType<OperationStep> = z.lazy(() =>
  z.union([
    z.strictObject({
      ...guard,
      find: z.strictObject({
        as: name,
        entity: z.string(),
        where: valueMap.optional(),
        order: z.record(z.string(), z.enum(['asc', 'desc'])).optional(),
        limit: value.optional(),
        scope: z
          .strictObject({
            anchor: z.string(),
            via: z.string(),
            anchorId: present,
            levels: z.array(z.number().int().positive()).min(1).optional(),
            transitive: z.boolean().optional(),
          })
          .refine((scope) => !(scope.levels && scope.transitive), 'takes levels or transitive, not both')
          .optional(),
        one: z.boolean().optional(),
        expect: z.boolean().optional(),
      }),
    }),
    z.strictObject({
      ...guard,
      create: z.strictObject({
        as: name.optional(),
        entity: z.union([z.string(), expressionToken]),
        oneOf,
        fields: z.union([expressionToken, valueMap]),
        parent: z.strictObject({ id: present, relation: z.string(), entity: z.string().optional() }).optional(),
        identity: z.array(z.string()).min(1).optional(),
        inverse: z.literal(true).optional(),
      }),
    }),
    z.strictObject({
      ...guard,
      update: z.strictObject({
        entity: z.union([z.string(), expressionToken]),
        oneOf,
        id: present,
        fields: z.union([expressionToken, valueMap]).optional(),
        unset: z.array(z.string()).optional(),
      }),
    }),
    z.strictObject({
      ...guard,
      delete: z.strictObject({
        entity: z.union([z.string(), expressionToken]),
        oneOf,
        id: present,
        own: z.union([z.boolean(), z.string().min(1)]).optional(),
        inverse: z
          .strictObject({
            fields: z.array(z.string()).min(1),
            parent: z.strictObject({ id: present, relation: z.string(), entity: z.string().optional() }).optional(),
            unless: valueMap.optional(),
          })
          .optional(),
        duplicateOf: value.optional(),
        same: z.array(z.string()).min(1).optional(),
        under: z.strictObject({ anchor: z.string(), via: z.string(), anchorId: present }).optional(),
        unanswered: z.array(z.string()).min(1).optional(),
      }),
    }),
    z.strictObject({ ...guard, link: linkBody }),
    // `moveTo` is the unlink's alone: a link or a setRelation carrying one is refused as an unknown key.
    z.strictObject({ ...guard, unlink: linkBody.extend({ moveTo: value.optional() }) }),
    z.strictObject({
      ...guard,
      setRelation: z.strictObject({
        entity: z.union([z.string(), expressionToken]),
        oneOf,
        id: present,
        relation: z.union([z.string(), expressionToken]),
        targets: present,
        keep: z.boolean().optional(),
      }),
    }),
    z.strictObject({
      ...guard,
      forEach: z.strictObject({
        in: present,
        as: name,
        key: expressionToken.optional(),
        steps: z.array(operationStepSchema),
      }),
    }),
    z.strictObject({ ...guard, check: z.strictObject({ condition: present, error: name }) }),
    z.strictObject({
      ...guard,
      call: z.strictObject({
        as: name.optional(),
        operation: z.string().regex(/^[a-z][a-z0-9-]*\.[A-Za-z_][A-Za-z0-9_]*$/, 'must be "<namespace>.<name>"'),
        args: valueMap.optional(),
      }),
    }),
  ]),
);

export const operationDefinitionSchema = z.strictObject({
  description: z.string(),
  params: z
    .record(
      name,
      z.strictObject({
        type: z.enum(['string', 'number', 'boolean', 'list', 'object', 'json']),
        required: z.boolean().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  errors: z.record(name, z.string()).optional(),
  steps: z.array(operationStepSchema),
  returns: value.optional(),
  serial: expressionToken.optional(),
  // The rule and who counts are checked whole by the static checks, which say what is wrong in words.
  agreement: z
    .strictObject({
      count: z.number().optional(),
      from: z.custom<Who>().optional(),
      rule: z.custom<ConsensusRule>().optional(),
      on: z.strictObject({ param: name, entity: z.string().min(1) }).optional(),
    })
    .optional(),
});

export const operationsSchema = z.record(name, operationDefinitionSchema);

export const modelManifestSchema = z.object({
  version: z.string(),
  namespace: z.string().optional(),
  entities: z.record(z.string(), entitySchema),
  operations: operationsSchema.optional(),
});

// ─── Validation (structure + referential integrity) ────────────────────────────

export interface ManifestError {
  path: string;
  message: string;
}

/**
 * Validate a manifest: structure (via Zod) plus referential integrity that Zod can't express —
 * every relation `target` names a real entity, and every `reverseOf` names a real relation on that
 * target. Returns the typed manifest when valid.
 *
 * `opts.externalEntities` names entities defined *outside* this manifest that targets and
 * `extends` may legitimately reference — a space shape relating to `LocationBlock` (core
 * vocabulary) or to a sibling shape stored separately. `reverseOf` cannot be checked against an
 * external target (its relations are not in view), so it is refused there rather than guessed at.
 */
export function validateManifest(
  input: unknown,
  opts?: { externalEntities?: Iterable<string> },
): { valid: true; manifest: EntityManifest } | { valid: false; errors: ManifestError[] } {
  const parsed = modelManifestSchema.safeParse(input);
  if (!parsed.success) {
    return {
      valid: false,
      errors: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    };
  }
  const manifest = parsed.data as EntityManifest;
  const errors: ManifestError[] = [];
  const entityNames = new Set(Object.keys(manifest.entities));
  const external = new Set(opts?.externalEntities ?? []);
  const known = (name: string) => entityNames.has(name) || external.has(name);

  if (manifest.namespace !== undefined && !isIriPrefix(manifest.namespace)) {
    errors.push({
      path: 'namespace',
      message: `"${manifest.namespace}" is not an IRI prefix — ending in "://", "/" or "#", as "conv://" or "https://example.org/ns#"`,
    });
  }
  for (const [entityName, entity] of Object.entries(manifest.entities)) {
    if (entity.extends && !known(entity.extends)) {
      errors.push({ path: `entities.${entityName}.extends`, message: `unknown entity "${entity.extends}"` });
    }
    // Exactly-one-at-most is part of what `identity` means (it is THE dedup key), and a manifest
    // author has no other way to find out — the compiler would happily decorate both and the
    // failure would surface as duplicated extractions much later.
    const identityProps = Object.entries(entity.properties)
      .filter(([, spec]) => spec.identity)
      .map(([propName]) => propName);
    if (identityProps.length > 1) {
      errors.push({
        path: `entities.${entityName}.properties`,
        message: `more than one identity property (${identityProps.join(', ')}) — an entity has at most one dedup key`,
      });
    }
    // Nothing is ever *of* an abstract entity, so nothing could be minted as one — and a target
    // list built by collecting type IRIs would carry a name the executor cannot resolve to a shape,
    // failing the whole pass rather than the one entry.
    if (entity.extractable && entity.abstract) {
      errors.push({
        path: `entities.${entityName}.extractable`,
        message: 'an abstract entity cannot be an interpretation target — nothing is ever an instance of it',
      });
    }
    // With no type statement, a record is of the type when it has the type's required fields. With
    // none required, every record in the dataset would be one.
    if (entity.typed === false && !entity.abstract && !Object.values(entity.properties).some((p) => p.required)) {
      errors.push({
        path: `entities.${entityName}.typed`,
        message: 'an untyped type needs a required property — it is how a record is known to be one',
      });
    }
    if (entity.namespace !== undefined && !isIriPrefix(entity.namespace)) {
      errors.push({
        path: `entities.${entityName}.namespace`,
        message: `"${entity.namespace}" is not an IRI prefix — ending in "://", "/" or "#", as "conv://" or "https://example.org/ns#"`,
      });
    }
    // A block is edited collaboratively inside a document, so resolving two concurrent edits needs
    // a counter to compare. This was a rule in CONVENTIONS.md that nothing checked, because the
    // thing it keyed off was which directory the file sat in.
    if (entity.blockable && !entity.abstract && !entity.properties.version) {
      errors.push({
        path: `entities.${entityName}.blockable`,
        message:
          'a blockable entity needs a `version` property — it is what resolves concurrent edits inside a document',
      });
    }
    for (const propName of Object.keys(entity.properties)) {
      /*
        Every record already carries these, whatever its kind (`RECORD_BASE_FIELDS`). A property
        of the same name would be shadowed by the record's own, or would shadow it, depending on the
        backend — so it is refused here, once, rather than by whichever backend notices.
      */
      if ((RECORD_BASE_FIELDS as readonly string[]).includes(propName))
        errors.push({
          path: `entities.${entityName}.properties.${propName}`,
          message: `"${propName}" is a field every record already has (${RECORD_BASE_FIELDS.join(', ')}) — pick another name`,
        });
    }
    for (const [propName, spec] of Object.entries(entity.properties)) {
      // A `json` property holds a structured value and a default here is a scalar, so the two
      // cannot agree. Absent is the only starting point a value field has; a reader that wants
      // "none yet" to look like an empty list says so where it reads.
      if (spec.type === 'json' && spec.default !== undefined) {
        errors.push({
          path: `entities.${entityName}.properties.${propName}.default`,
          message: 'a json property has no default — absent is how a value field starts',
        });
      }
      if (!spec.options) continue;
      const base = `entities.${entityName}.properties.${propName}.options`;
      if (spec.options.length === 0) {
        errors.push({ path: base, message: 'options must not be empty — omit the field for an open value' });
      }
      const expected = spec.type === 'number' ? 'number' : spec.type === 'string' ? 'string' : null;
      if (!expected) {
        errors.push({
          path: base,
          message: `options are only meaningful on string/number properties, not "${spec.type}"`,
        });
      } else if (spec.options.some((o) => typeof o !== expected)) {
        errors.push({ path: base, message: `every option must be a ${expected} to match the property type` });
      } else if (spec.default !== undefined && !spec.options.includes(spec.default as string | number)) {
        errors.push({ path: base, message: `default "${spec.default}" is not one of the declared options` });
      }
    }
    for (const [relName, rel] of Object.entries(entity.relations)) {
      const base = `entities.${entityName}.relations.${relName}`;
      // Checked before the untyped early-out below, because the relation this exists for is both:
      // a collection's children name no target class and are still in a chosen order.
      if (rel.ordered && rel.cardinality !== 'many') {
        errors.push({
          path: `${base}.ordered`,
          message: `"${relName}" holds one ${rel.target || 'record'}, so it has no order to declare`,
        });
      }
      if (rel.containment && rel.predicate !== undefined && rel.predicate !== CONTAINMENT_PREDICATE) {
        errors.push({
          path: `${base}.predicate`,
          message: `"${relName}" is containment, so it is named ${CONTAINMENT_PREDICATE} on every backend`,
        });
      }
      // An empty target is an untyped reference, not a broken one.
      if (rel.target === '') continue;
      if (!known(rel.target)) {
        errors.push({ path: `${base}.target`, message: `unknown target entity "${rel.target}"` });
        continue;
      }
      if (rel.reverseOf && !entityNames.has(rel.target)) {
        // The target is external, so its relations are not in view — refusing beats guessing.
        errors.push({
          path: `${base}.reverseOf`,
          message: `cannot declare reverseOf against external entity "${rel.target}"`,
        });
        continue;
      }
      if (rel.reverseOf && !(rel.reverseOf in manifest.entities[rel.target].relations)) {
        errors.push({
          path: `${base}.reverseOf`,
          message: `"${rel.reverseOf}" is not a relation on "${rel.target}"`,
        });
        continue;
      }
      /*
        Two relations each naming the other as `reverseOf`: neither is the forward one, so neither owns
        the link and nothing can be written through either. Reported once, on the end that sorts first.
      */
      const own = `${entityName}.${relName}`;
      const other = `${rel.target}.${rel.reverseOf}`;
      if (
        rel.reverseOf &&
        manifest.entities[rel.target].relations[rel.reverseOf].reverseOf === relName &&
        own <= other
      ) {
        errors.push({
          path: `${base}.reverseOf`,
          message:
            own === other
              ? `"${own}" names itself as reverseOf, so nothing owns its link`
              : `"${own}" and "${other}" each name the other as reverseOf, so neither owns the link and nothing can be written through either — drop reverseOf from the one that holds it`,
        });
      }
    }
  }

  return errors.length ? { valid: false, errors } : { valid: true, manifest };
}

// ─── Lookup helpers (used by the query engine / IR compiler) ────────────────────

export function getEntity(manifest: EntityManifest, name: string): EntitySchema | undefined {
  return manifest.entities[name];
}

export function getProperty(manifest: EntityManifest, entity: string, property: string): PropertySchema | undefined {
  return manifest.entities[entity]?.properties[property];
}

export function getRelation(manifest: EntityManifest, entity: string, relation: string): RelationSchema | undefined {
  return manifest.entities[entity]?.relations[relation];
}

/**
 * Names of the entities a manifest declares an LLM may mint — see {@link EntitySchema.extractable}.
 *
 * Sorted, because the answer becomes an `AutoProcessorConfig`'s class list and two peers computing
 * a different order for the same set would each see the other's registration as a change worth
 * rewriting. The executor sorts what it loads back for the same reason.
 *
 * One function over one field, rather than each caller filtering: core vocabulary and a community's
 * own shapes are both manifests, so "what may be extracted here" is this run twice and concatenated
 * — which is exactly what keeps a shape defined this morning on equal footing with `TaskBlock`.
 */
export function interpretableEntities(manifest: EntityManifest): string[] {
  return Object.entries(manifest.entities)
    .filter(([, entity]) => entity.extractable && !entity.abstract)
    .map(([name]) => name)
    .sort();
}

/**
 * Names of the entities whose records can be authored inline in a document — see
 * {@link EntitySchema.blockable}.
 *
 * Sorted for the same reason {@link interpretableEntities} is: the answer is compared between peers
 * and between runs, and two orderings of one set read as a change.
 */
export function blockableEntities(manifest: EntityManifest): string[] {
  return Object.entries(manifest.entities)
    .filter(([, entity]) => entity.blockable && !entity.abstract)
    .map(([name]) => name)
    .sort();
}
