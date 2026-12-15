/**
 * Which models an extraction pass writes, and whether it runs by itself — for one collection.
 *
 * ## Two levels, and only one of them is live
 *
 * A space holds **defaults** (`Space.autoInterpret`, `Space.extractionTargets`); every collection
 * that can be extracted — a call, a channel, the space's own collection of messages typed outside
 * any call — holds **its own answer** (`CollectionBlock.autoExtract`, `.extractionTargets`), copied
 * from the defaults when it is made. From then on the collection's answer is the answer, and the
 * only way it changes is somebody changing it on that collection.
 *
 * A copy rather than a live fallback is the decision worth guarding. With live inheritance a
 * community changing its default would quietly change every conversation that never chose — right
 * by the rule, and exactly what a participant cannot see coming. The fallback below exists only for
 * a collection made without a copy, by something that never heard of extraction.
 *
 * ## Why not the generic settings resolver
 *
 * `moduleSettings.ts` resolves along one axis, who is asking. These resolve by *which collection*,
 * and a collection's answer belongs to whoever is in that conversation rather than to whoever
 * administers the space. Moving them into the generic resolver would compile, pass, and silently
 * turn a starting point into a setting that overrules every conversation. The tests beside this
 * are what fails instead.
 *
 * ## Absent is not off
 *
 * Unset is a collection made without a copy, and defers to the space. An empty list is a
 * conversation whose participants turned everything off, and answers `[]`.
 */

/**
 * What a space extracts before anybody decides — the two classes that were hardcoded until the
 * setting existed.
 *
 * A floor, not a default anybody chose. `Space.extractionTargets` follows the `enabledModules` rule
 * that empty means "not decided", and reading it as "none" would make a space that never touched
 * the setting extract nothing with nothing on screen to say why.
 */
export const LEGACY_INTERPRETATION_TARGETS = ['TaskBlock', 'EventBlock'];

/**
 * Models an extraction pass always writes, whatever a space or a conversation chose.
 *
 * A `Relationship` is what links the records a pass finds to each other and to what they were found
 * in, so a pass without it leaves found records loose. It is not a choice: the resolvers below add it
 * wherever it is a candidate and something else is looked for, and no screen offers it as a switch.
 */
export const ALWAYS_INTERPRETED = ['Relationship'];

/**
 * The candidates a list names, plus the always-on ones among them, in the candidates' order.
 *
 * Only alongside something else: a pass is shown the records of the models it looks for and no
 * others, so `Relationship` on its own has nothing to connect. A list naming nothing extractable is
 * still a conversation looking for nothing, and answers `[]`.
 */
const withAlwaysOn = (candidates: readonly string[], chosen: readonly string[]): string[] => {
  const named = candidates.filter((entity) => chosen.includes(entity) && !ALWAYS_INTERPRETED.includes(entity));
  if (named.length === 0) return [];
  return candidates.filter((entity) => named.includes(entity) || ALWAYS_INTERPRETED.includes(entity));
};

/**
 * The entity names `Space.extractionTargets` or `CollectionBlock.extractionTargets` holds.
 *
 * `null` means "nothing was written" — or something that is not a list, which is no decision
 * either — and is the caller's cue to defer to the level above. It is distinct from `[]`, which is
 * a decision to extract nothing: the reason this is a value rather than a set of links.
 */
export function entityListOf(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string') : null;
}

/**
 * The models this space's new collections start with: its own list where it has one, else the
 * floor — narrowed to what is actually extractable here, and with `ALWAYS_INTERPRETED` added.
 *
 * Narrowing matters beyond tidiness: a pass whose dataset has no shape for a listed model fails
 * `assertShapesInstalled` and takes the whole pass down, so a list naming a model since deleted, or
 * one whose `extractable` was withdrawn in a release, has to narrow quietly rather than break
 * extraction. Order follows `candidates` so a list reads the same way every time rather than in
 * whatever order somebody happened to tick things.
 */
export function resolveSpaceInterpretationTargets(candidates: readonly string[], spaceTargets: unknown): string[] {
  return withAlwaysOn(candidates, entityListOf(spaceTargets) ?? LEGACY_INTERPRETATION_TARGETS);
}

/**
 * The models one collection extracts: its own list, else — for a collection made without a copy —
 * the space's. Narrowed to the candidates either way.
 */
export function resolveCollectionInterpretationTargets(
  candidates: readonly string[],
  spaceTargets: unknown,
  ownTargets: unknown,
): string[] {
  const own = entityListOf(ownTargets);
  if (!own) return resolveSpaceInterpretationTargets(candidates, spaceTargets);
  return withAlwaysOn(candidates, own);
}

/** Whether one collection is extracted as it grows: its own answer, else the space's default. */
export function resolveCollectionAutoInterpret(spaceAuto: boolean, own: boolean | undefined | null): boolean {
  return typeof own === 'boolean' ? own : spaceAuto;
}

/**
 * The copy a new collection is made with — the space's defaults as they stand right now.
 *
 * The list is copied as the space states it (or the floor), not narrowed: narrowing happens on
 * every read, so a model that becomes extractable later is picked up by a collection that already
 * named it, and nothing here needs to know the candidates.
 *
 * `undefined` for a dataset with no space, which leaves the collection unset — and an unset
 * collection reads as off wherever there is no space to defer to.
 */
export function collectionInterpretationDefaults(
  space: { autoInterpret?: boolean; extractionTargets?: unknown } | null | undefined,
): { autoExtract: boolean; extractionTargets: string[] } | undefined {
  if (!space) return undefined;
  return {
    autoExtract: space.autoInterpret === true,
    extractionTargets: [...(entityListOf(space.extractionTargets) ?? LEGACY_INTERPRETATION_TARGETS)],
  };
}

/**
 * The fields a new record is written with, with a new feed's extraction defaults added — the copy
 * a call or a channel starts with. Anything the caller already said wins.
 *
 * Feeds only: a document is one author's artifact and is not extracted as it grows, so stamping
 * every post would be two links on each for an answer nobody asks. Anything that is not a
 * collection, or a dataset with no space, is returned as it came.
 */
export function withInterpretationDefaults(
  entity: string,
  fields: Record<string, unknown>,
  space: { autoInterpret?: boolean; extractionTargets?: unknown } | null | undefined,
): Record<string, unknown> {
  if (entity !== 'CollectionBlock' || fields.mode !== 'feed' || 'autoExtract' in fields) return fields;
  const defaults = collectionInterpretationDefaults(space);
  return defaults ? { ...defaults, ...fields } : fields;
}
