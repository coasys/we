/**
 * What the Built in source reads, as expressions: the examples whole, and the views, parts, themes,
 * record types, flows and rules inside them, each carrying the labels of the example it came from;
 * and beside them what WE itself ships, which no example made: its views, its modules and their
 * parts, and the community packs.
 *
 * Labels are the example's, inherited by everything in it, so one chip ("Mood: Calm") narrows every
 * shelf at once: a part from a calm example is a calm part.
 */
import type { SchemaNode } from '@we/schema-shared';

import { LIBRARY_SHELVES, type ShelfKey } from '../shelves';

/** The examples whole: empty for a moment, until the library has read them. */
export const DETAILS = 'weApp.bundles.exampleDetails';

/** An example's themes, its default first, whichever of `theme` and `themes` its bundle used. */
export const themesOf = (e: string) => `concat(${e}.bundle.themes, ${e}.bundle.theme ? [${e}.bundle.theme] : [])`;

/** The theme an example is drawn in where nothing else is chosen: its first. */
export const firstThemeOf = (e: string) => `first(${themesOf(e)})`;

/**
 * What every item of an example carries from it: its labels, which the facets read, and where it is
 * from (`from`, the example's name), which the From chips and the Parts shelf's groups read.
 */
const fromExample = (e: string) =>
  `example: ${e}.name, exampleId: ${e}.id, labels: ${e}.labels, from: ${e}.name, fromIcon: ${e}.icon ?? 'sparkle', group: ${e}.name, people: ${e}.sample.agents, module: null, inputs: []`;

/** Where the buttons, meters and statuses are listed, whichever module each is from. */
export const CONTROLS = 'Controls';

/**
 * What a person calls each of WE's own kinds of record; a community's own are named as it named them.
 * One with no word here that somebody would look for (an involvement, a setting) is left out.
 */
const KIND_WORDS =
  "{ CollectionBlock: 'Posts', EventBlock: 'Events', TaskBlock: 'Tasks', ImageBlock: 'Pictures', AudioBlock: 'Recordings', " +
  "VideoBlock: 'Films', TextBlock: 'Words', LinkBlock: 'Links', LocationBlock: 'Places', Signal: 'Reactions', " +
  "SignalType: '', Involvement: '', InvolvementType: '', RoleGrant: 'Roles', Introduction: 'Members' }";
const kindWords = (kinds: string) => `distinct(concat(${kinds}).map(k, ${KIND_WORDS}[k] ?? k).filter(k, k))`;

/** The parts the modules here publish: the same list the editor's parts palette offers. */
export const MODULE_PARTS = 'weApp.bundles.moduleParts';

/**
 * A module's part as a shelf item. No labels of its own: it belongs to no example, so a facet chip
 * passes it by, and it shows whenever none is pressed. Drawn in the theme on screen.
 */
const moduleItem = (p: string) =>
  `{ id: ${p}.id, partId: ${p}.id, name: ${p}.name, description: ${p}.description, recordTypes: [], schema: ${p}.picture, ` +
  `theme: null, example: '', exampleId: '', labels: { archetype: [], community: [], mood: [], density: '' }, ` +
  `from: ${p}.module.name, fromIcon: ${p}.module.icon, group: ${p}.control ? '${CONTROLS}' : ${p}.module.name, people: [], module: ${p}.module, inputs: ${p}.inputs }`;

/** Labels on an item no example made: a facet chip passes it by, and it shows whenever none is pressed. */
const NO_LABELS = "labels: { archetype: [], community: [], mood: [], density: '' }";

/** The community packs, as shelf items. Like a module's part, none carries an example's labels. */
const PACKS =
  `weApp.bundles.packs.map(k, { id: k.id, name: k.name, description: k.description, icon: k.icon, group: k.group, lines: k.lines, steps: k.steps, otherwise: k.otherwise, cannot: k.cannot, ` +
  `${NO_LABELS}, from: 'Community packs' })`;

/**
 * The views this build ships, WE's own and the modules': each with the module a space needs on to
 * show it, or none. Examples' own views follow them, carrying their example's labels.
 */
const BUILT_IN_VIEWS =
  `weApp.bundles.libraryViews.map(v, { id: 'view:' + v.id, name: v.name, description: v.description, icon: v.icon, schema: v.schema, theme: null, people: [], ` +
  `module: v.module, example: '', exampleId: '', ${NO_LABELS}, from: v.module ? v.module.name : 'WE', fromIcon: v.module ? v.module.icon : 'sparkle' })`;

/** The modules a space here can run, with what each publishes. */
const MODULES =
  `weApp.bundles.libraryModules.map(m, { id: 'module:' + m.id, moduleId: m.id, name: m.name, description: m.description, icon: m.icon, ` +
  `parts: m.parts, views: m.views, perSpace: m.perSpace, ${NO_LABELS}, from: 'WE', fromIcon: 'sparkle' })`;

