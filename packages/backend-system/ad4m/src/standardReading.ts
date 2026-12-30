/**
 * A stored model read as the Records spec's RDF reading (`docs/spec/records/rdf.md`): the graph its
 * record type denotes, as the record vectors (`conformance/vectors/records/rdf.json`) pin it.
 *
 * What the executor and `shapeCodec.ts` store is that reading, with the departures the executor
 * makes and nothing else to translate:
 *
 * - A class's shape is a node of its own (`{Class}Shape`, named by `sh:targetClass`), and a
 *   relation's `sh:class` and a parent's `sh:node` name the target's *shape*. The reading names
 *   classes, so each `…Shape` is read as its class, and a statement stored on the shape node as one
 *   about the class.
 * - Property shapes are named nodes (`{Class}.{field}`); the reading's are blank nodes, labelled here
 *   by the field.
 * - `sh:in` is one JSON literal of `{ value }` entries, not an RDF list; a number is `xsd:decimal`; a
 *   date-time or JSON value is stored as a string and its declared type kept in the field's
 *   `rec:annotations`; a reverse relation is a plain path with a `belongsTo` kind; an ordered one is
 *   `ad4m://ordering`. Each is read as the reading's term.
 * - Containment is stored under `has_child`, which the dataset declares `rdfs:subPropertyOf
 *   rec:part` (`CONTAINMENT_DECLARATION`). It is read as the neutral containment IRI, the one the
 *   record IRI vectors name, and as containment only where that declaration is among the links.
 * - The adoption rule is stored as AD4M's `ad4m://adoption` link on the shape node, and is read as
 *   the reading's `adoption` annotation.
 * - What WE keeps for itself in `rec:annotations` to read a model back — its icon and manifest
 *   version, a relation's target by name, a value's declared type — is left out; what the executor
 *   keeps natively for a WE manifest key (an interpretation hint, identity, a data-URI read) is put
 *   in, as the reading's annotations.
 *
 * Only the fields this model declares are read (those with `sh:order`): an inherited field is its
 * own type's, reached by `sh:node`.
 */
import {
  blank,
  canonicalJson,
  CONTAINMENT_PREDICATE,
  iri,
  literal,
  propertyDatatype,
  type PropertySchema,
  rdfList,
  REC,
  TERM,
  type Term,
  type Triple,
  valueTerm,
} from '@we/backend-shared';

import { AD4M_CONTAINMENT_PREDICATE } from './containment';
import { RDF_TYPE } from './iris';
import {
  adoptionOf,
  decode,
  type HeldShape,
  inferredType,
  type LinkLike,
  nodesOf,
  type RawProperty,
  scalarText,
  SDK_FIELDS,
} from './shapeCodec';

const RDFS_SUB_PROPERTY_OF = 'http://www.w3.org/2000/01/rdf-schema#subPropertyOf';

/**
 * The statements read, by the reading's own terms — not by the codec's names for them, so a codec
 * that drifted from the reading's terms fails the vectors rather than being read by its own drift.
 */
const READ = {
  description: TERM.rdfsComment,
  extends: TERM.rdfsSubClassOf,
  abstract: TERM.dashAbstract,
  appendOnly: REC.appendOnly,
  annotations: REC.annotations,
  order: TERM.shOrder,
  default: TERM.shDefaultValue,
  reverseOf: REC.reverseOf,
  polymorphic: REC.polymorphic,
} as const;

/** A class's IRI from its shape's: the executor names a shape `{Class}Shape`. */
const classOfShape = (shapeUri: string) => (shapeUri.endsWith('Shape') ? shapeUri.slice(0, -'Shape'.length) : shapeUri);

/** WE's own bookkeeping in a node's annotations, which the reading leaves out. */
const NODE_BOOKKEEPING = new Set(['icon', 'manifestVersion']);
const FIELD_BOOKKEEPING = new Set(['type', 'target', 'containmentPredicate']);

/**
 * The graph a stored model's record type denotes: `held.shape` as `shapes()` returns it, and the links
 * on its nodes — annotations, and the containment declaration where the dataset holds it.
 */
