/**
 * `InterpretationPort` over AD4M's generic interpretation engine.
 *
 * Less thin than {@link createAd4mTranscriptionPort}, and the extra weight is all translation
 * between two vocabularies that genuinely differ. The executor speaks SHACL target-class URIs and
 * raw predicates; the port speaks WE's entity and property names, because a caller that had to know
 * `we://TaskBlock` and `we://due_date` would be coupled to the backend in everything but the import.
 *
 * ## What the executor does, and what this still does
 *
 * **Parenting, for what a pass creates, is the executor's.** A `TaskBlock` with no parent is a real,
 * queryable record that no WE route lists, because the routes reach content by traversal. So the
 * request's `parent` (and `provenance`) go to the executor as `mintScopes`, and it writes those
 * links in the same commit as the record it creates — there is no window with a record and no edge,
 * and nothing here to repair one. It links only records it creates: a pass that *matches* an existing
 * record (one outside the conversation's own namespace) does not parent it, so those few links are
 * still written here, once, for the records the pass reported.
 *
 * **Naming.** Overlay values come back keyed by predicate. They are re-keyed to property names off
 * the perspective's own registered shapes, so a review UI can render "title: Ship the docs".
 * Predicates that map to nothing are dropped rather than shown raw: a reviewer cannot make a good
 * accept/reject decision about `we://x_7` and should not be asked to.
 */
import { Link, LinkQuery, Literal, type PerspectiveProxy } from '@coasys/ad4m';
import type {
  DatasetHandle,
  InterpretationActivity,
  InterpretationPhase,
  InterpretationPort,
  InterpretationProposal,
  InterpretationRequest,
  InterpretationResult,
  ParentRef,
  TranscriptTurn,
  WatchRequest,
} from '@we/backend-shared';
import { CORE_RECORD_NAMESPACE, trace } from '@we/backend-shared';
import { getEntity, getEntityForDataset, getEntityTargetClass, getRegisteredEntityNames } from '@we/entities';

import { RDF_TYPE } from './iris';
import { recordMissingMethod } from './missingMethods';
import { readShapeProperties } from './perspectiveHelpers';
import { parentPredicate, predicateOfRelation } from './relationPredicates';

const proxy = (dataset: DatasetHandle) => dataset as PerspectiveProxy;

/** The link that marks a record as carrying a staged suggestion — the executor's `OVERLAY_KIND_PRED`. */
const OVERLAY_KIND_PREDICATE = 'ad4m://interp/kind';

/** How long a staged-suggestion watch nobody holds stays up, for a holder about to come back. */
const PROPOSAL_WATCH_GRACE_MS = 1500;

/**
 * Answer `false` where the executor refuses because the suggestion is not staged any more.
 *
 * The port promises "whether anything changed", and the executor throws instead. In a shared space
 * that is the ordinary case rather than an error: two members looking at the same card, or one whose
 * screen had not caught up, press on a suggestion somebody else already settled — and a throw left
 * that card impossible to clear from the second screen.
 */
async function alreadyResolvedIsFalse(decide: () => Promise<boolean>): Promise<boolean> {
  try {
    return await decide();
  } catch (error) {
    if (/no overlay on/.test(error instanceof Error ? error.message : String(error))) return false;
    throw error;
  }
}

/**
 * Fallback URI namespace for instances minted without a `parent` to hang them under.
 *
 * Deliberately not `we://` — these are machine-authored instances whose provenance is worth being
 * able to see in a raw link dump, and sharing the namespace of hand-authored records would throw
 * that away for the sake of tidiness.
 */
const DEFAULT_BASE_PREFIX = 'we://interpreted/';

/** Where a standing watch keeps its filing: beside its processor config, never on it. */
const FILING_PREDICATE = 'we://extraction_filing';
const filingNode = (watchId: string) => `ad4m://autoprocessor/${watchId}/filing`;

/** Where a turn's words live, and what marks a child as one rather than any other block. */
const TEXT_PREDICATE = 'we://text';
const TEXT_BLOCK_TYPE = { predicate: RDF_TYPE, value: `${CORE_RECORD_NAMESPACE}TextBlock` } as const;
/** The link from a thread's subject to every response under it — see {@link transcriptScopeQuery}. */
const THREAD_PREDICATE = 'we://thread';
/** Where a text line records how it came to be — see {@link transcriptScopeQuery}. */
const TEXT_SOURCE_PREDICATE = 'we://text_source';
/** What a person said or wrote, by that field. Anything else is not read as input. */
const INPUT_SOURCES = ['spoken', 'typed', 'corrected'] as const;

/**
 * The conversation a request is about: its provenance where it names one, else its parent.
 *
 * The two coincide when a pass files what it finds into what it read, and part when every
 * conversation files into one shared collection — see `provenance` on the port. Everything that
 * makes a pass *this conversation's* keys on this: the namespace it mints under, what a watch reads,
 * and which pass history it is recorded in.
 */
const conversationOf = (request: { parent?: { id: string }; provenance?: { id: string } }) =>
  request.provenance?.id ?? request.parent?.id;

/** The namespace a conversation's instances are minted under. */
const prefixFor = (conversation: string) => `${DEFAULT_BASE_PREFIX}${encodeURIComponent(conversation)}/`;

/**
 * The link saying how a conversation relates to a record its pass touched: it made it, or it
 * recognised it.
 *
 * Told apart by the id, because a pass mints everything new under its own conversation's namespace
 * (`prefixFor`) — so a record outside it is one the pass matched rather than made: another call's,
 * the space's own, or somebody's typed by hand. One made by an earlier pass of this same conversation
 * is inside it, and is rightly still "made here". Without a `recognised` link named, everything is
 * provenance, as it was.
 */
export function provenanceLink(
  id: string,
  prefix: string,
  provenance: Linked | undefined,
  recognised: Linked | undefined,
): { id: string; predicate: string } | undefined {
  if (!provenance) return undefined;
  return recognised && !id.startsWith(prefix) ? recognised : provenance;
}

type Linked = { id: string; predicate: string };

/** Where a pass files what it reports: the collection, and how its conversation relates to a record. */
type Filing = {
  id: string;
  predicate: string;
  provenance?: Linked;
  recognised?: Linked;
  prefix: string;
};

/**
 * The links the executor writes, in the record's own commit, for every record a pass creates.
 *
 * The parent edge, and the provenance edge where a conversation is named. Both are the ones the
 * records under the conversation's prefix used to be given here after the fact, so the predicates
 * are the ones the caller resolved — never a second reading of them.
 */
function mintScopesFor(parent: Linked, provenance: Linked | undefined): Linked[] {
  const scopes = [{ id: parent.id, predicate: parent.predicate }];
  if (provenance) scopes.push({ id: provenance.id, predicate: provenance.predicate });
  return scopes;
}

/**
 * File the records a pass reported but did not create.
 *
 * The executor links what it creates. A base under the conversation's prefix is that, so it is left
 * alone; a base outside it is one the pass matched, which the executor never parents. For those the
 * parent link and the provenance (or `recognised`) link are written, each only where it is missing:
 * a watch reports the same matched record on every pass, and this used to add the edge again each
 * time.
 *
 * One lookup per matched base, by its target, and one batch write. The lookup is the executor's own
 * link query rather than SPARQL built here, because a link target's storage form differs from an
 * id's: a `literal:string:` target is stored as an RDF literal, so a SPARQL IRI term for it would
 * never match the links already there. The executor converts the wire form itself, for every
 * literal form and for IRIs. Matched bases per event are few — records the pass recognised, not made.
 */
async function fileMatched(perspective: PerspectiveProxy, filing: Filing, bases: readonly string[]): Promise<void> {
  const matched = [...new Set(bases)].filter((base) => !base.startsWith(filing.prefix));
  if (!matched.length) return;

  const wanted: Link[] = [];
  for (const base of matched) {
    wanted.push(new Link({ source: filing.id, predicate: filing.predicate, target: base }));
    const made = provenanceLink(base, filing.prefix, filing.provenance, filing.recognised);
    if (made) wanted.push(new Link({ source: made.id, predicate: made.predicate, target: base }));
  }

  const held = new Set<string>();
  const ending = await Promise.all(matched.map((base) => perspective.get(new LinkQuery({ target: base }))));
  for (const { data } of ending.flat()) held.add(JSON.stringify([data.source, data.predicate, data.target]));
  const missing = wanted.filter(
    ({ source, predicate, target }) => !held.has(JSON.stringify([source, predicate, target])),
  );
  if (missing.length) await perspective.addLinks(missing);
}

/**
 * Mark a record as written by a run, unless a run already says so.
 *
 * The check is what keeps the first run's claim: a pass reports every record it made *or updated*,
 * and a record an earlier pass of this conversation made is inside the conversation's namespace
 * too, so without it a second pass would add a second `generatedBy` to a record it only revised.
 */
async function markGenerated(perspective: PerspectiveProxy, id: string, run: string): Promise<void> {
  // `WeNode.generatedBy`, by its stored predicate.
  const predicate = predicateOfRelation('generatedBy', 'WeNode');
  const already = await perspective.get(new LinkQuery({ source: id, predicate }));
  if (already.length) return;
  await perspective.add(new Link({ source: id, predicate, target: run }));
}

/**
 * How a watch paces itself, where the caller says nothing.
 *
 * Tuned for a conversation rather than a feed. `debounceMs` is a *quiet window*, so it wants to be
 * longer than the gap between two sentences and shorter than the gap between two topics — 15s is a
 * pause somebody has finished a thought in. `batchMin` keeps a pass from running on "morning
 * everyone", and `maxWaitMs` is what stops a call that never reaches three utterances from being
 * silently dropped: without it a sub-`batchMin` batch waits indefinitely.
 */
const WATCH_DEFAULTS = {
  debounceMs: 15_000,
  batchMin: 3,
  batchMax: 100,
  maxWaitMs: 120_000,
  /**
   * How long a won claim is authoritative before another peer may take it.
   *
   * This has to outlast a whole pass, and the previous minute did not. The executor writes the
   * claim once, when it wins, with `expires_at = now + claimTtlMs`, and never refreshes it; and it
   * uses the same number as the stall clock after which a peer that stood down for the elected
   * runner escalates straight to a claim of its own. So on a local model — where one LLM call is
   * routinely minutes — every stood-down peer found the runner's claim expired at sixty seconds,
   * won its own, and re-ran the batch: one extra LLM call per peer per batch, each ending in a
   * "Nothing to add" row (the dedup found the runner's records) or, when sync was slower than the
   * model, in duplicates.
   *
   * Ten minutes matches `INTERPRETATION_ACTIVITY_TTL_MS` — the point past which a running pass is
   * disbelieved anyway — and is the bound on how long a runner that genuinely died holds the batch
   * hostage. The proper fix is a claim that refreshes during the pass, and the executor has one
   * since ad4m #1012: the runner renews its claim while it works, so an escalating peer finds it
   * live and stands down. The ten minutes stays until every node WE runs against is past that
   * change — against an older executor a shorter value brings the duplicate passes straight back,
   * and the number is also the stall clock, which the renewal does not touch.
   */
  claimTtlMs: 10 * 60 * 1000,
} as const;