/**
 * A font stack's first family, as a person reads it: `'UNK Press', Georgia, serif` is "UNK Press".
 * The default face where a theme names none.
 */
export const familyName = (stack: string) => `(${stack} ? first(split(first(split(${stack}, "'")), ',')) : 'DM Sans')`;

/** A count and its noun, or nothing when there are none: one phrase of a template's "Includes" line. */
const phrase = (n: string, one: string, many: string) =>
  `(${n} > 0 ? ${n} + ' ' + plural(${n}, '${one}', '${many}') : '')`;

/**
 * What a template brings, as its card ends: "Includes: 4 views · 3 record types · 2 flows · a theme ·
 * sample records". What tells a person a template is a whole space, not only an interface.
 */
export const includesOf = (e: string) =>
  `'Includes: ' + join([` +
  [
    phrase(`count(${e}.contents.views)`, 'view', 'views'),
    phrase(`count(concat(${e}.bundle.recordTypes))`, 'record type', 'record types'),
    phrase(`count(concat(${e}.bundle.workflows))`, 'flow', 'flows'),
    `(count(${themesOf(e)}) == 1 ? 'a theme' : ${phrase(`count(${themesOf(e)})`, 'theme', 'themes')})`,
    `(count(${e}.sample.records) > 0 ? 'sample records' : '')`,
  ].join(', ') +
  `].filter(s, s != ''), ' · ')`;

/**
 * The library's shelves as expressions, one each. Bound once at the top of a page (`withLibrary`), so
 * every shelf, count and chip reads the same rows rather than building them again. One binding per
 * shelf rather than one object, because an expression is held to 4000 characters.
 */
const SHELF_ROWS: Record<ShelfKey, string> = {
  templates: `${DETAILS}`,
  views: `concat(${BUILT_IN_VIEWS}, flat(${DETAILS}.map(e, concat(e.bundle.templates).filter(t, t.meta.role == 'view').map(t, {
    id: e.id + '/view:' + t.id, name: t.meta.name ?? t.id, description: t.meta.description ?? '', icon: t.meta.icon ?? 'squares-four',
    schema: t, theme: ${firstThemeOf('e')}.overrides, ${fromExample('e')}
  }))))`,
  parts: `concat(flat(${DETAILS}.map(e, e.parts.map(p, {
    id: e.id + '/' + p.id, partId: p.id, name: p.meta.name, description: p.meta.description,
    recordTypes: ${kindWords('p.meta.recordTypes')}, schema: p, theme: ${firstThemeOf('e')}.overrides, ${fromExample('e')}
  }))), ${MODULE_PARTS}.filter(p, p.schema).map(p, ${moduleItem('p')}))`,
  modules: `${MODULES}`,
  themes: `flat(${DETAILS}.map(e, ${themesOf('e')}.map(t, {
    id: e.id + '/' + t.id, themeId: t.id, name: t.name, overrides: t.overrides,
    mode: t.overrides.polarity == 'dark' ? 'Dark' : 'Light',
    display: ${familyName('t.overrides.headingFontFamily ?? t.overrides.fontFamily')},
    body: ${familyName('t.overrides.fontFamily')},
    description: '', ${fromExample('e')}
  })))`,
  recordTypes: `flat(${DETAILS}.map(e, concat(e.bundle.recordTypes).map(k, {
    id: e.id + '/' + k.name, name: k.name, icon: k.icon ?? 'database', description: k.description ?? '',
    fields: keys(k.manifest.entities[k.name].properties).map(f, {
      name: f, type: k.manifest.entities[k.name].properties[f].type ?? 'text', about: k.manifest.entities[k.name].properties[f].description ?? ''
    }),
    ${fromExample('e')}
  })))`,
  flows: `flat(${DETAILS}.map(e, concat(e.bundle.workflows).map(w, {
    id: e.id + '/flow:' + w.name, name: w.name, description: w.hint ?? '', steps: w.states.map(st, st.name ?? st.id),
    states: w.states.map(st, { name: st.name, hint: st.hint ?? '' }), moves: w.transitions ?? [],
    recordTypes: w.entities, ${fromExample('e')}
  })))`,
  rules: `${DETAILS}.filter(e, e.bundle.policy).map(e, {
    id: e.id + '/rules', name: e.name, description: count(e.bundle.policy.permissions) + ' ' + plural(count(e.bundle.policy.permissions), 'rule', 'rules') + ' about who may do what',
    count: count(e.bundle.policy.permissions), permissions: e.bundle.policy.permissions, ${fromExample('e')}
  })`,
  packs: `${PACKS}`,
};

const bindingOf = (key: ShelfKey) => `lib${key[0].toUpperCase()}${key.slice(1)}`;

/**
 * `children` with the library bound as `lib`: `lib.templates`, `lib.parts` and the rest, each a shelf's
 * rows. Each shelf is bound on its own and `lib` gathers them.
 */