export function standardTypeTriples({ shape, links }: HeldShape): Triple[] {
  const own = shape.toLinks() as LinkLike[];
  const all = [...own, ...links];
  const { shapeUri, fields } = nodesOf(own);
  const at = (source: string | undefined, predicate: string) =>
    source ? all.find((l) => l.source === source && l.predicate === predicate)?.target : undefined;
  const value = (source: string | undefined, predicate: string) => {
    const target = at(source, predicate);
    return target === undefined ? undefined : decode(target);
  };
  const notesOn = (source: string | undefined, leaveOut: ReadonlySet<string>): Record<string, unknown> => {
    const held = value(source, READ.annotations);
    const notes = held !== null && typeof held === 'object' && !Array.isArray(held) ? held : {};
    return Object.fromEntries(Object.entries(notes).filter(([key]) => !leaveOut.has(key)));
  };
  const containmentDeclared = all.some(
    (l) => l.source === AD4M_CONTAINMENT_PREDICATE && l.predicate === RDFS_SUB_PROPERTY_OF && l.target === REC.part,
  );

  const json = shape.toJSON() as unknown as {
    target_class?: string;
    interpretation_hint?: string;
    properties: RawProperty[];
  };
  const T = iri(json.target_class ?? classOfShape(shapeUri));
  const out: Triple[] = [
    [T, iri(TERM.rdfType), iri(TERM.rdfsClass)],
    [T, iri(TERM.rdfType), iri(TERM.shNodeShape)],
  ];
  const comment = value(shapeUri, READ.description);
  if (typeof comment === 'string') out.push([T, iri(TERM.rdfsComment), literal(comment)]);
  const parent = at(shapeUri, READ.extends);
  if (parent) out.push([T, iri(TERM.rdfsSubClassOf), iri(parent)]);
  for (const uri of shape.parentShapes) out.push([T, iri(TERM.shNode), iri(classOfShape(uri))]);
  const abstract =
    value(shapeUri, READ.abstract) === true ||
    (value(shapeUri, READ.abstract) === undefined && shape.isAbstract === true);
  if (abstract) out.push([T, iri(TERM.dashAbstract), literal('true', TERM.xsdBoolean)]);
  if (value(shapeUri, READ.appendOnly) === true) out.push([T, iri(REC.appendOnly), literal('true', TERM.xsdBoolean)]);
  const typed = json.properties.some((p) => p.name === 'flag' && p.path === RDF_TYPE && p.has_value);
  // The adoption rule is AD4M's own link here, and the reading's `adoption` annotation (`ask` is no key).
  const adoption = adoptionOf(all, shapeUri);
  annotate(out, T, {
    ...notesOn(shapeUri, NODE_BOOKKEEPING),
    ...(adoption !== undefined ? { adoption } : {}),
    ...(json.interpretation_hint !== undefined ? { interpretationHint: json.interpretation_hint } : {}),
    ...(!typed && !abstract ? { typed: false } : {}),
  });

  // The fields this model declares carry their position; one inherited from its parent does not.
  const declared = json.properties.filter(
    (raw) => raw.name && !SDK_FIELDS.has(raw.name) && value(fields.get(raw.name), READ.order) !== undefined,
  );
  for (const raw of declared) {
    const field = raw.name!;
    const node = fields.get(field);
    const S = blank(field);
    out.push([T, iri(TERM.shProperty), S]);
    out.push([S, iri(TERM.shOrder), literal(String(value(node, READ.order)), TERM.xsdInteger)]);
    const isRelation = raw.node_kind === 'IRI' || Boolean(raw.relation_kind) || Boolean(raw.collection);
    if (isRelation) {
      readRelation(out, S, raw, field, {
        reverseOf: value(node, READ.reverseOf),
        polymorphic: value(node, READ.polymorphic),
        notes: notesOn(node, FIELD_BOOKKEEPING),
        containmentDeclared,
      });
      continue;
    }
    const notes = notesOn(node, new Set());
    const spec: PropertySchema = {
      type: (notes.type as PropertySchema['type'] | undefined) ?? inferredType(raw.datatype),
      ...(raw.resolve_language ? { format: 'file' as const } : {}),
    };
    out.push([S, iri(TERM.shPath), iri(raw.path)]);
    if (spec.format === 'file') out.push([S, iri(TERM.shNodeKind), iri(TERM.shIRI)]);
    else out.push([S, iri(TERM.shDatatype), iri(propertyDatatype(spec))]);
    if (raw.max_count !== undefined)
      out.push([S, iri(TERM.shMaxCount), literal(String(raw.max_count), TERM.xsdInteger)]);
    if ((raw.min_count ?? 0) >= 1) out.push([S, iri(TERM.shMinCount), literal(String(raw.min_count), TERM.xsdInteger)]);
    const fallback = value(node, READ.default);
    if (fallback !== undefined && fallback !== null) out.push([S, iri(TERM.shDefaultValue), valueTerm(spec, fallback)]);
    if (Array.isArray(raw.in) && raw.in.length > 0) {
      const items: Term[] = raw.in.map((entry) => {
        const text = scalarText(entry)?.text ?? String(entry);
        return valueTerm(spec, spec.type === 'number' ? Number(text) : text);
      });
      const list = rdfList(`${field}_in`, items);
      out.push([S, iri(TERM.shIn), list.head], ...list.triples);
    }
    annotate(out, S, {
      ...Object.fromEntries(Object.entries(notes).filter(([key]) => !FIELD_BOOKKEEPING.has(key))),
      ...(raw.interpretation_hint !== undefined ? { interpretationHint: raw.interpretation_hint } : {}),
      ...(raw.identity ? { identity: true } : {}),
      ...(raw.transform ? { readAs: 'dataUri' } : {}),
    });
  }
  return out;
}

