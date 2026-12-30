/**
 * A space's own model as AD4M keeps it — its SHACL, and nothing beside it — and back.
 *
 * Writing a model compiles its manifest into a class whose SHACL the executor stores (the same path a
 * module's entities take); this file adds the rest. SHACL holds a model's structure: its fields and
 * their paths, datatypes, counts, closed value sets, relations and their kinds, ordering,
 * interpretation hints, identity. What a manifest says beyond that is written as **annotation links**
 * on the same nodes the SHACL lives on — the shape's node, and each field's property shape — in the
 * terms of the Records spec's RDF reading (`docs/spec/records/rdf.md`): `rdfs:comment`,
 * `rdfs:subClassOf`, `dash:abstract`, `rec:appendOnly`, `sh:defaultValue`, `sh:order`,
 * `rec:reverseOf`, `rec:polymorphic`, and one `rec:annotations` JSON value per node for everything
 * the reading has no statement for (a card's display, a form's control, the model's icon, and what
 * reading back needs that the shape cannot say, such as a relation's target by name). The saved
 * model's own record — its id, description, version and origin — is Dublin Core, OWL and PROV. The
 * executor ignores all of it; they are ordinary links, so they sync and are governed like the rest of
 * the shape.
 *
 * The executor keeps a class's shape apart from the class (`{Class}Shape`), so a statement the reading
 * makes about the class is stored on its shape node: `standardReading.ts` reads it as the class's.
 *
 * Reading is the reverse: structure from the shape the executor returns for the class (`shapes()`),
 * everything else from the annotation links on its nodes, into the manifest that was saved. An
 * abstract flag and a single known parent are read from that structure when the shape carries no
 * annotation for them. The executor keeps the annotation links when it registers the class again, so
 * nothing here has to put them back. Every function here is pure over a shape and links, so the round
 * trip is tested without an executor (`tests/shapeCodec.test.ts`).
 *
 * ## What reading cannot get back, and how it says so
 *
 * A shape somebody else wrote — or wrote to — can hold more than a manifest can say. `editable`
 * answers that the way a stored workflow's does: compile what was read back, annotate it again, and
 * compare link for link with what is stored. Anything left over is something saving from WE would
 * drop.
 */
import { Literal, SHACLShape } from '@coasys/ad4m';
import {
  CONTAINMENT_PREDICATE,
  CORE_RECORD_NAMESPACE,
  type EntityManifest,
  type EntitySchema,
  REC,
  type ShapeInput,
  shapeNamespace,
} from '@we/backend-shared';
import { CORE_MANIFEST } from '@we/entities/manifest';

import { classNameOf } from './className';
import { toAd4mPredicate } from './containment';
import * as KnownEntities from './entities';
import {
  RDF_TYPE,
  SH_IN,
  SH_NODE,
  SH_NODE_SHAPE,
  SH_PROPERTY,
  XSD_BOOLEAN,
  XSD_DECIMAL,
  XSD_DOUBLE,
  XSD_INTEGER,
} from './iris';
import { toAd4mOptions } from './options';
import { HINTS_CUSTOMIZED_PREDICATE } from './sdnaEntities';

/** A link as the codec reads and writes one: what the SDK's `toLinks()` and a perspective both give. */
export interface LinkLike {
  source: string;
  predicate?: string;
  target: string;
  /** When the perspective holds it, so the newest of two links on one predicate can be told. */
  timestamp?: string | number | Date;
  /** Whether its signature is confirmed (`proof.valid`); a link that says `false` is not read as a rule. Absent: counts. */
  counts?: boolean;
}

const SH = 'http://www.w3.org/ns/shacl#';
const DASH = 'http://datashapes.org/dash#';
const RDFS = 'http://www.w3.org/2000/01/rdf-schema#';
const OWL = 'http://www.w3.org/2002/07/owl#';
const PROV = 'http://www.w3.org/ns/prov#';
const DCT = 'http://purl.org/dc/terms/';

/** The predicates this file writes, and therefore the only ones it ever replaces or removes. */
export const ANNOTATION = {
  // On the shape's node: the saved model's own record.
  shapeId: `${DCT}identifier`,
  recordDescription: `${DCT}description`,
  version: `${OWL}versionInfo`,
  forkedFrom: `${PROV}wasDerivedFrom`,
  // On the shape's node: the type, in the Records spec's RDF reading.
  description: `${RDFS}comment`,
  /** The parent's class IRI. */
  extends: `${RDFS}subClassOf`,
  abstract: `${DASH}abstract`,
  appendOnly: REC.appendOnly,
  /** On the shape's node and on a field's: one JSON object — see {@link NodeAnnotations}, {@link FieldAnnotations}. */
  annotations: REC.annotations,
  // On a field's property shape.
  default: `${SH}defaultValue`,
  /** Where a field or relation was declared among the rest — SHACL's own meaning for it. */
  order: `${SH}order`,
  /** The name of the relation on the target that a reverse relation reads backwards. */
  reverseOf: REC.reverseOf,
  polymorphic: REC.polymorphic,
  /**
   * On the shape's node: the adoption rule, as AD4M's own predicate (coasys/ad4m#2352). One link, whose
   * target is `literal:string:auto` or `literal:string:never`; `ask` is no link.
   */
  adoption: 'ad4m://adoption',
} as const;

