/**
 * Every thing on the library's shelves opens a page. A template, a part and a theme have their own; a view, a
 * module, a record type, a flow, a set of rules and a pack share one, at `/examples/item`, named by
 * its shelf (`kind`) and its id. These read the library's template as data: a card that stops opening
 * anything, or a kind with no route, fails here.
 */
import type { SchemaNode } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { marketplaceTemplate } from '../src/shared/schemas';

const routes = (marketplaceTemplate as unknown as { routes: { path: string }[] }).routes;
const whole = JSON.stringify(marketplaceTemplate);

describe('the library’s item pages', () => {
  it('has a page for a template, a part, and everything else', () => {
    const paths = routes.map((r) => r.path);
    expect(paths).toEqual(
      expect.arrayContaining(['/examples/template', '/examples/part', '/examples/item', '/examples/theme']),
    );
  });

  it.each(['views', 'modules', 'recordTypes', 'flows', 'rules', 'packs'])('opens a %s card on its page', (kind) => {
    expect(whole).toContain(`{ query: { kind: '${kind}', id: `);
  });

  it('opens a theme card on the theme’s own page', () => {
    expect(whole).toContain('"~/examples/theme"');
  });

  it('reads the thing a page shows from the shelf its address names', () => {
    const item = routes.find((r) => r.path === '/examples/item') as unknown as SchemaNode;
    const text = JSON.stringify(item);
    for (const kind of ['views', 'modules', 'recordTypes', 'flows', 'rules', 'packs'])
      expect(text).toContain(`navigation.params.kind == '${kind}' ? find(lib.${kind}, { id: navigation.params.id })`);
  });
});
