/**
 * A value as JSON text with the keys of every object in sorted order, so two equal values write the
 * same text however their keys were added — or `undefined` when the value cannot be written at all
 * (it contains itself, or a `BigInt`).
 *
 * It is the text a question is known by: a pool of live reads shares one subscription between two
 * readers asking the same thing, and "the same thing" is this text being equal. A Map or a Set is
 * written by its contents, since `JSON.stringify` writes either as `{}` and two different ones would
 * otherwise read as one question.
 */
export function canonicalJson(value: unknown): string | undefined {
  try {
    return JSON.stringify(value, (_key, v: unknown) => {
      if (v instanceof Map) return ['Map', [...v.entries()]];
      if (v instanceof Set) return ['Set', [...v.values()]];
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
      }
      return v;
    });
  } catch {
    return undefined;
  }
}
