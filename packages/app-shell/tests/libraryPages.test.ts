/**
 * Where the assistant opens the library at what it found, and how it is told where the person is.
 * The addresses are the library template's (`templates/shell/src/marketplace`), and its shelves'
 * ids for a built-in piece; a wrong one opens a page that says "not found".
 */
import { describe, expect, it } from 'vitest';

import { libraryPagePath, libraryWords } from '../src/shared/library/libraryPages';

describe('a found thing’s page in the library', () => {
  it('opens a built-in piece on its own page, with the id its shelf gives it', () => {
    expect(libraryPagePath({ id: 'seed-swap', kind: 'example', source: 'examples' })).toBe(
      '/examples/template?id=seed-swap',
    );
    expect(libraryPagePath({ id: 'seed-swap/board', kind: 'view', source: 'examples' })).toBe(
      `/examples/item?kind=views&id=${encodeURIComponent('seed-swap/view:board')}`,
    );
    expect(libraryPagePath({ id: 'seed-swap/theme:paper', kind: 'theme', source: 'examples' })).toBe(
      `/examples/theme?id=${encodeURIComponent('seed-swap/paper')}`,
    );
    expect(libraryPagePath({ id: 'seed-swap/recordType:Seed', kind: 'recordType', source: 'examples' })).toBe(
      `/examples/item?kind=recordTypes&id=${encodeURIComponent('seed-swap/Seed')}`,
    );
    expect(libraryPagePath({ id: 'seed-swap/card', kind: 'part', source: 'examples' })).toBe(
      `/examples/part?id=${encodeURIComponent('seed-swap/card')}`,
    );
  });

  it('opens what is kept or shared on the shelf it is on', () => {
    expect(libraryPagePath({ id: 'p1', kind: 'part', source: 'mine' })).toBe('/parts?shelf=mine');
    expect(libraryPagePath({ id: 'k1', kind: 'recordType', source: 'marketplace' })).toBe(
      '/record-types?shelf=marketplace',
    );
  });

  it('opens a pack on its page', () => {
    expect(libraryPagePath({ id: 'consent', kind: 'pack', source: 'features' })).toBe(
      '/examples/item?kind=packs&id=consent',
    );
  });
});

describe('where in the library the person is, in words', () => {
  it('names a thing’s page by its kind and id', () => {
    expect(libraryWords('/examples/theme?id=seed-swap%2Fpaper')).toBe('the page of a built-in theme (paper)');
    expect(libraryWords('/examples/item?kind=recordTypes&id=seed-swap%2FSeed')).toBe(
      'the page of a built-in record type (Seed)',
    );
  });

  it('names a shelf by its source', () => {
    expect(libraryWords('/examples')).toBe('Built in, what the app is built with');
    expect(libraryWords('/themes?shelf=marketplace')).toBe('the Commons, on its themes');
    expect(libraryWords('/record-types?shelf=mine')).toBe('Mine, what they have kept, on its record types');
    expect(libraryWords('/')).toBe('the library');
  });
});