/** A predicate an earlier DNA wrote that `ANNOTATION.adoption` replaces: nothing read it, a save removes it. */
const SUPERSEDED_PREDICATES: ReadonlySet<string> = new Set(['ad4m://auto_accept']);

const ANNOTATION_PREDICATES: ReadonlySet<string> = new Set([...Object.values(ANNOTATION), ...SUPERSEDED_PREDICATES]);

/**
 * Whether a stored link is one a save replaces whatever it says: a superseded predicate, and the
 * adoption rule, which a save writes from the manifest's rule alone (any older link, or a value that
 * is no rule, goes with it). Such a link is not a difference between a stored shape and its rebuild.
 */
export const isReplacedOnSave = (link: LinkLike): boolean =>
  link.predicate === ANNOTATION.adoption || SUPERSEDED_PREDICATES.has(link.predicate ?? '');

/** The one spelling the executor reads (coasys/ad4m#2352); any other reads as asking there, so it does here too. */
const ADOPTION_PREFIX = 'literal:string:';

/**
 * The adoption rule a shape's links give, as the executor reads it (coasys/ad4m#2352, `newest_counting_adoption`): the
 * newest `ad4m://adoption` link that counts, equal times going to the greater target, whatever order they are listed in.
 * A time that is missing or does not parse is the epoch. `ask` (undefined) unless the value is auto or never.
 */
export function adoptionOf(links: readonly LinkLike[], shapeUri: string): EntitySchema['adoption'] {
  const at = (link: LinkLike) => {
    const time = link.timestamp === undefined ? NaN : new Date(link.timestamp).getTime();
    return Number.isNaN(time) ? 0 : time;
  };
  let newest: LinkLike | undefined;
  for (const link of links) {
    if (link.source !== shapeUri || link.predicate !== ANNOTATION.adoption || link.counts === false) continue;
    if (!newest || at(link) > at(newest) || (at(link) === at(newest) && link.target > newest.target)) newest = link;
  }
  if (!newest) return undefined;
  const target = newest.target;
  if (!target.startsWith(ADOPTION_PREFIX)) return undefined;
  let word: string;
  try {
    word = decodeURIComponent(target.slice(ADOPTION_PREFIX.length));
  } catch {
    return undefined;
  }
  return word === 'auto' || word === 'never' ? word : undefined;
}

/** Whether a link is one this file owns. */
export const isAnnotation = (link: LinkLike): boolean => ANNOTATION_PREDICATES.has(link.predicate ?? '');

/**
 * What a model says about itself beyond its structure: the manifest's keys the Records spec's reading
 * has no statement for, and the saved model's icon and manifest version.
 */
export interface NodeAnnotations {
  icon?: string;
  manifestVersion?: string;
  extractable?: EntitySchema['extractable'];
  blockable?: EntitySchema['blockable'];
  composed?: EntitySchema['composed'];
  authoring?: EntitySchema['authoring'];
  display?: EntitySchema['display'];
}

/**
 * What a field says beyond its structure: a form's control, a property's vocabulary, and what reading
 * back needs that the shape cannot say — a value's declared type where the executor stores it as a
 * string, options that are not a closed `sh:in` (a vocabulary's floor, or none at all), a relation's
 * target by name, and the predicate a containment relation spelled out.
 */
export interface FieldAnnotations {
  type?: string;
  options?: (string | number)[];
  vocabulary?: string;
  control?: string;
  target?: string;
  containmentPredicate?: string;
}

/** A value as a literal the executor stores: a string, a number, a boolean, or JSON. */
const encode = (value: unknown): string => Literal.from(value).toUrl();
export const decode = (target: string): unknown => {
  try {
    return Literal.fromUrl(target).get() as unknown;
  } catch {
    return undefined;
  }
};

/** Whether a link names a model in the form before this one, which kept each value as JSON: its id is in quotes. */
export function isOldShapeId(link: LinkLike): boolean {
  if (link.predicate !== ANNOTATION.shapeId) return false;
  const id = decode(link.target);
  return typeof id === 'string' && id.startsWith('"');
}

/** JSON with its keys in order, so one value is one link whoever wrote it. */
function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .filter((key) => record[key] !== undefined)
        .sort()
        .map((key) => [key, sortedKeys(record[key])]),
    );
  }
  return value;
}

/** The `rec:annotations` link for an object, or none when it says nothing. */
const annotationsTarget = (notes: object): string | undefined => {
  const sorted = sortedKeys(notes) as Record<string, unknown>;
  return Object.keys(sorted).length ? encode(sorted) : undefined;
};

/** The entity a model's manifest declares — one per space shape. */
function entityOf(manifest: EntityManifest): [string, EntitySchema] {
  const entries = Object.entries(manifest.entities);
  if (entries.length !== 1) throw new Error('shapes: a space shape declares exactly one entity');
  return entries[0];
}

/**
 * A stored model as this file reads one: the shape `shapes()` returns for its class, and every link
 * sourced at that shape's nodes (`shapeNodes`) — the annotations, and whatever else is there.
 */
