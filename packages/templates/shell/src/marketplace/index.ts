import type { TemplateSchema } from '@we/schema-shared';

import { examplesBrowseRoute } from './examples/browse';
import { exampleDetailRoute } from './examples/detail';
import { itemDetailRoute } from './examples/item';
import { partDetailRoute } from './examples/part';
import { themeDetailRoute } from './examples/theme';
import { SHELF_STATE, SOURCE_SHELVES, sourceBrowseRoute } from './sources';

/**
 * The Library: three sources (what the app is built with, the person's own things, and what other
 * communities share in the Commons), each a page of its own drawn the same way. Mine and the Commons share one page
 * and one address per shelf (`/parts?shelf=mine`); Built in has its own, under `/examples`.
 */
export const marketplaceTemplate: TemplateSchema = {
  schemaVersion: 2,
  meta: {
    name: 'Library',
    description: 'What the app is built with, what you have kept, and the Commons',
    icon: 'books',
  },
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'chrome' },
  $localState: SHELF_STATE,
  children: [{ type: '$routes' }],
  routes: [
    { path: '/', ...sourceBrowseRoute },
    ...SOURCE_SHELVES.map((spec) => ({ path: `/${spec.path}`, ...sourceBrowseRoute })),
    { path: '/examples', ...examplesBrowseRoute },
    { path: '/examples/template', ...exampleDetailRoute },
    { path: '/examples/part', ...partDetailRoute },
    { path: '/examples/item', ...itemDetailRoute },
    { path: '/examples/theme', ...themeDetailRoute },
  ],
};
