import type { SchemaNode } from '@we/schema-shared';

import { shelves } from '../shelves';

export const templatesRoute: SchemaNode = shelves({
  entity: 'Template',
  as: 'template',
  label: 'templates',
  // Not views or parts, rather than `'shell'`: every template published before views existed has no
  // role stored, and asking for the positive value would empty the shelf of everything already on it.
  where: { role: { not: ['view', 'part'] } },
  emptyIcon: 'layout',
  emptyBody: 'Be the first to publish a template to the marketplace.',
  mineEmpty: 'Templates you make or install are kept here.',
  sortable: true,
  include: { screenshots: true },
  card: {
    mode: 'marketplace',
    // Matched on slug *and* author: a marketplace is a shared space, so two agents can publish
    // templates under the same slug and only one of them is the one you installed.
    installed: { $: 'find(templateStore.myTemplates, { id: template.slug, author: template.author }).templateVersion' },
    onInstall: { $invoke: 'templateStore.installFromMarketplace', args: [{ $: 'template.id' }] },
    onDelete: { $invoke: 'templateStore.deleteMarketplaceTemplate', args: [{ $: 'template.id' }] },
    isLoading: { $: 'templateStore.operationLoading == `marketplace-install:${template.id}`' },
  },
});
