/**
 * The Records spec's RDF reading (`docs/spec/records/rdf.md`): the terms it uses, and the graph a
 * record type or a record denotes, as canonical N-Quads.
 *
 * The encoder here is the reading itself, over a manifest: what the record vectors
 * (`conformance/vectors/records/rdf.json`) are made from. A binding that stores RDF reads what it
 * stored back into this graph, and is held to the vectors by its own test (the graph backend's is
 * `standardReading.ts`).
 *
 * The `rec:` namespace is provisional, as the spec says: a placeholder until the family's shared
 * namespace is decided, when every IRI here moves with it.
 */
import { type EntityManifest, type EntitySchema, type PropertySchema } from './manifest';
import { classIri, fieldIri, type IriOptions } from './recordIris';

/** `rec:` — the records vocabulary. */
export const RECORDS_NAMESPACE = 'https://we.example/ns/records#';

/** The `rec:` terms a record type's reading uses. */
export const REC = {
  /** `T rec:appendOnly true`: an append-only type. */
  appendOnly: `${RECORDS_NAMESPACE}appendOnly`,
  /** One JSON value on a type's or a field's shape: what other specs say about it. */
  annotations: `${RECORDS_NAMESPACE}annotations`,
  /** On a reverse relation's shape: the name of the relation on its target it reads backwards. */
  reverseOf: `${RECORDS_NAMESPACE}reverseOf`,
  /** On a relation's shape: whether each member is read as its own type. */
  polymorphic: `${RECORDS_NAMESPACE}polymorphic`,
  /** On a relation's shape: the members are a sequence. */
  ordered: `${RECORDS_NAMESPACE}ordered`,
  /** What every containment predicate is a sub-property of: the members are the record's parts. */
  part: `${RECORDS_NAMESPACE}part`,
  /** An ordered relation's sequence node, and its two statements. */
  sequence: `${RECORDS_NAMESPACE}sequence`,
  of: `${RECORDS_NAMESPACE}of`,
  members: `${RECORDS_NAMESPACE}members`,
} as const;

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const RDFS = 'http://www.w3.org/2000/01/rdf-schema#';
const SH = 'http://www.w3.org/ns/shacl#';
const XSD = 'http://www.w3.org/2001/XMLSchema#';
const DASH = 'http://datashapes.org/dash#';
const DCT = 'http://purl.org/dc/terms/';

/** The IRIs of the terms the reading writes, by their usual prefixed names. */
export const TERM = {
  rdfType: `${RDF}type`,
  rdfFirst: `${RDF}first`,
  rdfRest: `${RDF}rest`,
  rdfNil: `${RDF}nil`,
  rdfJson: `${RDF}JSON`,
  rdfsClass: `${RDFS}Class`,
  rdfsComment: `${RDFS}comment`,
  rdfsSubClassOf: `${RDFS}subClassOf`,
  rdfsSubPropertyOf: `${RDFS}subPropertyOf`,
  shNodeShape: `${SH}NodeShape`,
  shNode: `${SH}node`,
  shProperty: `${SH}property`,
  shPath: `${SH}path`,
  shInversePath: `${SH}inversePath`,
  shDatatype: `${SH}datatype`,
  shNodeKind: `${SH}nodeKind`,
  shIRI: `${SH}IRI`,
  shClass: `${SH}class`,
  shMinCount: `${SH}minCount`,
  shMaxCount: `${SH}maxCount`,
  shDefaultValue: `${SH}defaultValue`,
  shIn: `${SH}in`,
  shOrder: `${SH}order`,
  dashAbstract: `${DASH}abstract`,
  dctCreator: `${DCT}creator`,
  dctCreated: `${DCT}created`,
  dctModified: `${DCT}modified`,
  xsdString: `${XSD}string`,
  xsdDouble: `${XSD}double`,
  xsdInteger: `${XSD}integer`,
  xsdBoolean: `${XSD}boolean`,
  xsdDateTime: `${XSD}dateTime`,
} as const;

// ─── Terms and canonical N-Quads ──────────────────────────────────────────────

/** An RDF term: an IRI, a blank node, or a literal with its datatype. */
export type Term = { iri: string } | { blank: string } | { literal: string; datatype: string };

export type Triple = readonly [Term, Term, Term];

export const iri = (value: string): Term => ({ iri: value });
export const blank = (label: string): Term => ({ blank: label });
export const literal = (value: string, datatype: string = TERM.xsdString): Term => ({ literal: value, datatype });

