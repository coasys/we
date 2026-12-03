/**
 * What the SPARQL reader knows about one entity class: its class IRI and how each field is stored.
 *
 * The shape comes from the model class, which is the same source as the SHACL shape in the
 * perspective. So the class IRI is the IRI that ADAM's type index holds.
 */
import { type Ad4mModel, fileToDataUri } from '@coasys/ad4m';
import { getEntityForDataset, getEntityNameByTargetClass, getEntityTargetClass } from '@we/entities';
import { CORE_MANIFEST, WE_NODE_RELATIONS } from '@we/entities/manifest';

import { toAd4mPredicate } from './containment';
import { jsonFieldsOf } from './jsonValues';
import { refuse } from './sparqlText';

export type ModelClass = typeof Ad4mModel;

export interface ReadField {
  name: string;
  /** The link predicate, as ADAM stores it. Empty for a field that only a getter fills. */
  predicate: string;
  relation: boolean;
  /** Holds a list. */
  collection: boolean;
  /** Read from the other end: `value --predicate--> instance`. */
  reverse: boolean;
  /** The class marker, which each instance has. */
  flag: boolean;
  /** ADAM keeps the winning value of this field in the current-value graph. */
  current: boolean;
  /** Stored as an `rdf:JSON` literal. */
  json: boolean;
  /** The list has a stored order (`ad4m://collection_order`). */
  ordered: boolean;
  /** The members can be of more than one class. */
  polymorphic: boolean;
  /** The class that the relation declares. Members that are not of this class are not read. */
  target?: () => ReadShape;
  /** The language that holds the content. The link target is the address of the content. */
  resolveLanguage?: string;
  /** The field has a transform that the reader cannot evaluate. A read of it is refused. */
  transformed?: boolean;
  /** A list of plain values, not of instances. */
  scalar?: boolean;
  /** SPARQL that computes the value, with `<Base>` for the instance. */
  getter?: string;
}

export interface ReadShape {
  /** The name that WE knows the entity by. */
  name: string;
  classIri: string;
  model: ModelClass;
  abstract: boolean;
  /** The number of classes that this class extends. */
  depth: number;
  /** The number of fields that an instance must have. */
  required: number;
  flag?: { predicate: string; value: string };
  fields: ReadonlyMap<string, ReadField>;
  /**
   * Reverse relations that each WE node has, which this class does not declare. A record of another
   * app has the links but not the declaration. See `reverseReadsOf` below.
   */
  undeclared: ReadonlyMap<string, ReadField>;
}

interface PropertyMeta {
  predicate?: string;
  required?: boolean;
  initial?: string;
  flag?: boolean;
  resolveLanguage?: string;
  transform?: unknown;
  getter?: string;
}

interface RelationMeta {
  predicate?: string;
  direction?: 'forward' | 'reverse';
  kind?: 'hasMany' | 'hasOne' | 'belongsToOne' | 'belongsToMany';
  maxCount?: number;
  target?: () => ModelClass;
  ordering?: unknown;
  getter?: string;
  where?: unknown;
  filter?: unknown;
  polymorphic?: boolean;
  datatype?: string;
}

// The reader gives file data as a data URI, which is what `fileToDataUri` does.
const isUnknownTransform = (transform: unknown): boolean =>
  transform !== undefined && JSON.stringify(transform) !== JSON.stringify(fileToDataUri);

const isAbsolute = (predicate: string): boolean => /^[a-z][a-z0-9+.-]*:/i.test(predicate);

// ── Reverse relations that a class does not declare ──────────────────────────────────────────────

/** A reverse relation of each WE node, and an entity that owns its forward half. */
export interface ReverseRead {
  /** The relation: `extractedFrom`. */
  relation: string;
  /** An entity that owns the forward link: `CollectionBlock`. */
  holder: string;
  /** The link predicate, as ADAM stores it. */
  predicate: string;
}

/**
 * The reverse relations that each node has and that can be read from their forward side, from the
 * manifest. Only those whose forward half belongs to particular entities: `respondsTo` reads
 * `responses`, which each node has, so there is no class to name as its holder.
 */
export function reverseReadsOf(
  manifest: { entities: Record<string, { relations?: Record<string, { predicate?: string }> }> } = CORE_MANIFEST,
  base: Record<string, { predicate?: string; reverseOf?: string }> = WE_NODE_RELATIONS,
): ReverseRead[] {
  const reads: ReverseRead[] = [];
  for (const [relation, spec] of Object.entries(base)) {
    if (!spec.reverseOf || !spec.predicate || spec.reverseOf in base) continue;
    for (const [holder, entity] of Object.entries(manifest.entities)) {
      if (entity.relations?.[spec.reverseOf]?.predicate !== spec.predicate) continue;
      reads.push({ relation, holder, predicate: toAd4mPredicate(spec.predicate) });
    }
  }
  return reads;
}

const UNDECLARED = reverseReadsOf();

