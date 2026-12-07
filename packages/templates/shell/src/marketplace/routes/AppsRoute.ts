import type { SchemaNode } from '@we/schema-shared';
import { marketplaceList } from '@we/template-kit';

/**
 * Apps people have shared: a space's layout, look, kinds of record and flows, as one listing.
 * Installing raises the same prompt an app from a file does.
 */
export const appsRoute: SchemaNode = marketplaceList({
  entity: 'BundleListing',
  as: 'app',
  label: 'apps',
  emptyIcon: 'package',
  emptyBody: 'Share a space as an app from its settings, and it appears here.',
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