export function withLibrary(children: SchemaNode[]): SchemaNode {
  const gathered: SchemaNode = {
    type: '$single',
    props: { item: { $: `{ ${SHELVES.map((k) => `${k}: ${bindingOf(k)}.rows`).join(', ')} }` }, as: 'lib' },
    children,
  };
  return SHELVES.reduceRight<SchemaNode>(
    (inner, key) => ({
      type: '$single',
      // In an object: `$single` given a list binds its first row, not the list.
      props: { item: { $: `{ rows: ${SHELF_ROWS[key].replace(/\s*\n\s*/g, ' ')} }` }, as: bindingOf(key) },
      children: [inner],
    }),
    gathered,
  );
}

export const SHELVES = LIBRARY_SHELVES.map((s) => s.key);
export type Shelf = ShelfKey;

export const FACETS = ['archetype', 'community', 'mood', 'density', 'from'] as const;
export type Facet = (typeof FACETS)[number];

export const FACET_LABEL: Record<Facet, string> = {
  archetype: 'Archetype',
  community: 'Community',
  mood: 'Mood',
  density: 'Density',
  from: 'From',
};

/** Whether `x`'s labels pass one facet's chips: any chip within a facet, every facet across them. */
function facetTest(facet: Facet, x: string): string {
  const chosen = `local.${facet}`;
  if (facet === 'from') return `(count(${chosen}) == 0 || ${x}.from in ${chosen})`;
  return facet === 'density'
    ? `(count(${chosen}) == 0 || ${x}.labels.density in ${chosen})`
    : `(count(${chosen}) == 0 || ${x}.labels.${facet}.exists(v, v in ${chosen}))`;
}

/** Whether `x` has the words in the search box, in its name, its description or its labels. */
const searchTest = (x: string) =>
  `(!local.q || contains(${x}.name, local.q) || contains(${x}.description, local.q) || contains(${x}.from, local.q) || ` +
  `contains(join(concat(${x}.labels.archetype, ${x}.labels.community, ${x}.labels.mood, [${x}.labels.density]), ' '), local.q))`;

/** Whether `x` is shown: every chip and the search. Leaving one facet out is what a chip counts by. */
export function matches(x: string, except?: Facet): string {
  return [...FACETS.filter((f) => f !== except).map((f) => facetTest(f, x)), searchTest(x)].join(' && ');
}

/** One shelf of the library as shown: what the chips and the search leave of it. */
export const shown = (shelf: Shelf) => `lib.${shelf}.filter(x, ${matches('x')})`;

/** Everything the open source shows, before any chip: what a chip's count is a count of. */
export const IN_VIEW = `(local.show == 'all' ? concat(${SHELVES.map((k) => `lib.${k}`).join(', ')}) : ${SHELVES.map((k) => `local.show == '${k}' ? lib.${k} : `).join('')}[])`;

/** How many of everything in view pass the chips and the search. */
export const SHOWN_COUNT = `count(${IN_VIEW}.filter(x, ${matches('x')}))`;

/**
 * A facet's values, most used first, each with how many items it would show: counted against the
 * other facets' chips, so a chip says what pressing it adds.
 */
export function facetValues(facet: Facet): string {
  const field = facet === 'density' ? 'x.labels.density' : facet === 'from' ? 'x.from' : '';
  const values = field
    ? `distinct(${IN_VIEW}.map(x, ${field}).filter(v, v))`
    : `distinct(flat(${IN_VIEW}.map(x, x.labels.${facet})))`;
  const has = field ? `${field} == v` : `v in x.labels.${facet}`;
  return `sortBy(${values}.map(v, { value: v, n: count(${IN_VIEW}.filter(x, ${matches('x', facet)} && ${has})) }), 'n', 'desc')`;
}

/** Whether any chip is pressed or anything is typed. */
export const FILTERED = `${FACETS.map((f) => `count(local.${f}) > 0`).join(' || ')} || local.q != ''`;

/**
 * How many things the Built in source holds: counted the way the shelves count them once the
 * examples are read whole, and from the summaries until then.
 */
export const EXAMPLES_TOTAL =
  `count(${MODULE_PARTS}.filter(p, p.schema)) + count(weApp.bundles.packs) + count(weApp.bundles.libraryViews) + count(weApp.bundles.libraryModules) + ` +
  `(count(${DETAILS}) > 0 ? count(${DETAILS}) + sum(${DETAILS}.map(e, count(${themesOf('e')}) + count(e.parts) + count(e.contents.views) + count(concat(e.bundle.recordTypes)) + count(concat(e.bundle.workflows)) + (e.bundle.policy ? 1 : 0))) : ` +
  'count(weApp.bundles.examples) + sum(weApp.bundles.examples.map(e, count(e.contents.themes) + count(e.contents.parts) + count(e.contents.views) + count(e.contents.recordTypes))))';
