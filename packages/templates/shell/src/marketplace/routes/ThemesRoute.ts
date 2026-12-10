import type { SchemaNode } from '@we/schema-shared';

import { shelves } from '../shelves';

export const themesRoute: SchemaNode = shelves({
  entity: 'Theme',
  as: 'theme',
  label: 'themes',
  emptyIcon: 'paint-bucket',
  emptyBody: 'Be the first to publish a theme to the marketplace.',
  mineEmpty: 'Looks you keep from a space, or make in settings, are kept here.',
  sortable: true,
  include: { screenshots: true },
  card: {
    mode: 'marketplace',
    installed: { $: 'find(appearance.installedThemes, { name: theme.name }).version' },
    onInstall: { $invoke: 'themeStore.installFromMarketplace', args: [{ $: 'theme.id' }] },
    onDelete: { $invoke: 'themeStore.deleteMarketplaceTheme', args: [{ $: 'theme.id' }] },
    // Namespaced, so one row's spinner does not appear on every row.
    isLoading: { $: 'themeStore.operationLoading == `marketplace-install:${theme.id}`' },
  },
});
