/**
 * What in a query nobody reads, found before anything answers it.
 *
 * A key its reader ignores widens the question: a `where` spelled `wheer` draws every record, and a
 * pager sending `after` to a compiler that does not know it is handed page one again, for ever. So a
 * query is walked against the grammar, every key at every depth, and refused over what is left.
 *
 * One walk for both readers, so they cannot disagree about what a query may say: `compileQuery` lists
 * what it finds as `unsupported`, and a template's validator reports the same while the template is
 * being written. The second reads a query whose values may still be expressions, which is what
 * {@link QueryProblemOptions.templated} allows.
 */
import { RANGE_OPS } from './rangeCompare';

export interface QueryProblem {
  /** Where in the query, outermost first: `['include', 'comments', 'wheer']`. */
  path: (string | number)[];
  message: string;
}

export interface QueryProblemOptions {
  /** Any value may be an expression (`{ $: '…' }`), and is taken to be right until it has a value. */
  templated?: boolean;
}

const QUERY_KEYS = ['entity', 'where', 'order', 'limit', 'offset', 'include', 'select', 'scope', 'subscribe'];
const SCOPE_KEYS = ['via', 'anchorId', 'anchor', 'direction', 'transitive', 'levels', 'limitPerAnchor'];
const INCLUDE_KEYS = ['where', 'order', 'limit', 'offset', 'select', 'include'];
const PROJECTION_KEYS = ['from', 'where', 'order', 'select', 'limit', 'count'];
const COUNT_KEYS = ['from', 'count', 'where', 'transitive'];
const OPERATORS = ['some', 'none', 'contains', 'startsWith', 'endsWith', 'exists', ...RANGE_OPS, 'not', 'eq'];

/** Keys the query language defines and nothing here answers yet, and what asking would have got. */
const NOT_ANSWERED: Record<string, string> = {
  after: 'paging by cursor is not supported, and the answer would be the first page again; page with `offset`',
  count: 'a total count is not supported; count a relation with a `$name: { from, count: true }` include',
};

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Every key in `query` that would be ignored, and every clause that is not one. Empty when it is all read. */
export function queryProblems(query: Json, { templated = false }: QueryProblemOptions = {}): QueryProblem[] {
  const problems: QueryProblem[] = [];
  const report = (path: QueryProblem['path'], message: string) => problems.push({ path, message });
  // A key holding `undefined` is a key not given, as it is once the query is JSON.
  const given = (value: Json) => Object.entries(value).filter(([, v]) => v !== undefined);
  const pending = (value: unknown) => templated && isRecord(value) && typeof value.$ === 'string';

  const keys = (value: Json, allowed: string[], path: QueryProblem['path'], of: string) => {
    for (const [key] of given(value)) {
      if (!allowed.includes(key)) report([...path, key], `"${key}" is not a key of ${of} (${allowed.join(', ')})`);
    }
  };

  const clause = (value: unknown, path: QueryProblem['path']) => {
    if (pending(value)) return;
    if (!isRecord(value)) return report(path, 'a clause is an object of conditions');
    for (const [key, held] of Object.entries(value)) {
      const at = [...path, key];
      if (pending(held)) continue;
      if (key === 'OR' || key === 'AND') {
        if (Array.isArray(held)) held.forEach((branch, i) => clause(branch, [...at, i]));
        else report(at, `"${key}" is a list of clauses`);
      } else if (key === 'NOT') clause(held, at);
      else if (isRecord(held)) condition(key, held, at);
    }
  };

  const condition = (field: string, held: Json, path: QueryProblem['path']) => {
    const operators = Object.keys(held);
    if (!operators.length) return report(path, `the condition on "${field}" holds no operator`);
    for (const operator of operators) {
      const at = [...path, operator];
      if (operator === 'author') report(at, `a condition on who wrote "${field}" is not supported`);
      else if (!OPERATORS.includes(operator)) {
        report(at, `"${operator}" is not an operator (${OPERATORS.join(', ')})`);
      } else if (operator === 'some' || operator === 'none') clause(held[operator], at);
    }
  };

  const include = (value: unknown, path: QueryProblem['path']) => {
    if (pending(value) || !isRecord(value)) return;
    for (const [key, spec] of Object.entries(value)) {
      const at = [...path, key];
      if (pending(spec) || !isRecord(spec)) continue;
      if (!key.startsWith('$')) keys(spec, INCLUDE_KEYS, at, 'an included relation');
      else if (spec.count === true) keys(spec, COUNT_KEYS, at, 'a count');
      else keys(spec, PROJECTION_KEYS, at, 'a projection');
      if (spec.where !== undefined) clause(spec.where, [...at, 'where']);
      if (!key.startsWith('$')) include(spec.include, [...at, 'include']);
    }
  };

  for (const [key, value] of given(query)) {
    if (QUERY_KEYS.includes(key) || (key === 'count' && value === false)) continue;
    report([key], NOT_ANSWERED[key] ?? `"${key}" is not a key of a query (${QUERY_KEYS.join(', ')})`);
  }
  if (query.where !== undefined) clause(query.where, ['where']);
  include(query.include, ['include']);
  if (isRecord(query.scope) && !pending(query.scope)) {
    keys(query.scope, SCOPE_KEYS, ['scope'], 'a scope');
    if (query.scope.transitive === true && query.scope.levels !== undefined) {
      report(['scope', 'levels'], 'a walk is bounded by `levels` or goes all the way with `transitive`, never both');
    }
    if (query.scope.limitPerAnchor !== undefined && (query.scope.transitive === true || query.scope.levels)) {
      report(
        ['scope', 'limitPerAnchor'],
        '`limitPerAnchor` bounds a walk of one step; bound a longer one with `levels`',
      );
    }
  }
  return problems;
}