export interface HeldShape {
  shape: SHACLShape;
  links: readonly LinkLike[];
}

/** The nodes a shape's links are on: its node shape first, then each field's property shape. */
export function shapeNodes(shape: SHACLShape): string[] {
  const { shapeUri, fields } = nodesOf(shape.toLinks());
  return [shapeUri, ...fields.values()];
}

/** The shape's node and each field's property shape, by field name, as the SHACL links name them. */
export function nodesOf(links: readonly LinkLike[]): { shapeUri: string; fields: Map<string, string> } {
  const shapeUri = links.find((l) => l.predicate === RDF_TYPE && l.target === SH_NODE_SHAPE)?.source;
  if (!shapeUri) throw new Error('shapes: no node shape among these links');
  const fields = new Map<string, string>();
  for (const link of links) {
    if (link.source !== shapeUri || link.predicate !== SH_PROPERTY) continue;
    // A property shape is named `<class>.<field>` — the field is everything after the last dot.
    const name = link.target.slice(link.target.lastIndexOf('.') + 1);
    fields.set(name, link.target);
  }
  return { shapeUri, fields };
}

/**
 * The annotation links for a model, on the nodes its compiled SHACL (`shapeLinks`) names.
 *
 * Only what the SHACL cannot already say, and only what the manifest says: a field with no default
 * gets no default link, so reading back cannot invent one.
 */
export function annotationLinks(shape: ShapeInput, shapeLinks: readonly LinkLike[]): LinkLike[] {
  const [, entity] = entityOf(shape.manifest);
  const { shapeUri, fields } = nodesOf(shapeLinks);
  const out: LinkLike[] = [];
  const on = (source: string | undefined, predicate: string, target: string | undefined) => {
    if (source && target !== undefined) out.push({ source, predicate, target });
  };

  on(shapeUri, ANNOTATION.shapeId, encode(shape.shapeId));
  on(shapeUri, ANNOTATION.recordDescription, encode(shape.description));
  on(shapeUri, ANNOTATION.version, encode(shape.version));
  if (shape.forkedFrom) on(shapeUri, ANNOTATION.forkedFrom, encode(shape.forkedFrom));
  if (entity.description !== undefined) on(shapeUri, ANNOTATION.description, encode(entity.description));
  if (entity.extends) on(shapeUri, ANNOTATION.extends, parentIri(shape, entity.extends, shapeLinks));
  if (entity.abstract !== undefined) on(shapeUri, ANNOTATION.abstract, encode(entity.abstract));
  if (entity.appendOnly !== undefined) on(shapeUri, ANNOTATION.appendOnly, encode(entity.appendOnly));
  const notes: NodeAnnotations = {
    ...(shape.icon ? { icon: shape.icon } : {}),
    manifestVersion: shape.manifest.version,
    extractable: entity.extractable,
    blockable: entity.blockable,
    composed: entity.composed,
    authoring: entity.authoring,
    display: entity.display,
  };
  on(shapeUri, ANNOTATION.annotations, annotationsTarget(notes));
  // Asking is what a subject class does when it says nothing, so `ask` writes no link (records/record-types.md).
  if (entity.adoption === 'auto' || entity.adoption === 'never')
    on(shapeUri, ANNOTATION.adoption, `literal:string:${entity.adoption}`);

  /*
    The order the fields were declared in. Nothing else holds it: an executor lists a shape's
    property shapes in its own order, and a model read back in another one changed what it guesses
    names a record (the first text field) and the order every form asks in.
  */
  [...Object.keys(entity.properties), ...Object.keys(entity.relations)].forEach((name, i) =>
    on(fields.get(name), ANNOTATION.order, encode(i)),
  );

  for (const [name, spec] of Object.entries(entity.properties)) {
    const node = fields.get(name);
    if ('default' in spec) on(node, ANNOTATION.default, encode(spec.default));
    const fieldNotes: FieldAnnotations = {
      // The compiler stores only string, number and boolean; anything else (a date-time, JSON) is
      // stored as a string and named here.
      ...(!SHACL_TYPES.has(spec.type) ? { type: spec.type } : {}),
      // Options the shape holds as `sh:in` are read from there; any it does not are kept here.
      ...(spec.options !== undefined && toAd4mOptions(spec) === undefined ? { options: spec.options } : {}),
      vocabulary: spec.vocabulary,
      control: spec.control,
    };
    on(node, ANNOTATION.annotations, annotationsTarget(fieldNotes));
  }
  for (const [name, spec] of Object.entries(entity.relations)) {
    const node = fields.get(name);
    if (spec.reverseOf !== undefined) on(node, ANNOTATION.reverseOf, encode(spec.reverseOf));
    if (spec.polymorphic !== undefined) on(node, ANNOTATION.polymorphic, encode(spec.polymorphic));
    const fieldNotes: FieldAnnotations = {
      target: spec.target,
      ...(spec.containment && spec.predicate !== undefined ? { containmentPredicate: spec.predicate } : {}),
    };
    on(node, ANNOTATION.annotations, annotationsTarget(fieldNotes));
  }
  return out;
}