function undeclaredFields(declared: ReadonlyMap<string, ReadField>): Map<string, ReadField> {
  const out = new Map<string, ReadField>();
  for (const { relation, predicate } of UNDECLARED) {
    if (declared.has(relation)) continue;
    out.set(relation, {
      name: relation,
      predicate,
      relation: true,
      collection: false,
      reverse: true,
      flag: false,
      current: false,
      json: false,
      ordered: false,
      polymorphic: true,
    });
  }
  return out;
}

/** The entities that can hold the forward half of an undeclared reverse relation. */
export const holdersOf = (relation: string): string[] =>
  UNDECLARED.filter((read) => read.relation === relation).map((read) => read.holder);

// ── Shapes ───────────────────────────────────────────────────────────────────────────────────────

const shapes = new WeakMap<ModelClass, ReadShape>();

/** The shape of a model class. `name` is the name that WE knows it by. */
export function shapeOfModel(model: ModelClass, name: string): ReadShape {
  const known = shapes.get(model);
  if (known) return known;

  const meta = model.getModelMetadata() as unknown as {
    className: string;
    properties: Record<string, PropertyMeta>;
    relations: Record<string, RelationMeta>;
  };
  const shacl = (
    model as unknown as {
      generateSHACL: () => {
        shape: { properties?: Array<{ name?: string; getter?: string }>; parentShapes?: unknown[] };
      };
    }
  ).generateSHACL().shape;
  const classIri = getEntityTargetClass(model as never) ?? refuse(`${name} has no target class`);
  const json = jsonFieldsOf(meta.className);
  const generated = (field: string) => shacl.properties?.find((p) => p.name === field)?.getter;

  // The predicates that a list reads. A single value of such a predicate has no current-value rule.
  const manyPredicates = new Set(
    Object.values(meta.relations)
      .filter((r) => r.kind === 'hasMany' || r.kind === 'belongsToMany')
      .map((r) => toAd4mPredicate(r.predicate ?? '')),
  );

  const fields = new Map<string, ReadField>();
  for (const [field, relation] of Object.entries(meta.relations)) {
    const predicate = toAd4mPredicate(relation.predicate ?? '');
    const collection = relation.kind === 'hasMany' || relation.kind === 'belongsToMany';
    const reverse = relation.direction === 'reverse';
    const getter = relation.getter ?? (relation.where || relation.filter ? generated(field) : undefined);
    if (!getter && (relation.where || relation.filter)) refuse(`${name}.${field} is filtered and has no getter`);
    const target = relation.target;
    fields.set(field, {
      name: field,
      predicate,
      relation: true,
      collection,
      reverse,
      flag: false,
      current: !collection && !reverse && isAbsolute(predicate) && !manyPredicates.has(predicate),
      json: false,
      ordered: Boolean(relation.ordering),
      polymorphic: relation.polymorphic === true || !target,
      ...(target ? { target: () => shapeOfClass(target()) } : {}),
      ...(relation.datatype ? { scalar: true } : {}),
      ...(getter ? { getter } : {}),
    });
  }

  let flag: ReadShape['flag'];
  let required = 0;
  for (const [field, property] of Object.entries(meta.properties)) {
    if (fields.has(field)) continue;
    const predicate = toAd4mPredicate(property.predicate ?? '');
    if (property.required) required += 1;
    if (property.flag && property.initial) flag = { predicate, value: property.initial };
    fields.set(field, {
      name: field,
      predicate,
      relation: false,
      collection: false,
      reverse: false,
      flag: property.flag === true,
      current: property.flag !== true && !property.getter && isAbsolute(predicate) && !manyPredicates.has(predicate),
      json: json.has(field),
      ordered: false,
      polymorphic: false,
      ...(property.resolveLanguage ? { resolveLanguage: property.resolveLanguage } : {}),
      ...(isUnknownTransform(property.transform) ? { transformed: true } : {}),
      ...(property.getter ? { getter: property.getter } : {}),
    });
  }

  const shape: ReadShape = {
    name,
    classIri,
    model,
    abstract: CORE_MANIFEST.entities[name]?.abstract === true,
    depth: shacl.parentShapes?.length ?? 0,
    required,
    ...(flag ? { flag } : {}),
    fields,
    undeclared: undeclaredFields(fields),
  };
  shapes.set(model, shape);
  return shape;
}

/** The shape of a class that a relation names as its target. */
function shapeOfClass(model: ModelClass): ReadShape {
  return shapeOfModel(model, model.getModelMetadata().className);
}

/** The shape of the entity called `name` in `dataset`, or nothing when no class has the name. */
export function shapeOfEntity(name: string, dataset: unknown): ReadShape | undefined {
  const model = getEntityForDataset(name, dataset) as unknown as ModelClass | undefined;
  return model ? shapeOfModel(model, name) : undefined;
}

/** The shape of the registered class that the type index names by `classIri`. */
export function shapeOfIri(classIri: string, dataset: unknown): ReadShape | undefined {
  const name = getEntityNameByTargetClass(classIri, dataset);
  return name ? shapeOfEntity(name, dataset) : undefined;
}

/** A field of a shape, whether the class declares it or each WE node has it. */
export const fieldOfShape = (shape: ReadShape, name: string): ReadField | undefined =>
  shape.fields.get(name) ?? shape.undeclared.get(name);
