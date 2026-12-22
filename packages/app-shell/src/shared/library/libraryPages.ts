/**
 * The library's pages, as the assistant reaches them: where in the library a thing it found is shown,
 * and where the person is standing, in words.
 *
 * The library's addresses are its template's (the shell template's `marketplace` view): a page per
 * built-in thing (`/examples/template`, `/examples/item`, `/examples/part`, `/examples/theme`), and a
 * shelf per kind for Mine and the Commons (`/parts?shelf=mine`). The ids a page takes are its shelf's,
 * which for a built-in piece are the ones `find_building_blocks` answers (`<example>/<piece>`), with
 * the piece's prefix dropped or kept as the shelf writes it.
 */
import type { BlockKind, BlockSource } from '@we/agent-tools';

/** Each kind's shelf, as the library's address names it. */
const SHELF: Record<BlockKind, string> = {
  template: 'templates',
  view: 'views',
  part: 'parts',
  theme: 'themes',
  recordType: 'record-types',
  flow: 'flows',
  rules: 'rules',
  pack: 'packs',
};

/** What `/examples/item` calls each kind it shows. */
const ITEM_KIND: Partial<Record<BlockKind, string>> = {
  view: 'views',
  recordType: 'recordTypes',
  flow: 'flows',
  rules: 'rules',
  pack: 'packs',
};

const query = (fields: Record<string, string>) =>
  `?${Object.entries(fields)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&')}`;

/** The example and the piece of it a built-in id names: `field-notes/theme:paper`. */
const split = (id: string) => {
  const at = id.indexOf('/');
  return at > 0 ? { example: id.slice(0, at), piece: id.slice(at + 1) } : { example: id, piece: '' };
};

/** Where a found thing is shown: its own page where it has one, the shelf it is on otherwise. */
export function libraryPagePath(block: { id: string; kind: BlockKind | 'example'; source: BlockSource }): string {
  const { id, kind, source } = block;
  if (kind === 'example') return `/examples/template${query({ id: split(id).example })}`;
  if (source === 'mine' || source === 'marketplace') return `/${SHELF[kind]}${query({ shelf: source })}`;
  // The packs are WE's own, shown with what it is built with.
  if (kind === 'pack') return `/examples/item${query({ kind: 'packs', id })}`;
  // A feature's part is on the Built in shelf of parts, beside the examples'.
  if (source === 'features') return `/examples`;
  const { example, piece } = split(id);
  switch (kind) {
    case 'template':
      return `/examples/template${query({ id: example })}`;
    case 'part':
      return `/examples/part${query({ id })}`;
    case 'theme':
      return `/examples/theme${query({ id: `${example}/${piece.replace(/^theme:/, '')}` })}`;
    case 'view':
      return `/examples/item${query({ kind: 'views', id: `${example}/view:${piece}` })}`;
    case 'recordType':
      return `/examples/item${query({ kind: 'recordTypes', id: `${example}/${piece.replace(/^recordType:/, '')}` })}`;
    default:
      return ITEM_KIND[kind] ? `/examples/item${query({ kind: ITEM_KIND[kind], id })}` : '/examples';
  }
}

const WORDS_OF_ITEM: Record<string, string> = {
  views: 'view',
  modules: 'module',
  recordTypes: 'record type',
  flows: 'flow',
  rules: 'set of rules',
  packs: 'pack',
};

/** The last part of an id, as words: `seed-swap/view:board` is "board". */
const named = (id: string | null) => (id ?? '').split(/[/:]/).filter(Boolean).pop()?.replace(/[-_]+/g, ' ') ?? '';

/** Where in the library the person is, in words the assistant is told: "the page of a built-in theme (paper)". */
export function libraryWords(path: string): string {
  const [route = '/', search = ''] = path.split('?');
  const params = new URLSearchParams(search);
  const id = params.get('id');
  const of = (what: string) => `the page of a built-in ${what}${named(id) ? ` (${named(id)})` : ''}`;
  if (route === '/examples/template') return of('template');
  if (route === '/examples/part') return of('part');
  if (route === '/examples/theme') return of('theme');
  if (route === '/examples/item') return of(WORDS_OF_ITEM[params.get('kind') ?? ''] ?? 'thing');
  if (route.startsWith('/examples')) return 'Built in, what the app is built with';
  const shelf = route.replace(/^\//, '');
  const asked = params.get('shelf');
  const source =
    asked === 'marketplace' ? 'the Commons' : asked === 'mine' ? 'Mine, what they have kept' : 'the library';
  return shelf ? `${source}, on its ${shelf.replace(/-/g, ' ')}` : source;
}