/** `xsd:double` in its canonical form: `1.0E0`, `2.5E-1`. */
export function canonicalDouble(n: number): string {
  if (n === 0) return Object.is(n, -0) ? '-0.0E0' : '0.0E0';
  if (!Number.isFinite(n)) return Number.isNaN(n) ? 'NaN' : n > 0 ? 'INF' : '-INF';
  const [mantissa, exponent] = n.toExponential().split('e');
  return `${mantissa.includes('.') ? mantissa : `${mantissa}.0`}E${Number(exponent)}`;
}

/** JSON with its object keys in order: RFC 8785 for the strings, numbers and nesting a manifest holds. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const escapeString = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r');

function termText(term: Term): string {
  if ('iri' in term) return `<${term.iri}>`;
  if ('blank' in term) return `_:${term.blank}`;
  const text = `"${escapeString(term.literal)}"`;
  return term.datatype === TERM.xsdString ? text : `${text}^^<${term.datatype}>`;
}

/**
 * Canonical N-Quads for a graph: one line per distinct triple, in the default graph, sorted by code
 * point. Blank nodes are labelled by what they belong to (`_:title` is the shape of the field
 * `title`), so two encoders of one reading write the same labels without canonicalising.
 */
export function toNQuads(triples: readonly Triple[]): string[] {
  const lines = new Set(triples.map(([s, p, o]) => `${termText(s)} ${termText(p)} ${termText(o)} .`));
  return [...lines].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** An RDF list of `items`, its nodes labelled `<label>_0`, `<label>_1`, …: the head, and the triples. */
export function rdfList(label: string, items: readonly Term[]): { head: Term; triples: Triple[] } {
  if (items.length === 0) return { head: iri(TERM.rdfNil), triples: [] };
  const triples: Triple[] = [];
  items.forEach((item, i) => {
    const node = blank(`${label}_${i}`);
    triples.push([node, iri(TERM.rdfFirst), item]);
    triples.push([node, iri(TERM.rdfRest), i === items.length - 1 ? iri(TERM.rdfNil) : blank(`${label}_${i + 1}`)]);
  });
  return { head: blank(`${label}_0`), triples };
}

// ─── What the reading says beyond the spec's own keys ─────────────────────────

/** A type's keys the Records spec defines a statement for; every other key is an annotation. */
const TYPE_KEYS = new Set(['properties', 'relations', 'description', 'namespace', 'extends', 'abstract', 'appendOnly']);
const PROPERTY_KEYS = new Set(['type', 'required', 'default', 'options', 'predicate', 'format', 'description']);
const RELATION_KEYS = new Set([
  'target',
  'cardinality',
  'ordered',
  'reverseOf',
  'containment',
  'polymorphic',
  'predicate',
  'description',
]);

/** A property's options as `sh:in`: a closed, non-empty list. A vocabulary's are only its floor. */
export const closedOptions = (spec: PropertySchema): (string | number)[] | undefined =>
  spec.vocabulary === undefined && spec.options !== undefined && spec.options.length > 0 ? spec.options : undefined;

/**
 * What a WE manifest says about a type beyond the Records spec's keys, as its `rec:annotations`:
 * a card's display, extraction, blockness, `typed: false`, the interpretation hint. A manifest has no
 * `annotations` object of its own yet, so these keys are its annotations.
 */
export function typeAnnotations(entity: EntitySchema): Record<string, unknown> {
  return Object.fromEntries(Object.entries(entity).filter(([key, v]) => !TYPE_KEYS.has(key) && v !== undefined));
}

/** A property's keys beyond the spec's, and options that are not a closed `sh:in`. */
export function propertyAnnotations(spec: PropertySchema): Record<string, unknown> {
  const notes = Object.fromEntries(
    Object.entries(spec).filter(([key, v]) => !PROPERTY_KEYS.has(key) && v !== undefined),
  );
  if (spec.options !== undefined && closedOptions(spec) === undefined) notes.options = spec.options;
  return notes;
}

/** A relation's keys beyond the spec's. */
export function relationAnnotations(spec: EntitySchema['relations'][string]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(spec).filter(([key, v]) => !RELATION_KEYS.has(key) && v !== undefined));
}

// ─── Values ───────────────────────────────────────────────────────────────────

/** A property's value as the literal (or, for a file, the IRI) the reading gives it. */
export function valueTerm(spec: PropertySchema, value: unknown): Term {
  if (spec.format === 'file') return iri(String(value));
  switch (spec.type) {
    case 'number':
      return literal(canonicalDouble(Number(value)), TERM.xsdDouble);
    case 'boolean':
      return literal(String(value === true || value === 'true'), TERM.xsdBoolean);
    case 'datetime':
      return literal(String(value), TERM.xsdDateTime);
    case 'json':
      return literal(canonicalJson(value), TERM.rdfJson);
    default:
      return literal(String(value));
  }
}

