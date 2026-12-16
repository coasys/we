/**
 * The JSON examples written in a piece of the reference, and the node each is checked as.
 *
 * An example may be a whole node, or the part of one the sentence beside it is about: a query, a
 * handler, an expression, a few props. `asNode` puts a part where a template would hold it, so the
 * validator reads it as it would there.
 */
export type Json = Record<string, unknown>;

export interface Example {
  /** As written, for a failure to quote and a test to mark. */
  text: string;
  /** Nothing when the braces do not hold JSON: shorthand with an ellipsis or a comment, or a mistake. */
  value?: Json;
  /** The line it starts on with the line above, which is where a deliberately wrong example says so. */
  lead: string;
}

/** The object starting at `start`, its braces matched outside strings, or nothing when it never closes. */
export function objectAt(text: string, start: number): string | undefined {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (char === '\\') i++;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return undefined;
}

/** Every outermost object in `text` whose first key is quoted, which is what separates JSON from a type or TypeScript. */
export function examplesIn(text: string): Example[] {
  const found: Example[] = [];
  const opening = /\{\s*(?:\/\/[^\n]*\s*)*"/g;
  for (let match = opening.exec(text); match; match = opening.exec(text)) {
    const written = objectAt(text, match.index);
    if (!written) continue;
    const lineStart = text.lastIndexOf('\n', match.index) + 1;
    const above = text.lastIndexOf('\n', lineStart - 2) + 1;
    let value: Json | undefined;
    try {
      value = JSON.parse(written) as Json;
    } catch {
      value = undefined;
    }
    found.push({ text: written, value, lead: text.slice(above, match.index) });
    opening.lastIndex = match.index + written.length;
  }
  return found;
}

/**
 * A name standing for whatever the author puts there — `<id>`, or an ellipsis where a name or an
 * expression goes — so the example is a shape to fill in and not something to run.
 */
const STANDS_FOR = /"\.\.\."|"(?:\$|\$invoke|id|module|targetId)": "[^"]*(?:<[\w$' ]+>|…)/;

/** Whether the example is a shape to fill in: a name to replace, or JSON shortened with an ellipsis, a comment or `<a node>`. */
export function isShorthand({ text, value }: Example): boolean {
  return value ? STANDS_FOR.test(text) : /\.\.\.|…|\/\/|: <[\w. -]+>/.test(text);
}

const HANDLERS = /^\$(invoke|setLocal|toggleLocal|toggleLocalIn|callLocal|resetLocal|touch|if)$/;
const NODE_KEYS = ['props', 'children', 'routes', 'slots', '$localState', '$queries', 'meta', '$defs'];
const QUERY_KEYS = ['include', 'scope', 'select', 'order', 'subscribe', 'where'];
const TRANSITIONS = ['fade', 'slide', 'scale', 'reveal', 'pulse'];
const FIELD_TYPES = ['string', 'boolean', 'number', 'array', 'object', 'function'];

/** A `{ "…": "…" }` left where a node goes, drawn as an empty one. */
const fillNodes = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(fillNodes);
  if (!value || typeof value !== 'object') return value;
  if ('…' in value) return { type: 'Column' };
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, fillNodes(inner)]));
};

/** A `meta` shown for one of its keys, with the three every template needs. */
const named = (meta: Json): Json => ({ name: 'Example', description: 'An example', icon: 'house', ...meta });

/** The example as a template node, or nothing when it is a piece of data no node holds as it stands. */
export function asNode(written: Json): Json | undefined {
  const value = fillNodes(written) as Json;
  const keys = Object.keys(value);
  const type = typeof value.type === 'string' ? value.type : undefined;

  // A part has no `meta`, so the validator takes a name it cannot see bound as one the rest of the template binds.
  if (type === '$routes') return { type: 'Column', routes: [{ path: '/', type: 'Column' }], children: [value] };
  if (type && TRANSITIONS.includes(type)) {
    return { type: '$animate', props: { enterTransition: value }, children: [{ type: 'Column' }] };
  }
  if (type && FIELD_TYPES.includes(type)) return { type: 'Column', $localState: { field: value } };
  if (type) return 'meta' in value ? { ...value, meta: named(value.meta as Json) } : value;

  const fields = Object.values(value) as Json[];
  if (fields.every((field) => FIELD_TYPES.includes(field?.type as string)))
    return { type: 'Column', $localState: value };
  if (fields.every((field) => typeof field?.entity === 'string' && !('id' in field) && !keys.includes('scope'))) {
    return { type: 'Column', $queries: value };
  }

  if ('$query' in value) {
    return { type: '$each', props: { items: value, as: 'row' }, children: [{ type: 'we-text' }] };
  }
  if (keys.every((key) => QUERY_KEYS.includes(key))) {
    // Another app's entity, so the relations an example names are not looked for among WE's.
    const query = { entity: 'Channel', dataset: '$currentDataset', ...value };
    return { type: '$each', props: { items: { $query: query }, as: 'row' }, children: [{ type: 'we-text' }] };
  }
  if (keys.some((key) => HANDLERS.test(key))) return { type: 'we-button', props: { onClick: value } };
  if (keys.length === 1 && keys[0] === '$') return { type: 'we-text', children: [value] };
  if (keys.length === 1 && keys[0] === 'meta') {
    return { type: 'Column', meta: named(value.meta as Json) };
  }
  if (keys.some((key) => NODE_KEYS.includes(key))) return { type: 'Column', ...value };
  if (keys.every((key) => /^on[A-Z]/.test(key))) return { type: 'Column', props: value };
  return undefined;
}
