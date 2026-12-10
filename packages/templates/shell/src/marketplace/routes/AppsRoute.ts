import type { SchemaNode } from '@we/schema-shared';

import { shelves } from '../shelves';

/**
 * Apps people have shared: a space's layout, look, kinds of record and flows, as one listing.
 * Installing raises the same prompt an app from a file does.
 */
export const appsRoute: SchemaNode = shelves({
  entity: 'BundleListing',
  as: 'app',
  label: 'apps',
  emptyIcon: 'package',
  emptyBody: 'Share a space as an app from its settings, and it appears here.',
  mineEmpty: 'Apps you save are kept here.',
  // Whole apps: a listing that brings one kind, flow or set of rules is on its own shelf.
  where: { kind: { not: ['recordType', 'workflow', 'policy'] } },
  sortable: true,
  include: { screenshots: true },
  card: {
    mode: 'marketplace',
    /*
      A number, as the card counts versions: this listing's when the installed bundle came from this
      publish of it (the bundle carries the listing's version), else 1 — installed, with an update.
    */
    installed: {
      $: 'find(bundleStore.installed, { id: app.bundleId, version: `${app.version}` }) ? app.version : find(bundleStore.installed, { id: app.bundleId }) ? 1 : 0',
    },
    onInstall: { $invoke: 'bundleStore.installFromMarketplace', args: [{ $: 'app.id' }] },
    // Namespaced, so one row's spinner does not appear on every row.
    isLoading: { $: 'bundleStore.marketplaceLoading == `marketplace-install:${app.id}`' },
  },
});
