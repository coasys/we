/**
 * The key a record read through a polymorphic relation carries its concrete entity name under.
 *
 * A heterogeneous relation hands back records of several kinds at once, and a consumer that has to
 * do anything with one — draw it, address it, pick a display for it — needs to know which kind it
 * got. The declared relation cannot say, because saying is the thing it gave up by being untyped.
 *
 * A contract rather than a convenience, and worth stating plainly because the value is not this
 * repo's to choose: the production backend writes this exact string, so what is written here is a
 * *record* of somebody else's wire format, and any backend answering a polymorphic read has to
 * match it. The
 * failure mode if one does not is quiet — records arrive with no type and every consumer falls back
 * to whatever it does for an unknown row, which looks the same as a relation that hydrated nothing.
 *
 * The **key** is the production backend's; the **value** is the contract's: an entity name, as a
 * template compares it with `'TaskBlock'`. A backend that names a class some other way — by a full
 * class IRI, say, so that two apps can each have a class of one name — maps the value back to the
 * entity name at its own edge, on every row path to the renderer.
 *
 * Named in the query package rather than in an adapter so that the shared layers reading it — the graph
 * engine, anything picking a display per row — are not reaching into a `__`-prefixed literal they
 * would have to know an adapter's internals to justify.
 */
export const RECORD_TYPE_KEY = '__subjectClass';

/** The concrete entity name of a record read polymorphically, or undefined if it carries none. */
export function recordTypeOf(row: unknown): string | undefined {
  if (!row || typeof row !== 'object') return undefined;
  const value = (row as Record<string, unknown>)[RECORD_TYPE_KEY];
  return typeof value === 'string' && value ? value : undefined;
}