/**
 * The class IRI of the type a model extends: the class of the one parent shape its SHACL names
 * (`{Class}Shape`), else the core type of that name, else the type of that name beside the model.
 */
function parentIri(shape: ShapeInput, parent: string, shapeLinks: readonly LinkLike[]): string {
  const { shapeUri } = nodesOf(shapeLinks);
  const parents = shapeLinks.filter((l) => l.source === shapeUri && l.predicate === SH_NODE).map((l) => l.target);
  if (parents.length === 1 && parents[0].endsWith(`${parent}Shape`)) return parents[0].slice(0, -'Shape'.length);
  if (CORE_MANIFEST.entities[parent]) return `${CORE_RECORD_NAMESPACE}${parent}`;
  return `${shapeNamespace(shape.shapeId)}${parent}`;
}

/** The field types SHACL carries itself; any other is annotated. */
const SHACL_TYPES: ReadonlySet<string> = new Set(['string', 'number', 'boolean']);

/** Where this backend stores containment, whatever the manifest calls it. */
const CONTAINMENT_PATH = toAd4mPredicate(CONTAINMENT_PREDICATE);

/** A field's type as SHACL alone says it, before any `we://type` annotation corrects it. */
export function inferredType(datatype: string | undefined): 'string' | 'number' | 'boolean' {
  if (datatype === XSD_DECIMAL || datatype === XSD_INTEGER || datatype === XSD_DOUBLE) return 'number';
  if (datatype === XSD_BOOLEAN) return 'boolean';
  return 'string';
}

type ShapedClass = {
  generateSHACL?: () => { shape?: { nodeShapeUri?: string; toJSON: () => { properties?: RawProperty[] } } };
};

/** Property JSON of a known generated class, keyed by field name. A missing class is not a parent we can prove. */
const parentProperties = new Map<string, Map<string, RawProperty> | null>();

function propertiesOf(parent: string): Map<string, RawProperty> | null {
  const cached = parentProperties.get(parent);
  if (cached !== undefined) return cached;
  const cls = (KnownEntities as Record<string, ShapedClass>)[parent];
  const list = cls?.generateSHACL?.().shape?.toJSON().properties;
  const props = list ? new Map(list.flatMap((prop) => (prop.name ? [[prop.name, prop] as const] : []))) : null;
  parentProperties.set(parent, props);
  return props;
}

/**
 * Class name for one shape URI, from the classes this package generates.
 *
 * The match is the URI the class actually emits. A suffix such as `Shape` is not a name, and two
 * classes that emit one URI resolve to neither — guessing would put the wrong parent on a save.
 */
let shapeOwners: Map<string, string | null> | undefined;

function entityForShapeUri(uri: string): string | undefined {
  if (!shapeOwners) {
    shapeOwners = new Map();
    for (const [name, value] of Object.entries(KnownEntities)) {
      if (typeof value !== 'function') continue;
      const owned = (value as ShapedClass).generateSHACL?.().shape?.nodeShapeUri;
      if (!owned) continue;
      shapeOwners.set(owned, shapeOwners.has(owned) ? null : name);
    }
  }
  const name = shapeOwners.get(uri);
  return name ? name : undefined;
}

/** Fields the SDK adds to a shape of its own accord: the type statement, and an ordered collection's index. */
export const SDK_FIELDS = new Set(['flag', '_collectionOrder']);

export interface RawProperty {
  name?: string;
  path: string;
  datatype?: string;
  min_count?: number;
  max_count?: number;
  has_value?: string;
  node_kind?: string;
  relation_kind?: string;
  collection?: boolean;
  ordering?: string;
  resolve_language?: string;
  transform?: unknown;
  interpretation_hint?: string;
  identity?: boolean;
  target_class_name?: string;
  /** A relation's target, as the shape URI of its class. */
  class?: string;
  in?: unknown;
}

/** What a stored shape reads back as, before `editable` is judged. */
export interface ReadShape {
  shapeUri: string;
  name: string;
  description: string;
  icon: string;
  shapeId: string;
  version: number;
  forkedFrom: string;
  manifest: EntityManifest;
}

/**
 * A stored shape read back: its structure from the shape, the rest from the annotations among
 * `links`. `null` when they hold no shape WE wrote — one without a `shapeId` is somebody else's.
 */