/**
 * Check that every requested class is a shape this perspective actually has, and answer the classes
 * by target class: that is how `runInterpretation` and `addAutoProcessor` are both given them.
 *
 * By target class, because a name can be two classes'. WE's `Topic` is `we://Topic`, and a space that
 * began in Flux also holds `flux://Topic`. The executor reads a bare name as the class of that name
 * with the least IRI, so a pass asked for `Topic` by name could extract into Flux's class. Each entity
 * name becomes the target class of the model WE registered under it, and `shapes()` is asked for
 * exactly those. A class the space already had — registered by another app, or by hand — has no WE
 * model, so `shapes()` is asked for it by name, and the least IRI of that name answers, as the
 * executor resolves it.
 *
 * Validating at all, rather than letting the executor skip, is the same argument: a caller that
 * asked for TaskBlock and silently got nothing back cannot tell that from "nobody mentioned a task",
 * and would have no reason to go looking at its class list. The executor logs a class it cannot
 * resolve as "skipping class" and, if it was the only one requested, answers "perspective has no
 * subject classes to extract into", which reads like a broken space rather than a wrong argument.
 */
async function assertShapesInstalled(perspective: PerspectiveProxy, names: string[]): Promise<string[]> {
  const modelIris = names.map((name) => targetClassOfName(perspective, name));
  const keys = names.map((name, i) => modelIris[i] ?? name);
  const shapes = keys.length ? await perspective.shapes(keys) : [];
  const installed = new Set(shapes.map((s) => s.shape.targetClass));
  const byName = new Map<string, string>();
  for (const {
    name,
    shape: { targetClass },
  } of shapes) {
    const held = byName.get(name);
    if (targetClass && (held === undefined || targetClass < held)) byName.set(name, targetClass);
  }
  const iris = names.map((name, i) => {
    const iri = modelIris[i];
    return iri ? (installed.has(iri) ? iri : undefined) : byName.get(name);
  });
  const missing = names.filter((_, i) => !iris[i]);
  if (missing.length) {
    const held = (await perspective.shapes()).map((s) => s.name);
    throw new Error(
      `interpretation: no schema named ${missing.map((n) => `"${n}"`).join(', ')} in this dataset — ` +
        `it has ${held.join(', ') || 'no shapes installed'}`,
    );
  }
  return iris as string[];
}

/**
 * Fold each turn's time into the text the model sees.
 *
 * The one-shot WS turn carries `speaker` and `text` and nothing else — the executor's own comment
 * says the timestamp "stays an AutoProcessor concern", because that path needs it to hash a turn for
 * its cursor and a caller passing an explicit transcript has no cursor to keep. Sending one anyway
 * would be silently dropped by serde.
 *
 * But the *model* needs it for a different reason: "ship the docs by Friday" has no resolvable due
 * date without knowing when Friday was said. With no channel for it but the text, it goes in the
 * text — bracketed and leading, so it reads as metadata rather than as something anybody said. The
 * hints on the classes name this format so a title never comes back with the bracket in it.
 */
function withTime(turns: TranscriptTurn[]): { speaker: string; text: string }[] {
  return turns.map(({ speaker, text, timestamp }) => ({
    speaker,
    text: `[${timestamp}] ${text}`,
  }));
}

/**
 * Predicate → property-name, per model, with a flat table for a base whose model is unknown.
 *
 * ## Why per model, when it used to be flat
 *
 * Reading a predicate back to a name is one-to-many, and only the class settles which. Predicates
 * are shared *on purpose* — `entities/CONVENTIONS.md` says to prefer generic reusable ones, because
 * that is what lets `?node we://title ?t` span every kind of block — so several models legitimately
 * name one predicate differently: `we://title` is `title` on eight models and `label` on
 * `EmbedBlock` and `Relationship`.
 *
 * A flat table has to pick one, and picked whichever registered first. `Relationship` is third in
 * `SPACE_MODELS`, so `we://title` resolved to `label` for **every proposal in the app** — a task's
 * title was printed under a relationship's field name, and the summary that leads with `title` then
 * matched nothing and fell through to raw map order. Neither symptom pointed at the cause.
 *
 * So the tables are built per model and indexed by the class the base actually belongs to.
 * {@link flat} remains for a base that could not be classified: it is exactly the old behaviour, and
 * it is correct for every predicate only one model declares — which is 142 of 146 of them.
 */
interface NameTables {
  /** Model name → its own predicate → name mapping. */
  byEntity: Map<string, Map<string, string>>;
  /** First-registered-wins across every model, for a base whose class is unknown. */
  flat: Map<string, string>;
}

/**
 * `classNames` are the models of the staged records being named. The native tables are built for
 * every registered model (compiled in, no read); the executor is asked only for those of
 * `classNames` that WE does not hold natively, so a review refresh does not pull every shape the
 * perspective has on each staged change.
 */
async function predicateNames(perspective: PerspectiveProxy, classNames: Iterable<string>): Promise<NameTables> {
  const tables: NameTables = { byEntity: new Map(), flat: new Map() };

  const absorb = (entity: string, properties: { path?: string; name?: string }[]) => {
    const own = tables.byEntity.get(entity) ?? new Map<string, string>();
    tables.byEntity.set(entity, own);
    for (const p of properties) {
      if (!p.path || !p.name) continue;
      own.set(p.path, p.name);
      if (!tables.flat.has(p.path)) tables.flat.set(p.path, p.name);
    }
  };

  const native = new Set(getRegisteredEntityNames());
  for (const name of native) {
    const shape = (
      getEntity(name) as unknown as { generateSHACL?: () => { shape: { properties?: unknown[] } } }
    ).generateSHACL?.().shape;
    absorb(name, (shape?.properties ?? []) as { path?: string; name?: string }[]);
  }

  // Shapes only this perspective has — a module's entities, or a foreign app's — and only for the
  // classes the staged records are. Named, `shapes()` reads a class by its name, the way
  // `assertShapesInstalled` reads one WE has no model for. Best-effort: a failure here costs a
  // proposal its readable field names, which is worth degrading over rather than failing the whole
  // review list for.
  const foreign = [...new Set(classNames)].filter((name) => !native.has(name));
  if (foreign.length) {
    try {
      for (const { name, properties } of await perspectiveOnlyShapes(perspective, foreign)) absorb(name, properties);
    } catch {
      // Leave what we have.
    }
  }

  return tables;
}

/**
 * The properties of the shapes this perspective holds beyond the compiled-in registry — all of them,
 * or with `names` only those classes. `proposals()` passes the classes of its staged records; a
 * per-field decision asks for all, because it looks a property up by name across every class.
 * `readShapeProperties` answers either in one `shapes()` call.
 *
 * A shape with a native model's name is skipped whatever its target class: the compiled-in shape
 * answers for that name, as it always has here.
 */
async function perspectiveOnlyShapes(perspective: PerspectiveProxy, names?: string[]) {
  const native = new Set(getRegisteredEntityNames());
  return (await readShapeProperties(perspective, names)).filter(({ name }) => !native.has(name));
}

/**
 * The two hard-wired classes the interpretation machinery instantiates over a base it is
 * describing, rather than models anybody proposed.
 *
 * The overlay is deliberately written **over the same base URI** as the instance it annotates (see
 * `overlay/mod.rs`: "one extra subject class instantiated over the same base URI"). So asking what
 * classes a staged base belongs to answers with the record's model *and* `InterpretationOverlay`,
 * and the ordering between them is by how many triples each requires — which is not a fact anybody
 * chose and could put the overlay first. Naming a proposal's model `InterpretationOverlay` would be
 * absurd on screen and would send an edit to a class with none of the fields being edited.
 */
const INTERPRETATION_CLASSES = new Set(['InterpretationOverlay', 'InterpretationRun']);

/**
 * Which model each of these bases is an instance of.
 *
 * Answered by the executor, which decides membership structurally — a base belongs to every class
 * whose required triples it carries — and returns them most specific first. That is the right
 * question here: a staged `create` is a fully written record (the engine writes real values when no
 * human owns them and keeps the overlay as provenance), so it carries its model's flags like any
 * other instance.
 *
 * One RPC for the whole list rather than one per proposal, because the review list is a handful of
 * rows arriving together and a round trip each would make the panel's open cost scale with how
 * productive the last pass was.
 *
 * Degrades to an empty map on **any** failure, which is the honest answer for the two ways this can
 * go wrong and cannot be told apart from here: an executor predating `subjectClassesOf` refuses the
 * method, and a working one can still fail transiently. Neither is worth losing the review list
 * over — a proposal with no model is still a real decision waiting on somebody, and the caller falls
 * back to the flat name table. Unlike `runtimeSupportsInterpretation` this cannot be probed by
 * feature-detecting the client: the method exists on every `PerspectiveProxy` we compile against,
 * so only the call itself can tell us.
 */
async function entitiesOf(perspective: PerspectiveProxy, bases: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!bases.length) return out;
  let classes: Record<string, string[]>;
  try {
    classes = await perspective.subjectClassesOf(bases);
  } catch (error) {
    if (!recordMissingMethod(error)) console.warn('interpretation: could not classify staged records —', error);
    return out;
  }
  for (const [base, names] of Object.entries(classes ?? {})) {
    const model = (names ?? []).find((name) => !INTERPRETATION_CLASSES.has(name));
    if (model) out.set(base, model);
  }
  return out;
}

/**
 * Decode a link target into something a UI can print.
 *
 * AD4M stores scalars as `literal:` URLs, and the model layer normally unwraps them on read — but an
 * overlay's staged values never pass through it, so unwrapping happens here. Anything that is not a
 * literal (a URI pointing at another instance) is returned unchanged, which is also the right answer
 * for a relation.
 */
function decode(value: unknown): unknown {
  if (typeof value !== 'string' || !value.startsWith('literal:')) return value;
  try {
    return Literal.fromUrl(value).get();
  } catch {
    return value;
  }
}

