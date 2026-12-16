/**
 * The W3C IRIs the executor stores SHACL, RDF and XSD terms under.
 *
 * Since ad4m 2166 ("standard store") a shape, a type link and a datatype all use these IRIs, not
 * the older `sh://`, `rdf://` and `xsd://` forms. The executor keeps no alias for the old forms, so
 * a store an older executor wrote needs a new data directory. `ad4m://…` terms (flows, ontology
 * facts) are unchanged.
 */

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const SH = 'http://www.w3.org/ns/shacl#';
const XSD = 'http://www.w3.org/2001/XMLSchema#';

export const RDF_TYPE = `${RDF}type`;

export const SH_NODE_SHAPE = `${SH}NodeShape`;
export const SH_PROPERTY = `${SH}property`;
export const SH_NODE = `${SH}node`;
export const SH_IN = `${SH}in`;

export const XSD_DECIMAL = `${XSD}decimal`;
export const XSD_INTEGER = `${XSD}integer`;
export const XSD_DOUBLE = `${XSD}double`;
export const XSD_BOOLEAN = `${XSD}boolean`;
