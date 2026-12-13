/**
 * What a preview draws: the node asked for, carrying what the template it is drawn from asks for at
 * its root that the page on screen does not, and nothing kept between visits or in the address.
 */
import type { SchemaNode } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { previewPart as partOf } from '../src/shared/previewPart';

const books = { $query: { entity: 'Book' } };
const page = {
  type: 'Column',
  id: 'root',
  $queries: { books },
  $localState: { tab: 'all' },
  children: [],
} as unknown as SchemaNode;

const template = (root: Record<string, unknown>) =>
  ({
    type: 'Column',
    id: 'root',
    ...root,
    children: [{ type: 'Column', id: 'list', $queries: { own: books }, children: [] }],
  }) as unknown as SchemaNode;

describe('a preview’s part', () => {
  it('is the node as it is where the root asks for nothing new', () => {
    const t = template({ $queries: { books }, $localState: { tab: 'all' } });
    expect(partOf(t, 'list', page)).toBe((t as { children: SchemaNode[] }).children[0]);
  });

  it('carries a query the page lacks or asks differently, beside its own', () => {
    const newer = { $query: { entity: 'Book', where: { status: 'Next' } } };
    const part = partOf(template({ $queries: { books: newer, ideas: books } }), 'list', page) as { $queries: object };
    expect(part.$queries).toEqual({ books: newer, ideas: books, own: books });
  });

  it('carries new local state, but none kept between visits or in the address', () => {
    const part = partOf(
      template({
        $localState: { tab: 'all', open: false, saved: { value: 1, persist: true }, q: { value: '', syncParam: 'q' } },
      }),
      'list',
      page,
    ) as { $localState: object };
    expect(part.$localState).toEqual({ open: false });
  });

  it('draws nothing for a node the template does not have', () => {
    expect(partOf(template({}), 'gone', page)).toBeUndefined();
  });
});