/**
 * A suggested change to an agreed record, less the values the record already holds.
 *
 * The executor stages an `update` overlay whenever a pass proposes values for a record it no longer
 * owns, and snapshots every proposed value into it, changed or not. A pass that re-reads a call and
 * recognises an event somebody accepted therefore stages a "change" equal to the event: the card is
 * marked as changed and the review shows nothing to apply or dismiss. Comparing here, once, means
 * the marker, the review list and the canvas all agree on what is actually different.
 *
 * Compared as text, because a model may write a boolean as `"false"` where the record holds `false`,
 * and that is not a change anybody would be asked about either. A read that fails keeps the value:
 * a real change shown is better than one silently dropped.
 */
/**
 * A decoded value as text, for comparing: a scalar as it prints, anything structured as JSON. Printed
 * with `String`, every object reads `[object Object]`, so two different ones compared equal.
 */
function comparableText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  return JSON.stringify(value) ?? '';
}

async function withoutUnchanged(
  perspective: PerspectiveProxy,
  base: string,
  inferred: [string, unknown][],
): Promise<[string, unknown][]> {
  const kept: [string, unknown][] = [];
  for (const [predicate, value] of inferred) {
    let current: unknown[] = [];
    try {
      current = (await perspective.get(new LinkQuery({ source: base, predicate }))).map((l) =>
        unwrapped(l.data.target),
      );
    } catch {
      kept.push([predicate, value]);
      continue;
    }
    const proposed = comparableText(unwrapped(value));
    if (!current.some((c) => comparableText(c) === proposed)) kept.push([predicate, value]);
  }
  return kept;
}

/**
 * What kind of suggestion an overlay is, as the two words it means.
 *
 * ## Why this has to decode at all
 *
 * The executor documents `kind` as `"create" | "update"`, and stores it as a link like every other
 * property — whose target is an encoded literal, and for a subject written through `create_subject`
 * a signed expression envelope (`{ author, timestamp, data, proof }`) inside it. `list_overlays`
 * decodes the staged *values* and passes `kind` through as the raw link target, so what arrives here
 * is a `literal:json:…` string that equals neither word.
 *
 * Nothing compared it until suggestions were split into records a pass made and changes to agreed
 * records. Then every comparison failed: no record counted as a draft, so every suggestion on every
 * board and canvas looked accepted, and no change was ever recognised as one.
 *
 * Decoded here, unwrapping the envelope the way the executor's own `parse_literal_value` does, and a
 * few levels deep in case the envelope's data is itself a literal. Anything that is not `update` is
 * `create`: provisional is the safe misreading — a draft drawn as a draft — where the other way
 * round draws a suggestion as agreed, which is the bug this exists to end. Correct against an
 * executor that already decodes it, too: a bare word passes through untouched.
 */
export function overlayKind(raw: unknown): 'create' | 'update' {
  return unwrapped(raw) === 'update' ? 'update' : 'create';
}

/** A link target as the value it holds: decoded, and out of an expression envelope if it is in one. */
function unwrapped(raw: unknown): unknown {
  let value = raw;
  for (let depth = 0; depth < 3; depth++) {
    const decoded = decode(value);
    const inner = decoded && typeof decoded === 'object' && 'data' in decoded ? decoded.data : decoded;
    if (inner === value) break;
    value = inner;
  }
  return value;
}

/**
 * Predicates whose value is a *reference* to another record rather than a literal.
 *
 * Only these can point somewhere, so only these need checking. `Relationship`'s two endpoints are
 * the case that matters — see {@link assertEndpointsAreLocal}.
 */
const REFERENCE_PREDICATES = new Set(['we://relationship_source', 'we://relationship_target', 'we://placed_node']);

/**
 * The two ends of a connection, and the entity it is stored as — what `connections` reads.
 *
 * Spelled here for the reason {@link REFERENCE_PREDICATES} is: the adapter reads links, and asking
 * the manifest which relations are a connection's ends would couple it to the entity layer to learn
 * two strings that have never changed.
 */
const CONNECTION_ENDS = ['we://relationship_source', 'we://relationship_target'];
const CONNECTION_ENTITY = 'Relationship';

/**
 * Refuse to commit a proposal that points outside this perspective.
 *
 * ## What is being defended against
 *
 * The values in a proposal were written by a language model reading a transcript, and a transcript
 * is whatever anybody in the call said out loud — so a prompt-injected utterance is a person
 * choosing what the model proposes. WE never sees those values before committing them: `accept`
 * hands the overlay's id to the executor and the executor writes what it staged.
 *
 * Most of that is bounded already. The class list is the intersection of extractable, the space's
 * targets and the call's, and a scalar an attacker chooses is a scalar in a record somebody clicked
 * Accept on — visible, wrong, and removable. `Relationship` is the exception, because its `source`
 * and `target` are untyped references: a proposal can name **any base in the dataset**, so a
 * plausible-looking "X contradicts Y" can be committed pointing at a record from an unrelated part
 * of the space, authored by whoever clicked Accept.
 *
 * So the endpoints are resolved before the commit and refused if they name nothing here. That does
 * not make the *claim* true — nothing can — but it bounds what a proposal can attach itself to, to
 * records this perspective actually holds, which is the difference between a wrong statement and a
 * statement about somewhere the reviewer cannot see.
 *
 * Best-effort by construction: a runtime that will not list its overlays cannot be checked, and
 * refusing every accept on that basis would break review on exactly the runtimes that work. It
 * throws only on a *resolved* violation.
 */
async function assertEndpointsAreLocal(perspective: PerspectiveProxy, overlayId: string): Promise<void> {
  let overlay: { base: string; inferred?: [string, unknown][] } | undefined;
  try {
    overlay = (await perspective.interpretationOverlays()).find((o) => o.base === overlayId);
  } catch {
    return;
  }
  if (!overlay?.inferred) return;

  for (const [predicate, raw] of overlay.inferred) {
    if (!REFERENCE_PREDICATES.has(predicate)) continue;
    const target = decode(raw);
    if (typeof target !== 'string' || !target) continue;
    // A base with no links at all is a base this perspective does not hold.
    const links = await perspective.get(new LinkQuery({ source: target }));
    if (!links.length) {
      throw new Error(
        `interpretation: this suggestion points at "${target}", which is not a record in this space — not committing it`,
      );
    }
  }
}

/**
 * The staged overlays, all of them or those on the records one scope's links point to.
 *
 * ## Scoped by the executor, through the link
 *
 * A pass parents what it minted onto the collection it read, and onto the conversation where one is
 * named — and the executor writes those links in the record's own commit. So "a record of this
 * node" is exactly "a record `<scope.id> <scope.predicate> ?` points to", and the executor answers
 * that itself rather than sending every overlay of the perspective (thousands, megabytes) for this
 * client to filter. Asked on every staged change, the unscoped read was the largest cost of the
 * review list.
 *
 * A suggestion staged before the executor wrote the link in the record's commit, and not linked
 * since, is no longer admitted by the namespace it was minted under. That exists only in old data,
 * and there is no migration before the beta.
 *
 * Typed locally because the pinned client's `interpretationOverlays` takes no scope yet; an older
 * client drops the argument at the call boundary, and then every overlay comes back — the unscoped
 * answer, never fewer than it should.
 */
function overlaysOf(perspective: PerspectiveProxy, scope?: Linked) {
  type Scoped = (scope?: Linked) => ReturnType<PerspectiveProxy['interpretationOverlays']>;
  return perspective.interpretationOverlays.bind<Scoped>(perspective)(scope);
}

/**
 * Whether the connected runtime actually implements interpretation.
 *
 * The methods are declared as part of `PerspectiveProxy` (see `interpretationOptions.d.ts` in
 * `@we/entities`) so the repo builds against a runtime that predates them — which means the type
 * system can no longer answer this and something has to ask at run time. One probe is enough:
 * the four arrived together.
 *
 * Checked rather than assumed because the alternative is a `runInterpretation is not a function`
 * stack trace at the moment somebody presses Interpret, several layers from anything that explains
 * it. A capability this host does not have should read like a capability this host does not have.
 */
export function runtimeSupportsInterpretation(dataset: DatasetHandle): boolean {
  return typeof (proxy(dataset) as Partial<PerspectiveProxy>).runInterpretation === 'function';
}

const UNSUPPORTED =
  'This runtime does not support interpretation. It needs an AD4M build with the generic ' +
  'interpretation stack; everything else in the app works normally without it.';

/*
  `isMissingHandler` used to live here. It now lives in `missingMethods.ts` as
  `recordMissingMethod`, which answers the same question and keeps the method name it reads out of
  the message on the way past, so every guard below feeds one list the settings page can show.

  Renamed at the call sites rather than aliased: the function has a side effect now, and a
  question-shaped name over a recording call is how the next reader gets surprised.
*/

/**
 * Whether the runtime can hold a standing watch, probed separately from `interpret`.
 *
 * Separately because the port declares them separately, and that is not a formality: one-shot
 * interpretation is a function call, while a watch is coordination — deciding which peer runs a
 * pass and not running it twice. A backend can plausibly have the first and not the second, and a
 * caller that assumed otherwise would register a watch that never fires and report nothing wrong.
 */
export function runtimeSupportsAutoProcessing(dataset: DatasetHandle): boolean {
  return typeof (proxy(dataset) as Partial<PerspectiveProxy>).addAutoProcessor === 'function';
}

/**
 * AD4M's thirteen steps, as WE's seven phases.
 *
 * `null` means the event describes a pass that is **not happening here** — `backedOff`,
 * `notCandidate` and `awaitingAuthor` are this executor announcing that somebody else has the work,
 * or that nobody does. They are worth a log line and are not worth a row: a row per non-runner
 * would put four "skipped" entries on every bar in a five-person call, for one pass.
 *
 * `batchReady` is `null` for a related reason. It fires on *every* peer's executor, before the
 * election, and carries no `agentDid` — so it is filtered out for an ordinary session and, for an
 * admin one, arrives as an unattributed event that the `mine` rule below would claim as this
 * agent's. A row opened on it says "You are about to interpret" on four machines that are about to
 * stand down, and nothing ever closes it. `claimed` is the first step that means a pass is running
 * here, and it is where a row should open.
 */
function phaseOf(step: string): InterpretationPhase | null {
  switch (step) {
    case 'claimed':
      return 'queued';
    case 'gatheringTranscript':
      return 'gathering';
    // `runningInterpretation` fires just before the model call and `llmRequestSent` just after the
    // prompt is built. Both are "waiting on the model" from outside, and the second only exists
    // when debug events are on — so collapsing them means a bar reads the same either way.
    case 'runningInterpretation':
    case 'llmRequestSent':
      return 'thinking';
    case 'llmResponseReceived':
      return 'writing';
    case 'processed':
      return 'done';
    case 'shapesMissing':
    case 'emptyTranscript':
      return 'skipped';
    case 'failed':
      return 'failed';
    default:
      return null;
  }
}

