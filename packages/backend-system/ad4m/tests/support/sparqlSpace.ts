/**
 * An in-process SPARQL store with the layout and the dataset rules of ADAM:
 *
 * - The default graph holds the admitted links only: a valid proof and a status that the caller sees.
 * - Each admitted link has a reifier with typed facts: the author is an IRI, the time is an
 *   `xsd:dateTime` and the proof verdict is an `xsd:boolean`.
 * - `ad4m://derived/all` and `…/shared` hold one `?s a <Class>` for each instance.
 * - `ad4m://derived/current` and `…/current-shared` hold the latest value of each subject and predicate.
 * - A live query runs again after each write, and reports when its answer changes.
 *
 * The classes that a test writes must be registered in `@we/entities`.
 */
import type { QueryVector } from '@we/backend-conformance';
import { getEntity, getEntityTargetClass } from '@we/entities';
import { Store } from 'oxigraph';

import { toAd4mPredicate } from '../../src/containment';
import { PREFIXES, RDF_JSON, xsd } from '../../src/iris';

export const AGENT = 'did:test:somebody';
export const OTHER = 'did:test:other';

type QueryWrite = NonNullable<QueryVector['then']>['writes'][number];

interface Metadata {
  properties: Record<string, { predicate?: string; flag?: boolean; initial?: string }>;
  relations: Record<string, { predicate?: string; direction?: string }>;
}

const metadataOf = (entity: string) =>
  (getEntity(entity) as unknown as { getModelMetadata(): Metadata }).getModelMetadata();

const classIriOf = (entity: string) => getEntityTargetClass(getEntity(entity) as never) as string;

export const predicateOf = (entity: string, field: string): string => {
  const meta = metadataOf(entity);
  const found = meta.relations[field]?.predicate ?? meta.properties[field]?.predicate;
  if (!found) throw new Error(`${entity} has no field ${field}`);
  return toAd4mPredicate(found);
};

/** A value as the term ADAM stores it: text, a number, a boolean or JSON. */
export function term(value: unknown): string {
  if (typeof value === 'number') return `"${value}"^^<${xsd(Number.isInteger(value) ? 'integer' : 'decimal')}>`;
  if (typeof value === 'boolean') return `"${value}"^^<${xsd('boolean')}>`;
  if (typeof value === 'string') return JSON.stringify(value);
  return `${JSON.stringify(JSON.stringify(value))}^^<${RDF_JSON}>`;
}

interface Link {
  s: string;
  p: string;
  /** The object, as a SPARQL term. */
  o: string;
  author: string;
  time: number;
  status: 'Shared' | 'Local';
  valid: boolean;
}

