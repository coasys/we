import type { TemplateSchema } from '@we/schema-shared';

import { examplesBrowseRoute } from './examples/browse';
import { exampleDetailRoute } from './examples/detail';
import { partDetailRoute } from './examples/part';
import { SHELF_STATE, SOURCE_SHELVES, sourceBrowseRoute } from './sources';

/**
 * The Library: three sources (the person's own things, the marketplace, and the examples that ship
 * with the app), each a page of its own drawn the same way. Mine and the Marketplace share one page
 * and one address per shelf (`/parts?shelf=mine`); the Examples have theirs.
 */
export const marketplaceTemplate: TemplateSchema = {
  schemaVersion: 2,
  meta: { name: 'Module Marketplace', description: 'Browse and install community modules', icon: 'storefront' },
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'chrome' },
  $localState: SHELF_STATE,
  children: [{ type: '$routes' }],
  routes: [
    { path: '/', ...sourceBrowseRoute },
    ...SOURCE_SHELVES.map((spec) => ({ path: `/${spec.key}`, ...sourceBrowseRoute })),
    { path: '/examples', ...examplesBrowseRoute },
    { path: '/examples/composition', ...exampleDetailRoute },
    { path: '/examples/part', ...partDetailRoute },
  ],
};
