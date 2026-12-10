import type { SchemaNode } from '@we/schema-shared';
import { marketplaceList, type MarketplaceListOptions } from '@we/template-kit';

/** Which shelf the browser shows: the marketplace's, or the person's own library. In the address as `?shelf=mine`. */
export const SHELF_STATE = { shelf: { type: 'string', initial: 'marketplace', syncParam: 'shelf' } } as const;

/**
 * One kind of thing, on both shelves: the marketplace's, with install and delete, and the person's
 * own library, where what they kept is already theirs and the card only shows it. Using one of their
 * own is the assistant's to do, in a space ("put my post card here").
 */
export function shelves(opts: MarketplaceListOptions & { mineEmpty: string }): SchemaNode {
  const { mineEmpty, ...marketplace } = opts;
  return {
    type: '$if',
    props: {
      condition: { $: "local.shelf == 'mine'" },
      then: marketplaceList({
        ...marketplace,
        from: 'mine',
        emptyTitle: `No ${marketplace.label} kept yet`,
        emptyBody: mineEmpty,
        card: { mode: 'preview' },
      }),
      else: marketplaceList(marketplace),
    },
  };
}