export function readShape({ shape, links }: HeldShape): ReadShape | null {
  const { shapeUri, fields } = nodesOf(shape.toLinks());
  const at = (source: string | undefined, predicate: string) =>
    source ? links.find((l) => l.source === source && l.predicate === predicate)?.target : undefined;
  const value = (source: string | undefined, predicate: string) => {
    const target = at(source, predicate);
    return target === undefined ? undefined : decode(target);
  };
  const notesOn = (source: string | undefined): Record<string, unknown> => {
    const held = value(source, ANNOTATION.annotations);
    return held !== null && typeof held === 'object' && !Array.isArray(held) ? (held as Record<string, unknown>) : {};
  };

  const shapeId = value(shapeUri, ANNOTATION.shapeId);
  // One kept in the form before this one is `recordUpgrade.ts`'s to read; here it would come out wrong.
  if (typeof shapeId !== 'string' || !shapeId || shapeId.startsWith('"')) return null;

  const json = shape.toJSON() as unknown as {
    target_class?: string;
    interpretation_hint?: string;
    properties: RawProperty[];
  };
  // The class's own name, and the vocabulary it is in when that is not WE's own: a class another
  // vocabulary names (`conv://Question`) reads back with its namespace, so saving it keeps the IRI.
  const targetClass = json.target_class ?? '';
  const name = classNameOf(targetClass);
  const namespace = targetClass.slice(0, targetClass.length - name.length);
  // The annotation wins when it is present, including when it disagrees with the native link: the
  // parent's class IRI, whose local name is the type the manifest extends.
  // A native parent is one URI that names a class this package generates — not a name cut out of the URI.
  const annotatedParent = at(shapeUri, ANNOTATION.extends);
  const parent =
    annotatedParent !== undefined
      ? classNameOf(annotatedParent)
      : shape.parentShapes.length === 1
        ? entityForShapeUri(shape.parentShapes[0])
        : undefined;

  const entity: EntitySchema = { properties: {}, relations: {} };
  if (parent) entity.extends = parent;
  // The type statement is the class's own (`rdf:type` and its IRI), so it reads back as the default.
  const typeStatement = json.properties.find((p) => p.name === 'flag' && p.path === RDF_TYPE && p.has_value);
  if (json.interpretation_hint !== undefined) entity.interpretationHint = json.interpretation_hint;
  const set = <K extends keyof EntitySchema>(key: K, predicate: string) => {
    const v = value(shapeUri, predicate);
    if (v !== undefined) entity[key] = v as EntitySchema[K];
  };
  set('description', ANNOTATION.description);
  const annotatedAbstract = value(shapeUri, ANNOTATION.abstract);
  if (annotatedAbstract !== undefined) entity.abstract = annotatedAbstract as EntitySchema['abstract'];
  else if (shape.isAbstract === true) entity.abstract = true;
  // A type whose records carry no type statement is known by its required fields.
  if (!typeStatement && !entity.abstract) entity.typed = false;
  // The namespace the shape's own id gives it is the default, so a saved model reads back without it.
  if (namespace && namespace !== CORE_RECORD_NAMESPACE && namespace !== shapeNamespace(shapeId))
    entity.namespace = namespace;
  set('appendOnly', ANNOTATION.appendOnly);
  const notes = notesOn(shapeUri) as NodeAnnotations;
  for (const key of ['extractable', 'blockable', 'composed', 'authoring', 'display'] as const) {
    if (notes[key] !== undefined) (entity as unknown as Record<string, unknown>)[key] = notes[key];
  }
  // From AD4M's own link alone; a value that is no rule reads as asking, which is what a record type says
  // by saying nothing. An `adoption` key among the annotations is not read: nothing shipped wrote one.
  const adoption = adoptionOf(links, shapeUri);
  if (adoption !== undefined) entity.adoption = adoption;

  // In the order they were declared; one with no position (a field another tool added) after those.
  const position = (raw: RawProperty) => {
    const at = Number(value(fields.get(raw.name ?? ''), ANNOTATION.order));
    return Number.isFinite(at) ? at : Number.POSITIVE_INFINITY;
  };
  const declared = json.properties
    .map((raw, i) => ({ raw, i }))
    .sort((a, b) => position(a.raw) - position(b.raw) || a.i - b.i);

  const parentProps = parent ? propertiesOf(parent) : null;
  for (const { raw } of declared) {
    const field = raw.name ?? '';
    const node = fields.get(field);
    // A field this shape declares carries `sh:order`. An inherited field does not, and it is left
    // out only when its structure is the parent's — a same-named override (its own predicate, its
    // own value set) stays, because the name alone does not make it the parent's field.
    const declaredHere = value(node, ANNOTATION.order) !== undefined;
    const parentProp = parentProps?.get(field);
    const inheritedIdentical = !declaredHere && parentProp !== undefined && sameDeclaration(raw, parentProp);
    if (!field || SDK_FIELDS.has(field) || inheritedIdentical) continue;
    const fieldNotes = notesOn(node) as FieldAnnotations;

    const isRelation = raw.node_kind === 'IRI' || Boolean(raw.relation_kind) || Boolean(raw.collection);
    if (isRelation) {
      const reverseOf = value(node, ANNOTATION.reverseOf);
      const reverse = typeof reverseOf === 'string';
      // Containment has one name on every backend, which a manifest does not spell out — see
      // `RelationSchema.containment`. Stored, it is this backend's containment predicate, which the
      // dataset declares a sub-property of `rec:part`: whatever a relation holds through it are parts.
      // A reverse relation reads that link from the other end, so it is not containment itself.
      const containment = !reverse && raw.path === CONTAINMENT_PATH;
      const polymorphic = value(node, ANNOTATION.polymorphic);
      entity.relations[field] = {
        target: fieldNotes.target ?? raw.target_class_name ?? '',
        cardinality: raw.collection ? 'many' : 'one',
        ...(containment
          ? {
              containment: true,
              ...(fieldNotes.containmentPredicate !== undefined ? { predicate: fieldNotes.containmentPredicate } : {}),
            }
          : { predicate: raw.path === CONTAINMENT_PATH ? CONTAINMENT_PREDICATE : raw.path }),
        ...(raw.ordering ? { ordered: true } : {}),
        ...(reverse ? { reverseOf } : {}),
        ...(typeof polymorphic === 'boolean' ? { polymorphic } : {}),
        ...(raw.interpretation_hint !== undefined ? { interpretationHint: raw.interpretation_hint } : {}),
      };
      continue;
    }
    const type =
      (fieldNotes.type as EntitySchema['properties'][string]['type'] | undefined) ?? inferredType(raw.datatype);
    const defaultLink = at(node, ANNOTATION.default);
    // A closed value set is the shape's own `sh:in`; options it cannot hold are in the annotations.
    const options = fieldNotes.options ?? recoverOptions(raw.in, type);
    entity.properties[field] = {
      type,
      predicate: raw.path,
      ...((raw.min_count ?? 0) >= 1 ? { required: true } : {}),
      ...(raw.resolve_language ? { format: 'file' as const } : {}),
      ...(raw.transform ? { readAs: 'dataUri' as const } : {}),
      ...(defaultLink !== undefined ? { default: decode(defaultLink) as string | number | boolean | null } : {}),
      ...(raw.interpretation_hint !== undefined ? { interpretationHint: raw.interpretation_hint } : {}),
      ...(raw.identity ? { identity: true } : {}),
      ...(options !== undefined ? { options } : {}),
      ...(fieldNotes.vocabulary !== undefined ? { vocabulary: fieldNotes.vocabulary } : {}),
      ...(fieldNotes.control !== undefined ? { control: fieldNotes.control as never } : {}),
    };
  }

  const text = (predicate: string) => {
    const held = value(shapeUri, predicate);
    return typeof held === 'string' ? held : '';
  };
  return {
    shapeUri,
    name,
    description: text(ANNOTATION.recordDescription),
    icon: typeof notes.icon === 'string' ? notes.icon : '',
    shapeId,
    version: Number(value(shapeUri, ANNOTATION.version) ?? 1),
    forkedFrom: text(ANNOTATION.forkedFrom),
    manifest: {
      version: typeof notes.manifestVersion === 'string' ? notes.manifestVersion : '1',
      entities: { [name]: entity },
    },
  };
}

