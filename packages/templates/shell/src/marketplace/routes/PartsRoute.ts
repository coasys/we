import type { SchemaNode } from '@we/schema-shared';

import { shelves } from '../shelves';

/**
 * Parts: one piece of a layout, kept to put into another — a post card, a list of events. Stored as
 * a `Template` with `role: 'part'`, so they are installed, versioned and shared as templates are,
 * and drawn on their cards with the example rows kept with them.
 */
export const partsRoute: SchemaNode = shelves({
  entity: 'Template',
  as: 'template',
  label: 'parts',
  where: { role: 'part' },
  emptyIcon: 'puzzle-piece',
  emptyBody: 'Be the first to share a part in the marketplace.',
  mineEmpty: 'Ask the assistant to keep a part of a space’s layout, and it is kept here, to use in another.',
  sortable: true,
  preview: { type: 'TemplateRecordPreview', props: { schema: { $: 'template.schema' } } },
  card: {
    mode: 'marketplace',
    installed: { $: 'find(templateStore.myTemplates, { id: template.slug, author: template.author }).templateVersion' },
    onInstall: { $invoke: 'templateStore.installFromMarketplace', args: [{ $: 'template.id' }] },
    onDelete: { $invoke: 'templateStore.deleteMarketplaceTemplate', args: [{ $: 'template.id' }] },
    isLoading: { $: 'templateStore.operationLoading == `marketplace-install:${template.id}`' },
  },
});

/** One kind of thing a space has — a kind of record, a flow, its rules — kept as a listing that brings only it. */
function listingShelf(kind: string, label: string, icon: string, mineEmpty: string, installable = true): SchemaNode {
  return shelves({
    entity: 'BundleListing',
    as: 'app',
    label,
    where: { kind },
    emptyIcon: icon,
    emptyBody: `Nobody has shared ${label} in the marketplace yet.`,
    mineEmpty,
    sortable: true,
    card: installable
      ? {
          mode: 'marketplace',
          installed: { $: 'find(bundleStore.installed, { id: app.bundleId }) ? 1 : 0' },
          onInstall: { $invoke: 'bundleStore.installFromMarketplace', args: [{ $: 'app.id' }] },
          isLoading: { $: 'bundleStore.marketplaceLoading == `marketplace-install:${app.id}`' },
        }
      : { mode: 'preview' },
  });
}

export const kindsRoute = listingShelf(
  'recordType',
  'kinds of record',
  'database',
  'Ask the assistant to keep a kind of record from a space — books, events — and it is kept here.',
);
export const flowsRoute = listingShelf(
  'workflow',
  'flows',
  'flow-arrow',
  'Ask the assistant to keep a flow from a space, and it is kept here with the kinds of record it moves.',
);
export const rulesRoute = listingShelf(
  'policy',
  'rules',
  'shield-check',
  'Ask the assistant to keep a space’s rules — who may post, who may change things — and they are kept here.',
  // Rules are a space's to set, against the roles it has: the assistant puts them in (`use_kept`),
  // reading the space's own first, rather than an install replacing them unseen.
  false,
);
