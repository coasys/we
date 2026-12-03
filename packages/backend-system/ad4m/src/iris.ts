/**
 * The standard IRIs ADAM stores.
 *
 * ADAM keeps `rdf:type`, SHACL terms and XSD datatypes under their W3C IRIs. A SPARQL query,
 * a link query and a SHACL link all name them in this one form.
 */

export const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
export const RDF_JSON = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#JSON';

const SHACL_NS = 'http://www.w3.org/ns/shacl#';
const XSD_NS = 'http://www.w3.org/2001/XMLSchema#';

/** A SHACL term, by its local name: `sh('node')` is `http://www.w3.org/ns/shacl#node`. */
export const sh = (term: string): string => `${SHACL_NS}${term}`;

/** An XSD datatype, by its local name: `xsd('decimal')` is `http://www.w3.org/2001/XMLSchema#decimal`. */
export const xsd = (type: string): string => `${XSD_NS}${type}`;

/** A link annotation that ADAM keeps on the link's reifier: `ontology('author')`, `ontology('timestamp')`. */
export const ontology = (annotation: string): string => `ad4m://ontology/${annotation}`;

/** The link that records the order of an ordered relation: `<parent> <ad4m://collection_order> "…"^^rdf:JSON`. */
export const COLLECTION_ORDER = 'ad4m://collection_order';

/** The anchor that an order entry names when its item is at the start of the list. */
export const LIST_HEAD = 'ad4m://list_head';

/**
 * The prefixes of the SPARQL that WE writes. A query declares the prefixes that it uses and writes
 * `rdf:type`, `ad4m:timestamp` or `derived:all` in the standard form. This table is the only place
 * that holds the full namespace IRIs.
 */
export const PREFIXES = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  xsd: XSD_NS,
  /** The link annotations on a reifier. */
  ad4m: 'ad4m://ontology/',
  /**
   * The graphs that ADAM derives from the links: `derived:all` and `derived:shared` hold one
   * `?s a <Class>` for each instance; `derived:current` and `derived:current-shared` hold the one
   * winning value of each single-valued field.
   */
  derived: 'ad4m://derived/',
  /** Other ADAM terms: `adam:collection_order`. */
  adam: 'ad4m://',
} as const;