/** A link's identity for comparison, literal targets decoded — see `keyOf` in the workflow port. */
export function linkKey(link: LinkLike): string {
  let target = link.target;
  if (target.startsWith('literal:')) {
    try {
      target = decodeURIComponent(target);
    } catch {
      // Not percent-encoded after all; compare as stored.
    }
  }
  return `${link.source}\u0000${link.predicate ?? ''}\u0000${target}`;
}

/**
 * Whether a stored shape says nothing a save from WE would lose.
 *
 * The structure is each side's shape as the SDK reads one back from its links (`fromLinks` then
 * `toJSON`), so a field the executor fills in by default on one side and the SDK leaves out on the
 * other is not a difference. Fields are matched by name and path, not by position: an executor lists
 * them in its own order. A native `sh:in` or `sh:node` that the parser drops — empty, malformed,
 * duplicated — is still a constraint, so where the stored links carry one it is checked on those
 * links as well. The field nodes come from the shape, since the stored links may be only the
 * annotations beside it.
 *
 * Equality, not a subset. A stored value set that is only part of the rebuilt one is a narrowing a
 * save would widen, and `in: []` accepts nothing — it is not an absent constraint. The one
 * allowance is a WE shape whose parent annotation is already there and whose native `sh:node` was
 * never written. Adding that link loses nothing. A missing
 * `ad4m://abstract`, or any other predicate the rebuild does not write is not that allowance. The
 * adoption rule is written from the manifest, and the `auto_accept` link it replaced is removed by a
 * save: neither is a difference.
 *
 * `stored.links` are what the dataset holds on the shape's nodes: the annotations, and the shape's
 * own links where the backend keeps them in the graph. `rebuilt.links` are the annotations a save
 * would write beside `rebuilt.shape`.
 */
export function sameShape(stored: HeldShape, rebuilt: HeldShape): boolean {
  const written = [...(rebuilt.shape.toLinks() as LinkLike[]), ...rebuilt.links];
  // A predicate the SDK does not read is invisible to the structure, so a constraint it has no field
  // for would pass it. Any node and predicate a rebuild does not write is one saving drops.
  // The customized-hints marker is the host's own write beside the shape (`writeInterpretationHints`); a save keeps it.
  const kept = stored.links.filter((link) => !isReplacedOnSave(link) && link.predicate !== HINTS_CUSTOMIZED_PREDICATE);
  if (kept.some((link) => !writtenPredicate(written, link))) return false;
  const storedNotes = new Set(kept.filter(isAnnotation).map(linkKey));
  const rebuiltNotes = new Set(written.filter((link) => isAnnotation(link) && !isReplacedOnSave(link)).map(linkKey));
  if (![...storedNotes].every((key) => rebuiltNotes.has(key))) return false;
  return structuresMatch(stored, { shape: rebuilt.shape, links: written });
}

