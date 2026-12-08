/**
 * A value as JSON text with the keys of every object in sorted order, so two equal values write the
 * same text however their keys were added — or `undefined` when the value cannot be written at all
 * (it contains itself, or a `BigInt`).
 *
 * It is the text a question is known by: a pool of live reads shares one subscription between two
 * readers asking the same thing, and "the same thing" is this text being equal. A Map or a Set is
 * written by its contents, since `JSON.stringify` writes either as `{}` and two different ones would
 * otherwise read as one question. So is a property under a registered symbol (`Symbol.for`), which
 * `JSON.stringify` drops: it is how a query says something about itself that no backend is sent, and
 * two queries differing by it are two questions.
 */
export function canonicalJson(value: unknown): string | undefined {
  try {
    return JSON.stringify(value, (_key, v: unknown) => {
      if (v instanceof Map) return ['Map', [...v.entries()]];
      if (v instanceof Set) return ['Set', [...v.values()]];
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const entries: [string, unknown][] = Object.entries(v);
        for (const symbol of Object.getOwnPropertySymbols(v)) {
          const name = Symbol.keyFor(symbol);
          // Led by a NUL, which no field name holds.
          if (name !== undefined) entries.push([`\u0000${name}`, (v as Record<symbol, unknown>)[symbol]]);
        }
        return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
      }
      return v;
    });
  } catch {
    return undefined;
  }
}