/** A property's `sh:datatype`: the literal datatype its values are read as. */
export const propertyDatatype = (spec: PropertySchema): string =>
  spec.type === 'number'
    ? TERM.xsdDouble
    : spec.type === 'boolean'
      ? TERM.xsdBoolean
      : spec.type === 'datetime'
        ? TERM.xsdDateTime
        : spec.type === 'json'
          ? TERM.rdfJson
          : TERM.xsdString;

// ─── A record type ────────────────────────────────────────────────────────────

/**
 * The graph record type `typeName` of `manifest` denotes: its class and node shape, and one property
 * shape for each field it declares (an inherited field's shape is its own type's, reached by
 * `sh:node`). See the spec's "A record type".
 */
export function recordTypeTriples(manifest: EntityManifest, typeName: string, opts: IriOptions): Triple[] {
  const entity = manifest.entities[typeName];
  if (!entity) throw new Error(`records: "${typeName}" is not declared in this manifest`);
  const T = iri(classIri(manifest, typeName, opts));
  const out: Triple[] = [
    [T, iri(TERM.rdfType), iri(TERM.rdfsClass)],
    [T, iri(TERM.rdfType), iri(TERM.shNodeShape)],
  ];
  if (entity.description !== undefined) out.push([T, iri(TERM.rdfsComment), literal(entity.description)]);
  if (entity.extends) {
    const parentIri = classIri(
      manifest.entities[entity.extends] ? manifest : (opts.external?.(entity.extends)?.manifest ?? manifest),
      entity.extends,
      manifest.entities[entity.extends]
        ? opts
        : { ...opts, fallback: opts.external?.(entity.extends)?.fallback ?? opts.fallback },
    );
    out.push([T, iri(TERM.rdfsSubClassOf), iri(parentIri)], [T, iri(TERM.shNode), iri(parentIri)]);
  }
  if (entity.abstract === true) out.push([T, iri(TERM.dashAbstract), literal('true', TERM.xsdBoolean)]);
  if (entity.appendOnly === true) out.push([T, iri(REC.appendOnly), literal('true', TERM.xsdBoolean)]);
  annotate(out, T, typeAnnotations(entity));

  const fields = [...Object.keys(entity.properties), ...Object.keys(entity.relations)];
  fields.forEach((field, position) => {
    const shape = blank(field);
    out.push([T, iri(TERM.shProperty), shape]);
    out.push([shape, iri(TERM.shOrder), literal(String(position), TERM.xsdInteger)]);
    const property = entity.properties[field];
    if (property) {
      out.push([shape, iri(TERM.shPath), iri(fieldIri(manifest, typeName, field, opts)!)]);
      if (property.format === 'file') out.push([shape, iri(TERM.shNodeKind), iri(TERM.shIRI)]);
      else out.push([shape, iri(TERM.shDatatype), iri(propertyDatatype(property))]);
      out.push([shape, iri(TERM.shMaxCount), literal('1', TERM.xsdInteger)]);
      if (property.required) out.push([shape, iri(TERM.shMinCount), literal('1', TERM.xsdInteger)]);
      if (property.default !== undefined && property.default !== null)
        out.push([shape, iri(TERM.shDefaultValue), valueTerm(property, property.default)]);
      const options = closedOptions(property);
      if (options) {
        const list = rdfList(
          `${field}_in`,
          options.map((option) => valueTerm(property, option)),
        );
        out.push([shape, iri(TERM.shIn), list.head], ...list.triples);
      }
      annotate(out, shape, propertyAnnotations(property));
      return;
    }
    const relation = entity.relations[field];
    const p = iri(fieldIri(manifest, typeName, field, opts)!);
    if (relation.reverseOf !== undefined) {
      const path = blank(`${field}_path`);
      out.push([shape, iri(TERM.shPath), path], [path, iri(TERM.shInversePath), p]);
      out.push([shape, iri(REC.reverseOf), literal(relation.reverseOf)]);
    } else {
      out.push([shape, iri(TERM.shPath), p]);
    }
    out.push([shape, iri(TERM.shNodeKind), iri(TERM.shIRI)]);
    if (relation.target) {
      const targetIri = manifest.entities[relation.target]
        ? classIri(manifest, relation.target, opts)
        : (() => {
            const ext = opts.external?.(relation.target);
            return ext ? classIri(ext.manifest, relation.target, { ...opts, fallback: ext.fallback }) : undefined;
          })();
      if (targetIri) out.push([shape, iri(TERM.shClass), iri(targetIri)]);
    }
    if (relation.cardinality === 'one') out.push([shape, iri(TERM.shMaxCount), literal('1', TERM.xsdInteger)]);
    if (relation.ordered) out.push([shape, iri(REC.ordered), literal('true', TERM.xsdBoolean)]);
    if (relation.polymorphic !== undefined)
      out.push([shape, iri(REC.polymorphic), literal(String(relation.polymorphic), TERM.xsdBoolean)]);
    if (relation.containment && relation.reverseOf === undefined)
      out.push([p, iri(TERM.rdfsSubPropertyOf), iri(REC.part)]);
    annotate(out, shape, relationAnnotations(relation));
  });
  return out;
}

