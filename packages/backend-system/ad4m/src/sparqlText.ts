/**
 * The terms of the SPARQL that the reader writes.
 *
 * Standard terms use prefixed names (`a`, `rdf:reifies`, `ad4m:timestamp`, `derived:all`). The data
 * of a space (instance ids, predicates, classes) uses full IRIs in angle brackets.
 * `withPrefixes` adds the `PREFIX` lines that a query needs.
 */
import { PREFIXES } from './iris';

/** A read that SPARQL cannot answer correctly. The read fails with this reason; nothing else answers it. */
export class SparqlRefusal extends Error {
  constructor(reason: string) {
    super(`ad4m SPARQL read: ${reason}`);
    this.name = 'SparqlRefusal';
  }
}

export const refuse = (reason: string): never => {
  throw new SparqlRefusal(reason);
};

/** Whether a value can be written as an IRI term with no escape. */
export const isIriText = (value: string): boolean => value !== '' && !/[\s<>"{}|\\^`]/.test(value);

/** An IRI term. A value that would need an escape is refused, so data cannot change the query. */
export function iri(value: string): string {
  return isIriText(value) ? `<${value}>` : refuse(`"${value}" cannot be written as an IRI`);
}

/** A string literal. */
export function text(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}"`;
}

/** A number literal. A large or fractional exponent form is written as a double, so it stays valid. */
export function number(value: number): string {
  if (!Number.isFinite(value)) return refuse('a number that is not finite');
  return Number.isInteger(value) && Math.abs(value) < 1e15 ? String(value) : `"${value}"^^xsd:double`;
}

/** An `xsd:dateTime` literal. */
export const dateTime = (iso: string): string => `${text(iso)}^^xsd:dateTime`;

/** `VALUES ?v { <a> <b> }`. A value that cannot be an IRI names no instance, so it is left out. */
export function values(variable: string, ids: readonly string[]): string {
  return `VALUES ${variable} { ${ids
    .filter(isIriText)
    .map((id) => `<${id}>`)
    .join(' ')} }`;
}

/** The query with a `PREFIX` line for each prefix that it uses. */
export function withPrefixes(body: string): string {
  const used = Object.entries(PREFIXES).filter(([prefix]) => new RegExp(`(^|[\\s(|^/!{])${prefix}:`).test(body));
  return [...used.map(([prefix, namespace]) => `PREFIX ${prefix}: <${namespace}>`), body].join('\n');
}
