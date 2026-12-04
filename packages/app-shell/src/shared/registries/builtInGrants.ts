/**
 * What WE's own built-in templates and sections hold beyond the space tier, by their id.
 *
 * A space template is drawn with the space tier, which sees only the space it is in. A few of WE's
 * own pieces need one more group for what they are: the Cards and Globe sections mark which of the
 * spaces they list the person has joined, and the Default template's home page lists the person's
 * spaces. They are WE's — written and reviewed in this repo, as chrome is — so they hold `spaces`
 * as shipped.
 *
 * By id, and only for the built-in itself: a built-in is never edited in place, an installed
 * template or section cannot take a built-in's id, and a copy of one is a new id that holds nothing
 * here. A copy that needs the list asks for it as an app does, at install, where the person is told.
 */
import type { CapabilityGroup } from './templateSurface';

/** Built-in sections, by view id. */
const VIEWS: Readonly<Record<string, readonly CapabilityGroup[]>> = {
  cards: ['spaces'],
  globe: ['spaces'],
};

/** Built-in space templates, by template id. */
const TEMPLATES: Readonly<Record<string, readonly CapabilityGroup[]>> = {
  default: ['spaces'],
};

/** The groups a built-in section holds beyond the space tier — none for anything else. */
export const builtInViewGrants = (id: string): readonly CapabilityGroup[] => VIEWS[id] ?? [];

/** The groups a built-in template holds beyond the space tier — none for anything else. */
export const builtInTemplateGrants = (id: string): readonly CapabilityGroup[] => TEMPLATES[id] ?? [];

/** Every group any built-in holds beyond the space tier: what the bag they are drawn with grants. */
export const BUILT_IN_EXTRA_GROUPS: readonly CapabilityGroup[] = [
  ...new Set([...Object.values(VIEWS).flat(), ...Object.values(TEMPLATES).flat()]),
];
