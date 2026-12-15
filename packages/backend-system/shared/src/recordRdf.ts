/**
 * The terms of the Records spec's RDF reading (`docs/spec/records/rdf.md`), for every binding that
 * stores RDF and for anything that reads it back.
 *
 * The `rec:` namespace is provisional, as the spec says: a placeholder until the family's shared
 * namespace is decided, when every IRI here moves with it.
 */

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