function writtenPredicate(links: readonly LinkLike[], link: LinkLike): boolean {
  const key = `${link.source}\u0000${link.predicate ?? ''}`;
  return links.some((other) => `${other.source}\u0000${other.predicate ?? ''}` === key);
}

interface ShapeJson {
  parent_shapes?: string[];
  abstract?: boolean;
  properties?: RawProperty[];
  [key: string]: unknown;
}

/** A shape as the SDK reads one back from its links: what both sides of a comparison are put through. */
function asShape(shape: SHACLShape): ShapeJson {
  return SHACLShape.fromLinks(shape.toLinks(), shape.nodeShapeUri).toJSON();
}

function structuresMatch(storedHeld: HeldShape, rebuiltHeld: HeldShape): boolean {
  const stored = asShape(storedHeld.shape);
  const rebuilt = asShape(rebuiltHeld.shape);
  if ((stored.abstract === true) !== (rebuilt.abstract === true)) return false;
  if (!parentsMatch(storedHeld, rebuiltHeld, stored.parent_shapes, rebuilt.parent_shapes)) return false;
  if (!propertiesMatch(storedHeld, rebuiltHeld, stored.properties ?? [], rebuilt.properties ?? [])) return false;
  const { properties: _sp, parent_shapes: _spa, abstract: _sa, ...storedRest } = stored;
  const { properties: _rp, parent_shapes: _rpa, abstract: _ra, ...rebuiltRest } = rebuilt;
  return deepEqual(storedRest, rebuiltRest);
}

/** Set equality of parent URIs. A missing `sh:node` is the legacy allowance, and only beside the same parent annotation. */
function parentsMatch(
  stored: HeldShape,
  rebuilt: HeldShape,
  storedParents: string[] | undefined,
  rebuiltParents: string[] | undefined,
): boolean {
  const storedSet = [...new Set(storedParents ?? [])].sort();
  const rebuiltSet = [...new Set(rebuiltParents ?? [])].sort();
  if (storedSet.length === rebuiltSet.length && storedSet.every((uri, i) => uri === rebuiltSet[i])) return true;
  const shapeUri = stored.shape.nodeShapeUri;
  const raw = stored.links.filter((link) => link.source === shapeUri && link.predicate === SH_NODE);
  if (raw.length !== 0 || storedSet.length !== 0 || rebuiltSet.length === 0) return false;
  return samePresentAnnotation(stored.links, rebuilt.links, ANNOTATION.extends, shapeUri);
}

function propertiesMatch(
  storedHeld: HeldShape,
  rebuiltHeld: HeldShape,
  storedProps: RawProperty[],
  rebuiltProps: RawProperty[],
): boolean {
  const index = (props: RawProperty[]) => {
    const map = new Map<string, RawProperty>();
    for (const prop of props) {
      if (!prop.name || !prop.path) return undefined;
      const key = `${prop.name}\u0000${prop.path}`;
      if (map.has(key)) return undefined;
      map.set(key, prop);
    }
    return map;
  };
  const stored = index(storedProps);
  const rebuilt = index(rebuiltProps);
  if (!stored || !rebuilt || stored.size !== rebuilt.size) return false;
  const nodes = nodesOf(storedHeld.shape.toLinks()).fields;
  for (const [key, storedProp] of stored) {
    const rebuiltProp = rebuilt.get(key);
    if (!rebuiltProp) return false;
    const node = nodes.get(storedProp.name ?? '');
    if (!inMatch(storedHeld.links, node, storedProp.in, rebuiltProp.in)) return false;
    const { in: _si, ...storedRest } = storedProp;
    const { in: _ri, ...rebuiltRest } = rebuiltProp;
    if (!deepEqual(storedRest, rebuiltRest)) return false;
  }
  return true;
}

/**
 * The allowed values are the same set. Order does not matter, and two copies of one unlabelled
 * value accept the same writes as one. A label, or any other field on the entry, is compared on
 * its own: equal values do not allow a save to drop it.
 * One malformed or repeated `sh:in` link is not "no constraint", and a missing one is not the same
 * as one listing values: the shape is where options are kept.
 */
function inMatch(
  storedLinks: readonly LinkLike[],
  node: string | undefined,
  storedIn: unknown,
  rebuiltIn: unknown,
): boolean {
  const raw = node ? storedLinks.filter((link) => link.source === node && link.predicate === SH_IN) : [];
  if (raw.length > 1) return false;
  if (raw.length === 1 && !arrayTarget(raw[0].target)) return false;
  const storedSet = normalizeEnum(storedIn);
  const rebuiltSet = normalizeEnum(rebuiltIn);
  if (storedSet === 'bad' || rebuiltSet === 'bad') return false;
  if (storedSet === undefined && rebuiltSet === undefined) return true;
  if (storedSet === undefined || rebuiltSet === undefined) return false;
  return storedSet.values === rebuiltSet.values && storedSet.fields === rebuiltSet.fields;
}

function arrayTarget(target: string): boolean {
  if (!target.startsWith('literal:string:')) return false;
  try {
    return Array.isArray(JSON.parse(target.slice('literal:string:'.length)));
  } catch {
    return false;
  }
}