function annotate(out: Triple[], subject: Term, notes: Record<string, unknown>): void {
  if (Object.keys(notes).length) out.push([subject, iri(REC.annotations), literal(canonicalJson(notes), TERM.rdfJson)]);
}

// ─── A record ─────────────────────────────────────────────────────────────────

/** A record as the vectors write one: its type, metadata and field values, with ids as written. */
export interface RecordInput {
  id: string;
  type: string;
  author?: string;
  createdAt?: string;
  updatedAt?: string;
  /** By field name: a property's value, or a relation's member id (one) or ids (many). */
  values: Record<string, unknown>;
}

/** An id as an IRI: absolute as it stands, else read against the dataset's base IRI. */
export function recordIri(id: string, base: string): string {
  return /^[A-Za-z][A-Za-z0-9+.-]*:/.test(id) ? id : `${base}${id}`;
}

/**
 * The graph a record denotes (the spec's "A record"): its type, author and times, a triple per value
 * and per member, and an ordered relation's sequence. A cleared value (`''`, `null`, an empty list)
 * denotes nothing; a reverse relation denotes nothing of its own.
 */
export function recordTriples(manifest: EntityManifest, record: RecordInput, base: string, opts: IriOptions): Triple[] {
  const entity = manifest.entities[record.type];
  if (!entity) throw new Error(`records: "${record.type}" is not declared in this manifest`);
  const r = iri(recordIri(record.id, base));
  const out: Triple[] = [];
  if (entity.typed !== false) out.push([r, iri(TERM.rdfType), iri(classIri(manifest, record.type, opts))]);
  if (record.author) out.push([r, iri(TERM.dctCreator), iri(record.author)]);
  if (record.createdAt) out.push([r, iri(TERM.dctCreated), literal(record.createdAt, TERM.xsdDateTime)]);
  if (record.updatedAt) out.push([r, iri(TERM.dctModified), literal(record.updatedAt, TERM.xsdDateTime)]);

  const resolved = resolvedFields(manifest, record.type, opts);
  for (const [field, value] of Object.entries(record.values)) {
    const p = fieldIri(manifest, record.type, field, opts);
    if (!p) throw new Error(`records: "${record.type}" has no field "${field}"`);
    const property = resolved.properties[field];
    if (property) {
      if (value === '' || value === null || value === undefined) continue;
      out.push([r, iri(p), valueTerm(property, value)]);
      continue;
    }
    const relation = resolved.relations[field];
    if (!relation || relation.reverseOf !== undefined) continue;
    const members = (Array.isArray(value) ? value : value === null || value === '' ? [] : [value]).map((m) =>
      iri(recordIri(String(m), base)),
    );
    for (const m of members) out.push([r, iri(p), m]);
    if (relation.ordered && members.length) {
      const sequence = blank(`${field}_sequence`);
      const list = rdfList(`${field}_members`, members);
      out.push(
        [r, iri(REC.sequence), sequence],
        [sequence, iri(REC.of), iri(p)],
        [sequence, iri(REC.members), list.head],
        ...list.triples,
      );
    }
  }
  return out;
}

/** A type's fields with the ones it inherits, so a record's value is read by its field's declaration. */
function resolvedFields(
  manifest: EntityManifest,
  typeName: string,
  opts: IriOptions,
): Pick<EntitySchema, 'properties' | 'relations'> {
  const entity = manifest.entities[typeName] ?? opts.external?.(typeName)?.manifest.entities[typeName];
  if (!entity) return { properties: {}, relations: {} };
  const parent = entity.extends ? resolvedFields(manifest, entity.extends, opts) : { properties: {}, relations: {} };
  return {
    properties: { ...parent.properties, ...entity.properties },
    relations: { ...parent.relations, ...entity.relations },
  };
}
