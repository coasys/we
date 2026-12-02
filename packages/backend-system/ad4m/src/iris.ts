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

/** The graph that holds one `?s a <Class>` quad for each entity with valid Shared evidence. */
export const GRAPH_SHARED = 'ad4m://derived/shared';
/** The graph that holds one `?s a <Class>` quad for each entity, Shared and Local evidence together. */
export const GRAPH_ALL = 'ad4m://derived/all';

/** The IRI that links a reifier to the triple it describes: `?r rdf:reifies <<( s p o )>>`. */
export const RDF_REIFIES = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies';

/** A link annotation that ADAM keeps on the link's reifier: `ontology('author')`, `ontology('timestamp')`. */
export const ontology = (annotation: string): string => `ad4m://ontology/${annotation}`;