/**
 * Both sides carry this annotation on `source`, and carry the same one.
 * Another node's copy of the predicate does not count. Both absent does not count.
 */
function samePresentAnnotation(
  stored: readonly LinkLike[],
  rebuilt: readonly LinkLike[],
  predicate: string,
  source: string,
): boolean {
  const keys = (links: readonly LinkLike[]) =>
    links
      .filter((link) => link.predicate === predicate && link.source === source)
      .map(linkKey)
      .sort();
  const a = keys(stored);
  const b = keys(rebuilt);
  return a.length > 0 && a.length === b.length && a.every((key, i) => key === b[i]);
}

/**
 * A supported `sh:in` entry as the scalar text AD4M compares, plus any field that is not that value.
 * Bare strings and finite numbers count. So does `{ value }` of either. Anything else is not a value
 * this manifest can store.
 */
export function scalarText(entry: unknown): { text: string; fields: string } | undefined {
  if (typeof entry === 'string') return { text: entry, fields: '' };
  if (typeof entry === 'number' && Number.isFinite(entry)) return { text: String(entry), fields: '' };
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return undefined;
  const record = entry as Record<string, unknown>;
  if (!('value' in record)) return undefined;
  const { value, ...rest } = record;
  let text: string | undefined;
  if (typeof value === 'string') text = value;
  else if (typeof value === 'number' && Number.isFinite(value)) text = String(value);
  if (text === undefined) return undefined;
  const fields = Object.keys(rest).filter((key) => rest[key] !== undefined);
  if (fields.length === 0) return { text, fields: '' };
  return { text, fields: stable(Object.fromEntries(fields.map((key) => [key, rest[key]]))) };
}

/**
 * The value set, and the non-value fields hanging off each value.
 * `undefined` means no constraint. `'bad'` means an entry that is not a supported value.
 * Repeated unlabelled entries collapse. A label or an unknown field does not: it stays on that value.
 */
function normalizeEnum(value: unknown): { values: string; fields: string } | undefined | 'bad' {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return 'bad';
  const fieldsByValue = new Map<string, Set<string>>();
  for (const entry of value) {
    const scalar = scalarText(entry);
    if (!scalar) return 'bad';
    const held = fieldsByValue.get(scalar.text) ?? new Set<string>();
    held.add(scalar.fields);
    fieldsByValue.set(scalar.text, held);
  }
  const values = [...fieldsByValue.keys()].sort();
  return {
    values: values.join('\n'),
    fields: values
      .map((text) => `${JSON.stringify(text)}:${[...(fieldsByValue.get(text) ?? [])].sort().join('\u0000')}`)
      .join('\n'),
  };
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stable(item)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  if (a !== null && typeof a === 'object' && b !== null && typeof b === 'object') {
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of keys) {
      const av = left[key];
      const bv = right[key];
      if (av === undefined && bv === undefined) continue;
      if (av === undefined || bv === undefined || !deepEqual(av, bv)) return false;
    }
    return true;
  }
  return false;
}

/**
 * Structure worth comparing before an inherited field can be left out of the manifest.
 * A target class is not in this list: a child compiled without that class resolved omits it, and
 * a declared override is kept by its `sh:order` annotation rather than by this comparison.
 */
const STRUCTURE_KEYS = [
  'path',
  'datatype',
  'min_count',
  'max_count',
  'node_kind',
  'relation_kind',
  'collection',
  'ordering',
  'has_value',
  'identity',
  'resolve_language',
] as const;

function sameDeclaration(child: RawProperty, parent: RawProperty): boolean {
  for (const key of STRUCTURE_KEYS) {
    if ((child[key] ?? null) !== (parent[key] ?? null)) return false;
  }
  const childSet = normalizeEnum(child.in);
  const parentSet = normalizeEnum(parent.in);
  if (childSet === 'bad' || parentSet === 'bad') return false;
  if (childSet === undefined || parentSet === undefined) return childSet === parentSet;
  return childSet.values === parentSet.values && childSet.fields === parentSet.fields;
}

/**
 * Options a manifest can store for a native `sh:in`.
 * A bare string, a bare finite number, and `{ value }` of either all count. The same routine feeds the
 * comparison, so a value recovered here is a value the equality check accepts.
 * An exact numeric text on a number property comes back as a number (`"2"` → `2`). `"2.0"` stays
 * text, because turning it into `2` would make the next write emit a different value. Labels are
 * not part of the manifest value; the lossless check keeps the shape read-only while they are there.
 */
function recoverOptions(inn: unknown, type: string): (string | number)[] | undefined {
  if (!Array.isArray(inn) || inn.length === 0) return undefined;
  const options: (string | number)[] = [];
  const seen = new Set<string>();
  for (const entry of inn) {
    const scalar = scalarText(entry);
    if (!scalar) return undefined;
    if (seen.has(scalar.text)) continue;
    seen.add(scalar.text);
    if (type === 'number') {
      const numeric = Number(scalar.text);
      options.push(
        scalar.text.trim() === scalar.text && Number.isFinite(numeric) && String(numeric) === scalar.text
          ? numeric
          : scalar.text,
      );
    } else {
      options.push(scalar.text);
    }
  }
  return options;
}