function readRelation(
  out: Triple[],
  S: Term,
  raw: RawProperty,
  field: string,
  held: { reverseOf: unknown; polymorphic: unknown; notes: Record<string, unknown>; containmentDeclared: boolean },
): void {
  // Containment is stored under `has_child`; the IRI it stands for is the neutral one.
  const p = iri(raw.path === AD4M_CONTAINMENT_PREDICATE ? CONTAINMENT_PREDICATE : raw.path);
  const reverse = typeof held.reverseOf === 'string';
  if (reverse) {
    const path = blank(`${field}_path`);
    out.push([S, iri(TERM.shPath), path], [path, iri(TERM.shInversePath), p]);
    out.push([S, iri(REC.reverseOf), literal(held.reverseOf as string)]);
  } else {
    out.push([S, iri(TERM.shPath), p]);
  }
  out.push([S, iri(TERM.shNodeKind), iri(TERM.shIRI)]);
  if (raw.class) out.push([S, iri(TERM.shClass), iri(classOfShape(raw.class))]);
  if (raw.max_count !== undefined) out.push([S, iri(TERM.shMaxCount), literal(String(raw.max_count), TERM.xsdInteger)]);
  if (raw.ordering) out.push([S, iri(REC.ordered), literal('true', TERM.xsdBoolean)]);
  if (typeof held.polymorphic === 'boolean')
    out.push([S, iri(REC.polymorphic), literal(String(held.polymorphic), TERM.xsdBoolean)]);
  if (!reverse && raw.path === AD4M_CONTAINMENT_PREDICATE && held.containmentDeclared)
    out.push([p, iri(TERM.rdfsSubPropertyOf), iri(REC.part)]);
  annotate(out, S, {
    ...held.notes,
    ...(raw.interpretation_hint !== undefined ? { interpretationHint: raw.interpretation_hint } : {}),
  });
}

function annotate(out: Triple[], subject: Term, notes: Record<string, unknown>): void {
  if (Object.keys(notes).length) out.push([subject, iri(REC.annotations), literal(canonicalJson(notes), TERM.rdfJson)]);
}