/**
 * `runInterpretation`, asking for progress events where the runtime offers them.
 *
 * Wrapped rather than called inline because the options bag is newer than the pinned
 * `@coasys/ad4m` — WE tracks a published tag, and this argument only exists on a build carrying the
 * #903 follow-ups. Passing it is safe on either: an older client drops the extra argument at the
 * JS call boundary, and an older executor's serde ignores the fields it does not know. What is not
 * safe is the type, hence the widening here rather than at the call site, where it would read as a
 * cast somebody forgot to remove.
 *
 * `mintScopes` rides in the same bag: the executor links each record the pass creates under every
 * scope, in the record's own commit.
 *
 * `emitDebugEvents` follows the observation rather than a separate switch. The payload travels over
 * the local WebSocket to this client alone and never touches the graph, so it costs a message and
 * nothing else — and having it already in hand is what lets somebody open a row and read the prompt
 * without the pass having to be re-run with a different flag.
 */
async function runObserved(
  perspective: PerspectiveProxy,
  turns: { speaker: string; text: string }[],
  basePrefix: string,
  classes: string[],
  observationId: string | undefined,
  mintScopes: Linked[],
): Promise<string[]> {
  type Observable = (
    turns: { speaker: string; text: string }[],
    basePrefix: string,
    classes?: string[],
    options?: { mintScopes?: Linked[]; observe?: { observationId: string; emitDebugEvents?: boolean } },
  ) => Promise<string[]>;
  const run = perspective.runInterpretation.bind<Observable>(perspective);

  return run(turns, basePrefix, classes, {
    mintScopes,
    ...(observationId ? { observe: { observationId, emitDebugEvents: true } } : {}),
  });
}

/**
 * What identifies a pass across the two streams.
 *
 * `batchKey` where the executor sends one — it is the only field both streams share, and it is what
 * a consumer needs to say "this `llmRequestSent` belongs to the row that `claimed` opened". A
 * pre-#903 executor sends none, and falling back to the processor id is the best available guess:
 * wrong only when one processor runs two passes at once, which the claim mechanism already prevents.
 */
function passIdOf(event: { batchKey?: string | null; processorId: string }): string {
  return event.batchKey ?? event.processorId;
}

const UNSUPPORTED_WATCH =
  'This runtime cannot run a standing interpretation watch. Interpretation still works when somebody ' +
  'presses Interpret.';

/** A link as this adapter writes it: the record it hangs off, and the predicate it is stored under. */
/** A request with its relation-named references translated — what the implementation below reads. */
type ByPredicate<T> = Omit<T, 'parent' | 'provenance' | 'recognised'> & {
  parent?: Linked;
  provenance?: Linked;
  recognised?: Linked;
};
type LinkedRequest = ByPredicate<InterpretationRequest>;
type LinkedWatch = ByPredicate<WatchRequest>;
type LinkedScope = { parent: Linked; provenance?: Linked };

/** A relation-named reference as a link, or absent. */
const linked = (ref: ParentRef | undefined): Linked | undefined => (ref ? parentPredicate(ref) : undefined);

function linkedRequest<T extends InterpretationRequest>(request: T): ByPredicate<T> {
  const { parent, provenance, recognised, ...rest } = request;
  return {
    ...rest,
    ...(parent ? { parent: linked(parent) } : {}),
    ...(provenance ? { provenance: linked(provenance) } : {}),
    ...(recognised ? { recognised: linked(recognised) } : {}),
  };
}

/**
 * The interpretation port. The contract names where a pass files what it makes by relation
 * (`ParentRef`); the engine links by predicate. So each method that takes a reference translates it
 * here, once, through `relationPredicates.ts`, and the implementation below — which writes links and
 * builds SPARQL — works in predicates throughout, as only this adapter may.
 */
/**
 * The id of the executor's default EMBEDDING model, or undefined when it has none (or cannot say).
 * Handed in rather than looked up here because this port takes no client.
 */
export type EmbeddingModelResolver = () => Promise<string | undefined>;

/**
 * How close two records' identity text must be, as cosine similarity, for the executor to call a
 * proposal a duplicate of an existing record. High on purpose: a wrong match silently drops a real
 * proposal, while a missed one only leaves a duplicate somebody can dismiss.
 */
export const SEMANTIC_DEDUP_THRESHOLD = 0.92;

/**
 * The `dedupStrategyJson` for a model: the executor then drops a proposal that is a near-duplicate
 * of an existing record of its class, and fills part of each pass's `existing` block with the
 * records most similar to the transcript — so an older goal mentioned in the call is shown to the
 * model. Without it the block is recent records only.
 */
export function semanticDedupStrategy(model: string): string {
  return JSON.stringify({ kind: 'semantic', model, threshold: SEMANTIC_DEDUP_THRESHOLD });
}

let announcedNoEmbeddingModel = false;

export function createAd4mInterpretationPort(
  selfId?: () => string | undefined,
  embeddingModel?: EmbeddingModelResolver,
): InterpretationPort {
  const inner = createLinkedInterpretationPort(selfId, embeddingModel);
  return {
    ...inner,
    interpret: (dataset, turns, request, ctl) => inner.interpret(dataset, turns, linkedRequest(request), ctl),
    proposals: (dataset, scope) =>
      inner.proposals(
        dataset,
        scope
          ? {
              parent: parentPredicate(scope.parent),
              ...(scope.provenance ? { provenance: linked(scope.provenance) } : {}),
            }
          : undefined,
      ),
    watch: (dataset, request) => inner.watch(dataset, linkedRequest(request)),
  };
}

