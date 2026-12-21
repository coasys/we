/**
 * The library's shelves: one list, in one order, for every source.
 *
 * Examples, Mine and the Marketplace are where things come from, not different kinds of thing, so
 * each shows the same tabs; a source with nothing on a shelf says so there. "What you see" comes
 * first (templates, views, parts, modules, themes) and "how it works" after (record types, flows,
 * rules), with packs last because a pack is made of things from the other shelves.
 *
 * A template is a whole space (its layout, so it starts or replaces one); a pack adds to a space you
 * already have. The create-space dialog splits "Starts as" from "Also add" by the same rule.
 */
export interface Shelf {
  /** The shelf's name in expressions (`local.show`, `<key>Items`). */
  key: string;
  /** Its address on the Mine and Marketplace pages: `/record-types`. */
  path: string;
  label: string;
  icon: string;
  subtitle: string;
}

export const LIBRARY_SHELVES = [
  {
    key: 'templates',
    path: 'templates',
    label: 'Templates',
    icon: 'layout',
    subtitle: 'Whole spaces: a layout, its look, record types, flows and sample records.',
  },
  {
    key: 'views',
    path: 'views',
    label: 'Views',
    icon: 'squares-four',
    subtitle: 'A whole page or slot in a space: a board, a calendar, a feed.',
  },
  {
    key: 'parts',
    path: 'parts',
    label: 'Parts',
    icon: 'puzzle-piece',
    subtitle: 'Pieces you place inside a view: a reaction bar, a people row, a discussion.',
  },
  {
    key: 'modules',
    path: 'modules',
    label: 'Modules',
    icon: 'plug',
    subtitle: 'What a space can run: calls, polls, transcription. Many bring parts and views.',
  },
  { key: 'themes', path: 'themes', label: 'Themes', icon: 'palette', subtitle: 'Fonts, colours and textures.' },
  {
    key: 'recordTypes',
    path: 'record-types',
    label: 'Record types',
    icon: 'database',
    subtitle: 'What a space keeps: books, events, plots.',
  },
  {
    key: 'flows',
    path: 'flows',
    label: 'Flows',
    icon: 'flow-arrow',
    subtitle: 'How a record moves from one step to the next.',
  },
  { key: 'rules', path: 'rules', label: 'Rules', icon: 'shield-check', subtitle: 'Who may do what.' },
  {
    key: 'packs',
    path: 'packs',
    label: 'Packs',
    icon: 'stack',
    subtitle: 'A set of these to add to a space you already have: a way to decide, roles, reactions.',
  },
] as const satisfies readonly Shelf[];

export type ShelfKey = (typeof LIBRARY_SHELVES)[number]['key'];

export const shelfOf = (key: ShelfKey): Shelf => LIBRARY_SHELVES.find((s) => s.key === key)!;