/** A space: its links, the store that ADAM would build from them, and the live queries on it. */
export function space(options: { owners?: string[] } = {}) {
  const links: Link[] = [];
  const types = new Map<string, string>();
  const queries: string[] = [];
  const live = new Set<{ query: string; last: string; listeners: Set<(s: never) => void> }>();
  let tick = 0;
  let built: Store | undefined;

  const link = (s: string, p: string, o: string, facts: Partial<Link> = {}) => {
    built = undefined;
    links.push({ s, p, o, author: AGENT, status: 'Shared', valid: true, time: tick++, ...facts });
  };

  const store = (): Store => {
    if (built) return built;
    const plain: string[] = [];
    const quads: string[] = [];
    const current = { all: new Map<string, Link>(), shared: new Map<string, Link>() };
    links.forEach((l, i) => {
      if (!l.valid) return;
      const triple = `<${l.s}> <${l.p}> ${l.o}`;
      const reifier = `<urn:reifier:${i}>`;
      const time = new Date(Date.UTC(2026, 0, 1, 0, 0, l.time)).toISOString();
      plain.push(
        `${triple} .`,
        `${reifier} <${PREFIXES.rdf}reifies> <<( ${triple} )>> ; <${PREFIXES.ad4m}author> <${l.author}> ; ` +
          `<${PREFIXES.ad4m}timestamp> "${time}"^^<${xsd('dateTime')}> ; ` +
          `<${PREFIXES.ad4m}proofValid> "true"^^<${xsd('boolean')}> ; <${PREFIXES.ad4m}status> "${l.status}" .`,
      );
      current.all.set(`${l.s} ${l.p}`, l);
      if (l.status === 'Shared') current.shared.set(`${l.s} ${l.p}`, l);
    });
    for (const [graph, held] of [
      ['current', current.all],
      ['current-shared', current.shared],
    ] as const) {
      for (const l of held.values()) quads.push(`GRAPH <${PREFIXES.derived}${graph}> { <${l.s}> <${l.p}> ${l.o} }`);
    }
    for (const [id, entity] of types) {
      for (const graph of ['all', 'shared']) {
        quads.push(`GRAPH <${PREFIXES.derived}${graph}> { <${id}> a <${classIriOf(entity)}> }`);
      }
    }
    built = new Store();
    built.update(`INSERT DATA { ${plain.join('\n')} ${quads.join('\n')} }`);
    return built;
  };

  /** The answer of a SELECT, with each variable's lexical form. */
  const answer = (query: string): Array<Record<string, string>> =>
    (store().query(query) as Array<Map<string, { value: string }>>).map((solution) =>
      Object.fromEntries([...solution].map(([name, value]) => [name, value.value])),
    );

  const publish = () => {
    for (const watched of live) {
      const now = JSON.stringify(answer(watched.query));
      if (now === watched.last) continue;
      watched.last = now;
      for (const listener of watched.listeners) listener({ status: 'ready', initial: false } as never);
    }
  };

  const create = (entity: string, id: string, fields: Record<string, unknown>, facts: Partial<Link> = {}) => {
    types.set(id, entity);
    const meta = metadataOf(entity);
    for (const property of Object.values(meta.properties)) {
      if (property.flag) link(id, toAd4mPredicate(property.predicate!), term(property.initial), facts);
    }
    for (const [field, value] of Object.entries(fields)) {
      if (value === undefined || value === null) continue;
      link(id, predicateOf(entity, field), meta.relations[field] ? `<${value as string}>` : term(value), facts);
    }
  };

  const remove = (matches: (l: Link) => boolean) => {
    built = undefined;
    for (let i = links.length - 1; i >= 0; i--) if (matches(links[i])) links.splice(i, 1);
  };

  const write = (change: QueryWrite) => {
    if (change.op === 'create') create(change.entity, change.id, change.fields);
    else if (change.op === 'update') {
      for (const [field, value] of Object.entries(change.fields)) {
        const predicate = predicateOf(change.entity, field);
        remove((l) => l.s === change.id && l.p === predicate);
        link(change.id, predicate, term(value));
      }
    } else if (change.op === 'delete') {
      types.delete(change.id);
      remove((l) => l.s === change.id || l.o === `<${change.id}>`);
    } else link(change.id, predicateOf(change.entity, change.relation), `<${change.target}>`);
    publish();
  };

  const perspective = {
    uuid: 'query-vectors-space',
    ...(options.owners ? { owners: options.owners } : {}),
    async querySparql<T>(query: string): Promise<T> {
      queries.push(query);
      return answer(query) as T;
    },
    liveSparql(query: string) {
      const watched = { query, last: JSON.stringify(answer(query)), listeners: new Set<(s: never) => void>() };
      live.add(watched);
      return {
        first: Promise.resolve(),
        subscribe(listener: (s: never) => void) {
          watched.listeners.add(listener);
          return () => watched.listeners.delete(listener);
        },
        dispose: () => void live.delete(watched),
      };
    },
    async getExpression(): Promise<null> {
      return null;
    },
  };

  return { perspective, queries, link, create, write, publish, watching: () => live.size };
}