function createLinkedInterpretationPort(selfId?: () => string | undefined, embeddingModel?: EmbeddingModelResolver) {
  /*
    What each watch is hanging its results on, so the listener below can file the records a pass
    matched rather than created — the executor links only the ones it creates.

    The executor debounces a pass, so the last pass of a call often settles after the call ended,
    unwatched, or the page reloaded. So `watch` also writes the filing to the graph as a Local link
    (`filingNode`), and the listener reads it back when this map has no entry. A pass that completes
    while no client of this agent runs at all files nothing for the records it only matched.
  */
  type WatchFiling = Filing;
  const watchParents = new Map<string, WatchFiling>();

  /** The filing `watch` left in the graph for `watchId`, when this session's map has none. */
  async function filingFor(perspective: PerspectiveProxy, watchId: string): Promise<WatchFiling | undefined> {
    try {
      const stored = await perspective.getSingleTarget(
        new LinkQuery({ source: filingNode(watchId), predicate: FILING_PREDICATE }),
      );
      if (!stored) return undefined;
      const filing = JSON.parse(String(Literal.fromUrl(stored).get())) as WatchFiling;
      if (typeof filing?.id !== 'string' || typeof filing.predicate !== 'string') return undefined;
      watchParents.set(watchId, filing);
      return filing;
    } catch (error) {
      console.warn('[interpretation] could not read a watch filing', watchId, error);
      return undefined;
    }
  }

  /**
   * The last registration step queued for each perspective and watch id.
   *
   * A watch is read, compared and rewritten as one sequence against shared links, so two sequences
   * for one key must not interleave: each would remove the links the other is removing. A call
   * queues behind the one before it rather than joining it, because it may ask for something
   * different — and once the first has landed, the second finds it already registered and writes
   * nothing. Dropped when the queue drains, so the map holds only what is in flight.
   */
  const registrations = new Map<string, Promise<void>>();
  function oneAtATime(perspective: PerspectiveProxy, watchId: string, run: () => Promise<void>): Promise<void> {
    const key = `${perspective.uuid}\n${watchId}`;
    const next = (registrations.get(key) ?? Promise.resolve()).then(run, run);
    const settled = next.catch(() => {});
    registrations.set(key, settled);
    void settled.then(() => {
      if (registrations.get(key) === settled) registrations.delete(key);
    });
    return next;
  }

  /**
   * The collection a *one-shot* pass is reading, while it reads it.
   *
   * `watchParents` answers the same question for a standing watch and cannot answer it here: a
   * one-shot registers no processor, so its events arrive under an observation id nothing else has
   * ever seen. Filled when the run starts and dropped when it ends, because unlike a watch there is
   * no later event to need it — and a map that only grew would hold a row per press for the life of
   * the session.
   */
  const oneShotParents = new Map<string, string>();

  /**
   * What the model was asked and answered, for a one-shot still running.
   *
   * The events carrying it arrive on the observation stream while `runInterpretation` is still
   * awaiting, so the run itself never sees them — it gets a list of ids and nothing about how they
   * were arrived at. Held here for the length of the pass and handed back with the result, which is
   * what lets a caller write the whole pass down in one go rather than finding the row again later.
   *
   * Alongside `oneShotParents` rather than folded into it, because they are filled by different
   * things: one by the caller starting a run, the other by the executor part-way through it.
   */
  const oneShotExchange = new Map<string, { prompt?: string; response?: string; outcome?: string }>();

  /**
   * One staged-suggestion watch per perspective, shared by every holder.
   *
   * Two watches on a perspective are ordinary — a space switch away and back inside a round trip has
   * the first finish starting after the second — and the executor runs every subscription it holds on
   * each change that matches, so two watches cost two runs for one answer. (They were shared first
   * because the executor used to hand identical subscriptions one id with no count of its holders, so
   * the late stop silenced the live watch.) So the watch is shared here and disposed when its last
   * holder lets go — after a grace, so a remount does not stop one subscription and start another.
   */
  const proposalWatches = new Map<
    PerspectiveProxy,
    { listeners: Set<() => void>; started: Promise<{ dispose(): void }>; idle?: ReturnType<typeof setTimeout> }
  >();

  /**
   * Where a pass came from, for a consumer keeping a history — see `collection` on the activity row.
   *
   * Two lookups because there are two ways a pass starts, and the id it reports itself under differs
   * accordingly: a watched call's processor id, or the observation id minted for a single press.
   * Neither map knows about a pass on somebody else's node, which is right — a client with nothing
   * to write the row against should say nothing rather than guess a collection.
   */
  const passOrigin = (processorId: string): { collection?: string; trigger?: 'manual' | 'auto' } => {
    const oneShot = oneShotParents.get(processorId);
    if (oneShot) return { collection: oneShot, trigger: 'manual' };
    const watched = watchParents.get(processorId);
    // The conversation the watch reads, which is where its history belongs — not the shared
    // collection it files into.
    return watched ? { collection: watched.provenance?.id ?? watched.id, trigger: 'auto' } : {};
  };

  /*
    What the executor turned out to support, once anything has actually asked it.

    `null` until then, and read as "assume yes" — a port that reported itself unavailable while the
    answer was still unknown would hide the feature for the first frames of every session, which is
    a worse lie than the one this replaces.

    A property of the connection rather than of a dataset: one port serves one executor, and a build
    either has the interpretation handlers or it does not. It cannot change without the node being
    rebuilt, and a rebuild means a new connection, so this never needs invalidating.
  */
  let executorSupports: boolean | null = null;

  /*
    One subscription per perspective, shared by everything that wants the event stream.

    It used to be a single `listening` boolean, which meant the first perspective to register a
    watch was the only one ever subscribed — a second space silently got no listener at all, since
    the flag was already true. Keyed by uuid, each perspective gets its own, and the map is also
    what lets `observe` hand out an unsubscribe without tearing down the parenting the watch relies
    on: subscribers come and go, the underlying AD4M listener does not — the parenting below needs
    it for as long as a watch runs, whether or not anyone is watching the progress.
  */
  type Observer = (activity: InterpretationActivity) => void;
  interface DatasetStream {
    observers: Set<{ cb: Observer; detail: boolean }>;
    /**
     * Passes this executor's own event stream has spoken about.
     *
     * The two streams overlap: for a local pass both fire, and the DID-scoped one is strictly more
     * informative — it has the fine phases, the ids and the LLM payload, where the neighbourhood
     * one has three phases and no detail. So the neighbourhood stream is only allowed to open a row
     * nothing else has claimed. Without that rule its `abandoned` would land after a `failed` and
     * relabel a broken pass as "nothing to extract", which is precisely the distinction the phase
     * vocabulary exists to keep.
     */
    ownPasses: Set<string>;
  }
  const streams = new Map<string, DatasetStream>();

  /*
    File what a standing pass matched but did not create.

    The executor links what a pass *creates* — the processor's `mintScopes` — so a record under the
    conversation's prefix arrives already parented and is left alone here. A record outside the
    prefix is one the pass recognised (another call's, the space's own): the executor does not
    re-parent an existing record, so the parent link and the `recognised` link are written here,
    each only where it is missing (`fileMatched`).

    Guarded on the agent, and that is not defensive: the event stream carries *other peers'* passes
    too — `agentDid` is documented as "which peer claimed/processed/backed off" — so without it
    every online member would file the same records.
  */
  function attachListener(perspective: PerspectiveProxy): DatasetStream {
    const existing = streams.get(perspective.uuid);
    if (existing) return existing;
    const stream: DatasetStream = { observers: new Set(), ownPasses: new Set() };
    streams.set(perspective.uuid, stream);

    /** Hand one row to everyone watching, withholding the model exchange from those who did not ask. */
    const publish = (activity: InterpretationActivity): void => {
      for (const { cb, detail } of stream.observers) {
        try {
          cb(detail ? activity : { ...activity, llm: undefined });
        } catch (error) {
          // One bad subscriber must not cost the others their update, nor the parenting below.
          console.warn('[interpretation] an activity subscriber threw', error);
        }
      }
    };

    /*
      The perspective-scoped stream, second and subordinate.

      On a peer-to-peer node it carries nothing the stream below does not, because both are local to
      this executor and every local pass appears on both. It earns its place on a *hosted* node,
      where one executor runs passes for several agents and a client holding perspective read access
      is not the pass owner — there, this is the only one of the two that arrives at all.
    */
    perspective.on('auto-processor-neighbourhood-state', (event) => {
      const passId = passIdOf(event);
      if (stream.ownPasses.has(passId)) return;
      const phase = event.phase === 'claimed' ? 'queued' : event.phase === 'finished' ? 'done' : 'skipped';
      publish({
        passId,
        watchId: event.processorId,
        runner: event.claimantDid,
        mine: event.claimantDid === selfId?.(),
        phase,
        at: Date.now(),
      });
    });

    perspective.on(
      'auto-processor-event',
      (event) =>
        void (async () => {
          /*
        Every step, not only the one this listener acts on.

        The engine names precisely what it is doing — `emptyTranscript` when the scope query
        returned nothing, `shapesMissing` when a class did not resolve, `backedOff` when another
        peer holds the claim — and a watch that produces no records is otherwise completely silent,
        which makes those the only evidence there is. Filtering them out at the listener was the
        difference between a diagnosable failure and a shrug.
      */
          trace('interpretation', event.step, {
            processor: event.processorId,
            agent: event.agentDid,
            items: event.itemIds?.length ?? 0,
            bases: event.bases?.length ?? 0,
            // A failure's reason can quote the model's output, which is conversation text: only
            // its length goes to the log. The other steps' detail is a DID or a class name.
            ...(event.step === 'failed' ? { detailChars: event.detail?.length ?? 0 } : { detail: event.detail }),
          });

          /*
        Keep a one-shot's exchange where the run that started it can reach it.

        Outside the `phase` gate below, because the two steps carrying the exchange have no phase of
        their own — they are progress within a running pass rather than a change of state — so the
        gate would drop exactly the events this needs. Keyed on the observation id, which is the
        pass id the run minted, so nothing here touches a watch's passes.
      */
          const exchangeId = passIdOf(event);
          if (oneShotParents.has(exchangeId) && (event.llmInput || event.llmOutput)) {
            const held = oneShotExchange.get(exchangeId) ?? {};
            if (event.llmInput) held.prompt = event.llmInput;
            if (event.llmOutput) held.response = event.llmOutput;
            oneShotExchange.set(exchangeId, held);
          }
          // How the pass ended rides on `processed` and nowhere else; a harness one-shot sends no
          // such event, and the result then has no outcome, which a caller reads as unknown.
          if (oneShotParents.has(exchangeId) && event.step === 'processed' && event.outcome) {
            oneShotExchange.set(exchangeId, { ...oneShotExchange.get(exchangeId), outcome: event.outcome });
          }

          const phase = phaseOf(event.step);
          if (phase) {
            const passId = passIdOf(event);
            stream.ownPasses.add(passId);
            publish({
              passId,
              watchId: event.processorId,
              runner: event.agentDid ?? undefined,
              // This stream is DID-filtered to the pass owner, so anything arriving here is this
              // agent's own work — but `agentDid` is checked rather than assumed, because a hosted
              // executor running passes for several managed users would deliver more than one DID's
              // events to a client holding the right credential.
              mine: !event.agentDid || event.agentDid === selfId?.(),
              phase,
              at: Date.now(),
              ids: event.step === 'processed' ? (event.bases ?? []) : undefined,
              outcome: event.step === 'processed' ? (event.outcome ?? undefined) : undefined,
              detail: event.detail ?? undefined,
              /*
            What this pass read, and what started it — the two facts a durable history needs and the
            only two only this side can supply.

            `watchParents` is the map the parenting below already relies on, so a watched call has
            its collection here; a one-shot registers no watch and is answered by `oneShotParents`,
            which the run itself fills in. Absent for a pass this client did not start and is not
            watching, which is the honest answer — there is nothing to write it against.
          */
              ...passOrigin(event.processorId),
              /*
            Only the field this event actually carries.

            Writing both and letting one be `undefined` looks equivalent and is not: the merge on the
            other side folds exchanges together, and a key that is present-and-undefined overwrites
            what is already there. `llmRequestSent` carries the prompt and `llmResponseReceived` the
            response, so the both-keys version deleted the prompt at the moment the response arrived
            to be read against it.
          */
              llm: event.llmInput
                ? { prompt: event.llmInput }
                : event.llmOutput
                  ? { response: event.llmOutput }
                  : undefined,
            });
          }

          if (event.step !== 'processed') return;
          const me = selfId?.();
          if (!me || event.agentDid !== me) return;
          const parent = watchParents.get(event.processorId) ?? (await filingFor(perspective, event.processorId));
          if (!parent) return;

          try {
            await fileMatched(perspective, parent, event.bases ?? []);
          } catch (error) {
            console.warn('[interpretation] could not file the records a pass matched', error);
          }
        })(),
    );

    return stream;
  }

  return {
    /**
     * What the executor has actually been observed to support.
     *
     * Deliberately *not* the client-library check that used to stand in for this. That check is
     * what shipped the bug: a bundled library's methods exist on every node, so it answered yes
     * against an executor that had never heard of them, and the raw RPC error it was written to
     * prevent reached the user instead.
     *
     * Nullary by contract, so it has no dataset to inspect even if it wanted one — which is the
     * shape of the problem, and why the real question is asked by `checkAvailability` and merely
     * reported here. `null` reads as yes: a port that called itself unavailable while the answer
     * was still unknown would hide the feature for the first frames of every session, which is a
     * worse lie than the one this replaces.
     */
    available(): boolean {
      return executorSupports !== false;
    },

    /**
     * Ask the executor, once, and remember.
     *
     * The probe is `interpretationOverlays` — a read that returns the passes awaiting review, which
     * on a fresh space is an empty list. It is the right question to ask for two reasons: it landed
     * in the same merge as `runInterpretation` and `addAutoProcessor`, so a node missing one is
     * missing all three; and it costs a graph read rather than an LLM call, which rules out the
     * obvious alternative of "just try a real pass and see".
     *
     * Only a missing handler is conclusive. Any other rejection — a busy node, a dropped socket, a
     * permission the session lacks — leaves the answer unknown rather than recording a permanent
     * gap, because a capability wrongly marked absent stays absent until the app is reloaded.
     */
    async checkAvailability(dataset: DatasetHandle): Promise<boolean> {
      if (!runtimeSupportsInterpretation(dataset)) return false;
      if (executorSupports !== null) return executorSupports;

      try {
        await proxy(dataset).interpretationOverlays();
        executorSupports = true;
      } catch (error) {
        if (!recordMissingMethod(error)) {
          // Inconclusive. Left unset so the next dataset change asks again.
          trace('interpretation', 'probe:inconclusive', { error: String(error) });
          return true;
        }
        console.info('[interpretation] this node cannot interpret — its executor predates the extraction stack');
        executorSupports = false;
      }
      return executorSupports;
    },

    async interpret(
      dataset: DatasetHandle,
      turns: TranscriptTurn[],
      request: LinkedRequest,
      ctl?: { signal?: AbortSignal },
    ): Promise<InterpretationResult> {
      const perspective = proxy(dataset);
      if (!runtimeSupportsInterpretation(dataset)) throw new Error(UNSUPPORTED);
      if (!request.classes.length) throw new Error('interpretation: no classes given');
      // Nothing was said. Returning early keeps a caller that polls from paying for an LLM call, and
      // an empty transcript is a normal thing for a call with no speech in it.
      if (!turns.length) return { turns: 0, ids: [], proposed: [] };

      // By target class, never by name: see `assertShapesInstalled`.
      const classes = await assertShapesInstalled(perspective, request.classes);

      // Confine what this pass mints to the node it belongs to, so two calls on one post do not
      // share a URI space and a later reader can tell where an instance came from.
      const conversation = conversationOf(request);
      const basePrefix = conversation ? prefixFor(conversation) : DEFAULT_BASE_PREFIX;

      /*
        Report the pass while it runs, not only when it returns.

        The button is the surface somebody is actually sitting and waiting on, and it was the one
        with no progress at all: a watch pass emitted a full step stream while a press emitted
        nothing. The id is chosen here because `runInterpretation` is one blocking call — there is
        no earlier response that could carry a server-minted one, so events tagged with one would
        arrive with nothing to match them to.

        Subscribing first, because the pass can reach the model before the await returns and an
        observer attached afterwards would miss the phase it most wants.
      */
      attachListener(perspective);
      const passId = `one-shot/${crypto.randomUUID()}`;
      // What this pass is reading, for as long as it reads it — see `oneShotParents`. A press with
      // no parent has no call to be about, which is a caller doing something other than reading a
      // conversation, and it writes no history.
      if (conversation) oneShotParents.set(passId, conversation);

      /*
        Forget this pass however it ends.

        `try/finally` rather than a delete beside the return, because a press has four other exits —
        a runtime that turns out not to interpret, an abort, a failed parenting write, and whatever
        `interpretationOverlays` may throw — and every one of them used to leave the pass's parent
        and its whole prompt in a map for the life of the session. The exchange is read inside the
        block, so the return value is assembled before this runs.
      */
      try {
        /*
          The backstop for a node the probe never got to ask.

          `checkAvailability` runs when the dataset changes, but a session can reach here first — the
          probe is one round trip and somebody can press Interpret during it — and a node can in
          principle be swapped underneath a live connection. Catching it here means the answer is
          learned from whichever call gets there first, and the message a person sees is the one
          written for it rather than `Unknown type: perspective.runInterpretation`.
        */
        let ids: string[];
        try {
          ids = await runObserved(
            perspective,
            withTime(turns),
            basePrefix,
            classes,
            passId,
            request.parent ? mintScopesFor(request.parent, request.provenance) : [],
          );
        } catch (error) {
          if (!recordMissingMethod(error)) throw error;
          executorSupports = false;
          throw new Error(UNSUPPORTED);
        }
        if (ctl?.signal?.aborted) return { turns: turns.length, ids: [], proposed: [] };

        if (request.parent && ids.length) {
          // The executor linked what it created. What it matched is filed here — see `fileMatched`.
          const filing: Filing = {
            ...request.parent,
            provenance: request.provenance,
            recognised: request.recognised,
            prefix: basePrefix,
          };
          await fileMatched(perspective, filing, ids);
          // And the run that wrote what was made here, where nothing names a run yet — see `run` on
          // the port.
          if (request.run) {
            for (const id of ids) {
              const made = provenanceLink(id, basePrefix, request.provenance, request.recognised);
              if (made && made === request.provenance) await markGenerated(perspective, id, request.run);
            }
          }
        }

        // Which of these are staged rather than committed. Read back rather than inferred: the
        // divergence gate decides per property, and only the executor knows what it did.
        // Only what this pass could have staged: what it minted is linked under the node it read.
        const by = request.parent && (request.provenance ?? request.parent);
        const staged = new Set((await overlaysOf(perspective, by)).map((o) => o.base));
        // Read before the `finally` below drops it — see `oneShotExchange`.
        const exchange = oneShotExchange.get(passId) ?? {};
        return {
          turns: turns.length,
          ids,
          proposed: ids.filter((id) => staged.has(id)),
          ...exchange,
        };
      } finally {
        oneShotParents.delete(passId);
        oneShotExchange.delete(passId);
      }
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- attaching is synchronous, but a handle that is not a perspective must reject as the port promises, not throw.
    async observe(
      dataset: DatasetHandle,
      cb: (activity: InterpretationActivity) => void,
      options?: { detail?: boolean },
    ): Promise<() => void> {
      const stream = attachListener(proxy(dataset));
      const entry = { cb, detail: options?.detail ?? false };
      stream.observers.add(entry);
      return () => stream.observers.delete(entry);
    },

    async proposals(dataset: DatasetHandle, scope?: LinkedScope): Promise<InterpretationProposal[]> {
      // Empty rather than thrown: a review surface asking "anything pending?" on a runtime that
      // cannot propose anything has its answer, and it is "no" — not an error worth a toast on
      // every render.
      if (!runtimeSupportsInterpretation(dataset)) return [];
      const perspective = proxy(dataset);
      // The executor narrows to the scope's records — by the conversation where one is named, else by
      // the collection; see `overlaysOf`.
      const staged = await overlaysOf(perspective, scope && (scope.provenance ?? scope.parent));
      if (!staged.length) return [];

      // Entities first: the names to read are those of the classes the staged records are.
      const entities = await entitiesOf(
        perspective,
        staged.map((o) => o.base),
      );
      const names = await predicateNames(perspective, entities.values());
      const proposals = await Promise.all(
        staged.map(async (o): Promise<InterpretationProposal | null> => {
          const entity = entities.get(o.base);
          const kind = overlayKind(o.kind);
          // The model's own names where the model is known, the dataset-wide table where it is not.
          // See `NameTables` for why the difference matters more than it looks.
          const table = (entity && names.byEntity.get(entity)) || names.flat;
          const inferred =
            kind === 'update' ? await withoutUnchanged(perspective, o.base, o.inferred ?? []) : o.inferred;
          // A change that changes nothing is not a decision anybody can be asked to make.
          if (kind === 'update' && !inferred?.length) return null;
          const values: Record<string, unknown> = {};
          for (const [predicate, value] of inferred ?? []) {
            const name = table.get(predicate) ?? names.flat.get(predicate);
            if (name) values[name] = decode(value);
          }
          return { id: o.base, kind, ...(entity ? { entity } : {}), values };
        }),
      );
      return proposals.filter((p): p is InterpretationProposal => p !== null);
    },

    async accept(dataset: DatasetHandle, id: string, property?: string): Promise<boolean> {
      if (!runtimeSupportsInterpretation(dataset)) throw new Error(UNSUPPORTED);
      const perspective = proxy(dataset);
      await assertEndpointsAreLocal(perspective, id);
      const predicate = property ? await toPredicate(perspective, property) : undefined;
      return alreadyResolvedIsFalse(() => perspective.acceptInterpretation(id, predicate));
    },

    async reject(dataset: DatasetHandle, id: string, property?: string): Promise<boolean> {
      if (!runtimeSupportsInterpretation(dataset)) throw new Error(UNSUPPORTED);
      const perspective = proxy(dataset);
      const predicate = property ? await toPredicate(perspective, property) : undefined;
      return alreadyResolvedIsFalse(() => perspective.rejectInterpretation(id, predicate));
    },

    async connections(dataset: DatasetHandle, id: string) {
      const perspective = proxy(dataset);
      const [ends, joining] = await Promise.all([
        Promise.all(CONNECTION_ENDS.map((predicate) => perspective.get(new LinkQuery({ source: id, predicate })))),
        Promise.all(CONNECTION_ENDS.map((predicate) => perspective.get(new LinkQuery({ target: id, predicate })))),
      ]);
      return {
        ends: [...new Set(ends.flat().map((link) => link.data.target))],
        connections: [...new Set(joining.flat().map((link) => link.data.source))].map((source) => ({
          id: source,
          entity: CONNECTION_ENTITY,
        })),
      };
    },

    async onProposalsChanged(dataset: DatasetHandle, cb: () => void): Promise<() => void> {
      if (!runtimeSupportsInterpretation(dataset)) return () => {};
      const perspective = proxy(dataset);
      /*
        The overlay's `kind` link, and nothing else, is what "staged" means here.

        The engine writes it when it stages a suggestion and removes it once nothing on that record
        is left to decide — whoever decided, on whichever node. A removal synced in from a peer
        changes the query's result exactly as a local one does, so a peer who was offline when the
        decision was made still hears about it when the diff arrives.

        Watched on the executor rather than through link listeners, which pushed every link of a
        peer-sync burst through JS to find the few that mattered. The executor re-runs this query
        only for a diff touching its predicate, and pushes only when the result differs. It has to
        stay SPARQL naming the predicate outright: that is what the executor reads to decide which
        diffs to re-run it for.
      */
      let watch = proposalWatches.get(perspective);
      if (!watch) {
        const listeners = new Set<() => void>();
        const live = perspective.liveSparql(`SELECT ?base ?kind WHERE { ?base <${OVERLAY_KIND_PREDICATE}> ?kind }`);
        // The first snapshot is the rows as they are now, not a change; a failed open is no change either.
        live.subscribe((snapshot) => {
          if (snapshot.status !== 'ready' || snapshot.initial) return;
          for (const listener of [...listeners]) listener();
        });
        const started = live.first.then(() => live);
        const created = { listeners, started };
        proposalWatches.set(perspective, created);
        // A watch that never started holds nothing; the next caller asks again.
        started.catch(() => {
          if (proposalWatches.get(perspective) === created) proposalWatches.delete(perspective);
        });
        watch = created;
      }
      const shared = watch;
      clearTimeout(shared.idle);
      shared.idle = undefined;
      const listener = () => cb();
      shared.listeners.add(listener);
      try {
        await shared.started;
      } catch (error) {
        shared.listeners.delete(listener);
        throw error;
      }
      return () => {
        if (!shared.listeners.delete(listener) || shared.listeners.size) return;
        clearTimeout(shared.idle);
        shared.idle = setTimeout(() => {
          if (shared.listeners.size) return;
          if (proposalWatches.get(perspective) === shared) proposalWatches.delete(perspective);
          void shared.started.then(
            (sub) => sub.dispose(),
            () => {},
          );
        }, PROPOSAL_WATCH_GRACE_MS);
      };
    },

    async watch(dataset: DatasetHandle, request: LinkedWatch): Promise<void> {
      const perspective = proxy(dataset);
      if (!runtimeSupportsAutoProcessing(dataset)) throw new Error(UNSUPPORTED_WATCH);
      if (!request.classes.length) throw new Error('interpretation: no classes given');
      if (!request.parent) throw new Error('interpretation: a watch needs a parent to read turns from');

      // Same validation the one-shot path does, and for the same reason: a class the perspective
      // does not have is skipped server-side, so a watch registered against one runs forever and
      // finds nothing.
      const interpretationClasses = await assertShapesInstalled(perspective, request.classes);

      const filing: WatchFiling = {
        ...request.parent,
        provenance: request.provenance,
        recognised: request.recognised,
        prefix: prefixFor(conversationOf(request)!),
      };
      watchParents.set(request.watchId, filing);
      attachListener(perspective);
      // Local: only this agent's own listener files its passes, so peers need no copy. Best-effort:
      // without it the map still files every pass that settles in this session.
      try {
        await perspective.setSingleTarget(
          new Link({
            source: filingNode(request.watchId),
            predicate: FILING_PREDICATE,
            target: Literal.from(JSON.stringify(filing)).toUrl(),
          }),
          'local',
        );
      } catch (error) {
        console.warn('[interpretation] could not store a watch filing', request.watchId, error);
      }

      // Read the conversation's own lines, through the containment predicate the caller resolved.
      const sourceScopeQuery = transcriptScopeQuery(conversationOf(request)!, request.parent.predicate);
      /*
        Both at debug, and the query included deliberately.

        A gather that binds nothing fails silently — the engine reports an empty transcript, which
        reads exactly like a conversation with nothing in it. That cost a day to find once. Keeping
        the query one console-filter away means the next person can copy it and run it by hand.
      */
      trace('interpretation', 'watch:register', { watchId: request.watchId, classes: interpretationClasses });
      trace('interpretation', 'watch:scope-query', { query: sourceScopeQuery });

      /*
        Create, or replace — never register over what is already there.

        `addAutoProcessor` is create-only, and the reason is not obvious from its name.
        `write_processor` overwrites a processor's scalars (its setters are `setSingleTarget`) but
        writes `interpretationClasses` through the shape's `addLink` setter, so registering twice
        under one processor id **unions** the two class lists rather than replacing them. Narrowing
        by re-registering therefore *widens*, permanently, for the whole neighbourhood — the class
        list is shared state and there is no subtraction.

        That was harmless while the list was a constant naming two core classes: every registration
        unioned a set with itself. It stops being harmless the moment the list can differ between
        one registration and the next, which is exactly what a space defining its own models does.

        So: read what is registered, and if the set differs, delete the config first. The
        `InterpretationRun` nodes survive a delete by design — they are the processed-turn cursor —
        so a processor re-registered under the same id resumes where it left off rather than
        re-reading the whole conversation. Right for narrowing; for widening it means the new class
        applies to what is said from here, and a one-shot press is how the rest of the transcript
        gets swept with it.

        Best-effort: a read that fails leaves `existing` empty and falls through to a plain
        registration, which is the pre-existing behaviour rather than a new failure mode.
      */
      /*
        Semantic retrieval and dedup, when the executor has an embedding model. Resolved on every
        registration so a watch registered before a model was installed picks it up on the next one:
        the field is a compared scalar, so a registration that adds it is rewritten in place.
        Without a model the field is left off and the executor's string match applies, as before.
      */
      let embedding: string | undefined;
      try {
        embedding = await embeddingModel?.();
      } catch (error) {
        trace('interpretation', 'watch:embedding-model-unreadable', { error: String(error) });
      }
      if (!embedding && !announcedNoEmbeddingModel) {
        announcedNoEmbeddingModel = true;
        console.info(
          '[interpretation] semantic retrieval is off: the executor has no default embedding model, so ' +
            'each pass shows recent records only and duplicates are matched by normalized text.',
        );
      }
      const config = {
        processorId: request.watchId,
        sourceScopeQuery,
        basePrefix: prefixFor(conversationOf(request)!),
        interpretationClasses,
        debounceMs: request.debounceMs ?? WATCH_DEFAULTS.debounceMs,
        batchMin: request.batchMin ?? WATCH_DEFAULTS.batchMin,
        batchMax: request.batchMax ?? WATCH_DEFAULTS.batchMax,
        maxWaitMs: WATCH_DEFAULTS.maxWaitMs,
        claimTtlMs: WATCH_DEFAULTS.claimTtlMs,
        ...(embedding ? { dedupStrategyJson: semanticDedupStrategy(embedding) } : {}),
        /*
          Emit the LLM exchange, never persist it — and the two are one decision only because #903
          split them.

          `emitDebugEvents` is a *registration-time* switch on the shared processor, not a
          per-subscriber one, so a UI toggle cannot turn it on for a pass already in flight. Leaving
          it off would mean re-registering a watch every peer shares in order to answer one person
          opening a disclosure triangle. On costs a WebSocket message to this client: the events are
          DID-filtered and never leave the machine.

          `persistDebug` is the opposite trade and stays off. It writes the prompt onto the pass's
          `InterpretationRun` in the shared graph, where it syncs to every peer and stays there —
          tens of KB per pass, permanently, for something worth reading for five minutes.
        */
        emitDebugEvents: true,
        persistDebug: false,
        // The executor links what a pass creates, in the record's own commit — see `fileMatched`.
        mintScopes: mintScopesFor(request.parent, request.provenance),
      };
      const desired = [...new Set(interpretationClasses)].sort();
      const wantedScopes = scopeKeys(config.mintScopes);

      /*
        One read-compare-write at a time per watch.

        Two calls for one id used to run the sequence side by side: both read the old config, both
        removed its links (the second failing "Link not found" on every one), both registered. The
        second now waits for the first, then reads a config that already says what it wants, and
        stops there.
      */
      await oneAtATime(perspective, request.watchId, async () => {
        let existing: RegisteredProcessor = { classes: [], mintScopes: [], scalars: new Map() };
        try {
          existing = await readProcessorConfig(perspective, request.watchId);
        } catch (error) {
          trace('interpretation', 'watch:classes-unreadable', { error: String(error) });
        }
        if (existing.classes.length) {
          // Already registered as asked — by this client or any member. Nothing to write, which is
          // what keeps a watch called on every reactive re-run from churning the shared graph.
          if (sameRegistration(existing, desired, config, wantedScopes)) {
            trace('interpretation', 'watch:unchanged', { watchId: request.watchId });
            return;
          }
          // Same classes, a setting changed: the scalars are overwritten by a registration, so this
          // rewrites them in place. A different class list needs the delete, and so does a different
          // mint-scope list — it is a collection, so a registration adds to it rather than replacing
          // it. A processor registered before mint scopes existed holds none, so it lands here too.
          const classesChanged = existing.classes.join(',') !== desired.join(',');
          if (classesChanged || existing.mintScopes.join('\n') !== wantedScopes.join('\n')) {
            trace('interpretation', 'watch:classes-changed', {
              watchId: request.watchId,
              from: existing.classes,
              to: desired,
              scopesChanged: !classesChanged,
            });
            await deleteProcessorConfig(perspective, request.watchId);
          }
        }

        try {
          await perspective.addAutoProcessor(config);
        } catch (error) {
          // Same backstop as the one-shot path, and it matters more here: a watch failure is caught
          // by the caller and, before this, disappeared into a console line — which is why a node
          // that could not auto-extract looked for three days like one that simply had nothing to
          // extract.
          if (!recordMissingMethod(error)) throw error;
          executorSupports = false;
          throw new Error(UNSUPPORTED_WATCH);
        }
      });
    },

    async unwatch(dataset: DatasetHandle, watchId: string): Promise<void> {
      // Silent when the runtime cannot watch at all: `unwatch` is what a caller runs while tidying
      // up, and a call ending on a host that never registered anything is not a failure worth
      // throwing into a teardown path.
      if (!runtimeSupportsAutoProcessing(dataset)) return;
      // The filing stays, in `watchParents` and in the graph: a pass of this watch can still settle
      // after it. A new `watch` with this id overwrites it.
      const perspective = proxy(dataset);
      await oneAtATime(perspective, watchId, () => deleteProcessorConfig(perspective, watchId));
    },
  };
}

/**
 * Turns to read, as a query over the graph rather than a list the host gathered.
 *
 * The one-shot path hands the engine turns the *host* read out of the collection; a watch cannot
 * work that way, because the whole point is that it runs with nobody there to read anything. So the
 * scope is a query, and this is where WE's layout gets written in SPARQL.
 *
 * That is uncomfortable — dialect in a string is exactly what the port exists to avoid — but it is
 * the adapter's own file, which is the one place backend vocabulary is allowed. The alternative is
 * a query IR that can express reification, which is a much larger thing to want for one call site.
 *
 * ## What the shape has to be
 *
 * `?speaker`, `?text` and `?timestamp` are all three required; a query binding only speaker and
 * text fails the gather. `?timestamp` is what makes a turn *identifiable* — the processed-turn
 * cursor uses it to tell a re-gathered turn from the same words said again later — so it is load
 * bearing rather than decoration.
 *
 * Author and timestamp come off the **reifier of the body link**, not from properties on the block.
 * That is AD4M's own convention (`ad4m://ontology/author`, `ad4m://ontology/timestamp`, keyed by
 * `rdf:reifies`), and it is why a WE `TextBlock` needs no author field for this to work: every
 * agent transcribes their own microphone, so the link's author *is* the speaker.
 */
/*
 * ## What it reads
 *
 * The conversation's own lines, and the replies to them — and of those only what a person said or
 * wrote: a line whose `we://text_source` is spoken, typed or corrected. A bot writing here does not
 * know that field, so its replies and digests are left out, which is what stops a summary being
 * extracted back into the records it summarises.
 *
 * A reply is a child of nothing. It is in the `we://thread` of the line it answers — every reply
 * under that line, at any depth, one link each — so the replies are one hop from the lines rather
 * than a walk down `we://response`. A `UNION` rather than a `?` path, so every predicate is written
 * out as a full IRI, which is what the executor reads a query's predicates from. A call held about a
 * line is in its thread too, and is not a text block, so the type statement below leaves it out.
 */
export function transcriptScopeQuery(parentId: string, childPredicate: string): string {
  return `SELECT ?speaker ?text ?timestamp WHERE {
  { <${parentId}> <${childPredicate}> ?m . }
  UNION
  { <${parentId}> <${childPredicate}> ?line . ?line <${THREAD_PREDICATE}> ?m . }
  ?m <${TEXT_BLOCK_TYPE.predicate}> <${TEXT_BLOCK_TYPE.value}> .
  ?m <${TEXT_SOURCE_PREDICATE}> ?source .
  FILTER(?source IN (${INPUT_SOURCES.map((source) => `"${source}"`).join(', ')}))
  ?m <${TEXT_PREDICATE}> ?text .
  ?r <http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies> <<( ?m <${TEXT_PREDICATE}> ?text )>> .
  ?r <ad4m://ontology/author> ?speaker .
  ?r <ad4m://ontology/timestamp> ?timestamp .
}
ORDER BY ?timestamp`;
}

/** Where the executor mints a processor's config node — `processor_node` in `auto_processor`. */
const processorNode = (watchId: string) => `ad4m://autoprocessor/${watchId}`;

/** How the executor stores a processor's class list: one link per member, literal-encoded. */
const INTERPRETATION_CLASS_PREDICATE = 'ad4m://interpretation_class';

/**
 * The scalars `write_processor` writes through its setters, by the `addAutoProcessor` field that sets
 * each — the paths `AutoProcessorConfig` declares. What {@link sameRegistration} compares, so a
 * watch whose settings changed (a new scope query in a release, a different batch size) is still
 * rewritten, and one whose settings did not is left alone.
 */
/*
  Every setting `watch` writes that the executor stores on the config: one left out would read as
  unchanged when only it changed. `persistDebug` is not here because the executor stores no field
  for it (`AutoProcessorConfig` has none), so there is nothing to compare; add it if that changes.
*/
const PROCESSOR_SCALARS = {
  sourceScopeQuery: 'ad4m://source_scope_query',
  basePrefix: 'ad4m://base_prefix',
  debounceMs: 'ad4m://debounce_ms',
  batchMin: 'ad4m://batch_min',
  batchMax: 'ad4m://batch_max',
  maxWaitMs: 'ad4m://max_wait_ms',
  claimTtlMs: 'ad4m://claim_ttl_ms',
  emitDebugEvents: 'ad4m://emit_debug_events',
  dedupStrategyJson: 'ad4m://dedup_strategy',
} as const;

/** How the executor stores a processor's mint scopes: one link per scope, each the JSON of one. */
const MINT_SCOPE_PREDICATE = 'ad4m://mint_scopes';

/** Scopes as a sorted, distinct list of comparable keys — what two registrations are compared by. */
const scopeKeys = (scopes: readonly Linked[]): string[] =>
  [...new Set(scopes.map((scope) => `${scope.id} ${scope.predicate}`))].sort();

/** A registered processor as its links say: the distinct classes, and every value each scalar holds. */
interface RegisteredProcessor {
  classes: string[];
  /** The distinct mint scopes, as {@link scopeKeys} writes them. */
  mintScopes: string[];
  scalars: Map<string, Set<string>>;
}

/**
 * What a registered watch is currently configured to do — `classes` empty when there is no config.
 *
 * Read off the links rather than through the ORM: `AutoProcessorConfig.findAll` needs `register`,
 * and `register` writes SDNA over a class the engine owns (see {@link deleteProcessorConfig}). One
 * read of the node's links answers both halves.
 *
 * **Distinct**, and that is the bug this once was. `write_processor` adds the class links rather
 * than replacing them, one copy per class per registration, under whoever registered — so a watch
 * two members (or one client twice) have registered holds every class twice. Read as a list, that
 * never equalled the wanted set, so every `watch` deleted the config and registered it again, which
 * added more copies: hundreds of link removals a minute from one client, each churning every live
 * query in the space. The copies say one thing, and are read as one.
 *
 * Sorted, so a comparison against a desired list is about membership rather than about the order
 * two writers happened to add links in — which is also how the executor's own loader returns it.
 */
async function readProcessorConfig(perspective: PerspectiveProxy, watchId: string): Promise<RegisteredProcessor> {
  const links = await perspective.get(new LinkQuery({ source: processorNode(watchId) }));
  const classes = new Set<string>();
  const scopes: Linked[] = [];
  const scalars = new Map<string, Set<string>>();
  for (const link of links) {
    const { predicate } = link.data;
    const value = decode(link.data.target);
    if (!predicate || value === undefined || value === null) continue;
    if (predicate === INTERPRETATION_CLASS_PREDICATE) {
      if (typeof value === 'string') classes.add(value);
      continue;
    }
    if (predicate === MINT_SCOPE_PREDICATE) {
      // Stored as the executor's JSON of one scope. One that does not parse can match nothing wanted.
      try {
        scopes.push(JSON.parse(comparableText(value)) as Linked);
      } catch {
        scopes.push({ id: comparableText(value), predicate: '' });
      }
      continue;
    }
    const held = scalars.get(predicate) ?? new Set<string>();
    held.add(comparableText(value));
    scalars.set(predicate, held);
  }
  return { classes: [...classes].sort(), mintScopes: scopeKeys(scopes), scalars };
}

/**
 * Whether a registered processor already is the one a registration would write.
 *
 * Every scalar has to hold exactly the value asked for. The executor stores numbers as strings
 * (`literal:string:5000`), so values compare as text. A scalar with no link, or with two values
 * (two writers whose setters raced), is a difference, and the registration that follows settles it.
 */
function sameRegistration(
  existing: RegisteredProcessor,
  classes: readonly string[],
  config: Partial<Record<keyof typeof PROCESSOR_SCALARS, unknown>>,
  mintScopes: readonly string[],
): boolean {
  if (existing.classes.join(',') !== classes.join(',')) return false;
  if (existing.mintScopes.join('\n') !== mintScopes.join('\n')) return false;
  return (Object.keys(PROCESSOR_SCALARS) as (keyof typeof PROCESSOR_SCALARS)[]).every((field) => {
    // A setting the registration leaves out (no embedding model, so no dedup strategy) cannot be
    // cleared by registering — a scalar is only ever overwritten — so it is not a difference.
    const wanted = config[field];
    if (wanted === undefined) return true;
    // Scalars are strings, numbers and booleans; anything else is compared as the JSON it would be written as.
    const text =
      typeof wanted === 'string' || typeof wanted === 'number' || typeof wanted === 'boolean'
        ? String(wanted)
        : JSON.stringify(wanted);
    const held = existing.scalars.get(PROCESSOR_SCALARS[field]);
    return held?.size === 1 && held.has(text);
  });
}

/**
 * Delete a processor's config, which is what stops it.
 *
 * Deleting the config *is* the removal. `write_processor` puts an `AutoProcessorConfig` instance
 * into the perspective's own graph and the watch loop reads its processors back out of that graph
 * on every tick, so removing the record is what stops the loop seeing it. The config is shared with
 * every peer, so this stops the watch for the neighbourhood rather than only for whoever pressed
 * stop — which is what a shared watch has to mean.
 *
 * **One request.** `removeAutoProcessor` has the executor remove every link on the config node —
 * the scalars and every copy of every class link — in one batch and one commit
 * (`remove_processor` in ad4m's `auto_processor/config.rs`). This used to read the node's links and
 * remove them one `removeLink` at a time, which on staging was a dozen sequential round trips,
 * about 4.6 s, on the press that leaves a call — and a removal interrupted part way left a node no
 * longer conforming to the class: stopped, but by accident.
 *
 * The processor's `InterpretationRun` nodes stay. They link *to* the config node rather than from
 * it, and they are the processed-turn cursor, so a watch registered again under this id resumes
 * where this one stopped rather than re-reading every turn.
 *
 * Idempotent: the executor answers `false` for a processor that is not there — never written, or
 * removed first by another member — and that is not a failure of a teardown.
 *
 * Not through the ORM: `AutoProcessorConfig.findAll` needs `register`, and `register` writes the
 * client model's SHACL over a class the executor owns. A delete has no business redefining a class.
 */
async function deleteProcessorConfig(perspective: PerspectiveProxy, watchId: string): Promise<void> {
  try {
    await perspective.removeAutoProcessor(watchId);
  } catch (error) {
    // Feeds the unsupported-capabilities list when the executor predates the method, then fails as
    // before: a watch that could not be stopped is worth the caller knowing about.
    recordMissingMethod(error);
    throw error;
  }
}

/**
 * An entity name's SHACL target class, or `undefined` when no model is registered under it.
 *
 * Both `runInterpretation` and `addAutoProcessor` are given target classes. They used to disagree:
 * the one-shot path matched on the shape *name*, and passing it a target class was logged
 * server-side as "skipping class". The executor now reads either, and a name there means the class
 * of that name with the least IRI, which can be another app's. So WE sends the target class to both.
 *
 * **Resolved against the perspective, not the global registry.** A community's own shape is compiled
 * and registered *for its dataset only* (`mergeDynamicEntities`), so `getEntity` — which reads the
 * global map and throws rather than answering — could not see one and took the whole watch down
 * with it. That was invisible while the target list was a constant naming two core classes; it is
 * the ordinary case the moment a space can add to it.
 */
function targetClassOfName(perspective: PerspectiveProxy, name: string): string | undefined {
  const model = getEntityForDataset(name, perspective);
  return model ? getEntityTargetClass(model as never) : undefined;
}

/**
 * Property name → predicate, for the per-property accept/reject path.
 *
 * The inverse of {@link predicateNames}, read from the same shapes, so the two cannot disagree about
 * what a name means. An unknown name throws: accepting the wrong property, or silently accepting
 * nothing, are both worse than a caller finding out its name was wrong.
 */
async function toPredicate(perspective: PerspectiveProxy, property: string): Promise<string> {
  /*
    Read from the shapes, not by inverting `predicateNames`.

    `predicateNames` is `predicate → name` and keeps the **first** name it sees for a predicate,
    because a readable label for a proposal only needs one. Two properties legitimately share a
    predicate: `we://title` is `title` on most blocks and `label` on `Relationship` and `EmbedBlock`.
    So the map holds `we://title → title`, inverting it never yields `label`, and
    `toPredicate(p, 'label')` threw — per-property accept of a Relationship's label was impossible,
    latently, because only whole-record accept is wired today.

    Scanning the shapes for the *name* asks the question in the direction it is being asked in, and
    a name shared across two entities resolves to the same predicate either way.
  */
  for (const name of getRegisteredEntityNames()) {
    const shape = (
      getEntity(name) as unknown as { generateSHACL?: () => { shape: { properties?: unknown[] } } }
    ).generateSHACL?.().shape;
    for (const p of (shape?.properties ?? []) as { path?: string; name?: string }[]) {
      if (p.name === property && p.path) return p.path;
    }
  }

  // Then the perspective's own shapes — a module's entities, or a foreign app's.
  try {
    for (const { properties } of await perspectiveOnlyShapes(perspective)) {
      for (const p of properties) {
        if (p.name === property) return p.path;
      }
    }
  } catch {
    // Fall through to the error below, which says the useful thing either way.
  }

  throw new Error(`interpretation: no property named "${property}" in this dataset's schemas`);
}
