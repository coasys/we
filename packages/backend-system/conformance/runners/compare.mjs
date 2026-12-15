// How a vector's expected answer is compared with what an implementation produced.
//
// Every vector file names its rule in a `compare` member: `{ "ignore": [paths], "unordered": [paths] }`.
// Both sides are read as JSON values: an object's keys in any order, a list in its order. Before they
// are compared, each path in `ignore` is taken out of both, and each list at a path in `unordered` is
// put in one fixed order on both, so a list that is a set compares as one. Nothing else is loosened.
//
// A path is a JSON Pointer (RFC 6901) in which a segment `*` stands for every key of an object or
// every index of a list: `/outcome/moves/*/at` is the `at` of every move.
//
// This file depends on nothing but the language, so another implementation's runner can copy it, and
// WE's own harnesses import it: the rule a file states and the rule WE runs it by are the same code.

/** @param {string} path */
function segments(path) {
  if (path === '') return [];
  if (!path.startsWith('/')) throw new Error(`"${path}" is not a JSON Pointer`);
  return path
    .slice(1)
    .split('/')
    .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
}

/** `value` with its keys sorted, as one string: two equal JSON values give the same string. */
export function canonicalJson(value) {
  return JSON.stringify(value, (_key, entry) =>
    entry && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(
          Object.keys(entry)
            .sort(byCodePoint)
            .map((key) => [key, entry[key]]),
        )
      : entry,
  );
}

/** Code-point order: not a locale's collation. */
export function byCodePoint(a, b) {
  const left = [...a];
  const right = [...b];
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const d = left[i].codePointAt(0) - right[i].codePointAt(0);
    if (d) return d;
  }
  return left.length - right.length;
}

/** Apply `edit` to every place `path` reaches in `value`, a copy. */
function at(value, path, edit) {
  const walk = (node, rest) => {
    if (!rest.length) return edit(node);
    if (!node || typeof node !== 'object') return node;
    const [head, ...tail] = rest;
    if (Array.isArray(node)) {
      if (head === '*') return node.map((entry) => walk(entry, tail));
      const index = Number(head);
      if (!Number.isInteger(index) || !(index in node)) return node;
      return node.map((entry, i) => (i === index ? walk(entry, tail) : entry));
    }
    const keys = head === '*' ? Object.keys(node) : Object.hasOwn(node, head) ? [head] : [];
    const copy = { ...node };
    for (const key of keys) {
      if (!tail.length && edit === DROP) delete copy[key];
      else copy[key] = walk(node[key], tail);
    }
    return copy;
  };
  return walk(value, segments(path));
}

const DROP = () => undefined;
const SORT = (list) =>
  Array.isArray(list) ? [...list].sort((a, b) => byCodePoint(canonicalJson(a), canonicalJson(b))) : list;

/** `value` as the rule compares it: ignored paths gone, unordered lists in one order. */
export function normalise(value, rule = {}) {
  // As JSON reads it: a member holding no value is no member.
  let out = value === undefined ? null : JSON.parse(JSON.stringify(value));
  for (const path of rule.ignore ?? []) out = at(out, path, DROP);
  for (const path of rule.unordered ?? []) out = at(out, path, SORT);
  return out;
}

/**
 * Where `actual` differs from `expected` under `rule`: the JSON Pointer of the first difference, or
 * `null` when they are equal.
 */
export function difference(expected, actual, rule = {}) {
  const walk = (a, b, path) => {
    if (a === b) return null;
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b)) return path || '/';
      if (a.length !== b.length) return path || '/';
      for (let i = 0; i < a.length; i++) {
        const found = walk(a[i], b[i], `${path}/${i}`);
        if (found !== null) return found;
      }
      return null;
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const key of [...keys].sort(byCodePoint)) {
        const pointer = `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;
        if (!Object.hasOwn(a, key) || !Object.hasOwn(b, key)) return pointer;
        const found = walk(a[key], b[key], pointer);
        if (found !== null) return found;
      }
      return null;
    }
    return path || '/';
  };
  return walk(normalise(expected, rule), normalise(actual, rule), '');
}

/** Whether `actual` is what `expected` says, under `rule`. */
export function matches(expected, actual, rule = {}) {
  return difference(expected, actual, rule) === null;
}
