/**
 * What the Examples source reads, as expressions: the examples whole, and the themes, parts and
 * kinds of record inside them, each carrying the labels of the example it came from.
 *
 * Labels are the example's, inherited by everything in it, so one chip ("Mood: Calm") narrows every
 * shelf at once: a part from a calm example is a calm part.
 */

/** The examples whole: empty for a moment, until the library has read them. */
export const DETAILS = 'weApp.bundles.exampleDetails';

/** An example's themes, its default first, whichever of `theme` and `themes` its bundle used. */
export const themesOf = (e: string) => `concat(${e}.bundle.themes, ${e}.bundle.theme ? [${e}.bundle.theme] : [])`;

/** The theme an example is drawn in where nothing else is chosen: its first. */
export const firstThemeOf = (e: string) => `first(${themesOf(e)})`;

/** What every item of an example carries from it. */
const fromExample = (e: string) => `example: ${e}.name, exampleId: ${e}.id, labels: ${e}.labels`;

/**
 * A font stack's first family, as a person reads it: `'UNK Press', Georgia, serif` is "UNK Press".
 * The default face where a theme names none.
 */
export const familyName = (stack: string) => `(${stack} ? first(split(first(split(${stack}, "'")), ',')) : 'DM Sans')`;

/**
 * The library, one object: bound once (`$single`) at the top of the source, so every shelf, count
 * and chip reads the same rows rather than building them again.
 */
export const LIBRARY = `{
  compositions: ${DETAILS},
  themes: flat(${DETAILS}.map(e, ${themesOf('e')}.map(t, {
    id: e.id + '/' + t.id, themeId: t.id, name: t.name, overrides: t.overrides,
    mode: t.overrides.polarity == 'dark' ? 'Dark' : 'Light',
    display: ${familyName('t.overrides.headingFontFamily ?? t.overrides.fontFamily')},
    body: ${familyName('t.overrides.fontFamily')},
    description: '', ${fromExample('e')}
  }))),
  parts: flat(${DETAILS}.map(e, e.parts.map(p, {
    id: e.id + '/' + p.id, partId: p.id, name: p.meta.name, description: p.meta.description,
    kinds: p.meta.kinds ?? [], schema: p, theme: ${firstThemeOf('e')}.overrides, ${fromExample('e')}
  }))),
  kinds: flat(${DETAILS}.map(e, concat(e.bundle.recordTypes).map(k, {
    id: e.id + '/' + k.name, name: k.name, icon: k.icon ?? 'database', description: k.description ?? '',
    fields: keys(k.manifest.entities[k.name].properties).map(f, {
      name: f, type: k.manifest.entities[k.name].properties[f].type ?? 'text'
    }),
    ${fromExample('e')}
  })))
}`.replace(/\s*\n\s*/g, ' ');

export const SHELVES = ['compositions', 'themes', 'parts', 'kinds'] as const;
export type Shelf = (typeof SHELVES)[number];

export const FACETS = ['archetype', 'community', 'mood', 'density'] as const;
export type Facet = (typeof FACETS)[number];

export const FACET_LABEL: Record<Facet, string> = {
  archetype: 'Archetype',
  community: 'Community',
  mood: 'Mood',
  density: 'Density',
};

/** Whether `x`'s labels pass one facet's chips: any chip within a facet, every facet across them. */
function facetTest(facet: Facet, x: string): string {
  const chosen = `local.${facet}`;
  return facet === 'density'
    ? `(count(${chosen}) == 0 || ${x}.labels.density in ${chosen})`
    : `(count(${chosen}) == 0 || ${x}.labels.${facet}.exists(v, v in ${chosen}))`;
}

/** Whether `x` has the words in the search box, in its name, its description or its labels. */
const searchTest = (x: string) =>
  `(!local.q || contains(${x}.name, local.q) || contains(${x}.description, local.q) || ` +
  `contains(join(concat(${x}.labels.archetype, ${x}.labels.community, ${x}.labels.mood, [${x}.labels.density]), ' '), local.q))`;

/** Whether `x` is shown: every chip and the search. Leaving one facet out is what a chip counts by. */
export function matches(x: string, except?: Facet): string {
  return [...FACETS.filter((f) => f !== except).map((f) => facetTest(f, x)), searchTest(x)].join(' && ');
}

/** One shelf of the library as shown: what the chips and the search leave of it. */
export const shown = (shelf: Shelf) => `lib.${shelf}.filter(x, ${matches('x')})`;

/** Everything the open source shows, before any chip: what a chip's count is a count of. */
export const IN_VIEW = `(local.show == 'all' ? concat(lib.compositions, lib.themes, lib.parts, lib.kinds) : local.show == 'compositions' ? lib.compositions : local.show == 'themes' ? lib.themes : local.show == 'parts' ? lib.parts : lib.kinds)`;

/** How many of everything in view pass the chips and the search. */
export const SHOWN_COUNT = `count(${IN_VIEW}.filter(x, ${matches('x')}))`;

/**
 * A facet's values, most used first, each with how many items it would show: counted against the
 * other facets' chips, so a chip says what pressing it adds.
 */
export function facetValues(facet: Facet): string {
  const values =
    facet === 'density'
      ? `distinct(${IN_VIEW}.map(x, x.labels.density))`
      : `distinct(flat(${IN_VIEW}.map(x, x.labels.${facet})))`;
  const has = facet === 'density' ? `x.labels.density == v` : `v in x.labels.${facet}`;
  return `sortBy(${values}.map(v, { value: v, n: count(${IN_VIEW}.filter(x, ${matches('x', facet)} && ${has})) }), 'n', 'desc')`;
}

/** Whether any chip is pressed or anything is typed. */
export const FILTERED = `${FACETS.map((f) => `count(local.${f}) > 0`).join(' || ')} || local.q != ''`;

/**
 * How many things the Examples source holds: counted the way the shelves count them once the
 * examples are read whole, and from the summaries until then.
 */
export const EXAMPLES_TOTAL =
  `count(${DETAILS}) > 0 ? count(${DETAILS}) + sum(${DETAILS}.map(e, count(${themesOf('e')}) + count(e.parts) + count(concat(e.bundle.recordTypes)))) : ` +
  'count(weApp.bundles.examples) + sum(weApp.bundles.examples.map(e, count(e.contents.themes) + count(e.contents.parts) + count(e.contents.kinds)))';
